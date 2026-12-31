/**
 * Tree comparison, sync planning and execution for the Remote Workspace Sync
 * plugin. This module is transport-agnostic: the caller supplies local helpers
 * and a `remote` adapter with the following methods:
 *
 *   remote.hashFiles(rels)             -> Promise<Map<rel, sha256> | null>
 *   remote.stat(rel)                   -> Promise<{type,size,mtimeMs}|null>
 *   remote.ensureDir(rel)              -> Promise<void>
 *   remote.writeFile(rel, buffer)      -> Promise<void>
 *   remote.readFile(rel, maxBytes)     -> Promise<Buffer>
 *   remote.unlink(rel)                 -> Promise<boolean>
 *   remote.rmdir(rel)                  -> Promise<boolean>
 *   remote.backupFile(rel, backupBase) -> Promise<string|null>
 *   remote.listTree({excludes,maxEntries,signal}) -> Promise<{entries:Map,warnings:string[]}>
 *
 * All relative paths are POSIX-style and both sides limit themselves to the
 * workspace root / configured remote directory.
 */
import { BACKUP_DIR_NAME, backupDirFor, backupLocalFile, deleteLocalFile, ensureLocalDir, hashLocalFile, readLocalFile, localStat, removeLocalEmptyDir, walkLocalTree, writeLocalFile } from './local.js'

const MTIME_TOLERANCE_MS = 2000

/** True when an error came from an aborted operation rather than a failure. */
function isAbortError(error) {
  return error?.name === 'AbortError' || error?.code === 'ABORTED'
}

function comparePath(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

function fileType(entry) {
  return entry?.type === 'dir' ? 'dir' : entry?.type === 'file' ? 'file' : 'other'
}

export async function collectTrees({ localRoot, remote, excludes, maxEntries, signal }) {
  const [local, remoteTree] = await Promise.all([
    walkLocalTree(localRoot, { excludes, maxEntries, signal }),
    remote.listTree({ excludes, maxEntries, signal }),
  ])
  return {
    localEntries: local.entries,
    remoteEntries: remoteTree.entries,
    warnings: [...local.warnings, ...(remoteTree.warnings || [])],
    // Either side failing to enumerate means the diff is not authoritative.
    incomplete: local.incomplete === true || remoteTree.incomplete === true,
  }
}

/**
 * Compare two tree maps. Files whose size matches but mtime differs beyond the
 * tolerance are hashed (remotely in one batch when possible) before deciding.
 */
export async function diffTrees({ localEntries, remoteEntries, remote, localRoot, signal, hashLocal }) {
  const paths = new Set([...localEntries.keys(), ...remoteEntries.keys()])
  const entries = []
  const stats = {
    localOnly: 0,
    remoteOnly: 0,
    different: 0,
    typeMismatch: 0,
    sameFiles: 0,
    sameDirs: 0,
    localOnlyDirs: 0,
    remoteOnlyDirs: 0,
    localFiles: 0,
    remoteFiles: 0,
  }
  const candidates = []
  const perf = { hashCandidates: 0, remoteHashMs: 0, localHashMs: 0 }
  for (const rel of paths) {
    const local = localEntries.get(rel)
    const remoteEntry = remoteEntries.get(rel)
    if (local && fileType(local) === 'dir' && remoteEntry && fileType(remoteEntry) === 'dir') {
      stats.sameDirs += 1
      continue
    }
    if (local && !remoteEntry) {
      if (fileType(local) === 'dir') {
        stats.localOnlyDirs += 1
        entries.push({ path: rel, kind: 'local-only-dir', localType: 'dir' })
      } else {
        stats.localOnly += 1
        stats.localFiles += 1
        entries.push({
          path: rel,
          kind: 'local-only',
          localType: fileType(local),
          localSize: local.size,
          localMtimeMs: local.mtimeMs,
        })
      }
      continue
    }
    if (!local && remoteEntry) {
      if (fileType(remoteEntry) === 'dir') {
        stats.remoteOnlyDirs += 1
        entries.push({ path: rel, kind: 'remote-only-dir', remoteType: 'dir' })
      } else {
        stats.remoteOnly += 1
        stats.remoteFiles += 1
        entries.push({
          path: rel,
          kind: 'remote-only',
          remoteType: fileType(remoteEntry),
          remoteSize: remoteEntry.size,
          remoteMtimeMs: remoteEntry.mtimeMs,
        })
      }
      continue
    }
    // Both sides exist.
    const localType = fileType(local)
    const remoteType = fileType(remoteEntry)
    if (localType !== remoteType) {
      stats.typeMismatch += 1
      entries.push({
        path: rel,
        kind: 'type-mismatch',
        localType,
        remoteType,
        localSize: local.size,
        remoteSize: remoteEntry.size,
      })
      continue
    }
    if (localType === 'dir') {
      stats.sameDirs += 1
      continue
    }
    if (local.size !== remoteEntry.size) {
      stats.different += 1
      entries.push({
        path: rel,
        kind: 'different',
        localType,
        remoteType,
        localSize: local.size,
        remoteSize: remoteEntry.size,
        localMtimeMs: local.mtimeMs,
        remoteMtimeMs: remoteEntry.mtimeMs,
        reason: 'size',
      })
      continue
    }
    if (Math.abs(local.mtimeMs - remoteEntry.mtimeMs) <= MTIME_TOLERANCE_MS) {
      stats.sameFiles += 1
      continue
    }
    stats.sameFiles += 1
    candidates.push({
      path: rel,
      kind: 'different',
      localType,
      remoteType,
      localSize: local.size,
      remoteSize: remoteEntry.size,
      localMtimeMs: local.mtimeMs,
      remoteMtimeMs: remoteEntry.mtimeMs,
      reason: 'mtime',
    })
  }

  if (candidates.length > 0) {
    perf.hashCandidates = candidates.length
    let remoteHashes = null
    const remoteHashStartedAt = performance.now()
    try {
      remoteHashes = await remote.hashFiles(candidates.map((entry) => entry.path), signal)
    } catch (error) {
      if (error?.name === 'AbortError' || error?.code === 'ABORTED') throw error
      remoteHashes = null
    }
    perf.remoteHashMs = Math.round(performance.now() - remoteHashStartedAt)
    for (const candidate of candidates) {
      if (signal?.aborted) throw Object.assign(new Error('对比已取消'), { name: 'AbortError' })
      let localDigest = null
      const localHashStartedAt = performance.now()
      try {
        localDigest = hashLocal
          ? await hashLocal(candidate.path)
          : localRoot
            ? await hashLocalFile(localRoot, candidate.path)
            : null
      } catch {
        localDigest = null
      }
      perf.localHashMs += Math.round(performance.now() - localHashStartedAt)
      const remoteHash = remoteHashes ? remoteHashes.get(candidate.path) : null
      if (!remoteHash) {
        entries.push({ ...candidate, hashUnavailable: true })
        stats.different += 1
        stats.sameFiles -= 1
        continue
      }
      if (localDigest && localDigest === remoteHash) {
        // Content identical; only timestamps differ.
        continue
      }
      if (!localDigest) {
        entries.push({ ...candidate, hashUnavailable: true })
        stats.different += 1
        stats.sameFiles -= 1
        continue
      }
      entries.push({ ...candidate, reason: 'content' })
      stats.different += 1
      stats.sameFiles -= 1
    }
  }

  entries.sort((a, b) => comparePath(a.path, b.path))
  return { entries, stats, perf }
}

/** Build a sync plan from diff entries. Pure; never touches the network. */
export function buildPlan(entries, direction, options = {}) {
  const deleteExtras = options.deleteExtras !== false
  const backup = options.backup !== false
  // When the tree scan hit read errors it may be missing entries, so a file that
  // looks target-only may still exist on the source. Deleting it would destroy
  // data, therefore no delete/rmdir action may be planned.
  const scanIncomplete = options.scanIncomplete === true
  const actions = []
  const push = direction === 'push'
  let blockedDeletes = 0
  const mismatchPrefixes = entries
    .filter((entry) => entry.kind === 'type-mismatch')
    .map((entry) => `${entry.path}/`)
  for (const entry of entries) {
    if (mismatchPrefixes.some((prefix) => entry.path.startsWith(prefix))) {
      actions.push({
        path: entry.path,
        kind: 'skip',
        target: push ? 'remote' : 'local',
        reason: 'parent-type-mismatch',
      })
      continue
    }
    switch (entry.kind) {
      case 'local-only':
      case 'remote-only': {
        const sourceIsLocal = entry.kind === 'local-only'
        const becomesTarget = push ? sourceIsLocal : !sourceIsLocal
        if (!becomesTarget) {
          const bytes = sourceIsLocal ? entry.localSize : entry.remoteSize
          const blocked = deleteExtras && scanIncomplete
          if (deleteExtras && !blocked) {
            actions.push({
              path: entry.path,
              kind: 'delete',
              target: push ? 'remote' : 'local',
              bytes,
              backup,
            })
          } else {
            if (blocked) blockedDeletes += 1
            actions.push({
              path: entry.path,
              kind: 'skip',
              target: push ? 'remote' : 'local',
              bytes,
              reason: blocked ? 'scan-incomplete' : 'deleteExtras-disabled',
            })
          }
        } else {
          actions.push({
            path: entry.path,
            kind: 'create',
            target: push ? 'remote' : 'local',
            bytes: sourceIsLocal ? entry.localSize : entry.remoteSize,
          })
        }
        break
      }
      case 'different': {
        actions.push({
          path: entry.path,
          kind: 'overwrite',
          target: push ? 'remote' : 'local',
          bytes: push ? entry.localSize : entry.remoteSize,
          backup,
          reason: entry.reason || 'content',
        })
        break
      }
      case 'type-mismatch': {
        actions.push({
          path: entry.path,
          kind: 'skip',
          target: push ? 'remote' : 'local',
          reason: 'type-mismatch',
        })
        break
      }
      case 'local-only-dir': {
        if (push) actions.push({ path: entry.path, kind: 'mkdir', target: 'remote' })
        else if (deleteExtras && !scanIncomplete) actions.push({ path: entry.path, kind: 'rmdir', target: 'local' })
        else if (deleteExtras) {
          blockedDeletes += 1
          actions.push({ path: entry.path, kind: 'skip', target: 'local', reason: 'scan-incomplete' })
        }
        break
      }
      case 'remote-only-dir': {
        if (!push) actions.push({ path: entry.path, kind: 'mkdir', target: 'local', bytes: 0 })
        else if (deleteExtras && !scanIncomplete) actions.push({ path: entry.path, kind: 'rmdir', target: 'remote' })
        else if (deleteExtras) {
          blockedDeletes += 1
          actions.push({ path: entry.path, kind: 'skip', target: 'remote', reason: 'scan-incomplete' })
        }
        break
      }
      default:
        break
    }
  }
  actions.sort((a, b) => {
    const order = (action) => (action.kind === 'mkdir' ? 0 : action.kind === 'create' ? 1 : action.kind === 'overwrite' ? 2 : action.kind === 'delete' ? 3 : action.kind === 'rmdir' ? 4 : 5)
    const rank = order(a) - order(b)
    if (rank !== 0) return rank
    // Remove directories deepest-first so a parent is empty when it is reached.
    if (a.kind === 'rmdir' && b.kind === 'rmdir') return comparePath(b.path, a.path)
    return comparePath(a.path, b.path)
  })
  const summary = {
    direction,
    deleteExtras,
    backup,
    scanIncomplete,
    blockedDeletes,
    total: actions.length,
    applicable: actions.filter((action) => action.kind !== 'skip').length,
    create: actions.filter((action) => action.kind === 'create').length,
    overwrite: actions.filter((action) => action.kind === 'overwrite').length,
    delete: actions.filter((action) => action.kind === 'delete').length,
    mkdir: actions.filter((action) => action.kind === 'mkdir').length,
    rmdir: actions.filter((action) => action.kind === 'rmdir').length,
    skip: actions.filter((action) => action.kind === 'skip').length,
    // Only create/overwrite move bytes; skips and deletes transfer nothing.
    bytes: actions.reduce(
      (sum, action) => sum + (action.kind === 'create' || action.kind === 'overwrite' ? action.bytes || 0 : 0),
      0,
    ),
  }
  return { direction, deleteExtras, backup, scanIncomplete, actions, summary }
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MiB`
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GiB`
}

export function describePlan(plan, options = {}) {
  const lang = options.lang === 'en' ? 'en' : 'zh'
  const remoteDir = options.remoteDir || ''
  const summary = plan.summary
  const target = plan.direction === 'push' ? (lang === 'zh' ? '远程服务器' : 'the remote server') : (lang === 'zh' ? '本地工作区' : 'the local workspace')
  const lines = []
  if (lang === 'zh') {
    lines.push(`将把${plan.direction === 'push' ? '本地工作区' : '远程目录'}同步到${target}${remoteDir ? `（${remoteDir}）` : ''}：`)
    lines.push(`- 新增 ${summary.create} 个文件，覆盖 ${summary.overwrite} 个文件，删除 ${summary.delete} 个文件${summary.rmdir ? `，移除 ${summary.rmdir} 个空目录` : ''}。`)
    lines.push(`- 传输数据约 ${formatBytes(summary.bytes)}。`)
    if (summary.delete > 0) {
      lines.push(`- 删除：目标端这些文件在源端不存在，同步后会被删除${plan.backup ? '（删除前会备份到 .dsh-remote-sync-backup）' : '（未开启备份）'}。`)
    }
    if (summary.overwrite > 0) {
      lines.push(`- 覆盖：目标端这些文件的内容会被源端版本替换${plan.backup ? '（替换前会备份）' : '（未开启备份）'}；目标端未保存的修改将丢失。`)
    }
    if (summary.skip > 0) {
      lines.push(`- 跳过 ${summary.skip} 项（文件/目录类型冲突、未启用删除同步或扫描不完整），需要人工处理。`)
    }
    if (summary.blockedDeletes > 0) {
      lines.push(`- 因扫描不完整（本地/远程读取失败或权限不足），本次已阻止删除 ${summary.blockedDeletes} 项；请修复权限或排除规则后重新对比。`)
    }
    if (!plan.deleteExtras) lines.push('- 当前未启用“删除多余文件”，目标端多出的文件会保留。')
    lines.push('- 空目录不会同步。')
  } else {
    lines.push(`Sync ${plan.direction === 'push' ? 'the local workspace' : 'the remote directory'} to ${target}${remoteDir ? ` (${remoteDir})` : ''}:`)
    lines.push(`- create ${summary.create}, overwrite ${summary.overwrite}, delete ${summary.delete} file(s)${summary.rmdir ? `, remove ${summary.rmdir} empty dir(s)` : ''}.`)
    lines.push(`- About ${formatBytes(summary.bytes)} to transfer.`)
    if (summary.delete > 0) lines.push(`- Delete: files missing on the source side will be removed${plan.backup ? ' (backed up to .dsh-remote-sync-backup first)' : ' (backup disabled)'}.`)
    if (summary.overwrite > 0) lines.push(`- Overwrite: files that differ will be replaced by the source version${plan.backup ? ' (backed up first)' : ' (backup disabled)'}; unsaved edits on the target are lost.`)
    if (summary.skip > 0) lines.push(`- Skip ${summary.skip} item(s) (file/dir conflicts, delete-sync disabled or incomplete scan); handle manually.`)
    if (summary.blockedDeletes > 0) {
      lines.push(`- ${summary.blockedDeletes} deletion(s) blocked because the scan was incomplete (local/remote read or permission errors); fix permissions or excludes and compare again.`)
    }
    if (!plan.deleteExtras) lines.push('- "Delete extra files" is off, so target-only files are kept.')
    lines.push('- Empty directories are not synchronized.')
  }
  return { title: lang === 'zh' ? '同步计划' : 'Sync plan', lines }
}

function backupStamp() {
  return new Date().toISOString().replace(/[:.]/g, '-')
}

/**
 * Execute a plan. Returns per-action outcomes; individual failures do not stop
 * the run. If `signal` aborts, the run stops at the next action boundary (or
 * when an in-flight transport call rejects with AbortError) and the partial
 * result is returned instead of throwing: `{ok:false, aborted:true, ...}`.
 */
export async function applyPlan({ plan, remote, localRoot, remoteDir, signal, onProgress, onLocalMutation, maxFileBytes = 512 * 1024 * 1024 }) {
  const startedAt = Date.now()
  const actions = plan.actions.filter((action) => action.kind !== 'skip')
  const stamp = backupStamp()
  const localBackupBase = backupDirFor(localRoot)
  const remoteBackupBase = `${remoteDir.replace(/\/+$/, '')}/${BACKUP_DIR_NAME}/${stamp}`
  const failed = []
  const warnings = []
  let backedUp = 0
  let applied = 0
  let aborted = false
  const total = actions.length
  let index = 0
  for (const action of actions) {
    if (signal?.aborted) {
      aborted = true
      break
    }
    let actionAborted = false
    try {
      await applyAction(action)
      applied += 1
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) actionAborted = true
      else
        failed.push({
          path: action.path,
          kind: action.kind,
          ...(error?.code ? { code: error.code } : {}),
          error: error?.message || String(error),
        })
    }
    index += 1
    onProgress?.({ index, total, action, aborted: actionAborted })
    if (actionAborted) {
      aborted = true
      break
    }
  }
  return {
    ok: !aborted && failed.length === 0,
    aborted,
    applied,
    failed,
    warnings,
    backedUp,
    backupDir: plan.backup ? (plan.direction === 'push' ? remoteBackupBase : localBackupBase) : null,
    blockedDeletes: Number(plan.summary?.blockedDeletes) || 0,
    scanIncomplete: plan.scanIncomplete === true || plan.summary?.scanIncomplete === true,
    durationMs: Date.now() - startedAt,
  }

  /**
   * Back up the target of a destructive action. A backup failure is fatal for
   * that action: without a backup copy we must never delete or overwrite, so the
   * error is marked `BACKUP_FAILED` and rethrown to skip the destructive step.
   */
  async function runBackup(action) {
    if (!plan.backup) return
    try {
      const saved =
        action.target === 'remote'
          ? await remote.backupFile(action.path, remoteBackupBase, signal)
          : await backupLocalFile(localRoot, localBackupBase, action.path)
      if (saved) backedUp += 1
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) throw error
      throw Object.assign(new Error(`备份失败，已跳过该操作：${error?.message || error}`), {
        code: 'BACKUP_FAILED',
        cause: error,
      })
    }
  }

  async function applyAction(action) {
    if (signal?.aborted) throw Object.assign(new Error('同步已取消'), { name: 'AbortError' })
    const isLocal = action.target === 'local'
    // Tell the caller right before (and right after) a local target changes so
    // its auto-sync watcher does not treat our own pull writes as user edits
    // and push them back. The TTL must start after slow downloads finish.
    const touchLocal = () => {
      if (isLocal) onLocalMutation?.(action.path, action.kind)
    }
    if (action.kind === 'mkdir') {
      if (action.target === 'remote') await remote.ensureDir(action.path, signal)
      else {
        touchLocal()
        await ensureLocalDir(localRoot, action.path)
        touchLocal()
      }
      return
    }
    if (action.kind === 'rmdir') {
      if (action.target === 'remote') await remote.rmdir(action.path, signal)
      else {
        touchLocal()
        await removeLocalEmptyDir(localRoot, action.path)
        touchLocal()
      }
      return
    }
    if (action.kind === 'delete') {
      await runBackup(action)
      if (action.target === 'remote') await remote.unlink(action.path, signal)
      else {
        touchLocal()
        await deleteLocalFile(localRoot, action.path)
        touchLocal()
      }
      return
    }
    if (action.kind === 'create' || action.kind === 'overwrite') {
      if (action.kind === 'overwrite') await runBackup(action)
      if (action.target === 'remote') {
        const data = await readLocalFile(localRoot, action.path, { maxBytes: maxFileBytes })
        if (signal?.aborted) throw Object.assign(new Error('同步已取消'), { name: 'AbortError' })
        await remote.writeFile(action.path, data, signal)
      } else {
        const data = await remote.readFile(action.path, maxFileBytes, signal)
        touchLocal()
        await writeLocalFile(localRoot, action.path, data)
        touchLocal()
      }
    }
  }
}

/**
 * Push one local file to the remote directory (used by the auto-sync watcher).
 * Returns { action, bytes, backedUp }. Pass `backupBase` to share one backup
 * directory across a whole auto-sync batch; when omitted a fresh stamp is used
 * (compatible with the previous behavior).
 */
export async function pushSingleFile({ localRoot, rel, remote, remoteDir, backup = true, maxFileBytes = 20 * 1024 * 1024, backupBase, signal }) {
  if (signal?.aborted) throw Object.assign(new Error('同步已取消'), { name: 'AbortError' })
  const info = await localStat(localRoot, rel)
  if (!info) {
    return { rel, action: 'skipped', reason: 'missing' }
  }
  if (info.type !== 'file') {
    return { rel, action: 'skipped', reason: 'not-a-file' }
  }
  if (info.size > maxFileBytes) {
    return { rel, action: 'skipped', reason: 'too-large', bytes: info.size }
  }
  const remoteInfo = await remote.stat(rel, signal)
  let backedUp = false
  if (remoteInfo && remoteInfo.type === 'file' && backup) {
    try {
      const base = backupBase || `${remoteDir.replace(/\/+$/, '')}/${BACKUP_DIR_NAME}/${backupStamp()}`
      const saved = await remote.backupFile(rel, base, signal)
      backedUp = Boolean(saved)
    } catch (error) {
      if (isAbortError(error)) throw error
      // Fail closed: never overwrite a remote file whose backup did not succeed.
      return { rel, action: 'skipped', reason: 'backup-failed', bytes: info.size }
    }
  }
  const data = await readLocalFile(localRoot, rel, { maxBytes: maxFileBytes })
  if (signal?.aborted) throw Object.assign(new Error('同步已取消'), { name: 'AbortError' })
  await remote.writeFile(rel, data, signal)
  return { rel, action: remoteInfo ? 'overwrite' : 'create', bytes: info.size, backedUp }
}

export { formatBytes, backupStamp, MTIME_TOLERANCE_MS }

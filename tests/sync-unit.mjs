/**
 * Transport-free unit tests for the compare/plan/apply engine and the
 * v1.1 store/lock/backup contracts.
 *
 * A fake remote adapter is backed by a second temp directory, so the test
 * exercises real local filesystem traversal, hashing, backups and write paths.
 * No SSH, no network.
 *
 * Run: node tests/sync-unit.mjs
 */
import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, rmdir as removeDir, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  walkLocalTree,
  hashLocalFile,
  readLocalFile,
  localStat,
  backupLocalFile,
  backupDirFor,
  cleanupLocalBackups,
  ensureLocalDir,
  deleteLocalFile,
  writeLocalFile,
  isExcluded,
  isReservedTempName,
  BACKUP_DIR_NAME,
  BACKUP_STAMP_RE,
  RESERVED_TEMP_SUFFIX,
} from '../lib/local.js'
import { collectTrees, diffTrees, buildPlan, applyPlan, describePlan, pushSingleFile, backupStamp } from '../lib/sync.js'
import { normalizeExcludes, normalizeConfig, defaultConfig, saveConfig, getConfig } from '../lib/store.js'
import { RemoteSyncApp } from '../lib/app.js'
import { workspaceDirectory, listWorkspaceViews, resolveWorkspaceTarget } from '../lib/workspaces.js'
import { parseGitStatusPorcelain, listGitChangedFiles } from '../lib/git.js'

const work = await mkdtemp(path.join(tmpdir(), 'rws-unit-'))
process.env.DSH_HOME = path.join(work, 'dsh-home')
const localRoot = path.join(work, 'local')
const remoteRoot = path.join(work, 'remote')
const excludes = ['.git', 'node_modules', '.dsh-remote-sync-backup']

function fakeRemote(root) {
  const abs = (rel) => path.join(root, ...rel.split('/').filter(Boolean))
  return {
    async listTree({ excludes: ex, maxEntries, signal }) {
      return walkLocalTree(root, { excludes: ex, maxEntries, signal })
    },
    async hashFiles(rels) {
      const map = new Map()
      for (const rel of rels) {
        try {
          map.set(rel, await hashLocalFile(root, rel))
        } catch {
          /* missing */
        }
      }
      return map
    },
    async stat(rel) {
      return localStat(root, rel)
    },
    async ensureDir(rel) {
      await ensureLocalDir(root, rel)
    },
    async writeFile(rel, data) {
      await writeLocalFile(root, rel, data)
    },
    async readFile(rel, maxBytes) {
      return readLocalFile(root, rel, { maxBytes })
    },
    async unlink(rel) {
      return deleteLocalFile(root, rel)
    },
    async rmdir(rel) {
      try {
        await removeDir(abs(rel))
        return true
      } catch {
        return false
      }
    },
    async backupFile(rel, backupBase) {
      const segments = backupBase.split('/').filter(Boolean)
      const index = segments.indexOf(BACKUP_DIR_NAME)
      const backupRoot = path.join(root, ...segments.slice(index))
      return backupLocalFile(root, backupRoot, rel)
    },
  }
}

async function write(rel, text, base = localRoot) {
  const target = path.join(base, ...rel.split('/'))
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, text)
}

async function exists(rel, base) {
  try {
    await readFile(path.join(base, ...rel.split('/')))
    return true
  } catch {
    return false
  }
}

async function setupFixtures() {
  await rm(localRoot, { recursive: true, force: true })
  await rm(remoteRoot, { recursive: true, force: true })
  await mkdir(localRoot, { recursive: true })
  await mkdir(remoteRoot, { recursive: true })

  await write('same.txt', 'same')
  await write('local-only.txt', 'local only')
  await write('size-diff.txt', 'local-version')
  await write('src/app.js', 'console.log(1)\n')
  await write('src/nested/deep.txt', 'deep')
  await write('conflict.txt', 'local conflict')
  await write('type-mismatch', 'i am a file locally')
  await write('mtime-only.txt', 'identical content')

  await write('remote-only.txt', 'remote only', remoteRoot)
  await write('same.txt', 'same', remoteRoot)
  await write('size-diff.txt', 'remote-version-longer', remoteRoot)
  await write('remote-dir/keep.txt', 'remote dir', remoteRoot)
  await write('conflict.txt', 'remote conflict!', remoteRoot)
  await write('type-mismatch/inner.txt', 'remote dir version', remoteRoot)
  await write('mtime-only.txt', 'identical content', remoteRoot)
  const old = Date.now() / 1000 - 3600
  await utimes(path.join(remoteRoot, 'mtime-only.txt'), old, old)
}

await setupFixtures()
const remote = fakeRemote(remoteRoot)

/* ------------------------------------------------------------------ */
/* 1. baseline tree comparison semantics                              */
/* ------------------------------------------------------------------ */

const collected = await collectTrees({ localRoot, remote, excludes, maxEntries: 1000 })
const diff = await diffTrees({ ...collected, remote, localRoot })
const kinds = Object.fromEntries(diff.entries.map((entry) => [entry.path, entry.kind]))
assert.equal(kinds['local-only.txt'], 'local-only')
assert.equal(kinds['remote-only.txt'], 'remote-only')
assert.equal(kinds['size-diff.txt'], 'different')
assert.equal(kinds['conflict.txt'], 'different')
assert.equal(kinds['type-mismatch'], 'type-mismatch')
assert.ok(!('mtime-only.txt' in kinds), 'identical content with different mtime must be same')
assert.equal(diff.stats.localOnly, 3, 'local-only.txt plus the src subtree')
assert.equal(diff.stats.remoteOnly, 3, 'remote-only.txt, remote-dir/keep.txt and the file inside the type-mismatch dir')

/* ------------------------------------------------------------------ */
/* 2. plan/apply round trips (push + pull)                            */
/* ------------------------------------------------------------------ */

for (const direction of ['push', 'pull']) {
  await setupFixtures()
  const current = await collectTrees({ localRoot, remote, excludes, maxEntries: 1000 })
  const currentDiff = await diffTrees({ ...current, remote, localRoot })
  const plan = buildPlan(currentDiff.entries, direction, { deleteExtras: true, backup: true })
  const text = describePlan(plan, { lang: 'zh' })
  assert.ok(text.lines.length > 0)
  const result = await applyPlan({ plan, remote, localRoot, remoteDir: '/srv/app' })
  assert.ok(result.ok, `${direction} apply failed: ${JSON.stringify(result.failed)}`)
  const after = await collectTrees({ localRoot, remote, excludes, maxEntries: 1000 })
  const afterDiff = await diffTrees({ ...after, remote, localRoot })
  const remaining = afterDiff.entries.filter(
    (entry) => entry.kind !== 'type-mismatch' && !entry.path.startsWith('type-mismatch/'),
  )
  assert.deepEqual(remaining, [], `${direction} left unexpected diffs: ${JSON.stringify(remaining)}`)
  assert.ok(result.backupDir, 'expected backup dir')
  if (direction === 'push') {
    assert.ok((await readdir(remoteRoot)).includes(BACKUP_DIR_NAME), 'push must back up the remote target')
    assert.equal(await exists('remote-only.txt', remoteRoot), false, 'push must delete remote-only file')
    assert.equal(await readFile(path.join(remoteRoot, 'conflict.txt'), 'utf8'), 'local conflict')
  } else {
    assert.equal(await exists('remote-only.txt', localRoot), true, 'pull must create remote-only file locally')
    assert.equal(await readFile(path.join(localRoot, 'conflict.txt'), 'utf8'), 'remote conflict!')
    assert.equal(await readFile(path.join(localRoot, 'size-diff.txt'), 'utf8'), 'remote-version-longer')
  }
}

/* ------------------------------------------------------------------ */
/* 3. deleteExtras disabled: target-only files are preserved          */
/* ------------------------------------------------------------------ */

await setupFixtures()
{
  const current = await collectTrees({ localRoot, remote, excludes, maxEntries: 1000 })
  const currentDiff = await diffTrees({ ...current, remote, localRoot })
  const plan = buildPlan(currentDiff.entries, 'push', { deleteExtras: false, backup: true })
  assert.ok(plan.summary.skip >= 2)
  await applyPlan({ plan, remote, localRoot, remoteDir: '/srv/app' })
  assert.equal(await exists('remote-only.txt', remoteRoot), true)
}

/* ------------------------------------------------------------------ */
/* 4. excludes                                                         */
/* ------------------------------------------------------------------ */

await write('node_modules/pkg/index.js', 'x')
await write('.git/config', 'x')
const filtered = await walkLocalTree(localRoot, { excludes })
assert.ok(![...filtered.entries.keys()].some((rel) => rel.startsWith('node_modules/')))
assert.ok(![...filtered.entries.keys()].some((rel) => rel.startsWith('.git/')))
assert.equal(isExcluded('node_modules/a.js', excludes), true)
assert.equal(isExcluded('src/node_modules/a.js', excludes), true)
assert.equal(isExcluded('src/app.js', excludes), false)

/* ------------------------------------------------------------------ */
/* 5. buildPlan: deleteExtras default is enabled, explicit off wins   */
/* ------------------------------------------------------------------ */

await setupFixtures()
{
  const current = await collectTrees({ localRoot, remote, excludes, maxEntries: 1000 })
  const currentDiff = await diffTrees({ ...current, remote, localRoot })
  const planDefault = buildPlan(currentDiff.entries, 'push')
  assert.equal(planDefault.deleteExtras, true, 'buildPlan default must be deleteExtras=true')
  assert.equal(planDefault.backup, true)
  assert.ok(planDefault.summary.delete >= 1)
  const planOff = buildPlan(currentDiff.entries, 'push', { deleteExtras: false })
  assert.equal(planOff.deleteExtras, false)
  assert.equal(planOff.summary.delete, 0)
  assert.ok(planOff.summary.skip >= 1)
}

/* ------------------------------------------------------------------ */
/* 6. applyPlan: one backup stamp shared by the whole batch           */
/* ------------------------------------------------------------------ */

await setupFixtures()
{
  const backupCalls = []
  const recorder = fakeRemote(remoteRoot)
  const realBackup = recorder.backupFile.bind(recorder)
  recorder.backupFile = async (rel, base, signal) => {
    backupCalls.push(base)
    return realBackup(rel, base, signal)
  }
  const current = await collectTrees({ localRoot, remote: recorder, excludes, maxEntries: 1000 })
  const currentDiff = await diffTrees({ ...current, remote: recorder, localRoot })
  const plan = buildPlan(currentDiff.entries, 'push', { deleteExtras: true, backup: true })
  const result = await applyPlan({ plan, remote: recorder, localRoot, remoteDir: '/srv/app' })
  assert.ok(result.ok, JSON.stringify(result.failed))
  assert.ok(backupCalls.length >= 2, `expected several backups, got ${backupCalls.length}`)
  const stamps = backupCalls.map((base) => base.split('/').pop())
  assert.equal(new Set(stamps).size, 1, 'one backup stamp per applyPlan batch')
  assert.match(stamps[0], BACKUP_STAMP_RE)
  assert.equal(result.backupDir, `/srv/app/${BACKUP_DIR_NAME}/${stamps[0]}`)
  assert.equal(result.backedUp, backupCalls.length)
}

/* ------------------------------------------------------------------ */
/* 7. applyPlan abort: partial result instead of a thrown error       */
/* ------------------------------------------------------------------ */

{
  const abortLocal = path.join(work, 'abort-local')
  const abortRemote = path.join(work, 'abort-remote')
  await rm(abortLocal, { recursive: true, force: true })
  await rm(abortRemote, { recursive: true, force: true })
  await mkdir(abortLocal, { recursive: true })
  await mkdir(abortRemote, { recursive: true })
  for (let index = 1; index <= 6; index += 1) await write(`f${index}.txt`, `payload ${index}`, abortLocal)
  const abortRemoteAdapter = fakeRemote(abortRemote)
  const current = await collectTrees({ localRoot: abortLocal, remote: abortRemoteAdapter, excludes, maxEntries: 100 })
  const currentDiff = await diffTrees({ ...current, remote: abortRemoteAdapter, localRoot: abortLocal })
  const plan = buildPlan(currentDiff.entries, 'push', { deleteExtras: true, backup: true })
  assert.equal(plan.summary.create, 6)

  // Abort at an action boundary (after the 2nd applied action).
  const boundary = new AbortController()
  const boundaryResult = await applyPlan({
    plan,
    remote: abortRemoteAdapter,
    localRoot: abortLocal,
    remoteDir: '/srv/app',
    signal: boundary.signal,
    onProgress: ({ index }) => {
      if (index === 2) boundary.abort()
    },
  })
  assert.equal(boundaryResult.ok, false)
  assert.equal(boundaryResult.aborted, true)
  assert.equal(boundaryResult.applied, 2, 'only actions before the abort boundary are applied')
  assert.deepEqual(boundaryResult.failed, [])
  assert.equal(await exists('f1.txt', abortRemote), true)
  assert.equal(await exists('f2.txt', abortRemote), true)
  assert.equal(await exists('f3.txt', abortRemote), false)

  // Abort inside an in-flight transport call: no failure entry, flags set.
  const inflight = new AbortController()
  const inflightRemote = fakeRemote(abortRemote)
  let writes = 0
  const realWrite = inflightRemote.writeFile.bind(inflightRemote)
  inflightRemote.writeFile = async (rel, data, signal) => {
    writes += 1
    if (writes === 3) {
      inflight.abort()
      throw Object.assign(new Error('同步已取消'), { name: 'AbortError' })
    }
    return realWrite(rel, data, signal)
  }
  const inflightResult = await applyPlan({
    plan,
    remote: inflightRemote,
    localRoot: abortLocal,
    remoteDir: '/srv/app',
    signal: inflight.signal,
  })
  assert.equal(inflightResult.ok, false)
  assert.equal(inflightResult.aborted, true)
  assert.equal(inflightResult.applied, 2)
  assert.deepEqual(inflightResult.failed, [], 'an in-flight abort is not a failed action')
}

/* ------------------------------------------------------------------ */
/* 8. pushSingleFile: backupBase reuse + fresh stamp fallback         */
/* ------------------------------------------------------------------ */

{
  const localRoot2 = path.join(work, 'single-local')
  const remoteRoot2 = path.join(work, 'single-remote')
  await mkdir(localRoot2, { recursive: true })
  await mkdir(remoteRoot2, { recursive: true })
  await write('shared.txt', 'version two', localRoot2)
  await write('shared.txt', 'version one', remoteRoot2)
  const adapter = fakeRemote(remoteRoot2)
  const bases = []
  const realBackup = adapter.backupFile.bind(adapter)
  adapter.backupFile = async (rel, base, signal) => {
    bases.push(base)
    return realBackup(rel, base, signal)
  }
  const batchBase = `/srv/app/${BACKUP_DIR_NAME}/2026-01-02T03-04-05-006Z`
  const first = await pushSingleFile({ localRoot: localRoot2, rel: 'shared.txt', remote: adapter, remoteDir: '/srv/app', backupBase: batchBase })
  assert.equal(first.action, 'overwrite')
  assert.equal(first.backedUp, true)
  const second = await pushSingleFile({ localRoot: localRoot2, rel: 'shared.txt', remote: adapter, remoteDir: '/srv/app', backupBase: batchBase })
  assert.equal(second.action, 'overwrite')
  assert.equal(bases.length, 2)
  assert.equal(bases[0], batchBase)
  assert.equal(bases[1], batchBase, 'auto-sync batch must reuse one backupBase for every file')
  assert.equal(await readFile(path.join(remoteRoot2, 'shared.txt'), 'utf8'), 'version two')

  // Without backupBase a fresh ISO-stamp directory is used (v1.0 behavior).
  await write('shared.txt', 'version three', localRoot2)
  const third = await pushSingleFile({ localRoot: localRoot2, rel: 'shared.txt', remote: adapter, remoteDir: '/srv/app' })
  assert.equal(third.action, 'overwrite')
  assert.equal(bases.length, 3)
  assert.match(bases[2], new RegExp(`/${BACKUP_DIR_NAME}/${BACKUP_STAMP_RE.source.slice(1, -1)}`))
  assert.match(backupStamp(), BACKUP_STAMP_RE)

  // Missing local file is reported as skipped, not an exception.
  const skipped = await pushSingleFile({ localRoot: localRoot2, rel: 'missing.txt', remote: adapter, remoteDir: '/srv/app' })
  assert.deepEqual(skipped, { rel: 'missing.txt', action: 'skipped', reason: 'missing' })
}

/* ------------------------------------------------------------------ */
/* 9. excludes + config normalization (store contract A)              */
/* ------------------------------------------------------------------ */

{
  const normalized = normalizeExcludes([' .git ', './data/', 'data\\sub', 'data/sub/', '/abs', '', 'dup', 'dup', 'a//b', 'x/', 'x'])
  assert.deepEqual(normalized.excludes, ['.git', 'data', 'data/sub', 'abs', 'dup', 'a/b', 'x'])
  assert.equal(normalized.truncated, false)
  const overflow = normalizeExcludes(Array.from({ length: 201 }, (_, index) => `p${index}`))
  assert.equal(overflow.excludes.length, 200)
  assert.equal(overflow.truncated, true)

  const defaults = defaultConfig('ws-default', '/tmp/ws')
  assert.equal(defaults.manualDeleteExtras, false)
  assert.equal(defaults.startupCheck, true)
  assert.equal(defaults.backupKeep, 20)
  assert.equal(defaults.maxEntries, 20000)

  const config = normalizeConfig('ws-normalized', '/tmp/ws', {
    excludes: [' .git ', './data/', 'data\\sub'],
    backupKeep: 9999,
    startupCheck: false,
    manualDeleteExtras: true,
    maxEntries: 50,
  })
  assert.deepEqual(config.excludes, ['.git', 'data', 'data/sub'])
  assert.equal(config.backupKeep, 500, 'backupKeep is clamped to 500')
  assert.equal(config.startupCheck, false)
  assert.equal(config.manualDeleteExtras, true)
  assert.equal(config.maxEntries, 20000, 'values below 100 are rejected, not clamped')

  // saveConfig persists normalized excludes and surfaces excludesTruncated.
  const saved = await saveConfig('ws-store', '/tmp/ws-store', { excludes: [' ./a/ ', 'b\\c'], startupCheck: false, backupKeep: 3 })
  assert.deepEqual(saved.excludes, ['a', 'b/c'])
  assert.equal(saved.startupCheck, false)
  assert.equal(saved.backupKeep, 3)
  const reread = await getConfig('ws-store')
  assert.deepEqual(reread.excludes, ['a', 'b/c'])
  const truncated = await saveConfig('ws-store', '/tmp/ws-store', {
    excludes: Array.from({ length: 201 }, (_, index) => `e${index}`),
  })
  assert.equal(truncated.excludes.length, 200)
  assert.equal(truncated.excludesTruncated, true)
  assert.equal((await getConfig('ws-store')).excludesTruncated, true)
}

/* ------------------------------------------------------------------ */
/* 10. withLock: wait timeout, abort, waiting-lock phase, release     */
/* ------------------------------------------------------------------ */

{
  const app = new RemoteSyncApp({}, {})
  const lockWs = 'lock-workspace'
  let releaseHold = null
  const held = app.withLock(lockWs, () => new Promise((resolve) => {
    releaseHold = resolve
  }))
  await new Promise((resolve) => setTimeout(resolve, 30))

  await assert.rejects(
    app.withLock(lockWs, async () => {}, { waitMs: 80 }),
    (error) => {
      assert.equal(error.code, 'BUSY')
      assert.match(error.message, /正在等待/)
      assert.equal(error.details?.retryable, true)
      assert.equal(error.details?.timeout, true)
      assert.equal(error.details?.waitingFor, 'auto-sync')
      return true
    },
    'withLock must reject BUSY on wait timeout',
  )

  const controller = new AbortController()
  const abortedWait = app.withLock(lockWs, async () => {}, { waitMs: 5000, signal: controller.signal })
  setTimeout(() => controller.abort(), 30)
  await assert.rejects(
    abortedWait,
    (error) => {
      assert.equal(error.code, 'BUSY')
      assert.equal(error.details?.aborted, true)
      assert.equal(error.details?.retryable, true)
      return true
    },
    'withLock must reject BUSY when the wait is aborted',
  )

  const operation = app._createOperation({ workspaceId: lockWs, kind: 'manual-sync', direction: 'push' })
  const waiting = app.withLock(lockWs, async () => 'acquired', { waitMs: 5000, meta: { operation } })
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(operation.phase, 'waiting-lock')
  assert.equal(operation.waiting, true, 'operation waiting flag must be visible to status()')

  releaseHold()
  assert.equal(await waiting, 'acquired')
  assert.equal(operation.waiting, false)
  assert.equal(operation.phase, 'connect', 'phase leaves waiting-lock once the lock is acquired')
  await held

  assert.equal(await app.withLock(lockWs, async () => 42), 42, 'lock must be released after use')
  app._finishOperation(operation)
}

/* ------------------------------------------------------------------ */
/* 11. backup retention: only ISO-stamp dirs, keep newest N           */
/* ------------------------------------------------------------------ */

{
  const retentionRoot = path.join(work, 'retention')
  const backupRoot = path.join(retentionRoot, BACKUP_DIR_NAME)
  await mkdir(backupRoot, { recursive: true })
  const stamps = [
    '2026-01-01T00-00-00-000Z',
    '2026-01-02T00-00-00-000Z',
    '2026-01-03T00-00-00-000Z',
    '2026-01-04T00-00-00-000Z',
    '2026-01-05T00-00-00-000Z',
  ]
  for (const stamp of stamps) {
    await mkdir(path.join(backupRoot, stamp), { recursive: true })
    await writeFile(path.join(backupRoot, stamp, 'marker.txt'), stamp)
  }
  await mkdir(path.join(backupRoot, 'user-created-folder'), { recursive: true })

  const cleanup = await cleanupLocalBackups(retentionRoot, 2)
  assert.equal(cleanup.deleted, 3)
  assert.equal(cleanup.kept, 2)
  const remaining = (await readdir(backupRoot)).sort()
  assert.deepEqual(remaining, [stamps[3], stamps[4], 'user-created-folder'].sort())
  assert.match(path.basename(backupDirFor(retentionRoot)), BACKUP_STAMP_RE)

  // backupKeep=0 means "never clean up".
  const zero = await cleanupLocalBackups(retentionRoot, 0)
  assert.deepEqual({ deleted: zero.deleted, kept: zero.kept }, { deleted: 0, kept: 0 })
  assert.deepEqual((await readdir(backupRoot)).sort(), remaining)
}

/* ------------------------------------------------------------------ */
/* 12. A1: an incomplete scan must never plan or run deletes           */
/* ------------------------------------------------------------------ */

await setupFixtures()
{
  const current = await collectTrees({ localRoot, remote, excludes, maxEntries: 1000 })
  assert.equal(current.incomplete, false, 'a complete walk must not be flagged incomplete')
  const currentDiff = await diffTrees({ ...current, remote, localRoot })
  for (const direction of ['push', 'pull']) {
    const plan = buildPlan(currentDiff.entries, direction, { deleteExtras: true, backup: true, scanIncomplete: true })
    assert.equal(plan.scanIncomplete, true, `${direction}: plan must record scanIncomplete`)
    assert.equal(plan.summary.delete, 0, `${direction}: an incomplete scan must not delete files`)
    assert.equal(plan.summary.rmdir, 0, `${direction}: an incomplete scan must not remove dirs`)
    assert.equal(
      plan.actions.some((action) => action.kind === 'delete' || action.kind === 'rmdir'),
      false,
      `${direction}: no destructive action may survive an incomplete scan`,
    )
    assert.ok(plan.summary.blockedDeletes >= 1, `${direction}: blocked deletes must be counted`)
    const blocked = plan.actions.filter((action) => action.reason === 'scan-incomplete')
    assert.equal(blocked.length, plan.summary.blockedDeletes, `${direction}: every blocked delete becomes a skip`)
    assert.ok(blocked.every((action) => action.kind === 'skip'))
    const zh = describePlan(plan, { lang: 'zh' })
    assert.ok(zh.lines.some((line) => line.includes('阻止删除')), 'zh copy must explain blocked deletes')
    const en = describePlan(plan, { lang: 'en' })
    assert.ok(en.lines.some((line) => line.includes('blocked')), 'en copy must explain blocked deletes')
  }
  // Even when a plan is forced through, target-only files must survive.
  const pushPlan = buildPlan(currentDiff.entries, 'push', { deleteExtras: true, backup: true, scanIncomplete: true })
  const result = await applyPlan({ plan: pushPlan, remote, localRoot, remoteDir: '/srv/app' })
  assert.ok(result.ok, `apply of a blocked plan must not fail: ${JSON.stringify(result.failed)}`)
  assert.ok(result.blockedDeletes >= 1, 'applyPlan must surface blockedDeletes')
  assert.equal(result.scanIncomplete, true)
  assert.equal(await exists('remote-only.txt', remoteRoot), true, 'target-only file must survive an incomplete scan')
  assert.equal(await exists('remote-dir/keep.txt', remoteRoot), true, 'target-only dir must survive an incomplete scan')
}

/* ------------------------------------------------------------------ */
/* 13. A2: a failed backup blocks delete/overwrite (fail-closed)       */
/* ------------------------------------------------------------------ */

await setupFixtures()
{
  const recorder = fakeRemote(remoteRoot)
  const realUnlink = recorder.unlink.bind(recorder)
  const unlinked = []
  recorder.unlink = async (rel, signal) => {
    unlinked.push(rel)
    return realUnlink(rel, signal)
  }
  recorder.backupFile = async () => {
    throw new Error('模拟备份失败 EACCES')
  }
  const current = await collectTrees({ localRoot, remote: recorder, excludes, maxEntries: 1000 })
  const currentDiff = await diffTrees({ ...current, remote: recorder, localRoot })
  const plan = buildPlan(currentDiff.entries, 'push', { deleteExtras: true, backup: true })
  assert.ok(plan.summary.delete >= 1, 'fixture must produce deletes')
  assert.ok(plan.summary.overwrite >= 1, 'fixture must produce overwrites')
  const result = await applyPlan({ plan, remote: recorder, localRoot, remoteDir: '/srv/app' })
  assert.equal(result.ok, false, 'a backup failure must make the run not-ok')
  assert.ok(
    result.failed.some((item) => item.code === 'BACKUP_FAILED'),
    `failure must carry code BACKUP_FAILED: ${JSON.stringify(result.failed)}`,
  )
  assert.equal(unlinked.length, 0, 'no delete may run after its backup failed')
  assert.equal(await exists('remote-only.txt', remoteRoot), true, 'target-only file must survive a failed backup')
  assert.equal(
    await readFile(path.join(remoteRoot, 'conflict.txt'), 'utf8'),
    'remote conflict!',
    'overwrite target must keep its content when the backup fails',
  )
}

/* ------------------------------------------------------------------ */
/* 14. A2: pushSingleFile skips the write when its backup fails        */
/* ------------------------------------------------------------------ */

await setupFixtures()
{
  const recorder = fakeRemote(remoteRoot)
  const realWrite = recorder.writeFile.bind(recorder)
  let wrote = 0
  recorder.writeFile = async (rel, data, signal) => {
    wrote += 1
    return realWrite(rel, data, signal)
  }
  recorder.backupFile = async () => {
    throw new Error('磁盘已满')
  }
  const skipped = await pushSingleFile({ localRoot, rel: 'conflict.txt', remote: recorder, remoteDir: '/srv/app' })
  assert.equal(skipped.action, 'skipped')
  assert.equal(skipped.reason, 'backup-failed')
  assert.equal(wrote, 0, 'the remote file must not be overwritten without a backup')
  assert.equal(await readFile(path.join(remoteRoot, 'conflict.txt'), 'utf8'), 'remote conflict!')
}

/* ------------------------------------------------------------------ */
/* 15. A3: local writes are atomic (temp file + rename)                */
/* ------------------------------------------------------------------ */

await setupFixtures()
{
  await writeFile(path.join(localRoot, 'atomic.txt'), 'old-content')
  await writeLocalFile(localRoot, 'atomic.txt', Buffer.from('new-content'))
  assert.equal(await readFile(path.join(localRoot, 'atomic.txt'), 'utf8'), 'new-content')
  assert.deepEqual(
    (await readdir(localRoot)).filter((name) => isReservedTempName(name)),
    [],
    'a successful write must leave no temp file behind',
  )

  // Replacing a directory is impossible; the old target and any sibling must
  // survive untouched and the temp file must be cleaned up.
  await mkdir(path.join(localRoot, 'blocked-target'), { recursive: true })
  await writeFile(path.join(localRoot, 'blocked-target', 'keep.txt'), 'keep')
  await assert.rejects(
    writeLocalFile(localRoot, 'blocked-target', Buffer.from('x')),
    (error) => {
      assert.ok(error?.code, 'the underlying fs error must be preserved')
      return true
    },
    'a write that cannot replace its target must reject',
  )
  assert.equal(await readFile(path.join(localRoot, 'blocked-target', 'keep.txt'), 'utf8'), 'keep')
  assert.deepEqual(
    (await readdir(localRoot)).filter((name) => isReservedTempName(name)),
    [],
    'a failed write must clean up its temp file',
  )
}

/* ------------------------------------------------------------------ */
/* 16. A1: walkers ignore in-flight atomic-write temp files            */
/* ------------------------------------------------------------------ */

await setupFixtures()
{
  const tempName = `half-written.txt${RESERVED_TEMP_SUFFIX}${process.pid}-abcdef`
  await writeFile(path.join(localRoot, tempName), 'partial')
  const walked = await walkLocalTree(localRoot, { excludes })
  assert.equal(
    [...walked.entries.keys()].some((rel) => isReservedTempName(rel)),
    false,
    'temp files must never show up in the tree diff',
  )
  assert.equal(walked.incomplete, false)
  assert.equal(await exists(tempName, localRoot), true, 'the temp file itself is not deleted')
}

/* ------------------------------------------------------------------ */
/* 17. A1: unreadable directories mark the local walk incomplete       */
/* ------------------------------------------------------------------ */

if (process.platform !== 'win32') {
  await setupFixtures()
  const locked = path.join(localRoot, 'locked-dir')
  await mkdir(locked, { recursive: true })
  await writeFile(path.join(locked, 'inner.txt'), 'x')
  await chmod(locked, 0o000)
  try {
    const walked = await walkLocalTree(localRoot, { excludes })
    assert.equal(walked.incomplete, true, 'an unreadable dir must flag the walk incomplete')
    assert.ok(
      walked.warnings.some((line) => line.includes('locked-dir')),
      'the unreadable dir must be reported as a warning',
    )
  } finally {
    await chmod(locked, 0o755).catch(() => {})
  }
}

/* ------------------------------------------------------------------ */
/* 18. DSH 0.4: Workspace.path is replaced by the default environment   */
/* ------------------------------------------------------------------ */

{
  const registry = {
    environments: {
      mainDirectory: (id) => (id === 'env-new' ? localRoot : undefined),
    },
    list: () => [
      { id: 'ws-new', title: '', defaultEnvironmentId: 'env-new', sessionIds: ['s-new'] },
      { id: 'ws-legacy', title: 'Legacy', path: remoteRoot, sessionIds: [] },
    ],
    get: (id) => (id === 'ws-new' ? { id: 'ws-new', title: '', defaultEnvironmentId: 'env-new', sessionIds: ['s-new'] } : undefined),
    resolveByPath: async () => ({ id: 'ws-new', title: '', defaultEnvironmentId: 'env-new', sessionIds: [] }),
  }
  const views = listWorkspaceViews(registry)
  assert.equal(views[0].path, localRoot, '0.4 workspace directory must come from the default environment')
  assert.equal(views[0].title, path.basename(localRoot), 'untitled workspace title falls back to the directory name')
  assert.equal(views[1].path, remoteRoot, 'legacy workspace.path fallback must still work')
  assert.equal(
    workspaceDirectory(registry, { id: 'ws-missing', defaultEnvironmentId: 'unknown' }),
    undefined,
    'missing environments must not throw',
  )
  const ctx = {
    workspaceRegistry: registry,
    agents: { get: () => undefined },
    workingDirectory: { get: () => localRoot },
  }
  const target = await resolveWorkspaceTarget(ctx, { workspaceId: 'ws-new' })
  assert.equal(target.workspacePath, localRoot, 'resolveWorkspaceTarget must return the environment main directory')
  const bySession = await resolveWorkspaceTarget(ctx, { sessionId: 's-new' })
  assert.equal(bySession.workspacePath, localRoot, 'session resolution must use the environment main directory')
}

/* ------------------------------------------------------------------ */
/* 19. Git working-tree changes (Upload Changed Files equivalent)       */
/* ------------------------------------------------------------------ */

{
  const parsed = parseGitStatusPorcelain(' M src/a.js\0?? new file.txt\0R  new-name.js\0old-name.js\0 D removed.txt\0')
  assert.deepEqual(
    parsed.map((entry) => entry.path),
    ['src/a.js', 'new file.txt', 'new-name.js', 'removed.txt'],
    'porcelain -z parsing must keep spaces, skip renamed sources and normalize every change type',
  )
  assert.equal(parsed[0].status, 'M')
  assert.equal(parsed[1].status, '??')
  assert.equal(parsed[2].status, 'R')
  assert.deepEqual(
    parseGitStatusPorcelain(' M sub/a.txt\0 M other/out.txt\0', { prefix: 'sub/' }).map((entry) => entry.path),
    ['a.txt'],
    'a workspace in a repository subdirectory must only get its own workspace-relative paths',
  )

  const repo = path.join(work, 'git-repo')
  const plain = path.join(work, 'not-a-repo')
  await mkdir(repo, { recursive: true })
  await mkdir(plain, { recursive: true })
  let gitAvailable = true
  try {
    const { execFileSync } = await import('node:child_process')
    execFileSync('git', ['init', '-q'], { cwd: repo })
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo })
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo })
    await writeFile(path.join(repo, 'tracked.txt'), 'v1')
    execFileSync('git', ['add', 'tracked.txt'], { cwd: repo })
    execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: repo })
    await writeFile(path.join(repo, 'tracked.txt'), 'v2')
    await writeFile(path.join(repo, 'untracked.txt'), 'new')
    const result = await listGitChangedFiles(repo)
    assert.equal(result.available, true)
    assert.deepEqual(result.entries.map((entry) => entry.path).sort(), ['tracked.txt', 'untracked.txt'])
    // A workspace nested inside the repository only sees changes inside it,
    // reported relative to the workspace (not the repository root).
    const nested = path.join(repo, 'sub')
    await mkdir(nested, { recursive: true })
    await writeFile(path.join(nested, 'inner.txt'), 'inside')
    const nestedResult = await listGitChangedFiles(nested)
    assert.equal(nestedResult.available, true)
    assert.deepEqual(
      nestedResult.entries.map((entry) => entry.path),
      ['inner.txt'],
      'nested workspace must strip the repo prefix and exclude outside changes',
    )
  } catch (error) {
    if (error?.code === 'ENOENT') gitAvailable = false
    else throw error
  }
  if (gitAvailable) {
    const outside = await listGitChangedFiles(plain)
    assert.equal(outside.available, false)
    assert.equal(outside.reason, 'NOT_A_GIT_REPO')
  }
}

/* ------------------------------------------------------------------ */
/* 20. applyPlan starts the watcher suppression window after download   */
/* ------------------------------------------------------------------ */

{
  const root2 = path.join(work, 'apply-local')
  await mkdir(root2, { recursive: true })
  const events = []
  let readFinishedAt = 0
  const plan = {
    direction: 'pull',
    backup: false,
    actions: [{ kind: 'create', target: 'local', path: 'slow.txt' }],
    summary: {},
    scanIncomplete: false,
  }
  const remote = {
    async readFile() {
      await new Promise((resolve) => setTimeout(resolve, 80))
      readFinishedAt = Date.now()
      return Buffer.from('slow payload')
    },
  }
  const result = await applyPlan({
    plan,
    remote,
    localRoot: root2,
    remoteDir: '/remote',
    onLocalMutation: (rel, kind) => events.push({ rel, kind, at: Date.now() }),
  })
  assert.equal(result.ok, true)
  assert.equal(await readFile(path.join(root2, 'slow.txt'), 'utf8'), 'slow payload')
  assert.ok(events.length >= 1)
  assert.ok(
    events[0].at >= readFinishedAt,
    'the suppression TTL must start after a slow remote read, not before it',
  )
  assert.equal(events.at(-1).rel, 'slow.txt')
}

await rm(work, { recursive: true, force: true })
console.log('sync engine unit test: PASS')

/**
 * Local-workspace filesystem helpers used by the sync engine.
 *
 * Relative paths are always POSIX-style (`a/b/c`) so the same strings address
 * both the local workspace and the remote POSIX directory.
 */
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, lstat, mkdir, readFile, readdir, rename, rm, rmdir, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'

export const BACKUP_DIR_NAME = '.dsh-remote-sync-backup'

/**
 * Marker inside the name of the temp file used for atomic writes (local and
 * remote). Tree walkers skip any entry carrying it so a write in flight is
 * never picked up as a diff entry.
 */
export const RESERVED_TEMP_SUFFIX = '.dsh-rws-tmp-'

/** True when a file/directory name belongs to an in-flight atomic write. */
export function isReservedTempName(name) {
  return typeof name === 'string' && name.includes(RESERVED_TEMP_SUFFIX)
}

/**
 * Backup directory names are ISO timestamps with `:`/`.` replaced by `-`, e.g.
 * `2026-10-21T13-05-41-123Z`. Cleanup only ever deletes directories that match
 * this exact pattern, so a user-created folder is never touched.
 */
export const BACKUP_STAMP_RE = new RegExp('^\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}-\\d{3}Z$')

const MAX_BACKUP_COPIES = 20000

function toLocalPath(root, rel) {
  return path.join(root, ...rel.split('/').filter(Boolean))
}

function globToRegExp(pattern) {
  let out = '^'
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index]
    if (char === '*') {
      if (pattern[index + 1] === '*') {
        out += '.*'
        index += 1
      } else {
        out += '[^/]*'
      }
    } else if (char === '?') {
      out += '[^/]'
    } else if ('\\^$.|+()[]{}'.includes(char)) {
      out += `\\${char}`
    } else {
      out += char
    }
  }
  return new RegExp(`${out}$`)
}

/** True when a POSIX relative path matches one of the exclude patterns. */
export function isExcluded(relPath, excludes) {
  if (!relPath) return false
  const segments = relPath.split('/').filter(Boolean)
  const list = Array.isArray(excludes) ? excludes : []
  if (segments.includes(BACKUP_DIR_NAME)) return true
  for (const raw of list) {
    const pattern = String(raw).replace(/^\.?\//, '').replace(/\/+$/, '')
    if (!pattern) continue
    if (pattern.includes('/')) {
      if (globToRegExp(pattern).test(relPath)) return true
    } else {
      const re = globToRegExp(pattern)
      if (segments.some((segment) => re.test(segment))) return true
    }
  }
  return false
}

/**
 * Walk a local directory tree without following symbolic links.
 * Returns a Map<relPath, { type: 'file'|'dir', size, mtimeMs }>.
 *
 * `incomplete` is true when at least one directory/file could not be read
 * (`readdir`/`lstat` failure). Callers must not treat the result as the full
 * tree then — in particular no target-side file may be deleted from it.
 */
export async function walkLocalTree(root, options = {}) {
  const excludes = options.excludes || []
  const maxEntries = Number(options.maxEntries) || 20000
  const signal = options.signal
  const entries = new Map()
  const warnings = []
  let incomplete = false
  const stack = ['']
  while (stack.length > 0) {
    if (signal?.aborted) throw Object.assign(new Error('同步已取消'), { name: 'AbortError' })
    const relDir = stack.pop()
    let dirents
    try {
      dirents = await readdir(toLocalPath(root, relDir), { withFileTypes: true })
    } catch (error) {
      incomplete = true
      warnings.push(`无法读取本地目录 ${relDir || '.'}: ${error.code || error.message}`)
      continue
    }
    for (const dirent of dirents) {
      if (signal?.aborted) throw Object.assign(new Error('同步已取消'), { name: 'AbortError' })
      const rel = relDir ? `${relDir}/${dirent.name}` : dirent.name
      if (isReservedTempName(dirent.name)) continue
      if (isExcluded(rel, excludes)) continue
      if (dirent.isSymbolicLink()) {
        warnings.push(`跳过符号链接 ${rel}`)
        continue
      }
      let info
      try {
        info = await lstat(toLocalPath(root, rel))
      } catch (error) {
        incomplete = true
        warnings.push(`无法读取本地路径 ${rel}: ${error.code || error.message}`)
        continue
      }
      if (info.isDirectory()) {
        entries.set(rel, { type: 'dir', size: 0, mtimeMs: Math.round(info.mtimeMs) })
        stack.push(rel)
      } else if (info.isFile()) {
        entries.set(rel, { type: 'file', size: info.size, mtimeMs: Math.round(info.mtimeMs) })
      }
      if (entries.size > maxEntries) {
        const error = new Error(`本地文件数量超过上限 ${maxEntries}，请调整排除规则或提高配置中的 maxEntries`)
        error.code = 'TOO_MANY_ENTRIES'
        throw error
      }
    }
  }
  return { entries, warnings, incomplete }
}

export async function localStat(root, rel) {
  try {
    const info = await lstat(toLocalPath(root, rel))
    return {
      type: info.isDirectory() ? 'dir' : info.isFile() ? 'file' : 'other',
      size: info.size,
      mtimeMs: Math.round(info.mtimeMs),
    }
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
}

export async function hashLocalFile(root, rel) {
  const hash = createHash('sha256')
  const stream = createReadStream(toLocalPath(root, rel))
  try {
    for await (const chunk of stream) hash.update(chunk)
  } finally {
    stream.destroy()
  }
  return hash.digest('hex')
}

export async function readLocalFile(root, rel, options = {}) {
  const maxBytes = Number(options.maxBytes) || 256 * 1024 * 1024
  const info = await localStat(root, rel)
  if (!info) throw new Error(`本地文件不存在: ${rel}`)
  if (info.type !== 'file') throw new Error(`本地路径不是文件: ${rel}`)
  if (info.size > maxBytes) throw new Error(`本地文件过大 (${info.size} bytes)，上限 ${maxBytes}: ${rel}`)
  return readFile(toLocalPath(root, rel))
}

export async function readLocalText(root, rel, options = {}) {
  const buffer = await readLocalFile(root, rel, options)
  return buffer.toString('utf8')
}

/**
 * Write `data` to `root/rel`. The bytes go to a sibling temp file first and are
 * then `rename`d onto the target, so an interrupted or failed write never
 * leaves a truncated file at the real path (and the old content stays intact).
 */
export async function writeLocalFile(root, rel, data) {
  const target = toLocalPath(root, rel)
  await mkdir(path.dirname(target), { recursive: true })
  const temp = path.join(
    path.dirname(target),
    `${path.basename(target)}${RESERVED_TEMP_SUFFIX}${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
  )
  try {
    await writeFile(temp, data)
    await rename(temp, target)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {})
    throw error
  }
  return target
}

export async function ensureLocalDir(root, rel) {
  await mkdir(toLocalPath(root, rel), { recursive: true })
}

export async function deleteLocalFile(root, rel) {
  try {
    await unlink(toLocalPath(root, rel))
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}

/** Remove a local directory only when it is already empty. */
export async function removeLocalEmptyDir(root, rel) {
  try {
    await rmdir(toLocalPath(root, rel))
    return true
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTEMPTY' || error?.code === 'EEXIST') return false
    throw error
  }
}

/** Copy one local file to a backup directory, preserving its relative path. */
export async function backupLocalFile(root, backupRoot, rel) {
  const source = toLocalPath(root, rel)
  const target = path.join(backupRoot, ...rel.split('/'))
  await mkdir(path.dirname(target), { recursive: true })
  try {
    await copyFile(source, target)
    return target
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
}

export async function backupLocalTree(root, backupRoot, relPaths) {
  let copied = 0
  for (const rel of relPaths.slice(0, MAX_BACKUP_COPIES)) {
    const result = await backupLocalFile(root, backupRoot, rel)
    if (result) copied += 1
  }
  return copied
}

/** Local directory used for pull-side backups of one sync run. */
export function backupDirFor(root) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  return path.join(root, BACKUP_DIR_NAME, stamp)
}

/**
 * Keep only the newest `keep` local backup directories (ISO-stamp names only).
 * Best-effort: individual removal failures are ignored. Returns the counts.
 */
export async function cleanupLocalBackups(root, keep) {
  const limit = Number(keep)
  if (!Number.isInteger(limit) || limit <= 0) return { deleted: 0, kept: 0, total: 0 }
  const backupRoot = path.join(root, BACKUP_DIR_NAME)
  let dirents
  try {
    dirents = await readdir(backupRoot, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return { deleted: 0, kept: 0, total: 0 }
    throw error
  }
  const stamps = dirents
    .filter((dirent) => dirent.isDirectory() && BACKUP_STAMP_RE.test(dirent.name))
    .map((dirent) => dirent.name)
    .sort()
  const excess = stamps.length - limit
  if (excess <= 0) return { deleted: 0, kept: stamps.length, total: stamps.length }
  let deleted = 0
  for (const stamp of stamps.slice(0, excess)) {
    try {
      await rm(path.join(backupRoot, stamp), { recursive: true, force: true })
      deleted += 1
    } catch {
      /* best effort */
    }
  }
  return { deleted, kept: stamps.length - deleted, total: stamps.length }
}

export async function renameLocalFile(root, fromRel, toRel) {
  const target = toLocalPath(root, toRel)
  await mkdir(path.dirname(target), { recursive: true })
  await rename(toLocalPath(root, fromRel), target)
}

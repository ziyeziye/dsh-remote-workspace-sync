/**
 * Runtime-state persistence for the Remote Workspace Sync plugin.
 *
 * Settings live in `config.json` (lib/store.js); this module persists the
 * *runtime* view that used to be lost on every Host restart:
 *
 *   $DSH_HOME/remote-workspace-sync/state.json
 *   {
 *     version: 1,
 *     updatedAt: <ms>,
 *     workspaces: {
 *       [workspaceId]: {
 *         lastSync: { id, ok, aborted, interrupted, at, direction, applied,
 *                     failedCount, warningsCount, backupDir } | null,
 *         health: { lastRunAt, lastSuccessAt, consecutiveFailures, lastError } | null,
 *         lastStartupCheckAt: <ms>,
 *         needsReconcile: boolean,
 *         pending: string[]            // file changes the watcher has not applied yet
 *       }
 *     },
 *     inProgress: null | { workspaceId, kind, direction, phase, startedAt, updatedAt }
 *   }
 *
 * A leftover `inProgress` on load means the Host died mid-operation: the caller
 * marks that workspace `interrupted` so the UI/agent can ask for a re-compare.
 *
 * Reads are corruption-safe (the bad file is renamed, never overwritten
 * silently) and writes are atomic (temp file + rename, 0600). Saves are
 * throttled/merged so a busy watcher cannot turn every filesystem event into a
 * disk write; `flush()` forces the pending revision out.
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { resolveDataDir } from './store.js'

export const STATE_VERSION = 1
export const STATE_FILE_NAME = 'state.json'
/** Coalesce consecutive saves into one write per window. */
export const SAVE_THROTTLE_MS = 500

export function statePath() {
  return path.join(resolveDataDir(), STATE_FILE_NAME)
}

export function emptyState() {
  return { version: STATE_VERSION, updatedAt: 0, workspaces: {}, inProgress: null }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function cloneJson(value, depth = 0) {
  if (depth > 6 || value === null || value === undefined) return null
  if (typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (Array.isArray(value)) return value.slice(0, 2000).map((item) => cloneJson(item, depth + 1))
  if (isPlainObject(value)) {
    const out = {}
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === 'undefined') continue
      out[key] = cloneJson(item, depth + 1)
    }
    return out
  }
  return null
}

function sanitizePending(value) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  const out = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const rel = item.replace(/\\/g, '/').replace(/^\/+/, '').trim()
    if (!rel || seen.has(rel)) continue
    seen.add(rel)
    out.push(rel)
    if (out.length >= 5000) break
  }
  return out
}

function sanitizeWorkspace(entry) {
  const source = isPlainObject(entry) ? entry : {}
  const health = isPlainObject(source.health) ? cloneJson(source.health) : null
  const lastSync = isPlainObject(source.lastSync) ? cloneJson(source.lastSync) : null
  return {
    lastSync,
    health,
    lastStartupCheckAt: Number(source.lastStartupCheckAt) || 0,
    needsReconcile: source.needsReconcile === true,
    pending: sanitizePending(source.pending),
  }
}

/** Normalize anything read from disk (or handed in by tests) into a valid state. */
export function sanitizeState(raw) {
  const state = emptyState()
  if (!isPlainObject(raw)) return state
  state.updatedAt = Number(raw.updatedAt) || 0
  const workspaces = isPlainObject(raw.workspaces) ? raw.workspaces : {}
  for (const [workspaceId, entry] of Object.entries(workspaces)) {
    if (!workspaceId) continue
    state.workspaces[workspaceId] = sanitizeWorkspace(entry)
  }
  if (isPlainObject(raw.inProgress)) {
    const item = raw.inProgress
    if (typeof item.workspaceId === 'string' && item.workspaceId) {
      state.inProgress = {
        workspaceId: item.workspaceId,
        kind: typeof item.kind === 'string' ? item.kind : '',
        direction: typeof item.direction === 'string' ? item.direction : null,
        phase: typeof item.phase === 'string' ? item.phase : '',
        startedAt: Number(item.startedAt) || 0,
        updatedAt: Number(item.updatedAt) || 0,
      }
    }
  }
  return state
}

/**
 * Read `state.json`. A missing file yields empty state; a corrupt one is renamed
 * to `state.json.corrupt-<ts>` (kept for inspection) and also yields empty state.
 */
export async function readStateFile(target = statePath()) {
  let text
  try {
    text = await readFile(target, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return emptyState()
    throw error
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  try {
    return sanitizeState(JSON.parse(text))
  } catch {
    try {
      await rename(target, `${target}.corrupt-${Date.now()}`)
    } catch {
      /* ignore: the next save repairs the file */
    }
    return emptyState()
  }
}

/**
 * Rename with a short retry: on Windows replacing a file that another handle
 * (antivirus, an indexer, a concurrent reader) is touching can fail with
 * EPERM/EACCES/EBUSY for a moment.
 */
async function renameWithRetry(from, to, attempts = 3) {
  for (let index = 1; ; index += 1) {
    try {
      await rename(from, to)
      return
    } catch (error) {
      if (index >= attempts || !['EPERM', 'EACCES', 'EBUSY'].includes(error?.code)) throw error
      await new Promise((resolve) => setTimeout(resolve, 50 * index))
    }
  }
}

/** Write `state` atomically (temp file in the same directory, then rename). */
export async function writeStateFile(state, target = statePath()) {
  const body = `${JSON.stringify(sanitizeState(state), null, 2)}\n`
  const dir = path.dirname(target)
  await mkdir(dir, { recursive: true })
  const temp = path.join(dir, `${STATE_FILE_NAME}.${process.pid}.${Date.now()}.tmp`)
  try {
    await writeFile(temp, body, { encoding: 'utf8', mode: 0o600 })
    await renameWithRetry(temp, target)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {})
    throw error
  }
}

/**
 * Throttled, failure-tolerant writer used by the app. `save()` merges calls
 * into at most one write per `throttleMs`; errors are reported through `warn`
 * and never propagate into the sync path.
 */
export class StateStore {
  constructor(options = {}) {
    this.target = options.path || statePath()
    this.throttleMs = Number.isFinite(Number(options.throttleMs)) ? Number(options.throttleMs) : SAVE_THROTTLE_MS
    this.warn = typeof options.warn === 'function' ? options.warn : null
    this.timer = null
    this.pending = null
    this.writing = Promise.resolve()
    this.lastError = null
    this.savedAt = 0
  }

  async load() {
    try {
      const state = await readStateFile(this.target)
      this.savedAt = state.updatedAt || 0
      return state
    } catch (error) {
      this.lastError = error
      this.warn?.(`读取运行态失败（已忽略）: ${error?.message || error}`)
      return emptyState()
    }
  }

  /** Queue `state` for persistence; the newest call within a window wins. */
  save(state) {
    this.pending = state
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.flush()
    }, this.throttleMs)
    // Never keep the Host process alive just to persist telemetry.
    this.timer.unref?.()
  }

  /** Write the pending revision now and wait for any in-flight write to land. */
  async flush() {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (this.pending) {
      const state = this.pending
      this.pending = null
      state.updatedAt = Date.now()
      this.writing = this.writing
        .then(() => writeStateFile(state, this.target))
        .then(() => {
          this.savedAt = state.updatedAt
          this.lastError = null
        })
        .catch((error) => {
          this.lastError = error
          this.warn?.(`保存运行态失败（已忽略）: ${error?.message || error}`)
        })
    }
    await this.writing
  }

  async dispose() {
    await this.flush()
  }
}

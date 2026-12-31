/**
 * Application service for the Remote Workspace Sync plugin.
 *
 * Owns the operations shared by the authenticated HTTP routes and the agent
 * tools: server profiles, per-workspace sync settings, connection pooling,
 * tree comparison, sync execution, auto-sync watchers and the per-session
 * mismatch notice.
 *
 * Configuration model (v2):
 *   server profile  — host/port/username/auth/key path + secrets, reusable
 *   workspace config — serverId + remoteDir + excludes + auto-sync/backup flags
 */
import { createHash, randomUUID } from 'node:crypto'
import { watch } from 'node:fs'
import { readFile as readFileAsync } from 'node:fs/promises'
import path from 'node:path'
import {
  listConfigs,
  getConfig,
  saveConfig,
  deleteConfig,
  sanitizeConfig,
  normalizeConfig,
  defaultConfig,
  getKnownHost,
  listServers,
  getServer,
  saveServer as storeSaveServer,
  deleteServer as storeDeleteServer,
  serverUsage,
  sanitizeServer,
  normalizeServer,
  storageInfo,
} from './store.js'
import {
  readSecrets,
  readLegacySecrets,
  writeSecrets,
  hasSecret,
  clearSecrets,
  migrateLegacySecrets,
} from './secrets.js'
import { RemoteConnection, HostKeyChangedError, retrustHost, withTimeout } from './remote.js'
import {
  walkLocalTree,
  localStat,
  isExcluded,
  readLocalFile,
  writeLocalFile,
  deleteLocalFile,
  backupLocalFile,
  backupDirFor,
  hashLocalFile,
  cleanupLocalBackups,
  isReservedTempName,
  BACKUP_DIR_NAME,
  BACKUP_STAMP_RE,
} from './local.js'
import { diffTrees, buildPlan, describePlan, applyPlan, pushSingleFile, backupStamp, MTIME_TOLERANCE_MS } from './sync.js'
import { diffText, isBinaryBuffer } from './filediff.js'
import { resolveWorkspaceTarget, listWorkspaceViews, workspaceDirectory } from './workspaces.js'
import { StateStore, STATE_VERSION } from './state.js'
import { listGitChangedFiles } from './git.js'

const AUTO_SYNC_MAX_BYTES = 20 * 1024 * 1024
const SYNC_MAX_FILE_BYTES = 512 * 1024 * 1024
const DIFF_CACHE_MS = 15000
const LOCK_WAIT_MS = 90000
const STARTUP_CHECK_TIMEOUT_MS = 180000
const STARTUP_CHECK_CACHE_MS = 120000
const AUTO_SYNC_DEBOUNCE_MS = 900
const AUTO_SYNC_MAX_WAIT_MS = 5000
const AUTO_SYNC_BATCH_FILES = 100
const AUTO_SYNC_BATCH_BYTES = 64 * 1024 * 1024
const AUTO_SYNC_BACKOFF_MS = [1000, 2000, 5000, 10000, 30000, 60000]
/**
 * Hard ceiling on one auto-sync batch. The batch holds the workspace write
 * lock, so a transport that stops answering must never keep that lock forever:
 * at the deadline the batch is aborted (in-flight SFTP calls reject on the
 * signal), unfinished paths go back to the queue and the lock is released.
 */
const AUTO_SYNC_BATCH_DEADLINE_MS = 10 * 60 * 1000
const AUTO_SYNC_WATCHER_BACKOFF_MS = [1000, 5000, 30000]
const AUTO_SYNC_WATCHER_MAX_RESTARTS = 3
const BACKUP_CLEANUP_MIN_INTERVAL_MS = 10 * 60 * 1000
const OPERATION_RETENTION_MS = 10 * 60 * 1000
const OPERATION_HARD_CAP = 200
/** Delay before the post-restart reconcile so it never slows Host startup. */
const STARTUP_RECONCILE_DELAY_MS = 2000
/** Never enqueue more than this many files in one reconcile round. */
const STARTUP_RECONCILE_MAX_FILES = 100
/** Probe budget used to decide whether a timed-out connection is really dead. */
const CONNECTION_PROBE_TIMEOUT_MS = 5000

export class AppError extends Error {
  constructor(code, message, details) {
    super(message)
    this.name = 'AppError'
    this.code = code
    if (details !== undefined) this.details = details
  }
}

function isAbortError(error) {
  return error?.name === 'AbortError' || error?.code === 'ABORTED'
}

/**
 * "Real" differences for the session-start notice (Lead ruling v1.1):
 * every diff entry except unverified mtime-only candidates. That keeps
 * local-only / remote-only / directory / type-mismatch differences (the ones
 * users most need to act on) while filtering mtime false positives.
 */
function isRealDifferenceEntry(entry) {
  if (!entry) return false
  if (entry.hashUnavailable) return false
  if (entry.kind === 'different' && entry.reason === 'mtime') return false
  return true
}

/**
 * Only transport-level failures may destroy the shared per-workspace
 * connection. Business errors, ENOENT and user aborts must never close a
 * connection another operation may be using.
 */
const CONNECTION_ERROR_CODES = new Set([
  'SSH_CONNECT_FAILED',
  'SSH_TIMEOUT',
  'SSH_HANDSHAKE',
  'SSH_AUTH_FAILED',
  'SSH_CLOSED',
  'SFTP_FAILED',
  'SFTP_TIMEOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'ETIMEDOUT',
  'EPIPE',
  'ENETUNREACH',
  'ENETDOWN',
  'EHOSTUNREACH',
  'EHOSTDOWN',
])

function isConnectionError(error) {
  if (!error || isAbortError(error)) return false
  const code = String(error.code || '')
  if (CONNECTION_ERROR_CODES.has(code)) return true
  if (code.startsWith('SSH_') || code.startsWith('SFTP_')) return true
  const message = String(error.message || '')
  // A dead SFTP session (connection.sftp === null) surfaces as a TypeError from
  // the ssh2 call path; treat it as a connection-level failure, not a bug.
  if (error instanceof TypeError && /cannot read propert(y|ies) of (null|undefined)/i.test(message)) return true
  return /keepalive|handshake|socket hang up|no response from server|connection lost|connection reset|连接已断开/i.test(message)
}

/** Combine several abort signals into one (Node 20 compatible). */
function combineSignals(signals) {
  const list = signals.filter((signal) => signal && typeof signal.addEventListener === 'function')
  if (list.length === 0) return undefined
  if (list.length === 1) return list[0]
  const controller = new AbortController()
  const onAbort = () => {
    for (const signal of list) signal.removeEventListener('abort', onAbort)
    controller.abort()
  }
  for (const signal of list) {
    if (signal.aborted) {
      onAbort()
      break
    }
    signal.addEventListener('abort', onAbort, { once: true })
  }
  return controller.signal
}

function formatClock(timestamp) {
  const date = new Date(timestamp)
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const seconds = String(date.getSeconds()).padStart(2, '0')
  return `${hours}:${minutes}:${seconds}`
}

/**
 * Collapse an accidentally repeated message prefix, e.g.
 * "SSH 连接失败: SSH 连接失败: connect ECONNREFUSED" -> "SSH 连接失败: connect ECONNREFUSED".
 */
function dedupeMessagePrefix(text) {
  let value = typeof text === 'string' ? text : String(text ?? '')
  const index = value.indexOf(': ')
  if (index <= 0) return value
  const prefix = value.slice(0, index + 2)
  while (value.startsWith(prefix + prefix)) value = prefix + value.slice((prefix + prefix).length)
  return value
}

function workspaceTitle(workspace, registry) {
  return workspace?.title || workspaceDirectory(registry, workspace) || workspace?.id || ''
}

function serverLabel(server) {
  if (!server) return ''
  if (server.name) return server.name
  return `${server.username || '?'}@${server.host || '?'}:${Number(server.port) || 22}`
}

function normalizeRelPath(value) {
  const raw = String(value || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
  if (!raw) throw new AppError('INVALID_ARGUMENT', '缺少文件路径')
  const normalized = path.posix.normalize(raw)
  if (!normalized || normalized === '.' || normalized.startsWith('..') || normalized.startsWith('/')) {
    throw new AppError('INVALID_ARGUMENT', `无效的文件路径: ${value}`)
  }
  return normalized
}

function fileSummary(info) {
  if (!info) return { exists: false, type: null, size: 0, mtimeMs: 0 }
  return { exists: true, type: info.type, size: info.size, mtimeMs: info.mtimeMs }
}

function legacyServerFor(workspaceId, config) {
  if (!config || !config.host || !config.username) return null
  return {
    version: 2,
    id: `legacy:${workspaceId}`,
    name: `${config.username}@${config.host}`,
    host: config.host,
    port: Number(config.port) || 22,
    username: config.username,
    authType: config.authType || 'password',
    keyPath: config.keyPath || '',
    hostKeyPolicy: config.hostKeyPolicy || 'tofu',
    createdAt: '',
    updatedAt: config.updatedAt || '',
    legacy: true,
  }
}

function isConfigured(config, server) {
  return Boolean(config && config.remoteDir && server && server.host && server.username)
}

function effectiveConfig(workspaceConfig, server) {
  return {
    host: server.host,
    port: Number(server.port) || 22,
    username: server.username,
    authType: server.authType || 'password',
    keyPath: server.keyPath || '',
    hostKeyPolicy: server.hostKeyPolicy || 'tofu',
    remoteDir: workspaceConfig.remoteDir || '',
    excludes: workspaceConfig.excludes || [],
    autoSync: Boolean(workspaceConfig.autoSync),
    autoSyncDeletes: Boolean(workspaceConfig.autoSyncDeletes),
    manualDeleteExtras: Boolean(workspaceConfig.manualDeleteExtras),
    startupCheck: workspaceConfig.startupCheck !== false,
    backupKeep: Number.isInteger(Number(workspaceConfig.backupKeep)) ? Number(workspaceConfig.backupKeep) : 20,
    backup: workspaceConfig.backup !== false,
    allowExec: workspaceConfig.allowExec !== false,
    maxEntries: workspaceConfig.maxEntries || 20000,
    workspaceId: workspaceConfig.workspaceId,
    serverId: server.id,
  }
}

/** Stored configs may predate v1.1 fields; always merge them over defaults. */
function configWithDefaults(workspaceConfig) {
  if (!workspaceConfig) return null
  return { ...defaultConfig(workspaceConfig.workspaceId, workspaceConfig.workspacePath), ...workspaceConfig }
}

function hashSecrets(secrets) {
  return createHash('sha256')
    .update(JSON.stringify({ password: secrets.password || '', passphrase: secrets.passphrase || '' }))
    .digest('hex')
}

function publicPlan(plan) {
  return {
    direction: plan.direction,
    deleteExtras: plan.deleteExtras,
    backup: plan.backup,
    summary: plan.summary,
    actions: plan.actions.slice(0, 1000),
    truncated: Math.max(0, plan.actions.length - 1000),
  }
}

function planDescriptions(plan, remoteDir) {
  return {
    zh: describePlan(plan, { lang: 'zh', remoteDir }),
    en: describePlan(plan, { lang: 'en', remoteDir }),
  }
}

/** JSON-safe copy for runtime-state snapshots (drops functions/cycles). */
function jsonStateSafe(value) {
  if (value === null || value === undefined) return null
  try {
    const text = JSON.stringify(value)
    if (typeof text !== 'string') return null
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

export class RemoteSyncApp {
  /**
   * @param {import('@deepseek-ai/cordis').Context} ctx
   * @param {object} options plugin row config
   */
  constructor(ctx, options = {}) {
    this.ctx = ctx
    this.options = options
    this.connections = new Map()
    this.diffCache = new Map()
    this.locks = new Map()
    this.watchers = new Map()
    this.watcherStarts = new Map()
    this.checkedSessions = new Set()
    this.lastNotices = new Map()
    this.lastAutoSync = new Map()
    this.autoSyncHealth = new Map()
    this.backupCleanupAt = new Map()
    this.lastStartupChecks = new Map()
    this.lastSyncResults = new Map()
    this.operations = new Map()
    this.activity = new Map()
    this.agentChecksActive = 0
    this.migrated = false
    this.disposed = false
    const deadline = Number(options.autoSyncBatchDeadlineMs)
    this.autoSyncBatchDeadlineMs = Number.isFinite(deadline) && deadline > 0 ? Math.max(50, deadline) : AUTO_SYNC_BATCH_DEADLINE_MS
    // Runtime state that used to die with the Host process (v1.2 B3).
    this.stateStore = options.stateStore || new StateStore({ path: options.statePath, warn: (message) => this.warn(message) })
    this.stateLoaded = false
    this.state = null
    this.reconcileNeeded = new Set()
    this.recoveredPending = new Map()
    this.watcherRestarts = new Map()
    this.reconcileTimer = null
    // Local paths this plugin is writing itself (pull/accept-remote/merge).
    // Events on those exact paths are our own echo, not user edits, and must
    // not be pushed back to the server by auto-sync.
    this.suppressedWatcherEvents = new Map()
  }

  /* ------------------------------------------------------------------ */
  /* runtime state persistence (B3)                                     */
  /* ------------------------------------------------------------------ */

  /**
   * Restore the runtime view from `state.json`: last sync result, auto-sync
   * health, startup-check timestamps, unapplied watcher changes and an
   * interrupted-operation marker. Called once from `start()`.
   */
  async hydrateState() {
    if (this.stateLoaded) return
    this.stateLoaded = true
    const state = await this.stateStore.load()
    this.state = state
    for (const [workspaceId, entry] of Object.entries(state.workspaces || {})) {
      if (!workspaceId) continue
      if (entry.lastSync) this.lastSyncResults.set(workspaceId, entry.lastSync)
      if (entry.health) this.autoSyncHealth.set(workspaceId, { ...entry.health })
      if (entry.lastStartupCheckAt) this.lastStartupChecks.set(workspaceId, entry.lastStartupCheckAt)
      if (entry.needsReconcile) this.reconcileNeeded.add(workspaceId)
      if (entry.pending?.length) this.recoveredPending.set(workspaceId, entry.pending.slice())
    }
    const interrupted = state.inProgress
    if (interrupted?.workspaceId) {
      const workspaceId = interrupted.workspaceId
      const previous = this.lastSyncResults.get(workspaceId)
      const record =
        previous && typeof previous === 'object'
          ? previous
          : { id: null, direction: interrupted.direction || null, applied: 0, failed: [], warnings: [], backupDir: null, at: 0 }
      record.interrupted = true
      record.ok = false
      this.lastSyncResults.set(workspaceId, record)
      this.reconcileNeeded.add(workspaceId)
      this.warn(`上次运行在「${interrupted.kind || '同步'}」阶段中断（工作区 ${workspaceId}），已标记需要重新对账`)
      this.state.inProgress = null
    }
    this.persistState()
  }

  /** Snapshot of everything worth surviving a Host restart. */
  snapshotState() {
    const workspaceIds = new Set([
      ...this.lastSyncResults.keys(),
      ...this.autoSyncHealth.keys(),
      ...this.lastStartupChecks.keys(),
      ...this.reconcileNeeded,
      ...this.recoveredPending.keys(),
      ...this.watchers.keys(),
    ])
    const workspaces = {}
    for (const workspaceId of workspaceIds) {
      if (!workspaceId) continue
      workspaces[workspaceId] = {
        lastSync: jsonStateSafe(this.lastSyncResults.get(workspaceId)),
        health: jsonStateSafe(this.autoSyncHealth.get(workspaceId)),
        lastStartupCheckAt: Number(this.lastStartupChecks.get(workspaceId)) || 0,
        needsReconcile: this.reconcileNeeded.has(workspaceId),
        pending: this._pendingPaths(workspaceId),
      }
    }
    return {
      version: STATE_VERSION,
      updatedAt: Date.now(),
      workspaces,
      inProgress: this._currentInProgress(),
    }
  }

  _pendingPaths(workspaceId) {
    const watcherState = this.watchers.get(workspaceId)
    if (watcherState) return [...watcherState.pending]
    return this.recoveredPending.get(workspaceId) || []
  }

  _currentInProgress() {
    for (const operation of this.operations.values()) {
      if (operation.finishedAt) continue
      if (!['manual-sync', 'auto-sync', 'startup-check'].includes(operation.kind)) continue
      return {
        workspaceId: operation.workspaceId,
        kind: operation.kind,
        direction: operation.direction || null,
        phase: operation.phase,
        startedAt: operation.startedAt,
        updatedAt: Date.now(),
      }
    }
    return null
  }

  /** Queue a state snapshot for persistence (throttled, never throws). */
  persistState() {
    if (!this.stateLoaded || this.disposed) return
    try {
      this.stateStore.save(this.snapshotState())
    } catch (error) {
      this.warn(`保存运行态失败（已忽略）: ${error?.message || error}`)
    }
  }

  _markNeedsReconcile(workspaceId, reason) {
    if (!workspaceId) return
    this.reconcileNeeded.add(workspaceId)
    if (reason) this.log(workspaceId, `标记需要重新对账：${reason}`)
    this.persistState()
  }

  /** Hand `paths` to the watcher (or the recovered queue when it is not running). */
  _enqueueWatcherPaths(workspaceId, paths) {
    if (!workspaceId || !Array.isArray(paths) || paths.length === 0) return 0
    const cleaner = (rel) => String(rel).replace(/\\/g, '/').replace(/^\/+/, '')
    const unique = [...new Set(paths.map(cleaner).filter(Boolean))]
    if (unique.length === 0) return 0
    const watcherState = this.watchers.get(workspaceId)
    if (watcherState) {
      for (const rel of unique) watcherState.pending.add(rel)
      if (!watcherState.firstEventAt) watcherState.firstEventAt = Date.now()
      this._scheduleWatcherFlush(watcherState, 0)
    } else {
      const existing = this.recoveredPending.get(workspaceId) || []
      this.recoveredPending.set(workspaceId, [...new Set([...existing, ...unique])].slice(0, 5000))
    }
    this.persistState()
    return unique.length
  }

  /* ------------------------------------------------------------------ */
  /* lifecycle                                                          */
  /* ------------------------------------------------------------------ */

  async start() {
    try {
      await this.ensureMigrated()
      await this.hydrateState()
      const configs = await listConfigs()
      for (const config of configs) {
        if (config.autoSync) await this.startWatcher(config.workspaceId).catch(() => {})
      }
      this._scheduleStartupReconcile()
    } catch (error) {
      this.warn(`启动失败: ${error?.message || error}`)
    }
  }

  /**
   * After a restart, re-check the workspaces whose last run was interrupted (or
   * whose watcher changes never got applied) and queue the pending pushes
   * instead of waiting for the next file event. Delayed so Host startup stays
   * fast; busy workspaces are skipped on purpose.
   */
  _scheduleStartupReconcile() {
    if (this.disposed || this.reconcileTimer) return
    const timer = setTimeout(() => {
      this.reconcileTimer = null
      void this.runStartupReconcile().catch((error) => this.warn(`启动对账失败（已忽略）: ${error?.message || error}`))
    }, STARTUP_RECONCILE_DELAY_MS)
    timer.unref?.()
    this.reconcileTimer = timer
  }

  async runStartupReconcile() {
    if (this.disposed) return { checked: 0, queued: 0 }
    const configs = await listConfigs()
    let checked = 0
    let queued = 0
    for (const stored of configs) {
      if (this.disposed) break
      if (!stored?.autoSync) continue
      const workspaceId = stored.workspaceId
      if (!workspaceId) continue
      const hasPending = this._pendingPaths(workspaceId).length > 0
      const interrupted = this.lastSyncResults.get(workspaceId)?.interrupted === true
      if (!this.reconcileNeeded.has(workspaceId) && !hasPending && !interrupted) continue
      // A running operation (or a lock holder) will reconcile on its own.
      if (this._activeOperations(workspaceId).length > 0 || this.locks.get(workspaceId)?.locked) {
        this.log(workspaceId, '启动对账已跳过：工作区正忙，稍后由同步操作自行对齐')
        continue
      }
      const workspace = this.ctx.workspaceRegistry.get(workspaceId)
      const workspacePath = workspaceDirectory(this.ctx.workspaceRegistry, workspace) || stored.workspacePath
      if (!workspacePath) continue
      checked += 1
      try {
        const target = { workspaceId, workspacePath }
        const full = await this._compare(target, {})
        const scanIncomplete = full.scanIncomplete === true
        const plan = buildPlan(full.entries, 'push', {
          deleteExtras: false,
          backup: configWithDefaults(stored).backup !== false,
          scanIncomplete,
        })
        const paths = plan.actions
          .filter((action) => action.kind === 'create' || action.kind === 'overwrite')
          .map((action) => action.path)
        const limited = paths.slice(0, STARTUP_RECONCILE_MAX_FILES)
        if (limited.length > 0) queued += this._enqueueWatcherPaths(workspaceId, limited)
        const overflow = paths.length - limited.length
        if (overflow > 0) {
          const message = `启动对账：有 ${paths.length} 个文件待同步，超过单次上限 ${STARTUP_RECONCILE_MAX_FILES}，其余已跳过；请手动执行一次同步`
          this.warn(`${message}（工作区 ${workspaceId}）`)
          this.log(workspaceId, message)
          this._recordAutoSyncFailure(workspaceId, new Error(message))
          this._markNeedsReconcile(workspaceId, '待同步文件超过启动对账上限')
        }
        this.reconcileNeeded.delete(workspaceId)
        this.log(
          workspaceId,
          `启动对账完成：${paths.length} 个文件待推送${scanIncomplete ? '（扫描不完整，已禁止删除）' : ''}`,
        )
      } catch (error) {
        this._markNeedsReconcile(workspaceId, `启动对账失败：${error?.message || error}`)
      }
      this.persistState()
    }
    return { checked, queued }
  }

  /**
   * Migrate pre-server-profile workspace configs: move inline connection
   * fields into a reusable server profile and its credential refs.
   */
  async ensureMigrated() {
    if (this.migrated) return
    this.migrated = true
    try {
      const store = await listConfigs()
      for (const config of store) {
        if (config.serverId || !config.host) continue
        const result = await storeSaveServer({
          name: `${config.username || 'user'}@${config.host}`,
          host: config.host,
          port: config.port,
          username: config.username,
          authType: config.authType,
          keyPath: config.keyPath,
          hostKeyPolicy: config.hostKeyPolicy,
        })
        const server = result.server
        await migrateLegacySecrets(this.ctx.credentials, config.workspaceId, server.id).catch(() => {})
        await saveConfig(config.workspaceId, config.workspacePath, { ...config, serverId: server.id })
        this.log(config.workspaceId, `旧配置已迁移到服务器「${serverLabel(server)}」`)
      }
    } catch (error) {
      this.warn(`迁移旧配置失败: ${error?.message || error}`)
    }
  }

  dispose() {
    if (this.reconcileTimer) {
      clearTimeout(this.reconcileTimer)
      this.reconcileTimer = null
    }
    for (const workspaceId of [...this.watchers.keys()]) this.stopWatcher(workspaceId)
    // Persist the final runtime snapshot (including unapplied watcher changes)
    // before the app is marked disposed, then force the throttled write out.
    this.persistState()
    void this.stateStore.flush().catch(() => {})
    this.disposed = true
    for (const operation of this.operations.values()) {
      operation.cancelRequested = true
      try {
        operation.controller.abort()
      } catch {
        /* ignore */
      }
    }
    for (const { connection } of this.connections.values()) {
      void connection.close().catch(() => {})
    }
    this.connections.clear()
    this.diffCache.clear()
  }

  warn(message) {
    try {
      this.ctx.logger?.warn?.(`[remote-workspace-sync] ${message}`)
    } catch {
      /* ignore */
    }
  }

  log(workspaceId, text) {
    const items = this.activity.get(workspaceId) || []
    items.unshift({ at: Date.now(), text })
    this.activity.set(workspaceId, items.slice(0, 20))
  }

  /* ------------------------------------------------------------------ */
  /* views                                                              */
  /* ------------------------------------------------------------------ */

  async listServersView() {
    const servers = await listServers()
    const configs = await listConfigs()
    const usage = new Map()
    for (const config of configs) {
      if (!config.serverId) continue
      usage.set(config.serverId, (usage.get(config.serverId) || 0) + 1)
    }
    return Promise.all(
      servers.map(async (server) => ({
        ...sanitizeServer(server),
        label: serverLabel(server),
        hasPassword: await hasSecret(this.ctx.credentials, server.id, 'password'),
        hasPassphrase: await hasSecret(this.ctx.credentials, server.id, 'passphrase'),
        usageCount: usage.get(server.id) || 0,
      })),
    )
  }

  async _resolveServer(workspaceId, config) {
    if (!config) return null
    if (config.serverId) {
      const server = await getServer(config.serverId)
      if (server) return server
      return null
    }
    return legacyServerFor(workspaceId, config)
  }

  async listWorkspaces() {
    const views = listWorkspaceViews(this.ctx.workspaceRegistry)
    const configs = await listConfigs().catch(() => [])
    const byId = new Map(configs.map((config) => [config.workspaceId, config]))
    const servers = await listServers().catch(() => [])
    const serverById = new Map(servers.map((server) => [server.id, server]))
    return views.map((view) => {
      const config = byId.get(view.id)
      const server = config ? serverById.get(config.serverId) || legacyServerFor(view.id, config) : null
      return {
        ...view,
        configured: isConfigured(config, server),
        serverId: server?.id || '',
        serverName: server ? serverLabel(server) : '',
        host: server?.host || '',
        autoSync: Boolean(config?.autoSync),
        remoteDir: config?.remoteDir || '',
      }
    })
  }

  /**
   * Working-tree changes of the local workspace as seen by git. Used by the
   * "select git changes" action (VS Code SFTP's Upload Changed Files).
   */
  async gitChanges(input = {}) {
    const target = await resolveWorkspaceTarget(this.ctx, input)
    if (!target.workspacePath) {
      return {
        workspaceId: target.workspaceId,
        available: false,
        reason: 'WORKSPACE_DIR_UNAVAILABLE',
        message: '无法读取工作区目录',
        entries: [],
      }
    }
    const result = await listGitChangedFiles(target.workspacePath)
    return {
      workspaceId: target.workspaceId,
      available: result.available === true,
      ...(result.available
        ? { entries: result.entries, count: result.count }
        : { reason: result.reason, message: result.message, entries: [] }),
    }
  }

  async getConfigView(workspaceId) {
    const workspace = this.ctx.workspaceRegistry.get(workspaceId)
    if (!workspace) throw new AppError('WORKSPACE_NOT_FOUND', `工作区不存在: ${workspaceId}`)
    const stored = await getConfig(workspaceId)
    const workspacePath = workspaceDirectory(this.ctx.workspaceRegistry, workspace)
    const config = stored ? configWithDefaults(stored) : defaultConfig(workspaceId, workspacePath)
    const server = stored ? await this._resolveServer(workspaceId, stored) : null
    const [password, passphrase] = server
      ? await Promise.all([
          hasSecret(this.ctx.credentials, server.id, 'password'),
          hasSecret(this.ctx.credentials, server.id, 'passphrase'),
        ])
      : [false, false]
    return {
      workspaceId,
      workspaceTitle: workspaceTitle(workspace, this.ctx.workspaceRegistry),
      workspacePath,
      config: sanitizeConfig(config),
      server: sanitizeServer(server),
      servers: await this.listServersView(),
      hasPassword: password,
      hasPassphrase: passphrase,
      configured: isConfigured(config, server),
      storage: await storageInfo(),
      knownHost: server?.host ? await getKnownHost(server.host, server.port).catch(() => null) : null,
    }
  }

  /* ------------------------------------------------------------------ */
  /* workspace config                                                   */
  /* ------------------------------------------------------------------ */

  async saveConfig(input = {}) {
    const workspaceId = input.workspaceId
    if (!workspaceId) throw new AppError('INVALID_ARGUMENT', '缺少 workspaceId')
    const target = await resolveWorkspaceTarget(this.ctx, { workspaceId })
    const previous = await getConfig(workspaceId)
    const next = normalizeConfig(workspaceId, target.workspacePath, input.config || input, previous)
    if (next.serverId) {
      const server = await getServer(next.serverId)
      if (!server) throw new AppError('SERVER_NOT_FOUND', '所选的服务器配置不存在，请重新选择')
    }
    await saveConfig(workspaceId, target.workspacePath, next)
    await this.invalidateConnection(workspaceId)
    if (next.autoSync) {
      this.stopWatcher(workspaceId)
      await this.startWatcher(workspaceId)
    } else {
      this.stopWatcher(workspaceId)
    }
    this.log(workspaceId, next.serverId ? `保存工作区同步设置（服务器 ${next.serverId}）` : '保存工作区同步设置（尚未选择服务器）')
    return this.getConfigView(workspaceId)
  }

  async setAutoSync(input = {}) {
    const workspaceId = input.workspaceId
    const config = await getConfig(workspaceId)
    if (!config) throw new AppError('NOT_CONFIGURED', '该工作区尚未配置远程服务器')
    const target = await resolveWorkspaceTarget(this.ctx, { workspaceId })
    const patch = { autoSync: Boolean(input.enabled) }
    if (typeof input.autoSyncDeletes === 'boolean') patch.autoSyncDeletes = input.autoSyncDeletes
    const next = normalizeConfig(workspaceId, target.workspacePath, patch, config)
    await saveConfig(workspaceId, next.workspacePath, next)
    if (next.autoSync) await this.startWatcher(workspaceId)
    else {
      // Auto-sync off: unapplied watcher changes are no longer actionable.
      this.recoveredPending.delete(workspaceId)
      this.watcherRestarts.delete(workspaceId)
      this.stopWatcher(workspaceId)
      this.persistState()
    }
    this.log(workspaceId, next.autoSync ? '开启自动同步' : '关闭自动同步')
    return this.getConfigView(workspaceId)
  }

  async deleteConfig(workspaceId) {
    this.stopWatcher(workspaceId)
    for (const operation of this._activeOperations(workspaceId)) {
      operation.cancelRequested = true
      try {
        operation.controller.abort()
      } catch {
        /* ignore */
      }
    }
    await this.invalidateConnection(workspaceId)
    const removed = await deleteConfig(workspaceId)
    this.diffCache.delete(workspaceId)
    this.lastNotices.delete(workspaceId)
    this.lastAutoSync.delete(workspaceId)
    this.lastStartupChecks.delete(workspaceId)
    this.lastSyncResults.delete(workspaceId)
    this.autoSyncHealth.delete(workspaceId)
    this.backupCleanupAt.delete(workspaceId)
    this.reconcileNeeded.delete(workspaceId)
    this.recoveredPending.delete(workspaceId)
    this.watcherRestarts.delete(workspaceId)
    this.persistState()
    return { removed }
  }

  /* ------------------------------------------------------------------ */
  /* server profiles                                                    */
  /* ------------------------------------------------------------------ */

  async saveServerProfile(input = {}) {
    if (!input.host || !input.username) {
      throw new AppError('INVALID_ARGUMENT', '请填写服务器地址和用户名')
    }
    const result = await storeSaveServer({
      id: typeof input.id === 'string' && input.id ? input.id : undefined,
      name: input.name,
      host: input.host,
      port: input.port,
      username: input.username,
      authType: input.authType,
      keyPath: input.keyPath,
      hostKeyPolicy: input.hostKeyPolicy,
    })
    if (result.duplicate) {
      return {
        server: { ...sanitizeServer(result.server), label: serverLabel(result.server) },
        servers: await this.listServersView(),
        duplicate: true,
        created: false,
      }
    }
    await writeSecrets(this.ctx.credentials, result.server.id, {
      password: input.password,
      passphrase: input.passphrase,
      clearPassword: input.clearPassword === true,
      clearPassphrase: input.clearPassphrase === true,
    })
    await this.invalidateServerConnections(result.server.id)
    this.log('', `保存服务器配置「${serverLabel(result.server)}」`)
    return {
      server: { ...sanitizeServer(result.server), label: serverLabel(result.server) },
      servers: await this.listServersView(),
      duplicate: false,
      created: result.created,
    }
  }

  async deleteServerProfile(serverId) {
    if (!serverId) throw new AppError('INVALID_ARGUMENT', '缺少 serverId')
    const usage = await serverUsage(serverId)
    if (usage.length > 0) {
      throw new AppError('SERVER_IN_USE', `该服务器配置正被 ${usage.length} 个工作区使用，请先为这些工作区更换服务器`, {
        workspaces: usage,
      })
    }
    const deleted = await storeDeleteServer(serverId)
    if (deleted) await clearSecrets(this.ctx.credentials, serverId).catch(() => {})
    return { deleted, servers: await this.listServersView() }
  }

  async invalidateServerConnections(serverId) {
    const configs = await listConfigs().catch(() => [])
    for (const config of configs) {
      if (config.serverId === serverId && config.workspaceId) await this.invalidateConnection(config.workspaceId)
    }
  }

  async trustHost(input = {}) {
    let host = input.host
    let port = input.port
    let server = null
    if (input.serverId) {
      server = await getServer(input.serverId)
      if (!server) throw new AppError('SERVER_NOT_FOUND', '服务器配置不存在')
    } else if (input.workspaceId) {
      const config = await getConfig(input.workspaceId)
      server = await this._resolveServer(input.workspaceId, config)
    }
    if (server) {
      host = host || server.host
      port = port || server.port
      await this.invalidateServerConnections(server.id)
    }
    if (input.workspaceId) await this.invalidateConnection(input.workspaceId)
    if (!host) throw new AppError('INVALID_ARGUMENT', '缺少主机地址')
    await retrustHost(host, Number(port) || 22)
    return { host, port: Number(port) || 22, trusted: true }
  }

  /* ------------------------------------------------------------------ */
  /* effective workspace config + connections                           */
  /* ------------------------------------------------------------------ */

  async _effectiveFor(workspaceId) {
    const stored = await getConfig(workspaceId)
    if (!stored) throw new AppError('NOT_CONFIGURED', '该工作区尚未配置远程同步')
    const workspaceConfig = configWithDefaults(stored)
    const server = await this._resolveServer(workspaceId, workspaceConfig)
    if (!server) throw new AppError('SERVER_NOT_CONFIGURED', '该工作区还没有选择服务器配置')
    if (!workspaceConfig.remoteDir) throw new AppError('REMOTE_DIR_NOT_CONFIGURED', '该工作区还没有选择远程文件夹')
    return { workspaceConfig, server, config: effectiveConfig(workspaceConfig, server) }
  }

  async _secretsFor(workspaceId, server) {
    if (server.id && String(server.id).startsWith('legacy:')) {
      return readLegacySecrets(this.ctx.credentials, workspaceId)
    }
    return readSecrets(this.ctx.credentials, server.id)
  }

  async connectionFor(workspaceId) {
    const { server, config } = await this._effectiveFor(workspaceId)
    if (!server.host || !server.username) throw new AppError('SERVER_NOT_CONFIGURED', '服务器配置不完整（地址、用户名必填）')
    const secrets = await this._secretsFor(workspaceId, server)
    const key = JSON.stringify([
      config.updatedAt,
      server.updatedAt,
      config.host,
      config.port,
      config.username,
      config.authType,
      config.keyPath,
      config.remoteDir,
      config.hostKeyPolicy,
      hashSecrets(secrets),
    ])
    const cached = this.connections.get(workspaceId)
    if (cached && cached.key === key && cached.connection.client) return cached.connection
    if (cached) await cached.connection.close().catch(() => {})
    const connection = new RemoteConnection(config, secrets, { warn: (message) => this.warn(message) })
    this.connections.set(workspaceId, { key, connection })
    return connection
  }

  async invalidateConnection(workspaceId) {
    const cached = this.connections.get(workspaceId)
    this.connections.delete(workspaceId)
    if (cached) await cached.connection.close().catch(() => {})
  }

  /**
   * Drop the cached connection only when it is really unusable. A bare
   * SFTP_TIMEOUT is verified with a cheap probe first: a slow-but-alive session
   * must not be torn down, because another operation may be using it (B4).
   */
  async _maybeInvalidate(workspaceId, error) {
    if (!workspaceId || !isConnectionError(error)) return
    if (error?.code === 'SFTP_TIMEOUT') {
      const connection = this.connections.get(workspaceId)?.connection
      if (connection?.sftp) {
        try {
          await withTimeout(connection.stat(''), CONNECTION_PROBE_TIMEOUT_MS, '探测远程连接')
          this.warn(`远程操作超时但连接仍然可用，已保留共享连接（工作区 ${workspaceId}）`)
          return
        } catch {
          /* the probe failed too: the connection is really dead */
        }
      }
    }
    await this.invalidateConnection(workspaceId).catch(() => {})
  }

  /**
   * Build a throw-away connection for "test connection", server editing and
   * the remote folder browser. Accepts a saved server, an unsaved server draft,
   * or a workspace (saved server + optional drafted remoteDir).
   */
  async transientConnection(input = {}) {
    let workspaceConfig = null
    let workspacePath = input.workspacePath || ''
    if (input.workspaceId) {
      const target = await resolveWorkspaceTarget(this.ctx, { workspaceId: input.workspaceId }).catch(() => undefined)
      workspacePath = target?.workspacePath || workspacePath
      workspaceConfig = await getConfig(input.workspaceId)
    }

    let server = null
    let secrets = {}
    if (input.serverDraft) {
      server = normalizeServer({ ...input.serverDraft, id: input.serverDraft.id || undefined })
      if (input.serverDraft.id) secrets = await readSecrets(this.ctx.credentials, input.serverDraft.id)
    } else if (input.serverId) {
      server = await getServer(input.serverId)
      if (!server) throw new AppError('SERVER_NOT_FOUND', '所选的服务器配置不存在')
      secrets = await readSecrets(this.ctx.credentials, server.id)
    } else if (input.workspaceId && workspaceConfig) {
      server = await this._resolveServer(input.workspaceId, workspaceConfig)
      if (server) secrets = await this._secretsFor(input.workspaceId, server)
    } else if (input.config && input.config.host) {
      server = legacyServerFor(input.workspaceId || 'draft', input.config)
      secrets = await readLegacySecrets(this.ctx.credentials, input.workspaceId || 'draft')
    }

    if (!server) throw new AppError('SERVER_NOT_CONFIGURED', '请先添加并选择一个服务器配置')
    if (!server.host || !server.username) throw new AppError('SERVER_NOT_CONFIGURED', '服务器配置不完整（地址、用户名必填）')
    if (input.password !== undefined && input.password !== '') secrets = { ...secrets, password: input.password }
    if (input.passphrase !== undefined && input.passphrase !== '') secrets = { ...secrets, passphrase: input.passphrase }
    if (input.secrets && typeof input.secrets === 'object') {
      if (typeof input.secrets.password === 'string' && input.secrets.password) secrets.password = input.secrets.password
      if (typeof input.secrets.passphrase === 'string' && input.secrets.passphrase) secrets.passphrase = input.secrets.passphrase
    }

    const remoteDir =
      typeof input.remoteDir === 'string'
        ? input.remoteDir.trim()
        : typeof input.draftRemoteDir === 'string'
          ? input.draftRemoteDir.trim()
          : input.serverDraft
            ? ''
            : workspaceConfig?.remoteDir || ''
    const config = {
      ...server,
      remoteDir,
      excludes: workspaceConfig?.excludes || [],
      backup: workspaceConfig?.backup !== false,
      allowExec: workspaceConfig?.allowExec !== false,
      maxEntries: workspaceConfig?.maxEntries || 20000,
      workspacePath,
    }
    const connection = new RemoteConnection(config, secrets)
    return { connection, config, server, secrets, workspacePath }
  }

  mapError(error, prefix) {
    if (error instanceof AppError) return error
    if (error instanceof HostKeyChangedError || error?.code === 'HOST_KEY_CHANGED') {
      return new AppError('HOST_KEY_CHANGED', error.message, error.details)
    }
    if (error?.name === 'AbortError') return new AppError('ABORTED', '操作已取消')
    const message = error?.message ? String(error.message) : ''
    // The transport layer already produces Chinese "SSH 连接失败: …" style
    // messages; never stack the same/similar prefix twice.
    let text
    if (!message) text = prefix || '未知错误'
    else if (!prefix) text = message
    else if (message.startsWith(prefix)) text = message
    else text = `${prefix}: ${message}`
    return new AppError(error?.code || 'REMOTE_ERROR', dedupeMessagePrefix(text))
  }

  /* ------------------------------------------------------------------ */
  /* compare                                                            */
  /* ------------------------------------------------------------------ */

  async _compare(target, { signal, maxEntries, operation } = {}) {
    const startedAt = performance.now()
    const workspaceId = target.workspaceId
    const workspacePath = target.workspacePath
    const { config, server, workspaceConfig } = await this._effectiveFor(workspaceId)
    if (!server.host || !server.username) throw new AppError('SERVER_NOT_CONFIGURED', '服务器配置不完整')
    this._opPhase(operation, 'connect')
    const connection = await this.connectionFor(workspaceId)
    const connectStartedAt = performance.now()
    try {
      await connection.connect(signal)
    } catch (error) {
      await this._maybeInvalidate(workspaceId, error)
      throw this.mapError(error, 'SSH 连接失败')
    }
    const connectMs = performance.now() - connectStartedAt
    let baseInfo
    try {
      baseInfo = await connection.stat('', signal)
    } catch (error) {
      await this._maybeInvalidate(workspaceId, error)
      throw this.mapError(error, '无法检查远程目录')
    }
    if (!baseInfo) {
      throw new AppError('REMOTE_DIR_MISSING', `远程目录不存在: ${config.remoteDir}`, { remoteDir: config.remoteDir })
    }
    if (baseInfo.type !== 'dir') {
      throw new AppError('REMOTE_PATH_NOT_DIR', `远程路径不是目录: ${config.remoteDir}`)
    }
    const localInfo = await localStat(workspacePath, '')
    if (!localInfo || localInfo.type !== 'dir') {
      throw new AppError('LOCAL_DIR_MISSING', `本地工作区目录不存在: ${workspacePath}`)
    }
    const limit = Number(maxEntries) || workspaceConfig.maxEntries || 20000
    this._opPhase(operation, 'compare')
    const scanStartedAt = performance.now()
    const [localTree, remoteTree] = await Promise.all([
      walkLocalTree(workspacePath, { excludes: workspaceConfig.excludes, maxEntries: limit, signal }),
      typeof connection.scanTree === 'function'
        ? connection.scanTree({ excludes: workspaceConfig.excludes, maxEntries: limit, signal })
        : connection.listTree({ excludes: workspaceConfig.excludes, maxEntries: limit, signal }),
    ])
    const scanMs = performance.now() - scanStartedAt
    if (operation) {
      operation.total = localTree.entries.size + remoteTree.entries.size
      operation.processed = operation.total
    }
    const diffStartedAt = performance.now()
    const diff = await diffTrees({
      localEntries: localTree.entries,
      remoteEntries: remoteTree.entries,
      remote: connection,
      localRoot: workspacePath,
      signal,
    })
    const diffMs = performance.now() - diffStartedAt
    // A read failure on either side means the diff may be missing entries; the
    // plan must not delete target files based on such a scan (A1).
    const scanIncomplete = localTree.incomplete === true || remoteTree.incomplete === true
    const result = {
      workspaceId,
      workspaceTitle: workspaceTitle(this.ctx.workspaceRegistry.get(workspaceId), this.ctx.workspaceRegistry),
      workspacePath,
      remoteDir: config.remoteDir,
      host: config.host,
      username: config.username,
      port: config.port,
      serverId: server.id,
      serverName: serverLabel(server),
      at: Date.now(),
      entries: diff.entries,
      stats: diff.stats,
      scanIncomplete,
      warnings: [...localTree.warnings, ...(remoteTree.warnings || [])],
      config: sanitizeConfig(workspaceConfig),
      perf: {
        connectMs: Math.round(connectMs),
        scanMs: Math.round(scanMs),
        diffMs: Math.round(diffMs),
        totalMs: Math.round(performance.now() - startedAt),
        remoteMethod: remoteTree.method || 'sftp',
        localEntries: localTree.entries.size,
        remoteEntries: remoteTree.entries.size,
        hashCandidates: diff.perf?.hashCandidates || 0,
        remoteHashMs: diff.perf?.remoteHashMs || 0,
        localHashMs: diff.perf?.localHashMs || 0,
      },
    }
    this.diffCache.set(workspaceId, {
      at: result.at,
      entries: diff.entries,
      stats: diff.stats,
      scanIncomplete,
      warnings: result.warnings,
      perf: result.perf,
    })
    return result
  }

  /** Update the visible phase of a registered operation (no-op when absent). */
  _opPhase(operation, phase) {
    if (!operation) return
    if (operation.phase !== phase) {
      operation.phase = phase
      operation.waiting = phase === 'waiting-lock'
      // Keep `inProgress.phase` accurate across a Host restart.
      this.persistState()
    }
  }

  /** Record the last sync outcome for a workspace and persist it (B3). */
  _setLastSyncResult(workspaceId, record) {
    if (!workspaceId) return record
    this.lastSyncResults.set(workspaceId, record)
    this.persistState()
    return record
  }

  async diff(input = {}) {
    const target = await resolveWorkspaceTarget(this.ctx, input)
    const cached = this.diffCache.get(target.workspaceId)
    if (cached && !input.refresh && Date.now() - cached.at < DIFF_CACHE_MS) {
      const workspaceConfig = await getConfig(target.workspaceId)
      return this._diffView(
        { ...cached, workspaceId: target.workspaceId, workspacePath: target.workspacePath, remoteDir: workspaceConfig?.remoteDir },
        configWithDefaults(workspaceConfig),
        input,
      )
    }
    const operation = this._createOperation({ workspaceId: target.workspaceId, kind: 'compare' })
    try {
      const signal = combineSignals([input.signal, operation.controller.signal])
      const full = await this._compare(target, { signal, maxEntries: input.maxEntries, operation })
      return this._diffView(full, full.config, input)
    } catch (error) {
      operation.error = error
      throw this.mapError(error, '对比失败')
    } finally {
      this._finishOperation(operation)
    }
  }

  _diffView(full, config, input = {}) {
    const limit = Math.min(Math.max(Number(input.limit) || 500, 1), 2000)
    const backup = config?.backup !== false
    // Use the workspace's real default (manualDeleteExtras defaults to false) so
    // the previewed plan matches what a plain `remote_sync` would do.
    const deleteExtras = config?.manualDeleteExtras === true
    const scanIncomplete = full.scanIncomplete === true
    const planOptions = { deleteExtras, backup, scanIncomplete }
    const pushPlan = buildPlan(full.entries, 'push', planOptions)
    const pullPlan = buildPlan(full.entries, 'pull', planOptions)
    return {
      workspaceId: full.workspaceId,
      workspacePath: full.workspacePath,
      remoteDir: full.remoteDir,
      at: full.at,
      stats: full.stats,
      scanIncomplete,
      deleteExtrasAssumed: deleteExtras,
      total: full.entries.length,
      entries: full.entries.slice(0, limit),
      truncated: Math.max(0, full.entries.length - limit),
      warnings: full.warnings || [],
      perf: full.perf || null,
      plans: {
        push: { summary: pushPlan.summary, description: planDescriptions(pushPlan, full.remoteDir) },
        pull: { summary: pullPlan.summary, description: planDescriptions(pullPlan, full.remoteDir) },
      },
      hasMismatch: full.entries.length > 0,
    }
  }

  /* ------------------------------------------------------------------ */
  /* operation registry + workspace write lock                          */
  /* ------------------------------------------------------------------ */

  _createOperation({ workspaceId = '', kind, direction = null } = {}) {
    const startedAt = Date.now()
    const operation = {
      id: `op_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      workspaceId,
      kind,
      direction: direction || null,
      phase: 'connect',
      startedAt,
      processed: 0,
      total: 0,
      waiting: false,
      cancelRequested: false,
      finishedAt: 0,
      result: null,
      error: null,
      controller: new AbortController(),
    }
    this.operations.set(operation.id, operation)
    this._pruneOperations(startedAt)
    this.persistState()
    return operation
  }

  _pruneOperations(now) {
    if (this.operations.size <= 40) return
    for (const [id, operation] of this.operations) {
      if (operation.finishedAt && now - operation.finishedAt > OPERATION_RETENTION_MS) this.operations.delete(id)
    }
    if (this.operations.size <= OPERATION_HARD_CAP) return
    for (const [id, operation] of this.operations) {
      if (operation.finishedAt) this.operations.delete(id)
      if (this.operations.size <= OPERATION_HARD_CAP) break
    }
  }

  _finishOperation(operation) {
    if (!operation) return
    operation.finishedAt = Date.now()
    operation.waiting = false
    operation.phase = operation.phase === 'waiting-lock' ? 'cleanup' : operation.phase
    this.persistState()
  }

  _activeOperations(workspaceId) {
    const list = []
    for (const operation of this.operations.values()) {
      if (operation.finishedAt) continue
      if (workspaceId !== undefined && operation.workspaceId !== workspaceId) continue
      list.push(operation)
    }
    return list.sort((a, b) => a.startedAt - b.startedAt)
  }

  _publicOperation(operation) {
    return {
      id: operation.id,
      kind: operation.kind,
      direction: operation.direction || null,
      phase: operation.phase,
      startedAt: operation.startedAt,
      processed: operation.processed,
      total: operation.total,
      waiting: Boolean(operation.waiting),
    }
  }

  /** Public status helper used by the UI/agent tools (B.active shape). */
  activeOperations(workspaceId) {
    return this._activeOperations(workspaceId).map((operation) => this._publicOperation(operation))
  }

  operationStatus(input = {}) {
    const workspaceId = input.workspaceId
    const operationId = input.operationId
    let operation = null
    if (operationId) {
      operation = this.operations.get(operationId) || null
    } else if (workspaceId) {
      const active = this._activeOperations(workspaceId)
      operation = active.length > 0 ? active[active.length - 1] : null
      if (!operation) {
        for (const candidate of this.operations.values()) {
          if (candidate.workspaceId !== workspaceId) continue
          if (!operation || candidate.startedAt > operation.startedAt) operation = candidate
        }
      }
    }
    if (!operation) return null
    const result =
      operation.result ||
      (operation.kind === 'manual-sync' && operation.workspaceId ? this.lastSyncResults.get(operation.workspaceId) : null) ||
      null
    return {
      operation: this._publicOperation(operation),
      finished: Boolean(operation.finishedAt),
      ...(result ? { result } : {}),
      error: operation.error
        ? { code: operation.error.code || 'ERROR', message: operation.error.message || String(operation.error) }
        : null,
      ageMs: Date.now() - operation.startedAt,
    }
  }

  /**
   * Cancel one operation (or the workspace's most relevant one).
   *
   * Pass `operationId` whenever the caller knows which card it cancelled: when
   * an auto-sync batch and a waiting manual sync coexist, guessing silently
   * cancelled the manual sync and left the batch running ("取消没用").
   *
   * manual-sync / compare / startup-check abort their AbortController.
   * An auto-sync batch now really stops: it records `cancelRequested` and
   * aborts its controller, so an in-flight SFTP call rejects immediately
   * instead of waiting for the next file boundary — and the watcher pauses
   * instead of starting another batch one debounce later.
   */
  cancelOperation(workspaceId, operationId) {
    const candidates = this._activeOperations(operationId ? undefined : workspaceId).filter((op) => !operationId || op.id === operationId)
    const abortable = candidates.find((op) => ['manual-sync', 'compare', 'startup-check'].includes(op.kind))
    if (abortable) {
      abortable.cancelRequested = true
      try {
        abortable.controller.abort()
      } catch {
        /* ignore */
      }
      return { cancelled: true, operationId: abortable.id, kind: abortable.kind, paused: false }
    }
    const autoSync = candidates.find((op) => op.kind === 'auto-sync')
    if (autoSync) {
      autoSync.cancelRequested = true
      autoSync.cancelledByUser = true
      try {
        autoSync.controller.abort()
      } catch {
        /* ignore */
      }
      return { cancelled: true, operationId: autoSync.id, kind: 'auto-sync', paused: true }
    }
    return { cancelled: false }
  }

  _acquireWriteLock(workspaceId, { signal, waitMs = LOCK_WAIT_MS, operation } = {}) {
    let state = this.locks.get(workspaceId)
    if (!state) {
      state = { locked: false, holder: null, waiters: [] }
      this.locks.set(workspaceId, state)
    }
    if (!state.locked) {
      state.locked = true
      return Promise.resolve(() => this._releaseWriteLock(workspaceId, state))
    }
    const holderKind = state.holder?.kind === 'auto-sync' ? '自动同步' : '已有同步操作'
    this._opPhase(operation, 'waiting-lock')
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject, timer: null, signal, onAbort: null, startedAt: Date.now() }
      const cleanup = () => {
        if (waiter.timer) clearTimeout(waiter.timer)
        if (waiter.onAbort) signal?.removeEventListener('abort', waiter.onAbort)
        const index = state.waiters.indexOf(waiter)
        if (index >= 0) state.waiters.splice(index, 1)
      }
      const fail = (error) => {
        cleanup()
        reject(error)
      }
      const queuedSeconds = () => Math.round((Date.now() - waiter.startedAt) / 1000)
      waiter.onAbort = () =>
        fail(
          new AppError('BUSY', `正在等待${holderKind}完成（已排队 ${queuedSeconds()}s）`, {
            waitingFor: 'auto-sync',
            retryable: true,
            aborted: true,
          }),
        )
      if (signal?.aborted) {
        waiter.onAbort()
        return
      }
      signal?.addEventListener('abort', waiter.onAbort, { once: true })
      const effectiveWait = Number.isFinite(Number(waitMs)) && Number(waitMs) > 0 ? Number(waitMs) : LOCK_WAIT_MS
      waiter.timer = setTimeout(
        () =>
          fail(
            new AppError('BUSY', `正在等待${holderKind}完成（已排队 ${Math.round(effectiveWait / 1000)}s）`, {
              waitingFor: 'auto-sync',
              retryable: true,
              timeout: true,
            }),
          ),
        effectiveWait,
      )
      state.waiters.push(waiter)
    })
  }

  _releaseWriteLock(workspaceId, state) {
    const waiter = state.waiters.shift()
    if (waiter) {
      if (waiter.timer) clearTimeout(waiter.timer)
      if (waiter.onAbort) waiter.signal?.removeEventListener('abort', waiter.onAbort)
      // Keep `locked` true and hand the lock directly to the next waiter (FIFO).
      // `holder` describes the current owner only; a direct `_acquireWriteLock`
      // caller does not set it, so clear it instead of leaving the previous
      // owner (`auto-sync`) visible to readers such as `flushWatcher`.
      state.holder = null
      waiter.resolve(() => this._releaseWriteLock(workspaceId, state))
      return
    }
    state.locked = false
    state.holder = null
    if (this.locks.get(workspaceId) === state) this.locks.delete(workspaceId)
  }

  /**
   * Run `fn` while holding the workspace write lock.
   * Throws AppError('BUSY', …) when the wait exceeds `waitMs` or is aborted.
   */
  async withLock(workspaceId, fn, options = {}) {
    const operation = options.meta?.operation || null
    const signal = options.signal
    const release = await this._acquireWriteLock(workspaceId, { signal, waitMs: options.waitMs, operation })
    const state = this.locks.get(workspaceId)
    if (state) {
      state.holder = operation ? { kind: operation.kind, id: operation.id, startedAt: operation.startedAt } : null
    }
    if (operation) {
      operation.waiting = false
      if (operation.phase === 'waiting-lock') operation.phase = 'connect'
    }
    try {
      return await fn()
    } finally {
      release()
    }
  }

  /* ------------------------------------------------------------------ */
  /* manual sync (background operation)                                 */
  /* ------------------------------------------------------------------ */

  /**
   * Create a manual-sync operation and return immediately: `{ id, promise }`.
   * `promise` resolves with the same result as `sync()` plus `operationId`,
   * `aborted` and `partial`.
   */
  startSyncJob(input = {}) {
    const direction = input.direction === 'pull' ? 'pull' : input.direction === 'push' ? 'push' : null
    const operation = this._createOperation({
      workspaceId: typeof input.workspaceId === 'string' ? input.workspaceId : '',
      kind: 'manual-sync',
      direction,
    })
    const promise = (async () => {
      if (!direction) throw new AppError('INVALID_ARGUMENT', 'direction 必须是 push 或 pull')
      return this._runManualSync(operation, input)
    })().finally(() => this._finishOperation(operation))
    // Callers may race this promise against their own deadline and abandon it;
    // keep the pending rejection from surfacing as an unhandled rejection.
    promise.catch(() => {})
    return { id: operation.id, promise }
  }

  /** Backwards-compatible wrapper: resolve once the sync operation finishes. */
  sync(input = {}) {
    const { promise } = this.startSyncJob(input)
    return promise
  }

  async _runManualSync(operation, input) {
    const direction = operation.direction
    const target = await resolveWorkspaceTarget(this.ctx, input)
    operation.workspaceId = target.workspaceId
    const existing = this._activeOperations(target.workspaceId).find((op) => op.kind === 'manual-sync' && op.id !== operation.id)
    if (existing) {
      throw new AppError('BUSY', `已有同步正在执行（${formatClock(existing.startedAt)} 开始），请等待完成或查询进度`, {
        retryable: true,
        operationId: existing.id,
      })
    }
    const requestedPaths = Array.isArray(input.paths)
      ? [...new Set(input.paths.filter((value) => typeof value === 'string' && value).map((value) => normalizeRelPath(value)))].slice(0, 500)
      : []
    const signal = combineSignals([input.signal, operation.controller.signal])
    const directionLabel = direction === 'push' ? '推送到远程' : '拉取到本地'
    operation.total = requestedPaths.length
    this.log(target.workspaceId, `手动同步开始：${directionLabel}${requestedPaths.length ? `（指定 ${requestedPaths.length} 个路径）` : ''}`)
    try {
      return await this.withLock(
        target.workspaceId,
        () => this._executeManualSync(operation, input, target, requestedPaths, direction, signal),
        { signal, waitMs: input.waitMs, meta: { operation } },
      )
    } catch (error) {
      const mapped = this.mapError(error, '同步失败')
      // Cancelling while the operation is still waiting for the write lock
      // surfaces as BUSY(aborted); report that as a cancellation, not a failure.
      const cancelled = mapped.code === 'ABORTED' || (mapped.code === 'BUSY' && mapped.details?.aborted === true)
      operation.error = cancelled ? new AppError('ABORTED', '操作已取消') : mapped
      this.log(target.workspaceId, cancelled ? '手动同步已取消' : `手动同步失败：${mapped.message}`)
      if (cancelled) {
        this._setLastSyncResult(target.workspaceId, {
          id: operation.id,
          ok: false,
          aborted: true,
          at: Date.now(),
          direction,
          applied: 0,
          failed: [],
          warnings: [],
          backupDir: null,
        })
      }
      throw operation.error
    }
  }

  async _executeManualSync(operation, input, target, requestedPaths, direction, signal) {
    const workspaceId = target.workspaceId
    const { config, workspaceConfig } = await this._effectiveFor(workspaceId)
    const deleteExtras = typeof input.deleteExtras === 'boolean' ? input.deleteExtras : Boolean(workspaceConfig.manualDeleteExtras)
    const backup = config.backup !== false
    let entries
    let stats
    let totalEntries
    let warnings
    let perf = null
    let scanIncomplete = false
    if (requestedPaths.length > 0) {
      const targeted = await this._comparePaths(target, { paths: requestedPaths, signal, operation })
      entries = targeted.entries
      stats = targeted.stats
      totalEntries = targeted.total
      warnings = targeted.warnings
      perf = targeted.perf || null
      scanIncomplete = targeted.scanIncomplete === true
    } else {
      const full = await this._compare(target, { signal, operation })
      entries = full.entries
      stats = full.stats
      totalEntries = full.entries.length
      warnings = full.warnings
      perf = full.perf
      scanIncomplete = full.scanIncomplete === true
    }
    // An incomplete scan may be missing files: never delete target extras then.
    const plan = buildPlan(entries, direction, { deleteExtras, backup, scanIncomplete })
    const description = planDescriptions(plan, config.remoteDir)
    const directionLabel = direction === 'push' ? '推送到远程' : '拉取到本地'
    if (input.dryRun !== false) {
      operation.processed = plan.summary.total
      operation.total = plan.summary.total
      return {
        dryRun: true,
        operationId: operation.id,
        aborted: false,
        direction,
        workspaceId,
        workspacePath: target.workspacePath,
        remoteDir: config.remoteDir,
        stats,
        total: totalEntries,
        selected: entries.length,
        requestedPaths,
        warnings,
        perf,
        scanIncomplete,
        blockedDeletes: Number(plan.summary.blockedDeletes) || 0,
        plan: publicPlan(plan),
        description,
      }
    }
    if (plan.actions.length === 0) {
      const emptyResult = {
        ok: true,
        aborted: false,
        applied: 0,
        failed: [],
        warnings: [],
        backedUp: 0,
        backupDir: null,
        scanIncomplete,
        blockedDeletes: Number(plan.summary.blockedDeletes) || 0,
        durationMs: 0,
      }
      this._setLastSyncResult(workspaceId, {
        id: operation.id,
        ok: true,
        aborted: false,
        at: Date.now(),
        direction,
        applied: 0,
        failed: [],
        warnings: [],
        backupDir: null,
        scanIncomplete,
        blockedDeletes: emptyResult.blockedDeletes,
      })
      operation.result = emptyResult
      this._opPhase(operation, 'cleanup')
      this.log(workspaceId, `手动同步(${directionLabel})：没有需要同步的内容`)
      return {
        dryRun: false,
        operationId: operation.id,
        aborted: false,
        direction,
        workspaceId,
        workspacePath: target.workspacePath,
        remoteDir: config.remoteDir,
        stats,
        total: totalEntries,
        selected: entries.length,
        requestedPaths,
        warnings,
        perf,
        scanIncomplete,
        blockedDeletes: emptyResult.blockedDeletes,
        plan: publicPlan(plan),
        description,
        result: emptyResult,
        partial: { applied: 0, failed: [], warnings: [], backupDir: null },
      }
    }
    const actions = plan.actions.filter((action) => action.kind !== 'skip').length
    this._opPhase(operation, 'apply')
    operation.total = actions
    operation.processed = 0
    const connection = await this.connectionFor(workspaceId)
    const result = await applyPlan({
      plan,
      remote: connection,
      localRoot: target.workspacePath,
      remoteDir: config.remoteDir,
      signal,
      maxFileBytes: SYNC_MAX_FILE_BYTES,
      onLocalMutation: (rel) => this._suppressWatcherPath(workspaceId, rel),
      onProgress: ({ index, total }) => {
        operation.processed = index
        operation.total = total
      },
    })
    this.diffCache.delete(workspaceId)
    this._opPhase(operation, 'cleanup')
    await this.cleanupBackups(workspaceId).catch(() => {})
    const record = {
      id: operation.id,
      ok: Boolean(result.ok),
      aborted: Boolean(result.aborted),
      at: Date.now(),
      direction,
      applied: result.applied,
      failed: result.failed,
      warnings: result.warnings,
      backupDir: result.backupDir,
      scanIncomplete: result.scanIncomplete === true || scanIncomplete,
      blockedDeletes: Number(result.blockedDeletes ?? plan.summary.blockedDeletes) || 0,
    }
    this._setLastSyncResult(workspaceId, record)
    operation.result = result
    if (result.aborted) {
      this.log(workspaceId, `手动同步已取消：已应用 ${result.applied} 项，${record.failed.length} 项失败`)
    } else {
      this.log(
        workspaceId,
        `手动同步(${directionLabel})：成功 ${result.applied} 项${record.failed.length ? `，失败 ${record.failed.length} 项` : ''}`,
      )
    }
    return {
      dryRun: false,
      operationId: operation.id,
      aborted: Boolean(result.aborted),
      direction,
      workspaceId,
      workspacePath: target.workspacePath,
      remoteDir: config.remoteDir,
      stats,
      total: totalEntries,
      selected: entries.length,
      requestedPaths,
      warnings: [...warnings, ...(result.warnings || [])],
      perf,
      scanIncomplete: record.scanIncomplete,
      blockedDeletes: record.blockedDeletes,
      plan: publicPlan(plan),
      description,
      result,
      partial: { applied: result.applied, failed: result.failed, warnings: result.warnings, backupDir: result.backupDir },
    }
  }

  /**
   * Targeted comparison for `sync({paths})`: only stat/hash the requested
   * paths instead of scanning the whole tree. Directories fall back to the
   * full tree walk so mkdir/rmdir semantics stay correct.
   */
  async _comparePaths(target, { paths, signal, operation }) {
    const workspaceId = target.workspaceId
    const workspacePath = target.workspacePath
    const { config, workspaceConfig } = await this._effectiveFor(workspaceId)
    const connection = await this.connectionFor(workspaceId)
    this._opPhase(operation, 'connect')
    try {
      await connection.connect(signal)
    } catch (error) {
      await this._maybeInvalidate(workspaceId, error)
      throw this.mapError(error, 'SSH 连接失败')
    }
    let baseInfo
    try {
      baseInfo = await connection.stat('', signal)
    } catch (error) {
      await this._maybeInvalidate(workspaceId, error)
      throw this.mapError(error, '无法检查远程目录')
    }
    if (!baseInfo) throw new AppError('REMOTE_DIR_MISSING', `远程目录不存在: ${config.remoteDir}`, { remoteDir: config.remoteDir })
    if (baseInfo.type !== 'dir') throw new AppError('REMOTE_PATH_NOT_DIR', `远程路径不是目录: ${config.remoteDir}`)
    const localInfo = await localStat(workspacePath, '')
    if (!localInfo || localInfo.type !== 'dir') throw new AppError('LOCAL_DIR_MISSING', `本地工作区目录不存在: ${workspacePath}`)
    this._opPhase(operation, 'compare')
    const entries = []
    const warnings = []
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
    const excludes = workspaceConfig.excludes || []
    for (const rel of paths) {
      if (signal?.aborted) throw Object.assign(new Error('同步已取消'), { name: 'AbortError' })
      if (isExcluded(rel, excludes)) continue
      let local = null
      let remote = null
      try {
        local = await localStat(workspacePath, rel)
      } catch (error) {
        warnings.push(`无法读取本地路径 ${rel}: ${error.code || error.message}`)
        continue
      }
      try {
        remote = await connection.stat(rel, signal)
      } catch (error) {
        if (isConnectionError(error)) {
          await this._maybeInvalidate(workspaceId, error)
          throw this.mapError(error, `读取远程路径失败: ${rel}`)
        }
        warnings.push(`无法读取远程路径 ${rel}: ${error.message}`)
        continue
      }
      if ((local && local.type === 'dir') || (remote && remote.type === 'dir')) {
        // Directory semantics need the tree: fall back to the regular scan.
        const full = await this._compare(target, { signal, operation })
        const selected = new Set(paths)
        const filtered = full.entries.filter(
          (entry) => selected.has(entry.path) || [...selected].some((prefix) => entry.path.startsWith(`${prefix}/`)),
        )
        return {
          entries: filtered,
          stats: full.stats,
          warnings: full.warnings,
          perf: full.perf,
          total: full.entries.length,
          scanIncomplete: full.scanIncomplete === true,
        }
      }
      if (local && !remote) {
        entries.push({ path: rel, kind: 'local-only', localType: local.type, localSize: local.size, localMtimeMs: local.mtimeMs })
        stats.localOnly += 1
        if (local.type === 'file') stats.localFiles += 1
        continue
      }
      if (!local && remote) {
        entries.push({ path: rel, kind: 'remote-only', remoteType: remote.type, remoteSize: remote.size, remoteMtimeMs: remote.mtimeMs })
        stats.remoteOnly += 1
        if (remote.type === 'file') stats.remoteFiles += 1
        continue
      }
      if (!local || !remote) continue
      if (local.type !== remote.type) {
        entries.push({ path: rel, kind: 'type-mismatch', localType: local.type, remoteType: remote.type, localSize: local.size, remoteSize: remote.size })
        stats.typeMismatch += 1
        continue
      }
      if (local.size !== remote.size) {
        entries.push({
          path: rel,
          kind: 'different',
          localType: local.type,
          remoteType: remote.type,
          localSize: local.size,
          remoteSize: remote.size,
          localMtimeMs: local.mtimeMs,
          remoteMtimeMs: remote.mtimeMs,
          reason: 'size',
        })
        stats.different += 1
        continue
      }
      if (Math.abs(local.mtimeMs - remote.mtimeMs) <= MTIME_TOLERANCE_MS) {
        stats.sameFiles += 1
        continue
      }
      let localHash = null
      let remoteHash = null
      try {
        localHash = await hashLocalFile(workspacePath, rel)
      } catch {
        localHash = null
      }
      try {
        const hashes = await connection.hashFiles([rel], signal)
        remoteHash = hashes?.get(rel) || null
      } catch (error) {
        if (isAbortError(error)) throw error
        remoteHash = null
      }
      if (localHash && remoteHash && localHash === remoteHash) {
        stats.sameFiles += 1
        continue
      }
      entries.push({
        path: rel,
        kind: 'different',
        localType: local.type,
        remoteType: remote.type,
        localSize: local.size,
        remoteSize: remote.size,
        localMtimeMs: local.mtimeMs,
        remoteMtimeMs: remote.mtimeMs,
        reason: localHash && remoteHash ? 'content' : 'mtime',
        ...(localHash && remoteHash ? {} : { hashUnavailable: true }),
      })
      stats.different += 1
    }
    entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    // Targeted compares only stat the requested paths, so only a fallback to the
    // full tree walk can produce an incomplete scan.
    return { entries, stats, warnings, perf: null, total: entries.length, scanIncomplete: false }
  }

  /* ------------------------------------------------------------------ */
  /* connection test / remote folder browsing                           */
  /* ------------------------------------------------------------------ */

  async test(input = {}) {
    let transient
    try {
      transient = await this.transientConnection(input)
    } catch (error) {
      throw this.mapError(error, '连接配置无效')
    }
    const { connection, config, server } = transient
    try {
      const info = await connection.test({ signal: input.signal })
      if (!info.remoteDirExists && input.createRemoteDir && config.remoteDir) {
        try {
          await connection.ensureBase()
          const again = await connection.test({ signal: input.signal })
          return { ...again, createdRemoteDir: true, config: sanitizeConfig(config), server: sanitizeServer(server) }
        } catch {
          /* report the original result */
        }
      }
      return { ...info, config: sanitizeConfig(config), server: sanitizeServer(server) }
    } catch (error) {
      throw this.mapError(error, '测试连接失败')
    } finally {
      await connection.close().catch(() => {})
    }
  }

  async browse(input = {}) {
    let transient
    try {
      transient = await this.transientConnection(input)
    } catch (error) {
      throw this.mapError(error, '连接配置无效')
    }
    const { connection, config, server } = transient
    try {
      const listing = await connection.listDirectoryAbsolute(input.path || '')
      return {
        ...listing,
        remoteDir: config.remoteDir || '',
        config: sanitizeConfig(config),
        server: sanitizeServer(server),
      }
    } catch (error) {
      throw this.mapError(error, '读取远程目录失败')
    } finally {
      await connection.close().catch(() => {})
    }
  }

  /* ------------------------------------------------------------------ */
  /* remote folder creation / .gitignore import preview                 */
  /* ------------------------------------------------------------------ */

  /** Create one folder below the configured remote directory (browser UI). */
  async createRemoteDir(input = {}) {
    const rel = normalizeRelPath(input.path)
    let transient
    try {
      transient = await this.transientConnection(input)
    } catch (error) {
      throw this.mapError(error, '连接配置无效')
    }
    const { connection, config, server } = transient
    try {
      await connection.connect(input.signal)
      const abs = connection.absolute(rel)
      const existing = await connection.stat(rel, input.signal)
      if (existing && existing.type !== 'dir') {
        throw new AppError('REMOTE_PATH_NOT_DIR', `远程路径已存在且不是目录: ${rel}`)
      }
      const created = !existing
      if (created) await connection.ensureAbsDir(abs, input.signal)
      const info = await connection.stat(rel, input.signal)
      if (!info || info.type !== 'dir') throw new AppError('REMOTE_ERROR', `无法创建远程目录: ${rel}`)
      this.log('', `创建远程文件夹 ${abs}`)
      return {
        path: abs,
        relativePath: rel,
        created,
        remoteDir: config.remoteDir,
        config: sanitizeConfig(config),
        server: sanitizeServer(server),
      }
    } catch (error) {
      throw this.mapError(error, '创建远程文件夹失败')
    } finally {
      await connection.close().catch(() => {})
    }
  }

  /**
   * Read-only preview of the workspace root `.gitignore` for the UI import
   * button. Comments / negations / empty lines are skipped; no runtime
   * semantics change until the user merges the patterns into excludes.
   */
  async readWorkspaceGitignore(workspaceId) {
    const target = await resolveWorkspaceTarget(this.ctx, { workspaceId })
    const sourcePath = path.join(target.workspacePath, '.gitignore')
    let text
    try {
      text = await readFileAsync(sourcePath, 'utf8')
    } catch (error) {
      if (error?.code === 'ENOENT') {
        return { exists: false, sourcePath, patterns: [], skipped: [], truncated: false }
      }
      throw new AppError('INVALID_ARGUMENT', `无法读取 .gitignore: ${error?.message || error}`)
    }
    const patterns = []
    const skipped = []
    const seen = new Set()
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line) continue
      if (line.startsWith('#') || line.startsWith('!')) {
        skipped.push(line)
        continue
      }
      let value = line.replace(/\\/g, '/').replace(/^\/+/, '')
      value = value.replace(/\/+$/, '')
      if (!value) {
        skipped.push(line)
        continue
      }
      if (seen.has(value)) continue
      seen.add(value)
      patterns.push(value)
    }
    return { exists: true, sourcePath, patterns: patterns.slice(0, 200), skipped, truncated: patterns.length > 200 }
  }

  /* ------------------------------------------------------------------ */
  /* per-file diff / accept / exclude                                   */
  /* ------------------------------------------------------------------ */

  /**
   * Read both sides of one file and return a line diff (local as old side,
   * remote as new side). Directories and binary/large files are reported
   * without a text diff.
   */
  async fileDiff(input = {}) {
    const target = await resolveWorkspaceTarget(this.ctx, input)
    const { config } = await this._effectiveFor(target.workspaceId)
    const rel = normalizeRelPath(input.path)
    const connection = await this.connectionFor(target.workspaceId)
    try {
      await connection.connect(input.signal)
      const localInfo = await localStat(target.workspacePath, rel)
      let remoteInfo = null
      try {
        remoteInfo = await connection.stat(rel, input.signal)
      } catch (error) {
        throw this.mapError(error, '读取远程文件状态失败')
      }
      const result = {
        workspaceId: target.workspaceId,
        path: rel,
        local: fileSummary(localInfo),
        remote: fileSummary(remoteInfo),
        remoteDir: config.remoteDir,
        directory: false,
        binary: false,
        tooLarge: false,
        diff: null,
      }
      if (localInfo && localInfo.type !== 'file') return { ...result, directory: true, message: '该路径在本地是目录，无法逐行对比' }
      if (remoteInfo && remoteInfo.type !== 'file') return { ...result, directory: true, message: '该路径在远程是目录，无法逐行对比' }
      if (!localInfo && !remoteInfo) throw new AppError('FILE_NOT_FOUND', `文件在本地和远程都不存在: ${rel}`)
      const maxBytes = Math.min(Math.max(Number(input.maxBytes) || 2 * 1024 * 1024, 1024), 8 * 1024 * 1024)
      if ((localInfo && localInfo.size > maxBytes) || (remoteInfo && remoteInfo.size > maxBytes)) {
        return { ...result, tooLarge: true, maxBytes, message: `文件超过 ${Math.round(maxBytes / 1024)} KiB，未生成文本差异` }
      }
      let localBuffer = null
      let remoteBuffer = null
      if (localInfo) localBuffer = await readLocalFile(target.workspacePath, rel, { maxBytes })
      if (remoteInfo) remoteBuffer = await connection.readFile(rel, maxBytes, input.signal)
      const binary = isBinaryBuffer(localBuffer) || isBinaryBuffer(remoteBuffer)
      if (binary) return { ...result, binary: true, message: '二进制文件内容不同，无法逐行对比' }
      const localText = localBuffer ? localBuffer.toString('utf8') : ''
      const remoteText = remoteBuffer ? remoteBuffer.toString('utf8') : ''
      const diff = diffText(localText, remoteText)
      return { ...result, diff, localText, remoteText, mergeable: true }
    } catch (error) {
      if (isConnectionError(error)) await this._maybeInvalidate(target.workspaceId, error)
      throw this.mapError(error, '读取文件差异失败')
    }
  }

  /**
   * Resolve exactly one differing file by accepting the local version
   * (push) or the remote version (pull). No other path is touched.
   */
  async resolveFile(input = {}) {
    const target = await resolveWorkspaceTarget(this.ctx, input)
    const direction = input.direction === 'pull' ? 'pull' : input.direction === 'push' ? 'push' : null
    if (!direction) throw new AppError('INVALID_ARGUMENT', 'direction 必须是 push 或 pull')
    const rel = normalizeRelPath(input.path)
    const { config } = await this._effectiveFor(target.workspaceId)
    const connection = await this.connectionFor(target.workspaceId)
    const backupEnabled = config.backup !== false
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const remoteBackupBase = `${config.remoteDir.replace(/\/+$/, '')}/.dsh-remote-sync-backup/${stamp}`
    // Mutually exclusive with full/auto sync: a per-file write must not race a
    // batch that is writing the same path (B4).
    const release = await this._acquireWriteLock(target.workspaceId, { signal: input.signal })
    try {
    // Inner try keeps the original error mapping; the outer finally always
    // releases the workspace write lock.
    try {
      await connection.connect(input.signal)
      const localInfo = await localStat(target.workspacePath, rel)
      const remoteInfo = await connection.stat(rel, input.signal)
      if ((localInfo && localInfo.type !== 'file') || (remoteInfo && remoteInfo.type !== 'file')) {
        throw new AppError('TYPE_MISMATCH', '该路径是目录或文件/目录类型冲突，暂不支持单独接受；请使用完整同步或把它排除')
      }
      if (!localInfo && !remoteInfo) throw new AppError('FILE_NOT_FOUND', `文件在本地和远程都不存在: ${rel}`)
      let action = ''
      let backupPath = null
      if (direction === 'push') {
        // Accept local: remote becomes identical to this local path.
        if (!localInfo) {
          if (backupEnabled && remoteInfo) {
            backupPath = await connection.backupFile(rel, remoteBackupBase, input.signal).catch((error) => {
              throw new AppError('BACKUP_FAILED', `备份远程文件失败，已取消操作: ${error.message}`)
            })
          }
          await connection.unlink(rel, input.signal)
          action = 'delete-remote'
        } else {
          if (localInfo.size > SYNC_MAX_FILE_BYTES) throw new AppError('FILE_TOO_LARGE', `文件过大，上限 ${Math.round(SYNC_MAX_FILE_BYTES / 1024 / 1024)} MiB`)
          if (backupEnabled && remoteInfo) {
            backupPath = await connection.backupFile(rel, remoteBackupBase, input.signal).catch((error) => {
              throw new AppError('BACKUP_FAILED', `备份远程文件失败，已取消操作: ${error.message}`)
            })
          }
          const data = await readLocalFile(target.workspacePath, rel, { maxBytes: SYNC_MAX_FILE_BYTES })
          await connection.writeFile(rel, data, input.signal)
          action = remoteInfo ? 'overwrite-remote' : 'create-remote'
        }
      } else {
        // Accept remote: local becomes identical to this remote path.
        if (!remoteInfo) {
          if (backupEnabled && localInfo) {
            backupPath = await backupLocalFile(target.workspacePath, backupDirFor(target.workspacePath), rel).catch((error) => {
              throw new AppError('BACKUP_FAILED', `备份本地文件失败，已取消操作: ${error.message}`)
            })
          }
          this._suppressWatcherPath(target.workspaceId, rel)
          await deleteLocalFile(target.workspacePath, rel)
          action = 'delete-local'
        } else {
          if (remoteInfo.size > SYNC_MAX_FILE_BYTES) throw new AppError('FILE_TOO_LARGE', `文件过大，上限 ${Math.round(SYNC_MAX_FILE_BYTES / 1024 / 1024)} MiB`)
          if (backupEnabled && localInfo) {
            backupPath = await backupLocalFile(target.workspacePath, backupDirFor(target.workspacePath), rel).catch((error) => {
              throw new AppError('BACKUP_FAILED', `备份本地文件失败，已取消操作: ${error.message}`)
            })
          }
          const data = await connection.readFile(rel, SYNC_MAX_FILE_BYTES, input.signal)
          this._suppressWatcherPath(target.workspaceId, rel)
          await writeLocalFile(target.workspacePath, rel, data)
          action = localInfo ? 'overwrite-local' : 'create-local'
        }
      }
      this.diffCache.delete(target.workspaceId)
      this.log(target.workspaceId, `单独接受${direction === 'push' ? '本地' : '远程'}版本: ${rel} (${action})`)
      return {
        workspaceId: target.workspaceId,
        path: rel,
        direction,
        action,
        backupPath,
        local: fileSummary(await localStat(target.workspacePath, rel)),
        remote: fileSummary(await connection.stat(rel, input.signal)),
      }
    } catch (error) {
      if (isConnectionError(error)) await this._maybeInvalidate(target.workspaceId, error)
      throw this.mapError(error, '单独同步文件失败')
    }
    } finally {
      release()
    }
  }

  /**
   * Apply a user-composed merge result to one or both sides of exactly one
   * file. Used by the conflict/merge editor for per-hunk resolutions.
   */
  async mergeFile(input = {}) {
    const target = await resolveWorkspaceTarget(this.ctx, input)
    const applyTo = input.applyTo === 'local' || input.applyTo === 'remote' ? input.applyTo : 'both'
    const rel = normalizeRelPath(input.path)
    if (typeof input.content !== 'string') throw new AppError('INVALID_ARGUMENT', '缺少合并后的文件内容')
    const contentBuffer = Buffer.from(input.content, 'utf8')
    if (contentBuffer.byteLength > 8 * 1024 * 1024) throw new AppError('FILE_TOO_LARGE', '合并结果超过 8 MiB 上限')
    const { config } = await this._effectiveFor(target.workspaceId)
    const connection = await this.connectionFor(target.workspaceId)
    const backupEnabled = config.backup !== false
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const remoteBackupBase = `${config.remoteDir.replace(/\/+$/, '')}/.dsh-remote-sync-backup/${stamp}`
    let backupLocal = null
    let backupRemote = null
    // Mutually exclusive with full/auto sync (B4).
    const release = await this._acquireWriteLock(target.workspaceId, { signal: input.signal })
    try {
    // Inner try keeps the original error mapping; the outer finally always
    // releases the workspace write lock.
    try {
      await connection.connect(input.signal)
      const localInfo = await localStat(target.workspacePath, rel)
      const remoteInfo = await connection.stat(rel, input.signal)
      if ((localInfo && localInfo.type !== 'file') || (remoteInfo && remoteInfo.type !== 'file')) {
        throw new AppError('TYPE_MISMATCH', '目录或类型冲突无法通过合并编辑器写入，请使用完整同步或排除')
      }
      if (backupEnabled) {
        if (localInfo) {
          backupLocal = await backupLocalFile(target.workspacePath, backupDirFor(target.workspacePath), rel).catch((error) => {
            throw new AppError('BACKUP_FAILED', `备份本地文件失败，已取消写入: ${error.message}`)
          })
        }
        if (remoteInfo) {
          backupRemote = await connection.backupFile(rel, remoteBackupBase, input.signal).catch((error) => {
            throw new AppError('BACKUP_FAILED', `备份远程文件失败，已取消写入: ${error.message}`)
          })
        }
      }
      if (applyTo === 'both' || applyTo === 'local') {
        this._suppressWatcherPath(target.workspaceId, rel)
        await writeLocalFile(target.workspacePath, rel, contentBuffer)
      }
      if (applyTo === 'both' || applyTo === 'remote') {
        await connection.writeFile(rel, contentBuffer, input.signal)
      }
      this.diffCache.delete(target.workspaceId)
      this.log(target.workspaceId, `应用合并结果: ${rel} (${applyTo})`)
      return {
        workspaceId: target.workspaceId,
        path: rel,
        applyTo,
        bytes: contentBuffer.byteLength,
        backupLocal,
        backupRemote,
        local: fileSummary(await localStat(target.workspacePath, rel)),
        remote: fileSummary(await connection.stat(rel, input.signal)),
      }
    } catch (error) {
      if (isConnectionError(error)) await this._maybeInvalidate(target.workspaceId, error)
      throw this.mapError(error, '应用合并结果失败')
    }
    } finally {
      release()
    }
  }

  /**
   * Resolve several differing paths in one operation (per-file accept).
   * Keeps the 100-path batch limit but reports every dropped input in
   * `skipped: [{path, reason}]` instead of silently truncating.
   */
  async resolveFiles(input = {}) {
    const target = await resolveWorkspaceTarget(this.ctx, input)
    const direction = input.direction === 'pull' ? 'pull' : input.direction === 'push' ? 'push' : null
    if (!direction) throw new AppError('INVALID_ARGUMENT', 'direction 必须是 push 或 pull')
    const rawPaths = Array.isArray(input.paths) ? input.paths : []
    const skipped = []
    const unique = []
    const seen = new Set()
    for (const raw of rawPaths) {
      if (typeof raw !== 'string' || !raw.trim()) {
        skipped.push({ path: typeof raw === 'string' ? raw : String(raw), reason: 'invalid' })
        continue
      }
      let rel
      try {
        rel = normalizeRelPath(raw)
      } catch (error) {
        skipped.push({ path: raw, reason: 'invalid-path', message: error?.message || String(error) })
        continue
      }
      if (seen.has(rel)) {
        skipped.push({ path: rel, reason: 'duplicate' })
        continue
      }
      seen.add(rel)
      unique.push(rel)
    }
    const paths = unique.slice(0, 100)
    for (const rel of unique.slice(100)) skipped.push({ path: rel, reason: 'batch-limit-exceeded' })
    if (paths.length === 0) throw new AppError('INVALID_ARGUMENT', '请至少选择一个文件')
    const results = []
    const failed = []
    for (const itemPath of paths) {
      if (input.signal?.aborted) break
      try {
        results.push(await this.resolveFile({ workspaceId: target.workspaceId, path: itemPath, direction, signal: input.signal }))
      } catch (error) {
        failed.push({ path: itemPath, code: error?.code || 'ERROR', message: error?.message || String(error) })
      }
    }
    return {
      direction,
      total: unique.length,
      requested: rawPaths.length,
      resolved: results.length,
      results,
      failed,
      skipped,
    }
  }

  /** Persist one or more paths (or directory trees) into the workspace exclude rules. */
  async excludePaths(input = {}) {
    const target = await resolveWorkspaceTarget(this.ctx, input)
    const workspaceConfig = await getConfig(target.workspaceId)
    if (!workspaceConfig) throw new AppError('NOT_CONFIGURED', '该工作区尚未配置远程同步')
    const rawItems =
      Array.isArray(input.paths) && input.paths.length > 0 ? input.paths : [{ path: input.path, kind: input.kind }]
    const patterns = []
    const excluded = []
    for (const item of rawItems.slice(0, 200)) {
      const value = typeof item === 'string' ? { path: item } : item
      if (!value || typeof value.path !== 'string' || !value.path) continue
      try {
        const rel = normalizeRelPath(value.path)
        const kind = value.kind === 'dir' ? 'dir' : 'file'
        if (kind === 'dir') patterns.push(rel, `${rel}/**`)
        else patterns.push(rel)
        excluded.push(rel)
      } catch {
        /* skip invalid entry */
      }
    }
    if (patterns.length === 0) throw new AppError('INVALID_ARGUMENT', '没有可排除的路径')
    const excludes = [...new Set([...(workspaceConfig.excludes || []), ...patterns])]
    const next = normalizeConfig(target.workspaceId, workspaceConfig.workspacePath, { ...workspaceConfig, excludes }, configWithDefaults(workspaceConfig))
    await saveConfig(target.workspaceId, next.workspacePath, next)
    this.diffCache.delete(target.workspaceId)
    if (next.autoSync) {
      this.stopWatcher(target.workspaceId)
      await this.startWatcher(target.workspaceId).catch(() => {})
    }
    this.log(target.workspaceId, `已排除同步路径: ${excluded.join(', ')}`)
    return {
      excludes: next.excludes,
      excluded,
      ...(next.excludesTruncated ? { excludesTruncated: true } : {}),
      config: sanitizeConfig(next),
    }
  }

  /** Single-path convenience wrapper used by the agent tool. */
  async excludePath(input = {}) {
    return this.excludePaths({ ...input, paths: [{ path: input.path, kind: input.kind }] })
  }

  /* ------------------------------------------------------------------ */
  /* status                                                             */
  /* ------------------------------------------------------------------ */

  async status(input = {}) {
    const target = await resolveWorkspaceTarget(this.ctx, input)
    const workspace = this.ctx.workspaceRegistry.get(target.workspaceId)
    const storedConfig = await getConfig(target.workspaceId)
    const workspaceConfig = configWithDefaults(storedConfig)
    const server = workspaceConfig ? await this._resolveServer(target.workspaceId, workspaceConfig) : null
    const configured = isConfigured(workspaceConfig, server)
    if (!configured) {
      // Drop comparison-derived state from removed or incomplete configs so the
      // UI never shows a stale diff/notice. With a stored (but incomplete)
      // config, keep auto-sync health/last sync so an auto-sync failure stays
      // visible while the user fixes the server/remote folder.
      this.diffCache.delete(target.workspaceId)
      this.lastNotices.delete(target.workspaceId)
      await this.invalidateConnection(target.workspaceId).catch(() => {})
      if (!storedConfig) {
        this.lastAutoSync.delete(target.workspaceId)
        this.lastStartupChecks.delete(target.workspaceId)
        this.lastSyncResults.delete(target.workspaceId)
        this.autoSyncHealth.delete(target.workspaceId)
        this.activity.delete(target.workspaceId)
      }
    }
    const cached = this.connections.get(target.workspaceId)
    const diff = configured ? this.diffCache.get(target.workspaceId) : null
    const [password, passphrase] = server
      ? await Promise.all([
          hasSecret(this.ctx.credentials, server.id, 'password'),
          hasSecret(this.ctx.credentials, server.id, 'passphrase'),
        ])
      : [false, false]
    return {
      workspaceId: target.workspaceId,
      workspaceTitle: workspaceTitle(workspace, this.ctx.workspaceRegistry),
      workspacePath: target.workspacePath,
      configured,
      serverId: server?.id || '',
      serverName: server ? serverLabel(server) : '',
      server: sanitizeServer(server),
      autoSync: Boolean(workspaceConfig?.autoSync),
      autoSyncDeletes: Boolean(workspaceConfig?.autoSyncDeletes),
      manualDeleteExtras: Boolean(workspaceConfig?.manualDeleteExtras),
      startupCheck: workspaceConfig ? workspaceConfig.startupCheck !== false : true,
      backupKeep: workspaceConfig ? workspaceConfig.backupKeep : null,
      watching: this.watchers.has(target.workspaceId),
      config: workspaceConfig ? sanitizeConfig(workspaceConfig) : null,
      active: this.activeOperations(target.workspaceId),
      autoSyncHealth: this._autoSyncHealthView(target.workspaceId, workspaceConfig),
      lastStartupCheck: this.lastStartupChecks.get(target.workspaceId) || null,
      lastSync: this.lastSyncResults.get(target.workspaceId) || null,
      hasPassword: password,
      hasPassphrase: passphrase,
      connection: {
        connected: Boolean(cached?.connection?.client),
        host: server?.host || '',
        port: server?.port || 22,
        username: server?.username || '',
        remoteDir: workspaceConfig?.remoteDir || '',
      },
      lastDiff: diff
        ? {
            at: diff.at,
            stats: diff.stats,
            mismatch: diff.entries.length > 0,
            total: diff.entries.length,
            top: diff.entries.slice(0, 12),
          }
        : null,
      lastAutoSync: this.lastAutoSync.get(target.workspaceId) || null,
      lastNotice: this.lastNotices.get(target.workspaceId) || null,
      knownHost: server?.host ? await getKnownHost(server.host, server.port).catch(() => null) : null,
      storage: await storageInfo(),
      activity: this.activity.get(target.workspaceId) || [],
    }
  }

  /** autoSyncHealth for one workspace (B contract shape). */
  _autoSyncHealthView(workspaceId, workspaceConfig) {
    const record = this.autoSyncHealth.get(workspaceId) || {
      lastRunAt: null,
      lastSuccessAt: null,
      consecutiveFailures: 0,
      lastError: null,
    }
    const autoSyncEnabled = Boolean(workspaceConfig?.autoSync)
    const watcherState = this.watchers.get(workspaceId)
    let state = 'off'
    if (autoSyncEnabled) {
      if (!watcherState) state = 'stopped'
      else if (record.consecutiveFailures > 0) state = 'degraded'
      else state = 'active'
    }
    return {
      state,
      lastRunAt: record.lastRunAt ?? null,
      lastSuccessAt: record.lastSuccessAt ?? null,
      consecutiveFailures: record.consecutiveFailures || 0,
      lastError: record.lastError ?? null,
      pendingFiles: watcherState ? watcherState.pending.size : 0,
    }
  }

  /* ------------------------------------------------------------------ */
  /* auto-sync watcher                                                  */
  /* ------------------------------------------------------------------ */

  _autoSyncRecord(workspaceId) {
    let record = this.autoSyncHealth.get(workspaceId)
    if (!record) {
      record = { lastRunAt: null, lastSuccessAt: null, consecutiveFailures: 0, lastError: null }
      this.autoSyncHealth.set(workspaceId, record)
    }
    return record
  }

  /**
   * Remember that this plugin itself is about to write a local path (pull,
   * accept-remote, merge). The watcher consumes the matching event instead of
   * pushing it back. Exact path + short TTL so a real user save of the same
   * file after the write is still uploaded.
   */
  _suppressWatcherPath(workspaceId, rel, ttlMs = 2500) {
    const key = normalizeRelPath(rel)
    if (!key) return
    let map = this.suppressedWatcherEvents.get(workspaceId)
    if (!map) {
      map = new Map()
      this.suppressedWatcherEvents.set(workspaceId, map)
    }
    const now = Date.now()
    if (map.size > 512) {
      for (const [entry, until] of map) if (until < now) map.delete(entry)
    }
    map.set(key, now + ttlMs)
  }

  /** True when this event echoes one of our own local writes. */
  _consumeSuppressedWatcher(workspaceId, rel) {
    const map = this.suppressedWatcherEvents.get(workspaceId)
    if (!map) return false
    const until = map.get(rel)
    if (until === undefined) return false
    // Keep the entry for the whole TTL: one write can emit several events on
    // Windows (rename + change), and all of them are still our own echo.
    if (until < Date.now()) {
      map.delete(rel)
      return false
    }
    return true
  }

  /** Idempotent watcher start: concurrent callers share one pendingStart. */
  async startWatcher(workspaceId) {
    if (this.disposed) return
    if (this.watchers.has(workspaceId)) return
    const pendingStart = this.watcherStarts.get(workspaceId)
    if (pendingStart) return pendingStart
    const promise = this._startWatcher(workspaceId).finally(() => {
      this.watcherStarts.delete(workspaceId)
    })
    this.watcherStarts.set(workspaceId, promise)
    return promise
  }

  async _startWatcher(workspaceId) {
    const stored = await getConfig(workspaceId)
    if (!stored?.autoSync) return
    const workspaceConfig = configWithDefaults(stored)
    const server = await this._resolveServer(workspaceId, workspaceConfig)
    if (!isConfigured(workspaceConfig, server)) {
      this._recordAutoSyncFailure(workspaceId, new Error('工作区尚未完整配置（服务器/远程目录），自动同步监听未启动'))
      return
    }
    const workspace = this.ctx.workspaceRegistry.get(workspaceId)
    if (!workspace) {
      this._recordAutoSyncFailure(workspaceId, new Error('工作区当前不可用，自动同步监听未启动'))
      return
    }
    const workspacePath = workspaceDirectory(this.ctx.workspaceRegistry, workspace)
    if (!workspacePath) {
      this._recordAutoSyncFailure(workspaceId, new Error('无法读取工作区主目录，自动同步监听未启动'))
      return
    }
    let watcher
    try {
      watcher = watch(workspacePath, { recursive: true })
    } catch (error) {
      this._recordAutoSyncFailure(workspaceId, new Error(`无法监听工作区变化: ${error.message}`))
      this.warn(`无法监听工作区变化（自动同步不可用）: ${error.message}`)
      return
    }
    const state = {
      workspaceId,
      watcher,
      pending: new Set(),
      timer: null,
      firstEventAt: 0,
      lastEventAt: 0,
      flushing: false,
      flushQueued: false,
      cancelled: false,
      retryAt: 0,
      consecutiveFailures: 0,
    }
    // Changes that were queued before the last stop/restart must not be lost.
    const recovered = this.recoveredPending.get(workspaceId)
    if (recovered?.length) {
      for (const rel of recovered) state.pending.add(rel)
      this.recoveredPending.delete(workspaceId)
      this.log(workspaceId, `恢复上次未处理完的 ${recovered.length} 个变更`)
    }
    watcher.on('change', (_event, filename) => {
      if (state.cancelled) return
      if (!filename) {
        // A change we cannot attribute to a path: force a real compare instead
        // of silently dropping the event.
        this._markNeedsReconcile(workspaceId, '文件监听事件缺少文件名')
        return
      }
      const rel = String(filename).replace(/\\/g, '/').replace(/^\/+/, '')
      if (!rel) {
        this._markNeedsReconcile(workspaceId, '文件监听事件路径为空')
        return
      }
      // Our own atomic-write temp files and backup copies are never user edits.
      if (isReservedTempName(rel) || rel.split('/').includes(BACKUP_DIR_NAME)) return
      // Pulling/accepted remote files/merged results are written locally by
      // this plugin itself: skip the echo so auto-sync does not push it back.
      if (this._consumeSuppressedWatcher(workspaceId, rel)) return
      if (isExcluded(rel, workspaceConfig.excludes)) return
      state.pending.add(rel)
      const now = Date.now()
      if (!state.firstEventAt) state.firstEventAt = now
      state.lastEventAt = now
      this._scheduleWatcherFlush(state)
    })
    watcher.on('error', (error) => {
      this._recordAutoSyncFailure(workspaceId, new Error(`自动同步监听失败: ${error.message}`))
      this.warn(`自动同步监听失败: ${error.message}`)
      this._restartWatcher(workspaceId)
    })
    this.watchers.set(workspaceId, state)
    this.watcherRestarts.set(workspaceId, 0)
    // A watcher that failed before (for example after an upgrade where the
    // workspace path could not be read) leaves a persisted start error. Now
    // that the watcher runs, that error is stale: show the healthy state
    // instead of "degraded" until the next sync.
    const health = this._autoSyncRecord(workspaceId)
    if (
      health.lastError &&
      /(无法监听工作区变化|自动同步监听|监听未启动|工作区当前不可用|工作区尚未完整配置|无法读取工作区主目录)/.test(String(health.lastError))
    ) {
      health.lastError = null
      health.consecutiveFailures = 0
    }
    this.persistState()
    this.log(workspaceId, '自动同步监听已启动')
    if (state.pending.size > 0) this._scheduleWatcherFlush(state, 0)
  }

  /**
   * Restart a watcher that reported an error, with a bounded backoff
   * (1s/5s/30s, at most AUTO_SYNC_WATCHER_MAX_RESTARTS attempts). Giving up
   * marks the workspace as needing a manual reconcile so the failure stays
   * visible instead of silently disabling auto-sync forever.
   */
  _restartWatcher(workspaceId) {
    const attempts = this.watcherRestarts.get(workspaceId) || 0
    this.stopWatcher(workspaceId)
    if (this.disposed) return
    if (attempts >= AUTO_SYNC_WATCHER_MAX_RESTARTS) {
      this._markNeedsReconcile(workspaceId, `自动同步监听连续失败 ${attempts} 次`)
      this.warn(`自动同步监听连续失败 ${attempts} 次，已停止重试；请手动同步或重启 Host（工作区 ${workspaceId}）`)
      return
    }
    this.watcherRestarts.set(workspaceId, attempts + 1)
    const delay = AUTO_SYNC_WATCHER_BACKOFF_MS[Math.min(attempts, AUTO_SYNC_WATCHER_BACKOFF_MS.length - 1)]
    this.log(workspaceId, `自动同步监听将在 ${Math.round(delay / 1000)}s 后重启（第 ${attempts + 1} 次）`)
    const timer = setTimeout(() => {
      void this.startWatcher(workspaceId).catch((error) => this.warn(`重启自动同步监听失败: ${error?.message || error}`))
    }, delay)
    timer.unref?.()
  }

  /**
   * Debounce with a hard maxWait: a flush happens at most AUTO_SYNC_MAX_WAIT_MS
   * after the first pending event, even while new writes keep arriving.
   */
  _scheduleWatcherFlush(state, delayOverride) {
    if (state.timer) clearTimeout(state.timer)
    let delay = AUTO_SYNC_DEBOUNCE_MS
    if (state.firstEventAt) {
      const remaining = state.firstEventAt + AUTO_SYNC_MAX_WAIT_MS - Date.now()
      delay = Math.max(0, Math.min(delay, remaining))
    }
    const retryDelay = state.retryAt - Date.now()
    if (retryDelay > 0) delay = Math.max(delay, retryDelay)
    if (Number.isFinite(Number(delayOverride))) delay = Math.max(0, Number(delayOverride))
    const workspaceId = state.workspaceId
    state.timer = setTimeout(() => {
      state.timer = null
      void this.flushWatcher(workspaceId).catch((error) => {
        this.warn(`自动同步失败: ${error?.message || error}`)
      })
    }, delay)
  }

  stopWatcher(workspaceId) {
    const state = this.watchers.get(workspaceId)
    if (!state) return
    this.watchers.delete(workspaceId)
    state.cancelled = true
    if (state.timer) {
      clearTimeout(state.timer)
      state.timer = null
    }
    // Keep unapplied changes so the next start (or the post-restart reconcile)
    // can finish them instead of losing them with the watcher (B3).
    if (state.pending.size > 0) {
      const existing = this.recoveredPending.get(workspaceId) || []
      this.recoveredPending.set(workspaceId, [...new Set([...existing, ...state.pending])].slice(0, 5000))
    }
    state.pending.clear()
    try {
      state.watcher.close()
    } catch {
      /* ignore */
    }
    this.log(workspaceId, '自动同步监听已停止')
    this.persistState()
  }

  _recordAutoSyncFailure(workspaceId, error) {
    const record = this._autoSyncRecord(workspaceId)
    record.lastRunAt = Date.now()
    record.consecutiveFailures = (record.consecutiveFailures || 0) + 1
    record.lastError = error?.message ? String(error.message) : String(error)
    const state = this.watchers.get(workspaceId)
    if (state) {
      state.consecutiveFailures = record.consecutiveFailures
      const backoff = AUTO_SYNC_BACKOFF_MS[Math.min(record.consecutiveFailures - 1, AUTO_SYNC_BACKOFF_MS.length - 1)]
      state.retryAt = Date.now() + backoff
    }
    this.log(workspaceId, `自动同步失败：${record.lastError}`)
    this.persistState()
    if (isConnectionError(error)) void this._maybeInvalidate(workspaceId, error)
  }

  _recordAutoSyncSuccess(workspaceId) {
    const record = this._autoSyncRecord(workspaceId)
    record.lastRunAt = Date.now()
    record.lastSuccessAt = record.lastRunAt
    record.consecutiveFailures = 0
    record.lastError = null
    const state = this.watchers.get(workspaceId)
    if (state) {
      state.consecutiveFailures = 0
      state.retryAt = 0
    }
    this.persistState()
  }

  async flushWatcher(workspaceId) {
    const state = this.watchers.get(workspaceId)
    if (!state) return
    if (state.flushing) {
      state.flushQueued = true
      return
    }
    if (state.timer) {
      clearTimeout(state.timer)
      state.timer = null
    }
    if (state.retryAt > Date.now()) {
      this._scheduleWatcherFlush(state)
      return
    }
    if (state.pending.size === 0) {
      state.firstEventAt = 0
      return
    }
    // An auto-sync batch of this workspace already owns the write lock. Waiting
    // on it only burns LOCK_WAIT_MS and records a bogus "auto-sync failed"
    // (observed as 19x "正在等待自动同步完成（已排队 90s）") while that batch is
    // simply busy. There is nothing to gain from a second batch: `pending` is
    // shared state, so the running batch's `finally` re-schedules this flush.
    const holder = this.locks.get(workspaceId)?.holder
    const batchRunning = holder?.kind === 'auto-sync' && this._activeOperations(workspaceId).some((op) => op.kind === 'auto-sync')
    if (batchRunning) {
      state.flushQueued = true
      if (!state.firstEventAt) state.firstEventAt = Date.now()
      return
    }
    state.flushing = true
    state.flushQueued = false
    const operation = this._createOperation({ workspaceId, kind: 'auto-sync', direction: 'push' })
    const deadlineMs = this.autoSyncBatchDeadlineMs
    const deadlineLabel = deadlineMs >= 1000 ? `${Math.round(deadlineMs / 1000)}s` : `${deadlineMs}ms`
    const deadline = setTimeout(() => {
      if (operation.finishedAt) return
      operation.deadlineExceeded = true
      operation.cancelRequested = true
      this.warn(`自动同步批次超过 ${deadlineLabel} 仍未完成，已中止并放回队列（工作区 ${workspaceId}）`)
      try {
        operation.controller.abort()
      } catch {
        /* ignore */
      }
    }, deadlineMs)
    deadline.unref?.()
    try {
      let outcome = null
      try {
        outcome = await this.withLock(workspaceId, () => this._autoSyncBatchBody(workspaceId, state, operation), {
          meta: { operation },
          waitMs: LOCK_WAIT_MS,
          signal: operation.controller.signal,
        })
      } finally {
        // The deadline only guards the region that holds the write lock; the
        // best-effort backup cleanup below must not trip a spurious timeout.
        clearTimeout(deadline)
      }
      if (outcome && !outcome.cancelled) {
        operation.result = outcome
        if (outcome.failed.length > 0) {
          this._recordAutoSyncFailure(workspaceId, outcome.connectionError || new Error(outcome.errors[0] || `${outcome.failed.length} 个文件推送失败`))
        } else if (outcome.timedOut) {
          this._recordAutoSyncFailure(
            workspaceId,
            outcome.connectionError || new Error(`自动同步批次超过 ${deadlineLabel} 未完成，已中止，未完成的文件稍后重试`),
          )
        } else if (outcome.files > 0) {
          this._recordAutoSyncSuccess(workspaceId)
        }
        if (outcome.pushed || outcome.deleted || outcome.failed.length) {
          await this.cleanupBackups(workspaceId).catch(() => {})
        }
      }
    } catch (error) {
      operation.error = error
      // A user cancel is not an auto-sync failure: it must not degrade health
      // (the abort surfaces as BUSY when the batch was still waiting for the
      // lock, and as AbortError once it was applying changes).
      if (!isAbortError(error) && !operation.cancelledByUser) this._recordAutoSyncFailure(workspaceId, error)
    } finally {
      clearTimeout(deadline)
      this._finishOperation(operation)
      state.flushing = false
      this.persistState()
      if (state.cancelled) return
      if (operation.cancelledByUser) {
        // A user cancel pauses auto-sync: requeued paths stay in `pending`
        // (persisted in state.json) and resume on the next filesystem change or
        // when auto-sync is re-enabled. Re-scheduling here would start another
        // batch ~1s later, which is exactly what makes a cancel look ignored.
        state.firstEventAt = 0
        state.flushQueued = false
        this.log(workspaceId, `自动同步已取消：剩余 ${state.pending.size} 个变更保留，等下次文件变化再继续`)
        return
      }
      if (state.pending.size > 0 || state.flushQueued) {
        if (!state.firstEventAt) state.firstEventAt = Date.now()
        const retryDelay = state.retryAt - Date.now()
        this._scheduleWatcherFlush(state, retryDelay > 0 ? retryDelay : AUTO_SYNC_DEBOUNCE_MS)
      } else {
        state.firstEventAt = 0
      }
    }
  }

  /**
   * One bounded auto-sync batch. Runs under the workspace write lock, takes at
   * most AUTO_SYNC_BATCH_FILES / AUTO_SYNC_BATCH_BYTES from the pending set
   * (the rest stays queued), shares one backup stamp and re-reads the config
   * before every file so disabling auto-sync or editing excludes takes effect
   * mid-batch.
   */
  async _autoSyncBatchBody(workspaceId, state, operation) {
    const stored = await getConfig(workspaceId)
    if (!stored?.autoSync) {
      state.pending.clear()
      return null
    }
    const workspace = this.ctx.workspaceRegistry.get(workspaceId)
    if (!workspace) return null
    const workspacePath = workspaceDirectory(this.ctx.workspaceRegistry, workspace)
    if (!workspacePath) return null
    let effective
    try {
      effective = await this._effectiveFor(workspaceId)
    } catch (error) {
      this._recordAutoSyncFailure(workspaceId, error)
      return null
    }
    const { config } = effective
    operation.phase = 'apply'
    const batchStamp = backupStamp()
    // The batch is abortable: the caller's deadline/cancel aborts
    // `operation.controller`, and every remote call below honours its signal, so
    // a stalled transport can never pin the workspace write lock indefinitely.
    const signal = operation.controller.signal
    const batch = []
    let batchBytes = 0
    const statErrors = new Map()
    for (const rel of [...state.pending]) {
      if (operation.cancelRequested || state.cancelled || signal.aborted) break
      let info = null
      try {
        info = await localStat(workspacePath, rel)
      } catch (error) {
        // Cannot tell whether the file still exists: never delete on a guess.
        statErrors.set(rel, error)
        info = null
      }
      const size = info?.type === 'file' ? info.size : 0
      if (batch.length >= AUTO_SYNC_BATCH_FILES || (batchBytes + size > AUTO_SYNC_BATCH_BYTES && batch.length > 0)) break
      state.pending.delete(rel)
      batch.push(rel)
      batchBytes += size
    }
    this.persistState()
    if (batch.length === 0) return null
    const aborted = () => operation.cancelRequested || state.cancelled || signal.aborted
    if (aborted()) {
      // Stopped while selecting the batch: nothing has been attempted yet, so
      // every path goes back to the queue. Report a structured outcome so a
      // deadline is still visible in `autoSyncHealth`.
      for (const rel of batch) state.pending.add(rel)
      return {
        at: Date.now(),
        files: batch.length,
        pushed: 0,
        deleted: 0,
        skipped: 0,
        pushedFiles: [],
        deletedFiles: [],
        failed: [],
        errors: [],
        batchStamp,
        cancelled: !operation.deadlineExceeded,
        cancelledByUser: Boolean(operation.cancelledByUser),
        timedOut: Boolean(operation.deadlineExceeded),
        connectionError: null,
      }
    }
    const summary = {
      at: Date.now(),
      files: batch.length,
      pushed: 0,
      deleted: 0,
      skipped: 0,
      pushedFiles: [],
      deletedFiles: [],
      failed: [],
      errors: [],
      batchStamp,
      cancelled: false,
      cancelledByUser: false,
      timedOut: false,
      connectionError: null,
    }
    this.log(workspaceId, `自动同步开始：${batch.length} 个文件（批次备份 ${batchStamp}）`)
    operation.total = batch.length
    operation.processed = 0
    for (let index = 0; index < batch.length; index += 1) {
      const rel = batch[index]
      operation.processed = index
      if (aborted()) {
        for (const rest of batch.slice(index)) state.pending.add(rest)
        if (operation.deadlineExceeded) summary.timedOut = true
        else {
          summary.cancelled = true
          summary.cancelledByUser = Boolean(operation.cancelledByUser)
        }
        break
      }
      // Re-read the config before each file: excludes/backup/autoSyncDeletes
      // may have changed since the batch started.
      const latestStored = await getConfig(workspaceId)
      if (!latestStored?.autoSync) {
        for (const rest of batch.slice(index)) state.pending.add(rest)
        summary.cancelled = true
        break
      }
      const latestConfig = configWithDefaults(latestStored)
      if (isExcluded(rel, latestConfig.excludes || [])) {
        summary.skipped += 1
        continue
      }
      const backupBase = `${String(latestConfig.remoteDir).replace(/\/+$/, '')}/${BACKUP_DIR_NAME}/${batchStamp}`
      try {
        if (statErrors.has(rel)) {
          // The local stat failed (permissions/IO): the file may still exist, so
          // it must never be deleted from an auto-sync batch (A1).
          summary.skipped += 1
          summary.errors.push(`${rel}: 无法确认本地文件状态（${statErrors.get(rel)?.message || 'stat failed'}），已跳过删除`)
          continue
        }
        const info = await localStat(workspacePath, rel)
        if (!info) {
          const health = this._autoSyncRecord(workspaceId)
          if (latestConfig.autoSyncDeletes && !health.needsReconcile && !this.reconcileNeeded.has(workspaceId)) {
            const connection = await this.connectionFor(workspaceId)
            await connection.unlink(rel, signal)
            summary.deleted += 1
            summary.deletedFiles.push(rel)
          } else {
            summary.skipped += 1
          }
          continue
        }
        if (info.type !== 'file') {
          summary.skipped += 1
          continue
        }
        if (info.size > AUTO_SYNC_MAX_BYTES) {
          summary.skipped += 1
          summary.errors.push(`${rel}: 文件超过自动同步上限 ${Math.round(AUTO_SYNC_MAX_BYTES / 1024 / 1024)} MiB，已跳过`)
          continue
        }
        const connection = await this.connectionFor(workspaceId)
        const pushed = await pushSingleFile({
          localRoot: workspacePath,
          rel,
          remote: connection,
          remoteDir: latestConfig.remoteDir,
          backup: latestConfig.backup !== false,
          maxFileBytes: AUTO_SYNC_MAX_BYTES,
          backupBase,
          signal,
        })
        if (pushed.action === 'create' || pushed.action === 'overwrite') {
          summary.pushed += 1
          summary.pushedFiles.push(rel)
        } else summary.skipped += 1
      } catch (error) {
        if (isAbortError(error)) {
          for (const rest of batch.slice(index)) state.pending.add(rest)
          if (operation.deadlineExceeded) summary.timedOut = true
          else {
            summary.cancelled = true
            summary.cancelledByUser = Boolean(operation.cancelledByUser)
          }
          break
        }
        summary.failed.push(rel)
        summary.errors.push(`${rel}: ${error?.message || error}`)
        if (isConnectionError(error)) summary.connectionError = error
      }
    }
    operation.processed = batch.length
    // A push that failed (transport/authentication/permission/…) is not on the
    // remote yet, so it must stay queued: dropping it would silently lose the
    // change. The next flush retries it behind the health backoff.
    for (const rel of summary.failed) state.pending.add(rel)
    this.lastAutoSync.set(workspaceId, summary)
    if (summary.pushed || summary.deleted || summary.failed.length || summary.timedOut) {
      this.log(
        workspaceId,
        `自动同步：推送 ${summary.pushed}，删除 ${summary.deleted}，跳过 ${summary.skipped}${summary.failed.length ? `，失败 ${summary.failed.length}` : ''}${summary.timedOut ? '（批次超时中止，未完成的文件已放回队列）' : summary.cancelled ? '（已取消）' : ''}`,
      )
    }
    this.diffCache.delete(workspaceId)
    return summary
  }

  /* ------------------------------------------------------------------ */
  /* backup retention                                                   */
  /* ------------------------------------------------------------------ */

  /**
   * Keep only the newest `backupKeep` backup directories on the remote and in
   * the local workspace. Best-effort and throttled to once per 10 minutes per
   * workspace; only ISO-stamp directory names are ever deleted.
   */
  async cleanupBackups(workspaceId, options = {}) {
    if (!workspaceId) return { deleted: 0 }
    const last = this.backupCleanupAt.get(workspaceId) || 0
    if (options.force !== true && Date.now() - last < BACKUP_CLEANUP_MIN_INTERVAL_MS) return { deleted: 0, skipped: true }
    this.backupCleanupAt.set(workspaceId, Date.now())
    const stored = await getConfig(workspaceId)
    const workspaceConfig = configWithDefaults(stored)
    if (!workspaceConfig) return { deleted: 0 }
    const keep = Number(workspaceConfig.backupKeep ?? 20)
    if (!Number.isInteger(keep) || keep <= 0) return { deleted: 0, kept: 0 }
    const result = { deleted: 0, localDeleted: 0, remoteDeleted: 0, kept: keep }
    const workspacePath =
      workspaceDirectory(this.ctx.workspaceRegistry, this.ctx.workspaceRegistry.get(workspaceId)) || workspaceConfig.workspacePath
    if (workspacePath) {
      try {
        const local = await cleanupLocalBackups(workspacePath, keep)
        result.localDeleted = local.deleted
        result.deleted += local.deleted
      } catch (error) {
        this.warn(`清理本地旧备份失败: ${error?.message || error}`)
      }
    }
    try {
      const { config } = await this._effectiveFor(workspaceId)
      const connection = await this.connectionFor(workspaceId)
      const backupRoot = `${String(config.remoteDir).replace(/\/+$/, '')}/${BACKUP_DIR_NAME}`
      let stamps = []
      try {
        const listing = await connection.listDirectoryAbsolute(backupRoot)
        stamps = listing.dirs.filter((entry) => BACKUP_STAMP_RE.test(entry.name)).map((entry) => entry.name).sort()
      } catch {
        stamps = []
      }
      const excess = stamps.length - keep
      if (excess > 0) {
        for (const stamp of stamps.slice(0, excess)) {
          try {
            await connection.removeTreeAbs(`${backupRoot}/${stamp}`)
            result.remoteDeleted += 1
            result.deleted += 1
          } catch (error) {
            this.warn(`清理远程旧备份 ${stamp} 失败: ${error?.message || error}`)
          }
        }
      }
    } catch (error) {
      if (!['NOT_CONFIGURED', 'SERVER_NOT_CONFIGURED', 'REMOTE_DIR_NOT_CONFIGURED'].includes(error?.code)) {
        this.warn(`清理远程旧备份失败: ${error?.message || error}`)
      }
    }
    if (result.deleted > 0) this.log(workspaceId, `已清理 ${result.deleted} 个旧备份目录（保留最新 ${keep} 个）`)
    return result
  }

  /* ------------------------------------------------------------------ */
  /* agent integration                                                  */
  /* ------------------------------------------------------------------ */

  async onAgentCreated({ agent, source } = {}) {
    try {
      if (!agent || !agent.session) return
      if (agent.session.header?.origin === 'subagent') return
      if (source === 'compact') return
      const sessionId = agent.session.id
      if (this.checkedSessions.has(sessionId)) return
      if (this.agentChecksActive >= 2) return
      this.checkedSessions.add(sessionId)
      this.agentChecksActive += 1
      try {
        await this.checkAgentWorkspace(agent)
      } finally {
        this.agentChecksActive -= 1
      }
    } catch (error) {
      if (!['NOT_CONFIGURED', 'REMOTE_DIR_MISSING', 'LOCAL_DIR_MISSING', 'WORKSPACE_NOT_FOUND', 'SERVER_NOT_CONFIGURED', 'REMOTE_DIR_NOT_CONFIGURED'].includes(error?.code)) {
        this.warn(`会话启动对比失败: ${error?.message || error}`)
      }
    }
  }

  async checkAgentWorkspace(agent) {
    let target
    try {
      target = await resolveWorkspaceTarget(this.ctx, { agent })
    } catch {
      return
    }
    let effective
    try {
      effective = await this._effectiveFor(target.workspaceId)
    } catch {
      // Unconfigured workspaces are not a startup-check failure.
      return
    }
    if (effective.workspaceConfig.startupCheck === false) return
    const workspaceId = target.workspaceId
    const startedAt = Date.now()
    const operation = this._createOperation({ workspaceId, kind: 'startup-check' })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), STARTUP_CHECK_TIMEOUT_MS)
    const signal = combineSignals([controller.signal, operation.controller.signal])
    const recordStartupCheck = (record) => {
      this.lastStartupChecks.set(workspaceId, record)
      operation.result = record
      this.persistState()
      if (!record.ok) {
        this.log(workspaceId, record.cancelled ? `会话启动检测中断：${record.error || '已取消'}` : `会话启动检测失败：${record.error}`)
        this.warn(`会话启动检测未完成: ${record.error || '已取消'}`)
      } else if (record.realDifferences > 0) {
        this.log(workspaceId, `会话启动检测：${record.realDifferences} 处真实差异（共 ${record.comparedEntries} 处）`)
      }
    }
    try {
      const cached = this.diffCache.get(workspaceId)
      let full
      let reusedCache = false
      if (cached && Date.now() - cached.at <= STARTUP_CHECK_CACHE_MS) {
        reusedCache = true
        full = {
          entries: cached.entries,
          stats: cached.stats,
          warnings: cached.warnings,
          perf: cached.perf,
          workspacePath: target.workspacePath,
          remoteDir: effective.config.remoteDir,
          at: cached.at,
        }
        operation.total = cached.entries.length
        operation.processed = cached.entries.length
      } else {
        full = await this._compare(target, { signal, operation })
      }
      const realEntries = full.entries.filter(isRealDifferenceEntry)
      const mtimeCandidates = full.entries.filter((entry) => entry.kind === 'different' && entry.reason === 'mtime').length
      const record = {
        at: Date.now(),
        ok: true,
        cancelled: false,
        durationMs: Date.now() - startedAt,
        comparedEntries: full.entries.length,
        error: null,
        realDifferences: realEntries.length,
        mtimeCandidates,
        reusedCache,
        cachedAt: reusedCache ? full.at : null,
      }
      recordStartupCheck(record)
      if (realEntries.length === 0) {
        this.lastNotices.set(workspaceId, {
          at: Date.now(),
          total: full.entries.length,
          real: 0,
          mtimeCandidates,
          stats: full.stats,
          summary: mtimeCandidates > 0 ? `仅 ${mtimeCandidates} 处时间戳候选，未提示` : '没有差异',
          injected: false,
        })
        return
      }
      const noticeEntries = realEntries
      const backup = effective.config.backup !== false
      const pushPlan = buildPlan(noticeEntries, 'push', { deleteExtras: Boolean(effective.workspaceConfig.manualDeleteExtras), backup })
      const pullPlan = buildPlan(noticeEntries, 'pull', { deleteExtras: Boolean(effective.workspaceConfig.manualDeleteExtras), backup })
      const text = this.buildMismatchNotice({ ...full, entries: noticeEntries }, effective.config, pushPlan, pullPlan, {
        autoSync: Boolean(effective.workspaceConfig.autoSync),
        mtimeCandidates,
        realDifferences: realEntries.length,
      })
      agent.inject({
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text }],
        source: {
          kind: 'remote-workspace-sync',
          form: 'notice',
          summary: `${realEntries.length} 处本地/远程差异`,
        },
      })
      this.lastNotices.set(workspaceId, {
        at: Date.now(),
        total: full.entries.length,
        real: realEntries.length,
        mtimeCandidates,
        stats: full.stats,
        summary: `${realEntries.length} 处差异`,
        injected: true,
      })
    } catch (error) {
      const cancelled = isAbortError(error) || controller.signal.aborted
      const durationMs = Date.now() - startedAt
      const record = {
        at: Date.now(),
        ok: false,
        cancelled,
        durationMs,
        comparedEntries: 0,
        error: cancelled
          ? `启动检测超时或已取消（上限 ${Math.round(STARTUP_CHECK_TIMEOUT_MS / 1000)}s）`
          : dedupeMessagePrefix(error?.message || String(error)),
        realDifferences: 0,
        mtimeCandidates: 0,
      }
      operation.error = error
      recordStartupCheck(record)
    } finally {
      clearTimeout(timer)
      this._finishOperation(operation)
    }
  }

  buildMismatchNotice(full, config, pushPlan, pullPlan, options = {}) {
    const kindLabels = {
      'local-only': '仅本地存在',
      'remote-only': '仅远程存在',
      different: '内容不同',
      'type-mismatch': '类型冲突',
      'local-only-dir': '仅本地目录',
      'remote-only-dir': '仅远程目录',
    }
    const lines = []
    lines.push('[远程工作区同步] 后台提示：检测到本地工作区与远程服务器目录不一致。')
    lines.push(`- 本地: ${full.workspacePath}`)
    lines.push(`- 服务器: ${config.username}@${config.host}:${config.port}`)
    lines.push(`- 远程文件夹: ${config.remoteDir}`)
    lines.push(
      `- 统计: 仅本地 ${full.stats.localOnly}，仅远程 ${full.stats.remoteOnly}，内容不同 ${full.stats.different}，类型冲突 ${full.stats.typeMismatch}。`,
    )
    const realCount = Number.isFinite(Number(options.realDifferences)) ? Number(options.realDifferences) : full.entries.length
    lines.push(
      `- 已校验差异 ${realCount} 项${options.mtimeCandidates > 0 ? `；另有 ${options.mtimeCandidates} 项仅时间戳候选（未校验，可用 remote_diff 确认）` : ''}。`,
    )
    const listed = full.entries.slice(0, 15)
    if (listed.length > 0) {
      lines.push(`- 差异明细（前 ${listed.length} 项，共 ${full.entries.length} 项）:`)
      for (const entry of listed) lines.push(`  - [${kindLabels[entry.kind] || entry.kind}] ${entry.path}`)
    }
    lines.push('')
    lines.push('如果选择同步，后果如下：')
    for (const line of describePlan(pushPlan, { lang: 'zh', remoteDir: config.remoteDir }).lines) lines.push(`- 同步到远程：${line}`)
    for (const line of describePlan(pullPlan, { lang: 'zh', remoteDir: config.remoteDir }).lines) lines.push(`- 同步到本地：${line}`)
    lines.push('')
    if (options.autoSync) {
      lines.push('- 自动同步当前已开启：它只在本地文件保存后推送（只推不拉），不会把远程改动带回来。')
    } else {
      lines.push('- 自动同步当前未开启。')
    }
    lines.push(
      '这是会话启动时的后台提示，不需要打断用户当前任务。如果用户接下来要处理同步，先用 remote_diff 或 remote_sync（dryRun:true）展示完整差异和后果，并在用户明确要求后再执行同步；不要强制调用 ask_user_question，可以在回复中简要提及并让用户决定。',
    )
    return lines.join('\n')
  }

  async resolveToolTarget(args, exec) {
    if (args && typeof args.workspaceId === 'string' && args.workspaceId) {
      return resolveWorkspaceTarget(this.ctx, { workspaceId: args.workspaceId })
    }
    if (exec?.agent) return resolveWorkspaceTarget(this.ctx, { agent: exec.agent })
    throw new AppError('WORKSPACE_NOT_FOUND', '无法确定当前工作区：请传入 workspaceId 或在会话中调用')
  }

  /* ------------------------------------------------------------------ */
  /* direct remote operations (agent tools)                             */
  /* ------------------------------------------------------------------ */

  /**
   * List one remote directory, paged over the combined "dirs first, then
   * files" ordering (contract E4). Backwards compatible with the old
   * `(workspaceId, relPath)` call: `dirs`/`files`/`truncated` are preserved,
   * and `limit` defaults to 200 / is capped at `maxLimit` (2000).
   */
  async listRemote(workspaceId, relPath = '', options = {}) {
    const { config } = await this._effectiveFor(workspaceId)
    const connection = await this.connectionFor(workspaceId)
    try {
      const listing = await connection.listDirectory(relPath, options?.signal)
      const maxLimit = Math.min(Math.max(Number(options?.maxLimit) || 2000, 1), 2000)
      const limit = Math.min(Math.max(Math.floor(Number(options?.limit) || 200), 1), maxLimit)
      const offset = Math.max(0, Math.floor(Number(options?.offset) || 0))
      const allDirs = Array.isArray(listing.dirs) ? listing.dirs : []
      const allFiles = Array.isArray(listing.files) ? listing.files : []
      const totalItems = allDirs.length + allFiles.length
      const dirStart = Math.min(offset, allDirs.length)
      const dirEnd = Math.min(offset + limit, allDirs.length)
      const wantedFiles = Math.max(0, limit - (dirEnd - dirStart))
      const fileStart = Math.max(0, offset - allDirs.length)
      const fileEnd = Math.min(fileStart + wantedFiles, allFiles.length)
      const dirs = allDirs.slice(dirStart, dirEnd)
      const files = allFiles.slice(fileStart, fileEnd)
      const returned = dirs.length + files.length
      const nextOffset = offset + returned < totalItems ? offset + returned : null
      return {
        remoteDir: config.remoteDir,
        path: listing.path,
        relativePath: listing.relativePath,
        parent: listing.parent,
        dirs,
        files,
        totalDirs: allDirs.length,
        totalFiles: allFiles.length,
        totalItems,
        offset,
        limit,
        nextOffset,
        truncated: nextOffset !== null,
      }
    } catch (error) {
      await this._maybeInvalidate(workspaceId, error).catch(() => {})
      throw this.mapError(error, '读取远程目录失败')
    }
  }

  /**
   * Read a byte window of one remote text file. Backwards compatible with the
   * old `(workspaceId, relPath, maxBytes)` call; `options.offset` reads from a
   * byte offset and large files are windowed instead of rejected.
   */
  async readRemote(workspaceId, relPath, maxBytes = 2 * 1024 * 1024, options = {}) {
    const { config } = await this._effectiveFor(workspaceId)
    const connection = await this.connectionFor(workspaceId)
    const signal = options?.signal
    try {
      const info = await connection.stat(relPath, signal)
      if (!info) throw new AppError('REMOTE_NOT_FOUND', `远程文件不存在: ${relPath}`)
      if (info.type !== 'file') throw new AppError('NOT_A_FILE', `远程路径不是文件: ${relPath}`)
      const limit = Math.min(Math.max(Number(maxBytes) || 0, 1), 16 * 1024 * 1024)
      const offset = Math.max(0, Math.floor(Number(options?.offset) || 0))
      const buffer = await connection.readFile(relPath, limit, signal, { offset, truncate: true })
      if (buffer.includes(0)) {
        throw new AppError('BINARY_FILE', `远程文件看起来是二进制文件，无法按文本读取: ${relPath}`)
      }
      const endOffset = offset + buffer.length
      const truncated = endOffset < info.size
      return {
        path: relPath,
        absolutePath: connection.absolute(relPath),
        size: info.size,
        totalSize: info.size,
        offset,
        returnedBytes: buffer.length,
        nextOffset: truncated ? endOffset : null,
        content: buffer.toString('utf8'),
        truncated,
        remoteDir: config.remoteDir,
      }
    } catch (error) {
      if (error instanceof AppError) throw error
      await this._maybeInvalidate(workspaceId, error).catch(() => {})
      throw this.mapError(error, '读取远程文件失败')
    }
  }

  async writeRemote(workspaceId, relPath, content, options = {}) {
    const { config } = await this._effectiveFor(workspaceId)
    if (typeof content !== 'string') throw new AppError('INVALID_ARGUMENT', 'content 必须是字符串')
    if (content.length > 8 * 1024 * 1024) throw new AppError('FILE_TOO_LARGE', '写入内容超过 8 MiB 上限')
    const connection = await this.connectionFor(workspaceId)
    // Mutually exclusive with full/auto sync (B4).
    const release = await this._acquireWriteLock(workspaceId, { signal: options.signal })
    try {
    // Inner try keeps the original error mapping; the outer finally always
    // releases the workspace write lock.
    try {
      const existing = await connection.stat(relPath, options.signal).catch(() => null)
      let backupPath = null
      if (existing && existing.type === 'file' && options.backup !== false) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-')
        backupPath = await connection
          .backupFile(relPath, `${config.remoteDir.replace(/\/+$/, '')}/.dsh-remote-sync-backup/${stamp}`, options.signal)
          .catch(() => null)
      }
      await connection.writeFile(relPath, Buffer.from(content, 'utf8'), options.signal)
      this.log(workspaceId, `AI 写入远程文件 ${relPath} (${Buffer.byteLength(content)} bytes)`)
      return { path: relPath, bytes: Buffer.byteLength(content), created: !existing, backupPath, remoteDir: config.remoteDir }
    } catch (error) {
      await this._maybeInvalidate(workspaceId, error).catch(() => {})
      throw this.mapError(error, '写入远程文件失败')
    }
    } finally {
      release()
    }
  }

  async execRemote(workspaceId, command, options = {}) {
    const { workspaceConfig, config } = await this._effectiveFor(workspaceId)
    if (workspaceConfig.allowExec === false) throw new AppError('EXEC_DISABLED', '该工作区的远程命令执行已在配置中禁用')
    if (typeof command !== 'string' || !command.trim()) throw new AppError('INVALID_ARGUMENT', 'command 不能为空')
    const connection = await this.connectionFor(workspaceId)
    try {
      const result = await connection.exec(command, {
        timeoutMs: Math.min(Math.max(Number(options.timeoutMs) || 120000, 1000), 600000),
        signal: options.signal,
      })
      this.log(workspaceId, `AI 执行远程命令: ${command.slice(0, 120)}`)
      return { stdout: result.stdout, stderr: result.stderr, code: result.code, remoteDir: config.remoteDir }
    } catch (error) {
      await this._maybeInvalidate(workspaceId, error).catch(() => {})
      throw this.mapError(error, '执行远程命令失败')
    }
  }
}

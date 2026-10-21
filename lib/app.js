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
import { RemoteConnection, HostKeyChangedError, retrustHost } from './remote.js'
import {
  walkLocalTree,
  localStat,
  isExcluded,
  readLocalFile,
  writeLocalFile,
  deleteLocalFile,
  backupLocalFile,
  backupDirFor,
} from './local.js'
import { diffTrees, buildPlan, describePlan, applyPlan, pushSingleFile } from './sync.js'
import { diffText, isBinaryBuffer } from './filediff.js'
import { resolveWorkspaceTarget, listWorkspaceViews } from './workspaces.js'

const AUTO_SYNC_MAX_BYTES = 20 * 1024 * 1024
const SYNC_MAX_FILE_BYTES = 512 * 1024 * 1024
const DIFF_CACHE_MS = 15000

export class AppError extends Error {
  constructor(code, message, details) {
    super(message)
    this.name = 'AppError'
    this.code = code
    if (details !== undefined) this.details = details
  }
}

function workspaceTitle(workspace) {
  return workspace?.title || workspace?.path || workspace?.id || ''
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
    backup: workspaceConfig.backup !== false,
    allowExec: workspaceConfig.allowExec !== false,
    maxEntries: workspaceConfig.maxEntries || 20000,
    workspaceId: workspaceConfig.workspaceId,
    serverId: server.id,
  }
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
    this.checkedSessions = new Set()
    this.lastNotices = new Map()
    this.lastAutoSync = new Map()
    this.activity = new Map()
    this.agentChecksActive = 0
    this.migrated = false
    this.disposed = false
  }

  /* ------------------------------------------------------------------ */
  /* lifecycle                                                          */
  /* ------------------------------------------------------------------ */

  async start() {
    try {
      await this.ensureMigrated()
      const configs = await listConfigs()
      for (const config of configs) {
        if (config.autoSync) await this.startWatcher(config.workspaceId).catch(() => {})
      }
    } catch (error) {
      this.warn(`启动失败: ${error?.message || error}`)
    }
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
    this.disposed = true
    for (const workspaceId of [...this.watchers.keys()]) this.stopWatcher(workspaceId)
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

  async getConfigView(workspaceId) {
    const workspace = this.ctx.workspaceRegistry.get(workspaceId)
    if (!workspace) throw new AppError('WORKSPACE_NOT_FOUND', `工作区不存在: ${workspaceId}`)
    const stored = await getConfig(workspaceId)
    const config = stored || defaultConfig(workspaceId, workspace.path)
    const server = stored ? await this._resolveServer(workspaceId, stored) : null
    const [password, passphrase] = server
      ? await Promise.all([
          hasSecret(this.ctx.credentials, server.id, 'password'),
          hasSecret(this.ctx.credentials, server.id, 'passphrase'),
        ])
      : [false, false]
    return {
      workspaceId,
      workspaceTitle: workspaceTitle(workspace),
      workspacePath: workspace.path,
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
    const patch = { autoSync: Boolean(input.enabled) }
    if (typeof input.autoSyncDeletes === 'boolean') patch.autoSyncDeletes = input.autoSyncDeletes
    const next = normalizeConfig(workspaceId, config.workspacePath, patch, config)
    await saveConfig(workspaceId, next.workspacePath, next)
    if (next.autoSync) await this.startWatcher(workspaceId)
    else this.stopWatcher(workspaceId)
    this.log(workspaceId, next.autoSync ? '开启自动同步' : '关闭自动同步')
    return this.getConfigView(workspaceId)
  }

  async deleteConfig(workspaceId) {
    this.stopWatcher(workspaceId)
    await this.invalidateConnection(workspaceId)
    const removed = await deleteConfig(workspaceId)
    this.diffCache.delete(workspaceId)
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
    const workspaceConfig = await getConfig(workspaceId)
    if (!workspaceConfig) throw new AppError('NOT_CONFIGURED', '该工作区尚未配置远程同步')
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
    const connection = new RemoteConnection(config, secrets)
    this.connections.set(workspaceId, { key, connection })
    return connection
  }

  async invalidateConnection(workspaceId) {
    const cached = this.connections.get(workspaceId)
    this.connections.delete(workspaceId)
    if (cached) await cached.connection.close().catch(() => {})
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
    return new AppError(error?.code || 'REMOTE_ERROR', error?.message ? `${prefix}: ${error.message}` : prefix)
  }

  /* ------------------------------------------------------------------ */
  /* compare                                                            */
  /* ------------------------------------------------------------------ */

  async _compare(target, { signal, maxEntries } = {}) {
    const startedAt = performance.now()
    const workspaceId = target.workspaceId
    const workspacePath = target.workspacePath
    const { config, server, workspaceConfig } = await this._effectiveFor(workspaceId)
    if (!server.host || !server.username) throw new AppError('SERVER_NOT_CONFIGURED', '服务器配置不完整')
    const connection = await this.connectionFor(workspaceId)
    const connectStartedAt = performance.now()
    try {
      await connection.connect(signal)
    } catch (error) {
      await this.invalidateConnection(workspaceId)
      throw this.mapError(error, 'SSH 连接失败')
    }
    const connectMs = performance.now() - connectStartedAt
    let baseInfo
    try {
      baseInfo = await connection.stat('')
    } catch (error) {
      await this.invalidateConnection(workspaceId)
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
    const scanStartedAt = performance.now()
    const [localTree, remoteTree] = await Promise.all([
      walkLocalTree(workspacePath, { excludes: workspaceConfig.excludes, maxEntries: limit, signal }),
      typeof connection.scanTree === 'function'
        ? connection.scanTree({ excludes: workspaceConfig.excludes, maxEntries: limit, signal })
        : connection.listTree({ excludes: workspaceConfig.excludes, maxEntries: limit, signal }),
    ])
    const scanMs = performance.now() - scanStartedAt
    const diffStartedAt = performance.now()
    const diff = await diffTrees({
      localEntries: localTree.entries,
      remoteEntries: remoteTree.entries,
      remote: connection,
      localRoot: workspacePath,
      signal,
    })
    const diffMs = performance.now() - diffStartedAt
    const result = {
      workspaceId,
      workspaceTitle: workspaceTitle(this.ctx.workspaceRegistry.get(workspaceId)),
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
      warnings: result.warnings,
      perf: result.perf,
    })
    return result
  }

  async diff(input = {}) {
    const target = await resolveWorkspaceTarget(this.ctx, input)
    const cached = this.diffCache.get(target.workspaceId)
    if (cached && !input.refresh && Date.now() - cached.at < DIFF_CACHE_MS) {
      const workspaceConfig = await getConfig(target.workspaceId)
      return this._diffView(
        { ...cached, workspaceId: target.workspaceId, workspacePath: target.workspacePath, remoteDir: workspaceConfig?.remoteDir },
        workspaceConfig,
        input,
      )
    }
    const full = await this._compare(target, { signal: input.signal, maxEntries: input.maxEntries })
    return this._diffView(full, full.config, input)
  }

  _diffView(full, config, input = {}) {
    const limit = Math.min(Math.max(Number(input.limit) || 500, 1), 2000)
    const backup = config?.backup !== false
    const pushPlan = buildPlan(full.entries, 'push', { deleteExtras: true, backup })
    const pullPlan = buildPlan(full.entries, 'pull', { deleteExtras: true, backup })
    return {
      workspaceId: full.workspaceId,
      workspacePath: full.workspacePath,
      remoteDir: full.remoteDir,
      at: full.at,
      stats: full.stats,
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
  /* manual sync                                                        */
  /* ------------------------------------------------------------------ */

  withLock(workspaceId, fn) {
    const previous = this.locks.get(workspaceId) || Promise.resolve()
    const current = previous.then(fn, fn)
    this.locks.set(
      workspaceId,
      current.catch(() => {}),
    )
    return current
  }

  async sync(input = {}) {
    const direction = input.direction === 'pull' ? 'pull' : input.direction === 'push' ? 'push' : null
    if (!direction) throw new AppError('INVALID_ARGUMENT', 'direction 必须是 push 或 pull')
    const target = await resolveWorkspaceTarget(this.ctx, input)
    return this.withLock(target.workspaceId, async () => {
      const { config } = await this._effectiveFor(target.workspaceId)
      const full = await this._compare(target, { signal: input.signal })
      const requestedPaths = Array.isArray(input.paths)
        ? [...new Set(input.paths.filter((value) => typeof value === 'string' && value).map((value) => normalizeRelPath(value)))].slice(0, 500)
        : []
      const entries = requestedPaths.length > 0 ? full.entries.filter((entry) => requestedPaths.includes(entry.path)) : full.entries
      const deleteExtras = input.deleteExtras !== false
      const plan = buildPlan(entries, direction, { deleteExtras, backup: config.backup !== false })
      const description = planDescriptions(plan, config.remoteDir)
      if (input.dryRun !== false) {
        return {
          dryRun: true,
          direction,
          workspaceId: target.workspaceId,
          workspacePath: target.workspacePath,
          remoteDir: config.remoteDir,
          stats: full.stats,
          total: full.entries.length,
          selected: entries.length,
          requestedPaths,
          plan: publicPlan(plan),
          description,
        }
      }
      if (plan.actions.length === 0) {
        return {
          dryRun: false,
          direction,
          workspaceId: target.workspaceId,
          selected: entries.length,
          requestedPaths,
          plan: publicPlan(plan),
          description,
          result: { ok: true, applied: 0, failed: [], warnings: [], backedUp: 0, backupDir: null, durationMs: 0 },
        }
      }
      const connection = await this.connectionFor(target.workspaceId)
      let result
      try {
        result = await applyPlan({
          plan,
          remote: connection,
          localRoot: target.workspacePath,
          remoteDir: config.remoteDir,
          signal: input.signal,
          maxFileBytes: SYNC_MAX_FILE_BYTES,
        })
      } catch (error) {
        throw this.mapError(error, '同步失败')
      }
      this.diffCache.delete(target.workspaceId)
      this.log(
        target.workspaceId,
        `手动同步(${direction === 'push' ? '推送到远程' : '拉取到本地'})：成功 ${result.applied} 项${result.failed.length ? `，失败 ${result.failed.length} 项` : ''}`,
      )
      return {
        dryRun: false,
        direction,
        workspaceId: target.workspaceId,
        workspacePath: target.workspacePath,
        remoteDir: config.remoteDir,
        stats: full.stats,
        selected: entries.length,
        requestedPaths,
        plan: publicPlan(plan),
        description,
        result,
      }
    })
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
        remoteInfo = await connection.stat(rel)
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
      if (remoteInfo) remoteBuffer = await connection.readFile(rel, maxBytes)
      const binary = isBinaryBuffer(localBuffer) || isBinaryBuffer(remoteBuffer)
      if (binary) return { ...result, binary: true, message: '二进制文件内容不同，无法逐行对比' }
      const localText = localBuffer ? localBuffer.toString('utf8') : ''
      const remoteText = remoteBuffer ? remoteBuffer.toString('utf8') : ''
      const diff = diffText(localText, remoteText)
      return { ...result, diff, localText, remoteText, mergeable: true }
    } catch (error) {
      if (!(error instanceof AppError)) await this.invalidateConnection(target.workspaceId).catch(() => {})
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
    try {
      await connection.connect(input.signal)
      const localInfo = await localStat(target.workspacePath, rel)
      const remoteInfo = await connection.stat(rel)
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
            backupPath = await connection.backupFile(rel, remoteBackupBase).catch((error) => {
              throw new AppError('BACKUP_FAILED', `备份远程文件失败，已取消操作: ${error.message}`)
            })
          }
          await connection.unlink(rel)
          action = 'delete-remote'
        } else {
          if (localInfo.size > SYNC_MAX_FILE_BYTES) throw new AppError('FILE_TOO_LARGE', `文件过大，上限 ${Math.round(SYNC_MAX_FILE_BYTES / 1024 / 1024)} MiB`)
          if (backupEnabled && remoteInfo) {
            backupPath = await connection.backupFile(rel, remoteBackupBase).catch((error) => {
              throw new AppError('BACKUP_FAILED', `备份远程文件失败，已取消操作: ${error.message}`)
            })
          }
          const data = await readLocalFile(target.workspacePath, rel, { maxBytes: SYNC_MAX_FILE_BYTES })
          await connection.writeFile(rel, data)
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
          await deleteLocalFile(target.workspacePath, rel)
          action = 'delete-local'
        } else {
          if (remoteInfo.size > SYNC_MAX_FILE_BYTES) throw new AppError('FILE_TOO_LARGE', `文件过大，上限 ${Math.round(SYNC_MAX_FILE_BYTES / 1024 / 1024)} MiB`)
          if (backupEnabled && localInfo) {
            backupPath = await backupLocalFile(target.workspacePath, backupDirFor(target.workspacePath), rel).catch((error) => {
              throw new AppError('BACKUP_FAILED', `备份本地文件失败，已取消操作: ${error.message}`)
            })
          }
          const data = await connection.readFile(rel, SYNC_MAX_FILE_BYTES)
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
        remote: fileSummary(await connection.stat(rel)),
      }
    } catch (error) {
      if (!(error instanceof AppError)) await this.invalidateConnection(target.workspaceId).catch(() => {})
      throw this.mapError(error, '单独同步文件失败')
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
    try {
      await connection.connect(input.signal)
      const localInfo = await localStat(target.workspacePath, rel)
      const remoteInfo = await connection.stat(rel)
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
          backupRemote = await connection.backupFile(rel, remoteBackupBase).catch((error) => {
            throw new AppError('BACKUP_FAILED', `备份远程文件失败，已取消写入: ${error.message}`)
          })
        }
      }
      if (applyTo === 'both' || applyTo === 'local') {
        await writeLocalFile(target.workspacePath, rel, contentBuffer)
      }
      if (applyTo === 'both' || applyTo === 'remote') {
        await connection.writeFile(rel, contentBuffer)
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
        remote: fileSummary(await connection.stat(rel)),
      }
    } catch (error) {
      if (!(error instanceof AppError)) await this.invalidateConnection(target.workspaceId).catch(() => {})
      throw this.mapError(error, '应用合并结果失败')
    }
  }

  /** Resolve several differing paths in one operation (per-file accept). */
  async resolveFiles(input = {}) {
    const target = await resolveWorkspaceTarget(this.ctx, input)
    const direction = input.direction === 'pull' ? 'pull' : input.direction === 'push' ? 'push' : null
    if (!direction) throw new AppError('INVALID_ARGUMENT', 'direction 必须是 push 或 pull')
    const rawPaths = Array.isArray(input.paths) ? input.paths : []
    const paths = [...new Set(rawPaths.filter((value) => typeof value === 'string' && value).map((value) => normalizeRelPath(value)))].slice(0, 100)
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
    return { direction, total: paths.length, resolved: results.length, results, failed }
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
    const excludes = [...new Set([...(workspaceConfig.excludes || []), ...patterns])].slice(0, 200)
    const next = normalizeConfig(target.workspaceId, workspaceConfig.workspacePath, { ...workspaceConfig, excludes }, workspaceConfig)
    await saveConfig(target.workspaceId, next.workspacePath, next)
    this.diffCache.delete(target.workspaceId)
    if (next.autoSync) {
      this.stopWatcher(target.workspaceId)
      await this.startWatcher(target.workspaceId).catch(() => {})
    }
    this.log(target.workspaceId, `已排除同步路径: ${excluded.join(', ')}`)
    return { excludes: next.excludes, excluded, config: sanitizeConfig(next) }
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
    const workspaceConfig = await getConfig(target.workspaceId)
    const server = workspaceConfig ? await this._resolveServer(target.workspaceId, workspaceConfig) : null
    const configured = isConfigured(workspaceConfig, server)
    if (!configured) {
      // Drop derived state from removed or incomplete configurations so the UI
      // never shows a stale diff/notice/activity for an unconfigured workspace.
      this.diffCache.delete(target.workspaceId)
      this.lastNotices.delete(target.workspaceId)
      this.lastAutoSync.delete(target.workspaceId)
      this.activity.delete(target.workspaceId)
      await this.invalidateConnection(target.workspaceId).catch(() => {})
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
      workspaceTitle: workspaceTitle(workspace),
      workspacePath: target.workspacePath,
      configured,
      serverId: server?.id || '',
      serverName: server ? serverLabel(server) : '',
      server: sanitizeServer(server),
      autoSync: Boolean(workspaceConfig?.autoSync),
      autoSyncDeletes: Boolean(workspaceConfig?.autoSyncDeletes),
      watching: this.watchers.has(target.workspaceId),
      config: workspaceConfig ? sanitizeConfig(workspaceConfig) : null,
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

  /* ------------------------------------------------------------------ */
  /* auto-sync watcher                                                  */
  /* ------------------------------------------------------------------ */

  async startWatcher(workspaceId) {
    if (this.disposed || this.watchers.has(workspaceId)) return
    const workspaceConfig = await getConfig(workspaceId)
    if (!workspaceConfig?.autoSync) return
    const server = await this._resolveServer(workspaceId, workspaceConfig)
    if (!isConfigured(workspaceConfig, server)) return
    const workspace = this.ctx.workspaceRegistry.get(workspaceId)
    if (!workspace) return
    let watcher
    try {
      watcher = watch(workspace.path, { recursive: true })
    } catch (error) {
      this.warn(`无法监听工作区变化（自动同步不可用）: ${error.message}`)
      return
    }
    const state = { watcher, pending: new Set(), timer: null, lastEventAt: 0 }
    watcher.on('change', (_event, filename) => {
      if (!filename) return
      const rel = String(filename).replace(/\\/g, '/').replace(/^\/+/, '')
      if (!rel || isExcluded(rel, workspaceConfig.excludes)) return
      state.pending.add(rel)
      state.lastEventAt = Date.now()
      if (state.timer) clearTimeout(state.timer)
      state.timer = setTimeout(() => {
        void this.flushWatcher(workspaceId).catch((error) => this.warn(`自动同步失败: ${error?.message || error}`))
      }, 900)
    })
    watcher.on('error', (error) => {
      this.warn(`自动同步监听失败: ${error.message}`)
      this.stopWatcher(workspaceId)
    })
    this.watchers.set(workspaceId, state)
    this.log(workspaceId, '自动同步监听已启动')
  }

  stopWatcher(workspaceId) {
    const state = this.watchers.get(workspaceId)
    if (!state) return
    this.watchers.delete(workspaceId)
    if (state.timer) clearTimeout(state.timer)
    try {
      state.watcher.close()
    } catch {
      /* ignore */
    }
    this.log(workspaceId, '自动同步监听已停止')
  }

  async flushWatcher(workspaceId) {
    const state = this.watchers.get(workspaceId)
    if (!state) return
    const files = [...state.pending]
    state.pending.clear()
    if (files.length === 0) return
    await this.withLock(workspaceId, async () => {
      const workspaceConfig = await getConfig(workspaceId)
      if (!workspaceConfig?.autoSync) return
      const workspace = this.ctx.workspaceRegistry.get(workspaceId)
      if (!workspace) return
      let effective
      try {
        effective = await this._effectiveFor(workspaceId)
      } catch {
        return
      }
      const { config } = effective
      const connection = await this.connectionFor(workspaceId)
      const summary = { at: Date.now(), files: files.length, pushed: 0, deleted: 0, skipped: 0, failed: [], errors: [] }
      for (const rel of files) {
        if (isExcluded(rel, workspaceConfig.excludes)) continue
        try {
          const info = await localStat(workspace.path, rel)
          if (!info) {
            if (workspaceConfig.autoSyncDeletes) {
              await connection.unlink(rel)
              summary.deleted += 1
            } else {
              summary.skipped += 1
            }
            continue
          }
          if (info.type !== 'file') continue
          if (info.size > AUTO_SYNC_MAX_BYTES) {
            summary.skipped += 1
            summary.errors.push(`${rel}: 文件超过自动同步上限 20 MiB`)
            continue
          }
          const pushed = await pushSingleFile({
            localRoot: workspace.path,
            rel,
            remote: connection,
            remoteDir: config.remoteDir,
            backup: workspaceConfig.backup !== false,
            maxFileBytes: AUTO_SYNC_MAX_BYTES,
          })
          if (pushed.action === 'create' || pushed.action === 'overwrite') summary.pushed += 1
          else summary.skipped += 1
        } catch (error) {
          summary.failed.push(rel)
          summary.errors.push(`${rel}: ${error?.message || error}`)
        }
      }
      this.lastAutoSync.set(workspaceId, summary)
      if (summary.pushed || summary.deleted || summary.failed.length) {
        this.log(
          workspaceId,
          `自动同步：推送 ${summary.pushed}，删除 ${summary.deleted}，跳过 ${summary.skipped}${summary.failed.length ? `，失败 ${summary.failed.length}` : ''}`,
        )
      }
      if (summary.failed.length > 0) {
        await this.invalidateConnection(workspaceId).catch(() => {})
      }
    })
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
      return
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 60000)
    try {
      const full = await this._compare(target, { signal: controller.signal })
      if (full.entries.length === 0) return
      const backup = effective.config.backup !== false
      const pushPlan = buildPlan(full.entries, 'push', { deleteExtras: true, backup })
      const pullPlan = buildPlan(full.entries, 'pull', { deleteExtras: true, backup })
      const text = this.buildMismatchNotice(full, effective.config, pushPlan, pullPlan)
      agent.inject({
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text }],
        source: {
          kind: 'remote-workspace-sync',
          form: 'notice',
          summary: `${full.entries.length} 处本地/远程差异`,
        },
      })
      this.lastNotices.set(target.workspaceId, {
        at: Date.now(),
        total: full.entries.length,
        stats: full.stats,
        summary: `${full.entries.length} 处差异`,
      })
      this.log(target.workspaceId, `检测到 ${full.entries.length} 处差异，已在对话中提示`)
    } finally {
      clearTimeout(timer)
    }
  }

  buildMismatchNotice(full, config, pushPlan, pullPlan) {
    const kindLabels = {
      'local-only': '仅本地存在',
      'remote-only': '仅远程存在',
      different: '内容不同',
      'type-mismatch': '类型冲突',
      'local-only-dir': '仅本地目录',
      'remote-only-dir': '仅远程目录',
    }
    const lines = []
    lines.push('[远程工作区同步] 检测到本地工作区与远程服务器目录不一致。')
    lines.push(`- 本地: ${full.workspacePath}`)
    lines.push(`- 服务器: ${config.username}@${config.host}:${config.port}`)
    lines.push(`- 远程文件夹: ${config.remoteDir}`)
    lines.push(
      `- 统计: 仅本地 ${full.stats.localOnly}，仅远程 ${full.stats.remoteOnly}，内容不同 ${full.stats.different}，类型冲突 ${full.stats.typeMismatch}。`,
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
    lines.push(
      '请先在回复中向用户说明上面的差异和同步后果，然后调用 ask_user_question 询问用户选择「同步到远程服务器」「同步到本地」「暂不处理」。用户明确确认之前，不要调用 remote_sync 执行真正的同步（可以用 dryRun:true 预览计划）。可用 remote_diff 查看完整差异，remote_status 查看状态。',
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

  async listRemote(workspaceId, relPath = '') {
    const { config } = await this._effectiveFor(workspaceId)
    const connection = await this.connectionFor(workspaceId)
    try {
      const listing = await connection.listDirectory(relPath)
      return {
        remoteDir: config.remoteDir,
        path: listing.path,
        relativePath: listing.relativePath,
        parent: listing.parent,
        dirs: listing.dirs.slice(0, 500),
        files: listing.files.slice(0, 500),
        truncated: listing.dirs.length > 500 || listing.files.length > 500,
      }
    } catch (error) {
      await this.invalidateConnection(workspaceId).catch(() => {})
      throw this.mapError(error, '读取远程目录失败')
    }
  }

  async readRemote(workspaceId, relPath, maxBytes = 2 * 1024 * 1024) {
    const { config } = await this._effectiveFor(workspaceId)
    const connection = await this.connectionFor(workspaceId)
    try {
      const info = await connection.stat(relPath)
      if (!info) throw new AppError('REMOTE_NOT_FOUND', `远程文件不存在: ${relPath}`)
      if (info.type !== 'file') throw new AppError('NOT_A_FILE', `远程路径不是文件: ${relPath}`)
      const limit = Math.min(Math.max(Number(maxBytes) || 0, 1), 16 * 1024 * 1024)
      const buffer = await connection.readFile(relPath, limit)
      if (buffer.includes(0)) {
        throw new AppError('BINARY_FILE', `远程文件看起来是二进制文件，无法按文本读取: ${relPath}`)
      }
      return {
        path: relPath,
        absolutePath: connection.absolute(relPath),
        size: info.size,
        content: buffer.toString('utf8'),
        truncated: info.size > buffer.length,
        remoteDir: config.remoteDir,
      }
    } catch (error) {
      if (error instanceof AppError) throw error
      await this.invalidateConnection(workspaceId).catch(() => {})
      throw this.mapError(error, '读取远程文件失败')
    }
  }

  async writeRemote(workspaceId, relPath, content, options = {}) {
    const { config } = await this._effectiveFor(workspaceId)
    if (typeof content !== 'string') throw new AppError('INVALID_ARGUMENT', 'content 必须是字符串')
    if (content.length > 8 * 1024 * 1024) throw new AppError('FILE_TOO_LARGE', '写入内容超过 8 MiB 上限')
    const connection = await this.connectionFor(workspaceId)
    try {
      const existing = await connection.stat(relPath).catch(() => null)
      let backupPath = null
      if (existing && existing.type === 'file' && options.backup !== false) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-')
        backupPath = await connection
          .backupFile(relPath, `${config.remoteDir.replace(/\/+$/, '')}/.dsh-remote-sync-backup/${stamp}`)
          .catch(() => null)
      }
      await connection.writeFile(relPath, Buffer.from(content, 'utf8'))
      this.log(workspaceId, `AI 写入远程文件 ${relPath} (${Buffer.byteLength(content)} bytes)`)
      return { path: relPath, bytes: Buffer.byteLength(content), created: !existing, backupPath, remoteDir: config.remoteDir }
    } catch (error) {
      await this.invalidateConnection(workspaceId).catch(() => {})
      throw this.mapError(error, '写入远程文件失败')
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
      await this.invalidateConnection(workspaceId).catch(() => {})
      throw this.mapError(error, '执行远程命令失败')
    }
  }
}

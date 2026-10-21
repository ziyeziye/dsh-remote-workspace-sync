/**
 * Persistent remote-server profiles, per-workspace sync settings, and
 * trust-on-first-use SSH host keys for the Remote Workspace Sync plugin.
 *
 * Everything lives under `$DSH_HOME/remote-workspace-sync/`:
 *   config.json       { servers: {...}, workspaces: {...} } (no secrets)
 *   known-hosts.json  trust-on-first-use SSH host fingerprints
 *
 * Passwords/passphrases live in the Harness credential service (see
 * secrets.js). This module only stores non-secret settings. Writes are atomic
 * and serialized.
 */
import { randomBytes } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import { access, copyFile, mkdir, open, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

const DEFAULT_EXCLUDES = ['.git', 'node_modules', '.dsh-remote-sync-backup']
const CONFIG_VERSION = 2

/**
 * Resolve the persistent data directory. Prefer the Harness home so the data
 * survives Host restarts and profile changes; never fall back to a transient
 * working directory.
 */
export function resolveDataDir() {
  const home = process.env.DSH_HOME || path.join(homedir(), '.dsh')
  return path.join(home, 'remote-workspace-sync')
}

export function dataDir() {
  return resolveDataDir()
}

function filePath(name) {
  return path.join(resolveDataDir(), name)
}

let writeQueue = Promise.resolve()

function parseJson(name, text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  const parsed = JSON.parse(text)
  if (!parsed || typeof parsed !== 'object') throw new TypeError(`${name} is not a JSON object`)
  return parsed
}

async function readJson(name, fallback) {
  const target = filePath(name)
  try {
    return parseJson(name, await readFile(target, 'utf8'))
  } catch (error) {
    if (error && error.code === 'ENOENT') return fallback
    if (error && (error.name === 'SyntaxError' || error.name === 'TypeError')) {
      // Never silently replace a corrupt file: keep it for inspection and try
      // the last good backup written before the most recent update.
      const corrupt = `${target}.corrupt-${Date.now()}`
      try {
        await rename(target, corrupt)
      } catch {
        /* ignore */
      }
      try {
        const recovered = parseJson(name, await readFile(`${target}.bak`, 'utf8'))
        try {
          await writeFile(target, `${JSON.stringify(recovered, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
        } catch {
          /* the next write will persist the recovered value */
        }
        return recovered
      } catch {
        return fallback
      }
    }
    throw error
  }
}

function writeJson(name, value) {
  const target = filePath(name)
  const backup = `${target}.bak`
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`
  const body = `${JSON.stringify(value, null, 2)}\n`
  writeQueue = writeQueue.then(async () => {
    await mkdir(path.dirname(target), { recursive: true })
    // Keep the previous revision as a recovery copy before replacing the file.
    try {
      await copyFile(target, backup)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    const handle = await open(tmp, 'w', 0o600)
    try {
      await handle.writeFile(body, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(tmp, target)
  })
  return writeQueue.catch((error) => {
    writeQueue = Promise.resolve()
    throw error
  })
}

/** Diagnostic information about the persisted configuration location. */
export async function storageInfo() {
  const dir = resolveDataDir()
  const configPath = filePath('config.json')
  const backupPath = `${configPath}.bak`
  const info = {
    dir,
    configPath,
    backupPath,
    exists: false,
    backupExists: false,
    writable: false,
    size: 0,
    updatedAt: null,
    backupUpdatedAt: null,
  }
  try {
    const file = await stat(configPath)
    info.exists = true
    info.size = file.size
    info.updatedAt = file.mtime.toISOString()
  } catch {
    /* no config yet */
  }
  try {
    const file = await stat(backupPath)
    info.backupExists = true
    info.backupUpdatedAt = file.mtime.toISOString()
  } catch {
    /* no backup yet */
  }
  try {
    await access(dir, fsConstants.W_OK)
    info.writable = true
  } catch {
    info.writable = false
  }
  return info
}


export function generateServerId() {
  return `srv_${randomBytes(8).toString('hex')}`
}

/* -------------------------------------------------------------------- */
/* workspace sync settings                                              */
/* -------------------------------------------------------------------- */

/** Defaults for a workspace that has not been configured yet. */
export function defaultConfig(workspaceId, workspacePath) {
  return {
    version: CONFIG_VERSION,
    workspaceId,
    workspacePath: workspacePath || '',
    serverId: '',
    remoteDir: '',
    excludes: [...DEFAULT_EXCLUDES],
    autoSync: false,
    autoSyncDeletes: false,
    manualDeleteExtras: false,
    startupCheck: true,
    backupKeep: 20,
    backup: true,
    allowExec: true,
    maxEntries: 20000,
    updatedAt: '',
  }
}

const MAX_EXCLUDES = 200

/**
 * Normalize exclude patterns: forward slashes, no leading `./` (or `/`),
 * no trailing `/`, trimmed, empty removed, duplicates removed. The order of
 * first appearance is preserved. Callers that need to warn about overflow get
 * `truncated` from the return value.
 */
export function normalizeExcludes(list) {
  const out = []
  const seen = new Set()
  for (const raw of Array.isArray(list) ? list : []) {
    if (typeof raw !== 'string') continue
    let value = raw.trim().replace(/\\/g, '/')
    while (value.startsWith('./')) value = value.slice(2)
    value = value.replace(/^\/+/, '').replace(/\/{2,}/g, '/').replace(/\/+$/, '')
    if (!value) continue
    if (seen.has(value)) continue
    seen.add(value)
    out.push(value)
  }
  return { excludes: out.length > MAX_EXCLUDES ? out.slice(0, MAX_EXCLUDES) : out, truncated: out.length > MAX_EXCLUDES }
}

/** Normalize untrusted workspace settings into a complete, safe object. */
export function normalizeConfig(workspaceId, workspacePath, input, previous) {
  const base = { ...defaultConfig(workspaceId, workspacePath), ...(previous || {}) }
  const out = { ...base }
  delete out.excludesTruncated
  if (input && typeof input === 'object') {
    if (typeof input.serverId === 'string') out.serverId = input.serverId.trim()
    if (typeof input.remoteDir === 'string') out.remoteDir = input.remoteDir.trim()
    if (typeof input.workspacePath === 'string' && input.workspacePath) out.workspacePath = input.workspacePath
    for (const flag of ['autoSync', 'autoSyncDeletes', 'manualDeleteExtras', 'startupCheck', 'backup', 'allowExec']) {
      if (typeof input[flag] === 'boolean') out[flag] = input[flag]
    }
    if (Array.isArray(input.excludes)) {
      const normalized = normalizeExcludes(input.excludes)
      out.excludes = normalized.excludes
      if (normalized.truncated) out.excludesTruncated = true
    }
    const maxEntries = Number(input.maxEntries)
    if (Number.isInteger(maxEntries) && maxEntries >= 100) out.maxEntries = Math.min(maxEntries, 200000)
    const backupKeep = Number(input.backupKeep)
    if (Number.isInteger(backupKeep) && backupKeep >= 0) out.backupKeep = Math.min(backupKeep, 500)
  }
  out.workspaceId = workspaceId
  if (workspacePath) out.workspacePath = workspacePath
  // Connection data lives in server profiles only; drop fields left by the
  // pre-server-profile schema once a migrated config is written.
  for (const legacyKey of ['host', 'port', 'username', 'authType', 'keyPath', 'hostKeyPolicy']) delete out[legacyKey]
  out.version = CONFIG_VERSION
  out.updatedAt = new Date().toISOString()
  return out
}

/** Remove fields the Client must never receive. */
export function sanitizeConfig(config) {
  if (!config) return null
  const { password, passphrase, ...rest } = config
  return rest
}

/* -------------------------------------------------------------------- */
/* server profiles                                                      */
/* -------------------------------------------------------------------- */

export function defaultServer(id) {
  return {
    version: CONFIG_VERSION,
    id: id || generateServerId(),
    name: '',
    host: '',
    port: 22,
    username: '',
    authType: 'password', // 'password' | 'key' | 'agent'
    keyPath: '',
    hostKeyPolicy: 'tofu', // 'tofu' | 'insecure'
    createdAt: '',
    updatedAt: '',
  }
}

export function normalizeServer(input, previous) {
  const base = { ...defaultServer(previous?.id), ...(previous || {}) }
  const out = { ...base }
  if (input && typeof input === 'object') {
    if (typeof input.id === 'string' && input.id.trim()) out.id = input.id.trim()
    if (typeof input.name === 'string') out.name = input.name.trim()
    if (typeof input.host === 'string') out.host = input.host.trim()
    if (typeof input.username === 'string') out.username = input.username.trim()
    if (typeof input.keyPath === 'string') out.keyPath = input.keyPath.trim()
    if (typeof input.authType === 'string' && ['password', 'key', 'agent'].includes(input.authType)) {
      out.authType = input.authType
    }
    if (typeof input.hostKeyPolicy === 'string' && ['tofu', 'insecure'].includes(input.hostKeyPolicy)) {
      out.hostKeyPolicy = input.hostKeyPolicy
    }
    const port = Number(input.port)
    if (Number.isInteger(port) && port > 0 && port < 65536) out.port = port
  }
  if (!out.id) out.id = generateServerId()
  out.name = out.name || (out.username && out.host ? `${out.username}@${out.host}` : '')
  out.version = CONFIG_VERSION
  out.updatedAt = new Date().toISOString()
  out.createdAt = base.createdAt || out.updatedAt
  return out
}

export function sanitizeServer(server) {
  if (!server) return null
  const { password, passphrase, ...rest } = server
  return rest
}

/* -------------------------------------------------------------------- */
/* store operations                                                     */
/* -------------------------------------------------------------------- */

export async function loadStore() {
  const store = await readJson('config.json', { version: CONFIG_VERSION, workspaces: {}, servers: {} })
  if (!store.workspaces || typeof store.workspaces !== 'object') store.workspaces = {}
  if (!store.servers || typeof store.servers !== 'object') store.servers = {}
  return store
}

export async function listConfigs() {
  const store = await loadStore()
  return Object.values(store.workspaces)
}

export async function getConfig(workspaceId) {
  const store = await loadStore()
  return store.workspaces[workspaceId] || null
}

export async function saveConfig(workspaceId, workspacePath, input) {
  const store = await loadStore()
  const previous = store.workspaces[workspaceId]
  const next = normalizeConfig(workspaceId, workspacePath, input, previous)
  // The caller may already have normalized (and truncated) the exclude list;
  // keep its overflow warning so the UI can surface it after the save.
  if (input && input.excludesTruncated === true && Array.isArray(next.excludes) && next.excludes.length >= MAX_EXCLUDES) {
    next.excludesTruncated = true
  }
  store.workspaces[workspaceId] = next
  await writeJson('config.json', store)
  return sanitizeConfig(next)
}

export async function deleteConfig(workspaceId) {
  const store = await loadStore()
  if (!store.workspaces[workspaceId]) return false
  delete store.workspaces[workspaceId]
  await writeJson('config.json', store)
  return true
}

export async function listServers() {
  const store = await loadStore()
  return Object.values(store.servers).sort((a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id)))
}

export async function getServer(serverId) {
  const store = await loadStore()
  return store.servers[serverId] || null
}

export async function saveServer(input) {
  const store = await loadStore()
  const previous = input && input.id ? store.servers[input.id] : undefined
  const next = normalizeServer(input, previous)
  const duplicate = Object.values(store.servers).find(
    (server) => server.id !== next.id && server.host === next.host && Number(server.port) === Number(next.port) && server.username === next.username,
  )
  if (duplicate) return { server: duplicate, created: false, duplicate: true }
  store.servers[next.id] = next
  await writeJson('config.json', store)
  return { server: next, created: !previous, duplicate: false }
}

export async function deleteServer(serverId) {
  const store = await loadStore()
  if (!store.servers[serverId]) return false
  delete store.servers[serverId]
  await writeJson('config.json', store)
  return true
}

/** Workspaces that currently reference one server profile. */
export async function serverUsage(serverId) {
  const store = await loadStore()
  return Object.values(store.workspaces)
    .filter((config) => config.serverId === serverId)
    .map((config) => ({ workspaceId: config.workspaceId, workspacePath: config.workspacePath }))
}

/* -------------------------------------------------------------------- */
/* known host keys                                                      */
/* -------------------------------------------------------------------- */

export function hostKeyId(host, port) {
  return `${host}:${Number(port) || 22}`
}

export async function getKnownHost(host, port) {
  const known = await readJson('known-hosts.json', { hosts: {} })
  const entry = known.hosts && known.hosts[hostKeyId(host, port)]
  return entry && typeof entry === 'object' ? entry : null
}

export async function trustKnownHost(host, port, fingerprint, algorithm) {
  const known = await readJson('known-hosts.json', { hosts: {} })
  if (!known.hosts || typeof known.hosts !== 'object') known.hosts = {}
  known.hosts[hostKeyId(host, port)] = {
    fingerprint: String(fingerprint || ''),
    algorithm: String(algorithm || ''),
    trustedAt: new Date().toISOString(),
  }
  await writeJson('known-hosts.json', known)
}

export async function forgetKnownHost(host, port) {
  const known = await readJson('known-hosts.json', { hosts: {} })
  if (known.hosts && known.hosts[hostKeyId(host, port)]) {
    delete known.hosts[hostKeyId(host, port)]
    await writeJson('known-hosts.json', known)
  }
}

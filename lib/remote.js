/**
 * SSH/SFTP transport for the Remote Workspace Sync plugin.
 *
 * A RemoteConnection owns one ssh2 Client, one SFTP session and the
 * trust-on-first-use host-key decision. It only ever addresses paths inside
 * the configured remote directory; relative paths are POSIX-style and are
 * validated before use.
 */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import ssh2 from 'ssh2'
import { forgetKnownHost, getKnownHost, hostKeyId, trustKnownHost } from './store.js'
import { isExcluded, isReservedTempName, RESERVED_TEMP_SUFFIX } from './local.js'

const { Client } = ssh2
const posix = path.posix

export class HostKeyChangedError extends Error {
  constructor(message, details) {
    super(message)
    this.name = 'HostKeyChangedError'
    this.code = 'HOST_KEY_CHANGED'
    this.details = details
  }
}

function expandHome(value) {
  if (!value) return value
  if (value === '~') return homedir()
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(homedir(), value.slice(2))
  return value
}

function hexToFingerprint(hex) {
  if (!hex) return ''
  try {
    return `SHA256:${Buffer.from(hex, 'hex').toString('base64').replace(/=+$/, '')}`
  } catch {
    return ''
  }
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`
}

function sftpCall(sftp, method, ...args) {
  return new Promise((resolve, reject) => {
    sftp[method](...args, (error, result) => {
      if (error) reject(error)
      else resolve(result)
    })
  })
}

/** Per-operation timeout budget (milliseconds). */
export const TIMEOUTS = {
  write: 120000,
  backup: 120000,
  readIdle: 60000,
  readTotal: 300000,
  stat: 60000,
  readdir: 60000,
  ensureDir: 120000,
  close: 5000,
  sftpSession: 60000,
  // Best-effort cleanup after a failed write. Must stay short: it runs on the
  // error path, and a wedged channel silently drops the request forever.
  cleanup: 5000,
}

function abortError(message = '操作已取消') {
  return Object.assign(new Error(message), { name: 'AbortError', code: 'ABORTED' })
}

function timeoutError(label, ms) {
  return Object.assign(new Error(`${label}超时（${ms}ms），请检查网络后重试`), { code: 'SFTP_TIMEOUT' })
}

/**
 * Race a promise against a timeout and an optional abort signal.
 * Rejects with `code: 'SFTP_TIMEOUT'` (Chinese message) or an AbortError.
 */
export function withTimeout(promise, ms, label, signal) {
  const timeoutMs = Math.max(1, Number(ms) || TIMEOUTS.stat)
  if (signal?.aborted) return Promise.reject(abortError())
  return new Promise((resolve, reject) => {
    let settled = false
    let timer = null
    const cleanup = () => {
      if (timer) clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    const finish = (callback, value) => {
      if (settled) return
      settled = true
      cleanup()
      callback(value)
    }
    const onAbort = () => finish(reject, abortError())
    timer = setTimeout(() => finish(reject, timeoutError(label, timeoutMs)), timeoutMs)
    signal?.addEventListener('abort', onAbort, { once: true })
    Promise.resolve(promise).then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error),
    )
  })
}

/** Classify a connect/auth failure into a stable error code for the UI/tools. */
function connectError(error, hostKeyError) {
  if (hostKeyError) return hostKeyError
  const message = String(error?.message || error)
  let code = 'SSH_CONNECT_FAILED'
  if (/timed out|timeout/i.test(message)) code = /handshake/i.test(message) ? 'SSH_HANDSHAKE' : 'SSH_TIMEOUT'
  else if (/handshake/i.test(message)) code = 'SSH_HANDSHAKE'
  return Object.assign(new Error(`SSH 连接失败: ${message}`), { code, cause: error })
}

function normalizeBase(remoteDir) {
  const raw = String(remoteDir || '').trim()
  if (!raw) return ''
  const value = posix.normalize(raw.replace(/\\/g, '/'))
  if (!value || value === '.') return ''
  if (value === '/') return '/'
  return value.replace(/\/+$/, '') || '/'
}

function remoteStatType(attrs) {
  if (!attrs) return 'other'
  if (typeof attrs.isDirectory === 'function') {
    if (attrs.isDirectory()) return 'dir'
    if (attrs.isFile()) return 'file'
    if (attrs.isSymbolicLink()) return 'symlink'
    return 'other'
  }
  const mode = Number(attrs.mode) || 0
  const kind = mode & 0o170000
  if (kind === 0o040000) return 'dir'
  if (kind === 0o100000) return 'file'
  if (kind === 0o120000) return 'symlink'
  return 'other'
}

function attrsMtimeMs(attrs) {
  const seconds = Number(attrs?.mtime)
  return Number.isFinite(seconds) ? Math.round(seconds * 1000) : 0
}

export class RemoteConnection {
  /**
   * @param {object} config normalized workspace config
   * @param {{password?: string, passphrase?: string}} secrets
   * @param {{connectTimeoutMs?: number, onHostKeyNew?: (info:object) => void}} options
   */
  constructor(config, secrets = {}, options = {}) {
    this.config = config
    this.secrets = secrets
    this.options = options
    this.client = null
    this.sftp = null
    this.hostFingerprint = ''
    this.hostKeyStatus = 'unknown' // 'trusted' | 'new' | 'insecure'
    this.connectedAt = 0
    this.remoteDir = normalizeBase(config.remoteDir || '')
    this.mkdirCache = new Set()
    this.treeSnapshot = new Map()
    this.hashCache = new Map()
    this._findSupported = null
    this._findCommand = null
    this._closing = false
    this._ready = null
    this._lastWarnAt = 0
    /** Last transport-level error, kept for status/diagnostics. */
    this.lastTransportError = null
    this.onWarn = typeof options.warn === 'function' ? options.warn : null
  }

  /** Report a transport problem without flooding the Host log. */
  _warn(message) {
    const now = Date.now()
    if (now - this._lastWarnAt < 30000) return
    this._lastWarnAt = now
    try {
      this.onWarn?.(message)
    } catch {
      /* ignore */
    }
  }

  get id() {
    return `${this.config.host}:${this.config.port}`
  }

  absolute(rel = '') {
    if (!this.remoteDir) throw new Error('尚未配置远程目录')
    const clean = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '')
    const normalized = posix.normalize(clean)
    if (normalized === '.' || normalized === '') return this.remoteDir
    if (normalized.startsWith('..') || normalized.startsWith('/')) {
      throw new Error(`非法的远程相对路径: ${rel}`)
    }
    return this.remoteDir === '/' ? `/${normalized}` : `${this.remoteDir}/${normalized}`
  }

  async connect(signal) {
    if (this._ready) {
      // A session that already died can leave `_ready` pointing at a connection
      // whose SFTP channel is gone ("fake connection"). Only reuse a ready
      // connection that still has a live SFTP session.
      const ready = await this._ready.catch(() => null)
      if (ready && this.sftp) return ready
      this._ready = null
      this.client = null
    }
    this._ready = this._connect(signal).catch((error) => {
      this._ready = null
      throw error
    })
    return this._ready
  }

  async _connect(signal) {
    const { host, port, username, authType, keyPath } = this.config
    if (!host) throw Object.assign(new Error('尚未配置远程服务器地址'), { code: 'NOT_CONFIGURED' })
    if (!username) throw Object.assign(new Error('尚未配置远程服务器用户名'), { code: 'NOT_CONFIGURED' })
    if (signal?.aborted) throw Object.assign(new Error('连接已取消'), { name: 'AbortError' })

    const known = this.config.hostKeyPolicy === 'insecure' ? null : await getKnownHost(host, port)
    let pendingFingerprint = ''
    let verified = false
    let hostKeyError = null

    const hostVerifier = (key, callback) => {
      // With hostHash: 'sha256', `key` is the hex digest.
      const fingerprint = hexToFingerprint(key)
      this.hostFingerprint = fingerprint
      if (this.config.hostKeyPolicy === 'insecure' || !known) {
        pendingFingerprint = fingerprint
        verified = true
        if (typeof callback === 'function') callback(true)
        return true
      }
      if (known.fingerprint && known.fingerprint === fingerprint) {
        this.hostKeyStatus = 'trusted'
        verified = true
        if (typeof callback === 'function') callback(true)
        return true
      }
      hostKeyError = new HostKeyChangedError(
        `远程主机密钥已改变：${host}:${port}\n已保存的指纹 ${known.fingerprint}\n本次连接指纹 ${fingerprint}\n为防止中间人攻击，连接已被拒绝。确认服务器身份后可在“远程同步”设置中重新信任该主机。`,
        { host, port, expected: known.fingerprint, actual: fingerprint, algorithm: 'sha256' },
      )
      if (typeof callback === 'function') callback(false)
      return false
    }

    const client = new Client()
    this.client = client

    const connectOptions = {
      host,
      port: Number(port) || 22,
      username,
      readyTimeout: this.config.connectTimeoutMs || 20000,
      keepaliveInterval: 15000,
      keepaliveCountMax: 3,
      hostHash: 'sha256',
      hostVerifier,
    }

    if (authType === 'password') {
      connectOptions.password = this.secrets.password || ''
      connectOptions.tryKeyboard = true
    } else if (authType === 'key') {
      const keyFile = expandHome(keyPath)
      if (!keyFile) throw Object.assign(new Error('尚未配置私钥文件路径'), { code: 'NOT_CONFIGURED' })
      try {
        connectOptions.privateKey = await readFile(keyFile)
      } catch (error) {
        throw Object.assign(new Error(`无法读取私钥文件 ${keyFile}: ${error.message}`), { code: 'KEY_READ_FAILED' })
      }
      if (this.secrets.passphrase) connectOptions.passphrase = this.secrets.passphrase
    } else if (authType === 'agent') {
      const agentSocket = process.env.SSH_AUTH_SOCK
      if (!agentSocket) throw Object.assign(new Error('未找到 SSH_AUTH_SOCK，无法使用 SSH Agent 认证'), { code: 'AGENT_UNAVAILABLE' })
      connectOptions.agent = agentSocket
    } else {
      throw Object.assign(new Error(`不支持的认证方式: ${authType}`), { code: 'NOT_CONFIGURED' })
    }

    await new Promise((resolve, reject) => {
      let settled = false
      const finish = (error) => {
        if (settled) return
        settled = true
        cleanup()
        if (error) reject(error)
        else resolve()
      }
      const onReady = () => finish()
      const onError = (error) => {
        finish(connectError(error, hostKeyError))
      }
      const onKeyboard = (_name, _instructions, _lang, prompts, done) => {
        done(prompts.map(() => this.secrets.password || ''))
      }
      const onAbort = () => {
        try {
          client.end()
        } catch {
          /* ignore */
        }
        finish(abortError('连接已取消'))
      }
      const cleanup = () => {
        client.removeListener('ready', onReady)
        client.removeListener('error', onError)
        client.removeListener('keyboard-interactive', onKeyboard)
        signal?.removeEventListener('abort', onAbort)
      }
      client.once('ready', onReady)
      client.once('error', onError)
      client.on('keyboard-interactive', onKeyboard)
      signal?.addEventListener('abort', onAbort, { once: true })
      try {
        client.connect(connectOptions)
      } catch (error) {
        finish(error)
      }
    })

    if (!verified) {
      try {
        client.end()
      } catch {
        /* ignore */
      }
      throw hostKeyError || new Error('SSH 主机密钥校验失败')
    }

    if (!known && this.config.hostKeyPolicy !== 'insecure' && pendingFingerprint) {
      await trustKnownHost(host, port, pendingFingerprint, 'sha256')
      this.hostKeyStatus = 'new'
    } else if (this.config.hostKeyPolicy === 'insecure') {
      this.hostKeyStatus = 'insecure'
    }

    this.connectedAt = Date.now()
    // Keep an error listener for the lifetime of the client: an unhandled
    // 'error' event on an ssh2 Client would crash the Host process.
    client.on('error', (error) => {
      this.lastTransportError = { at: Date.now(), message: error?.message || String(error) }
      this._warn(`SSH 连接错误：${this.lastTransportError.message}`)
    })
    client.on('close', () => {
      if (this.client === client) {
        this.client = null
        this.sftp = null
        this._ready = null
      }
    })
    try {
      this.sftp = await withTimeout(
        new Promise((resolve, reject) => {
          client.sftp((error, sftp) =>
            error
              ? reject(Object.assign(new Error(`SFTP 会话创建失败: ${error.message}`), { code: 'SFTP_FAILED' }))
              : resolve(sftp),
          )
        }),
        TIMEOUTS.sftpSession,
        '创建 SFTP 会话',
        signal,
      )
    } catch (error) {
      // Never leak a half-open SSH client when the SFTP subsystem fails.
      try {
        client.end()
      } catch {
        /* ignore */
      }
      if (this.client === client) {
        this.client = null
        this.sftp = null
        this._ready = null
      }
      throw error
    }
    const session = this.sftp
    // ssh2 drops its own SFTP 'error' listeners once the session is ready, so a
    // late channel error would otherwise be unhandled (Host crash) or silently
    // leave a dead session behind. Tear the connection down so the next call
    // reconnects instead of reusing it.
    const onSessionLost = (reason) => {
      if (this.sftp === session) this.sftp = null
      if (this._closing) return
      this._ready = null
      this.lastTransportError = { at: Date.now(), message: reason }
      this._warn(`SFTP 会话中断：${reason}`)
      if (this.client === client) {
        try {
          client.end()
        } catch {
          /* ignore */
        }
      }
    }
    session.on('error', (error) => onSessionLost(error?.message || String(error)))
    session.on('close', () => {
      if (this.sftp === session) this.sftp = null
      if (this._closing) return
      // Without a live SFTP channel the cached `_ready` must not be reused (B2).
      this._ready = null
      if (this.client === client) {
        try {
          client.end()
        } catch {
          /* ignore */
        }
      }
    })
    try {
      if (this.remoteDir) {
        const canonical = await withTimeout(sftpCall(this.sftp, 'realpath', this.remoteDir), TIMEOUTS.stat, '解析远程目录路径', signal)
        if (typeof canonical === 'string' && canonical.startsWith('/')) this.remoteDir = normalizeBase(canonical)
      }
    } catch {
      /* the directory may not exist yet; ensureBase creates the configured path */
    }
    return this
  }

  async ensureBase(signal) {
    await this.connect(signal)
    if (!this.remoteDir) throw new Error('尚未配置远程目录')
    await this.ensureAbsDir(this.remoteDir, signal)
  }

  async _statAbs(absPath, signal) {
    try {
      return await withTimeout(sftpCall(this.sftp, 'stat', absPath), TIMEOUTS.stat, '读取远程目录状态', signal)
    } catch (error) {
      if (error?.code === 2) return null
      throw error
    }
  }

  async _ensureOneDir(absPath, signal) {
    if (signal?.aborted) throw abortError()
    const info = await this._statAbs(absPath, signal)
    if (info) {
      if (!info.isDirectory?.()) throw new Error(`${absPath} 已存在但不是目录`)
      return
    }
    try {
      await withTimeout(sftpCall(this.sftp, 'mkdir', absPath, { mode: 0o755 }), TIMEOUTS.stat, '创建远程目录', signal)
    } catch (error) {
      const again = await this._statAbs(absPath, signal).catch(() => null)
      if (!again?.isDirectory?.()) throw new Error(`无法创建远程目录 ${absPath}: ${error.message}`)
    }
  }

  async _mkdirpFromRoot(target, signal) {
    const parts = target.split('/').filter(Boolean)
    let current = ''
    for (const part of parts) {
      if (signal?.aborted) throw abortError()
      current += `/${part}`
      await this._ensureOneDir(current, signal)
    }
  }

  /**
   * Create an absolute remote directory path. Paths inside the configured
   * remote directory are created relative to that base (portable across
   * chrooted/restricted SFTP servers); the base itself falls back to a
   * root-relative walk.
   */
  async ensureAbsDir(absPath, signal) {
    const target = posix.normalize(absPath)
    if (this.mkdirCache.has(target)) return
    await withTimeout(this._ensureAbsDirInner(target, signal), TIMEOUTS.ensureDir, '创建远程目录', signal)
    this.mkdirCache.add(target)
  }

  async _ensureAbsDirInner(target, signal) {
    const base = this.remoteDir
    if (target === base) {
      const info = await this._statAbs(base, signal)
      if (!info) await this._mkdirpFromRoot(base, signal)
      else if (!info.isDirectory?.()) throw new Error(`${base} 已存在但不是目录`)
      return
    }
    if (base === '/' ? target.startsWith('/') : target.startsWith(`${base}/`)) {
      const info = await this._statAbs(base, signal)
      if (!info) await this._mkdirpFromRoot(base, signal)
      const relative = base === '/' ? target.slice(1) : target.slice(base.length + 1)
      let current = base
      for (const part of relative.split('/').filter(Boolean)) {
        if (signal?.aborted) throw abortError()
        current = current === '/' ? `/${part}` : `${current}/${part}`
        await this._ensureOneDir(current, signal)
      }
      return
    }
    await this._mkdirpFromRoot(target, signal)
  }

  async ensureDir(rel, signal) {
    await this.connect(signal)
    await this.ensureAbsDir(this.absolute(rel), signal)
  }

  async stat(rel, signal) {
    await this.connect(signal)
    try {
      const attrs = await withTimeout(sftpCall(this.sftp, 'lstat', this.absolute(rel)), TIMEOUTS.stat, `读取远程状态 ${rel || '.'}`, signal)
      return { type: remoteStatType(attrs), size: Number(attrs.size) || 0, mtimeMs: attrsMtimeMs(attrs), mode: Number(attrs.mode) || 0 }
    } catch (error) {
      if (error?.code === 2 || /no such file/i.test(error?.message || '')) return null
      throw error
    }
  }

  /**
   * Fast remote tree scan. Prefers one `find` exec round-trip (GNU findutils);
   * falls back to the SFTP readdir walk when `find` is unavailable/restricted.
   */
  async scanTree(options = {}) {
    await this.connect()
    if (this._findSupported === false) {
      const fallback = await this.listTree(options)
      return { ...fallback, method: 'sftp' }
    }
    try {
      const result = await this.listTreeFind(options)
      this._findSupported = true
      return result
    } catch (error) {
      if (error?.name === 'AbortError') throw error
      if (error?.code === 'TOO_MANY_ENTRIES') throw error
      this._findSupported = false
      this.lastScanError = error?.message || String(error)
      const fallback = await this.listTree(options)
      return {
        ...fallback,
        method: 'sftp',
        warnings: [...(fallback.warnings || []), `远程 find 不可用，已回退 SFTP 扫描: ${this.lastScanError}`],
      }
    }
  }

  /** One-round-trip tree scan via GNU find's -printf (NUL separated). */
  async listTreeFind(options = {}) {
    if (!this.remoteDir) throw new Error('尚未配置远程目录')
    const candidates = this._findCommand ? [this._findCommand] : ['find', '/usr/bin/find', 'gfind']
    let lastError = null
    for (const binary of candidates) {
      try {
        const result = await this._runFindTree(binary, options)
        this._findCommand = binary
        return result
      } catch (error) {
        if (error?.name === 'AbortError' || error?.code === 'TOO_MANY_ENTRIES') throw error
        lastError = error
      }
    }
    throw lastError || new Error('远程 find 不可用')
  }

  async _runFindTree(findBinary, { excludes = [], maxEntries = 20000, signal } = {}) {
    const simpleNames = [...new Set(
      [...excludes.map((value) => String(value).replace(/^\.?\//, '').replace(/\/+$/, '')), '.dsh-remote-sync-backup'].filter(
        (name) => name && !name.includes('/') && !/[*?[\]]/.test(name),
      ),
    )]
    const prune = simpleNames.length > 0 ? `\\( ${simpleNames.map((name) => `-name ${shellQuote(name)}`).join(' -o ')} \\) -prune -o ` : ''
    const command = `${findBinary} . -mindepth 1 ${prune}-printf '%y%P\\0%s\\0%Ts\\0'`
    const output = await this.exec(command, { timeoutMs: 120000, signal })
    if (output.code !== 0) throw new Error(`${findBinary} 退出码 ${output.code}: ${output.stderr || output.stdout.slice(0, 200)}`)
    const fields = output.stdout.split('\0')
    const entries = new Map()
    const warnings = []
    let symlinks = 0
    let others = 0
    for (let index = 0; index + 2 < fields.length; index += 3) {
      if (signal?.aborted) throw Object.assign(new Error('远程目录扫描已取消'), { name: 'AbortError' })
      const head = fields[index]
      if (!head) continue
      const type = head[0]
      const rel = head.slice(1)
      if (!rel) continue
      if (isReservedTempName(rel)) continue
      if (isExcluded(rel, excludes)) continue
      if (type === 'd') {
        entries.set(rel, { type: 'dir', size: 0, mtimeMs: Math.round((Number(fields[index + 2]) || 0) * 1000) })
      } else if (type === 'f') {
        entries.set(rel, {
          type: 'file',
          size: Number(fields[index + 1]) || 0,
          mtimeMs: Math.round((Number(fields[index + 2]) || 0) * 1000),
        })
      } else if (type === 'l') {
        symlinks += 1
      } else {
        others += 1
      }
      if (entries.size > maxEntries) {
        const error = new Error(`远程文件数量超过上限 ${maxEntries}，请调整排除规则或提高配置中的 maxEntries`)
        error.code = 'TOO_MANY_ENTRIES'
        throw error
      }
    }
    if (symlinks > 0) warnings.push(`跳过 ${symlinks} 个远程符号链接`)
    if (others > 0) warnings.push(`跳过 ${others} 个特殊类型文件`)
    this.treeSnapshot = entries
    return { entries, warnings, incomplete: false, method: 'find', elapsedHint: output.stdout.length }
  }

  async listTree({ excludes = [], maxEntries = 20000, signal } = {}) {
    await this.connect(signal)
    const entries = new Map()
    const warnings = []
    let incomplete = false
    const stack = ['']
    while (stack.length > 0) {
      if (signal?.aborted) throw abortError('远程目录扫描已取消')
      const relDir = stack.pop()
      let list
      try {
        list = await withTimeout(
          sftpCall(this.sftp, 'readdir', this.absolute(relDir)),
          TIMEOUTS.readdir,
          `读取远程目录 ${relDir || '.'}`,
          signal,
        )
      } catch (error) {
        if (error?.name === 'AbortError') throw error
        if (error?.code === 'SFTP_TIMEOUT') throw error
        // A partial listing must not be treated as the full tree.
        incomplete = true
        warnings.push(`无法读取远程目录 ${relDir || '.'}: ${error.message}`)
        continue
      }
      for (const item of list) {
        if (item.filename === '.' || item.filename === '..') continue
        if (isReservedTempName(item.filename)) continue
        const rel = relDir ? `${relDir}/${item.filename}` : item.filename
        if (isExcluded(rel, excludes)) continue
        const type = remoteStatType(item.attrs)
        if (type === 'symlink') {
          warnings.push(`跳过远程符号链接 ${rel}`)
          continue
        }
        if (type === 'dir') {
          entries.set(rel, { type: 'dir', size: 0, mtimeMs: attrsMtimeMs(item.attrs) })
          stack.push(rel)
        } else if (type === 'file') {
          entries.set(rel, { type: 'file', size: Number(item.attrs.size) || 0, mtimeMs: attrsMtimeMs(item.attrs) })
        }
        if (entries.size > maxEntries) {
          const error = new Error(`远程文件数量超过上限 ${maxEntries}，请调整排除规则或提高配置中的 maxEntries`)
          error.code = 'TOO_MANY_ENTRIES'
          throw error
        }
      }
    }
    this.treeSnapshot = entries
    return { entries, warnings, incomplete }
  }

  /**
   * Read one remote file.
   *
   * `options.truncate` + `options.offset` allow a bounded window read (used by
   * the agent `remote_read` pagination): with `truncate: true` a file larger
   * than `maxBytes` is not an error, only `[offset, offset + maxBytes)` is
   * transferred. Without `truncate` the historical "file too large" guard
   * remains (used by pull-style writes to avoid silent truncation).
   */
  async readFile(rel, maxBytes = 256 * 1024 * 1024, signal, options = {}) {
    await this.connect(signal)
    const info = await this.stat(rel, signal)
    if (!info) throw Object.assign(new Error(`远程文件不存在: ${rel}`), { code: 'ENOENT' })
    if (info.type !== 'file') throw Object.assign(new Error(`远程路径不是文件: ${rel}`), { code: 'NOT_A_FILE' })
    const limit = Math.max(1, Number(maxBytes) || 1)
    const offset = Math.max(0, Math.floor(Number(options.offset) || 0))
    const truncate = options.truncate === true
    if (!truncate && info.size > limit) {
      throw Object.assign(new Error(`远程文件过大 (${info.size} bytes)，上限 ${limit}: ${rel}`), { code: 'FILE_TOO_LARGE' })
    }
    if (offset >= info.size) return Buffer.alloc(0)
    if (signal?.aborted) throw abortError('读取已取消')
    const abs = this.absolute(rel)
    const end = truncate ? offset + limit - 1 : undefined
    return new Promise((resolve, reject) => {
      const chunks = []
      let received = 0
      let settled = false
      let idleTimer = null
      let totalTimer = null
      const stream = end === undefined ? this.sftp.createReadStream(abs) : this.sftp.createReadStream(abs, { start: offset, end })
      const cleanup = () => {
        if (idleTimer) clearTimeout(idleTimer)
        if (totalTimer) clearTimeout(totalTimer)
        signal?.removeEventListener('abort', onAbort)
      }
      const fail = (error) => {
        if (settled) return
        settled = true
        cleanup()
        try {
          stream.destroy()
        } catch {
          /* ignore */
        }
        reject(error)
      }
      const done = () => {
        if (settled) return
        settled = true
        cleanup()
        resolve(Buffer.concat(chunks))
      }
      const resetIdle = () => {
        if (idleTimer) clearTimeout(idleTimer)
        idleTimer = setTimeout(() => fail(timeoutError('读取远程文件（等待数据）', TIMEOUTS.readIdle)), TIMEOUTS.readIdle)
      }
      const onAbort = () => fail(abortError('读取已取消'))
      totalTimer = setTimeout(() => fail(timeoutError('读取远程文件', TIMEOUTS.readTotal)), TIMEOUTS.readTotal)
      signal?.addEventListener('abort', onAbort, { once: true })
      resetIdle()
      stream.on('data', (chunk) => {
        received += chunk.length
        if (received > limit) {
          fail(Object.assign(new Error(`远程文件过大，上限 ${limit}: ${rel}`), { code: 'FILE_TOO_LARGE' }))
          return
        }
        chunks.push(chunk)
        resetIdle()
      })
      stream.once('error', (error) => fail(error))
      stream.once('end', done)
    })
  }

  async writeFile(rel, data, signal) {
    await this.connect(signal)
    const abs = this.absolute(rel)
    await this.ensureAbsDir(posix.dirname(abs), signal)
    await this._writeStream(abs, data, signal)
    this.hashCache.delete(rel)
    this.treeSnapshot.delete(rel)
  }

  /**
   * Write `data` to the absolute path `abs`.
   *
   * The bytes go to a sibling temp file first and are then `rename`d into place,
   * so a cancelled/timed-out write never leaves a truncated file at the real
   * path. The temp file name carries `RESERVED_TEMP_SUFFIX`, which the tree
   * walkers skip, and it is removed when the write fails.
   */
  async _writeStream(abs, data, signal) {
    const tempAbs = `${abs}${RESERVED_TEMP_SUFFIX}${process.pid}-${Math.random().toString(36).slice(2, 8)}`
    try {
      await this._writeChunk(tempAbs, data, signal)
      if (signal?.aborted) throw abortError('写入已取消')
      await this._replaceRemoteFile(tempAbs, abs, signal)
    } catch (error) {
      // Best effort: never leave a partial temp file behind. This cleanup runs
      // on the failure path, so it MUST be bounded: a wedged-but-open SFTP
      // channel never answers, and an unbounded await here would hang the whole
      // auto-sync batch (which then holds the workspace write lock forever).
      try {
        await withTimeout(sftpCall(this.sftp, 'unlink', tempAbs), TIMEOUTS.cleanup, '清理远程临时文件')
      } catch {
        /* the session may already be gone, or wedged: never block the caller */
      }
      throw error
    }
  }

  /**
   * Move the fully-written temp file over the target.
   *
   * OpenSSH's standard SFTP RENAME refuses to overwrite an existing file
   * (SSH_FX_FAILURE), so overwriting an existing remote file used to fail
   * with the bare message "Failure". Prefer OpenSSH's posix-rename extension
   * (atomic overwrite) and fall back to the standard rename for servers that
   * already overwrite on rename or only accept the standard request.
   */
  async _replaceRemoteFile(tempAbs, abs, signal) {
    const sftp = this.sftp
    let posixError = null
    if (typeof sftp?.ext_openssh_rename === 'function') {
      try {
        await withTimeout(
          sftpCall(sftp, 'ext_openssh_rename', tempAbs, abs),
          TIMEOUTS.write,
          '替换远程文件',
          signal,
        )
        return
      } catch (error) {
        if (error?.name === 'AbortError' || error?.code === 'SFTP_TIMEOUT') throw error
        // The server may not advertise posix-rename@openssh.com, or the
        // request itself was refused; try the standard request below.
        posixError = error
      }
    }
    try {
      await withTimeout(sftpCall(sftp, 'rename', tempAbs, abs), TIMEOUTS.write, '替换远程文件', signal)
    } catch (error) {
      if (error?.name === 'AbortError' || error?.code === 'SFTP_TIMEOUT') throw error
      const message = error?.message || String(error)
      const wrapped = new Error(
        `无法替换远程文件 ${abs}：SFTP 重命名失败（${message}）。` +
          (posixError
            ? `服务器不支持 posix-rename 覆盖重命名（${posixError?.message || posixError}），且标准 rename 无法覆盖已有文件`
            : '服务器不支持 posix-rename 扩展且标准 rename 无法覆盖已有文件'),
      )
      wrapped.code = 'SFTP_RENAME_FAILED'
      wrapped.cause = error
      if (Number.isInteger(error?.code)) wrapped.sftpCode = error.code
      throw wrapped
    }
  }

  _writeChunk(abs, data, signal) {
    const payload = Buffer.isBuffer(data) ? data : Buffer.from(data)
    return new Promise((resolve, reject) => {
      let settled = false
      let timer = null
      const stream = this.sftp.createWriteStream(abs)
      const cleanup = () => {
        if (timer) clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
      }
      const fail = (error) => {
        if (settled) return
        settled = true
        cleanup()
        try {
          stream.destroy()
        } catch {
          /* ignore */
        }
        reject(error)
      }
      const done = () => {
        if (settled) return
        settled = true
        cleanup()
        resolve()
      }
      const onAbort = () => fail(abortError('写入已取消'))
      timer = setTimeout(() => fail(timeoutError('写入远程文件', TIMEOUTS.write)), TIMEOUTS.write)
      signal?.addEventListener('abort', onAbort, { once: true })
      stream.once('error', (error) => fail(error))
      stream.once('close', done)
      stream.end(payload)
    })
  }

  async unlink(rel, signal) {
    await this.connect(signal)
    try {
      await withTimeout(sftpCall(this.sftp, 'unlink', this.absolute(rel)), TIMEOUTS.stat, `删除远程文件 ${rel}`, signal)
      this.hashCache.delete(rel)
      this.treeSnapshot.delete(rel)
      return true
    } catch (error) {
      if (error?.name === 'AbortError') throw error
      if (error?.code === 2) return false
      throw error
    }
  }

  async rmdir(rel, signal) {
    await this.connect(signal)
    try {
      await withTimeout(sftpCall(this.sftp, 'rmdir', this.absolute(rel)), TIMEOUTS.stat, `删除远程目录 ${rel}`, signal)
      return true
    } catch (error) {
      if (error?.name === 'AbortError' || error?.code === 'SFTP_TIMEOUT') throw error
      return false
    }
  }

  async backupFile(rel, backupBase, signal) {
    await this.connect(signal)
    const sourceAbs = this.absolute(rel)
    const targetAbs = posix.join(backupBase, rel)
    await this.ensureAbsDir(posix.dirname(targetAbs), signal)
    await new Promise((resolve, reject) => {
      const read = this.sftp.createReadStream(sourceAbs)
      const write = this.sftp.createWriteStream(targetAbs)
      let settled = false
      let timer = null
      const cleanup = () => {
        if (timer) clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
      }
      const fail = (error) => {
        if (settled) return
        settled = true
        cleanup()
        try {
          read.destroy()
        } catch {
          /* ignore */
        }
        try {
          write.destroy()
        } catch {
          /* ignore */
        }
        reject(error)
      }
      const done = () => {
        if (settled) return
        settled = true
        cleanup()
        resolve()
      }
      const onAbort = () => fail(abortError('备份已取消'))
      timer = setTimeout(() => fail(timeoutError('备份远程文件', TIMEOUTS.backup)), TIMEOUTS.backup)
      signal?.addEventListener('abort', onAbort, { once: true })
      read.once('error', fail)
      write.once('error', fail)
      write.once('close', done)
      read.pipe(write)
    })
    return targetAbs
  }

  /** Recursively delete one absolute remote directory (backup retention). */
  async removeTreeAbs(absPath, signal) {
    await this.connect(signal)
    const target = posix.normalize(absPath)
    const list = await withTimeout(sftpCall(this.sftp, 'readdir', target), TIMEOUTS.readdir, '读取远程备份目录', signal)
    for (const item of list) {
      if (item.filename === '.' || item.filename === '..') continue
      if (signal?.aborted) throw abortError()
      const child = posix.join(target, item.filename)
      if (item.attrs?.isDirectory?.()) {
        await this.removeTreeAbs(child, signal)
      } else {
        await withTimeout(sftpCall(this.sftp, 'unlink', child), TIMEOUTS.stat, '删除远程备份文件', signal)
      }
    }
    await withTimeout(sftpCall(this.sftp, 'rmdir', target), TIMEOUTS.stat, '删除远程备份目录', signal)
  }

  /** Hash remote files with one or two `sha256sum -z` exec calls. */
  async hashFiles(rels, signal) {
    await this.connect(signal)
    if (!rels || rels.length === 0) return new Map()
    if (!this.remoteDir) return null
    const result = new Map()
    const pending = []
    for (const rel of rels) {
      const snapshot = this.treeSnapshot.get(rel)
      const cached = this.hashCache.get(rel)
      if (snapshot && cached && cached.size === snapshot.size && cached.mtimeMs === snapshot.mtimeMs) {
        result.set(rel, cached.hash)
      } else {
        pending.push(rel)
      }
    }
    if (pending.length === 0) return result
    try {
      const chunks = []
      for (let index = 0; index < pending.length; index += 100) chunks.push(pending.slice(index, index + 100))
      for (const chunk of chunks) {
        if (signal?.aborted) throw abortError('远程哈希已取消')
        const quoted = chunk.map((rel) => shellQuote(rel.replace(/\\/g, '/'))).join(' ')
        const command = `cd ${shellQuote(this.remoteDir)} && printf '%s\\0' ${quoted} | xargs -0 -r -n 50 -P 2 sha256sum -z --`
        const output = await this.exec(command, { timeoutMs: 120000, signal })
        if (output.code !== 0) throw new Error(output.stderr || `sha256sum 退出码 ${output.code}`)
        for (const record of output.stdout.split('\0')) {
          if (!record) continue
          const match = /^([0-9a-f]{64}) [ *](.*)$/s.exec(record)
          if (!match) continue
          const rel = match[2]
          const snapshot = this.treeSnapshot.get(rel)
          this.hashCache.set(rel, {
            hash: match[1],
            size: snapshot ? snapshot.size : -1,
            mtimeMs: snapshot ? snapshot.mtimeMs : -1,
          })
          result.set(rel, match[1])
        }
      }
      return result.size > 0 ? result : null
    } catch (error) {
      if (error?.name === 'AbortError') throw error
      return result.size > 0 ? result : null
    }
  }

  async exec(command, options = {}) {
    await this.connect(options.signal)
    const timeoutMs = Number(options.timeoutMs) || 120000
    const cwd = options.cwd !== false && Boolean(this.remoteDir)
    const fullCommand = cwd ? `cd ${shellQuote(this.remoteDir)} && ${command}` : command
    const signal = options.signal
    return new Promise((resolve, reject) => {
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        try {
          stream?.destroy()
        } catch {
          /* ignore */
        }
        reject(Object.assign(new Error(`远程命令执行超时 (${timeoutMs}ms)`), { code: 'EXEC_TIMEOUT' }))
      }, timeoutMs)
      const onAbort = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        try {
          stream?.destroy()
        } catch {
          /* ignore */
        }
        reject(Object.assign(new Error('远程命令已取消'), { name: 'AbortError' }))
      }
      let stream
      this.client.exec(fullCommand, { env: {} }, (error, channel) => {
        if (error) {
          clearTimeout(timer)
          settled = true
          signal?.removeEventListener('abort', onAbort)
          reject(Object.assign(new Error(`远程命令启动失败: ${error.message}`), { code: 'EXEC_FAILED' }))
          return
        }
        stream = channel
        signal?.addEventListener('abort', onAbort, { once: true })
        const stdout = []
        const stderr = []
        let code = null
        channel.on('data', (data) => stdout.push(data))
        channel.stderr.on('data', (data) => stderr.push(data))
        channel.on('exit', (exitCode) => {
          if (exitCode !== undefined) code = exitCode
        })
        channel.on('close', (exitCode) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          signal?.removeEventListener('abort', onAbort)
          if (exitCode !== undefined) code = exitCode
          resolve({
            stdout: Buffer.concat(stdout).toString('utf8'),
            stderr: Buffer.concat(stderr).toString('utf8'),
            code: code === null ? 0 : code,
          })
        })
        channel.on('error', (streamError) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          signal?.removeEventListener('abort', onAbort)
          reject(streamError)
        })
      })
    })
  }

  async listDirectory(rel = '', signal) {
    await this.connect(signal)
    const target = this.absolute(rel)
    const list = await withTimeout(sftpCall(this.sftp, 'readdir', target), TIMEOUTS.readdir, `读取远程目录 ${rel || '.'}`, signal)
    return {
      ...this._formatListing(target, rel, list),
      parent: rel ? (posix.dirname(rel) === '.' ? '' : posix.dirname(rel)) : null,
    }
  }

  /** Absolute remote directory listing used by the live remote-folder picker. */
  async listDirectoryAbsolute(absPath = '', signal) {
    await this.connect(signal)
    let target = String(absPath || '').trim()
    if (!target) target = await this.homeDir(signal)
    target = posix.normalize(target)
    if (!target.startsWith('/')) target = `/${target}`
    const list = await withTimeout(sftpCall(this.sftp, 'readdir', target), TIMEOUTS.readdir, '读取远程目录', signal)
    const parent = target === '/' ? null : posix.dirname(target)
    return { ...this._formatListing(target, target, list), parent, absolute: true }
  }

  async homeDir(signal) {
    await this.connect(signal)
    try {
      const output = await this.exec('printf %s "$HOME"', { timeoutMs: 10000, cwd: false, signal })
      const home = output.stdout.trim()
      if (home.startsWith('/')) return home
    } catch {
      /* fall through */
    }
    return '/'
  }

  _formatListing(target, relativePath, list) {
    const dirs = []
    const files = []
    for (const item of list) {
      if (item.filename === '.' || item.filename === '..') continue
      const type = remoteStatType(item.attrs)
      const entry = {
        name: item.filename,
        path: relativePath ? `${relativePath.replace(/\/+$/, '')}/${item.filename}` : item.filename,
        type,
        size: Number(item.attrs.size) || 0,
        mtimeMs: attrsMtimeMs(item.attrs),
      }
      if (type === 'dir') dirs.push(entry)
      else files.push(entry)
    }
    dirs.sort((a, b) => a.name.localeCompare(b.name))
    files.sort((a, b) => a.name.localeCompare(b.name))
    return { path: target, relativePath, dirs, files }
  }

  async test({ signal } = {}) {
    const startedAt = Date.now()
    await this.connect(signal)
    const latencyMs = Date.now() - startedAt
    let remoteDirExists = false
    let remoteDirIsDirectory = false
    if (this.remoteDir) {
      try {
        const info = await withTimeout(sftpCall(this.sftp, 'stat', this.remoteDir), TIMEOUTS.stat, '读取远程目录状态')
        remoteDirExists = true
        remoteDirIsDirectory = Boolean(info?.isDirectory?.())
      } catch {
        remoteDirExists = false
      }
    }
    let serverInfo = ''
    try {
      const output = await this.exec('uname -a 2>/dev/null || echo unknown', { timeoutMs: 15000 })
      serverInfo = output.stdout.trim()
    } catch {
      serverInfo = ''
    }
    let canWrite = false
    if (remoteDirExists && remoteDirIsDirectory) {
      const probe = `${this.remoteDir}/.dsh-remote-sync-write-test-${Date.now()}`
      try {
        await withTimeout(sftpCall(this.sftp, 'writeFile', probe, Buffer.from('ok')), TIMEOUTS.stat, '写入探测文件')
        await withTimeout(sftpCall(this.sftp, 'unlink', probe), TIMEOUTS.cleanup, '清理探测文件')
        canWrite = true
      } catch {
        canWrite = false
      }
    }
    return {
      ok: true,
      latencyMs,
      host: this.config.host,
      port: Number(this.config.port) || 22,
      username: this.config.username,
      remoteDir: this.remoteDir,
      remoteDirExists,
      remoteDirIsDirectory,
      canWrite,
      sftp: true,
      fingerprint: this.hostFingerprint,
      hostKeyStatus: this.hostKeyStatus,
      serverInfo,
    }
  }

  async close() {
    this._closing = true
    const client = this.client
    this.client = null
    this.sftp = null
    this._ready = null
    if (!client) return
    try {
      await withTimeout(
        new Promise((resolve) => {
          let done = false
          const finish = () => {
            if (done) return
            done = true
            resolve()
          }
          try {
            client.once('close', finish)
          } catch {
            finish()
          }
          try {
            client.end()
          } catch {
            finish()
          }
        }),
        TIMEOUTS.close,
        '关闭 SSH 连接',
      )
    } catch {
      try {
        client.end()
      } catch {
        /* ignore */
      }
    }
  }
}

/** Forget the saved fingerprint for a host, so the next connect can trust it again. */
export async function retrustHost(host, port) {
  await forgetKnownHost(host, port)
}

export { hostKeyId }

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
import { isExcluded } from './local.js'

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
    if (this._ready) return this._ready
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
        if (hostKeyError) finish(hostKeyError)
        else finish(Object.assign(new Error(`SSH 连接失败: ${error.message}`), { code: 'SSH_CONNECT_FAILED', cause: error }))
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
        finish(Object.assign(new Error('连接已取消'), { name: 'AbortError' }))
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
    client.on('error', () => {})
    client.on('close', () => {
      if (this.client === client) {
        this.client = null
        this.sftp = null
        this._ready = null
      }
    })
    this.sftp = await new Promise((resolve, reject) => {
      client.sftp((error, sftp) => (error ? reject(Object.assign(new Error(`SFTP 会话创建失败: ${error.message}`), { code: 'SFTP_FAILED' })) : resolve(sftp)))
    })
    this.sftp.on('close', () => {
      if (!this._closing) {
        this.sftp = null
      }
    })
    try {
      if (this.remoteDir) {
        const canonical = await sftpCall(this.sftp, 'realpath', this.remoteDir)
        if (typeof canonical === 'string' && canonical.startsWith('/')) this.remoteDir = normalizeBase(canonical)
      }
    } catch {
      /* the directory may not exist yet; ensureBase creates the configured path */
    }
    return this
  }

  async ensureBase() {
    await this.connect()
    if (!this.remoteDir) throw new Error('尚未配置远程目录')
    await this.ensureAbsDir(this.remoteDir)
  }

  async _statAbs(absPath) {
    try {
      return await sftpCall(this.sftp, 'stat', absPath)
    } catch (error) {
      if (error?.code === 2) return null
      throw error
    }
  }

  async _ensureOneDir(absPath) {
    const info = await this._statAbs(absPath)
    if (info) {
      if (!info.isDirectory?.()) throw new Error(`${absPath} 已存在但不是目录`)
      return
    }
    try {
      await sftpCall(this.sftp, 'mkdir', absPath, { mode: 0o755 })
    } catch (error) {
      const again = await this._statAbs(absPath).catch(() => null)
      if (!again?.isDirectory?.()) throw new Error(`无法创建远程目录 ${absPath}: ${error.message}`)
    }
  }

  async _mkdirpFromRoot(target) {
    const parts = target.split('/').filter(Boolean)
    let current = ''
    for (const part of parts) {
      current += `/${part}`
      await this._ensureOneDir(current)
    }
  }

  /**
   * Create an absolute remote directory path. Paths inside the configured
   * remote directory are created relative to that base (portable across
   * chrooted/restricted SFTP servers); the base itself falls back to a
   * root-relative walk.
   */
  async ensureAbsDir(absPath) {
    const target = posix.normalize(absPath)
    if (this.mkdirCache.has(target)) return
    const base = this.remoteDir
    if (target === base) {
      const info = await this._statAbs(base)
      if (!info) await this._mkdirpFromRoot(base)
      else if (!info.isDirectory?.()) throw new Error(`${base} 已存在但不是目录`)
      this.mkdirCache.add(target)
      return
    }
    if (base === '/' ? target.startsWith('/') : target.startsWith(`${base}/`)) {
      const info = await this._statAbs(base)
      if (!info) await this._mkdirpFromRoot(base)
      const relative = base === '/' ? target.slice(1) : target.slice(base.length + 1)
      let current = base
      for (const part of relative.split('/').filter(Boolean)) {
        current = current === '/' ? `/${part}` : `${current}/${part}`
        await this._ensureOneDir(current)
      }
      this.mkdirCache.add(target)
      return
    }
    await this._mkdirpFromRoot(target)
    this.mkdirCache.add(target)
  }

  async ensureDir(rel) {
    await this.connect()
    await this.ensureAbsDir(this.absolute(rel))
  }

  async stat(rel) {
    await this.connect()
    try {
      const attrs = await sftpCall(this.sftp, 'lstat', this.absolute(rel))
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
    return { entries, warnings, method: 'find', elapsedHint: output.stdout.length }
  }

  async listTree({ excludes = [], maxEntries = 20000, signal } = {}) {
    await this.connect()
    const entries = new Map()
    const warnings = []
    const stack = ['']
    while (stack.length > 0) {
      if (signal?.aborted) throw Object.assign(new Error('远程目录扫描已取消'), { name: 'AbortError' })
      const relDir = stack.pop()
      let list
      try {
        list = await sftpCall(this.sftp, 'readdir', this.absolute(relDir))
      } catch (error) {
        warnings.push(`无法读取远程目录 ${relDir || '.'}: ${error.message}`)
        continue
      }
      for (const item of list) {
        if (item.filename === '.' || item.filename === '..') continue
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
    return { entries, warnings }
  }

  async readFile(rel, maxBytes = 256 * 1024 * 1024, signal) {
    await this.connect()
    const info = await this.stat(rel)
    if (!info) throw new Error(`远程文件不存在: ${rel}`)
    if (info.type !== 'file') throw new Error(`远程路径不是文件: ${rel}`)
    if (info.size > maxBytes) throw new Error(`远程文件过大 (${info.size} bytes)，上限 ${maxBytes}: ${rel}`)
    const abs = this.absolute(rel)
    return new Promise((resolve, reject) => {
      const chunks = []
      let received = 0
      const stream = this.sftp.createReadStream(abs)
      const onAbort = () => {
        stream.destroy()
        reject(Object.assign(new Error('读取已取消'), { name: 'AbortError' }))
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      stream.on('data', (chunk) => {
        received += chunk.length
        if (received > maxBytes) {
          stream.destroy()
          reject(new Error(`远程文件过大，上限 ${maxBytes}: ${rel}`))
          return
        }
        chunks.push(chunk)
      })
      stream.once('error', (error) => {
        signal?.removeEventListener('abort', onAbort)
        reject(error)
      })
      stream.once('end', () => {
        signal?.removeEventListener('abort', onAbort)
        resolve(Buffer.concat(chunks))
      })
    })
  }

  async writeFile(rel, data) {
    await this.connect()
    const abs = this.absolute(rel)
    await this.ensureAbsDir(posix.dirname(abs))
    await sftpCall(this.sftp, 'writeFile', abs, data)
    this.hashCache.delete(rel)
    this.treeSnapshot.delete(rel)
  }

  async unlink(rel) {
    await this.connect()
    try {
      await sftpCall(this.sftp, 'unlink', this.absolute(rel))
      this.hashCache.delete(rel)
      this.treeSnapshot.delete(rel)
      return true
    } catch (error) {
      if (error?.code === 2) return false
      throw error
    }
  }

  async rmdir(rel) {
    await this.connect()
    try {
      await sftpCall(this.sftp, 'rmdir', this.absolute(rel))
      return true
    } catch {
      return false
    }
  }

  async backupFile(rel, backupBase) {
    await this.connect()
    const sourceAbs = this.absolute(rel)
    const targetAbs = posix.join(backupBase, rel)
    await this.ensureAbsDir(posix.dirname(targetAbs))
    await new Promise((resolve, reject) => {
      const read = this.sftp.createReadStream(sourceAbs)
      const write = this.sftp.createWriteStream(targetAbs)
      read.once('error', reject)
      write.once('error', reject)
      write.once('close', () => resolve())
      read.pipe(write)
    })
    return targetAbs
  }

  /** Hash remote files with one or two `sha256sum -z` exec calls. */
  async hashFiles(rels) {
    await this.connect()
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
        const quoted = chunk.map((rel) => shellQuote(rel.replace(/\\/g, '/'))).join(' ')
        const command = `cd ${shellQuote(this.remoteDir)} && printf '%s\\0' ${quoted} | xargs -0 -r -n 50 -P 2 sha256sum -z --`
        const output = await this.exec(command, { timeoutMs: 120000 })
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
    } catch {
      return result.size > 0 ? result : null
    }
  }

  async exec(command, options = {}) {
    await this.connect()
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

  async listDirectory(rel = '') {
    await this.connect()
    const target = this.absolute(rel)
    const list = await sftpCall(this.sftp, 'readdir', target)
    return {
      ...this._formatListing(target, rel, list),
      parent: rel ? (posix.dirname(rel) === '.' ? '' : posix.dirname(rel)) : null,
    }
  }

  /** Absolute remote directory listing used by the live remote-folder picker. */
  async listDirectoryAbsolute(absPath = '') {
    await this.connect()
    let target = String(absPath || '').trim()
    if (!target) target = await this.homeDir()
    target = posix.normalize(target)
    if (!target.startsWith('/')) target = `/${target}`
    const list = await sftpCall(this.sftp, 'readdir', target)
    const parent = target === '/' ? null : posix.dirname(target)
    return { ...this._formatListing(target, target, list), parent, absolute: true }
  }

  async homeDir() {
    await this.connect()
    try {
      const output = await this.exec('printf %s "$HOME"', { timeoutMs: 10000, cwd: false })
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
        const info = await sftpCall(this.sftp, 'stat', this.remoteDir)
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
        await sftpCall(this.sftp, 'writeFile', probe, Buffer.from('ok'))
        await sftpCall(this.sftp, 'unlink', probe)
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
    if (client) {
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

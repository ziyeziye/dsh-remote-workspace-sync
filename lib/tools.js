/**
 * Agent tools exposed by the Remote Workspace Sync plugin.
 *
 * These are raw ToolDefinition objects (no imports from Harness packages):
 * `parameters` is the enforced JSON-Schema subset, `output.schema` validates
 * the returned canonical value, and `render` turns it into model-visible text.
 *
 * v1.1 output contract: tool results are "model views" with explicit caps
 * (head/tail truncation, pagination, hunks instead of whole files). The HTTP
 * routes keep the rich shapes needed by the browser UI.
 */
import { AppError } from './app.js'

const DEFAULT_READ_BYTES = 64 * 1024
const MAX_READ_BYTES = 16 * 1024 * 1024
const DEFAULT_EXEC_OUTPUT_BYTES = 64 * 1024
const MAX_EXEC_OUTPUT_BYTES = 1024 * 1024
const DEFAULT_LIST_LIMIT = 200
const MAX_LIST_LIMIT = 2000
const DEFAULT_DIFF_LIMIT = 300
const MAX_DIFF_ENTRIES = 2000
const DEFAULT_HUNK_LINES = 200
const MAX_HUNK_LINES = 5000
const HUNK_CONTEXT_LINES = 3
const MIN_SYNC_WAIT_MS = 5000
const DEFAULT_SYNC_WAIT_MS = 120000
const MAX_SYNC_WAIT_MS = 540000
const TIMED_OUT = Symbol('tool-soft-timeout')

/**
 * `[CODE] 消息。下一步：hint` — model-executable guidance for the error codes
 * that the Host raises in practice (see CONTRACT §E.1).
 */
const ERROR_HINTS = {
  NOT_CONFIGURED: '请在 Web UI 的「设置 → 远程同步 → 工作区设置」中为该工作区选择服务器并填写远程目录，然后重试。',
  SERVER_NOT_CONFIGURED: '请在「设置 → 远程同步 → 服务器」中补全主机、端口和用户名后重试。',
  REMOTE_DIR_NOT_CONFIGURED: '请在「设置 → 远程同步 → 工作区设置」中填写远程目录后重试。',
  REMOTE_DIR_MISSING: '远程目录不存在：请先在服务器上创建它，或在设置里改成已存在的目录。',
  HOST_KEY_CHANGED: '主机密钥已变化：请让用户在「设置 → 远程同步」中确认新指纹并重新信任，然后重试；不要跳过校验。',
  SSH_TIMEOUT: '连接或 SSH 握手超时：让用户检查服务器网络/端口/防火墙，或先调用 remote_test_connection 排查；不要立即重复同一操作。',
  SSH_HANDSHAKE: 'SSH 握手失败：让用户检查服务器网络、端口与认证方式，先调用 remote_test_connection 验证。',
  SSH_CONNECT_FAILED: '无法连接服务器：让用户检查主机/端口/网络与凭据，先调用 remote_test_connection 验证。',
  SFTP_TIMEOUT: 'SFTP 传输超时：检查网络与服务器负载；大文件可用 remote_sync 的 paths 分批同步，稍后重试。',
  SFTP_FAILED: 'SFTP 操作失败：让用户检查远程目录权限与磁盘空间后重试。',
  SFTP_PERMISSION_DENIED: '远程权限不足：让用户确认该路径的属主与权限位（或改用有写权限的目录）后重试。',
  BUSY: '已有同步/对比正在运行：先用 remote_sync_status 查看进度或取消，等它结束后再重试，不要并行发起。',
  ABORTED: '操作已取消：先调用 remote_diff 核对当前状态，再决定是否重新执行，不要盲目重试。',
  EXEC_DISABLED: '远程命令执行已禁用：请让用户在工作区设置中打开「允许 AI 执行远程命令」后重试。',
  TOO_MANY_ENTRIES: '文件数量超过上限：用 remote_exclude 增加排除规则，或让用户调高设置中的 maxEntries 后重试。',
  INVALID_ARGUMENT: '检查参数名称、类型与取值范围后重试（参见工具参数说明）。',
  WORKSPACE_NOT_FOUND: '无法确定工作区：请传入 workspaceId，或在已绑定工作区的会话中调用。',
  FILE_NOT_FOUND: '文件不存在：先用 remote_diff 或 remote_list 确认路径。',
  REMOTE_NOT_FOUND: '远程文件或目录不存在：先用 remote_list 确认路径。',
  REMOTE_PATH_NOT_DIR: '该远程路径不是目录：用 remote_list 确认它是文件还是目录，或在「设置 → 远程同步 → 工作区设置」里改成目录路径。',
  NOT_A_FILE: '该远程路径不是文件：用 remote_list 确认它是目录还是文件。',
  BINARY_FILE: '无法按文本读取二进制文件：可改用 remote_exec 做哈希/校验，或让用户手动处理。',
  FILE_TOO_LARGE: '文件超过大小上限：改用 remote_exec 处理，或让用户缩小文件后重试。',
  TYPE_MISMATCH: '本地与远程同一路径类型冲突（文件/目录）：只能整文件处理或把它加入排除规则。',
  BACKUP_FAILED: '备份失败已取消操作：让用户检查远程磁盘空间/目录权限后重试。',
  LOCAL_DIR_MISSING: '本地工作区目录不存在：确认会话所属工作区仍然存在。',
  SERVER_NOT_FOUND: '服务器配置不存在：请在「设置 → 远程同步 → 服务器」中重新选择。',
  SERVER_IN_USE: '该服务器仍被工作区使用：先在其他工作区解除引用后再删除。',
  KEY_READ_FAILED: '无法读取私钥：让用户检查私钥路径/权限，或改用密码认证。',
  EXEC_TIMEOUT: '远程命令执行超时：缩小命令范围或调大 timeoutMs 后重试。',
  EXEC_FAILED: '远程命令启动失败：让用户检查服务器状态与命令语法后重试。',
  AGENT_UNAVAILABLE: '当前会话暂时拿不到工作区上下文：请显式传入 workspaceId 后重试，或让用户在当前会话里重新打开该工作区。',
  SECRET_SAVE_FAILED: '凭据保存失败：请让用户在「设置 → 远程同步 → 服务器」里重新填写密码/私钥口令并保存后重试。',
  ENOENT: '本地路径不存在：确认会话所属工作区仍然存在、路径拼写正确后重试。',
  REMOTE_ERROR: '先调用 remote_status 查看配置与连接状态；确认网络/配置后重试，仍失败请把错误码与消息告知用户。',
}
const FALLBACK_HINT = '先把错误码与消息告知用户；确认配置/网络后重试，或先用 remote_status 查看状态。'

/**
 * ssh2 reports SFTP protocol failures as `err.code = <SSH_FX_* number>`
 * (see `node_modules/ssh2/lib/protocol/SFTP.js`, RESPONSE.STATUS). Without a
 * mapping those degrade to a generic REMOTE_ERROR hint, so translate the codes a
 * user can actually act on into the plugin's own codes.
 */
const SFTP_STATUS_CODES = {
  2: 'REMOTE_NOT_FOUND', // NO_SUCH_FILE
  3: 'SFTP_PERMISSION_DENIED', // PERMISSION_DENIED
  4: 'SFTP_FAILED', // FAILURE
  5: 'SFTP_FAILED', // BAD_MESSAGE
  6: 'SSH_CONNECT_FAILED', // NO_CONNECTION
  7: 'SSH_CONNECT_FAILED', // CONNECTION_LOST
  8: 'SFTP_FAILED', // OP_UNSUPPORTED
  9: 'SFTP_FAILED', // INVALID_HANDLE
  10: 'REMOTE_NOT_FOUND', // NO_SUCH_PATH
  11: 'SFTP_FAILED', // FILE_ALREADY_EXISTS
  12: 'SFTP_PERMISSION_DENIED', // WRITE_PROTECT
  14: 'SFTP_FAILED', // NO_SPACE_ON_FILESYSTEM
  15: 'SFTP_FAILED', // QUOTA_EXCEEDED
  18: 'SFTP_FAILED', // DIR_NOT_EMPTY
  19: 'REMOTE_PATH_NOT_DIR', // NOT_A_DIRECTORY
  21: 'SFTP_FAILED', // LINK_LOOP
}

/** `err.code` → a string code with a hint; numeric codes are SFTP status values. */
function normalizeErrorCode(raw) {
  if (typeof raw === 'number' && Number.isInteger(raw)) return SFTP_STATUS_CODES[raw] || 'SFTP_FAILED'
  if (typeof raw === 'string') {
    if (/^[0-9]+$/.test(raw)) return SFTP_STATUS_CODES[Number(raw)] || 'SFTP_FAILED'
    if (raw) return raw
  }
  return null
}

function isNumericCode(raw) {
  return (typeof raw === 'number' && Number.isInteger(raw)) || (typeof raw === 'string' && /^[0-9]+$/.test(raw))
}

function formatToolError(error) {
  const rawCode = error?.code
  const code = normalizeErrorCode(rawCode) || 'REMOTE_ERROR'
  const raw = String(error?.message || error || '未知错误').trim()
  const detail = raw.replace(/[。；;]+$/, '')
  const hint = ERROR_HINTS[code] || FALLBACK_HINT
  const wrapped = new Error(`[${code}] ${detail}。下一步：${hint}`)
  wrapped.code = code
  if (isNumericCode(rawCode)) wrapped.sftpCode = rawCode
  if (error?.details !== undefined) wrapped.details = error.details
  if (error instanceof Error) wrapped.cause = error
  return wrapped
}

/** Wrap every tool `execute` so failures always carry a code and next step. */
function withErrorFormatting(definition) {
  const run = definition.execute
  return {
    ...definition,
    async execute(args, exec) {
      try {
        return await run(args, exec)
      } catch (error) {
        throw formatToolError(error)
      }
    },
  }
}

const workspaceId = {
  type: 'string',
  description: '工作区 id；省略时使用当前会话所属的工作区。',
}

function output() {
  return {
    schema: {
      type: 'object',
      properties: {
        ok: { type: 'boolean' },
        summary: { type: 'string' },
      },
      required: ['ok', 'summary'],
      additionalProperties: true,
    },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  }
}

function ensureObject(args) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    throw new AppError('INVALID_ARGUMENT', '工具参数必须是 JSON 对象')
  }
  return args
}

function requireString(args, name) {
  const value = args[name]
  if (typeof value !== 'string' || value.length === 0) {
    throw new AppError('INVALID_ARGUMENT', `参数 ${name} 必须是非空字符串`)
  }
  return value
}

function optionalNumber(args, name) {
  const value = args[name]
  if (value === undefined) return undefined
  const number = Number(value)
  if (!Number.isFinite(number)) throw new AppError('INVALID_ARGUMENT', `参数 ${name} 必须是数字`)
  return number
}

function optionalInteger(args, name) {
  const value = optionalNumber(args, name)
  return value === undefined ? undefined : Math.trunc(value)
}

/** Clamp `value` into [min, max]; `fallback` applies when value is absent/NaN. */
function clampInteger(value, fallback, min, max) {
  const number = Number(value)
  const base = Number.isFinite(number) ? Math.trunc(number) : fallback
  return Math.min(Math.max(base, min), max)
}

function trimText(value, length = 160) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > length ? `${text.slice(0, length - 1)}…` : text
}

function describeStats(stats) {
  if (!stats) return ''
  return `仅本地 ${stats.localOnly || 0}，仅远程 ${stats.remoteOnly || 0}，内容不同 ${stats.different || 0}，类型冲突 ${stats.typeMismatch || 0}`
}

/** Count `different` entries by why they differ (size / verified content / mtime-only). */
function reasonBreakdown(entries) {
  const counts = { localOnly: 0, remoteOnly: 0, content: 0, size: 0, mtime: 0, typeMismatch: 0 }
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!entry || typeof entry !== 'object') continue
    if (entry.kind === 'different') {
      if (entry.reason === 'size') counts.size += 1
      else if (entry.reason === 'content' && !entry.hashUnavailable) counts.content += 1
      else counts.mtime += 1
    } else if (entry.kind === 'local-only' || entry.kind === 'local-only-dir') {
      counts.localOnly += 1
    } else if (entry.kind === 'remote-only' || entry.kind === 'remote-only-dir') {
      counts.remoteOnly += 1
    } else if (entry.kind === 'type-mismatch') {
      counts.typeMismatch += 1
    }
  }
  return counts
}

function describeReasons(entries) {
  const counts = reasonBreakdown(entries)
  return `仅本地 ${counts.localOnly}，仅远程 ${counts.remoteOnly}，内容不同（已校验）${counts.content}，大小不同 ${counts.size}，仅时间戳候选 ${counts.mtime}（未校验），类型冲突 ${counts.typeMismatch}`
}

/**
 * Turn a word diff (with `same` runs) into compact hunks: each hunk keeps
 * ±{@link HUNK_CONTEXT_LINES} lines of context, and the total number of emitted
 * lines never exceeds `maxHunkLines`.
 */
function buildHunks(lines, maxHunkLines) {
  const source = Array.isArray(lines) ? lines : []
  const changed = []
  source.forEach((line, index) => {
    if (line && (line.type === 'add' || line.type === 'del')) changed.push(index)
  })
  const ranges = []
  for (const index of changed) {
    const start = Math.max(0, index - HUNK_CONTEXT_LINES)
    const end = Math.min(source.length - 1, index + HUNK_CONTEXT_LINES)
    const last = ranges[ranges.length - 1]
    if (last && start <= last.end + 1) last.end = Math.max(last.end, end)
    else ranges.push({ start, end })
  }
  const hunks = []
  let totalLines = 0
  let truncated = false
  for (const range of ranges) {
    if (totalLines >= maxHunkLines) {
      truncated = true
      break
    }
    const rawLines = []
    for (let index = range.start; index <= range.end; index += 1) {
      const line = source[index]
      if (!line || line.type === 'marker') continue
      const item = { type: line.type, text: line.text === undefined ? '' : String(line.text) }
      if (typeof line.localLine === 'number') item.localLine = line.localLine
      if (typeof line.remoteLine === 'number') item.remoteLine = line.remoteLine
      rawLines.push(item)
    }
    const remaining = maxHunkLines - totalLines
    let hunkLines = rawLines
    let hunkTruncated = false
    if (hunkLines.length > remaining) {
      hunkLines = hunkLines.slice(0, remaining)
      hunkTruncated = true
      truncated = true
    }
    if (hunkLines.length === 0) continue
    const firstLocal = hunkLines.find((line) => typeof line.localLine === 'number')
    const firstRemote = hunkLines.find((line) => typeof line.remoteLine === 'number')
    const localStart = firstLocal ? firstLocal.localLine : 1
    const remoteStart = firstRemote ? firstRemote.remoteLine : 1
    const localCount = hunkLines.filter((line) => line.type === 'same' || line.type === 'del').length
    const remoteCount = hunkLines.filter((line) => line.type === 'same' || line.type === 'add').length
    const hunk = {
      header: `@@ -${localStart},${localCount} +${remoteStart},${remoteCount} @@`,
      localStart,
      localLines: localCount,
      remoteStart,
      remoteLines: remoteCount,
      lines: hunkLines,
    }
    if (hunkTruncated) hunk.truncated = true
    hunks.push(hunk)
    totalLines += hunkLines.length
  }
  return { hunks, truncated, changedLines: changed.length, totalHunks: ranges.length }
}

/**
 * Head 60% + tail 40% truncation for long command output. The returned text
 * (including the omission marker) stays within `maxBytes`.
 */
function truncateOutput(text, maxBytes) {
  const value = typeof text === 'string' ? text : ''
  const buffer = Buffer.from(value, 'utf8')
  const originalBytes = buffer.length
  if (originalBytes <= maxBytes) {
    return { text: value, truncated: false, originalBytes, omittedBytes: 0 }
  }
  const marker = `\n…（输出过长，已省略 ${originalBytes - maxBytes} bytes，仅保留首尾）…\n`
  const budget = Math.max(2, maxBytes - Buffer.byteLength(marker) - 8)
  const headBytes = Math.floor(budget * 0.6)
  const tailBytes = budget - headBytes
  const head = buffer.subarray(0, headBytes).toString('utf8')
  const tail = buffer.subarray(buffer.length - tailBytes).toString('utf8')
  return { text: `${head}${marker}${tail}`, truncated: true, originalBytes, omittedBytes: originalBytes - budget }
}

function operationKindLabel(kind) {
  const labels = {
    'manual-sync': '手动同步',
    'auto-sync': '自动同步',
    compare: '对比',
    'startup-check': '启动检测',
  }
  return labels[kind] || kind || '操作'
}

function describeActiveOperations(active) {
  return active
    .map((item) => {
      const bits = [operationKindLabel(item?.kind)]
      if (item?.direction === 'push') bits.push('推送')
      else if (item?.direction === 'pull') bits.push('拉取')
      if (item?.phase) bits.push(`阶段 ${item.phase}`)
      if (Number.isFinite(item?.processed) && Number.isFinite(item?.total) && item.total > 0) {
        bits.push(`${item.processed}/${item.total}`)
      }
      if (item?.waiting) bits.push('等待锁')
      return bits.join(' ')
    })
    .join('、')
}

function describeAutoSyncHealth(status) {
  const health = status.autoSyncHealth
  if (health && typeof health === 'object') {
    const pending = Number(health.pendingFiles) || 0
    switch (health.state) {
      case 'off':
        return '自动同步未开启'
      case 'degraded': {
        const failures = Number(health.consecutiveFailures) || 0
        const error = health.lastError ? `，首个错误：${trimText(health.lastError)}` : ''
        return `自动同步异常：连续失败 ${failures} 次${error}`
      }
      case 'stopped':
        return '自动同步监听已停止（配置为开启但后台未运行，请让用户重新保存配置或重启 Host）'
      case 'active':
        return pending > 0 ? `自动同步监听中，待推送 ${pending} 个文件` : '自动同步监听中（最近一次已成功）'
      default:
        return `自动同步状态：${health.state || '未知'}`
    }
  }
  // v1.0 fallback while Host rolls out autoSyncHealth.
  if (!status.autoSync) return '自动同步未开启'
  const last = status.lastAutoSync
  const failed = Array.isArray(last?.failed) ? last.failed.length : 0
  if (failed > 0) {
    const first = Array.isArray(last?.errors) && last.errors.length ? last.errors[0] : ''
    return `自动同步已开启，但最近一次有 ${failed} 个文件失败${first ? `（${trimText(first)}）` : ''}`
  }
  return `自动同步已开启${status.autoSyncDeletes ? '（含删除）' : '（仅新增/修改）'}`
}

function describeStartupCheck(status) {
  const check = status.lastStartupCheck
  if (!check || typeof check !== 'object') return ''
  if (check.ok) {
    return `最近启动检测成功（对比 ${Number(check.comparedEntries) || 0} 项，耗时 ${Number(check.durationMs) || 0}ms）`
  }
  if (check.cancelled) return '最近启动检测已取消（可重新对比）'
  return `最近启动检测失败${check.error ? `：${trimText(check.error)}` : ''}`
}

function describeLastSync(status) {
  const last = status.lastSync
  if (!last || typeof last !== 'object') return ''
  const applied = Number(last.applied) || 0
  const failed = Array.isArray(last.failed) ? last.failed.length : Number(last.failed) || 0
  const state = last.aborted ? '已取消' : last.ok ? '成功' : '有失败'
  return `最近手动同步${state}：成功 ${applied} 项${failed ? `，失败 ${failed} 项` : ''}`
}

function describeOperationItem(item) {
  return describeActiveOperations([item])
}

function readSyncOutcome(result) {
  const partial = result?.partial && typeof result.partial === 'object' ? result.partial : null
  const inner = result?.result && typeof result.result === 'object' ? result.result : null
  // `operationStatus()` may return a raw apply result or a `lastSync` record,
  // so accept top-level fields as a third source besides partial/result.
  const failed = Array.isArray(partial?.failed)
    ? partial.failed
    : Array.isArray(inner?.failed)
      ? inner.failed
      : Array.isArray(result?.failed)
        ? result.failed
        : []
  const warnings = Array.isArray(partial?.warnings)
    ? partial.warnings
    : Array.isArray(inner?.warnings)
      ? inner.warnings
      : Array.isArray(result?.warnings)
        ? result.warnings
        : []
  return {
    applied: Number(partial?.applied ?? inner?.applied ?? result?.applied) || 0,
    backedUp: Number(partial?.backedUp ?? inner?.backedUp ?? result?.backedUp) || 0,
    blockedDeletes: readBlockedDeletes(result),
    failed,
    warnings,
    backupDir: partial?.backupDir || inner?.backupDir || result?.backupDir || null,
  }
}

/**
 * Deletes blocked because a scan was incomplete (`buildPlan({scanIncomplete})`)
 * are reported as `summary.blockedDeletes` inside the plan/sync result.
 */
function readBlockedDeletes(result) {
  const candidates = [
    result?.blockedDeletes,
    result?.partial?.blockedDeletes,
    result?.result?.blockedDeletes,
    result?.summary?.blockedDeletes,
    result?.partial?.summary?.blockedDeletes,
    result?.result?.summary?.blockedDeletes,
    result?.plan?.summary?.blockedDeletes,
    result?.result?.plan?.summary?.blockedDeletes,
    result?.plans?.push?.summary?.blockedDeletes,
    result?.plans?.pull?.summary?.blockedDeletes,
    result?.result?.plans?.push?.summary?.blockedDeletes,
    result?.partial?.plans?.push?.summary?.blockedDeletes,
  ]
  for (const value of candidates) {
    const count = Number(value)
    if (Number.isFinite(count) && count > 0) return Math.trunc(count)
  }
  return 0
}

/** `{ state: '成功'|'失败'|'已取消', detail: '成功 1 项…' }` for a sync result. */
function describeSyncOutcome(result) {
  if (!result || typeof result !== 'object') return { state: '完成', detail: '' }
  const outcome = readSyncOutcome(result)
  const state = result.aborted ? '已取消' : result.ok === false ? '失败' : '成功'
  const parts = [`成功 ${outcome.applied} 项`]
  if (outcome.failed.length) parts.push(`失败 ${outcome.failed.length} 项`)
  if (outcome.warnings.length) parts.push(`警告 ${outcome.warnings.length} 条`)
  return { state, detail: parts.join('，') }
}

function describeFailedItems(failed, limit = 5) {
  return failed
    .slice(0, limit)
    .map((item) => {
      if (!item || typeof item !== 'object') return String(item)
      const path = item.path || item.rel || '未知路径'
      const error = item.error || item.message || item.code || '未知错误'
      return `${path}: ${trimText(error, 120)}`
    })
    .join('; ')
}

function publicPlans(plans) {
  const trimmed = {}
  for (const key of ['push', 'pull']) {
    const plan = plans?.[key]
    if (!plan || typeof plan !== 'object') continue
    trimmed[key] = {
      summary: plan.summary,
      description: { zh: plan.description?.zh },
    }
  }
  return trimmed
}

export function createToolDefinitions(app) {
  const definitions = [
    {
      name: 'remote_status',
      description:
        '查看当前工作区的远程同步状态：是否已配置、连接情况、自动同步健康度（失败数/首个错误/待推送）、最近一次会话启动检测、当前正在进行的操作和最近一次本地/远程差异摘要。只读，不修改任何文件。插件配置入口在 Web UI「设置 → 远程同步」。若自动同步健康度显示异常，先告诉用户失败了，不要让用户以为已同步。',
      parameters: { type: 'object', properties: { workspaceId }, additionalProperties: false },
      output: output(),
      timeoutMs: 60000,
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        ensureObject(args)
        const target = await app.resolveToolTarget(args, exec)
        const status = await app.status({ workspaceId: target.workspaceId })
        const parts = []
        parts.push(
          status.configured
            ? `已配置远程 ${status.connection?.username}@${status.connection?.host}:${status.connection?.port}${status.connection?.remoteDir}`
            : '尚未配置远程服务器',
        )
        if (status.connection?.connected) parts.push('SSH 连接已建立')
        parts.push(describeAutoSyncHealth(status))
        const startup = describeStartupCheck(status)
        if (startup) parts.push(startup)
        const lastSync = describeLastSync(status)
        if (lastSync) parts.push(lastSync)
        const active = Array.isArray(status.active) ? status.active : null
        if (active) {
          parts.push(active.length > 0 ? `当前操作：${describeActiveOperations(active)}` : '当前没有进行中的操作')
        }
        if (status.lastDiff) {
          parts.push(`最近对比：${status.lastDiff.total} 处差异（${describeStats(status.lastDiff.stats)}）`)
        } else {
          parts.push('尚未进行本地/远程对比')
        }
        return {
          ok: true,
          summary: `${status.workspaceTitle || status.workspaceId}: ${parts.join('；')}。`,
          ...status,
        }
      },
    },
    {
      name: 'remote_diff',
      description:
        '对比本地工作区与远程服务器目录，返回差异明细（仅本地/仅远程/内容不同/类型冲突）与“推送到远程”“拉取到本地”两种同步计划的摘要。summary 按原因分组：内容不同（已校验）/大小不同/仅时间戳候选（未校验）。只读，不修改任何文件。结果分页：limit 默认 300（最大 2000），offset 用于继续加载。',
      parameters: {
        type: 'object',
        properties: {
          workspaceId,
          limit: { type: 'number', description: '本次最多返回多少条差异明细（默认 300，最大 2000）。' },
          offset: { type: 'number', description: '从第几条差异开始返回（默认 0），用于分页续读。' },
          refresh: { type: 'boolean', description: '为 true 时忽略短期缓存重新扫描。' },
        },
        additionalProperties: false,
      },
      output: output(),
      timeoutMs: 180000,
      isConcurrencySafe: () => false,
      async execute(args, exec) {
        ensureObject(args)
        const target = await app.resolveToolTarget(args, exec)
        const limit = clampInteger(optionalInteger(args, 'limit'), DEFAULT_DIFF_LIMIT, 1, MAX_DIFF_ENTRIES)
        const offset = Math.max(0, optionalInteger(args, 'offset') ?? 0)
        if (offset >= MAX_DIFF_ENTRIES) {
          throw new AppError(
            'INVALID_ARGUMENT',
            `offset 最大 ${MAX_DIFF_ENTRIES}；更多差异请用 limit 缩小范围或对具体文件调用 remote_file_diff`,
          )
        }
        const loadedLimit = Math.min(offset + limit, MAX_DIFF_ENTRIES)
        const view = await app.diff({
          workspaceId: target.workspaceId,
          limit: loadedLimit,
          refresh: args.refresh === true,
          signal: exec.signal,
        })
        const loadedEntries = Array.isArray(view.entries) ? view.entries : []
        const entries = loadedEntries.slice(offset, offset + limit)
        const total = Number(view.total) || loadedEntries.length
        const loadedThrough = offset + entries.length
        const remaining = Math.max(0, total - loadedThrough)
        const canPage = remaining > 0 && loadedThrough < MAX_DIFF_ENTRIES
        const nextOffset = canPage ? loadedThrough : null
        let summary
        if (view.hasMismatch) {
          const push = view.plans?.push?.summary || {}
          const pull = view.plans?.pull?.summary || {}
          const blocked = Math.max(Number(push.blockedDeletes) || 0, Number(pull.blockedDeletes) || 0)
          const defaultNote =
            view.deleteExtrasAssumed === false ? '（不传 deleteExtras 时按工作区默认：不删除目标端多余文件）' : ''
          // The reason breakdown only covers entries loaded in this call, while
          // `total` counts everything, so say so instead of implying full stats.
          const reasonScope = loadedThrough < total ? `（原因统计基于已加载的前 ${loadedThrough} 条）` : ''
          summary =
            `共 ${total} 处差异：${describeReasons(loadedEntries)}${reasonScope}。` +
            `推送到远程将新增 ${push.create || 0}、覆盖 ${push.overwrite || 0}、删除 ${push.delete || 0}${defaultNote}；` +
            `拉取到本地将新增 ${pull.create || 0}、覆盖 ${pull.overwrite || 0}、删除 ${pull.delete || 0}。` +
            (blocked > 0 ? ` 因扫描不完整，已阻止删除 ${blocked} 项，请修复权限/排除后重新对比。` : '') +
            (remaining > 0 && !canPage ? `还有 ${remaining} 条超出单次可加载上限（${MAX_DIFF_ENTRIES}），请缩小范围。` : '')
        } else {
          summary = '本地工作区与远程目录一致，没有差异。'
        }
        if (view.hasMismatch && entries.length > 0 && (offset > 0 || nextOffset !== null)) {
          summary += `本次返回第 ${offset}–${offset + entries.length} 条${nextOffset !== null ? `，可用 offset=${nextOffset} 继续` : '（已到末尾）'}。`
        } else if (view.hasMismatch && entries.length === 0) {
          summary += `offset=${offset} 已超过差异总数（共 ${total} 条），可用较小的 offset 重新加载。`
        }
        return {
          ok: true,
          summary,
          workspaceId: view.workspaceId,
          workspacePath: view.workspacePath,
          remoteDir: view.remoteDir,
          at: view.at,
          stats: view.stats,
          total,
          offset,
          limit,
          returned: entries.length,
          nextOffset,
          truncated: remaining,
          entries,
          warnings: view.warnings || [],
          perf: view.perf || null,
          hasMismatch: Boolean(view.hasMismatch),
          plans: publicPlans(view.plans),
          ...(view.deleteExtrasAssumed === undefined ? {} : { deleteExtrasAssumed: view.deleteExtrasAssumed === true }),
          ...(readBlockedDeletes(view) > 0 ? { blockedDeletes: readBlockedDeletes(view) } : {}),
        }
      },
    },
    {
      name: 'remote_sync',
      description:
        '同步本地工作区与远程目录。direction=push 表示本地→远程，pull 表示远程→本地。dryRun 默认 true，仅计算计划并说明后果（新增/覆盖/删除/备份），不修改文件；只有用户明确确认后才使用 dryRun:false 真正执行。deleteExtras 控制是否删除目标端多余的文件（不传时由工作区配置 manualDeleteExtras 决定，默认不删除）。waitMs 是本次工具调用的最长等待（默认 120000，范围 5000–540000）；超时只代表工具不再等待，同步仍在后台执行，会返回 pending:true 与 operationId，此时用 remote_sync_status 查询进度或取消，不要直接重试。',
      parameters: {
        type: 'object',
        properties: {
          direction: { type: 'string', enum: ['push', 'pull'], description: 'push=本地到远程，pull=远程到本地' },
          dryRun: { type: 'boolean', description: '默认 true；为 false 才会真正修改文件。' },
          deleteExtras: {
            type: 'boolean',
            description: '是否删除目标端多余的文件；不传时由工作区配置 manualDeleteExtras 决定（默认 false）。',
          },
          paths: {
            type: 'array',
            items: { type: 'string' },
            description: '可选：只同步这些相对路径（通常来自 remote_diff 的差异项）；省略时同步全部差异。',
          },
          waitMs: {
            type: 'number',
            description: '最长等待毫秒数（默认 120000，范围 5000–540000）；超时返回 pending 与 operationId，同步仍在后台执行。',
          },
          workspaceId,
        },
        required: ['direction'],
        additionalProperties: false,
      },
      output: output(),
      timeoutMs: 600000,
      isConcurrencySafe: () => false,
      async execute(args, exec) {
        ensureObject(args)
        const target = await app.resolveToolTarget(args, exec)
        const direction = requireString(args, 'direction')
        if (direction !== 'push' && direction !== 'pull') throw new AppError('INVALID_ARGUMENT', 'direction 必须是 push 或 pull')
        const dryRun = args.dryRun !== false
        const paths = Array.isArray(args.paths) ? args.paths.filter((value) => typeof value === 'string') : undefined
        const waitMs = clampInteger(optionalInteger(args, 'waitMs'), DEFAULT_SYNC_WAIT_MS, MIN_SYNC_WAIT_MS, MAX_SYNC_WAIT_MS)
        const input = { workspaceId: target.workspaceId, direction, dryRun, paths, signal: exec.signal }
        // `deleteExtras` left undefined means "let the workspace config decide".
        if (typeof args.deleteExtras === 'boolean') input.deleteExtras = args.deleteExtras

        let started
        if (typeof app.startSyncJob === 'function') {
          started = await app.startSyncJob(input)
        } else {
          // Older Host: no operation registry, fall back to the blocking sync.
          started = { id: undefined, promise: app.sync(input) }
        }
        const operationId = started?.id
        const promise = started?.promise
        if (!promise || typeof promise.then !== 'function') {
          throw new AppError('REMOTE_ERROR', '同步任务启动失败：Host 未返回可等待的同步任务')
        }
        let timer = null
        const timeout = new Promise((resolve) => {
          timer = setTimeout(() => resolve(TIMED_OUT), waitMs)
        })
        let outcome
        try {
          outcome = await Promise.race([promise.then((value) => ({ value }), (error) => ({ error })), timeout])
        } finally {
          if (timer) clearTimeout(timer)
        }
        if (outcome === TIMED_OUT) {
          const seconds = Math.round(waitMs / 1000)
          return {
            ok: true,
            pending: true,
            operationId: operationId || null,
            workspaceId: target.workspaceId,
            direction,
            dryRun,
            waitedMs: waitMs,
            summary: `同步仍在后台执行（已等待 ${seconds} 秒仍未完成${operationId ? `，操作 id: ${operationId}` : ''}）。`,
            hint: '用 remote_sync_status 查询进度或取消；不要直接重试。',
          }
        }
        if (outcome.error) throw outcome.error
        const result = outcome.value && typeof outcome.value === 'object' ? outcome.value : {}
        const description = result.description?.zh?.lines || []
        const outcomeInfo = readSyncOutcome(result)
        const failedCount = outcomeInfo.failed.length
        const warningsCount = outcomeInfo.warnings.length
        const blockedDeletes = outcomeInfo.blockedDeletes
        const backup = outcomeInfo.backedUp > 0 && outcomeInfo.backupDir ? `；已备份 ${outcomeInfo.backedUp} 个文件到 ${outcomeInfo.backupDir}` : ''
        // `ok` mirrors the real outcome: an aborted or partially failed sync is
        // NOT a success, otherwise the model reports "同步成功" to the user.
        const ok = !result.aborted && failedCount === 0
        let summary
        let hint
        if (result.aborted) {
          summary = `同步被取消（部分完成）：成功 ${outcomeInfo.applied} 项${failedCount ? `，失败 ${failedCount} 项` : ''}${warningsCount ? `，警告 ${warningsCount} 条` : ''}${backup}。`
          hint = '先调用 remote_diff 核对当前状态，再决定是否重新同步；不要直接重试。'
        } else if (dryRun) {
          summary = `同步预览（未修改文件）：${description.join(' ')}`
          if (blockedDeletes > 0) summary += ` 因扫描不完整（权限/读取失败），本次已阻止删除 ${blockedDeletes} 项。`
        } else if (failedCount > 0) {
          summary =
            `同步未完全成功：成功 ${outcomeInfo.applied} 项，失败 ${failedCount} 项（${describeFailedItems(outcomeInfo.failed)}）` +
            `${warningsCount ? `，警告 ${warningsCount} 条` : ''}${backup}。`
          hint = '先按失败项的错误处理（权限/磁盘/网络），再用 remote_sync 只同步失败路径（paths）；不要直接重复整批同步。'
        } else if (result.result || result.partial) {
          summary =
            `同步完成：成功 ${outcomeInfo.applied} 项` +
            `${warningsCount ? `，警告 ${warningsCount} 条` : ''}${backup}。`
          if (blockedDeletes > 0) summary += ` 因扫描不完整，本次已阻止删除 ${blockedDeletes} 项，请修复权限/排除后重新对比。`
        } else {
          summary = '没有需要同步的内容。'
          if (blockedDeletes > 0) summary += `（因扫描不完整，已阻止删除 ${blockedDeletes} 项，请重新对比）`
        }
        const output = {
          operationId: result.operationId || operationId || null,
          aborted: Boolean(result.aborted),
          ...(result.partial ? { partial: result.partial } : {}),
          ...result,
          ok,
          summary,
        }
        if (hint) output.hint = hint
        return output
      },
    },
    {
      name: 'remote_sync_status',
      description:
        '查询或取消当前工作区的同步/对比操作。不传 cancel 时返回最近操作的状态（operation：kind/phase/processed/total/等待锁等）与最近结果；cancel:true 立即取消正在运行的操作（在途传输会中断；自动同步批次取消后剩余变更留在队列里，等下次文件变化再继续）。长同步超时（remote_sync 返回 pending）后用它查询进度，不要直接重试。只读（cancel:true 除外）。',
      parameters: {
        type: 'object',
        properties: {
          workspaceId,
          operationId: { type: 'string', description: '可选：指定操作 id（remote_sync 返回的 operationId）；省略时查询该工作区最近的操作。' },
          cancel: { type: 'boolean', description: '为 true 时请求取消正在运行的同步/对比操作，默认 false。' },
        },
        additionalProperties: false,
      },
      output: output(),
      timeoutMs: 60000,
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        ensureObject(args)
        const operationId = typeof args.operationId === 'string' && args.operationId ? args.operationId : undefined
        const cancel = args.cancel === true
        let target = null
        if ((typeof args.workspaceId === 'string' && args.workspaceId) || exec?.agent) {
          target = await app.resolveToolTarget(args, exec)
        }
        if (cancel) {
          if (!target) throw new AppError('INVALID_ARGUMENT', '取消操作需要 workspaceId 或当前会话工作区')
          if (typeof app.cancelOperation !== 'function') {
            throw new AppError('NOT_CONFIGURED', '当前 Host 版本不支持取消操作，请更新插件并重启 Host 后重试')
          }
          const cancelled = await app.cancelOperation(target.workspaceId, operationId)
          const cancelledId = cancelled?.operationId || operationId || null
          const didCancel = Boolean(cancelled?.cancelled)
          const isAutoSync = cancelled?.kind === 'auto-sync'
          return {
            ok: true,
            cancelled: didCancel,
            operationId: cancelledId,
            kind: cancelled?.kind || null,
            workspaceId: target.workspaceId,
            summary: didCancel
              ? isAutoSync
                ? `已取消自动同步批次${cancelledId ? ` ${cancelledId}` : ''}：在途传输立即中止，未完成的变更保留在队列中，等下一次文件变化或重新开启自动同步后继续。`
                : `已取消操作${cancelledId ? ` ${cancelledId}` : ''}：在途传输会立即中断。`
              : '当前没有可取消的同步/对比操作。',
            ...(didCancel ? { hint: '稍后再调用 remote_sync_status 确认已停止，然后用 remote_diff 核对当前状态。' } : {}),
          }
        }
        if (!target && !operationId) {
          throw new AppError('WORKSPACE_NOT_FOUND', '无法确定工作区：请传入 workspaceId 或 operationId')
        }
        if (typeof app.operationStatus !== 'function') {
          throw new AppError('NOT_CONFIGURED', '当前 Host 版本不支持操作查询，请更新插件并重启 Host 后重试')
        }
        const query = {}
        if (target) query.workspaceId = target.workspaceId
        if (operationId) query.operationId = operationId
        const info = await app.operationStatus(query)
        if (!info) {
          return {
            ok: true,
            operation: null,
            operationId: operationId || null,
            workspaceId: target?.workspaceId || args.workspaceId || '',
            summary: operationId
              ? `没有找到操作 ${operationId}；它可能已结束且记录已过期，可用 remote_status 查看最近同步结果。`
              : '当前没有正在进行的同步/对比操作；可用 remote_status 查看最近同步结果。',
          }
        }
        const operation = info.operation && typeof info.operation === 'object' ? info.operation : null
        // Host exposes `finished` so a settled operation is not reported as running.
        const finished = Boolean(info.finished) || !operation
        const running = Boolean(operation) && !finished
        const ageMs = Number(info.ageMs) || 0
        const age = ageMs > 0 ? `${Math.max(1, Math.round(ageMs / 1000))} 秒` : '不到 1 秒'
        const outcome = info.result !== undefined && info.result !== null ? describeSyncOutcome(info.result) : null
        const errorBrief = info.error?.message ? `错误：${trimText(info.error.message)}` : ''
        let summary
        if (!operation) {
          summary =
            `没有进行中的操作` +
            `${outcome ? `，最近一次结果：${outcome.state}（${outcome.detail}）` : ''}` +
            `${errorBrief ? `，${errorBrief}` : ''}。`
        } else if (running) {
          summary = `操作进行中：${describeOperationItem(operation)}（已进行 ${age}）`
        } else {
          const state = info.error ? '失败' : outcome?.state || '完成'
          const detail = outcome?.detail ? `，${outcome.detail}` : ''
          summary = `操作已结束（${state}）：${operationKindLabel(operation.kind)}，开始于 ${age}前${detail}${errorBrief ? `，${errorBrief}` : ''}。`
        }
        return {
          ok: true,
          summary,
          ...(target ? { workspaceId: target.workspaceId } : {}),
          operation,
          finished,
          ...(info.error ? { error: info.error } : {}),
          ...(info.result !== undefined && info.result !== null ? { result: info.result } : {}),
          ageMs,
          ...(running ? { hint: '可再次调用 remote_sync_status 查询进度；cancel:true 可取消。' } : {}),
        }
      },
    },
    {
      name: 'remote_list',
      description:
        '列出远程服务器上某个目录的内容。path 是相对于已配置远程目录的相对路径，省略或传空字符串表示远程目录根。结果按“目录在前、文件在后”分页：limit 默认 200（最大 2000），offset 用于继续加载；返回 totalDirs/totalFiles/nextOffset。只读。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '相对远程目录的路径，例如 src 或 docs/api。' },
          offset: { type: 'number', description: '从第几项开始返回（目录在前、文件在后），默认 0。' },
          limit: { type: 'number', description: '本次最多返回多少项（默认 200，最大 2000）。' },
          workspaceId,
        },
        additionalProperties: false,
      },
      output: output(),
      timeoutMs: 60000,
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        ensureObject(args)
        const target = await app.resolveToolTarget(args, exec)
        const path = typeof args.path === 'string' ? args.path : ''
        const limit = clampInteger(optionalInteger(args, 'limit'), DEFAULT_LIST_LIMIT, 1, MAX_LIST_LIMIT)
        const offset = Math.max(0, optionalInteger(args, 'offset') ?? 0)
        // Host v1.1 paginates server-side: `dirs`/`files` are already the
        // requested window; do not slice again.
        const listing = await app.listRemote(target.workspaceId, path, { offset, limit, signal: exec.signal })
        const dirs = Array.isArray(listing.dirs) ? listing.dirs : []
        const files = Array.isArray(listing.files) ? listing.files : []
        const returned = dirs.length + files.length
        const pageOffset = Number.isFinite(Number(listing.offset)) ? Number(listing.offset) : offset
        const totalDirs = Number.isFinite(Number(listing.totalDirs)) ? Number(listing.totalDirs) : dirs.length
        const totalFiles = Number.isFinite(Number(listing.totalFiles)) ? Number(listing.totalFiles) : files.length
        const totalItems = Number.isFinite(Number(listing.totalItems)) ? Number(listing.totalItems) : totalDirs + totalFiles
        // Older Hosts (2-arg listRemote) return no pagination metadata: derive it.
        const nextOffset =
          listing.nextOffset !== undefined
            ? listing.nextOffset
            : pageOffset + returned < totalItems
              ? pageOffset + returned
              : null
        const truncated = listing.truncated !== undefined ? Boolean(listing.truncated) : nextOffset !== null
        let summary = `远程目录 ${listing.path}：共 ${totalDirs} 个子目录、${totalFiles} 个文件。`
        if (pageOffset > 0 || nextOffset !== null) {
          summary += `本次返回第 ${pageOffset}–${pageOffset + returned} 项${nextOffset !== null ? `，可用 offset=${nextOffset} 继续` : '（已到末尾）'}。`
        }
        return {
          ok: true,
          summary,
          remoteDir: listing.remoteDir,
          path: listing.path,
          relativePath: listing.relativePath,
          parent: listing.parent,
          dirs,
          files,
          offset: pageOffset,
          limit: Number.isFinite(Number(listing.limit)) ? Number(listing.limit) : limit,
          totalDirs,
          totalFiles,
          total: totalItems,
          returned,
          nextOffset,
          truncated,
        }
      },
    },
    {
      name: 'remote_read',
      description:
        '读取远程服务器上的文本文件片段。默认最多读取 64 KiB；用 offset 从指定字节继续，返回 totalSize/nextOffset/truncated。只读。二进制文件会返回错误。需要看整份小文件时可直接读取（超过上限会分页）。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '相对已配置远程目录的文件路径。' },
          offset: { type: 'number', description: '从第几个字节开始读取（默认 0）。' },
          maxBytes: {
            type: 'number',
            description: '本次最多读取的字节数（默认 65536，单次上限 16 MiB）。',
          },
          workspaceId,
        },
        required: ['path'],
        additionalProperties: false,
      },
      output: output(),
      timeoutMs: 120000,
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        ensureObject(args)
        const target = await app.resolveToolTarget(args, exec)
        const path = requireString(args, 'path')
        const offset = Math.max(0, optionalInteger(args, 'offset') ?? 0)
        const requested = clampInteger(optionalInteger(args, 'maxBytes'), DEFAULT_READ_BYTES, 1, MAX_READ_BYTES)
        // Host v1.1 readRemote(…, maxBytes, { offset, signal }) returns exactly the
        // [offset, offset+maxBytes) window plus totalSize/nextOffset metadata.
        const result = await app.readRemote(target.workspaceId, path, requested, { offset, signal: exec.signal })
        const content = typeof result.content === 'string' ? result.content : ''
        const totalSize = Number.isFinite(Number(result.totalSize ?? result.size))
          ? Number(result.totalSize ?? result.size)
          : Buffer.byteLength(content)
        const returnedBytes = Number.isFinite(Number(result.returnedBytes))
          ? Number(result.returnedBytes)
          : Buffer.byteLength(content)
        const truncated = result.truncated === undefined ? totalSize > offset + returnedBytes : Boolean(result.truncated)
        const nextOffset = result.nextOffset !== undefined ? result.nextOffset : truncated ? offset + returnedBytes : null
        let summary
        if (offset > 0 && offset >= totalSize) {
          summary = `offset=${offset} 已超过文件末尾（${path} 共 ${totalSize} bytes）。`
        } else if (truncated) {
          summary = `已读取远程文件 ${path} 第 ${offset}–${offset + returnedBytes} 字节（共 ${totalSize} bytes），已截断；可用 offset=${nextOffset} 继续读取。`
        } else if (offset > 0) {
          summary = `已读取远程文件 ${path} 第 ${offset} 字节到末尾（共 ${totalSize} bytes）。`
        } else {
          summary = `已读取远程文件 ${path}（${totalSize} bytes）。`
        }
        return {
          ok: true,
          summary,
          path: result.path || path,
          absolutePath: result.absolutePath,
          remoteDir: result.remoteDir,
          size: totalSize,
          totalSize,
          offset,
          returnedBytes,
          truncated,
          nextOffset,
          content,
        }
      },
    },
    {
      name: 'remote_write',
      description:
        '把文本内容写入远程服务器文件（会创建缺失的父目录）。默认先备份已有文件到远程 .dsh-remote-sync-backup。会修改远程服务器。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '相对已配置远程目录的文件路径。' },
          content: { type: 'string', description: '要写入的文本内容（UTF-8，最多 8 MiB）。' },
          backup: { type: 'boolean', description: '覆盖已有文件前是否备份，默认 true。' },
          workspaceId,
        },
        required: ['path', 'content'],
        additionalProperties: false,
      },
      output: output(),
      timeoutMs: 120000,
      isConcurrencySafe: () => false,
      async execute(args, exec) {
        ensureObject(args)
        const target = await app.resolveToolTarget(args, exec)
        const path = requireString(args, 'path')
        const content = requireString(args, 'content')
        const result = await app.writeRemote(target.workspaceId, path, content, { backup: args.backup !== false })
        return {
          ok: true,
          summary: `已写入远程文件 ${result.path}（${result.bytes} bytes，${result.created ? '新建' : '覆盖'}${result.backupPath ? '，已备份' : ''}）。`,
          ...result,
        }
      },
    },
    {
      name: 'remote_exec',
      description:
        '在远程服务器上执行 shell 命令，工作目录为已配置的远程目录，返回 stdout/stderr/退出码。输出超过 maxOutputBytes（默认 64 KiB，最大 1 MiB）时只保留首 60% + 尾 40% 并标 truncated:true。会修改远程服务器，请谨慎使用：仅当用户明确要求操作服务器时使用，重启/删除/覆盖类命令必须先说明后果并取得确认。可在工作区设置中禁用。',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: '要在远程服务器上执行的 shell 命令。' },
          timeoutMs: { type: 'number', description: '命令超时毫秒数（默认 120000，最大 600000）。' },
          maxOutputBytes: {
            type: 'number',
            description: 'stdout/stderr 各自最多返回的字节数（默认 65536，最大 1048576）。',
          },
          workspaceId,
        },
        required: ['command'],
        additionalProperties: false,
      },
      output: output(),
      timeoutMs: 600000,
      isConcurrencySafe: () => false,
      async execute(args, exec) {
        ensureObject(args)
        const target = await app.resolveToolTarget(args, exec)
        const command = requireString(args, 'command')
        const maxOutputBytes = clampInteger(
          optionalInteger(args, 'maxOutputBytes'),
          DEFAULT_EXEC_OUTPUT_BYTES,
          1024,
          MAX_EXEC_OUTPUT_BYTES,
        )
        const result = await app.execRemote(target.workspaceId, command, {
          timeoutMs: clampInteger(optionalInteger(args, 'timeoutMs'), 120000, 1000, 600000),
          signal: exec.signal,
        })
        const stdout = truncateOutput(result.stdout, maxOutputBytes)
        const stderr = truncateOutput(result.stderr, maxOutputBytes)
        const truncated = stdout.truncated || stderr.truncated
        const parts = [`远程命令退出码 ${result.code}`]
        if (stdout.originalBytes > 0) parts.push(`stdout ${stdout.originalBytes} bytes`)
        if (stderr.originalBytes > 0) parts.push(`stderr ${stderr.originalBytes} bytes`)
        if (truncated) parts.push('输出已截断（仅保留首尾）')
        return {
          ok: true,
          summary: `${parts.join('，')}。`,
          code: result.code,
          stdout: stdout.text,
          stderr: stderr.text,
          stdoutBytes: stdout.originalBytes,
          stderrBytes: stderr.originalBytes,
          stdoutTruncated: stdout.truncated,
          stderrTruncated: stderr.truncated,
          truncated,
          maxOutputBytes,
        }
      },
    },
    {
      name: 'remote_file_diff',
      description:
        '逐行对比某个文件在本地与远程的差异（本地为旧侧，远程为新侧；"-" 仅本地有，"+" 仅远程有）。默认只返回改动块（hunks，±3 行上下文，最多 maxHunkLines 行）和统计，不返回整份文件文本；需要完整文本时传 includeText:true，或用 remote_read 分段读取。只读。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '相对已配置远程目录的文件路径。' },
          includeText: { type: 'boolean', description: '为 true 时额外返回 localText/remoteText 全文（默认 false）。' },
          maxHunkLines: {
            type: 'number',
            description: '改动块最多返回的行数（默认 200；超出时标 truncated:true）。',
          },
          workspaceId,
        },
        required: ['path'],
        additionalProperties: false,
      },
      output: output(),
      timeoutMs: 120000,
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        ensureObject(args)
        const target = await app.resolveToolTarget(args, exec)
        const path = requireString(args, 'path')
        const includeText = args.includeText === true
        const maxHunkLines = clampInteger(optionalInteger(args, 'maxHunkLines'), DEFAULT_HUNK_LINES, 1, MAX_HUNK_LINES)
        const result = await app.fileDiff({ workspaceId: target.workspaceId, path, signal: exec.signal })
        const diff = result.diff || null
        const stats = diff?.stats || null
        const built = diff ? buildHunks(diff.lines, maxHunkLines) : { hunks: [], truncated: false, changedLines: 0, totalHunks: 0 }
        const hunksTruncated = built.truncated || Boolean(diff?.truncated)
        let summary
        if (diff) {
          const parts = [
            `本地独有 ${stats.removed || 0} 行`,
            `远程独有 ${stats.added || 0} 行`,
            `相同 ${stats.same || 0} 行`,
            `${built.changedLines} 行改动分成 ${built.totalHunks} 个改动块`,
          ]
          summary = `文件 ${path}：${parts.join('，')}${hunksTruncated ? '（改动块已截断，可用 maxHunkLines 调大或 includeText:true 查看全文）' : ''}。`
        } else {
          summary = `文件 ${path}：${result.message || (result.binary ? '二进制文件无法逐行对比' : '无文本差异')}`
        }
        const output = {
          ok: true,
          summary,
          workspaceId: result.workspaceId,
          path: result.path || path,
          remoteDir: result.remoteDir,
          local: result.local,
          remote: result.remote,
          directory: Boolean(result.directory),
          binary: Boolean(result.binary),
          tooLarge: Boolean(result.tooLarge),
          ...(result.message ? { message: result.message } : {}),
          stats,
          hunks: built.hunks,
          hunksTruncated,
          changedLines: built.changedLines,
          totalHunks: built.totalHunks,
          maxHunkLines,
          includeText,
        }
        if (includeText) {
          output.localText = typeof result.localText === 'string' ? result.localText : null
          output.remoteText = typeof result.remoteText === 'string' ? result.remoteText : null
        }
        return output
      },
    },
    {
      name: 'remote_resolve_file',
      description:
        '只针对一个文件解决差异：direction=push 接受本地版本（写到远程），pull 接受远程版本（写到本地）；会先备份目标端已有文件（若开启备份），不会改动其他文件。只有用户明确要求时才执行。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '相对已配置远程目录的文件路径。' },
          direction: { type: 'string', enum: ['push', 'pull'], description: 'push=接受本地版本，pull=接受远程版本' },
          workspaceId,
        },
        required: ['path', 'direction'],
        additionalProperties: false,
      },
      output: output(),
      timeoutMs: 120000,
      isConcurrencySafe: () => false,
      async execute(args, exec) {
        ensureObject(args)
        const target = await app.resolveToolTarget(args, exec)
        const path = requireString(args, 'path')
        const direction = requireString(args, 'direction')
        if (direction !== 'push' && direction !== 'pull') throw new AppError('INVALID_ARGUMENT', 'direction 必须是 push 或 pull')
        const result = await app.resolveFile({ workspaceId: target.workspaceId, path, direction, signal: exec.signal })
        return {
          ok: true,
          summary: `已单独接受${direction === 'push' ? '本地' : '远程'}版本：${result.path}（${result.action}${result.backupPath ? `，已备份到 ${result.backupPath}` : ''}）。其他差异保持不变。`,
          ...result,
        }
      },
    },
    {
      name: 'remote_exclude',
      description: '把某个文件或目录（含子项）加入当前工作区的同步排除规则，之后的对比和同步都会忽略它。不会删除任何本地或远程文件。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '相对已配置远程目录的文件或目录路径。' },
          kind: { type: 'string', enum: ['file', 'dir'], description: 'file=单个文件，dir=目录及其子项' },
          workspaceId,
        },
        required: ['path'],
        additionalProperties: false,
      },
      output: output(),
      timeoutMs: 60000,
      isConcurrencySafe: () => false,
      async execute(args, exec) {
        ensureObject(args)
        const target = await app.resolveToolTarget(args, exec)
        const path = requireString(args, 'path')
        const kind = args.kind === 'dir' ? 'dir' : 'file'
        const result = await app.excludePath({ workspaceId: target.workspaceId, path, kind })
        return {
          ok: true,
          summary: `已排除${kind === 'dir' ? '目录' : '文件'} ${path}，后续同步将忽略它。当前排除规则：${(result.excludes || []).join(', ')}`,
          ...result,
        }
      },
    },
    {
      name: 'remote_test_connection',
      description: '测试当前工作区已保存的远程服务器配置：SSH 认证、SFTP 会话、远程目录是否存在和可写、主机密钥指纹、往返延迟。不修改远程文件（只在目录可写时写入并删除一个探针文件）。',
      parameters: { type: 'object', properties: { workspaceId }, additionalProperties: false },
      output: output(),
      timeoutMs: 60000,
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        ensureObject(args)
        const target = await app.resolveToolTarget(args, exec)
        const info = await app.test({ workspaceId: target.workspaceId, signal: exec.signal })
        return {
          ok: true,
          summary: `连接成功：${info.username}@${info.host}:${info.port}，延迟 ${info.latencyMs}ms，远程目录${info.remoteDirExists ? '存在' : '不存在'}${info.canWrite ? '且可写' : ''}，指纹 ${info.fingerprint || '未知'}。`,
          ...info,
        }
      },
    },
  ]
  return definitions.map(withErrorFormatting)
}

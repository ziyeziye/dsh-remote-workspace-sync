/**
 * Agent tools exposed by the Remote Workspace Sync plugin.
 *
 * These are raw ToolDefinition objects (no imports from Harness packages):
 * `parameters` is the enforced JSON-Schema subset, `output.schema` validates
 * the returned canonical value, and `render` turns it into model-visible text.
 */
import { AppError } from './app.js'

const workspaceId = {
  type: 'string',
  description: '工作区 id；省略时使用当前会话所属的工作区。',
}

function output(label) {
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

function describeStats(stats) {
  if (!stats) return ''
  return `仅本地 ${stats.localOnly || 0}，仅远程 ${stats.remoteOnly || 0}，内容不同 ${stats.different || 0}，类型冲突 ${stats.typeMismatch || 0}`
}

export function createToolDefinitions(app) {
  return [
    {
      name: 'remote_status',
      description:
        '查看当前工作区的远程服务器配置、连接状态、自动同步开关、最近一次本地/远程差异摘要和最近的同步活动。只读，不修改任何文件。远程同步插件配置在「设置 → 远程同步」。',
      parameters: { type: 'object', properties: { workspaceId }, additionalProperties: false },
      output: output(),
      timeoutMs: 60000,
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        ensureObject(args)
        const target = await app.resolveToolTarget(args, exec)
        const status = await app.status({ workspaceId: target.workspaceId })
        const parts = []
        parts.push(status.configured ? `已配置远程 ${status.connection.username}@${status.connection.host}:${status.connection.port}${status.connection.remoteDir}` : '尚未配置远程服务器')
        if (status.connection.connected) parts.push('SSH 连接已建立')
        if (status.autoSync) parts.push(`自动同步已开启${status.autoSyncDeletes ? '（含删除）' : '（仅新增/修改）'}`)
        if (status.lastDiff) {
          parts.push(`最近对比: ${status.lastDiff.total} 处差异（${describeStats(status.lastDiff.stats)}）`)
        } else {
          parts.push('尚未进行本地/远程对比')
        }
        return {
          ok: true,
          summary: `${status.workspaceTitle || status.workspaceId}: ${parts.join('；')}。`,
          workspaceId: status.workspaceId,
          workspacePath: status.workspacePath,
          configured: status.configured,
          autoSync: status.autoSync,
          connection: status.connection,
          lastDiff: status.lastDiff,
          lastAutoSync: status.lastAutoSync,
          lastNotice: status.lastNotice,
          activity: status.activity,
        }
      },
    },
    {
      name: 'remote_diff',
      description:
        '对比本地工作区与远程服务器目录，返回差异明细（仅本地/仅远程/内容不同/类型冲突）以及“推送到远程”“拉取到本地”两种同步计划的数量、字节数和后果说明。只读，不修改任何文件。',
      parameters: {
        type: 'object',
        properties: {
          workspaceId,
          limit: { type: 'number', description: '最多返回多少条差异明细（默认 300）。' },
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
        const view = await app.diff({
          workspaceId: target.workspaceId,
          limit: optionalNumber(args, 'limit') || 300,
          refresh: args.refresh === true,
          signal: exec.signal,
        })
        const summary = view.hasMismatch
          ? `共 ${view.total} 处差异：${describeStats(view.stats)}。推送到远程将新增 ${view.plans.push.summary.create}、覆盖 ${view.plans.push.summary.overwrite}、删除 ${view.plans.push.summary.delete}；拉取到本地将新增 ${view.plans.pull.summary.create}、覆盖 ${view.plans.pull.summary.overwrite}、删除 ${view.plans.pull.summary.delete}。`
          : '本地工作区与远程目录一致，没有差异。'
        return { ok: true, summary, ...view }
      },
    },
    {
      name: 'remote_sync',
      description:
        '同步本地工作区与远程目录。direction=push 表示本地→远程，pull 表示远程→本地。dryRun 默认 true，仅计算计划并说明后果（新增/覆盖/删除/备份），不修改文件；只有用户明确确认后才使用 dryRun:false 真正执行。deleteExtras 控制是否删除目标端多余的文件（默认 true）。',
      parameters: {
        type: 'object',
        properties: {
          direction: { type: 'string', enum: ['push', 'pull'], description: 'push=本地到远程，pull=远程到本地' },
          dryRun: { type: 'boolean', description: '默认 true；为 false 才会真正修改文件。' },
          deleteExtras: { type: 'boolean', description: '是否删除目标端多余的文件，默认 true。' },
          paths: {
            type: 'array',
            items: { type: 'string' },
            description: '可选：只同步这些相对路径（通常来自 remote_diff 的差异项）；省略时同步全部差异。',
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
        const deleteExtras = args.deleteExtras !== false
        const paths = Array.isArray(args.paths) ? args.paths.filter((value) => typeof value === 'string') : undefined
        const result = await app.sync({
          workspaceId: target.workspaceId,
          direction,
          dryRun,
          deleteExtras,
          paths,
          signal: exec.signal,
        })
        const description = result.description?.zh?.lines || []
        let summary
        if (dryRun) {
          summary = `同步预览（未修改文件）：${description.join(' ')}`
        } else if (result.result) {
          const failed = result.result.failed?.length || 0
          const backup = result.result.backedUp > 0 && result.result.backupDir ? `；已备份 ${result.result.backedUp} 个文件到 ${result.result.backupDir}` : ''
          summary = `同步完成：成功 ${result.result.applied} 项${failed ? `，失败 ${failed} 项（${result.result.failed.map((item) => `${item.path}: ${item.error}`).slice(0, 5).join('; ')}）` : ''}${backup}。`
        } else {
          summary = '没有需要同步的内容。'
        }
        return { ok: true, summary, ...result }
      },
    },
    {
      name: 'remote_list',
      description: '列出远程服务器上某个目录的内容。path 是相对于已配置远程目录的相对路径，省略或传空字符串表示远程目录根。只读。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '相对远程目录的路径，例如 src 或 docs/api。' },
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
        const listing = await app.listRemote(target.workspaceId, path)
        return {
          ok: true,
          summary: `远程目录 ${listing.path}：${listing.dirs.length} 个子目录，${listing.files.length} 个文件。`,
          ...listing,
        }
      },
    },
    {
      name: 'remote_read',
      description: '读取远程服务器上的文本文件（默认最多 2 MiB）。只读。二进制文件会返回错误。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '相对已配置远程目录的文件路径。' },
          maxBytes: { type: 'number', description: '最多读取的字节数（上限 16 MiB，默认 2 MiB）。' },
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
        const result = await app.readRemote(target.workspaceId, path, optionalNumber(args, 'maxBytes') || 2 * 1024 * 1024)
        return {
          ok: true,
          summary: `已读取远程文件 ${result.path}（${result.size} bytes${result.truncated ? '，已截断' : ''}）。`,
          ...result,
        }
      },
    },
    {
      name: 'remote_write',
      description: '把文本内容写入远程服务器文件（会创建缺失的父目录）。默认先备份已有文件到远程 .dsh-remote-sync-backup。会修改远程服务器。',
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
      description: '在远程服务器上执行 shell 命令，工作目录为已配置的远程目录，返回 stdout/stderr/退出码。会修改远程服务器，请谨慎使用。可在远程配置中禁用。',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: '要在远程服务器上执行的 shell 命令。' },
          timeoutMs: { type: 'number', description: '超时毫秒数（默认 120000，最大 600000）。' },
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
        const result = await app.execRemote(target.workspaceId, command, {
          timeoutMs: optionalNumber(args, 'timeoutMs') || 120000,
          signal: exec.signal,
        })
        return {
          ok: true,
          summary: `远程命令退出码 ${result.code}${result.stdout ? `，stdout ${result.stdout.length} 字符` : ''}${result.stderr ? `，stderr ${result.stderr.length} 字符` : ''}。`,
          ...result,
        }
      },
    },
    {
      name: 'remote_file_diff',
      description: '逐行对比某个文件在本地与远程的差异（本地为旧侧，远程为新侧；"-" 仅本地有，"+" 仅远程有）。只读。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '相对已配置远程目录的文件路径。' },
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
        const result = await app.fileDiff({ workspaceId: target.workspaceId, path, signal: exec.signal })
        const stats = result.diff?.stats
        const summary = result.diff
          ? `文件 ${result.path}：本地独有 ${stats.removed} 行，远程独有 ${stats.added} 行，相同 ${stats.same} 行${result.diff.truncated ? '（已截断）' : ''}。`
          : `文件 ${result.path}：${result.message || (result.binary ? '二进制文件无法逐行对比' : '无文本差异')}`
        return { ok: true, summary, ...result }
      },
    },
    {
      name: 'remote_resolve_file',
      description: '只针对一个文件解决差异：direction=push 接受本地版本（写到远程），pull 接受远程版本（写到本地）；会先备份目标端已有文件（若开启备份），不会改动其他文件。只有用户明确要求时才执行。',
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
}

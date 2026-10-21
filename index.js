/**
 * Remote Workspace Sync — Host plugin.
 *
 * Connects a local workspace to a remote server over SSH, compares the two
 * trees, syncs in either direction, optionally auto-pushes local changes, and
 * exposes the same operations to the agent as tools. The browser UI lives in
 * client.js.
 */
import { RemoteSyncApp } from './lib/app.js'
import { createToolDefinitions } from './lib/tools.js'
import { createRouteDefinitions } from './lib/routes.js'

export const inject = ['agents', 'credentials', 'systemPrompt', 'tools', 'workingDirectory', 'workspaceRegistry']

const PROMPT_TEXT = [
  '远程工作区同步（Remote Workspace Sync）已安装，用于把当前工作区连接到远程服务器并双向同步。',
  '- 用户可以在 Web UI 的「设置 → 远程同步」、侧边栏「远程同步」或对话输入框下方的同步状态条中配置服务器地址、账号、认证方式和远程目录，并测试连接、浏览远程文件夹。',
  '- 当工作区配置了远程服务器时：remote_status 查看状态，remote_diff 对比本地与远程（含两种同步方向的后果），remote_list / remote_read / remote_write / remote_exec 操作远程目录与命令，remote_test_connection 测试连接。',
  '- remote_sync 默认 dryRun=true 只返回计划；真正执行 push/pull 可能覆盖或删除目标端文件（默认先备份到 .dsh-remote-sync-backup）。必须先向用户说明差异与后果，并在用户明确确认后才使用 dryRun:false。',
  '- 如果会话启动时收到以 [远程工作区同步] 开头的提示，说明检测到本地与远程不一致：先在回复中说明差异和同步后果，再询问用户选择「同步到远程服务器」「同步到本地」「暂不处理」。',
].join('\n')

export function apply(ctx, config = {}) {
  const app = new RemoteSyncApp(ctx, config)
  const promptOrder = Number.isFinite(Number(config.promptOrder)) ? Number(config.promptOrder) : 2550

  ctx.effect(
    () =>
      ctx.systemPrompt.section({
        name: 'remote-workspace-sync:capability',
        order: promptOrder,
        text: PROMPT_TEXT,
        interpolate: false,
      }),
    'remote-sync: prompt section',
  )

  ctx.effect(() => {
    const disposers = createToolDefinitions(app).map((definition) => ctx.tools.register(definition))
    return () => {
      for (const dispose of disposers) dispose()
    }
  }, 'remote-sync: agent tools')

  ctx.effect(
    () =>
      ctx.on('agent/created', (payload) => {
        void app.onAgentCreated(payload)
      }),
    'remote-sync: session start check',
  )

  ctx.inject(['connection'], (webCtx) => {
    webCtx.effect(() => {
      const disposers = createRouteDefinitions(app).map((route) => webCtx.connection.fetch.register(route))
      return () => {
        for (const dispose of disposers) {
          try {
            void Promise.resolve(dispose()).catch(() => {})
          } catch {
            /* ignore */
          }
        }
      }
    }, 'remote-sync: http routes')
  })

  ctx.effect(() => {
    void app.start()
    return () => app.dispose()
  }, 'remote-sync: lifecycle')
}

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
  '远程工作区同步已安装：在 Web UI「设置 → 远程同步」或侧边栏配置服务器与远程目录。',
  '用 remote_diff 看差异；remote_sync 默认 dryRun:true，用户确认后才 dryRun:false。',
  '自动同步只推不拉。',
  '长同步用 remote_sync_status 查进度或取消，不要直接重试。',
  '[远程工作区同步] 是后台提示而非用户发言：别打断用户任务，相关时一句话提及。',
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

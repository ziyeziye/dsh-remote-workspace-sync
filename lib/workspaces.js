/** Workspace/session resolution helpers shared by routes and agent tools. */
import path from 'node:path'

export function listWorkspaceViews(registry) {
  return registry.list().map((workspace) => ({
    id: workspace.id,
    title: workspace.title || path.basename(workspace.path) || workspace.path,
    path: workspace.path,
    updatedAt: workspace.updatedAt || null,
    sessionCount: Array.isArray(workspace.sessionIds) ? workspace.sessionIds.length : 0,
  }))
}

export function findWorkspaceBySession(registry, sessionId) {
  if (!sessionId) return undefined
  return registry.list().find((workspace) => Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(sessionId))
}

/**
 * Resolve the workspace target from an explicit id, a session id, or a live
 * agent. Returns `{ workspaceId, workspacePath, workspace }` or throws an
 * error with code WORKSPACE_NOT_FOUND.
 */
export async function resolveWorkspaceTarget(ctx, input = {}) {
  const { workspaceRegistry, agents, workingDirectory } = ctx
  let workspace
  if (input.workspaceId) {
    workspace = workspaceRegistry.get(input.workspaceId)
    if (!workspace) {
      const error = new Error(`工作区不存在: ${input.workspaceId}`)
      error.code = 'WORKSPACE_NOT_FOUND'
      throw error
    }
    return { workspaceId: workspace.id, workspacePath: workspace.path, workspace }
  }
  if (input.agent) {
    const session = input.agent.session
    const cwd = workingDirectory.get(session)
    workspace = findWorkspaceBySession(workspaceRegistry, session.id)
    if (!workspace && cwd) workspace = await workspaceRegistry.resolveByPath(cwd).catch(() => undefined)
    if (!workspace) {
      const error = new Error(`当前会话的目录未关联任何工作区: ${cwd || '未知'}`)
      error.code = 'WORKSPACE_NOT_FOUND'
      throw error
    }
    return { workspaceId: workspace.id, workspacePath: workspace.path, workspace, cwd }
  }
  const sessionId = input.sessionId
  if (sessionId) {
    const agent = agents.get(sessionId)
    workspace = findWorkspaceBySession(workspaceRegistry, sessionId)
    if (!workspace && agent) {
      const cwd = workingDirectory.get(agent.session)
      if (cwd) workspace = await workspaceRegistry.resolveByPath(cwd).catch(() => undefined)
    }
    if (!workspace) {
      const error = new Error('该会话尚未关联工作区（可能仍在创建中）')
      error.code = 'WORKSPACE_NOT_FOUND'
      throw error
    }
    return {
      workspaceId: workspace.id,
      workspacePath: workspace.path,
      workspace,
      cwd: agent ? workingDirectory.get(agent.session) : undefined,
    }
  }
  const error = new Error('缺少 workspaceId 或 sessionId')
  error.code = 'WORKSPACE_NOT_FOUND'
  throw error
}

/** Workspace/session resolution helpers shared by routes and agent tools. */
import path from 'node:path'

/**
 * Read the main local directory of a workspace.
 *
 * DSH 0.4 (workspace storage v3) removed `Workspace.path`: the directory now
 * lives on the workspace's default environment. Older releases still expose
 * `workspace.path`, so the fallback keeps backward compatibility with 0.3.x.
 */
export function workspaceDirectory(registry, workspace) {
  if (!workspace) return undefined
  const environments = registry?.environments
  const environmentId = workspace.defaultEnvironmentId
  if (environmentId && environments && typeof environments.mainDirectory === 'function') {
    try {
      const directory = environments.mainDirectory(environmentId)
      if (typeof directory === 'string' && directory) return directory
    } catch {
      /* fall through to the legacy field */
    }
  }
  if (typeof workspace.path === 'string' && workspace.path) return workspace.path
  return undefined
}

export function listWorkspaceViews(registry) {
  return registry.list().map((workspace) => {
    const directory = workspaceDirectory(registry, workspace)
    return {
      id: workspace.id,
      title: workspace.title || (directory ? path.basename(directory) : '') || directory || workspace.id,
      path: directory,
      updatedAt: workspace.updatedAt || null,
      sessionCount: Array.isArray(workspace.sessionIds) ? workspace.sessionIds.length : 0,
    }
  })
}

/** Like workspaceDirectory, but fails with a clear error instead of undefined. */
function requireWorkspaceDirectory(registry, workspace) {
  const directory = workspaceDirectory(registry, workspace)
  if (!directory) {
    const error = new Error(`无法读取工作区主目录（工作区环境缺失）: ${workspace?.id || '未知'}`)
    error.code = 'WORKSPACE_NOT_FOUND'
    throw error
  }
  return directory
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
    return { workspaceId: workspace.id, workspacePath: requireWorkspaceDirectory(workspaceRegistry, workspace), workspace }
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
    return { workspaceId: workspace.id, workspacePath: requireWorkspaceDirectory(workspaceRegistry, workspace), workspace, cwd }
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
      workspacePath: requireWorkspaceDirectory(workspaceRegistry, workspace),
      workspace,
      cwd: agent ? workingDirectory.get(agent.session) : undefined,
    }
  }
  const error = new Error('缺少 workspaceId 或 sessionId')
  error.code = 'WORKSPACE_NOT_FOUND'
  throw error
}

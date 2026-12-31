/**
 * Authenticated browser HTTP routes for the Remote Workspace Sync plugin.
 *
 * Registered on `ctx.connection.fetch`, which supplies the Host/Origin fence
 * and the signed browser cookie. Every response is a JSON envelope:
 *   success: { ok: true, value: <payload> }
 *   failure: { ok: false, error: { code, message, details? } }
 *
 * NOTE: the exact-route registry is keyed by pathname only, so one path may
 * appear exactly once with a `methods` array; dispatch by request.method.
 */
import { AppError } from './app.js'

const PREFIX = '/api/remote-workspace-sync'

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

function handle(fn) {
  return async (request) => {
    try {
      const value = await fn(request)
      return json({ ok: true, value })
    } catch (error) {
      const code = error?.code || (error instanceof AppError ? 'APP_ERROR' : 'ERROR')
      const status = code === 'INVALID_ARGUMENT' ? 400 : 200
      return json(
        {
          ok: false,
          error: {
            code,
            message: error?.message || String(error),
            ...(error?.details !== undefined ? { details: error.details } : {}),
          },
        },
        status,
      )
    }
  }
}

async function readBody(request) {
  try {
    const body = await request.json()
    return body && typeof body === 'object' && !Array.isArray(body) ? body : {}
  } catch {
    throw new AppError('INVALID_ARGUMENT', '请求体必须是 JSON 对象')
  }
}

function searchParams(request) {
  return new URL(request.url).searchParams
}

export function createRouteDefinitions(app) {
  return [
    {
      path: `${PREFIX}/workspaces`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: handle(async () => ({ workspaces: await app.listWorkspaces() })),
    },
    {
      path: `${PREFIX}/servers`,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        if (request.method === 'GET') {
          return { servers: await app.listServersView() }
        }
        const body = await readBody(request)
        return await app.saveServerProfile(body)
      }),
    },
    {
      path: `${PREFIX}/servers/delete`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const body = await readBody(request)
        return await app.deleteServerProfile(body.serverId)
      }),
    },
    {
      path: `${PREFIX}/config`,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        if (request.method === 'GET') {
          const params = searchParams(request)
          const workspaceId = params.get('workspaceId') || ''
          if (!workspaceId) throw new AppError('INVALID_ARGUMENT', '缺少 workspaceId')
          return await app.getConfigView(workspaceId)
        }
        const body = await readBody(request)
        return await app.saveConfig({
          workspaceId: body.workspaceId,
          config: body.config,
        })
      }),
    },
    {
      path: `${PREFIX}/test`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const body = await readBody(request)
        return await app.test({
          workspaceId: body.workspaceId,
          serverId: body.serverId,
          serverDraft: body.serverDraft,
          remoteDir: body.remoteDir,
          draftRemoteDir: body.draftRemoteDir,
          config: body.config,
          secrets: body.secrets,
          password: body.password,
          passphrase: body.passphrase,
          workspacePath: body.workspacePath,
          createRemoteDir: body.createRemoteDir === true,
          signal: request.signal,
        })
      }),
    },
    {
      path: `${PREFIX}/browse`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const body = await readBody(request)
        return await app.browse({
          workspaceId: body.workspaceId,
          serverId: body.serverId,
          serverDraft: body.serverDraft,
          remoteDir: body.remoteDir,
          config: body.config,
          secrets: body.secrets,
          password: body.password,
          passphrase: body.passphrase,
          workspacePath: body.workspacePath,
          path: body.path,
          signal: request.signal,
        })
      }),
    },
    {
      path: `${PREFIX}/file-diff`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const params = searchParams(request)
        return await app.fileDiff({
          workspaceId: params.get('workspaceId') || undefined,
          sessionId: params.get('sessionId') || undefined,
          path: params.get('path') || '',
          maxBytes: Number(params.get('maxBytes')) || undefined,
          signal: request.signal,
        })
      }),
    },
    {
      path: `${PREFIX}/resolve-file`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const body = await readBody(request)
        return await app.resolveFile({
          workspaceId: body.workspaceId,
          sessionId: body.sessionId,
          path: body.path,
          direction: body.direction,
          signal: request.signal,
        })
      }),
    },
    {
      path: `${PREFIX}/resolve-files`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const body = await readBody(request)
        return await app.resolveFiles({
          workspaceId: body.workspaceId,
          sessionId: body.sessionId,
          paths: body.paths,
          direction: body.direction,
          signal: request.signal,
        })
      }),
    },
    {
      path: `${PREFIX}/merge-file`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const body = await readBody(request)
        return await app.mergeFile({
          workspaceId: body.workspaceId,
          path: body.path,
          content: body.content,
          applyTo: body.applyTo,
          signal: request.signal,
        })
      }),
    },
    {
      path: `${PREFIX}/exclude`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const body = await readBody(request)
        return await app.excludePaths({
          workspaceId: body.workspaceId,
          path: body.path,
          kind: body.kind,
          paths: body.paths,
        })
      }),
    },
    {
      path: `${PREFIX}/status`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const params = searchParams(request)
        return await app.status({
          workspaceId: params.get('workspaceId') || undefined,
          sessionId: params.get('sessionId') || undefined,
        })
      }),
    },
    {
      path: `${PREFIX}/diff`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const params = searchParams(request)
        return await app.diff({
          workspaceId: params.get('workspaceId') || undefined,
          sessionId: params.get('sessionId') || undefined,
          limit: Number(params.get('limit')) || 500,
          refresh: params.get('refresh') === '1' || params.get('refresh') === 'true',
          signal: request.signal,
        })
      }),
    },
    {
      path: `${PREFIX}/sync`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const body = await readBody(request)
        const input = {
          workspaceId: body.workspaceId,
          sessionId: body.sessionId,
          direction: body.direction,
          dryRun: body.dryRun !== false,
          paths: Array.isArray(body.paths) ? body.paths : undefined,
          signal: request.signal,
        }
        // Only forward an explicit boolean: otherwise the Host resolves the
        // workspace-level `manualDeleteExtras` default (v1.1 contract A).
        if (typeof body.deleteExtras === 'boolean') input.deleteExtras = body.deleteExtras
        // Result already carries operationId/aborted/partial — pass through.
        return await app.sync(input)
      }),
    },
    {
      path: `${PREFIX}/sync/cancel`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const body = await readBody(request)
        if (typeof body.workspaceId !== 'string' || !body.workspaceId) {
          throw new AppError('INVALID_ARGUMENT', '缺少 workspaceId')
        }
        return await app.cancelOperation(
          body.workspaceId,
          typeof body.operationId === 'string' && body.operationId ? body.operationId : undefined,
        )
      }),
    },
    {
      path: `${PREFIX}/mkdir`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const body = await readBody(request)
        if (typeof body.path !== 'string' || !body.path.trim()) {
          throw new AppError('INVALID_ARGUMENT', '缺少 path')
        }
        return await app.createRemoteDir({
          workspaceId: body.workspaceId,
          serverId: body.serverId,
          serverDraft: body.serverDraft,
          remoteDir: body.remoteDir,
          draftRemoteDir: body.draftRemoteDir,
          path: body.path,
          signal: request.signal,
        })
      }),
    },
    {
      path: `${PREFIX}/gitignore`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const params = searchParams(request)
        const workspaceId = params.get('workspaceId') || ''
        if (!workspaceId) throw new AppError('INVALID_ARGUMENT', '缺少 workspaceId')
        return await app.readWorkspaceGitignore(workspaceId)
      }),
    },
    {
      path: `${PREFIX}/trust-host`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const body = await readBody(request)
        return await app.trustHost({
          workspaceId: body.workspaceId,
          serverId: body.serverId,
          host: body.host,
          port: body.port,
        })
      }),
    },
    {
      path: `${PREFIX}/auto-sync`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const body = await readBody(request)
        return await app.setAutoSync({
          workspaceId: body.workspaceId,
          enabled: body.enabled === true,
          autoSyncDeletes: body.autoSyncDeletes,
        })
      }),
    },
    {
      path: `${PREFIX}/git-changes`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: handle(async (request) => {
        const params = searchParams(request)
        return await app.gitChanges({
          workspaceId: params.get('workspaceId') || undefined,
          sessionId: params.get('sessionId') || undefined,
        })
      }),
    },
  ]
}

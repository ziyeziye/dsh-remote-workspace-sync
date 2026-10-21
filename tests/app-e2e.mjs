/**
 * Application-level E2E: RemoteSyncApp + HTTP route handlers + auto-sync
 * watcher + per-session mismatch notice, against the loopback SSH fixture.
 *
 * Configuration model v2: one reusable server profile + per-workspace sync
 * settings (serverId + remote folder + flags). The Harness runtime is not
 * needed: a fake Context supplies the services RemoteSyncApp consumes.
 *
 * Run: node tests/app-e2e.mjs
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const work = await mkdtemp(path.join(tmpdir(), 'rws-app-'))
process.env.DSH_HOME = path.join(work, 'dsh-home')

const { RemoteSyncApp } = await import('../lib/app.js')
const { createRouteDefinitions } = await import('../lib/routes.js')
const { startFixtureServer } = await import('../fixtures/fixture-server.mjs')

const workspaceRoot = path.join(work, 'workspace')
const remoteRoot = path.join(work, 'remote-root')
await mkdir(workspaceRoot, { recursive: true })
await mkdir(remoteRoot, { recursive: true })
await writeFile(path.join(workspaceRoot, 'same.txt'), 'same')
const fixture = await startFixtureServer({ root: remoteRoot, idleTimeout: 900 })
const info = fixture.info
const workspaceId = 'ws-test-1'
const secrets = new Map()

const workspace = {
  id: workspaceId,
  path: workspaceRoot,
  title: 'E2E Workspace',
  sessionIds: [],
  updatedAt: new Date().toISOString(),
}
const agents = new Map()
const ctx = {
  logger: { warn: (...args) => console.log('[warn]', ...args), info: () => {}, debug: () => {} },
  workspaceRegistry: {
    list: () => [workspace],
    get: (id) => (id === workspaceId ? workspace : undefined),
    resolveByPath: async (p) => (path.resolve(p) === path.resolve(workspaceRoot) ? workspace : undefined),
  },
  agents: { get: (id) => agents.get(id) },
  workingDirectory: { get: () => workspaceRoot },
  credentials: {
    async resolve(ref) {
      return secrets.has(ref) ? { value: secrets.get(ref), source: 'test' } : undefined
    },
    async set(ref, value) {
      secrets.set(ref, value)
    },
    async unset(ref) {
      secrets.delete(ref)
    },
    async describe(ref) {
      return { configured: secrets.has(ref), writable: true }
    },
  },
}

const app = new RemoteSyncApp(ctx, {})
const routes = createRouteDefinitions(app)
const routeMap = new Map(routes.map((route) => [route.path, route]))

function fakeRequest(url, method, body) {
  return {
    url,
    method,
    signal: new AbortController().signal,
    async json() {
      if (body === undefined) throw new Error('no body')
      return body
    },
  }
}

async function callRoute(method, routePath, { query = '', body } = {}) {
  const route = routeMap.get(routePath)
  assert.ok(route, `route not registered: ${routePath}`)
  assert.ok(route.methods.includes(method), `route ${routePath} does not declare ${method}`)
  const url = `http://localhost${routePath}${query ? `?${query}` : ''}`
  const response = await route.fetch(fakeRequest(url, method, body))
  return { status: response.status, json: await response.json() }
}

const waitFor = async (predicate, timeoutMs = 8000, intervalMs = 150) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return true
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
  return false
}

try {
  // Route paths must be unique: the Host exact-route registry is keyed by path.
  const paths = routes.map((route) => route.path)
  assert.equal(new Set(paths).size, paths.length, 'duplicate exact Fetch route path')

  // 1. Workspaces start unconfigured.
  let result = await callRoute('GET', '/api/remote-workspace-sync/workspaces')
  assert.equal(result.json.ok, true)
  assert.equal(result.json.value.workspaces.length, 1)
  assert.equal(result.json.value.workspaces[0].id, workspaceId)
  assert.equal(result.json.value.workspaces[0].configured, false)

  // 2. Create a reusable server profile (password goes to the credential fake).
  result = await callRoute('POST', '/api/remote-workspace-sync/servers', {
    body: {
      name: 'Fixture',
      host: info.host,
      port: info.port,
      username: info.user,
      authType: 'password',
      password: info.password,
    },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  const serverId = result.json.value.server.id
  assert.ok(serverId)
  assert.equal(result.json.value.server.username, info.user)
  assert.equal(result.json.value.servers.length, 1)
  assert.equal(result.json.value.servers[0].hasPassword, true)

  result = await callRoute('GET', '/api/remote-workspace-sync/servers')
  assert.equal(result.json.ok, true)
  assert.equal(result.json.value.servers.length, 1)

  // 3. Workspace config only references the server + remote folder.
  result = await callRoute('POST', '/api/remote-workspace-sync/config', {
    body: {
      workspaceId,
      config: {
        serverId,
        remoteDir: info.root,
        excludes: ['.git'],
        autoSync: false,
        backup: true,
        allowExec: true,
      },
    },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.configured, true)
  assert.equal(result.json.value.server.id, serverId)
  assert.equal(result.json.value.config.serverId, serverId)
  assert.equal(result.json.value.config.remoteDir, info.root)
  assert.equal(result.json.value.config.host, undefined, 'connection data must not live in the workspace config')

  // 4. Config GET: combined GET/POST route works.
  result = await callRoute('GET', '/api/remote-workspace-sync/config', { query: `workspaceId=${workspaceId}` })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.workspaceId, workspaceId)
  assert.equal(result.json.value.server.id, serverId)
  assert.equal(result.json.value.servers.length, 1)
  assert.equal(result.json.value.knownHost, null)
  assert.equal(result.json.value.storage.exists, true)
  assert.ok(result.json.value.storage.configPath.includes('remote-workspace-sync'))
  assert.equal(result.json.value.storage.writable, true)

  // 4b. Persistence: a fresh application instance (simulating a Host restart)
  // reads the same workspace/server configuration back from disk.
  const restartedApp = new RemoteSyncApp(ctx, {})
  try {
    const reloaded = await restartedApp.getConfigView(workspaceId)
    assert.equal(reloaded.configured, true)
    assert.equal(reloaded.config.serverId, serverId)
    assert.equal(reloaded.config.remoteDir, info.root)
    assert.equal(reloaded.server.id, serverId)
    assert.equal(reloaded.storage.exists, true)
    const servers = await restartedApp.listServersView()
    assert.equal(servers.length, 1)
    assert.equal(servers[0].id, serverId)
  } finally {
    restartedApp.dispose()
  }

  // 5. Test connection through the workspace (server + remote folder).
  result = await callRoute('POST', '/api/remote-workspace-sync/test', { body: { workspaceId } })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.ok, true)
  assert.equal(result.json.value.remoteDirExists, true)
  assert.equal(result.json.value.canWrite, true)
  assert.equal(result.json.value.fingerprint, info.fingerprintSha256)

  // 6. Test an unsaved server draft (server tab "Test server").
  result = await callRoute('POST', '/api/remote-workspace-sync/test', {
    body: {
      serverDraft: { host: info.host, port: info.port, username: info.user, authType: 'password' },
      password: info.password,
    },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.ok, true)
  assert.equal(result.json.value.remoteDir, '')

  // 7. Live remote folder browse.
  result = await callRoute('POST', '/api/remote-workspace-sync/browse', { body: { workspaceId, serverId, path: info.root } })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.absolute, true)
  assert.ok(Array.isArray(result.json.value.dirs))

  // 8. Local changes -> compare -> push.
  await mkdir(path.join(workspaceRoot, 'sub'), { recursive: true })
  await writeFile(path.join(workspaceRoot, 'sub', 'b.txt'), 'bee')
  await writeFile(path.join(remoteRoot, 'remote-only.txt'), 'remote only')
  result = await callRoute('GET', '/api/remote-workspace-sync/diff', {
    query: `workspaceId=${workspaceId}&refresh=1&limit=50`,
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  const diff = result.json.value
  assert.ok(diff.total >= 3, `expected at least 3 differences, got ${diff.total}`)
  assert.ok(diff.plans.push && diff.plans.pull)
  assert.equal(diff.perf?.remoteMethod, 'find', 'fixture exposes GNU find for the fast scan path')

  result = await callRoute('POST', '/api/remote-workspace-sync/sync', {
    body: { workspaceId, direction: 'push', dryRun: true, deleteExtras: false },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.dryRun, true)
  assert.ok(result.json.value.plan.summary.create >= 2)

  result = await callRoute('POST', '/api/remote-workspace-sync/sync', {
    body: { workspaceId, direction: 'push', dryRun: false, deleteExtras: false },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.result.ok, true)
  assert.ok(result.json.value.result.applied >= 2)
  assert.equal(await readFile(path.join(remoteRoot, 'sub', 'b.txt'), 'utf8'), 'bee')

  // 9. Remote-only file -> pull.
  await writeFile(path.join(remoteRoot, 'from-remote.txt'), 'remote creation')
  result = await callRoute('POST', '/api/remote-workspace-sync/sync', {
    body: { workspaceId, direction: 'pull', dryRun: false, deleteExtras: false },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.result.ok, true)
  assert.equal(await readFile(path.join(workspaceRoot, 'from-remote.txt'), 'utf8'), 'remote creation')

  // 9b. Per-file diff / accept local / accept remote / exclude.
  await mkdir(path.join(workspaceRoot, 'pairs'), { recursive: true })
  await mkdir(path.join(remoteRoot, 'pairs'), { recursive: true })
  await writeFile(path.join(workspaceRoot, 'pairs', 'a.txt'), 'local one\nlocal two\nsame tail\n')
  await writeFile(path.join(remoteRoot, 'pairs', 'a.txt'), 'remote one\nremote two\nsame tail\n')
  await writeFile(path.join(workspaceRoot, 'only-local.txt'), 'only local')
  await writeFile(path.join(remoteRoot, 'only-remote.txt'), 'only remote')
  await writeFile(path.join(workspaceRoot, 'exclude-me.txt'), 'local exclude')
  await writeFile(path.join(remoteRoot, 'exclude-me.txt'), 'remote exclude')
  await mkdir(path.join(workspaceRoot, 'skipdir'), { recursive: true })
  await writeFile(path.join(workspaceRoot, 'skipdir', 'local.txt'), 'inside local dir')
  await mkdir(path.join(remoteRoot, 'skipdir'), { recursive: true })
  await writeFile(path.join(remoteRoot, 'skipdir', 'remote.txt'), 'inside remote dir')
  await writeFile(path.join(workspaceRoot, 'binary.bin'), Buffer.from([0, 1, 2, 3]))
  await writeFile(path.join(remoteRoot, 'binary.bin'), Buffer.from([0, 3, 4, 5]))

  result = await callRoute('GET', '/api/remote-workspace-sync/diff', { query: `workspaceId=${workspaceId}&refresh=1&limit=100` })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  const entryMap = new Map(result.json.value.entries.map((entry) => [entry.path, entry]))
  assert.equal(entryMap.get('pairs/a.txt')?.kind, 'different')
  assert.equal(entryMap.get('only-local.txt')?.kind, 'local-only')
  assert.equal(entryMap.get('only-remote.txt')?.kind, 'remote-only')
  assert.equal(entryMap.get('exclude-me.txt')?.kind, 'different')

  result = await callRoute('GET', '/api/remote-workspace-sync/file-diff', {
    query: `workspaceId=${workspaceId}&path=${encodeURIComponent('pairs/a.txt')}`,
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.local.exists, true)
  assert.equal(result.json.value.remote.exists, true)
  assert.ok(result.json.value.diff.stats.removed >= 1)
  assert.ok(result.json.value.diff.stats.added >= 1)
  assert.ok(result.json.value.diff.lines.some((line) => line.type === 'del' && line.text === 'local one'))
  assert.ok(result.json.value.diff.lines.some((line) => line.type === 'add' && line.text === 'remote one'))

  // Accept local for ONE file -> only that file changes on the remote.
  result = await callRoute('POST', '/api/remote-workspace-sync/resolve-file', {
    body: { workspaceId, path: 'pairs/a.txt', direction: 'push' },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.action, 'overwrite-remote')
  assert.ok(result.json.value.backupPath)
  assert.equal(await readFile(path.join(remoteRoot, 'pairs', 'a.txt'), 'utf8'), 'local one\nlocal two\nsame tail\n')

  result = await callRoute('GET', '/api/remote-workspace-sync/diff', { query: `workspaceId=${workspaceId}&refresh=1&limit=100` })
  const afterResolve = result.json.value
  assert.equal(afterResolve.entries.some((entry) => entry.path === 'pairs/a.txt'), false, 'accepted file should no longer differ')
  assert.equal(afterResolve.entries.some((entry) => entry.path === 'only-local.txt'), true, 'other differences must remain')
  assert.equal(afterResolve.entries.some((entry) => entry.path === 'only-remote.txt'), true, 'other differences must remain')

  // Accept remote for a remote-only file -> creates exactly that local file.
  result = await callRoute('POST', '/api/remote-workspace-sync/resolve-file', {
    body: { workspaceId, path: 'only-remote.txt', direction: 'pull' },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.action, 'create-local')
  assert.equal(await readFile(path.join(workspaceRoot, 'only-remote.txt'), 'utf8'), 'only remote')

  // Exclude one file permanently: excluded from later diffs, files untouched.
  result = await callRoute('POST', '/api/remote-workspace-sync/exclude', {
    body: { workspaceId, path: 'exclude-me.txt', kind: 'file' },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.ok(result.json.value.excludes.includes('exclude-me.txt'))
  result = await callRoute('GET', '/api/remote-workspace-sync/diff', { query: `workspaceId=${workspaceId}&refresh=1&limit=100` })
  assert.equal(result.json.value.entries.some((entry) => entry.path === 'exclude-me.txt'), false)
  assert.equal(await readFile(path.join(workspaceRoot, 'exclude-me.txt'), 'utf8'), 'local exclude')
  assert.equal(await readFile(path.join(remoteRoot, 'exclude-me.txt'), 'utf8'), 'remote exclude')

  // Exclude a directory incl. its children.
  result = await callRoute('POST', '/api/remote-workspace-sync/exclude', {
    body: { workspaceId, path: 'skipdir', kind: 'dir' },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.ok(result.json.value.excludes.includes('skipdir'))
  assert.ok(result.json.value.excludes.includes('skipdir/**'))
  result = await callRoute('GET', '/api/remote-workspace-sync/diff', { query: `workspaceId=${workspaceId}&refresh=1&limit=100` })
  assert.equal(result.json.value.entries.some((entry) => entry.path.startsWith('skipdir')), false)

  // Selected-only sync: only the chosen paths are planned and applied.
  await writeFile(path.join(workspaceRoot, 'selected-local.txt'), 'selected only')
  result = await callRoute('GET', '/api/remote-workspace-sync/diff', { query: `workspaceId=${workspaceId}&refresh=1&limit=100` })
  assert.equal(result.json.value.entries.some((entry) => entry.path === 'selected-local.txt'), true)
  result = await callRoute('POST', '/api/remote-workspace-sync/sync', {
    body: { workspaceId, direction: 'push', dryRun: true, deleteExtras: false, paths: ['selected-local.txt'] },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.deepEqual(result.json.value.requestedPaths, ['selected-local.txt'])
  assert.equal(result.json.value.selected, 1)
  assert.equal(result.json.value.plan.summary.total, 1)
  assert.equal(result.json.value.plan.actions.filter((action) => action.kind !== 'skip').length, 1)
  result = await callRoute('POST', '/api/remote-workspace-sync/sync', {
    body: { workspaceId, direction: 'push', dryRun: false, deleteExtras: false, paths: ['selected-local.txt'] },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.result.applied, 1)
  assert.equal(await readFile(path.join(remoteRoot, 'selected-local.txt'), 'utf8'), 'selected only')
  result = await callRoute('GET', '/api/remote-workspace-sync/diff', { query: `workspaceId=${workspaceId}&refresh=1&limit=100` })
  assert.equal(result.json.value.entries.some((entry) => entry.path === 'selected-local.txt'), false)
  assert.equal(result.json.value.entries.some((entry) => entry.path === 'only-local.txt'), true, 'other differences must remain')

  // Merge editor: per-hunk decisions produce merged content, written to both sides.
  await mkdir(path.join(workspaceRoot, 'merge'), { recursive: true })
  await mkdir(path.join(remoteRoot, 'merge'), { recursive: true })
  await writeFile(path.join(workspaceRoot, 'merge', 'target.txt'), 'line A\nlocal middle\nline C\n')
  await writeFile(path.join(remoteRoot, 'merge', 'target.txt'), 'line A\nremote middle\nline C\n')
  result = await callRoute('GET', '/api/remote-workspace-sync/file-diff', {
    query: `workspaceId=${workspaceId}&path=${encodeURIComponent('merge/target.txt')}`,
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.mergeable, true)
  assert.ok(result.json.value.localText.includes('local middle'))
  assert.ok(result.json.value.remoteText.includes('remote middle'))
  result = await callRoute('POST', '/api/remote-workspace-sync/merge-file', {
    body: {
      workspaceId,
      path: 'merge/target.txt',
      content: 'line A\nmerged middle\nline C\n',
      applyTo: 'both',
    },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.applyTo, 'both')
  assert.ok(result.json.value.backupLocal)
  assert.ok(result.json.value.backupRemote)
  assert.equal(await readFile(path.join(workspaceRoot, 'merge', 'target.txt'), 'utf8'), 'line A\nmerged middle\nline C\n')
  assert.equal(await readFile(path.join(remoteRoot, 'merge', 'target.txt'), 'utf8'), 'line A\nmerged middle\nline C\n')
  result = await callRoute('GET', '/api/remote-workspace-sync/diff', { query: `workspaceId=${workspaceId}&refresh=1&limit=100` })
  assert.equal(result.json.value.entries.some((entry) => entry.path === 'merge/target.txt'), false)

  // Batch exclude by path list.
  await writeFile(path.join(workspaceRoot, 'batch-a.txt'), 'local a')
  await writeFile(path.join(remoteRoot, 'batch-a.txt'), 'remote a')
  await writeFile(path.join(workspaceRoot, 'batch-b.txt'), 'local b')
  await writeFile(path.join(remoteRoot, 'batch-b.txt'), 'remote b')
  result = await callRoute('POST', '/api/remote-workspace-sync/exclude', {
    body: {
      workspaceId,
      paths: [
        { path: 'batch-a.txt', kind: 'file' },
        { path: 'batch-b.txt', kind: 'file' },
      ],
    },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.excluded.length, 2)
  assert.ok(result.json.value.excludes.includes('batch-a.txt'))
  assert.ok(result.json.value.excludes.includes('batch-b.txt'))
  result = await callRoute('GET', '/api/remote-workspace-sync/diff', { query: `workspaceId=${workspaceId}&refresh=1&limit=100` })
  assert.equal(result.json.value.entries.some((entry) => entry.path.startsWith('batch-')), false)

  // Batch per-file accept (resolve-files).
  await writeFile(path.join(workspaceRoot, 'pairs', 'b.txt'), 'local b version')
  await writeFile(path.join(remoteRoot, 'pairs', 'b.txt'), 'remote b version')
  result = await callRoute('POST', '/api/remote-workspace-sync/resolve-files', {
    body: { workspaceId, paths: ['pairs/b.txt'], direction: 'push' },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.resolved, 1)
  assert.equal((result.json.value.failed || []).length, 0)
  assert.equal(await readFile(path.join(remoteRoot, 'pairs', 'b.txt'), 'utf8'), 'local b version')

  // Binary file diff reports binary instead of text lines.
  result = await callRoute('GET', '/api/remote-workspace-sync/file-diff', {
    query: `workspaceId=${workspaceId}&path=${encodeURIComponent('binary.bin')}`,
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.binary, true)
  assert.equal(result.json.value.diff, null)

  // Path traversal is rejected.
  result = await callRoute('GET', '/api/remote-workspace-sync/file-diff', {
    query: `workspaceId=${workspaceId}&path=${encodeURIComponent('../evil.txt')}`,
  })
  assert.equal(result.json.ok, false)
  assert.equal(result.json.error.code, 'INVALID_ARGUMENT')

  // 10. Status includes the server profile.
  result = await callRoute('GET', '/api/remote-workspace-sync/status', { query: `workspaceId=${workspaceId}` })
  assert.equal(result.json.ok, true)
  assert.equal(result.json.value.configured, true)
  assert.equal(result.json.value.serverId, serverId)
  assert.equal(result.json.value.hasPassword, true)
  assert.equal(result.json.value.autoSync, false)
  assert.ok(result.json.value.knownHost?.fingerprint)
  assert.equal(result.json.value.storage.exists, true)
  assert.equal(result.json.value.storage.backupExists, true, 'config.json.bak should exist after repeated saves')

  // 11. Auto-sync watcher on/off.
  result = await callRoute('POST', '/api/remote-workspace-sync/auto-sync', {
    body: { workspaceId, enabled: true, autoSyncDeletes: false },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.equal(app.watchers.has(workspaceId), true)
  await writeFile(path.join(workspaceRoot, 'auto.txt'), 'auto v1')
  const autoPushed = await waitFor(async () => {
    try {
      return (await readFile(path.join(remoteRoot, 'auto.txt'), 'utf8')) === 'auto v1'
    } catch {
      return false
    }
  })
  assert.equal(autoPushed, true, 'auto-sync watcher did not push the local change')
  assert.equal(app.lastAutoSync.get(workspaceId)?.pushed, 1)

  result = await callRoute('POST', '/api/remote-workspace-sync/auto-sync', { body: { workspaceId, enabled: false } })
  assert.equal(result.json.ok, true)
  assert.equal(app.watchers.has(workspaceId), false)
  await writeFile(path.join(workspaceRoot, 'auto.txt'), 'auto v2 (after disable)')
  await new Promise((resolve) => setTimeout(resolve, 1600))
  assert.equal(await readFile(path.join(remoteRoot, 'auto.txt'), 'utf8'), 'auto v1')

  // 12. Per-session mismatch notice injection on agent creation.
  workspace.sessionIds = ['session-1']
  const injected = []
  const fakeAgent = {
    id: 'agent-1',
    session: { id: 'session-1', header: { cwd: workspaceRoot } },
    inject: (message) => injected.push(message),
  }
  agents.set('session-1', fakeAgent)
  await app.onAgentCreated({ agent: fakeAgent, source: 'startup' })
  assert.equal(injected.length, 1, 'expected one injected mismatch notice')
  const text = injected[0].content[0].text
  assert.ok(text.includes('[远程工作区同步]'), text.slice(0, 200))
  assert.ok(text.includes('ask_user_question'))
  assert.ok(text.includes('远程文件夹'))
  assert.ok(injected[0].source?.kind === 'remote-workspace-sync')
  await app.onAgentCreated({ agent: fakeAgent, source: 'resume' })
  assert.equal(injected.length, 1)

  // 13. Tool-surface helpers.
  const listing = await app.listRemote(workspaceId, 'sub')
  assert.ok(listing.files.some((file) => file.name === 'b.txt'))
  assert.equal(listing.parent, '')
  const read = await app.readRemote(workspaceId, 'from-remote.txt')
  assert.equal(read.content, 'remote creation')
  const exec = await app.execRemote(workspaceId, 'pwd')
  assert.equal(exec.code, 0)
  assert.equal(exec.stdout.trim(), info.root)
  const wrote = await app.writeRemote(workspaceId, 'written-by-tool.txt', 'hello from tool')
  assert.equal(wrote.created, true)
  assert.equal(await readFile(path.join(remoteRoot, 'written-by-tool.txt'), 'utf8'), 'hello from tool')

  // 14. Server profile update is visible through the workspace.
  result = await callRoute('POST', '/api/remote-workspace-sync/servers', {
    body: {
      id: serverId,
      name: 'Renamed fixture',
      host: info.host,
      port: info.port,
      username: info.user,
      authType: 'password',
    },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.server.name, 'Renamed fixture')
  result = await callRoute('GET', '/api/remote-workspace-sync/config', { query: `workspaceId=${workspaceId}` })
  assert.equal(result.json.value.server.name, 'Renamed fixture')

  // 15. Deleting a server in use is refused; an unused one can be deleted.
  result = await callRoute('POST', '/api/remote-workspace-sync/servers/delete', { body: { serverId } })
  assert.equal(result.json.ok, false)
  assert.equal(result.json.error.code, 'SERVER_IN_USE')
  result = await callRoute('POST', '/api/remote-workspace-sync/servers', {
    body: { name: 'Unused', host: '127.0.0.1', port: 22022, username: 'nobody', authType: 'password' },
  })
  const unusedId = result.json.value.server.id
  result = await callRoute('POST', '/api/remote-workspace-sync/servers/delete', { body: { serverId: unusedId } })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.servers.length, 1)

  // 16. Error envelopes.
  result = await callRoute('GET', '/api/remote-workspace-sync/config', { query: 'workspaceId=missing' })
  assert.equal(result.json.ok, false)
  assert.equal(result.json.error.code, 'WORKSPACE_NOT_FOUND')
  result = await callRoute('POST', '/api/remote-workspace-sync/config', {
    body: { workspaceId, config: { serverId: 'missing-server', remoteDir: '/tmp/x' } },
  })
  assert.equal(result.json.ok, false)
  assert.equal(result.json.error.code, 'SERVER_NOT_FOUND')

  console.log('app + routes + watcher + notice E2E: PASS')
} finally {
  app.dispose()
  await fixture.stop().catch(() => {})
  await rm(work, { recursive: true, force: true })
}

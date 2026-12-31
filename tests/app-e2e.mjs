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
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const work = await mkdtemp(path.join(tmpdir(), 'rws-app-'))
process.env.DSH_HOME = path.join(work, 'dsh-home')

const { RemoteSyncApp } = await import('../lib/app.js')
const { createRouteDefinitions } = await import('../lib/routes.js')
const { createToolDefinitions } = await import('../lib/tools.js')
const { startFixtureServer } = await import('../fixtures/fixture-server.mjs')
const { BACKUP_DIR_NAME, BACKUP_STAMP_RE } = await import('../lib/local.js')

const workspaceRoot = path.join(work, 'workspace')
const remoteRoot = path.join(work, 'remote-root')
// Second workspace: isolated by its own local root + remote root for the
// destructive/cancellable tests (cancel, startup check, auto-sync health).
const workspaceRoot2 = path.join(work, 'workspace-2')
const remoteRoot2 = path.join(work, 'remote-root-2')
await mkdir(workspaceRoot, { recursive: true })
await mkdir(remoteRoot, { recursive: true })
await mkdir(workspaceRoot2, { recursive: true })
await mkdir(remoteRoot2, { recursive: true })
await writeFile(path.join(workspaceRoot, 'same.txt'), 'same')
await writeFile(path.join(workspaceRoot2, 'same.txt'), 'same')
const fixture = await startFixtureServer({ root: remoteRoot, idleTimeout: 900 })
const info = fixture.info
const workspaceId = 'ws-test-1'
const workspaceId2 = 'ws-test-2'
const secrets = new Map()

// DSH 0.4 workspace storage v3: the directory lives on the workspace's default
// environment instead of Workspace.path (removed in 0.4.0-alpha.1).
const environmentDirectories = new Map([
  ['env-test-1', workspaceRoot],
  ['env-test-2', workspaceRoot2],
])
const workspace = {
  id: workspaceId,
  title: 'E2E Workspace',
  defaultEnvironmentId: 'env-test-1',
  sessionIds: [],
  updatedAt: new Date().toISOString(),
}
const workspace2 = {
  id: workspaceId2,
  title: 'E2E Workspace 2',
  defaultEnvironmentId: 'env-test-2',
  sessionIds: [],
  updatedAt: new Date().toISOString(),
}
// Workspace 2 is registered on demand (the baseline workspace-list assertions
// expect exactly one workspace before the v1.1 sections add the second one).
const workspaces = [workspace]
const agents = new Map()
const ctx = {
  logger: { warn: (...args) => console.log('[warn]', ...args), info: () => {}, debug: () => {} },
  workspaceRegistry: {
    list: () => workspaces,
    get: (id) => workspaces.find((item) => item.id === id),
    resolveByPath: async (p) =>
      workspaces.find((item) => path.resolve(p) === path.resolve(environmentDirectories.get(item.defaultEnvironmentId))),
    environments: {
      mainDirectory: (id) => {
        if (!environmentDirectories.has(id)) throw new Error('ENVIRONMENT_UNKNOWN')
        return environmentDirectories.get(id)
      },
    },
  },
  agents: { get: (id) => agents.get(id) },
  workingDirectory: { get: (session) => session?.header?.cwd || workspaceRoot },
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

const tools = new Map(createToolDefinitions(app).map((tool) => [tool.name, tool]))

function defaultExec() {
  return { signal: new AbortController().signal }
}

async function callTool(name, args, exec = defaultExec()) {
  const tool = tools.get(name)
  assert.ok(tool, `tool not registered: ${name}`)
  return await tool.execute(args, exec)
}

/** Run a tool that must fail and return the formatted tool error. */
async function toolError(name, args, exec = defaultExec()) {
  try {
    await callTool(name, args, exec)
  } catch (error) {
    return error
  }
  return assert.fail(`${name} should have failed`)
}

async function listStampDirs(root) {
  let dirents
  try {
    dirents = await readdir(root, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
  return dirents
    .filter((dirent) => dirent.isDirectory() && BACKUP_STAMP_RE.test(dirent.name))
    .map((dirent) => dirent.name)
    .sort()
}

async function makeStampDirs(root, stamps) {
  for (const stamp of stamps) {
    await mkdir(path.join(root, stamp), { recursive: true })
    await writeFile(path.join(root, stamp, 'marker.txt'), stamp)
  }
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

  // git-changes reports a structured "not a repository" instead of throwing.
  result = await callRoute('GET', '/api/remote-workspace-sync/git-changes', { query: `workspaceId=${workspaceId}` })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.available, false)
  assert.equal(result.json.value.reason, 'NOT_A_GIT_REPO')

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
  assert.ok(app.lastAutoSync.get(workspaceId)?.pushedFiles?.includes('auto.txt'), 'lastAutoSync must list uploaded files')

  // Our own local writes (accept remote / pull / merge) must not be echoed
  // back to the server by the auto-sync watcher.
  await writeFile(path.join(remoteRoot, 'auto.txt'), 'auto from remote')
  const accepted = await app.resolveFile({ workspaceId, path: 'auto.txt', direction: 'pull' })
  assert.equal(accepted.action, 'overwrite-local')
  assert.equal(await readFile(path.join(workspaceRoot, 'auto.txt'), 'utf8'), 'auto from remote')
  await new Promise((resolve) => setTimeout(resolve, 1800))
  assert.equal(
    await readFile(path.join(remoteRoot, 'auto.txt'), 'utf8'),
    'auto from remote',
    'accepting the remote version must not be pushed back by auto-sync',
  )
  assert.equal(app.lastAutoSync.get(workspaceId)?.pushed, 1, 'an echo must not count as an auto-sync push')

  // A merge result written only to local must not be echoed back either.
  const merged = await app.mergeFile({
    workspaceId,
    path: 'auto.txt',
    content: 'merged local only',
    applyTo: 'local',
  })
  assert.equal(merged.applyTo, 'local')
  assert.equal(await readFile(path.join(workspaceRoot, 'auto.txt'), 'utf8'), 'merged local only')
  await new Promise((resolve) => setTimeout(resolve, 1800))
  assert.equal(
    await readFile(path.join(remoteRoot, 'auto.txt'), 'utf8'),
    'auto from remote',
    'a merge written to local must not be pushed back by auto-sync',
  )
  assert.equal(app.lastAutoSync.get(workspaceId)?.pushed, 1, 'a merge echo must not count as an auto-sync push')

  // Deletion propagation (autoSyncDeletes) records the deleted file names.
  await writeFile(path.join(workspaceRoot, 'auto-del.txt'), 'delete me')
  assert.equal(
    await waitFor(async () => {
      try {
        return (await readFile(path.join(remoteRoot, 'auto-del.txt'), 'utf8')) === 'delete me'
      } catch {
        return false
      }
    }),
    true,
    'auto-del.txt should be uploaded before the delete test',
  )
  result = await callRoute('POST', '/api/remote-workspace-sync/auto-sync', {
    body: { workspaceId, enabled: true, autoSyncDeletes: true },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  await rm(path.join(workspaceRoot, 'auto-del.txt'), { force: true })
  assert.equal(
    await waitFor(async () => {
      try {
        await readFile(path.join(remoteRoot, 'auto-del.txt'))
        return false
      } catch {
        return true
      }
    }),
    true,
    'auto-sync deletion should remove the remote file when autoSyncDeletes is on',
  )
  assert.ok(
    app.lastAutoSync.get(workspaceId)?.deletedFiles?.includes('auto-del.txt'),
    'lastAutoSync must list deleted remote files',
  )

  result = await callRoute('POST', '/api/remote-workspace-sync/auto-sync', { body: { workspaceId, enabled: false } })
  assert.equal(result.json.ok, true)
  assert.equal(app.watchers.has(workspaceId), false)
  await writeFile(path.join(workspaceRoot, 'auto.txt'), 'auto v2 (after disable)')
  await new Promise((resolve) => setTimeout(resolve, 1600))
  assert.equal(await readFile(path.join(remoteRoot, 'auto.txt'), 'utf8'), 'auto from remote')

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

  /* ------------------------------------------------------------------ */
  /* 17. v1.1 status field contract (B)                                  */
  /* ------------------------------------------------------------------ */

  result = await callRoute('GET', '/api/remote-workspace-sync/status', { query: `workspaceId=${workspaceId}` })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  const statusBefore = result.json.value
  assert.ok(Array.isArray(statusBefore.active), 'status.active must be an array')
  assert.equal(statusBefore.active.length, 0, 'no operation should be active between tests')
  const healthBefore = statusBefore.autoSyncHealth
  assert.equal(healthBefore.state, 'off')
  // The record survives turning auto-sync off, so timestamps may hold the last
  // successful run; failures must be cleared.
  assert.ok(healthBefore.lastRunAt === null || Number.isFinite(healthBefore.lastRunAt))
  assert.ok(healthBefore.lastSuccessAt === null || Number.isFinite(healthBefore.lastSuccessAt))
  assert.equal(healthBefore.consecutiveFailures, 0)
  assert.equal(healthBefore.lastError, null)
  assert.equal(healthBefore.pendingFiles, 0)
  assert.ok(statusBefore.lastStartupCheck && typeof statusBefore.lastStartupCheck === 'object', 'startup check must be recorded')
  assert.equal(statusBefore.lastStartupCheck.ok, true)
  assert.equal(statusBefore.lastStartupCheck.cancelled, false)
  assert.ok(statusBefore.lastStartupCheck.comparedEntries >= 1)
  assert.ok(Number.isFinite(statusBefore.lastStartupCheck.durationMs))
  assert.ok(statusBefore.lastSync && typeof statusBefore.lastSync === 'object', 'manual sync result must be recorded')
  assert.equal(typeof statusBefore.lastSync.id, 'string')
  assert.equal(typeof statusBefore.lastSync.ok, 'boolean')
  assert.equal(statusBefore.lastSync.aborted, false)
  assert.ok(Array.isArray(statusBefore.lastSync.failed))
  assert.ok(Array.isArray(statusBefore.lastSync.warnings))
  assert.ok('backupDir' in statusBefore.lastSync)
  assert.equal(statusBefore.config.manualDeleteExtras, false)
  assert.equal(statusBefore.config.startupCheck, true)
  assert.equal(statusBefore.config.backupKeep, 20)
  assert.equal(statusBefore.config.maxEntries, 20000)
  assert.equal(statusBefore.lastNotice.injected, true)
  assert.ok(Array.isArray(statusBefore.activity))
  assert.ok(statusBefore.activity.length > 0)
  assert.ok(statusBefore.activity.every((item) => typeof item.at === 'number' && typeof item.text === 'string'))
  assert.ok(statusBefore.autoSync === false)
  assert.equal(statusBefore.watching, false)

  /* ------------------------------------------------------------------ */
  /* 18. deleteExtras: config default + explicit override (A/C)          */
  /* ------------------------------------------------------------------ */

  await writeFile(path.join(remoteRoot, 'config-extra.txt'), 'remote extra')
  // Not passed -> workspace manualDeleteExtras (default false).
  result = await callRoute('POST', '/api/remote-workspace-sync/sync', {
    body: { workspaceId, direction: 'push', dryRun: true },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.plan.deleteExtras, false, 'deleteExtras defaults to workspace manualDeleteExtras=false')
  assert.equal(result.json.value.plan.summary.delete, 0)
  assert.ok(
    result.json.value.plan.actions.some((action) => action.path === 'config-extra.txt' && action.kind === 'skip'),
    'target-only file must be planned as skip when deleteExtras is off',
  )
  // AI explicit true wins over the config default.
  result = await callRoute('POST', '/api/remote-workspace-sync/sync', {
    body: { workspaceId, direction: 'push', dryRun: true, deleteExtras: true },
  })
  assert.equal(result.json.value.plan.deleteExtras, true)
  assert.ok(result.json.value.plan.summary.delete >= 1)
  assert.ok(
    result.json.value.plan.actions.some((action) => action.path === 'config-extra.txt' && action.kind === 'delete'),
  )
  // Config manualDeleteExtras=true is used when the parameter is omitted.
  result = await callRoute('POST', '/api/remote-workspace-sync/config', {
    body: { workspaceId, config: { manualDeleteExtras: true } },
  })
  assert.equal(result.json.value.config.manualDeleteExtras, true)
  result = await callRoute('POST', '/api/remote-workspace-sync/sync', {
    body: { workspaceId, direction: 'push', dryRun: true },
  })
  assert.equal(result.json.value.plan.deleteExtras, true, 'omitted deleteExtras must follow manualDeleteExtras=true')
  // Explicit false still wins.
  result = await callRoute('POST', '/api/remote-workspace-sync/sync', {
    body: { workspaceId, direction: 'push', dryRun: true, deleteExtras: false },
  })
  assert.equal(result.json.value.plan.deleteExtras, false)
  result = await callRoute('POST', '/api/remote-workspace-sync/config', {
    body: { workspaceId, config: { manualDeleteExtras: false } },
  })
  assert.equal(result.json.value.config.manualDeleteExtras, false)
  await rm(path.join(remoteRoot, 'config-extra.txt'), { force: true })

  /* ------------------------------------------------------------------ */
  /* 19. GET /gitignore: read-only preview of workspace .gitignore       */
  /* ------------------------------------------------------------------ */

  const gitignorePath = path.join(workspaceRoot, '.gitignore')
  await writeFile(
    gitignorePath,
    ['# comment line', '!keep.log', '', 'build/', '/dist', 'src\\generated\\*', '**/cache', 'build'].join('\n'),
  )
  result = await callRoute('GET', '/api/remote-workspace-sync/gitignore', { query: `workspaceId=${workspaceId}` })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.exists, true)
  assert.equal(path.resolve(result.json.value.sourcePath), path.resolve(gitignorePath))
  assert.deepEqual(result.json.value.patterns, ['build', 'dist', 'src/generated/*', '**/cache'])
  assert.ok(result.json.value.skipped.includes('# comment line'))
  assert.ok(result.json.value.skipped.includes('!keep.log'))
  assert.equal(result.json.value.truncated, false)
  result = await callRoute('GET', '/api/remote-workspace-sync/gitignore')
  assert.equal(result.json.ok, false)
  assert.equal(result.json.error.code, 'INVALID_ARGUMENT')
  await rm(gitignorePath, { force: true })
  result = await callRoute('GET', '/api/remote-workspace-sync/gitignore', { query: `workspaceId=${workspaceId}` })
  assert.equal(result.json.value.exists, false)
  assert.deepEqual(result.json.value.patterns, [])

  /* ------------------------------------------------------------------ */
  /* 20. POST /mkdir: create a remote folder (browser dialog)            */
  /* ------------------------------------------------------------------ */

  result = await callRoute('POST', '/api/remote-workspace-sync/mkdir', {
    body: { workspaceId, path: 'created/nested' },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.created, true)
  assert.equal(result.json.value.relativePath, 'created/nested')
  assert.ok(result.json.value.path.replace(/\\/g, '/').endsWith('/created/nested'))
  assert.ok((await readdir(path.join(remoteRoot, 'created'))).includes('nested'))
  // Idempotent: the second call reports created=false.
  result = await callRoute('POST', '/api/remote-workspace-sync/mkdir', {
    body: { workspaceId, path: 'created/nested' },
  })
  assert.equal(result.json.ok, true)
  assert.equal(result.json.value.created, false)
  // Traversal is rejected; so is a missing path.
  result = await callRoute('POST', '/api/remote-workspace-sync/mkdir', {
    body: { workspaceId, path: '../evil' },
  })
  assert.equal(result.json.ok, false)
  assert.equal(result.json.error.code, 'INVALID_ARGUMENT')
  result = await callRoute('POST', '/api/remote-workspace-sync/mkdir', { body: { workspaceId } })
  assert.equal(result.json.ok, false)
  assert.equal(result.json.error.code, 'INVALID_ARGUMENT')
  await rm(path.join(remoteRoot, 'created'), { recursive: true, force: true })

  /* ------------------------------------------------------------------ */
  /* 21. cleanupBackups: remote + local retention, ISO-stamp only        */
  /* ------------------------------------------------------------------ */

  const localBackupRoot = path.join(workspaceRoot, BACKUP_DIR_NAME)
  const remoteBackupRoot = path.join(remoteRoot, BACKUP_DIR_NAME)
  await mkdir(localBackupRoot, { recursive: true })
  await mkdir(remoteBackupRoot, { recursive: true })
  const stampsBeforeLocal = await listStampDirs(localBackupRoot)
  const stampsBeforeRemote = await listStampDirs(remoteBackupRoot)
  const newStamps = [
    '2999-01-01T00-00-00-000Z',
    '2999-01-02T00-00-00-000Z',
    '2999-01-03T00-00-00-000Z',
    '2999-01-04T00-00-00-000Z',
    '2999-01-05T00-00-00-000Z',
  ]
  await makeStampDirs(localBackupRoot, newStamps)
  await makeStampDirs(remoteBackupRoot, newStamps)
  await mkdir(path.join(localBackupRoot, 'user-created-folder'), { recursive: true })
  await mkdir(path.join(remoteBackupRoot, 'user-created-folder'), { recursive: true })
  result = await callRoute('POST', '/api/remote-workspace-sync/config', {
    body: { workspaceId, config: { backupKeep: 2 } },
  })
  assert.equal(result.json.value.config.backupKeep, 2)
  const cleanup = await app.cleanupBackups(workspaceId, { force: true })
  assert.equal(cleanup.kept, 2)
  assert.deepEqual(await listStampDirs(localBackupRoot), newStamps.slice(-2))
  assert.deepEqual(await listStampDirs(remoteBackupRoot), newStamps.slice(-2))
  const expectedDeleted =
    stampsBeforeLocal.length + newStamps.length - 2 + (stampsBeforeRemote.length + newStamps.length - 2)
  assert.equal(cleanup.deleted, expectedDeleted, 'cleanup must delete only excess ISO-stamp dirs')
  assert.ok((await readdir(localBackupRoot)).includes('user-created-folder'), 'non-stamp dirs must be preserved')
  assert.ok((await readdir(remoteBackupRoot)).includes('user-created-folder'))
  // Throttled to once per 10 minutes unless force is passed.
  const throttled = await app.cleanupBackups(workspaceId)
  assert.equal(throttled.deleted, 0)
  assert.equal(throttled.skipped, true)
  result = await callRoute('POST', '/api/remote-workspace-sync/config', {
    body: { workspaceId, config: { backupKeep: 20 } },
  })
  assert.equal(result.json.value.config.backupKeep, 20)

  /* ------------------------------------------------------------------ */
  /* 22. POST /sync/cancel: idle + validation                            */
  /* ------------------------------------------------------------------ */

  result = await callRoute('POST', '/api/remote-workspace-sync/sync/cancel', { body: { workspaceId } })
  assert.equal(result.json.ok, true)
  assert.equal(result.json.value.cancelled, false)
  result = await callRoute('POST', '/api/remote-workspace-sync/sync/cancel', { body: {} })
  assert.equal(result.json.ok, false)
  assert.equal(result.json.error.code, 'INVALID_ARGUMENT')

  /* ------------------------------------------------------------------ */
  /* 23. sync(paths): targeted compare, no full-tree scan + result shape  */
  /* ------------------------------------------------------------------ */

  await writeFile(path.join(workspaceRoot, 'targeted-only.txt'), 'targeted payload')
  const originalCompare = app._compare.bind(app)
  let fullCompares = 0
  app._compare = async (...args) => {
    fullCompares += 1
    return originalCompare(...args)
  }
  let targetedResult
  try {
    targetedResult = await callRoute('POST', '/api/remote-workspace-sync/sync', {
      body: { workspaceId, direction: 'push', dryRun: true, paths: ['targeted-only.txt'] },
    })
  } finally {
    app._compare = originalCompare
  }
  assert.equal(fullCompares, 0, 'sync(paths) must use per-path stat/hash, not a full tree compare')
  assert.equal(targetedResult.json.ok, true, JSON.stringify(targetedResult.json))
  assert.deepEqual(targetedResult.json.value.requestedPaths, ['targeted-only.txt'])
  assert.equal(targetedResult.json.value.selected, 1)
  assert.equal(targetedResult.json.value.plan.summary.total, 1)
  assert.equal(targetedResult.json.value.perf, null, 'targeted compare reports no full-scan perf block')
  assert.equal(typeof targetedResult.json.value.operationId, 'string')
  assert.equal(targetedResult.json.value.aborted, false)

  result = await callRoute('POST', '/api/remote-workspace-sync/sync', {
    body: { workspaceId, direction: 'push', dryRun: false, paths: ['targeted-only.txt'] },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  const syncValue = result.json.value
  assert.equal(typeof syncValue.operationId, 'string')
  assert.equal(syncValue.aborted, false)
  assert.ok(syncValue.partial && typeof syncValue.partial.applied === 'number', 'non-dry sync must return partial')
  assert.ok(Array.isArray(syncValue.partial.failed))
  assert.ok(Array.isArray(syncValue.partial.warnings))
  assert.ok('backupDir' in syncValue.partial)
  assert.equal(syncValue.result.ok, true)
  assert.equal(syncValue.result.applied, 1)
  assert.equal(await readFile(path.join(remoteRoot, 'targeted-only.txt'), 'utf8'), 'targeted payload')
  await rm(path.join(workspaceRoot, 'targeted-only.txt'), { force: true })
  await rm(path.join(remoteRoot, 'targeted-only.txt'), { force: true })

  /* ------------------------------------------------------------------ */
  /* 24. agent tool contract (E): hunks/offset/truncation/pagination     */
  /* ------------------------------------------------------------------ */

  // (a) remote_file_diff: hunks only by default, includeText opt-in.
  await writeFile(path.join(workspaceRoot, 'tool-diff.txt'), 'same one\nlocal middle\nsame two\nsame three\n')
  await writeFile(path.join(remoteRoot, 'tool-diff.txt'), 'same one\nremote middle\nsame two\nsame three\n')
  let toolOut = await callTool('remote_file_diff', { workspaceId, path: 'tool-diff.txt' })
  assert.equal(toolOut.ok, true)
  assert.ok(Array.isArray(toolOut.hunks) && toolOut.hunks.length >= 1)
  assert.equal(toolOut.includeText, false)
  assert.equal(toolOut.localText, undefined, 'remote_file_diff must not return localText by default')
  assert.equal(toolOut.remoteText, undefined)
  assert.ok(toolOut.hunks.every((hunk) => typeof hunk.header === 'string' && Array.isArray(hunk.lines)))
  const hunkTexts = toolOut.hunks.flatMap((hunk) => hunk.lines.map((line) => line.text))
  assert.ok(hunkTexts.includes('local middle'))
  assert.ok(hunkTexts.includes('remote middle'))
  assert.ok(hunkTexts.includes('same one'), 'hunks keep ±3 lines of context')
  assert.ok(toolOut.stats.added >= 1 && toolOut.stats.removed >= 1)
  assert.ok(toolOut.summary.includes('改动块'))
  assert.equal(toolOut.maxHunkLines, 200)
  toolOut = await callTool('remote_file_diff', { workspaceId, path: 'tool-diff.txt', includeText: true })
  assert.equal(typeof toolOut.localText, 'string')
  assert.ok(toolOut.localText.includes('local middle'))
  assert.ok(toolOut.remoteText.includes('remote middle'))
  toolOut = await callTool('remote_file_diff', { workspaceId, path: 'tool-diff.txt', maxHunkLines: 2 })
  assert.equal(toolOut.maxHunkLines, 2)
  assert.equal(toolOut.hunksTruncated, true)
  assert.ok(toolOut.summary.includes('已截断'))

  // (b) remote_read: default 64 KiB window + offset/nextOffset paging.
  await writeFile(path.join(remoteRoot, 'tool-read.txt'), 'abcdefghij')
  toolOut = await callTool('remote_read', { workspaceId, path: 'tool-read.txt', maxBytes: 4 })
  assert.equal(toolOut.content, 'abcd')
  assert.equal(toolOut.totalSize, 10)
  assert.equal(toolOut.returnedBytes, 4)
  assert.equal(toolOut.truncated, true)
  assert.equal(toolOut.nextOffset, 4)
  assert.ok(toolOut.summary.includes('offset=4'))
  toolOut = await callTool('remote_read', { workspaceId, path: 'tool-read.txt', offset: 8, maxBytes: 4 })
  assert.equal(toolOut.content, 'ij')
  assert.equal(toolOut.offset, 8)
  assert.equal(toolOut.returnedBytes, 2)
  assert.equal(toolOut.truncated, false)
  assert.equal(toolOut.nextOffset, null)
  toolOut = await callTool('remote_read', { workspaceId, path: 'tool-read.txt' })
  assert.equal(toolOut.content, 'abcdefghij')
  assert.equal(toolOut.truncated, false)
  assert.equal(toolOut.nextOffset, null)
  // Default window is 64 KiB, and the next page reaches EOF.
  const bigReadText = 'b'.repeat(70000)
  await writeFile(path.join(remoteRoot, 'tool-big-read.txt'), bigReadText)
  toolOut = await callTool('remote_read', { workspaceId, path: 'tool-big-read.txt' })
  assert.equal(toolOut.totalSize, 70000)
  assert.equal(toolOut.returnedBytes, 65536, 'remote_read must default to a 64 KiB window')
  assert.equal(toolOut.content.length, 65536)
  assert.equal(toolOut.truncated, true)
  assert.equal(toolOut.nextOffset, 65536)
  toolOut = await callTool('remote_read', { workspaceId, path: 'tool-big-read.txt', offset: 65536 })
  assert.equal(toolOut.returnedBytes, 70000 - 65536)
  assert.equal(toolOut.truncated, false)
  assert.equal(toolOut.nextOffset, null)
  // Left in place: the fixture's SFTP server may still hold the handle on
  // Windows for a few ms; the temp directory is removed after the fixture stops.

  // (c) remote_exec: head 60% + tail 40% truncation.
  toolOut = await callTool('remote_exec', { workspaceId, command: 'echo hi' })
  assert.equal(toolOut.code, 0)
  assert.ok(toolOut.stdout.includes('hi'))
  assert.equal(toolOut.truncated, false)
  let bigExec = null
  for (const command of [
    'node -e "process.stdout.write(\'x\'.repeat(200000))"',
    'awk \'BEGIN{for(i=0;i<5000;i++)print "abcdefghij"}\'',
  ]) {
    bigExec = await callTool('remote_exec', { workspaceId, command, maxOutputBytes: 8192 })
    if (bigExec.code === 0 && bigExec.stdoutBytes > 8192) break
  }
  assert.equal(bigExec.code, 0, `large-output command failed: ${bigExec.stderr}`)
  assert.equal(bigExec.stdoutTruncated, true)
  assert.equal(bigExec.truncated, true)
  assert.ok(bigExec.stdoutBytes > 8192)
  assert.ok(bigExec.stdout.length < bigExec.stdoutBytes, 'truncated stdout must be smaller than the original')
  assert.ok(bigExec.stdout.includes('输出过长'))
  assert.ok(bigExec.maxOutputBytes === 8192)

  // (d) remote_list: dirs-first pagination with totals.
  const toolListDir = path.join(remoteRoot, 'tool-list')
  await mkdir(toolListDir, { recursive: true })
  for (let index = 1; index <= 5; index += 1) await mkdir(path.join(toolListDir, `d${index}`), { recursive: true })
  for (let index = 1; index <= 7; index += 1) await writeFile(path.join(toolListDir, `f${index}.txt`), `f${index}`)
  toolOut = await callTool('remote_list', { workspaceId, path: 'tool-list', limit: 3 })
  assert.equal(toolOut.totalDirs, 5)
  assert.equal(toolOut.totalFiles, 7)
  assert.equal(toolOut.returned, 3)
  assert.equal(toolOut.nextOffset, 3)
  assert.equal(toolOut.dirs.length, 3)
  assert.equal(toolOut.files.length, 0)
  toolOut = await callTool('remote_list', { workspaceId, path: 'tool-list', offset: 4, limit: 5 })
  assert.equal(toolOut.dirs.length, 1)
  assert.equal(toolOut.files.length, 4)
  assert.equal(toolOut.returned, 5)
  assert.equal(toolOut.nextOffset, 9)
  toolOut = await callTool('remote_list', { workspaceId, path: 'tool-list', offset: 9, limit: 100 })
  assert.equal(toolOut.returned, 3)
  assert.equal(toolOut.files.length, 3)
  assert.equal(toolOut.nextOffset, null)
  assert.equal(toolOut.truncated, false)
  toolOut = await callTool('remote_list', { workspaceId, path: 'tool-list', limit: 100 })
  assert.equal(toolOut.dirs.length, 5)
  assert.equal(toolOut.files.length, 7)
  assert.equal(toolOut.nextOffset, null)

  // Direct Host API also paginates dirs-first (used by the tool pass-through).
  const hostPage = await app.listRemote(workspaceId, 'tool-list', { offset: 4, limit: 5 })
  assert.equal(hostPage.totalDirs, 5)
  assert.equal(hostPage.totalFiles, 7)
  assert.equal(hostPage.totalItems, 12)
  assert.equal(hostPage.offset, 4)
  assert.equal(hostPage.limit, 5)
  assert.equal(hostPage.dirs.length, 1)
  assert.equal(hostPage.files.length, 4)
  assert.equal(hostPage.nextOffset, 9)
  assert.equal(hostPage.truncated, true)
  const hostLastPage = await app.listRemote(workspaceId, 'tool-list', { offset: 9, limit: 200 })
  assert.equal(hostLastPage.dirs.length, 0)
  assert.equal(hostLastPage.files.length, 3)
  assert.equal(hostLastPage.nextOffset, null)
  assert.equal(hostLastPage.truncated, false)

  // >200 entries: the tool must pass offset/limit through to the Host instead
  // of paginating a truncated 200-entry default page (contract E.4).
  const bigListDir = path.join(remoteRoot, 'tool-big-list')
  await mkdir(bigListDir, { recursive: true })
  for (let index = 1; index <= 3; index += 1) await mkdir(path.join(bigListDir, `d${index}`), { recursive: true })
  for (let index = 1; index <= 210; index += 1) await writeFile(path.join(bigListDir, `f${index}.txt`), `f${index}`)
  toolOut = await callTool('remote_list', { workspaceId, path: 'tool-big-list', limit: 200 })
  assert.equal(toolOut.totalDirs, 3)
  assert.equal(toolOut.totalFiles, 210)
  assert.equal(toolOut.total, 213)
  assert.equal(toolOut.returned, 200)
  assert.equal(toolOut.dirs.length, 3)
  assert.equal(toolOut.files.length, 197)
  assert.equal(toolOut.nextOffset, 200)
  assert.equal(toolOut.truncated, true)
  toolOut = await callTool('remote_list', { workspaceId, path: 'tool-big-list', offset: 200, limit: 200 })
  assert.equal(toolOut.returned, 13)
  assert.equal(toolOut.dirs.length, 0)
  assert.equal(toolOut.files.length, 13)
  assert.equal(toolOut.nextOffset, null)
  assert.equal(toolOut.truncated, false)

  // (e) remote_diff: offset paging, zh-only plan descriptions, reason summary.
  toolOut = await callTool('remote_diff', { workspaceId, limit: 2, offset: 1, refresh: true })
  assert.equal(toolOut.offset, 1)
  assert.ok(toolOut.returned <= 2)
  assert.ok(toolOut.total >= 3)
  assert.ok(Array.isArray(toolOut.entries))
  assert.equal(toolOut.plans.push.description.en, undefined, 'tool plans must drop the en description')
  assert.equal(typeof toolOut.plans.push.description.zh, 'object')
  assert.ok(toolOut.summary.includes('共 '))
  assert.ok(toolOut.summary.includes('内容不同（已校验）'))
  assert.ok(toolOut.summary.includes('仅时间戳候选'))
  const offsetError = await toolError('remote_diff', { workspaceId, offset: 5000 })
  assert.match(offsetError.message, /^\[INVALID_ARGUMENT\] /)

  // (f) unified error formatting: [CODE] message。下一步：hint
  let toolFailure = await toolError('remote_read', { workspaceId, path: 'no-such-file-tool.txt' })
  assert.match(toolFailure.message, /^\[REMOTE_NOT_FOUND\] /)
  assert.ok(toolFailure.message.includes('下一步：'))
  assert.equal(toolFailure.code, 'REMOTE_NOT_FOUND')
  toolFailure = await toolError('remote_read', { workspaceId })
  assert.match(toolFailure.message, /^\[INVALID_ARGUMENT\] /)
  assert.ok(toolFailure.message.includes('下一步：'))
  await callRoute('POST', '/api/remote-workspace-sync/config', {
    body: { workspaceId, config: { allowExec: false } },
  })
  toolFailure = await toolError('remote_exec', { workspaceId, command: 'echo hi' })
  assert.match(toolFailure.message, /^\[EXEC_DISABLED\] /)
  assert.ok(toolFailure.message.includes('允许 AI 执行远程命令'))
  await callRoute('POST', '/api/remote-workspace-sync/config', {
    body: { workspaceId, config: { allowExec: true } },
  })

  // (g) remote_sync soft timeout: pending + operationId, still running.
  const originalStartSyncJob = app.startSyncJob.bind(app)
  let fakeJobInput = null
  app.startSyncJob = (input) => {
    fakeJobInput = input
    return { id: 'op_soft_timeout', promise: new Promise(() => {}) }
  }
  try {
    const waitStartedAt = Date.now()
    toolOut = await callTool('remote_sync', { workspaceId, direction: 'push', dryRun: true, waitMs: 1000 })
    assert.ok(Date.now() - waitStartedAt >= 4500, 'waitMs is clamped to the 5s minimum')
    assert.equal(toolOut.ok, true)
    assert.equal(toolOut.pending, true)
    assert.equal(toolOut.operationId, 'op_soft_timeout')
    assert.equal(toolOut.waitedMs, 5000)
    assert.ok(toolOut.summary.includes('仍在后台执行'))
    assert.ok(String(toolOut.hint).includes('remote_sync_status'))
    assert.equal(fakeJobInput.deleteExtras, undefined, 'omitted deleteExtras is left to the workspace config')
    assert.equal(fakeJobInput.paths, undefined)
    assert.equal(fakeJobInput.direction, 'push')
  } finally {
    app.startSyncJob = originalStartSyncJob
  }

  // (h) remote_sync_status: live operation + cancel + unknown id.
  const probeOperation = app._createOperation({ workspaceId, kind: 'compare' })
  try {
    toolOut = await callTool('remote_sync_status', { workspaceId })
    assert.equal(toolOut.ok, true)
    assert.ok(toolOut.operation && toolOut.operation.id === probeOperation.id)
    assert.equal(toolOut.finished, false, 'a live operation must report finished=false')
    assert.ok(toolOut.summary.includes('操作进行中'))
    assert.ok(String(toolOut.hint).includes('cancel'))
    toolOut = await callTool('remote_sync_status', { workspaceId, cancel: true })
    assert.equal(toolOut.cancelled, true)
    assert.equal(toolOut.operationId, probeOperation.id)
    assert.ok(toolOut.summary.includes('已取消操作'))
    assert.ok(toolOut.summary.includes('立即'), 'the summary must say cancellation is immediate, not boundary-deferred')
    assert.equal(probeOperation.cancelRequested, true)
    assert.equal(probeOperation.controller.signal.aborted, true)
  } finally {
    app._finishOperation(probeOperation)
  }
  const finishedInfo = await app.operationStatus({ operationId: probeOperation.id })
  assert.equal(finishedInfo.finished, true)
  toolOut = await callTool('remote_sync_status', { operationId: probeOperation.id })
  assert.equal(toolOut.operation.id, probeOperation.id)
  assert.equal(toolOut.finished, true, 'a settled operation must report finished=true')
  assert.ok(toolOut.summary.includes('操作已结束'), 'settled operation must not be reported as in-progress')
  assert.equal(toolOut.hint, undefined, 'a settled operation must not suggest cancel/retry')
  toolOut = await callTool('remote_sync_status', { operationId: 'op_does_not_exist' })
  assert.equal(toolOut.operation, null)
  assert.ok(toolOut.summary.includes('没有找到操作'))
  toolOut = await callTool('remote_status', { workspaceId })
  assert.equal(toolOut.ok, true)
  assert.ok(toolOut.summary.includes('已配置远程'))
  assert.ok(Array.isArray(toolOut.active))
  assert.equal(toolOut.autoSyncHealth.state, 'off')

  /* ------------------------------------------------------------------ */
  /* 25. resolve-files: 100 batch cap reported via skipped[] (no silent) */
  /* ------------------------------------------------------------------ */

  await writeFile(path.join(workspaceRoot, 'pairs', 'c.txt'), 'local c')
  await writeFile(path.join(remoteRoot, 'pairs', 'c.txt'), 'remote c')
  result = await callRoute('POST', '/api/remote-workspace-sync/resolve-files', {
    body: { workspaceId, paths: ['pairs/c.txt', 'missing-both.txt'], direction: 'push' },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.total, 2)
  assert.equal(result.json.value.requested, 2)
  assert.equal(result.json.value.resolved, 1)
  assert.equal(result.json.value.failed.length, 1)
  assert.equal(result.json.value.failed[0].path, 'missing-both.txt')
  assert.equal(result.json.value.failed[0].code, 'FILE_NOT_FOUND')
  assert.deepEqual(result.json.value.skipped, [])
  assert.equal(await readFile(path.join(remoteRoot, 'pairs', 'c.txt'), 'utf8'), 'local c')
  // Invalid, duplicate and over-limit inputs are reported instead of dropped.
  result = await callRoute('POST', '/api/remote-workspace-sync/resolve-files', {
    body: { workspaceId, paths: ['pairs/c.txt', 'pairs/c.txt', '', '../evil'], direction: 'push' },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.requested, 4)
  assert.equal(result.json.value.total, 1)
  assert.equal(result.json.value.resolved, 1)
  assert.equal(result.json.value.skipped.length, 3)
  assert.deepEqual(
    result.json.value.skipped.map((item) => item.reason).sort(),
    ['duplicate', 'invalid', 'invalid-path'],
  )
  const manyPaths = Array.from({ length: 105 }, (_, index) => `missing-batch-${index}.txt`)
  result = await callRoute('POST', '/api/remote-workspace-sync/resolve-files', {
    body: { workspaceId, paths: manyPaths, direction: 'push' },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.requested, 105)
  assert.equal(result.json.value.total, 105, 'unique valid paths are counted even when the batch is capped')
  assert.equal(result.json.value.resolved, 0)
  assert.equal(result.json.value.failed.length, 100, 'Host caps execution at 100 paths per call')
  assert.equal(result.json.value.skipped.length, 5)
  assert.ok(result.json.value.skipped.every((item) => item.reason === 'batch-limit-exceeded'))

  /* ------------------------------------------------------------------ */
  /* 26. cancelOperation: POST /sync/cancel aborts a running manual sync */
  /* ------------------------------------------------------------------ */

  workspaces.push(workspace2) // expose the second workspace from here on
  result = await callRoute('POST', '/api/remote-workspace-sync/config', {
    body: {
      workspaceId: workspaceId2,
      config: { serverId, remoteDir: remoteRoot2, excludes: ['.git'], autoSync: false, backup: false },
    },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.configured, true)
  for (let index = 0; index < 300; index += 1) {
    await writeFile(path.join(workspaceRoot2, `cancel-${index}.txt`), `payload ${index}`)
  }
  const job = app.startSyncJob({ workspaceId: workspaceId2, direction: 'push', dryRun: false })
  assert.equal(typeof job.id, 'string')
  assert.equal(typeof job.promise.then, 'function')
  const sawActive = await waitFor(async () => {
    const status = await app.status({ workspaceId: workspaceId2 })
    return status.active.some((operation) => operation.kind === 'manual-sync')
  }, 5000, 20)
  assert.equal(sawActive, true, 'manual sync should stay active long enough to cancel')
  result = await callRoute('POST', '/api/remote-workspace-sync/sync/cancel', {
    body: { workspaceId: workspaceId2 },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.cancelled, true)
  assert.equal(result.json.value.operationId, job.id)
  let cancelledSync = null
  try {
    cancelledSync = await job.promise
  } catch (error) {
    // Aborting during the compare phase rejects the job; aborting during apply
    // resolves with the partial result. Both are valid cancellation outcomes.
    assert.equal(error.code, 'ABORTED', `unexpected cancel error: ${error.code}`)
  }
  if (cancelledSync) {
    assert.equal(cancelledSync.ok, false)
    assert.equal(cancelledSync.aborted, true)
    assert.ok(cancelledSync.partial && typeof cancelledSync.partial.applied === 'number')
    assert.ok(cancelledSync.partial.applied < 300, 'cancel must stop before the whole batch is applied')
    assert.equal(cancelledSync.operationId, job.id)
  }
  const statusAfterCancel = await app.status({ workspaceId: workspaceId2 })
  assert.equal(statusAfterCancel.lastSync.aborted, true, 'status.lastSync must record the aborted run')
  assert.equal(statusAfterCancel.lastSync.ok, false)
  assert.equal(statusAfterCancel.active.length, 0)
  assert.ok(
    statusAfterCancel.activity.some(
      (item) => item.text.includes('手动同步') && (item.text.includes('已取消') || item.text.includes('失败')),
    ),
    'cancellation must be visible in activity',
  )
  assert.deepEqual(app.cancelOperation(workspaceId2), { cancelled: false })

  /* ------------------------------------------------------------------ */
  /* 27. auto-sync health: stopped -> degraded after a failed batch      */
  /* ------------------------------------------------------------------ */

  result = await callRoute('POST', '/api/remote-workspace-sync/auto-sync', {
    body: { workspaceId: workspaceId2, enabled: true, autoSyncDeletes: false },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(result.json.value.config.autoSync, true)
  assert.equal(await waitFor(async () => app.watchers.has(workspaceId2), 5000), true)
  let health = (await app.status({ workspaceId: workspaceId2 })).autoSyncHealth
  assert.equal(health.state, 'active')
  // Configured-on but watcher missing => stopped (B contract).
  app.stopWatcher(workspaceId2)
  health = (await app.status({ workspaceId: workspaceId2 })).autoSyncHealth
  assert.equal(health.state, 'stopped')
  assert.equal((await app.status({ workspaceId: workspaceId2 })).watching, false)
  result = await callRoute('POST', '/api/remote-workspace-sync/auto-sync', {
    body: { workspaceId: workspaceId2, enabled: false },
  })
  assert.equal(result.json.ok, true)
  // Re-enable and force a batch failure by stopping the SSH fixture.
  result = await callRoute('POST', '/api/remote-workspace-sync/auto-sync', {
    body: { workspaceId: workspaceId2, enabled: true, autoSyncDeletes: false },
  })
  assert.equal(result.json.ok, true)
  assert.equal(await waitFor(async () => app.watchers.has(workspaceId2), 5000), true)
  await fixture.stop()
  await writeFile(path.join(workspaceRoot2, 'degraded.txt'), 'trigger a failing auto-sync batch')
  const degraded = await waitFor(async () => {
    const status = await app.status({ workspaceId: workspaceId2 })
    return status.autoSyncHealth.state === 'degraded' && status.autoSyncHealth.consecutiveFailures >= 1
  }, 20000, 100)
  const degradedStatus = await app.status({ workspaceId: workspaceId2 })
  assert.equal(degraded, true, `auto-sync failure not recorded: ${JSON.stringify(degradedStatus.autoSyncHealth)}`)
  assert.equal(degradedStatus.autoSyncHealth.state, 'degraded')
  assert.ok(degradedStatus.autoSyncHealth.consecutiveFailures >= 1)
  assert.ok(
    typeof degradedStatus.autoSyncHealth.lastError === 'string' && degradedStatus.autoSyncHealth.lastError.length > 0,
  )
  assert.ok(Number.isFinite(degradedStatus.autoSyncHealth.lastRunAt))
  assert.ok(degradedStatus.lastAutoSync.failed.length >= 1)
  assert.ok(degradedStatus.lastAutoSync.errors.length >= 1)
  assert.ok(degradedStatus.activity.some((item) => item.text.includes('自动同步失败')))
  toolOut = await callTool('remote_status', { workspaceId: workspaceId2 })
  assert.ok(toolOut.summary.includes('自动同步异常'), toolOut.summary)
  assert.ok(toolOut.summary.includes('连续失败'))
  assert.equal(toolOut.autoSyncHealth.state, 'degraded')
  result = await callRoute('POST', '/api/remote-workspace-sync/auto-sync', {
    body: { workspaceId: workspaceId2, enabled: false },
  })
  assert.equal(result.json.ok, true)
  assert.equal(app.watchers.has(workspaceId2), false)
  await rm(path.join(workspaceRoot2, 'degraded.txt'), { force: true })
  // A file whose push failed stays queued (it is not on the remote yet) and
  // stopWatcher moved it into the recovered queue. This section is only about
  // the files it queues itself below, so drop the leftover here.
  app.recoveredPending.delete(workspaceId2)

  // A stale watcher-start error persisted from before an upgrade must clear
  // as soon as the watcher actually runs again.
  app.autoSyncHealth.set(workspaceId2, {
    lastRunAt: null,
    lastSuccessAt: null,
    consecutiveFailures: 3,
    lastError: '无法监听工作区变化: The "path" argument must be of type string. Received undefined',
  })
  result = await callRoute('POST', '/api/remote-workspace-sync/auto-sync', {
    body: { workspaceId: workspaceId2, enabled: true, autoSyncDeletes: false },
  })
  assert.equal(result.json.ok, true, JSON.stringify(result.json))
  assert.equal(await waitFor(async () => app.watchers.has(workspaceId2), 5000), true)
  health = (await app.status({ workspaceId: workspaceId2 })).autoSyncHealth
  assert.equal(health.state, 'active')
  assert.equal(health.lastError, null)
  assert.equal(health.consecutiveFailures, 0)
  result = await callRoute('POST', '/api/remote-workspace-sync/auto-sync', {
    body: { workspaceId: workspaceId2, enabled: false },
  })
  assert.equal(result.json.ok, true)
  assert.equal(app.watchers.has(workspaceId2), false)

  /* ------------------------------------------------------------------ */
  /* 28. startup check: off switch, diffCache reuse, mtime filter, fail   */
  /* ------------------------------------------------------------------ */

  // (a) startupCheck=false: no compare, no record, no notice.
  result = await callRoute('POST', '/api/remote-workspace-sync/config', {
    body: { workspaceId: workspaceId2, config: { startupCheck: false } },
  })
  assert.equal(result.json.value.config.startupCheck, false)
  app.lastStartupChecks.delete(workspaceId2)
  app.diffCache.delete(workspaceId2)
  const injectedOff = []
  const agentOff = {
    id: 'agent-startup-off',
    session: { id: 'session-startup-off', header: { cwd: workspaceRoot2 } },
    inject: (message) => injectedOff.push(message),
  }
  await app.checkAgentWorkspace(agentOff)
  assert.equal(injectedOff.length, 0)
  assert.equal(app.lastStartupChecks.get(workspaceId2), undefined, 'startupCheck=false must skip the check entirely')

  // (b) Fresh diffCache reused; only real differences are injected.
  result = await callRoute('POST', '/api/remote-workspace-sync/config', {
    body: { workspaceId: workspaceId2, config: { startupCheck: true } },
  })
  assert.equal(result.json.value.config.startupCheck, true)
  const cachedEntries = [
    { path: 'cached-local-only.txt', kind: 'local-only', localType: 'file', localSize: 5, localMtimeMs: 1 },
    {
      path: 'cached-content.txt',
      kind: 'different',
      reason: 'content',
      localType: 'file',
      remoteType: 'file',
      localSize: 5,
      remoteSize: 6,
      localMtimeMs: 1,
      remoteMtimeMs: 2,
    },
    { path: 'cached-conflict', kind: 'type-mismatch', localType: 'file', remoteType: 'dir', localSize: 5, remoteSize: 0 },
    {
      path: 'cached-mtime.txt',
      kind: 'different',
      reason: 'mtime',
      localType: 'file',
      remoteType: 'file',
      localSize: 5,
      remoteSize: 5,
      localMtimeMs: 1,
      remoteMtimeMs: 2,
    },
    {
      path: 'cached-unverified.txt',
      kind: 'different',
      reason: 'mtime',
      hashUnavailable: true,
      localType: 'file',
      remoteType: 'file',
      localSize: 5,
      remoteSize: 5,
      localMtimeMs: 1,
      remoteMtimeMs: 2,
    },
  ]
  const cachedStats = {
    localOnly: 1,
    remoteOnly: 0,
    different: 3,
    typeMismatch: 1,
    sameFiles: 0,
    sameDirs: 0,
    localOnlyDirs: 0,
    remoteOnlyDirs: 0,
    localFiles: 1,
    remoteFiles: 0,
  }
  const cacheAt = Date.now()
  app.diffCache.set(workspaceId2, { at: cacheAt, entries: cachedEntries, stats: cachedStats, warnings: [], perf: null })
  app.lastStartupChecks.delete(workspaceId2)
  const injectedCached = []
  const agentCached = {
    id: 'agent-startup-cached',
    session: { id: 'session-startup-cached', header: { cwd: workspaceRoot2 } },
    inject: (message) => injectedCached.push(message),
  }
  await app.checkAgentWorkspace(agentCached)
  assert.equal(injectedCached.length, 1, 'real differences from a fresh diffCache must inject one notice')
  const cachedText = injectedCached[0].content[0].text
  assert.ok(cachedText.includes('cached-local-only.txt'))
  assert.ok(cachedText.includes('cached-content.txt'))
  assert.ok(cachedText.includes('cached-conflict'))
  assert.ok(!cachedText.includes('cached-mtime.txt'), 'pure mtime candidates must not be listed')
  assert.ok(!cachedText.includes('cached-unverified.txt'), 'hashUnavailable entries must not be listed')
  assert.ok(cachedText.includes('仅时间戳'), 'notice must mention unverified mtime candidates')
  assert.ok(cachedText.includes('不要强制调用 ask_user_question'))
  const cachedRecord = app.lastStartupChecks.get(workspaceId2)
  assert.equal(cachedRecord.ok, true)
  assert.equal(cachedRecord.reusedCache, true)
  assert.equal(cachedRecord.cachedAt, cacheAt)
  assert.equal(cachedRecord.realDifferences, 3)
  assert.equal(cachedRecord.mtimeCandidates, 2)
  const cachedNotice = app.lastNotices.get(workspaceId2)
  assert.equal(cachedNotice.injected, true)
  assert.equal(cachedNotice.real, 3)
  assert.equal(cachedNotice.mtimeCandidates, 2)

  // (c) Pure-mtime cache: no injection, counts recorded only.
  app.lastStartupChecks.delete(workspaceId2)
  app.diffCache.set(workspaceId2, {
    at: Date.now(),
    entries: cachedEntries.filter((entry) => entry.reason === 'mtime'),
    stats: { ...cachedStats, localOnly: 0, different: 2, typeMismatch: 0 },
    warnings: [],
    perf: null,
  })
  const injectedMtime = []
  const agentMtime = {
    id: 'agent-startup-mtime',
    session: { id: 'session-startup-mtime', header: { cwd: workspaceRoot2 } },
    inject: (message) => injectedMtime.push(message),
  }
  await app.checkAgentWorkspace(agentMtime)
  assert.equal(injectedMtime.length, 0, 'pure mtime candidates must not inject a notice')
  const mtimeRecord = app.lastStartupChecks.get(workspaceId2)
  assert.equal(mtimeRecord.ok, true)
  assert.equal(mtimeRecord.realDifferences, 0)
  assert.equal(mtimeRecord.mtimeCandidates, 2)
  const mtimeNotice = app.lastNotices.get(workspaceId2)
  assert.equal(mtimeNotice.injected, false)
  assert.equal(mtimeNotice.real, 0)
  assert.ok(mtimeNotice.summary.includes('时间戳候选'))

  // (d) Failure is recorded in lastStartupCheck + activity (fixture is down).
  app.diffCache.delete(workspaceId2)
  app.lastStartupChecks.delete(workspaceId2)
  await app.invalidateConnection(workspaceId2).catch(() => {})
  const agentFail = {
    id: 'agent-startup-fail',
    session: { id: 'session-startup-fail', header: { cwd: workspaceRoot2 } },
    inject: (message) => injectedCached.push(message),
  }
  await app.checkAgentWorkspace(agentFail)
  const failRecord = app.lastStartupChecks.get(workspaceId2)
  assert.ok(failRecord && typeof failRecord === 'object', 'failed startup check must be recorded')
  assert.equal(failRecord.ok, false)
  assert.equal(failRecord.cancelled, false)
  assert.ok(failRecord.error && failRecord.error.length > 0)
  assert.equal(
    (failRecord.error.match(/SSH 连接失败/g) || []).length,
    1,
    'failure message prefix must not be duplicated (P3-1 fix)',
  )
  assert.equal(failRecord.comparedEntries, 0)
  const failStatus = await app.status({ workspaceId: workspaceId2 })
  assert.equal(failStatus.lastStartupCheck.ok, false)
  assert.ok(
    failStatus.activity.some((item) => item.text.includes('会话启动检测失败')),
    'startup check failure must be visible in activity',
  )

  /* ---------------------------------------------------------------- */
  /* v1.2 B3: runtime state persistence + watcher recovery            */
  /* ---------------------------------------------------------------- */

  const stateFile = path.join(process.env.DSH_HOME, 'remote-workspace-sync', 'state.json')

  // (a) Round trip: last sync result + auto-sync health survive a restart.
  app.stateLoaded = true
  app._setLastSyncResult(workspaceId2, {
    id: 'op-state-1',
    ok: true,
    aborted: false,
    at: Date.now(),
    direction: 'push',
    applied: 3,
    failed: [],
    warnings: [],
    backupDir: '/srv/app/.dsh-remote-sync-backup/2026-01-01T00-00-00-000Z',
  })
  app._recordAutoSyncFailure(workspaceId2, new Error('状态持久化测试'))
  await app.stateStore.flush()
  const persisted = JSON.parse(await readFile(stateFile, 'utf8'))
  assert.equal(persisted.version, 1)
  assert.equal(persisted.workspaces[workspaceId2].lastSync.applied, 3)
  assert.ok(
    persisted.workspaces[workspaceId2].health.consecutiveFailures >= 1,
    'auto-sync health must be persisted',
  )
  assert.equal(persisted.workspaces[workspaceId2].health.lastError, '状态持久化测试')

  const restarted = new RemoteSyncApp(ctx, {})
  await restarted.hydrateState()
  assert.equal(restarted.lastSyncResults.get(workspaceId2).applied, 3, 'last sync result must survive a restart')
  assert.ok(
    restarted.autoSyncHealth.get(workspaceId2).consecutiveFailures >= 1,
    'health must survive a restart',
  )
  assert.equal(
    restarted.snapshotState().workspaces[workspaceId2].lastSync.backupDir,
    '/srv/app/.dsh-remote-sync-backup/2026-01-01T00-00-00-000Z',
  )
  restarted.dispose()
  await restarted.stateStore.flush()

  // (b) A corrupt state file is renamed, never silently overwritten.
  await writeFile(stateFile, '{ not json at all', 'utf8')
  const afterCorrupt = new RemoteSyncApp(ctx, {})
  await afterCorrupt.hydrateState()
  assert.deepEqual(afterCorrupt.lastSyncResults.size, 0, 'corrupt state must load as empty state')
  const corruptNames = (await readdir(path.dirname(stateFile))).filter((name) => name.includes('.corrupt-'))
  assert.equal(corruptNames.length, 1, 'the corrupt file must be kept for inspection')
  afterCorrupt.dispose()
  await afterCorrupt.stateStore.flush()

  // (c) A leftover inProgress marker means the Host died mid-operation.
  await writeFile(
    stateFile,
    JSON.stringify({
      version: 1,
      updatedAt: Date.now(),
      workspaces: {
        [workspaceId2]: {
          lastSync: { id: 'op-crashed', ok: true, aborted: false, at: Date.now(), direction: 'push', applied: 7 },
          health: null,
          lastStartupCheckAt: 0,
          needsReconcile: false,
          pending: [],
        },
      },
      inProgress: { workspaceId: workspaceId2, kind: 'manual-sync', direction: 'push', phase: 'apply', startedAt: Date.now() - 5000 },
    }),
    'utf8',
  )
  const crashed = new RemoteSyncApp(ctx, {})
  await crashed.hydrateState()
  const crashedRecord = crashed.lastSyncResults.get(workspaceId2)
  assert.equal(crashedRecord.interrupted, true, 'an interrupted operation must be flagged')
  assert.equal(crashedRecord.ok, false)
  assert.equal(crashedRecord.applied, 7, 'the previous counters are kept')
  assert.equal(crashed.reconcileNeeded.has(workspaceId2), true, 'interrupted workspaces need a reconcile')
  assert.equal(crashed.snapshotState().inProgress, null, 'the stale marker must be cleared')
  crashed.dispose()
  await crashed.stateStore.flush()

  // (d) Unapplied watcher changes survive stopWatcher and are persisted.
  const fakeWatcherState = {
    workspaceId: workspaceId2,
    watcher: { close() {} },
    pending: new Set(['queued-a.txt', 'queued-b.txt']),
    timer: null,
    firstEventAt: 0,
    lastEventAt: 0,
    flushing: false,
    flushQueued: false,
    cancelled: false,
    retryAt: 0,
    consecutiveFailures: 0,
  }
  app.watchers.set(workspaceId2, fakeWatcherState)
  app.stopWatcher(workspaceId2)
  assert.deepEqual(
    app.recoveredPending.get(workspaceId2)?.sort(),
    ['queued-a.txt', 'queued-b.txt'],
    'stopWatcher must keep unapplied changes',
  )
  assert.deepEqual(app._pendingPaths(workspaceId2).sort(), ['queued-a.txt', 'queued-b.txt'])
  await app.stateStore.flush()
  const pendingState = JSON.parse(await readFile(stateFile, 'utf8'))
  assert.deepEqual(
    pendingState.workspaces[workspaceId2].pending.sort(),
    ['queued-a.txt', 'queued-b.txt'],
    'pending changes must be written to state.json',
  )
  // A new path merges into the recovered queue while no watcher is running.
  app._enqueueWatcherPaths(workspaceId2, ['queued-c.txt', 'queued-a.txt'])
  assert.deepEqual(
    app._pendingPaths(workspaceId2).sort(),
    ['queued-a.txt', 'queued-b.txt', 'queued-c.txt'],
    'recovered changes must merge without duplicates',
  )
  app.recoveredPending.delete(workspaceId2)

  // (e) Empty watcher events mark the workspace for reconcile instead of vanishing.
  app.reconcileNeeded.delete(workspaceId2)
  app._markNeedsReconcile(workspaceId2, '测试')
  assert.equal(app.reconcileNeeded.has(workspaceId2), true)
  assert.ok(
    (app.activity.get(workspaceId2) || []).some((item) => item.text.includes('重新对账')),
    'a reconcile marker must be visible in the activity log',
  )
  app.reconcileNeeded.delete(workspaceId2)

  /* ---------------------------------------------------------------- */
  /* v1.2 A1/C2: plan口径 follows the workspace default + incomplete   */
  /* ---------------------------------------------------------------- */

  const viewEntries = [
    { path: 'remote-only.txt', kind: 'remote-only', remoteType: 'file', remoteSize: 12 },
    { path: 'local-only.txt', kind: 'local-only', localType: 'file', localSize: 5 },
  ]
  const fullView = {
    workspaceId,
    workspacePath: workspaceRoot,
    remoteDir: '/srv/app',
    at: Date.now(),
    entries: viewEntries,
    stats: {},
    warnings: [],
    perf: null,
  }
  const defaultView = app._diffView(fullView, { manualDeleteExtras: false, backup: true })
  assert.equal(defaultView.deleteExtrasAssumed, false, 'the view must disclose the assumed delete setting')
  assert.equal(defaultView.plans.push.summary.delete, 0, 'manualDeleteExtras=false must not plan deletes')
  assert.equal(defaultView.plans.pull.summary.delete, 0)
  assert.ok(defaultView.plans.push.summary.skip >= 1)
  const deletesView = app._diffView(fullView, { manualDeleteExtras: true, backup: true })
  assert.equal(deletesView.deleteExtrasAssumed, true)
  assert.ok(deletesView.plans.push.summary.delete >= 1, 'manualDeleteExtras=true still plans deletes')
  const incompleteView = app._diffView({ ...fullView, scanIncomplete: true }, { manualDeleteExtras: true, backup: true })
  assert.equal(incompleteView.scanIncomplete, true)
  assert.equal(incompleteView.plans.push.summary.delete, 0, 'an incomplete scan must block deletes even with deleteExtras=true')
  assert.ok(incompleteView.plans.push.summary.blockedDeletes >= 1)

  // (f) An incomplete scan also blocks deletes in a real manual sync run.
  {
    const originalCompare = app._compare
    const originalEffective = app._effectiveFor
    app._compare = async () => ({
      workspaceId,
      workspacePath: workspaceRoot,
      remoteDir: '/srv/app',
      entries: viewEntries,
      stats: {},
      warnings: [],
      perf: null,
      scanIncomplete: true,
    })
    app._effectiveFor = async () => ({
      config: { remoteDir: '/srv/app', backup: true, manualDeleteExtras: true },
      workspaceConfig: { remoteDir: '/srv/app', backup: true, manualDeleteExtras: true, excludes: [] },
    })
    const operation = app._createOperation({ workspaceId, kind: 'manual-sync', direction: 'push' })
    try {
      const preview = await app._executeManualSync(operation, { deleteExtras: true }, { workspaceId, workspacePath: workspaceRoot }, [], 'push', undefined)
      assert.equal(preview.dryRun, true)
      assert.equal(preview.scanIncomplete, true, 'the sync result must expose scanIncomplete')
      assert.equal(preview.plan.summary.delete, 0, 'no delete may be planned from an incomplete scan')
      assert.equal(preview.blockedDeletes, 1, 'the blocked delete must be reported')
      assert.ok(
        preview.description.zh.lines.some((line) => line.includes('阻止删除')),
        'the Chinese plan copy must explain the blocked delete',
      )
    } finally {
      app._compare = originalCompare
      app._effectiveFor = originalEffective
      app._finishOperation(operation)
    }
  }

  /* ---------------------------------------------------------------- */
  /* v1.2 C1/C3: tool result semantics + SFTP status normalization     */
  /* ---------------------------------------------------------------- */

  // (g) A partially failed sync must not be reported as ok.
  {
    const originalStartSyncJob = app.startSyncJob
    app.startSyncJob = () => ({
      id: 'op-partial-1',
      promise: Promise.resolve({
        dryRun: false,
        operationId: 'op-partial-1',
        aborted: false,
        direction: 'push',
        workspaceId,
        applied: 1,
        failed: [{ path: 'locked.txt', kind: 'delete', code: 'BACKUP_FAILED', error: '备份失败，已跳过该操作' }],
        warnings: [],
        backedUp: 0,
        backupDir: null,
        plan: { direction: 'push', deleteExtras: true, backup: true, summary: { delete: 1, create: 0, overwrite: 1 }, actions: [] },
        result: { ok: false, aborted: false, applied: 1, failed: [{ path: 'locked.txt', kind: 'delete', code: 'BACKUP_FAILED', error: '备份失败，已跳过该操作' }], warnings: [], backedUp: 0, backupDir: null },
      }),
    })
    try {
      const partial = await callTool('remote_sync', { workspaceId, direction: 'push', dryRun: false })
      assert.equal(partial.ok, false, 'a sync with failed items must not report ok:true (C1)')
      assert.ok(partial.summary.includes('失败'), 'the summary must state the failure')
      assert.ok(String(partial.hint || '').includes('失败'), 'a failure hint must be returned')
    } finally {
      app.startSyncJob = originalStartSyncJob
    }
  }

  // (h) ssh2 reports SFTP failures as numeric codes; they must map to hints.
  {
    const originalDiff = app.diff
    app.diff = async () => {
      throw Object.assign(new Error('SFTP 写入失败'), { code: 3 })
    }
    try {
      const error = await toolError('remote_diff', { workspaceId })
      assert.equal(error.code, 'SFTP_PERMISSION_DENIED', 'numeric SSH_FX codes must be normalized (C3)')
      assert.equal(error.sftpCode, 3, 'the raw numeric code must stay available')
      assert.ok(error.message.startsWith('[SFTP_PERMISSION_DENIED]'), 'the message must carry the mapped code')
      assert.ok(error.message.includes('下一步：'), 'the error must keep the actionable hint')
    } finally {
      app.diff = originalDiff
    }
    const originalDiff2 = app.diff
    app.diff = async () => {
      throw Object.assign(new Error('未知 SFTP 故障'), { code: 99 })
    }
    try {
      const error = await toolError('remote_diff', { workspaceId })
      assert.equal(error.code, 'SFTP_FAILED', 'unknown numeric codes fall back to SFTP_FAILED (C3)')
    } finally {
      app.diff = originalDiff2
    }
  }

  console.log('app + routes + watcher + notice E2E: PASS')
} finally {
  app.dispose()
  await app.stateStore.flush().catch(() => {})
  await fixture.stop().catch(() => {})
  await rm(work, { recursive: true, force: true })
}

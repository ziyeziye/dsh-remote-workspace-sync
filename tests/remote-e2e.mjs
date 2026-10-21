/**
 * E2E test for lib/remote.js against the loopback SSH/SFTP fixture.
 * Covers: TOFU host key, password auth, test(), exec, SFTP read/write/list,
 * hashing, backup, unlink/rmdir, changed-host-key rejection + retrust, and bad
 * credentials.
 *
 * Run: node tests/remote-e2e.mjs
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const work = await mkdtemp(path.join(tmpdir(), 'rws-remote-'))
const dshHome = path.join(work, 'dsh-home')
process.env.DSH_HOME = dshHome

const { RemoteConnection, HostKeyChangedError, retrustHost } = await import('../lib/remote.js')
const { startFixtureServer } = await import('../fixtures/fixture-server.mjs')

const remoteRoot = path.join(work, 'remote-root')
const altHostKey = path.join(work, 'host_keys', 'alt_rsa')
let fixture = await startFixtureServer({ root: remoteRoot, idleTimeout: 600 })
const info = fixture.info
const config = {
  host: info.host,
  port: info.port,
  username: info.user,
  authType: 'password',
  keyPath: '',
  remoteDir: info.root,
  hostKeyPolicy: 'tofu',
  connectTimeoutMs: 20000,
  excludes: ['.git', 'node_modules', '.dsh-remote-sync-backup'],
  maxEntries: 5000,
}
const secrets = { password: info.password }

function connection(overrides = {}) {
  return new RemoteConnection({ ...config, ...overrides }, { ...secrets, ...(overrides.secrets || {}) })
}

try {
  // 1. test(): TOFU accepts the new host key and reports the OpenSSH fingerprint.
  let conn = connection()
  const testResult = await conn.test()
  assert.equal(testResult.ok, true)
  assert.equal(testResult.fingerprint, info.fingerprintSha256)
  assert.equal(testResult.hostKeyStatus, 'new')
  assert.equal(testResult.remoteDirExists, true)
  assert.equal(testResult.remoteDirIsDirectory, true)
  assert.equal(testResult.canWrite, true)
  assert.equal(testResult.host, info.host)

  // 2. SFTP write/read/stat/list/hash/backup/unlink/rmdir.
  await conn.writeFile('dir/hello.txt', Buffer.from('hello world'))
  assert.equal((await conn.readFile('dir/hello.txt')).toString('utf8'), 'hello world')
  const st = await conn.stat('dir/hello.txt')
  assert.equal(st.type, 'file')
  assert.equal(st.size, 11)
  const listing = await conn.listDirectory('')
  assert.ok(listing.dirs.some((entry) => entry.name === 'dir'))
  const tree = await conn.listTree({ excludes: ['.git'], maxEntries: 1000 })
  assert.ok(tree.entries.has('dir/hello.txt'))
  const hashes = await conn.hashFiles(['dir/hello.txt'])
  assert.equal(hashes.get('dir/hello.txt'), createHash('sha256').update('hello world').digest('hex'))
  const backupPath = await conn.backupFile('dir/hello.txt', `${info.root}/.dsh-remote-sync-backup/test-run`)
  assert.ok(backupPath.includes('.dsh-remote-sync-backup/test-run/dir/hello.txt'))
  assert.equal((await conn.readFile('.dsh-remote-sync-backup/test-run/dir/hello.txt')).toString('utf8'), 'hello world')

  // 3. Absolute remote-directory browser.
  const absListing = await conn.listDirectoryAbsolute(info.root)
  assert.equal(absListing.absolute, true)
  assert.ok(absListing.dirs.some((entry) => entry.name === 'dir'))
  assert.ok(absListing.files.every((entry) => entry.type === 'file'))
  const home = await conn.homeDir()
  assert.ok(home.startsWith('/'))

  // 4. exec with cwd = remote dir, stdout/stderr/exit code.
  const pwd = await conn.exec('pwd')
  assert.equal(pwd.code, 0)
  assert.equal(pwd.stdout.trim(), info.root)
  const split = await conn.exec('echo out; echo err >&2; exit 3')
  assert.equal(split.code, 3)
  assert.equal(split.stdout.trim(), 'out')
  assert.equal(split.stderr.trim(), 'err')

  // 5. Cleanup via SFTP.
  assert.equal(await conn.unlink('dir/hello.txt'), true)
  assert.equal(await conn.rmdir('dir'), true)
  assert.equal(await conn.stat('dir/hello.txt'), null)
  await conn.close()

  // 6. Changed host key is a hard error on the same host:port.
  await fixture.stop()
  // Reuse the SAME port with a rotated host key so the known-host entry matches.
  fixture = await startFixtureServer({ root: remoteRoot, hostKey: altHostKey, port: info.port, idleTimeout: 600 })
  const changed = connection()
  await assert.rejects(
    () => changed.test(),
    (error) => {
      assert.ok(error instanceof HostKeyChangedError || error.code === 'HOST_KEY_CHANGED')
      assert.ok(error.message.includes('远程主机密钥已改变'))
      assert.ok(error.details.expected.startsWith('SHA256:'))
      assert.ok(error.details.actual.startsWith('SHA256:'))
      assert.notEqual(error.details.expected, error.details.actual)
      return true
    },
  )
  await changed.close()

  // 7. Explicit retrust accepts the new key; a reconnect then reports 'trusted'.
  await retrustHost(info.host, info.port)
  const trusted = connection()
  const retested = await trusted.test()
  assert.equal(retested.hostKeyStatus, 'new')
  assert.equal(retested.fingerprint, fixture.info.fingerprintSha256)
  await trusted.close()
  const stable = connection()
  const stableTest = await stable.test()
  assert.equal(stableTest.hostKeyStatus, 'trusted')
  await stable.close()

  // 8. Wrong password fails without trusting anything new.
  const wrong = connection({ secrets: { password: 'wrong-password' } })
  await assert.rejects(
    () => wrong.test(),
    (error) => {
      assert.match(String(error?.message || ''), /SSH 连接失败|authentication|认证/i)
      return true
    },
  )
  await wrong.close()
} finally {
  await fixture.stop().catch(() => {})
  await rm(work, { recursive: true, force: true })
}

console.log('remote transport E2E: PASS')

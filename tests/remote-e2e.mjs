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
import { chmod, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const work = await mkdtemp(path.join(tmpdir(), 'rws-remote-'))
const dshHome = path.join(work, 'dsh-home')
process.env.DSH_HOME = dshHome

const { RemoteConnection, HostKeyChangedError, retrustHost, withTimeout, TIMEOUTS } = await import('../lib/remote.js')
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

  // 5b. v1.1 byte-window reads: readFile(..., {offset, truncate}).
  {
    const windowConn = connection()
    try {
      const payload = 'abcdefghijklmnopqrstuvwxyz'
      await windowConn.writeFile('window.txt', Buffer.from(payload))
      assert.equal((await windowConn.readFile('window.txt')).toString('utf8'), payload)
      const windowed = await windowConn.readFile('window.txt', 10, undefined, { offset: 5, truncate: true })
      assert.equal(windowed.toString('utf8'), 'fghijklmno')
      const tail = await windowConn.readFile('window.txt', 100, undefined, { offset: 20, truncate: true })
      assert.equal(tail.toString('utf8'), 'uvwxyz')
      const past = await windowConn.readFile('window.txt', 100, undefined, { offset: 999, truncate: true })
      assert.equal(past.length, 0)
      await assert.rejects(
        () => windowConn.readFile('window.txt', 10),
        (error) => {
          assert.equal(error.code, 'FILE_TOO_LARGE')
          assert.match(error.message, /过大/)
          return true
        },
        'without truncate:true a too-large read must still throw FILE_TOO_LARGE',
      )
      const aborted = new AbortController()
      aborted.abort()
      await assert.rejects(
        () => windowConn.readFile('window.txt', 10, aborted.signal, { offset: 0, truncate: true }),
        (error) => {
          assert.equal(error.name, 'AbortError')
          return true
        },
        'an aborted signal must reject with AbortError',
      )
      await windowConn.unlink('window.txt')
    } finally {
      await windowConn.close()
    }
  }

  // 5c. v1.1 withTimeout + recursive remote delete (backup retention).
  {
    assert.equal(await withTimeout(Promise.resolve('fast'), 5000, '测试'), 'fast')
    await assert.rejects(
      () => withTimeout(new Promise(() => {}), 50, '测试等待'),
      (error) => {
        assert.equal(error.code, 'SFTP_TIMEOUT')
        assert.match(error.message, /超时（50ms）/)
        return true
      },
      'withTimeout must reject with SFTP_TIMEOUT and a Chinese message',
    )
    const abortController = new AbortController()
    const pending = withTimeout(new Promise(() => {}), 5000, '测试取消', abortController.signal)
    setTimeout(() => abortController.abort(), 20)
    await assert.rejects(pending, (error) => error.name === 'AbortError')
    assert.ok(TIMEOUTS.write >= 1000 && TIMEOUTS.close <= 10000)

    const treeConn = connection()
    try {
      await treeConn.connect()
      await treeConn.writeFile('rmtree/a/b/deep.txt', Buffer.from('deep'))
      await treeConn.writeFile('rmtree/top.txt', Buffer.from('top'))
      await treeConn.removeTreeAbs(treeConn.absolute('rmtree'))
      assert.equal(await treeConn.stat('rmtree'), null)
    } finally {
      await treeConn.close()
    }
  }

  // 5d. v1.2 atomic remote writes, stale-session recovery, scan completeness.
  {
    const atomicConn = connection()
    try {
      await atomicConn.writeFile('atomic.txt', Buffer.from('old'))
      await atomicConn.writeFile('atomic.txt', Buffer.from('new'))
      assert.equal((await atomicConn.readFile('atomic.txt')).toString('utf8'), 'new')
      const scanned = await atomicConn.scanTree({ maxEntries: 1000 })
      assert.equal(scanned.incomplete, false, 'a healthy scan must report incomplete=false')
      assert.equal(
        [...scanned.entries.keys()].some((rel) => rel.includes('.dsh-rws-tmp-')),
        false,
        'an atomic write must leave no temp file in the remote tree',
      )
      const firstListing = await atomicConn.listDirectory('')
      assert.equal(
        firstListing.files.some((entry) => entry.name.includes('.dsh-rws-tmp-')),
        false,
        'an atomic write must leave no temp file in the directory listing',
      )

      // A write that is cancelled before it starts must not touch the target.
      const controller = new AbortController()
      controller.abort()
      await assert.rejects(
        () => atomicConn.writeFile('atomic.txt', Buffer.alloc(1024 * 1024, 0x61), controller.signal),
        (error) => error?.name === 'AbortError',
        'a cancelled write must reject with AbortError',
      )
      assert.equal(
        (await atomicConn.readFile('atomic.txt')).toString('utf8'),
        'new',
        'a cancelled write must leave the previous content intact',
      )
      const afterAbort = await atomicConn.listDirectory('')
      assert.equal(
        afterAbort.files.some((entry) => entry.name.includes('.dsh-rws-tmp-')),
        false,
        'a cancelled write must clean up its temp file',
      )
      await atomicConn.unlink('atomic.txt')

      // A dead SFTP session must not be reused as a ready connection (B2).
      atomicConn.sftp.end()
      await new Promise((resolve) => setTimeout(resolve, 200))
      assert.equal(atomicConn.sftp, null, 'a closed SFTP session must be cleared')
      assert.equal(atomicConn._ready, null, 'a closed SFTP session must invalidate the cached ready promise')
      const revived = await atomicConn.listDirectory('')
      assert.ok(Array.isArray(revived.files), 'the next call must transparently reconnect')

      // A late SFTP 'error' event must be handled (B1): ssh2 drops its own
      // listeners once ready, so an unhandled event would crash the Host.
      const errorConn = connection()
      try {
        await errorConn.connect()
        errorConn.sftp.emit('error', new Error('boom'))
        await new Promise((resolve) => setTimeout(resolve, 100))
        assert.equal(errorConn.sftp, null, 'an errored SFTP session must be dropped')
        assert.equal(errorConn._ready, null, 'an errored SFTP session must invalidate the cached ready promise')
        assert.equal(errorConn.lastTransportError?.message, 'boom', 'the transport error must be recorded')
        const afterError = await errorConn.listDirectory('')
        assert.ok(Array.isArray(afterError.files), 'the connection must recover after an SFTP error event')
      } finally {
        await errorConn.close().catch(() => {})
      }

      if (process.platform !== 'win32') {
        // An unreadable directory must be reported, not treated as an empty tree (A1).
        await mkdir(path.join(remoteRoot, 'locked'), { recursive: true })
        await chmod(path.join(remoteRoot, 'locked'), 0o000)
        try {
          const partial = await atomicConn.scanTree({ maxEntries: 1000 })
          assert.equal(partial.incomplete, true, 'an unreadable remote dir must mark the scan incomplete')
          assert.ok(
            (partial.warnings || []).some((line) => line.includes('locked')),
            'the unreadable remote dir must be reported as a warning',
          )
        } finally {
          await chmod(path.join(remoteRoot, 'locked'), 0o755).catch(() => {})
        }
      }
    } finally {
      await atomicConn.close()
    }
  }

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

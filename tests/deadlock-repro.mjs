/**
 * Regression suite for the v1.2.0 auto-sync write-lock deadlock and its
 * containment fixes.
 *
 * Field failure: the SSH transport stayed alive (keepalives fine, no 'close'
 * event) but the SFTP channel stopped answering. The first file of an
 * auto-sync batch hit the 120s write timeout, and the failure path then awaited
 * `sftpCall(sftp,'unlink', tempAbs)` with NO timeout, so the batch never
 * returned. The batch owns the per-workspace write lock, so every later
 * auto-sync flush waited 90s and failed ("正在等待自动同步完成（已排队 90s）"),
 * manual syncs failed with BUSY, and the UI showed "同步中" for 45+ minutes.
 *
 * Checks:
 *   1. RemoteConnection.writeFile settles (SFTP_TIMEOUT) instead of hanging
 *      when the temp-file cleanup cannot be delivered.
 *   2. A wedged auto-sync batch returns, releases the lock, keeps the failed
 *      path queued and records health — later operations can take the lock.
 *   3. The batch deadline aborts a stalled batch even if a transport call never
 *      settles on its own (signal-aware), so the lock is never held forever.
 *   4. A flush that arrives while an auto-sync batch holds the lock coalesces
 *      instead of waiting 90s and recording a bogus failure.
 *
 * Run: node tests/deadlock-repro.mjs
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const work = await mkdtemp(path.join(tmpdir(), 'rws-deadlock-'))
process.env.DSH_HOME = path.join(work, 'dsh-home')

const { RemoteConnection, TIMEOUTS } = await import('../lib/remote.js')
const { RemoteSyncApp } = await import('../lib/app.js')
const { saveConfig, saveServer } = await import('../lib/store.js')

/** Fail the test instead of hanging forever when a promise never settles. */
function settleWithin(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_resolve, reject) => {
      setTimeout(() => reject(new Error(`HANG: ${label} did not settle within ${ms}ms`)), ms)
    }),
  ])
}

function abortError(message = '操作已取消') {
  return Object.assign(new Error(message), { name: 'AbortError', code: 'ABORTED' })
}

/* ------------------------------------------------------------------ */
/* A fake SFTP session that wedges: stat/lstat answer, everything else */
/* silently never calls back (a black-holed channel, live socket).     */
/* ------------------------------------------------------------------ */

function wedgedSftp() {
  const idleStream = () => {
    const stream = new EventEmitter()
    stream.end = () => {}
    stream.destroy = () => {}
    return stream
  }
  return {
    createWriteStream: () => idleStream(),
    createReadStream: () => idleStream(),
    stat(_abs, callback) {
      // Directory probes must answer so ensureAbsDir/mkdirCache can settle.
      callback(null, { isDirectory: () => true, isFile: () => false, size: 0, mtime: 0 })
    },
    lstat(_abs, callback) {
      callback(Object.assign(new Error('no such file'), { code: 2 }))
    },
    rename(_from, _to, _callback) {
      /* wedged: never calls back */
    },
    unlink(_abs, _callback) {
      /* wedged: never calls back */
    },
    mkdir(_abs, _options, callback) {
      callback(null)
    },
    readdir(_abs, callback) {
      callback(null, [])
    },
    realpath(target, callback) {
      callback(null, target)
    },
    writeFile(_abs, _data, callback) {
      callback(null)
    },
  }
}

function wedgedConnection() {
  const connection = new RemoteConnection(
    {
      host: '127.0.0.1',
      port: 22,
      username: 'tester',
      authType: 'password',
      remoteDir: '/remote',
      hostKeyPolicy: 'insecure',
    },
    {},
    {},
  )
  connection.client = { end() {}, once() {}, removeListener() {} }
  connection.sftp = wedgedSftp()
  // Pretend the session is established: connect() then reuses this object.
  connection._ready = Promise.resolve(connection)
  return connection
}

/** A connection whose write stalls until its signal aborts (like the real one). */
function stallingConnection() {
  return {
    async stat() {
      return null
    },
    async backupFile() {
      return null
    },
    async unlink() {
      return false
    },
    writeFile(_rel, _data, signal) {
      return new Promise((_resolve, reject) => {
        if (signal?.aborted) reject(abortError())
        else signal?.addEventListener('abort', () => reject(abortError()), { once: true })
      })
    },
  }
}

/** Poll `check` until it returns truthy, up to `ms`. Resolves to the last value. */
async function waitFor(check, ms, step = 20) {
  const deadline = Date.now() + ms
  let value = false
  while (Date.now() < deadline) {
    value = check()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, step))
  }
  return value
}

function makeCtx(workspaceId, workspaceRoot) {
  const workspace = { id: workspaceId, path: workspaceRoot, title: 'deadlock', sessionIds: [] }
  return {
    logger: { warn() {}, info() {}, debug() {} },
    workspaceRegistry: {
      list: () => [workspace],
      get: (id) => (id === workspaceId ? workspace : undefined),
      resolveByPath: async () => undefined,
    },
    agents: { get: () => undefined },
    workingDirectory: { get: () => workspaceRoot },
    credentials: {
      async resolve() {
        return undefined
      },
      async set() {},
      async unset() {},
      async describe() {
        return { configured: false, writable: true }
      },
    },
  }
}

function makeWatcherState(workspaceId, paths) {
  return {
    workspaceId,
    watcher: { close() {} },
    pending: new Set(paths),
    timer: null,
    firstEventAt: Date.now(),
    lastEventAt: Date.now(),
    flushing: false,
    flushQueued: false,
    cancelled: false,
    retryAt: 0,
    consecutiveFailures: 0,
  }
}

// Keep the test fast: shave the per-operation budgets down, restore later.
const realTimeouts = { ...TIMEOUTS }
TIMEOUTS.write = 120
TIMEOUTS.stat = 80
TIMEOUTS.readdir = 80
TIMEOUTS.ensureDir = 120
TIMEOUTS.backup = 120
TIMEOUTS.cleanup = 120

const workspaceRoot = path.join(work, 'workspace')
await mkdir(workspaceRoot, { recursive: true })
await writeFile(path.join(workspaceRoot, 'a.txt'), 'hello')
const workspaceId = 'ws-deadlock'
const { server } = await saveServer({
  name: 'deadlock-test',
  host: '127.0.0.1',
  port: 22,
  username: 'tester',
  authType: 'password',
})
await saveConfig(workspaceId, workspaceRoot, {
  serverId: server.id,
  remoteDir: '/remote',
  autoSync: true,
  startupCheck: false,
  excludes: [],
})

try {
  /* ---------------------------------------------------------------- */
  /* 1. writeFile must reject, not hang, when the write times out AND   */
  /*    the temp-file cleanup cannot be delivered.                      */
  /* ---------------------------------------------------------------- */
  {
    const connection = wedgedConnection()
    const startedAt = Date.now()
    let failure = null
    try {
      await settleWithin(connection.writeFile('a.txt', Buffer.from('hello')), 3000, 'RemoteConnection.writeFile')
    } catch (error) {
      failure = error
    }
    const elapsed = Date.now() - startedAt
    assert.ok(failure, 'writeFile against a wedged channel must fail, not hang')
    assert.doesNotMatch(String(failure.message), /^HANG:/, String(failure.message))
    assert.equal(failure.code, 'SFTP_TIMEOUT', `expected SFTP_TIMEOUT, got ${failure.code}: ${failure.message}`)
    assert.ok(elapsed < 3000, `writeFile took ${elapsed}ms; it must settle once the write budget is spent`)
    console.log(`ok 1 - writeFile settles on a wedged channel (${elapsed}ms, ${failure.code})`)
  }

  /* ---------------------------------------------------------------- */
  /* 2. A wedged auto-sync batch must not hold the workspace lock:     */
  /*    flushWatcher returns, the lock is released, pending is kept.   */
  /* ---------------------------------------------------------------- */
  {
    const app = new RemoteSyncApp(makeCtx(workspaceId, workspaceRoot), { statePath: path.join(work, 'dsh-home', 'state.json') })
    await app.hydrateState()
    app.connectionFor = async () => wedgedConnection()
    const watcherState = makeWatcherState(workspaceId, ['a.txt'])
    app.watchers.set(workspaceId, watcherState)

    const startedAt = Date.now()
    await settleWithin(app.flushWatcher(workspaceId), 8000, 'flushWatcher (auto-sync batch)')
    const elapsed = Date.now() - startedAt
    assert.equal(app.locks.has(workspaceId), false, 'the workspace write lock must be released after the batch fails')
    assert.equal(watcherState.flushing, false, 'the watcher must not stay in flushing state')
    const pending = [...watcherState.pending]
    assert.ok(pending.includes('a.txt'), 'a file that failed to push must stay queued for the next round')
    const health = app.autoSyncHealth.get(workspaceId)
    assert.ok(health && health.consecutiveFailures > 0, 'the wedged batch must be visible in autoSyncHealth')
    const acquired = await settleWithin(app.withLock(workspaceId, async () => 'free'), 1000, 'withLock after the batch')
    assert.equal(acquired, 'free', 'a later operation must be able to take the lock again')

    // Leave no live retry timer behind: the test process must exit on its own.
    app.stopWatcher(workspaceId)
    await app.stateStore.dispose()
    console.log(`ok 2 - wedged batch releases the lock (${elapsed}ms, pending [${pending.join(',')}], failures ${health.consecutiveFailures})`)
  }

  /* ---------------------------------------------------------------- */
  /* 3. The batch deadline aborts a stalled batch: the lock is freed,  */
  /*    unfinished paths are requeued and the timeout is visible.      */
  /* ---------------------------------------------------------------- */
  {
    const app = new RemoteSyncApp(makeCtx(workspaceId, workspaceRoot), {
      statePath: path.join(work, 'dsh-home', 'state.json'),
      autoSyncBatchDeadlineMs: 200,
    })
    await app.hydrateState()
    app.connectionFor = async () => stallingConnection()
    const watcherState = makeWatcherState(workspaceId, ['a.txt'])
    app.watchers.set(workspaceId, watcherState)

    const startedAt = Date.now()
    await settleWithin(app.flushWatcher(workspaceId), 5000, 'flushWatcher with a batch deadline')
    const elapsed = Date.now() - startedAt
    assert.equal(app.locks.has(workspaceId), false, 'the deadline must release the workspace write lock')
    assert.ok([...watcherState.pending].includes('a.txt'), 'the unfinished path must go back to the queue')
    const health = app.autoSyncHealth.get(workspaceId)
    assert.ok(health && health.consecutiveFailures > 0, 'a timed-out batch must be visible in autoSyncHealth')
    assert.match(String(health.lastError), /超时|中止|未完成/, `unexpected health error: ${health.lastError}`)

    app.stopWatcher(workspaceId)
    await app.stateStore.dispose()
    console.log(`ok 3 - batch deadline frees the lock (${elapsed}ms, health: ${health.lastError})`)
  }

  /* ---------------------------------------------------------------- */
  /* 4. A flush arriving while an auto-sync batch holds the lock must  */
  /*    coalesce immediately instead of waiting LOCK_WAIT_MS and       */
  /*    recording "正在等待自动同步完成（已排队 90s）".                 */
  /* ---------------------------------------------------------------- */
  {
    const app = new RemoteSyncApp(makeCtx(workspaceId, workspaceRoot), { statePath: path.join(work, 'dsh-home', 'state.json') })
    await app.hydrateState()
    const watcherState = makeWatcherState(workspaceId, ['a.txt'])
    app.watchers.set(workspaceId, watcherState)

    const runningOp = app._createOperation({ workspaceId, kind: 'auto-sync', direction: 'push' })
    const release = await app._acquireWriteLock(workspaceId)
    app.locks.get(workspaceId).holder = { kind: 'auto-sync', id: runningOp.id, startedAt: runningOp.startedAt }
    const operationsBefore = app.operations.size
    const failuresBefore = app.autoSyncHealth.get(workspaceId)?.consecutiveFailures ?? 0
    const startedAt = Date.now()
    await settleWithin(app.flushWatcher(workspaceId), 2000, 'coalesced flush')
    const elapsed = Date.now() - startedAt
    assert.ok(elapsed < 200, `a coalesced flush must return immediately, took ${elapsed}ms`)
    assert.equal(app.operations.size, operationsBefore, 'a coalesced flush must not create a waiting auto-sync operation')
    assert.equal(watcherState.flushQueued, true, 'the flush must be marked queued for the running batch')
    assert.equal(
      app.autoSyncHealth.get(workspaceId)?.consecutiveFailures ?? 0,
      failuresBefore,
      'coalescing must not record an auto-sync failure',
    )
    release()
    app._finishOperation(runningOp)

    app.stopWatcher(workspaceId)
    await app.stateStore.dispose()
    console.log(`ok 4 - flush coalesces behind the running batch (${elapsed}ms)`)
  }

  /* ---------------------------------------------------------------- */
  /* 5. Cancelling a stalled auto-sync batch really stops it: the     */
  /*    in-flight transfer aborts, the lock is released, health is    */
  /*    untouched and no replacement batch starts right away.         */
  /* ---------------------------------------------------------------- */
  {
    const app = new RemoteSyncApp(makeCtx(workspaceId, workspaceRoot), { statePath: path.join(work, 'dsh-home', 'state.json') })
    await app.hydrateState()
    app.connectionFor = async () => stallingConnection()
    const watcherState = makeWatcherState(workspaceId, ['a.txt'])
    app.watchers.set(workspaceId, watcherState)
    const failuresBefore = app.autoSyncHealth.get(workspaceId)?.consecutiveFailures ?? 0
    const operationsBefore = app.operations.size

    // Start the batch without awaiting it, wait until it owns the lock.
    const flush = app.flushWatcher(workspaceId)
    const startedIn = await waitFor(() => app.locks.has(workspaceId) && app._activeOperations(workspaceId).some((op) => op.phase === 'apply'), 2000)
    assert.equal(startedIn, true, 'the batch never reached the apply phase')

    const cancelStartedAt = Date.now()
    const result = app.cancelOperation(workspaceId)
    assert.equal(result.cancelled, true, 'cancelOperation must report a cancellation')
    assert.equal(result.kind, 'auto-sync')
    await settleWithin(flush, 2000, 'flushWatcher after cancel')
    const cancelMs = Date.now() - cancelStartedAt

    assert.equal(app.locks.has(workspaceId), false, 'cancel must release the workspace write lock')
    assert.ok([...watcherState.pending].includes('a.txt'), 'unfinished changes must stay queued after a cancel')
    assert.equal(
      app.autoSyncHealth.get(workspaceId)?.consecutiveFailures ?? 0,
      failuresBefore,
      'a user cancel must not be recorded as an auto-sync failure',
    )
    // The pause must hold for longer than one debounce window: otherwise a new
    // batch starts ~1s later and the cancel looks ignored.
    await new Promise((resolve) => setTimeout(resolve, 1200))
    assert.equal(app._activeOperations(workspaceId).length, 0, 'a new auto-sync batch must not start right after a cancel')
    assert.equal(app.operations.size, operationsBefore + 1, 'exactly the cancelled batch ran; no replacement was created')

    const queued = watcherState.pending.size
    app.stopWatcher(workspaceId)
    await app.stateStore.dispose()
    console.log(`ok 5 - cancel stops a stalled batch (${cancelMs}ms, queued ${queued}, paused)`)
  }

  /* ---------------------------------------------------------------- */
  /* 5b. Cancelling while the batch is still waiting for the write    */
  /*     lock is also a cancel, not a "auto-sync failed" record.      */
  /* ---------------------------------------------------------------- */
  {
    const app = new RemoteSyncApp(makeCtx(workspaceId, workspaceRoot), { statePath: path.join(work, 'dsh-home', 'state.json') })
    await app.hydrateState()
    app.connectionFor = async () => stallingConnection()
    const watcherState = makeWatcherState(workspaceId, ['a.txt'])
    app.watchers.set(workspaceId, watcherState)
    const failuresBefore = app.autoSyncHealth.get(workspaceId)?.consecutiveFailures ?? 0

    const release = await app._acquireWriteLock(workspaceId) // another write op holds the lock
    const flush = app.flushWatcher(workspaceId)
    const waiting = await waitFor(() => app._activeOperations(workspaceId).some((op) => op.phase === 'waiting-lock'), 1000)
    assert.equal(waiting, true, 'the batch never reached the waiting-lock phase')

    const result = app.cancelOperation(workspaceId)
    assert.equal(result.cancelled, true)
    await settleWithin(flush, 2000, 'flushWatcher while waiting for the lock')
    release()

    assert.equal(
      app.autoSyncHealth.get(workspaceId)?.consecutiveFailures ?? 0,
      failuresBefore,
      'cancelling a queued batch must not degrade health',
    )
    assert.ok([...watcherState.pending].includes('a.txt'), 'the queued change must survive the cancel')
    assert.equal(watcherState.flushQueued, false, 'the paused watcher must not queue another flush')

    app.stopWatcher(workspaceId)
    await app.stateStore.dispose()
    console.log('ok 5b - cancel while waiting for the lock is not a failure')
  }

  /* ---------------------------------------------------------------- */
  /* 6. Cancelling targets exactly the requested operation: an        */
  /*    auto-sync batch and a waiting manual sync can coexist.        */
  /* ---------------------------------------------------------------- */
  {
    const app = new RemoteSyncApp(makeCtx(workspaceId, workspaceRoot), { statePath: path.join(work, 'dsh-home', 'state.json') })
    await app.hydrateState()
    const autoOp = app._createOperation({ workspaceId, kind: 'auto-sync', direction: 'push' })
    const manualOp = app._createOperation({ workspaceId, kind: 'manual-sync', direction: 'push' })

    const batchCancel = app.cancelOperation(workspaceId, autoOp.id)
    assert.equal(batchCancel.operationId, autoOp.id, 'the batch card must cancel the batch')
    assert.equal(batchCancel.kind, 'auto-sync')
    assert.equal(autoOp.controller.signal.aborted, true, 'the auto-sync controller must be aborted')
    assert.equal(manualOp.controller.signal.aborted, false, 'cancelling the batch must not touch the waiting manual sync')

    const manualCancel = app.cancelOperation(workspaceId, manualOp.id)
    assert.equal(manualCancel.operationId, manualOp.id)
    assert.equal(manualOp.controller.signal.aborted, true, 'a manual sync must abort on cancel')

    app._finishOperation(autoOp)
    app._finishOperation(manualOp)
    await app.stateStore.dispose()
    console.log('ok 6 - cancel targets the operation id it was given')
  }

  /* ---------------------------------------------------------------- */
  /* 7. Overwriting an existing remote file must use posix-rename     */
  /*    when available; OpenSSH's standard SFTP RENAME refuses to     */
  /*    overwrite and returns the bare "Failure" error.               */
  /* ---------------------------------------------------------------- */
  {
    const { RESERVED_TEMP_SUFFIX } = await import('../lib/local.js')
    const makeStream = () => {
      const stream = new EventEmitter()
      stream.end = () => setImmediate(() => stream.emit('close'))
      stream.destroy = () => {}
      return stream
    }
    const makeSftp = (options = {}) => {
      const calls = []
      const sftp = {
        createWriteStream: () => makeStream(),
        ext_openssh_rename(from, to, callback) {
          calls.push(['ext', from, to])
          if (options.extError) callback(options.extError)
          else callback(null)
        },
        rename(from, to, callback) {
          calls.push(['rename', from, to])
          if (options.renameError) callback(options.renameError)
          else callback(null)
        },
        unlink(abs, callback) {
          calls.push(['unlink', abs])
          callback(null)
        },
      }
      if (options.noExt) delete sftp.ext_openssh_rename
      return { sftp, calls }
    }
    const makeConnection = (sftp) => {
      const connection = new RemoteConnection({ host: 'h', port: 22, username: 'u', remoteDir: '/r' }, {})
      connection.sftp = sftp
      return connection
    }
    {
      const { sftp, calls } = makeSftp({ renameError: Object.assign(new Error('Failure'), { code: 4 }) })
      await makeConnection(sftp)._writeStream('/r/a.txt', Buffer.from('data'))
      assert.equal(calls[0][0], 'ext', 'posix-rename must be tried first')
      assert.equal(calls.filter((call) => call[0] === 'rename').length, 0, 'standard rename must not run')
    }
    {
      const { sftp, calls } = makeSftp({ noExt: true })
      await makeConnection(sftp)._writeStream('/r/b.txt', Buffer.from('data'))
      assert.equal(calls[0][0], 'rename', 'servers without the extension fall back to standard rename')
    }
    {
      const failure = Object.assign(new Error('Failure'), { code: 4 })
      const { sftp, calls } = makeSftp({
        extError: new Error('Server does not support this extended request'),
        renameError: failure,
      })
      let error = null
      try {
        await makeConnection(sftp)._writeStream('/r/c.txt', Buffer.from('data'))
      } catch (caught) {
        error = caught
      }
      assert.equal(error?.code, 'SFTP_RENAME_FAILED')
      assert.ok(String(error?.message).includes('重命名失败'), error?.message)
      assert.equal(error?.sftpCode, 4, 'the raw SFTP status code stays available')
      assert.ok(
        calls.some((call) => call[0] === 'unlink' && call[1].includes(RESERVED_TEMP_SUFFIX)),
        'the temp file must be cleaned up when both rename requests fail',
      )
    }
    console.log('ok 7 - SFTP overwrite prefers posix-rename and reports rename failures clearly')
  }
} finally {
  Object.assign(TIMEOUTS, realTimeouts)
}

console.log('auto-sync deadlock repro: PASS')

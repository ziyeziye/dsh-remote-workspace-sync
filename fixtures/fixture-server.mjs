/**
 * fixtures/fixture-server.mjs — start/stop the loopback SSH/SFTP fixture
 * server (fixtures/test-ssh-server.py) from Node scripts and E2E tests.
 *
 * Usage:
 *   import { startFixtureServer } from '../fixtures/fixture-server.mjs';
 *   const fixture = await startFixtureServer();          // ephemeral port
 *   // fixture.info.port / .root / .user / .password / .fingerprintSha256 / .fingerprintHex
 *   const { Client } = ...ssh2...;                       // connect with those values
 *   await fixture.stop();                                // clean shutdown
 *
 * The helper drains server JSON log lines (fixture.logs), and a process-exit
 * hook kills any fixture server that was not stopped, so failed test runs do
 * not leave a listener behind.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_SCRIPT = path.join(HERE, 'test-ssh-server.py');
export const DEFAULT_ROOT = path.join(HERE, '.state', 'remote-root');
export const STATE_DIR = path.join(HERE, '.state');

// Prefer an explicit DSH_PYTHON, then the bundled DSH Python runtime if it
// exists, then whatever `python`/`python3` is on PATH.
const BUNDLED_DSH_PYTHON = path.join(
  homedir(),
  '.dsh',
  'dsh-runtimes',
  'dsh-primary-runtime',
  'dependencies',
  'python',
  process.platform === 'win32' ? 'python.exe' : 'python',
);

const PYTHON_CANDIDATES = [
  process.env.DSH_PYTHON,
  BUNDLED_DSH_PYTHON,
  'python',
  'python3',
];

export function resolvePython(explicit) {
  if (explicit) return explicit;
  for (const candidate of PYTHON_CANDIDATES) {
    if (!candidate) continue;
    if (path.isAbsolute(candidate)) {
      if (existsSync(candidate)) return candidate;
    } else {
      return candidate; // bare name: let the OS PATH resolve it
    }
  }
  return 'python';
}

const liveChildren = new Set();
let exitHookInstalled = false;
function trackChild(child) {
  liveChildren.add(child);
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  process.on('exit', () => {
    for (const tracked of liveChildren) {
      try {
        if (tracked.exitCode === null && tracked.signalCode === null) tracked.kill();
      } catch {
        /* ignore */
      }
    }
  });
}

function waitExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve(null);
    }, timeoutMs);
    const onExit = (code, signal) => {
      cleanup();
      resolve({ code, signal });
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.removeListener('exit', onExit);
    };
    child.once('exit', onExit);
  });
}

/**
 * Start the fixture server.
 * @param {object} [options]
 * @param {string} [options.python] python executable (default: bundled runtime, then PATH)
 * @param {number} [options.port] TCP port (default 0 = ephemeral)
 * @param {string} [options.root] remote root directory (default fixtures/.state/remote-root)
 * @param {string} [options.user] username (default dsh)
 * @param {string} [options.password] password (default dsh-test)
 * @param {string} [options.hostKey] persisted host key path
 * @param {'rsa'|'ed25519'|'ecdsa'} [options.keyType]
 * @param {string} [options.shell] exec shell spec (auto|bash|sh|cmd|powershell|path)
 * @param {'auto'|'posix'|'native'} [options.pathMode]
 * @param {number} [options.idleTimeout] exit after N idle seconds (server default 0; helper passes 900)
 * @param {string} [options.pidFile] where the server writes {pid,port}
 * @param {string[]} [options.authorizedKeys] public key paths for publickey auth
 * @param {string[]} [options.args] extra raw CLI args
 * @param {string} [options.cwd] working directory for the server process
 * @param {number} [options.readyTimeoutMs] default 30000
 * @param {number} [options.stopTimeoutMs] default 5000
 */
export async function startFixtureServer(options = {}) {
  const python = resolvePython(options.python);
  const args = [SERVER_SCRIPT, '--host', options.host ?? '127.0.0.1', '--port', String(options.port ?? 0)];
  const add = (flag, value) => {
    if (value !== undefined && value !== null && value !== '') args.push(flag, String(value));
  };
  add('--root', options.root);
  add('--user', options.user);
  add('--password', options.password);
  add('--host-key', options.hostKey);
  add('--key-type', options.keyType);
  add('--shell', options.shell);
  add('--path-mode', options.pathMode);
  add('--pid-file', options.pidFile);
  // Always give the fixture a self-destruct timer so a crashed test cannot leave it running.
  add('--idle-timeout', options.idleTimeout ?? 900);
  for (const key of options.authorizedKeys ?? []) args.push('--authorized-key', key);
  if (options.args) args.push(...options.args);

  const child = spawn(python, args, {
    cwd: options.cwd ?? HERE,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  trackChild(child);

  const logs = [];
  let stdoutBuffer = '';
  let settled = false;
  let resolveReady;
  let rejectReady;
  const ready = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  const timeout = setTimeout(() => {
    if (settled) return;
    settled = true;
    rejectReady(
      new Error(
        `fixture server did not report "listening" within ${options.readyTimeoutMs ?? 30000}ms\n` +
          logs.join('\n'),
      ),
    );
  }, options.readyTimeoutMs ?? 30000);

  const handleLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    logs.push(trimmed);
    let record;
    try {
      record = JSON.parse(trimmed);
    } catch {
      return;
    }
    if (settled) return;
    if (record.event === 'listening') {
      settled = true;
      clearTimeout(timeout);
      resolveReady(record);
    } else if (record.event === 'error') {
      settled = true;
      clearTimeout(timeout);
      rejectReady(new Error('fixture server error: ' + JSON.stringify(record)));
    }
  };

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdoutBuffer += chunk;
    let newline;
    while ((newline = stdoutBuffer.indexOf('\n')) >= 0) {
      const line = stdoutBuffer.slice(0, newline);
      stdoutBuffer = stdoutBuffer.slice(newline + 1);
      handleLine(line);
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (line.trim()) logs.push('stderr: ' + line);
    }
  });
  child.on('error', (error) => {
    if (settled) return;
    settled = true;
    clearTimeout(timeout);
    rejectReady(error);
  });
  const exited = new Promise((resolve) => {
    child.once('exit', (code, signal) => {
      liveChildren.delete(child);
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        rejectReady(
          new Error(
            `fixture server exited before listening (code=${code}, signal=${signal})\n` +
              logs.join('\n'),
          ),
        );
      }
      resolve({ code, signal });
    });
  });
  child.stdin.on('error', () => {
    /* server may exit while stdin is being closed; EPIPE is harmless */
  });

  let info;
  try {
    info = await ready;
  } catch (error) {
    try {
      child.kill();
    } catch {
      /* ignore */
    }
    throw error;
  }
  let stopping = null;
  const stop = () => {
    if (stopping) return stopping;
    stopping = (async () => {
      const result = await waitExit(child, 500);
      if (result) return result;
      try {
        child.stdin.write('quit\n');
        child.stdin.end();
      } catch {
        /* ignore */
      }
      const graceful = await waitExit(child, options.stopTimeoutMs ?? 5000);
      if (graceful) return graceful;
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      return (await waitExit(child, 3000)) ?? { code: null, signal: 'unreaped' };
    })();
    return stopping;
  };

  return {
    info,
    child,
    logs,
    exited,
    stop,
    getLogs: () => logs.slice(),
    get port() {
      return info.port;
    },
    get root() {
      return info.root;
    },
    get localRoot() {
      return info.localRoot;
    },
    get python() {
      return python;
    },
  };
}

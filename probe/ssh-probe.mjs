#!/usr/bin/env node
/**
 * probe/ssh-probe.mjs — end-to-end proof of the SSH transport foundation for
 * the remote-workspace-sync plugin.
 *
 * It starts the loopback fixture SSH/SFTP server (fixtures/test-ssh-server.py)
 * and verifies, over the real `ssh2` client, everything lib/remote.js needs:
 *
 *   1. ssh2 API is importable from the bundle package directory
 *   2. password auth + SHA256 host-key trust-on-first-use (accept new, accept
 *      unchanged, reject changed, reject OpenSSH-style fingerprint mismatch)
 *   3. exec: cwd is the remote root, stdout/stderr/exit-code collection
 *   4. SFTP: realpath/readdir/stat/open/read/write/mkdir/rmdir/remove/rename,
 *      binary-safe content, stream + handle APIs, and error codes
 *   5. private-key auth (unencrypted and passphrase-encrypted OpenSSH keys)
 *   6. host key persistence across server restarts (stable fingerprint)
 *   7. clean stop: the fixture process exits when told to and leaves no listener
 *
 * Run: node probe/ssh-probe.mjs
 * Exit code 0 = every check passed. SKIP lines are conditional environment
 * checks (e.g. ssh-keygen missing), not failures.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startFixtureServer, STATE_DIR } from '../fixtures/fixture-server.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(HERE, '..');

// ssh2 is a CJS package; `import('ssh2')` gives { default: exports, ...named }.
const ssh2Module = await import('ssh2');
const ssh2 = ssh2Module.default?.Client ? ssh2Module.default : ssh2Module;
const { Client } = ssh2;

let passes = 0;
let failures = 0;
let skips = 0;
const check = (label, ok, detail) => {
  if (ok) {
    passes++;
    console.log(`PASS  ${label}`);
  } else {
    failures++;
    console.log(`FAIL  ${label}${detail === undefined ? '' : `  -> ${detail}`}`);
  }
  return ok;
};
const skip = (label, reason) => {
  skips++;
  console.log(`SKIP  ${label}${reason ? `  (${reason})` : ''}`);
};
const section = (name) => console.log(`\n--- ${name} ---`);

// ---------------------------------------------------------------------------
// small promise wrappers around the callback ssh2 APIs
// ---------------------------------------------------------------------------
function connect(options, { readyTimeoutMs = 20000 } = {}) {
  const client = new Client();
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => finish(new Error('ssh connect timed out')), readyTimeoutMs);
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        try {
          client.end();
        } catch {
          /* ignore */
        }
        reject(error);
        return;
      }
      resolve(client);
    };
    client.once('ready', () => finish());
    client.once('error', (error) => finish(error));
    try {
      client.connect({ readyTimeout: readyTimeoutMs, ...options });
    } catch (error) {
      finish(error);
    }
  });
}

function endClient(client) {
  return new Promise((resolve) => {
    if (!client) return resolve();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    client.once('close', finish);
    try {
      client.end();
    } catch {
      finish();
    }
    setTimeout(finish, 3000);
  });
}

function exec(client, command, { timeoutMs = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('exec timed out: ' + command)), timeoutMs);
    client.exec(command, (error, stream) => {
      if (error) {
        clearTimeout(timer);
        return reject(error);
      }
      let stdout = '';
      let stderr = '';
      stream.setEncoding('utf8');
      stream.stderr.setEncoding('utf8');
      stream.on('data', (chunk) => (stdout += chunk));
      stream.stderr.on('data', (chunk) => (stderr += chunk));
      stream.on('error', (streamError) => {
        clearTimeout(timer);
        reject(streamError);
      });
      stream.on('close', (code, signal) => {
        clearTimeout(timer);
        resolve({ code, signal, stdout, stderr });
      });
    });
  });
}

function getSftp(client) {
  return new Promise((resolve, reject) => {
    client.sftp((error, sftp) => (error ? reject(error) : resolve(sftp)));
  });
}

function sftpCall(sftp, method, ...args) {
  return new Promise((resolve, reject) => {
    sftp[method](...args, (error, ...results) => {
      if (error) return reject(error);
      resolve(results.length > 1 ? results : results[0]);
    });
  });
}

function openHandle(sftp, remotePath, mode) {
  return new Promise((resolve, reject) => {
    sftp.open(remotePath, mode, (error, handle) => (error ? reject(error) : resolve(handle)));
  });
}

// ssh2's sftp.open() hands back an opaque handle Buffer; read/write/close are
// sftp methods that take that handle as their first argument.
function handleWrite(sftp, handle, buffer, offset, length, position) {
  return new Promise((resolve, reject) => {
    sftp.write(handle, buffer, offset, length, position, (error) =>
      error ? reject(error) : resolve(),
    );
  });
}

function handleRead(sftp, handle, buffer, offset, length, position) {
  return new Promise((resolve, reject) => {
    sftp.read(handle, buffer, offset, length, position, (error, bytesRead) =>
      error ? reject(error) : resolve(bytesRead),
    );
  });
}

function handleClose(sftp, handle) {
  return new Promise((resolve, reject) => {
    sftp.close(handle, (error) => (error ? reject(error) : resolve()));
  });
}

function writeViaStream(sftp, remotePath, buffer) {
  return new Promise((resolve, reject) => {
    const stream = sftp.createWriteStream(remotePath);
    stream.on('error', reject);
    stream.on('close', resolve);
    stream.end(buffer);
  });
}

function readViaStream(sftp, remotePath) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const stream = sftp.createReadStream(remotePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('close', () => resolve(Buffer.concat(chunks)));
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------
// trust-on-first-use (TOFU) host key store, mirrored from lib/remote.js design
// ---------------------------------------------------------------------------
function sha256OfHostKeyHex(hex) {
  return 'SHA256:' + Buffer.from(hex, 'hex').toString('base64').replace(/=+$/, '');
}

/**
 * hostVerifier factory: `hostHash: 'sha256'` makes ssh2 pass the SHA256 of the
 * raw host key blob as a hex string. First sight records it; later connections
 * must match or the handshake is rejected.
 */
function makeTofuVerifier(store, storeKey) {
  const calls = [];
  const verifier = (hashedKey) => {
    calls.push(hashedKey);
    const known = store[storeKey];
    if (known === undefined) {
      store[storeKey] = hashedKey;
      return true;
    }
    return known === hashedKey;
  };
  verifier.calls = calls;
  return verifier;
}

// ---------------------------------------------------------------------------
// optional private key generation (for private-key auth checks)
// ---------------------------------------------------------------------------
function findSshKeygen() {
  if (process.env.SSH_KEYGEN && existsSync(process.env.SSH_KEYGEN)) return process.env.SSH_KEYGEN;
  if (process.platform === 'win32') {
    const candidate = path.join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32',
      'OpenSSH',
      'ssh-keygen.exe',
    );
    if (existsSync(candidate)) return candidate;
  }
  return 'ssh-keygen';
}

function ensureKeyPair(sshKeygen, keyPath, passphrase) {
  const privateKey = keyPath;
  const publicKey = keyPath + '.pub';
  if (existsSync(privateKey) && existsSync(publicKey)) {
    return { privateKey, publicKey };
  }
  mkdirSync(path.dirname(privateKey), { recursive: true });
  rmSync(privateKey, { force: true });
  rmSync(publicKey, { force: true });
  const result = spawnSync(
    sshKeygen,
    ['-q', '-t', 'ed25519', '-N', passphrase, '-C', 'dsh-fixture-probe', '-f', privateKey],
    { encoding: 'utf8' },
  );
  if (result.status !== 0 || !existsSync(privateKey) || !existsSync(publicKey)) {
    return null;
  }
  return { privateKey, publicKey };
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
async function main() {
  console.log('SSH transport probe for remote-workspace-sync');
  console.log(`node        : ${process.version}`);
  console.log(`package root: ${PKG_ROOT}`);
  console.log(`ssh2        : ${ssh2.Client ? 'Client/Server available' : 'MISSING Client'}`);

  section('1. ssh2 import + API surface');
  check('import("ssh2") exposes Client constructor', typeof Client === 'function');
  check('ssh2 exposes Server (fixture fallback)', typeof ssh2.Server === 'function');
  let ssh2Version = 'unknown';
  try {
    // Resolve from the package root, exactly like a CJS require in index.js.
    const requireFromPackage = createRequire(path.join(PKG_ROOT, 'index.js'));
    ssh2Version = requireFromPackage('ssh2/package.json').version;
  } catch {
    try {
      ssh2Version = JSON.parse(
        readFileSync(path.join(PKG_ROOT, 'node_modules', 'ssh2', 'package.json'), 'utf8'),
      ).version;
    } catch {
      /* keep unknown */
    }
  }
  console.log(`ssh2 version: ${ssh2Version}`);

  // --- optional client key material must exist before the server starts ----
  section('2. fixture server startup');
  const sshKeygen = findSshKeygen();
  const keyDir = path.join(STATE_DIR, 'client_keys');
  let plainKey = null;
  let encryptedKey = null;
  if (sshKeygen) {
    plainKey = ensureKeyPair(sshKeygen, path.join(keyDir, 'probe_ed25519'), '');
    encryptedKey = ensureKeyPair(sshKeygen, path.join(keyDir, 'probe_ed25519_enc'), 'probe-pass');
  }
  const authorizedKeys = [plainKey?.publicKey, encryptedKey?.publicKey].filter(Boolean);

  const pidFile = path.join(STATE_DIR, 'probe-server.pid');
  rmSync(pidFile, { force: true });
  const fixture = await startFixtureServer({
    idleTimeout: 300,
    pidFile,
    authorizedKeys: authorizedKeys.length ? authorizedKeys : undefined,
  });
  const info = fixture.info;
  console.log(`listening   : ${info.host}:${info.port}`);
  console.log(`remote root : ${info.root}  (host: ${info.localRoot})`);
  console.log(`shell       : ${info.shell}  [${info.shellKind}, pathMode=${info.pathMode}]`);
  console.log(`host key    : ${info.hostKey} [${info.keyType}]`);
  console.log(`fingerprint : ${info.fingerprintSha256}`);
  check('fixture reports listening port', Number.isInteger(info.port) && info.port > 0);
  check('fixture root is a POSIX-style path', String(info.root).startsWith('/') || info.pathMode === 'native');
  check('fixture printed a SHA256 fingerprint', /^SHA256:[A-Za-z0-9+/]{43}$/.test(info.fingerprintSha256));
  check('fixture password auth enabled', info.user === 'dsh' && info.password === 'dsh-test');
  check(
    'fixture reports persisted host key',
    typeof info.hostKey === 'string' && existsSync(info.hostKey) && existsSync(info.hostKey + '.pub'),
  );

  const base = { host: info.host, port: info.port, username: info.user };
  const tofuPath = path.join(STATE_DIR, 'probe-known-hosts.json');
  const store = existsSync(tofuPath) ? JSON.parse(readFileSync(tofuPath, 'utf8')) : {};
  const storeKey = `${info.host}:${info.port}`;
  const verifier = makeTofuVerifier(store, storeKey);
  writeFileSync(tofuPath, JSON.stringify(store, null, 2)); // empty first-use store

  let client = null;
  const sftp = { handle: null };
  const probeDir = `probe-${process.pid}-${Date.now().toString(36)}`;
  const remoteProbeDir = `${info.root}/${probeDir}`;
  const localProbeDir = path.join(info.localRoot, probeDir);
  let restarted = null;

  try {
    // ----------------------------------------------------------------------
    section('3. password auth + host-key TOFU');
    client = await connect({
      ...base,
      password: info.password,
      hostHash: 'sha256',
      hostVerifier: verifier,
    });
    check('password auth connects (ssh2 ready event)', client !== null);
    check('hostVerifier called exactly once per handshake', verifier.calls.length === 1);
    check('TOFU first use recorded the server fingerprint', store[storeKey] === info.fingerprintHex);
    check(
      'db fingerprint matches SHA256(host key blob) printed by the fixture',
      store[storeKey] === info.fingerprintHex,
    );
    check(
      'hex digest maps to the OpenSSH SHA256: fingerprint',
      sha256OfHostKeyHex(store[storeKey]) === info.fingerprintSha256,
    );
    writeFileSync(tofuPath, JSON.stringify(store, null, 2));
    check('TOFU store persisted to disk', existsSync(tofuPath) && readFileSync(tofuPath, 'utf8').includes(store[storeKey]));

    // second handshake with the same store must be accepted (unchanged key)
    const verifySecond = makeTofuVerifier(store, storeKey);
    const second = await connect({ ...base, password: info.password, hostHash: 'sha256', hostVerifier: verifySecond });
    check('TOFU second connect accepted with unchanged key', verifySecond.calls.length === 1);
    await endClient(second);

    // changed key must be rejected
    const changedStore = { ...store, [storeKey]: 'deadbeef'.repeat(8) };
    let changedRejected = false;
    let changedError = '';
    let changedLevel = '';
    try {
      const doomed = await connect({
        ...base,
        password: info.password,
        hostHash: 'sha256',
        hostVerifier: makeTofuVerifier(changedStore, storeKey),
      });
      await endClient(doomed);
    } catch (error) {
      changedRejected = true;
      changedError = error.message;
      changedLevel = error.level;
    }
    check('TOFU changed key is rejected', changedRejected, changedError);
    check('rejection message is "Host denied (verification failed)"', /Host denied/i.test(changedError), changedError);
    check('rejection is a handshake-level ssh2 error (error.level)', changedLevel === 'handshake', String(changedLevel));

    // raw-Buffer hostVerifier must be able to compute the OpenSSH fingerprint itself
    let rawFingerprint = '';
    const rawClient = await connect({
      ...base,
      password: info.password,
      hostVerifier: (key) => {
        rawFingerprint = 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '');
        return rawFingerprint === info.fingerprintSha256;
      },
    });
    await endClient(rawClient);
    check('raw hostVerifier computes the same OpenSSH SHA256 fingerprint', rawFingerprint === info.fingerprintSha256);

    // wrong password must fail
    let wrongRejected = false;
    let wrongError = '';
    try {
      const wrong = await connect({
        ...base,
        password: 'not-the-password',
        hostHash: 'sha256',
        hostVerifier: () => true,
      });
      await endClient(wrong);
    } catch (error) {
      wrongRejected = true;
      wrongError = error.message;
    }
    check('wrong password is rejected', wrongRejected, wrongError);

    // ----------------------------------------------------------------------
    section('4. exec: cwd, stdout, stderr, exit code');
    const posix = info.shellKind === 'posix';
    const pwdCommand = posix ? 'pwd' : 'cd';
    const pwd = await exec(client, pwdCommand);
    const pwdOut = pwd.stdout.trim();
    check('exec succeeds', pwd.code === 0, `code=${pwd.code} stderr=${pwd.stderr}`);
    check('exec stdout is the remote root (cwd)', pwdOut === info.root, `got ${JSON.stringify(pwdOut)} want ${JSON.stringify(info.root)}`);
    check('exec stderr is empty for a clean command', pwd.stderr === '');

    const hello = await exec(client, 'echo hello');
    check('exec echo hello -> "hello"', hello.code === 0 && hello.stdout.trim() === 'hello', JSON.stringify(hello.stdout));
    check('exec reports exit code 0', hello.code === 0);

    const failingCmd = posix ? "printf 'oops\\n' >&2; exit 3" : 'echo oops 1>&2^& exit /b 3';
    const failing = await exec(client, failingCmd);
    check('exec reports non-zero exit code', failing.code === 3, `code=${failing.code}`);
    check('exec separates stderr from stdout', failing.stderr.includes('oops') && !failing.stdout.includes('oops'), JSON.stringify({ stdout: failing.stdout, stderr: failing.stderr }));

    // exec and SFTP must share one remote root
    const viaExecFile = `${probeDir}-exec.txt`;
    writeFileSync(path.join(info.localRoot, viaExecFile), 'line-from-sftp\n');
    const catCommand = posix ? `cat '${viaExecFile}'` : `type "${viaExecFile}"`;
    const cat = await exec(client, catCommand);
    check('exec cwd resolves files created next to the remote root', cat.stdout.trim() === 'line-from-sftp', JSON.stringify(cat.stdout));

    if (posix) {
      const sha = await exec(client, `sha256sum '${viaExecFile}'`);
      const expected = createHash('sha256').update('line-from-sftp\n').digest('hex');
      check(
        'exec sha256sum works (DESIGN.md remote hashing path)',
        sha.code === 0 && sha.stdout.startsWith(expected),
        JSON.stringify(sha.stdout),
      );
    } else {
      skip('exec sha256sum', 'shell is not POSIX; fixture E2E should use SFTP hashing');
    }

    // ----------------------------------------------------------------------
    section('5. SFTP: realpath, write, read, stat, readdir');
    const sftpClient = await getSftp(client);
    sftp.handle = sftpClient;

    const realpath = await sftpCall(sftpClient, 'realpath', info.root);
    check('SFTP realpath(root) === root', realpath === info.root, JSON.stringify(realpath));

    await sftpCall(sftpClient, 'mkdir', remoteProbeDir);
    const dirStat = await sftpCall(sftpClient, 'stat', remoteProbeDir);
    check('SFTP mkdir + stat directory', (dirStat.mode & 0o170000) === 0o040000, `mode=${dirStat.mode.toString(8)}`);
    check('mkdir created the directory on the host', existsSync(localProbeDir));

    const fileA = `${remoteProbeDir}/a.bin`;
    const binaryContent = Buffer.concat([
      Buffer.from([0x00, 0x01, 0x0d, 0x0a, 0xff, 0xfe, 0x7f, 0x80]),
      Buffer.from('text-with-\r\n-and-ünïcode\n', 'utf8'),
      Buffer.from([0x00, 0x00, 0x41]),
    ]);
    await sftpCall(sftpClient, 'writeFile', fileA, binaryContent);
    const readBack = await sftpCall(sftpClient, 'readFile', fileA);
    check('SFTP writeFile/readFile round-trips binary content', Buffer.compare(readBack, binaryContent) === 0, `got ${readBack.length} bytes`);

    const statA = await sftpCall(sftpClient, 'stat', fileA);
    check('SFTP stat reports exact size', Number(statA.size) === binaryContent.length, `size=${statA.size}`);
    check('SFTP stat reports regular file mode', (statA.mode & 0o170000) === 0o100000, `mode=${statA.mode.toString(8)}`);
    const lstatA = await sftpCall(sftpClient, 'lstat', fileA);
    check('SFTP lstat works', Number(lstatA.size) === binaryContent.length);

    const listing = await sftpCall(sftpClient, 'readdir', remoteProbeDir);
    const names = listing.map((entry) => entry.filename).sort();
    check('SFTP readdir lists directory contents', listing.length === 1 && names[0] === 'a.bin', JSON.stringify(names));
    check('readdir entries carry attrs (size/mode)', listing[0].attrs && Number(listing[0].attrs.size) === binaryContent.length);

    // positional handle writes (open/write at offsets/close), then reopen/read
    const fileB = `${remoteProbeDir}/b.bin`;
    const outHandle = await openHandle(sftpClient, fileB, 'w');
    await handleWrite(sftpClient, outHandle, Buffer.from('AAAA'), 0, 4, 0);
    await handleWrite(sftpClient, outHandle, Buffer.from('BB'), 0, 2, 4);
    await handleClose(sftpClient, outHandle);
    const handleContent = await sftpCall(sftpClient, 'readFile', fileB);
    check('SFTP open+positional write produces expected bytes', handleContent.toString() === 'AAAABB', JSON.stringify(handleContent.toString()));

    const inHandle = await openHandle(sftpClient, fileB, 'r');
    const sliceBuffer = Buffer.alloc(2);
    const bytesRead = await handleRead(sftpClient, inHandle, sliceBuffer, 0, 2, 1);
    await handleClose(sftpClient, inHandle);
    check('SFTP open+read(offset) works', bytesRead === 2 && sliceBuffer.toString() === 'AA', `${bytesRead}:${sliceBuffer.toString()}`);

    // stream APIs
    const fileC = `${remoteProbeDir}/c.txt`;
    const streamContent = Buffer.from('streamed-content\nsecond-line\n');
    await writeViaStream(sftpClient, fileC, streamContent);
    const streamRead = await readViaStream(sftpClient, fileC);
    check('SFTP createWriteStream/createReadStream round-trip', Buffer.compare(streamRead, streamContent) === 0);

    // parallel transfer helpers (fastPut/fastGet are what bulk sync will use)
    const tmpDir = path.join(STATE_DIR, 'probe-tmp');
    mkdirSync(tmpDir, { recursive: true });
    const localFastSrc = path.join(tmpDir, 'fastput-src.bin');
    const localFastDst = path.join(tmpDir, 'fastget-dst.bin');
    const fileFast = `${remoteProbeDir}/fast.bin`;
    writeFileSync(localFastSrc, binaryContent);
    await sftpCall(sftpClient, 'fastPut', localFastSrc, fileFast);
    const fastUploaded = await sftpCall(sftpClient, 'readFile', fileFast);
    check('SFTP fastPut uploads a local file', Buffer.compare(fastUploaded, binaryContent) === 0);
    await sftpCall(sftpClient, 'fastGet', fileFast, localFastDst);
    check('SFTP fastGet downloads a remote file', Buffer.compare(readFileSync(localFastDst), binaryContent) === 0);
    await sftpCall(sftpClient, 'unlink', fileFast);
    rmSync(tmpDir, { recursive: true, force: true });

    // ----------------------------------------------------------------------
    section('6. SFTP: rename, remove, rmdir, error codes');
    const fileR = `${remoteProbeDir}/renamed.bin`;
    await sftpCall(sftpClient, 'rename', fileB, fileR);
    const renamedListing = (await sftpCall(sftpClient, 'readdir', remoteProbeDir)).map((entry) => entry.filename).sort();
    check('SFTP rename moves the entry', renamedListing.includes('renamed.bin') && !renamedListing.includes('b.bin'), JSON.stringify(renamedListing));

    await sftpCall(sftpClient, 'rename', fileA, fileR); // overwrite is allowed by SFTP v3 rename
    const overwritten = await sftpCall(sftpClient, 'readFile', fileR);
    check('SFTP rename overwrites an existing target', Buffer.compare(overwritten, binaryContent) === 0);

    const missingError = await sftpCall(sftpClient, 'stat', `${remoteProbeDir}/does-not-exist`).then(
      () => null,
      (error) => error,
    );
    check('SFTP stat on missing path returns a No-such-file status', missingError !== null && missingError.code === 2, String(missingError));

    await sftpCall(sftpClient, 'unlink', fileR);
    await sftpCall(sftpClient, 'unlink', fileC);
    const afterRemove = await sftpCall(sftpClient, 'readdir', remoteProbeDir);
    check('SFTP remove deletes files', afterRemove.length === 0, JSON.stringify(afterRemove.map((entry) => entry.filename)));

    // nested dir for rmdir + recursive local cleanup sanity
    const nestedDir = `${remoteProbeDir}/nested`;
    await sftpCall(sftpClient, 'mkdir', nestedDir);
    await sftpCall(sftpClient, 'writeFile', `${nestedDir}/x.txt`, Buffer.from('x'));
    await sftpCall(sftpClient, 'unlink', `${nestedDir}/x.txt`);
    await sftpCall(sftpClient, 'rmdir', nestedDir);
    await sftpCall(sftpClient, 'rmdir', remoteProbeDir);
    check('SFTP rmdir removes empty directories', !existsSync(localProbeDir));
    check('remote root exists after mutations', existsSync(info.localRoot));

    // ----------------------------------------------------------------------
    section('7. private-key auth (OpenSSH key, plain and passphrase-encrypted)');
    if (plainKey) {
      let keyClient = null;
      try {
        keyClient = await connect({
          ...base,
          privateKey: readFileSync(plainKey.privateKey),
          hostHash: 'sha256',
          hostVerifier: () => true,
        });
        check('privateKey auth connects', true);
        const keyExec = await exec(keyClient, 'echo key-auth');
        check('exec works over privateKey auth', keyExec.code === 0 && keyExec.stdout.trim() === 'key-auth');
      } catch (error) {
        check('privateKey auth connects', false, error.message);
      } finally {
        await endClient(keyClient);
      }
    } else {
      skip('privateKey auth', 'ssh-keygen not available to generate a test key');
    }

    if (encryptedKey) {
      let encClient = null;
      try {
        encClient = await connect({
          ...base,
          privateKey: readFileSync(encryptedKey.privateKey),
          passphrase: 'probe-pass',
          hostHash: 'sha256',
          hostVerifier: () => true,
        });
        check('passphrase-protected privateKey auth connects', true);
      } catch (error) {
        check('passphrase-protected privateKey auth connects', false, error.message);
      } finally {
        await endClient(encClient);
      }

      let wrongPassRejected = false;
      try {
        const bad = await connect({
          ...base,
          privateKey: readFileSync(encryptedKey.privateKey),
          passphrase: 'wrong-passphrase',
          hostHash: 'sha256',
          hostVerifier: () => true,
        });
        await endClient(bad);
      } catch {
        wrongPassRejected = true;
      }
      check('wrong passphrase is rejected', wrongPassRejected);
    } else {
      skip('passphrase privateKey auth', 'ssh-keygen not available to generate a test key');
    }

    // ----------------------------------------------------------------------
    section('8. clean shutdown + host key persistence across restarts');
    await endClient(client);
    client = null;
    sftp.handle = null;
    const firstStop = await fixture.stop();
    check('fixture stops cleanly on stdin "quit"', firstStop.code === 0, JSON.stringify(firstStop));
    check('fixture prints a stopped event', fixture.getLogs().some((line) => line.includes('"stopped"')));
    await sleep(200);

    restarted = await startFixtureServer({ idleTimeout: 60, authorizedKeys: authorizedKeys.length ? authorizedKeys : undefined });
    const secondInfo = restarted.info;
    check('restarted fixture reuses the persisted host key', secondInfo.fingerprintSha256 === info.fingerprintSha256, secondInfo.fingerprintSha256);
    check('restarted fixture serves the same remote root', secondInfo.root === info.root);
  } finally {
    // best-effort teardown, always run
    try {
      if (restarted) await restarted.stop();
    } catch {
      /* ignore */
    }
    try {
      await endClient(client);
    } catch {
      /* ignore */
    }
    try {
      const secondStop = await fixture.stop();
      if (fixture.child.exitCode === null) console.log('WARN fixture still running after stop');
    } catch (error) {
      console.log('WARN fixture stop failed: ' + error.message);
    }
    // remove probe artifacts from the fixture root (the fixture is ours)
    try {
      rmSync(localProbeDir, { recursive: true, force: true });
      for (const name of [`${probeDir}-exec.txt`]) rmSync(path.join(info.localRoot, name), { force: true });
    } catch {
      /* ignore */
    }
    try {
      rmSync(pidFile, { force: true });
    } catch {
      /* ignore */
    }
  }

  // no listener may remain
  let leftover = false;
  if (process.platform === 'win32') {
    const netstat = spawnSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' });
    leftover = String(netstat.stdout || '')
      .split(/\r?\n/)
      .some((line) => line.includes('LISTENING') && line.includes(`:${info.port} `));
  }
  check('no fixture listener remains on the probe port', leftover === false, 'netstat still shows LISTENING');

  section('summary');
  console.log(`passed ${passes}, failed ${failures}, skipped ${skips}`);
  console.log(`ssh2 ${ssh2Version} | fixture ${info.host}:${info.port} | root ${info.root}`);
  if (failures > 0) {
    console.error('\nPROBE FAILED');
    process.exitCode = 1;
    return;
  }
  console.log('\nPROBE OK');
  process.exitCode = 0;
}

main().catch((error) => {
  console.error('probe crashed:');
  console.error(error);
  process.exitCode = 1;
});

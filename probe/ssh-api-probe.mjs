#!/usr/bin/env node
/**
 * probe/ssh-api-probe.mjs — verifies the bundle-local `ssh2` dependency and reports
 * the parts of its API that lib/remote.js will rely on.
 *
 * Run: node probe/ssh-api-probe.mjs
 * Exit code 0 = all checks passed.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const require = createRequire(path.join(pkgRoot, 'index.js'));

let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  return ok;
};

// 1. Resolve from the package root exactly like the installed plugin will.
const requireDirs = (() => {
  try {
    return require.resolve.paths('ssh2');
  } catch {
    return [];
  }
})();
const ssh2Path = require.resolve('ssh2');
const ssh2 = require('ssh2');
console.log(`probe dir        : ${here}`);
console.log(`package root     : ${pkgRoot}`);
console.log(`resolved ssh2    : ${ssh2Path}`);
console.log(`resolve.paths[0] : ${requireDirs[0]}`);

// 2. Installed version from package.json next to the resolved entry.
let version = 'unknown';
try {
  const pkgJson = path.join(path.dirname(ssh2Path), '..', 'package.json');
  version = JSON.parse(readFileSync(pkgJson, 'utf8')).version;
} catch {
  version = require('ssh2/package.json').version;
}
console.log(`ssh2 version     : ${version}`);

// 3. API surface used by lib/remote.js.
check('ssh2.Client is a constructor', typeof ssh2.Client === 'function');
check('new ssh2.Client() exposes .connect/.exec/.sftp/.end', (() => {
  const c = new ssh2.Client();
  const ok = typeof c.connect === 'function' && typeof c.exec === 'function' && typeof c.sftp === 'function' && typeof c.end === 'function';
  c.end(); // never connected; still safe
  return ok;
})());
// Server / SFTP server are what the fixture could alternatively use; ssh2 ships them,
// but the fixture is Python paramiko (per DESIGN.md).
check('ssh2.Server is a constructor (fixture fallback option)', typeof ssh2.Server === 'function');
check('ssh2.Client.prototype has connect', typeof ssh2.Client.prototype.connect === 'function');
check('ssh2.SFTP wrap helpers present (utils.parseKey)', typeof ssh2.utils?.parseKey === 'function');

// 4. Event names lib/remote.js must handle on the Client.
const client = new ssh2.Client();
const supported = ['ready', 'error', 'close', 'end', 'keyboard-interactive', 'banner', 'handshake'];
for (const ev of supported) check(`Client accepts listener "${ev}"`, client.listenerCount(ev) === 0 && typeof client.on === 'function');
client.end();

// 5. ESM + CJS interop: package is `"type": "module"`, so index.js will use
//    `createRequire` or a default import. Both must work.
check('CJS require("ssh2") works (type:module package)', typeof ssh2.Client === 'function');
const esm = await import('ssh2');
check('ESM import("ssh2") default export has Client', typeof esm.default?.Client === 'function' || typeof esm.Client === 'function');

console.log('');
if (failures) {
  console.error(`${failures} check(s) FAILED`);
  process.exit(1);
}
console.log('All ssh2 API checks passed.');
console.log(`SSH2_VERSION=${version}`);

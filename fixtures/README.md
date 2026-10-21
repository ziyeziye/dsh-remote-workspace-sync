# SSH/SFTP test fixture (remote-workspace-sync)

A loopback-only SSH server for the plugin's E2E tests. Python 3 + paramiko,
with a real SFTP subsystem (chrooted to a fixture directory) and exec through a
real shell. It is a test double for "the remote server", not an sshd.

## Safety

- Binds **127.0.0.1 only**. `--host` accepts loopback IPs; binding anything else
  requires `--allow-non-loopback` (do not use on untrusted networks).
- Throwaway test credentials: **user `dsh`, password `dsh-test`** (change with
  `--user` / `--password`; still loopback-only).
- The remote root defaults to `fixtures/.state/remote-root`, is auto-created,
  and is refused if it is a filesystem root or the current user's home
  (`--allow-unsafe-root` bypasses; don't). Point `--root` at a scratch dir.
- SFTP is chrooted: any canonical path that resolves outside `--root` is denied
  and logged (`sftp_denied`).
- **exec is NOT sandboxed.** Commands run as real subprocesses on this machine
  with `cwd = --root`. Only run commands a test controls.
- Host keys and probe state live under `fixtures/.state/` and are not source
  files (see `.gitignore`). Deleting `fixtures/.state/host_keys/` rotates the
  host fingerprint; clear the plugin's known-hosts entry at the same time.
- The server never needs to outlive a test: it stops on stdin `quit`, Ctrl-C
  (SIGINT; SIGTERM where the platform delivers it), `--idle-timeout`, or by
  killing the pid from `--pid-file`. The Node helper also kills leftovers when
  the test process exits.

## Requirements

- The bundled Python runtime has paramiko installed (already done in this
  workspace; recreate with):

  ```
  python -m pip install paramiko
  ```

- On Windows the fixture prefers **Git Bash** (`bash.exe`) for exec and for
  POSIX remote paths: `pwd`, `sha256sum`, `mkdir -p`, `rm -rf`, quoting behave
  like a small Linux host. Without Git Bash it falls back to `cmd.exe` with
  Windows-style remote paths (`--path-mode native`).

## Start / stop

Standalone (fixed port; the first stdout line is a JSON listening record):

```
python fixtures/test-ssh-server.py --port 2222 --pid-file fixtures/.state/test-server.pid
```

Typical first line:

```json
{"event":"listening","host":"127.0.0.1","port":2222,"user":"dsh","password":"dsh-test","root":"<repo-posix>/fixtures/.state/remote-root","localRoot":"<repo>\\fixtures\\.state\\remote-root","method":"password","shell":"<git-bash>\\usr\\bin\\bash.EXE","shellKind":"posix","pathMode":"posix","hostKey":"...\\host_rsa","keyType":"ssh-rsa","fingerprintSha256":"SHA256:5WZgrP9tL8PZJgchCOhzZQATJNziDpd73LyRO8p3Vxo","fingerprintHex":"e56660ac...","pid":1234,"pidFile":"..."}
```

Use `--port 0` for an ephemeral port (best for parallel tests; the real port is
in the JSON line).

Stop it by writing `quit` to its stdin, `Ctrl-C`, or:

```powershell
$pid = (Get-Content fixtures/.state/test-server.pid | ConvertFrom-Json).pid
Stop-Process -Id $pid
```

From Node (recommended; start + ready parse + clean stop + crash cleanup):

```js
import { startFixtureServer } from '../fixtures/fixture-server.mjs';

const fixture = await startFixtureServer({ idleTimeout: 600, pidFile: 'fixtures/.state/e2e-server.pid' });
// fixture.info: host, port, user, password, root (POSIX remote dir), localRoot, fingerprintSha256, fingerprintHex, shell, shellKind, pathMode
// fixture.root / fixture.port / fixture.logs / fixture.exited are convenience getters
await fixture.stop(); // writes "quit", waits for exit, then kills if needed
```

## Remote root, paths, exec

- `root` in the JSON line is the **remote** path clients should use (POSIX,
  e.g. `<repo-posix>/fixtures/.state/remote-root` on Windows with Git Bash).
  `localRoot` is the same directory as a host path for test-side assertions.
- SFTP paths are always POSIX and chrooted to `root`; `.` / `..` are resolved and
  cannot escape. `realpath` returns the POSIX path.
- exec runs `shell -c <command>` with `cwd = --root`, empty stdin, separate
  stdout/stderr, and the process exit code. So `pwd` prints `root`, and
  `cat some-file` sees files written through SFTP.
- Path/shell modes: `pathMode: "posix"` needs a POSIX shell (bash/sh) and maps
  `D:\...` <-> `/d/...` (MSYS form); `pathMode: "native"` (cmd/PowerShell) uses
  `D:/...` style remote paths. `--path-mode` forces one; mismatch is rejected.

## Options

| Flag | Default | Meaning |
| --- | --- | --- |
| `--host` | `127.0.0.1` | loopback bind address |
| `--port` | `2222` | TCP port; `0` = ephemeral |
| `--root` | `fixtures/.state/remote-root` | SFTP chroot + exec cwd |
| `--user` / `--password` | `dsh` / `dsh-test` | password auth credentials |
| `--host-key` | `fixtures/.state/host_keys/host_<type>` | persisted private host key (generated on first run, `.pub` written next to it) |
| `--key-type` | `rsa` | `rsa` \| `ed25519` \| `ecdsa` for a newly generated host key |
| `--shell` | `auto` | `auto` \| `bash` \| `sh` \| `cmd` \| `powershell` \| absolute path |
| `--path-mode` | `auto` | `posix` \| `native` (see above) |
| `--exec-timeout` | `120` | seconds per exec command (exit code 124 on timeout) |
| `--idle-timeout` | `0` | exit after N idle seconds with no connections (self-destruct for crashed tests) |
| `--authorized-key` | none | `.pub` file (or directory of `*.pub`) allowed for publickey auth; repeatable |
| `--pid-file` | none | write `{"pid","port"}` JSON; removed on clean exit |
| `--allow-non-loopback` | off | disable the loopback guard (not for normal use) |
| `--allow-unsafe-root` | off | allow `/`, a drive root or home as `--root` |

Auth: password is always enabled; publickey becomes available when at least one
`--authorized-key` is given (private-key auth test path). No keyboard-interactive,
no SSH agent, no shell/pty (exec only).

## Implemented operations

SFTP (paramiko `SFTPServerInterface`): `list_folder` (readdir incl. `.`/`..`),
`stat`, `lstat`, `open` (read/write/append/create/truncate/exclusive), `read`,
`write` (positional), `fstat`, `fsetstat`, `close`, `mkdir`, `rmdir`, `remove`
(unlink), `rename` (overwrites the target, like `rename(2)`), `realpath`
(canonicalize), `readlink`, `symlink`, `chattr`/`setstat` (mode/mtime/size).
Not implemented: `statvfs`, OpenSSH extensions (`posix-rename`, `fsync`,
hardlink), recursive mkdir/rmdir, shell/pty.

exec: `shell -c command`, cwd = root, empty stdin, stdout/stderr split, exit
status, 120 s default timeout. Commands are not sandboxed.

## Verification probe

`node probe/ssh-probe.mjs` starts this fixture on an ephemeral port, exercises
password + private-key auth, host-key TOFU, exec, and the full SFTP surface over
real `ssh2`, then stops it and asserts nothing is left listening. It prints
`PROBE OK` and exits 0 on success. The maintainer-side verified transcript lives
in the git-ignored `docs/transport-notes.md`; the same contracts are covered by
`tests/remote-e2e.mjs` and `tests/app-e2e.mjs`, which run in CI.

## Troubleshooting

- `cannot bind 127.0.0.1:2222` - port already in use (another fixture run?);
  use `--port 0` or stop the old process.
- `paramiko is not installed` - run the pip command above with the bundled
  Python.
- exec `pwd` fails / paths look like `D:/...` - no Git Bash found; install Git
  for Windows or start with `--path-mode native` and use cmd-compatible
  commands.
- `sftp_denied` in the JSON log - a path escaped `--root`; fix the caller.
- Windows symlinks may require Developer Mode / admin; SFTP `symlink` returns a
  permission status otherwise.

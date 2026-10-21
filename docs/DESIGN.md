# Remote Workspace Sync — design contract (v1)

Status: provisional; recon teammates validate APIs and may propose corrections.

## Product requirements (from the user)

1. When a workspace is opened, the user can configure a remote server address and the remote folder used for storage.
2. Existing workspaces can be configured too (not only new ones).
3. Optional auto-sync on local change, **off by default**; manual sync is always available.
4. The agent (AI) can operate the remote server: list, read, write, exec, compare, sync.
5. The remote folder setting is chosen with a live remote directory browser ("实时获取位置").
6. When local and remote differ, compare and tell the user **in the conversation** what differs and what syncing would do (consequences), then ask whether to sync to local or to remote.
7. Provide a "test connection" action.

## Surfaces

- **Settings section** `settings.section` (id `remote-sync`): workspace picker, full remote config form, live remote directory browser, test connection, compare + sync panel.
- **Sidebar footer action** `sidebar.footer.action`: opens the same management panel as an overlay from anywhere (works even before a session exists).
- **Composer dock** `conversation.composer.dock`: ambient per-session status for the current workspace; shows unconfigured state with a configure button, or configured state with diff counts and push/pull actions. Opens the panel overlay.
- The panel overlay is registered once in `shell.overlay`, controlled by a module-scoped client store.

## Transport

- SSH through the `ssh2` npm package (bundle-local `node_modules`, installed with `--ignore-scripts`; optional native deps are not used).
- Auth: password, private key (path + optional passphrase), or SSH agent when available. Host key: trust-on-first-use fingerprint stored in `$DSH_HOME/remote-workspace-sync/known-hosts.json`; a changed key is a hard error until the user explicitly retrusts.
- Host key and credentials never leave the Host process. The Client only sees sanitized config (no secrets).

## Storage

- Config: `$DSH_HOME/remote-workspace-sync/config.json`, keyed by workspace id, holding host, port, user, auth type, key path, remote dir, excludes, autoSync, backup, allowExec. Passwords/passphrases are stored through `ctx.credentials` if it accepts arbitrary string refs; otherwise a separate 0600-style `secrets.json` with a warning in the README.
- Known host fingerprints: `$DSH_HOME/remote-workspace-sync/known-hosts.json`.
- Refresh/compare cache is in memory only.

## Diff semantics

Tree comparison over local workspace root vs remote dir, excluding `.git`, `node_modules`, `.dsh-remote-sync-backup`, plus user-configured glob-ish exclude names. Entry kinds:

- `local-only` (push creates / pull deletes)
- `remote-only` (push deletes / pull creates)
- `different` (content or type differs; push overwrites remote / pull overwrites local)
- `type-mismatch` (file vs directory)
- `same`

Comparison uses size + mtime first, and hashes (`sha256`) when size matches but mtime differs. Remote hashing uses `sha256sum` via exec when available, otherwise streams over SFTP.

Before a destructive sync, the target side is backed up under `.dsh-remote-sync-backup/<ISO timestamp>/` (config `backup` default true). Sync plan reports counts, bytes, and every entry with its action and consequence. Sync direction:

- `push`: local → remote (remote becomes a mirror of local when `deleteExtras` is on)
- `pull`: remote → local (local becomes a mirror of remote when `deleteExtras` is on)

Auto-sync (off by default): debounce local filesystem changes and push additions/modifications. Deletions are not propagated automatically unless `autoSyncDeletes` is enabled. Excluded, >20 MiB, and backup paths are skipped. Errors surface in the dock status.

## Agent integration

Registered tools (names provisional until tool-API recon):

- `remote_status` — config/connection/compare summary for the current workspace
- `remote_diff` — detailed difference list + consequence summary
- `remote_sync` — `{ direction: 'push' | 'pull', dryRun?: boolean, deleteExtras?: boolean }`
- `remote_list`, `remote_read`, `remote_write`, `remote_exec`, `remote_test_connection`

System prompt section: short capability description. On `agent/created`, if the session's workspace has a remote config, the plugin compares in the background; when differences exist it injects a context message listing the differences and consequences and instructing the agent to ask the user (via the question tool) whether to sync to local, to remote, or do nothing. Once per session unless differences change.

## HTTP API (same-origin, JSON; prefix `/remote-workspace-sync/api`)

- `GET /workspaces` → `[{ id, title, path }]`
- `GET /config?workspaceId=` → sanitized config
- `POST /config` → save config (+ optional ad-hoc secrets)
- `POST /test` → connection test (draft config or saved workspace)
- `POST /browse` → live remote directory listing (draft config or saved workspace)
- `GET /status?workspaceId=|sessionId=` → configured/connected/autoSync/last compare summary
- `GET /diff?workspaceId=` → entries + plan/consequences
- `POST /sync` → apply or dry-run push/pull
- `POST /trust-host` → explicit host key retrust
- `POST /auto-sync` → toggle auto-sync

## Module layout

- `index.js` — Host plugin entry: service wiring, prompt section, agent tools, authenticated HTTP routes, auto-sync lifecycle
- `lib/app.js` — application service shared by routes and tools (config, connection pool, compare, sync, watcher, mismatch notice)
- `lib/remote.js` — SSH connection + SFTP/exec operations + trusted-host fingerprint check
- `lib/sync.js` — tree comparison, sync planning/execution, backups, single-file push
- `lib/filediff.js` — per-file line diff (LCS, binary/large-file handling)
- `lib/local.js` — local workspace walk/hash/backup helpers
- `lib/store.js` — config store, known-hosts store, sanitization (BOM-tolerant JSON)
- `lib/secrets.js` — password/passphrase refs in the Harness credential service
- `lib/workspaces.js` — workspace resolution helpers (explicit id / session id / live agent → cwd → workspace)
- `lib/tools.js`, `lib/routes.js` — raw-JSON-Schema agent tools and `connection.fetch` HTTP routes
- `client.js` — Client module: settings section, composer dock pill, sidebar footer action, overlay panel, remote folder browser
- `tests/` — sync unit test + transport E2E + app/routes/watcher/notice E2E
- `fixtures/`, `probe/` — loopback SSH/SFTP test fixture and transport probes

## As-built deltas (final)

- Configuration model v2: reusable **server profiles** (`servers`) hold host/port/username/auth/key path and secrets; each workspace stores only `serverId`, `remoteDir` and sync flags. Legacy inline workspace configs are migrated on startup. The conversation/dock configuration panel therefore only asks for a server profile + remote folder + sync settings.
- HTTP uses `ctx.connection.fetch.register` exact routes under `/api/remote-workspace-sync/*`. **The exact-route registry is keyed by pathname only**, so a path may be registered once with a `methods` array (the `/config` GET+POST are one route); duplicate paths throw and would silently drop later route registrations.
- Secrets use `ctx.credentials` refs keyed by server id (`REMOTE_SYNC_SERVER_<ID>_PASSWORD|PASSPHRASE`); legacy workspace-keyed refs are migrated.
- Host `inject` = `agents, credentials, systemPrompt, tools, workingDirectory, workspaceRegistry`; `connection` is optional via `ctx.inject` so non-Web profiles still mount.
- Tools are raw `ToolDefinition` objects (no imports from Harness packages): parameters are the enforced JSON-Schema subset and every `execute` validates its own args; results are lossless JSON.
- `remote_sync` defaults to `dryRun: true`; the session-start mismatch notice is an injected `user/message` with `source.kind = 'remote-workspace-sync'` that instructs the agent to call `ask_user_question`; programmatic `userQuestions.ask` is intentionally not used.
- SSH uses the bundle-local `ssh2` dependency (`import ssh2 from 'ssh2'` because it is CJS); host keys are trust-on-first-use, a changed key is a hard error until `/trust-host`.
- SFTP directory creation is anchored at the configured remote directory (chroot/restricted SFTP servers reject root-relative walks); `realpath` canonicalizes the remote base on connect, and an empty remote directory is allowed for server-only connection tests.
- Empty directories and symbolic links are not synchronized in v1.
- Per-file resolution: `fileDiff` (line diff), `resolveFile` (accept local or remote for exactly one path, backup then write/delete), and `excludePath` (persist exact path / dir tree into workspace excludes) are exposed as `GET /file-diff`, `POST /resolve-file`, `POST /exclude` and as agent tools `remote_file_diff`, `remote_resolve_file`, `remote_exclude`. The UI renders them in a centered fixed overlay above the main panel.
- Performance/merge revision: remote tree scans use one GNU `find -printf` exec (fallbacks `/usr/bin/find`, `gfind`, then SFTP), remote hashes are cached against a path+size+mtime snapshot, and compare phase timings are returned to the UI. `POST /merge-file` applies a user-composed merge result to local and/or remote with backups; the merge editor is side-by-side with per-hunk decisions and theme-safe colors.


## Verification

- Local fixture SSH server (Python paramiko) on 127.0.0.1 with SFTP + exec, a temp remote root, password and public-key auth.
- `tests/sync-unit.mjs` — compare/plan/apply/backup/excludes against a real local filesystem and a fake remote tree.
- `tests/remote-e2e.mjs` — `lib/remote.js` against the fixture: TOFU fingerprint, test(), exec (cwd/stdout/stderr/exit code), SFTP read/write/list/hash/backup/unlink/rmdir, absolute browse, changed host key rejection + retrust, bad credentials.
- `tests/app-e2e.mjs` — `RemoteSyncApp` + HTTP route handlers + auto-sync watcher + mismatch notice injection: config save/read, test, browse, diff, push/pull, status, auto-sync on/off, agent notice once per session, tool helpers, error envelope.
- Installed-plugin verification: bundle install applied; four Client slot entries active (`settings.section`, `composer.dock`, `sidebar.footer.action`, `shell.overlay`); agent tools callable from a live session; remote test/list/read/write/exec/diff/push/pull exercised against the fixture.
- Browser visual/interaction rendering remains unverified (no browser control in this session); HTTP route presence beyond the authenticated bridge is verified at handler level only.


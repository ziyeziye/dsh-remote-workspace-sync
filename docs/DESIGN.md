# Remote Workspace Sync — design contract

Status: **as-built**. v1.0.0 shipped on 2026-10-20; v1.3.0 is the current release. Verified against DSH **0.4.0-rc.1** (Tauri desktop) and **0.4.0-rc.2** (profile `desktop`, Web GUI and Electron desktop) and against a real SSH server (PolyBot workspace, ~2,000 entries) in addition to the loopback paramiko fixture.

## Product requirements (from the user)

1. When a workspace is opened, the user can configure a remote server address and the remote folder used for storage.
2. Existing workspaces can be configured too (not only new ones).
3. Optional auto-sync on local change, **off by default**; manual sync is always available.
4. The agent (AI) can operate the remote server: list, read, write, exec, compare, sync.
5. The remote folder setting is chosen with a live remote directory browser ("实时获取位置").
6. When local and remote differ, compare and tell the user **in the conversation** what differs and what syncing would do (consequences), then ask whether to sync to local or to remote.
7. Provide a "test connection" action.

## Surfaces

- **Settings section** `settings.section` (id `remote-sync`): workspace picker, full remote config form, live remote directory browser ("新建文件夹" included), test connection checklist, compare + sync panel.
- **Sidebar footer action** `sidebar.footer.action`: opens the same management panel as an overlay from anywhere (works even before a session exists).
- **Composer dock** `conversation.composer.dock`: ambient per-session status for the current workspace; state machine, see "v1.1.0 as-built deltas". Opens the panel overlay on the relevant tab.
- The panel overlay is registered once in `shell.overlay`, controlled by a module-scoped client store. The per-file diff/merge editor is a second centered fixed overlay above the panel.

## Transport

- SSH through the `ssh2` npm package (bundle-local `node_modules`, installed with `--ignore-scripts`; optional native deps are not used).
- Auth: password, private key (path + optional passphrase), or SSH agent when available. Host key: trust-on-first-use fingerprint stored in `$DSH_HOME/remote-workspace-sync/known-hosts.json`; a changed key is a hard error until the user explicitly retrusts.
- Host key and credentials never leave the Host process. The Client only sees sanitized config (no secrets).
- Every long SFTP operation is timeout- and abort-guarded (see v1.1.0 deltas); only connection-level errors invalidate the shared connection.

## Storage

- Config: `$DSH_HOME/remote-workspace-sync/config.json`, v2 model: reusable server profiles (`servers`) plus per-workspace `{ serverId, remoteDir, excludes, autoSync, autoSyncDeletes, backup, backupKeep, manualDeleteExtras, startupCheck, maxEntries, allowExec }`. Passwords/passphrases are stored through `ctx.credentials` refs keyed by server id (`REMOTE_SYNC_SERVER_<ID>_PASSWORD|PASSPHRASE`); legacy workspace-keyed refs are migrated.
- Known host fingerprints: `$DSH_HOME/remote-workspace-sync/known-hosts.json`.
- Refresh/compare cache is in memory only (`diffCache`, short TTL, keyed by workspace id).
- Remote and local backups live under `.dsh-remote-sync-backup/<ISO stamp>/` on the target side, retained according to `backupKeep` (v1.1.0).

## Diff semantics

Tree comparison over local workspace root vs remote dir, excluding `.git`, `node_modules`, `.dsh-remote-sync-backup`, plus user-configured glob-ish exclude names. Entry kinds:

- `local-only` (push creates / pull deletes)
- `remote-only` (push deletes / pull creates)
- `different` (content or type differs; push overwrites remote / pull overwrites local)
- `type-mismatch` (file vs directory)
- `same`
- `dir` (directory entries are listed/counted in v1.1.0; sizes render as "—")

Comparison uses size + mtime first, and hashes (`sha256`) when size matches but mtime differs. Remote hashing uses `sha256sum` via exec when available, otherwise streams over SFTP. Every `different` entry keeps a machine-readable `reason` (`size` | `content` | `mtime`) and `hashUnavailable` so presentation layers can separate verified differences from mtime-only candidates.

Before a destructive sync, the target side is backed up under `.dsh-remote-sync-backup/<ISO timestamp>/` (config `backup` default true). Sync plan reports counts, bytes, and every entry with its action and consequence. Sync direction:

- `push`: local → remote (remote becomes a mirror of local when `deleteExtras` is on)
- `pull`: remote → local (local becomes a mirror of remote when `deleteExtras` is on)

`sync({ paths })` compares/syncs only those relative paths: it stats each path locally, stats/hashes it remotely and builds the diff entries directly instead of scanning the whole tree (falling back to the full tree for directories or missing paths).

Auto-sync (off by default): debounce local filesystem changes and push additions/modifications. Deletions are not propagated automatically unless `autoSyncDeletes` is enabled. Excluded, >20 MiB, and backup paths are skipped. Failures are visible through `autoSyncHealth` (v1.1.0); see below.

## Agent integration

Twelve tools are registered as raw `ToolDefinition` objects (names are the public contract):

| # | Tool | Kind | Notes |
|---|---|---|---|
| 1 | `remote_status` | read-only | config/connection/compare summary + `active`, `autoSyncHealth`, `lastStartupCheck`, `lastSync` |
| 2 | `remote_sync_status` | read-only / cancel | `{ workspaceId?, operationId?, cancel? }` → `{ summary, operation, finished, ageMs, result? }`; the summary distinguishes a running operation from one that already finished (completed/failed, with the latest result) |
| 3 | `remote_diff` | read-only | diff entries + push/pull plans; `limit`/`offset`/`refresh`; reason-grouped summary; plans keep only the zh description |
| 4 | `remote_sync` | write | `{ direction, dryRun? (default true), deleteExtras? (config fallback), paths?, waitMs? }`; soft timeout returns `{ ok, pending, operationId, summary, hint }` |
| 5 | `remote_list` | read-only | `path`, `offset`, `limit` (200/2000, paginated server-side) + `totalDirs`/`totalFiles`/`nextOffset`/`truncated` |
| 6 | `remote_read` | read-only | `path`, `offset`, `maxBytes` (default 64 KiB) → `truncated`/`nextOffset`/`totalSize` |
| 7 | `remote_write` | write | `path`, `content` (≤8 MiB), `backup?` |
| 8 | `remote_exec` | write | `command`, `timeoutMs?`, `maxOutputBytes?` (64 KiB default, 1 MiB max; head 60% + tail 40%) |
| 9 | `remote_file_diff` | read-only | `path`, `includeText?` (default false), `maxHunkLines?` (200); hunks ±3 context, no `same`/full text by default |
| 10 | `remote_resolve_file` | write | `path`, `direction` (push=accept local / pull=accept remote); one file only |
| 11 | `remote_exclude` | write | `path`, `kind` (file/dir); persists excludes only |
| 12 | `remote_test_connection` | read-only probe | writes and removes one probe file when the directory is writable |

Every `execute` wraps errors as `throw new Error('[CODE] message。下一步：<hint>')` with a `code → hint` map covering at least `NOT_CONFIGURED`, `SERVER_NOT_CONFIGURED`, `REMOTE_DIR_NOT_CONFIGURED`, `HOST_KEY_CHANGED`, `SSH_TIMEOUT`, `SSH_HANDSHAKE`, `BUSY`, `ABORTED`, `SFTP_TIMEOUT`, `EXEC_DISABLED`, `TOO_MANY_ENTRIES`, `INVALID_ARGUMENT`.

System prompt section: short capability text (~150–200 chars; `order` 2550 by default): remote sync installed / where to configure, `remote_sync` defaults to dry-run and needs user confirmation, auto-sync pushes only (never pulls), long syncs use `remote_sync_status`, and the startup notice is a background hint that must not hijack the user's current request. On `agent/created`, if the session's workspace has a remote config and `startupCheck` is on, the plugin compares in the background (reusing a diff cache when fresh); when real differences exist it injects a context message (see the "Session-start check" delta for the exact definition of a real difference). The notice is conditional background information — it does not force `ask_user_question` and does not ask the agent to interrupt the user's task. Pure mtime candidates are counted but not injected.

## HTTP API (same-origin, JSON; prefix `/api/remote-workspace-sync`)

The exact-route registry is keyed by pathname only, so one path may appear once with a `methods` array. Envelope: `{ ok: true, value }` / `{ ok: false, error: { code, message, details? } }`.

| Path | Methods | Purpose |
|---|---|---|
| `/workspaces` | GET | workspace list |
| `/servers` | GET, POST | list/upsert reusable server profiles |
| `/servers/delete` | POST | delete server profile (in-use refused) |
| `/config` | GET, POST | sanitized workspace config / save config |
| `/test` | POST | connection test (saved workspace, server draft, or ad-hoc) |
| `/browse` | POST | live remote directory listing |
| `/mkdir` | POST | create a remote directory (v1.1.0) |
| `/file-diff` | GET | per-file line diff (UI gets full text) |
| `/resolve-file` | POST | accept local/remote for one file |
| `/resolve-files` | POST | batch per-file accept |
| `/merge-file` | POST | apply a user-composed merge result |
| `/exclude` | POST | persist exclude path(s) |
| `/gitignore` | GET | one-shot `.gitignore` import preview (v1.1.0) |
| `/status` | GET | status incl. `active`, `autoSyncHealth`, `lastStartupCheck`, `lastSync` |
| `/diff` | GET | diff entries + plan/consequences: `limit` (default 500, max 2000), `refresh`; plans carry zh+en descriptions |
| `/sync` | POST | dry-run or apply push/pull (`paths`, `waitMs` is client/tool-level); result includes `operationId`, `aborted`, `partial` |
| `/sync/cancel` | POST | cancel the active manual sync/compare (v1.1.0) |
| `/trust-host` | POST | explicit host key retrust |
| `/auto-sync` | POST | toggle auto-sync |

## Module layout

- `index.js` — Host plugin entry: service wiring, prompt section, agent tools, authenticated HTTP routes, auto-sync lifecycle
- `lib/app.js` — application service shared by routes and tools (config, connection pool, compare, sync, operation registry, watcher, health, startup check, backups)
- `lib/remote.js` — SSH connection + SFTP/exec operations + trusted-host fingerprint check + per-op timeout/abort wrappers
- `lib/sync.js` — tree comparison, sync planning/execution, backups, single-file push
- `lib/filediff.js` — per-file line diff (LCS, binary/large-file handling)
- `lib/local.js` — local workspace walk/hash/backup helpers
- `lib/store.js` — config store, known-hosts store, sanitization/normalization (BOM-tolerant JSON)
- `lib/state.js` — runtime-state store (`state.json`): atomic + throttled persistence of last sync results, auto-sync health, startup-check timestamps, unapplied watcher changes and the `inProgress` marker; corruption-safe reads
- `lib/secrets.js` — password/passphrase refs in the Harness credential service
- `lib/workspaces.js` — workspace resolution helpers (explicit id / session id / live agent → cwd → workspace)
- `lib/tools.js`, `lib/routes.js` — raw-JSON-Schema agent tools and `connection.fetch` HTTP routes
- `client.js` — Client module: settings section, composer dock pill, sidebar footer action, overlay panel, remote folder browser, merge editor
- `tests/` — sync unit test + transport E2E + app/routes/watcher/notice E2E
- `fixtures/`, `probe/` — loopback SSH/SFTP test fixture and transport probes

## As-built deltas (v1.0.0)

- Configuration model v2: reusable **server profiles** (`servers`) hold host/port/username/auth/key path and secrets; each workspace stores only `serverId`, `remoteDir` and sync flags. Legacy inline workspace configs are migrated on startup. The conversation/dock configuration panel therefore only asks for a server profile + remote folder + sync settings.
- HTTP uses `ctx.connection.fetch.register` exact routes under `/api/remote-workspace-sync/*`. **The exact-route registry is keyed by pathname only**, so a path may be registered once with a `methods` array (the `/config` GET+POST are one route); duplicate paths throw and would silently drop later route registrations.
- Secrets use `ctx.credentials` refs keyed by server id (`REMOTE_SYNC_SERVER_<ID>_PASSWORD|PASSPHRASE`); legacy workspace-keyed refs are migrated.
- Host `inject` = `agents, credentials, systemPrompt, tools, workingDirectory, workspaceRegistry`; `connection` is optional via `ctx.inject` so non-Web profiles still mount.
- Tools are raw `ToolDefinition` objects (no imports from Harness packages): parameters are the enforced JSON-Schema subset and every `execute` validates its own args; results are lossless JSON.
- `remote_sync` defaults to `dryRun: true`; the session-start mismatch notice is an injected `user/message` with `source.kind = 'remote-workspace-sync'`; programmatic `userQuestions.ask` is intentionally not used.
- SSH uses the bundle-local `ssh2` dependency (`import ssh2 from 'ssh2'` because it is CJS); host keys are trust-on-first-use, a changed key is a hard error until `/trust-host`.
- SFTP directory creation is anchored at the configured remote directory (chroot/restricted SFTP servers reject root-relative walks); `realpath` canonicalizes the remote base on connect, and an empty remote directory is allowed for server-only connection tests.
- Directories (including empty ones) are compared and synchronized via `mkdir`/`rmdir` actions; symbolic links and special file types are skipped with a warning.
- Per-file resolution: `fileDiff` (line diff), `resolveFile` (accept local or remote for exactly one path, backup then write/delete), and `excludePath` (persist exact path / dir tree into workspace excludes) are exposed as `GET /file-diff`, `POST /resolve-file`, `POST /exclude` and as agent tools `remote_file_diff`, `remote_resolve_file`, `remote_exclude`. The UI renders them in a centered fixed overlay above the main panel.
- Performance/merge revision: remote tree scans use one GNU `find -printf` exec (fallbacks `/usr/bin/find`, `gfind`, then SFTP), remote hashes are cached against a path+size+mtime snapshot, and compare phase timings are returned to the UI. `POST /merge-file` applies a user-composed merge result to local and/or remote with backups; the merge editor is side-by-side with per-hunk decisions and theme-safe colors.

## As-built deltas (v1.1.0)

### Operation lifecycle, status, progress and cancellation

- `RemoteSyncApp` keeps an operation registry. `status()` returns, in addition to the v1.0.0 fields:
  - `active[]`: `{ id, kind: 'manual-sync' | 'auto-sync' | 'compare' | 'startup-check', direction: 'push' | 'pull' | null, phase: 'waiting-lock' | 'connect' | 'compare' | 'apply' | 'cleanup', startedAt, processed, total, waiting }`. At most one write operation plus a possible compare at any time.
  - `autoSyncHealth`, `lastStartupCheck` and `lastSync` (see below).
  - `activity[]` entries always carry `at` and now include sync start/end/failure events (cap 20).
- `withLock(workspaceId, fn, { signal, waitMs = 90000, meta })` serializes manual sync against auto-sync batches. On abort/timeout it throws `AppError('BUSY', '正在等待自动同步完成（已排队 Ns）', { waitingFor: 'auto-sync', retryable: true })`; the waiting operation is visible as phase `waiting-lock`. A watcher flush never queues behind an auto-sync batch of the same workspace: it only sets `flushQueued` and returns, because the running batch's `finally` re-schedules it — so lock contention between two auto-sync batches can never surface as a bogus "auto-sync failed".
- `startSyncJob(input)` creates the operation and returns `{ id, promise }`; `promise` resolves with the existing sync result plus `operationId`, `aborted` and `partial: { applied, failed, warnings, backupDir }`. `sync(input)` remains as `const { promise } = this.startSyncJob(input); return promise` for compatibility. A second concurrent manual sync for the same workspace is rejected with `AppError('BUSY', …, { retryable: true })`.
- `operationStatus({ workspaceId?, operationId? })` → `{ operation, finished, result?, error, ageMs }` (or `null`); `cancelOperation(workspaceId, operationId?)` → `{ cancelled, operationId?, kind?, paused? }`. Manual sync/compare abort their abort signal; an auto-sync batch sets `cancelRequested`, marks `cancelledByUser` and aborts its `AbortController`, so an in-flight SFTP call rejects immediately instead of waiting for a file boundary. Callers that know which card was clicked (the Web UI) pass `operationId`: without it, a workspace-level cancel prefers a manual sync/compare and can leave an auto-sync batch running. A manual sync cancelled while it waits for the lock (BUSY `aborted`) is reported as a cancellation by `_runManualSync`, not as a failure.
- `POST /sync/cancel` exposes cancellation to the UI; `/sync` results include `operationId`/`aborted`/`partial` so a timeout or cancelled operation still reports what was applied. `lastSync` keeps the most recent manual-sync outcome (including partial/aborted results) for the UI after a timeout or failure.

### Auto-sync health, batching and backoff

- `status.autoSyncHealth = { state: 'off' | 'active' | 'degraded' | 'stopped', lastRunAt, lastSuccessAt, consecutiveFailures, lastError, pendingFiles }`. `off` = auto-sync disabled; `active` = watching and last run succeeded; `degraded` = the last run had failures; `stopped` = should be watching but the watcher is not running.
- `flushWatcher` semantics: debounce with a 5s maxWait (a flush happens no later than 5s after the first event); a batch is capped at 100 files or 64 MB and sharded when larger; one backup timestamp per batch; config/excludes are re-read before each file so saved settings apply immediately; `diffCache` is invalidated and activity/health updated after every batch.
- A batch holds the workspace write lock, so it is bounded in time: `autoSyncBatchDeadlineMs` (default 10 min) aborts the batch's `AbortController`, in-flight SFTP calls reject on that signal, unfinished paths go back to `pending`, and the lock is released. Paths whose push failed (as opposed to `skipped`) also stay in `pending`, so a transport hiccup cannot silently drop a change; the next flush retries them behind the health backoff. Every cleanup await on a failure path is timeout-bounded (`TIMEOUTS.cleanup`), because a wedged-but-open SFTP channel drops requests without ever answering.
- A user cancel pauses the watcher for that workspace: the batch returns immediately, unfinished paths stay in `pending` (persisted), and no replacement batch is scheduled — otherwise the flush would start again ~1 debounce later and the cancel would look ignored. Auto-sync resumes on the next filesystem change or when it is re-enabled. A cancel is never recorded as an auto-sync failure.
- Failures use exponential backoff (1s/2s/5s/10s/30s/60s cap) and record `lastError`/`consecutiveFailures`; the watcher start is idempotent (pending-start promise) and a start/exit failure is written into health instead of being swallowed.
- `remote_status` summary always surfaces auto-sync health (failures + first error), the last startup check and current active operations, so the agent can warn the user instead of claiming "already synced".

### Targeted `paths` comparison

- `sync({ paths })` (manual sync of selected rows) no longer runs a whole-tree scan: for each path it stats locally, stats/hashes remotely (cached) and builds the diff entries directly. Directories and missing paths fall back to the full-tree scan for correctness. The same entry/plan/apply code path is used for the rest of the operation.

### Backup batching and retention

- One backup stamp per auto-sync batch (and per manual operation); `pushSingleFile({ backupBase })` lets callers share the base directory, keeping the old behavior when omitted.
- `cleanupBackups(workspaceId)` enforces `backupKeep` (default 20, range 0–500; 0 = keep everything): it only deletes directories whose name matches `^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$`, keeps the newest N, runs at most once per workspace per 10 minutes, and is best-effort (failures only log a warning). Both the remote `.dsh-remote-sync-backup/<stamp>` and the same-named local backup directories are handled.

### Session-start check

- `config.startupCheck` (default true) controls the background compare in `agent/created`. The check prefers a `diffCache` result no older than 120s, has a 180s budget, records `lastStartupCheck = { at, ok, cancelled, durationMs, comparedEntries, error, realDifferences, mtimeCandidates, reusedCache, cachedAt }`, and writes failures/aborts into status and activity instead of failing silently.
- v1.1 rule: every diff entry counts as a **real difference** except unverified mtime-only candidates and `hashUnavailable` entries — so `local-only`, `remote-only`, `local-only-dir`, `remote-only-dir`, `type-mismatch` and verified size/content `different` entries all drive the injected notice, while pure mtime candidates are counted in `lastNotices`/`lastStartupCheck.mtimeCandidates` but not injected. The notice text is conditional background information (not a command), mentions the auto-sync state, and does not force `ask_user_question`; the user's current request keeps priority.

### SFTP timeouts, aborts and connection discipline

- `lib/remote.js` wraps operations in `withTimeout(promise, ms, label, signal?)`: `writeFile`/`backupFile` 120s, `readFile` 60s idle / 300s total, `stat`/`lstat`/`readdir` 60s, `ensureAbsDir` 120s, `close()` capped at 5s; `AbortError` destroys the stream. Timeout errors are Chinese with a code (e.g. `SFTP_TIMEOUT`).
- `applyPlan` receives the real `signal` and passes it through to `readFile`/`writeFile`/`backupFile`/`unlink`/`rmdir`; on abort it does **not** throw but returns `{ ok: false, aborted: true, applied, failed, warnings, backedUp, backupDir, durationMs }`.
- Only connection-level errors (`SSH_*`, socket/handshake/keepalive codes) invalidate the shared connection; `AbortError`, `ENOENT` and business `AppError`s keep it. Auto-sync failure paths use the backoff above instead of reconnecting per event.

### Settings and normalization

- New workspace config fields: `manualDeleteExtras: false` (default `deleteExtras` for manual/AI sync; an explicit AI/UI parameter wins), `startupCheck: true`, `backupKeep: 20`. `maxEntries` keeps its 20000 default with the 100–200000 normalization.
- `excludes` normalization: `\` → `/`, strip leading `./` and trailing `/`, trim, dedupe; the cap rises from 100 to 200; over-limit input surfaces `excludesTruncated: true` in the config view (UI warning). `getConfigView()`/`status()`/`saveConfig()` carry all new fields; unknown persisted fields are preserved.
- `.gitignore` import preview (`readWorkspaceGitignore` / `GET /gitignore`) returns `{ exists, sourcePath, patterns (≤200), skipped, truncated }`; comments, negations and blank lines are listed in `skipped`, `\` becomes `/`, leading `/` and trailing `/` are stripped. Nothing is persisted by the preview itself.

### Agent tool output contract (HTTP routes unchanged)

- Every tool error is formatted as `[CODE] message。下一步：<hint>` so the model gets an actionable next step (the Host drops structured error codes for plain `Error`s, so the code is embedded in the text).
- Output slimming (HTTP payloads unaffected): `remote_file_diff` drops `localText`/`remoteText` and all `same` lines, returning hunks with ±3 context and `maxHunkLines` (default 200, `includeText` opt-in); `remote_read` defaults to 64 KiB with `offset`/`nextOffset`/`totalSize`/`truncated`; `remote_exec` accepts `maxOutputBytes` (default 64 KiB, max 1 MiB) and returns head 60% + tail 40% with `truncated`; `remote_list` adds `offset`/`limit` and totals; `remote_diff` adds `offset`, returns reason-grouped summaries and zh-only plan descriptions.
- `remote_sync` gains `waitMs` (default 120000, 5s–540000) implemented as a soft timeout over `app.startSyncJob` + `Promise.race`; on timeout it returns `{ ok: true, pending: true, operationId, summary, hint }` and does **not** fail the tool call. The new `remote_sync_status` tool queries `operationStatus` and can cancel; its summary distinguishes a live operation (`操作进行中`) from a settled one (`操作已结束（完成/失败）` plus the latest result).
- `remote_list` paginates **server-side** in `app.listRemote(workspaceId, relPath, { offset, limit, signal })` (max 2000 items per call), so a huge directory no longer has to be fully transferred before slicing; the tool still derives pagination metadata when talking to an older Host.
- `POST /resolve-files` caps each request at 100 paths and reports invalid/duplicate/over-limit paths via `skipped: [{ path, reason }]`; the UI splits larger selections into 100-path batches and surfaces the skipped count.
- `deleteExtras` omitted on `remote_sync` falls back to the workspace `manualDeleteExtras`.

### Client UI

- Dock state machine: unconfigured → write operation running (`manual-sync`/`auto-sync`, "同步中 mm:ss") → compare running ("对比中 mm:ss") → `autoSyncHealth.state === 'degraded'` → last startup check failed → diff mismatch count → auto-sync enabled → configured. Polling is 5s while an operation is active, 15s otherwise; clicking passes `tab: 'sync'` or `'connection'` to the panel.
- Long operations: the sync view shows phase/progress/elapsed (1s timer), a cancel button, a sticky error banner after timeouts/failures ("Host 可能仍在执行，请先重新对比再决定是否重试"), and the confirm button shows "执行中… mm:ss".
- Sync preview renders the Host `description` plus a collapsible action list (first 5 actions by default, up to 30 when expanded; mkdir/rmdir counted, danger colors), and the compare view supports limit 2000, six kind filters (including `dir`), plan summary cards, warnings, expandable batch failures, and distinguishes "not loaded" from "hidden by filter".
- Safety: `deleteExtras` initial value comes from `config.manualDeleteExtras` and is saved back; direction-specific wording; a second confirmation when enabling deletion; batch accept confirmation (count/target side/hidden count/backup state); batches >100 rows are split into 100-row `resolve-files` calls with progress; Host `skipped` is surfaced.
- Excludes: chip editor with per-rule source, redundancy hints (`data/**` covered by `data`), 200-cap warning, and "导入 .gitignore" (`GET /gitignore` → preview → merge & save).
- Workspace settings expose `manualDeleteExtras`/`startupCheck`/`backupKeep`/`maxEntries`, a visible `allowExec` risk note, a 3-step progress header (服务器 → 远程目录 → 对比同步), save-status feedback, and dirty-form flush/confirm when switching workspaces or closing the panel.
- First-config flow: "新建服务器" opens the editor directly; the browser dialog can create folders (`POST /mkdir`); the test result is a three-line checklist (SSH/SFTP, directory exists, writable) with result-specific banners; server deletion requires confirmation.
- Merge editor: grouped toolbar (whole-file adopt / hunk merge), confirmation before whole-file accept or apply, danger color for deletions, i18n'd hunk headers/action codes, unresolved-hunk hints, binary/oversized-file exits.
- Status card: last auto-sync time and expandable errors, activity timestamps, watcher-stopped warning, and "按需连接（上次使用 HH:MM）" instead of a misleading "connected" when the connection is lazy.
- Accessibility/i18n: `label htmlFor`/`id` on fields, focus trap + focus restore for the three dialogs, arrow-key tabs, `aria-hidden` emoji, all visible copy and action codes through the zh/en DICT, success banners auto-dismiss after 3s while errors persist.

### Not changed

- No new runtime dependencies, no new build step, no new git tag in this change set.
- HTTP paths and the `{ ok, value }` / `{ ok: false, error }` envelope remain backward compatible; only additive fields/routes.
- Existing config fields are preserved; legacy inline workspace configs still migrate on startup.

## As-built deltas (v1.2.0)

### Scan completeness and destructive-action safety

- `walkLocalTree` (local) and `listTree`/`scanTree`/`listTreeFind` (remote) now return `incomplete: boolean`, set when a `readdir`/`lstat` failure was swallowed as a warning. `collectTrees` ORs both sides; `RemoteSyncApp._compare` exposes `scanIncomplete` and stores it in `diffCache` (so a cached view keeps the flag).
- `buildPlan(entries, direction, { scanIncomplete: true })` emits **no** `delete`/`rmdir` action: those become `skip` with `reason: 'scan-incomplete'`, `summary.delete === 0`, and the new `summary.blockedDeletes` counts them. `describePlan` adds a zh/en line explaining the blocked deletes. `plan.scanIncomplete` mirrors the input.
- `_executeManualSync` passes `scanIncomplete` from `_compare`/`_comparePaths` and returns `scanIncomplete`/`blockedDeletes`; `lastSync` records both. The auto-sync batch never deletes a path whose local `stat` failed, and skips deletes while a reconcile marker is set.
- `_diffView` now uses the workspace's real default (`config.manualDeleteExtras === true`, default false) instead of hardcoded `deleteExtras: true`, and returns `deleteExtrasAssumed` + `scanIncomplete` so tools/UI can explain the assumption. `summary.bytes` counts only create/overwrite payloads.

### Fail-closed backups and atomic writes

- `applyPlan` backs up through one `runBackup(action)` helper: a non-abort backup failure throws `{ code: 'BACKUP_FAILED' }`, which skips the delete/overwrite and lands in `failed[]` (previously a warning was logged and the destructive step still ran). `AbortError` still propagates. `applyPlan` also returns `blockedDeletes`/`scanIncomplete` from the plan.
- `pushSingleFile` returns `{ action: 'skipped', reason: 'backup-failed' }` without writing when the backup fails.
- Local writes (`writeLocalFile`) and remote writes (`RemoteConnection._writeStream`) go through a sibling temp file named `…<name>.dsh-rws-tmp-<pid>-<rand>` and then `rename`; failures unlink the temp file. `RESERVED_TEMP_SUFFIX`/`isReservedTempName` live in `lib/local.js` and both walkers skip such entries so an in-flight write is never diffed.

### Runtime state, restart reconcile and watcher hardening

- `lib/state.js` writes `$DSH_HOME/remote-workspace-sync/state.json` (`{ version, updatedAt, workspaces: { [id]: { lastSync, health, lastStartupCheckAt, needsReconcile, pending[] } }, inProgress }`). Reads tolerate missing/corrupt files (corrupt → renamed `.corrupt-<ts>`); writes are atomic (temp + rename with a short Windows retry) and throttled to one per 500 ms; `StateStore.flush()` awaits in-flight writes.
- `RemoteSyncApp.hydrateState()` restores `lastSyncResults`, `autoSyncHealth`, `lastStartupChecks`, recovered watcher `pending` and the reconcile set. A leftover `inProgress` marks that workspace `lastSync.interrupted = true`, clears the marker and schedules a reconcile.
- `persistState()` is called on operation create/finish/phase change, sync result, health change, startup-check record, watcher start/stop and pending-queue changes; `dispose()` flushes the final snapshot.
- `runStartupReconcile()` (scheduled 2 s after `start()`) compares only `autoSync` workspaces that are interrupted/need reconcile/have pending, reuses `_compare` + `buildPlan` (push, `deleteExtras: false`), enqueues at most `STARTUP_RECONCILE_MAX_FILES = 100` create/overwrite paths through the existing watcher queue, and reports an overflow through health + `needsReconcile` instead of silently truncating. Busy workspaces are skipped.
- Watcher: an event without a filename marks `needsReconcile`; `stopWatcher` moves `pending` into `recoveredPending` (persisted) and `_startWatcher` re-queues it; `error` restarts with `AUTO_SYNC_WATCHER_BACKOFF_MS = [1s, 5s, 30s]` up to `AUTO_SYNC_WATCHER_MAX_RESTARTS = 3`, then marks the workspace for manual reconcile.

### Locks, timeouts and connection lifecycle

- `resolveFile`, `mergeFile` and `writeRemote` acquire the workspace write lock (`_acquireWriteLock`, released in a `finally`) so single-file writes cannot race a batch.
- `_maybeInvalidate(workspaceId, error)` replaces the direct `invalidateConnection` calls in operation error paths: `SFTP_TIMEOUT` is probed with `withTimeout(connection.stat(''), CONNECTION_PROBE_TIMEOUT_MS = 5000)` and the shared connection is kept when the probe succeeds. `isConnectionError` also treats "Cannot read properties of null/undefined" TypeErrors as connection-level.
- `RemoteConnection` adds an SFTP `error` listener (ssh2 drops its own after ready) that logs (30 s throttle via `onWarn`), clears `sftp`/`_ready` and ends the SSH client; `close` clears `_ready` too; `connect()` rebuilds when `_ready` is set but `sftp` is null. `app.connectionFor` passes `{ warn }` so transport problems reach the Host log.

### Tool contract changes

- `remote_sync` computes `ok = !aborted && failed.length === 0` (was hardcoded `true`), adds `scanIncomplete`/`blockedDeletes` to the summary text and a failure `hint`; the `TIMED_OUT` early return keeps `{ ok: true, pending: true }`.
- `formatToolError` normalizes ssh2's numeric SFTP status codes (`SSH_FX_*`) through `SFTP_STATUS_CODES` (2→`REMOTE_NOT_FOUND`, 3/12→`SFTP_PERMISSION_DENIED`, 19→`REMOTE_PATH_NOT_DIR`, 6/7→`SSH_CONNECT_FAILED`, other integers→`SFTP_FAILED`), keeps the raw value as `wrapped.sftpCode`, and gained hints for `AGENT_UNAVAILABLE`, `SECRET_SAVE_FAILED`, `ENOENT`, `SFTP_PERMISSION_DENIED` and `REMOTE_PATH_NOT_DIR`.
- `remote_diff` adds `deleteExtrasAssumed`/`blockedDeletes`, scopes the reason breakdown with "基于已加载的前 N 条" when paginated, and surfaces blocked deletes in the summary.

### Client (D1/D2)

- `viewSeqRef` is a generation counter: `reloadView` (including its `status` fetch and its `finally`), `refreshStatus`, `compare`, `previewSync`, `confirmSync` and `openFileDiff` discard responses whose generation/workspace no longer matches, so a stale request cannot overwrite the current view or clear a newer busy state. `switchWorkspace` bumps the generation and resets the previous workspace's derived state.
- `previewSync` stores the settings the preview was computed with (`settings.manualDeleteExtras`/`settings.backup`); changing either setting (`update`) clears the preview, and `confirmSync` refuses to run and asks for a new preview when the current settings differ (`DICT.previewStale`, zh+en).

### Not changed (v1.2.0)

- No new runtime dependencies, no new build step; HTTP paths, the response envelope and all existing config fields stay backward compatible.
- `remote_sync`'s soft-timeout contract (`{ ok: true, pending: true, operationId }`) is intentionally unchanged, as is the dry-run default.

## Verification

- Local fixture SSH server (Python paramiko) on 127.0.0.1 with SFTP + exec, a temp remote root, password and public-key auth (`fixtures/`).
- `tests/sync-unit.mjs` — compare/plan/apply/backup/excludes against a real local filesystem and a fake remote tree; v1.1 additions include `deleteExtras` default/config fallback, `applyPlan` abort partial results, backup stamp/retention, `withLock` BUSY/timeout, `sync(paths)` targeted compare; v1.2 additions include incomplete-scan delete blocking, fail-closed backups (plan + `pushSingleFile`), local atomic writes with temp cleanup, temp-name skipping in the walker and unreadable-directory detection.
- `tests/remote-e2e.mjs` — `lib/remote.js` against the fixture: TOFU fingerprint, `test()`, exec (cwd/stdout/stderr/exit code), SFTP read/write/list/hash/backup/unlink/rmdir, absolute browse, changed host key rejection + retrust, bad credentials, timeout/abort behavior; v1.2 additions include atomic writes leaving no temp files, cancelled writes keeping the previous content, dead-SFTP-session recovery and incomplete remote scans.
- `tests/app-e2e.mjs` — `RemoteSyncApp` + HTTP route handlers + auto-sync watcher + mismatch notice injection: config save/read, test, browse, diff, push/pull, status (new fields), auto-sync on/off/degraded, startup check (disable/cache/failure), cancellation, `/mkdir`, `/gitignore`, tool helpers/output slimming/error formatting, error envelope; v1.2 additions include `state.json` round trip + corrupt recovery, interrupted-`inProgress` marking, watcher pending recovery, `_diffView` delete semantics, incomplete-scan sync blocking, `remote_sync` `ok:false` and numeric SFTP error-code normalization.
- `tests/deadlock-repro.mjs` — transport-free regression for the auto-sync write-lock deadlock (no SSH, no Python; runs in every CI job): a wedged-but-open SFTP session (stat answers, write stream/rename/unlink never call back) must make `RemoteConnection.writeFile` fail with `SFTP_TIMEOUT` instead of hanging; a wedged batch must return, release the lock, keep the failed path queued and record health; `autoSyncBatchDeadlineMs` must abort a stalled batch and free the lock; and a flush that arrives while an auto-sync batch holds the lock must coalesce without creating a waiting operation or a bogus failure.
- `probe/ssh-probe.mjs` — SSH fixture/transport self-check.
- Installed-plugin verification: bundle install applied; four Client slot entries active (`settings.section`, `conversation.composer.dock`, `sidebar.footer.action`, `shell.overlay`); agent tools callable from a live session; remote test/list/read/write/exec/diff/push/pull exercised against the fixture, and the plugin has been used against a real SSH server (~2,000-entry workspace) including compare, push/pull, per-file resolution and backups.
- Browser visual/interaction rendering is not continuously verified in CI (no browser control); it needs a manual click-through after installing a new Client bundle. HTTP route presence beyond the authenticated bridge is verified at handler level only.

# Changelog

本项目的所有值得注意的变更都会记录在此文件。

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循语义化版本。

## [1.3.1] - 2026-12-31

### 修复

- **覆盖已存在的远程文件失败（SFTP `Failure`）**：OpenSSH 的标准 SFTP `RENAME` 拒绝覆盖已存在文件（返回 `SSH_FX_FAILURE`），而 `lib/remote.js` 的原子写使用「临时文件 + rename」覆盖目标。结果：自动同步/手动推送时**新建**文件成功、**覆盖**已有文件全部失败，错误只显示裸 `Failure`，失败文件留在自动同步队列中反复重试（实测 20 个已有文件连续失败 11 次，包含 `resources/css/creator.css`）。现在优先使用 OpenSSH `posix-rename@openssh.com` 扩展做原子覆盖；服务器不支持该扩展时回退标准 `rename`。若两者都失败，错误会明确说明 `SFTP_RENAME_FAILED` 并保留原始 `sftpCode`，临时文件仍会清理。
- `tests/deadlock-repro.mjs`：新增 ok 7，覆盖「优先 posix-rename、不支持时回退 rename、两者都失败时清理临时文件并返回明确错误」。

## [1.3.0] - 2026-12-31

### 适配

- **DSH 0.4（0.4.0-rc.1 / 0.4.0-rc.2）**：DSH 0.4 的工作区存储升到 v3，移除了 `Workspace.path`，工作区目录改由默认环境提供（`workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)`）。新增 `lib/workspaces.js` 的 `workspaceDirectory()` 并在所有读取处统一使用（对比、启动对账、配置视图、自动同步 watcher、自动同步批次、工作区列表标题、工具目标解析、自动同步开关保存、本地备份清理），同时保留旧字段回退；工作区环境缺失时抛出明确的 `WORKSPACE_NOT_FOUND` 而不是把 `undefined` 传给文件系统。修复报错 `The "path" argument must be of type string. Received undefined`（对比失败、无法监听工作区变化）。
- **桌面版**：DSH 0.4 的 Electron 桌面端通过 `dsh-app://app` 提供静态壳并把 `/api`、`/plugins` 转发到本机 loopback Host，插件的 `dsh.client.platform: "web"`、相对路径 `fetch("api/…")`、`connection.fetch.register()` 路由与 4 个 Client slot 均无需改动即可在桌面端工作；README 移除了过时的「桌面 IPC 未适配」说明。
- `package.json`：版本 1.3.0；`engines` 增加 `"dsh": "^0.4.0-rc.1"`。

### 修复

- **自动同步回推自己的写入**：拉取、接受远程版本、合并编辑器写本地会在本地触发 `fs.watch`，旧逻辑会把它们当作用户改动再推送回远程。现在在本地写入前登记精确路径 + 2.5 秒抑制窗口，watcher 丢弃回声事件（同一 TTL 内覆盖 Windows 的重复 rename/change 事件），并始终忽略 `.dsh-rws-tmp-` 临时文件与备份目录事件。`applyPlan` 新增可选 `onLocalMutation` 回调，三类本地写入口均已接入。
- **升级后陈旧错误**：旧版本持久化的「无法监听工作区变化 / 自动同步监听…」错误在 watcher 成功启动后被清除（失败计数归零、`lastError=null`），健康度恢复为 `active`。

### 参考 VS Code SFTP 的体验改进

- 设置项文案改为「保存时自动上传（本地 → 远程）」，提示明确等价于 `uploadOnSave`；「最近自动同步」卡片新增本次上传/删除的文件名列表（最多 10 个，超出显示 `… +N`）。
- 对比页筛选栏新增「选中 Git 改动」：Host 新增 `GET /api/remote-workspace-sync/git-changes`，通过 `git rev-parse --show-prefix` + `git status --porcelain=v1 -z --untracked-files=all -- .`（`lib/git.js`，使用 `execFile` 不经过 shell）读取工作区改动并换算为工作区相对路径（工作区位于仓库子目录时不会混入仓库其他目录的改动，也不改写 POSIX 文件名中的反斜杠）；客户端只选中对比结果中存在的本地改动，随后沿用现有预览/确认推送流程；非 Git 仓库返回 `available:false, reason:"NOT_A_GIT_REPO"`，界面给出明确提示。

### 测试

- `tests/sync-unit.mjs`：新增 DSH 0.4 工作区形状（`defaultEnvironmentId` + `environments.mainDirectory`）回归、旧 `workspace.path` 回退、`resolveWorkspaceTarget` 两种入口，以及 Git status 解析（含空格、重命名、删除、未跟踪、子目录工作区前缀裁剪）与真实 git 仓库测试；新增 `applyPlan` 的抑制窗口必须从远程读取完成后开始的时序断言。
- `tests/app-e2e.mjs`：测试用假 `workspaceRegistry` 改为 DSH 0.4 形状；新增自动同步回声抑制（接受远程版本、合并写本地后都不回到远程）、删除传播与 `pushedFiles/deletedFiles`、陈旧 watcher 错误清除、`git-changes` 非仓库返回结构断言。
- 运行验证：`sync-unit`、`deadlock-repro`、`app-e2e`、`remote-e2e` 与 `npm run check` 全部通过；桌面端实际重新加载插件后 watcher 成功启动、`state.json` 陈旧错误被清除。

## [1.2.1] - 2026-10-25

### 修复

- **自动同步死锁：写锁被永久占用、一直"同步中"**。触发条件是 SSH 传输层仍然存活（keepalive 正常、没有 `close` 事件）但 SFTP 通道不再应答（连接被 NAT/休眠/服务端 sftp-server 卡死等中间设备黑洞）。表现为：`remote_sync_status` 里一个 `auto-sync` 操作停在 `phase: apply`、`processed: 0/total`，`ageMs` 一路涨到几十分钟；同一工作区后续每次 flush 都要等 90s 再以「正在等待自动同步完成（已排队 90s）」失败（实测连续 19 次），手动同步/对比全部返回 `BUSY`，UI 一直显示「同步中」。
  - 根因：批次的第一个文件写入先按 120s 预算超时，随后 `RemoteConnection._writeStream` 的失败清理路径 `await sftpCall(sftp, 'unlink', tempAbs)` **没有超时**。在「socket 活着但 SFTP 不应答」的通道上这个 Promise 永不落地，批次永不返回，工作区写锁因此永不释放。
  - `_writeStream` 的临时文件清理改为带超时（新增 `TIMEOUTS.cleanup`，5s），失败路径不再可能无限等待；`test()` 里三个裸 `sftpCall` 同样补上超时。
  - 自动同步批次新增硬性截止时间 `autoSyncBatchDeadlineMs`（默认 10 分钟，可作为插件选项覆盖）：到点用批次的 `AbortController` 中止在途 SFTP 调用，未完成的文件放回队列并释放写锁。批次内所有远端调用（`pushSingleFile`、删除时的 `unlink`）都带上该 signal，取消不再只能等到下一个文件边界。
  - 推送失败（非 `skipped`）的文件重新放回 `pending`：此前只有取消会回队列，失败会静默丢掉这次变更，远端永远收不到。
  - 自动同步批次已持有写锁时，新的 flush 直接合并（设置 `flushQueued` 后返回），不再排队 90s、不再记一次假的自动同步失败；由在跑批次的 `finally` 重新调度。

- **取消自动同步批次无效（「取消」点了没用）**。三处叠加：
  - 自动同步的取消只置 `cancelRequested` 标志，要等「下一个文件边界」才生效；单个文件最多 120s，通道卡死时等于永远不生效，而 UI 立刻提示「操作已取消」。
  - Web UI 的活动操作卡只发 `{workspaceId}`：当「自动同步批次 + 正在等待锁的手动同步」同时存在时，Host 优先取消可中断的手动同步/对比，点批次卡片上的取消实际取消的是那个等待中的手动同步，批次照旧跑。
  - 即使批次停下，未完成的路径会被放回队列，flush 在约 900ms 后又会自动开一批，看起来取消被忽略。
  - 现在：`cancelOperation` 会 abort 自动同步批次的 `AbortController`，在途 SFTP 调用立即中断、批次立即返回并释放写锁（`cancelOperation` 返回 `kind` 与 `paused`）；客户端取消会带上操作卡片的 `operationId`，精确取消所点的那个操作；用户取消后该工作区的自动同步进入「暂停」——剩余变更保留在 `pending`（随 `state.json` 持久化），等下一次文件变化或重新开启自动同步再继续；取消不再计入自动同步失败/健康度；手动同步在等待锁时被取消按「已取消」处理（此前会报「正在等待自动同步完成」）。
  - `remote_sync_status({cancel:true})` 的说明与返回文案改为「立即取消」，自动同步会说明剩余变更留在队列。

### 测试

- 新增 `tests/deadlock-repro.mjs`（不需要 SSH/Python，已纳入 `test:unit`、CI 的 unit 与 windows 作业）：卡死通道下 `writeFile` 必须在预算内以 `SFTP_TIMEOUT` 结束；卡死批次必须返回、释放写锁、失败文件留在队列、健康度可见、后续操作能再次拿到锁；批次截止时间必须能中止停滞的批次并释放锁；有批次在跑时 flush 必须立即合并、不新建等待中的操作、不记失败；取消停滞中的批次必须立即返回、释放锁、保留队列、不计失败、且不会立刻自动重开一批；取消必须精确命中传入的 `operationId`（不误伤等待中的手动同步）。

## [1.2.0] - 2026-10-22

本版本聚焦**数据安全闭环与跨重启可靠性**：扫描不完整时不再删除、备份失败即停止破坏性操作、本地/远程写入原子化，并新增运行态持久化与重启对账。无新增运行时依赖、无新增构建步骤。

### 数据安全

- **扫描不完整时禁止删除（fail-safe）**：`walkLocalTree`/远程扫描在 `readdir`/`lstat`/`readdir` 失败时返回 `incomplete`；对比结果带 `scanIncomplete`；`buildPlan(..., { scanIncomplete: true })` 不产生任何 `delete`/`rmdir` 动作，改为 `skip(reason: 'scan-incomplete')` 并计入 `summary.blockedDeletes`，中英文计划说明都会写明「因扫描不完整，本次已阻止删除 N 项」。
- **备份失败闭环（fail-closed）**：删除/覆盖前的备份失败不再只记 warning 后继续，而是跳过该动作并记为失败（`code: 'BACKUP_FAILED'`，不 unlink/不写入）；自动同步 `pushSingleFile` 备份失败返回 `{action:'skipped', reason:'backup-failed'}` 且不写远程。
- **原子写**：`writeLocalFile` 与远程 `writeFile` 都改为「同目录临时文件 + rename 覆盖」，临时文件名含 `.dsh-rws-tmp-`；取消/超时/失败会清理临时文件，目标路径不会出现截断内容；本地与远程扫描器都跳过该前缀。
- **自动同步删除更保守**：本地 `stat` 失败（权限/IO）时不再视为「文件已删除」，改为跳过并记录；存在待对账标记时不执行删除。

### 可靠性

- **运行态持久化（`state.json`）**：新增 `lib/state.js`，把最近同步结果、自动同步健康度、启动检测时间、未处理的 watcher 变更与 `inProgress` 落盘到 `$DSH_HOME/remote-workspace-sync/state.json`；原子写、节流（500ms 合并）、损坏文件改名 `state.json.corrupt-<ts>`，写盘失败只记日志。
- **中断标记与重启对账**：启动时若发现遗留 `inProgress`，标记该工作区 `lastSync.interrupted=true` 并加入待对账集合；Host 启动约 2 秒后对 `autoSync` 工作区做一次对账（复用 compare + 现有入队机制，单次最多 100 个文件，超出写入 health 并提示手动同步，工作区正忙时跳过）。
- **watcher 硬化**：无文件名的监听事件标记 `needsReconcile`（不再静默丢弃）；`stopWatcher` 把未处理变更持久化，下次启动继续；监听 `error` 按 1s/5s/30s 退避最多重启 3 次，超限后标记需人工对账并保留可观测状态。
- **写锁覆盖单文件写**：`resolveFile`、`mergeFile`、`writeRemote` 纳入工作区写锁，与完整/自动同步互斥。
- **超时不再误杀连接**：`SFTP_TIMEOUT` 先用 5 秒轻量 `stat` 探测，探测成功则保留共享连接，失败才失效；`connection.sftp === null` 引发的 TypeError 被识别为连接级错误并触发重连。
- **远程会话生命周期**：SFTP 会话 `error`/`close` 会清空 `sftp` 与缓存的 `_ready` 并结束 SSH 客户端，`connect()` 发现「已 ready 但没有 sftp」时重建连接（修复假连接）；SSH `error` 事件按 30 秒节流记录到日志与 `lastTransportError`。

### 变更（行为）

- **`remote_sync` 结果更诚实**：部分失败或取消时返回 `ok:false`（此前恒为 `ok:true`），summary 区分「未完全成功/已取消」，并给出「先处理失败项，再按 paths 重试」的提示；`TIMED_OUT` 早返回的 `{ok:true, pending:true}` 语义保持不变。
- **`remote_diff` 口径**：新增 `scanIncomplete`/`blockedDeletes`/`deleteExtrasAssumed`；原因统计在分页时标注「基于已加载的前 N 条」；计划的传输字节数只统计新增/覆盖（此前把跳过的条目也算进「传输数据」）。
- **对比预览与设置一致**：`_diffView` 使用工作区真实默认 `manualDeleteExtras`（默认 false）而非硬编码 `deleteExtras: true`；前端在删除/备份设置变化时立即清除预览，确认时设置不一致会拒绝执行并要求重新预览。
- **错误码归一化**：ssh2 的数字 SFTP 状态码（`SSH_FX_*`）映射为插件错误码（`2→REMOTE_NOT_FOUND`、`3/12→SFTP_PERMISSION_DENIED`、`19→REMOTE_PATH_NOT_DIR`、`6/7→SSH_CONNECT_FAILED`、其余数字→`SFTP_FAILED`），包装后的错误保留原始 `sftpCode`；错误提示表补齐 `AGENT_UNAVAILABLE`/`SECRET_SAVE_FAILED`/`ENOENT`/`SFTP_PERMISSION_DENIED`/`REMOTE_PATH_NOT_DIR`。
- **工作区切换竞态**：切换工作区使在途的 config/status/diff/preview/file-diff 请求全部作废（generation guard），并重置上一个工作区的派生状态。

### 测试与文档

- 三个套件新增回归用例：扫描不完整不删除、备份失败不删除/不覆盖、`pushSingleFile` 备份失败、本地原子写与临时文件清理、远程原子写（含取消后内容不变）、SFTP 会话失效恢复、`state.json` 往返与损坏恢复、遗留 `inProgress` 标记、watcher pending 恢复、`_diffView` 删除口径、`remote_sync` 的 `ok:false`、数字 SFTP 错误码归一化。
- README 增补 v1.2.0 变化、升级说明、`state.json` 与已知限制；修正 `remote_list`「服务端分页」表述；修复 `fixtures/README.md` 指向被 gitignore 文档的悬空链接。

## [1.1.0] - 2026-10-21

本版本聚焦三件事：**长任务不再静默卡死、自动同步失败不再不可见、危险操作默认更保守**。同时收窄了 AI 工具输出、补齐了发布质量与 CI。无新增运行时依赖、无新增构建步骤。

### 可靠性

- **操作生命周期与进度**：新增操作注册表，`status` 返回 `active[]`（`manual-sync`/`auto-sync`/`compare`/`startup-check`，阶段 `waiting-lock`/`connect`/`compare`/`apply`/`cleanup`，`processed`/`total`、开始时间、是否在等待锁）与 `lastSync`（含取消/部分完成的结果）。
- **手动同步与自动同步互斥**：`withLock` 支持取消与等待上限（默认 90s），等待中显示「等待锁」；超时/占用返回可重试的 `BUSY` 错误，而不是两个写入互相踩踏。
- **取消长操作**：新增 `POST /sync/cancel` 与 `cancelOperation`；取消在文件边界生效，已完成的文件保留，返回 `aborted` 与 `partial`（已应用/失败/警告/备份目录），不再出现「工具超时了但不知道同步了多少」。
- **`remote_sync` 软超时**：`waitMs`（默认 120s，5s–540s）到点返回 `{ok:true, pending:true, operationId, hint}`，工具调用不再空等十分钟以上；配合新增的 `remote_sync_status` 查询进度或取消。
- **自动同步健康度**：新增 `autoSyncHealth`（`off`/`active`/`degraded`/`stopped`、最近运行/成功时间、连续失败数、最后错误、待推送文件数）。失败指数退避（1s/2s/5s/10s/30s/60s），不再静默；状态卡、dock、`remote_status` summary 均直接暴露失败。
- **自动同步批次**：debounce 增加 5s 强制 flush；批次上限 100 个文件/64MB 并自动分片；每个文件前重新读取配置与排除规则；watcher 启动幂等，启动失败写入健康度。
- **SFTP 超时与取消**：所有长 SFTP 操作带超时（写/备份 120s、读 60s 无数据/总 300s、stat/readdir 60s、目录创建 120s、关闭 5s），abort 时销毁流；超时错误带中文说明与错误码（如 `SFTP_TIMEOUT`）。
- **连接失效策略**：只有连接级错误（握手/套接字/keepalive 等）才销毁共享连接；取消、`ENOENT` 与业务错误不再误伤连接。
- **会话启动检测更可靠**：新增 `startupCheck` 开关、120s 内对比缓存复用、180s 超时，记录 `lastStartupCheck`（成功/取消/耗时/对比条目数/错误）；失败或取消不再静默。提示只针对**真差异**（除纯 mtime 候选与哈希不可用外，含仅本地/仅远程/目录/类型冲突），纯 mtime 候选只计数不打扰；提示改为条件化的后台信息，不强制打断用户当前任务。
- **工具错误可执行**：所有 AI 工具错误统一为 `[CODE] 中文说明。下一步：<hint>`，覆盖未配置、主机密钥变化、SSH/SFTP 超时、占用、取消、命令被禁用、条目超限等常见错误。

### 数据安全

- **手动/AI 同步默认不删除**：新增 `manualDeleteExtras`（默认 `false`）。`deleteExtras` 未显式传入时不再默认删除目标端多余文件；需要删除时必须显式开启（UI 开关有二次确认与危险说明）。
- **删除/覆盖更可预期**：方向化文案（推送=删除远程多余、拉取=删除本地多余）；批量接受选中版本前弹确认（数量、目标侧、被筛选隐藏数量、备份状态）；超过 100 条客户端分批调用并显示进度；Host 返回 `skipped` 时提示用户。
- **备份批次与保留**：一次自动同步批次共用一个备份时间戳目录；新增 `backupKeep`（默认 20，0=不清理，上限 500），只清理严格匹配 ISO 时间戳命名的备份目录，保留最新 N 个，每工作区 10 分钟最多清理一次，失败只记 warning。
- **写前确认**：合并编辑器的整文件接受/应用合并前说明写入侧、覆盖文件数与备份状态；删除型动作用危险色。
- **排除规则更安全**：200 条上限与截断提示；chips 编辑器标注规则来源；导入 `.gitignore` 先预览再合并，不会静默改写规则。

### 性能

- **定向对比/同步**：`sync({paths})` 只对选中路径做 stat + hash 对比，不再为少量文件跑整树扫描（目录/缺失路径回退整树保证正确性）。
- **自动同步降 churn**：5s 强制 flush 合并高频写入；批次分片控制单次负载；逐文件前重读配置避免无效重复推送。
- **启动检测复用缓存**：120s 内的对比结果直接复用，避免会话创建时重复扫描。
- **AI 输出瘦身**（HTTP 路由返回不受影响）：
  - `remote_file_diff` 默认只返回 ±3 行上下文的 hunks，移除全文与全部 `same` 行，`maxHunkLines` 默认 200，`includeText` 可选；
  - `remote_read` 默认 64 KiB（原 2 MiB），支持 `offset`/`nextOffset`；
  - `remote_exec` 输出默认截断到 64 KiB（head 60% + tail 40%，可配到 1 MiB）；
  - `remote_list`/`remote_diff` 支持 `offset` 分页并返回总数/截断标记；
  - `remote_diff` 的 plans 只保留中文说明与摘要。
- 真实服务器（约 2,000 个文件的 PolyBot 工作区）上：逐目录 SFTP 扫描约 80 秒 → 单次 `find` 约 1.5–2.5 秒，哈希缓存后重复对比约 1 秒。

### 界面（UI/UX）

- **dock 状态机**：未配置 → 同步中 `mm:ss` → 自动同步失败 N → 启动检测失败 → N 处差异 → 自动同步已开启 → 已配置；有操作时 5s 轮询、否则 15s；点击跳到对应标签页。
- **长操作反馈**：同步/对比显示阶段、已处理/总数、已用时间（1s 计时）；「取消」按钮；超时/失败后 sticky 错误提示并禁用确认按钮直到重新对比。
- **预览可读**：渲染 Host 生成的后果说明与可折叠动作清单（默认 5 条、展开最多 30 条），目录动作计数，覆盖/删除危险色。
- **对比页增强**：上限 2000，6 种差异类型筛选（含目录），统计含目录，目录/未知大小显示「—」，类型冲突给出处理提示，push/pull 计划摘要卡、warnings、批量失败可展开，区分「未加载」与「被筛选隐藏」。
- **工作区设置**：新增 `manualDeleteExtras`/`startupCheck`/`backupKeep`/`maxEntries` 控件；`allowExec` 显眼风险提示；自动保存只在保存时提示且失败可见；切换工作区/关闭面板前处理未保存修改；顶部 3 步进度（服务器 → 远程目录 → 对比同步）。
- **排除规则**：单行逗号文本框改为 chips 编辑器（增删、来源标注、目录规则识别）、冗余规则提示、200 条上限警告、「导入 .gitignore」预览合并。
- **首次配置**：「新建服务器」直接打开编辑器；浏览弹窗支持「新建文件夹」；测试结果改为 SSH/SFTP、目录存在、可写三行 checklist 并按结果分支提示；删除服务器二次确认。
- **合并编辑器**：工具栏按「整文件采用 / 逐块合并」分组；应用前确认；hunk 头与动作码走中英文词典（英文界面不再出现中文）；未决块可定位；二进制/超大文件给出整文件采用/排除出口。
- **状态卡**：最近自动同步时间 + 可展开失败详情；activity 显示时间；watcher 停止警告；未建立长连接时显示「按需连接（上次使用 HH:MM）」而不是误导性的「已连接」。
- **可访问性与文案**：`label htmlFor`/输入 `id`、三个对话框的焦点陷阱与关闭后焦点恢复、标签页方向键、emoji `aria-hidden`、错误/动作码统一走 zh/en 词典、成功提示 3s 自动消失而错误保持。

### AI 工具

- 新增第 12 个工具 **`remote_sync_status`**：`{workspaceId?, operationId?, cancel?}` → 查询正在执行的操作与最近结果，或取消当前同步。
- `remote_sync`：新增 `waitMs` 软超时；`deleteExtras` 缺省取工作区 `manualDeleteExtras`；支持 `paths`。
- `remote_status`：summary 强制包含自动同步健康（失败数+首个错误）、最近一次启动检测、当前 active 操作；JSON 透传新增状态字段。
- `remote_diff`：按 reason 分组的 summary（`内容不同（已校验）`/`大小不同`/`仅时间戳候选 N（未校验）`）、`offset`、plans 精简。
- `remote_file_diff` / `remote_read` / `remote_exec` / `remote_list`：输出截断、分页与 offset（见「性能」）。
- 所有工具：`code → hint` 映射（未配置→去哪里配置、主机密钥变化→信任按钮、超时→先测试连接、占用/取消→先核对再重试、命令禁用→打开 allowExec 等）。
- 系统提示词精简到约 150–200 字：只保留「已安装/入口、`remote_sync` 默认 dryRun 且需用户确认、自动同步只推不拉、长同步用 `remote_sync_status`、启动提示是后台信息不要抢用户任务」，不再列出不存在的工具或错误的 UI 位置。

### 文档与测试

- README 按 v1.1.0 现状重写：12 个工具、长任务进度/取消、自动同步健康度与只推不拉、备份批次与保留、`manualDeleteExtras`/`startupCheck`/`backupKeep`/`maxEntries` 设置、`.gitignore` 导入、前置条件（DSH 版本、仅 Web、Node ≥ 20、`pnpm install --ignore-scripts`）、安装/升级/回滚、开发与验证命令、诚实的已知限制。
- 修正文档矛盾：真实服务器（约 2,000 个文件的 PolyBot 工作区）已验证传输、对比、推送/拉取、逐文件处理与备份；删除「未连接真实外部 SSH 服务器」等过期表述；统一工具数量为 12。
- `docs/DESIGN.md` 补充 v1.1 as-built deltas（操作/健康度/定向对比/备份保留/启动检测/SFTP 超时/设置归一化/工具输出契约/UI/12 工具），清理 `provisional` 与「8 tools」旧表述。
- 新增本 `CHANGELOG.md`。
- `package.json`：版本 1.1.0；新增 `scripts.check`（循环 `node --check` 覆盖 `index.js`、`client.js`、`lib/*.js`）与 `scripts.test`（三个测试套件）；`engines.node >= 20`；`exports` 增加 `./package.json`；`files` 增加 `CHANGELOG.md`。
- CI（`.github/workflows/tests.yml`）：`pnpm install --ignore-scripts` 后跑语法检查 + unit；安装 `python3` + `paramiko` 后跑 app-e2e 与 remote-e2e（环境无 python 时显式跳过并输出说明）；新增 Windows job 只跑 unit + 语法检查。
- 测试套件扩展：`deleteExtras` 默认/配置回退、`applyPlan` 取消后的部分结果、备份批次与保留、`withLock` 等待/BUSY、`cancelOperation`、`startupCheck` 开关/缓存复用/失败记录、自动同步健康度、`paths` 定向同步、工具输出瘦身/分页、错误格式 `[CODE]`+hint、`/mkdir`、`/gitignore`、`/sync/cancel` 路由、批量接受的分批与 `skipped`。

### 升级注意

- **Host 代码更新后必须重启 DSH Host**（工具注册、系统提示词、路由与 Host 逻辑均在 Host 进程内）；**Client 代码更新后必须刷新 Web 页面**（Client bundle 不热更新）。
- 配置**向后兼容**：旧字段（`autoSync`、`autoSyncDeletes`、`backup`、`allowExec`、`maxEntries`、`excludes` 等）保持原值；新字段（`manualDeleteExtras` 默认 `false`、`startupCheck` 默认 `true`、`backupKeep` 默认 `20`）在旧配置中缺省即用默认值，无需手动迁移。
- **行为变化**：手动/AI 同步的 `deleteExtras` 默认值从 `true` 改为取 `manualDeleteExtras`（默认 `false`），即默认不再删除目标端多余文件；需要删除时请显式开启或传参。自动同步的删除传播仍由 `autoSyncDeletes` 单独控制（默认关闭）。
- **从早期包名升级**：若之前安装的是早期包名（`@local/remote-workspace-sync`），需先在插件管理器中移除旧 bundle，再安装 `dsh-remote-workspace-sync`。
- **回滚**：重新安装 v1.0.0 的 bundle → 重启 Host → 刷新页面；回滚前建议备份 `$DSH_HOME/remote-workspace-sync/config.json`（插件自身也会保留 `config.json.bak`）。
- 无新增运行时依赖，无新增构建步骤；Node 要求 `>= 20`（`engines.node`）。

## [1.0.0] - 2026-10-20

首次公开发布。

- 通过 SSH 连接远程服务器，实时浏览远程目录并选择远程文件夹。
- 本地/远程对比（仅本地、仅远程、内容不同、类型冲突）+ 推送/拉取计划与后果预览。
- 手动同步：覆盖/删除前备份到目标端 `.dsh-remote-sync-backup/<时间戳>/`；排除规则；`maxEntries` 上限；主机密钥 TOFU。
- 自动同步（默认关闭，仅推送本地新增/修改，删除传播单独开关）。
- 会话启动不一致提示（注入后台消息，引导 AI 询问同步方向）。
- 逐文件差异/合并编辑器：并排行级差异、按块选择、整文件接受、应用合并到本地/远程。
- AI 工具 11 个：`remote_status`、`remote_diff`、`remote_sync`、`remote_list`、`remote_read`、`remote_write`、`remote_exec`、`remote_test_connection`、`remote_file_diff`、`remote_resolve_file`、`remote_exclude`。
- 服务器配置复用、凭据存 DSH 凭据服务、配置原子写入 + `.bak` 恢复、性能优化（`find` 扫描 + 哈希缓存）、深色/浅色主题适配。

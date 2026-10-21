window.__ModuleLoader__.load({
  id: 'dsh-remote-workspace-sync',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const { useEffect, useMemo, useRef, useState, useSyncExternalStore, useCallback } = React

    const NS = 'remoteSync'
    const API = 'api/remote-workspace-sync'
    const STYLE_ID = 'remote-workspace-sync-css'

    const DICT = {
      zh: {
        nav: '远程同步',
        title: '远程工作区同步',
        subtitle: '通过 SSH 将当前工作区与远程服务器目录对比并双向同步，AI 也可以操作远程文件与命令。',
        workspace: '工作区',
        selectWorkspace: '选择要配置的工作区',
        selectWorkspaceHint: '每个工作区保存独立的远程服务器配置。',
        noWorkspaces: '还没有工作区。请先在左侧创建一个工作区。',
        loading: '加载中…',
        refresh: '刷新',
        close: '关闭',
        notConfigured: '未配置',
        configured: '已配置',
        tabConnection: '工作区设置',
        tabServers: '服务器',
        tabSync: '对比与同步',
        server: '服务器',
        serverSelect: '选择服务器',
        serverManage: '管理服务器',
        servers: '服务器配置',
        serverHint: '服务器地址与账号只需配置一次，之后各工作区直接选择即可。',
        addServer: '新建服务器',
        editServer: '编辑',
        deleteServer: '删除',
        saveServer: '保存服务器',
        serverSaved: '服务器配置已保存',
        serverDeleted: '服务器已删除',
        serverInUse: '该服务器正被工作区使用，无法删除',
        serverName: '名称',
        serverNamePlaceholder: '例如 开发服务器',
        serverDraft: '新服务器',
        testServer: '测试服务器',
        chooseServerFirst: '请先选择一个服务器配置',
        noServers: '还没有服务器配置。先添加一个服务器，之后所有工作区都能复用它。',
        selectServerHint: '这里只需选择服务器和远程文件夹；地址、账号、认证方式在“服务器”页统一维护。',
        workspaceSaved: '工作区设置已保存',
        remoteFolder: '远程文件夹',
        serverUsage: '被 {count} 个工作区使用',
        serverDuplicate: '已存在相同的服务器配置（地址/端口/用户名），已自动选择该配置',
        serverEditHint: '编辑服务器只修改服务器信息；引用该服务器的工作区会立即使用新配置。',
        serverTestHint: '测试服务器连通性（不需要填写远程文件夹）。',
        authAgentHint: '使用 Host 进程的 SSH_AUTH_SOCK。',
        backToServers: '返回服务器列表',
        serverRequired: '请填写服务器地址和用户名。',
        serverSelectForTest: '请先选择服务器。',
        host: '服务器地址',
        hostPlaceholder: '例如 192.168.1.20 或 example.com',
        port: '端口',
        username: '用户名',
        authType: '认证方式',
        authPassword: '密码',
        authKey: '私钥文件',
        authAgent: 'SSH Agent',
        password: '密码',
        passwordPlaceholder: '输入密码',
        passwordSaved: '已保存密码，留空保持不变',
        passphrase: '私钥口令',
        passphrasePlaceholder: '私钥有口令时填写',
        passphraseSaved: '已保存口令，留空保持不变',
        keyPath: '私钥路径',
        keyPathPlaceholder: 'C:\\Users\\you\\.ssh\\id_ed25519',
        keyPathHint: '本地私钥文件的绝对路径（OpenSSH / PEM / PPK 格式）。',
        remoteDir: '远程目录',
        remoteDirPlaceholder: '/home/user/project 或 /srv/app',
        remoteDirHint: '远程服务器上用于存放该工作区的绝对路径；可用“浏览”实时选择。',
        browse: '浏览',
        excludes: '排除规则',
        excludesPlaceholder: '.git, node_modules, dist',
        excludesHint: '逗号分隔的目录/文件名或相对路径通配符，同步时忽略。',
        autoSync: '自动同步（本地 → 远程）',
        autoSyncHint: '本地文件变更时自动推送到远程。默认关闭，保存后生效。',
        autoSyncDeletes: '自动同步删除',
        autoSyncDeletesHint: '本地删除文件时也删除远程对应文件（默认关闭，风险更高）。',
        backup: '同步前备份',
        backupHint: '覆盖或删除目标端文件前，先备份到 .dsh-remote-sync-backup。',
        allowExec: '允许 AI 执行远程命令',
        allowExecHint: '关闭后 remote_exec 工具会被拒绝。',
        save: '保存配置',
        saving: '保存中…',
        saved: '配置已保存',
        test: '测试连接',
        testing: '测试中…',
        latency: '延迟',
        fingerprint: '主机指纹',
        remoteDirExists: '远程目录',
        remoteDirMissing: '远程目录不存在',
        canWrite: '可写',
        notWritable: '不可写',
        serverInfo: '服务器',
        createDir: '创建该目录',
        createdDir: '已创建远程目录',
        trustHost: '信任新主机密钥并重试',
        hostKeyChanged: '远程主机密钥已改变，连接已被拒绝',
        expectedFingerprint: '已保存指纹',
        actualFingerprint: '本次提供的指纹',
        hostKeyHint: '如果确认服务器确实更换了密钥，可以点击下方按钮重新信任。',
        testOk: '连接成功',
        testFail: '连接失败',
        required: '请先选择服务器并填写远程文件夹。',
        formDirty: '有未保存的修改',
        syncUsesSaved: '对比与同步使用已保存的配置；请先保存“连接配置”中的修改。',
        savedSecret: '已保存',
        compare: '对比差异',
        comparing: '对比中…',
        inSync: '本地与远程一致',
        mismatch: '{count} 处差异',
        diffSummary: '仅本地 {localOnly} · 仅远程 {remoteOnly} · 内容不同 {different} · 类型冲突 {typeMismatch}',
        localOnly: '仅本地',
        remoteOnly: '仅远程',
        different: '内容不同',
        typeMismatch: '类型冲突',
        localOnlyDir: '仅本地目录',
        remoteOnlyDir: '仅远程目录',
        push: '同步到远程',
        pull: '同步到本地',
        pushShort: '推送到远程',
        pullShort: '拉取到本地',
        deleteExtras: '删除目标端多余的文件',
        deleteExtrasHint: '开启后目标端会严格镜像源端；关闭则保留目标端多出的文件。',
        syncPreview: '同步预览：{direction}',
        confirmSync: '确认执行同步',
        cancel: '取消',
        executing: '执行中…',
        syncDone: '同步完成',
        syncFailedCount: '失败 {count} 项',
        backupDir: '备份目录',
        closePreview: '关闭预览',
        dangerWarning: '执行同步会修改目标端文件；请先确认差异与后果。',
        noDiffYet: '还没有对比结果。点击“对比差异”开始。',
        notConfiguredHint: '该工作区还没有选择服务器或远程文件夹。切换到“工作区设置”选择服务器和远程文件夹，然后保存。',
        goConfigure: '去设置',
        connection: '连接状态',
        connected: '已连接',
        disconnected: '未连接',
        autoSyncState: '自动同步',
        autoSyncOn: '已开启',
        autoSyncOff: '已关闭',
        lastDiff: '最近对比',
        lastAutoSync: '最近自动同步',
        activity: '最近活动',
        noActivity: '暂无活动',
        pushConsequenceHead: '同步到远程：新增 {create} 个文件，覆盖 {overwrite} 个文件，删除 {delete} 个文件，约 {bytes}。',
        pullConsequenceHead: '同步到本地：新增 {create} 个文件，覆盖 {overwrite} 个文件，删除 {delete} 个文件，约 {bytes}。',
        consequenceOverwrite: '覆盖会先用源端内容替换目标端文件；开启备份时可从 .dsh-remote-sync-backup 恢复。',
        consequenceDelete: '源端不存在的目标端文件会被删除（已开启备份时先备份）。',
        consequenceSkip: '有 {skip} 项因文件/目录类型冲突或未启用删除同步被跳过，需要人工处理。',
        consequenceNoDelete: '未启用“删除目标端多余文件”，目标端多出的文件会保留。',
        consequenceNoBackup: '注意：当前未开启同步前备份，覆盖/删除不可恢复。',
        consequenceEmptyDirs: '空目录不会同步。',
        bytes: '字节',
        typeFile: '文件',
        typeDir: '目录',
        showMore: '还有 {count} 条未显示',
        dockUnconfigured: '远程同步：未配置',
        dockMismatch: '远程同步：{count} 处差异',
        dockInSync: '远程同步：已同步',
        dockConfigured: '远程同步：已配置',
        dockError: '远程同步：状态未知',
        footerLabel: '远程同步',
        footerTitle: '打开远程工作区同步',
        panelTitle: '远程工作区同步',
        browseTitle: '选择远程目录',
        browsePath: '远程路径',
        browseOpen: '打开',
        browseParent: '上一级',
        browseSelect: '选择此目录',
        browseLoading: '读取远程目录…',
        browseEmpty: '该目录为空',
        browseNeedConfig: '请先填写服务器地址和用户名，然后再浏览远程目录。',
        browseHint: '目录列表来自远程服务器的实时读取。',
        authHint: '密码/口令保存在 Host 端凭据服务中，不会发送到浏览器。',
        perFileHint: '列表中每个文件可单独查看差异、接受本地或远程版本，或永久排除；只有你确认的条目会改动，其他差异保持不变。',
        filterPlaceholder: '筛选文件路径…',
        kindAll: '全部差异',
        selectVisible: '全选可见',
        unselectVisible: '取消全选可见',
        clearSelection: '清空选择',
        selectedCount: '已选择 {count} 项',
        pushSelected: '推送选中到远程',
        pullSelected: '拉取选中到本地',
        acceptLocalSelected: '接受本地（选中）',
        acceptRemoteSelected: '接受远程（选中）',
        excludeSelected: '排除选中',
        batchWorking: '批量处理中…',
        batchResolveResult: '批量接受完成：成功 {resolved} 个，失败 {failed} 个',
        excludedSelectedDone: '已排除 {count} 项，后续同步会忽略它们',
        previewSelected: '同步预览（选中 {count} 项）',
        syncAllPush: '全部推送到远程',
        syncAllPull: '全部拉取到本地',
        autoSaveDirty: '修改将在约 1 秒后自动保存',
        autoSaveSaving: '自动保存中…',
        autoSaveSaved: '已自动保存 {time}',
        autoSaveError: '自动保存失败，请点击“保存配置”重试',
        storageTitle: '配置持久化',
        storagePath: '存储位置',
        storageUpdated: '最近保存',
        storageBackup: '自动备份',
        storageBackupYes: '有（config.json.bak）',
        storageBackupNo: '首次保存后生成',
        storageWritable: '可写',
        storageReadonly: '不可写',
        refreshConfig: '重新读取配置',
        noFilterMatch: '没有匹配的差异项',
        restartSafe: '配置保存在 DSH 主目录，重启后仍会保留；每次写入前自动保留上一版备份。',
        viewDiff: '查看差异',
        excludeItem: '排除',
        excludeFile: '排除此文件',
        excludeDir: '排除此目录',
        excluding: '排除中…',
        excludedItem: '已加入同步排除规则，后续对比/同步会忽略它',
        fileDiffTitle: '文件差异',
        fileDiffLoading: '读取文件差异…',
        fileDiffLegend: '红底 = 仅本地有（-），绿底 = 仅远程有（+）',
        acceptLocal: '接受本地（同步到远程）',
        acceptRemote: '接受远程（同步到本地）',
        acceptLocalDelete: '接受本地（删除远程文件）',
        acceptRemoteDelete: '接受远程（删除本地文件）',
        acceptLocalHint: '只把该文件的本地版本写到远程，其他文件不动',
        acceptRemoteHint: '只把该文件的远程版本写到本地，其他文件不动',
        resolving: '处理中…',
        resolveDone: '已单独接受该文件，其他差异未改动',
        resolveOtherHint: '其他差异保持不变，直到你选择完整同步或逐个处理。',
        localVersion: '本地',
        remoteVersion: '远程',
        fileMissing: '不存在',
        binaryDiff: '二进制文件内容不同，无法逐行对比',
        directoryDiff: '目录无法逐行对比',
        tooLargeDiff: '文件过大，未生成文本差异',
        fileDiffError: '读取文件差异失败',
        diffAdded: '远程独有',
        diffRemoved: '本地独有',
        diffSame: '相同',
        resolveNotAllowed: '文件/目录类型冲突时无法单独接受，请用完整同步或排除',
        hunkLocal: '用本地',
        hunkRemote: '用远程',
        hunkBoth: '两者都保留',
        hunkAllLocal: '全部用本地',
        hunkAllRemote: '全部用远程',
        mergeUnresolved: '还有 {count} 处差异未选择',
        mergeReady: '所有差异已选择，可应用合并结果',
        mergeEditorHint: '按块选择保留本地或远程内容；点击上方“应用合并结果”前请确认所有块都已选择。',
        applyMergeBoth: '应用合并（本地+远程）',
        applyMergeLocal: '只写本地',
        applyMergeRemote: '只写远程',
        localColumn: '本地版本',
        remoteColumn: '远程版本',
        noMergeChanges: '没有可合并的行差异',
        perfLabel: '对比耗时 {total} ms（扫描 {scan} ms，远端 {method}）',
        mergeApplied: '合并结果已应用',
        closeDiff: '关闭',
      },
      en: {
        nav: 'Remote Sync',
        title: 'Remote Workspace Sync',
        subtitle: 'Compare and sync this workspace with a remote server directory over SSH; the agent can operate remote files and commands too.',
        workspace: 'Workspace',
        selectWorkspace: 'Select a workspace to configure',
        selectWorkspaceHint: 'Each workspace stores its own remote server configuration.',
        noWorkspaces: 'No workspaces yet. Create one in the sidebar first.',
        loading: 'Loading…',
        refresh: 'Refresh',
        close: 'Close',
        notConfigured: 'Not configured',
        configured: 'Configured',
        tabConnection: 'Workspace',
        tabServers: 'Servers',
        tabSync: 'Compare & sync',
        server: 'Server',
        serverSelect: 'Select server',
        serverManage: 'Manage servers',
        servers: 'Server profiles',
        serverHint: 'Configure a server address and account once, then reuse it from any workspace.',
        addServer: 'New server',
        editServer: 'Edit',
        deleteServer: 'Delete',
        saveServer: 'Save server',
        serverSaved: 'Server profile saved',
        serverDeleted: 'Server deleted',
        serverInUse: 'This server is used by workspaces and cannot be deleted',
        serverName: 'Name',
        serverNamePlaceholder: 'e.g. Dev server',
        serverDraft: 'New server',
        testServer: 'Test server',
        chooseServerFirst: 'Select a server profile first',
        noServers: 'No server profiles yet. Add one server and reuse it from every workspace.',
        selectServerHint: 'Only pick a server and remote folder here; address, account and authentication live under Servers.',
        workspaceSaved: 'Workspace settings saved',
        remoteFolder: 'Remote folder',
        serverUsage: 'Used by {count} workspace(s)',
        serverDuplicate: 'An identical server profile already exists (host/port/username); selected it instead',
        serverEditHint: 'Editing a server updates it for every workspace that references it.',
        serverTestHint: 'Test server connectivity (no remote folder needed).',
        authAgentHint: 'Uses the Host process SSH_AUTH_SOCK.',
        backToServers: 'Back to servers',
        serverRequired: 'Please fill in host and username.',
        serverSelectForTest: 'Select a server first.',
        host: 'Host',
        hostPlaceholder: 'e.g. 192.168.1.20 or example.com',
        port: 'Port',
        username: 'Username',
        authType: 'Authentication',
        authPassword: 'Password',
        authKey: 'Private key',
        authAgent: 'SSH agent',
        password: 'Password',
        passwordPlaceholder: 'Enter password',
        passwordSaved: 'Password saved; leave blank to keep it',
        passphrase: 'Key passphrase',
        passphrasePlaceholder: 'Passphrase for the private key',
        passphraseSaved: 'Passphrase saved; leave blank to keep it',
        keyPath: 'Private key path',
        keyPathPlaceholder: 'C:\\Users\\you\\.ssh\\id_ed25519',
        keyPathHint: 'Absolute path to a local OpenSSH / PEM / PPK private key.',
        remoteDir: 'Remote directory',
        remoteDirPlaceholder: '/home/user/project or /srv/app',
        remoteDirHint: 'Absolute remote folder for this workspace. Use Browse to pick it live.',
        browse: 'Browse',
        excludes: 'Exclude rules',
        excludesPlaceholder: '.git, node_modules, dist',
        excludesHint: 'Comma-separated names or relative globs ignored during sync.',
        autoSync: 'Auto-sync (local → remote)',
        autoSyncHint: 'Push local changes automatically. Off by default; applies after saving.',
        autoSyncDeletes: 'Auto-sync deletions',
        autoSyncDeletesHint: 'Also delete remote files when deleted locally (off by default; riskier).',
        backup: 'Back up before sync',
        backupHint: 'Back up target files to .dsh-remote-sync-backup before overwriting or deleting.',
        allowExec: 'Allow the agent to run remote commands',
        allowExecHint: 'When off, the remote_exec tool is refused.',
        save: 'Save configuration',
        saving: 'Saving…',
        saved: 'Configuration saved',
        test: 'Test connection',
        testing: 'Testing…',
        latency: 'Latency',
        fingerprint: 'Host fingerprint',
        remoteDirExists: 'Remote directory',
        remoteDirMissing: 'Remote directory does not exist',
        canWrite: 'Writable',
        notWritable: 'Not writable',
        serverInfo: 'Server',
        createDir: 'Create this directory',
        createdDir: 'Remote directory created',
        trustHost: 'Trust the new host key and retry',
        hostKeyChanged: 'The remote host key changed; the connection was refused',
        expectedFingerprint: 'Saved fingerprint',
        actualFingerprint: 'Presented fingerprint',
        hostKeyHint: 'If the server really changed its key, click below to trust it again.',
        testOk: 'Connected',
        testFail: 'Connection failed',
        required: 'Select a server and fill in the remote folder.',
        formDirty: 'Unsaved changes',
        syncUsesSaved: 'Compare and sync use the saved configuration; save your Connection changes first.',
        savedSecret: 'saved',
        compare: 'Compare',
        comparing: 'Comparing…',
        inSync: 'Local and remote are in sync',
        mismatch: '{count} difference(s)',
        diffSummary: 'Local only {localOnly} · Remote only {remoteOnly} · Different {different} · Type mismatch {typeMismatch}',
        localOnly: 'Local only',
        remoteOnly: 'Remote only',
        different: 'Different',
        typeMismatch: 'Type mismatch',
        localOnlyDir: 'Local-only dir',
        remoteOnlyDir: 'Remote-only dir',
        push: 'Push to remote',
        pull: 'Pull to local',
        pushShort: 'Push',
        pullShort: 'Pull',
        deleteExtras: 'Delete extra target files',
        deleteExtrasHint: 'Mirror the source strictly; off keeps target-only files.',
        syncPreview: 'Sync preview: {direction}',
        confirmSync: 'Confirm sync',
        cancel: 'Cancel',
        executing: 'Running…',
        syncDone: 'Sync completed',
        syncFailedCount: '{count} failed',
        backupDir: 'Backup directory',
        closePreview: 'Close preview',
        dangerWarning: 'Syncing modifies target files; review the differences and consequences first.',
        noDiffYet: 'No comparison yet. Click Compare to start.',
        notConfiguredHint: 'This workspace has no server or remote folder selected. Choose both under Workspace and save.',
        goConfigure: 'Configure',
        connection: 'Connection',
        connected: 'Connected',
        disconnected: 'Disconnected',
        autoSyncState: 'Auto-sync',
        autoSyncOn: 'On',
        autoSyncOff: 'Off',
        lastDiff: 'Last comparison',
        lastAutoSync: 'Last auto-sync',
        activity: 'Recent activity',
        noActivity: 'No activity yet',
        pushConsequenceHead: 'Push to remote: create {create}, overwrite {overwrite}, delete {delete} file(s), about {bytes}.',
        pullConsequenceHead: 'Pull to local: create {create}, overwrite {overwrite}, delete {delete} file(s), about {bytes}.',
        consequenceOverwrite: 'Overwritten target files are replaced by the source version; with backup on, they can be restored from .dsh-remote-sync-backup.',
        consequenceDelete: 'Target files missing from the source will be deleted (backed up first when backup is on).',
        consequenceSkip: '{skip} item(s) are skipped due to file/dir conflicts or disabled deletion sync and need manual handling.',
        consequenceNoDelete: '"Delete extra target files" is off; target-only files are kept.',
        consequenceNoBackup: 'Warning: backup is off; overwrites and deletions cannot be undone.',
        consequenceEmptyDirs: 'Empty directories are not synchronized.',
        bytes: 'bytes',
        typeFile: 'file',
        typeDir: 'dir',
        showMore: '{count} more not shown',
        dockUnconfigured: 'Remote sync: not configured',
        dockMismatch: 'Remote sync: {count} difference(s)',
        dockInSync: 'Remote sync: in sync',
        dockConfigured: 'Remote sync: configured',
        dockError: 'Remote sync: unknown',
        footerLabel: 'Remote Sync',
        footerTitle: 'Open remote workspace sync',
        panelTitle: 'Remote Workspace Sync',
        browseTitle: 'Choose a remote directory',
        browsePath: 'Remote path',
        browseOpen: 'Open',
        browseParent: 'Up',
        browseSelect: 'Use this directory',
        browseLoading: 'Reading remote directory…',
        browseEmpty: 'This directory is empty',
        browseNeedConfig: 'Fill in host and username before browsing remote directories.',
        browseHint: 'Listings are read live from the remote server.',
        authHint: 'Passwords/passphrases are stored in the Host credential service and never sent to the browser.',
        perFileHint: 'Each file can be viewed, accepted from either side, or permanently excluded. Only the entry you confirm changes; every other difference stays untouched.',
        filterPlaceholder: 'Filter by path…',
        kindAll: 'All differences',
        selectVisible: 'Select visible',
        unselectVisible: 'Unselect visible',
        clearSelection: 'Clear selection',
        selectedCount: '{count} selected',
        pushSelected: 'Push selected to remote',
        pullSelected: 'Pull selected to local',
        acceptLocalSelected: 'Accept local (selected)',
        acceptRemoteSelected: 'Accept remote (selected)',
        excludeSelected: 'Exclude selected',
        batchWorking: 'Working on selection…',
        batchResolveResult: 'Batch accept finished: {resolved} resolved, {failed} failed',
        excludedSelectedDone: '{count} item(s) excluded from later comparisons and syncs',
        previewSelected: 'Sync preview ({count} selected)',
        syncAllPush: 'Push all to remote',
        syncAllPull: 'Pull all to local',
        autoSaveDirty: 'Changes auto-save in about 1 second',
        autoSaveSaving: 'Auto-saving…',
        autoSaveSaved: 'Auto-saved at {time}',
        autoSaveError: 'Auto-save failed; click Save configuration to retry',
        storageTitle: 'Configuration persistence',
        storagePath: 'Storage location',
        storageUpdated: 'Last saved',
        storageBackup: 'Automatic backup',
        storageBackupYes: 'Yes (config.json.bak)',
        storageBackupNo: 'Created after the first save',
        storageWritable: 'Writable',
        storageReadonly: 'Read-only',
        refreshConfig: 'Reload configuration',
        noFilterMatch: 'No matching differences',
        restartSafe: 'Configuration lives in the DSH home directory and survives restarts; the previous revision is kept as an automatic backup before every write.',
        viewDiff: 'View diff',
        excludeItem: 'Exclude',
        excludeFile: 'Exclude file',
        excludeDir: 'Exclude folder',
        excluding: 'Excluding…',
        excludedItem: 'Added to the sync exclude rules; later comparisons and syncs ignore it',
        fileDiffTitle: 'File diff',
        fileDiffLoading: 'Loading file diff…',
        fileDiffLegend: 'Red = local only (-), green = remote only (+)',
        acceptLocal: 'Accept local (push to remote)',
        acceptRemote: 'Accept remote (pull to local)',
        acceptLocalDelete: 'Accept local (delete remote file)',
        acceptRemoteDelete: 'Accept remote (delete local file)',
        acceptLocalHint: 'Write only this file’s local version to remote; other files untouched',
        acceptRemoteHint: 'Write only this file’s remote version to local; other files untouched',
        resolving: 'Working…',
        resolveDone: 'Accepted this file only; other differences untouched',
        resolveOtherHint: 'Other differences stay untouched until you run a full sync or resolve them one by one.',
        localVersion: 'Local',
        remoteVersion: 'Remote',
        fileMissing: 'missing',
        binaryDiff: 'Binary files differ; no line-by-line diff',
        directoryDiff: 'Directories cannot be compared line by line',
        tooLargeDiff: 'File too large for a text diff',
        fileDiffError: 'Failed to read file diff',
        diffAdded: 'remote only',
        diffRemoved: 'local only',
        diffSame: 'same',
        resolveNotAllowed: 'Type conflicts cannot be resolved per file; use a full sync or exclude the path',
        hunkLocal: 'Use local',
        hunkRemote: 'Use remote',
        hunkBoth: 'Keep both',
        hunkAllLocal: 'All local',
        hunkAllRemote: 'All remote',
        mergeUnresolved: '{count} conflict(s) not resolved yet',
        mergeReady: 'All conflicts resolved; ready to apply',
        mergeEditorHint: 'Pick local or remote content per hunk, then apply the merge result. Every hunk must be resolved before applying.',
        applyMergeBoth: 'Apply merge (local+remote)',
        applyMergeLocal: 'Local only',
        applyMergeRemote: 'Remote only',
        localColumn: 'Local version',
        remoteColumn: 'Remote version',
        noMergeChanges: 'No line changes to merge',
        perfLabel: 'Compared in {total} ms (scan {scan} ms, remote {method})',
        mergeApplied: 'Merge result applied',
        closeDiff: 'Close',
      },
    }

    const CSS = [
      '.rws-page,.rws-overlay,.rws-dock,.rws-footer{--rws-bg:var(--dsw-alias-bg-base,Canvas);--rws-surface:var(--dsw-alias-bg-layer-1,Canvas);--rws-surface-2:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1,Canvas));--rws-overlay:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-2,Canvas));--rws-text:var(--dsw-alias-label-primary,CanvasText);--rws-muted:var(--dsw-alias-label-secondary,color-mix(in srgb,CanvasText 70%,transparent));--rws-border:var(--dsw-alias-border-l2,color-mix(in srgb,CanvasText 16%,transparent));--rws-hover:var(--dsw-alias-interactive-bg-hover,color-mix(in srgb,CanvasText 8%,transparent));--rws-brand:var(--dsw-alias-brand-primary,LinkText);--rws-on-brand:var(--dsw-alias-bg-base,#fff);--rws-success:var(--dsw-alias-state-success-primary,#16a34a);--rws-error:var(--dsw-alias-state-error-primary,#dc2626);--rws-warn:var(--dsw-alias-state-warn-primary,#d97706);--rws-radius:8px;--rws-radius-sm:6px;--rws-radius-panel:12px;--rws-mask:rgba(0,0,0,.45);--rws-elevation:0 16px 48px rgba(0,0,0,.28);--rws-backdrop:blur(2px);--rws-switch-thumb:var(--dsw-alias-bg-base,#fff);--rws-add-bg:color-mix(in srgb,var(--rws-success) 16%,var(--rws-bg));--rws-del-bg:color-mix(in srgb,var(--rws-error) 16%,var(--rws-bg));--rws-add-border:color-mix(in srgb,var(--rws-success) 45%,transparent);--rws-del-border:color-mix(in srgb,var(--rws-error) 45%,transparent);--rws-code-font:var(--ds-font-family-code,ui-monospace,Consolas,monospace)}',
      '.rws-merge-modal{width:min(1180px,96vw);max-width:96vw;height:min(92vh,1040px);max-height:92vh}',
      '.rws-merge-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 0 10px;border-bottom:.5px solid var(--rws-border)}',
      '.rws-merge-toolbar .rws-hint{flex:1 1 100%}',
      '.rws-merge-columns{display:grid;grid-template-columns:1fr 1fr;gap:0;padding:6px 0;border-bottom:.5px solid var(--rws-border);font-size:12px;color:var(--rws-muted)}',
      '.rws-merge-columns span{display:flex;align-items:center;gap:8px;padding:0 8px;min-width:0}',
      '.rws-merge-columns b{color:var(--rws-text);font-weight:600}',
      '.rws-merge-body{flex:1;min-height:0;overflow:auto;border:.5px solid var(--rws-border);border-radius:var(--rws-radius);background:var(--rws-bg);font-family:var(--rws-code-font);font-size:12px;line-height:19px;margin:8px 0}',
      '.rws-merge-row{display:grid;grid-template-columns:1fr 1fr;min-height:19px}',
      '.rws-merge-line{display:flex;gap:8px;padding:0 8px;white-space:pre-wrap;word-break:break-all;border-right:.5px solid var(--rws-border);min-width:0}',
      '.rws-merge-line:last-child{border-right:0}',
      '.rws-merge-line-num{flex:0 0 40px;text-align:right;color:var(--rws-muted);user-select:none}',
      '.rws-merge-line-text{flex:1;min-width:0}',
      '.rws-merge-empty{background:var(--rws-surface-2);opacity:.35}',
      '.rws-merge-add{background:var(--rws-add-bg);box-shadow:inset 3px 0 0 var(--rws-add-border)}',
      '.rws-merge-del{background:var(--rws-del-bg);box-shadow:inset 3px 0 0 var(--rws-del-border)}',
      '.rws-merge-hunk{grid-column:1/3;display:flex;align-items:center;gap:8px;justify-content:space-between;padding:4px 8px;background:var(--rws-surface-2);border-top:.5px solid var(--rws-border);border-bottom:.5px solid var(--rws-border);font-family:inherit;font-size:11px;color:var(--rws-muted);position:sticky;top:0;z-index:1}',
      '.rws-merge-hunk-actions{display:flex;gap:4px;align-items:center;flex-wrap:wrap}',
      '.rws-merge-choice{height:22px;padding:0 8px;font-size:11px;border-radius:var(--rws-radius-sm);border:.5px solid var(--rws-border);background:transparent;color:var(--rws-text);cursor:pointer}',
      '.rws-merge-choice:hover{background:var(--rws-hover)}',
      '.rws-merge-choice.rws-merge-choice-active{border-color:var(--rws-brand);background:color-mix(in srgb,var(--rws-brand) 16%,transparent);color:var(--rws-text)}',
      '.rws-merge-marker{grid-column:1/3;text-align:center;color:var(--rws-muted);padding:4px;font-style:italic}',
      '.rws-merge-result-hint{font-size:12px;color:var(--rws-muted);padding:4px 0}',
      '.rws-merge-message{padding:18px;color:var(--rws-muted);font-family:inherit;line-height:20px}',
      '.rws-perf{font-size:11px;color:var(--rws-muted)}',
      '@media (max-width:900px){.rws-merge-modal{width:96vw;height:92vh}.rws-merge-line-num{flex-basis:28px}.rws-merge-hunk{flex-wrap:wrap;gap:4px}}',
      '@media (max-width:640px){.rws-merge-modal{width:100vw;height:100vh;max-height:100vh;border-radius:0}}',
      '.rws-page{display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden;color:var(--dsw-alias-label-primary);font-size:14px}',
      '.rws-head{display:flex;align-items:flex-start;gap:16px;justify-content:space-between;padding:20px 0 12px}',
      '.rws-title{font-size:16px;font-weight:600;line-height:24px}',
      '.rws-subtitle{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);margin-top:4px;max-width:760px}',
      '.rws-head-actions{display:flex;gap:8px;align-items:center;flex-shrink:0}',
      '.rws-section{flex:1;min-height:0;display:flex;flex-direction:column}',
      '.rws-scroll{overflow-y:auto;padding:0 2px 28px;min-height:0}',
      '.rws-workspace-row{display:flex;align-items:center;gap:8px;padding:12px 0;border-bottom:.5px solid var(--rws-border)}',
      '.rws-workspace-row select{min-width:260px}',
      '.rws-path{font-size:12px;color:var(--rws-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}',
      '.rws-tabs{display:flex;gap:4px;border-bottom:.5px solid var(--rws-border);margin-bottom:4px}',
      '.rws-tab{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;padding:8px 12px;cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-1px}',
      '.rws-tab.rws-tab-active{color:var(--dsw-alias-label-primary);border-bottom-color:var(--dsw-alias-brand-primary);font-weight:600}',
      '.rws-row{display:flex;gap:16px;align-items:flex-start;justify-content:space-between;padding:14px 0;border-bottom:.5px solid var(--rws-border)}',
      '.rws-row-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}',
      '.rws-label{font-size:13px;color:var(--dsw-alias-label-primary)}',
      '.rws-hint{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.rws-input{box-sizing:border-box;width:100%;height:32px;padding:0 10px;font:inherit;font-size:14px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--rws-border);border-radius:var(--rws-radius);outline:none}',
      '.rws-input:focus{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 var(--dsw-focus-ring-width,2px) var(--dsw-focus-ring-color,rgba(59,130,246,.35))}',
      '.rws-input::placeholder{color:var(--rws-muted)}',
      'select.rws-input{cursor:pointer;background:var(--dsw-alias-bg-base);padding-right:6px}',
      '.rws-grid2{display:grid;grid-template-columns:minmax(0,1fr) 120px;gap:12px;width:100%}',
      '.rws-grid2-wide{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;width:100%}',
      '.rws-inline{display:flex;gap:8px;align-items:center;width:100%}',
      '.rws-inline .rws-input{flex:1}',
      '.rws-btns{display:flex;gap:8px;flex-wrap:wrap;align-items:center}',
      '.rws-btn{height:32px;padding:0 12px;font:inherit;font-size:13px;cursor:pointer;border-radius:var(--rws-radius-sm);border:.5px solid var(--rws-border);background:transparent;color:var(--dsw-alias-label-primary);white-space:nowrap}',
      '.rws-btn:hover:not(:disabled){background:var(--rws-hover)}',
      '.rws-btn:disabled{opacity:.5;cursor:default}',
      '.rws-btn-primary{height:32px;padding:0 12px;font:inherit;font-size:13px;cursor:pointer;border:none;border-radius:var(--rws-radius-sm);color:var(--rws-on-brand);background:var(--rws-brand);white-space:nowrap}',
      '.rws-btn-primary:hover:not(:disabled){filter:brightness(1.06)}',
      '.rws-btn-danger{height:32px;padding:0 12px;font:inherit;font-size:13px;cursor:pointer;border:none;border-radius:var(--rws-radius-sm);color:var(--rws-on-brand);background:var(--dsw-alias-state-error-primary);white-space:nowrap}',
      '.rws-btn-small{height:26px;padding:0 9px;font-size:12px}',
      '.rws-btn:disabled,.rws-btn-primary:disabled,.rws-btn-danger:disabled{opacity:.5;cursor:default}',
      '.rws-toggle-row{display:flex;gap:16px;align-items:center;justify-content:space-between;padding:12px 0;border-bottom:.5px solid var(--rws-border)}',
      '.rws-toggle-text{display:flex;flex-direction:column;gap:4px;min-width:0}',
      '.rws-toggle{position:relative;flex:0 0 auto;width:36px;height:20px;padding:2px;border:0;border-radius:999px;cursor:pointer;background:var(--rws-border);transition:background .15s}',
      '.rws-toggle.rws-toggle-on{background:var(--dsw-alias-brand-primary)}',
      '.rws-toggle:disabled{opacity:.5;cursor:default}',
      '.rws-toggle-thumb{display:block;width:16px;height:16px;border-radius:999px;background:var(--rws-switch-thumb);transition:transform .15s}',
      '.rws-toggle-on .rws-toggle-thumb{transform:translateX(16px)}',
      '.rws-banner{margin:10px 0;padding:10px 12px;border-radius:var(--rws-radius);font-size:12px;line-height:18px;border:.5px solid var(--rws-border);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);display:flex;gap:12px;align-items:flex-start;justify-content:space-between}',
      '.rws-banner-error{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}',
      '.rws-banner-ok{border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}',
      '.rws-card{border:.5px solid var(--rws-border);border-radius:var(--rws-radius);background:var(--dsw-alias-bg-layer-1);padding:12px;margin:10px 0}',
      '.rws-kv{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 16px;font-size:12px;line-height:18px}',
      '.rws-kv dt{color:var(--dsw-alias-label-secondary)}',
      '.rws-kv dd{margin:0;color:var(--dsw-alias-label-primary);word-break:break-all}',
      '.rws-stats{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}',
      '.rws-stat{padding:6px 10px;border-radius:var(--rws-radius-sm);background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--rws-border);font-size:12px}',
      '.rws-stat b{font-weight:600;margin-left:4px}',
      '.rws-diff-list{max-height:300px;overflow:auto;border:.5px solid var(--rws-border);border-radius:var(--rws-radius);margin:8px 0}',
      '.rws-diff-item{display:flex;gap:10px;align-items:center;padding:5px 10px;border-bottom:.5px solid var(--rws-border);font-size:12px}',
      '.rws-diff-item:last-child{border-bottom:0}',
      '.rws-diff-kind{flex:0 0 auto;padding:1px 6px;border-radius:4px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11px}',
      '.rws-diff-path{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,Consolas,monospace}',
      '.rws-diff-size{flex:0 0 auto;color:var(--rws-muted);font-size:11px}',
      '.rws-diff-actions{flex:0 0 auto;display:flex;gap:4px;margin-left:8px}',
      '.rws-diff-actions .rws-btn,.rws-diff-actions .rws-btn-primary{height:24px;padding:0 8px;font-size:11px}',
      '.rws-filediff-meta{display:flex;gap:18px;flex-wrap:wrap;font-size:12px;color:var(--dsw-alias-label-secondary);padding:10px 0 4px}',
      '.rws-filediff-scroll{overflow:auto;border:.5px solid var(--rws-border);border-radius:var(--rws-radius);background:var(--dsw-alias-bg-base);font-family:ui-monospace,Consolas,monospace;font-size:12px;line-height:18px;max-height:52vh;margin:8px 0}',
      '.rws-diff-line{display:flex;gap:8px;white-space:pre-wrap;word-break:break-all;padding:0 10px}',
      '.rws-diff-line-add{background:rgba(34,197,94,.14)}',
      '.rws-diff-line-del{background:rgba(239,68,68,.14)}',
      '.rws-diff-line-marker{color:var(--rws-muted);text-align:center;padding:4px;font-style:italic}',
      '.rws-diff-num{flex:0 0 44px;text-align:right;color:var(--rws-muted);user-select:none}',
      '.rws-diff-sign{flex:0 0 10px;color:var(--dsw-alias-label-secondary)}',
      '.rws-filediff-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;padding:6px 0 16px}',
      '.rws-diff-legend{font-size:12px;color:var(--dsw-alias-label-secondary);padding:2px 0 6px}',
      '.rws-filter-bar{display:flex;gap:8px;align-items:center;margin:8px 0}',
      '.rws-filter-bar .rws-input{flex:1;min-width:0}',
      '.rws-filter-kind{width:150px;flex:0 0 auto}',
      '.rws-select-bar{border:.5px solid var(--rws-border);border-radius:var(--rws-radius);padding:10px;margin:8px 0;background:var(--dsw-alias-bg-layer-1)}',
      '.rws-check{width:15px;height:15px;flex:0 0 auto;cursor:pointer;accent-color:var(--dsw-alias-brand-primary)}',
      '.rws-save-state{font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.rws-save-state-ok{color:var(--dsw-alias-state-success-primary)}',
      '.rws-save-state-error{color:var(--dsw-alias-state-error-primary)}',
      '.rws-diff-item-selected{background:var(--rws-hover)}',
      '.rws-storage-card{font-size:12px;line-height:19px;color:var(--dsw-alias-label-secondary);word-break:break-all}',
      '.rws-storage-card code{font-family:ui-monospace,Consolas,monospace;color:var(--dsw-alias-label-primary)}',
      '.rws-preview{border:.5px solid var(--dsw-alias-brand-primary);border-radius:var(--rws-radius);background:var(--dsw-alias-bg-layer-1);padding:12px;margin:10px 0}',
      '.rws-preview-list{margin:8px 0 0;padding-left:18px;font-size:12px;line-height:19px;color:var(--dsw-alias-label-secondary)}',
      '.rws-overlay{position:fixed;inset:0;z-index:1001;display:flex;align-items:center;justify-content:center;padding:32px;box-sizing:border-box;background:var(--rws-mask);backdrop-filter:var(--rws-backdrop)}',
      '.rws-overlay-browse{z-index:1002}',
      '.rws-overlay-filediff{z-index:1003}',
      '.rws-modal{width:min(920px,100%);max-height:min(86vh,900px);display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--rws-border);border-radius:var(--rws-radius-panel);box-shadow:var(--rws-elevation);overflow:hidden;outline:none}',
      '.rws-modal .rws-page{padding:0 22px}',
      '.rws-modal-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 22px 0}',
      '.rws-modal-title{font-size:15px;font-weight:600}',
      '.rws-x{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font-size:18px;line-height:1;cursor:pointer;padding:6px;border-radius:var(--rws-radius-sm)}',
      '.rws-x:hover{background:var(--rws-hover);color:var(--dsw-alias-label-primary)}',
      '.rws-activity{font-size:12px;line-height:19px;color:var(--dsw-alias-label-secondary);margin:6px 0 0;padding-left:18px}',
      '.rws-browse{width:min(720px,100%)}',
      '.rws-browse-list{max-height:46vh;overflow:auto;border:.5px solid var(--rws-border);border-radius:var(--rws-radius);margin:10px 0}',
      '.rws-browse-item{display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;border:0;border-bottom:.5px solid var(--rws-border);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;text-align:left;cursor:pointer}',
      '.rws-browse-item:hover{background:var(--rws-hover)}',
      '.rws-browse-file{padding:6px 10px;border-bottom:.5px solid var(--rws-border);background:transparent;color:var(--rws-muted);font:inherit;font-size:12px;text-align:left}',
      '.rws-empty{padding:24px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:12px}',
      '.rws-dock{display:inline-flex;align-items:center;gap:6px;padding:1px 8px;border-radius:var(--rws-radius-sm);color:var(--rws-muted);font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);border:0;background:transparent;cursor:pointer;font-family:inherit}',
      '.rws-dock:hover{background:var(--rws-hover);color:var(--dsw-alias-label-secondary)}',
      '.rws-dock-dot{width:6px;height:6px;border-radius:999px;background:var(--dsw-alias-state-warn-primary);flex:0 0 auto}',
      '.rws-dock-dot-ok{background:var(--dsw-alias-state-success-primary)}',
      '.rws-footer{display:flex;align-items:center;gap:8px;border:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer;padding:0 10px 0 8px;height:42px;border-radius:var(--rws-radius);width:100%}',
      '.rws-footer:hover{background:var(--rws-hover)}',
      '.rws-footer-icon{display:flex;align-items:center;justify-content:center;width:20px;height:20px;flex:0 0 auto}',
      '.rws-footer-rail{width:28px;height:28px;justify-content:center;padding:0}',
    ].join('\n')

    function ensureStyle() {
      if (typeof document === 'undefined') return () => {}
      let el = document.getElementById(STYLE_ID)
      if (!el) {
        el = document.createElement('style')
        el.id = STYLE_ID
        el.setAttribute('data-plugin-css', 'remote-workspace-sync')
        el.textContent = CSS
        document.head.appendChild(el)
      }
      return () => {
        const node = document.getElementById(STYLE_ID)
        if (node && node.textContent === CSS) node.remove()
      }
    }

    class ApiError extends Error {
      constructor(message, code, details) {
        super(message)
        this.name = 'ApiError'
        this.code = code
        this.details = details
      }
    }

    async function api(path, options = {}) {
      const method = options.method || 'GET'
      const body = options.body
      let response
      try {
        response = await fetch(`${API}/${path}`, {
          method,
          signal: options.signal,
          cache: 'no-store',
          headers:
            body === undefined
              ? { accept: 'application/json' }
              : { accept: 'application/json', 'content-type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
      } catch (error) {
        if (error?.name === 'AbortError') throw error
        throw new ApiError(`无法连接 Host：${error?.message || error}`, 'FETCH_FAILED')
      }
      const text = await response.text()
      let payload
      try {
        payload = text ? JSON.parse(text) : undefined
      } catch {
        payload = undefined
      }
      if (response.status === 401 || response.status === 403) {
        throw new ApiError('Host 拒绝了请求（未授权）', 'UNAUTHORIZED')
      }
      if (payload && payload.ok === false) {
        const err = payload.error || {}
        throw new ApiError(err.message || `HTTP ${response.status}`, err.code || 'ERROR', err.details)
      }
      if (!response.ok) throw new ApiError(`HTTP ${response.status}`, 'HTTP_ERROR')
      return payload ? payload.value : undefined
    }

    function errInfo(error) {
      if (!error) return null
      return { message: error.message || String(error), code: error.code, details: error.details }
    }

    function fmtBytes(bytes) {
      const value = Number(bytes) || 0
      if (value < 1024) return `${value} B`
      if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`
      if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MiB`
      return `${(value / 1024 / 1024 / 1024).toFixed(2)} GiB`
    }

    function fill(template, params) {
      return String(template).replace(/\{(\w+)\}/g, (match, key) => (params && params[key] !== undefined ? String(params[key]) : match))
    }

    function makeT(locale) {
      return (key, params) => {
        let active = 'zh'
        try {
          active = locale.getSnapshot().active === 'en' ? 'en' : 'zh'
        } catch {
          active = 'zh'
        }
        const dict = DICT[active] || DICT.zh
        const value = dict[key] !== undefined ? dict[key] : DICT.zh[key] !== undefined ? DICT.zh[key] : key
        return fill(value, params)
      }
    }

    /* ---------------------------------------------------------------- */
    /* shared module store (panel open state)                           */
    /* ---------------------------------------------------------------- */

    let snapshot = { open: false, workspaceId: undefined, sessionId: undefined, seq: 0 }
    const listeners = new Set()
    const store = {
      getSnapshot: () => snapshot,
      subscribe: (fn) => {
        listeners.add(fn)
        return () => listeners.delete(fn)
      },
      set: (patch) => {
        snapshot = { ...snapshot, ...patch, seq: snapshot.seq + 1 }
        for (const listener of listeners) {
          try {
            listener()
          } catch {
            /* ignore */
          }
        }
      },
      open: (patch = {}) => store.set({ open: true, ...patch }),
      close: () => store.set({ open: false }),
    }
    function useStore(selector = (value) => value) {
      return useSyncExternalStore(store.subscribe, () => selector(store.getSnapshot()))
    }
    function notifyChanged() {
      try {
        window.dispatchEvent(new CustomEvent('remote-workspace-sync:changed'))
      } catch {
        /* ignore */
      }
    }

    const UI_PREFS_KEY = 'remote-workspace-sync:ui-prefs'
    function readUiPrefs() {
      try {
        const parsed = JSON.parse(window.localStorage.getItem(UI_PREFS_KEY) || '{}')
        return parsed && typeof parsed === 'object' ? parsed : {}
      } catch {
        return {}
      }
    }
    function writeUiPrefs(patch) {
      try {
        window.localStorage.setItem(UI_PREFS_KEY, JSON.stringify({ ...readUiPrefs(), ...patch }))
      } catch {
        /* storage may be unavailable */
      }
    }
    function formatClock(timestamp) {
      try {
        return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      } catch {
        return ''
      }
    }

    function Icon({ size = 16 }) {
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('rect', { x: 3, y: 5, width: 7, height: 5.5, rx: 1.2, stroke: 'currentColor', strokeWidth: 1.6 }),
        h('rect', { x: 14, y: 13.5, width: 7, height: 5.5, rx: 1.2, stroke: 'currentColor', strokeWidth: 1.6 }),
        h('path', { d: 'M10 7.75h4.2v3.4l2.1-2.1 1.6 1.6-2.9 2.9H10z', fill: 'currentColor', opacity: 0.9 }),
        h('path', { d: 'M14 16.25h-4.2v-3.4L7.7 15l-1.6-1.6 2.9-2.9H14z', fill: 'currentColor', opacity: 0.9 }),
      )
    }

    function Btn({ children, onClick, kind = 'outline', disabled, title, small, type = 'button' }) {
      const className =
        kind === 'primary' ? 'rws-btn-primary' : kind === 'danger' ? 'rws-btn-danger' : 'rws-btn'
      return h(
        'button',
        {
          type,
          className: small ? `${className} rws-btn-small` : className,
          onClick,
          disabled,
          title,
        },
        children,
      )
    }

    function Toggle({ checked, onChange, disabled, label, hint }) {
      return h(
        'div',
        { className: 'rws-toggle-row' },
        h(
          'div',
          { className: 'rws-toggle-text' },
          h('div', { className: 'rws-label' }, label),
          hint ? h('div', { className: 'rws-hint' }, hint) : null,
        ),
        h(
          'button',
          {
            type: 'button',
            role: 'switch',
            'aria-checked': Boolean(checked),
            'aria-label': label,
            className: `rws-toggle${checked ? ' rws-toggle-on' : ''}`,
            disabled,
            onClick: () => !disabled && onChange(!checked),
          },
          h('span', { className: 'rws-toggle-thumb' }),
        ),
      )
    }

    function Input(props) {
      return h('input', { ...props, className: `rws-input${props.className ? ` ${props.className}` : ''}` })
    }

    function Field({ label, hint, children }) {
      return h(
        'div',
        { className: 'rws-row-main' },
        h('div', { className: 'rws-label' }, label),
        children,
        hint ? h('div', { className: 'rws-hint' }, hint) : null,
      )
    }

    function Banner({ info, onTrust, t, trustBusy }) {
      if (!info) return null
      const isError = info.kind === 'error'
      return h(
        'div',
        { className: `rws-banner${isError ? ' rws-banner-error' : ' rws-banner-ok'}` },
        h(
          'div',
          null,
          h('div', null, info.text),
          info.details && info.details.expected
            ? h(
                'div',
                { className: 'rws-hint', style: { marginTop: 6 } },
                `${t('expectedFingerprint')}: ${info.details.expected}`,
                h('br'),
                `${t('actualFingerprint')}: ${info.details.actual}`,
                h('div', { style: { marginTop: 6 } }, t('hostKeyHint')),
              )
            : null,
        ),
        isError && info.code === 'HOST_KEY_CHANGED' && onTrust
          ? h(Btn, { kind: 'danger', small: true, onClick: onTrust, disabled: trustBusy }, trustBusy ? t('testing') : t('trustHost'))
          : null,
      )
    }

    /* ---------------------------------------------------------------- */
    /* remote directory browser                                         */
    /* ---------------------------------------------------------------- */

    function BrowseModal({ t, workspaceId, serverId, initialPath, onSelect, onClose }) {
      const [pathInput, setPathInput] = useState(initialPath || '')
      const [listing, setListing] = useState(null)
      const [loading, setLoading] = useState(Boolean(serverId))
      const [error, setError] = useState(serverId ? null : new ApiError(t('chooseServerFirst'), 'SERVER_NOT_CONFIGURED'))
      const requestRef = useRef(0)
      const panelRef = useRef(null)

      const load = useCallback(
        async (targetPath) => {
          if (!serverId) return
          const token = ++requestRef.current
          setLoading(true)
          setError(null)
          try {
            const value = await api('browse', {
              method: 'POST',
              body: {
                workspaceId: workspaceId || undefined,
                serverId,
                path: targetPath || undefined,
              },
            })
            if (token !== requestRef.current) return
            setListing(value)
            setPathInput(value.path)
          } catch (err) {
            if (token !== requestRef.current) return
            if (err?.name === 'AbortError') return
            setError(err)
          } finally {
            if (token === requestRef.current) setLoading(false)
          }
        },
        [serverId, workspaceId],
      )

      useEffect(() => {
        void load(initialPath || '')
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [])

      useEffect(() => {
        if (panelRef.current) panelRef.current.focus()
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [onClose])

      const decide = () => {
        if (listing) onSelect(listing.path)
      }

      const dialog = h(
        'div',
        { className: 'rws-modal rws-browse', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('browseTitle'), 'data-rws-browse': 'true', ref: panelRef, tabIndex: -1 },
        h(
          'div',
          { className: 'rws-modal-head' },
          h('div', { className: 'rws-modal-title' }, t('browseTitle')),
          h('button', { type: 'button', className: 'rws-x', onClick: onClose, 'aria-label': t('close') }, '×'),
        ),
        h(
          'div',
          { className: 'rws-page' },
          h(
            'div',
            { style: { padding: '12px 0' } },
            h(
              'div',
              { className: 'rws-inline' },
              h(Input, {
                value: pathInput,
                placeholder: '/home/user',
                onChange: (event) => setPathInput(event.target.value),
                onKeyDown: (event) => {
                  if (event.key === 'Enter') void load(pathInput)
                },
                'aria-label': t('browsePath'),
              }),
              h(Btn, { onClick: () => void load(pathInput) }, t('browseOpen')),
              h(Btn, { onClick: () => listing && listing.parent && void load(listing.parent), disabled: !listing?.parent }, t('browseParent')),
            ),
            h('div', { className: 'rws-hint', style: { marginTop: 6 } }, t('browseHint')),
            error ? h('div', { className: 'rws-banner rws-banner-error' }, errInfo(error).message) : null,
          ),
          h(
            'div',
            { className: 'rws-browse-list' },
            loading
              ? h('div', { className: 'rws-empty' }, t('browseLoading'))
              : listing
                ? [
                    ...(listing.dirs || []).map((dir) =>
                      h(
                        'button',
                        { key: `d:${dir.path}`, type: 'button', className: 'rws-browse-item', onClick: () => void load(dir.path) },
                        h('span', null, '📁'),
                        h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } }, dir.name),
                      ),
                    ),
                    ...(listing.files || []).slice(0, 200).map((file) =>
                      h(
                        'div',
                        { key: `f:${file.path}`, className: 'rws-browse-file' },
                        `📄 ${file.name}`,
                      ),
                    ),
                    (listing.dirs || []).length === 0 && (listing.files || []).length === 0
                      ? h('div', { className: 'rws-empty' }, t('browseEmpty'))
                      : null,
                  ]
                : null,
          ),
          h(
            'div',
            { className: 'rws-btns', style: { paddingBottom: 18 } },
            h(Btn, { kind: 'primary', onClick: decide, disabled: !listing }, t('browseSelect')),
            h(Btn, { onClick: onClose }, t('cancel')),
          ),
        ),
      )
      const body = h(
        'div',
        {
          className: 'rws-overlay rws-overlay-browse',
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) onClose()
          },
        },
        dialog,
      )
      return ReactDOM.createPortal(body, document.body)
    }

    /* ---------------------------------------------------------------- */
    /* per-file diff modal                                              */
    /* ---------------------------------------------------------------- */

    function buildMergeGroups(lines) {
      const groups = []
      let hunk = null
      let count = 0
      for (const op of lines || []) {
        if (op.type === 'marker') {
          groups.push({ type: 'marker', op })
          hunk = null
          continue
        }
        if (op.type === 'same') {
          groups.push({ type: 'same', op })
          hunk = null
          continue
        }
        if (!hunk) {
          hunk = { type: 'hunk', index: count, ops: [] }
          count += 1
          groups.push(hunk)
        }
        hunk.ops.push(op)
      }
      return { groups, hunkCount: count }
    }

    function computeMergedText(data, decisions) {
      const lines = data?.diff?.lines || []
      const output = []
      let hunkIndex = -1
      let inHunk = false
      for (const op of lines) {
        if (op.type === 'marker') continue
        if (op.type === 'same') {
          output.push(op.text)
          inHunk = false
          continue
        }
        if (!inHunk) {
          hunkIndex += 1
          inHunk = true
        }
        const choice = decisions[hunkIndex]
        if (choice === 'local' && op.type === 'del') output.push(op.text)
        else if (choice === 'remote' && op.type === 'add') output.push(op.text)
        else if (choice === 'both') output.push(op.text)
      }
      const trailing = data?.localText?.endsWith('\n') || data?.remoteText?.endsWith('\n') ? '\n' : ''
      return output.join('\n') + trailing
    }

    function FileDiffModal({ t, state, data, loading, error, busy, onResolve, onExclude, onApplyMerge, onClose }) {
      const panelRef = useRef(null)
      const [decisions, setDecisions] = useState({})
      useEffect(() => {
        setDecisions({})
      }, [state?.entry?.path, data?.path])
      useEffect(() => {
        if (panelRef.current) panelRef.current.focus()
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [onClose])

      const entry = state?.entry
      const isDir = Boolean(entry && (String(entry.kind).endsWith('-dir') || entry.localType === 'dir' || entry.remoteType === 'dir'))
      const typeMismatch = entry?.kind === 'type-mismatch'
      const canWholeFile = Boolean(data) && !data.directory && !typeMismatch
      const acceptLocalLabel = data && !data.local?.exists ? t('acceptLocalDelete') : t('acceptLocal')
      const acceptRemoteLabel = data && !data.remote?.exists ? t('acceptRemoteDelete') : t('acceptRemote')
      const { groups, hunkCount } = useMemo(() => buildMergeGroups(data?.diff?.lines || []), [data])
      const resolvedCount = Object.keys(decisions).filter((key) => decisions[key]).length
      const unresolved = Math.max(0, hunkCount - resolvedCount)
      const mergeable = Boolean(data?.mergeable && data?.diff && hunkCount > 0 && data?.local?.exists && data?.remote?.exists)

      const setChoice = (index, choice) => setDecisions((current) => ({ ...current, [index]: choice }))
      const setAllChoices = (choice) => {
        const next = {}
        for (let index = 0; index < hunkCount; index += 1) next[index] = choice
        setDecisions(next)
      }
      const applyMerge = (applyTo) => {
        if (!mergeable || unresolved > 0) return
        onApplyMerge(computeMergedText(data, decisions), applyTo)
      }

      const renderRow = (op, key) => {
        const localLine = op.type === 'add' ? null : op.localLine
        const remoteLine = op.type === 'del' ? null : op.remoteLine
        return h(
          'div',
          { key, className: 'rws-merge-row' },
          h(
            'div',
            {
              className: `rws-merge-line${op.type === 'del' ? ' rws-merge-del' : ''}${op.type === 'add' ? ' rws-merge-empty' : ''}`,
            },
            h('span', { className: 'rws-merge-line-num' }, localLine || ''),
            h('span', { className: 'rws-merge-line-text' }, op.type === 'add' ? '' : op.text || ' '),
          ),
          h(
            'div',
            {
              className: `rws-merge-line${op.type === 'add' ? ' rws-merge-add' : ''}${op.type === 'del' ? ' rws-merge-empty' : ''}`,
            },
            h('span', { className: 'rws-merge-line-num' }, remoteLine || ''),
            h('span', { className: 'rws-merge-line-text' }, op.type === 'del' ? '' : op.text || ' '),
          ),
        )
      }

      const dialog = h(
        'div',
        {
          className: 'rws-modal rws-merge-modal',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('fileDiffTitle'),
          'data-rws-filediff': 'true',
          ref: panelRef,
          tabIndex: -1,
        },
        h(
          'div',
          { className: 'rws-modal-head' },
          h(
            'div',
            { style: { minWidth: 0 } },
            h('div', { className: 'rws-modal-title' }, t('fileDiffTitle')),
            h('div', { className: 'rws-hint', style: { wordBreak: 'break-all' } }, entry?.path || ''),
          ),
          h('button', { type: 'button', className: 'rws-x', onClick: onClose, 'aria-label': t('close') }, '×'),
        ),
        h(
          'div',
          { className: 'rws-page', style: { height: '100%', minHeight: 0 } },
          data
            ? h(
                'div',
                { className: 'rws-filediff-meta' },
                h('span', null, `${t('localVersion')}: ${data.local?.exists ? fmtBytes(data.local.size) : t('fileMissing')}`),
                h('span', null, `${t('remoteVersion')}: ${data.remote?.exists ? fmtBytes(data.remote.size) : t('fileMissing')}`),
                data.diff?.stats ? h('span', null, `-${data.diff.stats.removed} / +${data.diff.stats.added}`) : null,
              )
            : null,
          h(
            'div',
            { className: 'rws-merge-toolbar' },
            canWholeFile
              ? h(Btn, { small: true, onClick: () => onResolve('push'), disabled: Boolean(busy) }, busy === 'push' ? t('resolving') : acceptLocalLabel)
              : null,
            canWholeFile
              ? h(Btn, { small: true, onClick: () => onResolve('pull'), disabled: Boolean(busy) }, busy === 'pull' ? t('resolving') : acceptRemoteLabel)
              : null,
            mergeable ? h(Btn, { small: true, onClick: () => setAllChoices('local') }, t('hunkAllLocal')) : null,
            mergeable ? h(Btn, { small: true, onClick: () => setAllChoices('remote') }, t('hunkAllRemote')) : null,
            mergeable
              ? h(
                  Btn,
                  { small: true, kind: 'primary', onClick: () => applyMerge('both'), disabled: Boolean(busy) || unresolved > 0 },
                  busy === 'merge' ? t('resolving') : t('applyMergeBoth'),
                )
              : null,
            mergeable ? h(Btn, { small: true, onClick: () => applyMerge('local'), disabled: Boolean(busy) || unresolved > 0 }, t('applyMergeLocal')) : null,
            mergeable ? h(Btn, { small: true, onClick: () => applyMerge('remote'), disabled: Boolean(busy) || unresolved > 0 }, t('applyMergeRemote')) : null,
            entry ? h(Btn, { small: true, onClick: () => onExclude(entry), disabled: Boolean(busy) }, busy === 'exclude' ? t('excluding') : t('excludeItem')) : null,
            h('div', { style: { width: '100%' } }),
            mergeable
              ? h('div', { className: 'rws-merge-result-hint' }, unresolved > 0 ? fill(t('mergeUnresolved'), { count: unresolved }) : t('mergeReady'))
              : null,
          ),
          loading
            ? h('div', { className: 'rws-empty' }, t('fileDiffLoading'))
            : error
              ? h('div', { className: 'rws-banner rws-banner-error' }, error.message || String(error))
              : data
                ? data.directory || data.binary || data.tooLarge
                  ? h('div', { className: 'rws-merge-message' }, data.message || t('binaryDiff'), h('div', { style: { marginTop: 10 } }, t('resolveOtherHint')))
                  : data.diff
                    ? h(
                        'div',
                        { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } },
                        h(
                          'div',
                          { className: 'rws-merge-columns' },
                          h('span', null, h('b', null, t('localColumn')), data.local?.exists ? fmtBytes(data.local.size) : t('fileMissing')),
                          h('span', null, h('b', null, t('remoteColumn')), data.remote?.exists ? fmtBytes(data.remote.size) : t('fileMissing')),
                        ),
                        h(
                          'div',
                          { className: 'rws-merge-body' },
                          groups.map((group, groupIndex) => {
                            if (group.type === 'marker') return h('div', { key: `m:${groupIndex}`, className: 'rws-merge-marker' }, group.op.text)
                            if (group.type === 'same') return renderRow(group.op, `s:${groupIndex}`)
                            return h(
                              'div',
                              { key: `h:${group.index}`, style: { display: 'contents' } },
                              h(
                                'div',
                                { className: 'rws-merge-hunk' },
                                h('span', null, `@@ 本地 ${group.ops[0]?.localLine || '-'} / 远程 ${group.ops[0]?.remoteLine || '-'}`),
                                h(
                                  'span',
                                  { className: 'rws-merge-hunk-actions' },
                                  h(
                                    'button',
                                    {
                                      type: 'button',
                                      className: `rws-merge-choice${decisions[group.index] === 'local' ? ' rws-merge-choice-active' : ''}`,
                                      onClick: () => setChoice(group.index, 'local'),
                                    },
                                    t('hunkLocal'),
                                  ),
                                  h(
                                    'button',
                                    {
                                      type: 'button',
                                      className: `rws-merge-choice${decisions[group.index] === 'remote' ? ' rws-merge-choice-active' : ''}`,
                                      onClick: () => setChoice(group.index, 'remote'),
                                    },
                                    t('hunkRemote'),
                                  ),
                                  h(
                                    'button',
                                    {
                                      type: 'button',
                                      className: `rws-merge-choice${decisions[group.index] === 'both' ? ' rws-merge-choice-active' : ''}`,
                                      onClick: () => setChoice(group.index, 'both'),
                                    },
                                    t('hunkBoth'),
                                  ),
                                ),
                              ),
                              group.ops.map((op, opIndex) => renderRow(op, `h:${group.index}:${opIndex}`)),
                            )
                          }),
                        ),
                        h('div', { className: 'rws-hint', style: { marginTop: 6 } }, t('mergeEditorHint')),
                      )
                    : h('div', { className: 'rws-empty' }, t('noMergeChanges'))
                : null,
        ),
      )
      return ReactDOM.createPortal(
        h(
          'div',
          {
            className: 'rws-overlay rws-overlay-filediff',
            onMouseDown: (event) => {
              if (event.target === event.currentTarget) onClose()
            },
          },
          dialog,
        ),
        document.body,
      )
    }

    /* ---------------------------------------------------------------- */
    /* server profiles + workspace settings                             */
    /* ---------------------------------------------------------------- */

    function authLabel(t, authType) {
      if (authType === 'key') return t('authKey')
      if (authType === 'agent') return t('authAgent')
      return t('authPassword')
    }

    function ServerTestCard({ t, result, onCreateDir, busy }) {
      if (!result) return null
      return h(
        'div',
        { className: 'rws-card' },
        h('div', { className: 'rws-label', style: { marginBottom: 8 } }, `${t('testOk')} · ${result.username}@${result.host}:${result.port}`),
        h(
          'dl',
          { className: 'rws-kv' },
          h('dt', null, t('latency')),
          h('dd', null, `${result.latencyMs} ms`),
          h('dt', null, t('fingerprint')),
          h('dd', null, result.fingerprint || '—'),
          h('dt', null, 'SFTP'),
          h('dd', null, result.sftp ? 'OK' : '—'),
          h('dt', null, t('remoteDirExists')),
          h(
            'dd',
            null,
            result.remoteDir
              ? result.remoteDirExists
                ? result.remoteDir
                : t('remoteDirMissing')
              : '—',
          ),
          h('dt', null, t('canWrite')),
          h('dd', null, result.canWrite ? t('canWrite') : t('notWritable')),
          result.serverInfo ? h('dt', null, t('serverInfo')) : null,
          result.serverInfo ? h('dd', null, result.serverInfo) : null,
        ),
        result.remoteDir && !result.remoteDirExists && onCreateDir
          ? h('div', { className: 'rws-btns', style: { marginTop: 10 } }, h(Btn, { small: true, onClick: onCreateDir, disabled: Boolean(busy) }, t('createDir')))
          : null,
        result.createdRemoteDir ? h('div', { className: 'rws-hint', style: { marginTop: 6 } }, t('createdDir')) : null,
      )
    }

    /** Workspace tab: server + remote folder + per-workspace sync settings. */
    function WorkspaceView({
      t,
      form,
      update,
      view,
      servers,
      testing,
      testResult,
      busy,
      onTest,
      onCreateDir,
      onSave,
      onBrowse,
      dirty,
      onManageServers,
      onTrust,
      trustBusy,
      saveState,
      lastSavedAt,
      storage,
    }) {
      const selectedServer = (servers || []).find((server) => server.id === form.serverId)
      const saveHint =
        saveState === 'saving'
          ? t('autoSaveSaving')
          : saveState === 'saved'
            ? fill(t('autoSaveSaved'), { time: formatClock(lastSavedAt) })
            : saveState === 'error'
              ? t('autoSaveError')
              : saveState === 'dirty'
                ? t('autoSaveDirty')
                : null
      const saveHintClass =
        saveState === 'error' ? 'rws-save-state rws-save-state-error' : saveState === 'saved' ? 'rws-save-state rws-save-state-ok' : 'rws-save-state'
      return h(
        'div',
        { className: 'rws-scroll' },
        h('div', { className: 'rws-hint', style: { margin: '6px 0 0' } }, t('selectServerHint')),
        h(
          'div',
          { className: 'rws-row' },
          h(
            Field,
            { label: t('server'), hint: selectedServer ? `${selectedServer.username}@${selectedServer.host}:${selectedServer.port} · ${authLabel(t, selectedServer.authType)}` : t('noServers') },
            h(
              'div',
              { className: 'rws-inline' },
              h(
                'select',
                {
                  className: 'rws-input',
                  value: form.serverId || '',
                  onChange: (event) => update('serverId', event.target.value),
                },
                h('option', { value: '' }, servers.length === 0 ? t('chooseServerFirst') : `— ${t('serverSelect')} —`),
                (servers || []).map((server) => h('option', { key: server.id, value: server.id }, `${server.label || server.name} · ${server.username}@${server.host}:${server.port}`)),
              ),
              h(Btn, { onClick: onManageServers }, t('serverManage')),
            ),
          ),
        ),
        servers.length === 0
          ? h(
              'div',
              { className: 'rws-banner' },
              h('div', null, t('noServers')),
              h(Btn, { kind: 'primary', small: true, onClick: onManageServers }, t('addServer')),
            )
          : null,
        h(
          'div',
          { className: 'rws-row' },
          h(
            Field,
            { label: t('remoteFolder'), hint: t('remoteDirHint') },
            h(
              'div',
              { className: 'rws-inline' },
              h(Input, {
                value: form.remoteDir,
                placeholder: t('remoteDirPlaceholder'),
                onChange: (event) => update('remoteDir', event.target.value),
              }),
              h(Btn, { onClick: onBrowse, disabled: !form.serverId }, t('browse')),
            ),
          ),
        ),
        h(
          'div',
          { className: 'rws-row' },
          h(
            Field,
            { label: t('excludes'), hint: t('excludesHint') },
            h(Input, { value: form.excludes, placeholder: t('excludesPlaceholder'), onChange: (event) => update('excludes', event.target.value) }),
          ),
        ),
        h(Toggle, { checked: Boolean(form.autoSync), onChange: (value) => update('autoSync', value), label: t('autoSync'), hint: t('autoSyncHint') }),
        h(Toggle, {
          checked: Boolean(form.autoSyncDeletes),
          onChange: (value) => update('autoSyncDeletes', value),
          disabled: !form.autoSync,
          label: t('autoSyncDeletes'),
          hint: t('autoSyncDeletesHint'),
        }),
        h(Toggle, { checked: Boolean(form.backup), onChange: (value) => update('backup', value), label: t('backup'), hint: t('backupHint') }),
        h(Toggle, { checked: Boolean(form.allowExec), onChange: (value) => update('allowExec', value), label: t('allowExec'), hint: t('allowExecHint') }),
        h(
          'div',
          { className: 'rws-btns', style: { marginTop: 16 } },
          h(Btn, { kind: 'primary', onClick: onSave, disabled: Boolean(busy) }, busy === 'save' ? t('saving') : t('save')),
          h(Btn, { onClick: onTest, disabled: Boolean(busy) || !form.serverId }, testing ? t('testing') : t('test')),
          saveHint ? h('span', { className: saveHintClass }, saveHint) : null,
          dirty && !saveHint ? h('span', { className: 'rws-hint' }, t('formDirty')) : null,
        ),
        h(ServerTestCard, { t, result: testResult, onCreateDir, busy }),
        view?.server?.host
          ? h(
              'div',
              { className: 'rws-card' },
              h('div', { className: 'rws-label' }, t('server')),
              h('div', { className: 'rws-hint' }, `${view.server.username}@${view.server.host}:${view.server.port}`),
              view.knownHost
                ? h('div', { className: 'rws-hint', style: { wordBreak: 'break-all', marginTop: 4 } }, `${t('fingerprint')}: ${view.knownHost.fingerprint || '—'}`)
                : null,
            )
          : null,
        storage
          ? h(
              'div',
              { className: 'rws-card' },
              h('div', { className: 'rws-label' }, t('storageTitle')),
              h(
                'div',
                { className: 'rws-storage-card' },
                `${t('storagePath')}: `,
                h('code', null, storage.configPath || storage.dir),
                h(
                  'div',
                  null,
                  `${t('storageUpdated')}: ${storage.updatedAt ? new Date(storage.updatedAt).toLocaleString() : '—'} · ${storage.writable ? t('storageWritable') : t('storageReadonly')}`,
                ),
                h('div', null, `${t('storageBackup')}: ${storage.backupExists ? t('storageBackupYes') : t('storageBackupNo')}`),
                h('div', { className: 'rws-hint', style: { marginTop: 4 } }, t('restartSafe')),
              ),
            )
          : null,
      )
    }

    /** Servers tab: reusable server profiles; no workspace fields. */
    function ServersView({
      t,
      servers,
      editor,
      busy,
      testResult,
      onNew,
      onEdit,
      onDelete,
      onChange,
      onSave,
      onTest,
      onCancel,
      onTrust,
      trustBusy,
    }) {
      if (editor.open) {
        const form = editor.form
        return h(
          'div',
          { className: 'rws-scroll' },
          h(
            'div',
            { className: 'rws-btns', style: { margin: '8px 0 4px' } },
            h('div', { className: 'rws-label', style: { flex: 1 } }, editor.id ? t('editServer') : t('addServer')),
            h(Btn, { small: true, onClick: onCancel }, t('backToServers')),
          ),
          h('div', { className: 'rws-hint' }, t('serverEditHint')),
          h(
            'div',
            { className: 'rws-row' },
            h(Field, { label: t('serverName') }, h(Input, { value: form.name, placeholder: t('serverNamePlaceholder'), onChange: (event) => onChange('name', event.target.value) })),
          ),
          h(
            'div',
            { className: 'rws-row' },
            h(Field, { label: t('host') }, h(Input, { value: form.host, placeholder: t('hostPlaceholder'), onChange: (event) => onChange('host', event.target.value) })),
            h(
              'div',
              { style: { width: 120, flex: '0 0 auto' } },
              h(Field, { label: t('port') }, h(Input, { value: form.port, inputMode: 'numeric', onChange: (event) => onChange('port', event.target.value) })),
            ),
          ),
          h(
            'div',
            { className: 'rws-row' },
            h(Field, { label: t('username') }, h(Input, { value: form.username, autoComplete: 'username', onChange: (event) => onChange('username', event.target.value) })),
            h(
              'div',
              { style: { width: 200, flex: '0 0 auto' } },
              h(
                Field,
                { label: t('authType') },
                h(
                  'select',
                  { className: 'rws-input', value: form.authType, onChange: (event) => onChange('authType', event.target.value) },
                  h('option', { value: 'password' }, t('authPassword')),
                  h('option', { value: 'key' }, t('authKey')),
                  h('option', { value: 'agent' }, t('authAgent')),
                ),
              ),
            ),
          ),
          form.authType === 'password'
            ? h(
                'div',
                { className: 'rws-row' },
                h(
                  Field,
                  { label: t('password'), hint: editor.hasPassword ? t('passwordSaved') : t('authHint') },
                  h(Input, {
                    type: 'password',
                    value: form.password,
                    autoComplete: 'new-password',
                    placeholder: editor.hasPassword ? t('passwordSaved') : t('passwordPlaceholder'),
                    onChange: (event) => onChange('password', event.target.value),
                  }),
                ),
              )
            : null,
          form.authType === 'key'
            ? h(
                'div',
                null,
                h(
                  'div',
                  { className: 'rws-row' },
                  h(Field, { label: t('keyPath'), hint: t('keyPathHint') }, h(Input, { value: form.keyPath, placeholder: t('keyPathPlaceholder'), onChange: (event) => onChange('keyPath', event.target.value) })),
                ),
                h(
                  'div',
                  { className: 'rws-row' },
                  h(
                    Field,
                    { label: t('passphrase'), hint: editor.hasPassphrase ? t('passphraseSaved') : null },
                    h(Input, {
                      type: 'password',
                      value: form.passphrase,
                      placeholder: editor.hasPassphrase ? t('passphraseSaved') : t('passphrasePlaceholder'),
                      onChange: (event) => onChange('passphrase', event.target.value),
                    }),
                  ),
                ),
              )
            : null,
          form.authType === 'agent' ? h('div', { className: 'rws-hint', style: { margin: '8px 0' } }, t('authAgentHint')) : null,
          h(
            'div',
            { className: 'rws-btns', style: { marginTop: 16 } },
            h(Btn, { kind: 'primary', onClick: onSave, disabled: Boolean(busy) }, busy === 'saveServer' ? t('saving') : t('saveServer')),
            h(Btn, { onClick: onTest, disabled: Boolean(busy) }, busy === 'testServer' ? t('testing') : t('testServer')),
            h(Btn, { onClick: onCancel, disabled: Boolean(busy) }, t('cancel')),
            editor.dirty ? h('span', { className: 'rws-hint' }, t('formDirty')) : null,
          ),
          h(ServerTestCard, { t, result: testResult, busy }),
          h('div', { className: 'rws-hint', style: { marginTop: 8 } }, t('serverTestHint')),
        )
      }
      return h(
        'div',
        { className: 'rws-scroll' },
        h(
          'div',
          { className: 'rws-btns', style: { margin: '8px 0 4px' } },
          h('div', { className: 'rws-label', style: { flex: 1 } }, t('servers')),
          h(Btn, { kind: 'primary', onClick: onNew }, t('addServer')),
        ),
        h('div', { className: 'rws-hint' }, t('serverHint')),
        servers.length === 0
          ? h('div', { className: 'rws-empty' }, t('noServers'))
          : servers.map((server) =>
              h(
                'div',
                { key: server.id, className: 'rws-card' },
                h(
                  'div',
                  { className: 'rws-inline', style: { alignItems: 'flex-start' } },
                  h(
                    'div',
                    { style: { flex: 1, minWidth: 0 } },
                    h('div', { className: 'rws-label' }, server.label || server.name || server.id),
                    h(
                      'div',
                      { className: 'rws-hint', style: { marginTop: 4 } },
                      `${server.username}@${server.host}:${server.port} · ${authLabel(t, server.authType)}${server.hasPassword ? ' · 🔑' : ''}`,
                    ),
                    h(
                      'div',
                      { className: 'rws-hint', style: { marginTop: 2 } },
                      fill(t('serverUsage'), { count: server.usageCount || 0 }),
                    ),
                  ),
                  h(
                    'div',
                    { className: 'rws-btns' },
                    h(Btn, { small: true, onClick: () => onEdit(server) }, t('editServer')),
                    h(Btn, { small: true, onClick: () => onDelete(server) }, t('deleteServer')),
                  ),
                ),
              ),
            ),
        h('div', { className: 'rws-hint', style: { marginTop: 10 } }, t('authHint')),
      )
    }

    /* ---------------------------------------------------------------- */
    /* compare & sync tab                                               */
    /* ---------------------------------------------------------------- */

    const KIND_LABEL = {
      'local-only': 'localOnly',
      'remote-only': 'remoteOnly',
      different: 'different',
      'type-mismatch': 'typeMismatch',
      'local-only-dir': 'localOnlyDir',
      'remote-only-dir': 'remoteOnlyDir',
    }

    function consequenceLines(t, direction, plan, deleteExtras, backup) {
      const summary = plan.summary || {}
      const lines = []
      lines.push(
        fill(t(direction === 'push' ? 'pushConsequenceHead' : 'pullConsequenceHead'), {
          create: summary.create || 0,
          overwrite: summary.overwrite || 0,
          delete: summary.delete || 0,
          bytes: fmtBytes(summary.bytes),
        }),
      )
      if ((summary.overwrite || 0) > 0) lines.push(t('consequenceOverwrite'))
      if ((summary.delete || 0) > 0) lines.push(t('consequenceDelete'))
      if ((summary.skip || 0) > 0) lines.push(fill(t('consequenceSkip'), { skip: summary.skip }))
      if (!deleteExtras) lines.push(t('consequenceNoDelete'))
      if (!backup) lines.push(t('consequenceNoBackup'))
      lines.push(t('consequenceEmptyDirs'))
      return lines
    }

    function recountDiffStats(entries, previous) {
      const stats = {
        ...(previous || {}),
        localOnly: 0,
        remoteOnly: 0,
        different: 0,
        typeMismatch: 0,
        localOnlyDirs: 0,
        remoteOnlyDirs: 0,
        localFiles: 0,
        remoteFiles: 0,
      }
      for (const entry of entries) {
        if (entry.kind === 'local-only') {
          stats.localOnly += 1
          stats.localFiles += 1
        } else if (entry.kind === 'remote-only') {
          stats.remoteOnly += 1
          stats.remoteFiles += 1
        } else if (entry.kind === 'different') stats.different += 1
        else if (entry.kind === 'type-mismatch') stats.typeMismatch += 1
        else if (entry.kind === 'local-only-dir') stats.localOnlyDirs += 1
        else if (entry.kind === 'remote-only-dir') stats.remoteOnlyDirs += 1
      }
      return stats
    }

    const KIND_FILTER_OPTIONS = [
      ['all', 'kindAll'],
      ['local-only', 'localOnly'],
      ['remote-only', 'remoteOnly'],
      ['different', 'different'],
      ['type-mismatch', 'typeMismatch'],
    ]

    function SyncView({
      t,
      configured,
      onGoConfigure,
      status,
      diff,
      comparing,
      onCompare,
      onPreview,
      preview,
      syncing,
      onConfirm,
      onCancelPreview,
      syncResult,
      deleteExtras,
      setDeleteExtras,
      backupEnabled,
      dirty,
      onOpenFileDiff,
      onExclude,
      excludingPath,
      selectedPaths,
      onToggleSelected,
      onSelectVisible,
      onClearSelection,
      filterText,
      onFilterText,
      kindFilter,
      onKindFilter,
      onBatchPreview,
      onBatchResolve,
      onBatchExclude,
      batchBusy,
    }) {
      const entries = useMemo(() => (diff && Array.isArray(diff.entries) ? diff.entries : []), [diff])
      const selectedSet = useMemo(() => new Set(selectedPaths || []), [selectedPaths])
      const visible = useMemo(() => {
        const query = String(filterText || '').trim().toLowerCase()
        return entries.filter((entry) => {
          if (kindFilter && kindFilter !== 'all' && entry.kind !== kindFilter) return false
          if (query && !String(entry.path).toLowerCase().includes(query)) return false
          return true
        })
      }, [entries, filterText, kindFilter])
      const allVisibleSelected = visible.length > 0 && visible.every((entry) => selectedSet.has(entry.path))
      if (!configured) {
        return h(
          'div',
          { className: 'rws-scroll' },
          h('div', { className: 'rws-banner' }, t('notConfiguredHint')),
          h(Btn, { kind: 'primary', onClick: onGoConfigure }, t('goConfigure')),
        )
      }
      const stats = diff?.stats
      const selectedCount = (selectedPaths || []).length
      const filtered = Boolean(String(filterText || '').trim() || (kindFilter && kindFilter !== 'all'))
      return h(
        'div',
        { className: 'rws-scroll' },
        h(
          'div',
          { className: 'rws-stats' },
          h('div', { className: 'rws-stat' }, `${t('connection')}: ${status?.connection?.connected ? t('connected') : t('disconnected')}`),
          h('div', { className: 'rws-stat' }, `${t('autoSyncState')}: ${status?.autoSync ? t('autoSyncOn') : t('autoSyncOff')}`),
          diff
            ? h('div', { className: 'rws-stat' }, diff.hasMismatch ? fill(t('mismatch'), { count: diff.total }) : t('inSync'))
            : null,
          diff?.perf
            ? h('div', { className: 'rws-stat rws-perf' }, fill(t('perfLabel'), { total: diff.perf.totalMs, scan: diff.perf.scanMs, method: diff.perf.remoteMethod }))
            : null,
        ),
        h(
          'div',
          { className: 'rws-btns', style: { margin: '4px 0 10px' } },
          h(Btn, { kind: 'primary', onClick: onCompare, disabled: comparing || syncing || Boolean(batchBusy) }, comparing ? t('comparing') : t('compare')),
          dirty ? h('span', { className: 'rws-hint' }, t('syncUsesSaved')) : null,
        ),
        !diff
          ? h('div', { className: 'rws-hint' }, t('noDiffYet'))
          : h(
              'div',
              null,
              h(
                'div',
                { className: 'rws-label', style: { marginTop: 4 } },
                fill(t('diffSummary'), {
                  localOnly: stats?.localOnly || 0,
                  remoteOnly: stats?.remoteOnly || 0,
                  different: stats?.different || 0,
                  typeMismatch: stats?.typeMismatch || 0,
                }),
              ),
              entries.length > 0 ? h('div', { className: 'rws-hint', style: { margin: '4px 0 2px' } }, t('perFileHint')) : null,
              entries.length > 0
                ? h(
                    'div',
                    null,
                    h(
                      'div',
                      { className: 'rws-filter-bar' },
                      h(Input, {
                        value: filterText,
                        placeholder: t('filterPlaceholder'),
                        onChange: (event) => onFilterText(event.target.value),
                        'aria-label': t('filterPlaceholder'),
                      }),
                      h(
                        'select',
                        {
                          className: 'rws-input rws-filter-kind',
                          value: kindFilter || 'all',
                          onChange: (event) => onKindFilter(event.target.value),
                          'aria-label': t('kindAll'),
                        },
                        KIND_FILTER_OPTIONS.map(([value, key]) => h('option', { key: value, value }, t(key))),
                      ),
                      h(
                        Btn,
                        {
                          small: true,
                          onClick: () => onSelectVisible(visible, !allVisibleSelected),
                          disabled: visible.length === 0,
                        },
                        allVisibleSelected ? t('unselectVisible') : t('selectVisible'),
                      ),
                    ),
                    selectedCount > 0
                      ? h(
                          'div',
                          { className: 'rws-select-bar' },
                          h('div', { className: 'rws-label' }, fill(t('selectedCount'), { count: selectedCount })),
                          h(
                            'div',
                            { className: 'rws-btns', style: { marginTop: 8 } },
                            h(Btn, { small: true, kind: 'primary', onClick: () => onBatchPreview('push'), disabled: Boolean(batchBusy) }, t('pushSelected')),
                            h(Btn, { small: true, onClick: () => onBatchPreview('pull'), disabled: Boolean(batchBusy) }, t('pullSelected')),
                            h(Btn, { small: true, onClick: () => onBatchResolve('push'), disabled: Boolean(batchBusy) }, t('acceptLocalSelected')),
                            h(Btn, { small: true, onClick: () => onBatchResolve('pull'), disabled: Boolean(batchBusy) }, t('acceptRemoteSelected')),
                            h(Btn, { small: true, onClick: onBatchExclude, disabled: Boolean(batchBusy) }, batchBusy === 'exclude' ? t('batchWorking') : t('excludeSelected')),
                            h(Btn, { small: true, onClick: onClearSelection, disabled: Boolean(batchBusy) }, t('clearSelection')),
                          ),
                        )
                      : null,
                    h(
                      'div',
                      { className: 'rws-diff-list' },
                      visible.length === 0
                        ? h('div', { className: 'rws-empty' }, filtered ? t('noFilterMatch') : t('inSync'))
                        : visible.slice(0, 500).map((entry) => {
                            const isDirEntry =
                              String(entry.kind).endsWith('-dir') || entry.localType === 'dir' || entry.remoteType === 'dir'
                            const canView = !isDirEntry
                            const checked = selectedSet.has(entry.path)
                            const excluding = excludingPath === entry.path
                            return h(
                              'div',
                              { key: `${entry.kind}:${entry.path}`, className: `rws-diff-item${checked ? ' rws-diff-item-selected' : ''}` },
                              h('input', {
                                type: 'checkbox',
                                className: 'rws-check',
                                checked,
                                disabled: Boolean(batchBusy),
                                onChange: () => onToggleSelected(entry.path),
                                'aria-label': entry.path,
                              }),
                              h('span', { className: 'rws-diff-kind' }, t(KIND_LABEL[entry.kind] || 'different')),
                              h(
                                'span',
                                {
                                  className: 'rws-diff-path',
                                  title: entry.path,
                                  style: canView ? { cursor: 'pointer' } : undefined,
                                  onClick: canView ? () => onOpenFileDiff(entry) : undefined,
                                },
                                entry.path,
                              ),
                              h('span', { className: 'rws-diff-size' }, `${fmtBytes(entry.localSize ?? entry.remoteSize ?? 0)}`),
                              h(
                                'span',
                                { className: 'rws-diff-actions' },
                                canView ? h(Btn, { small: true, onClick: () => onOpenFileDiff(entry) }, t('viewDiff')) : null,
                                h(
                                  Btn,
                                  { small: true, onClick: () => onExclude(entry), disabled: excluding || Boolean(batchBusy) },
                                  excluding ? t('excluding') : t('excludeItem'),
                                ),
                              ),
                            )
                          }),
                      diff.truncated || visible.length > 500
                        ? h('div', { className: 'rws-empty' }, fill(t('showMore'), { count: Math.max(0, visible.length - 500) + (diff.truncated || 0) }))
                        : null,
                    ),
                  )
                : h('div', { className: 'rws-empty' }, t('inSync')),
              diff.hasMismatch
                ? h(
                    'div',
                    { className: 'rws-card' },
                    h('div', { className: 'rws-label' }, t('deleteExtras')),
                    h(
                      'div',
                      { className: 'rws-btns', style: { marginTop: 8 } },
                      h(
                        'label',
                        { className: 'rws-inline', style: { width: 'auto', cursor: 'pointer' } },
                        h('input', {
                          type: 'checkbox',
                          checked: deleteExtras,
                          onChange: (event) => setDeleteExtras(event.target.checked),
                        }),
                        h('span', { className: 'rws-hint' }, t('deleteExtrasHint')),
                      ),
                    ),
                    h('div', { className: 'rws-hint', style: { marginTop: 8 } }, t('dangerWarning')),
                    h(
                      'div',
                      { className: 'rws-btns', style: { marginTop: 10 } },
                      h(
                        Btn,
                        { kind: 'primary', onClick: () => onPreview('push'), disabled: Boolean(syncing) || Boolean(batchBusy) || Boolean(preview) },
                        t('syncAllPush'),
                      ),
                      h(
                        Btn,
                        { onClick: () => onPreview('pull'), disabled: Boolean(syncing) || Boolean(batchBusy) || Boolean(preview) },
                        t('syncAllPull'),
                      ),
                    ),
                  )
                : null,
            ),
        preview
          ? h(
              'div',
              { className: 'rws-preview' },
              h(
                'div',
                { className: 'rws-label' },
                preview.selected
                  ? fill(t('previewSelected'), { count: preview.selected })
                  : fill(t('syncPreview'), { direction: preview.direction === 'push' ? t('push') : t('pull') }),
              ),
              h(
                'ul',
                { className: 'rws-preview-list' },
                consequenceLines(t, preview.direction, preview.plan, preview.plan?.deleteExtras, backupEnabled).map((line, index) => h('li', { key: index }, line)),
              ),
              h(
                'div',
                { className: 'rws-btns', style: { marginTop: 10 } },
                h(Btn, { kind: 'danger', onClick: onConfirm, disabled: Boolean(syncing) }, syncing ? t('executing') : t('confirmSync')),
                h(Btn, { onClick: onCancelPreview, disabled: Boolean(syncing) }, t('closePreview')),
              ),
            )
          : null,
        syncResult
          ? h(
              'div',
              { className: 'rws-card' },
              h('div', { className: 'rws-label' }, t('syncDone')),
              h(
                'div',
                { className: 'rws-hint' },
                `applied ${syncResult.result?.applied ?? 0}${syncResult.result?.failed?.length ? ` · ${fill(t('syncFailedCount'), { count: syncResult.result.failed.length })}` : ''}`,
              ),
              syncResult.result?.failed?.length
                ? h(
                    'ul',
                    { className: 'rws-preview-list' },
                    syncResult.result.failed.slice(0, 10).map((item, index) => h('li', { key: index }, `${item.path}: ${item.error}`)),
                  )
                : null,
              syncResult.result?.backupDir
                ? h('div', { className: 'rws-hint', style: { marginTop: 6, wordBreak: 'break-all' } }, `${t('backupDir')}: ${syncResult.result.backupDir}`)
                : null,
            )
          : null,
        status?.lastAutoSync
          ? h(
              'div',
              { className: 'rws-card' },
              h('div', { className: 'rws-label' }, t('lastAutoSync')),
              h(
                'div',
                { className: 'rws-hint' },
                `push ${status.lastAutoSync.pushed || 0} · delete ${status.lastAutoSync.deleted || 0} · skip ${status.lastAutoSync.skipped || 0}${status.lastAutoSync.failed?.length ? ` · failed ${status.lastAutoSync.failed.length}` : ''}`,
              ),
            )
          : null,
        status?.activity?.length
          ? h(
              'div',
              { className: 'rws-card' },
              h('div', { className: 'rws-label' }, t('activity')),
              h(
                'ul',
                { className: 'rws-activity' },
                status.activity.slice(0, 8).map((item, index) => h('li', { key: index }, item.text)),
              ),
            )
          : null,
      )
    }

    /* ---------------------------------------------------------------- */
    /* main panel                                                       */
    /* ---------------------------------------------------------------- */

    function emptyWorkspaceForm() {
      return {
        serverId: '',
        remoteDir: '',
        excludes: '.git, node_modules, .dsh-remote-sync-backup',
        autoSync: false,
        autoSyncDeletes: false,
        backup: true,
        allowExec: true,
      }
    }

    function workspaceFormFromView(view) {
      const config = view?.config || {}
      return {
        serverId: config.serverId || view?.server?.id || '',
        remoteDir: config.remoteDir || '',
        excludes: Array.isArray(config.excludes) ? config.excludes.join(', ') : '.git, node_modules, .dsh-remote-sync-backup',
        autoSync: Boolean(config.autoSync),
        autoSyncDeletes: Boolean(config.autoSyncDeletes),
        backup: config.backup !== false,
        allowExec: config.allowExec !== false,
      }
    }

    function workspaceConfigFromForm(form) {
      return {
        serverId: form.serverId,
        remoteDir: form.remoteDir,
        excludes: String(form.excludes || '')
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
        autoSync: Boolean(form.autoSync),
        autoSyncDeletes: Boolean(form.autoSyncDeletes),
        backup: Boolean(form.backup),
        allowExec: Boolean(form.allowExec),
      }
    }

    function emptyServerEditor() {
      return {
        open: false,
        id: '',
        hasPassword: false,
        hasPassphrase: false,
        dirty: false,
        form: {
          name: '',
          host: '',
          port: 22,
          username: '',
          authType: 'password',
          keyPath: '',
          password: '',
          passphrase: '',
        },
      }
    }

    function serverEditorFor(server) {
      return {
        open: true,
        id: server?.id || '',
        hasPassword: Boolean(server?.hasPassword),
        hasPassphrase: Boolean(server?.hasPassphrase),
        dirty: false,
        form: {
          name: server?.name || '',
          host: server?.host || '',
          port: server?.port || 22,
          username: server?.username || '',
          authType: server?.authType || 'password',
          keyPath: server?.keyPath || '',
          password: '',
          passphrase: '',
        },
      }
    }

    function RemoteSyncPanel({ t, mode, initialWorkspaceId, initialSessionId, onClose }) {
      const initialPrefs = useMemo(() => readUiPrefs(), [])
      const [workspaces, setWorkspaces] = useState([])
      const [workspaceId, setWorkspaceId] = useState(initialWorkspaceId || initialPrefs.workspaceId || '')
      const [view, setView] = useState(null)
      const [form, setForm] = useState(emptyWorkspaceForm)
      const [dirty, setDirty] = useState(false)
      const [tab, setTab] = useState(['connection', 'servers', 'sync'].includes(initialPrefs.tab) ? initialPrefs.tab : 'connection')
      const [busy, setBusy] = useState('')
      const [banner, setBanner] = useState(null)
      const [testResult, setTestResult] = useState(null)
      const [status, setStatus] = useState(null)
      const [diff, setDiff] = useState(null)
      const [preview, setPreview] = useState(null)
      const [previewPaths, setPreviewPaths] = useState([])
      const [syncResult, setSyncResult] = useState(null)
      const [deleteExtras, setDeleteExtras] = useState(true)
      const [browseOpen, setBrowseOpen] = useState(false)
      const [serverEditor, setServerEditor] = useState(emptyServerEditor)
      const [serverTestResult, setServerTestResult] = useState(null)
      const [fileDiffOpen, setFileDiffOpen] = useState(false)
      const [fileDiffEntry, setFileDiffEntry] = useState(null)
      const [fileDiffData, setFileDiffData] = useState(null)
      const [fileDiffLoading, setFileDiffLoading] = useState(false)
      const [fileDiffError, setFileDiffError] = useState(null)
      const [fileDiffBusy, setFileDiffBusy] = useState('')
      const [excludingPath, setExcludingPath] = useState('')
      const [selectedPaths, setSelectedPaths] = useState([])
      const [filterText, setFilterText] = useState('')
      const [kindFilter, setKindFilter] = useState('all')
      const [saveState, setSaveState] = useState('idle')
      const [lastSavedAt, setLastSavedAt] = useState(null)
      const [batchBusy, setBatchBusy] = useState('')
      const mountedRef = useRef(true)
      const autoComparedRef = useRef(new Set())
      useEffect(() => () => { mountedRef.current = false }, [])

      const servers = useMemo(() => view?.servers || [], [view])
      const workspace = useMemo(() => workspaces.find((item) => item.id === workspaceId), [workspaces, workspaceId])
      const configured = Boolean(view?.configured)

      const showError = (error) => {
        const info = errInfo(error)
        setBanner({ kind: 'error', text: info.message, code: info.code, details: info.details })
      }

      const loadWorkspaces = useCallback(async () => {
        try {
          const value = await api('workspaces')
          if (!mountedRef.current) return
          const list = value?.workspaces || []
          setWorkspaces(list)
          setWorkspaceId((current) => {
            if (current && list.some((item) => item.id === current)) return current
            if (initialWorkspaceId && list.some((item) => item.id === initialWorkspaceId)) return initialWorkspaceId
            const firstConfigured = list.find((item) => item.configured)
            return firstConfigured?.id || list[0]?.id || ''
          })
        } catch (error) {
          if (mountedRef.current) showError(error)
        }
      }, [initialWorkspaceId])

      useEffect(() => {
        void loadWorkspaces()
      }, [loadWorkspaces])

      // Resolve a session-only opener (composer dock) to its workspace.
      useEffect(() => {
        if (initialWorkspaceId || !initialSessionId) return
        let cancelled = false
        void (async () => {
          try {
            const value = await api(`status?sessionId=${encodeURIComponent(initialSessionId)}`)
            if (!cancelled && value?.workspaceId) setWorkspaceId(value.workspaceId)
          } catch {
            /* the session may be too new; the workspace picker stays */
          }
        })()
        return () => {
          cancelled = true
        }
      }, [initialWorkspaceId, initialSessionId])

      const reloadView = useCallback(async (id) => {
        if (!id) return
        setBusy('load')
        try {
          const value = await api(`config?workspaceId=${encodeURIComponent(id)}`)
          if (!mountedRef.current) return
          setView(value)
          setForm(workspaceFormFromView(value))
          setDirty(false)
          setTestResult(null)
          setDiff(null)
          setPreview(null)
          setPreviewPaths([])
          setSyncResult(null)
          setBanner(null)
          setSelectedPaths([])
          setBatchBusy('')
          setSaveState('idle')
          setLastSavedAt(null)
          setServerEditor((current) => (current.open ? current : emptyServerEditor()))
          setFileDiffOpen(false)
          setFileDiffEntry(null)
          setFileDiffData(null)
          setFileDiffError(null)
          setFileDiffBusy('')
          if (!(value?.servers || []).length) setTab('servers')
          try {
            const st = await api(`status?workspaceId=${encodeURIComponent(id)}`)
            if (mountedRef.current) setStatus(st)
          } catch {
            /* status is advisory */
          }
        } catch (error) {
          if (mountedRef.current) showError(error)
        } finally {
          if (mountedRef.current) setBusy('')
        }
      }, [])

      useEffect(() => {
        if (workspaceId) void reloadView(workspaceId)
      }, [workspaceId, reloadView])

      useEffect(() => {
        if (workspaceId) writeUiPrefs({ workspaceId })
      }, [workspaceId])

      useEffect(() => {
        writeUiPrefs({ tab })
      }, [tab])

      useEffect(() => {
        const onChange = () => {
          if (workspaceId) {
            void api(`status?workspaceId=${encodeURIComponent(workspaceId)}`)
              .then((st) => mountedRef.current && setStatus(st))
              .catch(() => {})
          }
        }
        window.addEventListener('remote-workspace-sync:changed', onChange)
        return () => window.removeEventListener('remote-workspace-sync:changed', onChange)
      }, [workspaceId])

      const update = (key, value) => {
        setForm((current) => ({ ...current, [key]: value }))
        setDirty(true)
        setSaveState('dirty')
        setTestResult(null)
      }

      const applyServers = (list) => {
        setView((current) => (current ? { ...current, servers: list } : current))
      }

      const saveWorkspace = async (options = {}) => {
        const silent = options.silent === true
        if (!workspaceId) return
        if (!form.serverId) {
          if (!silent) {
            setBanner({ kind: 'error', text: t('chooseServerFirst') })
            setTab('servers')
          }
          return
        }
        if (!form.remoteDir) {
          if (!silent) setBanner({ kind: 'error', text: t('required') })
          return
        }
        if (silent) setSaveState('saving')
        else setBusy('save')
        try {
          const value = await api('config', {
            method: 'POST',
            body: { workspaceId, config: workspaceConfigFromForm(form) },
          })
          if (!mountedRef.current) return
          setView(value)
          setForm(workspaceFormFromView(value))
          setDirty(false)
          setSaveState('saved')
          setLastSavedAt(Date.now())
          if (!silent) setBanner({ kind: 'ok', text: t('workspaceSaved') })
          setStatus(await api(`status?workspaceId=${encodeURIComponent(workspaceId)}`).catch(() => null))
          if (!silent) await loadWorkspaces()
          notifyChanged()
        } catch (error) {
          if (mountedRef.current) {
            setSaveState('error')
            if (silent) setBanner({ kind: 'error', text: t('autoSaveError') })
            else showError(error)
          }
        } finally {
          if (mountedRef.current && !silent) setBusy('')
        }
      }

      // Persist workspace settings automatically shortly after any edit so a
      // restart never loses changes the user already made on screen.
      useEffect(() => {
        if (!dirty || !workspaceId || !form.serverId || !form.remoteDir || saveState === 'saving') return undefined
        const timer = setTimeout(() => {
          void saveWorkspace({ silent: true })
        }, 1200)
        return () => clearTimeout(timer)
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [dirty, workspaceId, form.serverId, form.remoteDir, form.excludes, form.autoSync, form.autoSyncDeletes, form.backup, form.allowExec])

      const testWorkspace = async (createRemoteDir = false) => {
        if (!form.serverId) {
          setBanner({ kind: 'error', text: t('chooseServerFirst') })
          return
        }
        setBusy('test')
        setTestResult(null)
        try {
          const value = await api('test', {
            method: 'POST',
            body: {
              workspaceId: workspaceId || undefined,
              serverId: form.serverId,
              remoteDir: form.remoteDir,
              createRemoteDir,
            },
          })
          if (!mountedRef.current) return
          setTestResult(value)
          setBanner({ kind: 'ok', text: t('testOk') })
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBusy('')
        }
      }

      const trustWorkspace = async () => {
        setBusy('trust')
        try {
          await api('trust-host', {
            method: 'POST',
            body: { workspaceId: workspaceId || undefined, serverId: form.serverId || undefined },
          })
          setBanner({ kind: 'ok', text: t('trustHost') })
          await testWorkspace()
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBusy('')
        }
      }

      const isDirEntry = (entry) =>
        Boolean(entry && (String(entry.kind).endsWith('-dir') || entry.localType === 'dir' || entry.remoteType === 'dir'))

      const removePathsFromDiff = (paths) => {
        const set = new Set(paths || [])
        if (set.size === 0) return
        setSelectedPaths((current) => current.filter((path) => !set.has(path)))
        setDiff((current) => {
          if (!current) return current
          const entries = current.entries.filter((entry) => !set.has(entry.path))
          if (entries.length === current.entries.length) return current
          return {
            ...current,
            entries,
            total: entries.length,
            stats: recountDiffStats(entries, current.stats),
            hasMismatch: entries.length > 0,
            truncated: Math.max(0, (current.truncated || 0) - (current.entries.length - entries.length)),
          }
        })
      }

      const removeExcludedFromDiff = (excludedPaths) => {
        const roots = (excludedPaths || []).map((value) => String(value).replace(/\/+$/, ''))
        if (roots.length === 0) return
        setSelectedPaths((current) => current.filter((path) => !roots.some((root) => path === root || path.startsWith(`${root}/`))))
        setDiff((current) => {
          if (!current) return current
          const entries = current.entries.filter(
            (entry) => !roots.some((root) => entry.path === root || String(entry.path).startsWith(`${root}/`)),
          )
          if (entries.length === current.entries.length) return current
          return {
            ...current,
            entries,
            total: entries.length,
            stats: recountDiffStats(entries, current.stats),
            hasMismatch: entries.length > 0,
            truncated: Math.max(0, (current.truncated || 0) - (current.entries.length - entries.length)),
          }
        })
      }

      const compare = async () => {
        if (!workspaceId) return
        setBusy('diff')
        setPreview(null)
        setPreviewPaths([])
        setSyncResult(null)
        try {
          const value = await api(`diff?workspaceId=${encodeURIComponent(workspaceId)}&refresh=1&limit=500`)
          if (!mountedRef.current) return
          setDiff(value)
          setSelectedPaths((current) => current.filter((path) => value.entries.some((entry) => entry.path === path)))
          setStatus(await api(`status?workspaceId=${encodeURIComponent(workspaceId)}`).catch(() => status))
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBusy('')
        }
      }

      // Opening the Compare & sync tab starts one comparison automatically so
      // the user immediately sees the current state (fast find-based scan).
      useEffect(() => {
        if (tab !== 'sync' || !configured || diff || busy) return
        const key = workspaceId
        if (!key || autoComparedRef.current.has(key)) return
        autoComparedRef.current.add(key)
        void compare()
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [tab, configured, diff, busy, workspaceId])

      const previewSync = async (direction, paths = []) => {
        if (!workspaceId) return
        setBusy('preview')
        setSyncResult(null)
        try {
          const body = { workspaceId, direction, dryRun: true, deleteExtras }
          if (paths.length > 0) body.paths = paths
          const value = await api('sync', { method: 'POST', body })
          if (mountedRef.current) {
            setPreview(value)
            setPreviewPaths(paths)
          }
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBusy('')
        }
      }

      const confirmSync = async () => {
        if (!workspaceId || !preview) return
        setBusy('sync')
        try {
          const body = { workspaceId, direction: preview.direction, dryRun: false, deleteExtras }
          if (previewPaths.length > 0) body.paths = previewPaths
          const value = await api('sync', { method: 'POST', body })
          if (!mountedRef.current) return
          const failed = new Set((value.result?.failed || []).map((item) => item.path))
          const appliedPaths = [
            ...new Set((value.plan?.actions || []).filter((action) => action.kind !== 'skip').map((action) => action.path)),
          ].filter((path) => !failed.has(path))
          setSyncResult(value)
          setPreview(null)
          setPreviewPaths([])
          removePathsFromDiff(appliedPaths)
          setBanner({ kind: 'ok', text: t('syncDone') })
          setStatus(await api(`status?workspaceId=${encodeURIComponent(workspaceId)}`).catch(() => null))
          notifyChanged()
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBusy('')
        }
      }

      const toggleSelected = (path) => {
        setSelectedPaths((current) => (current.includes(path) ? current.filter((item) => item !== path) : [...current, path]))
      }

      const selectVisible = (entries, select) => {
        setSelectedPaths((current) => {
          const set = new Set(current)
          for (const entry of entries) {
            if (select) set.add(entry.path)
            else set.delete(entry.path)
          }
          return [...set]
        })
      }

      const clearSelection = () => setSelectedPaths([])

      const batchPreview = (direction) => {
        if (selectedPaths.length > 0) void previewSync(direction, selectedPaths)
      }

      const batchResolve = async (direction) => {
        if (!workspaceId || selectedPaths.length === 0) return
        setBatchBusy(direction)
        try {
          const value = await api('resolve-files', {
            method: 'POST',
            body: { workspaceId, paths: selectedPaths, direction },
          })
          if (!mountedRef.current) return
          const resolved = (value.results || []).map((item) => item.path)
          removePathsFromDiff(resolved)
          setPreview(null)
          setPreviewPaths([])
          setBanner({
            kind: 'ok',
            text: fill(t('batchResolveResult'), { resolved: value.resolved || 0, failed: (value.failed || []).length }),
          })
          setStatus(await api(`status?workspaceId=${encodeURIComponent(workspaceId)}`).catch(() => null))
          notifyChanged()
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBatchBusy('')
        }
      }

      const batchExclude = async () => {
        if (!workspaceId || selectedPaths.length === 0) return
        const entries = (diff?.entries || []).filter((entry) => selectedPaths.includes(entry.path))
        const items = entries.map((entry) => ({ path: entry.path, kind: isDirEntry(entry) ? 'dir' : 'file' }))
        if (items.length === 0) return
        setBatchBusy('exclude')
        try {
          const value = await api('exclude', {
            method: 'POST',
            body: { workspaceId, paths: items },
          })
          if (!mountedRef.current) return
          const excludes = value?.excludes || []
          setForm((current) => ({ ...current, excludes: excludes.join(', ') }))
          setView((current) => (current ? { ...current, config: { ...current.config, excludes } } : current))
          removeExcludedFromDiff(value?.excluded || [])
          setSelectedPaths([])
          setPreview(null)
          setPreviewPaths([])
          setBanner({ kind: 'ok', text: fill(t('excludedSelectedDone'), { count: (value?.excluded || []).length }) })
          notifyChanged()
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBatchBusy('')
        }
      }

      const openFileDiff = async (entry) => {
        setFileDiffEntry(entry)
        setFileDiffOpen(true)
        setFileDiffData(null)
        setFileDiffError(null)
        setFileDiffLoading(true)
        try {
          const value = await api(`file-diff?workspaceId=${encodeURIComponent(workspaceId)}&path=${encodeURIComponent(entry.path)}`)
          if (mountedRef.current) setFileDiffData(value)
        } catch (error) {
          if (mountedRef.current) setFileDiffError(errInfo(error))
        } finally {
          if (mountedRef.current) setFileDiffLoading(false)
        }
      }

      const closeFileDiff = () => {
        setFileDiffOpen(false)
        setFileDiffEntry(null)
        setFileDiffData(null)
        setFileDiffError(null)
        setFileDiffBusy('')
      }

      const resolveFileEntry = async (direction) => {
        if (!workspaceId || !fileDiffEntry) return
        setFileDiffBusy(direction)
        try {
          const value = await api('resolve-file', {
            method: 'POST',
            body: { workspaceId, path: fileDiffEntry.path, direction },
          })
          if (!mountedRef.current) return
          const resolvedPath = fileDiffEntry.path
          closeFileDiff()
          removePathsFromDiff([resolvedPath])
          setBanner({ kind: 'ok', text: `${t('resolveDone')}${value?.action ? ` (${value.action})` : ''}` })
          setPreview(null)
          setPreviewPaths([])
          setStatus(await api(`status?workspaceId=${encodeURIComponent(workspaceId)}`).catch(() => null))
          notifyChanged()
        } catch (error) {
          if (mountedRef.current) setFileDiffError(errInfo(error))
        } finally {
          if (mountedRef.current) setFileDiffBusy('')
        }
      }

      const mergeFileEntry = async (content, applyTo) => {
        if (!workspaceId || !fileDiffEntry || typeof content !== 'string') return
        setFileDiffBusy('merge')
        try {
          const value = await api('merge-file', {
            method: 'POST',
            body: { workspaceId, path: fileDiffEntry.path, content, applyTo },
          })
          if (!mountedRef.current) return
          const mergedPath = fileDiffEntry.path
          closeFileDiff()
          if ((value?.applyTo || applyTo) === 'both') removePathsFromDiff([mergedPath])
          setBanner({ kind: 'ok', text: `${t('mergeApplied')}${value?.applyTo ? ` (${value.applyTo})` : ''}` })
          setPreview(null)
          setPreviewPaths([])
          setStatus(await api(`status?workspaceId=${encodeURIComponent(workspaceId)}`).catch(() => null))
          notifyChanged()
        } catch (error) {
          if (mountedRef.current) setFileDiffError(errInfo(error))
        } finally {
          if (mountedRef.current) setFileDiffBusy('')
        }
      }

      const excludeEntry = async (entry) => {
        if (!workspaceId || !entry) return
        setExcludingPath(entry.path)
        try {
          const value = await api('exclude', {
            method: 'POST',
            body: { workspaceId, paths: [{ path: entry.path, kind: isDirEntry(entry) ? 'dir' : 'file' }] },
          })
          if (!mountedRef.current) return
          const excludes = value?.excludes || []
          setForm((current) => ({ ...current, excludes: excludes.join(', ') }))
          setView((current) => (current ? { ...current, config: { ...current.config, excludes } } : current))
          if (fileDiffOpen && fileDiffEntry?.path === entry.path) closeFileDiff()
          removeExcludedFromDiff(value?.excluded || [entry.path])
          setBanner({ kind: 'ok', text: t('excludedItem') })
          setPreview(null)
          setPreviewPaths([])
          notifyChanged()
        } catch (error) {
          if (mountedRef.current) {
            if (fileDiffOpen) setFileDiffError(errInfo(error))
            else showError(error)
          }
        } finally {
          if (mountedRef.current) setExcludingPath('')
        }
      }

      const newServer = () => {
        setServerEditor({ ...emptyServerEditor(), open: true })
        setServerTestResult(null)
        setBanner(null)
      }

      const editServer = (server) => {
        setServerEditor(serverEditorFor(server))
        setServerTestResult(null)
        setBanner(null)
      }

      const changeServerField = (key, value) => {
        setServerEditor((current) => ({
          ...current,
          dirty: true,
          form: { ...current.form, [key]: value },
        }))
        setServerTestResult(null)
      }

      const cancelServerEditor = () => {
        setServerEditor(emptyServerEditor())
        setServerTestResult(null)
      }

      const saveServer = async () => {
        const editorForm = serverEditor.form
        if (!editorForm.host || !editorForm.username) {
          setBanner({ kind: 'error', text: t('serverRequired') })
          return
        }
        setBusy('saveServer')
        try {
          const body = {
            id: serverEditor.id || undefined,
            name: editorForm.name,
            host: editorForm.host,
            port: Number(editorForm.port) || 22,
            username: editorForm.username,
            authType: editorForm.authType,
            keyPath: editorForm.keyPath,
          }
          if (editorForm.password) body.password = editorForm.password
          if (editorForm.passphrase) body.passphrase = editorForm.passphrase
          const value = await api('servers', { method: 'POST', body })
          if (!mountedRef.current) return
          applyServers(value.servers || [])
          setServerEditor(emptyServerEditor())
          setServerTestResult(null)
          setForm((current) => ({ ...current, serverId: value.server.id }))
          setDirty(true)
          setTab('connection')
          setBanner({ kind: 'ok', text: value.duplicate ? t('serverDuplicate') : t('serverSaved') })
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBusy('')
        }
      }

      const deleteServer = async (server) => {
        setBusy('deleteServer')
        try {
          const value = await api('servers/delete', { method: 'POST', body: { serverId: server.id } })
          if (!mountedRef.current) return
          applyServers(value.servers || [])
          if (form.serverId === server.id) {
            setForm((current) => ({ ...current, serverId: '' }))
            setDirty(true)
          }
          setBanner({ kind: 'ok', text: t('serverDeleted') })
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBusy('')
        }
      }

      const testServerDraft = async () => {
        const editorForm = serverEditor.form
        if (!editorForm.host || !editorForm.username) {
          setBanner({ kind: 'error', text: t('serverRequired') })
          return
        }
        setBusy('testServer')
        setServerTestResult(null)
        try {
          const body = {
            serverId: serverEditor.id || undefined,
            serverDraft: {
              host: editorForm.host,
              port: Number(editorForm.port) || 22,
              username: editorForm.username,
              authType: editorForm.authType,
              keyPath: editorForm.keyPath,
            },
          }
          if (editorForm.password) body.password = editorForm.password
          if (editorForm.passphrase) body.passphrase = editorForm.passphrase
          const value = await api('test', { method: 'POST', body })
          if (!mountedRef.current) return
          setServerTestResult(value)
          setBanner({ kind: 'ok', text: t('testOk') })
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBusy('')
        }
      }

      const trustServer = async () => {
        setBusy('trust')
        try {
          await api('trust-host', {
            method: 'POST',
            body: {
              serverId: serverEditor.id || undefined,
              host: serverEditor.form.host,
              port: Number(serverEditor.form.port) || 22,
            },
          })
          setBanner({ kind: 'ok', text: t('trustHost') })
          await testServerDraft()
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBusy('')
        }
      }

      const openBrowse = () => setBrowseOpen(true)

      const header = h(
        'div',
        { className: 'rws-head' },
        h(
          'div',
          null,
          h('div', { className: 'rws-title' }, t('title')),
          h('div', { className: 'rws-subtitle' }, t('subtitle')),
        ),
        h(
          'div',
          { className: 'rws-head-actions' },
          h(
            Btn,
            {
              small: true,
              onClick: () => {
                void loadWorkspaces()
                if (workspaceId) void reloadView(workspaceId)
              },
            },
            t('refreshConfig'),
          ),
          mode === 'modal' && onClose ? h('button', { type: 'button', className: 'rws-x', onClick: onClose, 'aria-label': t('close') }, '×') : null,
        ),
      )

      const workspaceRow = h(
        'div',
        { className: 'rws-workspace-row' },
        h('span', { className: 'rws-label' }, t('workspace')),
        workspaces.length === 0
          ? h('span', { className: 'rws-hint' }, t('noWorkspaces'))
          : h(
              'select',
              {
                className: 'rws-input',
                value: workspaceId,
                onChange: (event) => {
                  setWorkspaceId(event.target.value)
                  setTab('connection')
                  setServerEditor(emptyServerEditor())
                  setServerTestResult(null)
                },
                'aria-label': t('selectWorkspace'),
              },
              workspaces.map((item) =>
                h(
                  'option',
                  { key: item.id, value: item.id },
                  `${item.title || item.path}${item.configured ? ` · ${t('configured')}` : ''}${item.autoSync ? ' · ⚡' : ''}`,
                ),
              ),
            ),
        h('span', { className: 'rws-path', title: workspace?.path || view?.workspacePath || '' }, workspace?.path || view?.workspacePath || ''),
        h('span', { className: 'rws-hint', style: { flex: '0 0 auto' } }, configured ? t('configured') : t('notConfigured')),
      )

      const tabButton = (key, label) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            'aria-selected': tab === key,
            className: `rws-tab${tab === key ? ' rws-tab-active' : ''}`,
            onClick: () => setTab(key),
          },
          label,
        )

      const tabs = h(
        'div',
        { className: 'rws-tabs', role: 'tablist' },
        tabButton('connection', t('tabConnection')),
        tabButton('servers', servers.length ? `${t('tabServers')} (${servers.length})` : t('tabServers')),
        tabButton('sync', t('tabSync')),
      )

      const activeTrust = tab === 'servers' ? trustServer : trustWorkspace
      const trustBusy = busy === 'trust'
      const activeBanner = banner

      const body = h(
        'div',
        { className: 'rws-page', style: mode === 'settings' ? { height: '100%' } : undefined },
        header,
        workspaceRow,
        busy === 'load' ? h('div', { className: 'rws-empty' }, t('loading')) : null,
        busy !== 'load'
          ? [
              tabs,
              h(Banner, { info: activeBanner, t, onTrust: activeTrust, trustBusy }),
              h(
                'div',
                { className: 'rws-section' },
                tab === 'connection'
                  ? h(WorkspaceView, {
                      t,
                      form,
                      update,
                      view,
                      servers,
                      busy,
                      testing: busy === 'test',
                      testResult,
                      onTest: () => void testWorkspace(false),
                      onCreateDir: () => void testWorkspace(true),
                      onSave: () => void saveWorkspace(),
                      onBrowse: openBrowse,
                      dirty,
                      onManageServers: () => setTab('servers'),
                      onTrust: trustWorkspace,
                      trustBusy,
                      saveState,
                      lastSavedAt,
                      storage: view?.storage,
                    })
                  : tab === 'servers'
                    ? h(ServersView, {
                        t,
                        servers,
                        editor: serverEditor,
                        busy,
                        testResult: serverTestResult,
                        onNew: newServer,
                        onEdit: editServer,
                        onDelete: (server) => void deleteServer(server),
                        onChange: changeServerField,
                        onSave: () => void saveServer(),
                        onTest: () => void testServerDraft(),
                        onCancel: cancelServerEditor,
                        onTrust: trustServer,
                        trustBusy,
                      })
                    : h(SyncView, {
                        t,
                        configured,
                        onGoConfigure: () => setTab('connection'),
                        status,
                        diff,
                        comparing: busy === 'diff',
                        onCompare: () => void compare(),
                        onPreview: (direction) => void previewSync(direction),
                        preview,
                        syncing: busy === 'sync',
                        onConfirm: () => void confirmSync(),
                        onCancelPreview: () => setPreview(null),
                        syncResult,
                        deleteExtras,
                        setDeleteExtras: (value) => {
                          setDeleteExtras(value)
                          setPreview(null)
                        },
                        backupEnabled: form.backup,
                        dirty,
                        onOpenFileDiff: (entry) => void openFileDiff(entry),
                        onExclude: (entry) => void excludeEntry(entry),
                        excludingPath,
                        selectedPaths,
                        onToggleSelected: toggleSelected,
                        onSelectVisible: selectVisible,
                        onClearSelection: clearSelection,
                        filterText,
                        onFilterText: setFilterText,
                        kindFilter,
                        onKindFilter: setKindFilter,
                        onBatchPreview: batchPreview,
                        onBatchResolve: (direction) => void batchResolve(direction),
                        onBatchExclude: () => void batchExclude(),
                        batchBusy,
                      }),
              ),
            ]
          : null,
        browseOpen
          ? h(BrowseModal, {
              t,
              workspaceId: workspaceId || undefined,
              serverId: form.serverId || undefined,
              initialPath: form.remoteDir || undefined,
              onSelect: (selectedPath) => {
                setBrowseOpen(false)
                update('remoteDir', selectedPath)
              },
              onClose: () => setBrowseOpen(false),
            })
          : null,
        fileDiffOpen
          ? h(FileDiffModal, {
              t,
              state: { entry: fileDiffEntry },
              data: fileDiffData,
              loading: fileDiffLoading,
              error: fileDiffError,
              busy: fileDiffBusy,
              onResolve: (direction) => void resolveFileEntry(direction),
              onExclude: (entry) => void excludeEntry(entry),
              onApplyMerge: (content, applyTo) => void mergeFileEntry(content, applyTo),
              onClose: closeFileDiff,
            })
          : null,
      )

      if (mode === 'settings') return body
      return body
    }

    /* ---------------------------------------------------------------- */
    /* slot entries                                                     */
    /* ---------------------------------------------------------------- */

    function SettingsSection(props) {
      const t = props.t || makeT({ getSnapshot: () => ({ active: 'zh' }) })
      return h(RemoteSyncPanel, { t, mode: 'settings' })
    }

    function FooterButton(props) {
      const t = props.t
      const wide = props.wide !== false
      return h(
        'button',
        {
          type: 'button',
          className: `rws-footer${wide ? '' : ' rws-footer-rail'}`,
          title: t('footerTitle'),
          'aria-label': t('footerLabel'),
          onClick: () => store.open({ workspaceId: undefined, sessionId: undefined }),
        },
        h('span', { className: 'rws-footer-icon' }, h(Icon, { size: 18 })),
        wide ? h('span', null, t('footerLabel')) : null,
      )
    }

    function DockPill(props) {
      const t = props.t
      const sessionId = props.sessionId
      const [state, setState] = useState({ loading: true, status: null, error: null })
      useEffect(() => {
        if (!sessionId) return undefined
        let disposed = false
        let controller = null
        const load = async () => {
          controller?.abort()
          controller = new AbortController()
          try {
            const value = await api(`status?sessionId=${encodeURIComponent(sessionId)}`, { signal: controller.signal })
            if (!disposed) setState({ loading: false, status: value, error: null })
          } catch (error) {
            if (disposed || error?.name === 'AbortError') return
            setState((current) => ({ loading: false, status: current.status, error }))
          }
        }
        void load()
        const timer = window.setInterval(() => void load(), 15000)
        const onChanged = () => void load()
        window.addEventListener('remote-workspace-sync:changed', onChanged)
        return () => {
          disposed = true
          controller?.abort()
          window.clearInterval(timer)
          window.removeEventListener('remote-workspace-sync:changed', onChanged)
        }
      }, [sessionId])

      const status = state.status
      let text = t('dockError')
      let dotClass = 'rws-dock-dot'
      if (!status) {
        text = t('dockUnconfigured')
      } else if (!status.configured) {
        text = t('dockUnconfigured')
      } else if (status.lastDiff?.mismatch) {
        text = fill(t('dockMismatch'), { count: status.lastDiff.total })
      } else if (status.autoSync) {
        text = t('dockInSync')
        dotClass = 'rws-dock-dot rws-dock-dot-ok'
      } else {
        text = t('dockConfigured')
        dotClass = 'rws-dock-dot rws-dock-dot-ok'
      }
      return h(
        'button',
        {
          type: 'button',
          className: 'rws-dock',
          title: t('footerTitle'),
          onClick: () => store.open({ workspaceId: status?.workspaceId, sessionId }),
        },
        h('span', { className: dotClass, 'aria-hidden': true }),
        h('span', null, text),
      )
    }

    function PanelOverlay(props) {
      const t = props.t
      const state = useStore()
      const panelRef = useRef(null)
      const [portalReady, setPortalReady] = useState(false)
      useEffect(() => setPortalReady(true), [])
      useEffect(() => {
        if (!state.open) return undefined
        const onKey = (event) => {
          if (event.key !== 'Escape') return
          if (document.querySelector('[data-rws-browse="true"]')) return
          if (document.querySelector('[data-rws-filediff="true"]')) return
          event.preventDefault()
          store.close()
        }
        document.addEventListener('keydown', onKey)
        const timer = window.setTimeout(() => panelRef.current?.focus(), 0)
        return () => {
          document.removeEventListener('keydown', onKey)
          window.clearTimeout(timer)
        }
      }, [state.open])
      if (!state.open || !portalReady) return null
      const close = () => store.close()
      const dialog = h(
        'div',
        {
          className: 'rws-overlay',
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) close()
          },
        },
        h(
          'div',
          {
            className: 'rws-modal',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': t('panelTitle'),
            tabIndex: -1,
            ref: panelRef,
          },
          h(RemoteSyncPanel, {
            t,
            mode: 'modal',
            initialWorkspaceId: state.workspaceId,
            initialSessionId: state.sessionId,
            onClose: close,
          }),
        ),
      )
      return ReactDOM.createPortal(dialog, document.body)
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const t = makeT(ctx.locale)
        ctx.effect(
          () =>
            ctx.locale.register(NS, {
              zh: DICT.zh,
              en: DICT.en,
            }),
          'remote-sync: dictionaries',
        )
        ctx.effect(() => ensureStyle(), 'remote-sync: style')
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id: 'remote-sync',
              order: 30,
              label: () => t('nav'),
              locale: NS,
            },
            SettingsSection,
          ),
        )
        ctx.slots.inject('sidebar.footer.action', () =>
          ctx.slots.register(
            {
              name: 'sidebar.footer.action',
              id: 'remote-sync.footer',
              order: 10,
              label: () => t('footerLabel'),
              locale: NS,
            },
            FooterButton,
          ),
        )
        ctx.slots.inject('conversation.composer.dock', () =>
          ctx.slots.register(
            {
              name: 'conversation.composer.dock',
              id: 'remote-sync.status',
              order: 10,
              locale: NS,
            },
            DockPill,
          ),
        )
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            {
              name: 'shell.overlay',
              id: 'remote-sync.panel',
              order: 100,
              locale: NS,
            },
            PanelOverlay,
          ),
        )
      },
    }
  },
})

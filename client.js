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
        autoSync: '保存时自动上传（本地 → 远程）',
        autoSyncHint: '外观与 VS Code SFTP 的 uploadOnSave 一致：保存/修改本地文件后自动上传到远程。默认关闭，保存后生效。',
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
        syncUsesSaved: '对比与同步使用已保存的配置；请先在“工作区设置”中保存修改。',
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
        dockLoading: '远程同步：读取状态…',
        dockSyncing: '远程同步：同步中 {elapsed}',
        dockComparing: '远程同步：对比中 {elapsed}',
        dockAutoSyncFailed: '远程同步：自动同步失败 {count}',
        dockAutoSyncStopped: '远程同步：自动同步未运行',
        dockStartupFailed: '远程同步：启动检测失败',
        dockAutoSyncOn: '远程同步：自动同步已开启',
        dockLastSyncFailed: '远程同步：上次同步失败',
        dockRetryHint: '点击查看详情',
        phaseWaitingLock: '等待自动同步结束',
        phaseConnect: '连接服务器',
        phaseCompare: '扫描与对比',
        phaseApply: '写入文件',
        phaseCleanup: '收尾清理',
        activeOperation: '正在执行',
        activeOperationHint: 'Host 正在执行该操作；取消会立即中止在途传输，未完成的变更保留。',
        elapsed: '已用 {elapsed}',
        processedOf: '{processed} / {total}',
        cancelOperation: '取消操作',
        cancelling: '取消中…',
        operationCancelled: '操作已取消',
        operationCancelledAutoSync: '已取消本次自动同步批次：剩余变更保留在队列中，等下次文件变化再继续。',
        operationCancelFailed: '取消失败：{message}',
        noActiveOperation: '当前没有可取消的操作（可能刚刚结束）',
        syncTrouble: '上次请求失败或超时：{message}',
        syncTroubleHint: 'Host 可能仍在执行，请先重新对比确认结果，再决定是否重试。',
        recompare: '重新对比',
        staleConfirmDisabled: '请先重新对比后再确认同步',
        partialResult: '已写入 {applied} 项，{failed} 项未完成',
        abortedResult: '同步已中止：已写入 {applied} 项，{failed} 项未完成',
        previewStale: '同步预览已失效：删除多余文件/备份设置已改动，请重新预览后再确认执行。',
        previewDescription: '同步计划说明',
        previewActions: '将执行的动作（{count} 项）',
        previewActionsMore: '还有 {count} 项未列出',
        previewActionsToggle: '展开动作清单',
        previewActionsCollapse: '收起动作清单',
        actionCreate: '新增',
        actionOverwrite: '覆盖',
        actionDelete: '删除',
        actionMkdir: '新建目录',
        actionRmdir: '移除目录',
        actionSkip: '跳过',
        targetLocal: '本地',
        targetRemote: '远程',
        backupMark: '备份',
        dangerMark: '危险',
        deleteExtrasPushHint: '推送时：删除远程端多出（本地不存在）的文件。',
        deleteExtrasPullHint: '拉取时：删除本地多出（远程不存在）的文件。',
        deleteExtrasConfirmTitle: '开启“删除多余文件”？',
        deleteExtrasConfirmBody: '开启后，推送会删除远程多出的文件，拉取会删除本地多出的文件；未开启备份时不可恢复，可随时关闭。',
        kindDirs: '目录差异',
        totalEntries: '共 {count} 条',
        typeMismatchWhy: '类型冲突：同一路径在本地与远程一边是文件、一边是目录，无法逐文件处理。',
        typeMismatchAction: '只能整文件处理或排除该路径',
        filteredHidden: '另有 {count} 条被当前筛选隐藏',
        notLoadedHint: '另有 {count} 条未加载',
        selectFilteredHint: '全选只作用于当前筛选结果',
        planCardsTitle: '两种方向的同步计划',
        planPushTitle: '推送（本地 → 远程）',
        planPullTitle: '拉取（远程 → 本地）',
        warningsTitle: '对比警告（{count}）',
        warningsToggle: '查看警告',
        batchAcceptConfirmTitle: '接受选中项？',
        batchAcceptConfirmLocal: '将用本地版本覆盖或删除远程端对应文件（{count} 项）。',
        batchAcceptConfirmRemote: '将用远程版本覆盖或删除本地端对应文件（{count} 项）。',
        batchAcceptHidden: '其中 {count} 项被当前筛选隐藏，仍会被处理。',
        batchAcceptBackupOn: '已开启同步前备份，覆盖/删除前会备份。',
        batchAcceptBackupOff: '未开启备份：覆盖/删除不可恢复。',
        batchAcceptProgress: '批量处理中… {done}/{total}',
        batchAcceptSkipped: 'Host 跳过了 {count} 项（超出单批上限或类型冲突）',
        batchFailures: '{count} 项失败',
        showDetails: '展开详情',
        hideDetails: '收起详情',
        excludeEditorHint: '不含“/”的规则按路径任意一段匹配（如 data 会排除整个 data 目录）；含“/”的规则按相对路径匹配。',
        excludeAddPlaceholder: '输入规则后回车添加，例如 data 或 logs/*.log',
        excludeAdd: '添加',
        excludeRemove: '移除规则 {name}',
        excludeRedundant: '{count} 条规则已被父目录规则覆盖',
        excludeCleanRedundant: '清理冗余规则',
        excludeLimitWarn: '排除规则已接近上限（{count}/200），继续添加可能被截断。',
        excludeLimitReached: '排除规则已达上限（200 条），请先删除部分规则。',
        excludesTruncated: '排除规则超过 200 条，Host 已截断；请在“工作区设置”中清理冗余规则后重新保存。',
        excludeSourceManual: '手动',
        excludeSourceRow: '行排除',
        excludeSourceGitignore: 'gitignore',
        excludeDraftRedundant: '该规则已被「{name}」覆盖，可不必添加',
        excludeNormalized: '反斜杠会自动转换为“/”，行尾“/”会被去掉；不支持“!”取反或注释语法。',
        excludeKindDir: '目录',
        excludeKindGlob: '通配',
        excludeKindSegment: '名称',
        importGitignore: '导入 .gitignore',
        gitignoreTitle: '导入 .gitignore 规则',
        gitignoreMissing: '工作区根目录没有 .gitignore 文件',
        gitignorePatterns: '将导入 {count} 条规则',
        gitignoreSkipped: '{count} 行不被支持（取反/注释/空行）',
        gitignoreMerged: '已导入 {count} 条规则',
        gitignoreNoneToAdd: '没有新的规则可导入',
        manualDeleteExtras: '手动同步默认删除多余文件',
        manualDeleteExtrasHint: '作为手动同步与 AI 同步的默认值；同步预览里仍可临时覆盖。默认关闭。',
        startupCheck: '会话启动时检测差异',
        startupCheckHint: '开启后新会话启动时对比一次本地与远程并给出提示；关闭可避免打扰。',
        backupKeep: '备份保留数量',
        backupKeepHint: '每个工作区保留最近 N 个备份批次（0 = 不自动清理，最大 500）。',
        maxEntries: '扫描条目上限',
        maxEntriesHint: '单次对比最多扫描的条目数（100–200000）。过大可能变慢，过小可能漏项。',
        advancedTitle: '高级与危险选项',
        allowExecRisk: '风险：开启后 AI 可以在远程服务器执行任意 shell 命令（以登录用户身份），没有沙箱。仅在需要时开启。',
        autoSaveDisabledHint: '需先选择服务器并填写远程目录，修改才会自动保存。',
        autoSavePending: '修改后约 1 秒自动保存',
        saveFailed: '保存失败：{message}',
        globalSaved: '配置已保存 {time}',
        globalSaving: '配置保存中…',
        globalDirty: '有未保存的修改',
        globalSaveError: '保存失败',
        stepServers: '服务器',
        stepRemoteDir: '远程目录',
        stepSync: '对比同步',
        stepNoServer: '先添加并选择服务器',
        stepNoRemoteDir: '选择远程目录并保存',
        stepReady: '可以对比与同步',
        unsavedTitle: '有未保存的修改',
        unsavedBody: '当前修改尚未保存，关闭后可能丢失。要先保存吗？',
        saveAndClose: '保存并关闭',
        discardChanges: '放弃修改',
        keepEditing: '继续编辑',
        refreshConfirmTitle: '重新读取配置？',
        refreshConfirmBody: '重新读取会用磁盘上的配置覆盖当前未保存的修改。',
        refreshConfirm: '重新读取',
        serverDeleteConfirmTitle: '删除服务器配置？',
        serverDeleteConfirmBody: '将删除服务器“{name}”。若仍有工作区引用它，Host 会拒绝删除。',
        deleteConfirm: '删除',
        testChecklist: '连接检查',
        checkSsh: 'SSH / SFTP',
        checkDir: '远程目录存在',
        checkWritable: '目录可写',
        checkUnknown: '未知（未测试）',
        checkPass: '通过',
        checkFail: '未通过',
        retryTest: '重新测试',
        testOkDirMissing: '连接成功，但远程目录不存在：可以立即创建，或重新选择目录。',
        testOkNotWritable: '连接成功，但目录不可写：请检查目录权限或更换目录。',
        testOkAll: '连接成功，目录存在且可写。',
        newFolder: '新建文件夹',
        newFolderPlaceholder: '文件夹名称',
        createFolder: '创建',
        folderCreated: '已创建并进入文件夹',
        folderNameInvalid: '请输入合法的文件夹名称（不能包含 / 或以 .. 开头）',
        lastSyncTitle: '最近一次手动同步',
        lastSyncOk: '成功',
        lastSyncFailed: '有失败项',
        lastSyncAborted: '已中止',
        lastAutoSyncErrors: '失败明细',
        lastAutoSyncAt: '时间 {time}',
        lastAutoSyncPending: '待处理 {count}',
        lastAutoSyncUploaded: '已上传文件',
        lastAutoSyncDeleted: '已删除远程文件',
        activityAt: '{time}',
        watcherStopped: '自动同步已开启，但监听未在运行',
        watcherStoppedHint: '本地变更不会被自动推送。请重新保存配置或重启 Host 后再试。',
        connectionOnDemand: '按需连接（上次使用 {time}）',
        connectionNeverUsed: '按需连接（尚未使用）',
        startupCheckTitle: '启动检测',
        startupCheckOk: '通过（{compared} 条）',
        startupCheckFailed: '失败',
        startupCheckCancelled: '已取消',
        startupCheckAt: '时间 {time} · 耗时 {duration}',
        startupCheckNever: '尚未检测',
        wholeFileGroup: '① 整文件采用',
        hunkGroup: '② 逐块合并',
        miscGroup: '③ 其他',
        wholeFileConfirmTitle: '整文件采用？',
        wholeFileConfirmPush: '将用本地版本覆盖远程文件：{path}（1 个文件）。',
        wholeFileConfirmPull: '将用远程版本覆盖本地文件：{path}（1 个文件）。',
        wholeFileConfirmDelete: '源端文件不存在：该操作会删除目标端文件 {path}，不可恢复（未开启备份时）。',
        mergeConfirmTitle: '应用合并结果？',
        mergeConfirmBoth: '将同时写入本地与远程：{path}（覆盖 2 个文件）。',
        mergeConfirmOne: '将写入{side}端：{path}（覆盖 1 个文件）。',
        mergeBackupOn: '写入前会备份目标文件。',
        mergeBackupOff: '未开启备份：写入不可恢复。',
        applyToBoth: '本地+远程',
        applyToLocal: '本地',
        applyToRemote: '远程',
        actionOverwriteRemote: '覆盖远程',
        actionOverwriteLocal: '覆盖本地',
        actionCreateRemote: '新建远程',
        actionCreateLocal: '新建本地',
        actionDeleteRemote: '删除远程',
        actionDeleteLocal: '删除本地',
        actionMergeBoth: '写入本地+远程',
        actionMergeLocal: '写入本地',
        actionMergeRemote: '写入远程',
        hunkHeader: '@@ 本地 {local} / 远程 {remote}',
        jumpToUnresolved: '定位未决块',
        unresolvedLocateHint: '点击可滚动到第一个未决块',
        binaryFallback: '二进制文件无法逐行合并，可用“整文件采用”或用“排除”跳过。',
        tooLargeFallback: '文件超过 {size}，未生成文本差异；可用“整文件采用”或“排除”。',
        dirFallback: '目录/类型冲突无法逐块合并；可用完整同步或“排除”。',
        fileDiffBackupOn: '备份已开启：写入前会备份目标文件。',
        fileDiffBackupOff: '备份未开启：写入不可恢复。',
        lastDiffAt: '对比于 {time}',
        diffAt: '对比时间 {time}',
        fetchFailed: '无法连接 Host：{message}',
        unauthorized: 'Host 拒绝了请求（未授权）',
        requestFailed: '请求失败：{message}',
        confirmAction: '确认',
        closeDialog: '关闭对话框',
        selectAllFiltered: '全选当前筛选结果',
        unselectAllFiltered: '取消全选筛选结果',
        selectGitChanges: '选中 Git 改动',
        selectGitHint: '只选中有 Git 改动的文件（对应 VS Code SFTP 的 Upload Changed Files）',
        gitSelected: '已选中 {selected} 个 Git 改动文件（Git 共 {changed} 项；只选中对比结果中存在的本地改动）',
        gitNoDiffSelection: 'Git 有 {count} 处改动，但对比结果中没有对应的本地差异（可能已同步或已排除）',
        gitNotRepo: '当前工作区不是 Git 仓库',
        gitUnavailable: '无法读取 Git 状态：{message}',
        diffLimitNote: '最多加载 2000 条差异',
        batchAcceptHint: '“接受”会立即逐文件写入，建议先确认；推送/拉取选中则先预览。',
        noActionPreview: '该方向没有需要执行的动作。',
        dockActiveUnknown: '远程同步：执行中…',
        autoSyncBadge: '自动同步',
        filterScope: '在全部 {total} 条中筛选',
        autoSyncHealthOff: '自动同步：关闭',
        autoSyncHealthActive: '自动同步：监听中',
        autoSyncHealthDegraded: '自动同步：有失败',
        autoSyncHealthStopped: '自动同步：监听已停止',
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
        autoSync: 'Upload on save (local → remote)',
        autoSyncHint: 'Like VS Code SFTP uploadOnSave: saving or changing a local file uploads it automatically. Off by default; applies after saving.',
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
        syncUsesSaved: 'Compare and sync use the saved configuration; save your Workspace changes first.',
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
        dockLoading: 'Remote sync: reading status…',
        dockSyncing: 'Remote sync: syncing {elapsed}',
        dockComparing: 'Remote sync: comparing {elapsed}',
        dockAutoSyncFailed: 'Remote sync: auto-sync failed ({count})',
        dockAutoSyncStopped: 'Remote sync: auto-sync not running',
        dockStartupFailed: 'Remote sync: startup check failed',
        dockAutoSyncOn: 'Remote sync: auto-sync on',
        dockLastSyncFailed: 'Remote sync: last sync failed',
        dockRetryHint: 'Click for details',
        phaseWaitingLock: 'Waiting for auto-sync',
        phaseConnect: 'Connecting',
        phaseCompare: 'Scanning & comparing',
        phaseApply: 'Writing files',
        phaseCleanup: 'Cleaning up',
        activeOperation: 'Running',
        activeOperationHint: 'The Host is running this operation; cancel stops in-flight transfers immediately and keeps unfinished changes queued.',
        elapsed: 'elapsed {elapsed}',
        processedOf: '{processed} / {total}',
        cancelOperation: 'Cancel operation',
        cancelling: 'Cancelling…',
        operationCancelled: 'Operation cancelled',
        operationCancelledAutoSync: 'Auto-sync batch cancelled: remaining changes stay queued and resume on the next file change.',
        operationCancelFailed: 'Cancel failed: {message}',
        noActiveOperation: 'Nothing to cancel right now (it may have just finished)',
        syncTrouble: 'Last request failed or timed out: {message}',
        syncTroubleHint: 'The Host may still be running. Re-compare first to confirm the result, then decide whether to retry.',
        recompare: 'Re-compare',
        staleConfirmDisabled: 'Re-compare before confirming another sync',
        partialResult: 'Wrote {applied} item(s), {failed} unfinished',
        abortedResult: 'Sync aborted: wrote {applied} item(s), {failed} unfinished',
        previewStale: 'This preview is stale: the delete-extras/backup setting changed, so preview again before confirming.',
        previewDescription: 'Sync plan',
        previewActions: 'Actions to run ({count})',
        previewActionsMore: '{count} more not listed',
        previewActionsToggle: 'Show action list',
        previewActionsCollapse: 'Hide action list',
        actionCreate: 'create',
        actionOverwrite: 'overwrite',
        actionDelete: 'delete',
        actionMkdir: 'mkdir',
        actionRmdir: 'rmdir',
        actionSkip: 'skip',
        targetLocal: 'local',
        targetRemote: 'remote',
        backupMark: 'backup',
        dangerMark: 'danger',
        deleteExtrasPushHint: 'Push: delete remote files that do not exist locally.',
        deleteExtrasPullHint: 'Pull: delete local files that do not exist remotely.',
        deleteExtrasConfirmTitle: 'Enable "delete extra files"?',
        deleteExtrasConfirmBody: 'When on, pushing deletes extra remote files and pulling deletes extra local files; this cannot be undone without backup. You can turn it off anytime.',
        kindDirs: 'Directory diffs',
        totalEntries: '{count} total',
        typeMismatchWhy: 'Type conflict: the same path is a file on one side and a directory on the other, so per-file actions are not possible.',
        typeMismatchAction: 'Use a full sync or exclude this path',
        filteredHidden: '{count} more hidden by the current filter',
        notLoadedHint: '{count} more not loaded',
        selectFilteredHint: 'Select-all applies to the filtered results only',
        planCardsTitle: 'Sync plans for both directions',
        planPushTitle: 'Push (local → remote)',
        planPullTitle: 'Pull (remote → local)',
        warningsTitle: 'Comparison warnings ({count})',
        warningsToggle: 'Show warnings',
        batchAcceptConfirmTitle: 'Accept selected items?',
        batchAcceptConfirmLocal: 'Overwrite or delete the matching remote files with the local version ({count} item(s)).',
        batchAcceptConfirmRemote: 'Overwrite or delete the matching local files with the remote version ({count} item(s)).',
        batchAcceptHidden: '{count} of them are hidden by the current filter and will still be processed.',
        batchAcceptBackupOn: 'Backup is on; target files are backed up before overwrite/delete.',
        batchAcceptBackupOff: 'Backup is off: overwrites and deletions cannot be undone.',
        batchAcceptProgress: 'Batch working… {done}/{total}',
        batchAcceptSkipped: 'The Host skipped {count} item(s) (batch limit or type conflicts)',
        batchFailures: '{count} failed',
        showDetails: 'Show details',
        hideDetails: 'Hide details',
        excludeEditorHint: 'A rule without "/" matches any path segment (so "data" excludes the whole data directory); a rule with "/" matches a relative path.',
        excludeAddPlaceholder: 'Type a rule and press Enter, e.g. data or logs/*.log',
        excludeAdd: 'Add',
        excludeRemove: 'Remove rule {name}',
        excludeRedundant: '{count} rule(s) already covered by a parent directory rule',
        excludeCleanRedundant: 'Remove redundant rules',
        excludeLimitWarn: 'Exclude rules are near the limit ({count}/200); further additions may be truncated.',
        excludeLimitReached: 'Exclude rules reached the limit (200); remove some rules first.',
        excludesTruncated: 'More than 200 exclude rules were truncated by the Host; clean up redundant rules under Workspace and save again.',
        excludeSourceManual: 'manual',
        excludeSourceRow: 'row',
        excludeSourceGitignore: 'gitignore',
        excludeDraftRedundant: 'Already covered by "{name}"; no need to add it',
        excludeNormalized: 'Backslashes become "/" and trailing "/" is dropped; "!" negation and comments are not supported.',
        excludeKindDir: 'dir',
        excludeKindGlob: 'glob',
        excludeKindSegment: 'name',
        importGitignore: 'Import .gitignore',
        gitignoreTitle: 'Import .gitignore rules',
        gitignoreMissing: 'The workspace root has no .gitignore file',
        gitignorePatterns: '{count} rule(s) will be imported',
        gitignoreSkipped: '{count} line(s) unsupported (negation/comment/blank)',
        gitignoreMerged: 'Imported {count} rule(s)',
        gitignoreNoneToAdd: 'No new rules to import',
        manualDeleteExtras: 'Delete extra files by default for manual sync',
        manualDeleteExtrasHint: 'Default for manual and AI syncs; the sync preview can still override it. Off by default.',
        startupCheck: 'Check differences at session start',
        startupCheckHint: 'Compare local and remote once when a new session starts and show a notice; disable to avoid interruptions.',
        backupKeep: 'Backups to keep',
        backupKeepHint: 'Keep the last N backup batches per workspace (0 = no automatic cleanup, max 500).',
        maxEntries: 'Scan entry limit',
        maxEntriesHint: 'Maximum entries scanned per comparison (100–200000). Too large is slow; too small may miss entries.',
        advancedTitle: 'Advanced & dangerous options',
        allowExecRisk: 'Risk: when on, the agent can run arbitrary shell commands on the remote server as the login user, with no sandbox. Enable only when needed.',
        autoSaveDisabledHint: 'Select a server and remote directory first; changes are not auto-saved until then.',
        autoSavePending: 'Changes auto-save in about 1 second',
        saveFailed: 'Save failed: {message}',
        globalSaved: 'Configuration saved at {time}',
        globalSaving: 'Saving configuration…',
        globalDirty: 'Unsaved changes',
        globalSaveError: 'Save failed',
        stepServers: 'Server',
        stepRemoteDir: 'Remote directory',
        stepSync: 'Compare & sync',
        stepNoServer: 'Add and select a server first',
        stepNoRemoteDir: 'Pick a remote directory and save',
        stepReady: 'Ready to compare and sync',
        unsavedTitle: 'Unsaved changes',
        unsavedBody: 'Changes have not been saved and may be lost on close. Save first?',
        saveAndClose: 'Save and close',
        discardChanges: 'Discard changes',
        keepEditing: 'Keep editing',
        refreshConfirmTitle: 'Reload configuration?',
        refreshConfirmBody: 'Reloading overwrites unsaved changes with the configuration on disk.',
        refreshConfirm: 'Reload',
        serverDeleteConfirmTitle: 'Delete server profile?',
        serverDeleteConfirmBody: 'Server "{name}" will be deleted. The Host refuses if any workspace still uses it.',
        deleteConfirm: 'Delete',
        testChecklist: 'Connection checks',
        checkSsh: 'SSH / SFTP',
        checkDir: 'Remote directory exists',
        checkWritable: 'Directory writable',
        checkUnknown: 'Unknown (not tested)',
        checkPass: 'Pass',
        checkFail: 'Fail',
        retryTest: 'Test again',
        testOkDirMissing: 'Connected, but the remote directory does not exist: create it now or pick another directory.',
        testOkNotWritable: 'Connected, but the directory is not writable: check permissions or pick another directory.',
        testOkAll: 'Connected; the directory exists and is writable.',
        newFolder: 'New folder',
        newFolderPlaceholder: 'Folder name',
        createFolder: 'Create',
        folderCreated: 'Folder created and opened',
        folderNameInvalid: 'Enter a valid folder name (no "/" and not starting with "..")',
        lastSyncTitle: 'Last manual sync',
        lastSyncOk: 'Succeeded',
        lastSyncFailed: 'Some items failed',
        lastSyncAborted: 'Aborted',
        lastAutoSyncErrors: 'Failure details',
        lastAutoSyncAt: 'at {time}',
        lastAutoSyncPending: '{count} pending',
        lastAutoSyncUploaded: 'Uploaded files',
        lastAutoSyncDeleted: 'Deleted remote files',
        activityAt: '{time}',
        watcherStopped: 'Auto-sync is on but the watcher is not running',
        watcherStoppedHint: 'Local changes will not be pushed automatically. Re-save the configuration or restart the Host.',
        connectionOnDemand: 'On-demand connection (last used {time})',
        connectionNeverUsed: 'On-demand connection (never used)',
        startupCheckTitle: 'Startup check',
        startupCheckOk: 'Passed ({compared} entries)',
        startupCheckFailed: 'Failed',
        startupCheckCancelled: 'Cancelled',
        startupCheckAt: 'at {time} · took {duration}',
        startupCheckNever: 'Not checked yet',
        wholeFileGroup: '① Whole file',
        hunkGroup: '② Merge hunks',
        miscGroup: '③ Other',
        wholeFileConfirmTitle: 'Accept the whole file?',
        wholeFileConfirmPush: 'The local version will overwrite the remote file: {path} (1 file).',
        wholeFileConfirmPull: 'The remote version will overwrite the local file: {path} (1 file).',
        wholeFileConfirmDelete: 'The source file does not exist: this deletes the target file {path}; it cannot be undone without backup.',
        mergeConfirmTitle: 'Apply the merge result?',
        mergeConfirmBoth: 'Both sides will be written: {path} (2 files overwritten).',
        mergeConfirmOne: 'The {side} side will be written: {path} (1 file overwritten).',
        mergeBackupOn: 'Target files are backed up before writing.',
        mergeBackupOff: 'Backup is off: writes cannot be undone.',
        applyToBoth: 'local+remote',
        applyToLocal: 'local',
        applyToRemote: 'remote',
        actionOverwriteRemote: 'overwrite remote',
        actionOverwriteLocal: 'overwrite local',
        actionCreateRemote: 'create remote',
        actionCreateLocal: 'create local',
        actionDeleteRemote: 'delete remote',
        actionDeleteLocal: 'delete local',
        actionMergeBoth: 'write local+remote',
        actionMergeLocal: 'write local',
        actionMergeRemote: 'write remote',
        hunkHeader: '@@ local {local} / remote {remote}',
        jumpToUnresolved: 'Jump to unresolved',
        unresolvedLocateHint: 'Click to scroll to the first unresolved hunk',
        binaryFallback: 'Binary files cannot be merged line by line; use "accept whole file" or "exclude".',
        tooLargeFallback: 'File exceeds {size}, so no text diff was generated; use "accept whole file" or "exclude".',
        dirFallback: 'Directories/type conflicts cannot be merged by hunk; use a full sync or "exclude".',
        fileDiffBackupOn: 'Backup is on: target files are backed up before writing.',
        fileDiffBackupOff: 'Backup is off: writes cannot be undone.',
        lastDiffAt: 'Compared at {time}',
        diffAt: 'Compared at {time}',
        fetchFailed: 'Cannot reach the Host: {message}',
        unauthorized: 'The Host rejected the request (unauthorized)',
        requestFailed: 'Request failed: {message}',
        confirmAction: 'Confirm',
        closeDialog: 'Close dialog',
        selectAllFiltered: 'Select filtered results',
        unselectAllFiltered: 'Unselect filtered results',
        selectGitChanges: 'Select git changes',
        selectGitHint: 'Select files with git working-tree changes (like VS Code SFTP Upload Changed Files)',
        gitSelected: 'Selected {selected} git-changed file(s) (git reports {changed}; only local differences present in the compare list are selected)',
        gitNoDiffSelection: 'Git reports {count} change(s), but none has a matching local difference (already synced or excluded)',
        gitNotRepo: 'This workspace is not a git repository',
        gitUnavailable: 'Cannot read git status: {message}',
        diffLimitNote: 'Loads up to 2000 differences',
        batchAcceptHint: '"Accept" writes files immediately one by one; consider confirming first. Push/pull selected previews first.',
        noActionPreview: 'Nothing to do in this direction.',
        dockActiveUnknown: 'Remote sync: running…',
        autoSyncBadge: 'auto-sync',
        filterScope: 'Filtering within all {total} entries',
        autoSyncHealthOff: 'Auto-sync: off',
        autoSyncHealthActive: 'Auto-sync: watching',
        autoSyncHealthDegraded: 'Auto-sync: has failures',
        autoSyncHealthStopped: 'Auto-sync: watcher stopped',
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
      '.rws-banner-warn{border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-state-warn-primary)}',
      '.rws-banner .rws-banner-actions{display:flex;gap:6px;flex-wrap:wrap;align-items:center;flex:0 0 auto}',
      '.rws-sticky{border:.5px solid var(--dsw-alias-state-error-primary);border-left-width:3px;border-radius:var(--rws-radius);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,var(--dsw-alias-bg-layer-1));padding:10px 12px;margin:10px 0;position:sticky;top:0;z-index:3}',
      '.rws-sticky .rws-label{color:var(--dsw-alias-state-error-primary)}',
      '.rws-progress{height:6px;border-radius:999px;background:var(--rws-border);overflow:hidden;margin:6px 0}',
      '.rws-progress-fill{height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary);transition:width .3s ease}',
      '.rws-progress-fill-warn{background:var(--dsw-alias-state-warn-primary)}',
      '.rws-active-card{border:.5px solid var(--dsw-alias-brand-primary);border-radius:var(--rws-radius);background:var(--dsw-alias-bg-layer-1);padding:10px 12px;margin:8px 0}',
      '.rws-active-head{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}',
      '.rws-steps{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0 4px}',
      '.rws-step{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;border:.5px solid var(--rws-border);background:transparent;color:var(--rws-muted);font:inherit;font-size:12px;cursor:pointer}',
      '.rws-step:hover{background:var(--rws-hover)}',
      '.rws-step-done{border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}',
      '.rws-step-active{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,transparent)}',
      '.rws-step-index{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:999px;border:.5px solid currentColor;font-size:10px;line-height:1}',
      '.rws-chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}',
      '.rws-chip{display:inline-flex;align-items:center;gap:6px;max-width:100%;padding:3px 4px 3px 8px;border-radius:999px;border:.5px solid var(--rws-border);background:var(--dsw-alias-bg-layer-1);font-size:12px}',
      '.rws-chip-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--rws-code-font)}',
      '.rws-chip-badge{font-size:10px;padding:0 5px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--rws-muted)}',
      '.rws-chip-warn{border-color:var(--dsw-alias-state-warn-primary)}',
      '.rws-chip-x{border:0;background:transparent;color:var(--rws-muted);cursor:pointer;font:inherit;font-size:13px;line-height:1;padding:0 4px;border-radius:999px}',
      '.rws-chip-x:hover{background:var(--rws-hover);color:var(--dsw-alias-label-primary)}',
      '.rws-check-list{display:flex;flex-direction:column;gap:6px;margin:8px 0}',
      '.rws-check-row{display:flex;gap:8px;align-items:flex-start;font-size:12px;line-height:18px}',
      '.rws-check-mark{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:999px;font-size:10px;border:.5px solid currentColor}',
      '.rws-check-ok{color:var(--dsw-alias-state-success-primary)}',
      '.rws-check-fail{color:var(--dsw-alias-state-error-primary)}',
      '.rws-check-unknown{color:var(--rws-muted)}',
      '.rws-plan-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:10px;margin:8px 0}',
      '.rws-plan-card{border:.5px solid var(--rws-border);border-radius:var(--rws-radius);background:var(--dsw-alias-bg-layer-1);padding:10px 12px;min-width:0}',
      '.rws-plan-card .rws-plan-lines{margin:6px 0 0;padding-left:16px;font-size:12px;line-height:18px;color:var(--rws-muted)}',
      '.rws-action-list{max-height:320px;overflow:auto;border:.5px solid var(--rws-border);border-radius:var(--rws-radius);margin:8px 0;background:var(--rws-bg)}',
      '.rws-action-row{display:flex;gap:8px;align-items:center;padding:4px 8px;border-bottom:.5px solid var(--rws-border);font-size:12px;line-height:17px}',
      '.rws-action-row:last-child{border-bottom:0}',
      '.rws-action-kind{flex:0 0 auto;font-size:11px;padding:1px 6px;border-radius:4px;background:var(--dsw-alias-bg-layer-2);color:var(--rws-muted)}',
      '.rws-action-kind-danger{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent)}',
      '.rws-action-kind-warn{color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 12%,transparent)}',
      '.rws-action-path{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--rws-code-font)}',
      '.rws-action-meta{flex:0 0 auto;color:var(--rws-muted);font-size:11px}',
      '.rws-danger-text{color:var(--dsw-alias-state-error-primary)}',
      '.rws-warn-text{color:var(--dsw-alias-state-warn-primary)}',
      '.rws-muted-text{color:var(--rws-muted)}',
      '.rws-link-btn{border:0;background:transparent;color:var(--rws-brand);font:inherit;font-size:12px;cursor:pointer;padding:0;text-decoration:underline}',
      '.rws-toolbar{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-start;padding:8px 0 10px;border-bottom:.5px solid var(--rws-border)}',
      '.rws-toolbar-group{display:flex;flex-direction:column;gap:5px;padding:0 10px 0 0;border-right:.5px solid var(--rws-border)}',
      '.rws-toolbar-group:last-child{border-right:0}',
      '.rws-toolbar-group-title{font-size:11px;color:var(--rws-muted);letter-spacing:.02em}',
      '.rws-toolbar-group-btns{display:flex;gap:6px;flex-wrap:wrap;align-items:center}',
      '.rws-btn-danger-outline{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}',
      '.rws-btn-warn-outline{border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-state-warn-primary)}',
      '.rws-overlay-confirm{z-index:1004}',
      '.rws-confirm{width:min(520px,100%)}',
      '.rws-confirm-body{font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary);padding:10px 0 2px}',
      '.rws-confirm-hint{font-size:12px;line-height:18px;color:var(--rws-muted);margin-top:8px}',
      '.rws-import-list{max-height:320px;overflow:auto;border:.5px solid var(--rws-border);border-radius:var(--rws-radius);margin:8px 0;background:var(--rws-bg)}',
      '.rws-import-row{padding:4px 10px;border-bottom:.5px solid var(--rws-border);font-size:12px;font-family:var(--rws-code-font);word-break:break-all}',
      '.rws-import-row:last-child{border-bottom:0}',
      '.rws-advanced{border:.5px solid var(--dsw-alias-state-warn-primary);border-radius:var(--rws-radius);padding:4px 12px;margin:10px 0}',
      '.rws-advanced-title{font-size:12px;font-weight:600;color:var(--dsw-alias-state-warn-primary);padding:8px 0 0}',
      '.rws-risk{font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary);padding:4px 0 0}',
      '.rws-dock-dot-busy{background:var(--dsw-alias-brand-primary);animation:rws-pulse 1.4s ease-in-out infinite}',
      '@keyframes rws-pulse{0%,100%{opacity:1}50%{opacity:.35}}',
      '.rws-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}',
      '.rws-filter-note{font-size:11px;color:var(--rws-muted)}',
      '.rws-time{color:var(--rws-muted);font-size:11px}',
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
        throw new ApiError(error?.message || String(error), 'FETCH_FAILED')
      }
      const text = await response.text()
      let payload
      try {
        payload = text ? JSON.parse(text) : undefined
      } catch {
        payload = undefined
      }
      if (response.status === 401 || response.status === 403) {
        throw new ApiError('HTTP 401/403', 'UNAUTHORIZED')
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

    let snapshot = { open: false, workspaceId: undefined, sessionId: undefined, tab: undefined, seq: 0 }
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

    function formatDateTime(timestamp) {
      if (!timestamp) return ''
      try {
        return new Date(timestamp).toLocaleString()
      } catch {
        return ''
      }
    }

    /** mm:ss since a timestamp; empty string when no timestamp. */
    function formatDuration(startedAt, now = Date.now()) {
      if (!startedAt) return '00:00'
      let seconds = Math.max(0, Math.round((now - startedAt) / 1000))
      if (seconds > 99 * 60) seconds = 99 * 60
      const minutes = Math.floor(seconds / 60)
      const rest = seconds % 60
      return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
    }

    function formatDurationMs(ms) {
      const value = Number(ms) || 0
      if (value < 1000) return `${Math.round(value)} ms`
      return `${(value / 1000).toFixed(1)} s`
    }

    /** Ticks once per second while `startedAt` is set; returns elapsed mm:ss. */
    function useElapsed(startedAt) {
      const [now, setNow] = useState(Date.now())
      useEffect(() => {
        if (!startedAt) return undefined
        setNow(Date.now())
        const timer = window.setInterval(() => setNow(Date.now()), 1000)
        return () => window.clearInterval(timer)
      }, [startedAt])
      return startedAt ? formatDuration(startedAt, now) : ''
    }

    function useNowTicker(active) {
      const [now, setNow] = useState(Date.now())
      useEffect(() => {
        if (!active) return undefined
        const timer = window.setInterval(() => setNow(Date.now()), 1000)
        return () => window.clearInterval(timer)
      }, [active])
      return now
    }

    function clampInt(value, min, max, fallback) {
      const number = Number(value)
      if (!Number.isFinite(number)) return fallback
      return Math.min(max, Math.max(min, Math.round(number)))
    }

    function isDirEntry(entry) {
      return Boolean(
        entry && (String(entry.kind).endsWith('-dir') || entry.localType === 'dir' || entry.remoteType === 'dir'),
      )
    }

    function entrySizeLabel(entry) {
      if (isDirEntry(entry)) return '—'
      const size = entry.localSize ?? entry.remoteSize
      return typeof size === 'number' && Number.isFinite(size) ? fmtBytes(size) : '—'
    }

    const ACTION_KIND_KEY = {
      create: 'actionCreate',
      overwrite: 'actionOverwrite',
      delete: 'actionDelete',
      mkdir: 'actionMkdir',
      rmdir: 'actionRmdir',
      skip: 'actionSkip',
    }
    const DANGER_ACTIONS = new Set(['overwrite', 'delete', 'rmdir'])
    const RESOLVE_ACTION_KEY = {
      'overwrite-remote': 'actionOverwriteRemote',
      'overwrite-local': 'actionOverwriteLocal',
      'create-remote': 'actionCreateRemote',
      'create-local': 'actionCreateLocal',
      'delete-remote': 'actionDeleteRemote',
      'delete-local': 'actionDeleteLocal',
    }
    function resolveActionLabel(t, code) {
      if (!code) return ''
      const key = RESOLVE_ACTION_KEY[code]
      return key ? t(key) : String(code)
    }
    function applyToLabel(t, applyTo) {
      if (applyTo === 'both') return t('applyToBoth')
      if (applyTo === 'local') return t('applyToLocal')
      if (applyTo === 'remote') return t('applyToRemote')
      return applyTo ? String(applyTo) : ''
    }

    /** Localized rendering for an ApiError (network/HTTP codes) with host message fallback. */
    function displayError(t, info) {
      if (!info) return ''
      const raw = info.message || String(info)
      if (info.code === 'FETCH_FAILED') return fill(t('fetchFailed'), { message: raw })
      if (info.code === 'UNAUTHORIZED') return t('unauthorized')
      if (info.code === 'HTTP_ERROR') return fill(t('requestFailed'), { message: raw })
      return raw
    }

    /* Module-scope locale handle, captured in apply(); used to pick zh/en host text. */
    let moduleLocale = null
    function activeLocaleCode() {
      try {
        return moduleLocale && moduleLocale.getSnapshot().active === 'en' ? 'en' : 'zh'
      } catch {
        return 'zh'
      }
    }

    /* Close guard registered by the modal panel so dirty forms are flushed/confirmed. */
    let closeGuard = null
    function registerCloseGuard(fn) {
      closeGuard = fn
      return () => {
        if (closeGuard === fn) closeGuard = null
      }
    }
    function requestPanelClose() {
      if (closeGuard) {
        try {
          closeGuard()
          return
        } catch {
          /* fall through to a hard close */
        }
      }
      store.close()
    }

    /**
     * Dialog behavior: focus the first control, trap Tab/Shift+Tab inside the
     * dialog, close on Escape, and restore focus on unmount. Nested dialogs are
     * handled by skipping while a confirm dialog is on top.
     */
    function useDialogFocus(ref, active, onClose, options = {}) {
      const closeRef = useRef(onClose)
      closeRef.current = onClose
      const childSelector = options.childSelector || '[data-rws-child-dialog="true"]'
      useEffect(() => {
        if (!active) return undefined
        const previous = typeof document !== 'undefined' ? document.activeElement : null
        const node = ref.current
        const focusables = () => {
          if (!node) return []
          return Array.from(
            node.querySelectorAll(
              'button:not(:disabled),[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])',
            ),
          ).filter((element) => element.offsetParent !== null || element === document.activeElement)
        }
        const onKey = (event) => {
          if (event.key === 'Escape') {
            if (childSelector && document.querySelector(childSelector)) return
            event.preventDefault()
            event.stopPropagation()
            closeRef.current()
            return
          }
          if (event.key !== 'Tab') return
          if (childSelector && document.querySelector(childSelector)) return
          const list = focusables()
          if (list.length === 0) {
            event.preventDefault()
            if (node) node.focus()
            return
          }
          const first = list[0]
          const last = list[list.length - 1]
          const current = document.activeElement
          if (event.shiftKey) {
            if (current === first || current === node || !node?.contains(current)) {
              event.preventDefault()
              last.focus()
            }
          } else if (current === last || !node?.contains(current)) {
            event.preventDefault()
            first.focus()
          }
        }
        document.addEventListener('keydown', onKey, true)
        const timer = window.setTimeout(() => {
          const list = focusables()
          if (list.length > 0) list[0].focus()
          else if (node) node.focus()
        }, 0)
        return () => {
          document.removeEventListener('keydown', onKey, true)
          window.clearTimeout(timer)
          if (previous && typeof previous.focus === 'function') {
            try {
              previous.focus()
            } catch {
              /* the trigger may be gone */
            }
          }
        }
      }, [active, ref, childSelector])
    }

    /** Modal confirmation used by every destructive/irreversible action. */
    function ConfirmDialog({ t, spec, onConfirm, onCancel, busy }) {
      const panelRef = useRef(null)
      useDialogFocus(panelRef, Boolean(spec), onCancel, { childSelector: '' })
      if (!spec) return null
      const danger = spec.danger !== false
      const dialog = h(
        'div',
        {
          className: 'rws-modal rws-confirm',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': spec.title || t('confirmAction'),
          'data-rws-confirm': 'true',
          'data-rws-child-dialog': 'true',
          ref: panelRef,
          tabIndex: -1,
        },
        h(
          'div',
          { className: 'rws-modal-head' },
          h('div', { className: 'rws-modal-title' }, spec.title || t('confirmAction')),
          h('button', { type: 'button', className: 'rws-x', onClick: onCancel, 'aria-label': t('closeDialog') }, '×'),
        ),
        h(
          'div',
          { className: 'rws-page' },
          h('div', { className: 'rws-confirm-body' }, spec.body),
          spec.lines && spec.lines.length
            ? h(
                'ul',
                { className: 'rws-preview-list' },
                spec.lines.map((line, index) => h('li', { key: index, className: line.danger ? 'rws-danger-text' : undefined }, line.text)),
              )
            : null,
          spec.hint ? h('div', { className: 'rws-confirm-hint' }, spec.hint) : null,
          h(
            'div',
            { className: 'rws-btns', style: { marginTop: 14, justifyContent: 'flex-end' } },
            h(Btn, { onClick: onCancel, disabled: Boolean(busy) }, t('cancel')),
            h(
              Btn,
              { kind: danger ? 'danger' : 'primary', onClick: onConfirm, disabled: Boolean(busy) },
              busy ? t('saving') : spec.confirmLabel || t('confirmAction'),
            ),
          ),
        ),
      )
      return ReactDOM.createPortal(
        h(
          'div',
          {
            className: 'rws-overlay rws-overlay-confirm',
            onMouseDown: (event) => {
              if (event.target === event.currentTarget) onCancel()
            },
          },
          dialog,
        ),
        document.body,
      )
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

    function Btn({ children, onClick, kind = 'outline', disabled, title, small, type = 'button', ariaLabel }) {
      const className =
        kind === 'primary'
          ? 'rws-btn-primary'
          : kind === 'danger'
            ? 'rws-btn-danger'
            : kind === 'danger-outline'
              ? 'rws-btn rws-btn-danger-outline'
              : kind === 'warn-outline'
                ? 'rws-btn rws-btn-warn-outline'
                : 'rws-btn'
      return h(
        'button',
        {
          type,
          className: small ? `${className} rws-btn-small` : className,
          onClick,
          disabled,
          title,
          'aria-label': ariaLabel,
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

    const LABELABLE_TYPES = new Set([Input, 'input', 'select', 'textarea'])
    function Field({ label, hint, children, id }) {
      const autoId = React.useId()
      const fieldId = id || autoId
      const labelable = React.isValidElement(children) && LABELABLE_TYPES.has(children.type)
      const hintId = fieldId && hint ? `${fieldId}-hint` : undefined
      let control = children
      if (labelable && fieldId) {
        const extra = { id: fieldId }
        if (hintId) extra['aria-describedby'] = hintId
        control = React.cloneElement(children, extra)
      }
      const useLabel = Boolean(fieldId) && (labelable || Boolean(id))
      return h(
        'div',
        { className: 'rws-row-main' },
        useLabel
          ? h('label', { className: 'rws-label', htmlFor: fieldId }, label)
          : h('div', { className: 'rws-label' }, label),
        control,
        hint ? h('div', { className: 'rws-hint', id: hintId }, hint) : null,
      )
    }

    function Banner({ info, onTrust, t, trustBusy }) {
      if (!info) return null
      const isError = info.kind === 'error'
      const isWarn = info.kind === 'warn'
      return h(
        'div',
        {
          className: `rws-banner${isError ? ' rws-banner-error' : isWarn ? ' rws-banner-warn' : ' rws-banner-ok'}`,
          role: isError ? 'alert' : isWarn ? 'status' : undefined,
        },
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
        h(
          'div',
          { className: 'rws-banner-actions' },
          info.actions && info.actions.length
            ? info.actions.map((action, index) =>
                h(Btn, { key: index, small: true, kind: action.danger ? 'danger' : 'outline', onClick: action.onClick, disabled: action.disabled }, action.label),
              )
            : null,
          isError && info.code === 'HOST_KEY_CHANGED' && onTrust
            ? h(Btn, { kind: 'danger', small: true, onClick: onTrust, disabled: trustBusy }, trustBusy ? t('testing') : t('trustHost'))
            : null,
        ),
      )
    }

    /* ---------------------------------------------------------------- */
    /* remote directory browser                                         */
    /* ---------------------------------------------------------------- */

    function browseJoin(base, name) {
      const root = String(base || '/').replace(/\/+$/, '')
      return `${root || ''}/${name}`
    }

    function BrowseModal({ t, workspaceId, serverId, initialPath, onSelect, onClose }) {
      const [pathInput, setPathInput] = useState(initialPath || '')
      const [listing, setListing] = useState(null)
      const [loading, setLoading] = useState(Boolean(serverId))
      const [error, setError] = useState(serverId ? null : new ApiError('SERVER_NOT_CONFIGURED', 'SERVER_NOT_CONFIGURED'))
      const [notice, setNotice] = useState('')
      const [folderOpen, setFolderOpen] = useState(false)
      const [folderName, setFolderName] = useState('')
      const [creating, setCreating] = useState(false)
      const [folderError, setFolderError] = useState('')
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
            setFolderOpen(false)
            setFolderName('')
            setFolderError('')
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

      useDialogFocus(panelRef, true, onClose, { childSelector: '' })

      const decide = () => {
        if (listing) onSelect(listing.path)
      }

      const createFolder = async () => {
        const name = String(folderName || '').trim()
        if (!name || name.includes('/') || name === '.' || name === '..' || name.startsWith('..')) {
          setFolderError(t('folderNameInvalid'))
          return
        }
        const base = listing?.path || pathInput || '/'
        const target = browseJoin(base, name)
        setCreating(true)
        setFolderError('')
        try {
          const created = await api('mkdir', {
            method: 'POST',
            body: {
              workspaceId: workspaceId || undefined,
              serverId,
              // `remoteDir` is the base the Host resolves `path` against, so the
              // browser's absolute listing becomes the base and only the new
              // folder name is relative.
              remoteDir: base,
              path: name,
            },
          })
          setNotice(t('folderCreated'))
          // The Host returns an absolute `path` plus a workspace-relative
          // `relativePath`; the browser lists absolute paths, so use `path`.
          await load((created && created.path) || target)
        } catch (err) {
          setFolderError(displayError(t, errInfo(err)))
        } finally {
          setCreating(false)
        }
      }

      if (!serverId) {
        const dialogNoServer = h(
          'div',
          {
            className: 'rws-modal rws-browse',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': t('browseTitle'),
            'data-rws-browse': 'true',
            'data-rws-child-dialog': 'true',
            ref: panelRef,
            tabIndex: -1,
          },
          h(
            'div',
            { className: 'rws-modal-head' },
            h('div', { className: 'rws-modal-title' }, t('browseTitle')),
            h('button', { type: 'button', className: 'rws-x', onClick: onClose, 'aria-label': t('close') }, '×'),
          ),
          h(
            'div',
            { className: 'rws-page' },
            h('div', { className: 'rws-banner' }, t('browseNeedConfig')),
            h(
              'div',
              { className: 'rws-btns', style: { paddingBottom: 18 } },
              h(Btn, { onClick: onClose }, t('cancel')),
            ),
          ),
        )
        return ReactDOM.createPortal(
          h(
            'div',
            {
              className: 'rws-overlay rws-overlay-browse',
              onMouseDown: (event) => {
                if (event.target === event.currentTarget) onClose()
              },
            },
            dialogNoServer,
          ),
          document.body,
        )
      }

      const dialog = h(
        'div',
        {
          className: 'rws-modal rws-browse',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('browseTitle'),
          'data-rws-browse': 'true',
          'data-rws-child-dialog': 'true',
          ref: panelRef,
          tabIndex: -1,
        },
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
            h(
              'div',
              { className: 'rws-btns', style: { marginTop: 8 } },
              folderOpen
                ? [
                    h(Input, {
                      key: 'folder-name',
                      value: folderName,
                      placeholder: t('newFolderPlaceholder'),
                      onChange: (event) => setFolderName(event.target.value),
                      onKeyDown: (event) => {
                        if (event.key === 'Enter') void createFolder()
                      },
                      'aria-label': t('newFolder'),
                      style: { maxWidth: 260 },
                    }),
                    h(Btn, { key: 'create', small: true, kind: 'primary', onClick: () => void createFolder(), disabled: creating }, creating ? t('saving') : t('createFolder')),
                    h(Btn, { key: 'cancel', small: true, onClick: () => setFolderOpen(false), disabled: creating }, t('cancel')),
                  ]
                : h(Btn, { small: true, onClick: () => setFolderOpen(true) }, t('newFolder')),
            ),
            folderError ? h('div', { className: 'rws-banner rws-banner-error' }, folderError) : null,
            notice ? h('div', { className: 'rws-banner rws-banner-ok' }, notice) : null,
            error ? h('div', { className: 'rws-banner rws-banner-error' }, displayError(t, errInfo(error))) : null,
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
                        h('span', { 'aria-hidden': true }, '📁'),
                        h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } }, dir.name),
                      ),
                    ),
                    ...(listing.files || []).slice(0, 200).map((file) =>
                      h(
                        'div',
                        { key: `f:${file.path}`, className: 'rws-browse-file' },
                        h('span', { 'aria-hidden': true }, '📄 '),
                        file.name,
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

    function FileDiffModal({
      t,
      state,
      data,
      loading,
      error,
      busy,
      backupEnabled,
      onResolve,
      onExclude,
      onApplyMerge,
      onClose,
    }) {
      const panelRef = useRef(null)
      const bodyRef = useRef(null)
      const [decisions, setDecisions] = useState({})
      const [confirm, setConfirm] = useState(null)
      const [focusHunk, setFocusHunk] = useState(null)
      useEffect(() => {
        setDecisions({})
      }, [state?.entry?.path, data?.path])
      useDialogFocus(panelRef, true, onClose, { childSelector: '[data-rws-confirm="true"]' })

      const entry = state?.entry
      const isDir = Boolean(entry && isDirEntry(entry))
      const typeMismatch = entry?.kind === 'type-mismatch'
      const canWholeFile = Boolean(data) && !data.directory && !typeMismatch
      const localMissing = Boolean(data) && !data.local?.exists
      const remoteMissing = Boolean(data) && !data.remote?.exists
      const acceptLocalLabel = localMissing ? t('acceptLocalDelete') : t('acceptLocal')
      const acceptRemoteLabel = remoteMissing ? t('acceptRemoteDelete') : t('acceptRemote')
      const { groups, hunkCount } = useMemo(() => buildMergeGroups(data?.diff?.lines || []), [data])
      const resolvedCount = Object.keys(decisions).filter((key) => decisions[key]).length
      const unresolved = Math.max(0, hunkCount - resolvedCount)
      const mergeable = Boolean(data?.mergeable && data?.diff && hunkCount > 0 && data?.local?.exists && data?.remote?.exists)
      const unresolvedIndexes = useMemo(() => {
        const list = []
        for (let index = 0; index < hunkCount; index += 1) {
          if (!decisions[index]) list.push(index)
        }
        return list
      }, [decisions, hunkCount])

      useEffect(() => {
        if (focusHunk === null) return
        const node = bodyRef.current?.querySelector(`[data-hunk-index="${focusHunk}"]`)
        if (node && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'center', behavior: 'smooth' })
        setFocusHunk(null)
      }, [focusHunk])

      const setChoice = (index, choice) => setDecisions((current) => ({ ...current, [index]: choice }))
      const setAllChoices = (choice) => {
        const next = {}
        for (let index = 0; index < hunkCount; index += 1) next[index] = choice
        setDecisions(next)
      }
      const applyMerge = (applyTo) => {
        if (!mergeable || unresolved > 0) return
        const side = applyTo === 'both' ? t('applyToBoth') : applyTo === 'local' ? t('applyToLocal') : t('applyToRemote')
        setConfirm({
          title: t('mergeConfirmTitle'),
          body:
            applyTo === 'both'
              ? fill(t('mergeConfirmBoth'), { path: entry?.path || '' })
              : fill(t('mergeConfirmOne'), { side, path: entry?.path || '' }),
          lines: [{ text: backupEnabled ? t('mergeBackupOn') : t('mergeBackupOff'), danger: !backupEnabled }],
          confirmLabel: t('confirmAction'),
          danger: true,
          onConfirm: () => onApplyMerge(computeMergedText(data, decisions), applyTo),
        })
      }
      const askResolve = (direction) => {
        const deleting = direction === 'push' ? localMissing : remoteMissing
        let body
        if (deleting) body = fill(t('wholeFileConfirmDelete'), { path: entry?.path || '' })
        else if (direction === 'push') body = fill(t('wholeFileConfirmPush'), { path: entry?.path || '' })
        else body = fill(t('wholeFileConfirmPull'), { path: entry?.path || '' })
        setConfirm({
          title: t('wholeFileConfirmTitle'),
          body,
          lines: [{ text: backupEnabled ? t('mergeBackupOn') : t('mergeBackupOff'), danger: !backupEnabled }],
          confirmLabel: deleting ? t('deleteConfirm') : t('confirmAction'),
          danger: deleting,
          onConfirm: () => onResolve(direction),
        })
      }
      const runConfirm = () => {
        const action = confirm?.onConfirm
        setConfirm(null)
        if (action) action()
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

      const wholeFileGroup = canWholeFile
        ? h(
            'div',
            { className: 'rws-toolbar-group' },
            h('div', { className: 'rws-toolbar-group-title' }, t('wholeFileGroup')),
            h(
              'div',
              { className: 'rws-toolbar-group-btns' },
              h(
                Btn,
                {
                  small: true,
                  kind: localMissing ? 'danger-outline' : 'outline',
                  onClick: () => askResolve('push'),
                  disabled: Boolean(busy),
                },
                busy === 'push' ? t('resolving') : acceptLocalLabel,
              ),
              h(
                Btn,
                {
                  small: true,
                  kind: remoteMissing ? 'danger-outline' : 'outline',
                  onClick: () => askResolve('pull'),
                  disabled: Boolean(busy),
                },
                busy === 'pull' ? t('resolving') : acceptRemoteLabel,
              ),
            ),
            h('div', { className: 'rws-hint' }, `${t('acceptLocalHint')} · ${t('acceptRemoteHint')}`),
          )
        : null

      const hunkGroup = mergeable
        ? h(
            'div',
            { className: 'rws-toolbar-group' },
            h('div', { className: 'rws-toolbar-group-title' }, t('hunkGroup')),
            h(
              'div',
              { className: 'rws-toolbar-group-btns' },
              h(Btn, { small: true, onClick: () => setAllChoices('local') }, t('hunkAllLocal')),
              h(Btn, { small: true, onClick: () => setAllChoices('remote') }, t('hunkAllRemote')),
              h(
                Btn,
                { small: true, kind: 'primary', onClick: () => applyMerge('both'), disabled: Boolean(busy) || unresolved > 0 },
                busy === 'merge' ? t('resolving') : t('applyMergeBoth'),
              ),
              h(Btn, { small: true, onClick: () => applyMerge('local'), disabled: Boolean(busy) || unresolved > 0 }, t('applyMergeLocal')),
              h(Btn, { small: true, onClick: () => applyMerge('remote'), disabled: Boolean(busy) || unresolved > 0 }, t('applyMergeRemote')),
            ),
          )
        : null

      const miscGroup = entry
        ? h(
            'div',
            { className: 'rws-toolbar-group' },
            h('div', { className: 'rws-toolbar-group-title' }, t('miscGroup')),
            h(
              'div',
              { className: 'rws-toolbar-group-btns' },
              h(
                Btn,
                { small: true, kind: 'warn-outline', onClick: () => onExclude(entry), disabled: Boolean(busy) },
                busy === 'exclude' ? t('excluding') : t('excludeItem'),
              ),
            ),
          )
        : null

      const fallbackCard =
        data && (data.directory || data.binary || data.tooLarge)
          ? h(
              'div',
              { className: 'rws-card' },
              h('div', { style: { fontSize: 13, lineHeight: '20px', marginBottom: 8 } }, data.tooLarge && data.maxBytes
                ? fill(t('tooLargeFallback'), { size: fmtBytes(data.maxBytes) })
                : data.binary
                  ? t('binaryFallback')
                  : data.directory
                    ? t('dirFallback')
                    : t('resolveOtherHint')),
              canWholeFile
                ? h(
                    'div',
                    { className: 'rws-btns' },
                    h(Btn, { small: true, kind: localMissing ? 'danger-outline' : 'outline', onClick: () => askResolve('push'), disabled: Boolean(busy) }, acceptLocalLabel),
                    h(Btn, { small: true, kind: remoteMissing ? 'danger-outline' : 'outline', onClick: () => askResolve('pull'), disabled: Boolean(busy) }, acceptRemoteLabel),
                    entry ? h(Btn, { small: true, kind: 'warn-outline', onClick: () => onExclude(entry), disabled: Boolean(busy) }, t('excludeItem')) : null,
                  )
                : entry
                  ? h(
                      'div',
                      { className: 'rws-btns' },
                      h(Btn, { small: true, kind: 'warn-outline', onClick: () => onExclude(entry), disabled: Boolean(busy) }, t('excludeItem')),
                    )
                  : null,
            )
          : null

      const dialog = h(
        'div',
        {
          className: 'rws-modal rws-merge-modal',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('fileDiffTitle'),
          'data-rws-filediff': 'true',
          'data-rws-child-dialog': 'true',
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
                h('span', { className: backupEnabled ? 'rws-muted-text' : 'rws-warn-text' }, backupEnabled ? t('fileDiffBackupOn') : t('fileDiffBackupOff')),
              )
            : null,
          h('div', { className: 'rws-toolbar' }, wholeFileGroup, hunkGroup, miscGroup),
          mergeable
            ? h(
                'div',
                { className: 'rws-btns', style: { marginTop: 6 } },
                unresolved > 0
                  ? h(
                      'span',
                      { className: 'rws-hint rws-warn-text' },
                      fill(t('mergeUnresolved'), { count: unresolved }),
                      ' ',
                      h(
                        'button',
                        { type: 'button', className: 'rws-link-btn', onClick: () => setFocusHunk(unresolvedIndexes[0]), title: t('unresolvedLocateHint') },
                        t('jumpToUnresolved'),
                      ),
                    )
                  : h('span', { className: 'rws-hint' }, t('mergeReady')),
              )
            : null,
          h('div', { className: 'rws-diff-legend' }, t('fileDiffLegend')),
          loading
            ? h('div', { className: 'rws-empty' }, t('fileDiffLoading'))
            : error
              ? h('div', { className: 'rws-banner rws-banner-error' }, displayError(t, error))
              : data
                ? fallbackCard ||
                  (data.diff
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
                          { className: 'rws-merge-body', ref: bodyRef },
                          groups.map((group, groupIndex) => {
                            if (group.type === 'marker') return h('div', { key: `m:${groupIndex}`, className: 'rws-merge-marker' }, group.op.text)
                            if (group.type === 'same') return renderRow(group.op, `s:${groupIndex}`)
                            return h(
                              'div',
                              { key: `h:${group.index}`, style: { display: 'contents' } },
                              h(
                                'div',
                                { className: 'rws-merge-hunk', 'data-hunk-index': group.index },
                                h('span', null, fill(t('hunkHeader'), { local: group.ops[0]?.localLine || '-', remote: group.ops[0]?.remoteLine || '-' })),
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
                    : h('div', { className: 'rws-empty' }, t('noMergeChanges')))
                : null,
          h(ConfirmDialog, {
            t,
            spec: confirm,
            onConfirm: runConfirm,
            onCancel: () => setConfirm(null),
            busy: false,
          }),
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

    function normalizeExcludeValue(value) {
      let text = String(value || '')
        .trim()
        .replace(/\\/g, '/')
      while (text.startsWith('./')) text = text.slice(2)
      text = text.replace(/^\/+/, '').replace(/\/{2,}/g, '/').replace(/\/+$/, '')
      return text.trim()
    }

    function excludeRuleKind(value) {
      const rule = normalizeExcludeValue(value)
      if (!rule) return 'segment'
      if (rule === '**' || rule.includes('**') || /[*?[\]{}]/.test(rule)) return 'glob'
      if (rule.includes('/')) return 'dir'
      return 'segment'
    }

    /** Rules that are already covered by a plain parent-segment rule. */
    function redundantExcludes(rules) {
      const normalized = []
      for (const rule of rules || []) {
        const value = normalizeExcludeValue(rule)
        if (value) normalized.push(value)
      }
      const redundant = []
      for (const value of normalized) {
        const covered = normalized.some((other) => {
          if (other === value) return false
          if (other.includes('/') || /[*?[\]{}]/.test(other)) return false
          return value === `${other}/**` || value.startsWith(`${other}/`)
        })
        if (covered) redundant.push(value)
      }
      return [...new Set(redundant)]
    }

    /** The parent-segment rule that already covers `value`, if any. */
    function coveringExcludeRule(rules, value) {
      const target = normalizeExcludeValue(value)
      if (!target) return null
      for (const rule of rules || []) {
        const base = normalizeExcludeValue(rule)
        if (!base || base === target) continue
        if (base.includes('/') || /[*?[\]{}]/.test(base)) continue
        if (target === `${base}/**` || target.startsWith(`${base}/`)) return rule
      }
      return null
    }

    function CheckRow({ t, status, label, detail, action }) {
      const cls = status === 'ok' ? 'rws-check-ok' : status === 'fail' ? 'rws-check-fail' : 'rws-check-unknown'
      const mark = status === 'ok' ? '✓' : status === 'fail' ? '✗' : '?'
      return h(
        'div',
        { className: 'rws-check-row' },
        h('span', { className: `rws-check-mark ${cls}`, 'aria-hidden': true }, mark),
        h(
          'span',
          { style: { flex: 1, minWidth: 0 } },
          h('span', null, label),
          detail ? h('span', { className: 'rws-hint' }, ` · ${detail}`) : null,
          h('span', { className: 'rws-sr' }, status === 'ok' ? t('checkPass') : status === 'fail' ? t('checkFail') : t('checkUnknown')),
        ),
        action || null,
      )
    }

    function ServerTestCard({ t, result, error, onCreateDir, onRetest, busy, hasRemoteDir }) {
      if (!result) {
        if (!error) return null
        return h(
          'div',
          { className: 'rws-card' },
          h('div', { className: 'rws-label', style: { color: 'var(--dsw-alias-state-error-primary)' } }, t('testFail')),
          h('div', { className: 'rws-hint', style: { marginTop: 6 } }, displayError(t, error)),
          onRetest ? h('div', { className: 'rws-btns', style: { marginTop: 10 } }, h(Btn, { small: true, onClick: onRetest, disabled: Boolean(busy) }, t('retryTest'))) : null,
        )
      }
      const dirStatus = hasRemoteDir ? (result.remoteDirExists ? 'ok' : 'fail') : 'unknown'
      const writeStatus = dirStatus === 'ok' ? (result.canWrite ? 'ok' : 'fail') : 'unknown'
      return h(
        'div',
        { className: 'rws-card' },
        h('div', { className: 'rws-label', style: { marginBottom: 8 } }, `${t('testChecklist')} · ${result.username}@${result.host}:${result.port}`),
        h(
          'div',
          { className: 'rws-check-list' },
          h(CheckRow, {
            t,
            status: result.sftp ? 'ok' : 'fail',
            label: t('checkSsh'),
            detail: `${result.latencyMs || 0} ms`,
          }),
          h(CheckRow, {
            t,
            status: dirStatus,
            label: t('checkDir'),
            detail: hasRemoteDir ? result.remoteDir || '—' : '—',
            action:
              dirStatus === 'fail' && onCreateDir
                ? h(Btn, { small: true, kind: 'primary', onClick: onCreateDir, disabled: Boolean(busy) }, t('createDir'))
                : null,
          }),
          h(CheckRow, {
            t,
            status: writeStatus,
            label: t('checkWritable'),
            detail: writeStatus === 'ok' ? t('canWrite') : writeStatus === 'fail' ? t('notWritable') : '—',
          }),
        ),
        result.createdRemoteDir ? h('div', { className: 'rws-hint', style: { marginTop: 6 } }, t('createdDir')) : null,
        h(
          'div',
          { className: 'rws-hint', style: { marginTop: 8, wordBreak: 'break-all' } },
          `${t('fingerprint')}: ${result.fingerprint || '—'}`,
          result.serverInfo ? h('div', null, `${t('serverInfo')}: ${result.serverInfo}`) : null,
        ),
        onRetest
          ? h('div', { className: 'rws-btns', style: { marginTop: 10 } }, h(Btn, { small: true, onClick: onRetest, disabled: Boolean(busy) }, t('retryTest')))
          : null,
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
      testingElapsed,
      testResult,
      testError,
      busy,
      onTest,
      onRetryTest,
      onCreateDir,
      onSave,
      onBrowse,
      dirty,
      onManageServers,
      onAddServer,
      onTrust,
      trustBusy,
      saveState,
      lastSavedAt,
      storage,
      onImportGitignore,
      canAutoSave,
      excludeOrigins,
    }) {
      const uid = React.useId()
      const selectedServer = (servers || []).find((server) => server.id === form.serverId)
      const [excludeDraft, setExcludeDraft] = useState('')
      const [excludeError, setExcludeError] = useState('')
      const excludeList = Array.isArray(form.excludes) ? form.excludes : []
      const redundant = useMemo(() => redundantExcludes(excludeList), [excludeList])
      const draftCovering = excludeDraft.trim() ? coveringExcludeRule(excludeList, excludeDraft) : null
      const saveHint =
        saveState === 'saving'
          ? t('autoSaveSaving')
          : saveState === 'saved'
            ? fill(t('globalSaved'), { time: formatClock(lastSavedAt) })
            : saveState === 'error'
              ? t('autoSaveError')
              : saveState === 'dirty'
                ? canAutoSave
                  ? t('autoSavePending')
                  : t('autoSaveDisabledHint')
                : null
      const saveHintClass =
        saveState === 'error'
          ? 'rws-save-state rws-save-state-error'
          : saveState === 'saved'
            ? 'rws-save-state rws-save-state-ok'
            : 'rws-save-state'

      const addExcludes = (raw) => {
        const parts = String(raw || '')
          .split(',')
          .map(normalizeExcludeValue)
          .filter(Boolean)
        if (parts.length === 0) return
        const next = [...excludeList]
        for (const part of parts) {
          if (!next.includes(part)) next.push(part)
        }
        if (next.length > 200) {
          setExcludeError(t('excludeLimitReached'))
          return
        }
        setExcludeError('')
        update('excludes', next)
        setExcludeDraft('')
      }
      const removeExclude = (rule) => {
        setExcludeError('')
        update(
          'excludes',
          excludeList.filter((item) => item !== rule),
        )
      }
      const cleanRedundant = () => {
        setExcludeError('')
        update(
          'excludes',
          excludeList.filter((item) => !redundant.includes(normalizeExcludeValue(item))),
        )
      }

      const excludeEditor = h(
        'div',
        null,
        h(
          'div',
          { className: 'rws-chips' },
          excludeList.length === 0
            ? h('span', { className: 'rws-hint' }, t('excludesPlaceholder'))
            : excludeList.map((rule) => {
                const kind = excludeRuleKind(rule)
                const isRedundant = redundant.includes(normalizeExcludeValue(rule))
                return h(
                  'span',
                  { key: rule, className: `rws-chip${isRedundant ? ' rws-chip-warn' : ''}`, title: isRedundant ? t('excludeRedundant') : rule },
                  h('span', { className: 'rws-chip-name' }, rule),
                  h('span', { className: 'rws-chip-badge' }, kind === 'dir' ? t('excludeKindDir') : kind === 'glob' ? t('excludeKindGlob') : t('excludeKindSegment')),
                  h(
                    'span',
                    { className: 'rws-chip-badge' },
                    excludeOrigins && excludeOrigins[rule] === 'gitignore'
                      ? t('excludeSourceGitignore')
                      : excludeOrigins && excludeOrigins[rule] === 'row'
                        ? t('excludeSourceRow')
                        : t('excludeSourceManual'),
                  ),
                  isRedundant ? h('span', { className: 'rws-chip-badge rws-warn-text' }, '!') : null,
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'rws-chip-x',
                      onClick: () => removeExclude(rule),
                      'aria-label': fill(t('excludeRemove'), { name: rule }),
                    },
                    '×',
                  ),
                )
              }),
        ),
        h(
          'div',
          { className: 'rws-inline' },
          h(Input, {
            id: `${uid}-excludes`,
            value: excludeDraft,
            placeholder: t('excludeAddPlaceholder'),
            onChange: (event) => setExcludeDraft(event.target.value),
            onKeyDown: (event) => {
              if (event.key === 'Enter' || event.key === ',') {
                event.preventDefault()
                addExcludes(excludeDraft)
              }
            },
            'aria-label': t('excludes'),
          }),
          h(Btn, { small: true, onClick: () => addExcludes(excludeDraft), disabled: excludeList.length >= 200 }, t('excludeAdd')),
          h(Btn, { small: true, onClick: onImportGitignore, disabled: excludeList.length >= 200 }, t('importGitignore')),
        ),
        draftCovering ? h('div', { className: 'rws-hint rws-warn-text', style: { marginTop: 4 } }, fill(t('excludeDraftRedundant'), { name: draftCovering })) : null,
        excludeError ? h('div', { className: 'rws-banner rws-banner-error' }, excludeError) : null,
        redundant.length > 0
          ? h(
              'div',
              { className: 'rws-btns', style: { marginTop: 6 } },
              h('span', { className: 'rws-hint rws-warn-text' }, fill(t('excludeRedundant'), { count: redundant.length })),
              h(Btn, { small: true, kind: 'warn-outline', onClick: cleanRedundant }, t('excludeCleanRedundant')),
            )
          : null,
        excludeList.length >= 180
          ? h(
              'div',
              { className: excludeList.length >= 200 ? 'rws-risk' : 'rws-warn-text', style: { marginTop: 6, fontSize: 12 } },
              excludeList.length >= 200 ? t('excludeLimitReached') : fill(t('excludeLimitWarn'), { count: excludeList.length }),
            )
          : null,
        h('div', { className: 'rws-hint', style: { marginTop: 6 } }, t('excludeEditorHint')),
        h('div', { className: 'rws-hint', style: { marginTop: 2 } }, t('excludeNormalized')),
      )

      return h(
        'div',
        { className: 'rws-scroll' },
        h('div', { className: 'rws-hint', style: { margin: '6px 0 0' } }, t('selectServerHint')),
        h(
          'div',
          { className: 'rws-row' },
          h(
            Field,
            {
              label: t('server'),
              id: `${uid}-server-select`,
              hint: selectedServer ? `${selectedServer.username}@${selectedServer.host}:${selectedServer.port} · ${authLabel(t, selectedServer.authType)}` : t('noServers'),
            },
            h(
              'div',
              { className: 'rws-inline' },
              h(
                'select',
                {
                  id: `${uid}-server-select`,
                  className: 'rws-input',
                  value: form.serverId || '',
                  onChange: (event) => update('serverId', event.target.value),
                  'aria-label': t('serverSelect'),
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
              { className: 'rws-banner rws-banner-warn' },
              h('div', null, t('noServers')),
              h(
                'div',
                { className: 'rws-banner-actions' },
                h(Btn, { kind: 'primary', small: true, onClick: onAddServer }, t('addServer')),
              ),
            )
          : null,
        h(
          'div',
          { className: 'rws-row' },
          h(
            Field,
            { label: t('remoteFolder'), hint: t('remoteDirHint'), id: `${uid}-remote-dir` },
            h(
              'div',
              { className: 'rws-inline' },
              h(Input, {
                id: `${uid}-remote-dir`,
                value: form.remoteDir,
                placeholder: t('remoteDirPlaceholder'),
                onChange: (event) => update('remoteDir', event.target.value),
                'aria-label': t('remoteFolder'),
              }),
              h(Btn, { onClick: onBrowse, disabled: !form.serverId }, t('browse')),
            ),
          ),
        ),
        h('div', { className: 'rws-row' }, h(Field, { label: t('excludes'), hint: null, id: `${uid}-excludes` }, excludeEditor)),
        h(Toggle, { checked: Boolean(form.autoSync), onChange: (value) => update('autoSync', value), label: t('autoSync'), hint: t('autoSyncHint') }),
        h(Toggle, {
          checked: Boolean(form.autoSyncDeletes),
          onChange: (value) => update('autoSyncDeletes', value),
          disabled: !form.autoSync,
          label: t('autoSyncDeletes'),
          hint: t('autoSyncDeletesHint'),
        }),
        h(Toggle, { checked: Boolean(form.manualDeleteExtras), onChange: (value) => update('manualDeleteExtras', value), label: t('manualDeleteExtras'), hint: t('manualDeleteExtrasHint') }),
        h(Toggle, { checked: Boolean(form.startupCheck), onChange: (value) => update('startupCheck', value), label: t('startupCheck'), hint: t('startupCheckHint') }),
        h(Toggle, { checked: Boolean(form.backup), onChange: (value) => update('backup', value), label: t('backup'), hint: t('backupHint') }),
        h(Toggle, {
          checked: Boolean(form.allowExec),
          onChange: (value) => update('allowExec', value),
          label: t('allowExec'),
          hint: t('allowExecHint'),
        }),
        form.allowExec ? h('div', { className: 'rws-risk' }, t('allowExecRisk')) : null,
        h(
          'div',
          { className: 'rws-advanced' },
          h('div', { className: 'rws-advanced-title' }, t('advancedTitle')),
          h(
            'div',
            { className: 'rws-row' },
            h(
              Field,
              { label: t('backupKeep'), hint: t('backupKeepHint') },
              h(Input, {
                value: form.backupKeep,
                inputMode: 'numeric',
                type: 'number',
                min: 0,
                max: 500,
                onChange: (event) => update('backupKeep', event.target.value),
              }),
            ),
            h(
              'div',
              { style: { width: 180, flex: '0 0 auto' } },
              h(
                Field,
                { label: t('maxEntries'), hint: null },
                h(Input, {
                  value: form.maxEntries,
                  inputMode: 'numeric',
                  type: 'number',
                  min: 100,
                  max: 200000,
                  onChange: (event) => update('maxEntries', event.target.value),
                }),
              ),
            ),
          ),
          h('div', { className: 'rws-hint', style: { paddingBottom: 10 } }, t('maxEntriesHint')),
        ),
        h(
          'div',
          { className: 'rws-btns', style: { marginTop: 16 } },
          h(Btn, { kind: 'primary', onClick: onSave, disabled: Boolean(busy) }, busy === 'save' ? t('saving') : t('save')),
          h(Btn, { onClick: onTest, disabled: Boolean(busy) || !form.serverId }, testing ? (testingElapsed ? `${t('testing')} ${testingElapsed}` : t('testing')) : t('test')),
          saveHint ? h('span', { className: saveHintClass }, saveHint) : null,
          dirty && !saveHint ? h('span', { className: 'rws-hint' }, t('formDirty')) : null,
        ),
        h(ServerTestCard, {
          t,
          result: testResult,
          error: testError,
          onCreateDir,
          onRetest: onRetryTest,
          busy,
          hasRemoteDir: Boolean(form.remoteDir),
        }),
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
      testError,
      testingElapsed,
      onNew,
      onEdit,
      onDelete,
      onChange,
      onSave,
      onTest,
      onRetest,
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
            h(Btn, { onClick: onTest, disabled: Boolean(busy) }, busy === 'testServer' ? (testingElapsed ? `${t('testing')} ${testingElapsed}` : t('testing')) : t('testServer')),
            h(Btn, { onClick: onCancel, disabled: Boolean(busy) }, t('cancel')),
            editor.dirty ? h('span', { className: 'rws-hint' }, t('formDirty')) : null,
          ),
          h(ServerTestCard, { t, result: testResult, error: testError, onRetest, busy, hasRemoteDir: false }),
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
                      `${server.username}@${server.host}:${server.port} · ${authLabel(t, server.authType)}`,
                      server.hasPassword || server.hasPassphrase ? ` · ${t('savedSecret')}` : '',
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
                    h(Btn, { small: true, kind: 'danger-outline', onClick: () => onDelete(server) }, t('deleteServer')),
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

    const OP_PHASE_KEY = {
      'waiting-lock': 'phaseWaitingLock',
      connect: 'phaseConnect',
      compare: 'phaseCompare',
      apply: 'phaseApply',
      cleanup: 'phaseCleanup',
    }

    function operationKindLabel(t, op) {
      if (op.kind === 'manual-sync') return op.direction === 'pull' ? t('pull') : op.direction === 'push' ? t('push') : t('activeOperation')
      if (op.kind === 'auto-sync') return t('autoSyncBadge')
      if (op.kind === 'compare') return t('compare')
      if (op.kind === 'startup-check') return t('startupCheckTitle')
      return String(op.kind || '')
    }

    function lastUsedTimestamp(status) {
      const values = [
        status?.connection?.lastUsedAt,
        status?.lastSync?.at,
        status?.lastAutoSync?.lastRunAt,
        status?.lastAutoSync?.at,
        status?.lastDiff?.at,
        status?.lastStartupCheck?.at,
        Array.isArray(status?.activity) && status.activity[0] ? status.activity[0].at : null,
      ].filter((value) => typeof value === 'number' && value > 0)
      return values.length > 0 ? Math.max(...values) : null
    }

    function ActiveOperationCard({ t, op, cancelling, onCancel }) {
      const elapsed = useElapsed(op.startedAt)
      const total = Number(op.total) || 0
      const processed = Number(op.processed) || 0
      const percent = total > 0 ? Math.min(100, Math.max(2, Math.round((processed / total) * 100))) : op.phase === 'waiting-lock' ? 6 : 30
      const phaseKey = OP_PHASE_KEY[op.phase]
      return h(
        'div',
        { className: 'rws-active-card', role: 'status' },
        h(
          'div',
          { className: 'rws-active-head' },
          h(
            'div',
            { style: { minWidth: 0 } },
            h('div', { className: 'rws-label' }, `${t('activeOperation')} · ${operationKindLabel(t, op)}`),
            h(
              'div',
              { className: 'rws-hint' },
              [
                phaseKey ? t(phaseKey) : op.phase,
                total > 0 ? fill(t('processedOf'), { processed, total }) : null,
                fill(t('elapsed'), { elapsed }),
              ]
                .filter(Boolean)
                .join(' · '),
            ),
          ),
          onCancel
            ? h(
                Btn,
                { small: true, kind: 'danger-outline', onClick: onCancel, disabled: Boolean(cancelling) },
                cancelling ? t('cancelling') : t('cancelOperation'),
              )
            : null,
        ),
        h(
          'div',
          { className: 'rws-progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': percent },
          h('div', { className: 'rws-progress-fill', style: { width: `${percent}%` } }),
        ),
        h('div', { className: 'rws-hint', style: { marginTop: 4 } }, t('activeOperationHint')),
      )
    }

    function ActionRow({ t, action }) {
      const danger = DANGER_ACTIONS.has(action.kind)
      const kindLabel = t(ACTION_KIND_KEY[action.kind] || 'actionSkip')
      const target = action.target === 'local' ? t('targetLocal') : action.target === 'remote' ? t('targetRemote') : ''
      return h(
        'div',
        { className: 'rws-action-row' },
        h(
          'span',
          { className: `rws-action-kind${danger ? ' rws-action-kind-danger' : action.kind === 'skip' ? ' rws-action-kind-warn' : ''}` },
          kindLabel,
        ),
        h('span', { className: 'rws-action-path', title: action.path }, action.path),
        target ? h('span', { className: 'rws-action-meta' }, target) : null,
        typeof action.bytes === 'number' ? h('span', { className: 'rws-action-meta' }, fmtBytes(action.bytes)) : null,
        action.backup ? h('span', { className: 'rws-action-meta' }, t('backupMark')) : null,
      )
    }

    function PlanSummaryCard({ t, title, plan }) {
      if (!plan) return null
      const description = plan.description?.[activeLocaleCode()] || plan.description?.zh || null
      const summary = plan.summary || {}
      const counts = ['create', 'overwrite', 'delete', 'mkdir', 'rmdir', 'skip']
        .map((kind) => [kind, Number(summary[kind]) || 0])
        .filter(([, count]) => count > 0)
      return h(
        'div',
        { className: 'rws-plan-card' },
        h('div', { className: 'rws-label' }, title),
        counts.length
          ? h(
              'div',
              { className: 'rws-stats' },
              counts.map(([kind, count]) =>
                h('span', { key: kind, className: `rws-stat${DANGER_ACTIONS.has(kind) ? ' rws-danger-text' : ''}` }, `${t(ACTION_KIND_KEY[kind])} ${count}`),
              ),
            )
          : h('div', { className: 'rws-hint', style: { marginTop: 6 } }, t('noActionPreview')),
        description && Array.isArray(description.lines)
          ? h(
              'ul',
              { className: 'rws-plan-lines' },
              description.lines.slice(0, 6).map((line, index) => h('li', { key: index }, line)),
            )
          : null,
        summary.bytes ? h('div', { className: 'rws-hint', style: { marginTop: 6 } }, `${t('bytes')}: ${fmtBytes(summary.bytes)}`) : null,
      )
    }

    function PreviewActions({ t, actions, expanded, onToggle }) {
      const list = Array.isArray(actions) ? actions : []
      if (list.length === 0) return null
      const shown = expanded ? list.slice(0, 30) : list.slice(0, 5)
      return h(
        'div',
        null,
        h(
          'div',
          { className: 'rws-btns', style: { marginTop: 8 } },
          h('span', { className: 'rws-label', style: { flex: 1 } }, fill(t('previewActions'), { count: list.length })),
          h(Btn, { small: true, onClick: onToggle }, expanded ? t('previewActionsCollapse') : t('previewActionsToggle')),
        ),
        h(
          'div',
          { className: 'rws-action-list' },
          shown.map((action, index) => h(ActionRow, { key: `${action.kind}:${action.path}:${index}`, t, action })),
        ),
        list.length > 30 ? h('div', { className: 'rws-hint' }, fill(t('previewActionsMore'), { count: list.length - 30 })) : null,
      )
    }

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
      onCancelOperation,
      cancelling,
      busyStartedAt,
      syncTrouble,
      onRecompare,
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
      gitSelection,
      onSelectGitChanges,
      filterText,
      onFilterText,
      kindFilter,
      onKindFilter,
      onBatchPreview,
      onBatchResolve,
      onBatchExclude,
      batchBusy,
      batchProgress,
      batchFailures,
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
      const [previewExpanded, setPreviewExpanded] = useState(false)
      const [warningsOpen, setWarningsOpen] = useState(false)
      const [autoSyncErrorsOpen, setAutoSyncErrorsOpen] = useState(false)
      const [failuresOpen, setFailuresOpen] = useState(false)
      const [batchFailuresOpen, setBatchFailuresOpen] = useState(false)
      const [deleteConfirm, setDeleteConfirm] = useState(false)
      const syncElapsed = useElapsed(syncing ? busyStartedAt : null)
      const compareElapsed = useElapsed(comparing ? busyStartedAt : null)
      useEffect(() => {
        setPreviewExpanded(false)
      }, [preview])
      const visiblePaths = useMemo(() => new Set(visible.map((entry) => entry.path)), [visible])
      const selectedHidden = useMemo(
        () => (selectedPaths || []).filter((path) => !visiblePaths.has(path)).length,
        [selectedPaths, visiblePaths],
      )
      const allVisibleSelected = visible.length > 0 && visible.every((entry) => selectedSet.has(entry.path))
      const activeOps = Array.isArray(status?.active) ? status.active : []
      if (!configured) {
        return h(
          'div',
          { className: 'rws-scroll' },
          h('div', { className: 'rws-banner' }, t('notConfiguredHint')),
          h(Btn, { kind: 'primary', onClick: onGoConfigure }, t('goConfigure')),
        )
      }
      const stats = diff?.stats || (entries.length > 0 ? recountDiffStats(entries, null) : null)
      const selectedCount = (selectedPaths || []).length
      const filtered = Boolean(String(filterText || '').trim() || (kindFilter && kindFilter !== 'all'))
      const filteredHidden = filtered && entries.length > visible.length ? entries.length - visible.length : 0
      const notLoaded = Math.max(0, Number(diff?.truncated) || 0)
      const lastUsed = lastUsedTimestamp(status)
      const healthState = status?.autoSyncHealth?.state || (status?.autoSync ? (status?.watching === false ? 'stopped' : 'active') : 'off')
      const healthKey =
        healthState === 'off' ? 'autoSyncHealthOff' : healthState === 'degraded' ? 'autoSyncHealthDegraded' : healthState === 'stopped' ? 'autoSyncHealthStopped' : 'autoSyncHealthActive'
      const watcherStopped = Boolean(status?.autoSync) && healthState === 'stopped'
      const fmtTime = (value) => (value ? formatDateTime(value) : '—')
      const planActions = Array.isArray(preview?.plan?.actions) ? preview.plan.actions : []
      const previewDescription = preview?.description?.[activeLocaleCode()] || preview?.description?.zh || null
      const previewSummary = preview?.plan?.summary || {}
      const previewCounts = ['create', 'overwrite', 'delete', 'mkdir', 'rmdir', 'skip']
        .map((kind) => [kind, Number(previewSummary[kind]) || 0])
        .filter(([, count]) => count > 0)
      const consequence = preview && !previewDescription ? consequenceLines(t, preview.direction, preview.plan, deleteExtras, backupEnabled) : []
      const autoSync = status?.lastAutoSync || null
      const autoSyncFailures = Array.isArray(autoSync?.failed) ? autoSync.failed : []
      const autoSyncErrors = Array.isArray(autoSync?.errors) ? autoSync.errors : []
      const healthPending = Number(status?.autoSyncHealth?.pendingFiles) || 0
      const healthFailures = Number(status?.autoSyncHealth?.consecutiveFailures) || 0
      const lastSync = status?.lastSync || null
      const syncResultValue = syncResult?.result || null
      const startupCheck = status?.lastStartupCheck || null
      const activity = Array.isArray(status?.activity) ? status.activity : []
      const confirmDisabled = Boolean(syncing) || Boolean(syncTrouble)
      // The status poll may lag a just-started operation by a few seconds; show
      // a local card so elapsed time and cancel are available immediately.
      const localSyncing = Boolean(syncing) && !activeOps.some((op) => op.kind === 'manual-sync')
      const localComparing = Boolean(comparing) && !activeOps.some((op) => op.kind === 'compare')
      const visibleEmpty = visible.length === 0
      return h(
        'div',
        { className: 'rws-scroll' },
        activeOps.map((op) =>
          h(ActiveOperationCard, {
            key: op.id || `${op.kind}:${op.startedAt}`,
            t,
            op,
            cancelling,
            // Pass the exact operation: with an auto-sync batch and a waiting
            // manual sync on screen, a workspace-only cancel used to hit the
            // manual one and leave the batch running.
            onCancel: () => onCancelOperation(op.id),
          }),
        ),
        localSyncing
          ? h(ActiveOperationCard, {
              t,
              op: {
                id: 'local-sync',
                kind: 'manual-sync',
                direction: preview?.direction || null,
                startedAt: busyStartedAt || Date.now(),
                processed: 0,
                total: 0,
                waiting: false,
              },
              cancelling,
              onCancel: () => onCancelOperation(),
            })
          : null,
        localComparing
          ? h(ActiveOperationCard, {
              t,
              op: { id: 'local-compare', kind: 'compare', startedAt: busyStartedAt || Date.now(), processed: 0, total: 0, waiting: false },
              cancelling,
              onCancel: () => onCancelOperation(),
            })
          : null,
        syncTrouble
          ? h(
              'div',
              { className: 'rws-sticky', role: 'alert' },
              h('div', { className: 'rws-label' }, fill(t('syncTrouble'), { message: syncTrouble.message || '' })),
              h('div', { className: 'rws-hint', style: { marginTop: 4 } }, t('syncTroubleHint')),
              h('div', { className: 'rws-btns', style: { marginTop: 8 } }, h(Btn, { small: true, kind: 'primary', onClick: onRecompare }, t('recompare'))),
            )
          : null,
        watcherStopped
          ? h(
              'div',
              { className: 'rws-banner rws-banner-warn' },
              h('div', null, h('div', null, t('watcherStopped')), h('div', { className: 'rws-hint' }, t('watcherStoppedHint'))),
              h('div', { className: 'rws-banner-actions' }, h(Btn, { small: true, onClick: onCompare }, t('recompare'))),
            )
          : null,
        h(
          'div',
          { className: 'rws-stats' },
          h(
            'div',
            { className: 'rws-stat' },
            status?.connection?.connected
              ? `${t('connection')}: ${t('connected')}`
              : lastUsed
                ? `${t('connection')}: ${fill(t('connectionOnDemand'), { time: formatClock(lastUsed) })}`
                : `${t('connection')}: ${t('connectionNeverUsed')}`,
          ),
          h('div', { className: 'rws-stat' }, `${t('autoSyncState')}: ${status?.autoSync ? t('autoSyncOn') : t('autoSyncOff')}`),
          status?.autoSync
            ? h('div', { className: `rws-stat${healthState === 'degraded' || healthState === 'stopped' ? ' rws-warn-text' : ''}` }, t(healthKey))
            : null,
          diff ? h('div', { className: 'rws-stat' }, diff.hasMismatch ? fill(t('mismatch'), { count: diff.total }) : t('inSync')) : null,
          diff?.perf
            ? h('div', { className: 'rws-stat rws-perf' }, fill(t('perfLabel'), { total: diff.perf.totalMs, scan: diff.perf.scanMs, method: diff.perf.remoteMethod }))
            : null,
        ),
        h(
          'div',
          { className: 'rws-btns', style: { margin: '4px 0 10px' } },
          h(
            Btn,
            { kind: 'primary', onClick: onCompare, disabled: comparing || syncing || Boolean(batchBusy) },
            comparing ? `${t('comparing')} ${compareElapsed}` : t('compare'),
          ),
          diff ? h('span', { className: 'rws-hint' }, fill(t('diffAt'), { time: fmtTime(diff.at) })) : null,
          diff ? h('span', { className: 'rws-hint rws-muted-text' }, t('diffLimitNote')) : null,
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
                h('span', { className: 'rws-hint', style: { marginLeft: 8 } }, fill(t('totalEntries'), { count: diff.total || entries.length })),
                h(
                  'span',
                  { className: 'rws-hint', style: { marginLeft: 8 } },
                  `${t('localOnlyDir')} ${stats?.localOnlyDirs || 0} · ${t('remoteOnlyDir')} ${stats?.remoteOnlyDirs || 0} · ${t('kindDirs')} ${(stats?.localOnlyDirs || 0) + (stats?.remoteOnlyDirs || 0)}`,
                ),
              ),
              filtered ? h('div', { className: 'rws-filter-note' }, fill(t('filterScope'), { total: diff.total || entries.length })) : null,
              entries.length > 0 ? h('div', { className: 'rws-hint', style: { margin: '4px 0 2px' } }, t('perFileHint')) : null,
              diff.plans
                ? h(
                    'div',
                    null,
                    h('div', { className: 'rws-label', style: { marginTop: 8 } }, t('planCardsTitle')),
                    h(
                      'div',
                      { className: 'rws-plan-grid' },
                      h(PlanSummaryCard, { t, title: t('planPushTitle'), plan: diff.plans.push }),
                      h(PlanSummaryCard, { t, title: t('planPullTitle'), plan: diff.plans.pull }),
                    ),
                  )
                : null,
              Array.isArray(diff.warnings) && diff.warnings.length > 0
                ? h(
                    'div',
                    { className: 'rws-card' },
                    h(
                      'div',
                      { className: 'rws-btns' },
                      h('div', { className: 'rws-label', style: { flex: 1 } }, fill(t('warningsTitle'), { count: diff.warnings.length })),
                      h(Btn, { small: true, onClick: () => setWarningsOpen((value) => !value) }, warningsOpen ? t('hideDetails') : t('warningsToggle')),
                    ),
                    warningsOpen
                      ? h(
                          'ul',
                          { className: 'rws-preview-list' },
                          diff.warnings.slice(0, 30).map((warning, index) => h('li', { key: index, className: 'rws-warn-text' }, warning)),
                        )
                      : null,
                  )
                : null,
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
                          title: t('selectFilteredHint'),
                        },
                        allVisibleSelected ? t('unselectAllFiltered') : t('selectAllFiltered'),
                      ),
                      h(
                        Btn,
                        {
                          small: true,
                          onClick: onSelectGitChanges,
                          disabled: Boolean(gitSelection?.loading),
                          title: t('selectGitHint'),
                        },
                        gitSelection?.loading ? t('loading') : t('selectGitChanges'),
                      ),
                    ),
                    h('div', { className: 'rws-hint', style: { margin: '0 0 6px' } }, t('selectFilteredHint')),
                    gitSelection?.notice ? h('div', { className: 'rws-hint', style: { margin: '0 0 6px' } }, gitSelection.notice) : null,
                    gitSelection?.error ? h('div', { className: 'rws-hint rws-danger-text', style: { margin: '0 0 6px' } }, gitSelection.error) : null,
                    selectedCount > 0
                      ? h(
                          'div',
                          { className: 'rws-select-bar' },
                          h(
                            'div',
                            { className: 'rws-btns' },
                            h('span', { className: 'rws-label' }, fill(t('selectedCount'), { count: selectedCount })),
                            selectedHidden > 0 ? h('span', { className: 'rws-hint rws-warn-text' }, fill(t('filteredHidden'), { count: selectedHidden })) : null,
                          ),
                          h('div', { className: 'rws-hint', style: { marginTop: 4 } }, t('batchAcceptHint')),
                          h(
                            'div',
                            { className: 'rws-btns', style: { marginTop: 8 } },
                            h(
                              Btn,
                              { small: true, kind: 'primary', onClick: () => onBatchPreview('push'), disabled: Boolean(batchBusy) },
                              t('pushSelected'),
                            ),
                            h(Btn, { small: true, onClick: () => onBatchPreview('pull'), disabled: Boolean(batchBusy) }, t('pullSelected')),
                            h(
                              Btn,
                              { small: true, kind: 'danger-outline', onClick: () => onBatchResolve('push'), disabled: Boolean(batchBusy) },
                              t('acceptLocalSelected'),
                            ),
                            h(
                              Btn,
                              { small: true, kind: 'danger-outline', onClick: () => onBatchResolve('pull'), disabled: Boolean(batchBusy) },
                              t('acceptRemoteSelected'),
                            ),
                            h(
                              Btn,
                              { small: true, kind: 'warn-outline', onClick: onBatchExclude, disabled: Boolean(batchBusy) },
                              batchBusy === 'exclude' ? t('batchWorking') : t('excludeSelected'),
                            ),
                            h(Btn, { small: true, onClick: onClearSelection, disabled: Boolean(batchBusy) }, t('clearSelection')),
                          ),
                          batchProgress
                            ? h(
                                'div',
                                { style: { marginTop: 8 } },
                                h(
                                  'div',
                                  { className: 'rws-hint' },
                                  fill(t('batchAcceptProgress'), {
                                    done: Number(batchProgress.done) || 0,
                                    total: Number(batchProgress.total) || 0,
                                  }),
                                ),
                                h(
                                  'div',
                                  { className: 'rws-progress', role: 'progressbar' },
                                  h('div', {
                                    className: 'rws-progress-fill',
                                    style: {
                                      width: `${
                                        batchProgress.total > 0
                                          ? Math.min(100, Math.round(((Number(batchProgress.done) || 0) / batchProgress.total) * 100))
                                          : 0
                                      }%`,
                                    },
                                  }),
                                ),
                              )
                            : null,
                          Array.isArray(batchFailures) && batchFailures.length > 0
                            ? h(
                                'div',
                                { style: { marginTop: 8 } },
                                h(
                                  'div',
                                  { className: 'rws-btns' },
                                  h('span', { className: 'rws-hint rws-danger-text', style: { flex: 1 } }, fill(t('batchFailures'), { count: batchFailures.length })),
                                  h(
                                    Btn,
                                    { small: true, onClick: () => setBatchFailuresOpen((value) => !value) },
                                    batchFailuresOpen ? t('hideDetails') : t('showDetails'),
                                  ),
                                ),
                                batchFailuresOpen
                                  ? h(
                                      'ul',
                                      { className: 'rws-preview-list' },
                                      batchFailures.slice(0, 100).map((item, index) =>
                                        h('li', { key: index, className: 'rws-danger-text' }, `${item.path}: ${item.message || item.code || ''}`),
                                      ),
                                    )
                                  : null,
                              )
                            : null,
                        )
                      : null,
                    h(
                      'div',
                      { className: 'rws-diff-list' },
                      visibleEmpty
                        ? h('div', { className: 'rws-empty' }, filtered && entries.length > 0 ? t('noFilterMatch') : t('inSync'))
                        : visible.map((entry) => {
                            const dirEntry = isDirEntry(entry)
                            const mismatchEntry = entry.kind === 'type-mismatch'
                            const canView = !dirEntry && !mismatchEntry
                            const checked = selectedSet.has(entry.path)
                            const excluding = excludingPath === entry.path
                            return h(
                              'div',
                              { key: `${entry.kind}:${entry.path}` },
                              h(
                                'div',
                                { className: `rws-diff-item${checked ? ' rws-diff-item-selected' : ''}` },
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
                                    title: mismatchEntry ? `${t('typeMismatchWhy')} ${t('typeMismatchAction')}` : entry.path,
                                    style: canView ? { cursor: 'pointer' } : undefined,
                                    onClick: canView ? () => onOpenFileDiff(entry) : undefined,
                                  },
                                  entry.path,
                                ),
                                h('span', { className: 'rws-diff-size' }, entrySizeLabel(entry)),
                                h(
                                  'span',
                                  { className: 'rws-diff-actions' },
                                  canView ? h(Btn, { small: true, onClick: () => onOpenFileDiff(entry) }, t('viewDiff')) : null,
                                  mismatchEntry
                                    ? h('span', { className: 'rws-hint rws-warn-text', style: { fontSize: 11 } }, t('typeMismatchAction'))
                                    : null,
                                  dirEntry ? h('span', { className: 'rws-hint', style: { fontSize: 11 } }, t('directoryDiff')) : null,
                                  h(
                                    Btn,
                                    { small: true, kind: 'warn-outline', onClick: () => onExclude(entry), disabled: excluding || Boolean(batchBusy) },
                                    excluding ? t('excluding') : mismatchEntry ? t('excludeItem') : dirEntry ? t('excludeDir') : t('excludeItem'),
                                  ),
                                ),
                              ),
                              mismatchEntry
                                ? h(
                                    'div',
                                    { className: 'rws-hint rws-warn-text', style: { padding: '0 10px 5px' } },
                                    `${t('typeMismatchWhy')} ${t('typeMismatchAction')}`,
                                  )
                                : null,
                            )
                          }),
                      filteredHidden > 0 || notLoaded > 0 || (diff.truncated && visibleEmpty)
                        ? h(
                            'div',
                            { className: 'rws-empty' },
                            [
                              filteredHidden > 0 ? fill(t('filteredHidden'), { count: filteredHidden }) : null,
                              notLoaded > 0 ? fill(t('notLoadedHint'), { count: notLoaded }) : null,
                            ]
                              .filter(Boolean)
                              .join(' · '),
                          )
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
                      { className: 'rws-inline', style: { marginTop: 8, alignItems: 'flex-start' } },
                      h('input', {
                        type: 'checkbox',
                        className: 'rws-check',
                        checked: Boolean(deleteExtras),
                        onChange: (event) => {
                          if (event.target.checked) setDeleteConfirm(true)
                          else setDeleteExtras(false)
                        },
                        'aria-label': t('deleteExtras'),
                      }),
                      h(
                        'div',
                        { style: { minWidth: 0 } },
                        h('div', { className: 'rws-hint' }, t('deleteExtrasHint')),
                        h('div', { className: 'rws-hint' }, t('deleteExtrasPushHint')),
                        h('div', { className: 'rws-hint' }, t('deleteExtrasPullHint')),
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
                        { kind: 'danger-outline', onClick: () => onPreview('pull'), disabled: Boolean(syncing) || Boolean(batchBusy) || Boolean(preview) },
                        t('syncAllPull'),
                      ),
                    ),
                    h(ConfirmDialog, {
                      t,
                      spec: deleteConfirm
                        ? {
                            title: t('deleteExtrasConfirmTitle'),
                            body: t('deleteExtrasConfirmBody'),
                            lines: [{ text: backupEnabled ? t('mergeBackupOn') : t('mergeBackupOff'), danger: !backupEnabled }],
                            confirmLabel: t('confirmAction'),
                            danger: true,
                          }
                        : null,
                      onConfirm: () => {
                        setDeleteConfirm(false)
                        setDeleteExtras(true)
                      },
                      onCancel: () => setDeleteConfirm(false),
                      busy: false,
                    }),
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
              previewCounts.length
                ? h(
                    'div',
                    { className: 'rws-stats' },
                    previewCounts.map(([kind, count]) =>
                      h('span', { key: kind, className: `rws-stat${DANGER_ACTIONS.has(kind) ? ' rws-danger-text' : ''}` }, `${t(ACTION_KIND_KEY[kind])} ${count}`),
                    ),
                  )
                : null,
              previewDescription && Array.isArray(previewDescription.lines)
                ? h(
                    'div',
                    null,
                    h('div', { className: 'rws-label', style: { marginTop: 6 } }, t('previewDescription')),
                    h(
                      'ul',
                      { className: 'rws-preview-list' },
                      previewDescription.lines.map((line, index) => h('li', { key: index }, line)),
                    ),
                  )
                : h(
                    'ul',
                    { className: 'rws-preview-list' },
                    consequence.map((line, index) => h('li', { key: index }, line)),
                  ),
              h(PreviewActions, {
                t,
                actions: planActions,
                expanded: previewExpanded,
                onToggle: () => setPreviewExpanded((value) => !value),
              }),
              !previewDescription && !backupEnabled ? h('div', { className: 'rws-hint rws-warn-text' }, t('consequenceNoBackup')) : null,
              h(
                'div',
                { className: 'rws-btns', style: { marginTop: 10 } },
                h(
                  Btn,
                  { kind: 'danger', onClick: onConfirm, disabled: confirmDisabled, title: syncTrouble ? t('staleConfirmDisabled') : undefined },
                  syncing ? `${t('executing')} ${syncElapsed}` : t('confirmSync'),
                ),
                h(Btn, { onClick: onCancelPreview, disabled: Boolean(syncing) }, t('closePreview')),
                syncTrouble ? h('span', { className: 'rws-hint rws-danger-text' }, t('staleConfirmDisabled')) : null,
              ),
              preview.direction === 'pull' ? h('div', { className: 'rws-hint' }, t('deleteExtrasPullHint')) : h('div', { className: 'rws-hint' }, t('deleteExtrasPushHint')),
            )
          : null,
        syncResult
          ? h(
              'div',
              { className: 'rws-card' },
              h('div', { className: 'rws-label' }, t('syncDone')),
              h('div', { className: 'rws-hint', style: { marginTop: 6 } }, fill(t('partialResult'), {
                applied: syncResultValue?.applied ?? 0,
                failed: syncResultValue?.failed?.length || 0,
              })),
              syncResultValue?.aborted ? h('div', { className: 'rws-hint rws-warn-text' }, fill(t('abortedResult'), {
                applied: syncResultValue?.applied ?? 0,
                failed: syncResultValue?.failed?.length || 0,
              })) : null,
              syncResultValue?.failed?.length
                ? h(
                    'div',
                    null,
                    h(
                      'div',
                      { className: 'rws-btns', style: { marginTop: 6 } },
                      h('span', { className: 'rws-hint rws-danger-text', style: { flex: 1 } }, fill(t('batchFailures'), { count: syncResultValue.failed.length })),
                      h(Btn, { small: true, onClick: () => setFailuresOpen((value) => !value) }, failuresOpen ? t('hideDetails') : t('showDetails')),
                    ),
                    failuresOpen
                      ? h(
                          'ul',
                          { className: 'rws-preview-list' },
                          syncResultValue.failed.slice(0, 100).map((item, index) =>
                            h('li', { key: index, className: 'rws-danger-text' }, `${item.path}: ${item.error || item.message || ''}`),
                          ),
                        )
                      : null,
                  )
                : null,
              syncResultValue?.backupDir
                ? h('div', { className: 'rws-hint', style: { marginTop: 6, wordBreak: 'break-all' } }, `${t('backupDir')}: ${syncResultValue.backupDir}`)
                : null,
            )
          : null,
        lastSync
          ? h(
              'div',
              { className: 'rws-card' },
              h(
                'div',
                { className: 'rws-btns' },
                h('div', { className: 'rws-label', style: { flex: 1 } }, t('lastSyncTitle')),
                h('span', { className: 'rws-time' }, fmtTime(lastSync.at)),
              ),
              h(
                'div',
                { className: 'rws-hint', style: { marginTop: 6 } },
                `${lastSync.direction === 'pull' ? t('pull') : t('push')} · ${
                  lastSync.aborted ? t('lastSyncAborted') : lastSync.ok === false || (lastSync.failed && lastSync.failed.length > 0) ? t('lastSyncFailed') : t('lastSyncOk')
                } · ${fill(t('partialResult'), { applied: lastSync.applied ?? 0, failed: lastSync.failed?.length || 0 })}`,
              ),
              lastSync.backupDir ? h('div', { className: 'rws-hint', style: { wordBreak: 'break-all' } }, `${t('backupDir')}: ${lastSync.backupDir}`) : null,
            )
          : null,
        autoSync
          ? h(
              'div',
              { className: 'rws-card' },
              h(
                'div',
                { className: 'rws-btns' },
                h('div', { className: 'rws-label', style: { flex: 1 } }, t('lastAutoSync')),
                autoSync.at ? h('span', { className: 'rws-time' }, fill(t('lastAutoSyncAt'), { time: fmtTime(autoSync.at) })) : null,
              ),
              h(
                'div',
                { className: 'rws-hint', style: { marginTop: 6 } },
                `${t('actionCreate')} ${autoSync.pushed || 0} · ${t('actionDelete')} ${autoSync.deleted || 0} · ${t('actionSkip')} ${autoSync.skipped || 0}`,
              ),
              healthPending > 0 ? h('div', { className: 'rws-hint' }, fill(t('lastAutoSyncPending'), { count: healthPending })) : null,
              Array.isArray(autoSync.pushedFiles) && autoSync.pushedFiles.length > 0
                ? h(
                    'div',
                    { className: 'rws-hint', style: { wordBreak: 'break-all' } },
                    `${t('lastAutoSyncUploaded')}: ${autoSync.pushedFiles.slice(0, 10).join(', ')}${autoSync.pushedFiles.length > 10 ? ` … +${autoSync.pushedFiles.length - 10}` : ''}`,
                  )
                : null,
              Array.isArray(autoSync.deletedFiles) && autoSync.deletedFiles.length > 0
                ? h(
                    'div',
                    { className: 'rws-hint', style: { wordBreak: 'break-all' } },
                    `${t('lastAutoSyncDeleted')}: ${autoSync.deletedFiles.slice(0, 10).join(', ')}${autoSync.deletedFiles.length > 10 ? ` … +${autoSync.deletedFiles.length - 10}` : ''}`,
                  )
                : null,
              status?.autoSyncHealth?.lastError ? h('div', { className: 'rws-hint rws-danger-text' }, status.autoSyncHealth.lastError) : null,
              autoSyncFailures.length > 0 || healthFailures > 0
                ? h(
                    'div',
                    { style: { marginTop: 6 } },
                    h(
                      'div',
                      { className: 'rws-btns' },
                      h(
                        'span',
                        { className: 'rws-hint rws-danger-text', style: { flex: 1 } },
                        fill(t('syncFailedCount'), { count: autoSyncFailures.length || healthFailures }),
                      ),
                      autoSyncErrors.length > 0
                        ? h(Btn, { small: true, onClick: () => setAutoSyncErrorsOpen((value) => !value) }, autoSyncErrorsOpen ? t('hideDetails') : t('lastAutoSyncErrors'))
                        : null,
                    ),
                    autoSyncErrorsOpen
                      ? h(
                          'ul',
                          { className: 'rws-preview-list' },
                          autoSyncErrors.slice(0, 30).map((line, index) => h('li', { key: index, className: 'rws-danger-text' }, line)),
                        )
                      : null,
                  )
                : null,
            )
          : null,
        startupCheck
          ? h(
              'div',
              { className: 'rws-card' },
              h(
                'div',
                { className: 'rws-btns' },
                h('div', { className: 'rws-label', style: { flex: 1 } }, t('startupCheckTitle')),
                h(
                  'span',
                  { className: startupCheck.ok ? 'rws-time' : 'rws-time rws-danger-text' },
                  startupCheck.ok
                    ? fill(t('startupCheckOk'), { compared: startupCheck.comparedEntries || 0 })
                    : startupCheck.cancelled
                      ? t('startupCheckCancelled')
                      : t('startupCheckFailed'),
                ),
              ),
              h(
                'div',
                { className: 'rws-hint', style: { marginTop: 6 } },
                fill(t('startupCheckAt'), { time: fmtTime(startupCheck.at), duration: formatDurationMs(startupCheck.durationMs) }),
              ),
              startupCheck.error ? h('div', { className: 'rws-hint rws-danger-text' }, startupCheck.error) : null,
            )
          : null,
        activity.length
          ? h(
              'div',
              { className: 'rws-card' },
              h('div', { className: 'rws-label' }, t('activity')),
              h(
                'ul',
                { className: 'rws-activity' },
                activity.slice(0, 8).map((item, index) =>
                  h(
                    'li',
                    { key: index },
                    item.at ? h('span', { className: 'rws-time' }, `${formatClock(item.at)} `) : null,
                    item.text,
                  ),
                ),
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
        excludes: ['.git', 'node_modules', '.dsh-remote-sync-backup'],
        autoSync: false,
        autoSyncDeletes: false,
        backup: true,
        allowExec: true,
        manualDeleteExtras: false,
        startupCheck: true,
        backupKeep: 20,
        maxEntries: 20000,
      }
    }

    function workspaceFormFromView(view) {
      const config = view?.config || {}
      const excludes = Array.isArray(config.excludes) ? config.excludes : ['.git', 'node_modules', '.dsh-remote-sync-backup']
      return {
        serverId: config.serverId || view?.server?.id || '',
        remoteDir: config.remoteDir || '',
        excludes,
        autoSync: Boolean(config.autoSync),
        autoSyncDeletes: Boolean(config.autoSyncDeletes),
        backup: config.backup !== false,
        allowExec: config.allowExec !== false,
        manualDeleteExtras: config.manualDeleteExtras === true,
        startupCheck: config.startupCheck !== false,
        backupKeep: clampInt(config.backupKeep, 0, 500, 20),
        maxEntries: clampInt(config.maxEntries, 100, 200000, 20000),
      }
    }

    function workspaceConfigFromForm(form) {
      return {
        serverId: form.serverId,
        remoteDir: form.remoteDir,
        excludes: (form.excludes || []).map((item) => String(item).trim()).filter(Boolean),
        autoSync: Boolean(form.autoSync),
        autoSyncDeletes: Boolean(form.autoSyncDeletes),
        backup: Boolean(form.backup),
        allowExec: Boolean(form.allowExec),
        manualDeleteExtras: Boolean(form.manualDeleteExtras),
        startupCheck: Boolean(form.startupCheck),
        backupKeep: clampInt(form.backupKeep, 0, 500, 20),
        maxEntries: clampInt(form.maxEntries, 100, 200000, 20000),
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

    function RemoteSyncPanel({ t, mode, initialWorkspaceId, initialSessionId, initialTab, onClose }) {
      const initialPrefs = useMemo(() => readUiPrefs(), [])
      const [workspaces, setWorkspaces] = useState([])
      const [workspaceId, setWorkspaceId] = useState(initialWorkspaceId || initialPrefs.workspaceId || '')
      const [view, setView] = useState(null)
      const [form, setForm] = useState(emptyWorkspaceForm)
      const [dirty, setDirty] = useState(false)
      const [tab, setTab] = useState(() => {
        if (['connection', 'servers', 'sync'].includes(initialTab)) return initialTab
        return ['connection', 'servers', 'sync'].includes(initialPrefs.tab) ? initialPrefs.tab : 'connection'
      })
      const [busy, setBusy] = useState('')
      const [busyStartedAt, setBusyStartedAt] = useState(null)
      const [banner, setBanner] = useState(null)
      const [testResult, setTestResult] = useState(null)
      const [testError, setTestError] = useState(null)
      const [status, setStatus] = useState(null)
      const [diff, setDiff] = useState(null)
      const diffRef = useRef(null)
      diffRef.current = diff
      const [preview, setPreview] = useState(null)
      const [previewPaths, setPreviewPaths] = useState([])
      const [syncResult, setSyncResult] = useState(null)
      const [syncTrouble, setSyncTrouble] = useState(null)
      const [cancelling, setCancelling] = useState(false)
      const [browseOpen, setBrowseOpen] = useState(false)
      const [serverEditor, setServerEditor] = useState(emptyServerEditor)
      const [serverTestResult, setServerTestResult] = useState(null)
      const [serverTestError, setServerTestError] = useState(null)
      const [fileDiffOpen, setFileDiffOpen] = useState(false)
      const [fileDiffEntry, setFileDiffEntry] = useState(null)
      const [fileDiffData, setFileDiffData] = useState(null)
      const [fileDiffLoading, setFileDiffLoading] = useState(false)
      const [fileDiffError, setFileDiffError] = useState(null)
      const [fileDiffBusy, setFileDiffBusy] = useState('')
      const [excludingPath, setExcludingPath] = useState('')
      const [selectedPaths, setSelectedPaths] = useState([])
      const [gitSelection, setGitSelection] = useState({ loading: false, notice: null, error: null })
      const [filterText, setFilterText] = useState('')
      const [kindFilter, setKindFilter] = useState('all')
      const [saveState, setSaveState] = useState('idle')
      const [lastSavedAt, setLastSavedAt] = useState(null)
      const [batchBusy, setBatchBusy] = useState('')
      const [batchProgress, setBatchProgress] = useState(null)
      const [batchFailures, setBatchFailures] = useState([])
      const [excludeOrigins, setExcludeOrigins] = useState({})
      const [confirmSpec, setConfirmSpec] = useState(null)
      const mountedRef = useRef(true)
      const autoComparedRef = useRef(new Set())
      const formRef = useRef(form)
      const dirtyRef = useRef(dirty)
      const workspaceIdRef = useRef(workspaceId)
      // Monotonic generation for workspace-scoped async loads: a response that
      // belongs to a previous workspace must never overwrite the current view.
      const viewSeqRef = useRef(0)
      const closeRef = useRef(() => {})
      formRef.current = form
      dirtyRef.current = dirty
      workspaceIdRef.current = workspaceId
      useEffect(() => {
        mountedRef.current = true
        return () => {
          mountedRef.current = false
        }
      }, [])

      const servers = useMemo(() => view?.servers || [], [view])
      const workspace = useMemo(() => workspaces.find((item) => item.id === workspaceId), [workspaces, workspaceId])
      const configured = Boolean(view?.configured)
      const canAutoSave = Boolean(form.serverId && form.remoteDir)
      const canAutoSaveRef = useRef(canAutoSave)
      canAutoSaveRef.current = canAutoSave

      useEffect(() => {
        setBusyStartedAt(busy ? Date.now() : null)
      }, [busy])
      const busyElapsed = useElapsed(busyStartedAt)

      const showError = useCallback(
        (error) => {
          const info = errInfo(error)
          setBanner({ kind: 'error', text: displayError(t, info), code: info.code, details: info.details })
        },
        [t],
      )
      const showOk = useCallback((text) => setBanner({ kind: 'ok', text }), [])
      const showWarn = useCallback(
        (text, actions) => setBanner({ kind: 'warn', text, actions }),
        [],
      )

      // Success banners auto-dismiss after 3s; errors/warnings stay until replaced.
      useEffect(() => {
        if (!banner || banner.kind !== 'ok') return undefined
        const timer = window.setTimeout(() => setBanner((current) => (current === banner ? null : current)), 3000)
        return () => window.clearTimeout(timer)
      }, [banner])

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
      }, [initialWorkspaceId, showError])

      useEffect(() => {
        void loadWorkspaces()
      }, [loadWorkspaces])

      // Resolve a session-only opener (composer dock) to its workspace.
      useEffect(() => {
        if (initialWorkspaceId || !initialSessionId) return undefined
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

      const reloadView = useCallback(
        async (id) => {
          if (!id) return
          const seq = (viewSeqRef.current += 1)
          const isCurrent = () => mountedRef.current && seq === viewSeqRef.current
          setBusy('load')
          setGitSelection({ loading: false, notice: null, error: null })
          try {
            const value = await api(`config?workspaceId=${encodeURIComponent(id)}`)
            if (!isCurrent()) return
            setView(value)
            setForm(workspaceFormFromView(value))
            setDirty(false)
            setTestResult(null)
            setTestError(null)
            setDiff(null)
            setPreview(null)
            setPreviewPaths([])
            setSyncResult(null)
            setSyncTrouble(null)
            setBanner(null)
            setSelectedPaths([])
            setBatchBusy('')
            setBatchProgress(null)
            setBatchFailures([])
            setExcludeOrigins({})
            setSaveState('idle')
            setLastSavedAt(null)
            setConfirmSpec(null)
            setServerEditor((current) => (current.open ? current : emptyServerEditor()))
            setServerTestResult(null)
            setServerTestError(null)
            setFileDiffOpen(false)
            setFileDiffEntry(null)
            setFileDiffData(null)
            setFileDiffError(null)
            setFileDiffBusy('')
            setBrowseOpen(false)
            if (!(value?.servers || []).length) setTab('servers')
            if (value?.config?.excludesTruncated) showWarn(t('excludesTruncated'))
            try {
              const st = await api(`status?workspaceId=${encodeURIComponent(id)}`)
              if (isCurrent()) setStatus(st)
            } catch {
              /* status is advisory */
            }
          } catch (error) {
            if (isCurrent()) showError(error)
          } finally {
            // Only the newest load may clear the spinner: an older request
            // finishing later must not unlock a newer one's busy state.
            if (isCurrent()) setBusy('')
          }
        },
        [showError, showWarn, t],
      )

      useEffect(() => {
        if (workspaceId) void reloadView(workspaceId)
      }, [workspaceId, reloadView])

      useEffect(() => {
        if (workspaceId) writeUiPrefs({ workspaceId })
      }, [workspaceId])

      useEffect(() => {
        writeUiPrefs({ tab })
      }, [tab])

      // The dock/footer can open the panel with a requested tab; if the panel is
      // already open, switch to that tab instead of keeping the old one.
      useEffect(() => {
        if (['connection', 'servers', 'sync'].includes(initialTab)) setTab(initialTab)
      }, [initialTab])

      const hasActiveOperation =
        (Array.isArray(status?.active) && status.active.length > 0) || busy === 'sync' || busy === 'diff'
      const refreshStatus = useCallback(async () => {
        const id = workspaceIdRef.current
        if (!id) return
        try {
          const st = await api(`status?workspaceId=${encodeURIComponent(id)}`)
          if (mountedRef.current && workspaceIdRef.current === id) setStatus(st)
        } catch {
          /* status is advisory */
        }
      }, [])

      // Poll faster while an operation is active so progress/elapsed stays live.
      useEffect(() => {
        if (!workspaceId) return undefined
        if (hasActiveOperation) void refreshStatus()
        const timer = window.setInterval(() => void refreshStatus(), hasActiveOperation ? 5000 : 15000)
        return () => window.clearInterval(timer)
      }, [workspaceId, hasActiveOperation, refreshStatus])

      useEffect(() => {
        const onChanged = () => void refreshStatus()
        window.addEventListener('remote-workspace-sync:changed', onChanged)
        return () => window.removeEventListener('remote-workspace-sync:changed', onChanged)
      }, [refreshStatus])

      const update = (key, value) => {
        setForm((current) => ({ ...current, [key]: value }))
        if (key === 'manualDeleteExtras' || key === 'backup') {
          // These settings change the plan itself, so a preview taken with the
          // previous values must not stay confirmable (D2).
          setPreview(null)
          setPreviewPaths([])
        }
        setDirty(true)
        setSaveState('dirty')
        setTestResult(null)
        setTestError(null)
      }

      const applyServers = (list) => {
        setView((current) => (current ? { ...current, servers: list } : current))
      }

      const saveWorkspace = useCallback(
        async (options = {}) => {
          const silent = options.silent === true
          const formValue = formRef.current
          const id = workspaceIdRef.current
          if (!id) return false
          if (!formValue.serverId) {
            if (!silent) {
              setBanner({ kind: 'error', text: t('chooseServerFirst') })
              setTab('servers')
            }
            return false
          }
          if (!formValue.remoteDir) {
            if (!silent) setBanner({ kind: 'error', text: t('required') })
            return false
          }
          if (silent) setSaveState('saving')
          else setBusy('save')
          try {
            const value = await api('config', {
              method: 'POST',
              body: { workspaceId: id, config: workspaceConfigFromForm(formValue) },
            })
            if (!mountedRef.current) return true
            setView(value)
            setForm(workspaceFormFromView(value))
            setDirty(false)
            setSaveState('saved')
            setLastSavedAt(Date.now())
            if (value?.config?.excludesTruncated) showWarn(t('excludesTruncated'))
            else if (!silent) showOk(t('workspaceSaved'))
            try {
              const st = await api(`status?workspaceId=${encodeURIComponent(id)}`)
              if (mountedRef.current) setStatus(st)
            } catch {
              /* status is advisory */
            }
            if (!silent) await loadWorkspaces()
            notifyChanged()
            return true
          } catch (error) {
            if (mountedRef.current) {
              setSaveState('error')
              if (silent) {
                const info = errInfo(error)
                setBanner({ kind: 'error', text: fill(t('saveFailed'), { message: displayError(t, info) }) })
              } else {
                showError(error)
              }
            }
            return false
          } finally {
            if (mountedRef.current && !silent) setBusy('')
          }
        },
        [loadWorkspaces, showError, showOk, showWarn, t],
      )

      const flushSave = useCallback(async () => {
        if (!dirtyRef.current) return true
        if (!canAutoSaveRef.current) return false
        const saved = await saveWorkspace({ silent: true })
        return saved
      }, [saveWorkspace])

      // Persist workspace settings shortly after any edit so a restart never
      // loses changes the user already made on screen. Only schedule when the
      // form can actually be saved, and never auto-retry a hard failure.
      useEffect(() => {
        if (!dirty || !workspaceId || !canAutoSave || saveState === 'saving' || saveState === 'error') return undefined
        const timer = window.setTimeout(() => {
          void saveWorkspace({ silent: true })
        }, 1200)
        return () => window.clearTimeout(timer)
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [
        dirty,
        workspaceId,
        canAutoSave,
        saveState,
        form.serverId,
        form.remoteDir,
        form.excludes,
        form.autoSync,
        form.autoSyncDeletes,
        form.backup,
        form.allowExec,
        form.manualDeleteExtras,
        form.startupCheck,
        form.backupKeep,
        form.maxEntries,
      ])

      const applyTestOutcome = useCallback(
        (value, serverOnly) => {
          if (!value) return
          if (serverOnly || !value.remoteDir) {
            showOk(t('testOk'))
            return
          }
          if (!value.remoteDirExists) {
            showWarn(t('testOkDirMissing'), [{ label: t('createDir'), onClick: () => void testWorkspace(true) }])
          } else if (!value.canWrite) {
            showWarn(t('testOkNotWritable'))
          } else {
            showOk(t('testOkAll'))
          }
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [showOk, showWarn, t],
      )

      const testWorkspace = async (createRemoteDir = false) => {
        if (!formRef.current.serverId) {
          setBanner({ kind: 'error', text: t('chooseServerFirst') })
          return
        }
        setBusy('test')
        setTestResult(null)
        setTestError(null)
        try {
          const value = await api('test', {
            method: 'POST',
            body: {
              workspaceId: workspaceIdRef.current || undefined,
              serverId: formRef.current.serverId,
              remoteDir: formRef.current.remoteDir,
              createRemoteDir,
            },
          })
          if (!mountedRef.current) return
          setTestResult(value)
          applyTestOutcome(value, false)
        } catch (error) {
          if (!mountedRef.current) return
          setTestError(errInfo(error))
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
            body: { workspaceId: workspaceIdRef.current || undefined, serverId: formRef.current.serverId || undefined },
          })
          showOk(t('trustHost'))
          await testWorkspace()
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBusy('')
        }
      }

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
        if (!workspaceIdRef.current) return
        const id = workspaceIdRef.current
        const seq = viewSeqRef.current
        const isCurrent = () => mountedRef.current && seq === viewSeqRef.current && workspaceIdRef.current === id
        setBusy('diff')
        setPreview(null)
        setPreviewPaths([])
        setSyncResult(null)
        try {
          const value = await api(`diff?workspaceId=${encodeURIComponent(id)}&refresh=1&limit=2000`)
          if (!isCurrent()) return
          setDiff(value)
          setSyncTrouble(null)
          setSelectedPaths((current) => current.filter((path) => (value.entries || []).some((entry) => entry.path === path)))
          setBatchFailures([])
          setBatchProgress(null)
          await refreshStatus()
        } catch (error) {
          if (!isCurrent()) return
          showError(error)
        } finally {
          if (isCurrent()) setBusy('')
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
        const id = workspaceIdRef.current
        if (!id) return
        const seq = viewSeqRef.current
        const isCurrent = () => mountedRef.current && seq === viewSeqRef.current && workspaceIdRef.current === id
        setBusy('preview')
        setSyncResult(null)
        try {
          // Remember the settings this preview was computed with: the confirm
          // step must not silently run a different plan (D2).
          const settings = {
            manualDeleteExtras: Boolean(formRef.current.manualDeleteExtras),
            backup: formRef.current.backup !== false,
          }
          const body = { workspaceId: id, direction, dryRun: true, deleteExtras: settings.manualDeleteExtras }
          if (paths.length > 0) body.paths = paths
          const value = await api('sync', { method: 'POST', body })
          if (isCurrent()) {
            setPreview({ ...value, settings })
            setPreviewPaths(paths)
          }
        } catch (error) {
          if (isCurrent()) showError(error)
        } finally {
          if (isCurrent()) setBusy('')
        }
      }

      const confirmSync = async () => {
        const id = workspaceIdRef.current
        if (!id || !preview || syncTrouble) return
        const currentSettings = {
          manualDeleteExtras: Boolean(formRef.current.manualDeleteExtras),
          backup: formRef.current.backup !== false,
        }
        const previewSettings = preview.settings
        if (
          previewSettings &&
          (previewSettings.manualDeleteExtras !== currentSettings.manualDeleteExtras ||
            previewSettings.backup !== currentSettings.backup)
        ) {
          // The plan was previewed with different settings: require a new preview.
          setPreview(null)
          setPreviewPaths([])
          setBanner({ kind: 'warn', text: t('previewStale') })
          return
        }
        const seq = viewSeqRef.current
        const isCurrent = () => mountedRef.current && seq === viewSeqRef.current && workspaceIdRef.current === id
        setBusy('sync')
        try {
          const body = { workspaceId: id, direction: preview.direction, dryRun: false, deleteExtras: currentSettings.manualDeleteExtras }
          if (previewPaths.length > 0) body.paths = previewPaths
          const value = await api('sync', { method: 'POST', body })
          if (!isCurrent()) return
          const failed = new Set((value.result?.failed || []).map((item) => item.path))
          const appliedPaths = [
            ...new Set((value.plan?.actions || []).filter((action) => action.kind !== 'skip').map((action) => action.path)),
          ].filter((path) => !failed.has(path))
          setSyncResult(value)
          setPreview(null)
          setPreviewPaths([])
          if (value.aborted || value.result?.aborted) {
            // An aborted run may have written only some actions; the Host does
            // not report which ones, so keep the diff and require a fresh
            // comparison before another confirmation (contract F2).
            const applied = Number(value.result?.applied) || 0
            const failedCount = (value.result?.failed || []).length
            setSyncTrouble({ message: fill(t('abortedResult'), { applied, failed: failedCount }), code: 'ABORTED' })
            showWarn(fill(t('abortedResult'), { applied, failed: failedCount }))
          } else {
            setSyncTrouble(null)
            removePathsFromDiff(appliedPaths)
            showOk(t('syncDone'))
          }
          await refreshStatus()
          notifyChanged()
        } catch (error) {
          if (!isCurrent()) return
          const info = errInfo(error)
          setSyncTrouble({ message: displayError(t, info), code: info.code })
          showError(error)
          await refreshStatus()
        } finally {
          if (isCurrent()) setBusy('')
        }
      }

      const cancelOperation = async (operationId) => {
        const id = workspaceIdRef.current
        if (!id || cancelling) return
        setCancelling(true)
        try {
          const body = { workspaceId: id }
          if (typeof operationId === 'string' && operationId && !operationId.startsWith('local-')) body.operationId = operationId
          const value = await api('sync/cancel', { method: 'POST', body })
          if (!mountedRef.current) return
          if (value?.cancelled) showOk(value?.kind === 'auto-sync' ? t('operationCancelledAutoSync') : t('operationCancelled'))
          else showWarn(t('noActiveOperation'))
          await refreshStatus()
          notifyChanged()
        } catch (error) {
          if (mountedRef.current) {
            const info = errInfo(error)
            setBanner({ kind: 'error', text: fill(t('operationCancelFailed'), { message: displayError(t, info) }), code: info.code })
          }
        } finally {
          if (mountedRef.current) setCancelling(false)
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

      const selectGitChanges = async () => {
        if (!workspaceId) return
        const seq = viewSeqRef.current
        setGitSelection({ loading: true, notice: null, error: null })
        try {
          const value = await api(`git-changes?workspaceId=${encodeURIComponent(workspaceId)}`)
          if (!mountedRef.current || seq !== viewSeqRef.current) return
          if (!value?.available) {
            setGitSelection({
              loading: false,
              notice: null,
              error:
                value?.reason === 'NOT_A_GIT_REPO'
                  ? t('gitNotRepo')
                  : fill(t('gitUnavailable'), { message: value?.message || value?.reason || '' }),
            })
            return
          }
          const changed = new Set((value.entries || []).map((entry) => entry.path))
          const entries = Array.isArray(diffRef.current?.entries) ? diffRef.current.entries : []
          const selectable = entries.filter((entry) => changed.has(entry.path)).map((entry) => entry.path)
          setSelectedPaths(selectable)
          setGitSelection({
            loading: false,
            error: null,
            notice:
              selectable.length > 0
                ? fill(t('gitSelected'), { selected: selectable.length, changed: changed.size })
                : fill(t('gitNoDiffSelection'), { count: changed.size }),
          })
        } catch (error) {
          if (!mountedRef.current || seq !== viewSeqRef.current) return
          const info = errInfo(error)
          setGitSelection({ loading: false, notice: null, error: fill(t('gitUnavailable'), { message: displayError(t, info) }) })
        }
      }

      const batchPreview = (direction) => {
        if (selectedPaths.length > 0) void previewSync(direction, selectedPaths)
      }

      const openBatchResolveConfirm = (direction) => {
        if (selectedPaths.length === 0) return
        const entries = diff?.entries || []
        const visibleSet = new Set(
          entries.filter((entry) => {
            const query = String(filterText || '').trim().toLowerCase()
            if (kindFilter && kindFilter !== 'all' && entry.kind !== kindFilter) return false
            if (query && !String(entry.path).toLowerCase().includes(query)) return false
            return true
          }).map((entry) => entry.path),
        )
        const hidden = selectedPaths.filter((path) => !visibleSet.has(path)).length
        const lines = []
        if (hidden > 0) lines.push({ text: fill(t('batchAcceptHidden'), { count: hidden }), danger: false })
        lines.push({ text: form.backup ? t('batchAcceptBackupOn') : t('batchAcceptBackupOff'), danger: !form.backup })
        setConfirmSpec({
          title: t('batchAcceptConfirmTitle'),
          body: direction === 'push'
            ? fill(t('batchAcceptConfirmLocal'), { count: selectedPaths.length })
            : fill(t('batchAcceptConfirmRemote'), { count: selectedPaths.length }),
          lines,
          confirmLabel: direction === 'push' ? t('acceptLocalSelected') : t('acceptRemoteSelected'),
          danger: true,
          onConfirm: () => void batchResolveConfirmed(direction),
        })
      }

      const batchResolveConfirmed = async (direction) => {
        const id = workspaceIdRef.current
        const paths = [...selectedPaths]
        if (!id || paths.length === 0) return
        setBatchBusy(direction)
        setBatchFailures([])
        setBatchProgress({ done: 0, total: paths.length })
        const resolved = []
        const failures = []
        let skipped = 0
        try {
          for (let offset = 0; offset < paths.length; offset += 100) {
            const chunk = paths.slice(offset, offset + 100)
            try {
              const value = await api('resolve-files', {
                method: 'POST',
                body: { workspaceId: id, paths: chunk, direction },
              })
              if (!mountedRef.current) return
              for (const item of value.results || []) resolved.push(item.path)
              for (const item of value.failed || []) failures.push(item)
              if (typeof value.skipped === 'number') skipped += value.skipped
              else if (Array.isArray(value.skipped)) skipped += value.skipped.length
            } catch (error) {
              const info = errInfo(error)
              for (const path of chunk) failures.push({ path, message: displayError(t, info), code: info.code })
            }
            setBatchProgress({ done: Math.min(offset + chunk.length, paths.length), total: paths.length })
          }
          if (!mountedRef.current) return
          removePathsFromDiff(resolved)
          setSelectedPaths((current) => current.filter((path) => !resolved.includes(path)))
          setBatchFailures(failures)
          const parts = [fill(t('batchResolveResult'), { resolved: resolved.length, failed: failures.length })]
          if (skipped > 0) parts.push(fill(t('batchAcceptSkipped'), { count: skipped }))
          if (failures.length > 0) showWarn(parts.join(' · '))
          else showOk(parts.join(' · '))
          setPreview(null)
          setPreviewPaths([])
          await refreshStatus()
          notifyChanged()
        } finally {
          if (mountedRef.current) {
            setBatchBusy('')
            setBatchProgress(null)
          }
        }
      }

      const batchExclude = async () => {
        const id = workspaceIdRef.current
        if (!id || selectedPaths.length === 0) return
        const entries = (diff?.entries || []).filter((entry) => selectedPaths.includes(entry.path))
        const items = entries.map((entry) => ({ path: entry.path, kind: isDirEntry(entry) ? 'dir' : 'file' }))
        if (items.length === 0) return
        setBatchBusy('exclude')
        try {
          const value = await api('exclude', {
            method: 'POST',
            body: { workspaceId: id, paths: items },
          })
          if (!mountedRef.current) return
          const excludes = value?.excludes || []
          setForm((current) => ({ ...current, excludes }))
          setView((current) => (current ? { ...current, config: { ...current.config, excludes } } : current))
          setExcludeOrigins((current) => {
            const next = { ...current }
            for (const item of items) {
              next[item.path] = 'row'
              if (item.kind === 'dir') next[`${item.path}/**`] = 'row'
            }
            return next
          })
          removeExcludedFromDiff(value?.excluded || [])
          setSelectedPaths([])
          setPreview(null)
          setPreviewPaths([])
          showOk(fill(t('excludedSelectedDone'), { count: (value?.excluded || []).length }))
          if (value?.excludesTruncated) showWarn(t('excludesTruncated'))
          notifyChanged()
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBatchBusy('')
        }
      }

      const openFileDiff = async (entry) => {
        const id = workspaceIdRef.current
        if (!id) return
        setFileDiffEntry(entry)
        setFileDiffOpen(true)
        setFileDiffData(null)
        setFileDiffError(null)
        setFileDiffLoading(true)
        try {
          const value = await api(`file-diff?workspaceId=${encodeURIComponent(id)}&path=${encodeURIComponent(entry.path)}`)
          if (mountedRef.current && workspaceIdRef.current === id) setFileDiffData(value)
        } catch (error) {
          if (mountedRef.current && workspaceIdRef.current === id) setFileDiffError(errInfo(error))
        } finally {
          if (mountedRef.current && workspaceIdRef.current === id) setFileDiffLoading(false)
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
        const id = workspaceIdRef.current
        if (!id || !fileDiffEntry) return
        setFileDiffBusy(direction)
        try {
          const value = await api('resolve-file', {
            method: 'POST',
            body: { workspaceId: id, path: fileDiffEntry.path, direction },
          })
          if (!mountedRef.current) return
          const resolvedPath = fileDiffEntry.path
          closeFileDiff()
          removePathsFromDiff([resolvedPath])
          const label = resolveActionLabel(t, value?.action)
          showOk(label ? `${t('resolveDone')} · ${label}` : t('resolveDone'))
          setPreview(null)
          setPreviewPaths([])
          await refreshStatus()
          notifyChanged()
        } catch (error) {
          if (mountedRef.current) setFileDiffError(errInfo(error))
        } finally {
          if (mountedRef.current) setFileDiffBusy('')
        }
      }

      const mergeFileEntry = async (content, applyTo) => {
        const id = workspaceIdRef.current
        if (!id || !fileDiffEntry || typeof content !== 'string') return
        setFileDiffBusy('merge')
        try {
          const value = await api('merge-file', {
            method: 'POST',
            body: { workspaceId: id, path: fileDiffEntry.path, content, applyTo },
          })
          if (!mountedRef.current) return
          const mergedPath = fileDiffEntry.path
          closeFileDiff()
          if ((value?.applyTo || applyTo) === 'both') removePathsFromDiff([mergedPath])
          showOk(`${t('mergeApplied')} · ${applyToLabel(t, value?.applyTo || applyTo)}`)
          setPreview(null)
          setPreviewPaths([])
          await refreshStatus()
          notifyChanged()
        } catch (error) {
          if (mountedRef.current) setFileDiffError(errInfo(error))
        } finally {
          if (mountedRef.current) setFileDiffBusy('')
        }
      }

      const excludeEntry = async (entry) => {
        const id = workspaceIdRef.current
        if (!id || !entry) return
        setExcludingPath(entry.path)
        try {
          const value = await api('exclude', {
            method: 'POST',
            body: { workspaceId: id, paths: [{ path: entry.path, kind: isDirEntry(entry) ? 'dir' : 'file' }] },
          })
          if (!mountedRef.current) return
          const excludes = value?.excludes || []
          setForm((current) => ({ ...current, excludes }))
          setView((current) => (current ? { ...current, config: { ...current.config, excludes } } : current))
          setExcludeOrigins((current) => {
            const next = { ...current, [entry.path]: 'row' }
            if (isDirEntry(entry)) next[`${entry.path}/**`] = 'row'
            return next
          })
          if (fileDiffOpen && fileDiffEntry?.path === entry.path) closeFileDiff()
          removeExcludedFromDiff(value?.excluded || [entry.path])
          showOk(t('excludedItem'))
          setPreview(null)
          setPreviewPaths([])
          if (value?.excludesTruncated) showWarn(t('excludesTruncated'))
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

      const importGitignore = async () => {
        const id = workspaceIdRef.current
        if (!id) return
        setBusy('gitignore')
        try {
          const value = await api(`gitignore?workspaceId=${encodeURIComponent(id)}`)
          if (!mountedRef.current) return
          if (!value?.exists) {
            showWarn(t('gitignoreMissing'))
            return
          }
          const current = (formRef.current.excludes || []).map(normalizeExcludeValue)
          const incoming = [...new Set((value.patterns || []).map(normalizeExcludeValue).filter(Boolean))]
          const additions = incoming.filter((rule) => !current.includes(rule))
          const skipped = Array.isArray(value.skipped) ? value.skipped.length : 0
          if (additions.length === 0) {
            showOk(t('gitignoreNoneToAdd'))
            return
          }
          const lines = additions.slice(0, 100).map((rule) => ({ text: rule, danger: false }))
          setConfirmSpec({
            title: t('gitignoreTitle'),
            body: fill(t('gitignorePatterns'), { count: additions.length }),
            lines,
            hint: skipped > 0 ? fill(t('gitignoreSkipped'), { count: skipped }) : undefined,
            confirmLabel: t('importGitignore'),
            danger: false,
            onConfirm: () => {
              const latest = (formRef.current.excludes || []).map(normalizeExcludeValue)
              const merged = [...latest]
              for (const rule of additions) if (!merged.includes(rule)) merged.push(rule)
              if (merged.length > 200) merged.length = 200
              setExcludeOrigins((current) => {
                const next = { ...current }
                for (const rule of additions) next[rule] = 'gitignore'
                return next
              })
              update('excludes', merged)
              showOk(fill(t('gitignoreMerged'), { count: additions.length }))
            },
          })
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBusy('')
        }
      }

      const newServer = () => {
        setServerEditor({ ...emptyServerEditor(), open: true })
        setServerTestResult(null)
        setServerTestError(null)
        setBanner(null)
      }

      const editServer = (server) => {
        setServerEditor(serverEditorFor(server))
        setServerTestResult(null)
        setServerTestError(null)
        setBanner(null)
      }

      const changeServerField = (key, value) => {
        setServerEditor((current) => ({
          ...current,
          dirty: true,
          form: { ...current.form, [key]: value },
        }))
        setServerTestResult(null)
        setServerTestError(null)
      }

      const cancelServerEditor = () => {
        setServerEditor(emptyServerEditor())
        setServerTestResult(null)
        setServerTestError(null)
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
          setServerTestError(null)
          setForm((current) => ({ ...current, serverId: value.server.id }))
          setDirty(true)
          setSaveState('dirty')
          setTab('connection')
          showOk(value.duplicate ? t('serverDuplicate') : t('serverSaved'))
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBusy('')
        }
      }

      const deleteServerConfirmed = async (server) => {
        setBusy('deleteServer')
        try {
          const value = await api('servers/delete', { method: 'POST', body: { serverId: server.id } })
          if (!mountedRef.current) return
          applyServers(value.servers || [])
          if (formRef.current.serverId === server.id) {
            setForm((current) => ({ ...current, serverId: '' }))
            setDirty(true)
            setSaveState('dirty')
          }
          showOk(t('serverDeleted'))
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBusy('')
        }
      }

      const requestDeleteServer = (server) => {
        setConfirmSpec({
          title: t('serverDeleteConfirmTitle'),
          body: fill(t('serverDeleteConfirmBody'), { name: server.label || server.name || server.id }),
          lines: [{ text: `${server.username}@${server.host}:${server.port}`, danger: false }],
          confirmLabel: t('deleteConfirm'),
          danger: true,
          onConfirm: () => void deleteServerConfirmed(server),
        })
      }

      const testServerDraft = async () => {
        const editorForm = serverEditor.form
        if (!editorForm.host || !editorForm.username) {
          setBanner({ kind: 'error', text: t('serverRequired') })
          return
        }
        setBusy('testServer')
        setServerTestResult(null)
        setServerTestError(null)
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
          applyTestOutcome(value, true)
        } catch (error) {
          if (!mountedRef.current) return
          setServerTestError(errInfo(error))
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
          showOk(t('trustHost'))
          await testServerDraft()
        } catch (error) {
          showError(error)
        } finally {
          if (mountedRef.current) setBusy('')
        }
      }

      const openBrowse = () => setBrowseOpen(true)

      const doReload = async () => {
        await loadWorkspaces()
        if (workspaceIdRef.current) await reloadView(workspaceIdRef.current)
      }

      const requestReload = () => {
        if (dirtyRef.current) {
          setConfirmSpec({
            title: t('refreshConfirmTitle'),
            body: t('refreshConfirmBody'),
            confirmLabel: t('refreshConfirm'),
            danger: true,
            onConfirm: () => void doReload(),
          })
          return
        }
        void doReload()
      }

      const switchWorkspace = (nextId) => {
        // Invalidate every in-flight workspace-scoped request and drop the
        // previous workspace's derived state so nothing leaks across (D1).
        viewSeqRef.current += 1
        setWorkspaceId(nextId)
        setTab('connection')
        setServerEditor(emptyServerEditor())
        setServerTestResult(null)
        setServerTestError(null)
        setSelectedPaths([])
        setGitSelection({ loading: false, notice: null, error: null })
        setDiff(null)
        setPreview(null)
        setPreviewPaths([])
        setSyncResult(null)
        setSyncTrouble(null)
        setBanner(null)
        setBatchBusy('')
        setBatchProgress(null)
        setBatchFailures([])
        setFileDiffOpen(false)
        setFileDiffEntry(null)
        setFileDiffData(null)
        setFileDiffError(null)
        setFileDiffBusy('')
        setBrowseOpen(false)
        setConfirmSpec(null)
      }

      const requestWorkspaceChange = async (nextId) => {
        if (!nextId || nextId === workspaceIdRef.current) return
        const saved = await flushSave()
        if (saved) {
          switchWorkspace(nextId)
          return
        }
        setConfirmSpec({
          title: t('unsavedTitle'),
          body: t('unsavedBody'),
          confirmLabel: t('discardChanges'),
          danger: true,
          onConfirm: () => switchWorkspace(nextId),
        })
      }

      const requestClose = useCallback(async () => {
        const saved = await flushSave()
        if (saved) {
          store.close()
          return
        }
        setConfirmSpec({
          title: t('unsavedTitle'),
          body: t('unsavedBody'),
          confirmLabel: t('discardChanges'),
          danger: true,
          onConfirm: () => store.close(),
        })
      }, [flushSave, t])
      closeRef.current = requestClose
      useEffect(() => {
        if (mode !== 'modal') return undefined
        return registerCloseGuard(() => void closeRef.current())
      }, [mode])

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
          h(Btn, { small: true, onClick: requestReload }, t('refreshConfig')),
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
                onChange: (event) => void requestWorkspaceChange(event.target.value),
                'aria-label': t('selectWorkspace'),
              },
              workspaces.map((item) =>
                h(
                  'option',
                  { key: item.id, value: item.id },
                  `${item.title || item.path}${item.configured ? ` · ${t('configured')}` : ''}${item.autoSync ? ` · ${t('autoSyncBadge')}` : ''}`,
                ),
              ),
            ),
        h('span', { className: 'rws-path', title: workspace?.path || view?.workspacePath || '' }, workspace?.path || view?.workspacePath || ''),
        h('span', { className: 'rws-hint', style: { flex: '0 0 auto' } }, configured ? t('configured') : t('notConfigured')),
      )

      const steps = [
        {
          key: 'servers',
          label: t('stepServers'),
          done: servers.length > 0,
          active: tab === 'servers',
          hint: servers.length > 0 ? '' : t('stepNoServer'),
          onClick: () => setTab('servers'),
        },
        {
          key: 'remote',
          label: t('stepRemoteDir'),
          done: configured || Boolean(form.serverId && form.remoteDir && !dirty),
          active: tab === 'connection' && servers.length > 0,
          hint: configured ? '' : t('stepNoRemoteDir'),
          onClick: () => setTab('connection'),
        },
        {
          key: 'sync',
          label: t('stepSync'),
          done: Boolean(diff && !diff.hasMismatch),
          active: tab === 'sync',
          hint: configured ? t('stepReady') : t('stepNoRemoteDir'),
          onClick: () => setTab('sync'),
        },
      ]
      const stepsRow = h(
        'div',
        { className: 'rws-steps' },
        steps.map((step, index) =>
          h(
            'button',
            {
              key: step.key,
              type: 'button',
              className: `rws-step${step.done ? ' rws-step-done' : ''}${step.active ? ' rws-step-active' : ''}`,
              onClick: step.onClick,
              title: step.hint || step.label,
              'aria-current': step.active ? 'step' : undefined,
            },
            h('span', { className: 'rws-step-index', 'aria-hidden': true }, step.done ? '✓' : String(index + 1)),
            h('span', null, step.label),
          ),
        ),
      )
      const saveStateText =
        saveState === 'saving'
          ? t('globalSaving')
          : saveState === 'error'
            ? t('globalSaveError')
            : saveState === 'saved'
              ? fill(t('globalSaved'), { time: formatClock(lastSavedAt) })
              : dirty
                ? t('globalDirty')
                : ''
      const saveStateClass =
        saveState === 'error'
          ? 'rws-save-state rws-save-state-error'
          : saveState === 'saved'
            ? 'rws-save-state rws-save-state-ok'
            : 'rws-save-state'

      const TAB_ORDER = ['connection', 'servers', 'sync']
      const onTabKeyDown = (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const index = TAB_ORDER.indexOf(tab)
        let next = index
        if (event.key === 'ArrowLeft') next = (index - 1 + TAB_ORDER.length) % TAB_ORDER.length
        else if (event.key === 'ArrowRight') next = (index + 1) % TAB_ORDER.length
        else if (event.key === 'Home') next = 0
        else next = TAB_ORDER.length - 1
        setTab(TAB_ORDER[next])
        const node = event.currentTarget.querySelectorAll('[role="tab"]')[next]
        if (node) node.focus()
      }
      const tabButton = (key, label) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            id: `rws-tab-${key}`,
            'aria-selected': tab === key,
            'aria-controls': `rws-tabpanel-${key}`,
            tabIndex: tab === key ? 0 : -1,
            className: `rws-tab${tab === key ? ' rws-tab-active' : ''}`,
            onClick: () => setTab(key),
          },
          label,
        )

      const tabs = h(
        'div',
        { className: 'rws-tabs', role: 'tablist', onKeyDown: onTabKeyDown },
        tabButton('connection', t('tabConnection')),
        tabButton('servers', servers.length ? `${t('tabServers')} (${servers.length})` : t('tabServers')),
        tabButton('sync', t('tabSync')),
      )

      const activeTrust = tab === 'servers' ? trustServer : trustWorkspace
      const trustBusy = busy === 'trust'

      const confirmNode = h(ConfirmDialog, {
        t,
        spec: confirmSpec,
        onConfirm: () => {
          const action = confirmSpec?.onConfirm
          setConfirmSpec(null)
          if (action) action()
        },
        onCancel: () => setConfirmSpec(null),
        busy: false,
      })

      const body = h(
        'div',
        { className: 'rws-page', style: mode === 'settings' ? { height: '100%' } : undefined },
        header,
        workspaceRow,
        h(
          'div',
          { className: 'rws-btns', style: { justifyContent: 'space-between', margin: '6px 0 2px' } },
          stepsRow,
          saveStateText ? h('span', { className: saveStateClass }, saveStateText) : null,
        ),
        busy === 'load' ? h('div', { className: 'rws-empty' }, t('loading')) : null,
        busy !== 'load'
          ? [
              tabs,
              h(Banner, { info: banner, t, onTrust: activeTrust, trustBusy }),
              h(
                'div',
                {
                  className: 'rws-section',
                  role: 'tabpanel',
                  id: `rws-tabpanel-${tab}`,
                  'aria-labelledby': `rws-tab-${tab}`,
                },
                tab === 'connection'
                  ? h(WorkspaceView, {
                      key: `connection:${workspaceId}`,
                      t,
                      form,
                      update,
                      view,
                      servers,
                      busy,
                      testing: busy === 'test',
                      testingElapsed: busy === 'test' ? busyElapsed : '',
                      testResult,
                      testError,
                      onTest: () => void testWorkspace(false),
                      onRetryTest: () => void testWorkspace(false),
                      onCreateDir: () => void testWorkspace(true),
                      onSave: () => void saveWorkspace(),
                      onBrowse: openBrowse,
                      dirty,
                      onManageServers: () => setTab('servers'),
                      onAddServer: () => {
                        setTab('servers')
                        newServer()
                      },
                      onTrust: trustWorkspace,
                      trustBusy,
                      saveState,
                      lastSavedAt,
                      storage: view?.storage,
                      onImportGitignore: () => void importGitignore(),
                      canAutoSave,
                      excludeOrigins,
                    })
                  : tab === 'servers'
                    ? h(ServersView, {
                        key: `servers:${workspaceId}`,
                        t,
                        servers,
                        editor: serverEditor,
                        busy,
                        testingElapsed: busy === 'testServer' ? busyElapsed : '',
                        testResult: serverTestResult,
                        testError: serverTestError,
                        onNew: newServer,
                        onEdit: editServer,
                        onDelete: requestDeleteServer,
                        onChange: changeServerField,
                        onSave: () => void saveServer(),
                        onTest: () => void testServerDraft(),
                        onRetest: () => void testServerDraft(),
                        onCancel: () => {
                          if (serverEditor.dirty) {
                            setConfirmSpec({
                              title: t('unsavedTitle'),
                              body: t('unsavedBody'),
                              confirmLabel: t('discardChanges'),
                              danger: true,
                              onConfirm: cancelServerEditor,
                            })
                          } else {
                            cancelServerEditor()
                          }
                        },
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
                        onCancelPreview: () => {
                          setPreview(null)
                          setPreviewPaths([])
                        },
                        onCancelOperation: (operationId) => void cancelOperation(operationId),
                        cancelling,
                        busyStartedAt,
                        syncTrouble,
                        onRecompare: () => void compare(),
                        syncResult,
                        deleteExtras: Boolean(form.manualDeleteExtras),
                        setDeleteExtras: (value) => update('manualDeleteExtras', value),
                        backupEnabled: Boolean(form.backup),
                        dirty,
                        onOpenFileDiff: (entry) => void openFileDiff(entry),
                        onExclude: (entry) => void excludeEntry(entry),
                        excludingPath,
                        selectedPaths,
                        onToggleSelected: toggleSelected,
                        onSelectVisible: selectVisible,
                        onClearSelection: clearSelection,
                        gitSelection,
                        onSelectGitChanges: () => void selectGitChanges(),
                        filterText,
                        onFilterText: setFilterText,
                        kindFilter,
                        onKindFilter: setKindFilter,
                        onBatchPreview: batchPreview,
                        onBatchResolve: openBatchResolveConfirm,
                        onBatchExclude: () => void batchExclude(),
                        batchBusy,
                        batchProgress,
                        batchFailures,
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
              backupEnabled: Boolean(form.backup),
              onResolve: (direction) => void resolveFileEntry(direction),
              onExclude: (entry) => void excludeEntry(entry),
              onApplyMerge: (content, applyTo) => void mergeFileEntry(content, applyTo),
              onClose: closeFileDiff,
            })
          : null,
        confirmNode,
      )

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
          onClick: () => store.open({ workspaceId: undefined, sessionId: undefined, tab: 'connection' }),
        },
        h('span', { className: 'rws-footer-icon' }, h(Icon, { size: 18 })),
        wide ? h('span', null, t('footerLabel')) : null,
      )
    }

    function DockPill(props) {
      const t = props.t
      const sessionId = props.sessionId
      const [state, setState] = useState({ loading: true, status: null, error: null })
      const status = state.status
      const active = Array.isArray(status?.active) ? status.active : []
      const writeActive = active.find((item) => item.kind === 'manual-sync' || item.kind === 'auto-sync') || null
      const compareActive = active.find((item) => item.kind === 'compare' || item.kind === 'startup-check') || null
      const hasActive = active.length > 0
      const elapsed = useElapsed(writeActive?.startedAt || compareActive?.startedAt || null)
      // `autoSyncHealth.state` is the authoritative v1.1 signal; fall back to the
      // older `watching` flag so a Host without the health view still warns.
      const autoSyncHealthState =
        status?.autoSyncHealth?.state || (status?.autoSync ? (status?.watching === false ? 'stopped' : null) : null)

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
        const interval = hasActive ? 5000 : 15000
        const timer = window.setInterval(() => void load(), interval)
        const onChanged = () => void load()
        window.addEventListener('remote-workspace-sync:changed', onChanged)
        return () => {
          disposed = true
          controller?.abort()
          window.clearInterval(timer)
          window.removeEventListener('remote-workspace-sync:changed', onChanged)
        }
      }, [sessionId, hasActive])

      let text = t('dockError')
      let dotClass = 'rws-dock-dot'
      if (!status) {
        text = state.loading ? t('dockLoading') : t('dockError')
      } else if (!status.configured) {
        text = t('dockUnconfigured')
      } else if (writeActive) {
        text = fill(t('dockSyncing'), { elapsed: elapsed || '00:00' })
        dotClass = 'rws-dock-dot rws-dock-dot-busy'
      } else if (compareActive) {
        text = fill(t('dockComparing'), { elapsed: elapsed || '00:00' })
        dotClass = 'rws-dock-dot rws-dock-dot-busy'
      } else if (autoSyncHealthState === 'degraded') {
        const failures =
          Number(status.autoSyncHealth.consecutiveFailures) ||
          (Array.isArray(status.lastAutoSync?.failed) ? status.lastAutoSync.failed.length : 0) ||
          0
        text = fill(t('dockAutoSyncFailed'), { count: failures })
        dotClass = 'rws-dock-dot'
      } else if (autoSyncHealthState === 'stopped') {
        // Auto-sync is enabled but the watcher is not running (startup failed
        // or unavailable): keep the warn dot instead of claiming "auto-sync on".
        text = t('dockAutoSyncStopped')
        dotClass = 'rws-dock-dot'
      } else if (status.lastStartupCheck && status.lastStartupCheck.ok === false) {
        text = t('dockStartupFailed')
      } else if (status.lastDiff?.mismatch) {
        text = fill(t('dockMismatch'), { count: status.lastDiff.total })
      } else if (status.autoSync) {
        text = t('dockAutoSyncOn')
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
          title: `${t('footerTitle')} · ${t('dockRetryHint')}`,
          onClick: () =>
            store.open({
              workspaceId: status?.workspaceId,
              sessionId,
              tab: status?.configured ? 'sync' : 'connection',
            }),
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
      useDialogFocus(panelRef, Boolean(state.open && portalReady), requestPanelClose, {
        childSelector: '[data-rws-child-dialog="true"]',
      })
      if (!state.open || !portalReady) return null
      const close = requestPanelClose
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
            'data-rws-panel': 'true',
          },
          h(RemoteSyncPanel, {
            t,
            mode: 'modal',
            initialWorkspaceId: state.workspaceId,
            initialSessionId: state.sessionId,
            initialTab: state.tab,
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
        moduleLocale = ctx.locale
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

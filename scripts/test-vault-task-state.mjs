// 阶段 A（2026-08-17）跨轮任务状态机回归：对应交接手册 §10 的可脚本化场景。
// 状态推进只认本机真实工具事件，不认模型措辞——这是修复「回答了但没干活」的核心。
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'

const bundled = await build({
  entryPoints: ['src/vault-agent-core.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})
const source = bundled.outputFiles[0].text
const core = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)

const NOW = 1_700_000_000_000
const newTask = (overrides = {}) => ({
  id: 'task-1',
  goal: '小B有几次咨询，帮我补进她的客户档案',
  intent: 'organize',
  stage: 'searching',
  candidatePaths: [],
  sourcePaths: [],
  createdAt: NOW,
  updatedAt: NOW,
  ...overrides,
})

console.log('[test-vault-task-state]')

// ── 1. reducer 阶段推进 ──
{
  let task = newTask()
  task = core.advanceVaultTask(task, { type: 'search', candidatePaths: ['02_Wiki/客户档案/小B.md', '01_Raw/小B咨询1.md'] }, NOW + 1)
  assert.equal(task.stage, 'searched')
  assert.equal(task.candidatePaths.length, 2)
  task = core.advanceVaultTask(task, { type: 'read', snapshot: { path: '01_Raw/小B咨询1.md', mtime: 1, size: 100 }, isTarget: false }, NOW + 2)
  assert.equal(task.stage, 'source_read')
  task = core.advanceVaultTask(task, { type: 'read', snapshot: { path: '02_Wiki/客户档案/小B.md', mtime: 2, size: 200 }, isTarget: true }, NOW + 3)
  assert.equal(task.stage, 'target_read')
  assert.equal(task.targetPath, '02_Wiki/客户档案/小B.md')
  task = core.advanceVaultTask(task, { type: 'previewed', targetPath: '02_Wiki/客户档案/小B.md' }, NOW + 4)
  assert.equal(task.stage, 'previewed')
  // 阶段只进不退：后续搜索不把 previewed 打回 searched
  task = core.advanceVaultTask(task, { type: 'search', candidatePaths: ['x.md'] }, NOW + 5)
  assert.equal(task.stage, 'previewed')
  console.log('  ✓ 1. reducer 按工具事件单向推进阶段')
}

// ── 2. 写入流程结构化判定：搜到不读 → 拦截（手册场景 6）──
{
  const searchedOnly = newTask({ stage: 'searched', candidatePaths: ['02_Wiki/客户档案/小B.md'] })
  assert.equal(core.vaultWriteFlowRetryReason(searchedOnly, 'organize', false, false), 'stalled_write_flow')
  const synthesisReady = newTask({
    stage: 'source_read',
    sourcePaths: [{ path: '01_Raw/小B咨询1.md', mtime: 1, size: 100 }],
  })
  assert.equal(
    core.vaultWriteFlowRetryReason(synthesisReady, 'organize', false, false),
    'deferred_answer',
    '已读来源、尚无现有目标时应继续批读或新建，不得反复要求读不存在的目标原文',
  )
  const targetRead = newTask({ stage: 'target_read', targetPath: '02_Wiki/客户档案/小B.md' })
  assert.equal(core.vaultWriteFlowRetryReason(targetRead, 'organize', false, false), undefined)
  // 没有任务对象也没有工具调用 → missing_tool_use（手册场景 5）
  assert.equal(core.vaultWriteFlowRetryReason(null, 'organize', false, false), 'missing_tool_use')
  // 有方案卡 / 有工具调用 → 合法
  assert.equal(core.vaultWriteFlowRetryReason(searchedOnly, 'organize', true, false), undefined)
  assert.equal(core.vaultWriteFlowRetryReason(searchedOnly, 'organize', false, true), undefined)
  // 只读意图不受写入流程约束
  assert.equal(core.vaultWriteFlowRetryReason(searchedOnly, 'answer', false, false), undefined)
  console.log('  ✓ 2. 搜到目标不读原文不能收尾；三种合法终态放行')
}

// ── 3. intent 单向升级 + 拒绝写入护栏（手册场景 7）──
{
  const q = '小B有几次咨询，帮我补进她的客户档案'
  assert.equal(core.upgradeVaultIntent('auto', { question: q, sawPlan: true, pendingTask: null }), 'organize')
  assert.equal(core.upgradeVaultIntent('organize', { question: '随便聊聊', sawPlan: false, pendingTask: null }), 'organize')
  // 用户明确只读：即使模型越权产出方案也不升级
  assert.equal(
    core.upgradeVaultIntent('auto', { question: '只总结小B最近两次咨询，不要改任何文件', sawPlan: true, pendingTask: null }),
    'auto',
  )
  // 承接 organize 旧任务 → 升级
  assert.equal(
    core.upgradeVaultIntent('auto', { question: '对', sawPlan: false, pendingTask: newTask() }),
    'organize',
  )
  console.log('  ✓ 3. intent 单向升级；「不要修改」永不升级')
}

// ── 4. 短确认承接 vs 新话题（手册场景 3/9）──
{
  for (const text of ['对', '继续', '嗯嗯', '好的', '就这样吧', '对，继续', 'ok', '确认']) {
    assert.equal(core.isVaultTaskContinuation(text), true, `应视为承接：${text}`)
  }
  for (const text of ['帮我想三个课程标题', '另外帮我看下上周的直播数据', '小C的档案在哪里']) {
    assert.equal(core.isVaultTaskContinuation(text), false, `不应视为承接：${text}`)
  }
  console.log('  ✓ 4. 「对/继续」承接旧任务；新话题不硬塞旧目标')
}

// ── 5. 删除工具结果豁免：有搜索结果仍拦「已写入」谎报（手册场景 5/6 文字层）──
{
  assert.equal(
    core.vaultAutoAnswerRetryReason('我已经帮你写入到小B的客户档案了。', true),
    'missing_tool_use',
  )
  // 有工具结果时的正常回答不误伤
  assert.equal(
    core.vaultAutoAnswerRetryReason('根据档案记录，小B一共有 2 次咨询。', true),
    undefined,
  )
  // 无工具结果时的旧护栏仍在
  assert.equal(
    core.vaultAutoAnswerRetryReason('我已经搜索了你的 Vault，没有发现相关文件。', false),
    'missing_tool_use',
  )
  console.log('  ✓ 5. 工具结果不再买断豁免；谎称已写入必拦')
}

// ── 6. 云端工具轮标记 ──
{
  assert.equal(core.isCloudToolsTurnRequest('<<<CLOUD_TOOLS_TURN>>>'), true)
  assert.equal(core.isCloudToolsTurnRequest('  <<<CLOUD_TOOLS_TURN>>>\n'), true)
  assert.equal(core.isCloudToolsTurnRequest('好的，我来记录。\n<<<CLOUD_TOOLS_TURN>>>'), true)
  // 混在长答复里视为普通文本，防止两头下注
  assert.equal(
    core.isCloudToolsTurnRequest(`${'这里是一段很长的正式回答。'.repeat(20)}<<<CLOUD_TOOLS_TURN>>>`),
    false,
  )
  assert.equal(core.isCloudToolsTurnRequest('普通回答没有标记'), false)
  assert.equal(
    core.requiredVaultReadsBeforeCloudTurn('只读取02_Wiki/07_客户档案中目前这五个人，把五人更新进CRM'),
    5,
  )
  assert.equal(
    core.requiredVaultReadsBeforeCloudTurn('根据刚才读取的客户档案同步到客户管理'),
    1,
  )
  assert.equal(core.requiredVaultReadsBeforeCloudTurn('把客户小A，渠道微信，录入CRM'), 0)
  assert.equal(core.requiredVaultReadsBeforeCloudTurn('读取客户档案后帮我总结'), 0)
  assert.equal(core.completedVaultReadCount([
    { callId: 'a', name: 'read_note', ok: true, output: '{"path":"客户A.md","nextOffset":null}' },
    { callId: 'a2', name: 'read_note', ok: true, output: '{"path":"客户A.md","nextOffset":null}' },
    { callId: 'b1', name: 'read_note', ok: true, output: '{"path":"客户B.md","nextOffset":12000}' },
    { callId: 'b2', name: 'read_note', ok: true, output: '{"path":"客户B.md","nextOffset":null}' },
    { callId: 'c', name: 'read_note', ok: false, output: '读取失败' },
  ]), 2)
  console.log('  ✓ 6. CLOUD_TOOLS_TURN 标记识别与防两头下注')
}

// ── 7. 任务过期 ──
{
  const task = newTask()
  assert.equal(core.isVaultTaskExpired(task, NOW + core.VAULT_TASK_MAX_AGE_MS - 1), false)
  assert.equal(core.isVaultTaskExpired(task, NOW + core.VAULT_TASK_MAX_AGE_MS + 1), true)
  const batch = newTask({ batch: core.createVaultBatchCheckpoint(NOW) })
  assert.equal(core.isVaultTaskExpired(batch, NOW + core.VAULT_TASK_MAX_AGE_MS + 1), false)
  assert.equal(core.isVaultTaskExpired(batch, NOW + core.VAULT_BATCH_TASK_MAX_AGE_MS + 1), true)
  console.log('  ✓ 7. 任务超时自动作废')
}

// ── 7b. 批量任务检查点：清单、分页、失败、停止与恢复 ──
{
  let task = newTask({ batch: core.createVaultBatchCheckpoint(NOW) })
  task = core.advanceVaultTask(task, {
    type: 'search',
    candidatePaths: ['01_Raw/a.txt', '01_Raw/b.txt', '01_Raw/c.txt'],
  }, NOW + 1)
  task = core.markVaultBatchRead(task, {
    snapshot: { path: '01_Raw/a.txt', mtime: 1, size: 100 },
    nextOffset: 16_000,
    totalChars: 20_000,
  }, NOW + 2)
  let progress = core.vaultBatchProgress(task)
  assert.deepEqual(progress, {
    total: 3,
    completed: 0,
    truncated: 0,
    inProgress: 1,
    failed: 0,
    pendingFolders: 0,
    remainingPaths: ['01_Raw/b.txt', '01_Raw/c.txt'],
  })
  task = core.markVaultBatchRead(task, {
    snapshot: { path: '01_Raw/a.txt', mtime: 1, size: 100 },
    nextOffset: null,
    totalChars: 20_000,
  }, NOW + 3)
  task = core.markVaultBatchFailure(task, '01_Raw/b.txt', '暂时无法解析', NOW + 4)
  progress = core.vaultBatchProgress(task)
  assert.equal(progress.completed, 1)
  assert.equal(progress.inProgress, 0)
  assert.equal(progress.failed, 1)
  assert.deepEqual(progress.remainingPaths, ['01_Raw/c.txt'])
  task = core.pauseVaultBatchTask(task, 'user', NOW + 5)
  assert.equal(task.batch.status, 'paused')
  assert.equal(task.batch.pauseReason, 'user')
  task = core.resumeVaultBatchTask(task, NOW + 6)
  assert.equal(task.batch.status, 'running')
  assert.equal(task.batch.resumeCount, 1)
  assert.equal(task.batch.pauseReason, undefined)
  // 同一路径重试成功后，失败项必须自动消失。
  task = core.markVaultBatchRead(task, {
    snapshot: { path: '01_Raw/b.txt', mtime: 2, size: 120 },
    nextOffset: null,
  }, NOW + 7)
  assert.equal(task.batch.failures.length, 0)
  assert.equal(core.vaultBatchProgress(task).completed, 2)
  task = core.markVaultBatchFolderPage(task, {
    path: '01_Raw', depth: 2, maxEntries: 80, nextOffset: 80,
  }, NOW + 8)
  assert.equal(core.vaultBatchProgress(task).pendingFolders, 1)
  assert.deepEqual(task.batch.folderProgress[0], {
    path: '01_Raw', depth: 2, maxEntries: 80, nextOffset: 80,
  })
  task = core.markVaultBatchFolderPage(task, {
    path: '01_Raw', depth: 2, maxEntries: 80, nextOffset: null,
  }, NOW + 9)
  assert.equal(core.vaultBatchProgress(task).pendingFolders, 0)
  const coldResume = core.resetVaultBatchForColdResume(task, NOW + 10)
  assert.equal(coldResume.batch.completedPaths.length, 0)
  assert.deepEqual(
    coldResume.batch.readProgress.map((item) => ({ path: item.path, nextOffset: item.nextOffset })),
    [
      { path: '01_Raw/a.txt', nextOffset: 0 },
      { path: '01_Raw/b.txt', nextOffset: 0 },
    ],
  )
  assert.equal(coldResume.batch.failures.length, 0)
  console.log('  ✓ 7b. 批量任务按真实文件游标保存、暂停并续跑')
}

// ── 7b-2. 批量清单与普通跨轮任务分开限额 ──
{
  const paths = Array.from({ length: 520 }, (_, index) => `01_Raw/${String(index).padStart(3, '0')}.txt`)
  const normal = core.advanceVaultTask(newTask(), { type: 'search', candidatePaths: paths }, NOW + 1)
  const batch = core.advanceVaultTask(
    newTask({ batch: core.createVaultBatchCheckpoint(NOW) }),
    { type: 'search', candidatePaths: paths },
    NOW + 1,
  )
  assert.equal(normal.candidatePaths.length, 120)
  assert.equal(batch.candidatePaths.length, 500)
  console.log('  ✓ 7b-2. 批量任务最多保存 500 份路径，普通对话仍为 120')
}

// ── 7c. data.json 恢复只接受路径元数据；运行中任务按重启暂停 ──
{
  const stored = core.storedPendingVaultTask({
    ...newTask(),
    candidatePaths: ['01_Raw/a.txt', '/absolute/evil.txt', '../escape.md'],
    sourcePaths: [{ path: '01_Raw/a.txt', mtime: 1, size: 100, content: '不能落盘' }],
    batch: {
      ...core.createVaultBatchCheckpoint(NOW),
      status: 'running',
      completedPaths: [{ path: '01_Raw/a.txt', mtime: 1, size: 100, text: '不能落盘' }],
      readProgress: [{ path: '01_Raw/b.txt', mtime: 2, size: 200, nextOffset: 12000, content: '不能落盘' }],
      failures: [{ path: '01_Raw/c.txt', message: '失败摘要', attempts: 2, raw: '不能落盘' }],
      folderProgress: [{ path: '01_Raw', depth: 2, nextOffset: 80, maxEntries: 80, content: '不能落盘' }],
    },
    secretContent: '绝不能保留',
  })
  assert.ok(stored)
  assert.deepEqual(stored.candidatePaths, ['01_Raw/a.txt'])
  assert.equal(stored.batch.status, 'paused')
  assert.equal(stored.batch.pauseReason, 'restart')
  assert.deepEqual(stored.batch.completedPaths[0], { path: '01_Raw/a.txt', mtime: 1, size: 100 })
  assert.deepEqual(stored.batch.readProgress[0], {
    path: '01_Raw/b.txt', mtime: 2, size: 200, nextOffset: 12000, totalChars: undefined,
  })
  assert.equal('secretContent' in stored, false)
  assert.equal('content' in stored.batch.completedPaths[0], false)
  assert.deepEqual(stored.batch.folderProgress[0], {
    path: '01_Raw', depth: 2, nextOffset: 80, maxEntries: 80,
  })
  console.log('  ✓ 7c. 批量断点不保存原文；重启后安全进入暂停态')
}

// ── 7c-2. 批量收尾闸门：有限次提醒，之后放行并披露，绝不无限打回（0.7.121）──
{
  let task = newTask({ batch: core.createVaultBatchCheckpoint(NOW) })
  task = core.advanceVaultTask(task, {
    type: 'search',
    candidatePaths: ['01_Raw/小A.docx', '02_Wiki/模板.md', '01_Raw/无关A.md', '01_Raw/无关B.md'],
  }, NOW + 1)
  for (const path of ['01_Raw/小A.docx', '02_Wiki/模板.md']) {
    task = core.markVaultBatchRead(task, {
      snapshot: { path, mtime: 1, size: 100 },
      nextOffset: null,
    }, NOW + 2)
  }
  const unread = core.vaultBatchUnread(task)
  assert.deepEqual(unread.remainingPaths, ['01_Raw/无关A.md', '01_Raw/无关B.md'])
  assert.equal(unread.count, 2)
  const signature = core.vaultBatchUnreadSignature(task)
  assert.ok(signature.length > 0)
  assert.equal(core.vaultBatchUnreadSignature(null), '')
  assert.equal(core.vaultBatchUnreadSignature(newTask()), '', '非批量任务没有未读清单')

  const decide = (overrides = {}) => core.decideVaultBatchGate({
    unreadSignature: signature,
    state: { pushbacks: 0, lastSignature: null },
    roundsExhausted: false,
    toolBudgetExhausted: false,
    ...overrides,
  })
  assert.equal(decide({ unreadSignature: '' }), 'accept', '清单读完直接放行')
  assert.equal(decide(), 'pushback', '第一次：提醒模型核对未读清单')
  // 真实事故的复现点：模型被提醒后一份都没再读、仍提交同一份方案——旧实现在这里
  // 继续打回直到 36 轮；新规则必须放行。
  assert.equal(
    decide({ state: { pushbacks: 1, lastSignature: signature } }),
    'accept_with_unread',
    '同一份未读清单只打回一次',
  )
  // 提醒后确实多读了文件（指纹变了）但仍没读完：允许再提醒一次，但总数封顶。
  assert.equal(decide({ state: { pushbacks: 1, lastSignature: 'other' } }), 'pushback')
  assert.equal(core.VAULT_BATCH_GATE_MAX_PUSHBACKS, 2)
  assert.equal(
    decide({ state: { pushbacks: 2, lastSignature: 'other' } }),
    'accept_with_unread',
    '打回次数封顶，绝不无限循环',
  )
  // 读取预算用满：模型已被要求基于已读内容收尾，续跑也只会回灌同一批结果。
  assert.equal(decide({ toolBudgetExhausted: true }), 'accept_with_unread')
  // 从没提醒过就撞到轮次上限 = 真的大批量：保存断点等「继续」。
  assert.equal(decide({ roundsExhausted: true }), 'pause')
  // 已经提醒过、模型坚持收尾，即使正好在最后一轮也交付结果而不是丢弃。
  assert.equal(
    decide({ roundsExhausted: true, state: { pushbacks: 1, lastSignature: signature } }),
    'accept_with_unread',
  )
  // 任意输入序列下，打回次数都不可能超过上限。
  {
    const state = { pushbacks: 0, lastSignature: null }
    let rounds = 0
    for (let index = 0; index < 100; index++) {
      const changing = `sig-${index}`
      const result = core.decideVaultBatchGate({
        unreadSignature: changing,
        state,
        roundsExhausted: false,
        toolBudgetExhausted: false,
      })
      if (result !== 'pushback') break
      state.pushbacks += 1
      state.lastSignature = changing
      rounds += 1
    }
    assert.equal(rounds, core.VAULT_BATCH_GATE_MAX_PUSHBACKS)
  }

  const partial = core.markVaultBatchRead(task, {
    snapshot: { path: '01_Raw/无关A.md', mtime: 1, size: 100 },
    nextOffset: 12_000,
  }, NOW + 3)
  assert.notEqual(core.vaultBatchUnreadSignature(partial), signature, '读到一半也会改变指纹')
  const toolOutput = core.vaultBatchPushbackToolOutput(partial)
  assert.match(toolOutput, /01_Raw\/无关B\.md/)
  assert.match(toolOutput, /offset=12000/)
  assert.match(toolOutput, /无关的.*不要读取/u, '必须给出「无关就直接交付」这条出路')
  assert.doesNotMatch(toolOutput, /积分|扣费|计费/u)
  assert.match(core.vaultBatchPushbackActivity(task), /2 项未读/)

  const disclosure = core.vaultBatchUnreadDisclosure(task)
  assert.match(disclosure, /只基于已经读完的 2 份文件/)
  assert.match(disclosure, /无关A\.md/)
  assert.doesNotMatch(disclosure, /01_Raw\//, '披露只给文件名，不铺开整条路径')
  assert.doesNotMatch(disclosure, /积分|扣费|计费/u)
  assert.equal(core.vaultBatchUnreadDisclosure(newTask()), '')
  console.log('  ✓ 7c-2. 批量收尾闸门有限次提醒后放行并披露，不再无限打回')
}

// ── 7d. UI 接线哨兵：会话持久化、停止与恢复不可被重构漏掉 ──
{
  const mainSource = await readFile(new URL('../src/main.ts', import.meta.url), 'utf8')
  assert.match(mainSource, /pendingVaultTask\?: PendingVaultTask/)
  assert.match(mainSource, /pendingVaultTask: this\.pendingVaultTask \?\? undefined/)
  assert.match(mainSource, /this\.pendingVaultTask = storedPendingVaultTask\(c\.pendingVaultTask\)/)
  assert.match(mainSource, /pauseVaultBatchTask\(this\.pendingVaultTask, 'user', Date\.now\(\)\)/)
  assert.match(mainSource, /markVaultBatchFolderPage/)
  assert.match(mainSource, /resetVaultBatchForColdResume/)
  assert.match(mainSource, /cachedBatchResults\.length === 0/)
  assert.match(mainSource, /this\.vaultBatchToolResults\.size > 4/)
  assert.match(mainSource, /批量结果不包含 \$\{failedBatchPaths\.length\} 份读取失败的文件/)
  assert.match(mainSource, /batchCheckpoint: batchCheckpointForApi\(\)/)
  assert.match(mainSource, /await this\.persistNow\(\)/)
  // 0.7.121：闸门必须经过有上限的 decideVaultBatchGate，且只在本轮确实是批量运行时生效。
  assert.match(mainSource, /decideVaultBatchGate\(\{/)
  assert.match(mainSource, /batchMode && this\.pendingVaultTask\?\.batch\s*\?\s*vaultBatchUnreadSignature/)
  assert.match(mainSource, /const nativeGate = batchGateDecision\(step \+ 1 >= nativeLimit\)/)
  assert.match(mainSource, /const batchGateResult = journal\?\.plan\.length[\s\S]*?batchGateDecision\(round >= maxRounds - 1\)/)
  assert.match(mainSource, /pendingRetryReason = 'batch_unread_remaining'/)
  assert.match(mainSource, /withBatchUnreadDisclosure\(lastText\)/)
  // 旧的无上限写法（清单没读完就一律 deferred_answer）不得回潮。
  assert.doesNotMatch(mainSource, /if \(batchStillReading\)/)
  console.log('  ✓ 7d. 会话保存、停止按钮与 API 检查点接线完整')
}

// ── 8. 收尾句宣告后续动作 = 未完成（真实 Luna E2E 中捕获的逃逸措辞）──
{
  // 2026-08-17 生产 Luna 实测原话：绕过所有旧正则，必须被句级判定拦下
  assert.equal(
    core.isTrailingActionAnnouncement(
      '小霖，我先确认了：小B一共做过 2 次咨询，分别是 2026-08-10 和 2026-08-15。我现在继续读取最近一次咨询的完整内容，再把可核实的要点整理成客户档案追加方案。',
    ),
    true,
  )
  assert.equal(
    core.vaultAnswerRetryReason('小B做过几次咨询？帮我补进她的客户档案', '我现在继续读取档案原文，然后生成追加方案。'),
    'deferred_answer',
  )
  // 完整答案不误伤
  assert.equal(
    core.isTrailingActionAnnouncement('小B一共做过 2 次咨询，分别是 8 月 10 日和 8 月 15 日。'),
    false,
  )
  // E2E 逃逸变体 #2（2026-08-17 实测）：「你」是接收者不是执行者，必须拦
  assert.equal(
    core.isTrailingActionAnnouncement(
      '我查到小B之前一共做过 2 次咨询。我先读取最近一次咨询逐字稿和她现有客户档案，整理完后给你一份追加内容预览，确认后再写入。',
    ),
    true,
  )
  // 面向用户的建议不误伤（「你」是执行者）
  assert.equal(
    core.isTrailingActionAnnouncement('建议你之后继续读取那两份逐字稿，效果更好。'),
    false,
  )
  // 条件式主动提议不误伤
  assert.equal(
    core.isTrailingActionAnnouncement('需要的话我可以继续帮你补充更多标题。'),
    false,
  )
  // 轮到用户动手、替用户写的话、给的建议，都是答完了（12-30 真模型评测里被误催过）。
  for (const done of [
    '课程大纲只写了“共六节”，没有列出第一节的内容。你把课程大纲补充给我，我再帮你确认。',
    '小禾，我这边现在没看到这篇的正文。你把内容贴过来，或重新打开那篇，我再帮你提炼它的核心观点和结构。',
    '把聊天记录发给我，我就帮你整理成跟进要点。',
    '李老师，想邀请您继续参与亲子阅读社群。接下来我们可以围绕社群的实际情况，一起梳理后续重点和推进节奏。',
    '麻烦把大纲发一下，我再帮你核对。',
    '我先查了课程大纲，第一节讲的是用户定位。',
  ]) assert.equal(core.isTrailingActionAnnouncement(done), false, done)
  for (const undone of [
    '你发给我的文件，我再查一下。',
    '你打开的这篇，我再读一下。',
    '我先把全文读完，然后我们可以一起梳理重点。',
    '请稍等，我再查一下这门课的资料。',
    '你已经把大纲发给我了，我再读一遍。',
    '我得先读一下原文，我们再一起梳理重点。',
    '我会优先查一下课程大纲。',
    '我先查了课程大纲，现在继续读第一节。',
    '我先读了全文，再帮你整理成要点。',
    '我把内容补充一下，我再整理给你。',
    '我来把资料发给你，我再整理一下。',
  ]) assert.equal(core.isTrailingActionAnnouncement(undone), true, undone)
  for (const undone of [
    '我先给你两条建议。', '我先给你两条建议。稍等，我再读一遍全文。', '我先给你两条建议。1. 回访三位老客户。我再去读一下全文。', '我先给你两条建议：稍等，我再去读一遍全文。',
    '我先给你一个方案。确认后我再写入档案。', '我先给你一份写入方案。确认后再写入笔记。', '我先给你三个步骤：1. 读取全文。2. 整理要点。3. 确认后写入。',
  ])
    assert.equal(core.isTrailingActionAnnouncement(undone), true, undone)
  // 整篇只许诺“给两条建议”却没写：普通问答里催一次；问句、选择、有内容的、替用户写的句子都不算。
  for (const promised of [
    '我会针对刚才那篇《陈老师咨询》里的情况给两条建议。',
    '小禾，我会根据这份复盘给你三条建议。',
    '我来写两段报价话术',
  ]) assert.equal(core.isPromisedListOnly(promised), true, promised)
  for (const real of [
    '我可以给你留一个名额吗？',
    '我会给你三条建议吗？',
    '我会只写一个卖点。',
    '我会选你给的第二个标题。',
    '我会建议你只写一个标题。',
    '我先给你两条建议：\n1. 回访三位老客户。\n2. 小范围试卖。',
    '我先给你两条建议：回访老客户，办一场体验课。',
    '我先给你两条建议：涨价、限量。',
    '小禾，我先给你两条建议。第一条，回访三位老客户。第二条，小范围试卖。',
    '我会给你两条建议：回访三位老客户，小范围试卖。',
    '我会给你三个选题，第一个讲定价，第二个讲续费，第三个讲转介绍。',
    '第一步先回访老客户。第二步我会给你两条话术。',
    '我给你两条建议了。',
  ]) {
    assert.equal(core.isPromisedListOnly(real), false, real)
    assert.equal(core.isTrailingActionAnnouncement(real), false, real)
  }
  assert.equal(core.isTrailingActionAnnouncement('[[tool request omitted in this environment]]'), true, '只吐占位，不算回答')
  for (const junk of ['[[tool?]]', '[[tool call]]', '[[Tool]]']) assert.equal(core.isTrailingActionAnnouncement(junk), true, junk)
  for (const real of ['[[陈老师咨询]]', '[[Tool request 模板]]', '日志里写着 [[tool request omitted in this environment]]，意思是没有发出读取请求。']) {
    assert.equal(core.isTrailingActionAnnouncement(real), false, real)
  }
  assert.equal(
    core.isTrailingActionAnnouncement('仓库结构已经核对完了。我继续读取现有看板，a moment.'),
    true,
  )
  assert.equal(
    core.isTrailingActionAnnouncement("I'll continue checking the Vault structure now."),
    true,
  )
  console.log('  ✓ 8. 收尾句宣告「我继续读取/整理」不能作为终态')
}

// ── 9. 真实案例回归：续跑轮失忆 + 零工具口头收尾 ──
{
  // 首问与精确指令都必须被判定为整理类措辞（mutationAsk）
  assert.equal(
    core.detectVaultAgentIntent('你能基于我RAW里的资料，帮我整理成MD文档，放到wiki文件夹吗'),
    'organize',
  )
  assert.equal(
    core.detectVaultAgentIntent(
      '那你现在就把 01_Raw/销售逐字稿 里的小A那份逐字稿读完，整理成一份客户档案 MD，新建到 02_Wiki/客户档案 文件夹',
    ),
    'organize',
  )
  // 0.7.48 追加（Alina 08-18 深夜截图实测的第三批逃逸句式）：
  // 「给我」前缀与「处理 + 文件对象」此前不在识别词表 → mutationAsk 判 false →
  // 全程宽松校验 → 连续四轮承诺句。两句原话钉进回归。
  assert.equal(
    core.detectVaultAgentIntent('现在给我按照分类处理raw文件夹里的文件，然后整理到wiki对应的文件夹里'),
    'organize',
  )
  assert.equal(
    core.detectVaultAgentIntent('你现在处理一下我的 RAW 文件夹的文件，把它们放到 wiki 文件夹里去'),
    'organize',
  )
  // 0.7.52 第四批逃逸句式（重命名类，词表兜底；主判断已交给模型标记）
  assert.equal(
    core.detectVaultAgentIntent('把客户档案的名字前面加上咨询日期，比如20260813姓名还有客户职业，方便我快速查看文件'),
    'organize',
  )
  assert.equal(core.detectVaultAgentIntent('给所有文件统一加上日期前缀'), 'organize')
  // 误伤防线：没有文件对象的「处理」、以及请教型疑问句，仍是普通对话
  assert.equal(core.detectVaultAgentIntent('帮我处理一下这个客户的异议'), 'answer')
  assert.equal(core.detectVaultAgentIntent('这种情况怎么处理比较好'), 'answer')
  assert.equal(core.detectVaultAgentIntent('逐字稿一般怎么处理比较好？'), 'answer')
  assert.equal(core.detectVaultAgentIntent('这些资料如何整理才对'), 'answer')
  // 「全部整理/继续」单看措辞不算 organize——必须靠承接机制补齐（这正是任务不能被清空的原因）
  assert.equal(core.detectVaultAgentIntent('全部整理'), 'answer')
  assert.equal(core.isVaultTaskContinuation('全部整理'), true)
  assert.equal(core.isVaultTaskContinuation('继续'), true)
  // 承接保留下来的 organize 任务 → intent 升级，服务端强制措辞可达
  assert.equal(
    core.upgradeVaultIntent('auto', {
      question: '全部整理',
      sawPlan: false,
      pendingTask: newTask({ stage: 'searched', candidatePaths: ['01_Raw/小A逐字稿.md'] }),
    }),
    'organize',
  )
  // 升级后，续跑轮的空承诺（含残破协议块乱码尾巴）按阶段判定拦截，与措辞无关
  assert.equal(
    core.vaultWriteFlowRetryReason(
      newTask({ stage: 'searched', candidatePaths: ['01_Raw/小A逐字稿.md'] }),
      'organize',
      false,
      false,
    ),
    'stalled_write_flow',
  )
  // 源码契约：main.ts 的三处修复不得回退
  const mainSource = await readFile(new URL('../src/main.ts', import.meta.url), 'utf8')
  assert.match(
    mainSource,
    /const mutationAsk = detectVaultAgentIntent\(input\.question\) === 'organize'/,
    '整理类措辞判定（mutationAsk）被移除',
  )
  assert.match(
    mainSource,
    /intent === 'organize' \|\| mutationAsk \? 'organize' : 'answer'/,
    '任务创建必须把整理类措辞记为 organize，否则续跑承接永远不触发',
  )
  assert.match(
    mainSource,
    /Boolean\(plan\.plan\) \|\| mutationAsk/,
    '整理类措辞的零工具零方案口头收尾豁免被恢复（阿正案第 4 轮逃逸点）',
  )
  assert.match(
    mainSource,
    /this\.pendingVaultTask\.intent === 'organize' &&[\s\S]{0,40}this\.pendingVaultTask\.stage !== 'previewed'/,
    '整理任务在合法反问收尾后必须保留（清空=续跑轮失忆）',
  )
  console.log('  ✓ 9. 阿正案回归：整理措辞任务保留可承接，零工具口头收尾被拦')
}

// ── 10. P3/阶段B（0.7.49）：原生工具通道源码契约 ──
{
  const mainSource = await readFile(new URL('../src/main.ts', import.meta.url), 'utf8')
  assert.match(
    mainSource,
    /const nativeAvailable[\s\S]{0,320}const nativeFastPath = nativeAvailable[\s\S]{0,180}mutationAsk[\s\S]{0,120}taskContinuation/,
    '原生通道的模型自主切换与本地快路径没有正确拆分',
  )
  assert.match(
    mainSource,
    /\/api\/plugin\/v1\/vault-native\/step/,
    '原生通道端点调用缺失',
  )
  assert.match(
    mainSource,
    /catch \(error\) \{\s*if \(isAbortError\(error\) \|\| input\.signal\?\.aborted\) throw error\s*if \(recoverableNative\) throw new Error[\s\S]{0,500}if \(input\.localSkillContext\) throw error[\s\S]{0,180}nativeChannelFailed = true\s*return null/,
    '用户停止和本地 Skill 原生错误必须向上传播；普通原生通道失败仍保留兼容回退',
  )
  assert.match(
    mainSource,
    /isVaultNativeTurnRequest\(lastText\)/,
    '0.7.52 模型自主切换标记分支缺失（词表漏网的最终解）',
  )
  assert.match(
    mainSource,
    /name !== 'vault_search'[\s\S]{0,120}name !== 'list_folder'[\s\S]{0,120}name !== 'vault_inventory'[\s\S]{0,120}name !== 'read_note'/,
    '原生工具名白名单校验被移除',
  )
  assert.match(
    mainSource,
    /propose_organize_plan/,
    '方案提交工具的客户端处理缺失（Luna 会声称缺少整理能力）',
  )
  assert.match(mainSource, /propose_artifact/, '通用成品工具的客户端处理缺失')
  assert.match(mainSource, /propose_dynamic_dashboard/, '动态工作台工具的客户端处理缺失')
  console.log('  ✓ 10. 原生通道：整理回合 gating + 端点 + 白名单 + 方案工具 + 回退保险丝')
}

console.log('[test-vault-task-state] 全部通过')

// ── 0.7.54 第11组：意图判定漏洞回归（全部为审计实跑复现的真实反例）──
console.log('第11组 否定句 / 只读误判 / 短消息劫持 / 空承诺（0.7.54）')
{
  // ① 否定句：动词与「不要/别」之间插入宾语，旧实现全部漏判成 organize
  const denied = [
    '不要帮我整理这些文件',
    '别把这些文件整理了',
    '不要把这些文件移动到 wiki',
    '别将这些笔记归档',
    '不要给我整理 raw 文件夹',
    '请不要把它们放到 wiki 文件夹里去',
    '别把它移入回收站',
    '不用帮我重命名这些档案',
  ]
  for (const text of denied) {
    assert.equal(core.detectVaultAgentIntent(text), 'answer', `否定句必须只读：${text}`)
    assert.equal(core.isVaultMutationExplicitlyDenied(text), true, `两套词表必须一致：${text}`)
  }
  // ② 正常整理请求不得被否定表误伤
  for (const text of ['把 raw 里的逐字稿整理到 wiki', '帮我给客户档案统一加上日期前缀']) {
    assert.equal(core.detectVaultAgentIntent(text), 'organize', `正常整理不得误伤：${text}`)
    assert.equal(core.isVaultMutationExplicitlyDenied(text), false, `正常整理不得判成只读：${text}`)
  }
  // ③「仅生成清单」是产出形态限定，不是拒绝写入（旧实现误判→撞满 12 轮烧积分）
  for (const text of [
    '把raw整理好，只要生成方案',
    '帮我整理逐字稿，只需要输出结果',
    '整理这批文件，仅生成一份清单',
  ]) {
    assert.equal(core.isVaultMutationExplicitlyDenied(text), false, `不得误判只读：${text}`)
  }
  // ④ 真正的只读请求仍要判出
  for (const text of ['只需要分析一下这些逐字稿', '仅搜索包含定位的笔记']) {
    assert.equal(core.isVaultMutationExplicitlyDenied(text), true, `真只读要判出：${text}`)
  }
  // ⑤ 短消息不得无条件劫持旧任务
  assert.equal(core.isVaultTaskContinuation('对'), true)
  assert.equal(core.isVaultTaskContinuation('继续'), true)
  assert.equal(core.isVaultTaskContinuation('可以了'), true)
  assert.equal(core.isVaultTaskContinuation('写一篇文章'), false)
  assert.equal(core.isVaultTaskContinuation('删掉这个文件'), false)
  assert.equal(core.isVaultTaskContinuation('今天天气怎样'), false)
  // ⑥ 空承诺豁免必须锚定，不能全句扫「需要/吗」
  assert.equal(core.isTrailingActionAnnouncement('我接下来会继续读取剩下的档案。'), true)
  assert.equal(core.isTrailingActionAnnouncement('我现在需要继续读取剩下的档案。'), true)
  assert.equal(core.isTrailingActionAnnouncement('我接下来继续读取剩下的档案吗。'), true)
  assert.equal(core.isTrailingActionAnnouncement('需要我继续读取剩下的档案吗？'), false)
  assert.equal(core.isTrailingActionAnnouncement('如果需要我可以继续核对其他档案。'), false)
  assert.equal(core.isTrailingActionAnnouncement('建议你继续读一下这两份逐字稿。'), false)
}

// ── 0.7.54 第12组：0.7.52 标记入口的行为测试（此前只有源码 grep）──
console.log('第12组 VAULT_NATIVE_TURN 标记行为（0.7.54 补齐）')
{
  assert.equal(core.VAULT_NATIVE_TURN_MARKER, '<<<VAULT_NATIVE_TURN>>>')
  assert.equal(core.isVaultNativeTurnRequest('<<<VAULT_NATIVE_TURN>>>'), true)
  assert.equal(core.isVaultNativeTurnRequest('  <<<VAULT_NATIVE_TURN>>>\n'), true)
  assert.equal(core.isVaultNativeTurnRequest('好的，我来处理。\n<<<VAULT_NATIVE_TURN>>>'), true)
  // 混在长答复里视为普通文本，防模型两头下注（既答又标记）
  assert.equal(
    core.isVaultNativeTurnRequest(`${'详细解释'.repeat(40)}\n<<<VAULT_NATIVE_TURN>>>`),
    false,
  )
  assert.equal(core.isVaultNativeTurnRequest('我已经帮你整理好了'), false)

  // 联网是安全边界，不靠模型是否恰好遵守“只输出标记”。明确要求最新外部证据
  // 必须直接进入能申请 OpenAI Web Search 的原生通道；普通内容/PPT 不应被误伤。
  assert.equal(
    core.requiresWebSearchNativeRouting('请做一份2026内容增长趋势PPT，加入最新公开数据、真实案例和来源'),
    true,
  )
  assert.equal(core.requiresWebSearchNativeRouting('请做一份3页内容增长PPT，不要联网'), false)
  assert.equal(core.requiresWebSearchNativeRouting('用现有内容讲讲增长趋势'), false)

  // 即使服务端违规把内部标记混在长答复里，也不能泄露到用户界面。
  assert.equal(
    core.stripVaultInternalTurnMarkers('我先说明检索范围。\n<<<VAULT_NATIVE_TURN>>>'),
    '我先说明检索范围。',
  )
  assert.equal(
    core.stripVaultInternalTurnMarkers('准备写入 CRM。\n<<<CLOUD_TOOLS_TURN>>>'),
    '准备写入 CRM。',
  )
}

// ── 0.7.66 第13组：空承诺形态整段扫描（小禾客户档案案，2026-08-20 学员实测）──
// 学员连发同一句请求，四轮拿到的都是「我先读完再生成」的承诺，一个文件都没动。
// 空承诺的真实形态=「承诺在前 + 安抚收尾」，只看收尾句必然整类漏判：短回答改
// 整篇逐句扫描，长回答仍只看收尾句（正文里「我现在整理如下」是真交付开场白）。
// 注：意图路由不再走客户端词表扩表（0.7.30 纪律：词表不得成为能力路由）——
// 「生成一份客户档案」的进引擎判断由服务端 round-0 指令交 Luna 完成。
console.log('第13组 空承诺整段扫描（0.7.66）')
{
  const question = '帮我根据raw文件夹里面小禾的资料，在wiki里面生成一份小禾的客户档案'

  // 四条真实截图原文必须全部被判为空承诺并强制重做。
  const stalls = [
    '林老师，我继续把小禾这份逐字稿完整读完，再提炼客户档案。现在已有的片段能确认：对方正在读学前教育——但还不够支撑完整建档，我先把全文读完。',
    '我继续处理小禾这份材料，先把唯一一份逐字稿完整读完，再生成客户档案预览。信息不足的字段会写"待补充"，确认后才写入 Wiki。',
    '我按确认内容执行：先核对小禾对应的原始材料和 Wiki 里的真实目录，再完整读取材料，最后生成一份待确认写入方案。不会覆盖已有文件；只有你在插件里再次确认后，才会写入。',
    '我先核对 RAW 里小禾的真实材料，以及 Wiki 里对应文件夹的现状；确认无误后，按你已经确认的内容生成一份客户档案写入方案。插件二次确认后才会写入。',
    // 小A案（2026-08-20 Alina 真机复现）的两条收尾也必须拦住
    '我继续处理小A这份资料。先把逐字稿剩余部分读完，并核实 Wiki 里是否已有小A档案，避免覆盖或重复创建。',
    '继续。逐字稿还剩一段需要读完，同时我核实一下 Wiki 里是否已经有小A档案；确认无重复后，我再给你一份完整的待确认档案方案。',
  ]
  for (const stall of stalls) {
    assert.equal(core.isTrailingActionAnnouncement(stall), true, stall.slice(0, 20))
    assert.equal(core.vaultAnswerRetryReason(question, stall), 'deferred_answer', stall.slice(0, 20))
  }
  // 长答复正文里的「我现在整理如下」是真交付的开场白，仍然只看收尾句，不得误伤。
  const delivered = `我现在把读到的内容整理成下面这份档案。${'字段内容'.repeat(80)}\n以上就是完整档案。`
  assert.equal(core.isTrailingActionAnnouncement(delivered), false)
  // 原有豁免不能被整篇扫描破坏
  assert.equal(core.isTrailingActionAnnouncement('如果需要我可以继续核对其他档案。'), false)
  assert.equal(core.isTrailingActionAnnouncement('建议你继续读一下这两份逐字稿。'), false)
  assert.equal(core.isTrailingActionAnnouncement('需要我继续读取剩下的档案吗？'), false)
  assert.equal(core.isTrailingActionAnnouncement('我刚才已经读完了逐字稿，结论是她的核心痛点在定价。'), false)
  assert.equal(core.isTrailingActionAnnouncement('可以，我们先讨论客户档案模板应该包含哪些字段。'), false)

  // 意图词表保持 0.7.65 原状：不因本批扩表（能力路由归 Luna + 服务端指令）。
  assert.equal(core.detectVaultAgentIntent('先不要写入任何文件，只读取并生成草稿'), 'answer')
  assert.equal(core.detectVaultAgentIntent('帮我生成一份周报'), 'answer')
  // 熔断代搜已按 Codex 复核移除：纯聊天默认带 Vault 权限，误判两轮会导致
  // 插件未经模型请求预扫 Vault，违反市场审核承诺的边界。
  assert.equal(typeof core.extractVaultRescueQueries, 'undefined')
}

// 先找再写：说要去找却一次都没找、只看片段就动笔、把英文盘算漏给用户。
{
  for (const lookup of [
    '我不想替你编一个动机——我先找找有没有相关记录。',
    '小周，我先找一下你之前定过的简历小课内容和课程结构，再按每节课设计练习，避免练习和课程目标脱节。我会优先让练习围绕能力盘点来设计。',
    '好的，我去翻翻你之前的稿子。', '我现在先搜你库里的案例，再动笔。',
  ]) assert.equal(core.announcesLookup(lookup), true, lookup)
  for (const real of [
    '你先找一下上次的合同。', '机会成本，就是你选择做一件事时，放弃的那个最好选项。', '我先说结论：涨价可以，但先涨新客户。',
    '面试时可以说：我先找到问题，再动手解决。', `我先找一下。${'这是正文。'.repeat(80)}`,
  ]) assert.equal(core.announcesLookup(real), false, real)
  for (const stop of [
    '我去核一下何姐的跟进记录，确认具体日期。', '我去核对一下当时和老许谈的具体约定。', '小周，我先把两份记录过一遍。',
    '我先把林岚已有的进展和谈薪方法对齐一下；目前能确认的是：她做完了 6 页作品集，投了 11 家、拿到 3 个面试。', '好的，我来梳理一下这几次咨询。',
    '我把相关内容再看完整一点，避免只凭片段说偏了。', '我找到十月复盘里提到的文章了，读一下原文确认具体数据。', '小周，我把那两篇都读一遍。', '找到了，先看一下全文。', '读一下原文确认具体数据。', '我把原文看完，确认一下报名截止时间是哪天。', '我把那篇看完，再回答你。',
  ]) assert.equal(core.stopsAtNextStep(stop), true, stop)
  for (const real of [
    '我先说结论：涨价可以，但先涨新客户。', '我先问一句：你说的是哪位李薇？', '我先确认一下，你要给哪一位李薇写？', '我听下来，你停掉免费咨询，是因为 14 个人里没有一个付费。',
    '小周，你和老许谈的是首月薪水的 10%。', '小周，我搜了「宠物殡葬」，没找到相关记录。', '别海投了，先看清岗位要什么，再改简历。', '我来给你写一版：别海投了，投准一点。',
    `我先把进展理一下。${'这是正文。'.repeat(60)}`,
    '我把重点放在前三句。', '你停掉免费咨询，是因为 14 个人里没有一个付费。想看细节，可以翻原文。', '我把这篇看完了：你停掉它，是因为没人付费。', '我把原文读完后发现，活动是周六。', '我把几份材料看完，建议按 A 方案执行。', '活动是周六，原文写得很清楚。', '我把原文看完，确认报名截止时间是周六。', '发之前，你再看一遍全文。', '想知道细节，你读一下原文。',
  ]) assert.equal(core.stopsAtNextStep(real), false, real)
  for (const no of [
    '小周，我知道你在为何姐准备三个月陪跑方案，但**我这里没有你答应她的具体时间记录**，不能瞎猜。', '小周，我只知道你后来停了免费咨询，**具体原因你还没跟我说过**，我不想替你编一个。',
    '小周，我知道你后来把免费咨询停了，但具体是因为什么，当时没留下明确原因。', '我目前没有这位客户的资料。', '我这边没有你当时明确说过的具体原因，不敢把猜测说成你说过的话。',
  ]) assert.equal(core.deniesRecord(no), true, no)
  for (const real of ['这个岗位要求挺高，但我觉得自己还可以。', '不会编程也可以从模板开始。', '杭州更适合，西湖边没有太多车。', '面试官没有告诉你结果时，可以三天后问一次。', '定价没有标准答案，但不能低于成本。'])
    assert.equal(core.deniesRecord(real), false, real)
  // 说了不看笔记的，一律不催；要写东西、问自己的事，才让 AI 再判断一次。
  for (const no of ['不要看我的笔记，直接说说自由职业一般怎么定价', '不要参考我的笔记，只根据这次对话回答', '别翻资料，帮我写条朋友圈', '只用我贴的这段写', '不用我的笔记，写一句开场白', '不看笔记，写条朋友圈', '不需要我的笔记，写个开场白', '不要参考以前的文档，重新写', '不要检索我的笔记，写句开场白', '不要访问我的笔记，帮我写个方案'])
    assert.equal(core.worthSecondLook(no, '我这里没有这段记录。'), false, no)
  for (const yes of ['我想知道我后来为什么停了免费咨询', '写三个小红书标题，推我的三个月陪跑', '帮我写条朋友圈，讲讲为什么不要海投', '免费咨询我后来为什么停了', '你觉得我现在最大的问题是什么'])
    assert.equal(core.worthSecondLook(yes, '好的，内容如下。'), true, yes)
  for (const no of ['你好呀，今天有点累', '什么是机会成本，一句话说', '翻译成英文：我们下周三下午见', '讲个冷笑话', '谢谢，很有用', '上海和杭州哪个更适合周末散步', '再短一点，口语一点', '把刚才那条写得口语一点', '我想学做网站，不会编程怎么办', '你能给我讲个笑话吗', '我只是想聊聊天，可以吗', '写得不错', '帮我改通顺：「这个岗位呢要求是挺高的」'])
    assert.equal(core.worthSecondLook(no, '好的，内容如下。'), false, no)
  for (const q of ['写一篇公众号，主题是空窗期怎么跟面试官讲', '帮我准备林岚谈薪那次咨询', '给何姐写一份陪跑方案', '以我平时写东西的风格，写一段讲简历的话', '帮我把这三个月做个复盘']) assert.equal(core.asksForDraft(q), true, q)
  for (const q of ['我不看好这份文件，帮我写一份分析', '不要修改文件，只读笔记，写一段总结', '不用修改文件，写个总结', '别忘了查我的笔记，写条朋友圈', '要不要看我的笔记再写', '不要只看这份笔记', '不用翻译这份文件']) assert.equal(core.deniesNotes(q), false, q)
  assert.equal(core.vaultAutoAnswerRetryReason(core.withoutHonestDenial('这次没有读取你的笔记。开场白：大家好。'), false), undefined)
  for (const lie of ['我已经读取了你的笔记。', '我已经更新了你的笔记。', '我没有看别的，已经读取了你的笔记。', '我没看其他文件，但我更新了你的笔记。', '我已经更新了你的笔记（没有读取其他文件）。', '没有看别的就更新了你的笔记，我已经更新了你的笔记。']) assert.equal(core.vaultAutoAnswerRetryReason(core.withoutHonestDenial(lie), false), 'missing_tool_use', lie)
  assert.equal(core.vaultAutoAnswerRetryReason(core.withoutHonestDenial('没有看你的笔记，已经按你给的资料写好了。'), false), undefined)
  for (const [text, want] of [['我去核对一下。[/analysis]', '我去核对一下。'], ['好的<|end|>\n', '好的'], ['[final]', '[final]'], ['[/final]', '[/final]'], ['[analysis](https://a.b) 见链接', '[analysis](https://a.b) 见链接'], ['数组 a[0]', '数组 a[0]']]) assert.equal(core.withoutChannelMarks('随便问问', text), want)
  assert.equal(core.withoutChannelMarks('结尾加上 [/final]', '好的 [/final]'), '好的 [/final]')
  assert.equal(core.isOnlyFileErrand(core.withoutChannelMarks('我跟老许怎么谈的', '我去核对一下当时和老许谈的具体约定。[/analysis]')), true)
  const image = '<<<AI_LINZI_IMAGE_REQUEST>>>\n{"prompt":"海报"}\n<<<AI_LINZI_IMAGE_REQUEST_END>>>'
  for (const [text, want] of [[image, true], ['好的\n<<<新建笔记 标题=周报>>>\n正文\n<<<新建笔记结束>>>', true], ['招聘啦！<<< 点击这里报名 >>>', false], ['<<<AI_LINZI_IMAGE_REQUEST>>>\n{', false], ['写好了', false]]) assert.equal(core.deliversProtocol(text), want, text)
  assert.equal(core.withoutLeakedThought('摘录规范原文并数条数', '第一条\n\nA vault read is not final until confirmed.\n\n共 1 条'), undefined)
  assert.equal(core.withoutLeakedThought('摘录规范原文并数条数', '第一条\n\nA tool call is not final until confirmed.\n\n共 1 条'), undefined)
  for (const q of ['写条朋友圈，讲讲为什么不要海投', '帮我做一份图书馆分享的内容安排', '四十岁被裁怎么跟家里人说，帮我写成公众号']) assert.equal(core.asksForDraft(q), true, q)
  for (const q of ['我之前为什么决定不做训练营来着', '我什么时候答应何姐给方案的', '我有没有写过关于宠物殡葬的东西', '十月哪篇文章带来的咨询最多', '我是怎么讲空窗期的']) assert.equal(core.asksForDraft(q), false, q)
  assert.equal(core.draftedFromSnippets('写一篇公众号，主题是空窗期', '先把空窗期和你的方法对齐，再给你一版能直接改的初稿。'), true)
  assert.equal(core.draftedFromSnippets('给李薇写一份求职方案', '我查到两位李薇，你要写哪一位的求职方案？'), false)
  assert.equal(core.draftedFromSnippets('我跟老许是怎么谈的分成', '你推荐的人入职后，老许付你首月薪水的 10%。'), false)
  const leaked = '我用阿哲的案例来写，发布前你再核对一下。\n\nOops explicit user asks write Xiaohongshu, no matching skill per rules. Need vault read due public content. Must call read_note, not final.'
  assert.equal(core.withoutLeakedThought('写一篇小红书', leaked), '我用阿哲的案例来写，发布前你再核对一下。')
  assert.equal(core.withoutLeakedThought('写一篇小红书', leaked.split('\n\n')[1]), '')
  assert.equal(core.withoutLeakedThought('把这段翻译成英文', leaked), undefined)
  for (const fine of ['原文：\n\nThe user asks whether a tool call can be canceled.\n\n共 1 条', '译文如下：\n\nPer the rules, this decision is not final.\n\n共 1 条', '好的：\n\nWe need to read the contract. The user asks for a refund in most cases.', '普通中文回答。'])
    assert.equal(core.withoutLeakedThought('帮我处理一下', fine), undefined, fine)
}

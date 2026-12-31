import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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

const folderFixtures = [
  { path: '01_Raw', name: '01_Raw' },
  { path: '01_Raw/课程逐字稿', name: '课程逐字稿' },
  { path: '01_Raw/销售逐字稿', name: '销售逐字稿' },
  { path: '06_Archive/课程逐字稿', name: '课程逐字稿' },
]
assert.deepEqual(
  core.resolveUserSpecifiedFolderPath(
    '用经验萃取 Skill 搜索 01_Raw/课程逐字稿 文件夹里关于 Obsidian 的资料，列出真实文件路径，先不要写入。',
    folderFixtures,
  ),
  { kind: 'matched', path: '01_Raw/课程逐字稿' },
  '用户写出完整目录时必须锁定该目录，即使 Vault 里有同名目录',
)
assert.deepEqual(
  core.resolveUserSpecifiedFolderPath('搜索课程逐字稿文件夹', folderFixtures),
  { kind: 'ambiguous', paths: ['01_Raw/课程逐字稿', '06_Archive/课程逐字稿'] },
  '只写重名目录时必须列候选，不得猜路径',
)

const calls = core.extractVaultToolCalls(`准备继续查找。
<<<VAULT_TOOL_CALLS>>>
{"calls":[{"id":"search-1","name":"vault_search","arguments":{"query":"高客单产品"}},{"id":"read-1","name":"read_note","arguments":{"path":"wiki/产品.md","maxChars":12000}}]}
<<<VAULT_TOOL_CALLS_END>>>`)
assert.equal(calls.invalid, false)
assert.equal(calls.calls.length, 2)
assert.equal(calls.calls[0].name, 'vault_search')
assert.equal(calls.cleanText, '准备继续查找。')

const overflowCalls = core.extractVaultToolCalls(`<<<VAULT_TOOL_CALLS>>>
${JSON.stringify({
  calls: Array.from({ length: 6 }, (_, index) => ({
    id: index < 2 ? 'read-duplicate-id' : `read-${index + 1}`,
    name: 'read_note',
    arguments: { path: `01_Raw/咨询交付逐字稿/第${index + 1}份.txt` },
  })),
})}
<<<VAULT_TOOL_CALLS_END>>>`)
assert.equal(overflowCalls.invalid, false, '超出单轮预算时应安全截断，不能把整轮判为无效')
assert.equal(overflowCalls.calls.length, core.VAULT_AGENT_MAX_CALLS_PER_ROUND)
assert.equal(new Set(overflowCalls.calls.map((call) => call.id)).size, overflowCalls.calls.length)
assert.equal(overflowCalls.calls[1].id, 'read-duplicate-id-2')

const mixedCalls = core.extractVaultToolCalls(`<<<VAULT_TOOL_CALLS>>>
{"calls":[{"id":"unsafe","name":"delete_file","arguments":{"path":"02_Wiki/方法论.md"}},{"name":"","arguments":{}},{"id":"safe","name":"read_note","arguments":{"path":"02_Wiki/方法论.md"}}]}
<<<VAULT_TOOL_CALLS_END>>>`)
assert.equal(mixedCalls.invalid, false, '未知工具应丢弃，合法只读调用仍可继续')
assert.deepEqual(mixedCalls.calls.map((call) => call.name), ['read_note'])

const roundOne = core.namespaceVaultToolCalls(calls.calls, 0)
const roundTwo = core.namespaceVaultToolCalls(calls.calls, 1)
assert.equal(roundOne[0].id, 'r1-1-search-1')
assert.equal(roundTwo[0].id, 'r2-1-search-1')
assert.equal(new Set([...roundOne, ...roundTwo].map((call) => call.id)).size, 4)
assert.equal(
  core.vaultToolCallSignature({
    name: 'read_note',
    arguments: { maxChars: 12000, path: 'wiki/产品.md', offset: 0 },
  }),
  core.vaultToolCallSignature({
    name: 'read_note',
    arguments: { path: 'wiki/产品.md', offset: 0, maxChars: 12000 },
  }),
  '参数键顺序不同仍必须识别为同一次读取',
)
assert.notEqual(
  core.vaultToolCallSignature({
    name: 'read_note',
    arguments: { path: 'wiki/产品.md', offset: 0, maxChars: 12000 },
  }),
  core.vaultToolCallSignature({
    name: 'read_note',
    arguments: { path: 'wiki/产品.md', offset: 12000, maxChars: 12000 },
  }),
  '不同 offset 是合法分页，不能被误判为重复',
)
const nativeBatch = core.limitVaultAgentToolCalls(
  Array.from({ length: 6 }, (_, index) => ({
    id: `native-${index + 1}`,
    name: 'read_note',
    arguments: { path: `资料/第${index + 1}份.md` },
  })),
)
assert.equal(nativeBatch.executable.length, core.VAULT_AGENT_MAX_CALLS_PER_ROUND)
assert.deepEqual(nativeBatch.deferredResults.map((item) => item.callId), ['native-5', 'native-6'])
assert.ok(nativeBatch.deferredResults.every((item) => item.output.includes('本轮未执行')))
assert.equal(core.detectVaultAgentIntent('请把这篇笔记整理到归档目录'), 'organize')
assert.equal(core.detectVaultAgentIntent('请把这篇笔记删除'), 'organize')
assert.equal(core.detectVaultAgentIntent('删除这篇笔记'), 'organize')
assert.equal(core.detectVaultAgentIntent('把当前笔记移入回收站'), 'organize')
assert.equal(
  core.detectVaultAgentIntent('把我们刚才重新梳理好的产品资料更新到我的知识库中'),
  'organize',
  '自然语言要求把对话成果更新到知识库时，必须进入带预览和确认的 Vault 写入流程',
)
assert.equal(core.detectVaultAgentIntent('只读取，不要整理或移动任何文件'), 'answer')
assert.equal(core.detectVaultAgentIntent('不要删除这篇笔记'), 'answer')
assert.equal(core.detectVaultAgentIntent('别帮我删除这篇笔记'), 'answer')
assert.equal(core.detectVaultAgentIntent('先不要写入任何文件，只读取并生成草稿'), 'answer')
assert.equal(core.detectVaultAgentIntent('整理成可写入客户档案的草稿，先不要直接更新档案'), 'answer')
assert.equal(
  core.detectVaultAgentIntent('请把刚才确认的 Markdown 章节追加到 02_Wiki/客户档案/客户甲.md。先读取目标档案，确认前不要写入。'),
  'organize',
)
assert.equal(
  core.detectVaultAgentIntent('把这份草稿再优化一下，输出一个可以直接追加的 Markdown 章节'),
  'answer',
)
assert.equal(core.detectVaultAgentIntent('总结这篇文章'), 'answer')
assert.equal(core.detectVaultAgentIntent('把当前客户档案按统一模板补全'), 'organize')
assert.equal(core.isStructuredNoteWriteIntent('修改当前笔记的 YAML 属性'), true)
assert.equal(core.isStructuredNoteWriteIntent('把当前客户档案的咨询次数更新为 2'), true)
assert.equal(core.isStructuredNoteWriteIntent('客户档案模板应该怎么设计？'), false)
assert.equal(core.isExplicitCurrentNoteTrashRequest('请把当前这篇测试笔记删除，只能移入回收站'), true)
assert.equal(core.isExplicitCurrentNoteTrashRequest('删除这篇笔记'), true)
assert.equal(core.isExplicitCurrentNoteTrashRequest('把它移入回收站'), true)
assert.equal(core.isExplicitCurrentNoteTrashRequest('删除知识库里的重复笔记'), false)
assert.equal(core.isExplicitCurrentNoteTrashRequest('不要删除这篇笔记'), false)
assert.equal(
  core.isExplicitCurrentNoteTrashRequest(
    '用 Article to Video 处理当前打开的文章；不得搜索、读取、修改、覆盖、移动或删除 Vault 中任何其他文件。',
  ),
  false,
  '安全边界中的“不得删除”不能生成删除当前笔记确认卡',
)
assert.equal(
  core.isExplicitVaultTrashIntent('不得搜索、读取、修改、覆盖、移动或删除 Vault 中任何其他文件。'),
  false,
  '逗号分隔的否定动作清单仍应阻断回收站授权',
)
assert.equal(core.isVaultMutationExplicitlyDenied('先不要写入，只生成一份草稿'), true)
assert.equal(core.isVaultMutationExplicitlyDenied('只读取并告诉我有哪些档案'), true)
assert.equal(
  core.isVaultMutationExplicitlyDenied(
    '用经验萃取 Skill 搜索 01_Raw/课程逐字稿 文件夹里关于 Obsidian 的资料，列出真实文件路径，先不要写入。',
  ),
  true,
)
assert.equal(
  core.isVaultMutationExplicitlyDenied('追加到客户甲.md，但确认前不要真的写入'),
  false,
)
assert.equal(core.isExplicitVaultTrashIntent('把知识库里的重复笔记移入回收站'), true)
assert.equal(core.isExplicitVaultTrashIntent('不要删除任何笔记'), false)
assert.equal(core.isExplicitVaultTrashIntent('如何整理重复笔记？'), false)
assert.equal(
  core.vaultAnswerRetryReason(
    '合伙人的私教咨询有多少场',
    '等我把重复沟通去重后，再给你准确场次。',
  ),
  'deferred_answer',
)
assert.equal(
  core.vaultAnswerRetryReason(
    '8月份我做了多少场合伙人私教咨询',
    '我查到的权威汇总里，8月份没有直接给出月度数字；目前只能确认累计统计口径里有187场私教咨询，但这不是8月单月数据。\n\n我继续按8月的逐条咨询记录核对，先把合伙人私教和测评、实操营咨询分开，再去重。',
  ),
  'deferred_answer',
)
assert.equal(
  core.vaultAutoAnswerRetryReason(
    '我这里没法直接改写 Obsidian 里的客户档案文件，你可以手动复制。',
    false,
  ),
  'missing_tool_use',
)
assert.equal(
  core.vaultAutoAnswerRetryReason(
    '收到，我现在把这两次咨询记录追加到小B的客户档案里。',
    false,
  ),
  'missing_tool_use',
)
assert.equal(
  core.vaultAutoAnswerRetryReason('我已经在知识库里找到小B的客户档案。', false),
  'missing_tool_use',
)
assert.equal(
  core.vaultAutoAnswerRetryReason('可以，我们先讨论客户档案模板应该包含哪些字段。', false),
  undefined,
)
assert.equal(
  core.vaultAutoAnswerRetryReason('已经依据刚刚读取的档案完成核对。', true),
  undefined,
)
assert.equal(
  core.vaultAutoAnswerRetryReason(
    '后续的 CRM 同步、任务创建、PNG 生成属于本地工具能力，我这边无法真实执行。',
    true,
  ),
  'missing_tool_use',
  '已有本机结果时仍声称官方闭环能力不可用，必须被客户端拦下纠正',
)
assert.equal(
  core.vaultAutoAnswerRetryReason(
    '我这边没有真实写入 Vault、CRM、任务、生成 PNG 的工具能力，需要你在本地完成。',
    true,
  ),
  'missing_tool_use',
)
assert.equal(
  core.vaultAnswerRetryReason('合伙人的私教咨询有多少场', '我找到了相关记录。'),
  'missing_count',
)
// 问价钱、人数不是在数文件，不逼着写“几份几场”。
for (const [question, answer] of [
  ['只看附件，告诉我季度陪跑多少钱', '季度陪跑是 3980 元。'],
  ['价格表里入门课是多少？', '入门课 199。'],
  ['私教多少钱', '价格表里没有写。'],
  ['现在有多少人报名', '目前 27 人。'],
  ['两个套餐合计多少钱', '合计 4179 元。'],
  ['入门课多少', '199。'],
  ['这门课要上多少天', '21 天。'],
  ['有多少人报名，一共收了多少钱', '27 人，共 3980 元。'],
]) assert.equal(core.vaultAnswerRetryReason(question, answer), undefined, question)
// 明确在数东西的，保护和 0.7.131 一样：只答钱、拿日期顶替、没答，都算没答。
for (const [question, answer] of [
  ['本月咨询几场，合计多少钱？', '合计 3980 元。'],
  ['统计本月咨询场次，一共收了多少钱', '一共收了 3980 元。'],
  ['这个月私教做了几次，一共多少钱', '一共 3980 元。'],
  ['上月咨询了多少场？', '我找到了相关记录。'],
  ['那上个月做了几次', '找到了相关记录。'],
  ['这个月写了几篇文章', '12 月的文章都在草稿箱。'],
  ['这个月写了多少文章？', '12 月。'],
  ['上个月有多少订单，一共收了多少钱？', '一共收了 3980 元。'],
  ['我的库里有多少文件', '我找到了相关文件。'],
  ['咨询有多少', '我找到了相关记录。'],
  ['咨询做了多少，一共收了多少钱？', '一共收了 3980 元。'],
]) {
  assert.equal(core.vaultAnswerRetryReason(question, answer), 'missing_count', question)
  assert.equal(core.isExplicitCountQuestion(question), true, question)
}
assert.equal(core.vaultAnswerRetryReason('本月咨询几场，合计多少钱？', '一共 5 场，合计 3980 元。'), undefined)
assert.equal(core.vaultAnswerRetryReason('李老师的续费率是多少', '三成左右。'), undefined)
// 不是在数文件的，也得真有数字；一直没给数字就一直算没答。
for (const question of ['订单一共有多少？', '发文总数是多少？', '还剩多少名额？', '季度陪跑多少钱', '一共成交了几单？', '总共录了几期播客？', '合计有几笔退款？']) {
  assert.equal(core.vaultAnswerRetryReason(question, '我找到了相关记录。'), 'missing_count', question)
  assert.equal(core.answerHasNumber('我找到了相关记录，可以再看一下。'), false)
}
assert.equal(core.answerHasNumber('订单主要来自第三方平台。'), false)
assert.equal(core.vaultAnswerRetryReason('订单一共有多少？', '如果没记错，主要是老客户下单。'), 'missing_count')
for (const answer of ['3980 元', '大约三成', '二十七人']) assert.equal(core.answerHasNumber(answer), true, answer)
for (const question of ['私教多少钱', '这份附件一共讲了哪几件事']) assert.equal(core.isExplicitCountQuestion(question), false, question)
// 最后一句只说要去看文件，后面什么都没有。
for (const answer of [
  '我先看一下你附上的课程大纲。', '我现在打开这份笔记看看。', '好的，我先看看附件。', '我把两份附件都读一下。'.replace('我把', '我先把'),
  '我会结合当前笔记《陈老师咨询》里提到的情况来具体分析。先读这篇笔记。',
  '我会结合她的档案给你两条建议。先查找并读取她的档案。', '要准确对比，还需要读到陈老师那篇。先在笔记里查找它。',
  '目前没找到。\n再查一下库里其他以“老师”称呼的记录，看看是不是别的名字。',
  '小禾，我这边还不能确定你刚才说的“课程大纲”对应哪份资料。先帮你查一下课程大纲相关内容。',
]) assert.ok(core.endsWithFileErrand(answer), answer)
for (const answer of [
  '我建议先看看第二周的试听课。', '先看第三份附件。', '先读这份资料，再约第二次沟通。', '我会先从老客户问起。先看这份名单里你最熟的三位。', '我会先抓续费。先看这周到期的客户。', '我先打开了附件，第二周缺少作业。', '先打开笔记，再按 Ctrl+F。', '可以按月退款。需要我再查一下原文吗？',
  '先把客户预算问清楚，再报价。', '先整理客户资料，再约第二次沟通。', '你可以先打开这份文件看第二段。', '读完这份笔记，我的判断是先涨价。',
  '先在笔记里查找它。结果是没有。', '我先说结论：这份大纲整体看下来缺作业。', '大纲一共四周，先定位后内容。', '这份附件讲的是定价，建议你先看看第三条。',
  '我先看一下附件。\n大纲一共六节，缺作业。', '你把大纲发我。我再帮你看。', '先帮你理一下思路，先试卖再涨价。', '先帮你找三个切入点。', '先帮你查一下：课程大纲共六节。', '我先帮您看一下课程安排。',
]) {
  assert.equal(core.endsWithFileErrand(answer), false, answer)
}
for (const [text, paths] of [
  ['{"path":"@2"}', ['@2']], ['```json\n{ "path": "@1" }\n```', ['@1']], ['{"path":"@1"}\n{"path":"@3"}', ['@1', '@3']],
  ['{"path":"@1","offset":0,"maxChars":12000}', ['@1']], ['我先看一下附件。\n{"path":"@2"}', ['@2']], ['我先看一下附件。{"path":"@2"}', ['@2']],
  ['{"calls":[{"id":"read-chen","name":"read_note","arguments":{"path":"@2"}}]}\n', ['@2']],
  ['我先看一下陈老师那篇。\n```json\n{"calls":[{"id":"a","name":"read_note","arguments":{"path":"@2"}}]}\n```', ['@2']],
]) assert.deepEqual(core.extractVaultToolCalls(core.completeBareSceneRead(text)).calls.map((call) => call.arguments.path), paths, text)
for (const text of ['', '{"path":"客户/甲.md"}', '格式是 {"path":"@1"}', '照抄如下：{"path":"@1"}', '{"path":"@1"}\n季度陪跑 3980 元。', '{"title":"@1"}', '```json\n```',
  '{"path":"@1","title":"甲"}', '{"calls":[{"name":"send_mail"}]}', '{"calls":[]}', '示例：{"calls":[{"name":"read_note"}]} 这样写就行。', '请求的写法：\n{"calls":[{"name":"read_note"}]}']) {
  assert.equal(core.completeBareSceneRead(text), text, text)
}
for (const answer of [
  '我先看一下陈老师这份咨询记录，再帮你抓他最核心的卡点。', '我先看一下你发的附件内容。你问的是《课程大纲》这份，对吗？',
  '小禾，我先找陈老师对应的档案，结合咨询记录一起具体分析。', '我先把《陈老师咨询》读完，再给你提炼重点。', '好的，我现在打开这篇看看。', '我先看一下附件。', '我先翻一下所有笔记。',
  '我先看这篇，再结合陈老师的具体情况给你定价建议。', '我先把陈老师那篇看完整，再给你两条贴着她情况的建议。', '我先查一下陈老师的档案，确保这两条建议贴合她的情况。',
  '我先在库里搜一下“李老师”，找到相关资料后再告诉你他主要做什么。', '我先搜一下库里的记录，稍等。', '我先完整看一遍，再帮你找出反复出现的那句话。需要读一下当前这份逐字稿。', '我先查一下有没有李老师的档案，查到就告诉你。',
  '我先把那门课的大纲找出来，再告诉你第一节讲什么。', '我先找一下课程大纲。',
  '我先把大纲找出来，再告诉你第一节讲了什么。', '我先把大纲找出来，再告诉你第1节讲什么。', '小禾，我去核对一下课程大纲，免得只凭“六节”这个数量猜第一节内容。',
]) assert.ok(core.isOnlyFileErrand(answer), answer)
// 上一问刚找到过资料，这一问却让用户贴过来、问是哪份（另由 main.ts 确认这一问什么都没查）。
for (const answer of [
  '小禾，我这边还不确定你指的是哪门课。你刚才问的那份「课程大纲」是哪一门？说一下课程名，我再帮你看第一节讲什么。',
  '小禾，我现在看不到这门课的具体大纲，没法确认第一节讲什么。把课程大纲贴过来，我就能直接告诉你。',
  '我这边还缺刚才那位老师的具体资料，不能凭空判断。你说的是陈老师吗？如果是，我再去查她的咨询内容。',
  '我现在只看到大纲一共 6 节，还没看到第一节的具体内容。你把课程大纲贴过来，我就能帮你确认。',
]) assert.ok(core.asksUserForContent(answer), answer)
for (const answer of [
  '李老师的社群续费率是三成。', '她最担心涨价后没人买，建议先小范围试卖。', '李老师您好，方便的话把上次的记录发给我。', '可以先发一条朋友圈试试反应。',
  '我不确定你指的是哪门，是入门课还是进阶课？', '请把这周的作业发给我，周五前都可以。',
  `没有列出第一节的内容。${'先看需求，再看报价。'.repeat(20)}`,
]) assert.equal(core.asksUserForContent(answer), false, answer)
assert.ok(core.admitsMissingContent('我还没看到第一节的具体内容。'))
for (const answer of ['我先统计一下，再告诉你。', '还没看到复盘的内容，我先读一下再追加。', '我再查一下第一节的内容。', '我来把这段追加到复盘里。'])
  assert.equal(core.admitsMissingContent(answer), false, answer)
for (const answer of [
  '我先看了大纲，第二周缺作业。', '我来看，这份大纲缺作业。', '我先说结论：缺作业。', '我先看价格：季度 3980 元。', '我看好你这个方向。',
  '我先看一下附件。大纲一共六节，缺作业。', '我先看一下附件。\n大纲一共六节，缺作业。', '我来读一下这句：写得很顺。', '我先说说我的看法，第一种更合适。', '我先看看这个问题，核心是定价太低。', '我先帮你找一个切入点，从朋友圈开始。',
  '我先解读一下，这句话是在试探价格。', '我先建议你看看第二周的试听课。', '附件我先不看，今天想聊什么？', '小禾，我先讲讲怎么看客户犹豫，别急着降价。', '我先看一下附件\n大纲一共六节，缺作业',
  '我先看一下这句话，有结果比过程更重要。', '我先看这份表。需要看的是续费率，单看续费人数没意义。', '我先看这份表，拿到报价后就不回复的人最多。', '我先看这一步，找到愿意付费的人更要紧。', '你可以先打开这份文件看第二段。', '先把客户预算问清楚，再报价。', '陈老师做瑜伽，想改成季度陪跑。', '我先看好这个方向，大胆试。',
  '李老师，我先把上次的记录找出来，再跟您约时间。', '我会先把老客户找出来，再约他们聊。', '我先把卖点找出来，再写文案：季度陪跑更省心。', '先找出最想解决的问题，再定价格。', '我先看了第1节，讲了什么是定位。',
  `我先看一下附件。${'大纲一共六节，每节都缺作业和产出。'.repeat(6)}`,
]) assert.equal(core.isOnlyFileErrand(answer), false, answer)
assert.equal(
  core.vaultAnswerRetryReason('合伙人的私教咨询有多少场', '共 274 场，统计到 2026 年 8 月 12 日。'),
  undefined,
)
assert.equal(
  core.vaultAnswerRetryReason('合伙人的私教咨询有多少场', '本轮找到了 8 个相关文件。'),
  'missing_count',
)
assert.equal(
  core.vaultAnswerRetryReason(
    '合伙人的私教咨询有多少场',
    '现有资料不足，无法确认准确场次；目前缺少 2024 年以前的记录。',
  ),
  undefined,
)

assert.equal(
  core.extractVaultToolCalls(`<<<VAULT_TOOL_CALLS>>>{"calls":[{"id":"x","name":"delete_file","arguments":{}}]}<<<VAULT_TOOL_CALLS_END>>>`).invalid,
  true,
)

const plan = core.extractVaultOrganizePlan(`我先给你一份待确认方案。
<<<VAULT_ORGANIZE_PLAN>>>
{"title":"整理收件箱","summary":"按主题归档","operations":[{"type":"create_folder","path":"wiki/产品"},{"type":"move","from":"inbox/产品灵感.md","to":"wiki/产品/产品灵感.md"}],"notes":["确认后才执行"]}
<<<VAULT_ORGANIZE_PLAN_END>>>`)
assert.equal(plan.invalid, false)
assert.equal(plan.plan?.operations.length, 2)
assert.equal(plan.plan?.operations[1].type, 'move')
assert.equal(plan.cleanText, '我先给你一份待确认方案。')

const bareArtifactPlan = {
  title: '生成内容增长PPT',
  summary: '确认后生成，不联网。',
  operations: [{
    type: 'create_artifact',
    path: '$OUTPUT/演示文稿/内容增长三步法.pptx',
    format: 'pptx',
    title: '内容增长三步法',
    content: '# 内容增长三步法',
    presentation: {
      requestedSlideCount: 3,
      slides: [
        { layout: 'cover', headline: '内容增长三步法', body: '从被看见到被成交' },
        {
          layout: 'process',
          headline: '定位—内容—转化',
          body: '先锁定具体人群与高频问题，再持续输出痛点、方法和案例，最后设置明确承接入口。',
          steps: [
            { title: '定位', description: '锁定人群、场景与可验证结果' },
            { title: '内容', description: '持续表达痛点、方法与客户结果' },
            { title: '转化', description: '用诊断、清单或咨询承接下一步' },
          ],
        },
        { layout: 'summary', headline: '今天就开始', body: '完成一句定位、三个选题和一个转化入口。' },
      ],
    },
  }],
}
const barePlan = core.extractVaultOrganizePlan(
  `小霖，我已经补全成恰好 3 页。\n\n${JSON.stringify(bareArtifactPlan)}`,
)
assert.equal(barePlan.plan?.operations[0]?.type, 'create_artifact')
assert.equal(barePlan.cleanText, '小霖，我已经补全成恰好 3 页。')
const ambiguousBarePlans = core.extractVaultOrganizePlan(
  `${JSON.stringify(bareArtifactPlan)}\n${JSON.stringify(bareArtifactPlan)}`,
)
assert.equal(ambiguousBarePlans.plan, undefined, '多个裸方案不能猜选其中一个')

const trashPlan = core.extractVaultOrganizePlan(`<<<VAULT_ORGANIZE_PLAN>>>
{"title":"删除重复笔记","summary":"只移入回收站","operations":[{"type":"trash_note","path":"inbox/重复内容.md","reason":"用户明确要求"}],"notes":["确认后执行"]}
<<<VAULT_ORGANIZE_PLAN_END>>>`)
assert.equal(trashPlan.invalid, false)
assert.equal(trashPlan.plan?.operations[0].type, 'trash_note')
assert.equal(core.operationLabel(trashPlan.plan.operations[0]), '移入回收站：inbox/重复内容.md')

const appendPlan = core.extractVaultOrganizePlan(`<<<VAULT_ORGANIZE_PLAN>>>
{"title":"更新客户档案","summary":"追加咨询记录","operations":[{"type":"append_note","path":"02_Wiki/客户档案/客户甲.md","content":"## 2026-08-15 咨询记录\\n\\n已确认内容"}],"notes":["确认后写入"]}
<<<VAULT_ORGANIZE_PLAN_END>>>`)
assert.equal(appendPlan.invalid, false)
assert.equal(appendPlan.plan?.operations[0].type, 'append_note')
assert.equal(core.operationLabel(appendPlan.plan.operations[0]), '追加到笔记：02_Wiki/客户档案/客户甲.md')

const updatePlan = core.extractVaultOrganizePlan(`<<<VAULT_ORGANIZE_PLAN>>>
{"title":"局部更新","summary":"精确替换","operations":[{"type":"update_note","path":"02_Wiki/客户档案/客户甲.md","replacements":[{"old":"旧行动计划","new":"新行动计划"}]}],"notes":[]}
<<<VAULT_ORGANIZE_PLAN_END>>>`)
assert.equal(updatePlan.invalid, false)
assert.equal(updatePlan.plan?.operations[0].type, 'update_note')

const multiWritePlan = core.extractVaultOrganizePlan(`<<<VAULT_ORGANIZE_PLAN>>>
{"title":"同步更新","summary":"逐篇预览后一次确认","operations":[{"type":"append_note","path":"02_Wiki/客户档案/客户甲.md","content":"## 新记录\\n\\n已确认"},{"type":"create_note","path":"04_Output/行动清单/客户甲.md","content":"# 行动清单"}],"notes":["任一步失败自动回滚"]}
<<<VAULT_ORGANIZE_PLAN_END>>>`)
assert.equal(multiWritePlan.invalid, false)
assert.equal(multiWritePlan.plan?.operations.length, 2)
assert.equal(core.VAULT_NOTE_WRITE_MAX_FILES, 12)

const frontmatterUpdatePlan = core.extractVaultOrganizePlan(`<<<VAULT_ORGANIZE_PLAN>>>
{"title":"更新属性","summary":"精确替换 YAML","operations":[{"type":"update_note","path":"02_Wiki/客户档案/客户甲.md","frontmatter":{"old":"---\\n姓名: 客户甲\\n---","new":"---\\n姓名: 客户甲\\n状态: 已更新\\n---"}}],"notes":[]}
<<<VAULT_ORGANIZE_PLAN_END>>>`)
assert.equal(frontmatterUpdatePlan.invalid, false)
assert.equal(frontmatterUpdatePlan.plan?.operations[0].type, 'update_note')
assert.match(frontmatterUpdatePlan.plan?.operations[0].frontmatter?.new ?? '', /状态: 已更新/)

const artifactPlan = core.extractVaultOrganizePlan(`<<<VAULT_ORGANIZE_PLAN>>>
{"title":"生成方案 Word","summary":"本机生成","operations":[{"type":"create_artifact","path":"$OUTPUT/文档/客户方案.docx","format":"docx","title":"客户方案","content":"# 客户方案\\n\\n## 目标\\n\\n完成本月计划","theme":"brand"}],"notes":["确认后生成"]}
<<<VAULT_ORGANIZE_PLAN_END>>>`)
assert.equal(artifactPlan.invalid, false)
assert.equal(artifactPlan.plan?.operations[0].type, 'create_artifact')
assert.equal(core.operationLabel(artifactPlan.plan.operations[0]), '生成 DOCX：$OUTPUT/文档/客户方案.docx')
assert.equal(artifactPlan.plan.operations[0].template, 'general')

const workbookPlan = core.extractVaultOrganizePlan(`<<<VAULT_ORGANIZE_PLAN>>>
{"title":"生成经营数据 Excel","summary":"本机生成可编辑工作簿","operations":[{"type":"create_artifact","path":"$OUTPUT/表格/经营数据.xlsx","format":"xlsx","title":"经营数据","content":"# 经营数据\\n\\n| 月份 | 收入 |\\n| --- | --- |\\n| 8月 | 12000 |","template":"data-workbook","style":{"bodySizePt":99,"marginMm":1,"accentColor":"#12B76A","headerText":"经营\\u0000数据"}}],"notes":[]}
<<<VAULT_ORGANIZE_PLAN_END>>>`)
assert.equal(workbookPlan.invalid, false)
assert.equal(workbookPlan.plan?.operations[0].type, 'create_artifact')
assert.equal(workbookPlan.plan.operations[0].format, 'xlsx')
assert.equal(workbookPlan.plan.operations[0].template, 'data-workbook')
assert.equal(workbookPlan.plan.operations[0].style.bodySizePt, 20)
assert.equal(workbookPlan.plan.operations[0].style.marginMm, 10)
assert.equal(workbookPlan.plan.operations[0].style.headerText, '经营 数据')

const presentationPlan = core.extractVaultOrganizePlan(`<<<VAULT_ORGANIZE_PLAN>>>
{"title":"生成课程 PPT","summary":"主对话自然生成","operations":[{"type":"create_artifact","path":"$OUTPUT/演示文稿/增长课.pptx","format":"pptx","title":"增长课","content":"# 增长课\\n\\n完整讲义","template":"presentation","presentation":{"template":"course-explainer","subtitle":"行动课","requestedSlideCount":3,"slides":[{"layout":"cover","headline":"增长不是流量游戏。"},{"layout":"process","headline":"把目标拆成四步。","items":["选定一类有明确痛点且愿意付费的目标客户","用真实对话核实场景、需求和决策条件","交付一个能获得反馈的最小成果","记录咨询、转化和复购信号再迭代"],"css":"display:none"},{"layout":"closing","headline":"今天就开始第一步。"}]}}],"notes":[]}
<<<VAULT_ORGANIZE_PLAN_END>>>`)
assert.equal(presentationPlan.invalid, false)
assert.equal(presentationPlan.plan.operations[0].presentation.slides.length, 3)
assert.equal(presentationPlan.plan.operations[0].presentation.requestedSlideCount, 3)
assert.equal(presentationPlan.plan.operations[0].presentation.slides[1].layout, 'process')
assert.equal(presentationPlan.plan.operations[0].presentation.slides[1].css, undefined)

const mismatchedPresentationPlan = core.extractVaultOrganizePlan(`<<<VAULT_ORGANIZE_PLAN>>>
{"title":"错误页数","summary":"必须拒绝","operations":[{"type":"create_artifact","path":"$OUTPUT/演示文稿/错误.pptx","format":"pptx","title":"错误","content":"# 错误","template":"presentation","presentation":{"template":"course-explainer","requestedSlideCount":3,"slides":[{"layout":"cover","headline":"一"},{"layout":"content","headline":"二"},{"layout":"content","headline":"三"},{"layout":"closing","headline":"四"}]}}],"notes":[]}
<<<VAULT_ORGANIZE_PLAN_END>>>`)
assert.equal(mismatchedPresentationPlan.invalid, true, '声明 3 页却提交 4 页时整份方案必须拒绝')

const outputAliasPlan = core.resolveVaultPlanOutputPaths({
  title: '生成行动计划',
  summary: '',
  operations: [{
    type: 'create_note',
    path: '$OUTPUT/行动计划/七天计划.md',
    content: '# 七天计划',
  }],
  notes: [],
}, '04_Output/AI霖子输出')
assert.equal(
  outputAliasPlan.operations[0].path,
  '04_Output/AI霖子输出/行动计划/七天计划.md',
  'create-note 的 $OUTPUT 必须解析为用户当前输出目录',
)

const portableAliasPlan = core.resolveVaultPlanPaths({
  title: '萃取经验',
  summary: '',
  operations: [
    { type: 'move', from: '$RAW/销售逐字稿/客户甲.md', to: '$WIKI/客户档案/客户甲.md' },
    { type: 'create_note', path: 'wiki/知识萃取/客户甲.md', content: '# 客户甲' },
    { type: 'create_note', path: 'output/经验萃取/客户甲.md', content: '# 输出' },
  ],
  notes: [],
}, {
  rawRoot: '01_Raw',
  wikiRoot: '02_Wiki',
  outputRoot: '04_Output/AI霖子输出',
})
assert.equal(portableAliasPlan.operations[0].from, '01_Raw/销售逐字稿/客户甲.md')
assert.equal(portableAliasPlan.operations[0].to, '02_Wiki/客户档案/客户甲.md')
assert.equal(portableAliasPlan.operations[1].path, '02_Wiki/知识萃取/客户甲.md')
assert.equal(portableAliasPlan.operations[2].path, '04_Output/AI霖子输出/经验萃取/客户甲.md')

for (const invalidArtifact of [
  { path: '$OUTPUT/文档/客户方案.pdf', format: 'docx' },
  { path: '../客户方案.docx', format: 'docx' },
  { path: '$OUTPUT/文档/客户方案.exe', format: 'exe' },
]) {
  const extracted = core.extractVaultOrganizePlan(`<<<VAULT_ORGANIZE_PLAN>>>
${JSON.stringify({ title: '错误成品', summary: '', operations: [{ type: 'create_artifact', title: '客户方案', content: '完整内容', ...invalidArtifact }], notes: [] })}
<<<VAULT_ORGANIZE_PLAN_END>>>`)
  assert.equal(extracted.invalid, true)
}

const unsafeWritePlan = core.extractVaultOrganizePlan(`<<<VAULT_ORGANIZE_PLAN>>>
{"title":"错误计划","summary":"越界","operations":[{"type":"create_note","path":"../客户甲.md","content":"内容"}],"notes":[]}
<<<VAULT_ORGANIZE_PLAN_END>>>`)
assert.equal(unsafeWritePlan.invalid, true)

const recoveredPlanWithWrongEndMarker = core.extractVaultOrganizePlan(`已完成真实扫描，确认后才会生成。
<<<VAULT_ORGANIZE_PLAN>>>
${JSON.stringify({
  title: '生成周报',
  summary: '本机确认后生成',
  operations: [{
    type: 'create_artifact',
    path: '$OUTPUT/经营周报/测试周报.html',
    format: 'html',
    title: '测试周报',
    content: '# 测试周报\n\n完整正文',
  }],
  notes: [],
})}
<<<VAULT_ORGANIZE_PLAN>>>`)
assert.equal(recoveredPlanWithWrongEndMarker.invalid, false)
assert.equal(recoveredPlanWithWrongEndMarker.plan?.title, '生成周报')
assert.equal(recoveredPlanWithWrongEndMarker.cleanText, '已完成真实扫描，确认后才会生成。')
assert.doesNotMatch(recoveredPlanWithWrongEndMarker.cleanText, /VAULT_ORGANIZE_PLAN/)

const validPlanWithTrailingMarker = core.extractVaultOrganizePlan(`已准备好。
<<<VAULT_ORGANIZE_PLAN>>>
${JSON.stringify({
  title: '新建测试笔记',
  summary: '',
  operations: [{ type: 'create_note', path: '02_Wiki/测试.md', content: '# 测试' }],
  notes: [],
})}
<<<VAULT_ORGANIZE_PLAN_END>>>
<<<VAULT_ORGANIZE_PLAN>>>`)
assert.equal(validPlanWithTrailingMarker.invalid, false)
assert.equal(validPlanWithTrailingMarker.cleanText, '已准备好。')
assert.doesNotMatch(validPlanWithTrailingMarker.cleanText, /VAULT_ORGANIZE_PLAN/)
assert.equal(core.VAULT_NOTE_WRITE_MAX_CHARS, 30000)

const vaultAgentSource = readFileSync(new URL('../src/vault-agent.ts', import.meta.url), 'utf8')
assert.match(
  vaultAgentSource,
  /preferredFolders[\s\S]*readPolicy\.fallbackToWholeVault[\s\S]*searchedScope = 'whole-vault-fallback'/,
  '整库权限的 Skill 必须先搜用户指定文件夹，无命中才扩到整个 Vault',
)
assert.match(
  vaultAgentSource,
  /readPolicy\?\.scope === 'current-note'[\s\S]{0,120}readPolicy\?\.scope === 'user-specified-files'[\s\S]{0,180}不能搜索整个 Vault/,
  '只读当前材料的 Skill 必须在工具执行层拒绝扩大检索',
)
assert.match(
  vaultAgentSource,
  /readScope && readScope !== 'whole-vault'[\s\S]{0,120}只有 whole-vault Skill 才能调用/,
  '非整库 Skill 不得借最近文档工具绕过读取范围',
)
assert.match(
  vaultAgentSource,
  /客户档案父目录不存在/,
  '官方咨询闭环必须在确认卡前拦截猜测的客户库目录',
)
assert.match(
  vaultAgentSource,
  /metadataDiscovery[\s\S]{0,120}assertSkillReadPathAllowed/,
  'current-note Skill 只能在 manifest 明确授权后列目录元数据，不能读取其他正文',
)
const mainSource = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
assert.match(
  mainSource,
  /localSkillReadPolicy\?\.scope === 'whole-vault'[\s\S]*localSkillContext\.allowedReadFolders = \[folder\.path\]/,
  '主对话必须把用户说出的优先文件夹锁定到 Skill 本轮上下文',
)
assert.match(
  mainSource,
  /localSkillReadPolicy\.fixedFolder[\s\S]*resolveVaultBoundPath\(localSkillReadPolicy\.fixedFolder[\s\S]*getAbstractFileByPath\(fixedFolder\)[\s\S]*allowedReadFolders = \[locked\.path\]/,
  '导入时选择的固定文件夹必须在每次运行时重新核实并自动锁定',
)
assert.match(
  mainSource,
  /consultation-preload-client-library/,
  '官方咨询闭环必须预读客户库目录，避免把安全轮次浪费在固定前置资料上',
)
assert.match(
  mainSource,
  /hasPreloadedCreateSkillEvidence[\s\S]*?'deferred_answer'/,
  '官方成品 Skill 已有预读证据时必须强制生成确认方案，不得误报未调用工具',
)
assert.match(
  mainSource,
  /record\.name === 'propose_artifact'[\s\S]{0,1100}template: args\.template,[\s\S]{0,160}style: args\.style,[\s\S]{0,160}presentation: args\.presentation/,
  '原生 propose_artifact 必须把受控模板、样式与 PPT 页面设计稿交给本机预检，不能静默丢失',
)
assert.match(
  mainSource,
  /seenVaultReadCallSignatures[\s\S]*vaultToolCallSignature\(call\)[\s\S]*executeCalls\(freshCalls, undefined, this\.vaultAccess\)/,
  '原生文件引擎必须缓存同任务内相同参数的只读调用，避免回退前反复读同一文件',
)
assert.match(
  mainSource,
  /freshReadCalls[\s\S]*vaultToolCallSignature\(call\)[\s\S]*executeVaultReads\(freshReadCalls\)/,
  '兼容通道必须复用同一份判重状态，跨通道重复读取不能再次执行',
)
assert.match(
  mainSource,
  /webSearchNativeRouting[\s\S]*nativeAvailable[\s\S]*本轮只授权了外部公开资料搜索，没有开放 Vault 文件读取/,
  '联网成品可以进入原生通道，但未授权时任何 Vault 读取都必须失败关闭',
)
assert.match(
  mainSource,
  /nativeAvailable = Boolean\(input\.resumeQuestion\) \|\| Boolean\(input\.localSkillContext\)/,
  '明确调用的本地 Skill 必须进入原生函数工具通道，不能继续只靠散文标记协议',
)
assert.match(
  mainSource,
  /runLocalSkillAction[\s\S]*localSkillCalls[\s\S]*read_skill_file[\s\S]*propose_skill_action/,
  '原生通道必须真实执行 Skill 文件读取与逐步确认动作',
)
assert.match(
  mainSource,
  /readCalls\.length > 0[\s\S]{0,180}retryHint: 'local_skill_tool_required'/,
  '只读 Skill 文件后必须继续原生工具轮，禁止用普通文字假确认',
)
assert.match(
  mainSource,
  /if \(input\.localSkillContext && nextBody && previousResponseId\)[\s\S]{0,900}disableTools: true[\s\S]{0,500}if \(finalText\) return finalText/,
  '本地 Skill 读满工具轮次后必须禁用工具再收尾一次，不能直接报 no final text',
)
assert.match(
  mainSource,
  /answer = stripVaultInternalTurnMarkers\(answer\)/,
  '所有主对话出口都必须剥离内部路由标记',
)
assert.match(
  mainSource,
  /presentationSlideCountProblem\(input\.question, plan\.plan\.operations\[0\]\)[\s\S]*PPT 页数与要求不一致，已要求 AI 重新生成/,
  '主对话必须在确认卡前把用户明确页数与实际 slides 做确定性比对',
)
assert.match(
  mainSource,
  /presentationContentProblem\(plan\.plan\.operations\[0\]\)[\s\S]*this\.activityStep\(`🧩 \$\{contentProblem\}`/,
  '主对话必须在确认卡前拦住只有栏目词的空洞 PPT，并把具体失败页反馈给模型和用户',
)
assert.match(
  mainSource,
  /这份 PPT 方案已由后面的自然语言修订版替代[\s\S]*latestPendingPptOfferByPath/,
  '同一路径的新版 PPT 方案必须让旧确认卡失效，避免自然语言改稿后误生成旧版',
)

assert.equal(core.normalizeVaultRelativePath('../secret.md'), null)
assert.equal(core.normalizeVaultRelativePath('/absolute/file.md'), null)
assert.equal(core.normalizeVaultRelativePath('.obsidian/plugins/x'), null)
assert.equal(core.isProtectedVaultPath('AGENTS.md'), true)
assert.equal(core.isProtectedVaultPath('system/skills/demo/SKILL.md'), true)
assert.equal(core.isProtectedVaultPath('㊙️财务/收入.md'), false)
assert.equal(core.isProtectedVaultPath('wiki/产品.md'), false)

// 保护原因分类：Skill 目录跟隐藏目录/回收站/AGENTS.md 性质不同
assert.equal(core.protectedVaultPathReason('05_System/Skills', '05_System/Skills'), 'skills-root')
assert.equal(core.protectedVaultPathReason('.obsidian/plugins', '05_System/Skills'), 'hidden')
assert.equal(core.protectedVaultPathReason('.trash/旧稿.md', '05_System/Skills'), 'trash')
assert.equal(core.protectedVaultPathReason('AGENTS.md', '05_System/Skills'), 'agent-file')
assert.equal(core.protectedVaultPathReason('02_Wiki/产品.md', '05_System/Skills'), null)

// 「一键生成目录」把 Skill 目录列进方案时，新建空文件夹放行……
assert.equal(core.shouldBlockPlanPath('05_System/Skills', 'create_folder', '05_System/Skills'), false)
assert.equal(core.shouldBlockPlanPath('05_System', 'create_folder', '05_System/Skills'), false)
// ……但读写里面的内容照样拦死
assert.equal(core.shouldBlockPlanPath('05_System/Skills/demo/SKILL.md', 'create_note', '05_System/Skills'), true)
assert.equal(core.shouldBlockPlanPath('05_System/Skills/x.docx', 'create_artifact', '05_System/Skills'), true)
assert.equal(core.shouldBlockPlanPath('05_System/Skills/a.md', 'move', '05_System/Skills'), true)
// 隐藏目录 / 回收站 即使是 create_folder 也绝不放行
assert.equal(core.shouldBlockPlanPath('.obsidian/plugins', 'create_folder', '05_System/Skills'), true)
assert.equal(core.shouldBlockPlanPath('.trash/x', 'create_folder', '05_System/Skills'), true)
// 2026-08-18 Alina 拍板开放：12 轮 + 36 万字符预算（打卡营批量整理实测 6 轮/10 万必撞顶）
assert.equal(core.VAULT_AGENT_MAX_ROUNDS, 12)
assert.equal(core.VAULT_AGENT_MAX_TOTAL_RESULT_CHARS, 360_000)
assert.equal(core.VAULT_AGENT_BATCH_MAX_ROUNDS, 36)
assert.equal(core.VAULT_TASK_MAX_CANDIDATES, 120)
assert.equal(core.VAULT_AGENT_BATCH_MAX_TOTAL_RESULT_CHARS, 1_000_000)
assert.equal(core.isVaultBatchTask('批量总结这个文件夹里的所有逐字稿'), true)
assert.equal(core.isVaultBatchTask('逐份处理这些客户档案'), true)
assert.equal(core.isVaultBatchTask('总结当前打开的笔记'), false)
assert.equal(core.isVaultBatchTask('帮我找一份 Obsidian 资料'), false)
// 0.7.121：「文件夹里/下」只说明文件在哪，不代表要处理一批。点名单份文件的请求
// 被判成批量后，搜索顺带命中的无关文件全进必读清单，方案被无限打回（真实用户原话）。
assert.equal(
  core.isVaultBatchTask('帮我把raw文件夹下面根据销售逐字稿“小A-第一次售前诊断对话”，在wiki文件下按照客户档案模板生成客户档案'),
  false,
)
// 0.7.66 的真机验收原句；0.7.92 引入批量判定后它同样被误判。
assert.equal(core.isVaultBatchTask('帮我根据raw文件夹里面小A的资料，在wiki里面生成一份小A的客户档案'), false)
assert.equal(core.isVaultBatchTask('总结 raw 文件夹里的这份逐字稿'), false)
// 显式数量词仍然进入批量：整夹、全部、逐份都不受影响。
assert.equal(core.isVaultBatchTask('把raw文件夹下所有逐字稿逐份整理成客户档案'), true)
assert.equal(core.isVaultBatchTask('整理整个文件夹的资料'), true)
// 粘贴进来的长正文不参与批量判定：只看开头和结尾的指令部分。
{
  const pasted = '我们把所有内容都过了一遍，然后总结每个环节的资料。'.repeat(40)
  assert.ok(pasted.length > core.VAULT_BATCH_INSTRUCTION_WINDOW_CHARS * 2)
  assert.equal(
    core.isVaultBatchTask(`把下面这份咨询逐字稿写成一份咨询简报。${'。'.repeat(320)}${pasted}${'。'.repeat(320)}以上是原文，谢谢。`),
    false,
    '正文里碰巧出现的数量词不得把单份任务判成批量',
  )
  assert.equal(
    core.isVaultBatchTask(`请批量总结 raw 里的所有逐字稿。${'。'.repeat(320)}${pasted}`),
    true,
    '写在开头的批量指令仍然生效',
  )
  assert.equal(
    core.isVaultBatchTask(`${pasted}${'。'.repeat(320)}以上是背景。请逐份处理这些客户档案。`),
    true,
    '写在结尾的批量指令仍然生效',
  )
}

// ── 预算并入：去重 / 截断 / 用尽提示（0.7.45）──
{
  const item = (id, output, ok = true) => ({ callId: id, name: 'read_note', ok, output })
  // 内容完全相同的重复读取只保留一份
  const deduped = core.appendToolResultsWithinBudget(
    [item('a', '同一段内容')],
    [item('b', '同一段内容'), item('c', '新内容')],
  )
  assert.equal(deduped.results.length, 2)
  assert.equal(deduped.exhausted, false)
  // 超预算：截断 + 追加「预算已用满」提示，不报错
  const over = core.appendToolResultsWithinBudget(
    [item('a', 'x'.repeat(90))],
    [item('b', 'y'.repeat(100))],
    120,
  )
  assert.equal(over.exhausted, true)
  assert.ok(over.results.some((entry) => entry.output === core.VAULT_AGENT_BUDGET_EXHAUSTED_NOTE))
  assert.ok(over.results[1].output.includes('内容截断'))
  // 再次并入不重复追加提示
  const again = core.appendToolResultsWithinBudget(over.results, [item('d', 'z'.repeat(50))], 120)
  assert.equal(
    again.results.filter((entry) => entry.output === core.VAULT_AGENT_BUDGET_EXHAUSTED_NOTE).length,
    1,
  )
  // 完全相同的失败提示也只保留一次，避免模型重复犯错时把上下文塞满
  const errors = core.appendToolResultsWithinBudget(
    [item('a', '读取失败', false)],
    [item('b', '读取失败', false)],
  )
  assert.equal(errors.results.length, 1)
}
assert.equal(
  core.isVaultAgentToolAllowed('read_skill_file', { vault: false, localSkill: true }),
  true,
)
assert.equal(
  core.isVaultAgentToolAllowed('read_note', { vault: false, localSkill: true }),
  false,
)
assert.equal(
  core.isVaultAgentToolAllowed('propose_skill_action', { vault: false, localSkill: true }),
  true,
)
assert.equal(
  core.localSkillAnswerRetryReason('当前环境没有 read_skill_file，也无法调用 propose_skill_action。'),
  'missing_tool_use',
)
assert.equal(
  core.localSkillAnswerRetryReason('我先检查环境，接下来再生成分镜。'),
  'deferred_answer',
)
assert.equal(
  core.localSkillAnswerRetryReason('当前环境检查需要调用本机 node 运行检测脚本。请确认执行环境检查。'),
  'missing_tool_use',
)
assert.equal(
  core.localSkillAnswerRetryReason('当前环境检查需要运行本地检测脚本，但我这边没有可用的本地执行入口。'),
  'missing_tool_use',
)
assert.equal(
  core.localSkillAnswerRetryReason('按流程，下一步应执行 node scripts/doctor.mjs --json。'),
  'deferred_answer',
)
assert.equal(
  core.localSkillAnswerRetryReason('下面是 6 幕分镜，请确认文字、时长和品牌配色。'),
  undefined,
)

const skillRead = core.extractVaultToolCalls(`<<<VAULT_TOOL_CALLS>>>
{"calls":[{"id":"skill-1","name":"read_skill_file","arguments":{"path":"references/workflow.md","offset":12000}}]}
<<<VAULT_TOOL_CALLS_END>>>`)
assert.equal(skillRead.invalid, false)
assert.equal(skillRead.calls[0].name, 'read_skill_file')

const actionProposal = core.extractVaultToolCalls(`<<<VAULT_TOOL_CALLS>>>
{"calls":[{"id":"action-1","name":"propose_skill_action","arguments":{"label":"生成示例","program":"python","args":["$SKILL/scripts/demo.py"],"cwd":"$VAULT","writes":["$OUTPUT/demo.txt"]}}]}
<<<VAULT_TOOL_CALLS_END>>>`)
assert.equal(actionProposal.invalid, false)
assert.equal(actionProposal.calls[0].name, 'propose_skill_action')

// ── 整理方案预检：确认卡出现前拦下注定失败的方案（2026-08-17 客户反馈）──
{
  const vault = new Map([
    ['01_Raw', 'folder'],
    ['01_Raw/卢欣怡', 'folder'],
    ['01_Raw/卢欣怡/职业测评.pdf', 'file'],
    ['02_Wiki', 'folder'],
    ['02_Wiki/占位.md', 'file'],
  ])
  const lookup = (path) => vault.get(path) ?? null

  // 合法方案：新建文件夹 + 移动真实存在的 PDF → 零问题
  const okPlan = {
    title: '整理卢欣怡资料',
    summary: '',
    notes: [],
    operations: [
      { type: 'create_folder', path: '02_Wiki/卢欣怡' },
      { type: 'move', from: '01_Raw/卢欣怡/职业测评.pdf', to: '02_Wiki/卢欣怡/职业测评.pdf' },
    ],
  }
  assert.deepEqual(core.collectOrganizePlanProblems(okPlan, lookup, '05_System/Skills'), [])

  // 猜错的源路径 + 保护目录 + 目标已存在：一次列出全部问题
  const badPlan = {
    title: '整理',
    summary: '',
    notes: [],
    operations: [
      { type: 'move', from: '01_Raw/不存在.pdf', to: '02_Wiki/x.pdf' },
      { type: 'move', from: '01_Raw/卢欣怡/职业测评.pdf', to: '02_Wiki/占位.md' },
      { type: 'move', from: '.obsidian/app.json', to: '02_Wiki/app.json' },
    ],
  }
  const problems = core.collectOrganizePlanProblems(badPlan, lookup, '05_System/Skills')
  assert.ok(problems.some((item) => item.includes('源文件不存在：01_Raw/不存在.pdf')), problems.join(' / '))
  assert.ok(problems.some((item) => item.includes('目标已存在')), problems.join(' / '))
  assert.ok(problems.some((item) => item.includes('不能改变文件类型')), problems.join(' / '))
  assert.ok(problems.some((item) => item.includes('保护目录')), problems.join(' / '))

  // 组合约束：删除必须纯删除成卡，不能与其他操作混排（v0.7.42 起允许批量）
  const mixedTrash = {
    title: '',
    summary: '',
    notes: [],
    operations: [
      { type: 'trash_note', path: '02_Wiki/占位.md' },
      { type: 'create_folder', path: '02_Wiki/新目录' },
    ],
  }
  assert.ok(
    core.collectOrganizePlanProblems(mixedTrash, lookup, '05_System/Skills')
      .some((item) => item.includes('移入回收站的方案不能混入')),
  )

  // v0.7.42：批量删除任意文件类型（含非 md 附件和文件夹）→ 预检零问题
  const batchTrash = {
    title: '清理演示产物',
    summary: '',
    notes: [],
    operations: [
      { type: 'trash_note', path: '02_Wiki/占位.md' },
      { type: 'trash_note', path: '01_Raw/卢欣怡/职业测评.pdf' },
    ],
  }
  assert.deepEqual(core.collectOrganizePlanProblems(batchTrash, lookup, '05_System/Skills'), [])

  // 文件夹可删，但目标嵌套在另一个待删文件夹内必须报重复
  const nestedTrash = {
    title: '',
    summary: '',
    notes: [],
    operations: [
      { type: 'trash_note', path: '01_Raw/卢欣怡' },
      { type: 'trash_note', path: '01_Raw/卢欣怡/职业测评.pdf' },
    ],
  }
  assert.ok(
    core.collectOrganizePlanProblems(nestedTrash, lookup, '05_System/Skills')
      .some((item) => item.includes('已在待删除文件夹')),
  )

  // 重复目标与不存在的目标分别报错
  const dupTrash = {
    title: '',
    summary: '',
    notes: [],
    operations: [
      { type: 'trash_note', path: '02_Wiki/占位.md' },
      { type: 'trash_note', path: '02_Wiki/占位.md' },
      { type: 'trash_note', path: '02_Wiki/不存在.png' },
    ],
  }
  {
    const problems = core.collectOrganizePlanProblems(dupTrash, lookup, '05_System/Skills')
    assert.ok(problems.some((item) => item.includes('重复的删除目标：02_Wiki/占位.md')))
    assert.ok(problems.some((item) => item.includes('没有找到要移入回收站的文件或文件夹：02_Wiki/不存在.png')))
  }

  // 目标父路径被文件占用（执行时 ensureFolder 必炸）→ 预检就要报
  const fileAsFolder = {
    title: '',
    summary: '',
    notes: [],
    operations: [
      { type: 'move', from: '01_Raw/卢欣怡/职业测评.pdf', to: '02_Wiki/占位.md/职业测评.pdf' },
    ],
  }
  assert.ok(
    core.collectOrganizePlanProblems(fileAsFolder, lookup, '05_System/Skills')
      .some((item) => item.includes('目标父路径不是文件夹：02_Wiki/占位.md')),
  )

  // 移动文件夹到自己内部 + 父子同移
  const selfMove = {
    title: '',
    summary: '',
    notes: [],
    operations: [
      { type: 'move', from: '01_Raw/卢欣怡', to: '01_Raw/卢欣怡/子目录' },
      { type: 'move', from: '01_Raw/卢欣怡/职业测评.pdf', to: '02_Wiki/职业测评.pdf' },
    ],
  }
  const selfMoveProblems = core.collectOrganizePlanProblems(selfMove, lookup, '05_System/Skills')
  assert.ok(selfMoveProblems.some((item) => item.includes('不能把文件夹移动到自己内部')))
  assert.ok(selfMoveProblems.some((item) => item.includes('不能同时移动父文件夹和其中的子文件')))

  // 写入父文件夹内的笔记时，不能在同一个事务里移动该父文件夹。
  const writeInsideMovedFolder = {
    title: '',
    summary: '',
    notes: [],
    operations: [
      { type: 'create_note', path: '01_Raw/卢欣怡/新笔记.md', content: '# 新笔记' },
      { type: 'move', from: '01_Raw/卢欣怡', to: '02_Wiki/卢欣怡' },
    ],
  }
  assert.ok(
    core.collectOrganizePlanProblems(writeInsideMovedFolder, lookup, '05_System/Skills')
      .some((item) => item.includes('写入笔记并移动它所在的路径')),
  )
}

// 确认执行失败 → 合成工具结果交回模型（复用 read_note 通道）
{
  const failure = core.buildVaultExecuteFailureToolResult('整理卢欣怡资料', '源文件不存在：01_Raw/x.pdf')
  assert.equal(failure.callId, 'vault-execute-failure')
  assert.equal(failure.name, 'read_note')
  assert.equal(failure.ok, false)
  assert.ok(failure.output.includes('本机执行失败'))
  assert.ok(failure.output.includes('源文件不存在：01_Raw/x.pdf'))
  assert.ok(failure.output.includes('list_folder'))
}

for (const text of ['[[?]]', '……', '\n', '？']) assert.equal(core.isBlankAnswer(text), true, text)
assert.equal(core.isBlankAnswer('{"?":"No"}', '第一步做什么'), true)
assert.equal(core.isBlankAnswer('```json\n{"?":"No"}\n```', '第一步做什么'), true)
assert.equal(core.isBlankAnswer('{"价格":"3980"}', '用 JSON 给我价格'), false)
assert.equal(core.isBlankAnswer('{"operations":[{"type":"move"}]}', '整理一下'), false)
for (const text of ['好', '👍', '✓', '√', '3', 'OK', '**三成**']) assert.equal(core.isBlankAnswer(text), false, text)
// 连着空：马上再问一次，还空就等一下再问，第三次才请用户重问
assert.deepEqual([1, 2, 3, 4].map((n) => core.afterEmptyAnswer(n)), [{ retry: true, waitMs: 0 }, { retry: true, waitMs: 3000 }, { retry: false, waitMs: 0 }, { retry: false, waitMs: 0 }])
// 真 AI 出过的：标记的括号写成 Obsidian 双链的样子，整段指令被当成回答显示出来。
const bracketed = core.normalizeVaultMarkers('[[VAULT_TOOL_CALLS]]\n{"calls":[{"id":"a","name":"read_note","arguments":{"path":"@2"}}]}\n[[VAULT_TOOL_CALLS_END]]')
assert.equal(core.extractVaultToolCalls(bracketed).calls[0]?.arguments.path, '@2')
assert.equal(core.extractVaultToolCalls(bracketed).cleanText, '')
// 不挑括号：外面写成什么样、有没有代码框、结束标记贴不贴着 JSON，都认；只是聊到这个词不动
for (const [a, b] of [['⟪', '⟫'], ['《', '》'], ['<<', '>>'], ['＜＜＜', '＞＞＞'], ['【', '】'], ['**', '**'], ['', ''], ['<<<', '>>>']]) for (const body of ['\n{"calls":[{"id":"a","name":"vault_search","arguments":{"query":"何姐"}}]}\n', '{"calls":[{"id":"a","name":"vault_search","arguments":{"query":"何姐"}}]}', '\n```json\n{"calls":[{"id":"a","name":"vault_search","arguments":{"query":"何姐"}}]}\n```\n']) {
  const got = core.extractVaultToolCalls(core.normalizeVaultMarkers(`我先找一下。\n${a}VAULT_TOOL_CALLS${b}${body}${a}VAULT_TOOL_CALLS_END${b}`))
  assert.deepEqual([got.calls[0]?.arguments.query, got.invalid, got.cleanText], ['何姐', false, '我先找一下。'], a + body)
}
for (const text of ['插件里的 VAULT_TOOL_CALLS 是内部标记。', '（VAULT_TOOL_CALLS）和“VAULT_ORGANIZE_PLAN”是什么意思？', '[[VAULT_TOOL_CALLS 说明]]', '写成 VAULT_TOOL_CALLS {} 就行', '示例 VAULT_TOOL_CALLS: {"x":1}', '《AI_LINZI_IMAGE_REQUEST》\n{"prompt":"海边"}']) assert.equal(core.normalizeVaultMarkers(text), text)
{ // 两段紧贴着，谁也不能吃掉谁的括号；标准写法一个字都不变
  const one = (q) => `<<<VAULT_TOOL_CALLS>>>{"calls":[{"id":"${q}","name":"vault_search","arguments":{"query":"${q}"}}]}<<<VAULT_TOOL_CALLS_END>>>`
  const plan = '<<<VAULT_ORGANIZE_PLAN>>>{"summary":"a"}<<<VAULT_ORGANIZE_PLAN_END>>>'
  for (const text of [one('甲') + one('乙'), one('甲') + plan, plan + one('甲'), plan + plan]) assert.equal(core.normalizeVaultMarkers(text), text)
  assert.deepEqual(core.extractVaultToolCalls(core.normalizeVaultMarkers((one('甲') + one('乙')).replaceAll('<<<', '⟪').replaceAll('>>>', '⟫'))).calls.map((x) => x.arguments.query), ['甲', '乙'])
}
{ const at = Date.now(); for (const unit of [' ', '\n', '*', '}', '} \t', '[ ']) core.normalizeVaultMarkers(unit.repeat(100_000)); assert.ok(Date.now() - at < 2_000, '很长的空白或符号不能卡住') }
assert.equal(core.normalizeVaultMarkers('参考 [[陈老师咨询]] 和 [[VAULT 使用说明]]'), '参考 [[陈老师咨询]] 和 [[VAULT 使用说明]]')

console.log('vault agent protocol tests passed')

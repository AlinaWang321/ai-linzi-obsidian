import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'

const bundled = await build({
  entryPoints: ['src/vault-search-core.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})
const source = bundled.outputFiles[0].text
const core = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)

const docs = [
  {
    path: '客户咨询/张老师咨询记录.md',
    filename: '张老师咨询记录.md',
    text: '# 咨询结论\n张老师目前最需要解决的是高客单产品定位和成交路径。',
  },
  {
    path: '内容素材/高客单产品案例.md',
    filename: '高客单产品案例.md',
    text: '# 产品案例\n先明确客户问题，再设计交付路径，最后完成高客单产品定位。',
  },
  {
    path: '生活/旅行.md',
    filename: '旅行.md',
    text: '周末去了海边散步。',
  },
  {
    path: '㊙️财务/收入.md',
    filename: '收入.md',
    text: '内部年度预算秘密，只用于确认普通用户文章不会被名称符号排除。',
  },
  {
    path: '.obsidian/plugins/private.md',
    filename: 'private.md',
    text: '高客单产品定位。',
  },
]

const results = core.searchVaultDocuments('帮我找张老师的高客单产品定位', docs)
assert.ok(results.length >= 1)
assert.equal(results[0].path, '客户咨询/张老师咨询记录.md')
assert.ok(results.every((result) => !result.path.startsWith('.obsidian/')))
assert.ok(results[0].excerpt.includes('高客单产品定位'))
assert.deepEqual(core.searchVaultDocuments('你好', docs), [])

const shortAliasDocs = [
  {
    path: '客户档案/小B.md',
    filename: '小B.md',
    text: '小B 想做高客单咨询产品。',
  },
]
assert.deepEqual(core.searchVaultDocuments('小B', shortAliasDocs), [], '自动预扫仍保留超短输入门槛')
assert.equal(
  core.searchVaultDocuments('小B', shortAliasDocs, { explicit: true })[0]?.path,
  '客户档案/小B.md',
  'Agent 显式 vault_search 必须能搜到两字代号',
)

const privateNamedResults = core.searchVaultDocuments('内部年度预算秘密', docs)
assert.equal(privateNamedResults[0]?.path, '㊙️财务/收入.md')

const configurableSkillResults = core.searchVaultDocuments(
  '客户可读简报',
  [
    ...docs,
    {
      path: '05_System/AI工作流/consultation-brief/SKILL.md',
      filename: 'SKILL.md',
      text: '把咨询逐字稿整理成客户可读简报。',
    },
  ],
  { excludedFolders: ['05_System/AI工作流'] },
)
assert.ok(
  configurableSkillResults.every(
    (result) => !result.path.startsWith('05_System/AI工作流/'),
  ),
)
assert.equal(
  core.isPathInsideFolder(
    '05_System/AI工作流/consultation-brief/SKILL.md',
    '05_System/AI工作流',
  ),
  true,
)

const limited = core.searchVaultDocuments('高客单产品定位', docs, {
  maxSources: 1,
  maxExcerptChars: 240,
  maxTotalChars: 240,
})
assert.equal(limited.length, 1)
assert.equal(limited[0].path, '内容素材/高客单产品案例.md')
assert.ok(limited[0].excerpt.length <= 240)

const boundaryDocs = Array.from({ length: 8 }, (_, index) => ({
  path: `边界测试/长文${index + 1}.md`,
  filename: `长文${index + 1}.md`,
  text: `${'前置内容'.repeat(900)} 精确边界词 ${'后置内容'.repeat(900)}`,
}))
const boundaryResults = core.searchVaultDocuments('精确边界词', boundaryDocs, {
  maxSources: 8,
  maxExcerptChars: 4_000,
  maxTotalChars: 20_000,
})
assert.ok(boundaryResults.reduce((sum, item) => sum + item.excerpt.length, 0) <= 20_000)

const transcriptNow = new Date(2026, 6, 24, 18, 0, 0).getTime()
const transcriptResults = core.searchVaultDocuments(
  '总结今天跟雷琼的咨询逐字稿，在raw文件夹里',
  [
    {
      path: '01_Raw/课程与密训逐字稿/2025.05_运营逐字稿.txt',
      filename: '2025.05_运营逐字稿.txt',
      text: '咨询逐字稿需要从 Raw 文件夹整理，总结咨询内容并更新工作流。'.repeat(80),
      mtime: new Date(2025, 4, 10).getTime(),
    },
    {
      path: '01_Raw/学员商业私教咨询逐字稿/2026.07/20260724133543-雷琼老师第二次商业私教课-逐字稿文本-1.txt',
      filename: '20260724133543-雷琼老师第二次商业私教课-逐字稿文本-1.txt',
      text: '今天与雷琼老师讨论第二次商业私教课，包含定位、产品和下一步行动。',
      mtime: new Date(2026, 6, 24, 16, 51, 15).getTime(),
    },
    {
      path: '01_Raw/学员商业私教咨询逐字稿/2026.03/20260312-雷琼老师第一次咨询-逐字稿.txt',
      filename: '20260312-雷琼老师第一次咨询-逐字稿.txt',
      text: '雷琼老师第一次咨询逐字稿，讨论初始定位。',
      mtime: new Date(2026, 2, 12).getTime(),
    },
  ],
  { nowMs: transcriptNow },
)
assert.equal(
  transcriptResults[0]?.path,
  '01_Raw/学员商业私教咨询逐字稿/2026.07/20260724133543-雷琼老师第二次商业私教课-逐字稿文本-1.txt',
)

const courseTranscriptDocs = [
  '01_Raw/课程逐字稿/20260821091806-Obsidian X AI霖子打卡营直播课-逐字稿文本-1.txt',
  '01_Raw/课程逐字稿/20260818094644-Obsidian X AI霖子打卡营直播课-逐字稿文本-1(1).txt',
  '01_Raw/课程逐字稿/20260819094350-Obsidian X AI霖子打卡营直播课-逐字稿文本-1(1).txt',
  '01_Raw/课程逐字稿/20260817093857-Obsidian X AI霖子打卡营直播课-逐字稿文本-1(1).txt',
].map((path) => ({
  path,
  filename: path.split('/').at(-1),
  text: 'Obsidian X AI霖子实操营课程逐字稿。',
}))
assert.equal(
  core.searchVaultDocuments('20260818日期的obsidian课程逐字稿', courseTranscriptDocs, { explicit: true })[0]?.path,
  '01_Raw/课程逐字稿/20260818094644-Obsidian X AI霖子打卡营直播课-逐字稿文本-1(1).txt',
  '日期 + 中英混合的模糊文件名必须命中正确那一份',
)
assert.equal(
  core.searchVaultDocuments('课程逐字稿/obsidianx AI霖子实操营', courseTranscriptDocs, { explicit: true }).length,
  4,
  '指向包含多份文件的课程范围时，不得只返回或强制唯一文件',
)

assert.equal(core.isVaultSearchPathExcluded('㊙️财务/收入.md'), false)
assert.equal(core.isVaultSearchPathExcluded('.obsidian/plugins/private.md'), true)
assert.equal(core.isVaultSearchPathExcluded('trash/旧文章.md'), true)
assert.equal(core.isVaultSearchPathExcluded('05_System/_sub-agent-summaries.md'), true)
assert.equal(core.isVaultSearchPathExcluded('AGENTS.md'), true)
assert.equal(core.isVaultSearchPathExcluded('system/skills/咨询简报.md'), true)
assert.equal(core.isVaultSearchPathExcluded('system/skills/咨询简报/SKILL.md'), true)
assert.equal(core.isVaultSearchPathExcluded('私人日记/今天.md'), false)

const monthlyFact = core.buildVaultLocalFact(
  '2026年7月份我一共做了多少场咨询？',
  [
    {
      path: '01_Raw/咨询逐字稿/2026.07/20260701103000-甲老师咨询-逐字稿文本-1.txt',
      filename: '20260701103000-甲老师咨询-逐字稿文本-1.txt',
      text: '第一场咨询的第一段。',
    },
    {
      path: '01_Raw/咨询逐字稿/2026.07/20260701103000-甲老师咨询-逐字稿文本-2.txt',
      filename: '20260701103000-甲老师咨询-逐字稿文本-2.txt',
      text: '第一场咨询的第二段。',
    },
    {
      path: '01_Raw/咨询逐字稿/2026.07/20260715140000-乙老师商业私教课-逐字稿.txt',
      filename: '20260715140000-乙老师商业私教课-逐字稿.txt',
      text: '第二场咨询。',
    },
    {
      path: '01_Raw/课程逐字稿/2026.07/20260720-合伙人密训-逐字稿.txt',
      filename: '20260720-合伙人密训-逐字稿.txt',
      text: '课程，不是咨询。',
    },
    {
      path: '01_Raw/咨询逐字稿/2026.06/20260630140000-丙老师咨询-逐字稿.txt',
      filename: '20260630140000-丙老师咨询-逐字稿.txt',
      text: '六月份咨询。',
    },
  ],
)
assert.equal(monthlyFact?.count, 2)
assert.match(monthlyFact?.text ?? '', /2026年7月共有 2 场咨询逐字稿/)

const consultationTimeline = {
  path: '02_Wiki/学员档案/咨询时间线完整档案.md',
  filename: '咨询时间线完整档案.md',
  text: [
    '# 咨询时间线完整档案（2025.02 - 2026.08.12）',
    '> **总计：274场咨询，月均约18场**',
    '| 月份 | 场次 | 累计 |',
    '| --- | ---: | ---: |',
    '| 2026年8月 | 7 | 274 |',
    '| 2026.08.12 | 12:00 | A 第一次商业私教课 |',
    '| 2026.08.11 | 10:00 | B 第二次私教课 |',
    '| 2026.08.10 | 09:00 | C 测评咨询 |',
  ].join('\n'),
}
const allConsultationFact = core.buildVaultLocalFact(
  '合伙人的私教咨询有多少场',
  [consultationTimeline],
)
assert.equal(allConsultationFact?.count, 2)
assert.equal(allConsultationFact?.matchedDocuments[0]?.path, consultationTimeline.path)
assert.match(allConsultationFact?.text ?? '', /权威汇总/)
assert.match(allConsultationFact?.text ?? '', /不包含测评、实操营发售咨询或普通沟通/)
const allTypesConsultationFact = core.buildVaultLocalFact(
  '合伙人的全部咨询一共有多少场',
  [consultationTimeline],
)
assert.equal(allTypesConsultationFact?.count, 274)
assert.equal(core.isConsultationCountQuestion('合伙人的私教咨询有多少场'), true)
assert.equal(core.isConsultationCountQuestion('帮我总结一次私教咨询'), false)

const summaryMonthlyFact = core.buildVaultLocalFact(
  '2026年8月一共有多少场私教咨询',
  [consultationTimeline],
)
assert.equal(summaryMonthlyFact?.count, 2)
assert.match(summaryMonthlyFact?.text ?? '', /2026年8月的明细中共 2 场私教/)

const omittedYearFact = core.buildVaultLocalFact(
  '8月份我做了多少场合伙人私教咨询',
  [consultationTimeline],
  [],
  new Date(2026, 7, 13, 15, 55).getTime(),
)
assert.equal(omittedYearFact?.year, 2026)
assert.equal(omittedYearFact?.month, 8)
assert.equal(omittedYearFact?.count, 2)
assert.match(omittedYearFact?.text ?? '', /2026年8月的明细中共 2 场私教/)

const previousMonthFact = core.buildVaultLocalFact(
  '上个月我做了多少场合伙人私教咨询',
  [
    {
      ...consultationTimeline,
      text: `${consultationTimeline.text}\n| 2026.07.09 | 10:00 | D 第一次商业私教课 |`,
    },
  ],
  [],
  new Date(2026, 7, 13, 15, 55).getTime(),
)
assert.equal(previousMonthFact?.year, 2026)
assert.equal(previousMonthFact?.month, 7)
assert.equal(previousMonthFact?.count, 1)

const localSearch = await readFile(new URL('../src/vault-search.ts', import.meta.url), 'utf8')
const localAgent = await readFile(new URL('../src/vault-agent.ts', import.meta.url), 'utf8')
assert.match(localSearch, /\.getFiles\(\)/)
assert.match(localSearch, /isLocalSearchExtension\(file\.extension\)/)
assert.match(localSearch, /extractPdfText/)
assert.match(localSearch, /extractDocxText/)
assert.match(localSearch, /extractXlsxText/)
assert.match(localSearch, /decodePlainText/)
assert.match(localSearch, /binaryFiles\.length; offset \+= 2/)
assert.match(localSearch, /sourceId: 'V1'/)
assert.match(localSearch, /sourceId: `V\$\{index \+ 2\}`/)
assert.match(localSearch, /excludedFolders/)
assert.match(localAgent, /fact: response\.fact/)
assert.match(localAgent, /totalEntries: finalEntries\.length/)
assert.match(localAgent, /scannedEntries: entries\.length/)
assert.match(localAgent, /totalFiles/)
assert.match(localAgent, /totalFolders/)
assert.match(localAgent, /nextOffset/)
assert.match(localAgent, /LIST_FOLDER_SCAN_MAX_ENTRIES = 20_000/)

const main = await readFile(new URL('../src/main.ts', import.meta.url), 'utf8')
const styles = await readFile(new URL('../styles.css', import.meta.url), 'utf8')
assert.doesNotMatch(main, /ai-linzi-vault-source-link/)
assert.match(main, /const modelDecidesVaultUse =/)
assert.match(main, /在模型真正发起 tool call 前/)
assert.match(main, /普通闲聊会在首轮直接回答/)
assert.doesNotMatch(main, /seed-consultation-count/)
// 0.7.55：deterministicVaultFactAnswer 已随死代码清理删除（判断权 0.7.30 起交给模型
// 后就没有调用点了）。钉子升级为「函数本身不得复活」，比原来只检查未接线更强。
assert.doesNotMatch(
  await readFile(new URL('../src/vault-agent-core.ts', import.meta.url), 'utf8'),
  /deterministicVaultFactAnswer/,
)
assert.doesNotMatch(styles, /ai-linzi-vault-source-link/)

// 先找再写：正文提到这个词的不能因为标题没有就整篇丢掉；没提到的客户资料仍不能混进来。
{
  const note = (path, text) => ({ path, filename: path.split('/').at(-1), text })
  const vault = [
    note('产品/陪跑服务流程.md', '第 1 周定靶。'),
    note('产品/产品与价格.md', '三个月陪跑：9800 元。明年 3 月起涨价到 12800。'),
    note('复盘/2026-10 复盘.md', '《裁员后第一周》那篇带来 9 个咨询。'),
    note('复盘/2026-09 复盘.md', '收入一般。'),
    note('客户/林岚_咨询记录.md', '林岚想谈薪。'),
    note('客户/周启明_咨询记录.md', '周启明想转行，也问过谈薪。'),
    note('方法/谈薪话术.md', '谈薪先报区间。'),
    ...Array.from({ length: 60 }, (_, i) => note(`生活/流水${i}.md`, '买菜做饭。')),
  ]
  const names = (query, options) => core.searchVaultDocuments(query, vault, { explicit: true, maxSources: 8, ...options }).map((r) => r.filename)
  assert.deepEqual(names('陪跑 涨价'), ['陪跑服务流程.md'], '开关关着时和以前一样')
  assert.deepEqual(names('陪跑 涨价', { broad: true }), ['陪跑服务流程.md', '产品与价格.md'])
  assert.deepEqual(names('林岚 谈薪', { broad: true }), ['林岚_咨询记录.md', '谈薪话术.md'], '讲方法的可以，别的客户不能跟着出来')
  assert.deepEqual(names('林岚 咨询', { broad: true }), names('林岚 咨询'), '和放宽前一样，不多带')
  const crowded = [
    ...vault,
    note('客户/林岚_跟进.md', '林岚回了消息。'),
    note('方法/写作技巧.md', '先写故事。'),
    note('客户/何姐_咨询记录.md', '何姐想学习谈薪技巧。'),
  ]
  const crowdedNames = (query, broad) => core.searchVaultDocuments(query, crowded, { explicit: true, maxSources: 10, broad }).map((r) => r.filename)
  for (const query of ['林岚 十月', '林岚 谈薪技巧', '林岚 谈薪', '林岚 写作技巧', '林岚 咨询', '何姐 谈薪']) {
    assert.deepEqual(crowdedNames(query, true), crowdedNames(query, false), `${query}：带人名的，放宽前后一样`)
  }
  assert.ok(names('十月 文章 咨询', { broad: true }).includes('2026-10 复盘.md'))
  assert.equal(names('十月 收入', { broad: true })[0], '2026-10 复盘.md')
  const dated = [...crowded, note('客户/2026-10-05 周启明咨询.md', '周启明聊了转行。'), note('客户/2026-10-06 林岚咨询.md', '林岚聊了谈薪。')]
  assert.equal(core.searchVaultDocuments('林岚 十月', dated, { explicit: true, broad: true }).some((r) => r.filename.includes('周启明')), false, '日期对上也不能带出别的客户')
  const inMonth = (query, path) => core.monthMatcher(query)?.(path)
  for (const [query, path, want] of [
    ['十月哪篇文章', '复盘/2026-10 复盘.md', true], ['十月份的复盘', '客户1010.md', false], ['10-11月', '2026-10 复盘.md', true], ['10-11月', '20261105 周会.md', true],
    ['10到12月', '2026.11.03.md', true], ['三月底', '2026-03-28.md', true], ['三月底', '2026-13.md', false], ['一月', '2026-11.md', false], ['九月', '九月总结.md', true],
    ['2026年10月', '2025-10 复盘.md', false], ['2026年10月', '2026-10 复盘.md', true], ['一月', '十一月总结.md', false], ['1月', '11月.md', false],
  ]) assert.equal(inMonth(query, path), want, `${query} / ${path}`)
  for (const none of ['二十月', '三个月陪跑', '这个月', '三月亮', '月薪', '一月薪水']) assert.equal(core.monthMatcher(none), undefined, none)
  const long = { path: '产品/长文.md', filename: '长文.md', text: `${'前'.repeat(1100)}\n\n${'字'.repeat(190)}陪跑费用` }
  const short = { explicit: true, maxExcerptChars: 1200, maxTotalChars: 8000 }
  assert.match(core.searchVaultDocuments('陪跑费用', [long], { ...short, broad: true })[0].excerpt, /陪跑费用/, '片段短了也要带着写了关键词的那段')
}
assert.match(localSearch, /isConsultationCountQuestion\(query/, '数场次照用户原话算，不用补过月份的')
{
  // 经过真的索引：正文只有“陪跑涨到 12800”，没有“涨价”两个字，也要能当候选。
  const built = await build({ entryPoints: ['src/vault-index-core.ts'], bundle: true, platform: 'node', format: 'esm', write: false })
  const index = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`)
  const record = (text) => ({ state: 'ready', bloom: index.buildVaultIndexBloom(text) })
  assert.equal(index.vaultIndexContentScore(record('陪跑涨到 12800'), '陪跑 涨价'), 0, '开关关着时和以前一样')
  assert.ok(index.vaultIndexContentScore(record('陪跑涨到 12800'), '陪跑 涨价', true) > 0)
  assert.equal(index.vaultIndexContentScore(record('今天买菜做饭'), '陪跑 涨价', true), 0)
  assert.equal(index.vaultIndexContentScore(record('今天买菜做饭'), 'chatgpt 用法说明', true), 0)
  for (const [body, words] of [['十月复盘', '十月'], ['十月发生过', '十月'], ['三月底', '三月底']]) {
    assert.equal(index.vaultIndexContentScore(record(body), words, true), index.vaultIndexContentScore(record(body), words), '提月份不能让原来搜得到的消失')
  }
}

console.log('vault search tests passed')

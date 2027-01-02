import assert from 'node:assert/strict'
import { build } from 'esbuild'

async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', external: ['obsidian'] })
  const module = { exports: {} }
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, () => ({}))
  return module.exports
}
const rules = await load('src/auto-save.ts')
const { extractCreateNoteBlocks } = await load('src/create-note.ts')

// 说了先别存的，要留给确认卡
for (const said of [
  '帮我写一份方案，先别存', '写一篇公众号，不要保存', '先给我看看再说', '写好先让我过目', '别存，直接发在这里',
  '确认后再存', '我看过再保存', '写个方案，不用帮我存', '先不要写进笔记', '确认之前不要写', '暂时不存', '只在聊天里给我', "Draft it but don't save",
]) assert.equal(rules.saysNotToSave(said), true, said)
for (const said of [
  '帮我写一份方案', '写一篇公众号文章，讲定价', '存到客户/张三', '写好存进输出文件夹', '给我写三条朋友圈', '写一份方案并保存', '帮我起草一份报价说明',
]) assert.equal(rules.saysNotToSave(said), false, said)
for (const said of ['写一份活动方案，不保存。', '写份活动方案，这次不存', '写一份活动方案，不存下来', '写个方案，不写入笔记', '先不要写到我的文件夹里', '写一份方案，别存了']) assert.equal(rules.saysNotToSave(said), true, said)
for (const said of ['写一篇《为什么我不存钱》', '这个客户不存在预算问题，写一份方案', '写一份方案，不要写到价格', '写一份给不想存钱的年轻人看的文章']) assert.equal(rules.saysNotToSave(said), false, said)
// 前面说过先别存的，后面几句也算；他说存了、看过同意了才算过去。最新的在前
for (const [said, want] of [
  [['给新学员的。', '写份活动方案，先别存。'], true],
  [['开头改短一点', '给新学员的', '写份活动方案，不保存'], true],
  [['可以存了', '写份活动方案，先别存'], false],
  [['帮我存下来吧', '写份活动方案，先别存'], false],
  [['给新学员的，存到方案文件夹', '写份活动方案，先别存'], false],
  [['主题是客户资料怎么保存', '写份活动方案，先别存'], true],
  [['可以，写全文', '先给我看看大纲，再写活动方案'], false],
  [['给新学员的', '写份方案，先给我看看再存'], true],
  [['行业是教育', '写份方案，先给我看看再存'], true],
  [['写份活动方案', `素材：${'很长的正文'.repeat(60)}我不存档${'很长的正文'.repeat(60)}`], false],
  [['写份活动方案', '你好'], false],
  [['好，写正文吧', '先给我看看大纲', '写份活动方案，先别存'], true],
  [['给新学员的', '保存在哪里？', '写份活动方案，先别存'], true],
  [['给新学员的', '可以存了吗', '写份活动方案，先别存'], true],
  [['给新学员的', '可以存了', '写份活动方案，先别存'], false],
  [['好，写正文吧', '保存后，还能改吗？', '先给我看看大纲', '写份活动方案，先别存'], true],
  [['给新学员的', '保存的时候会不会覆盖旧的', '写份活动方案，先别存'], true],
  [['给新学员的', '保存吧', '写份活动方案，先别存'], false],
  [['好，写正文吧', '保存会覆盖原稿么', '写份活动方案，先别存'], true],
  [['好，写正文吧', '保存到本地后，还能改吧', '写份活动方案，先别存'], true],
  [['给新学员的', '保存到客户文件夹吧', '写份活动方案，先别存'], false],
  [['好，写正文吧', '保存到本地有没有风险', '写份活动方案，先别存'], true],
  [['好，写正文吧', '保存以后我再改', '写份活动方案，先别存'], true],
  [['不要另存一份，改原稿。'], false], [['不用再存一份，只把原稿改短'], false], [['先别另存，改原稿就行'], false], [['别再存了'], true],
  [['好，按家长的角度', '写份活动方案，等我点头再保存'], true], [['好的，可以', '写份活动方案，等我点头再保存'], false],
  [['好，继续写正文', '写份活动方案，等我点头再保存'], true], [['可以', '写份活动方案，等我点头再保存'], false], [['可以，继续写', '先给我看看提纲'], false],
  [['写份活动方案，不着急存'], true], [['写份活动方案，不急着保存'], true], [['写份活动方案，先不要落到本地'], true],
  [['写份活动方案，别忘记保存'], false], [['写份活动方案，不要存到默认目录，存到北京'], false], [['写份活动方案，存到北京，算了先别存'], true], [['急着用，写份活动方案存下来'], false],
  [['写份活动方案，不要马上存'], true], [['写份活动方案，等我点头再保存'], true], [['写份活动方案，不要把它存成笔记'], true],
  [['写两份活动方案，分别存到北京分部和上海分部'], false], [['写份活动方案，别忘了存到客户文件夹'], false],
  [['给新学员的', '好，存下来', '写份活动方案，先别存'], false],
  [['好，写正文吧', '先给我看看大纲', '写份活动方案'], false],
]) assert.equal(rules.savingRefused(said), want, said.join(' ← '))

// 代码块里的标记是在讲格式
assert.equal(rules.markerInCode('格式是：\n```\n<<<新建笔记 标题=例子>>>\n```', '<<<新建笔记'), true)
assert.equal(rules.markerInCode('用 `<<<新建笔记 标题=x>>>` 开头', '<<<新建笔记'), true)
assert.equal(rules.markerInCode('```js\nlet a\n```\n<<<新建笔记 标题=例子>>>', '<<<新建笔记'), false)

// 存到哪：用户提到过才照办
const folders = ['客户', '客户/张三', '项目/张三', '客户/李四', '02_Wiki', '02_Wiki/方案库', 'AI霖子输出']
const where = (asked, said) => rules.namedFolder(asked, said, folders)
assert.equal(where('客户/李四', '存到李四的文件夹'), '客户/李四')
assert.equal(where('李四', '存到李四那里'), '客户/李四', '只写了名字，按库里唯一的那个')
assert.equal(where('客户/张三', '存到张三的文件夹'), undefined, '两个张三，说不清就不猜')
assert.equal(where('客户/张三', '存到客户里张三的文件夹'), '客户/张三')
assert.equal(where('客户/张三', '存到 客户/张三'), '客户/张三')
assert.equal(where('方案库', '放进方案库'), '02_Wiki/方案库')
assert.equal(where('02_Wiki/方案库', '写一份定价方案'), undefined, '用户没说过的地方不去')
assert.equal(where('客户/王五', '在客户文件夹下新建一个王五'), '客户/王五')
assert.equal(where('归档/王五', '存到王五文件夹'), undefined, '多出来的上一级他没说过')
assert.equal(where('../外面', '存到外面'), undefined)
assert.equal(where('.obsidian/插件', '存到插件里'), undefined)
assert.equal(where('', '存到客户'), undefined)

// 是不是在改上一份：AI 写明了编号，标题、类型又和那份一样，才算；少一样都另存
const marked = [
  { mark: 'aa11', draft: { path: 'A/一.md', title: '定价方案', kind: '方案', hash: '1' } },
  { mark: 'bb22', draft: { path: 'A/二.md', title: '招募文案', kind: '朋友圈', hash: '2' } },
  { mark: 'cc33', draft: { path: '上海/一.md', title: '定价方案', kind: '方案', hash: '3' } },
  { mark: 'dd44', draft: { path: '客户/流程.md', title: '流程', hash: '4' } },
]
const revise = (said, title, kind, revises, folder) => rules.revisionOf([said].flat(), { title, kind, ...(revises ? { revises } : {}) }, marked, folder)?.path
assert.equal(revise('语气再活泼一点', '招募文案', '朋友圈', 'bb22'), 'A/二.md')
assert.equal(revise('把上海那份缩短', '定价方案', '方案', 'cc33'), '上海/一.md', '同名的靠编号分清')
assert.equal(revise('参考 上海/一.md，把另外那份改短', '定价方案', '方案', 'aa11'), 'A/一.md', '话里提到哪条路径都不影响')
assert.equal(revise('缩短一点，保留原文的风格', '定价方案', '方案', 'aa11'), 'A/一.md')
assert.equal(revise('短一点', '流程', '其他', 'dd44'), '客户/流程.md', '不知道类型的只对标题')
for (const [said, title, kind, mark, folder] of [
  ['短一点', '定价方案', '方案'], ['短一点', '定价方案', '方案', 'zz99'], ['标题也换掉', '新的定价方案', '方案', 'aa11'],
  ['改成一条朋友圈', '定价方案', '朋友圈', 'aa11'], ['改短，存到北京', '定价方案', '方案', 'aa11', '北京'],
  ['再写一份', '定价方案', '方案', 'aa11'], ['别改动原稿，给我写短一点', '定价方案', '方案', 'aa11'], ['另存一份短的', '定价方案', '方案', 'aa11'],
]) assert.equal(revise(said, title, kind, mark, folder), undefined, said)
assert.equal(rules.revisionOf(['短一点'], { title: '定价方案', kind: '方案', revises: 'aa11' }, [{ mark: 'aa11', draft: { ...marked[0].draft, removedAt: 1 } }]), undefined, '点了不要的那份不再动')
assert.equal(rules.revisionOf(['短一点'], { title: '定价方案', kind: '方案', revises: 'aa11' }, [...marked, { mark: 'aa11', draft: marked[2].draft }]), undefined, '编号撞了就不认')
assert.equal(revise('改成朋友圈', '流程', '朋友圈', 'dd44'), undefined, '不知道类型的当“其他”')
for (const said of ['再短一点', '还是第一版好，把第一版的开头改得更直接', '第二条太长了，缩短', '标题不用管，把第三条删掉', '语气活泼一点', '开头换成一个问题', '那就改软一点', '参考上海那份的结尾，把北京版的结尾也改一下', '方案里加一句请大家自带水杯', '朋友圈再短一点']) assert.equal(rules.editsDraftInChat(said), true, said)
for (const said of ['把客户文件夹整理一下', '改成 Word 文件', '把这份移到 北京 文件夹', '这样写会不会太硬？', '给我三个备选标题', '标题还能怎么改？', '把这句改得口语一点：请您于周五前完成报名。', '第二个标题再短一点', '换成哪种开头好', '想几个开头', '把这段话改口语一点', '删除这篇笔记', '加到任务里', '把客户笔记里的价格改成 499']) assert.equal(rules.editsDraftInChat(said), false, said)
assert.equal(rules.pickDraft('用刚才第一份文案覆盖当前笔记', ['北京活动', '上海活动']), 0)
assert.equal(rules.pickDraft('用第2份覆盖当前笔记', ['北京活动', '上海活动']), 1)
assert.equal(rules.pickDraft('用上海活动那份覆盖当前笔记', ['北京活动', '上海活动']), 1)
assert.equal(rules.pickDraft('用最后一份覆盖当前笔记', ['北京活动', '上海活动']), 1)
assert.equal(rules.pickDraft('用《活动方案二》覆盖当前笔记', ['活动方案', '活动方案二']), 1, '长的标题先认')
for (const said of ['第一份不用了，用刚才第二份覆盖当前笔记', '把刚才第一份和第二份的内容一起覆盖到当前笔记', '不要第一份，覆盖当前笔记', '用刚才第二段的内容覆盖当前笔记', '用第二份的开头覆盖当前笔记', '用第二条覆盖当前笔记', '用刚才第一份的最后一条覆盖当前笔记', '用刚才第二个自然段覆盖当前笔记', '用刚才第二个要点覆盖当前笔记', '用第一份前面那几句覆盖当前笔记', '用刚才两份覆盖当前笔记', '用刚才这份文案覆盖当前笔记', '用第三份覆盖当前笔记', '把北京活动和上海活动覆盖进去']) assert.equal(rules.pickDraft(said, ['北京活动', '上海活动']), undefined, said)
for (const said of ['用刚才上海那份《活动方案》覆盖当前笔记', '用刚才的《活动方案》覆盖当前笔记']) assert.equal(rules.pickDraft(said, ['活动方案', '活动方案']), undefined, `同名两份：${said}`)
assert.equal(rules.pickDraft('用第二份《活动方案》覆盖当前笔记', ['活动方案', '活动方案']), undefined)
for (const said of ['用第二份覆盖当前笔记', '把刚才写的第二份文案直接覆盖到当前笔记里', '请用刚才第二篇的全文替换当前笔记的内容', '用最后一版覆盖当前笔记吧']) assert.equal(rules.pickDraft(said, ['活动方案', '活动方案']), 1, said)
assert.equal(rules.pickDraft('用刚才这份覆盖', ['北京活动']), 0)
assert.match(rules.draftMark('m-1', 0), /^[0-9a-z]{4}$/)
assert.notEqual(rules.draftMark('m-1', 0), rules.draftMark('m-1', 1))
{
  const seen = new Set(Array.from({ length: 200 }, (_, index) => rules.draftMark(`m${index}-x`, 0)))
  assert.ok(seen.size >= 195, '编号基本不撞')
}

// 标题行里的类型和文件夹
const head = (line) => extractCreateNoteBlocks(`${line}\n正文\n<<<新建笔记结束>>>`).blocks[0]
assert.deepEqual(head('<<<新建笔记 标题=定价方案 类型=方案 存到=客户/张三>>>'), { title: '定价方案', kind: '方案', folder: '客户/张三', body: '正文' })
assert.deepEqual(head('<<<新建笔记 标题=定价方案 类型=方案 改=k7f2>>>'), { title: '定价方案', kind: '方案', revises: 'k7f2', body: '正文' })
assert.deepEqual(head('<<<新建笔记 标题=定价方案 类型=方案 存到=客户/张三 改=k7f2>>>'), { title: '定价方案', kind: '方案', folder: '客户/张三', revises: 'k7f2', body: '正文' })
assert.deepEqual(head('<<<新建笔记 标题=定价方案 类型=方案 改=k7f2 存到=客户/张三>>>'), { title: '定价方案', kind: '方案', folder: '客户/张三', revises: 'k7f2', body: '正文' })
assert.deepEqual(head('<<<新建笔记 标题=定价方案 类型=方案 改=上一份>>>'), { title: '定价方案', kind: '方案', body: '正文' })
assert.deepEqual(head('<<<新建笔记 标题=定价方案 类型=方案>>>'), { title: '定价方案', kind: '方案', body: '正文' })
assert.deepEqual(head('<<<新建笔记 标题=人格 类型=学习>>>'), { title: '人格 类型=学习', body: '正文' }, '不认识的类型按以前的写法')
assert.deepEqual(extractCreateNoteBlocks('<<<新建笔记 标题=定价方案 类型=方案>>>\n正文\n<<<新建笔记结束>>>', false).blocks, [{ title: '定价方案 类型=方案', body: '正文' }], '没开过自动存的人，标题照旧')
const twice = (line) => extractCreateNoteBlocks(`${line}\n正文\n<<<新建笔记结束>>>\n`.repeat(2)).blocks.length
assert.equal(twice('<<<新建笔记 标题=定价方案 类型=方案>>>'), 1, '同一份稿子交两遍只算一份')
assert.equal(twice('<<<新建笔记 标题=定价方案>>>'), 2, '以前的写法照旧')
const long = `<<<新建笔记 标题=${'长'.repeat(81)}>>>\n正文\n<<<新建笔记结束>>>`
assert.equal(extractCreateNoteBlocks(long).cleanText, long, '太长的标题照旧不算')
const four = [1, 2, 3, 4].map((index) => `<<<新建笔记 标题=第${index}篇 类型=朋友圈>>>\n正文${index}\n<<<新建笔记结束>>>`).join('\n')
assert.equal(extractCreateNoteBlocks(four).blocks.length, 3)
assert.match(extractCreateNoteBlocks(four).cleanText, /正文4/u, '多出来的正文不能丢')

// 边写边显示：一个字一个字来，标记从头到尾都看不见，正文一个字不少
const full = '好的。\n<<<新建笔记 标题=定价方案 类型=方案>>>\n# 定价\n1 < 2，a<<b\n<<<新建笔记结束>>>\n写好了'
for (let end = 1; end <= full.length; end += 1) {
  const shown = rules.withoutDraftMarkers(full.slice(0, end))
  assert.doesNotMatch(shown, /新建笔记|标题=|类型=/u, full.slice(0, end))
}
assert.equal(rules.withoutDraftMarkers(full), '好的。\n# 定价\n1 < 2，a<<b\n写好了')

// 要的是文件还是笔记
for (const said of ['我要一份 Word 文件', '给我一份下个月课程营销计划的 PPT', '把报价做成 PDF', '生成一份 pptx', '导出为 Word 文档', '帮我做一份 PPT 课件', '给我一份 Word 版的课程计划', '导出为 PDF 格式的课程表', '不要笔记，给我 PPT', '别忘了给我一份 PDF', '帮我做一份课件', '给我 Word 版的讲稿', '我要一份不要超过十页的 PPT', '不要大纲只要 PPT', '帮我写一份方案，存成 docx']) assert.equal(rules.asksForFile(said), true, said)
for (const said of ['根据这个网页写一篇公众号', '给我讲讲这个 PPT', '总结这份 PDF 的内容', '写一份 PPT 大纲', '不要做 PPT，给我一篇讲稿', '我不想要 Word，写成笔记', '写一份 PPT 课程的介绍', '不要给我做 PPT 写成笔记就行', '写一份课件大纲', '写一篇怎么做 PPT 的公众号', '做一份方案，参考那份 Word', '帮我写一份定价方案', '把这份 PDF 转成笔记']) assert.equal(rules.asksForFile(said), false, said)

assert.notEqual(rules.draftHash('一'), rules.draftHash('二'))
assert.equal(rules.draftHash('一样'), rules.draftHash('一样'))
// 要放的文件夹：上一级也说了的，不拿别处同名的顶上；名字只有一个字、纯数字的，写全了也认
const branches = ['北京分部', '北京分部/方案', '上海分部', '上海分部/01', '上海分部/稿']
for (const [asked, said, want] of [
  ['上海分部/方案', '存到上海分部/方案', '上海分部/方案'], ['上海分部/方案', '存到上海分部的方案文件夹', '上海分部/方案'], ['北京分部/方案', '存到北京分部的方案里', '北京分部/方案'],
  ['方案', '放进方案文件夹', '北京分部/方案'], ['A/方案', '存到 A/方案', 'A/方案'], ['A/方案', '存到 A 的方案文件夹', 'A/方案'], ['B/方案', '放进方案文件夹里', '北京分部/方案'], ['上海分部/01', '存到 上海分部/01', '上海分部/01'], ['上海分部/稿', '存到上海分部/稿', '上海分部/稿'], ['上海分部/01', '存到上海分部', undefined],
]) assert.equal(rules.namedFolder(asked, said, branches), want, `${said} → ${asked}`)
const deep = ['北京分部', '北京分部/营销部', '北京分部/营销部/方案', '上海分部', '上海分部/营销部', 'A', 'A/B测试', 'A／B测试', '2027', '1', '稿', '03 素材']
for (const [asked, said, want] of [
  ['上海分部/营销部/方案', '存到上海分部/营销部/方案', '上海分部/营销部/方案'], ['上海分部/营销部/方案', '存到上海分部营销部的方案文件夹', '上海分部/营销部/方案'],
  ['营销部/方案', '存到营销部的方案里', '北京分部/营销部/方案'], ['营销部/方案', '存到上海分部/营销部/方案', '北京分部/营销部/方案'],
  ['2027', '存到 2027 文件夹', '2027'], ['1', '存到 1 文件夹', '1'], ['稿', '存到稿文件夹', '稿'], ['稿', '稿子写短一点', undefined], ['1', '写 10 条', undefined], ['2027', '存到1月', undefined], ['素材', '存到素材', '03 素材'],
  ['A／B测试', '存到 A／B测试', 'A／B测试'], ['A/B测试', '存到 A/B测试', 'A/B测试'],
]) assert.equal(rules.namedFolder(asked, said, deep), want, `${said} → ${asked}`)
assert.equal(rules.namedFolder('A/B测试', '存到 A/B测试', ['A／B测试']), 'A/B测试', '名字里的全角斜杠不算分文件夹')
// 一次要放两个文件夹的是两份；同一个文件夹交两遍才算一份
const twoPlaces = (one, other) => extractCreateNoteBlocks([one, other].map((folder) => `<<<新建笔记 标题=活动方案 类型=方案 存到=${folder}>>>\n正文\n<<<新建笔记结束>>>`).join('\n')).blocks.map((block) => block.folder)
assert.deepEqual(twoPlaces('北京分部', '上海分部'), ['北京分部', '上海分部'])
assert.deepEqual(twoPlaces('北京分部', '北京分部'), ['北京分部'])

// 是不是同一份稿子：插件存的时候加的属性不算，AI 自己写的属性变了就不是
const kept = '---\ntitle: "方案"\n日期: 2027-01-01\n---\n正文一\n'
assert.equal(rules.sameDraft(kept, '正文一'), true)
assert.equal(rules.sameDraft(kept, '正文二'), false)
assert.equal(rules.sameDraft(kept, '---\n状态: 已发布\n---\n正文一'), false, '只改了属性')
assert.equal(rules.sameDraft('---\ntitle: "方案"\n---\n---\n状态: 草稿\n---\n正文一\n', '---\n状态: 草稿\n---\n正文一'), true)
assert.equal(rules.sameDraft('---\n状态: 草稿\n---\n正文一\n', '---\n状态: 草稿\n---\n正文一'), true)
assert.equal(rules.sameDraft('---\n标签: 活动\n状态: 草稿\n---\n正文一\n', '---\n标签: 活动\n---\n正文一'), false, '少了一个属性')
assert.equal(rules.sameDraft('---\ntitle: "方案"\n---\n---\n标签: 活动\n状态: 草稿\n---\n正文一\n', '---\n标签: 活动\n---\n正文一'), false)
assert.equal(rules.sameDraft('---\n标签: 活动\n---\n正文\n', '正文', true), false, '原样存的，属性全删了也是改了')
assert.equal(rules.sameDraft('---\n标签: 活动\n---\n正文\n', '---\n标签: 活动\n---\n正文', true), true)
assert.equal(rules.sameDraft('---\ntitle: "方案"\n---\n正文\n', '正文'), true)
// 改稿时真正换进去的正文：不把两段属性叠在一起
const tagged = '---\n标签: 活动\n状态: 草稿\n---\n正文\n'
assert.equal(rules.revisedBody(tagged, '---\n标签: 活动\n状态: 草稿\n---\n新正文', true, '改短'), '新正文')
assert.equal(rules.revisedBody(tagged, '新正文', true, '改短'), '新正文')
assert.equal(rules.revisedBody(tagged, '新正文', true, '不要任何属性'), undefined)
assert.equal(rules.revisedBody(tagged, '---\n标签: 活动\n---\n新正文', true, '改短'), undefined)
assert.equal(rules.revisedBody('---\ntitle: 一\n---\n正文\n', '---\n标签: 活动\n---\n正文', false, '加个标签'), undefined, '不在正文里再塞一段属性')
assert.equal(rules.revisedBody('---\ntitle: 一\n---\n正文\n', '新正文', false, '改短'), '新正文')
// 拿 --- 当分隔线的正文，不能当属性剥掉
const lined = '---\n第一条：周六开放报名。\n---\n第二条：周日截止。'
assert.equal(rules.ownProperties(lined).body, lined)
assert.equal(rules.revisedBody('---\ntitle: 一\n---\n正文\n', lined, false, '改短'), lined)
for (const text of ['---\n标签: 活动\n---\n正文', '---\ntags:\n  - a\n  - b\n状态: 草稿\n---\n正文', '---\naliases:\n- 甲\n---\n正文']) assert.equal(rules.ownProperties(text).body, '正文', text)
for (const [said, want] of [
  ['把同一份活动方案另存一份到上海分部', true], ['再存一份', true], ['复制一份到归档', true], ['继续', false], ['写多篇朋友圈', false], ['把另一份结营活动方案也发我看看', false],
  ['把开头改短，再存一份到上海分部', true], ['另外帮我存一份', true], ['改短一点', false], ['要不再存一份到上海分部', true], ['能不能再存一份到上海分部？', true], ['另存到上海分部', true],
  ['不要另存一份，改原稿。', false], ['不用另存一份，只把原稿改短。', false], ['先别另存一份，改原稿就行。', false], ['不用另存到北京，再存一份到上海', true],
  ['再存一份，算了，直接改原稿', false], ['再存一份，不用了，改原稿就行', false], ['如果再存一份，会覆盖原来那份吗？', false], ['再存一份会覆盖原来那份么', false],
  [['那把原稿开头改短', '如果再存一份，会覆盖原来那份吗？'], false], [['不用了，不另存了，直接把原稿改短', '再存一份'], false], [['内容保持不变', '再存一份'], true], [['三百字', '改短，再存一份到上海'], true],
]) assert.equal(rules.wantsAnother([said].flat()), want, [said].flat().join(' ← '))
// “再写一份”是另要一份，“再写短一点、不要再写那么长”是在改
for (const [said, want] of [['再来一版', true], ['另外写一版给老客户的', true], ['换个主题', true], ['别动原稿，改短了给我', true], ['原来那份留着，语气改活泼', true], ['再写短一点', false], ['再来点幽默', false], ['不要再写那么长', false], ['不要另写一份，改原来那份', false]]) assert.equal(rules.wantsAnother([said], true), want, said)

console.log('新稿自动存的判断：通过')

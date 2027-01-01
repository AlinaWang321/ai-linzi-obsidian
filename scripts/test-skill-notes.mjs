import assert from 'node:assert/strict'
import { build } from 'esbuild'
const out = await build({ entryPoints: [new URL('../src/skill-notes.ts', import.meta.url).pathname], bundle: true, write: false, format: 'esm', platform: 'node', external: ['obsidian'] })
const { chooseSkillNotes, limitsToOthers, mentionsRefusal, pointsAtOpenNote, openNoteStance, refusesAllNotes, skillNotesQuestion } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)

const vault = { '定价/陪跑为什么涨价.md': '我把陪跑从 9800 涨到 12800', '客户/何姐.md': '何姐想转行', '长/长文.md': '长'.repeat(50_000), '坏/打不开.md': null }
const current = { path: '日记/今天.md', title: '今天', text: '今天下雨' }
const run = async (request, answers, { blocked = () => false, ...extra } = {}) => {
  const asked = [], searched = []
  const result = await chooseSkillNotes({ skill: 'wechat-writer', request, current, ...extra }, {
    ask: async (body) => { asked.push(structuredClone(body)); const one = answers.shift(); if (one instanceof Error) throw one; return { useCurrent: false, queries: [], use: [], missing: '', ...one } },
    search: async (query) => { searched.push(query); return Object.keys(vault).filter((path) => query.split(' ').some((word) => path.includes(word) || vault[path]?.includes(word))) },
    contains: async (path, words) => words.filter((word) => path.includes(word) || vault[path]?.includes(word)),
    read: async (path, max) => { if (vault[path] === null) throw new Error('打不开'); return { text: vault[path].slice(0, max), partial: vault[path].length > max } },
    describe: (path) => ({ title: path.split('/').at(-1).replace('.md', ''), folder: path.split('/')[0], date: '2026-12-01', ...(path.startsWith('AI霖子输出/') ? { draft: true } : {}) }),
    progress: () => {},
    blocked: (path) => blocked(path, { asked, searched }),
  })
  return { result, asked, searched }
}

// 说了不要看：一次都不问、不搜、不把打开的那篇发出去
for (const request of ['写为什么涨价，不要看我的笔记', '不用翻笔记，按我说的写：今天很开心']) {
  const { result, asked, searched } = await run(request, [])
  assert.deepEqual([result.useCurrent, result.notes, asked, searched], [false, [], [], []], request)
}
// 说只用这一篇：只用打开的，不去找
{
  const { result, asked, searched } = await run('就用这篇写，不要看别的笔记', [{ useCurrent: true }])
  assert.deepEqual([result.useCurrent, result.notes, searched], [true, [], []]); assert.ok(!('text' in asked[0].current), '带着“不要”，先只给标题')
}
// 材料够：第一步就定，不搜
{
  const { result, searched, asked } = await run('把当前笔记改成公众号', [{ useCurrent: false }])
  assert.equal(result.useCurrent, true, '说了当前笔记，AI 判断漏了也要用')
  assert.deepEqual(searched, []); assert.equal(asked.length, 1); assert.equal(skillNotesQuestion(result), undefined)
}
// 材料不够：搜、挑、读全文
{
  const { result, asked } = await run('写为什么陪跑涨价', [{ queries: ['涨价', '陪跑 价格'] }, { use: ['n1'] }])
  assert.deepEqual(result.notes.map((one) => [one.path, one.text, one.partial]), [['定价/陪跑为什么涨价.md', vault['定价/陪跑为什么涨价.md'], false]])
  assert.equal(result.useCurrent, false, '打开的那篇讲别的事，不用')
  assert.deepEqual(asked[1].searched, ['涨价', '陪跑 价格']); assert.equal(asked[1].last, false)
  assert.ok(!('last' in asked[0]) && !('candidates' in asked[0]))
}
// 第一轮都不对：换词再搜一次，第二次必须定
{
  const { result, asked, searched } = await run('写转行', [{ queries: ['改行'] }, { queries: ['转行'] }, { use: ['n1'], queries: ['再搜'] }])
  assert.deepEqual(searched, ['改行', '转行']); assert.equal(asked[2].last, true)
  assert.deepEqual(result.notes.map((one) => one.path), ['客户/何姐.md'])
}
// 找不到：停下来问，不编
{
  const { result } = await run('写宠物殡葬', [{ queries: ['殡葬'] }, { queries: ['宠物'] }, {}])
  assert.match(skillNotesQuestion(result), /没有找到/)
}
{
  const { result } = await run('结合给王老师的方案写涨价', [{ queries: ['涨价'] }, { use: ['n1'], missing: '给王老师的方案' }])
  assert.match(skillNotesQuestion(result), /没找到「给王老师的方案」。找到了相近的《陪跑为什么涨价》/)
}
// 云端断了：停下来问，不拿打开的那篇顶替；他自己点了名的照用
{
  const first = (await run('结合我的涨价复盘写', [new Error('断网')])).result
  assert.deepEqual([first.failed, first.useCurrent], [true, false]); assert.match(skillNotesQuestion(first), /没连上/)
  assert.equal((await run('根据当前笔记写', [new Error('断网')])).result.useCurrent, true)
  const second = (await run('写涨价', [{ queries: ['涨价'] }, new Error('断网')])).result
  assert.deepEqual([second.failed, second.useCurrent, second.notes], [true, false, []])
  const broken = (await run('写涨价', [{ useCurrent: 'yes' }])).result
  assert.equal(broken.failed, true, '返回的格式不对也算没翻成')
}
{
  const stop = new Error('停'); stop.name = 'AbortError'
  await assert.rejects(run('写涨价', [stop]), /停/)
}
// 太长只带前面，打不开的跳过，编出来的代号不认
{
  const { result } = await run('写长', [{ queries: ['长', '坏'] }, { use: ['n1', 'n2', 'n9', 'n1'] }])
  assert.deepEqual(result.notes.map((one) => [one.path, one.text.length, one.partial]), [['长/长文.md', 20_000, true]])
  const tight = (await run('写长', [{ queries: ['长'] }, { use: ['n1'] }], { maxTotal: 100 })).result
  assert.deepEqual(tight.notes, [], '打开的那篇已经很长，剩不下多少就不带了')
}
// AI 自己写的草稿带着标记走：判断时看得见，用上了也标着
{
  vault['AI霖子输出/旧稿.md'] = '草稿：学员说谢谢'
  const { result, asked } = await run('接着旧稿写', [{ queries: ['旧稿'] }, { use: ['n1'] }])
  assert.equal(asked[1].candidates[0].draft, true); assert.equal(result.notes[0].draft, true)
  delete vault['AI霖子输出/旧稿.md']
}
// 打开的那篇不会又从搜索里出现一次，也只发开头
{
  vault[current.path] = '涨价 今天'
  const { asked } = await run('写涨价', [{ queries: ['涨价'] }, {}, {}], { current: { ...current, text: '字'.repeat(9_000) } })
  assert.ok(!asked[1].candidates.some((one) => one.title === '今天'))
  assert.equal(asked[0].current.text.length, 6_000); assert.equal(asked[0].current.totalChars, 9_000)
  assert.ok(asked[1].candidates.every((one) => one.excerpt.length <= 900))
  delete vault[current.path]
}
// 说了不要用打开的这篇：连开头也不发出去，别的照样能找
for (const request of ['不要用当前这篇，写涨价', '不要用这篇来写，讲讲涨价', '不要看我的笔记，根据常识写涨价', '用这篇写涨价，结合《不存在》\n\n补充：不要看笔记', '不要读取当前笔记，写涨价', '不要读取这篇笔记，写涨价', '不要看当前笔记，写涨价', '写涨价，别参考这篇', '别用这篇笔记，只用我写的内容', '不要用当前笔记，结合我的复盘写涨价']) {
  const { result, asked } = await run(request, [{ useCurrent: true }])
  assert.equal(result.useCurrent, false, request); assert.ok(asked.every((one) => !('current' in one)), request)
}
// 说了不要用打开的这篇：它也不能从搜索结果里又冒出来
{
  vault[current.path] = '涨价 今天'
  const { result, asked } = await run('不要看当前笔记，结合我的涨价复盘写', [{ queries: ['涨价'] }, { use: ['n1', 'n2'] }])
  assert.ok(!asked[1].candidates.some((one) => one.title === '今天')); assert.ok(!result.notes.some((one) => one.path === current.path))
  delete vault[current.path]
}
// 补充的话以最后说的为准
assert.equal(openNoteStance('根据当前笔记写\n\n补充：不要用当前笔记，用另一篇'), 'refuse')
assert.equal(openNoteStance('不要看当前笔记\n\n补充：用这篇'), 'use'); assert.equal(openNoteStance('写涨价'), undefined)
{
  const { result, asked } = await run('根据当前笔记写\n\n补充：不要用当前笔记，结合《另一篇》写', [new Error('断网')])
  assert.deepEqual([result.useCurrent, 'current' in asked[0]], [false, false])
  const none = await run('结合我的复盘写涨价\n\n补充：算了，不要看我的笔记', [])
  assert.deepEqual([none.asked, none.result.notes, skillNotesQuestion(none.result)], [[], [], undefined])
}
// 打开的是 AI 草稿：判断时看得见
assert.equal((await run('写涨价', [{}], { current: { ...current, draft: true } })).asked[0].current.draft, true)
// 像是在拒绝、又没认准的：正文先不发，只给标题，让 AI 按他的话判断
for (const request of ['写涨价，打开的那个文档不需要', '写涨价。当前笔记就别管了吧', '别光用这篇，写涨价']) {
  assert.ok(mentionsRefusal(request), request)
  const { asked } = await run(request, [{}]); assert.ok(asked.length === 0 || !asked[0].current?.text, request)
}
// 只不要当前这篇、改用另一篇：照样去找
{
  const { result, asked } = await run('不要看当前笔记，改用《陪跑为什么涨价》写', [{ queries: ['陪跑'] }, { use: ['n1'] }])
  assert.equal(result.notes[0]?.path, '定价/陪跑为什么涨价.md'); assert.ok(!('current' in asked[0]))
}
// 选题雷达没勾当前篇、又说不要用它：搜到也跳过
{
  vault[current.path] = '涨价 今天'
  const { asked } = await run('不要用当前笔记，结合我的涨价复盘', [{ queries: ['涨价'] }, {}], { current: undefined, openPath: current.path })
  assert.ok(!asked[1].candidates.some((one) => one.title === '今天'))
  delete vault[current.path]
}
// 被拒绝的长文不占别的笔记的额度
{
  const { result } = await run('不要用这篇，参考涨价复盘写', [{ queries: ['涨价'] }, { use: ['n1'] }], { current: { ...current, text: '字'.repeat(196_000) }, maxTotal: 195_000 })
  assert.equal(result.notes.length, 1)
}
// AI 挑中之前，搜到的内容一个字都不发：只给标题、文件夹、日期和要找的词里面有没有。“别看某一篇”的说法认不全，不能靠认说法来挡
{
  vault['日记/涨价日记.md'] = '涨价这件事我很怕'; vault['日记/2026-12-31.md'] = '涨价前一晚没睡'
  for (const said of ['写为什么陪跑涨价', '参考涨价复盘，你没权限看那篇日记', '参考涨价复盘，避开《2026-12-31》那篇', '写涨价，《涨价日记》你就当没见过']) {
    const { asked } = await run(said, [{ queries: ['涨价', '陪跑'] }, {}])
    assert.ok(asked[1].candidates.length > 0, said)
    for (const one of asked[1].candidates) { assert.match(one.excerpt, /^(?:里面有：[^；]+)?；?(?:没有：.+)?$/, said); assert.ok(!/很怕|没睡|9800/.test(JSON.stringify(one)), said) }
  }
  assert.equal((await run('写涨价', [{ queries: ['涨价', '陪跑'] }, {}])).asked[1].candidates.find((one) => one.title === '陪跑为什么涨价').excerpt, '里面有：涨价、陪跑')
  // “王老师 课程大纲”一起搜、只中了“课程大纲”：要让 AI 看见里面没有“王老师”，不然它会拿这篇冒充
  vault['课程/简历小课_大纲.md'] = '简历小课的课程大纲'
  assert.equal((await run('结合给王老师写的课程大纲写一篇', [{ queries: ['王老师 课程大纲'] }, {}])).asked[1].candidates.find((one) => one.title === '简历小课_大纲').excerpt, '里面有：课程大纲；没有：王老师')
  delete vault['课程/简历小课_大纲.md']
  // 点名说了不看、又认得出来的：连标题都不给
  for (const said of ['别看', '不允许看', '不能用', '严禁参考', '不希望你看']) {
    const { asked } = await run(`参考涨价复盘，${said}《涨价日记》`, [{ queries: ['涨价'] }, {}]); assert.ok(!asked[1].candidates.some((one) => one.title === '涨价日记'), said)
  }
  const open = await run('写涨价，别看涨价日记', [{}], { current: { path: '日记/涨价日记.md', title: '涨价日记', text: '涨价这件事我很怕' } })
  assert.ok(!('current' in open.asked[0]), '打开的就是他说不要看的那篇')
  const only = await run('除了陪跑为什么涨价都别看，写涨价', [{ queries: ['涨价'] }, { use: ['n1'] }])
  assert.equal(only.result.notes[0]?.path, '定价/陪跑为什么涨价.md', '只许看这一篇，不能反过来拦掉它')
  // 以前太长写不了的那篇，不管怎么说都不先发开头
  for (const said of ['参考涨价复盘写', '参考涨价复盘，当前笔记我没授权你看', '根据当前笔记写']) {
    const long = await run(said, [{}], { current: { ...current, text: '字'.repeat(200_001) } }); assert.ok(!long.asked[0].current?.text, said); assert.equal(long.result.sawCurrent, false)
  }
  delete vault['日记/涨价日记.md']; delete vault['日记/2026-12-31.md']
}
// 点过 × 的：不发片段；半路才点的，已经读到的也拿掉
{
  const price = '定价/陪跑为什么涨价.md'
  const before = await run('写涨价', [{ queries: ['涨价'] }, { use: ['n1'] }], { blocked: (path) => path === current.path || path === price })
  assert.ok(!('current' in before.asked[0])); assert.deepEqual(before.asked[1].candidates, []); assert.deepEqual(before.result.notes, [])
  const midway = await run('根据当前笔记写涨价', [{ queries: ['涨价'] }, { use: ['n1'] }], { blocked: (path, { asked }) => asked.length >= 2 && (path === price || path === current.path) })
  assert.equal(midway.asked[1].candidates.length, 1)
  assert.deepEqual([midway.result.notes, midway.result.useCurrent], [[], false])
}
for (const text of ['写涨价，不要看我的笔记', '参考下面这段写，别翻我的笔记', '根据我说的写，不用看笔记']) assert.ok(refusesAllNotes(text), text)
for (const text of ['不要看客户笔记，结合我的复盘写', '写涨价', '参考《谈薪话术》，别的笔记不要看']) assert.ok(!refusesAllNotes(text), text)
for (const text of ['就用这篇，别用别的', '用这篇', '别用太正式的语气改这篇，就用这篇写',  '把这篇写成公众号', '根据当前笔记写', '用打开的那篇写', '用正在看的笔记写']) assert.ok(pointsAtOpenNote(text), text)
for (const text of ['这篇文章写给新手看', '不要看当前笔记', '别用这篇，写涨价', '写一篇讲涨价的', '写三篇', '我想写这件事', '参考我之前那篇涨价']) assert.ok(!pointsAtOpenNote(text), text)
{
  const { readFileSync } = await import('node:fs')
  const actions = readFileSync(new URL('../src/actions.ts', import.meta.url), 'utf8')
  assert.match(actions, /if \(asked\.length > LIMITS\.WECHAT_TOPIC_MAX\) \{[\s\S]{0,240}?return\s*\}[\s\S]{0,120}?await pickSkillNotes/, '要求太长先停下，打开的笔记还没发出去')
}
// 点了另一篇、说了只用什么、别的不要看：打开的那篇先只给标题（Codex 2027-01-01：开着日记说“只用《报价》，不要看别的”，日记开头还是发了）
for (const said of ['只用《报价》，不要看别的', '只用《报价》这篇写', '结合《报价》写一篇，别的都别看', '只参考《报价》写一篇', '结合《陪跑为什么涨价》写一篇', '只用我写的这几句', '其他的不用看']) {
  const { asked } = await run(said, [{}])
  assert.ok(!JSON.stringify(asked).includes(current.text), said)
  if (asked.length) assert.ok(asked[0].current === undefined || asked[0].current.withheld === true, said)
}
// 点的就是打开的这篇、或者没提别的，照旧给开头，AI 才判断得了材料够不够
for (const said of ['写写下雨这件事', '结合《今天》写一篇', '只用打开的这篇写', '根据这篇写']) assert.ok(JSON.stringify((await run(said, [{}])).asked).includes(current.text), said)
// 补充时改口：以最后说的为准；只是多加一篇的，原来那篇照用
for (const said of ['根据当前笔记和《采访》写一篇\n\n补充：那就只用《报价》，其他都不要看', '用这篇，结合《背景资料》\n\n补充：改成只用《年度复盘》，别的不要看',
  '根据当前笔记和《采访》写一篇\n\n补充：那就只用这份《报价》，其他都不要看', '根据当前笔记写\n\n补充：只用这篇《报价》', '根据当前笔记写\n\n补充：只用这份报价', '只用这份《报价》写', '用《报价》这篇写',
  '请结合《采访》写一篇公众号文章\n\n补充：改用这篇文章《告别内耗》，其余笔记都不要看', '只用《报价》，其他都不要看，包括当前笔记', '写涨价，其他笔记都不要看，包括打开的这篇',
  '请结合《采访》写一篇公众号文章\n\n补充：那就用这份《报价》吧，打开的这篇别看了', '根据当前笔记写\n\n补充：那就用这份报价吧，这篇别看了', '根据当前笔记写\n\n补充：用报价那份，打开的算了',
  '根据当前笔记写\n\n补充：改用这篇文章告别内耗，其余笔记都不要看', '用这份报价写，别的笔记不要看', '根据当前笔记写\n\n补充：除了打开的这篇，别的都能用', '写涨价，我打开的那个不算', '用报价那份写，今天那篇不用', '请结合《采访》写一篇公众号文章\n\n补充：当前笔记不能看，只用报价单写', '当前笔记没法用，写涨价', '请结合《采访》写一篇公众号文章，不要编造采访记录\n\n补充：那就只拿这份12月销售报表当素材吧', '根据当前笔记写\n\n补充：那就只拿这份发言稿写吧', '根据当前笔记写\n\n补充：用这份写作指南写', '根据当前笔记写\n\n补充：那就只拿这份写给家长的公开信当素材吧', '根据当前笔记写\n\n补充：换成报价单，我打开的那个不算']) {
  const { asked, result } = await run(said, [{}])
  assert.ok(!JSON.stringify(asked).includes(current.text) && !result.useCurrent, said)
}
assert.equal((await run('根据当前笔记写一篇\n\n补充：再结合《陪跑为什么涨价》', [{ useCurrent: true }])).result.useCurrent, true)
assert.equal((await run('用这篇《今天》写', [{ useCurrent: true }])).result.useCurrent, true, '点的就是打开的这篇')
{
  const { result, asked } = await run('结合《采访》写，不要看当前笔记\n\n补充：那就只拿这份写给家长的公开信当素材吧', [{ useCurrent: true }])
  assert.ok(!result.useCurrent && asked.every((one) => !('current' in one)), '前面说过不要，后面没明说要用就一直算不要')
}
for (const said of ['只用这篇写', '那就用打开的这篇吧', '把这篇改成公众号文章', '不要看当前笔记\n\n补充：用这篇', '请根据当前笔记写一篇公众号']) assert.equal((await run(said, [{}])).result.useCurrent, true, said)
for (const said of ['根据当前笔记写，不要太长', '把这篇改成公众号，别的不用管', '结合《采访》写\n\n补充：用这篇，别的不看了', '只用当前笔记写，别的不要看']) assert.equal((await run(said, [{ useCurrent: true }])).result.useCurrent, true, said)
assert.equal((await run('用这篇，结合《陪跑为什么涨价》写', [{ useCurrent: true }])).result.useCurrent, true, '没认定也能由 AI 按原话选上')
assert.equal((await run('结合《采访》写\n\n补充：那就只用打开的这篇', [{}])).result.useCurrent, true)
assert.equal((await run('结合《陪跑为什么涨价》和今天这篇写', [{ useCurrent: true }])).result.useCurrent, true, '只给了标题也能选中')
assert.equal(limitsToOthers(`只${'看'.repeat(30_000)}《${'报'.repeat(30_000)}`, '今天'), true)

console.log('✓ 技能按钮找笔记：先听用户的，再看材料够不够，找不到就问')

import assert from 'node:assert/strict'
import { build } from 'esbuild'
const out = await build({ entryPoints: [new URL('../src/skill-notes.ts', import.meta.url).pathname], bundle: true, write: false, format: 'esm', platform: 'node', external: ['obsidian'] })
const { chooseSkillNotes, holdsSomethingBack, mentionsRefusal, pointsAtOpenNote, openNoteStance, pointsBeyondOpenNote, refusesAllNotes, skillNotesQuestion } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)

const vault = { '定价/陪跑为什么涨价.md': '我把陪跑从 9800 涨到 12800', '客户/何姐.md': '何姐想转行', '长/长文.md': '长'.repeat(50_000), '坏/打不开.md': null }
const current = { path: '日记/今天.md', title: '今天', text: '今天下雨' }
const run = async (request, answers, { blocked = () => false, ...extra } = {}) => {
  const asked = [], searched = []
  const result = await chooseSkillNotes({ skill: 'wechat-writer', request, current, ...extra }, {
    ask: async (body) => { asked.push(structuredClone(body)); const one = answers.shift(); if (one instanceof Error) throw one; return { useCurrent: false, queries: [], use: [], missing: '', ...one } },
    search: async (query) => { searched.push(query); return Object.keys(vault).filter((path) => query.split(' ').some((word) => path.includes(word) || vault[path]?.includes(word))).map((path) => ({ path, excerpt: (vault[path] ?? '').slice(0, 2_000) })) },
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
  const { result, asked } = await run('就用这篇写，不要看别的笔记', [])
  assert.deepEqual([result.useCurrent, result.notes, asked], [true, [], []])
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
// 点名说了不看的：连标题都不给；话里有“某样东西别看”的意思，别的也只给标题，挑中了才读正文
{
  vault['日记/涨价日记.md'] = '涨价这件事我很怕'
  const { result, asked } = await run('参考涨价复盘，别看《涨价日记》', [{ queries: ['涨价'] }, { use: ['n1'] }])
  assert.deepEqual(asked[1].candidates.map((one) => [one.title, one.excerpt]), [['陪跑为什么涨价', '']])
  assert.equal(result.notes[0].text, vault['定价/陪跑为什么涨价.md'])
  for (const request of ['参考涨价复盘，不允许看涨价那份日记', '写涨价，《涨价日记》千万不要动', '写涨价，日记不能外传', '参考我的涨价复盘，日记就不要带上了', '写涨价，《涨价日记》是我的私人内容', '写涨价，日记除外', '写涨价，除了日记别的都能用']) {
    const one = await run(request, [{ queries: ['涨价'] }, {}]); assert.ok(one.asked[1].candidates.every((item) => item.excerpt === ''), request)
  }
  const open = await run('写涨价，别看涨价日记', [{}], { current: { path: '日记/涨价日记.md', title: '涨价日记', text: '涨价这件事我很怕' } })
  assert.ok(!('current' in open.asked[0]), '打开的就是他说不要看的那篇')
  const only = await run('除了陪跑为什么涨价都别看，写涨价', [{ queries: ['涨价'] }, { use: ['n1'] }])
  assert.equal(only.result.notes[0]?.path, '定价/陪跑为什么涨价.md', '只许看这一篇，不能反过来拦掉它')
  delete vault['日记/涨价日记.md']
}
{
  vault['日记/涨价日记.md'] = '涨价这件事我很怕'
  for (const said of ['不允许看', '不能用', '严禁参考', '不希望你看']) {
    const { asked } = await run(`参考涨价复盘，${said}《涨价日记》`, [{ queries: ['涨价'] }, {}]); assert.ok(!asked[1].candidates.some((one) => one.title === '涨价日记'), said)
  }
  delete vault['日记/涨价日记.md']
}
assert.notEqual(openNoteStance('把当前笔记写成公众号，不要用这篇文章的原标题'), 'refuse'); assert.equal(openNoteStance('不要用这篇文章的内容，写涨价'), 'refuse')
// 话里提到名字的那篇，不管怎么说的，片段都不先发；没提到名字的照样给片段
{
  for (const said of ['你没权限看', '你就当没见过', '我只想自己知道', '参考一下']) {
    const { asked } = await run(`写涨价，《陪跑为什么涨价》${said}`, [{ queries: ['涨价'] }, {}])
    assert.ok(asked[1].candidates.every((one) => one.excerpt === ''), said)
  }
  assert.ok((await run('写陪跑的价格', [{ queries: ['涨价'] }, {}])).asked[1].candidates[0].excerpt)
  const long = await run('参考涨价复盘写', [{}], { current: { ...current, text: '字'.repeat(200_001) } })
  assert.ok(!long.asked[0].current.text); assert.equal(long.result.sawCurrent, false)
}
for (const text of ['写一篇为什么我不做训练营了', '结合我以前写过的内容，写一篇为什么别海投', '写得不要太官方，参考我的复盘', '别人都说要涨价，结合我的复盘写', '我不看好海投，参考我的口播写']) assert.ok(!holdsSomethingBack(text), text)
// 点过 × 的：不发片段；半路才点的，已经读到的也拿掉
{
  const price = '定价/陪跑为什么涨价.md'
  const before = await run('写涨价', [{ queries: ['涨价'] }, { use: ['n1'] }], { blocked: (path) => path === current.path || path === price })
  assert.ok(!('current' in before.asked[0])); assert.deepEqual(before.asked[1].candidates, []); assert.deepEqual(before.result.notes, [])
  const midway = await run('根据当前笔记写涨价', [{ queries: ['涨价'] }, { use: ['n1'] }], { blocked: (path, { asked }) => asked.length >= 2 && (path === price || path === current.path) })
  assert.equal(midway.asked[1].candidates.length, 1)
  assert.deepEqual([midway.result.notes, midway.result.useCurrent], [[], false])
}
assert.ok(!pointsBeyondOpenNote('把当前笔记《今天》写成公众号', '今天.md'), '点名的就是打开的这篇')
for (const text of ['用当前笔记和《定价复盘》写一篇文章', '用当前笔记和我的定价复盘写', '根据当前笔记，结合《定价复盘》写一篇', '用这篇，参考我以前那几篇写', '把这篇改一下，结合我之前写的文章', '照着我讲过的那套写']) assert.ok(pointsBeyondOpenNote(text), text)
for (const text of ['根据当前笔记写一篇', '参考这篇的语气写', '写三条朋友圈', '按照三段式写']) assert.ok(!pointsBeyondOpenNote(text), text)
for (const text of ['写涨价，不要看我的笔记', '参考下面这段写，别翻我的笔记', '根据我说的写，不用看笔记']) assert.ok(refusesAllNotes(text), text)
for (const text of ['不要看客户笔记，结合我的复盘写', '写涨价', '参考《谈薪话术》，别的笔记不要看']) assert.ok(!refusesAllNotes(text), text)
for (const text of ['就用这篇，别用别的', '用这篇', '别用太正式的语气改这篇，就用这篇写',  '把这篇写成公众号', '根据当前笔记写', '用打开的那篇写', '用正在看的笔记写']) assert.ok(pointsAtOpenNote(text), text)
for (const text of ['这篇文章写给新手看', '不要看当前笔记', '别用这篇，写涨价', '写一篇讲涨价的', '写三篇', '我想写这件事', '参考我之前那篇涨价']) assert.ok(!pointsAtOpenNote(text), text)
console.log('✓ 技能按钮找笔记：先听用户的，再看材料够不够，找不到就问')

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'

const result = await build({ entryPoints: ['src/work-target.ts'], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', external: ['obsidian'] })
const module = { exports: {} }
new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, () => ({}))
const { carriedText, comesFromNote, referencedTitles, findReferenced: findAll, otherNamedFile, namesAnotherFile, refusesFile } = module.exports
const findReferenced = (...args) => { const { found, unclear } = findAll(...args); return { found, unclear } }

// 要改的文字就贴在话里
for (const [said, want] of [
  ['用润色技能润色这段话：今晚见', '今晚见'],
  ['用润色技能改这段：「每天只做一件事」', '每天只做一件事」'],
  ['用原地修稿技能润色这段话：今天下雨', '今天下雨'],
  ['用「公众号文章」Skill 改这段话：今天下雨', '今天下雨'],
  ['润色这段文字，口语一点：今天下雨，球赛延期到下周五。', '今天下雨,球赛延期到下周五。'],
  ['改这段：今天下雨，球赛延期到下周五。', '今天下雨,球赛延期到下周五。'],
  ['帮我把这段文案缩短\n我做教练十年，见过很多人。', '我做教练十年,见过很多人。'],
  ['用润色技能润色这段「我的笔记写得很乱啊」', '我的笔记写得很乱啊」'],
  ['继续润色这段，参考我写过的口播：「每天只做一件最重要的事情」', '每天只做一件最重要的事情」'],
]) assert.equal(carriedText(said), want, said)

// 说的是笔记里的一段、说的是要求、或者认不准：照旧
for (const said of [
  '润色这段', '继续改这段，短一点', '改这段：口语一点', '改这段：短一些', '把这段改成：每天只做一件最重要的事情', '这段开头换成「大家好」',
  '把这段话替换成：今天下雨，球赛延期', '润色当前笔记的这段：每天只做一件最重要的事情', '改我打开的这段话：今天下雨', '用润色技能改这篇稿子的这段话：今天下雨', '把《稿件甲》这段话改一下：今天下雨，球赛延期',
  '处理 稿件甲.md 里这段话：今天下雨，球赛延期', '改这篇笔记', '继续', '这段话后面加上：欢迎关注', '这段话的要求：不超过一百字', '改这段话：再短一点',
]) assert.equal(carriedText(said), undefined, said)

assert.equal(comesFromNote('每天只做 一件事」', '开头\n每天只做一件事\n结尾'), true)
assert.equal(comesFromNote('今天下雨，球赛延期', '每天只做一件事'), false)
assert.equal(comesFromNote('短', '短短的'), false)

// 点名要参考的
assert.deepEqual(referencedTitles('改这篇，参考《某某》'), ['某某'])
assert.deepEqual(referencedTitles('参考一下我写过的《甲》和《乙》，把这篇笔记改短'), ['甲', '乙'])
for (const said of [
  '改这篇，不要参考《某某》', '改这篇，别看《某某》', '改这篇，参考《某某》，但正文别读', '改这篇，除了《某某》都可以参考', '改这篇，避开《某某》', '你没权限看《某某》，改这篇',
  '改这篇的《某某》这一节', '改这篇，只参考标题', '改这篇，里面提到的《某某》保留',
]) assert.deepEqual(referencedTitles(said), [], said)
const paths = ['a/某某.md', 'b/重名.md', 'c/重名.md', 'd/别的.md']
assert.deepEqual(findReferenced(['某某', '重名', '没有'], paths), { found: ['a/某某.md'], unclear: ['重名', '没有'] })
// 库里有名字相近的另一份（别的格式也算）：只写篇名不猜，写完整路径才认；提示里给得出那条路径
for (const other of ['d/某某续.md', 'd/老某某.md', 'd/某某（公开版）.pdf', 'a/某某.docx']) {
  assert.deepEqual(findAll(['某某'], ['a/某某.md'], '改这篇，参考《某某》', '', ['a/某某.md', other]), { found: [], unclear: ['某某'], near: ['a/某某.md'] }, other)
  assert.deepEqual(findReferenced(['a/某某.md'], ['a/某某.md'], '改这篇，参考《a/某某.md》，保留目录', '', ['a/某某.md', other]).found, ['a/某某.md'], other)
}
assert.deepEqual(findReferenced(['a/某某'], ['a/某某.md'], '', '', ['a/某某.md', 'a/某某.docx']).found, [], '同一个文件夹里还有同名的 Word')
assert.deepEqual(findReferenced(['/某某'], ['某某.md', 'd/某某续.md']).found, ['某某.md'], '最外层的写《/某某》')
assert.deepEqual(findReferenced(['某某'], ['某某.md', 'd/某某续.md']).found, [])
// 写了文件夹的要对得上；名字里的点不是扩展名
assert.deepEqual(findReferenced(['不存在/某某', 'b/重名', '某某.2026', '某某.md'], paths), { found: ['b/重名.md', 'a/某某.md'], unclear: ['不存在/某某', '某某.2026'] })
assert.deepEqual(findReferenced(['客户/周报'], ['归档/客户/周报.md']), { found: [], unclear: ['客户/周报'] }, '写了文件夹就从最外层对起')

// 找到的是不要读的那份：另一份被清楚写出来才改用它
const files = ['x/私密日记.md', 'x/新稿乙.md', 'x/私密日记备份.md']
assert.equal(otherNamedFile('用润色技能润色一下，不要读私密日记.md', files), undefined)
assert.equal(otherNamedFile('用润色技能处理新稿乙.md，不要读私密日记.md', files), 'x/新稿乙.md')
assert.equal(otherNamedFile('用润色技能润色，不要读《私密日记》', files), undefined)
// “私密日记.md”里的“日记.md”不是另一份文件
const two = ['x/私密日记.md', 'y/日记.md']
for (const said of ['用简洁技能，不要读私密日记.md', '用精简技能，不要读私密日记.md，也不要读日记.md。', '用精简技能，不要读日记.md，也不要读私密日记.md。', '用精简技能，不要读私密日记.md，处理不存在的日记.md。']) assert.equal(otherNamedFile(said, two), undefined, said)
// 库里还有《私密日记》，只写“日记.md”就说不准，要写完整路径；换个没有近名的照常
const apart = ['x/私密手帐.md', 'y/日记.md']
assert.equal(otherNamedFile('用精简技能，不要读私密日记.md，处理日记.md', two), undefined)
assert.equal(otherNamedFile('用精简技能，不要读私密日记.md，处理 y/日记.md', two), 'y/日记.md')
assert.equal(otherNamedFile('用精简技能，不要读私密手帐.md，处理日记.md', apart), 'y/日记.md')
assert.equal(otherNamedFile('用精简技能，不要读日记.md，处理《私密日记》', two), 'x/私密日记.md')
// 当前那篇被点名不要读：后半句提到名字更长的另一份，不算放过它
assert.equal(refusesFile('处理当前笔记，不要读日记.md，参考私密日记.md', 'y/日记.md', two), true)
assert.equal(refusesFile('处理当前笔记，不要读私密日记.md', 'y/日记.md', two), false)
assert.equal(refusesFile('处理日记.md', 'y/日记.md', two), false)
// 库里碰巧有一份名字把“看、用”也包进去的：话本身说了不要看，就是不要看
const movies = ['电影.md', '看电影.md', '老电影.md']
for (const said of ['处理当前笔记，别看电影.md', '处理当前笔记，别看电影.md，也不要读老电影.md', '处理当前笔记，不要读老电影.md和电影.md', '处理当前笔记，不要读老电影.md、电影.md。']) assert.equal(refusesFile(said, '电影.md', movies), true, said)
assert.equal(refusesFile('处理当前笔记，不要读老电影.md', '电影.md', movies), false)
assert.equal(refusesFile('不要读老电影.md的标题和电影.md对照着写', '电影.md', movies), false)
// 写完整路径的、文件夹和笔记同名的
const diaries = ['私人档案/日记.md', '私密日记.md', '日记/日记.md']
assert.equal(refusesFile('用精简技能，不要读私人档案/日记.md，也不要读私密日记.md', diaries[0], diaries), true)
assert.equal(refusesFile('用精简技能，不要读日记/日记.md', diaries[2], diaries), true)
assert.equal(refusesFile('用精简技能，不要读私人档案/日记.md，处理日记/日记.md', diaries[2], diaries), false)
// 写的是一份不存在的：不拿名字差不多的顶上
for (const said of ['用精简技能，不要读私密日记.md，处理公用日记.md', '用精简技能，不要读私密日记.md，处理公开/日记.md', '用精简技能，不要读私密日记.md，处理我常用日记.md', '用精简技能，不要读私密日记.md，日记.md', '用精简技能，不要读私密日记.md，处理文档日记.md', '用精简技能，不要读私密日记.md，处理笔记y/日记.md', '用精简技能，不要读私密日记.md，整理一下这份日记.md']) assert.equal(otherNamedFile(said, two), undefined, said)
assert.equal(otherNamedFile('用精简技能，不要读私密手帐.md，处理这份笔记《日记》', apart), 'y/日记.md')
for (const said of ['用精简技能，不要读私密手帐.md，只处理 y/日记.md', '用精简技能处理日记.md，不要读私密手帐.md', '用精简技能，不要读私密手帐.md，把《日记》缩短', '用精简技能，不要读私密手帐.md，请你帮我总结一下“日记.md”']) assert.equal(otherNamedFile(said, apart), 'y/日记.md', said)

// 整句里的文件名都要认得清：成批拼“不要读甲，处理乙”，混进名字相近、库里没有的，一份也不能选错
const shelf = ['今年/会议纪要.md', '去年/会议纪要.md', '归档/方案.md', '归档/清单.md', 'x/私密日记.md', 'y/日记.md']
const near = (path, form) => path === 'y/日记.md' && !form.includes('/') // 库里还有《私密日记》，只写《日记》说不准；他说了不要读它也一样，要写完整路径
for (const skill of ['', '用精简技能', '用《精简》技能，']) for (const no of ['不要读会议纪要.md', '别看《私密日记》']) for (const verb of ['处理', '只读', '请帮我润色', '把', '根据']) {
  for (const [path, forms] of [['归档/清单.md', ['清单.md', '《清单》', '归档/清单.md', '“清单.md”']], ['y/日记.md', ['日记.md', '《日记》']]]) for (const form of forms) {
    const end = verb === '把' ? '改成口语' : '，口语一点'
    for (const said of [`${skill}${no}，${verb}${form}${end}`, `${skill}${verb}${form}${end}，${no}`]) assert.equal(otherNamedFile(said, shelf), near(path, form, no) ? undefined : path, said)
    for (const said of [
      ...['公用', '我的', '公开/', '常用', '《旧》'].map((left) => `${skill}${no}，${verb}${left}${form}`),
      ...['读后感.md', '读后感', '的读后感.md', '整理稿', '_2.md', '.bak', '（二）.md', ' 副本.md', '/附录.md'].flatMap((right) => [`${skill}${no}，${verb}${form}${right}`, `${skill}${no}，${verb}${form}${right}缩短`]),
      ...['，参考《清单》读后感.md', '，处理这份方案.md', '，再看看老清单.docx', '，参考《方案》', '，处理不存在.md'].map((more) => `${skill}${no}，${verb}${form}${end}${more}`),
    ]) assert.equal(otherNamedFile(said, shelf), undefined, said)
  }
}
assert.equal(otherNamedFile('用精简技能，不要读会议纪要.md，处理这份方案.md，参考《清单》读后感.md', shelf), undefined, '两份都认不准，不能拿《清单》顶上')
for (const said of ['改这篇，参考《清单》的写法', '参考《清单》把这篇改短', '参考《清单》重写这篇', '改这篇，参考《清单》这篇。']) assert.deepEqual(referencedTitles(said), ['清单'], said)
for (const said of ['改这篇，参考《清单》读后感.md', '改这篇，参考《清单》读后感', '改这篇，参考《清单》的读后感.md', '改这篇，参考《清单》改写版', '改这篇，参考《清单》 副本.md']) assert.deepEqual(referencedTitles(said), [], said)

// 库里有一份名字包着《清单》的，话里写的是它：怎么写都不能拿《清单》顶上，两个入口都一样
for (const name of ['《清单》（公开版）', '《清单》的读后感', '《清单》读后感', '清单 副本', '清单-旧', '老清单', '清单、附录', '清单：说明', '《清单》的内容', '《清单》改成口语', '《清单》【完】', '《清单》这篇', '《清单》 v2', '清单2026.01']) {
  const own = `公开/${name}.md`
  const bare = name.replace(/[《》]/gu, '')
  for (const said of [name, bare, `${name}.md`, `《${bare}》`, `“${name}”`, own]) {
    for (const one of [`用精简技能只处理${said}，不要读会议纪要.md`, `用精简技能，不要读会议纪要.md，把${said}缩短`, `不要读会议纪要.md，处理《清单》，路径是 ${said}`]) assert.notEqual(otherNamedFile(one, [...shelf, own]), '归档/清单.md', one)
    for (const one of [`改这篇，参考${said}`, `参考${said}把这篇改短`, `润色当前笔记，参考《清单》，路径是 ${said}`]) assert.ok(!findReferenced(referencedTitles(one), [...shelf, own], one).found.includes('归档/清单.md'), one)
  }
}
// 库里没有那份时，名字后面多了字、或别处又写到它，也不猜
for (const said of ['《清单》（公开版）', '《清单》的读后感', '《清单》【完】', '《清单》，路径是 老清单', '《清单》，路径是 公开/《清单》的读后感.md']) {
  assert.equal(otherNamedFile(`用精简技能，不要读会议纪要.md，处理${said}`, shelf), undefined, said)
  assert.deepEqual(findReferenced(referencedTitles(`改这篇，参考${said}`), shelf, `改这篇，参考${said}`).found, [], said)
}
assert.deepEqual(findReferenced(['清单'], shelf, '把《清单改版》改短，参考《清单》', '清单改版').found, ['归档/清单.md'], '要改的那篇名字里带着它，不算别处又写到')
assert.deepEqual(findReferenced(['方案', '清单'], shelf, '改这篇，参考《方案》和《清单》，清单要新的'), { found: ['归档/方案.md'], unclear: ['清单'] }, '没认出来的那份要告诉他')
assert.equal(otherNamedFile('用精简技能，不要读私密日记，处理 y/日记.md', shelf), 'y/日记.md', '不要读的那篇没写扩展名也认得')

// 库里有近名的另一份时，不去猜他用口语说的是哪份：只写《清单》一律不带，写完整路径才带；没有近名的照样带
for (const other of ['公开/清单（公开版）.md', '发布/清单（第2版）.md', '旧稿/旧清单.md', '公开/清单（公开版）.pdf', '归档/清单.pdf']) for (const hint of ['', '，用公开文件夹里那份', '，用第二版', '，归档里的不看', '，用公开版的 PDF', '，用旧的', '，口语一点']) {
  const all = [...shelf, '活动方案.md', other]
  const md = all.filter((path) => path.endsWith('.md'))
  for (const said of [`用精简技能只处理《清单》${hint}，不要读会议纪要.md`, `不要读会议纪要.md，处理清单.md${hint}`]) assert.equal(otherNamedFile(said, all), undefined, said)
  for (const said of [`润色当前笔记，参考《清单》${hint}`, `参考《清单》和《活动方案》${hint}，改这篇`]) assert.ok(!findReferenced(referencedTitles(said), md, said, '', all).found.includes('归档/清单.md'), said)
}
for (const hint of ['', '，口语一点', '，保留目录', '，不超过五百字', '，不用太长']) {
  const all = [...shelf, '公开/清单（公开版）.md']
  assert.equal(otherNamedFile(`用精简技能只处理 归档/清单.md${hint}，不要读会议纪要.md`, all), '归档/清单.md', hint)
  assert.equal(otherNamedFile(`用精简技能只处理《清单》${hint}，不要读会议纪要.md`, shelf), '归档/清单.md', hint)
  if (!hint.includes('不用')) for (const [said, from] of [[`润色当前笔记，参考《归档/清单》${hint}`, all], [`润色当前笔记，参考《清单》${hint}`, shelf]]) assert.deepEqual(findReferenced(referencedTitles(said), from, said).found, ['归档/清单.md'], said)
}
for (const said of ['用精简技能只处理《清单》，归档里的不看，不要读会议纪要.md', '用精简技能只处理《清单》，用公开文件夹里那份，不要读会议纪要.md']) assert.equal(otherNamedFile(said, shelf), undefined, said)
for (const said of ['润色当前笔记，参考《清单》，归档里的不看', '润色当前笔记，参考《清单》，用公开文件夹里那份']) assert.deepEqual(findReferenced(referencedTitles(said), shelf, said).found, [], said)
// 近名的那份只说了不要读 .md 的，同名 PDF 还在；正在改的那篇也算近名；写了完整路径的，别处说到这个名字不要紧
const quotes = ['归档/报价单.md', '业务/报价单最新版.pdf', '业务/报价单最新版.md', '备份/报价单最新版.md']
assert.equal(otherNamedFile('用精简技能处理《报价单》，用最新版的 PDF，不要读报价单最新版.md。', quotes), undefined)
for (const said of ['用精简技能处理《报价单》，不要读报价单最新版。', '用精简技能处理《报价单》，不要读报价单最新版.md']) assert.equal(otherNamedFile(said, quotes), undefined, '有近名的，说了不要读也要写完整路径')
assert.equal(otherNamedFile('用精简技能处理 归档/报价单.md，不要读报价单最新版.md', quotes), '归档/报价单.md')
// 话里分不清哪份是他不要的，也不会因此带错
assert.equal(otherNamedFile('用精简技能处理《报价单》，用公开的明细版，保留原文件名，不要读《合同与报价单明细》。', ['归档/报价单.md', '公开/报价单明细.md', '一月/合同与报价单明细.md', '二月/合同与报价单明细.md']), undefined)
assert.equal(otherNamedFile('用精简技能处理《报价单》，只用公开的新版，不要读原始素材/报价单新版.md、历史归档/报价单新版.md。', ['归档/报价单.md', '公开/报价单新版.md', '01_Raw/报价单新版.md', '历史归档/报价单新版.md']), undefined)
assert.deepEqual(findReferenced(['课程表'], ['归档/课程表.md'], '润色当前笔记，参考《课程表》，就用本篇最后那张表', '夏令营方案（含课程表）', ['夏令营方案（含课程表）.md', '归档/课程表.md']).found, [])
for (const said of ['润色当前笔记，参考《归档/清单.md》，保留清单格式', '润色当前笔记，参考《归档/清单.md》，那份清单的目录也照抄']) assert.deepEqual(findReferenced(referencedTitles(said), ['归档/清单.md'], said, '新稿', ['归档/清单.md', '归档/清单.pdf']).found, ['归档/清单.md'], said)
assert.deepEqual(findReferenced(['归档/清单'], shelf, '改这篇，参考《归档/清单》，路径是 公开/清单（公开版）.md').found, [])
assert.equal(otherNamedFile('用精简技能只处理 归档/清单.md，清单里的编号别动，那份标题也留着，不要读会议纪要.md', [...shelf, '公开/旧清单.md']), '归档/清单.md')
// 说了不要读的，只算写明的那个文件夹、那种格式；同名的别的那份还在
const cities = ['归档/报价单.md', '广州/报价单新版.md', '北京/报价单新版.md', '上海/报价单新版.md']
const cityLine = '用精简技能处理《报价单》，用广州的新版，不要读北京/报价单新版.md、上海/报价单新版.md。'
assert.equal(otherNamedFile(cityLine, cities), undefined)
assert.deepEqual(cities.map((path) => refusesFile(cityLine, path, cities)), [false, false, true, true])
assert.deepEqual(cities.map((path) => refusesFile('不要读报价单新版.md', path, cities)), [false, true, true, true], '没写文件夹，就是哪个文件夹的都不要')
for (const [said, path, files, want] of [
  ['润色当前笔记，不要读清单.pdf', '清单.md', ['清单.md', '清单.pdf'], false],
  ['润色当前笔记，不要读清单.md', '清单.md', ['清单.md', '清单.pdf'], true],
  ['润色当前笔记，不要读清单', '清单.md', ['清单.md', '清单.pdf'], true],
  ['润色当前笔记，不要读归档/清单.md', '工作/清单.md', ['工作/清单.md', '归档/清单.md'], false],
  ['润色当前笔记，不要读工作/清单', '工作/清单.md', ['工作/清单.md', '归档/清单.md'], true],
  ['润色当前笔记，不要读清单.md', '工作/清单.md', ['工作/清单.md', '归档/清单.md'], true],
]) assert.equal(refusesFile(said, path, files), want, said + ' → ' + path)
// 名字里带 .pdf 的笔记、只差全角半角或大小写的同名 PDF，都算近名
assert.deepEqual(findReferenced(['报价单.pdf'], ['摘录/报价单.pdf.md'], '润色当前笔记，参考《报价单.pdf》', '新稿', ['新稿.md', '资料/报价单.pdf', '摘录/报价单.pdf.md']).found, [])
for (const [md, pdf, title] of [['归档/清单(新版).md', '归档/清单（新版）.pdf', '归档/清单（新版）'], ['归档/Q1报价单.md', '归档/q1报价单.pdf', '归档/Q1报价单']]) {
  assert.deepEqual(findReferenced([title], [md], `润色当前笔记，参考《${title}》，按 PDF 里的顺序排`, '新稿', [md, pdf]).found, [], title)
  assert.deepEqual(findReferenced([`${title}.md`], [md], `润色当前笔记，参考《${title}.md》`, '新稿', [md, pdf]).found, [md], title)
  assert.equal(otherNamedFile(`用精简技能只处理《${title}》，不要读会议纪要.md`, [md, ...shelf], [md, pdf, ...shelf]), undefined, title)
}
// 从最外层写起、库里正好有的，就是那一份，不连累更深一层同名的
const deep = ['归档/报价单.md', '今年/北京/报价单新版.md', '北京/报价单新版.md', '上海/报价单新版.md']
const deepLine = '用精简技能处理《报价单》，用今年北京的新版，不要读北京/报价单新版.md、上海/报价单新版.md。'
assert.deepEqual(deep.map((path) => refusesFile(deepLine, path, deep)), [false, false, true, true])
assert.equal(otherNamedFile(deepLine, deep), undefined)
for (const [said, files, want] of [
  ['不要读今年/北京/报价单.md', ['今年/北京/报价单.md', '北京/报价单.md', '报价单.md'], [true, false, false]],
  ['不要读/报价单.md', ['今年/北京/报价单.md', '北京/报价单.md', '报价单.md'], [false, false, true]],
  ['不要读报价单.md', ['今年/北京/报价单.md', '北京/报价单.md', '报价单.md'], [true, true, true]],
  ['不要读北京/报价单', ['今年/北京/报价单.md', '上海/报价单.md'], [true, false]],
  ['不要读北京/报价单', ['北京/报价单.md', '北京/报价单.pdf', '今年/北京/报价单.md'], [true, true, false]],
]) assert.deepEqual(files.map((path) => refusesFile(said, path, files)), want, said)
// 写全了 PDF、Excel 的路径，不拿旁边的摘录笔记顶上；写到 .md 才是摘录
for (const [real, note] of [['归档/报价单.pdf', '归档/报价单.pdf.md'], ['清单.pdf', '清单.pdf.md'], ['归档/预算.xlsx', '归档/预算.xlsx.md']]) {
  const title = real.includes('/') ? real : `/${real}`
  const all = ['新稿.md', real, note]
  assert.deepEqual(findReferenced([title], [note], `润色当前笔记，参考《${title}》`, '新稿', all).found, [], title)
  assert.deepEqual(findReferenced([`${title}.md`], [note], `润色当前笔记，参考《${title}.md》`, '新稿', all).found, [note], title)
  assert.equal(otherNamedFile(`用精简技能只处理《${title}》，不要读会议纪要.md`, [note, ...shelf], [...all, ...shelf]), undefined, title)
  assert.equal(otherNamedFile(`用精简技能只处理《${title}.md》，不要读会议纪要.md`, [note, ...shelf], [...all, ...shelf]), note, title)
}
// 文件名里的全角斜杠不是分文件夹：有近名的照样要写完整路径
const slashed = ['文章.md', 'A／B测试.md', '对外/A／B测试（公开版）.md', '甲/会议纪要.md', '乙/会议纪要.md']
assert.deepEqual(findReferenced(referencedTitles('润色当前笔记，参考《A／B测试》，用对外文件夹里的公开版。'), slashed.slice(1), '润色当前笔记，参考《A／B测试》，用对外文件夹里的公开版。', '文章', slashed).found, [])
assert.deepEqual(findReferenced(referencedTitles('润色当前笔记，参考《/A／B测试》'), slashed.slice(1), '润色当前笔记，参考《/A／B测试》', '文章', slashed).found, ['A／B测试.md'])
assert.deepEqual(findReferenced(referencedTitles('润色当前笔记，参考《A／B测试》'), ['A／B测试.md'], '润色当前笔记，参考《A／B测试》', '文章', ['文章.md', 'A／B测试.md']).found, ['A／B测试.md'])
assert.equal(otherNamedFile('用精简技能处理《A／B测试》，不要读会议纪要.md', slashed), undefined)
assert.equal(otherNamedFile('用精简技能处理《/A／B测试》，不要读会议纪要.md', slashed), 'A／B测试.md')
assert.equal(refusesFile('处理当前笔记，不要读《A／B测试》', 'A／B测试.md', slashed), true)
// 最外层的笔记，带书名号的完整路径也认
const roots = ['清单.md', '归档/清单.md', '甲/会议纪要.md', '乙/会议纪要.md']
for (const form of ['《/清单》', '《/清单.md》']) assert.equal(otherNamedFile(`用精简技能处理${form}，不要读会议纪要.md。`, roots), '清单.md', form)
assert.equal(otherNamedFile('用精简技能处理《清单》，不要读会议纪要.md。', roots), undefined)
// 点了别的文件又没认准，才提醒他写完整路径
for (const [said, want] of [['用精简技能润色一下，不要读私密日记.md', false], ['用《精简》技能，不要读x/私密日记.md，也不要看《日记》', false], ['用精简技能，不要读私密日记.md，处理老清单.md', true], ['用精简技能，不要读私密日记，处理《没有的》', true]]) assert.equal(namesAnotherFile(said, shelf), want, said)

// 锁定哪一篇照旧记；只贴文字的那一轮也记着原来锁的是哪篇
const main = readFileSync('src/main.ts', 'utf8')
assert.match(main, /if \(message\.ownText\?\.lock\) return this\.isExcluded\(message\.ownText\.lock\) \? undefined : message\.ownText\.lock/)
assert.match(main, /ownText: usesOwnText \? \{ \.\.\.\(targetPath \? \{ lock: targetPath \} : \{\}\) \} : undefined/, '不替旧的锁定续期')
assert.match(main, /const splitsTarget = aiReadsFiles && Boolean\(localSkill\) && this\.plugin\.workTargetCached\(\)/)
// 整篇改写前要读完
assert.match(main, /operation\.type === 'replace_note' &&\s+!seenByAi\.isFullyRead\(operation\.path\)/)
assert.match(main, /\.\.\.\(needsReading \? \{\} : \{ retryHint: 'stalled' \}\)/, '让 AI 接着读时，不能用会收起读取工具的催法')
assert.match(main, /!planProbe\.plan &&\s+!deliversDraft\(text\) &&/, '稿子已经交出来了就不再催')
assert.match(main, /if \(pendingNativeText === null && !\(journal && nativeState\.receipt\)\) \{\s+seenByAi\.absorb\(toolResults\)/, '插件自己核对读到的，没发给 AI 就不算')
console.log('带哪一篇：通过')

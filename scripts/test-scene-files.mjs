import assert from 'node:assert/strict'
import { build } from 'esbuild'

const load = async (entry) => {
  const bundled = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', write: false })
  return import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`)
}
const scene = await load('src/scene-files.ts')
const receipt = await load('src/read-receipt.ts')

// 清单：去重、代号顺序、被点掉的不进清单。
const files = scene.buildSceneFiles({
  currentPath: '客户/甲.md',
  attachmentPaths: ['客户/甲.md', '资料/乙.pdf', '资料/丙.md'],
  previousPath: '资料/丙.md',
  isDenied: (path) => path === '资料/乙.pdf',
})
assert.deepEqual(files.map((f) => [f.ref, f.role, f.title]), [['@1', 'current', '甲'], ['@2', 'attachment', '丙']])
const api = scene.sceneForApi(files, true)
assert.equal(api.currentExcluded, true)
assert.doesNotMatch(JSON.stringify(api), /客户|资料|\.md/, '请求里只有代号和标题，不带路径')
assert.equal(scene.sceneForApi(files, false).currentExcluded, undefined)
assert.equal(scene.sceneForApi(files, false).currentChanged, undefined)
assert.equal(scene.sceneForApi(files, false, { currentChanged: true }).currentChanged, true)
assert.equal(scene.sceneForApi(files, false, { foundElsewhere: true }).foundElsewhere, true)
assert.equal(scene.sceneForApi(files, false, { alsoElsewhere: true }).alsoElsewhere, true)
// 上一问在库里找到的文件也列出来（最多 4 份），下一问可以直接读，不用重新搜。
{
  const found = (currentPath, sources, attachmentPaths = [], previousPath) =>
    scene.relateToLastTurn({ currentPath, previousPath, attachmentPaths, lastSourced: { openNotePath: '甲.md', sources: sources.map(([path, kind]) => ({ path, kind })) } }).foundPaths
  assert.deepEqual(found('甲.md', [['甲.md', 'search'], ['乙.md', 'search'], ['乙.md', 'read']]), ['乙.md'], '不重复，不列打开的这篇')
  assert.deepEqual(found('甲.md', [['甲.md', 'read']]), [], '只读了打开的这篇')
  assert.deepEqual(found('甲.md', [['乙.md', 'search'], ['附件.md', 'read']], ['附件.md']), [], '答的是附件，搜索里顺带出现的不列')
  assert.deepEqual(found('丙.md', [['甲.md', 'read']], [], '甲.md'), [], '刚读完就换篇')
  assert.deepEqual(found('丙.md', [['甲.md', 'read'], ['乙.md', 'read']], [], '甲.md'), ['乙.md'], '换篇后“刚才那位”可能是乙')
  assert.deepEqual(found('甲.md', [['乙.md', 'read'], ['丙.md', 'search']], [], '乙.md'), [], '真读过乙，只在搜索里出现的丙不列')
  assert.deepEqual(found('甲.md', [['甲.md', 'read'], ['乙.md', 'search']]), ['乙.md'], '白读了打开的这篇')
  assert.deepEqual(found('丙.md', [['甲.md', 'search'], ['乙.md', 'search']]), ['甲.md', '乙.md'], '搜完就换笔记，没有上一篇也列')
  assert.deepEqual(found('乙.md', [['乙.md', 'read'], ['丙.md', 'search']]), [], '读过乙再打开乙，搜索里的丙不列')
  const cleared = scene.relateToLastTurn({ currentPath: '甲.md', attachmentPaths: [], lastSourced: { openNotePath: '甲.md', sources: [{ path: '甲.md', kind: 'read' }, { path: '附件.md', kind: 'read', attached: true }] } })
  assert.deepEqual([cleared.foundPaths, cleared.alsoElsewhere], [[], false], '去掉的附件不再列回来')
  assert.equal(scene.findUnreadSceneClaim({ answer: '根据《乙》里写的，续费三成。', files: [{ ref: '@1', role: 'found', title: '乙', path: '乙.md' }], knownPaths: new Set() }), undefined)
  const twins = scene.buildSceneFiles({ currentPath: '甲/纪要.md', foundPaths: ['乙/纪要.md'] })
  assert.equal(scene.findUnreadSceneClaim({ answer: `根据《${twins[1].title}》里写的，续费三成。`, files: twins, knownPaths: new Set() }), undefined, '说的是同名的另一份')
  assert.equal(scene.findUnreadSceneClaim({ answer: `根据《${twins[0].title}》里写的，续费三成。`, files: twins, knownPaths: new Set() })?.path, '甲/纪要.md')
  // “刚才那篇”：在新笔记里又问过几句以后，仍是换之前聊的那篇。
  const talk = (...turns) => turns.flatMap((sources) => [{}, { sources: sources.map(([path, kind, attached]) => ({ sourceId: 'x', path, kind, ...(attached ? { attached } : {}) })) }])
  const A = ['甲.md', 'current-note'], B = ['乙.md', 'current-note']
  assert.equal(scene.previousNotePath(talk([A]), '乙.md'), '甲.md', '刚换笔记')
  assert.equal(scene.previousNotePath(talk([A], [B]), '乙.md'), '甲.md', '换过来问了一句')
  assert.equal(scene.previousNotePath(talk([A], [], [B]), '乙.md'), '甲.md', '中间聊过别的')
  assert.equal(scene.previousNotePath(talk([A], [B], [B], [B], [B]), '乙.md'), '甲.md', '在新笔记里连问几句')
  assert.equal(scene.previousNotePath(talk([A], [], [], []), '乙.md'), undefined, '隔了三问闲聊就不提了')
  assert.equal(scene.previousNotePath(talk([A], [B, ['丙.md', 'read']]), '乙.md'), undefined, '上一问另外读了丙，由 found 去列')
  assert.equal(scene.previousNotePath(talk([A], [B, ['丙.md', 'read']], [B]), '乙.md'), '丙.md', '更早一问另外读的丙')
  assert.equal(scene.previousNotePath(talk([A], [['丙.md', 'search'], ['丁.md', 'search']], [B]), '乙.md'), undefined, '中间查过别人，不翻出更早的甲')
  assert.equal(scene.previousNotePath(talk([A], [['丙.md', 'read'], ['丁.md', 'read']], [B]), '乙.md'), undefined, '中间同时读过两份')
  assert.equal(scene.previousNotePath(talk([A], [B, ['甲.md', 'read', true]]), '乙.md'), undefined, '甲后来当过附件，清除后不再回来')
  assert.equal(scene.previousNotePath(talk([B, ['甲.md', 'read']], [B, ['甲.md', 'read', true]]), '乙.md'), undefined, '先另外读过甲，后来甲又当附件')
  assert.equal(scene.previousNotePath(talk([A], [['丙.md', 'search']]), '乙.md'), '甲.md', '刚换笔记时照旧')
  assert.equal(scene.previousNotePath(talk([A], [B], [['丙.md', 'search']]), '乙.md'), undefined, '刚搜到丙，不往前翻出甲')
  assert.equal(scene.previousNotePath(talk([A], [['附件.md', 'read', true]]), '乙.md'), undefined, '读过附件，不退回更早那位')
  assert.equal(scene.previousNotePath(talk([A], [B], [['附件.md', 'read', true]]), '乙.md'), undefined)
  assert.equal(scene.previousNotePath(talk([A]), '甲.md'), undefined, '没有别的可提')
  const built = scene.buildSceneFiles({ currentPath: '甲.md', previousPath: '乙.md', foundPaths: ['乙.md', '丙.md', '点掉的.md', '丁.md', '戊.md'], isDenied: (path) => path === '点掉的.md' })
  assert.deepEqual(built.map((file) => `${file.ref}${file.role}${file.path}`), ['@1current甲.md', '@2previous乙.md', '@3found丙.md', '@4found丁.md'])
}
assert.deepEqual(Object.keys(scene.sceneForApi(files.slice(1), true, { currentChanged: true, foundElsewhere: true, alsoElsewhere: true })), ['items', 'currentExcluded'],
  '当前那篇不在清单里就不说换过了、另外找过')

// 上次查资料和现在打开的那篇是什么关系。
const since = (currentPath, lastSourced, attachmentPaths = [], previousPath) => {
  const { currentChanged, foundElsewhere, alsoElsewhere } = scene.relateToLastTurn({ currentPath, previousPath, attachmentPaths, lastSourced })
  return `${currentChanged ? '换过' : '没换'}${foundElsewhere ? '＋另外找的' : ''}${alsoElsewhere ? '＋两边都有' : ''}`
}
const turn = (openNotePath, ...sources) => ({ openNotePath, sources: sources.map(([path, kind]) => ({ path, kind })) })
assert.equal(since('甲.md', undefined), '没换')
assert.equal(since('甲.md', turn('甲.md', ['甲.md', 'read'])), '没换')
assert.equal(since('甲.md', turn('甲.md', ['甲.md', 'current-note'], ['乙.md', 'search'])), '没换＋两边都有', '读过打开的这篇，又搜到了别的')
assert.equal(since('甲.md', turn('甲.md', ['甲.md', 'read'], ['乙.md', 'read'])), '没换＋两边都有')
assert.equal(since('甲.md', turn('甲.md', ['甲.md', 'read'], ['乙.md', 'read']), ['乙.md']), '没换', '打开的这篇和附件都是手边的')
assert.equal(since('甲.md', turn('甲.md', ['甲.md', 'read'], ['乙.md', 'read']), [], '乙.md'), '没换', '对比打开的这篇和上一篇')
assert.equal(since('甲.md', turn('甲.md', ['乙.md', 'search'])), '没换＋另外找的', '只看了搜索片段也算')
assert.equal(since('甲.md', turn('甲.md', ['乙.md', 'search'], ['甲.md', 'search'])), '没换＋另外找的', '打开的这篇只是出现在搜索结果里')
assert.equal(since('甲.md', turn('甲.md', ['乙.md', 'read']), [], '乙.md'), '没换＋另外找的')
assert.equal(since('甲.md', turn('甲.md', ['乙.md', 'read']), ['乙.md']), '没换', '读的是附件，不算另外找的')
assert.equal(since('丙.md', turn('甲.md', ['甲.md', 'read']), [], '甲.md'), '换过')
assert.equal(since('丙.md', turn('甲.md', ['乙.md', 'read']), [], '乙.md'), '换过', '“刚才那位”就是刚读的乙')
assert.equal(since('丙.md', turn('甲.md', ['乙.md', 'search'])), '换过', '搜完以后换了笔记')
assert.equal(since('丙.md', turn('甲.md', ['乙.md', 'search'], ['甲.md', 'search']), [], '甲.md'), '换过＋另外找的',
  '更早读过甲，最近只搜到乙：“刚才那位”不能指甲')
assert.equal(since('丙.md', turn('甲.md', ['乙.md', undefined]), [], '甲.md'), '换过＋另外找的', '刚跑完乙的长文任务再换笔记')
assert.equal(since('甲.md', turn('', ['乙.md', 'search'])), '换过', '上次没开着笔记，现在打开了一篇')
assert.equal(since('丙.md', turn('甲.md', ['甲.md', 'read'], ['乙.md', 'read']), [], '甲.md'), '换过＋另外找的',
  '读了甲又找到乙、答的是乙，换到丙后“刚才那位”不能直接当成甲')
assert.equal(since('丙.md', turn('甲.md', ['甲.md', 'read'], ['附件.md', 'read']), ['附件.md'], '甲.md'), '换过')
assert.equal(since('甲.md', turn(undefined, ['乙.md', 'search'])), '没换', '旧版存的对话没记当时打开哪篇')
assert.equal(since(undefined, turn('甲.md', ['乙.md', 'search'])), '没换')
assert.equal(scene.sceneFileTitle('a/甲<<<X>>>\n乙.md'), '甲 X 乙')

// 代号解析。
assert.equal(scene.resolveSceneRef('@1', files).path, '客户/甲.md')
assert.equal(scene.resolveSceneRef(' @2《丙》', files).path, '资料/丙.md')
assert.equal(scene.resolveSceneRef('@9', files), 'unknown')
assert.equal(scene.resolveSceneRef('@12', files), 'unknown')
assert.equal(scene.resolveSceneRef('丙', files).path, '资料/丙.md')
assert.equal(scene.resolveSceneRef('别处/丙.md', files), undefined, '别的文件夹里的同名文件不能认成清单里的')
assert.equal(scene.resolveSceneRef('其他.md', files), undefined)
const sameName = scene.buildSceneFiles({ currentPath: 'a/记录.md', attachmentPaths: ['b/记录.md'] })
assert.equal(scene.resolveSceneRef('记录', sameName), undefined, '同名两份时不猜')
assert.deepEqual(sameName.map((f) => f.title), ['记录（a）', '记录（b）'], '同名两份要带文件夹区分')
assert.equal(scene.resolveSceneRef('丙.md', files, (path) => path === '丙.md'), undefined, '根目录真有这份时读真的那份')
assert.equal(scene.resolveSceneRef('@1 周计划.md', files, (path) => path === '@1 周计划.md'), undefined, '真实文件名以 @1 开头')
assert.equal(scene.resolveSceneRef('@1周计划.md', files), undefined, '代号后面直接连着别的字不算代号')

const wrapPlan = (body) => `先看方案\n<<<VAULT_ORGANIZE_PLAN>>>\n${body}\n<<<VAULT_ORGANIZE_PLAN_END>>>`
const planText = '{"operations":[{"type":"trash_note","path":"@1"},{"type":"move","from":"@2","to":"归档/@2.md"},{"path":"@7"}]}'
const resolvedPlan = JSON.parse(scene.resolveSceneRefsInPlanText(wrapPlan(planText), files).split('\n')[2])
assert.equal(scene.resolveSceneRefsInPlanText('照抄：{"path":"@1"}', files), '照抄：{"path":"@1"}', '普通回答里的字一律不动')
assert.equal(resolvedPlan.operations[0].path, '客户/甲.md')
assert.equal(resolvedPlan.operations[1].from, '资料/丙.md')
assert.equal(resolvedPlan.operations[1].to, '归档/@2.md')
assert.equal(resolvedPlan.operations[2].path, '@7')

// 发送前最后检查：每条能带正文的路都拦得住，别的文件提到名字不误拦。
const denied = (path) => scene.normalizeScenePath(path) === '客户/甲.md'
const find = (body) => scene.findDeniedPathInRequest(body, denied)
assert.ok(find({ noteContext: { path: '客户/甲.md', text: 'x' } }))
assert.ok(find({ authorizedContent: { items: [{ path: 'x.md' }, { path: '客户/甲.md' }] } }))
assert.ok(find({ vaultAgent: { toolResults: [{ output: JSON.stringify({ path: '客户/甲.md', text: 'x' }) }] } }))
assert.ok(find({ vaultAgent: { toolResults: [{ output: JSON.stringify({ matches: [{ path: '客户/甲.md' }] }) }] } }))
assert.ok(find({ toolOutputs: [{ output: `${JSON.stringify({ path: '客户/甲.md', text: '正文' }).slice(0, -3)}…` }] }), '截断的结果也要拦')
assert.ok(find({ taskMemory: JSON.stringify({ sources: [{ path: '客户/甲.md', summary: 's' }] }) }))
assert.ok(find({ batchCheckpoint: { failedPaths: ['客户/甲.md'] } }))
assert.ok(find({ vaultAgent: { pendingTask: { batchCheckpoint: { partialReads: [{ path: '客户/甲.md', nextOffset: 1 }] } } } }))
assert.equal(find({ vaultAgent: { pendingTask: { batchCheckpoint: { remainingPaths: ['b.md'] } } } }), undefined)
assert.equal(find({ toolOutputs: [{ output: JSON.stringify({ path: 'b.md', text: '参考 客户/甲.md 这篇' }) }] }), undefined)
assert.equal(find({ messages: [{ parts: [{ text: '客户/甲.md' }] }] }), undefined, '用户自己打的字不算')

// 没读就说用了。
const claim = (answer, known = []) => scene.findUnreadSceneClaim({ answer, files, knownPaths: new Set(known) })?.title
assert.equal(claim('根据《甲》，这位客户需要先定位。'), undefined, '单字标题太短不判断')
const longer = scene.buildSceneFiles({ currentPath: '客户/陈老师咨询.md', attachmentPaths: ['资料/价格表.md'] })
const claimLong = (answer, known = []) => scene.findUnreadSceneClaim({ answer, files: longer, knownPaths: new Set(known) })?.title
assert.equal(claimLong('我看了《陈老师咨询》，建议先谈价格。'), '陈老师咨询')
assert.equal(claimLong('《陈老师咨询》里提到她想转型。'), '陈老师咨询')
assert.equal(claimLong('我没有读《陈老师咨询》，只按你说的回答。'), undefined)
assert.equal(claimLong('这次不用看《陈老师咨询》。'), undefined)
assert.equal(claimLong('要不要我打开《陈老师咨询》？'), undefined)
assert.equal(claimLong('我看了《陈老师咨询》。', ['客户/陈老师咨询.md']), undefined)
assert.equal(claimLong('我建议你先想清楚价格。'), undefined)
const twins = scene.buildSceneFiles({ currentPath: '甲/纪要.md', attachmentPaths: ['乙/纪要.md'] })
assert.equal(scene.findUnreadSceneClaim({ answer: '我读了《纪要》。', files: twins, knownPaths: new Set(['甲/纪要.md']) }), undefined, '同名里读过一份就不判')
assert.ok(scene.findUnreadSceneClaim({ answer: '我读了《纪要》。', files: twins, knownPaths: new Set() }), '同名两份都没读仍要拦')

// 回执：按真正交给 AI 的内容算。
const page = (path, offset, length, total, extra = {}) => ({
  callId: `${path}-${offset}`, name: 'read_note', ok: true,
  output: JSON.stringify({ path, filename: path, text: 'x'.repeat(length), offset, totalChars: total, nextOffset: null, ...extra }),
})
const format = (results, inline = []) => {
  const ledger = new receipt.ReadLedger()
  for (const item of inline) ledger.addInline(item)
  ledger.absorb(results)
  ledger.absorb(results)
  return receipt.formatReadReceipt(ledger.toReceipt())
}
assert.equal(format([]), '这次直接回答，没有读文件')
assert.equal(format([page('a/甲.md', 0, 100, 100)]), '读了《甲》全文')
assert.equal(format([page('a/甲.md', 0, 16000, 30000), page('a/甲.md', 16000, 14000, 30000)]), '读了《甲》全文')
assert.equal(format([page('a/甲.md', 0, 16000, 30000)]), '只读了《甲》前 16,000 字')
assert.equal(format([page('a/甲.md', 16000, 14000, 30000)]), '只读了《甲》中间 14,000 字', '只读最后一段不能说全文')
assert.equal(format([page('a/甲.md', 0, 120000, 120000, { sourceTruncated: true })]), '只读了《甲》前 120,000 字')
assert.equal(format([page('a/扫描件.pdf', 0, 0, 0)]), '《扫描件.pdf》里没读到文字')
const search = { callId: 's', name: 'vault_search', ok: true, output: JSON.stringify({ matches: [{ path: 'a/甲.md', excerpt: 'e' }, { path: 'a/丁.md', excerpt: 'e' }] }) }
assert.equal(format([search]), '只看了《甲》《丁》的片段，没读全文')
assert.equal(format([search, page('a/甲.md', 0, 5, 5)]), '读了《甲》全文 · 只看了《丁》的片段，没读全文')
const nothing = { callId: 'n', name: 'vault_search', ok: true, output: JSON.stringify({ matches: [] }) }
assert.equal(format([nothing]), '在库里找过，没找到相关的笔记')
assert.equal(format([nothing, page('a/甲.md', 0, 5, 5)]), '读了《甲》全文', '换个说法找到了，就不说没找到')
assert.match(format([{ ...nothing, output: JSON.stringify({ index: { complete: false }, matches: [] }) }]), /暂时没找到；笔记还在本机建索引/)
assert.deepEqual(scene.sourcesBehindAnswer([{ path: '客户/林岚_咨询记录.md', kind: 'search' }, { path: '客户/周启明_咨询记录.md', kind: 'search' }, { path: 'a.md', kind: 'read' }], '林岚的年会预算是 18 万').map((x) => x.path), ['客户/林岚_咨询记录.md', 'a.md'], '顺带搜出来、没用到的客户不带到下一轮')
{
  const items = [{ title: '甲方案', path: 'a/甲方案.md', kind: 'search' }, { title: '乙长文', path: 'a/乙长文.md', kind: 'read', full: false }, { title: '丙笔记', path: 'a/丙笔记.md', kind: 'read', full: true }]
  assert.equal(scene.findOverclaimedRead('我读完了《甲方案》。', items)?.title, '甲方案')
  assert.equal(scene.findOverclaimedRead('我通读了《乙长文》全文。', items)?.title, '乙长文')
  assert.equal(scene.findOverclaimedRead('我读完了《乙长文》，以下是摘要。', items)?.title, '乙长文')
  const twins = [{ title: '纪要（甲）', path: '甲/纪要.md', kind: 'read', full: true }, { title: '纪要（乙）', path: '乙/纪要.md', kind: 'search' }]
  assert.equal(scene.findOverclaimedRead('我读完了《纪要（甲）》。', twins), undefined, '读完甲的，不算没读完乙的')
  assert.equal(scene.findOverclaimedRead('我读完了《纪要（乙）》。', twins)?.title, '纪要（乙）')
  for (const fine of ['我读完了《丙笔记》。', '我读完了《乙长文》的开头部分。', '我只看了《甲方案》的片段。', '我没有读《甲方案》。', '《甲方案》里提到报价。', '我读了《乙长文》前 2,000 字。', '我看了《乙长文》。']) assert.equal(scene.findOverclaimedRead(fine, items), undefined, fine)
}
assert.deepEqual(scene.sourcesBehindAnswer([{ path: '客户/林岚_咨询记录.md', kind: 'search' }, { path: '客户/周启明_咨询记录.md', kind: 'search' }], '从咨询记录看，林岚最担心没有作品集').map((x) => x.path), ['客户/林岚_咨询记录.md'], '通用词不能把别的客户带进来')
assert.deepEqual(scene.sourcesBehindAnswer([{ path: '复盘/2026-10 复盘.md', kind: 'search' }], '《2026-10 复盘》里写了收入').length, 1)
assert.equal(format([{ ...nothing, ok: false }]), '这次直接回答，没有读文件', '搜索报错不算找过')
{
  const ledger = new receipt.ReadLedger()
  ledger.absorb([page('a/甲.md', 0, 5, 5), search])
  const parts = receipt.readReceiptParts(ledger.toReceipt())
  assert.deepEqual(parts.filter((part) => part.path), [{ text: '《甲》', path: 'a/甲.md' }, { text: '《丁》', path: 'a/丁.md' }], '标题带着路径，点开的就是读过的那份')
}
assert.equal(format([{ callId: 'f', name: 'read_note', ok: false, output: '没有找到' }]), '这次直接回答，没有读文件')
assert.equal(format([], [{ filename: '报价.xlsx', chars: 10 }]), '读了《报价.xlsx》全文')
const cut = page('a/甲.md', 0, 9000, 9000)
assert.match(format([{ ...cut, output: `${cut.output.slice(0, 4000)}…[已达本机结果预算上限，内容截断]` }]), /^只读了《甲》前 3,\d{3} 字$/)
const ledger = new receipt.ReadLedger()
ledger.absorb([page('a/甲.md', 0, 10, 20), search])
assert.equal(ledger.isFullyRead('a/甲.md'), false)
{
  // 整篇改写前：读到头才算；文件比本机能读的更长、随消息带上的被截过，都不算读完。
  const full = new receipt.ReadLedger()
  full.absorb([page('a/甲.md', 0, 10, 20), page('a/甲.md', 10, 20, 20), page('a/长.md', 0, 120000, 120000, { sourceTruncated: true })])
  assert.equal(full.isFullyRead('a/甲.md'), true)
  assert.equal(full.isFullyRead('a/长.md'), false)
  assert.equal(full.isFullyRead('a/没读过.md'), false)
}
assert.deepEqual([...ledger.readPaths()], ['a/甲.md'])
assert.ok(ledger.usedSearch())
assert.equal(format([page('甲/纪要.md', 0, 5, 5), page('乙/纪要.md', 0, 5, 5)]), '读了《纪要（甲）》《纪要（乙）》全文')
const resumed = new receipt.ReadLedger()
resumed.addRange('a/甲.md', 0, 20, 20)
resumed.addRange('a/乙.md', 0, 10, 20)
assert.equal(receipt.formatReadReceipt(resumed.toReceipt()), '读了《甲》全文 · 只读了《乙》前 10 字', '续跑时按断点恢复已读范围')

// 截断的文件续跑后仍不能说全文；断点记下真正读到哪里。
const work = await load('src/vault-work-tools.ts')
const run = { reads: {}, plan: [], summaries: {}, drafts: {} }
work.recordWorkRead(run, 'a/长.md', JSON.stringify({ text: 'x'.repeat(9), offset: 0, nextOffset: 9, totalChars: 30, sourceTruncated: true }))
work.recordWorkRead(run, 'a/长.md', JSON.stringify({ text: 'x'.repeat(11), offset: 9, nextOffset: null, totalChars: 30, sourceTruncated: true }))
assert.deepEqual(run.reads['a/长.md'], { nextOffset: null, totalChars: 30, truncatedAt: 20 })
const again = new receipt.ReadLedger()
again.addRange('a/长.md', 0, 20, 30, true)
assert.equal(receipt.formatReadReceipt(again.toReceipt()), '只读了《长》前 20 字')

// 只有真的随请求发出去的正文才算读过；同一张电脑表格重复发送只记一次。
const sent = new receipt.ReadLedger()
const table = { authorizedContent: { items: [{ filename: '报价.xlsx', path: 'computer-upload/1', text: '12345' }] } }
sent.addRequest(table)
sent.addRequest({ ...table, noteContext: { filename: '甲.md', path: 'a/甲.md', text: '正文' } })
assert.equal(receipt.formatReadReceipt(sent.toReceipt()), '读了《报价.xlsx》《甲》全文')
assert.deepEqual([...sent.deliveredPaths()], ['a/甲.md'])
sent.rename((path) => path === 'a/甲.md' ? 'b/新甲.md' : path)
assert.ok(sent.contentPaths().has('b/新甲.md'), '生成中改名后仍认得它读过')

// 手边有同名文件：只读了一份也写清是哪个文件夹的；点名另一份就能认出来。
const sameNamed = scene.buildSceneFiles({ currentPath: '甲/记录.md', attachmentPaths: ['乙/记录.md'] })
const one = new receipt.ReadLedger()
one.nameAgainst(sameNamed.map((file) => file.path))
one.absorb([page('甲/记录.md', 0, 5, 5)])
assert.equal(receipt.formatReadReceipt(one.toReceipt()), '读了《记录（甲）》全文')
const claimOf = (answer) => scene.findUnreadSceneClaim({ answer, files: sameNamed, knownPaths: one.readPaths() })?.path
assert.equal(claimOf('我读了《记录（乙）》，里面提到预算'), '乙/记录.md')
assert.equal(claimOf('我读了《记录》，里面提到预算'), undefined)

// “不要改”不能当成要改。
const { isNoteEditIntent, withoutNegatedEdits } = await load('src/note-patch.ts')
const wantsEdit = (text) => isNoteEditIntent(withoutNegatedEdits(text))
for (const text of ['请总结当前笔记，不要修改正文，也不要用附件', '看看这篇文章写得怎么样，先别改内容', '总结这篇，不用调整标题']) {
  assert.equal(wantsEdit(text), false, text)
}
for (const text of ['把当前笔记的标题改成《新书》', '不要动开头，把这篇文章第二段删掉', '修改当前笔记的正文，不要用附件']) {
  assert.equal(wantsEdit(text), true, text)
}

// 断点里只要有被点掉的那份（哪怕只有标题），整份作废。
const { vaultRunMentions } = await load('src/vault-run-journal.ts')
const journal = { snapshots: [], plan: [], reads: {}, summaries: {}, scene: [{ ref: '@1', role: 'current', title: '甲', path: '客户/甲.md' }] }
assert.equal(vaultRunMentions(journal, denied), true)
assert.equal(vaultRunMentions({ ...journal, scene: [] }, denied), false)

// 有没有提到这份文件：短名字只认明确的写法，更长的文件名不算提到它。
const mentions = scene.mentionsSceneFile
for (const text of ['我的 [[周记]] 里', '[[日记/周记#小结]] 里列过', '[[日记/周记|上周]]', '看《周记》', '打开周记.md 看看']) {
  assert.ok(mentions(text, '日记/周记.md'), text)
}
assert.equal(mentions('这周记得早睡', '日记/周记.md'), false)
for (const text of ['把“计划”翻译成英文', '把"计划"翻译成英文', '「计划」怎么说', '学习/计划|周二']) {
  assert.equal(mentions(text, '工作/计划.md'), false, text)
}
assert.ok(mentions('精简《周记（甲/咨询）》：去公园', '客户/甲/咨询/周记.md'))
assert.ok(mentions('周记（咨询）里写了', '甲/咨询/周记.md'))
assert.ok(mentions('《周记（根目录）》', '周记.md'))
assert.ok(mentions('精简[周记](%E5%91%A8%E8%AE%B0.md)：周一', '周记.md'))
assert.ok(mentions('看 obsidian://open?vault=x&file=%E6%97%A5%E8%AE%B0%2F%E5%91%A8%E8%AE%B0', '日记/周记.md'))
assert.ok(mentions('[这里](%E8%B5%84%E6%96%99/%E4%BB%B7%E6%A0%BC%E8%A1%A8.md)', '资料/价格表.md'))
assert.equal(mentions('打 9% 折，100%', '周记.md'), false)
// 链接后面紧跟中文、全角括号、英文括号、没编码的，都认得。
const uri = 'obsidian://open?vault=Notes&file=%E5%91%A8%E8%AE%B0'
for (const text of [`精简 ${uri}：周一十点`, `（${uri}）周一`, `[看这](${uri})`, `${uri}的内容`, `见${uri}.`, 'obsidian://open?vault=N&file=周记 周一', `${uri}.md`]) {
  assert.ok(mentions(text, '周记.md'), text)
  assert.equal(mentions(text, '月记.md'), false, text)
}
assert.ok(mentions('[记](<日记/周记.md> )'.replace(' )', ')'), '日记/周记.md'))
assert.ok(mentions('[x](obsidian://open?file=%E5%91%A8%E8%AE%B0(1))', '周记(1).md'))
assert.ok(mentions('| [[日记/周记\\|上周]] |', '日记/周记.md'))
// 链接写明是哪个文件夹的，不算提到另一份同名文件；三个字以上的标题也一样。
for (const text of [
  'obsidian://open?vault=N&file=2026%2F%E5%B9%B4%E5%BA%A6%E8%AE%A1%E5%88%92\n周一', '[年度计划](2026/%E5%B9%B4%E5%BA%A6%E8%AE%A1%E5%88%92.md)',
  '[[2026/年度计划]]', '[[2026/年度计划#小结|年度计划]]', '精简《年度计划（2026）》', '看 2026/年度计划.md',
]) {
  assert.equal(mentions(text, '2025/年度计划.md', { sameTitle: ['2026/年度计划.md'] }), false, text)
  assert.ok(mentions(text, '2026/年度计划.md', { sameTitle: ['2025/年度计划.md'] }), text)
}
assert.ok(mentions('对比两份年度计划', '2025/年度计划.md', { sameTitle: ['2026/年度计划.md'] }))
assert.ok(mentions('[[年度计划]]', '2025/年度计划.md', { sameTitle: ['2026/年度计划.md'] }))
assert.equal(mentions('[官网](https://a.com/x)', '周记.md'), false)
// 各种链接写法 × 文件名 × 后面紧跟的字：只认链接指的那份，同名的另一份不算。
const enc = (path) => path.split('/').map(encodeURIComponent).join('/')
const linkForms = [
  (path) => `[[${path}]]`, (path) => `[[${path}.md]]`, (path, title) => `[[${path}|${title}]]`, (path, title) => `[[${path}#小结|2026 ${title}]]`,
  (path, title) => `[${title}](${enc(path)}.md)`, (path) => `[这里](<${path}.md>)`, (path, title) => `![${title}](${enc(path)}.md)`,
  (path) => `obsidian://open?vault=N&file=${encodeURIComponent(path)}`, (path) => `obsidian://open?vault=N&file=${encodeURIComponent(path)}.md`,
  (path, title) => `[${title}](obsidian://open?vault=N&file=${encodeURIComponent(path)})`,
]
for (const title of ['OKR', 'AI', '周记', '年度计划', '计划 v2', '复盘(1)', '2026-12-30', '1']) {
  for (const form of linkForms) {
    for (const after of ['', ' 周一', '的内容', '：周一', '）周一', '，周一', '。', '\n周一', '、另一篇']) {
      const text = `请总结 ${form(`2026/${title}`, title)}${after}`
      assert.ok(mentions(text, `2026/${title}.md`, { sameTitle: [`2025/${title}.md`] }), `没认出：${text}`)
      assert.equal(mentions(text, `2025/${title}.md`, { sameTitle: [`2026/${title}.md`] }), false, `误认：${text}`)
      assert.equal(mentions(text, `2025/${title}.md`), false, `误认：${text}`)
      assert.equal(mentions(text, '资料/价格表.md'), false, text)
    }
  }
}
assert.ok(mentions('请总结 obsidian://open?vault=N&file=OKR的内容', 'OKR.md'))
assert.ok(mentions('请总结 obsidian://open?vault=N&file=周记', '周记.md'))
const overlap = { sameTitle: ['日报/计划.md'] }
assert.equal(mentions('精简《计划（日报）》', '归档/日报/计划.md', overlap), false)
assert.ok(mentions('精简《计划（归档/日报）》', '归档/日报/计划.md', overlap))
assert.ok(mentions('精简《计划（日报）》', '日报/计划.md', { sameTitle: ['归档/日报/计划.md'] }))
// 说的是更长的那篇，不能算到短标题头上。
const pair = scene.buildSceneFiles({ currentPath: '本周计划.md', attachmentPaths: ['计划.md'] })
for (const answer of ['我读了《本周计划》，周一提交申请', '我读了本周计划，周一提交申请']) {
  assert.equal(scene.findUnreadSceneClaim({ answer, files: pair, knownPaths: new Set(['本周计划.md']) }), undefined, answer)
}
assert.equal(scene.findUnreadSceneClaim({ answer: '我读了《计划》和《本周计划》', files: pair, knownPaths: new Set(['本周计划.md']) })?.path, '计划.md')
assert.equal(mentions('《周记（乙/咨询）》', '甲/咨询/周记.md'), false)
assert.equal(mentions('刚聊过工作笔记.md', '笔记.md', { longerNames: ['工作笔记.md'] }), false)
assert.ok(mentions('工作笔记.md 和笔记.md', '笔记.md', { longerNames: ['工作笔记.md'] }))
assert.ok(mentions('价格表里写了', '资料/价格表.md'))

// 上级文件夹也同名：往上带到分得清为止；模型照着这个名字申请也能认。
const nested = scene.buildSceneFiles({ currentPath: '甲/咨询/记录.md', attachmentPaths: ['乙/咨询/记录.md', '记录.md'] })
assert.deepEqual(nested.map((file) => file.title), ['记录（甲/咨询）', '记录（乙/咨询）', '记录（根目录）'])
assert.equal(scene.resolveSceneRef('《记录（乙/咨询）》', nested).path, '乙/咨询/记录.md')
const deep = new receipt.ReadLedger()
deep.nameAgainst(nested.map((file) => file.path))
deep.absorb([page('甲/咨询/记录.md', 0, 5, 5)])
assert.equal(receipt.formatReadReceipt(deep.toReceipt()), '读了《记录（甲/咨询）》全文')
assert.equal(scene.findUnreadSceneClaim({ answer: '我读了《记录（甲/咨询）》，里面提到甲', files: nested, knownPaths: deep.readPaths() }), undefined)
assert.equal(scene.findUnreadSceneClaim({ answer: '我读了《记录（乙/咨询）》', files: nested, knownPaths: deep.readPaths() })?.path, '乙/咨询/记录.md')

// 改名后旧结果再喂一遍，不会变成两份；两份同名电脑表格是两份；显示不下的仍留着路径。
const moving = new receipt.ReadLedger()
moving.absorb([page('a/甲.md', 0, 5, 5)])
moving.rename((path) => path === 'a/甲.md' ? 'a/新甲.md' : path)
moving.absorb([page('a/甲.md', 0, 5, 5), page('a/乙.md', 0, 5, 5)])
assert.equal(receipt.formatReadReceipt(moving.toReceipt()), '读了《新甲》《乙》全文')
const uploads = new receipt.ReadLedger()
uploads.addRequest({ authorizedContent: { items: [1, 2].map((n) => ({ filename: '汇总.xlsx', path: `computer-upload/${n}/汇总.xlsx`, text: '1' })) } })
assert.equal(receipt.formatReadReceipt(uploads.toReceipt()), '读了《汇总.xlsx》《汇总.xlsx》全文')
uploads.rename((path) => path === '别的.md' ? '改名.md' : path)
uploads.addRequest({ authorizedContent: { items: [1, 2].map((n) => ({ filename: '汇总.xlsx', path: `computer-upload/${n}/汇总.xlsx`, text: '1' })) } })
assert.equal(receipt.formatReadReceipt(uploads.toReceipt()), '读了《汇总.xlsx》《汇总.xlsx》全文')
assert.equal(moving.currentPath('a/甲.md'), 'a/新甲.md')
assert.ok(uploads.deliveredAnything() && uploads.toReceipt().items.every((item) => !item.path))
const weekly = new receipt.ReadLedger()
for (let i = 0; i < 305; i++) weekly.addRange(`周/${i}号记录.md`, 0, 5, 5)
assert.deepEqual([weekly.toReceipt().items.length, weekly.toReceipt().more.length], [300, 5])

// 太长没读完的不算“完整读取”，存下来再读出来也一样。
const core = await load('src/vault-agent-core.ts')
let task = { id: 't', goal: 'g', intent: 'answer', stage: 'source_read', candidatePaths: ['a/长.md'], sourcePaths: [], createdAt: Date.now(), updatedAt: Date.now(), batch: core.createVaultBatchCheckpoint(Date.now()) }
task = core.markVaultBatchRead(task, { snapshot: { path: 'a/长.md', mtime: 1, size: 1 }, nextOffset: null, truncated: true }, Date.now())
assert.deepEqual([core.vaultBatchProgress(task).completed, core.vaultBatchProgress(task).truncated], [1, 1])
assert.equal(core.markVaultBatchRead({ ...task, batch: core.createVaultBatchCheckpoint(Date.now()) }, { snapshot: { path: 'a/长.md', mtime: 1, size: 1 }, nextOffset: 12000, truncated: true }, Date.now()).batch.truncatedPaths, undefined)
const reopened = core.storedPendingVaultTask(JSON.parse(JSON.stringify(task)))
assert.equal(core.vaultBatchProgress(reopened).truncated, 1)
const two = { ...task, candidatePaths: ['a/长.md', 'a/乙.md'] }
assert.match(core.vaultBatchUnreadDisclosure(two), /只基于 1 份太长、只读了前面一部分的文件/)
assert.match(core.vaultBatchUnreadDisclosure(core.markVaultBatchRead({ ...two, candidatePaths: [...two.candidatePaths, 'a/丙.md'] }, { snapshot: { path: 'a/乙.md', mtime: 1, size: 1 }, nextOffset: null }, Date.now())), /只基于已经读完的 1 份文件，和 1 份太长/)
// “在某某里加一条”：库里有这个名字的笔记才算改笔记；明说任务、客户管理的照旧走云端。
{
  const titles = ['明年的三件事', '何姐_跟进', '产品与价格', '选题库', '林岚_咨询记录', 'AI', '客户系统操作指南', '2025年计划', '2026.12.04_团队周会纪要']
  for (const [q, want] of [
    ['在明年的三件事里加一条：每个月写四篇公众号', '明年的三件事'], ['在何姐的跟进里补一句：她先生同意了', '何姐_跟进'],
    ['她先生同意了，帮我在何姐跟进里补一句', '何姐_跟进'], ['产品与价格里，简历急诊改成 499', '产品与价格'],
    ['把选题库里“面试被问缺点怎么答”改成“写完了”', '选题库'], ['往林岚的咨询记录里加一段今天的情况', '林岚_咨询记录'],
    ['在任务清单里加一条：给何姐发方案', undefined], ['在客户管理里给何姐补一句：她先生同意了', undefined], ['提醒我明天在选题库里加一条', undefined], ['在客户系统里加一条跟进', undefined], ['在客户系统操作里加一条', undefined], ['只用我给的内容，在选题库里加一条：如何使用客户系统', '选题库'],
    ['在2026年计划里加一条', undefined], ['在选题库里加一条《客户管理入门》', '选题库'], ['别写云端任务，在选题库里加一条', '选题库'], ['在“客户系统”里加一条跟进', undefined], ['提醒我在选题库里加一条', undefined], ['在选题库里加一条云端任务，明天九点提醒我回访', undefined], ['在选题库里加一条“提醒我多写案例”', '选题库'], ['在选题库里加一条：《如何设置定时发布》', '选题库'], ['在2025年计划里加一条', '2025年计划'], ['在周会里加一句', undefined], ['在团队周会纪要里加一句', '2026.12.04_团队周会纪要'],
    ['给何姐记一笔成交 9800', undefined], ['在王老师的跟进里补一句：下周见', undefined], ['在AI里加一条', undefined], ['写一篇公众号，讲明年的三件事', undefined],
  ]) assert.equal(scene.namedNoteToEdit(q, titles), want, q)
}
console.log('scene files and read receipts: ok')

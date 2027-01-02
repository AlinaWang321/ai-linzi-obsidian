import assert from 'node:assert/strict'
import esbuild from 'esbuild'

// 一个只有标题、正文和文件夹的假笔记库；大小写不同算同一个文件，和 Mac、Windows 一样。
const obsidianMock = `
export class App {}
export class TFile { constructor(path) { this.path = path; this.name = path.split('/').at(-1); this.extension = this.name.split('.').at(-1); this.stat = { size: 1, mtime: 1 } } }
export class TFolder { constructor(path) { this.path = path; this.name = path.split('/').at(-1); this.children = [] } }
export const normalizePath = (value) => value.replaceAll('\\\\', '/').replace(/^\\.?\\//, '')
export const parseYaml = () => ({})
`
const built = await esbuild.build({
  stdin: {
    contents: `
      export { LocalVaultAgent } from './src/vault-agent.ts'
      export { MemoryNoteBackupStore, pruneNoteBackups } from './src/note-backup-store.ts'
      export { TFile, TFolder } from 'obsidian'
    `,
    resolveDir: process.cwd(), sourcefile: 'auto-save-test-entry.ts', loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'esm', target: 'node18', write: false,
  plugins: [{
    name: 'obsidian-test-double',
    setup(build) {
      for (const filter of [/^obsidian$/, /local-document-text$/, /vault-search$/]) build.onResolve({ filter }, () => ({ path: String(filter), namespace: 'double' }))
      build.onLoad({ filter: /.*/, namespace: 'double' }, (args) => ({
        contents: args.path.includes('local-document') ? 'export const isLocalSearchExtension = () => true'
          : args.path.includes('vault-search') ? 'export class LocalVaultSearch {}' : obsidianMock,
        loader: 'js',
      }))
    },
  }],
})
const { LocalVaultAgent, MemoryNoteBackupStore, pruneNoteBackups, TFile, TFolder } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`)

/** 关掉重开：同一个库，插件内存里记的东西都没了。 */
const reopen = (app) => new LocalVaultAgent(app, { clear() {} }, () => '05_System/Skills', () => 'AI霖子输出')

function makeVault(initial = {}) {
  const root = new TFolder('')
  const items = new Map([['', root]])
  const text = new Map()
  const trashed = []
  let clock = 10
  const parentOf = (path) => items.get(path.split('/').slice(0, -1).join('/'))
  const findAnyCase = (path) => [...items.keys()].find((key) => key.toLowerCase() === path.toLowerCase())
  const addFolder = (path) => {
    if (findAnyCase(path) !== undefined) throw new Error('Folder already exists.')
    const folder = new TFolder(path); items.set(path, folder); parentOf(path).children.push(folder)
  }
  const addFile = (path, content) => {
    if (findAnyCase(path) !== undefined) throw new Error('File already exists.')
    if (!parentOf(path)) throw new Error(`没有这个文件夹：${path}`)
    const file = new TFile(path); file.stat = { size: content.length, mtime: clock++ }
    items.set(path, file); text.set(path, content); parentOf(path).children.push(file)
    return file
  }
  const write = (path, content) => { text.set(path, content); items.get(path).stat = { size: content.length, mtime: clock++ } }
  const remove = (path) => { const parent = parentOf(path); parent.children = parent.children.filter((child) => child.path !== path); items.delete(path); text.delete(path) }
  for (const [path, content] of Object.entries(initial)) {
    const folders = path.split('/').slice(0, -1)
    for (let index = 1; index <= folders.length; index += 1) if (!items.has(folders.slice(0, index).join('/'))) addFolder(folders.slice(0, index).join('/'))
    addFile(path, content)
  }
  const hooks = {}
  const app = {
    vault: {
      adapter: { exists: async (path) => findAnyCase(path) !== undefined },
      getRoot: () => root,
      getAbstractFileByPath: (path) => items.get(path) ?? null,
      read: async (file) => text.get(file.path),
      cachedRead: async (file) => text.get(file.path),
      create: async (path, content) => addFile(path, content),
      createFolder: async (path) => addFolder(path),
      process: async (file, fn) => { await hooks.beforeProcess?.(file); const next = fn(text.get(file.path)); write(file.path, next); return next },
    },
    fileManager: {
      trashFile: async (file) => { trashed.push(file.path); remove(file.path) },
      // 和 Obsidian 一样：改名后还是同一个文件对象
      renameFile: async (file, to) => { const content = text.get(file.path); remove(file.path); file.path = to; file.name = to.split('/').at(-1); items.set(to, file); text.set(to, content); parentOf(to).children.push(file) },
    },
  }
  const agent = new LocalVaultAgent(app, { clear() {} }, () => '05_System/Skills', () => 'AI霖子输出')
  return { app, agent, text, trashed, write, remove, hooks, paths: () => [...text.keys()] }
}
const plan = (...operations) => ({ title: '测试', summary: '', notes: [], operations })
const make = (path, content) => ({ type: 'create_note', path, content })

// 1. 只新建的才算；混进别的一律要问。
{
  const { agent } = makeVault({ '日记.md': '旧' })
  assert.equal(agent.isNewNotesOnly(plan(make('a.md', '甲'))), true)
  assert.equal(agent.isNewNotesOnly(plan({ type: 'create_folder', path: '$OUTPUT/方案' }, make('$OUTPUT/方案/a.md', '甲'))), true, '放稿子的文件夹可以一起建')
  for (const other of [
    { type: 'create_folder', path: '别的文件夹' }, { type: 'append_note', path: '日记.md', content: '乙' },
    { type: 'replace_note', path: '日记.md', content: '乙' }, { type: 'update_note', path: '日记.md', replacements: [{ old: '旧', new: '新' }] },
    { type: 'move', from: '日记.md', to: '日记二.md' }, { type: 'trash_note', path: '日记.md' },
  ]) assert.equal(agent.isNewNotesOnly(plan(make('a.md', '甲'), other)), false, `混进 ${other.type} 必须先问`)
  assert.equal(agent.isNewNotesOnly(plan({ type: 'create_folder', path: '新文件夹' })), false, '只建文件夹的照旧')
}

// 2. 同名另起名字，大小写不同、同一份方案里重名也算。
{
  const { agent, text, paths } = makeVault({ 'AI霖子输出/方案/报价.md': '原来的报价', 'Notes/Plan.md': '原来的计划' })
  const free = agent.withFreeNames(plan(make('AI霖子输出/方案/报价.md', '新报价'), make('AI霖子输出/方案/报价.md', '又一份'), make('notes/plan.md', '新计划')))
  assert.deepEqual(free.operations.map((one) => one.path), ['AI霖子输出/方案/报价_2.md', 'AI霖子输出/方案/报价_3.md', 'Notes/plan_2.md'])
  const store = new MemoryNoteBackupStore()
  const record = await agent.applyPlan(free, [], { backups: store })
  assert.deepEqual(record.createdNotes, free.operations.map((one) => one.path))
  assert.equal(text.get('AI霖子输出/方案/报价.md'), '原来的报价')
  assert.equal(text.get('Notes/Plan.md'), '原来的计划')
  assert.equal(paths().length, 5)
}

// 3. 改旧笔记：先留原样，再写；撤回一字不差。
{
  const before = '---\ntags: 客户\n---\n第一段\n\n    缩进的\n\n最后一段\n\n'
  const { agent, text } = makeVault({ '客户/何姐.md': before, '客户/周记.md': '周一\n' })
  const store = new MemoryNoteBackupStore()
  const change = plan({ type: 'update_note', path: '客户/何姐.md', replacements: [{ old: '第一段', new: '第一段改了' }] }, { type: 'append_note', path: '客户/周记.md', content: '周二' })
  const previews = await agent.previewWrites(change)
  assert.equal(previews[0].before, before)
  const record = await agent.applyPlan(change, agent.captureWriteSnapshots(change), { backups: store })
  assert.equal(record.backedUp, true)
  assert.equal(text.get('客户/何姐.md'), previews[0].after, '写进去的和给用户看的必须一样')
  assert.equal(text.get('客户/周记.md'), previews[1].after)
  assert.ok(!JSON.stringify(record).includes('第一段'), '记录里不能有正文')
  assert.deepEqual(await agent.undoWrites(record, store), [])
  assert.equal(text.get('客户/何姐.md'), before)
  assert.equal(text.get('客户/周记.md'), '周一\n')
  assert.deepEqual(await agent.undoWrites(record, store), [], '撤到一半断了，再点一次也没事')
}

// 3b. 撤回时一篇写不进去：别的照撤，说清楚撤了几篇；再撤一次接着撤
{
  const { agent, text, hooks, app, write } = makeVault({ 'a.md': '甲', 'b.md': '乙' })
  const store = new MemoryNoteBackupStore()
  const change = plan({ type: 'replace_note', path: 'a.md', content: '新甲' }, { type: 'replace_note', path: 'b.md', content: '新乙' })
  const record = await agent.applyPlan(change, agent.captureWriteSnapshots(change), { backups: store })
  hooks.beforeProcess = async (file) => { if (file.path === 'b.md') { hooks.beforeProcess = undefined; throw new Error('文件被占用') } }
  await assert.rejects(agent.undoWrites(record, store), /^Error: 已撤回 1 篇，《b》没能撤回（文件被占用）/u)
  assert.deepEqual([text.get('a.md'), text.get('b.md')], ['甲', '新乙\n'])
  // 甲已经撤回来了；他后来自己又改成和 AI 一样的，再撤时不能动
  write('a.md', '新甲\n')
  assert.deepEqual(await reopen(app).undoWrites(structuredClone(record), store), [])
  assert.deepEqual([text.get('a.md'), text.get('b.md')], ['新甲\n', '乙'])
  assert.deepEqual(record.updatedNotes, ['a.md', 'b.md'])
}

// 3c. 当前打开的就叫 raw/通知.md：一键应用改的是它，不换算成绑定的素材目录
{
  const { agent, text } = makeVault({ 'raw/通知.md': '时间待定', '01_Raw/通知.md': '时间待定' })
  const change = { ...plan({ type: 'update_note', path: 'raw/通知.md', replacements: [{ old: '待定', new: '周五' }] }), exact: true }
  assert.deepEqual((await agent.previewWrites(change)).map((one) => one.path), ['raw/通知.md'])
  await agent.applyPlan(change, agent.captureWriteSnapshots(change), { backups: new MemoryNoteBackupStore() })
  assert.deepEqual([text.get('raw/通知.md'), text.get('01_Raw/通知.md')], ['时间周五', '时间待定'])
}

// 4. 改完以后用户又改过、移走了：不动它，别的照撤，还能另存原样。
{
  const { agent, text, write, remove } = makeVault({ 'a.md': '甲', 'b.md': '乙', 'c.md': '丙' })
  const store = new MemoryNoteBackupStore()
  const change = plan(...['a', 'b', 'c'].map((name) => ({ type: 'replace_note', path: `${name}.md`, content: `${name} 新的` })))
  const record = await agent.applyPlan(change, agent.captureWriteSnapshots(change), { backups: store })
  write('a.md', '用户后来自己写的')
  remove('b.md')
  assert.deepEqual(await agent.undoWrites(record, store), [{ path: 'a.md', reason: 'changed' }, { path: 'b.md', reason: 'missing' }])
  assert.equal(text.get('a.md'), '用户后来自己写的')
  assert.equal(text.get('c.md'), '丙')
  assert.equal(await agent.saveOriginalCopy(record.id, 'a.md', store), 'a_改前.md')
  assert.equal(await agent.saveOriginalCopy(record.id, 'a.md', store), 'a_改前_2.md')
  assert.equal(text.get('a_改前.md'), '甲')
}

// 5. 只新建时不用留原样；和改写、移动混在一起时，撤回只恢复正文，不删新文件、不挪回去。
{
  const { agent, paths, text, trashed } = makeVault({ 'a.md': '甲', '旧/b.md': '乙' })
  const store = new MemoryNoteBackupStore()
  const created = await agent.applyPlan(plan(make('$OUTPUT/方案/一.md', '一')), [], { backups: store })
  assert.equal(created.backedUp, undefined)
  assert.deepEqual(await store.list(), [])
  const change = plan({ type: 'append_note', path: 'a.md', content: '加一句' }, { type: 'move', from: '旧/b.md', to: '新/b.md' }, make('c.md', '丙'))
  const record = await agent.applyPlan(change, agent.captureWriteSnapshots(change), { backups: store })
  assert.deepEqual(await agent.undoWrites(record, store), [])
  assert.equal(text.get('a.md'), '甲')
  assert.deepEqual(paths().sort(), ['AI霖子输出/方案/一.md', 'a.md', 'c.md', '新/b.md'].sort())
  assert.deepEqual(trashed, [])
}

// 6. 确认时看到的原文和现在的不一样：停下。
{
  const { agent, text, write } = makeVault({ 'a.md': '甲' })
  const change = plan({ type: 'append_note', path: 'a.md', content: '新' })
  const [shown] = await agent.previewWrites(change)
  write('a.md', '丙')
  await assert.rejects(agent.applyPlan(change, agent.captureWriteSnapshots(change), { backups: new MemoryNoteBackupStore(), shown: new Map([[shown.path, shown.before]]) }), /已经变化/u)
  assert.equal(text.get('a.md'), '丙')
}

// 7. 原样留不下、或者留下的对不上：一个字都不改。
for (const broken of [
  { put: async () => { throw new Error('满了') }, get: async () => undefined },
  { put: async () => {}, get: async () => undefined },
  { put: async () => {}, get: async (id) => ({ id, createdAt: 1, items: [{ path: 'a.md', before: '少了', after: '新' }] }) },
]) {
  const { agent, text, paths } = makeVault({ 'a.md': '甲' })
  const change = plan({ type: 'replace_note', path: 'a.md', content: '新' }, make('b.md', '乙'))
  await assert.rejects(agent.applyPlan(change, agent.captureWriteSnapshots(change), { backups: broken }))
  assert.equal(text.get('a.md'), '甲')
  assert.deepEqual(paths(), ['a.md'])
}

// 8. 点确认之后、真正写之前内容变了：停下，已经写了的那篇退回去。
{
  const { agent, text, hooks, write } = makeVault({ 'a.md': '甲', 'b.md': '乙' })
  const store = new MemoryNoteBackupStore()
  const change = plan({ type: 'append_note', path: 'a.md', content: '新' }, { type: 'append_note', path: 'b.md', content: '新' })
  const snapshots = agent.captureWriteSnapshots(change)
  hooks.beforeProcess = async (file) => { if (file.path === 'b.md') { hooks.beforeProcess = undefined; write('b.md', '乙，同步盘刚改的') } }
  await assert.rejects(agent.applyPlan(change, snapshots, { backups: store }), /已经变化/u)
  assert.equal(text.get('a.md'), '甲')
  assert.equal(text.get('b.md'), '乙，同步盘刚改的')
}

// 9. 备份太旧、太多就清，正在用的那份不清。
{
  const store = new MemoryNoteBackupStore()
  const day = 86_400_000
  for (let index = 0; index < 6; index += 1) await store.put({ id: `n${index}`, createdAt: 100 * day - index * 10 * day, items: [{ path: 'a.md', before: 'x'.repeat(10), after: '' }] })
  assert.deepEqual(await pruneNoteBackups(store, 'n0', 100 * day, { count: 50, days: 30, chars: 1_000 }), ['n4', 'n5'])
  assert.deepEqual(await pruneNoteBackups(store, 'n0', 100 * day, { count: 2, days: 30, chars: 1_000 }), ['n2', 'n3'])
  assert.deepEqual(await pruneNoteBackups(store, 'n0', 100 * day, { count: 50, days: 30, chars: 1 }), ['n1'])
  assert.deepEqual((await store.list()).map((one) => one.id), ['n0'])
  assert.deepEqual(await pruneNoteBackups(store, undefined, 200 * day), ['n0'], '过期的不会一直留着')
}
// 10. 存到第二篇失败、要收回第一篇时，那个位置已经换成了用户自己的文件：哪怕内容一样也不动。
{
  const { agent, text, trashed, app } = makeVault({ '别处/原稿.md': '第一篇\n' })
  const create = app.vault.create
  app.vault.create = async (path, content) => {
    if (path !== '第二篇.md') return create(path, content)
    const first = app.vault.getAbstractFileByPath('第一篇.md')
    await app.fileManager.renameFile(first, '用户挪走的.md')
    await app.fileManager.renameFile(app.vault.getAbstractFileByPath('别处/原稿.md'), '第一篇.md')
    throw new Error('磁盘满了')
  }
  await assert.rejects(agent.applyPlan(plan(make('第一篇.md', '第一篇'), make('第二篇.md', '第二篇'))), /磁盘满了/u)
  assert.equal(text.get('第一篇.md'), '第一篇\n')
  assert.deepEqual(trashed, [])
}
{
  const { agent, paths, trashed, app } = makeVault({})
  const create = app.vault.create
  app.vault.create = async (path, content) => { if (path === '第二篇.md') throw new Error('磁盘满了'); return create(path, content) }
  await assert.rejects(agent.applyPlan(plan(make('第一篇.md', '第一篇'), make('第二篇.md', '第二篇'))), /磁盘满了/u)
  assert.deepEqual(paths(), [], '没动过的照样收回')
  assert.deepEqual(trashed, ['第一篇.md'])
}

// 11. 动手之前先记一笔：改到一半断电，按那一笔还能把改了的撤回来，没改到的不受影响。
{
  const { agent, text, hooks } = makeVault({ 'a.md': '甲', 'b.md': '乙' })
  const store = new MemoryNoteBackupStore()
  const change = plan({ type: 'append_note', path: 'a.md', content: '新' }, { type: 'append_note', path: 'b.md', content: '新' })
  let pending
  hooks.beforeProcess = (file) => file.path === 'b.md' ? new Promise(() => {}) : undefined
  void agent.applyPlan(change, agent.captureWriteSnapshots(change), { backups: store, started: async (record) => {
    pending = record
    assert.equal(text.get('a.md'), '甲', '还没动手就得先记')
  } })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(pending.pending, true)
  assert.deepEqual(pending.updatedNotes, ['a.md', 'b.md'])
  assert.ok(!JSON.stringify(pending).includes('甲'), '记录里不能有正文')
  assert.notEqual(text.get('a.md'), '甲')
  hooks.beforeProcess = undefined
  assert.deepEqual(await agent.undoWrites(pending, store), [])
  assert.equal(text.get('a.md'), '甲')
  assert.equal(text.get('b.md'), '乙')
}

// 12. 改好的那篇移走了，原位置放进一份内容一模一样的别的笔记：撤回不能盖它。
{
  const { agent, text, app } = makeVault({ 'a.md': '甲', '别处/b.md': '新的\n' })
  const store = new MemoryNoteBackupStore()
  const change = plan({ type: 'replace_note', path: 'a.md', content: '新的' })
  const record = await agent.applyPlan(change, agent.captureWriteSnapshots(change), { backups: store })
  const written = text.get('a.md')
  await app.fileManager.renameFile(app.vault.getAbstractFileByPath('a.md'), '挪走.md')
  await app.vault.create('a.md', written)
  assert.deepEqual(await agent.undoWrites(record, store), [{ path: 'a.md', reason: 'missing' }])
  assert.equal(text.get('a.md'), written)
}
// 13. 改到一半停下：没写到的那篇，现在的内容碰巧和方案一样，也是用户自己写的，撤回不能动它。
{
  const { agent, text, hooks, write } = makeVault({ 'a.md': '甲', 'b.md': '乙' })
  const store = new MemoryNoteBackupStore()
  const change = plan({ type: 'replace_note', path: 'a.md', content: '新甲' }, { type: 'replace_note', path: 'b.md', content: '新乙' })
  let pending
  hooks.beforeProcess = async (file) => {
    if (file.path !== 'b.md') return
    hooks.beforeProcess = undefined
    write('a.md', '用户手动改的甲'); write('b.md', '新乙\n')
  }
  await assert.rejects(agent.applyPlan(change, agent.captureWriteSnapshots(change), { backups: store, started: async (record) => { pending = record } }))
  const now = text.get('b.md')
  await agent.undoWrites(pending, store)
  assert.equal(text.get('a.md'), '用户手动改的甲')
  assert.equal(text.get('b.md'), now, '没写到的那篇不碰')
  assert.deepEqual(pending.updatedNotes, ['a.md'], '没写到的那篇不算在撤回的篇数里')
}

// 13b. 同样的事，中间还关掉重开过：内存里记的都没了，也不能碰没写到的那篇。
{
  const { agent, app, text, hooks, write } = makeVault({ 'a.md': '甲', 'b.md': '乙' })
  const store = new MemoryNoteBackupStore()
  const change = plan({ type: 'replace_note', path: 'a.md', content: '新甲' }, { type: 'replace_note', path: 'b.md', content: '新乙' })
  let pending
  hooks.beforeProcess = async (file) => {
    if (file.path !== 'b.md') return
    hooks.beforeProcess = undefined
    write('a.md', '用户手动改的甲'); write('b.md', '新乙\n')
  }
  await assert.rejects(agent.applyPlan(change, agent.captureWriteSnapshots(change), { backups: store, started: async (record) => { pending = structuredClone(record) } }))
  const now = text.get('b.md')
  const left = await reopen(app).undoWrites(pending, store)
  assert.equal(text.get('b.md'), now, '重开以后，没写到的那篇也不碰')
  assert.equal(text.get('a.md'), '用户手动改的甲')
  assert.deepEqual(left.map((item) => item.path), ['a.md'])
}

// 14. 自动退回时，改过的那篇已经挪走、原位置换成别的笔记：不能拿旧内容盖它，也不能说退干净了。
{
  const { agent, text, app, hooks } = makeVault({ 'a.md': '甲', 'b.md': '乙', '别处/c.md': '模板\n' })
  const store = new MemoryNoteBackupStore()
  const change = plan({ type: 'replace_note', path: 'a.md', content: '模板' }, { type: 'replace_note', path: 'b.md', content: '新乙' })
  const snapshots = agent.captureWriteSnapshots(change)
  hooks.beforeProcess = async (file) => {
    if (file.path !== 'b.md') return
    hooks.beforeProcess = undefined
    await app.fileManager.renameFile(app.vault.getAbstractFileByPath('a.md'), '挪走.md')
    await app.vault.create('a.md', text.get('挪走.md'))
    throw new Error('磁盘满了')
  }
  await assert.rejects(agent.applyPlan(change, snapshots, { backups: store }), /自动回滚仍有 1 项失败/u)
  assert.equal(text.get('a.md'), text.get('挪走.md'))
}

// 15. 一篇一篇比对的时候点了 ×：后面那篇不再读。
{
  const { agent, app } = makeVault({ 'a.md': '甲', 'b.md': '乙' })
  const read = []
  const real = app.vault.read
  app.vault.read = async (file) => { read.push(file.path); return real(file) }
  await assert.rejects(agent.previewWrites(plan({ type: 'append_note', path: 'a.md', content: '新' }, { type: 'append_note', path: 'b.md', content: '新' }), { isDenied: (path) => path === 'b.md' && read.length > 0 }))
  assert.deepEqual(read, ['a.md'])
}
console.log('新稿自动存、改前留原样、撤回：通过')


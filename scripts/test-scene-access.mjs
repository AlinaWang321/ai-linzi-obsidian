// 用真实的读取代码跑一个小笔记库：点掉的文件，任何一种读取都拿不到正文、名字和摘要。
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import esbuild from 'esbuild'

const obsidianMock = `
export class App {}
export class TFile {
  constructor(path, content = '', mtime = Date.now()) {
    this.path = path; this.name = path.split('/').at(-1)
    this.extension = this.name.includes('.') ? this.name.split('.').at(-1) : ''
    this.basename = this.name.replace(/\\.[^.]+$/, '')
    this.content = content; this.stat = { size: content.length, mtime, ctime: mtime }
  }
}
export class TFolder { constructor(path) { this.path = path; this.name = path.split('/').at(-1) ?? ''; this.children = [] } }
export const normalizePath = (value) => value.replace(/^\\.\\//, '')
export const parseYaml = () => ({})
export class Notice {}
`
const built = await esbuild.build({
  stdin: {
    contents: `
      export { LocalVaultAgent } from './src/vault-agent.ts'
      export { LocalVaultSearch } from './src/vault-search.ts'
      export { ReadLedger, formatReadReceipt } from './src/read-receipt.ts'
      export { buildSceneFiles, normalizeScenePath } from './src/scene-files.ts'
      export { TFile, TFolder } from 'obsidian'
    `,
    resolveDir: process.cwd(), sourcefile: 'scene-access-entry.ts', loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'esm', target: 'node18', write: false,
  plugins: [{
    name: 'obsidian-test-double',
    setup(build) {
      build.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'double' }))
      build.onLoad({ filter: /.*/, namespace: 'double' }, () => ({ contents: obsidianMock, loader: 'js' }))
    },
  }],
})
globalThis.window ??= globalThis
// 本机文档解析依赖里有 import.meta.url，放临时文件里载入。
const folder = mkdtempSync(join(tmpdir(), 'ai-linzi-scene-'))
const entry = join(folder, 'entry.mjs')
writeFileSync(entry, built.outputFiles[0].text)
const m = await import(pathToFileURL(entry).href)
rmSync(folder, { recursive: true, force: true })

const SECRET = '绝密暗号青蛙七号'
const long = `# 长文\n${'第一段"引号"\n'.repeat(4_000)}结尾标记TAIL`
const contents = {
  '客户/甲咨询.md': `# 甲咨询\n${SECRET}\n想做私教定价`,
  '客户/乙咨询.md': '# 乙咨询\n乙想做社群，定价没想好',
  '资料/长文.md': long,
  '资料/空白.md': '   ',
}
const files = new Map(Object.entries(contents).map(([path, text]) => [path, new m.TFile(path, text)]))
const root = new m.TFolder('')
const folders = new Map()
for (const file of files.values()) {
  const [name] = file.path.split('/')
  if (!folders.has(name)) { folders.set(name, new m.TFolder(name)); root.children.push(folders.get(name)) }
  folders.get(name).children.push(file)
}
const app = {
  vault: {
    configDir: '.obsidian',
    getName: () => 'test', getRoot: () => root,
    getFiles: () => [...files.values()], getMarkdownFiles: () => [...files.values()],
    getAllFolders: () => [root, ...folders.values()],
    getAllLoadedFiles: () => [...files.values(), ...folders.values()],
    getAbstractFileByPath: (path) => files.get(path) ?? folders.get(path) ?? (path === '' || path === '/' ? root : null),
    cachedRead: async (file) => file.content, read: async (file) => file.content,
    readBinary: async (file) => new TextEncoder().encode(file.content).buffer,
    adapter: { exists: async () => false }, on: () => ({}),
  },
  metadataCache: { getFileCache: () => null, on: () => ({}) },
  workspace: { on: () => ({}) },
}
const agent = new m.LocalVaultAgent(app, new m.LocalVaultSearch(app), () => '05_System/Skills')
const denied = new Set()
const access = { isDenied: (path) => denied.has(m.normalizeScenePath(path)) }
const run = async (name, args, id = `${name}-1`) =>
  (await agent.executeCalls([{ id, name, arguments: args }], undefined, access)).results[0]

const everything = async () => {
  const outputs = []
  for (const [name, args] of [
    ['read_note', { path: '客户/甲咨询.md' }],
    ['vault_search', { query: SECRET }],
    ['vault_search', { query: '甲咨询 定价' }],
    ['list_folder', { path: '客户', depth: 2 }],
    ['list_folder', { path: '', depth: 3, sortBy: 'modified' }],
    ['vault_inventory', { root: '', recentLimit: 16 }],
    ['read_recent_documents', { sinceDays: 7 }],
  ]) outputs.push([name, await run(name, args)])
  return outputs
}

// 没点 × 时确实读得到（否则下面的“读不到”没有意义）。
const open = JSON.stringify(await everything())
assert.ok(open.includes(SECRET) && open.includes('甲咨询'))

denied.add('客户/甲咨询.md')
for (const [name, raw] of await everything()) {
  // 搜索结果会原样带回用户的搜索词，那不是文件内容。
  const result = name === 'vault_search'
    ? { ...raw, output: JSON.stringify({ ...JSON.parse(raw.output), query: '' }) }
    : raw
  assert.ok(!result.output.includes(SECRET), `${name} 泄露了点掉文件的正文`)
  if (name !== 'read_note') assert.ok(!result.output.includes('甲咨询'), `${name} 泄露了点掉文件的名字：${result.output.slice(0, 300)}`)
}
const blocked = await run('read_note', { path: '客户/甲咨询.md' })
assert.equal(blocked.ok, false)
assert.match(blocked.output, /点了 ×/)
assert.equal(JSON.parse((await run('list_folder', { path: '客户', depth: 1 })).output).excludedByUser, 1)
assert.match((await run('vault_search', { query: '社群' })).output, /乙咨询/, '其他文件照常能找')

await assert.rejects(
  agent.preflightPlan({ title: 't', summary: 's', operations: [{ type: 'trash_note', path: '客户/甲咨询.md', reason: 'r' }], notes: [] }, undefined, access),
  /点了 ×/,
)
// 整夹删除、移动时，夹子里有被点掉的那份也要拦；执行旧确认卡前用的是同一个检查。
const folderAccess = { ...access, deniedUnder: (dir) => [...denied].find((path) => path.startsWith(`${dir}/`)) }
const planOf = (operation) => ({ title: 't', summary: 's', operations: [operation], notes: [] })
assert.equal(agent.planDeniedPath(planOf({ type: 'trash_note', path: '客户', reason: 'r' }), folderAccess), '客户/甲咨询.md')
assert.equal(agent.planDeniedPath(planOf({ type: 'move', from: '客户', to: '归档/客户', reason: 'r' }), folderAccess), '客户/甲咨询.md')
assert.equal(agent.planDeniedPath(planOf({ type: 'trash_note', path: '资料', reason: 'r' }), folderAccess), undefined)
assert.equal(agent.planDeniedPath(planOf({ type: 'trash_note', path: '客户/乙咨询.md', reason: 'r' }), folderAccess), undefined)

// 服务端没打开时，读取结果的字段和旧版一致；打开后才附带“没读到”的说明。
const blank = async (limitNotes) => (await agent.executeCalls(
  [{ id: 'blank', name: 'read_note', arguments: { path: '资料/空白.md' } }], undefined, { ...access, limitNotes: () => limitNotes },
)).results[0].output
assert.equal('note' in JSON.parse(await blank(false)), false)
assert.match(JSON.parse(await blank(true)).note, /没有读到任何正文/)

// 手边文件一次读到底：连续、不丢字、不重复；中途点掉就作废。
const scene = m.buildSceneFiles({ currentPath: '资料/长文.md', attachmentPaths: ['资料/空白.md', '客户/甲咨询.md'], isDenied: access.isDenied })
assert.equal(scene.length, 2)
const read = (file, extra = {}) => agent.readSceneFile({ id: 'c'.repeat(60), name: 'read_note', arguments: {} }, file, { maxChars: 300_000, access, ...extra })
const whole = await read(scene[0])
const pages = whole.results.map((item) => JSON.parse(item.output))
assert.ok(pages.length > 1)
assert.equal(pages.map((page) => page.text).join(''), long)
pages.forEach((page, index) => assert.equal(page.offset, pages.slice(0, index).reduce((sum, item) => sum + item.text.length, 0)))
assert.ok(whole.results.every((item) => item.callId.length <= 64 && item.output.length <= 18_000))
assert.equal(new Set(whole.results.map((item) => item.callId)).size, whole.results.length)
const receipt = (results) => { const ledger = new m.ReadLedger(); ledger.absorb(results); return m.formatReadReceipt(ledger.toReceipt()) }
assert.equal(receipt(whole.results), '读了《长文》全文')
const partial = await read(scene[0], { maxChars: 20_000 })
assert.equal(receipt(partial.results), '只读了《长文》前 20,000 字')
assert.match(partial.results[0].output, /只读了前 20,000 字/)
assert.equal(receipt((await read(scene[1])).results), '《空白》里没读到文字')

const race = read(scene[0], { access: { isDenied: (() => { let calls = 0; return () => ++calls > 1 })() } })
assert.equal((await race).results[0].ok, false, '读文件期间点了 ×，内容要丢掉')
files.delete('资料/长文.md')
assert.match((await read(scene[0])).results[0].output, /已经移动、改名或删除/)
console.log('scene access (real read code): ok')

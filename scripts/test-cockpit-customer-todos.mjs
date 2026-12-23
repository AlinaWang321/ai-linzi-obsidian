import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const source = await readFile(new URL('../src/cockpit-view.ts', import.meta.url), 'utf8')
const styles = await readFile(new URL('../styles.css', import.meta.url), 'utf8')

assert.match(source, /private taskTab: 'week' \| 'month' \| 'quarter' \| 'customer' \| 'overdue'/)
assert.match(source, /const customerTodos = this\.cloud\?\.crm\?\.todos/)
assert.match(source, /key: 'customer', label: '客户待办'/)
assert.match(source, /todo\.customerName \|\| '客户'/)
assert.match(source, /todo\.overdue \? '⏰' : '⬜️'/)
assert.match(source, /text: '客户管理'/)
assert.match(source, /\/customers`/)
assert.match(styles, /\.ai-linzi-cockpit-tabs \{[^}]*flex-wrap: wrap;/)
assert.match(styles, /\.ai-linzi-cockpit-task-due/)
assert.match(styles, /\.ai-linzi-cockpit-task\.is-overdue/)

// 第二大脑统计口径：内容文件不只 Markdown——PDF/Word/PPT 等也计入（2026-08-17
// No.283 反馈 Raw 全是 PDF 却显示 0）；内容流水线看板仍只认 Markdown。
assert.match(source, /const COCKPIT_COUNTED_EXTENSIONS = new Set\(\[/)
assert.match(source, /'pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'csv',/)
assert.match(source, /\.getFiles\(\)/)
assert.match(source, /COCKPIT_COUNTED_EXTENSIONS\.has\(file\.extension\.toLocaleLowerCase\(\)\)/)
assert.match(source, /file\.extension === 'md' && isDashboardContentPath/)
assert.match(source, /'全库文件'/)
assert.doesNotMatch(source, /getMarkdownFiles/)

// 2026-12-23 看不到金额的团队成员：经营汇总显示 🔒，不能显示「¥0」；老板和没有 amountsHidden 的老后端照旧
const srcDir = fileURLToPath(new URL('../src/', import.meta.url))
const stubNames = new Set()
for (const name of await readdir(srcDir)) {
  if (!name.endsWith('.ts')) continue
  const text = await readFile(srcDir + name, 'utf8')
  for (const m of text.matchAll(/import \{([^}]*)\} from ['"]obsidian['"]/g)) {
    for (const part of m[1].split(',')) {
      const id = part.replace(/\/\/.*$/gm, '').trim().split(/\s+as\s+/)[0]
      if (/^[A-Z]\w*$/.test(id)) stubNames.add(id)
    }
  }
}
const bundled = await build({
  entryPoints: [srcDir + 'cockpit-view.ts'],
  bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
  loader: { '.png': 'dataurl', '.svg': 'text' },
  plugins: [{
    name: 'obsidian-stub',
    setup(b) {
      b.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        contents: `class A {}; module.exports = { normalizePath: (p) => p, ${[...stubNames].map((n) => `${n}: A`).join(', ')} }`,
      }))
    },
  }],
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))

function fakeEl(text = '') {
  const el = { texts: text ? [text] : [], kids: [], style: {}, setAttribute() {}, addClass() {} }
  el.createDiv = el.createSpan = (o = {}) => {
    const kid = fakeEl(typeof o === 'object' ? o.text : '')
    el.kids.push(kid)
    return kid
  }
  el.all = () => [...el.texts, ...el.kids.flatMap((k) => k.all())]
  return el
}
function renderCockpit(amountsHidden, factor) {
  const month = (amount) => ({ new: 3, consults: 4, deals: 2, amount: amount * factor })
  const view = Object.create(mod.exports.CockpitView.prototype)
  Object.assign(view, {
    plugin: { activateContentDashboard() {} },
    cloud: {
      amountsHidden,
      crm: {
        thisMonth: month(39600), lastMonth: month(1000), stageCounts: { won: 2 }, channelCounts: {}, stageLabels: [],
        ytdAmount: 880000 * factor, lifetimeAmount: 990000 * factor,
        renewals: { thisMonth: { deals: 1, amount: 100 * factor }, thisYear: { deals: 5, amount: 50000 * factor } },
        todos: { open: 0, overdue: 0, items: [] }, silent: { count: 0, thresholdDays: 5, items: [] }, upcomingConsults7d: 0,
      },
    },
  })
  const root = fakeEl()
  const local = { weekPublished: 1, pipeline: { topic: 0, draft: 0, ready: 0, monthPublished: 0 } }
  view.renderLoop(root, local)
  view.renderLanes(root, local)
  return root.all()
}
const member = renderCockpit(true, 0)
assert.ok(!member.some((t) => t.includes('¥')), `成员端不应出现金额：${member.filter((t) => t.includes('¥'))}`)
assert.equal(member.filter((t) => t.includes('🔒')).length, 6)
for (const t of ['本月 🔒', '其中续费 🔒（5 笔）', '本月客单均价 🔒', '2 单', '本月成交 2 单']) assert.ok(member.includes(t), t)
for (const flag of [false, undefined]) {
  const owner = renderCockpit(flag, 1)
  assert.ok(!owner.some((t) => t.includes('🔒')))
  for (const t of ['¥88.0万', '本月 ¥4.0万', '其中续费 ¥5.0万（5 笔）', '本月客单均价 ¥2.0万']) assert.ok(owner.includes(t), `${t} / ${owner}`)
}

console.log('cockpit customer todo contract tests passed')

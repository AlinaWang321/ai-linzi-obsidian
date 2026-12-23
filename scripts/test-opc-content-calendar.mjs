import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const out = await build({ entryPoints: [fileURLToPath(new URL('../src/opc-content-calendar.ts', import.meta.url))], bundle: true, write: false, format: 'esm' })
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)

const days = Array.from({ length: 35 }, (_, i) => ({ day: new Date(Date.UTC(2026, 10, 30 + i)).toISOString().slice(0, 10), inMonth: i > 0 && i < 32, events: [] }))
days[13].events = [
  { id: null, title: '平台同步回来的作品', statuses: [{ platform: 'xhs', label: '小红书', planned: false }, { platform: 'youtube', label: 'YouTube', planned: false }] },
  { id: 7, title: '', statuses: [{ platform: 'wechat', label: '公众号', planned: true }] },
  { id: 8, title: '没有平台的坏数据', statuses: [] },
]
const raw = { ok: true, available: true, month: '2026-12', today: '2026-12-13', published: 2, planned: 1, days, syncFailed: false, pending: ['抖音'] }
const r = m.parseOpcCalendar(raw)
assert.equal(r.kind, 'ok')
assert.equal(r.data.days.length, 35)
const [synced, draft] = r.data.days[13].events
assert.equal(r.data.days[13].events.length, 2)
assert.equal(synced.id, null)
assert.equal(m.eventPath(synced), '/island/work/content/board')
assert.equal(m.eventPath(draft), '/island/work/content/c/7')
assert.equal(draft.title, '（无标题）')
assert.equal(m.eventTip(synced), '平台同步回来的作品 · 小红书 · 已发，YouTube · 已发')
assert.deepEqual(m.parseOpcCalendar({ available: false, reason: 'locked' }), { kind: 'unavailable', reason: 'locked' })
for (const bad of [null, {}, { ...raw, month: '2026-13' }, { ...raw, days: days.slice(0, 20) }, { ...raw, days: 'x' }]) assert.equal(m.parseOpcCalendar(bad).kind, 'unavailable')
assert.equal(m.shiftMonth('2026-12', 1), '2027-01')
assert.equal(m.shiftMonth('2027-01', -1), '2026-12')
assert.match(m.calendarUnavailableText('locked'), /还没有开通/)
assert.match(m.calendarUnavailableText('module'), /负责人/)
console.log('opc content calendar tests passed')

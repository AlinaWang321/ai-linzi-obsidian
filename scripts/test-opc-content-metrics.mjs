// 内容看板「数据分析」读 OPC 工作台（0.7.129，起因见 src/opc-content-metrics.ts）
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'

const source = readFileSync(new URL('../src/opc-content-metrics.ts', import.meta.url), 'utf8')
const { code } = transformSync(source, { loader: 'ts', format: 'esm' })
const m = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)

const sample = {
  ok: true,
  available: true,
  today: '2026-12-18',
  syncedDay: '2026-12-16',
  staleDays: 2,
  accounts: [
    { id: 14, platform: 'wechat', platformLabel: '公众号', name: 'Alina霖子', followers: 20996, lastDay: '2026-12-13', firstDay: '2026-10-18', monthGrowth: 18, avgViews30: 522, monthPublished: 3, weeks: [null, 20828, 20996] },
    { id: 25, platform: 'xhs', platformLabel: '小红书', name: '自由人生教练', followers: 1488, lastDay: '2026-12-16', firstDay: '2026-12-16', monthGrowth: null, avgViews30: null, monthPublished: 0, weeks: [1488] },
    { id: 17, platform: 'x', platformLabel: 'X', name: '@alinalinzi', followers: 188, lastDay: '2026-12-13', firstDay: '2026-11-17', monthGrowth: -5, avgViews30: 264, monthPublished: 6, weeks: [195, 188] },
    { id: 'bad', platform: 'x' },
  ],
  top: [
    { platform: 'douyin', platformLabel: '抖音', accountName: 'Alina霖子', title: '我给一人公司招了10个AI员工', publishedOn: '2026-12-01', views: 93511, likes: 1874, collects: 2793, comments: 62, shares: 984 },
    { platform: 'channels', platformLabel: '视频号', accountName: 'Alina霖子', title: '组织架构图', publishedOn: '2026-12-01', views: 2448, likes: 35, collects: null, comments: 10, shares: 177 },
    { platform: 'xhs', title: '没有日期', views: 1 },
  ],
  links: { accounts: '/island/work/content/accounts', overview: '/island/work/content?v=overview' },
}

// ① 正常解析：坏行丢掉，数字保留
const r = m.parseOpcContentResponse(sample)
assert.equal(r.kind, 'ok')
assert.equal(r.data.accounts.length, 3)
assert.equal(r.data.top.length, 2)
assert.deepEqual(r.data.accounts[0].weeks, [null, 20828, 20996])
assert.equal(r.data.accounts[2].monthGrowth, -5)
assert.equal(r.data.top[1].collects, null)

// ② 用不了 / 返回不对 → unavailable，看板回到本地记录
assert.deepEqual(m.parseOpcContentResponse({ ok: true, available: false, reason: 'locked' }), { kind: 'unavailable', reason: 'locked' })
assert.equal(m.parseOpcContentResponse(null).kind, 'unavailable')
assert.equal(m.parseOpcContentResponse({ available: true, today: 'x', accounts: [], top: [] }).reason, 'invalid')
assert.equal(m.parseOpcContentResponse({ available: true, today: '2026-12-18', accounts: {}, top: [] }).kind, 'unavailable')

// ③ 链接只认站内路径，外站地址换回默认
const evil = m.parseOpcContentResponse({ ...sample, links: { accounts: 'https://evil.example/x', overview: 'javascript:alert(1)' } })
assert.equal(evil.data.links.accounts, '/island/work/content/accounts')
assert.equal(evil.data.links.overview, '/island/work/content?v=overview')
assert.equal(m.opcLink('https://chat.alinalinzi.com/', '/island/work/content/accounts'), 'https://chat.alinalinzi.com/island/work/content/accounts')

// ④ 同步提醒：超过 3 天没同步的账号才算
assert.equal(m.staleAccounts(r.data).length, 2)
const banner = m.syncBanner(r.data)
assert.equal(banner.stale, true)
assert.match(banner.text, /2 个账号超过 3 天没同步（最早停在 12-13）/)
const fresh = m.syncBanner({ ...r.data, today: '2026-12-14' })
assert.equal(fresh.stale, false)
assert.match(fresh.text, /最后同步 12-16/)

// ⑤ 本地 4 个平台里 OPC 没有数据的，继续显示本地卡片
assert.deepEqual(m.localPlatformsWithoutOpc(r.data, ['wechat', 'xiaohongshu', 'shipinhao', 'douyin']), ['shipinhao', 'douyin'])

// ⑥ 文案
assert.equal(m.viewsLabel('wechat'), '阅读')
assert.equal(m.viewsLabel('xhs'), '阅读')
assert.equal(m.viewsLabel('douyin'), '播放')
assert.equal(m.viewsLabel('x'), '浏览')
assert.equal(m.engagementText(r.data.top[1]), '赞 35 · 评 10 · 转 177')
assert.equal(m.OPC_PLATFORM_ICON.bilibili.cls, 'bilibili')
assert.equal(m.OPC_PLATFORM_ICON.xhs.cls, 'xiaohongshu')

console.log('opc content metrics tests passed')

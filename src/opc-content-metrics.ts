/**
 * 内容看板「数据分析」读 OPC 工作台的内容数据（0.7.129，2026-12-18 Alina 确认样稿）。
 *
 * 服务端：/api/plugin/v1/content-metrics（只读，不扣积分）。插件不读平台后台、不往 OPC 写；
 * 用不了（没开通 OPC / 断网 / 没数据）时看板照旧用本地手动记录。本文件只放纯函数，方便单测。
 */

export interface OpcContentAccount {
  id: number
  platform: string
  platformLabel: string
  name: string
  followers: number | null
  lastDay: string | null
  firstDay: string | null
  monthGrowth: number | null
  avgViews30: number | null
  monthPublished: number
  weeks: (number | null)[]
}

export interface OpcContentTop {
  platform: string
  platformLabel: string
  accountName: string
  title: string
  publishedOn: string
  views: number
  likes: number | null
  collects: number | null
  comments: number | null
  shares: number | null
}

export interface OpcContentMetrics {
  today: string
  syncedDay: string | null
  accounts: OpcContentAccount[]
  top: OpcContentTop[]
  links: { accounts: string; overview: string }
}

export type OpcContentResult =
  | { kind: 'ok'; data: OpcContentMetrics }
  | { kind: 'unavailable'; reason: string }

/** 超过这么多天没同步，账号卡和提示条标黄 */
export const OPC_STALE_DAYS = 3
/** 打开看板后 10 分钟内切页签不重复请求；点「刷新」强制重读 */
export const OPC_CACHE_MS = 10 * 60 * 1000

/** OPC 平台 key → 看板原有图标样式（新三个平台单独配色） */
export const OPC_PLATFORM_ICON: Record<string, { text: string; cls: string }> = {
  wechat: { text: '公', cls: 'wechat' },
  xhs: { text: '红', cls: 'xiaohongshu' },
  channels: { text: '视', cls: 'shipinhao' },
  douyin: { text: '抖', cls: 'douyin' },
  bilibili: { text: 'B', cls: 'bilibili' },
  youtube: { text: 'Y', cls: 'youtube' },
  x: { text: 'X', cls: 'x' },
  moments: { text: '友', cls: 'moments' },
  site: { text: '网', cls: 'site' },
}

/** 看板原有 4 个平台 id → OPC 平台 key（判断哪个本地平台在 OPC 里还没有数据） */
export const LOCAL_TO_OPC_PLATFORM: Record<string, string> = { wechat: 'wechat', xiaohongshu: 'xhs', shipinhao: 'channels', douyin: 'douyin' }

const DAY = /^\d{4}-\d{2}-\d{2}$/
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const day = (v: unknown) => (typeof v === 'string' && DAY.test(v) ? v : null)
const int = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null)
const safePath = (v: unknown, fallback: string) => (typeof v === 'string' && /^\/[\w\-/?=&.]*$/.test(v) ? v : fallback)

/** 校验服务端返回；字段不对就当作用不了，回到本地记录，不让坏数据把看板画乱 */
export function parseOpcContentResponse(raw: unknown): OpcContentResult {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  if (r.available !== true) return { kind: 'unavailable', reason: str(r.reason) || 'unknown' }
  const today = day(r.today)
  if (!today || !Array.isArray(r.accounts) || !Array.isArray(r.top)) return { kind: 'unavailable', reason: 'invalid' }
  const accounts: OpcContentAccount[] = r.accounts.flatMap((x) => {
    const a = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
    const id = int(a.id)
    const platform = str(a.platform)
    if (id == null || !platform) return []
    return [{
      id,
      platform,
      platformLabel: str(a.platformLabel) || platform,
      name: str(a.name),
      followers: int(a.followers),
      lastDay: day(a.lastDay),
      firstDay: day(a.firstDay),
      monthGrowth: int(a.monthGrowth),
      avgViews30: int(a.avgViews30),
      monthPublished: int(a.monthPublished) ?? 0,
      weeks: Array.isArray(a.weeks) ? a.weeks.slice(-12).map(int) : [],
    }]
  })
  const top: OpcContentTop[] = r.top.flatMap((x) => {
    const t = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
    const views = int(t.views)
    const publishedOn = day(t.publishedOn)
    if (views == null || !publishedOn) return []
    return [{
      platform: str(t.platform),
      platformLabel: str(t.platformLabel) || str(t.platform),
      accountName: str(t.accountName),
      title: str(t.title) || '（无标题）',
      publishedOn,
      views,
      likes: int(t.likes),
      collects: int(t.collects),
      comments: int(t.comments),
      shares: int(t.shares),
    }]
  }).slice(0, 10)
  const links = (r.links && typeof r.links === 'object' ? r.links : {}) as Record<string, unknown>
  return {
    kind: 'ok',
    data: {
      today,
      syncedDay: day(r.syncedDay),
      accounts,
      top,
      links: {
        accounts: safePath(links.accounts, '/island/work/content/accounts'),
        overview: safePath(links.overview, '/island/work/content?v=overview'),
      },
    },
  }
}

export function daysBetween(later: string, earlier: string): number {
  return Math.round((Date.parse(`${later}T00:00:00Z`) - Date.parse(`${earlier}T00:00:00Z`)) / 86400000)
}

/** 有粉丝记录、但超过 OPC_STALE_DAYS 天没同步的账号 */
export function staleAccounts(data: OpcContentMetrics): OpcContentAccount[] {
  return data.accounts.filter((a) => a.lastDay && daysBetween(data.today, a.lastDay) > OPC_STALE_DAYS)
}

/** 顶部提示条：全都新鲜 → 普通说明；有账号太久没同步 → 黄色提醒 */
export function syncBanner(data: OpcContentMetrics): { stale: boolean; text: string } {
  const stale = staleAccounts(data)
  if (stale.length) {
    const oldest = stale.reduce((m, a) => (a.lastDay! < m ? a.lastDay! : m), data.today)
    return {
      stale: true,
      text: `数据来自 OPC 工作台 · ${stale.length} 个账号超过 ${OPC_STALE_DAYS} 天没同步（最早停在 ${oldest.slice(5)}）。用浏览器扩展打开各平台后台就会更新`,
    }
  }
  return { stale: false, text: `数据来自 OPC 工作台 · 最后同步 ${data.syncedDay ? data.syncedDay.slice(5) : '—'} · 只读，不会改动 OPC 里的数据` }
}

/** 本地 4 个平台里，OPC 一个有数据的账号都没有的那些（这些平台继续显示原来的本地卡片） */
export function localPlatformsWithoutOpc(data: OpcContentMetrics, localIds: string[]): string[] {
  return localIds.filter((id) => !data.accounts.some((a) => a.platform === LOCAL_TO_OPC_PLATFORM[id] && a.followers != null))
}

/** 平均阅读还是播放 */
export function viewsLabel(platform: string): string {
  return platform === 'wechat' || platform === 'xhs' ? '阅读' : platform === 'x' ? '浏览' : '播放'
}

export function engagementText(t: OpcContentTop): string {
  const parts: string[] = []
  const add = (label: string, v: number | null) => { if (v != null && v > 0) parts.push(`${label} ${v.toLocaleString('zh-CN')}`) }
  add('赞', t.likes)
  add('藏', t.collects)
  add('评', t.comments)
  add('转', t.shares)
  return parts.join(' · ')
}

/** 服务端相对路径拼成完整网址（只认站内路径） */
export function opcLink(serverUrl: string, path: string): string {
  return `${serverUrl.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`
}

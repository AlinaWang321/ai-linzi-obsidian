/**
 * 内容看板「发布日历」= OPC 工作台的发布日历（0.7.130，2026-12-23 Alina：以 OPC 的内容板块为主，Obsidian 只是同步）。
 * 服务端：/api/plugin/v1/content-calendar?month=YYYY-MM（只读，不扣积分）。本文件只放纯函数，方便单测。
 */
export interface OpcCalendarStatus {
  platform: string
  label: string
  planned: boolean
}
export interface OpcCalendarEvent {
  /** OPC 稿件编号；平台同步回来、没关联稿件的作品为 null */
  id: number | null
  title: string
  statuses: OpcCalendarStatus[]
}
export interface OpcCalendarDay {
  day: string
  inMonth: boolean
  events: OpcCalendarEvent[]
}
export interface OpcCalendar {
  month: string
  today: string
  published: number
  planned: number
  days: OpcCalendarDay[]
  syncFailed: boolean
  /** 今天还没同步的平台名 */
  pending: string[]
}
export type OpcCalendarResult = { kind: 'ok'; data: OpcCalendar } | { kind: 'unavailable'; reason: string }

const MONTH = /^20\d\d-(0[1-9]|1[0-2])$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
const obj = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]) : [])
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0)

/** 校验服务端返回；整体不对就当作用不了，个别坏条目丢掉 */
export function parseOpcCalendar(raw: unknown): OpcCalendarResult {
  const r = obj(raw)
  if (r.available !== true) return { kind: 'unavailable', reason: str(r.reason) || 'unknown' }
  const month = str(r.month)
  const today = str(r.today)
  if (!MONTH.test(month) || !DAY.test(today)) return { kind: 'unavailable', reason: 'invalid' }
  const days = arr(r.days).slice(0, 42).flatMap((x) => {
    const d = obj(x)
    if (!DAY.test(str(d.day))) return []
    const events = arr(d.events).flatMap((y) => {
      const e = obj(y)
      const statuses = arr(e.statuses).map(obj).map((s) => ({ platform: str(s.platform), label: str(s.label) || str(s.platform), planned: s.planned === true }))
      if (!statuses.length) return []
      return [{ id: typeof e.id === 'number' && Number.isSafeInteger(e.id) && e.id > 0 ? e.id : null, title: str(e.title).trim() || '（无标题）', statuses }]
    })
    return [{ day: str(d.day), inMonth: d.inMonth === true, events }]
  })
  if (days.length < 28 || days.length % 7) return { kind: 'unavailable', reason: 'invalid' }
  return { kind: 'ok', data: { month, today, published: count(r.published), planned: count(r.planned), days, syncFailed: r.syncFailed === true, pending: arr(r.pending).map(str).filter(Boolean) } }
}

export function shiftMonth(month: string, n: number): string {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7)
}

export const monthLabel = (month: string) => `${month.slice(0, 4)} 年 ${Number(month.slice(5, 7))} 月`

/** 点一条去哪：有稿件去稿件页，同步回来的作品去作品复盘（和网页日历一致） */
export const eventPath = (event: OpcCalendarEvent) => (event.id ? `/island/work/content/c/${event.id}` : '/island/work/content/board')

export const eventTip = (event: OpcCalendarEvent) => `${event.title} · ${event.statuses.map((s) => `${s.label}${s.planned ? ' · 计划' : ' · 已发'}`).join('，')}`

/** 用不了时说清原因和下一步 */
export function calendarUnavailableText(reason: string): string {
  if (reason === 'not-connected') return '先在插件设置里连接 AI霖子账号，这里会显示 OPC 工作台的发布日历。'
  if (reason === 'module') return '团队负责人没有给你开「内容」模块，暂时看不到发布日历。'
  if (reason === 'invalid') return '发布日历的数据格式不对，请点「↻ 刷新」再试。'
  return '发布日历来自 OPC 工作台的「内容」板块，你的账号还没有开通。'
}

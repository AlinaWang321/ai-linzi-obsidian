import { ItemView, Modal, Notice, Setting, TFile, WorkspaceLeaf, normalizePath } from 'obsidian'
import type AiLinziPlugin from './main'
import { chooseComputerAiImageReferences, imageMediaTypeFromDataUrl, runTopicRadar } from './actions'
import { AI_LINZI_CONTENT_DASHBOARD_ICON_ID } from './brand-assets'
import {
  aggregateContentRecords,
  deriveContentRecord,
  isDashboardContentPath,
  isDateInRange,
  PLATFORM_IDS,
  PLATFORM_LABELS,
  type ContentRecord,
  type PlatformId,
} from './content-state'
import {
  daysBetween,
  engagementText,
  localPlatformsWithoutOpc,
  OPC_CACHE_MS,
  OPC_PLATFORM_ICON,
  OPC_STALE_DAYS,
  opcLink,
  parseOpcContentResponse,
  syncBanner,
  viewsLabel,
  type OpcContentAccount,
  type OpcContentMetrics,
  type OpcContentResult,
} from './opc-content-metrics'
import {
  calendarUnavailableText,
  eventPath,
  eventTip,
  monthLabel,
  parseOpcCalendar,
  shiftMonth,
  type OpcCalendar,
  type OpcCalendarResult,
} from './opc-content-calendar'

export const VIEW_TYPE_CONTENT_DASHBOARD = 'ai-linzi-content-dashboard'

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif'])
const PLATFORM_ICONS: Record<PlatformId, string> = { wechat: '公', xiaohongshu: '红', shipinhao: '视', douyin: '抖' }

type DashboardMode = 'data' | 'calendar'

interface PlatformMetrics {
  id: PlatformId
  label: string
  handle: string
  followers: number
  monthGrowth: number
  averageViews: number
  monthlyPublished: number
  lastUpdated: string
  history: number[]
}

interface DashboardData {
  accounts: Record<string, unknown>
  updatedAt: string
}

interface RecognizedAccountMetrics {
  handle?: unknown
  followers?: unknown
  monthGrowth?: unknown
  averageViews?: unknown
  history?: unknown
}

function isoToday(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function shortDate(value: string): string {
  return value ? value.slice(5).replace('-', '/') : '未记录'
}

function numberValue(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'string') return 0
  const normalized = value.replace(/[,，\s]/g, '')
  const parsed = Number.parseFloat(normalized)
  return Number.isFinite(parsed) ? parsed : 0
}

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

function numberList(value: unknown): number[] {
  if (Array.isArray(value)) return value.map(numberValue).filter((item) => item >= 0).slice(-12)
  if (typeof value === 'string') return value.split(/[，,]/).map(numberValue).filter((item) => item >= 0).slice(-12)
  return []
}

function formatNumber(value: number): string {
  if (value >= 10000) return `${(value / 10000).toFixed(value >= 100000 ? 0 : 1)}万`
  return value.toLocaleString('zh-CN')
}

function recognizedAccountMetrics(raw: string, current: PlatformMetrics): PlatformMetrics {
  const match = raw.replace(/```(?:json)?/gi, '').replace(/```/g, '').match(/\{[\s\S]*\}/)
  if (!match) throw new Error('没有识别到可确认的数据，请换一张更清晰的平台后台截图')
  let parsed: RecognizedAccountMetrics
  try {
    parsed = JSON.parse(match[0]) as RecognizedAccountMetrics
  } catch {
    throw new Error('截图数据识别结果不完整，请重试或手动记录')
  }
  return {
    ...current,
    handle: text(parsed.handle) || current.handle,
    followers: numberValue(parsed.followers),
    monthGrowth: numberValue(parsed.monthGrowth),
    averageViews: numberValue(parsed.averageViews),
    history: numberList(parsed.history),
    lastUpdated: isoToday(),
  }
}

function hasLocalImage(plugin: AiLinziPlugin, file: TFile): boolean {
  const cache = plugin.app.metadataCache.getFileCache(file)
  return Boolean(
    cache?.embeds?.some((embed) => {
      const target = plugin.app.metadataCache.getFirstLinkpathDest(embed.link, file.path)
      return target instanceof TFile && IMAGE_EXTENSIONS.has(target.extension.toLowerCase())
    }),
  )
}

function scanContent(plugin: AiLinziPlugin): ContentRecord[] {
  const outputRoot = normalizePath(plugin.settings.outputFolder || 'AI霖子输出')
  const records = plugin.app.vault
    .getMarkdownFiles()
    .filter((file) => isDashboardContentPath(file.path, outputRoot))
    .map((file) => {
      const cache = plugin.app.metadataCache.getFileCache(file)
      return deriveContentRecord({
        path: file.path,
        basename: file.basename,
        frontmatter: cache?.frontmatter ?? null,
        createdAt: file.stat.ctime,
        modifiedAt: file.stat.mtime,
        hasLocalImages: hasLocalImage(plugin, file),
      })
    })
    .filter((record): record is ContentRecord => Boolean(record))
  return aggregateContentRecords(records)
}

class AccountMetricsModal extends Modal {
  private submitted = false
  private resolve!: (value: PlatformMetrics | null) => void
  readonly result: Promise<PlatformMetrics | null>

  constructor(
    app: AiLinziPlugin['app'],
    private metrics: PlatformMetrics,
    private entryMode: 'manual' | 'screenshot' = 'manual',
  ) {
    super(app)
    this.result = new Promise((resolve) => (this.resolve = resolve))
    this.open()
  }

  onOpen() {
    this.titleEl.setText(`记录${this.metrics.label}数据`)
    let handle = this.metrics.handle
    let followers = String(this.metrics.followers || '')
    let monthGrowth = String(this.metrics.monthGrowth || '')
    let averageViews = String(this.metrics.averageViews || '')
    let history = this.metrics.history.join(', ')
    this.contentEl.createEl('p', {
      text: this.entryMode === 'screenshot'
        ? 'AI霖子已根据你主动选择的截图预填数据。请仔细核对，只有点击“保存数据”后才会写入本地 Vault。'
        : '把平台后台里的数字手动录入这里。数据只保存在本地 Vault。',
      cls: 'setting-item-description',
    })
    const addText = (name: string, value: string, change: (value: string) => void, placeholder = '') => {
      new Setting(this.contentEl).setName(name).addText((input) => input.setPlaceholder(placeholder).setValue(value).onChange((next) => change(next.trim())))
    }
    addText('账号名称', handle, (value) => (handle = value), '例如：Alina霖子')
    addText('当前粉丝', followers, (value) => (followers = value), '8432')
    addText('本月净增', monthGrowth, (value) => (monthGrowth = value), '126')
    addText(this.metrics.id === 'wechat' || this.metrics.id === 'xiaohongshu' ? '平均阅读' : '平均播放', averageViews, (value) => (averageViews = value), '1850')
    addText('近 12 个月粉丝', history, (value) => (history = value), '逗号分隔，最多 12 个数字')
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText('取消').onClick(() => this.close()))
      .addButton((button) =>
        button
          .setButtonText('保存数据')
          .setCta()
          .onClick(() => {
            this.submitted = true
            this.resolve({
              ...this.metrics,
              handle,
              followers: numberValue(followers),
              monthGrowth: numberValue(monthGrowth),
              averageViews: numberValue(averageViews),
              lastUpdated: isoToday(),
              history: numberList(history),
            })
            this.close()
          }),
      )
  }

  onClose() {
    if (!this.submitted) this.resolve(null)
    this.contentEl.empty()
  }
}

export class ContentDashboardView extends ItemView {
  /** 2026-12-18 Alina：一打开先看数据分析（页签也排第一） */
  private mode: DashboardMode = 'data'
  private refreshTimer: number | null = null
  private dashboardData: DashboardData = { accounts: {}, updatedAt: '' }
  private headerAction: 'refresh' | 'topic' | null = null
  private headerFeedback = ''
  private headerFeedbackTimer: number | null = null
  /** 0.7.129：「数据分析」优先读 OPC 工作台（只读）；读不到时照旧显示本地手动记录 */
  private opc: OpcContentResult | null = null
  private opcLoading = false
  private opcError = ''
  private opcFetchedAt = 0
  /** 0.7.130：「发布日历」读 OPC 工作台的发布日历（只读），按月缓存 */
  private calendarMonth = isoToday().slice(0, 7)
  private calendars = new Map<string, { result: OpcCalendarResult; at: number }>()
  private calendarErrors = new Map<string, number>()
  private calendarLoading = new Set<string>()
  private calendarOpen = new Set<string>()

  constructor(leaf: WorkspaceLeaf, private plugin: AiLinziPlugin) {
    super(leaf)
  }

  getViewType() {
    return VIEW_TYPE_CONTENT_DASHBOARD
  }

  getDisplayText() {
    return '内容发布看板'
  }

  getIcon() {
    return AI_LINZI_CONTENT_DASHBOARD_ICON_ID
  }

  async onOpen() {
    const schedule = () => this.scheduleRefresh()
    this.registerEvent(this.app.vault.on('create', schedule))
    this.registerEvent(this.app.vault.on('modify', schedule))
    this.registerEvent(this.app.vault.on('delete', schedule))
    this.registerEvent(this.app.metadataCache.on('changed', schedule))
    await this.loadDashboardData()
    this.render()
  }

  async onClose() {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer)
    if (this.headerFeedbackTimer !== null) window.clearTimeout(this.headerFeedbackTimer)
  }

  private dataPath(): string {
    return normalizePath(`${this.plugin.settings.outputFolder || 'AI霖子输出'}/内容看板/平台数据.md`)
  }

  private async loadDashboardData() {
    const file = this.app.vault.getAbstractFileByPath(this.dataPath())
    if (!(file instanceof TFile)) return
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {}
    this.dashboardData = {
      accounts: typeof fm['平台账号'] === 'object' && fm['平台账号'] ? (fm['平台账号'] as Record<string, unknown>) : {},
      updatedAt: text(fm['更新时间']),
    }
  }

  private async saveAccountMetrics(metrics: PlatformMetrics) {
    const path = this.dataPath()
    const parent = path.split('/').slice(0, -1).join('/')
    if (!this.app.vault.getAbstractFileByPath(parent)) await this.app.vault.createFolder(parent)
    const existing = this.app.vault.getAbstractFileByPath(path)
    const file = existing instanceof TFile
      ? existing
      : await this.app.vault.create(
        path,
        `---\n内容类型: 内容看板数据\n平台账号: {}\n更新时间: ${isoToday()}\n---\n\n# 内容看板平台数据\n\n本文件由 AI霖子内容看板维护。账号指标只保存在本地 Vault。\n`,
      )
    await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
      const accounts = typeof fm['平台账号'] === 'object' && fm['平台账号'] ? (fm['平台账号'] as Record<string, unknown>) : {}
      accounts[metrics.id] = {
        账号: metrics.handle,
        粉丝: metrics.followers,
        本月净增: metrics.monthGrowth,
        平均阅读播放: metrics.averageViews,
        近12个月粉丝: metrics.history,
        最后更新: metrics.lastUpdated,
      }
      fm['平台账号'] = accounts
      fm['更新时间'] = isoToday()
    })
    await this.loadDashboardData()
    this.render()
  }

  private scheduleRefresh() {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer)
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null
      void this.loadDashboardData().then(() => this.render())
    }, 350)
  }

  private render() {
    const root = this.contentEl
    root.empty()
    root.addClass('ai-linzi-dashboard-root')

    const header = root.createDiv({ cls: 'ai-linzi-dashboard-header' })
    const title = header.createDiv({ cls: 'ai-linzi-dashboard-heading' })
    title.createDiv({ text: '✍️ 内容发布看板', cls: 'ai-linzi-dashboard-title' })
    title.createSpan({ text: '全平台版', cls: 'ai-linzi-dashboard-version' })
    const opcOn = this.mode === 'data' && this.opc?.kind === 'ok'
    const outputFolder = normalizePath(this.plugin.settings.outputFolder || 'AI霖子输出')
    title.createEl('p', {
      text: this.mode === 'calendar'
        ? '发布日历：OPC 工作台（只读，和网页同一份数据）'
        : opcOn
          ? `本地内容：${outputFolder} · 平台数据：OPC 工作台（只读）`
          : `数据来源：${outputFolder} · 全部保存在本地`,
    })
    const actions = header.createDiv({ cls: 'ai-linzi-dashboard-header-actions' })
    actions.createDiv({
      text: this.headerFeedback,
      cls: `ai-linzi-dashboard-header-feedback${this.headerFeedback ? ' is-visible' : ''}`,
      attr: { 'aria-live': 'polite' },
    })
    const refresh = actions.createEl('button', {
      text: this.headerAction === 'refresh' ? '↻ 正在刷新…' : '↻ 刷新',
      cls: this.headerAction === 'refresh' ? 'is-loading' : '',
      attr: {
        'aria-label': this.headerAction === 'refresh' ? '正在刷新内容看板' : '刷新内容看板',
        'aria-busy': String(this.headerAction === 'refresh'),
      },
    })
    refresh.disabled = this.headerAction !== null
    refresh.onclick = () => void this.refreshDashboard()
    const newTopic = actions.createEl('button', {
      text: this.headerAction === 'topic' ? '✨ 正在打开…' : '✨ 生成选题',
      cls: `mod-cta${this.headerAction === 'topic' ? ' is-loading' : ''}`,
    })
    newTopic.disabled = this.headerAction !== null
    newTopic.onclick = () => void this.generateTopic()

    const tabs = root.createDiv({ cls: 'ai-linzi-dashboard-tabs' })
    for (const [id, label] of [
      ['data', '数据分析'],
      ['calendar', '发布日历'],
    ] as const) {
      const tab = tabs.createEl('button', { text: label })
      tab.toggleClass('is-active', this.mode === id)
      tab.onclick = () => {
        this.mode = id
        this.render()
      }
    }

    if (this.mode === 'calendar') this.renderCalendar(root)
    else this.renderData(root, scanContent(this.plugin))

    const footer = root.createDiv({ cls: 'ai-linzi-dashboard-footer' })
    if (this.mode === 'calendar') {
      footer.createSpan({ text: '这里不能改数据；写稿、排日期和看作品复盘都在 OPC 工作台' })
      return
    }
    footer.createSpan({ text: '手动记录的平台数据只存在本地 Vault' })
    footer.createSpan({ text: '截图只在你主动选择后发给 AI霖子识别；识别结果须确认才保存' })
  }

  private showHeaderFeedback(message: string, duration = 4000) {
    this.headerFeedback = message
    if (this.headerFeedbackTimer !== null) window.clearTimeout(this.headerFeedbackTimer)
    this.render()
    this.headerFeedbackTimer = window.setTimeout(() => {
      this.headerFeedbackTimer = null
      this.headerFeedback = ''
      this.render()
    }, duration)
  }

  private async refreshDashboard() {
    if (this.headerAction !== null) return
    this.headerAction = 'refresh'
    this.headerFeedback = ''
    this.render()
    try {
      await this.loadDashboardData()
      if (this.mode === 'calendar') {
        await this.loadCalendar(this.calendarMonth, true)
        if (this.calendarErrors.has(this.calendarMonth)) throw new Error('发布日历暂时读不到，请检查网络后再试')
      } else await this.loadOpc(true)
      await new Promise((resolve) => window.setTimeout(resolve, 280))
      this.headerAction = null
      const timeLabel = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
      this.showHeaderFeedback(`✓ 已刷新 · ${timeLabel}`)
      new Notice(`✅ 内容看板已刷新 · ${timeLabel}`, 3500)
    } catch (error) {
      this.headerAction = null
      this.showHeaderFeedback('刷新失败，请稍后重试', 5000)
      new Notice(`❌ 内容看板刷新失败：${error instanceof Error ? error.message : String(error)}`, 8000)
    }
  }

  private async generateTopic() {
    if (this.headerAction !== null) return
    this.headerAction = 'topic'
    this.headerFeedback = ''
    this.render()
    try {
      await runTopicRadar(this.plugin)
    } finally {
      this.headerAction = null
      this.render()
    }
  }

  /** 返回 true = 这次真的去读了，需要重画；没登录必须返回 false，否则重画又触发读取，会死循环卡死 Obsidian */
  private async loadOpc(force: boolean): Promise<boolean> {
    if (this.opcLoading) return false
    if (!force && this.opc && Date.now() - this.opcFetchedAt < OPC_CACHE_MS) return false
    if (!this.plugin.getApiToken()) {
      this.opc = { kind: 'unavailable', reason: 'not-connected' }
      this.opcError = ''
      return false
    }
    this.opcLoading = true
    try {
      const raw = await this.plugin.api('/api/plugin/v1/content-metrics')
      this.opc = parseOpcContentResponse(raw)
      this.opcError = ''
    } catch (error) {
      // 读不到就继续用本地记录；之前读到过的 OPC 数据先保留着
      this.opcError = error instanceof Error ? error.message : 'OPC 工作台数据暂时读不到'
    } finally {
      this.opcFetchedAt = Date.now()
      this.opcLoading = false
    }
    return true
  }

  private ensureOpc() {
    if (this.opcLoading || (this.opc && Date.now() - this.opcFetchedAt < OPC_CACHE_MS) || (this.opcError && Date.now() - this.opcFetchedAt < OPC_CACHE_MS)) return
    void this.loadOpc(false).then((loaded) => {
      if (loaded && this.mode === 'data') this.render()
    })
  }

  /** 返回 true = 这次真的去读了（成功或失败），需要重画 */
  private async loadCalendar(month: string, force = false): Promise<boolean> {
    if (this.calendarLoading.has(month)) return false
    const fresh = (at: number | undefined) => at !== undefined && Date.now() - at < OPC_CACHE_MS
    if (!force && (fresh(this.calendars.get(month)?.at) || fresh(this.calendarErrors.get(month)))) return false
    if (!this.plugin.getApiToken()) {
      this.calendars.set(month, { result: { kind: 'unavailable', reason: 'not-connected' }, at: 0 })
      return false
    }
    this.calendarLoading.add(month)
    try {
      const raw = await this.plugin.api(`/api/plugin/v1/content-calendar?month=${month}`)
      this.calendars.set(month, { result: parseOpcCalendar(raw), at: Date.now() })
      this.calendarErrors.delete(month)
    } catch {
      // 之前读到过的先留着，界面上说明这次没读成功
      this.calendarErrors.set(month, Date.now())
    } finally {
      this.calendarLoading.delete(month)
    }
    return true
  }

  private showCalendarMonth(month: string) {
    this.calendarMonth = month
    this.calendarOpen.clear()
    this.render()
  }

  private renderCalendar(root: HTMLElement) {
    const month = this.calendarMonth
    void this.loadCalendar(month).then((loaded) => {
      if (loaded && this.mode === 'calendar' && this.calendarMonth === month) this.render()
    })
    const entry = this.calendars.get(month)?.result
    if (entry?.kind === 'unavailable') {
      this.empty(root.createDiv({ cls: 'ai-linzi-dashboard-panel' }), calendarUnavailableText(entry.reason))
      return
    }

    const nav = root.createDiv({ cls: 'ai-linzi-dashboard-cal-nav' })
    const step = (label: string, aria: string, target: string) => {
      const button = nav.createEl('button', { text: label, attr: { 'aria-label': aria } })
      button.onclick = () => this.showCalendarMonth(target)
    }
    step('‹', '上个月', shiftMonth(month, -1))
    nav.createEl('strong', { text: monthLabel(month) })
    step('›', '下个月', shiftMonth(month, 1))
    const current = isoToday().slice(0, 7)
    if (month !== current) step('本月', '回到本月', current)
    const go = nav.createEl('button', { text: '去 OPC 工作台 ↗', cls: 'ai-linzi-dashboard-cal-go' })
    go.onclick = () => this.openOpc(`/island/work/content/calendar?m=${month}`)

    if (this.calendarErrors.has(month)) {
      root.createDiv({ text: entry ? '刚才重新读取没成功，先显示上一次读到的日历。' : '发布日历暂时读不到，请检查网络后点「↻ 刷新」。', cls: 'ai-linzi-dashboard-hint' })
    }
    if (!entry) {
      if (!this.calendarErrors.has(month)) this.empty(root, '正在读取 OPC 工作台的发布日历…')
      return
    }
    this.renderCalendarGrid(root, entry.data)
  }

  private renderCalendarGrid(root: HTMLElement, data: OpcCalendar) {
    const legend = root.createDiv({ cls: 'ai-linzi-dashboard-cal-legend' })
    legend.createSpan({ text: `已发 ${data.published} 条`, cls: 'is-published' })
    legend.createSpan({ text: `计划 ${data.planned} 条`, cls: 'is-planned' })
    legend.createSpan({ text: '按平台计次 · 发到平台后，用 AI霖子浏览器插件同步一次就会出现' })
    if (data.syncFailed) root.createDiv({ text: '平台同步记录暂时读不到，目前只显示 OPC 里的稿件。', cls: 'ai-linzi-dashboard-hint' })
    else if (data.pending.length) root.createDiv({ text: `今天还没同步：${data.pending.join('、')}。同步后点「↻ 刷新」。`, cls: 'ai-linzi-dashboard-hint' })

    const grid = root.createDiv({ cls: 'ai-linzi-dashboard-cal-scroll' }).createDiv({ cls: 'ai-linzi-dashboard-cal' })
    for (const name of '一二三四五六日') grid.createDiv({ text: `周${name}`, cls: 'ai-linzi-dashboard-cal-weekday' })
    for (const day of data.days) {
      const cell = grid.createDiv({ cls: `ai-linzi-dashboard-cal-day${day.inMonth ? '' : ' is-out'}${day.day === data.today ? ' is-today' : ''}` })
      const total = day.events.reduce((n, event) => n + event.statuses.length, 0)
      const head = cell.createDiv({ cls: 'ai-linzi-dashboard-cal-date' })
      head.createSpan({ text: day.inMonth ? String(Number(day.day.slice(8))) : `${Number(day.day.slice(5, 7))}/${Number(day.day.slice(8))}` })
      if (total) head.createSpan({ text: `${total} 条` })
      const expanded = this.calendarOpen.has(day.day)
      for (const event of expanded ? day.events : day.events.slice(0, 3)) {
        const tile = cell.createEl('button', { cls: 'ai-linzi-dashboard-cal-event', attr: { title: eventTip(event), 'aria-label': eventTip(event) } })
        tile.createSpan({ text: event.title, cls: 'ai-linzi-dashboard-cal-title' })
        const icons = tile.createSpan({ cls: 'ai-linzi-dashboard-cal-icons' })
        for (const status of event.statuses) this.opcIcon(icons, status.platform, status.planned)
        tile.onclick = () => this.openOpc(eventPath(event))
      }
      if (day.events.length > 3) {
        const more = cell.createEl('button', { text: expanded ? '收起' : `还有 ${day.events.length - 3} 篇`, cls: 'ai-linzi-dashboard-cal-more', attr: { 'aria-expanded': String(expanded) } })
        more.onclick = () => {
          if (expanded) this.calendarOpen.delete(day.day)
          else this.calendarOpen.add(day.day)
          this.render()
        }
      }
    }
    if (data.published + data.planned === 0) this.empty(root, '这个月还没有发布或排期记录。')
  }

  private openOpc(path: string) {
    window.open(opcLink(this.plugin.settings.serverUrl, path))
  }

  private renderData(root: HTMLElement, records: ContentRecord[]) {
    this.ensureOpc()
    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1)
    const metrics = PLATFORM_IDS.map((id) => this.platformMetrics(id, records, monthStart, nextMonth))
    if (this.opc?.kind === 'ok') {
      this.renderOpcData(root, this.opc.data, metrics)
      return
    }
    const hint = root.createDiv({ cls: 'ai-linzi-dashboard-hint' })
    hint.createEl('strong', { text: '📷 数据怎么进来：' })
    hint.createSpan({ text: '各平台不对个人号开放完整数据 API。你可主动选择后台截图交给 AI霖子识别，核对后再保存；保存的指标只存在本地 Vault。' })
    if (this.opcLoading) hint.createDiv({ text: '正在读取 OPC 工作台的内容数据…', cls: 'ai-linzi-dashboard-hint-note' })
    else if (this.opcError) hint.createDiv({ text: 'OPC 工作台的内容数据暂时读不到，先显示本地记录；稍后点「↻ 刷新」再试。', cls: 'ai-linzi-dashboard-hint-note' })
    else if (this.opc?.kind === 'unavailable' && this.opc.reason === 'empty') hint.createDiv({ text: 'OPC 工作台里还没有账号数据。在 OPC 工作台「内容 · 我的账号」添加账号或用浏览器扩展同步后，这里会自动显示。', cls: 'ai-linzi-dashboard-hint-note' })
    const grid = root.createDiv({ cls: 'ai-linzi-dashboard-account-grid' })
    for (const item of metrics) this.renderAccount(grid, item)
    this.renderFollowersChart(root, metrics)
    this.renderTopContent(root, records)
  }

  private platformMetrics(id: PlatformId, records: ContentRecord[], monthStart: Date, nextMonth: Date): PlatformMetrics {
    const raw = this.dashboardData.accounts[id]
    const account = typeof raw === 'object' && raw ? (raw as Record<string, unknown>) : {}
    return {
      id,
      label: PLATFORM_LABELS[id],
      handle: text(account['账号']),
      followers: numberValue(account['粉丝']),
      monthGrowth: numberValue(account['本月净增']),
      averageViews: numberValue(account['平均阅读播放']),
      monthlyPublished: records.filter((record) => isDateInRange(record.platforms[id].publishedDate, monthStart, nextMonth)).length,
      lastUpdated: text(account['最后更新']),
      history: numberList(account['近12个月粉丝']),
    }
  }

  private renderAccount(parent: HTMLElement, metrics: PlatformMetrics) {
    const card = parent.createDiv({ cls: 'ai-linzi-dashboard-account' })
    const header = card.createDiv({ cls: 'ai-linzi-dashboard-account-head' })
    this.platformIcon(header, metrics.id)
    header.createSpan({ text: metrics.label, cls: 'ai-linzi-dashboard-account-name' })
    header.createSpan({ text: metrics.handle || '未设置账号', cls: 'ai-linzi-dashboard-account-handle' })
    header.createSpan({ text: metrics.lastUpdated ? `本地记录 · ${shortDate(metrics.lastUpdated)}` : '待首次记录', cls: 'ai-linzi-dashboard-account-sync' })
    const stats = card.createDiv({ cls: 'ai-linzi-dashboard-account-stats' })
    for (const [value, label, tone] of [
      [formatNumber(metrics.followers), '粉丝', ''],
      [`${metrics.monthGrowth >= 0 ? '+' : ''}${formatNumber(metrics.monthGrowth)}`, '本月净增', 'jade'],
      [formatNumber(metrics.averageViews), metrics.id === 'wechat' || metrics.id === 'xiaohongshu' ? '平均阅读' : '平均播放', ''],
      [String(metrics.monthlyPublished), '本月发布', ''],
    ]) {
      const stat = stats.createDiv()
      stat.createDiv({ text: value, cls: `ai-linzi-dashboard-account-number${tone ? ` is-${tone}` : ''}` })
      stat.createDiv({ text: label, cls: 'ai-linzi-dashboard-account-label' })
    }
    const trend = card.createDiv({ cls: 'ai-linzi-dashboard-mini-trend' })
    const source = metrics.history.length > 1 ? metrics.history : [0, metrics.followers]
    const max = Math.max(...source, 1)
    for (const [index, value] of source.entries()) {
      const bar = trend.createDiv({ cls: `ai-linzi-dashboard-mini-bar${index === source.length - 1 ? ' is-latest' : ''}` })
      bar.style.height = `${Math.max(10, (value / max) * 100)}%`
    }
    const actions = card.createDiv({ cls: 'ai-linzi-dashboard-account-actions' })
    const manual = actions.createEl('button', { text: '✏️ 手动记录', cls: 'is-primary' })
    manual.onclick = () => void this.editAccount(metrics)
    const screenshot = actions.createEl('button', { text: '📷 截图导入数据' })
    screenshot.onclick = () => void this.importAccountScreenshot(metrics)
  }

  private renderFollowersChart(root: HTMLElement, metrics: PlatformMetrics[]) {
    const panel = root.createDiv({ cls: 'ai-linzi-dashboard-panel' })
    this.sectionHeading(panel, '📈 公域粉丝增长', '近 12 个月各平台粉丝数 · 来自本地手动记录')
    if (!metrics.some((item) => item.history.length > 1)) {
      this.empty(panel, '记录至少两个月的平台粉丝数后，这里会出现增长趋势。')
      return
    }
    const chart = panel.createDiv({ cls: 'ai-linzi-dashboard-growth-chart' })
    for (const item of metrics) {
      if (item.history.length === 0) continue
      const row = chart.createDiv({ cls: 'ai-linzi-dashboard-growth-row' })
      const label = row.createDiv({ cls: 'ai-linzi-dashboard-growth-label' })
      this.platformIcon(label, item.id)
      label.createSpan({ text: `${item.label} ${formatNumber(item.followers)}` })
      const bars = row.createDiv({ cls: 'ai-linzi-dashboard-growth-bars' })
      const max = Math.max(...item.history, 1)
      for (const value of item.history) {
        const bar = bars.createDiv({ cls: `ai-linzi-dashboard-growth-bar is-${item.id}` })
        bar.style.height = `${Math.max(4, (value / max) * 100)}%`
        bar.title = formatNumber(value)
      }
    }
  }

  private renderTopContent(root: HTMLElement, records: ContentRecord[]) {
    const rows = records
      .flatMap((record) => PLATFORM_IDS.map((id) => ({ record, id, state: record.platforms[id], score: record.platforms[id].views + record.platforms[id].engagement * 10 + record.platforms[id].followersGained * 20 })))
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
    const panel = root.createDiv({ cls: 'ai-linzi-dashboard-panel' })
    this.sectionHeading(panel, '🏆 本月内容 Top', '跨平台按阅读/播放、互动和涨粉综合排序')
    if (rows.length === 0) {
      this.empty(panel, '在内容笔记 frontmatter 记录平台阅读/播放、互动或涨粉后，这里会自动排行。')
      return
    }
    const list = panel.createDiv({ cls: 'ai-linzi-dashboard-top-list' })
    rows.forEach((row, index) => {
      const item = list.createDiv({ cls: 'ai-linzi-dashboard-top-row' })
      item.createSpan({ text: String(index + 1), cls: 'ai-linzi-dashboard-top-rank' })
      this.platformIcon(item, row.id)
      const title = item.createEl('button', { text: row.record.title, cls: 'ai-linzi-dashboard-top-title' })
      title.onclick = () => void this.openRecord(row.record)
      item.createSpan({ text: `${row.id === 'wechat' || row.id === 'xiaohongshu' ? '阅读' : '播放'} ${formatNumber(row.state.views)} · 互动 ${formatNumber(row.state.engagement)} · 涨粉 ${formatNumber(row.state.followersGained)}`, cls: 'ai-linzi-dashboard-top-metrics' })
    })
  }

  private renderOpcData(root: HTMLElement, data: OpcContentMetrics, localMetrics: PlatformMetrics[]) {
    const banner = syncBanner(data)
    const hint = root.createDiv({ cls: `ai-linzi-dashboard-hint is-opc${banner.stale ? ' is-stale' : ''}` })
    hint.createSpan({ text: banner.text })
    const go = hint.createEl('button', { text: '去 OPC 工作台 ↗', cls: 'ai-linzi-dashboard-hint-link' })
    go.onclick = () => window.open(opcLink(this.plugin.settings.serverUrl, data.links.accounts))
    if (this.opcError) hint.createDiv({ text: '刚才重新读取没成功，先显示上一次读到的数据。', cls: 'ai-linzi-dashboard-hint-note' })

    const panel = root.createDiv({ cls: 'ai-linzi-dashboard-panel' })
    this.sectionHeading(panel, '📊 平台账号', `${data.accounts.length} 个账号 · 同一平台多个账号分开显示 · 来自 OPC 工作台`)
    const grid = panel.createDiv({ cls: 'ai-linzi-dashboard-account-grid is-opc' })
    for (const account of data.accounts) this.renderOpcAccount(grid, account, data)
    const missing = localPlatformsWithoutOpc(data, PLATFORM_IDS)
    if (missing.length) {
      panel.createDiv({ text: '以下平台在 OPC 工作台里还没有数据，继续用本地记录：', cls: 'ai-linzi-dashboard-subnote' })
      const local = panel.createDiv({ cls: 'ai-linzi-dashboard-account-grid' })
      for (const item of localMetrics) if (missing.includes(item.id)) this.renderAccount(local, item)
    }
    this.renderOpcTop(root, data)
  }

  private opcIcon(parent: HTMLElement, platform: string, planned = false) {
    const icon = OPC_PLATFORM_ICON[platform] ?? { text: '·', cls: 'other' }
    parent.createSpan({ text: icon.text, cls: `ai-linzi-dashboard-platform-icon is-${icon.cls}${planned ? ' is-planned' : ''}` })
  }

  private renderOpcAccount(parent: HTMLElement, account: OpcContentAccount, data: OpcContentMetrics) {
    const card = parent.createDiv({ cls: 'ai-linzi-dashboard-account is-opc' })
    const header = card.createDiv({ cls: 'ai-linzi-dashboard-account-head' })
    this.opcIcon(header, account.platform)
    header.createSpan({ text: account.platformLabel, cls: 'ai-linzi-dashboard-account-name' })
    header.createSpan({ text: account.name || '未命名账号', cls: 'ai-linzi-dashboard-account-handle' })
    const stale = Boolean(account.lastDay && daysBetween(data.today, account.lastDay) > OPC_STALE_DAYS)
    const syncText = !account.lastDay
      ? '还没同步过'
      : account.firstDay === account.lastDay
        ? `${shortDate(account.lastDay)} 首次记录`
        : `OPC 同步 · ${shortDate(account.lastDay)}`
    header.createSpan({ text: syncText, cls: `ai-linzi-dashboard-account-sync${stale ? ' is-stale' : ''}` })
    const stats = card.createDiv({ cls: 'ai-linzi-dashboard-account-stats' })
    const growth = account.monthGrowth
    for (const [value, label, tone] of [
      [account.followers == null ? '—' : formatNumber(account.followers), '粉丝', ''],
      [growth == null ? '—' : `${growth >= 0 ? '+' : '-'}${formatNumber(Math.abs(growth))}`, '本月净增', growth == null ? '' : growth >= 0 ? 'jade' : 'down'],
      [account.avgViews30 == null ? '—' : formatNumber(account.avgViews30), `平均${viewsLabel(account.platform)}（近30天）`, ''],
      [String(account.monthPublished), '本月发布', ''],
    ]) {
      const stat = stats.createDiv()
      stat.createDiv({ text: value, cls: `ai-linzi-dashboard-account-number${tone ? ` is-${tone}` : ''}` })
      stat.createDiv({ text: label, cls: 'ai-linzi-dashboard-account-label' })
    }
    const points = account.weeks.filter((v): v is number => v != null)
    if (points.length > 1) {
      const trend = card.createDiv({ cls: 'ai-linzi-dashboard-mini-trend', attr: { title: '近 12 周粉丝（每周一个点）' } })
      const min = Math.min(...points)
      const range = Math.max(...points) - min || 1
      for (const [index, value] of points.entries()) {
        const bar = trend.createDiv({ cls: `ai-linzi-dashboard-mini-bar${index === points.length - 1 ? ' is-latest' : ''}` })
        bar.style.height = `${15 + ((value - min) / range) * 85}%`
        bar.title = value.toLocaleString('zh-CN')
      }
    } else {
      card.createDiv({ text: '记录满一周后出现粉丝曲线', cls: 'ai-linzi-dashboard-mini-empty' })
    }
    const actions = card.createDiv({ cls: 'ai-linzi-dashboard-account-actions' })
    const open = actions.createEl('button', { text: '在 OPC 查看 ↗' })
    open.onclick = () => window.open(opcLink(this.plugin.settings.serverUrl, data.links.accounts))
  }

  private renderOpcTop(root: HTMLElement, data: OpcContentMetrics) {
    const panel = root.createDiv({ cls: 'ai-linzi-dashboard-panel' })
    this.sectionHeading(panel, '🏆 本月内容 Top', '跨平台按阅读/播放排序 · 来自 OPC 同步的作品 · 点标题去 OPC 看详情')
    if (data.top.length === 0) {
      this.empty(panel, '这个月 OPC 里还没有同步到带阅读/播放数的作品。用浏览器扩展打开平台后台同步后，这里会自动排行。')
      return
    }
    const list = panel.createDiv({ cls: 'ai-linzi-dashboard-top-list' })
    data.top.forEach((row, index) => {
      const item = list.createDiv({ cls: 'ai-linzi-dashboard-top-row' })
      item.createSpan({ text: String(index + 1), cls: 'ai-linzi-dashboard-top-rank' })
      this.opcIcon(item, row.platform)
      const title = item.createEl('button', { text: row.title, cls: 'ai-linzi-dashboard-top-title', attr: { title: `${row.platformLabel} · ${row.accountName} · ${row.publishedOn}` } })
      title.onclick = () => window.open(opcLink(this.plugin.settings.serverUrl, data.links.overview))
      const extra = engagementText(row)
      item.createSpan({ text: `${viewsLabel(row.platform)} ${formatNumber(row.views)}${extra ? ` · ${extra}` : ''} · ${shortDate(row.publishedOn)}`, cls: 'ai-linzi-dashboard-top-metrics' })
    })
  }

  private sectionHeading(parent: HTMLElement, title: string, caption: string) {
    const heading = parent.createDiv({ cls: 'ai-linzi-dashboard-section-heading' })
    heading.createEl('h3', { text: title })
    heading.createSpan({ text: caption })
  }

  private platformIcon(parent: HTMLElement, id: PlatformId) {
    parent.createSpan({ text: PLATFORM_ICONS[id], cls: `ai-linzi-dashboard-platform-icon is-${id}` })
  }

  private empty(parent: HTMLElement, message: string) {
    parent.createDiv({ text: message, cls: 'ai-linzi-dashboard-empty' })
  }

  private async editAccount(metrics: PlatformMetrics) {
    const result = await new AccountMetricsModal(this.app, metrics).result
    if (!result) return
    await this.saveAccountMetrics(result)
    new Notice(`✅ ${metrics.label}数据已保存到本地 Vault`)
  }

  private async importAccountScreenshot(metrics: PlatformMetrics) {
    chooseComputerAiImageReferences(1, async (references) => {
      const image = references[0]
      if (!image) return
      const notice = new Notice(`正在识别${metrics.label}后台数据…`, 0)
      try {
        const prompt = [
          `请识别这张${metrics.label}账号后台截图中的账号数据。`,
          '只返回一个 JSON 对象，不要解释、不要 Markdown。',
          '字段必须是：{"handle":"账号名称","followers":当前粉丝,"monthGrowth":本月净增,"averageViews":平均阅读或播放,"history":[近12个月粉丝数]}。',
          '只填写截图中能确认的数字；无法确认的数字填 0，数组可以为空。',
        ].join('\n')
        const sessionId = `obsidian:content-dashboard:${Date.now()}`
        const data = await this.plugin.api('/api/plugin/v1/chat', {
          method: 'POST',
          body: {
            messages: [{ id: `content-metrics-${Date.now()}`, role: 'user', parts: [{ type: 'text', text: prompt }] }],
            sessionId,
            stream: false,
            imageAttachments: [{
              filename: image.name,
              dataUrl: image.dataUrl,
              mediaType: imageMediaTypeFromDataUrl(image.dataUrl),
            }],
            noteEdit: false,
            noteImageIntent: false,
          },
        })
        const raw = typeof data.text === 'string' ? data.text : ''
        await this.plugin.api(`/api/plugin/v1/chat/history?sessionId=${encodeURIComponent(sessionId)}`, { method: 'DELETE' }).catch(() => undefined)
        const recognized = recognizedAccountMetrics(raw, metrics)
        notice.hide()
        const result = await new AccountMetricsModal(this.app, recognized, 'screenshot').result
        if (!result) return
        await this.saveAccountMetrics(result)
        new Notice(`✅ ${metrics.label}识别数据已确认并保存到本地 Vault`)
      } catch (error) {
        notice.hide()
        new Notice(error instanceof Error ? error.message : '截图识别失败，请稍后重试')
      }
    })
  }

  private async openRecord(record: ContentRecord): Promise<TFile | null> {
    const file = this.app.vault.getAbstractFileByPath(record.filePath)
    if (!(file instanceof TFile)) {
      new Notice('这篇内容的笔记已经不存在')
      return null
    }
    this.plugin.lastActiveFile = file
    await this.app.workspace.getLeaf('tab').openFile(file)
    return file
  }
}

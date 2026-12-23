/**
 * 一人公司驾驶舱(v0.6.35,2026-07-30 Alina 拍板)
 *
 * 通用模版看板:AI霖子今日判断(气泡) + 经营循环带 + 获客/销售/交付三泳道 + 任务/日历/第二大脑。
 * 数据双来源,卡片角标标注:
 * - 🏠 本地:vault 扫描(文件事件防抖自动刷新,永不上传)——第二大脑/日历/内容管线/本周发布
 * - ☁️ 云端:/api/plugin/v1/dashboard(打开时+手动刷新,30 分钟缓存;纯读不扣积分)——CRM/任务/积分
 * 「今天的判断」由服务端 Flash 生成(免费),按 serverDate 当日缓存在设置里,跨天才重新请求。
 * 设计稿真相源:Obsidian大脑 04_Output/方案文档/2026.07.30_一人公司驾驶舱_设计稿.html(v0.3)。
 */
import { ItemView, Modal, Notice, TFile, WorkspaceLeaf, normalizePath } from 'obsidian'
import type AiLinziPlugin from './main'
import { AI_LINZI_COCKPIT_ICON_ID } from './brand-assets'
import { boardLane, deriveContentRecord, isDashboardContentPath, type ContentRecord } from './content-state'

export const VIEW_TYPE_COCKPIT = 'ai-linzi-cockpit'

const CLOUD_TTL_MS = 30 * 60_000

// ── 云端返回类型(与 /api/plugin/v1/dashboard 对齐) ──
interface CloudTask {
  id: number
  title: string
  status: 'pending' | 'done' | 'gave_up'
  period: 'week' | 'month' | 'quarter'
  source: string
}
interface CloudCustomerTodo {
  content: string
  customerName: string
  dueDate: string | null
  overdue: boolean
}
interface CloudCrm {
  thisMonth: { new: number; consults: number; deals: number; amount: number }
  lastMonth: { new: number; consults: number; deals: number; amount: number }
  stageCounts: Record<string, number>
  channelCounts: Record<string, number>
  stageLabels: { key: string; label: string }[]
  ytdAmount: number
  lifetimeAmount: number
  lifetimeWonCustomers?: number
  /** 2026-12-17 续费单独统计（成交额已含续费；老后端没有这个字段） */
  renewals?: { thisMonth: { deals: number; amount: number }; thisYear: { deals: number; amount: number } } | null
  todos: { open: number; overdue: number; items: CloudCustomerTodo[] }
  silent: { count: number; thresholdDays: number; items: { name: string; stage: string; days: number }[] }
  upcomingConsults7d: number
}
interface CloudDashboard {
  ok: boolean
  serverDate: string
  tier: string
  line?: string
  balance: number
  crm: CloudCrm | null
  crmReason: string | null
  /** 2026-12-22 负责人设置了看不到经营金额的团队成员；此时服务端金额一律给 0（老后端没有这个字段） */
  amountsHidden?: boolean
  tasks: CloudTask[]
  overdueTasks?: CloudTask[]
  judgment: { text: string; date: string } | null
}

// ── 本地扫描 ──
interface LocalStats {
  totalNotes: number
  weekNew: number
  folders: { key: string; icon: string; name: string; path: string; count: number }[]
  inboxOldest: { file: TFile; days: number }[]
  inboxCount: number
  /** 日期(YYYY-MM-DD) → 当天有记录/发布 */
  noteDays: Set<string>
  publishDays: Set<string>
  weekPublished: number
  /** 本月有新建笔记的天数 / 本月有正式发布的天数(Alina 2026-07-30:统计本月总数,不做连续) */
  monthNoteDays: number
  monthPublishDays: number
  pipeline: { topic: number; draft: number; ready: number; monthPublished: number }
}

/** 第二大脑统计认定的内容文件类型：笔记 + 白板/数据库 + 常见文档格式。 */
const COCKPIT_COUNTED_EXTENSIONS = new Set([
  'md', 'canvas', 'base', 'txt', 'html',
  'pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'csv',
])

function localDate(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function startOfWeekMs(now: Date): number {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const weekday = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - weekday)
  return d.getTime()
}

function inFolder(path: string, folder: string): boolean {
  if (!folder) return false
  const prefix = normalizePath(folder)
  return path === prefix || path.startsWith(prefix + '/')
}

export function scanLocalStats(plugin: AiLinziPlugin): LocalStats {
  const now = new Date()
  const weekStart = startOfWeekMs(now)
  const monthPrefix = localDate(now.getTime()).slice(0, 7)
  // 第二大脑统计的是「内容资产」，不只 Markdown：客户把 PDF/Word/PPT 等资料放进
  // Raw/Inbox 时也必须被数进去（2026-08-17 No.283 反馈：Raw 全是 PDF 却显示 0）。
  // 图片/音视频等附件不算，避免配图把数字灌水。
  const files = plugin.app.vault
    .getFiles()
    .filter((file) => COCKPIT_COUNTED_EXTENSIONS.has(file.extension.toLocaleLowerCase()))
  const { cockpitInboxFolder, cockpitSourcesFolder, cockpitKnowledgeFolder, cockpitOutputFolder, outputFolder } =
    plugin.settings

  const folders = [
    { key: 'inbox', icon: '📥', name: '收件箱 Inbox', path: normalizePath(cockpitInboxFolder || ''), count: 0 },
    { key: 'sources', icon: '🎙', name: '原始素材 Raw', path: normalizePath(cockpitSourcesFolder || ''), count: 0 },
    { key: 'knowledge', icon: '📚', name: '知识库 Wiki', path: normalizePath(cockpitKnowledgeFolder || ''), count: 0 },
    { key: 'output', icon: '🚀', name: '对外输出 Output', path: normalizePath(cockpitOutputFolder || ''), count: 0 },
  ]

  const noteDays = new Set<string>()
  const publishDays = new Set<string>()
  const inboxFiles: { file: TFile; days: number }[] = []
  let weekNew = 0
  let weekPublished = 0
  const outputRoot = normalizePath(outputFolder || 'AI霖子输出')
  const records: ContentRecord[] = []

  for (const file of files) {
    noteDays.add(localDate(file.stat.ctime))
    if (file.stat.ctime >= weekStart) weekNew++
    for (const folder of folders) {
      if (folder.path && inFolder(file.path, folder.path)) folder.count++
    }
    if (folders[0].path && inFolder(file.path, folders[0].path)) {
      inboxFiles.push({ file, days: Math.floor((Date.now() - file.stat.ctime) / 86400_000) })
    }
    // 内容流水线记录只认 Markdown：PDF/Word 等资料没有 frontmatter，不进选题/草稿看板。
    if (file.extension === 'md' && isDashboardContentPath(file.path, outputRoot)) {
      const cache = plugin.app.metadataCache.getFileCache(file)
      const record = deriveContentRecord({
        path: file.path,
        basename: file.basename,
        frontmatter: cache?.frontmatter ?? null,
        createdAt: file.stat.ctime,
        modifiedAt: file.stat.mtime,
        hasLocalImages: false,
      })
      if (record) records.push(record)
    }
  }

  const pipeline = { topic: 0, draft: 0, ready: 0, monthPublished: 0 }
  for (const record of records) {
    const lane = boardLane(record)
    if (lane === 'topic') pipeline.topic++
    else if (lane === 'write' || lane === 'format') pipeline.draft++
    else if (lane === 'draftbox') pipeline.ready++
    if (record.wechatPublishedDate) {
      publishDays.add(record.wechatPublishedDate)
      if (record.wechatPublishedDate.startsWith(monthPrefix)) pipeline.monthPublished++
      const published = new Date(record.wechatPublishedDate + 'T00:00:00').getTime()
      if (!Number.isNaN(published) && published >= weekStart) weekPublished++
    }
  }

  const daysInMonth = (days: Set<string>): number => {
    let count = 0
    for (const day of days) if (day.startsWith(monthPrefix)) count++
    return count
  }
  const monthNoteDays = daysInMonth(noteDays)
  const monthPublishDays = daysInMonth(publishDays)

  inboxFiles.sort((a, b) => b.days - a.days)
  return {
    totalNotes: files.length,
    weekNew,
    folders,
    inboxOldest: inboxFiles.slice(0, 3),
    inboxCount: inboxFiles.length,
    noteDays,
    publishDays,
    weekPublished,
    monthNoteDays,
    monthPublishDays,
    pipeline,
  }
}

function fmtAmount(cny: number): string {
  if (cny >= 10000) return `¥${(cny / 10000).toFixed(cny >= 1_000_000 ? 0 : 1)}万`
  return `¥${cny.toLocaleString('zh-CN')}`
}

/** 经营汇总金额：看不到金额的团队成员显示 🔒，不能把服务端给的 0 写成「¥0」。单笔成交不走这里，照常显示 */
function cockpitAmount(cny: number, hidden: boolean | undefined): string {
  return hidden ? '🔒' : fmtAmount(cny)
}

const TASK_SOURCE_LABEL: Record<string, string> = {
  private_coach: '私教',
  self_plan: '自建',
  manual: '自建',
  manager: '团队',
}

/** 漏斗阶段在驾驶舱里的显示名覆盖(只改展示,不动服务端 CRM 阶段名) */
const FUNNEL_LABEL_OVERRIDE: Record<string, string> = { new: '新增线索' }

/** 渠道饼图配色(水木光系循环) */
const PIE_COLORS = ['#2E5A8F', '#3DB389', '#D4A50C', '#5C7BB0', '#C75C4A', '#8A7E74']

/** 合伙人学习进度五步(顺序即旅程顺序;clients10 由 CRM 自动判定) */
const PARTNER_STEPS: { key: string; label: string }[] = [
  { key: 'coach', label: '潜力优势教练班' },
  { key: 'clients10', label: '积累 10 个付费客户' },
  { key: 'positioning', label: '商业定位私教课' },
  { key: 'camp', label: '个人品牌实操营' },
  { key: 'highticket', label: '高客单产品行动营' },
]

interface DayDetail {
  ok: boolean
  date: string
  tasksDone: string[]
  memories: { content: string; source: string }[]
  crm: {
    newCustomers: { name: string; stage: string }[]
    deals: { customerName: string; amount: number }[]
    consults: { customerName: string }[]
  } | null
}

/** 日历某天弹框:本地当天笔记(即时) + 云端当天动态(懒加载) */
class DayDetailModal extends Modal {
  constructor(
    private plugin: AiLinziPlugin,
    private date: string,
    private cache: Map<string, DayDetail>,
  ) {
    super(plugin.app)
  }

  onOpen() {
    this.titleEl.setText(`${this.date} 这一天`)
    this.modalEl.addClass('ai-linzi-cockpit-day-modal')
    const root = this.contentEl
    root.empty()

    // ── 🏠 当天的笔记(创建于当天;口径与第二大脑一致,含 PDF/Word 等内容文件) ──
    const localSection = root.createDiv()
    localSection.createEl('h4', { text: '🏠 当天的笔记' })
    const files = this.plugin.app.vault
      .getFiles()
      .filter((f) => COCKPIT_COUNTED_EXTENSIONS.has(f.extension.toLocaleLowerCase()))
      .filter((f) => localDate(f.stat.ctime) === this.date)
      .sort((a, b) => a.stat.ctime - b.stat.ctime)
    if (files.length === 0) {
      localSection.createDiv({ text: '这一天没有新建笔记。', cls: 'ai-linzi-cockpit-empty' })
    } else {
      for (const file of files.slice(0, 12)) {
        const row = localSection.createDiv({ cls: 'ai-linzi-cockpit-day-row' })
        const link = row.createSpan({ text: `📄 ${file.basename}`, cls: 'ai-linzi-cockpit-day-link' })
        link.onclick = () => {
          this.close()
          void this.plugin.app.workspace.getLeaf('tab').openFile(file)
        }
      }
      if (files.length > 12) {
        localSection.createDiv({ text: `…还有 ${files.length - 12} 篇`, cls: 'ai-linzi-cockpit-empty' })
      }
    }

    // ── ☁️ 云端动态(任务/CRM/记忆) ──
    const cloudSection = root.createDiv()
    cloudSection.createEl('h4', { text: '☁️ AI霖子记得的' })
    const holder = cloudSection.createDiv()
    const cached = this.cache.get(this.date)
    if (cached) {
      this.renderCloud(holder, cached)
    } else if (!this.plugin.getApiToken()) {
      holder.createDiv({ text: '连接 AI霖子 后，可以看到这一天的任务、客户动态和记忆。', cls: 'ai-linzi-cockpit-empty' })
    } else {
      holder.createDiv({ text: '加载中…', cls: 'ai-linzi-cockpit-empty' })
      void this.plugin
        .api(`/api/plugin/v1/dashboard/day?date=${this.date}`)
        .then((data) => {
          const detail = data as unknown as DayDetail
          this.cache.set(this.date, detail)
          holder.empty()
          this.renderCloud(holder, detail)
        })
        .catch((e: unknown) => {
          holder.empty()
          holder.createDiv({
            text: e instanceof Error ? e.message : '当日数据加载失败',
            cls: 'ai-linzi-cockpit-empty',
          })
        })
    }
  }

  private renderCloud(holder: HTMLElement, detail: DayDetail) {
    let rendered = false
    if (detail.tasksDone.length > 0) {
      rendered = true
      for (const title of detail.tasksDone) {
        holder.createDiv({ text: `✅ 完成任务：${title}`, cls: 'ai-linzi-cockpit-day-row' })
      }
    }
    if (detail.crm) {
      for (const c of detail.crm.newCustomers) {
        rendered = true
        holder.createDiv({ text: `🆕 新客户：${c.name}`, cls: 'ai-linzi-cockpit-day-row' })
      }
      for (const d of detail.crm.deals) {
        rendered = true
        holder.createDiv({
          text: `💰 成交：${d.customerName || '客户'} ¥${d.amount.toLocaleString('zh-CN')}`,
          cls: 'ai-linzi-cockpit-day-row is-deal',
        })
      }
      for (const c of detail.crm.consults) {
        rendered = true
        holder.createDiv({ text: `🎙 咨询：${c.customerName || '客户'}`, cls: 'ai-linzi-cockpit-day-row' })
      }
    }
    for (const m of detail.memories) {
      rendered = true
      holder.createDiv({ text: `🧠 ${m.content}`, cls: 'ai-linzi-cockpit-day-row is-memory' })
    }
    if (!rendered) {
      holder.createDiv({ text: '这一天云端没有记录。', cls: 'ai-linzi-cockpit-empty' })
    }
  }

  onClose() {
    this.contentEl.empty()
  }
}

export class CockpitView extends ItemView {
  private cloud: CloudDashboard | null = null
  private cloudFetchedAt = 0
  private cloudError = ''
  private loading = false
  private taskTab: 'week' | 'month' | 'quarter' | 'customer' | 'overdue' = 'week'
  private month = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  private refreshTimer: number | null = null
  private dayCache = new Map<string, DayDetail>()

  constructor(leaf: WorkspaceLeaf, private plugin: AiLinziPlugin) {
    super(leaf)
  }

  getViewType() {
    return VIEW_TYPE_COCKPIT
  }

  getDisplayText() {
    return '一人公司驾驶舱'
  }

  getIcon() {
    return AI_LINZI_COCKPIT_ICON_ID
  }

  async onOpen() {
    const schedule = () => this.scheduleLocalRefresh()
    this.registerEvent(this.app.vault.on('create', schedule))
    this.registerEvent(this.app.vault.on('modify', schedule))
    this.registerEvent(this.app.vault.on('delete', schedule))
    this.render()
    void this.refreshCloud(false)
  }

  async onClose() {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer)
  }

  private scheduleLocalRefresh() {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer)
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null
      this.render()
    }, 400)
  }

  /** 云端拉取:默认走 30 分钟缓存;force=手动刷新。判断句只在跨天(或强制)时带 judgment=1 */
  private async refreshCloud(force: boolean) {
    if (this.loading) return
    if (!force && this.cloud && Date.now() - this.cloudFetchedAt < CLOUD_TTL_MS) return
    if (!this.plugin.getApiToken()) {
      this.cloudError = 'not-connected'
      this.render()
      return
    }
    this.loading = true
    this.render()
    try {
      const today = localDate(Date.now())
      const needJudgment = force || this.plugin.settings.cockpitJudgmentDate !== today
      const data = (await this.plugin.api(
        `/api/plugin/v1/dashboard${needJudgment ? '?judgment=1' : ''}`,
      )) as unknown as CloudDashboard
      this.cloud = data
      this.cloudFetchedAt = Date.now()
      this.cloudError = ''
      if (data.judgment?.text) {
        this.plugin.settings.cockpitJudgmentDate = data.judgment.date
        this.plugin.settings.cockpitJudgmentText = data.judgment.text
        await this.plugin.saveSettings()
      }
    } catch (e) {
      this.cloudError = e instanceof Error ? e.message : '云端数据加载失败'
    } finally {
      this.loading = false
      this.render()
    }
  }

  private render() {
    const local = scanLocalStats(this.plugin)
    const root = this.contentEl
    root.empty()
    root.addClass('ai-linzi-cockpit-root')

    this.renderHeader(root)
    this.renderJudgment(root)
    this.renderLoop(root, local)
    this.renderLanes(root, local)

    const grid = root.createDiv({ cls: 'ai-linzi-cockpit-grid' })
    this.renderTasks(grid)
    this.renderCalendar(grid, local)
    this.renderBrain(grid, local)

    this.renderPartnerJourney(root)

    const foot = root.createDiv({ cls: 'ai-linzi-cockpit-foot' })
    foot.createSpan({ text: '🏠 本地 vault 实时统计(不上传) · ☁️ AI霖子云端(CRM/任务/积分)' })
  }

  private renderHeader(root: HTMLElement) {
    const header = root.createDiv({ cls: 'ai-linzi-cockpit-header' })
    header.createDiv({ cls: 'ai-linzi-cockpit-logo' })
    const heading = header.createDiv({ cls: 'ai-linzi-cockpit-heading' })
    heading.createDiv({ text: '一人公司驾驶舱', cls: 'ai-linzi-cockpit-title' })
    heading.createDiv({
      text: 'AI霖子帮你盯住每一条线索，也记住你写下的每一步。',
      cls: 'ai-linzi-cockpit-tagline',
    })
    const actions = header.createDiv({ cls: 'ai-linzi-cockpit-header-actions' })
    if (this.cloud) {
      const credits = actions.createSpan({
        text: `积分 ${this.cloud.balance.toLocaleString('zh-CN')}`,
        cls: 'ai-linzi-cockpit-pill is-clickable',
      })
      credits.setAttribute('title', '点击打开网页版积分充值')
      credits.onclick = () => window.open(`${this.plugin.settings.serverUrl.replace(/\/+$/, '')}/credits`)
    }
    const web = actions.createEl('button', { text: '打开网页版' })
    web.onclick = () => window.open(this.plugin.settings.serverUrl.replace(/\/+$/, ''))
    const refresh = actions.createEl('button', { text: this.loading ? '刷新中…' : '⟳ 刷新' })
    refresh.disabled = this.loading
    refresh.onclick = () => void this.refreshCloud(true)
  }

  private renderJudgment(root: HTMLElement) {
    const say = root.createDiv({ cls: 'ai-linzi-cockpit-say' })
    say.createDiv({ cls: 'ai-linzi-cockpit-avatar is-small' })
    const bubble = say.createDiv({ cls: 'ai-linzi-cockpit-bubble' })
    bubble.createDiv({ text: 'AI霖子 · 今天的判断', cls: 'ai-linzi-cockpit-kicker' })
    const today = localDate(Date.now())
    const cached =
      this.plugin.settings.cockpitJudgmentDate === today ? this.plugin.settings.cockpitJudgmentText : ''
    const text = this.cloud?.judgment?.text || cached
    if (text) {
      bubble.createDiv({ text, cls: 'ai-linzi-cockpit-judge' })
    } else if (this.loading) {
      bubble.createDiv({ text: '正在为你盘点今天的生意…', cls: 'ai-linzi-cockpit-judge is-muted' })
    } else if (this.cloudError === 'not-connected') {
      bubble.createDiv({
        text: '连接 AI霖子 后，我每天在这里给你一句经营判断。先去插件设置里粘贴连接码吧。',
        cls: 'ai-linzi-cockpit-judge is-muted',
      })
    } else if (this.cloud && !this.cloud.crm) {
      bubble.createDiv({
        text: '开始记录你的客户后，我每天在这里告诉你最该做的一件事。',
        cls: 'ai-linzi-cockpit-judge is-muted',
      })
    } else {
      bubble.createDiv({ text: this.cloudError || '点右上角刷新，看看今天的判断。', cls: 'ai-linzi-cockpit-judge is-muted' })
    }
    const act = bubble.createDiv({ cls: 'ai-linzi-cockpit-bubble-act' })
    const chat = act.createEl('button', { text: '和 AI霖子 聊聊', cls: 'mod-cta' })
    chat.onclick = () => void this.plugin.activateChatView()
  }

  private cloudUnavailable(card: HTMLElement, hint: string) {
    if (this.cloudError === 'not-connected') {
      card.createDiv({ text: '未连接 AI霖子。在插件设置里粘贴连接码后，这里会自动亮起来。', cls: 'ai-linzi-cockpit-empty' })
      return true
    }
    if (this.loading && !this.cloud) {
      card.createDiv({ text: '加载中…', cls: 'ai-linzi-cockpit-empty' })
      return true
    }
    if (this.cloudError) {
      card.createDiv({ text: this.cloudError, cls: 'ai-linzi-cockpit-empty' })
      return true
    }
    if (!this.cloud) {
      card.createDiv({ text: '加载中…', cls: 'ai-linzi-cockpit-empty' })
      return true
    }
    if (!this.cloud.crm) {
      card.createDiv({ text: hint, cls: 'ai-linzi-cockpit-empty' })
      return true
    }
    return false
  }

  private renderLoop(root: HTMLElement, local: LocalStats) {
    const card = root.createDiv({ cls: 'ai-linzi-cockpit-card ai-linzi-cockpit-loop' })
    const head = card.createDiv({ cls: 'ai-linzi-cockpit-card-head' })
    head.createSpan({ text: '经营循环', cls: 'ai-linzi-cockpit-card-title' })
    head.createSpan({ text: '从内容到复购，你的生意是一条河', cls: 'ai-linzi-cockpit-card-cap' })
    const crm = this.cloud?.crm
    const hidden = this.cloud?.amountsHidden
    const flow = card.createDiv({ cls: 'ai-linzi-cockpit-flow' })
    const node = (
      value: string,
      label: string,
      tone: 'sea' | 'jade' | 'gold',
      sub?: string,
    ) => {
      const el = flow.createDiv({ cls: `ai-linzi-cockpit-node is-${tone}` })
      el.createDiv({ text: value, cls: 'ai-linzi-cockpit-node-num' })
      el.createDiv({ text: label, cls: 'ai-linzi-cockpit-node-label' })
      if (sub) el.createDiv({ text: sub, cls: 'ai-linzi-cockpit-node-sub' })
    }
    node(String(local.weekPublished), '本周发布 🏠', 'sea')
    if (crm) {
      const delta = crm.thisMonth.new - crm.lastMonth.new
      node(String(crm.thisMonth.new), '本月新增线索', 'sea', delta === 0 ? '与上月持平' : `${delta > 0 ? '▲' : '▼'} ${Math.abs(delta)} vs 上月`)
      node(String(crm.thisMonth.consults), '本月咨询', 'jade')
      node(`${crm.thisMonth.deals} 单`, '本月成交', 'jade', cockpitAmount(crm.thisMonth.amount, hidden))
      node(String(crm.stageCounts['delivering'] ?? 0), '交付中', 'gold')
      const rev = flow.createDiv({ cls: 'ai-linzi-cockpit-rev' })
      if (hidden) rev.setAttribute('title', '负责人设置了团队成员看不到经营金额')
      rev.createDiv({ text: '今年总营收 ☁️', cls: 'ai-linzi-cockpit-node-label' })
      rev.createDiv({ text: cockpitAmount(crm.ytdAmount, hidden), cls: 'ai-linzi-cockpit-rev-num' })
      rev.createDiv({ text: `本月 ${cockpitAmount(crm.thisMonth.amount, hidden)}`, cls: 'ai-linzi-cockpit-node-sub' })
      // 2026-12-17 续费单独统计：今年有续费才写一行「其中续费」
      const ry = crm.renewals?.thisYear
      if (ry && ry.deals > 0) {
        rev.createDiv({ text: `其中续费 ${cockpitAmount(ry.amount, hidden)}（${ry.deals} 笔）`, cls: 'ai-linzi-cockpit-node-sub' })
      }
    } else {
      node('—', '本月新增线索', 'sea')
      node('—', '本月成交', 'jade')
      node('—', '今年总营收', 'gold')
    }
  }

  private renderLanes(root: HTMLElement, local: LocalStats) {
    const lanes = root.createDiv({ cls: 'ai-linzi-cockpit-lanes' })
    const crm = this.cloud?.crm
    const hidden = this.cloud?.amountsHidden

    // ── 获客 · 水 ──
    const grow = lanes.createDiv({ cls: 'ai-linzi-cockpit-card ai-linzi-cockpit-lane is-sea' })
    this.laneHead(grow, '获客', '流量如水 · 内容即引流', crm ? String(crm.thisMonth.new) : '—', '本月新增线索')
    if (crm && crm.silent.count > 0) {
      this.focusLine(grow, `今天最该做：给 ${crm.silent.count} 条超过 ${crm.silent.thresholdDays} 天没动静的线索发一条轻量触达`)
    } else {
      this.focusLine(grow, '今天最该做：发一篇内容，让陌生人找到你')
    }
    const pipe = grow.createDiv({ cls: 'ai-linzi-cockpit-pipe is-clickable' })
    pipe.setAttribute('title', '点击打开内容发布看板')
    pipe.onclick = () => void this.plugin.activateContentDashboard()
    const pipeNode = (n: number, t: string, hot = false) => {
      const el = pipe.createDiv({ cls: `ai-linzi-cockpit-pipe-node${hot ? ' is-hot' : ''}` })
      el.createDiv({ text: String(n), cls: 'ai-linzi-cockpit-pipe-num' })
      el.createDiv({ text: t, cls: 'ai-linzi-cockpit-pipe-label' })
    }
    pipeNode(local.pipeline.topic, '选题')
    pipeNode(local.pipeline.draft, '草稿')
    pipeNode(local.pipeline.ready, '待发布')
    pipeNode(local.pipeline.monthPublished, '本月已发', true)
    if (crm) this.renderChannelPie(grow, crm.channelCounts)

    // ── 销售 · 木 ──
    const sell = lanes.createDiv({ cls: 'ai-linzi-cockpit-card ai-linzi-cockpit-lane is-jade' })
    this.laneHead(sell, '销售', '生长成交 · 咨询变订单', crm ? cockpitAmount(crm.thisMonth.amount, hidden) : '—', crm ? `本月成交 ${crm.thisMonth.deals} 单` : '本月成交')
    if (!this.cloudUnavailable(sell, 'CRM 客户管理是 Pro 功能。在网页版录入客户后，销售漏斗会在这里亮起来。')) {
      const c = crm as CloudCrm
      const firstTodo = c.todos.items.find((t) => t.overdue) ?? c.todos.items[0]
      if (firstTodo) {
        this.focusLine(sell, `今天最该做：${firstTodo.customerName ? `「${firstTodo.customerName}」` : ''}${firstTodo.content}${firstTodo.overdue ? '（已逾期）' : ''}`)
      } else if (c.upcomingConsults7d > 0) {
        this.focusLine(sell, `今天最该做：未来 7 天有 ${c.upcomingConsults7d} 场咨询，把准备做在前面`)
      } else {
        this.focusLine(sell, '今天最该做：从漏斗里挑一位「已咨询」的客户，往前推一步')
      }
      const funnelStages = ['new', 'booked', 'consulted', 'won'] as const
      const max = Math.max(...funnelStages.map((s) => c.stageCounts[s] ?? 0), 1)
      const labelOf = (key: string) =>
        FUNNEL_LABEL_OVERRIDE[key] ?? c.stageLabels.find((s) => s.key === key)?.label ?? key
      const funnel = sell.createDiv({ cls: 'ai-linzi-cockpit-funnel' })
      funnelStages.forEach((stage, index) => {
        const count = c.stageCounts[stage] ?? 0
        const row = funnel.createDiv({ cls: 'ai-linzi-cockpit-funnel-row' })
        row.createSpan({ text: labelOf(stage), cls: 'ai-linzi-cockpit-funnel-stage' })
        const wrap = row.createDiv({ cls: 'ai-linzi-cockpit-funnel-bar-wrap' })
        const bar = wrap.createDiv({ cls: `ai-linzi-cockpit-funnel-bar is-step-${index}` })
        bar.style.width = `${Math.max(6, Math.round((count / max) * 100))}%`
        row.createSpan({ text: String(count), cls: 'ai-linzi-cockpit-funnel-num' })
      })
      const pct = (num: number, den: number) => (den > 0 ? `${Math.round((num / den) * 100)}%` : '—')
      const conv = sell.createDiv({ cls: 'ai-linzi-cockpit-dlist' })
      const convRow = (label: string, value: string) => {
        const el = conv.createDiv({ cls: 'ai-linzi-cockpit-dlist-row' })
        el.createSpan({ text: label })
        el.createSpan({ text: value, cls: 'ai-linzi-cockpit-dlist-num' })
      }
      convRow('咨询→成交转化率(本月)', pct(c.thisMonth.deals, c.thisMonth.consults))
      convRow('线索→成交转化率(本月)', pct(c.thisMonth.deals, c.thisMonth.new))
      const avg = c.thisMonth.deals > 0 ? cockpitAmount(Math.round(c.thisMonth.amount / c.thisMonth.deals), hidden) : '—'
      this.footLine(sell, '当前漏斗(在库客户)', `本月客单均价 ${avg}`)
    }

    // ── 交付 · 光 ──
    const serve = lanes.createDiv({ cls: 'ai-linzi-cockpit-card ai-linzi-cockpit-lane is-gold' })
    this.laneHead(serve, '交付', '收获口碑 · 服务养复购', crm ? String(crm.stageCounts['delivering'] ?? 0) : '—', '交付中客户')
    if (!this.cloudUnavailable(serve, '成交后把客户阶段推到「交付中」，交付节奏会在这里亮起来。')) {
      const c = crm as CloudCrm
      if (c.todos.overdue > 0) {
        this.focusLine(serve, `今天最该做：${c.todos.overdue} 项待办已逾期，先还上这笔账`)
      } else if (c.todos.open > 0) {
        this.focusLine(serve, `今天最该做：${c.todos.open} 项客户待办在排队，挑一件做完`)
      } else {
        this.focusLine(serve, '今天最该做：给一位交付中的客户发一条主动进展汇报')
      }
      const list = serve.createDiv({ cls: 'ai-linzi-cockpit-dlist' })
      const row = (label: string, value: string, warn = false) => {
        const el = list.createDiv({ cls: 'ai-linzi-cockpit-dlist-row' })
        el.createSpan({ text: label })
        el.createSpan({ text: value, cls: `ai-linzi-cockpit-dlist-num${warn ? ' is-warn' : ''}` })
      }
      row('客户待办(未完成)', String(c.todos.open), c.todos.overdue > 0)
      row('其中已逾期', String(c.todos.overdue), c.todos.overdue > 0)
      row('未来 7 天已约咨询', String(c.upcomingConsults7d))
      row('本月咨询交付', `${c.thisMonth.consults} 次`)
      const referral = Object.entries(c.channelCounts).find(([k]) => k.includes('转介绍'))
      this.footLine(serve, referral ? `♻️ 交付养获客：转介绍 ${referral[1]} 人` : '♻️ 交付做好，下一单会自己来', `已完结 ${c.stageCounts['done'] ?? 0}`)
    }
  }

  /** 获客渠道占比饼图(CSS conic-gradient,本地渲染零依赖) */
  private renderChannelPie(card: HTMLElement, channelCounts: Record<string, number>) {
    const entries = Object.entries(channelCounts)
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
    if (entries.length === 0) return
    const top = entries.slice(0, 5)
    const restCount = entries.slice(5).reduce((sum, [, v]) => sum + v, 0)
    const slices = restCount > 0 ? [...top, ['其他', restCount] as [string, number]] : top
    const total = slices.reduce((sum, [, v]) => sum + v, 0)

    const wrap = card.createDiv({ cls: 'ai-linzi-cockpit-pie-wrap' })
    const pie = wrap.createDiv({ cls: 'ai-linzi-cockpit-pie' })
    let acc = 0
    const stops: string[] = []
    slices.forEach(([, count], index) => {
      const from = (acc / total) * 360
      acc += count
      const to = (acc / total) * 360
      stops.push(`${PIE_COLORS[index % PIE_COLORS.length]} ${from.toFixed(1)}deg ${to.toFixed(1)}deg`)
    })
    pie.style.background = `conic-gradient(${stops.join(', ')})`
    const legend = wrap.createDiv({ cls: 'ai-linzi-cockpit-pie-legend' })
    legend.createDiv({ text: '获客渠道占比', cls: 'ai-linzi-cockpit-pie-title' })
    slices.forEach(([name, count], index) => {
      const row = legend.createDiv({ cls: 'ai-linzi-cockpit-pie-item' })
      const chip = row.createSpan({ cls: 'ai-linzi-cockpit-pie-chip' })
      chip.style.background = PIE_COLORS[index % PIE_COLORS.length]
      row.createSpan({ text: name, cls: 'ai-linzi-cockpit-pie-name' })
      row.createSpan({ text: `${Math.round((count / total) * 100)}%`, cls: 'ai-linzi-cockpit-pie-pct' })
    })
  }

  /** 自由人生合伙人专属:学习旅程五步进度条(account_line=partner 才显示) */
  private renderPartnerJourney(root: HTMLElement) {
    if (this.cloud?.line !== 'partner') return
    const card = root.createDiv({ cls: 'ai-linzi-cockpit-card' })
    const head = card.createDiv({ cls: 'ai-linzi-cockpit-card-head' })
    head.createSpan({ text: '自由人生合伙人学习进度', cls: 'ai-linzi-cockpit-card-title' })
    head.createSpan({ text: '☁️ + 🏠', cls: 'ai-linzi-cockpit-src' })

    const wonCustomers = this.cloud?.crm?.lifetimeWonCustomers ?? 0
    const manualDone = new Set(this.plugin.settings.cockpitPartnerSteps)
    const doneOf = (key: string) => (key === 'clients10' ? wonCustomers >= 10 : manualDone.has(key))
    const currentIndex = PARTNER_STEPS.findIndex((s) => !doneOf(s.key))

    const steps = card.createDiv({ cls: 'ai-linzi-cockpit-steps' })
    PARTNER_STEPS.forEach((step, index) => {
      const done = doneOf(step.key)
      const isCurrent = index === currentIndex
      const el = steps.createDiv({
        cls: `ai-linzi-cockpit-step${done ? ' is-done' : ''}${isCurrent ? ' is-current' : ''}`,
      })
      const circle = el.createDiv({ cls: 'ai-linzi-cockpit-step-circle', text: done ? '✓' : String(index + 1) })
      el.createDiv({ text: step.label, cls: 'ai-linzi-cockpit-step-label' })
      if (step.key === 'clients10') {
        el.createDiv({
          text: `${Math.min(wonCustomers, 10)}/10${wonCustomers >= 10 ? ' 🎉' : ''}`,
          cls: 'ai-linzi-cockpit-step-sub',
        })
        circle.setAttribute('title', '按 CRM 累计成交客户数自动点亮')
      } else {
        circle.setAttribute('title', done ? '点击取消标记' : '完成后点击标记')
        circle.addClass('is-clickable')
        circle.onclick = () => {
          const next = new Set(this.plugin.settings.cockpitPartnerSteps)
          if (next.has(step.key)) next.delete(step.key)
          else next.add(step.key)
          this.plugin.settings.cockpitPartnerSteps = [...next]
          void this.plugin.saveSettings().then(() => {
            new Notice(next.has(step.key) ? `✅ 已标记完成「${step.label}」` : `已取消「${step.label}」标记`)
            this.render()
          })
        }
      }
    })
  }

  private laneHead(card: HTMLElement, name: string, en: string, big: string, cap: string) {
    const head = card.createDiv({ cls: 'ai-linzi-cockpit-lane-head' })
    const left = head.createDiv()
    left.createDiv({ text: name, cls: 'ai-linzi-cockpit-lane-name' })
    left.createDiv({ text: en, cls: 'ai-linzi-cockpit-lane-en' })
    const right = head.createDiv({ cls: 'ai-linzi-cockpit-lane-big' })
    right.createDiv({ text: big, cls: 'ai-linzi-cockpit-lane-big-num' })
    right.createDiv({ text: cap, cls: 'ai-linzi-cockpit-lane-big-cap' })
  }

  private focusLine(card: HTMLElement, text: string) {
    card.createDiv({ text, cls: 'ai-linzi-cockpit-focus' })
  }

  private footLine(card: HTMLElement, left: string, right: string) {
    const el = card.createDiv({ cls: 'ai-linzi-cockpit-footline' })
    el.createSpan({ text: left })
    el.createSpan({ text: right })
  }

  private renderTasks(grid: HTMLElement) {
    const card = grid.createDiv({ cls: 'ai-linzi-cockpit-card' })
    const head = card.createDiv({ cls: 'ai-linzi-cockpit-card-head' })
    head.createSpan({ text: '当前任务', cls: 'ai-linzi-cockpit-card-title' })
    head.createSpan({ text: '☁️', cls: 'ai-linzi-cockpit-src' })
    const tasks = this.cloud?.tasks ?? []
    if (this.cloudError === 'not-connected' || (!this.cloud && !this.loading)) {
      card.createDiv({ text: '连接 AI霖子 后，网页版任务会同步到这里。', cls: 'ai-linzi-cockpit-empty' })
      return
    }
    const overdue = this.cloud?.overdueTasks ?? []
    const customerTodos = this.cloud?.crm?.todos
    const tabs = card.createDiv({ cls: 'ai-linzi-cockpit-tabs' })
    const periods: { key: 'week' | 'month' | 'quarter' | 'customer' | 'overdue'; label: string; count: number }[] = [
      { key: 'week', label: '本周', count: tasks.filter((t) => t.period === 'week' && t.status !== 'gave_up').length },
      { key: 'month', label: '本月', count: tasks.filter((t) => t.period === 'month' && t.status !== 'gave_up').length },
      { key: 'quarter', label: '本季', count: tasks.filter((t) => t.period === 'quarter' && t.status !== 'gave_up').length },
      { key: 'customer', label: '客户待办', count: customerTodos?.open ?? 0 },
      { key: 'overdue', label: '逾期', count: overdue.length },
    ]
    for (const p of periods) {
      if (p.key === 'overdue' && p.count === 0) continue
      if (p.key === 'customer' && !this.cloud?.crm) continue
      const tab = tabs.createEl('button', { text: `${p.label} ${p.count}`, cls: 'ai-linzi-cockpit-tab' })
      tab.toggleClass('is-active', this.taskTab === p.key)
      tab.toggleClass('is-warn', p.key === 'overdue')
      tab.onclick = () => {
        this.taskTab = p.key
        this.render()
      }
    }
    if (this.taskTab === 'overdue' && overdue.length === 0) this.taskTab = 'week'
    if (this.taskTab === 'customer' && !this.cloud?.crm) this.taskTab = 'week'
    if (this.taskTab === 'customer') {
      const customerItems = customerTodos?.items ?? []
      if (customerItems.length === 0) {
        const empty = card.createDiv({ cls: 'ai-linzi-cockpit-empty' })
        empty.createSpan({ text: '还没有客户待办。' })
        const add = empty.createSpan({ text: '去客户管理新增 →', cls: 'ai-linzi-cockpit-day-link' })
        add.onclick = () => window.open(`${this.plugin.settings.serverUrl.replace(/\/+$/, '')}/customers`)
        return
      }
      for (const todo of customerItems.slice(0, 8)) {
        const row = card.createDiv({ cls: `ai-linzi-cockpit-task${todo.overdue ? ' is-overdue' : ''}` })
        row.createSpan({ text: todo.overdue ? '⏰' : '⬜️', cls: 'ai-linzi-cockpit-task-mark' })
        row.createSpan({ text: todo.content, cls: 'ai-linzi-cockpit-task-title' })
        row.createSpan({ text: todo.customerName || '客户', cls: 'ai-linzi-cockpit-badge' })
        if (todo.dueDate) {
          row.createSpan({
            text: `${todo.overdue ? '逾期 ' : ''}${todo.dueDate.slice(5).replace('-', '/')}`,
            cls: 'ai-linzi-cockpit-task-due',
          })
        }
      }
      const hint = card.createDiv({ cls: 'ai-linzi-cockpit-hint' })
      hint.createSpan({
        text:
          (customerTodos?.open ?? 0) > customerItems.length
            ? `这里先显示 ${customerItems.length} 条，完整管理去网页版 → `
            : '完成或新增客户待办去网页版 → ',
      })
      const link = hint.createEl('a', {
        text: '客户管理',
        href: `${this.plugin.settings.serverUrl.replace(/\/+$/, '')}/customers`,
      })
      link.addClass('ai-linzi-cockpit-link')
      return
    }
    const items =
      this.taskTab === 'overdue'
        ? overdue
        : tasks.filter((t) => t.period === this.taskTab && t.status !== 'gave_up')
    if (items.length === 0) {
      if (this.loading) {
        card.createDiv({ text: '加载中…', cls: 'ai-linzi-cockpit-empty' })
      } else {
        const empty = card.createDiv({ cls: 'ai-linzi-cockpit-empty' })
        empty.createSpan({ text: '这个周期还没有任务。' })
        const plan = empty.createSpan({ text: '去 AI霖子 网页版制定计划 →', cls: 'ai-linzi-cockpit-day-link' })
        plan.onclick = () => window.open(`${this.plugin.settings.serverUrl.replace(/\/+$/, '')}/tasks`)
      }
      return
    }
    for (const task of items.slice(0, 8)) {
      const row = card.createDiv({ cls: `ai-linzi-cockpit-task${task.status === 'done' ? ' is-done' : ''}` })
      row.createSpan({ text: task.status === 'done' ? '✅' : '⬜️', cls: 'ai-linzi-cockpit-task-mark' })
      row.createSpan({ text: task.title, cls: 'ai-linzi-cockpit-task-title' })
      row.createSpan({ text: TASK_SOURCE_LABEL[task.source] ?? task.source, cls: 'ai-linzi-cockpit-badge' })
    }
    const hint = card.createDiv({ cls: 'ai-linzi-cockpit-hint' })
    hint.createSpan({ text: '勾选完成去网页版 → ' })
    const link = hint.createEl('a', { text: '我的任务', href: `${this.plugin.settings.serverUrl.replace(/\/+$/, '')}/tasks` })
    link.addClass('ai-linzi-cockpit-link')
  }

  private renderCalendar(grid: HTMLElement, local: LocalStats) {
    const card = grid.createDiv({ cls: 'ai-linzi-cockpit-card' })
    const head = card.createDiv({ cls: 'ai-linzi-cockpit-card-head' })
    const prev = head.createEl('button', { text: '‹', cls: 'ai-linzi-cockpit-cal-nav' })
    head.createSpan({
      text: `${this.month.getFullYear()} 年 ${this.month.getMonth() + 1} 月`,
      cls: 'ai-linzi-cockpit-card-title',
    })
    const next = head.createEl('button', { text: '›', cls: 'ai-linzi-cockpit-cal-nav' })
    head.createSpan({ text: '🏠', cls: 'ai-linzi-cockpit-src' })
    prev.onclick = () => {
      this.month = new Date(this.month.getFullYear(), this.month.getMonth() - 1, 1)
      this.render()
    }
    next.onclick = () => {
      this.month = new Date(this.month.getFullYear(), this.month.getMonth() + 1, 1)
      this.render()
    }
    const cal = card.createDiv({ cls: 'ai-linzi-cockpit-cal' })
    for (const weekday of ['一', '二', '三', '四', '五', '六', '日']) {
      cal.createDiv({ text: weekday, cls: 'ai-linzi-cockpit-cal-wd' })
    }
    const year = this.month.getFullYear()
    const month = this.month.getMonth()
    const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7
    const days = new Date(year, month + 1, 0).getDate()
    const today = localDate(Date.now())
    const cells = Math.ceil((firstWeekday + days) / 7) * 7
    for (let index = 0; index < cells; index++) {
      const day = index - firstWeekday + 1
      const cell = cal.createDiv({ cls: 'ai-linzi-cockpit-cal-day' })
      if (day < 1 || day > days) {
        cell.addClass('is-dim')
        continue
      }
      const date = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      if (date === today) cell.addClass('is-today')
      cell.addClass('is-clickable')
      cell.setAttribute('title', '点击看这一天做了什么')
      cell.onclick = () => new DayDetailModal(this.plugin, date, this.dayCache).open()
      cell.createDiv({ text: String(day) })
      const dots = cell.createDiv({ cls: 'ai-linzi-cockpit-cal-dots' })
      if (local.publishDays.has(date)) dots.createSpan({ cls: 'ai-linzi-cockpit-dot is-pub' })
      if (local.noteDays.has(date)) dots.createSpan({ cls: 'ai-linzi-cockpit-dot is-note' })
    }
    const legend = card.createDiv({ cls: 'ai-linzi-cockpit-legend' })
    legend.createSpan({ text: '● 发布', cls: 'is-pub' })
    legend.createSpan({ text: '● 记录', cls: 'is-note' })
    const noteDays = legend.createSpan({ text: `🔥 本月记录 ${local.monthNoteDays} 天`, cls: 'ai-linzi-cockpit-streak' })
    noteDays.setAttribute('title', '本月有新建笔记的天数(按文件创建时间统计)')
    const pubLine = card.createDiv({ cls: 'ai-linzi-cockpit-legend' })
    const pubDays = pubLine.createSpan({
      text: `📤 本月发布 ${local.monthPublishDays} 天`,
      cls: 'ai-linzi-cockpit-streak',
    })
    pubDays.setAttribute('title', '本月有内容正式发布的天数(按公众号发布日期统计)')
  }

  private renderBrain(grid: HTMLElement, local: LocalStats) {
    const card = grid.createDiv({ cls: 'ai-linzi-cockpit-card' })
    const head = card.createDiv({ cls: 'ai-linzi-cockpit-card-head' })
    head.createSpan({ text: '第二大脑', cls: 'ai-linzi-cockpit-card-title' })
    head.createSpan({ text: '🏠', cls: 'ai-linzi-cockpit-src' })
    const top = card.createDiv({ cls: 'ai-linzi-cockpit-brain-top' })
    const big = (n: string, t: string, jade = false) => {
      const el = top.createDiv({ cls: 'ai-linzi-cockpit-brain-big' })
      el.createDiv({ text: n, cls: `ai-linzi-cockpit-brain-num${jade ? ' is-jade' : ''}` })
      el.createDiv({ text: t, cls: 'ai-linzi-cockpit-brain-cap' })
    }
    big(String(local.totalNotes), '全库文件')
    big(`+${local.weekNew}`, '本周新增', true)
    const configured = local.folders.filter((f) => f.path)
    if (configured.length === 0) {
      card.createDiv({
        text: '在插件设置「驾驶舱目录映射」里指定 inbox / raw / wiki / output 文件夹后，这里显示目录分布。',
        cls: 'ai-linzi-cockpit-empty',
      })
    } else {
      const max = Math.max(...configured.map((f) => f.count), 1)
      for (const folder of configured) {
        const row = card.createDiv({ cls: 'ai-linzi-cockpit-fold' })
        row.createSpan({ text: `${folder.icon} ${folder.name}`, cls: 'ai-linzi-cockpit-fold-name' })
        const wrap = row.createDiv({ cls: 'ai-linzi-cockpit-fold-bar-wrap' })
        const bar = wrap.createDiv({ cls: `ai-linzi-cockpit-fold-bar is-${folder.key}` })
        bar.style.width = `${Math.max(4, Math.round((folder.count / max) * 100))}%`
        row.createSpan({ text: String(folder.count), cls: 'ai-linzi-cockpit-fold-num' })
      }
    }
    if (local.inboxOldest.length > 0) {
      const inbox = card.createDiv({ cls: 'ai-linzi-cockpit-inbox' })
      const ih = inbox.createDiv({ cls: 'ai-linzi-cockpit-inbox-head' })
      ih.createSpan({ text: `📥 收件箱待处理 ${local.inboxCount}` })
      const overstay = local.inboxOldest.filter((i) => i.days >= 5).length
      if (overstay > 0) ih.createSpan({ text: `${overstay} 个超过 5 天`, cls: 'is-warn' })
      for (const item of local.inboxOldest.slice(0, 2)) {
        const row = inbox.createDiv({ cls: 'ai-linzi-cockpit-inbox-item' })
        const name = row.createSpan({ text: item.file.basename, cls: 'ai-linzi-cockpit-inbox-name' })
        name.onclick = () => {
          void this.app.workspace.getLeaf('tab').openFile(item.file)
        }
        row.createSpan({ text: item.days === 0 ? '今天' : `${item.days} 天`, cls: `ai-linzi-cockpit-inbox-age${item.days >= 5 ? ' is-warn' : ''}` })
      }
    }
  }
}

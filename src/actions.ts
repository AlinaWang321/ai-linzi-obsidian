/**
 * M2 · 四技能「笔记即输入」+ 一键喂库 + 落盘写入规则
 *
 * 写入铁律(整合定稿 §2.2):只写输出文件夹、只新建不覆盖、frontmatter 落标。
 * 输入上限与服务端 lib/input-limits.ts 对齐。会改变任务语义的长输入不静默截断；
 * 超限时明确停止并引导用户改用主对话长文档流程。
 */
import {
  App,
  MarkdownView,
  Modal,
  Notice,
  Setting,
  TFile,
  normalizePath,
  requestUrl,
} from 'obsidian'
import type AiLinziPlugin from './main'
import {
  ILLUSTRATION_RESULTS_API, illustrationImageId, saveIllustrationAsset,
  insertIllustrationAssets, type IllustrationAsset, type IllustrationDelivery,
} from './illustration-recovery'
import { friendlyErrorMessage } from './friendly-error'
import {
  insertEmbeds,
  isCompleteWechatArticle,
  prepareWechatArticle,
  stripFrontmatter,
} from './article-format'
import { extractExactTextHints } from './skill-suggest'
import { canonicalContentFields } from './content-state'
import { outputSubfolder } from './output-routing'
import { VaultImageBrowserModal } from './vault-image-browser'
import { generateXhsCardPackage, XhsCardGalleryModal } from './xhs-cards'
import { pickXhsCardStyle } from './xhs-style-picker'
import { selectTranscriptSource } from './transcript-source'
import { chooseSkillNotes, openNoteStance, skillNotesQuestion, SKILL_NOTES_LIMITS, SUPPLEMENT, withoutBlocked, type NoteAwareSkill, type SkillNote, type SkillNotesResult } from './skill-notes'
import { EXCLUDED_CURRENT_NOTE_MESSAGE } from './scene-files'
import type { ReadReceipt, ReadReceiptItem } from './read-receipt'
import type { LocalSkillRunState } from './local-skill-status'

// ── 与服务端对齐的常量 ─────────────────────────────

const LIMITS = {
  WECHAT_MATERIAL_MAX: 200_000,
  WECHAT_TOPIC_MAX: 30_000,
  SALES_REVIEW_TRANSCRIPT_MIN: 500,
  SALES_REVIEW_TRANSCRIPT_MAX: 200_000,
  DISTRIBUTE_ARTICLE_MIN: 100,
  DISTRIBUTE_ARTICLE_MAX: 100_000,
  KB_SUGGEST_TEXT_MAX: 8_000,
  KB_APPEND_CONTENT_MAX: 2_000,
}

// 服务端 6 分钟主动收口；插件多留 30 秒接收错误体，之后不再无限显示处理中。
const SALES_REVIEW_CLIENT_TIMEOUT_MS = 390_000

/** 知识库 9 个可建议章节(writing_style 由专门技能生成,不进列表) */
const KB_SECTIONS: { key: string; title: string }[] = [
  { key: 'about', title: '关于我' },
  { key: 'positioning', title: '商业定位' },
  { key: 'offerings', title: '产品/服务' },
  { key: 'customers', title: '客户画像' },
  { key: 'methodology', title: '方法论' },
  { key: 'signature_phrases', title: '金句库' },
  { key: 'story', title: '我的故事' },
  { key: 'content_archive', title: '素材库' },
  { key: 'faq', title: 'FAQ' },
]

// ── 小工具 ─────────────────────────────────────────

function today(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`
}

function isoDate(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function contentId(): string {
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
  return `ailinzi-${stamp}-${Math.random().toString(36).slice(2, 8)}`
}

const IMAGE_API_ATTEMPTS = 3

function isRetryableImageTransportError(value: string): boolean {
  return /ERR_CONNECTION_CLOSED|ERR_CONNECTION_RESET|ERR_NETWORK_CHANGED|ERR_NETWORK_IO_SUSPENDED|socket hang up|ECONNRESET|Connection closed|ETIMEDOUT|timed out/i.test(value)
}

function imageFailureMessage(value: string): string {
  if (isRetryableImageTransportError(value)) {
    return '网络中断了，系统已经保留这次图片任务；请稍后重试'
  }
  return friendlyErrorMessage(value)
}

/**
 * 图片请求使用稳定 requestId 自动恢复瞬时断连。
 *
 * 后端会按 requestId 回放已成功保存的图片，因此这里的重试不会重复生成已经完成
 * 的同一张图。只重试传输层中断；权限、余额、参数与速率限制错误立即返回。
 */
async function callImageApi<T>(
  plugin: AiLinziPlugin,
  path: string,
  body: Record<string, unknown>,
  requestId = contentId(),
  signal?: AbortSignal,
): Promise<T> {
  let lastError = ''
  const attempts = path === ARTICLE_ILLUSTRATION_API && body.mode === 'generate' ? 1 : IMAGE_API_ATTEMPTS
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (signal?.aborted) throw abortError()
    try {
      return await plugin.api(path, {
        method: 'POST',
        body: { ...body, requestId },
        signal,
      }) as T
    } catch (error) {
      if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
        throw error
      }
      lastError = error instanceof Error ? error.message : String(error)
      if (attempts === 1) throw error
      if (!isRetryableImageTransportError(lastError) || attempt >= attempts) {
        throw new Error(imageFailureMessage(lastError))
      }
      await abortableImageDelay(attempt * 800, signal)
    }
  }
  throw new Error(imageFailureMessage(lastError))
}

function abortError(): Error {
  const error = new Error('The operation was aborted')
  error.name = 'AbortError'
  return error
}

function abortableImageDelay(ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) return new Promise((resolve) => window.setTimeout(resolve, ms))
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      window.clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      reject(abortError())
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function sanitizeTitle(s: string): string {
  return s.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
}

/** 超限截断 + 明确告知(输入限制透明原则) */
function clip(text: string, max: number, what: string): string {
  if (text.length <= max) return text
  new Notice(`⚠️ ${what}共 ${text.length} 字,超过上限 ${max} 字——已截取前 ${max} 字发送`, 6000)
  return text.slice(0, max)
}

async function readNoteSnapshot(
  plugin: AiLinziPlugin,
  file: TFile | null,
): Promise<{ file: TFile; text: string } | null> {
  const app = plugin.app
  if (!file) {
    new Notice('请先打开一篇笔记再运行技能')
    return null
  }
  const current = app.vault.getAbstractFileByPath(file.path)
  if (!(current instanceof TFile)) {
    new Notice(`启动技能时锁定的笔记已不存在：${file.path}`)
    return null
  }
  const text = (await app.vault.cachedRead(current)).trim()
  if (!text) {
    new Notice(`启动技能时锁定的笔记是空的：${current.path}`)
    return null
  }
  return { file: current, text }
}

async function getActiveNote(plugin: AiLinziPlugin): Promise<{ file: TFile; text: string } | null> {
  // 技能启动时就锁定真正激活的 Markdown 标签页。后续切换或浏览其他
  // 笔记不会改变本轮输入；图片、PDF 等非笔记文件也不会覆盖源文件。
  return readNoteSnapshot(plugin, plugin.rememberCurrentMarkdownFile())
}

const XHS_SUMMARY_KEYS = ['摘要', '一句话摘要', 'summary', 'description', 'digest'] as const

function sourceFrontmatterText(
  plugin: AiLinziPlugin,
  file: TFile,
  keys: readonly string[],
): string {
  const frontmatter: unknown = plugin.app.metadataCache.getFileCache(file)?.frontmatter
  if (!frontmatter || typeof frontmatter !== 'object' || Array.isArray(frontmatter)) return ''
  const values = frontmatter as Record<string, unknown>
  for (const key of keys) {
    const value = values[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

function sourceArticleSummary(plugin: AiLinziPlugin, file: TFile): string {
  return sourceFrontmatterText(plugin, file, XHS_SUMMARY_KEYS)
}

// ── 落盘 ─────────────────────────────────────────

interface OutputSpec {
  /** frontmatter 来源技能 */
  skill: string
  /** frontmatter 平台:公众号/小红书/口播/朋友圈/通用/内部 */
  platform: string
  /** 文件名主体(不含日期前缀) */
  title: string
  /** 正文 */
  body: string
  /** 来源笔记(wikilink 关联) */
  sourceNote?: TFile
  /** 另外参考的笔记，只写进「关联笔记」 */
  relatedNotes?: TFile[]
  /** 文章辅助信息写进 frontmatter，不混入可发布正文 */
  summary?: string
  titleCandidates?: string[]
  /** 长任务断网恢复幂等标识；只用于识别已经落盘的同一份成品。 */
  recoveryRequestId?: string
}

/** 一份新稿该放哪、叫什么、写成什么样；这里不写文件。 */
export function composeOutput(plugin: AiLinziPlugin, spec: OutputSpec): { folder: string; base: string; content: string } {
  const app = plugin.app
  const date = isoDate()
  const canonical = canonicalContentFields({
    skill: spec.skill,
    platform: spec.platform,
    date,
    contentId: contentId(),
  })
  const rootFolder = normalizePath(plugin.settings.outputFolder || 'AI霖子输出')
  const contentType = canonical?.['内容类型']
  const subfolder = outputSubfolder(contentType, spec.platform, spec.skill)
  const folder = normalizePath(subfolder ? `${rootFolder}/${subfolder}` : rootFolder)
  const base = `${today()}_${sanitizeTitle(spec.title) || '未命名'}`

  const contentLines = canonical
    ? [
        ...Object.entries(canonical).map(([key, value]) => `${key}: ${JSON.stringify(value)}`),
        '公众号草稿箱时间: ',
        '公众号发布日期: ',
        '公众号链接: ',
        '视频生成时间: ',
        '视频发布日期: ',
        '视频链接: ',
        '小红书生成时间: ',
        '小红书发布日期: ',
        '小红书链接: ',
      ]
    : []
  const sourceFm = spec.sourceNote
    ? app.metadataCache.getFileCache(spec.sourceNote)?.frontmatter
    : null
  const linked = [...(spec.sourceNote ? [spec.sourceNote] : []), ...(spec.relatedNotes ?? [])]
    .map((file) => `[[${file.path}|${file.basename}]]`)
  const sourceContentId =
    typeof sourceFm?.['内容ID'] === 'string' ? sourceFm['内容ID'].trim() : ''
  const fm = [
    '---',
    `title: ${JSON.stringify(spec.title)}`,
    `来源技能: ${spec.skill}`,
    `状态: ${canonical?.['内容阶段'] ?? '草稿'}`,
    `平台: ${spec.platform}`,
    `日期: ${date}`,
    ...contentLines,
    spec.summary ? `摘要: ${JSON.stringify(spec.summary)}` : null,
    spec.titleCandidates?.length ? `候选标题: ${JSON.stringify(spec.titleCandidates.slice(0, 5))}` : null,
    spec.recoveryRequestId
      ? `AI霖子任务ID: ${JSON.stringify(spec.recoveryRequestId)}`
      : null,
    linked.length > 0 ? `关联笔记: ${JSON.stringify(linked.length === 1 ? linked[0] : linked)}` : null,
    spec.sourceNote ? `来源路径: ${JSON.stringify(spec.sourceNote.path)}` : null,
    sourceContentId ? `来源内容ID: ${JSON.stringify(sourceContentId)}` : null,
    `发布日期: `,
    `发布链接: `,
    '---',
    '',
  ]
    .filter((l): l is string => l !== null)
    .join('\n')

  return { folder, base, content: fm + spec.body.trim() + '\n' }
}

export async function writeOutput(plugin: AiLinziPlugin, spec: OutputSpec): Promise<TFile> {
  const app = plugin.app
  const { folder, base, content } = composeOutput(plugin, spec)
  await ensureFolder(plugin, folder)
  let path = normalizePath(`${folder}/${base}.md`)
  // 只新建不覆盖:重名自动加序号
  for (let i = 2; app.vault.getAbstractFileByPath(path); i++) {
    path = normalizePath(`${folder}/${base}_${i}.md`)
  }
  const file = await app.vault.create(path, content)
  await app.workspace.getLeaf('tab').openFile(file)
  return file
}

// ── 通用输入弹窗 ────────────────────────────────────

interface PromptField {
  key: string
  label: string
  desc?: string
  initial?: string
  multiline?: boolean
  required?: boolean
}

class PromptModal extends Modal {
  private fields: PromptField[]
  private values: Record<string, string> = {}
  private submitted = false
  private resolve!: (v: Record<string, string> | null) => void
  readonly result: Promise<Record<string, string> | null>

  constructor(app: App, private title: string, private cta: string, fields: PromptField[]) {
    super(app)
    this.fields = fields
    for (const f of fields) this.values[f.key] = f.initial ?? ''
    this.result = new Promise((r) => (this.resolve = r))
    // 构造即打开:调用方 await .result 即可(2026-07-21 修「点技能没反应」——此前忘了 open())
    this.open()
  }

  onOpen() {
    this.titleEl.setText(this.title)
    for (const f of this.fields) {
      if (f.multiline) {
        // 多行字段：说明整段在上、全宽输入框在下（2026-08-18 Alina 拍板：
        // Setting 默认把输入框挤在右侧窄条里，不美观也不好填）。
        const block = this.contentEl.createDiv({ cls: 'ai-linzi-prompt-block' })
        block.createDiv({ text: f.label, cls: 'setting-item-name' })
        if (f.desc) block.createDiv({ text: f.desc, cls: 'setting-item-description' })
        const textarea = block.createEl('textarea', { cls: 'ai-linzi-prompt-textarea' })
        textarea.rows = 5
        textarea.value = this.values[f.key]
        textarea.addEventListener('input', () => {
          this.values[f.key] = textarea.value
        })
        continue
      }
      const s = new Setting(this.contentEl).setName(f.label)
      if (f.desc) s.setDesc(f.desc)
      s.addText((t) => {
        t.setValue(this.values[f.key]).onChange((v) => (this.values[f.key] = v))
        t.inputEl.addClass('ai-linzi-full-width')
      })
    }
    new Setting(this.contentEl).addButton((b) =>
      b
        .setButtonText(this.cta)
        .setCta()
        .onClick(() => {
          for (const f of this.fields) {
            if (f.required && !this.values[f.key].trim()) {
              new Notice(`请填写「${f.label}」`)
              return
            }
          }
          this.submitted = true
          this.resolve({ ...this.values })
          this.close()
        }),
    )
  }

  onClose() {
    if (!this.submitted) this.resolve(null)
    this.contentEl.empty()
  }
}

interface TopicRadarOptions {
  audience: string
  useCurrentNote: boolean
  wantedNotes: string
}

/** 选题雷达默认只使用云端定位与知识库；当前笔记必须由用户在本弹窗主动授权。 */
class TopicRadarModal extends Modal {
  private audience: string
  private useCurrentNote = false
  private wantedNotes = ''
  private submitted = false
  private resolve!: (value: TopicRadarOptions | null) => void
  readonly result: Promise<TopicRadarOptions | null>

  constructor(app: App, defaultAudience: string, private noteName?: string, private canFindNotes = false) {
    super(app)
    this.audience = defaultAudience
    this.result = new Promise((resolve) => (this.resolve = resolve))
    this.open()
  }

  onOpen() {
    this.titleEl.setText('选题雷达')

    new Setting(this.contentEl)
      .setName('这批选题主要写给谁看？（选填）')
      .setDesc('例：想做副业的职场女性。留空则 AI 按你的定位与知识库自动判断。')
      .addText((text) => {
        text.setValue(this.audience).onChange((value) => (this.audience = value))
        text.inputEl.addClass('ai-linzi-full-width')
      })

    new Setting(this.contentEl)
      .setName('使用当前笔记作为选题素材')
      .setDesc(
        this.noteName
          ? `当前笔记：${this.noteName}。默认关闭，只有主动打开后才会读取并发送。`
          : '当前没有打开可用的笔记；本次将根据你的定位与知识库生成选题。',
      )
      .addToggle((toggle) =>
        toggle
          .setValue(false)
          .setDisabled(!this.noteName)
          .onChange((value) => (this.useCurrentNote = value)),
      )

    if (this.canFindNotes) {
      const block = this.contentEl.createDiv({ cls: 'ai-linzi-prompt-block ai-linzi-radar-notes' })
      block.createDiv({ text: '想结合哪些笔记？（选填）', cls: 'setting-item-name' })
      block.createDiv({ text: '例：最近两个月的咨询记录、讲涨价的那几篇。留空就不去翻别的笔记。', cls: 'setting-item-description' })
      const textarea = block.createEl('textarea', { cls: 'ai-linzi-prompt-textarea' })
      textarea.rows = 2
      textarea.addEventListener('input', () => (this.wantedNotes = textarea.value))
    }

    new Setting(this.contentEl).addButton((button) =>
      button
        .setButtonText('生成选题')
        .setCta()
        .onClick(() => {
          this.submitted = true
          this.resolve({
            audience: this.audience.trim(),
            useCurrentNote: this.useCurrentNote,
            wantedNotes: this.wantedNotes.trim(),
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

/** 运行中提示(技能调用 30-120s,给个持续状态) */
function runningNotice(label: string): Notice {
  return new Notice(`🤖 AI霖子「${label}」生成中…(约 1-2 分钟,请勿关闭 Obsidian)`, 0)
}

// ── 四个技能动作 ────────────────────────────────────

export async function runTopicRadar(plugin: AiLinziPlugin, isExcluded?: (path: string) => boolean) {
  const current = plugin.rememberCurrentMarkdownFile()
  // 当前笔记点过 ×：弹窗照常能用，只是不提供“使用当前笔记”。
  // 点下去就记住是哪个对话的 ×，中途切走也按它算。
  const denied = plugin.deniedInConversation(isExcluded)
  const mayNotRead = plugin.skillNotesBlocked(denied)
  const notesOn = await plugin.skillNotesEnabled()
  const blocked = notesOn ? mayNotRead : isExcluded && denied
  const activeFile = current && blocked?.(current.path) ? null : current
  const input = await new TopicRadarModal(
    plugin.app,
    plugin.settings.defaultNiche,
    activeFile?.name,
    notesOn,
  ).result
  if (!input) return

  const audience = input.audience
  plugin.settings.defaultNiche = audience
  await plugin.saveSettings()

  // 弹窗打开时已经锁定 activeFile。用户确认后即使正在浏览别的笔记，
  // 仍读取弹窗中显示并授权的原笔记，不能重新抓取“此刻当前笔记”。
  const note = input.useCurrentNote ? await readNoteSnapshot(plugin, activeFile) : null
  if (input.useCurrentNote && !note) return

  const picked = input.wantedNotes
    ? await pickSkillNotes(plugin, {
        skill: 'topic-radar', label: '选题雷达', request: `想结合的笔记：${input.wantedNotes}`,
        given: note, blocked: mayNotRead, openPath: current?.path,
      })
    : undefined
  if (picked === null) return
  if (picked && note && blocked?.(note.file.path)) {
    new Notice(EXCLUDED_CURRENT_NOTE_MESSAGE, 7000)
    if (picked.statusId) void plugin.updateSkillStatus('选题雷达 · 已停下，没有发送。', picked.statusId)
    return
  }

  const n = runningNotice('选题雷达')
  try {
    const text = await plugin.apiText('/api/plugin/v1/skills/topic-radar', {
      method: 'gap',
      niche: audience || undefined,
      sourceMaterial: note ? stripFrontmatter(note.text) : undefined,
      ...(picked ? { context: picked.request, notes: picked.fresh().sent } : {}),
    })
    await writeOutput(plugin, {
      relatedNotes: picked?.files.filter((file) => file.path !== note?.file.path),
      skill: '选题雷达',
      platform: '通用',
      title: `选题雷达_${note?.file.basename || audience || '定位与知识库'}`,
      body: text,
      sourceNote: note?.file,
    })
    new Notice('✅ 选题已生成并落盘')
    if (picked?.statusId) void plugin.updateSkillStatus(`✅ 选题雷达 · 选题写好了。${picked.remark}`, picked.statusId, picked.receipt)
    else if (notesOn && note && !picked) plugin.reportButtonProgress('✅ 选题雷达 · 选题写好了。', { items: [readItem(note)] })
  } catch (e) {
    if (picked?.statusId) void plugin.updateSkillStatus(`❌ 选题雷达 · ${friendlyErrorMessage(e instanceof Error ? e.message : String(e))}`, picked.statusId)
    new Notice(`❌ 选题雷达:${e instanceof Error ? e.message : String(e)}`, 8000)
  } finally {
    n.hide()
  }
}

interface PickedSkillNotes {
  /** 用户的要求，加上后来补的几句。 */
  request: string
  /** 发出去之前那一刻再取：中途点过 × 的已经拿掉。 */
  fresh: () => { material?: string; sent: Pick<SkillNote, 'title' | 'folder' | 'date' | 'text' | 'draft'>[]; paths: string[] }
  files: TFile[]
  usedCurrent: boolean
  statusId?: string
  /** 一句话说清这次用没用笔记；用了哪几篇写在 receipt 里。 */
  remark: string
  receipt?: ReadReceipt
}

const readItem = (one: { file: TFile; text: string }): ReadReceiptItem =>
  ({ title: one.file.basename, path: one.file.path, kind: 'read', full: true, fromStart: one.text.length, chars: one.text.length })

function skillNotesReceipt(
  result: SkillNotesResult,
  current: { file: TFile; text: string } | null,
  given: { file: TFile; text: string } | null,
): { remark: string; receipt?: ReadReceipt } {
  const items: ReadReceiptItem[] = [
    ...[given, result.useCurrent ? current : null].flatMap((one) => one ? [readItem(one)] : []),
    ...result.notes.map((note) => ({
      title: note.title, path: note.path, kind: 'read' as const, full: !note.partial, fromStart: note.text.length, chars: note.text.length,
    })),
  ]
  const remark = [
    result.failed ? '这次没能去翻你的笔记。' : result.missing ? `没找到「${result.missing}」。` : '',
    current && result.sawCurrent && !result.useCurrent ? `看过打开的《${current.file.basename}》${current.text.length > SKILL_NOTES_LIMITS.current ? '的开头' : ''}，和这次要写的无关，没有用。` : '',
    items.length === 0 && !result.searched && !result.sawCurrent ? '这次只用了你写的内容，没有看笔记。' : '',
  ].join('')
  return { remark, ...(items.length > 0 || (result.searched && !result.failed) ? { receipt: { items, ...(items.length === 0 ? { searchedNothing: true as const } : {}) } } : {}) }
}

/** 动笔前先定这次用哪几篇笔记；用户中途取消返回 null。 */
async function pickSkillNotes(plugin: AiLinziPlugin, options: {
  skill: NoteAwareSkill
  label: string
  request: string
  current?: { file: TFile; text: string } | null
  /** 用户在弹窗里自己勾上的那篇，一定会用。 */
  given?: { file: TFile; text: string } | null
  /** 没当素材给、只是开着的那篇：说了不要用它，搜索时也跳过。 */
  openPath?: string
  blocked: (path: string) => boolean
}): Promise<PickedSkillNotes | null> {
  const { skill, label, current = null, given = null } = options
  const material = current ? stripFrontmatter(current.text).trim() : ''
  const statusId = plugin.reportButtonProgress(`⚙️ ${label} · 正在看这次要用哪些笔记…`)
  // 面板没开就不一步步弹提示，写完再说。
  const show = (text: string, receipt?: ReadReceipt) => { if (statusId) void plugin.updateSkillStatus(text, statusId, receipt) }
  const deps = plugin.skillNotesDeps(options.blocked, (text) => show(`⚙️ ${label} · ${text}`))
  const choose = (request: string) => chooseSkillNotes({
    skill,
    request,
    ...(current && material ? { current: { path: current.file.path, title: current.file.basename, text: material, draft: deps.describe(current.file.path).draft } } : {}),
    ...(options.openPath ? { openPath: options.openPath } : {}),
    maxTotal: LIMITS.WECHAT_MATERIAL_MAX - (given?.text.length ?? 0) - 5_000,
  }, deps)

  let request = options.request
  let result = await choose(request)
  // 补了话就按最新说的重新看一遍；这时一点能用的都没有才再问，留空就用现有的材料写。
  const nothing = () => result.notes.length === 0 && !result.useCurrent
  for (let question; (question = skillNotesQuestion(result)) && (request === options.request || nothing());) {
    show(`${label} · ${question}等你在弹窗里决定。`)
    const more = await new PromptModal(plugin.app, label, '继续', [{
      key: 'more',
      label: '要不要补几句？（选填）',
      desc: `${question}\n记得的经历、数字、想法，或者想用哪篇笔记，都可以写在这里；不写就用现有的材料继续。` +
        (!current ? '' : result.useCurrent
          ? `\n会用上打开的《${current.file.basename}》，不想用就写一句「不要用这篇」。`
          : openNoteStance(request) === 'refuse' ? '' : `\n要用打开的《${current.file.basename}》，写一句「用这篇」。`),
      multiline: true,
    }]).result
    if (!more) {
      show(`${label} · 已取消。`)
      return null
    }
    const said = more.more.trim()
    if (!said) break
    request += SUPPLEMENT + said
    show(`⚙️ ${label} · 正在按你补充的再看一遍…`)
    result = await choose(request)
  }
  const settled = () => withoutBlocked(result, current?.file.path, deps.blocked)
  result = settled()
  const receipt = skillNotesReceipt(result, current, given)
  show(`⚙️ ${label} · 正在写…`, receipt.receipt)
  return {
    request,
    fresh: () => {
      const now = settled()
      return {
        material: now.useCurrent ? material : undefined,
        sent: now.notes.map(({ title, folder, date, text, draft }) => ({ title, folder, date, text, ...(draft ? { draft } : {}) })),
        paths: now.notes.map((note) => note.path),
      }
    },
    files: result.notes.map((note) => plugin.app.vault.getAbstractFileByPath(note.path)).filter((file): file is TFile => file instanceof TFile),
    usedCurrent: result.useCurrent,
    statusId,
    ...receipt,
  }
}

export async function runWechatWriter(
  plugin: AiLinziPlugin,
  isExcluded?: (path: string) => boolean,
  said = '',
) {
  // 点下去就定下打开的是哪篇、当时写着什么：等开关、开着弹窗时切到别的笔记，或者这篇同步成新内容，都不带。
  const opened = plugin.rememberCurrentMarkdownFile()
  const denied = plugin.deniedInConversation(isExcluded)
  const blocked = plugin.skillNotesBlocked(denied)
  const text = opened ? (await plugin.app.vault.cachedRead(opened)).trim() : ''
  if (await plugin.skillNotesEnabled()) return writeWechatWithNotes(plugin, opened && text ? { file: opened, text } : null, blocked, said)
  if (opened && isExcluded && denied(opened.path)) {
    new Notice(EXCLUDED_CURRENT_NOTE_MESSAGE, 7000)
    return
  }
  if (!opened || !text) {
    new Notice(opened ? `启动技能时锁定的笔记是空的：${opened.path}` : '请先打开一篇笔记再运行技能')
    return
  }
  const input = await new PromptModal(plugin.app, '公众号写作 · 当前笔记作素材', '开始写作', [
    {
      key: 'topic',
      label: '选题方向',
      desc: '这篇文章要写什么?一句话或一个标题都行。',
      required: true,
    },
  ]).result
  if (!input) return
  if (wechatWriterBusy(plugin)) return
  await submitWechatArticle(plugin, {
    topic: input.topic.trim(),
    material: stripFrontmatter(text),
    sourcePath: opened.path,
  })
}

/** 用户说想写什么，再决定用哪几篇笔记；没打开笔记也能写。 */
async function writeWechatWithNotes(plugin: AiLinziPlugin, opened: { file: TFile; text: string } | null, blocked: (path: string) => boolean, said = '') {
  const current = opened && !blocked(opened.file.path) ? opened : null
  const input = await new PromptModal(plugin.app, '公众号写作', '开始写作', [
    {
      key: 'topic',
      label: '想写什么？',
      desc: '想法、观点、经历都写进来，写得越多越像你。\n想参考以前的笔记，说一下是哪方面；只用这里写的，加一句「不要看我的笔记」。' +
        (current ? `\n现在打开的《${current.file.basename}》，和这次要写的有关才会用。` : ''),
      initial: said,
      multiline: true,
      required: true,
    },
  ]).result
  if (!input || wechatWriterBusy(plugin)) return
  preparingWechatArticle.add(plugin)
  try {
    await pickNotesThenWrite(plugin, input.topic.trim(), current, blocked)
  } finally {
    preparingWechatArticle.delete(plugin)
  }
}

/** 正在找笔记、还没把写作请求发出去：这时再点一次，两篇会抢同一条恢复记录。 */
const preparingWechatArticle = new WeakSet<AiLinziPlugin>()

async function pickNotesThenWrite(plugin: AiLinziPlugin, asked: string, current: { file: TFile; text: string } | null, blocked: (path: string) => boolean) {
  // 太长就先停下，别等打开的笔记发给 AI 看过了才说。
  if (asked.length > LIMITS.WECHAT_TOPIC_MAX) {
    new Notice(`❌ 公众号写作：要求共 ${asked.length.toLocaleString('zh-CN')} 字，超过 ${LIMITS.WECHAT_TOPIC_MAX.toLocaleString('zh-CN')} 字上限，请精简后重试`, 8000)
    return
  }
  const picked = await pickSkillNotes(plugin, {
    skill: 'wechat-writer',
    label: '公众号写作',
    request: asked,
    current,
    blocked,
  })
  if (!picked) return
  await submitWechatArticle(plugin, {
    // 云端要求题目至少 10 个字，用户只写两三个字也要能写。
    topic: picked.request.length < 10 ? `写一篇公众号文章，主题是：${picked.request}` : picked.request,
    fresh: picked.fresh,
    sourcePath: picked.usedCurrent && current ? current.file.path : '',
    relatedPaths: picked.files.map((one) => one.path),
    statusId: picked.statusId,
    remark: picked.remark,
    receipt: picked.receipt,
  })
}

function wechatWriterBusy(plugin: AiLinziPlugin): boolean {
  if (preparingWechatArticle.has(plugin)) {
    new Notice('上一篇公众号文章还在写，写完再来一篇。', 8000)
    return true
  }
  if (!plugin.getPendingWechatWriterJob()) return false
  new Notice('上一篇公众号文章仍在后台生成；联网后会自动取回，请不要重复发起。', 8000)
  void recoverPendingWechatWriter(plugin)
  return true
}

async function submitWechatArticle(plugin: AiLinziPlugin, input: {
  topic: string
  material?: string
  fresh?: PickedSkillNotes['fresh']
  sourcePath: string
  relatedPaths?: string[]
  statusId?: string
  remark?: string
  receipt?: ReadReceipt
}) {
  const { topic, statusId } = input
  const material = input.material ?? input.fresh?.().material ?? ''
  const n = runningNotice('公众号写作')
  try {
    if (topic.length > LIMITS.WECHAT_TOPIC_MAX) {
      throw new Error(`选题要求共 ${topic.length.toLocaleString('zh-CN')} 字，超过 ${LIMITS.WECHAT_TOPIC_MAX.toLocaleString('zh-CN')} 字上限；系统没有截取前半段，请精简后重试`)
    }
    if (material.length > LIMITS.WECHAT_MATERIAL_MAX) {
      throw new Error(`当前笔记共 ${material.length.toLocaleString('zh-CN')} 字，超过 ${LIMITS.WECHAT_MATERIAL_MAX.toLocaleString('zh-CN')} 字上限；系统没有截取前半段冒充全文，请改用主对话长文档处理`)
    }
    const requestId = plugin.createWechatWriterRequestId()
    // 存恢复记录的这一下又点了 ×，就按最新的再存一遍：发出去的、写完要关联和改状态的，必须是同一批笔记。
    let sent = input.fresh?.()
    for (let latest = sent; ; sent = latest) {
      const relatedPaths = sent ? sent.paths : input.relatedPaths
      await plugin.setPendingWechatWriterJob({
        version: 1,
        requestId,
        topic,
        sourcePath: sent && sent.material === undefined ? '' : input.sourcePath,
        createdAt: Date.now(),
        ...(relatedPaths?.length ? { relatedPaths } : {}),
        ...(statusId ? { statusId } : {}),
        ...(input.remark ? { remark: input.remark } : {}),
      })
      latest = input.fresh?.()
      if (latest?.material === sent?.material && latest?.paths.join('\n') === sent?.paths.join('\n')) break
    }
    const text = await plugin.apiText('/api/plugin/v1/skills/wechat-writer', {
      topic,
      // notes 有值（哪怕是空的）就表示走的是先定笔记的新流程，云端会加上“哪些能写成真事”。
      ...(sent ? { material: sent.material ?? '', notes: sent.sent } : { material }),
      clientRequestId: requestId,
    })
    await saveWechatWriterResult(plugin, plugin.getPendingWechatWriterJob(), text)
  } catch (e) {
    const rawMessage = e instanceof Error ? e.message : String(e)
    if (isWechatWriterRecoverableError(rawMessage) && plugin.getPendingWechatWriterJob()) {
      new Notice('你的网络或VPN不稳定，文章仍在后台生成；网络恢复后会自动取回。', 10000)
      if (statusId) void plugin.updateSkillStatus('⚙️ 公众号写作 · 网络断了一下，文章还在后台写，联网后自动取回。', statusId)
      void recoverPendingWechatWriter(plugin)
    } else {
      await plugin.clearPendingWechatWriterJob()
      const message = friendlyErrorMessage(rawMessage)
      new Notice(`❌ 公众号写作：${message}`, 8000)
      if (statusId) void plugin.updateSkillStatus(`❌ 公众号写作 · ${message}`, statusId)
    }
  } finally {
    n.hide()
  }
}

export interface PendingWechatWriterJob {
  version: 1
  requestId: string
  topic: string
  /** 打开的那篇；这次没用到就是空的。 */
  sourcePath: string
  createdAt: number
  phase?: 'waiting' | 'saving'
  /** 另外找来的笔记，断网取回后照样能写进「关联笔记」。 */
  relatedPaths?: string[]
  /** 对话里那条进度，写完或失败都要回来更新它。 */
  statusId?: string
  remark?: string
}

type WechatWriterOperationResponse = {
  status?: 'running' | 'succeeded' | 'failed'
  text?: string
  error?: string
}

const activeWechatWriterRecoveries = new WeakSet<AiLinziPlugin>()
const WECHAT_WRITER_RECOVERY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

export async function recoverPendingWechatWriter(plugin: AiLinziPlugin): Promise<void> {
  if (activeWechatWriterRecoveries.has(plugin)) return
  const initialJob = plugin.getPendingWechatWriterJob()
  if (!initialJob) return
  activeWechatWriterRecoveries.add(plugin)
  let confirmedNotFoundAt = 0
  try {
    while (plugin.canRecoverWechatWriter()) {
      const job = plugin.getPendingWechatWriterJob()
      if (!job || job.requestId !== initialJob.requestId) return
      const ageMs = Date.now() - job.createdAt
      const show = (text: string) => { if (job.statusId) void plugin.updateSkillStatus(text, job.statusId) }
      if (ageMs > WECHAT_WRITER_RECOVERY_MAX_AGE_MS) {
        await plugin.clearPendingWechatWriterJob(job.requestId)
        new Notice('上次公众号文章的临时恢复记录已过期，请重新生成。', 8000)
        show('❌ 公众号写作 · 这篇的取回时间已经过了，请重新生成。')
        return
      }
      try {
        const data = await plugin.api(
          `/api/plugin/v1/skills/wechat-writer/operations/${encodeURIComponent(job.requestId)}`,
        ) as WechatWriterOperationResponse
        confirmedNotFoundAt = 0
        if (data.status === 'succeeded' && typeof data.text === 'string') {
          await saveWechatWriterResult(plugin, job, data.text, true)
          return
        }
        if (data.status === 'failed') {
          await plugin.clearPendingWechatWriterJob(job.requestId)
          show(`❌ 公众号写作 · ${data.error || '文章生成没有完成，请重新发起'}`)
          new Notice(`❌ 公众号写作：${data.error || '文章生成没有完成，请重新发起'}`, 8000)
          return
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (/请求失败\(404\)/.test(message)) {
          confirmedNotFoundAt ||= Date.now()
          if (Date.now() - confirmedNotFoundAt >= 60_000) {
            await plugin.clearPendingWechatWriterJob(job.requestId)
            new Notice('上次请求没有到达服务器，请网络恢复后重新点击“公众号写作”。', 10000)
            show('❌ 公众号写作 · 请求没有到达服务器，请重新点击“公众号写作”。')
            return
          }
        } else if (/已过期|请求失败\(410\)/.test(message)) {
          await plugin.clearPendingWechatWriterJob(job.requestId)
          new Notice('上次公众号文章的临时恢复记录已过期，请重新生成。', 8000)
          show('❌ 公众号写作 · 这篇的取回时间已经过了，请重新生成。')
          return
        } else if (!isWechatWriterRecoverableError(message)) {
          console.error('[ai-linzi] wechat writer recovery check failed:', error)
        }
      }
      const delayMs = ageMs < 2 * 60_000
        ? 5_000
        : ageMs < 30 * 60_000
          ? 15_000
          : 5 * 60_000
      await waitForWechatWriterRecovery(delayMs)
    }
  } finally {
    activeWechatWriterRecoveries.delete(plugin)
  }
}

function isWechatWriterRecoverableError(message: string): boolean {
  return /Failed to fetch|Load failed|NetworkError|ERR_CONNECTION_(?:CLOSED|RESET)|ERR_NETWORK_CHANGED|ERR_NETWORK_IO_SUSPENDED|socket hang up|ECONNRESET|ETIMEDOUT|timed out|文章仍在后台生成/i.test(message)
}

function waitForWechatWriterRecovery(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

async function saveWechatWriterResult(
  plugin: AiLinziPlugin,
  job: PendingWechatWriterJob | null,
  text: string,
  recovered = false,
): Promise<void> {
  if (!job) throw new Error('公众号文章任务记录已丢失，系统没有写入无法核对的结果')
  const article = prepareWechatArticle(text)
  if (!isCompleteWechatArticle(article)) {
    await plugin.clearPendingWechatWriterJob(job.requestId)
    if (job.statusId) void plugin.updateSkillStatus('❌ 公众号写作 · 文章没有写完整，没有保存残稿，请重试。', job.statusId)
    throw new Error('文章没有完整生成到正文结尾和一句话摘要，系统没有写入残稿，请重试')
  }

  const existing = plugin.app.vault.getMarkdownFiles().find((file) => {
    const frontmatter = plugin.app.metadataCache.getFileCache(file)?.frontmatter
    return frontmatter?.['AI霖子任务ID'] === job.requestId
  })
  if (existing) {
    await plugin.clearPendingWechatWriterJob(job.requestId)
    if (recovered) new Notice('✅ 断网前生成的公众号文章已经在输出文件夹中。', 8000)
    if (job.statusId) void plugin.updateSkillStatus(`✅ 公众号写作 · 《${existing.basename}》写好了。${job.remark ?? ''}`, job.statusId)
    return
  }

  await plugin.setPendingWechatWriterJob({ ...job, phase: 'saving' })
  const source = plugin.app.vault.getAbstractFileByPath(job.sourcePath)
  const sourceNote = source instanceof TFile ? source : undefined
  const articleFile = await writeOutput(plugin, {
    skill: '公众号写作',
    platform: '公众号',
    title: article.titleCandidates[0] || job.topic,
    body: article.body,
    summary: article.digest,
    titleCandidates: article.titleCandidates,
    sourceNote,
    relatedNotes: (job.relatedPaths ?? [])
      .map((path) => plugin.app.vault.getAbstractFileByPath(path))
      .filter((file): file is TFile => file instanceof TFile),
    recoveryRequestId: job.requestId,
  })
  if (sourceNote) {
    const sourceFm = plugin.app.metadataCache.getFileCache(sourceNote)?.frontmatter
    if (sourceFm?.['内容类型'] === '选题' || sourceFm?.['来源技能'] === '选题雷达') {
      await plugin.app.fileManager.processFrontMatter(sourceNote, (fm: Record<string, unknown>) => {
        fm['状态'] = '已生成草稿'
        fm['内容阶段'] = '已生成草稿'
        fm['关联文章'] = `[[${articleFile.basename}]]`
      })
    }
  }
  await plugin.clearPendingWechatWriterJob(job.requestId)
  // 面板没开就没有那条进度，用了哪几篇写在提示里。
  const used = !job.statusId && job.relatedPaths?.length
    ? `用了你的笔记：${job.relatedPaths.map((path) => `《${path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/u, '')}》`).join('')}` : ''
  new Notice([recovered ? '✅ 网络已恢复，公众号文章已自动取回并落盘。' : '✅ 公众号文章已生成并落盘', used].filter(Boolean).join('\n'), used ? 10000 : undefined)
  if (job.statusId) {
    void plugin.updateSkillStatus(`✅ 公众号写作 · 《${articleFile.basename}》写好了，已经打开。${job.remark ?? ''}`, job.statusId)
  }
}

export async function runDistribute(plugin: AiLinziPlugin) {
  const note = await getActiveNote(plugin)
  if (!note) return
  const article = stripFrontmatter(note.text)
  if (article.length < LIMITS.DISTRIBUTE_ARTICLE_MIN) {
    new Notice(`当前笔记只有 ${article.length} 字——分发需要一篇写好的文章(≥100 字)`)
    return
  }
  // 卡片风格在扣积分的服务端调用之前确认;取消=整次分发中止,零消耗。
  const styleChoice = await pickXhsCardStyle(plugin)
  if (!styleChoice) return

  const n = runningNotice('多平台分发')
  try {
    const data = (await plugin.api('/api/plugin/v1/skills/wechat-distribute', {
      method: 'POST',
      body: { article: clip(article, LIMITS.DISTRIBUTE_ARTICLE_MAX, '文章') },
    })) as {
      results?: { key: string; label: string; text: string }[]
      failed?: string[]
    }
    const platformOf: Record<string, string> = { xhs: '小红书', script: '口播', moments: '朋友圈' }
    const xhsSummary = sourceArticleSummary(plugin, note.file)
    let xhsPackage: Awaited<ReturnType<typeof generateXhsCardPackage>> | null = null
    let xhsCardError = ''
    for (const r of data.results ?? []) {
      const outputFile = await writeOutput(plugin, {
        skill: '多平台分发',
        platform: platformOf[r.key] ?? r.label,
        title: `${r.label}_${note.file.basename}`,
        body: r.text,
        summary: r.key === 'xhs' ? xhsSummary : undefined,
        sourceNote: note.file,
      })
      if (r.key === 'xhs') {
        try {
          xhsPackage = await generateXhsCardPackage(plugin, {
            sourceFile: note.file,
            noteFile: outputFile,
            markdown: article,
            summary: xhsSummary,
            caption: r.text,
            style: styleChoice.styleId,
            xIdentity: xhsIdentityFromSettings(plugin),
          })
        } catch (error) {
          xhsCardError = error instanceof Error ? error.message : String(error)
        }
      }
    }
    const okN = data.results?.length ?? 0
    const failMsg = data.failed?.length ? `;失败:${data.failed.join('/')}` : ''
    const cardMsg = xhsPackage
      ? `；小红书 ${xhsPackage.imagePaths.length} 张 3:4 卡片和 ZIP 已生成，混排原文配图 ${xhsPackage.embeddedSourceImageCount}/${xhsPackage.sourceImageCount} 张`
      : xhsCardError
        ? `；小红书文字已保留，但卡片生成失败：${xhsCardError}`
        : ''
    new Notice(`✅ 分发完成:${okN} 个版本已落盘${cardMsg}${failMsg}`, 10000)
    if (xhsPackage) new XhsCardGalleryModal(plugin.app, xhsPackage).open()
  } catch (e) {
    new Notice(`❌ 多平台分发:${e instanceof Error ? e.message : String(e)}`, 8000)
  } finally {
    n.hide()
  }
}

/**
 * 单独生成小红书图文：服务端只改写一次小红书正文，不额外生成口播/朋友圈；
 * 随后在本地把当前 Markdown 与原文配图混排成 3:4 PNG。
 */
function xhsIdentityFromSettings(plugin: AiLinziPlugin) {
  return {
    nickname: plugin.settings.xhsCardNickname,
    handle: plugin.settings.xhsCardHandle,
    avatarPath: plugin.settings.xhsCardAvatarPath,
  }
}

export async function runXhsCards(plugin: AiLinziPlugin) {
  const note = await getActiveNote(plugin)
  if (!note) return
  const markdown = stripFrontmatter(note.text)
  if (markdown.length < LIMITS.DISTRIBUTE_ARTICLE_MIN) {
    new Notice(`当前笔记只有 ${markdown.length} 字——生成卡片需要至少 100 字`)
    return
  }
  // 风格确认在服务端改写调用之前;取消=中止,零积分消耗。
  const styleChoice = await pickXhsCardStyle(plugin)
  if (!styleChoice) return
  const n = runningNotice('生成小红书正文和 3:4 卡片')
  try {
    const summary = sourceArticleSummary(plugin, note.file)
    const data = (await plugin.api('/api/plugin/v1/skills/wechat-distribute', {
      method: 'POST',
      body: {
        article: clip(markdown, LIMITS.DISTRIBUTE_ARTICLE_MAX, '文章'),
        formats: ['xhs'],
      },
    })) as {
      results?: { key: string; label: string; text: string }[]
      failed?: string[]
    }
    const caption = data.results?.find((result) => result.key === 'xhs')?.text?.trim() ?? ''
    if (!caption) throw new Error('小红书正文生成失败，请稍后再试')
    const outputFile = await writeOutput(plugin, {
      skill: '小红书卡片',
      platform: '小红书',
      title: `小红书_${note.file.basename}`,
      body: caption,
      summary,
      sourceNote: note.file,
    })
    const result = await generateXhsCardPackage(plugin, {
      sourceFile: note.file,
      noteFile: outputFile,
      markdown,
      summary,
      caption,
      style: styleChoice.styleId,
      xIdentity: xhsIdentityFromSettings(plugin),
    })
    const skipped = result.skippedSourceImages.length
      ? `；${result.skippedSourceImages.length} 张原文图片未找到`
      : ''
    new Notice(
      `✅ 已生成 3 个标题、正文和 ${result.imagePaths.length} 张卡片；混排原文配图 ${result.embeddedSourceImageCount}/${result.sourceImageCount} 张${skipped}`,
      10000,
    )
    new XhsCardGalleryModal(plugin.app, result).open()
  } catch (error) {
    new Notice(`❌ 小红书卡片：${error instanceof Error ? error.message : String(error)}`, 8000)
  } finally {
    n.hide()
  }
}

export async function runSalesReview(plugin: AiLinziPlugin) {
  const source = await selectTranscriptSource(
    plugin,
    '销售复盘',
    LIMITS.SALES_REVIEW_TRANSCRIPT_MAX,
  )
  if (!source) return
  const transcript = source.text
  // 全程状态条落在对话区（2026-08-18 Alina 反馈：只有 toast 时“选完文件毫无反应”）。
  const statusId = plugin.reportSkillStatus(
    `📋 销售复盘 · 已锁定逐字稿《${source.file.basename}》（${transcript.length.toLocaleString('zh-CN')} 字）。请在弹窗中补充背景（可选）后点「开始诊断」。`,
  )
  if (transcript.length < LIMITS.SALES_REVIEW_TRANSCRIPT_MIN) {
    new Notice(`逐字稿只有 ${transcript.length} 字——谈单复盘需要 ≥500 字的完整逐字稿`)
    plugin.reportSkillStatus(
      `⚠️ 销售复盘已停止：《${source.file.basename}》只有 ${transcript.length} 字，谈单复盘需要 ≥500 字的完整逐字稿。`,
      statusId,
    )
    return
  }
  const input = await new PromptModal(
    plugin.app,
    `销售复盘 · 已锁定 ${source.file.basename}`,
    '开始诊断',
    [
      {
        key: 'background',
        label: '客户背景/产品说明(可选)',
        desc: `本次只读取：${source.file.path}。支持 MD、TXT、可复制文字的 PDF 和 DOCX；原文件不上传，提取后的逐字稿不进 AI霖子数据库。`,
        multiline: true,
      },
    ],
  ).result
  if (input === null) {
    plugin.reportSkillStatus(`已取消本次销售复盘，《${source.file.basename}》未处理。`, statusId)
    return
  }

  const startedAt = Date.now()
  const runningState: LocalSkillRunState = {
    kind: 'sales-review',
    state: 'running',
    startedAt,
    updatedAt: startedAt,
  }
  plugin.reportSkillStatus(
    `🤖 正在生成谈单诊断：《${source.file.basename}》…约 1 分钟，完成后会自动打开报告，请勿关闭 Obsidian。`,
    statusId,
    runningState,
  )
  const n = runningNotice('谈单复盘')
  const controller = new AbortController()
  let didTimeout = false
  const timeout = window.setTimeout(() => {
    didTimeout = true
    controller.abort()
  }, SALES_REVIEW_CLIENT_TIMEOUT_MS)
  try {
    const text = await plugin.apiText('/api/plugin/v1/skills/sales-review', {
      transcript,
      background: input.background.trim() || undefined,
    }, controller.signal)
    const report = await writeOutput(plugin, {
      skill: '谈单复盘',
      platform: '内部',
      title: `谈单复盘_${source.file.basename}`,
      body: text,
      sourceNote: source.file,
    })
    plugin.reportSkillStatus(
      `✅ 谈单诊断报告已生成并打开：《${report.basename}》（保存在 ${report.parent?.path ?? ''}）。`,
      statusId,
      { ...runningState, state: 'completed', updatedAt: Date.now() },
    )
    new Notice('✅ 谈单诊断报告已落盘')
  } catch (e) {
    const message = didTimeout
      ? '这次处理时间太长被中断了。逐字稿很长时建议拆成两段分别处理'
      : friendlyErrorMessage(e instanceof Error ? e.message : String(e))
    plugin.reportSkillStatus(
      `❌ 谈单复盘失败：${message}`,
      statusId,
      { ...runningState, state: 'failed', updatedAt: Date.now() },
    )
    new Notice(`❌ 谈单复盘:${message}`, 8000)
  } finally {
    window.clearTimeout(timeout)
    n.hide()
  }
}

// ── 一键喂库 ────────────────────────────────────────

class KbConfirmModal extends Modal {
  private sectionKey: string
  private summary: string
  private submitted = false
  private resolve!: (v: { sectionKey: string; content: string } | null) => void
  readonly result: Promise<{ sectionKey: string; content: string } | null>

  constructor(app: App, suggestedKey: string, summary: string) {
    super(app)
    this.sectionKey = suggestedKey
    this.summary = summary
    this.result = new Promise((r) => (this.resolve = r))
    // 构造即打开(同 PromptModal,2026-07-21 修)
    this.open()
  }

  onOpen() {
    this.titleEl.setText('存入 AI霖子知识库')
    new Setting(this.contentEl)
      .setName('章节')
      .setDesc('AI 已按内容推荐,可手动调整')
      .addDropdown((d) => {
        for (const s of KB_SECTIONS) d.addOption(s.key, s.title)
        d.setValue(this.sectionKey).onChange((v) => (this.sectionKey = v))
      })
    new Setting(this.contentEl)
      .setName('入库内容(AI 已浓缩成第一人称,可编辑)')
      .addTextArea((t) => {
        t.setValue(this.summary).onChange((v) => (this.summary = v))
        t.inputEl.rows = 10
        t.inputEl.addClass('ai-linzi-full-width')
      })
    new Setting(this.contentEl).addButton((b) =>
      b
        .setButtonText('存入 AI霖子知识库')
        .setCta()
        .onClick(() => {
          if (!this.summary.trim()) {
            new Notice('入库内容不能为空')
            return
          }
          this.submitted = true
          this.resolve({ sectionKey: this.sectionKey, content: this.summary.trim() })
          this.close()
        }),
    )
  }

  onClose() {
    if (!this.submitted) this.resolve(null)
    this.contentEl.empty()
  }
}

export interface FeedKnowledgeResult {
  status: 'saved' | 'cancelled' | 'failed'
  filePath?: string
  sectionTitle?: string
  message?: string
}

/**
 * 可返回结果的喂库入口，供主对话自然语言动作使用。
 * lockedFile 必须在用户发送消息的瞬间取得，避免 AI 推荐章节期间切换标签页后读错来源。
 */
export async function feedKnowledgeWithResult(
  plugin: AiLinziPlugin,
  lockedFile?: TFile | null,
): Promise<FeedKnowledgeResult> {
  const note = lockedFile === undefined
    ? await getActiveNote(plugin)
    : await readNoteSnapshot(plugin, lockedFile)
  if (!note) return { status: 'failed', message: '没有读取到要存入知识库的当前笔记' }

  const n = new Notice('🤖 AI 正在阅读笔记、推荐章节…', 0)
  let suggested: { sectionKey?: string; summary?: string }
  try {
    const response = await plugin.api('/api/plugin/v1/knowledge/suggest-section', {
      method: 'POST',
      body: {
        text: clip(stripFrontmatter(note.text), LIMITS.KB_SUGGEST_TEXT_MAX, '笔记内容'),
      },
    })
    suggested = {
      sectionKey: typeof response.sectionKey === 'string' ? response.sectionKey : undefined,
      summary: typeof response.summary === 'string' ? response.summary : undefined,
    }
  } catch (e) {
    n.hide()
    const message = friendlyErrorMessage(e instanceof Error ? e.message : String(e))
    new Notice(`❌ 存入 AI霖子知识库：${message}`, 8000)
    return { status: 'failed', filePath: note.file.path, message }
  }
  n.hide()

  const confirmed = await new KbConfirmModal(
    plugin.app,
    suggested.sectionKey ?? 'about',
    (suggested.summary ?? '').slice(0, LIMITS.KB_APPEND_CONTENT_MAX),
  ).result
  if (!confirmed) {
    return { status: 'cancelled', filePath: note.file.path }
  }

  try {
    const data = (await plugin.api(
      `/api/plugin/v1/knowledge/sections/${confirmed.sectionKey}/append`,
      { method: 'POST', body: { content: confirmed.content } },
    )) as { mode?: string; sectionTitle?: string; newChars?: number; mergedChars?: number }
    const title = data.sectionTitle ?? confirmed.sectionKey
    if (data.mode === 'ai-merge') {
      new Notice(`✅ 已存入「${title}」(AI 自动合并去重,现 ${data.mergedChars} 字)`, 8000)
    } else {
      new Notice(`✅ 已存入「${title}」(现 ${data.newChars} 字)`, 8000)
    }
    return { status: 'saved', filePath: note.file.path, sectionTitle: title }
  } catch (e) {
    // starter_wall(403)/kb_section_full/kb_total_full(422) 的 error 文案服务端已写得很友好,直接透传
    const message = friendlyErrorMessage(e instanceof Error ? e.message : String(e))
    new Notice(`存入 AI霖子知识库：${message}`, 10000)
    return { status: 'failed', filePath: note.file.path, message }
  }
}

/** 命令面板/右键入口保持 Promise<void> 契约。 */
export async function feedKnowledge(plugin: AiLinziPlugin): Promise<void> {
  await feedKnowledgeWithResult(plugin)
}

// ── 文章配图(学员通用 · 极简小清新手绘人偶) ─────────

const ARTICLE_ILLUSTRATION_API = '/api/plugin/v1/article-illustration'
const AI_IMAGE_API = '/api/plugin/v1/images/generate'

async function fetchImageBinary(url: string): Promise<ArrayBuffer> {
  if (url.startsWith('data:')) {
    const b64 = url.slice(url.indexOf(',') + 1)
    const s = atob(b64)
    const u = new Uint8Array(s.length)
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i)
    return u.buffer
  }
  let lastStatus = 0
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await requestUrl({ url, throw: false })
    lastStatus = r.status
    if (r.status === 200 && r.arrayBuffer) return r.arrayBuffer
  }
  throw new Error(`图片下载失败(${lastStatus || '网络异常'})`)
}

async function ensureFolder(plugin: AiLinziPlugin, folder: string): Promise<void> {
  const parts = folder.split('/')
  let cur = ''
  for (const p of parts) {
    cur = cur ? `${cur}/${p}` : p
    if (!plugin.app.vault.getAbstractFileByPath(cur)) {
      await plugin.app.vault.createFolder(cur).catch(() => {})
    }
  }
}

interface IllustrationPlanItem {
  anchor: string
  title: string
  layout: string
  labels: string[]
  coreIdea: string
  concept: string
}

interface IllustrationPlan {
  cover: { title: string; coreIdea: string; concept: string } | null
  images: IllustrationPlanItem[]
}

interface IllustrationGenerateResult {
  status?: 'complete' | 'partial'
  cover?: { title: string; imageUrl: string } | null
  images?: (IllustrationPlanItem & { imageUrl: string })[]
  failedCount?: number
  failedPlan?: IllustrationPlan | null
  failures?:
    | string[]
    | {
        cover?: string | null
        images?: { anchor?: string; title?: string; reason?: string }[]
      }
  requestId?: string
}

/** 主对话根据当前笔记生成的单张候选配图。核心构图提示仍只存在私有后端。 */
export interface ChatIllustrationCandidate {
  imageUrl: string
  ratio?: AiImageRatio
  anchor: string
  title: string
  coreIdea: string
  instruction: string
  notePath: string
  articleTitle: string
  /** 生图成功后自动保存的 Vault 路径；候选图关闭面板或重启后仍可恢复。 */
  savedPath?: string
  insertedPath?: string
}

export type AiImageRatio = '2.35:1' | '16:9' | '3:4' | '1:1'

export interface LocalImageReference {
  name: string
  dataUrl: string
}

/**
 * 从 dataUrl 自身读出图片类型（0.7.55 修复）。
 *
 * 此前三处上传点都把 mediaType 硬编码成 'image/jpeg'，而服务端会从 dataUrl 前缀
 * 推断真实类型并要求两者一致——于是**任何 PNG 图片都会被拒收**，错误文案还是
 * 自相矛盾的「图片必须是 PNG、JPG 或 WebP」。微信与系统截图默认就是 PNG，
 * 也就是打卡营 D3「上传聊天截图做销售诊断」这个核心演示必然失败。
 * dataUrl 前缀是唯一真相源，不要再由调用方各自声明。
 */
export function imageMediaTypeFromDataUrl(dataUrl: string): 'image/png' | 'image/jpeg' | 'image/webp' {
  const match = /^data:([^;,]+);base64,/i.exec(dataUrl.trim())
  const mime = match?.[1]?.toLowerCase() ?? ''
  if (mime === 'image/png') return 'image/png'
  if (mime === 'image/webp') return 'image/webp'
  return 'image/jpeg'
}

interface SavedIllustrationJob {
  notePath: string
  articleFingerprint: string
  articleTitle: string
  count: number
  /** 同一篇未完成配图续跑时复用，避免断连后重复生成已经成功的图片。 */
  requestId?: string
  pendingPlan: IllustrationPlan
  folder?: string
  deliveryImages?: IllustrationAsset[]
  /** 已提交但没有明确终态的单张，只领取云端结果，不能自动再次生图。 */
  submittedSlot?: string
  updatedAt: number
}

function illustrationArticleFingerprint(article: string): string {
  const normalized = article
    .replace(/!\[\[[^\]]+\]\]/g, '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  let hash = 2166136261
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `${normalized.length}-${(hash >>> 0).toString(36)}`
}

async function loadIllustrationJobs(plugin: AiLinziPlugin): Promise<SavedIllustrationJob[]> {
  const parsed = plugin.getIllustrationJobsData()
  return parsed.filter(
    (item): item is SavedIllustrationJob =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as SavedIllustrationJob).notePath === 'string' &&
      typeof (item as SavedIllustrationJob).articleFingerprint === 'string' &&
      Boolean((item as SavedIllustrationJob).pendingPlan) &&
      typeof (item as SavedIllustrationJob).updatedAt === 'number',
  )
}

async function writeIllustrationJobs(
  plugin: AiLinziPlugin,
  jobs: SavedIllustrationJob[],
): Promise<void> {
  try {
    await plugin.setIllustrationJobsData(jobs)
  } catch {
    throw new Error('配图任务状态暂时无法保存；请保持 Obsidian 打开并稍后重试')
  }
}

async function saveIllustrationJob(plugin: AiLinziPlugin, job: SavedIllustrationJob): Promise<void> {
  const jobs = plugin.getIllustrationJobsData().filter((raw) => {
    const item = raw as SavedIllustrationJob
    return job.requestId ? item.requestId !== job.requestId : item.notePath !== job.notePath
  }) as SavedIllustrationJob[]
  jobs.push({ ...job, updatedAt: Date.now() })
  await writeIllustrationJobs(plugin, jobs)
}

async function clearIllustrationJob(plugin: AiLinziPlugin, notePath: string): Promise<void> {
  const jobs = plugin.getIllustrationJobsData() as SavedIllustrationJob[]
  for (const job of jobs) {
    if (job.notePath === notePath) {
      job.pendingPlan = { cover: null, images: [] }
      job.submittedSlot = undefined
    }
  }
  await writeIllustrationJobs(plugin, jobs)
}

async function illustrationSlot(item: IllustrationPlanItem): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${item.anchor}|${item.title}`))
  return `b${Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 8)}`
}

function illustrationFailureMessages(result: IllustrationGenerateResult | null): string[] {
  const failures = result?.failures
  if (!failures) return []
  if (Array.isArray(failures)) return failures.filter(Boolean)
  const messages: string[] = []
  if (failures.cover) messages.push(`封面：${failures.cover}`)
  for (const item of failures.images ?? []) {
    if (item.reason) messages.push(`${item.title || item.anchor || '正文插图'}：${item.reason}`)
  }
  return messages
}

class IllustrationPlanModal extends Modal {
  private submitted = false
  private resolve!: (value: IllustrationPlan | null) => void
  readonly result: Promise<IllustrationPlan | null>

  constructor(app: App, private plan: IllustrationPlan) {
    super(app)
    this.result = new Promise((resolve) => (this.resolve = resolve))
    this.open()
  }

  onOpen() {
    this.titleEl.setText('确认配图方案')
    this.contentEl.createEl('p', {
      text: '先确认每张图讲什么、放哪里、写哪些原文词，再开始生图。取消不会生成图片。',
      cls: 'ai-linzi-plan-intro',
    })
    if (this.plan.cover) {
      const card = this.contentEl.createDiv({ cls: 'ai-linzi-plan-card' })
      card.createEl('strong', { text: `封面 · ${this.plan.cover.title}` })
      card.createEl('p', { text: this.plan.cover.coreIdea })
    }
    this.plan.images.forEach((item, index) => {
      const card = this.contentEl.createDiv({ cls: 'ai-linzi-plan-card' })
      card.createEl('strong', { text: `${index + 1}. ${item.title}` })
      card.createEl('p', { text: `放在「${item.anchor}」之后` })
      card.createEl('p', { text: `核心意思：${item.coreIdea}` })
      card.createEl('p', { text: `画面大字：${item.labels.length ? item.labels.join(' / ') : '无文字，靠场景表达'}` })
    })
    new Setting(this.contentEl)
      .addButton((button) =>
        button.setButtonText('取消').onClick(() => this.close()),
      )
      .addButton((button) =>
        button
          .setButtonText('确认并开始生图')
          .setCta()
          .onClick(() => {
            this.submitted = true
            this.resolve(this.plan)
            this.close()
          }),
      )
  }

  onClose() {
    if (!this.submitted) this.resolve(null)
    this.contentEl.empty()
  }
}

class IllustrationResumeModal extends Modal {
  private submitted = false
  private resolve!: (value: 'resume' | 'restart' | null) => void
  readonly result: Promise<'resume' | 'restart' | null>

  constructor(app: App, private remaining: number) {
    super(app)
    this.result = new Promise((resolve) => (this.resolve = resolve))
    this.open()
  }

  onOpen() {
    this.titleEl.setText('继续上次未完成的配图?')
    this.contentEl.createEl('p', {
      text: `继续处理这篇文章的 ${this.remaining} 张配图。已有图片会直接找回并补齐下载或插入。继续补图不会重新生成方案，也不会重做已经成功的图片。`,
      cls: 'ai-linzi-plan-intro',
    })
    new Setting(this.contentEl)
      .addButton((button) =>
        button.setButtonText('重新规划').onClick(() => {
          this.submitted = true
          this.resolve('restart')
          this.close()
        }),
      )
      .addButton((button) =>
        button
          .setButtonText('继续补图')
          .setCta()
          .onClick(() => {
            this.submitted = true
            this.resolve('resume')
            this.close()
          }),
      )
  }

  onClose() {
    if (!this.submitted) this.resolve(null)
    this.contentEl.empty()
  }
}



interface IllustrationSetupResult {
  count: number
}

async function setIllustrationCharacterReference(
  plugin: AiLinziPlugin,
  path: string,
): Promise<void> {
  plugin.settings.illustrationCharacterReferencePath = path
  await plugin.saveSettings()
}

async function configuredIllustrationCharacterReference(
  plugin: AiLinziPlugin,
): Promise<string | undefined> {
  const path = plugin.settings.illustrationCharacterReferencePath.trim()
  if (!path) return undefined
  if (!(await plugin.hasProAccess())) return undefined
  const file = plugin.app.vault.getAbstractFileByPath(path)
  if (!(file instanceof TFile) || !IMAGE_EXTENSIONS.has(file.extension.toLowerCase())) {
    new Notice('专属人偶参考图已经移动或删除，本次将使用通用人偶。可在文章配图弹窗中重新选择。', 9000)
    return undefined
  }
  return imageFileToReferenceDataUrl(plugin, file)
}

async function saveComputerCharacterReference(plugin: AiLinziPlugin, file: File): Promise<string> {
  const reference = await browserImageToReferenceDataUrl(file)
  const folder = normalizePath(`${plugin.settings.outputFolder || 'AI霖子输出'}/品牌素材`)
  await ensureFolder(plugin, folder)
  const path = uniqueVaultPath(
    plugin,
    normalizePath(`${folder}/${today()}_${timestampForFilename()}_公众号配图专属人偶.jpg`),
  )
  await plugin.app.vault.createBinary(path, await fetchImageBinary(reference))
  return path
}

class IllustrationSetupModal extends Modal {
  private submitted = false
  private resolve!: (value: IllustrationSetupResult | null) => void
  readonly result: Promise<IllustrationSetupResult | null>

  constructor(private plugin: AiLinziPlugin) {
    super(plugin.app)
    this.result = new Promise((resolve) => (this.resolve = resolve))
    this.open()
  }

  onOpen() {
    this.titleEl.setText('文章配图 · 数量与专属人偶')
    this.contentEl.createEl('p', {
      text: 'Pro 及以上会员可设置专属人偶；不设置或当前账户未开通时，继续使用通用极简人偶。',
      cls: 'ai-linzi-plan-intro',
    })
    let count = 3
    new Setting(this.contentEl)
      .setName('正文插图数量')
      .setDesc('会额外生成 1 张公众号封面；确认配图方案后才开始生图。')
      .addDropdown((dropdown) => {
        for (let value = 2; value <= 5; value++) dropdown.addOption(String(value), `${value} 张`)
        dropdown.setValue(String(count)).onChange((value) => {
          count = Math.min(5, Math.max(2, Number.parseInt(value, 10) || 3))
        })
      })

    const referenceSetting = new Setting(this.contentEl)
      .setName('我的专属人偶')
      .setDesc('Pro 及以上会员可使用；参考人物外形、发型、服装配色和线条风格，每张图的动作、表情与场景仍按文章内容重新创作。')
    const preview = this.contentEl.createDiv({ cls: 'ai-linzi-character-reference-preview' })
    let proAccess: boolean | null = null
    const refreshPreview = () => {
      preview.empty()
      const path = this.plugin.settings.illustrationCharacterReferencePath.trim()
      const file = path ? this.app.vault.getAbstractFileByPath(path) : null
      if (proAccess === null) {
        preview.createEl('strong', { text: '正在确认会员权益…' })
        return
      }
      if (!proAccess) {
        preview.createEl('strong', { text: '当前使用通用极简人偶' })
        preview.createSpan({
          text: path ? '专属人偶设置已保留，升级 Pro 后自动恢复。' : '升级 Pro 后可以设置自己的角色。',
        })
        return
      }
      if (file instanceof TFile && IMAGE_EXTENSIONS.has(file.extension.toLowerCase())) {
        preview.createEl('img', {
          attr: { src: this.app.vault.getResourcePath(file), alt: '我的公众号配图专属人偶' },
        })
        const meta = preview.createDiv()
        meta.createEl('strong', { text: '已启用我的专属人偶' })
        meta.createSpan({ text: file.path })
      } else {
        preview.createEl('strong', { text: path ? '原参考图已移动或删除' : '当前使用通用极简人偶' })
        preview.createSpan({ text: path ? '请重新选择一张图片。' : '以后随时可以在这里设置自己的角色。' })
      }
    }
    referenceSetting
      .addButton((button) =>
        button.setButtonText('选择 Vault 图片').onClick(async () => {
          if (!(await this.plugin.requireProAccess('我的专属人偶'))) return
          proAccess = true
          new VaultImageBrowserModal(this.app, async (file) => {
            await setIllustrationCharacterReference(this.plugin, file.path)
            refreshPreview()
          }).open()
        }),
      )
      .addButton((button) =>
        button.setButtonText('从电脑上传').onClick(async () => {
          if (!(await this.plugin.requireProAccess('我的专属人偶'))) return
          proAccess = true
          chooseComputerImages(1, async (files) => {
            const file = files[0]
            if (!file) return
            try {
              const path = await saveComputerCharacterReference(this.plugin, file)
              await setIllustrationCharacterReference(this.plugin, path)
              refreshPreview()
              new Notice('✅ 专属人偶已保存到你的 Vault，以后一键配图会自动使用')
            } catch (error) {
              new Notice(`专属人偶保存失败：${error instanceof Error ? error.message : String(error)}`, 9000)
            }
          })
        }),
      )
      .addButton((button) =>
        button.setButtonText('恢复通用人偶').onClick(async () => {
          await setIllustrationCharacterReference(this.plugin, '')
          refreshPreview()
        }),
      )

    refreshPreview()
    void this.plugin.hasProAccess().then((allowed) => {
      proAccess = allowed
      refreshPreview()
    })
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText('取消').onClick(() => this.close()))
      .addButton((button) =>
        button
          .setButtonText('下一步：生成配图方案')
          .setCta()
          .onClick(() => {
            this.submitted = true
            this.resolve({ count })
            this.close()
          }),
      )
  }

  onClose() {
    if (!this.submitted) this.resolve(null)
    this.contentEl.empty()
  }
}

function uniqueVaultPath(plugin: AiLinziPlugin, desired: string): string {
  if (!plugin.app.vault.getAbstractFileByPath(desired)) return desired
  const dot = desired.lastIndexOf('.')
  const base = dot >= 0 ? desired.slice(0, dot) : desired
  const ext = dot >= 0 ? desired.slice(dot) : ''
  for (let i = 2; ; i++) {
    const candidate = `${base}_${i}${ext}`
    if (!plugin.app.vault.getAbstractFileByPath(candidate)) return candidate
  }
}

export async function generateArticleIllustrationFromChat(
  plugin: AiLinziPlugin,
  instruction: string,
  note: { filename: string; text: string; path: string },
  options?: {
    referenceImageDataUrl?: string
    referenceImageDataUrls?: string[]
    sessionId?: string
    ratio?: AiImageRatio
    signal?: AbortSignal
  },
): Promise<ChatIllustrationCandidate> {
  const prepared = prepareWechatArticle(note.text)
  const article = prepared.body
  if (article.length < 300) {
    throw new Error(`当前笔记只有 ${article.length} 字，至少需要 300 字才能结合全文生成文章配图`)
  }
  const articleTitle =
    prepared.titleCandidates[0]?.trim() ||
    note.filename.replace(/\.md$/i, '').replace(/^\d{4}[.-]\d{1,2}[.-]\d{1,2}_?/, '').trim()
  const characterReferenceImageDataUrl = await configuredIllustrationCharacterReference(plugin)
  const data = await callImageApi<{
    image?: {
      imageUrl?: string
      ratio?: AiImageRatio
      anchor?: string
      title?: string
      coreIdea?: string
    }
  }>(plugin, ARTICLE_ILLUSTRATION_API, {
    article: clip(article, 20_000, '文章'),
    articleTitle,
    mode: 'single',
    sessionId: options?.sessionId,
    characterReferenceImageDataUrl,
    single: {
      instruction: instruction.trim(),
      referenceImageDataUrl: options?.referenceImageDataUrl,
      referenceImages: options?.referenceImageDataUrls?.slice(0, 3),
      ratio: options?.ratio ?? '16:9',
    },
  }, undefined, options?.signal)
  const image = data.image
  if (
    !image?.imageUrl ||
    !/^https?:\/\/|^data:image\//i.test(image.imageUrl) ||
    !image.anchor ||
    !article.includes(image.anchor)
  ) {
    throw new Error('服务端没有返回可定位的文章配图')
  }
  return {
    imageUrl: image.imageUrl,
    ratio: image.ratio ?? options?.ratio ?? '16:9',
    anchor: image.anchor,
    title: image.title?.trim() || '新增配图',
    coreIdea: image.coreIdea?.trim() || '结合当前文章生成的配图',
    instruction: instruction.trim(),
    notePath: note.path,
    articleTitle,
  }
}

export async function insertChatIllustrationIntoNote(
  plugin: AiLinziPlugin,
  candidate: ChatIllustrationCandidate,
): Promise<string> {
  const file = plugin.app.vault.getAbstractFileByPath(candidate.notePath)
  if (!(file instanceof TFile) || file.extension !== 'md') {
    throw new Error('生成图片时使用的原笔记已经移动或不存在')
  }
  const current = await plugin.app.vault.cachedRead(file)
  const initialAnchorCount = current.split(candidate.anchor).length - 1
  if (initialAnchorCount === 0) {
    throw new Error(`当前笔记已经变化，找不到原来的插入位置「${candidate.anchor}」`)
  }
  if (initialAnchorCount > 1) {
    throw new Error(`当前笔记里有多处相同内容「${candidate.anchor}」，暂不自动插入以免放错位置`)
  }
  let path = candidate.savedPath
  if (!path || !(plugin.app.vault.getAbstractFileByPath(path) instanceof TFile)) {
    const folder = normalizePath(
      `${plugin.settings.outputFolder || 'AI霖子输出'}/公众号文章/配图/${today()}_${sanitizeTitle(file.basename)}`,
    )
    await ensureFolder(plugin, folder)
    path = uniqueVaultPath(
      plugin,
      normalizePath(
        `${folder}/${today()}_${timestampForFilename()}_${sanitizeTitle(candidate.title) || '新增配图'}.png`,
      ),
    )
  }
  const preview = insertEmbeds(current, [{ path, anchor: candidate.anchor }])
  if (preview.hits < 1) {
    throw new Error(`无法安全定位「${candidate.anchor}」，当前笔记没有改变`)
  }
  if (!(plugin.app.vault.getAbstractFileByPath(path) instanceof TFile)) {
    await plugin.app.vault.createBinary(path, await fetchImageBinary(candidate.imageUrl))
  }
  await plugin.app.vault.process(file, (content) => {
    const anchorCount = content.split(candidate.anchor).length - 1
    if (anchorCount !== 1) throw new Error(`写入前文章发生变化，无法唯一定位「${candidate.anchor}」`)
    const result = insertEmbeds(content, [{ path, anchor: candidate.anchor }])
    if (result.hits < 1) throw new Error(`写入前文章发生变化，找不到「${candidate.anchor}」`)
    return result.out
  })
  await plugin.rememberImageStyleContext({
    source: 'article-illustration',
    referencePaths: [path],
    notePath: file.path,
    ratio: candidate.ratio ?? '16:9',
  })
  return path
}

const activeIllustrations = new WeakSet<AiLinziPlugin>()

export async function runArticleIllustration(plugin: AiLinziPlugin) {
  if (activeIllustrations.has(plugin)) {
    new Notice('已有配图任务正在处理，请等待本轮完成')
    return
  }
  activeIllustrations.add(plugin)
  try { await runArticleIllustrationTask(plugin) } finally { activeIllustrations.delete(plugin) }
}

async function runArticleIllustrationTask(plugin: AiLinziPlugin) {
  const note = await getActiveNote(plugin)
  if (!note) return
  const prepared = prepareWechatArticle(note.text)
  const article = prepared.body
  const articleTitle =
    prepared.titleCandidates[0]?.trim() ||
    note.file.basename.replace(/^\d{4}[.-]\d{1,2}[.-]\d{1,2}_?/, '').trim()
  if (article.length < 300) {
    new Notice(`文章只有 ${article.length} 字——配图需要至少 300 字的成稿`)
    return
  }
  const fingerprint = illustrationArticleFingerprint(article)
  const resumable = (await loadIllustrationJobs(plugin)).find(
    (job) => job.notePath === note.file.path && job.articleFingerprint === fingerprint &&
      (Boolean(job.pendingPlan.cover) || job.pendingPlan.images.length > 0),
  )
  let count = 3
  let confirmed: IllustrationPlan | null = null
  let planning: Notice | null = null
  let taskRequestId = resumable?.requestId || contentId()
  let delivery: IllustrationDelivery | undefined
  let publishDelivery: ((state: IllustrationDelivery) => Promise<void>) | undefined

  try {
    if (resumable) {
      const remaining = resumable.pendingPlan.images.length + (resumable.pendingPlan.cover ? 1 : 0)
      const choice = await new IllustrationResumeModal(plugin.app, remaining).result
      if (!choice) return
      if (choice === 'resume') {
        count = resumable.count
        confirmed = resumable.pendingPlan
        new Notice(`继续补齐上次未完成的 ${remaining} 张图片，不重新生成方案`, 5000)
      } else {
        await clearIllustrationJob(plugin, note.file.path)
        taskRequestId = contentId()
      }
    }

    if (!confirmed) {
      const setup = await new IllustrationSetupModal(plugin).result
      if (!setup) return
      count = setup.count

      planning = new Notice('🤖 正在读文章并规划配图点…', 0)
      const planData = await callImageApi<{
        plan?: IllustrationPlan
      }>(plugin, ARTICLE_ILLUSTRATION_API, {
        article: clip(article, 20_000, '文章'),
        articleTitle,
        count,
        mode: 'plan',
      }, taskRequestId)
      planning.hide()
      planning = null
      if (!planData.plan || (!planData.plan.cover && planData.plan.images.length === 0)) {
        throw new Error('没有规划出有效配图点')
      }
      confirmed = await new IllustrationPlanModal(plugin.app, planData.plan).result
      if (!confirmed) {
        new Notice('已取消，没有生成图片')
        return
      }
    }

    const folder = resumable?.folder || normalizePath(
      `${plugin.settings.outputFolder || 'AI霖子输出'}/公众号文章/配图/${today()}_${sanitizeTitle(note.file.basename)}`,
    )
    const job: SavedIllustrationJob = {
      notePath: note.file.path, articleFingerprint: fingerprint, articleTitle, count,
      requestId: taskRequestId, pendingPlan: confirmed, folder,
      deliveryImages: resumable?.requestId === taskRequestId ? (resumable.deliveryImages ?? []) : [],
      submittedSlot: resumable?.requestId === taskRequestId ? resumable.submittedSlot : undefined,
      updatedAt: Date.now(),
    }
    await saveIllustrationJob(plugin, job)
    const assets = job.deliveryImages!
    delivery = { requestId: taskRequestId, notePath: note.file.path, folder,
      expected: confirmed.images.length + (confirmed.cover ? 1 : 0), phase: 'running',
      summary: '正在逐张生成并保存配图…', assets }
    publishDelivery = await plugin.beginIllustrationDelivery(delivery)
    const slots: { key: string; plan: IllustrationPlan; title: string; anchor: string; kind: 'cover' | 'body' }[] = []
    if (confirmed.cover) slots.push({ key: 'cover', plan: { cover: confirmed.cover, images: [] }, title: confirmed.cover.title, anchor: '', kind: 'cover' })
    for (const item of confirmed.images) slots.push({ key: await illustrationSlot(item), plan: { cover: null, images: [item] }, title: item.title, anchor: item.anchor, kind: 'body' })

    // 先领取原图，不要求余额，也不重新提交生成。旧版保留的任务编号同样可以恢复。
    const recovered = await plugin.api(`${ILLUSTRATION_RESULTS_API}?taskId=${encodeURIComponent(taskRequestId)}`) as {
      images: { imageId: string; imageUrl: string | null }[]
    }
    for (const image of recovered.images) {
      const slot = slots.find((item) => image.imageId.endsWith(`-${item.key}`))
      if (slot && image.imageUrl && !assets.some((item) => item.imageId === image.imageId)) {
        assets.push({ imageId: image.imageId, imageUrl: image.imageUrl, title: slot.title, anchor: slot.anchor, kind: slot.kind })
      }
    }
    await saveIllustrationJob(plugin, job)
    const generating = new Notice('正在逐张生成并保存配图；已完成图片会立即保留。', 0)
    const deliveryErrors: string[] = []
    let generationError = ''
    try {
      const characterReferenceImageDataUrl = await configuredIllustrationCharacterReference(plugin)
      for (let index = 0; index < slots.length; index++) {
        const slot = slots[index]
        let asset = assets.find((item) => item.imageId.endsWith(`-${slot.key}`))
        if (!asset) {
          if (job.submittedSlot) {
            generationError = '上一次图片请求的结果尚待确认，请点击下方“重新下载”领取已生成原图；不会自动重画'
            break
          }
          generating.setMessage(`正在生成第 ${index + 1}/${slots.length} 张：${slot.title}`)
          job.submittedSlot = slot.key
          await saveIllustrationJob(plugin, job)
          let result: IllustrationGenerateResult
          try {
            // 每个请求只生一张；传输中断只领取结果，不自动重发可能仍在运行的生成。
            result = await callImageApi<IllustrationGenerateResult>(plugin, ARTICLE_ILLUSTRATION_API, {
              article: clip(article, 20_000, '文章'), articleTitle, count, mode: 'generate',
              plan: slot.plan, characterReferenceImageDataUrl,
            }, taskRequestId)
          } catch (error) {
            const status = (error as { status?: number })?.status
            if (status && status >= 400 && status < 500) {
              job.submittedSlot = undefined
              await saveIllustrationJob(plugin, job)
            }
            generationError = imageFailureMessage(error instanceof Error ? error.message : String(error))
            break
          }
          const output = slot.kind === 'cover' ? result.cover : result.images?.[0]
          if (!output?.imageUrl) {
            job.submittedSlot = undefined
            await saveIllustrationJob(plugin, job)
            generationError = illustrationFailureMessages(result).join('；') || '本张图片未完成，可再次运行“文章配图”可直接继续补图'
            break
          }
          asset = { imageId: illustrationImageId(output.imageUrl), imageUrl: output.imageUrl,
            title: slot.title, anchor: slot.anchor, kind: slot.kind }
          if (!asset.imageId) throw new Error('图片已生成，但领取编号缺失，请打开“找回已生成图片”')
          assets.push(asset)
          job.submittedSlot = undefined
          // 先保存 URL 和任务状态，再下载文件，下载失败也不能丢失恢复入口。
          await saveIllustrationJob(plugin, job)
        } else if (job.submittedSlot === slot.key) {
          job.submittedSlot = undefined
        }
        generating.setMessage(`正在保存第 ${index + 1}/${slots.length} 张：${slot.title}`)
        try {
          await saveIllustrationAsset(plugin, asset, folder)
          await saveIllustrationJob(plugin, job)
          await insertIllustrationAssets(plugin, note.file.path, [asset])
          asset.inserted = true
          delivery.summary = `已保存并插入 ${index + 1}/${slots.length} 张，正在继续处理。`
          await publishDelivery(delivery)
        } catch (error) {
          deliveryErrors.push(error instanceof Error ? error.message : String(error))
          // 下载或写入失败时停止后续生图，保留已生成成果和剩余方案。
          break
        }
      }
    } finally { generating.hide() }
    const expectedTotal = slots.length
    const actualTotal = assets.filter((asset) => Boolean(asset.savedPath)).length
    const complete = actualTotal === expectedTotal && !generationError && deliveryErrors.length === 0
    const saved = assets.filter((asset) => asset.kind === 'body' && asset.savedPath).map((asset) => ({ path: asset.savedPath!, anchor: asset.anchor }))
    const coverPath = assets.find((asset) => asset.kind === 'cover')?.savedPath ?? null
    const hits = saved.filter((item) => article.includes(item.anchor)).length
    if (!complete) {
      await saveIllustrationJob(plugin, job)
      delivery.phase = 'attention'
      delivery.summary = `已生成 ${assets.length}/${expectedTotal} 张，已保存 ${actualTotal} 张。${generationError || deliveryErrors[0] || '尚有图片未完成'}。`
      await publishDelivery(delivery)
      new Notice('配图尚未全部插入，可直接在对话结果下方重新下载或插入笔记。', 8000)
      return
    }
    const styleReferencePaths = [
      ...saved.map((item) => item.path),
      ...(coverPath ? [coverPath] : []),
    ].slice(0, 3)
    if (styleReferencePaths.length > 0) {
      await plugin.rememberImageStyleContext({
        source: 'article-illustration',
        referencePaths: styleReferencePaths,
        notePath: note.file.path,
        ratio: '16:9',
      })
    }
    if (complete) await clearIllustrationJob(plugin, note.file.path)
    const completionSummary = complete
      ? `已生成 ${actualTotal} 张图片：${coverPath ? '1 张封面 + ' : ''}${saved.length} 张正文插图（${hits} 张按段落定位）。`
      : `已保留并插入 ${actualTotal}/${expectedTotal} 张可用图片；剩余 ${expectedTotal - actualTotal} 张可再次运行“文章配图”继续补齐。`
    new Notice(`${complete ? '✅' : '⚠️'} ${completionSummary}`, complete ? 10000 : 14000)
    delivery.phase = 'complete'
    delivery.summary = completionSummary
    await publishDelivery(delivery)
  } catch (e) {
    planning?.hide()
    new Notice(`❌ 文章配图:${imageFailureMessage(e instanceof Error ? e.message : String(e))}`, 10000)
    if (delivery && publishDelivery) {
      delivery.phase = 'attention'
      delivery.summary = imageFailureMessage(e instanceof Error ? e.message : String(e))
      await publishDelivery(delivery)
    }
  }
}

// ── 从主对话修改当前文章里的单张配图 ─────────────────

interface ArticleImageEntry {
  file: TFile
  linkTargets: string[]
}

interface IllustrationEditRequest {
  image: ArticleImageEntry
  instruction: string
  exactText: string[]
  referenceImages: string[]
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp'])

function renderReferenceGallery(
  container: HTMLElement,
  references: LocalImageReference[],
  onRemove: (index: number) => void,
): void {
  container.empty()
  if (references.length === 0) {
    container.createEl('p', { text: '未添加参考图', cls: 'ai-linzi-reference-empty' })
    return
  }
  const grid = container.createDiv({ cls: 'ai-linzi-reference-grid' })
  references.forEach((reference, index) => {
    const card = grid.createDiv({ cls: 'ai-linzi-reference-card' })
    const image = card.createEl('img', { attr: { src: reference.dataUrl, alt: reference.name } })
    image.title = reference.name
    card.createSpan({ text: `图${index + 1} · ${reference.name}` })
    const remove = card.createEl('button', { text: '移除', cls: 'ai-linzi-reference-remove' })
    remove.onclick = () => onRemove(index)
  })
}

function chooseComputerImages(
  remaining: number,
  onChoose: (files: File[]) => void | Promise<void>,
): void {
  if (remaining <= 0) {
    new Notice('参考图数量已满')
    return
  }
  const input = createEl('input', {
    cls: 'ai-linzi-file-input',
    attr: {
      type: 'file',
      accept: 'image/png,image/jpeg,image/webp',
    },
  })
  input.multiple = remaining > 1
  activeDocument.body.appendChild(input)
  input.onchange = () => {
    const files = Array.from(input.files ?? []).slice(0, remaining)
    void Promise.resolve(onChoose(files)).finally(() => input.remove())
  }
  input.oncancel = () => input.remove()
  input.click()
}

/** 主对话生图模式沿用现有选图与压缩逻辑，不把本地路径上传到云端。 */
export function chooseVaultAiImageReference(
  plugin: AiLinziPlugin,
  onChoose: (reference: LocalImageReference) => void | Promise<void>,
): void {
  new VaultImageBrowserModal(plugin.app, async (file) => {
    await onChoose({ name: file.name, dataUrl: await imageFileToReferenceDataUrl(plugin, file) })
  }).open()
}

export function chooseComputerAiImageReferences(
  remaining: number,
  onChoose: (references: LocalImageReference[]) => void | Promise<void>,
): void {
  chooseComputerImages(remaining, async (files) => {
    const references: LocalImageReference[] = []
    for (const file of files) {
      references.push({ name: file.name, dataUrl: await browserImageToReferenceDataUrl(file) })
    }
    await onChoose(references)
  })
}

function findArticleImages(plugin: AiLinziPlugin, noteFile: TFile, noteText: string): ArticleImageEntry[] {
  const byPath = new Map<string, ArticleImageEntry>()
  const addTarget = (rawTarget: string) => {
    const target = rawTarget
      .trim()
      .replace(/^<|>$/g, '')
      .split('|')[0]
      .split('#')[0]
      .trim()
    if (!target || /^https?:|^data:/i.test(target)) return
    let decoded = target
    try {
      decoded = decodeURIComponent(target)
    } catch {
      /* 不是 URI 编码就用原值 */
    }
    const file = plugin.app.metadataCache.getFirstLinkpathDest(decoded, noteFile.path)
    if (!(file instanceof TFile) || !IMAGE_EXTENSIONS.has(file.extension.toLowerCase())) return
    const existing = byPath.get(file.path)
    if (existing) {
      if (!existing.linkTargets.includes(rawTarget)) existing.linkTargets.push(rawTarget)
    } else {
      byPath.set(file.path, { file, linkTargets: [rawTarget] })
    }
  }
  for (const match of noteText.matchAll(/!\[\[([^\]]+)\]\]/g)) addTarget(match[1])
  for (const match of noteText.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) addTarget(match[1])
  return [...byPath.values()]
}

function splitExactText(value: string): string[] {
  const out: string[] = []
  // 界面明确约定用“/”分隔。中文顿号和逗号可能属于需要逐字保留的完整标题，不能拆散。
  for (const raw of value.split(/[\n/／|｜]+/)) {
    const text = raw.trim().replace(/^[「『“‘"']+|[」』”’"']+$/g, '')
    if (text.length < 2 || text.length > 20 || out.includes(text)) continue
    out.push(text)
  }
  return out.slice(0, 5)
}

class IllustrationEditModal extends Modal {
  private submitted = false
  private resolve!: (value: IllustrationEditRequest | null) => void
  readonly result: Promise<IllustrationEditRequest | null>

  constructor(
    private plugin: AiLinziPlugin,
    private images: ArticleImageEntry[],
    private initialInstruction: string,
    private initialImagePath?: string,
  ) {
    super(plugin.app)
    this.result = new Promise((resolve) => (this.resolve = resolve))
    this.open()
  }

  onOpen() {
    this.titleEl.setText('修改当前文章配图')
    this.contentEl.createEl('p', {
      text: '选择文章里的图片并写清修改要求。AI 会先生成修改版供你预览，只有你确认后才会备份并替换原图。',
      cls: 'ai-linzi-plan-intro',
    })
    let selected = this.images.find((item) => item.file.path === this.initialImagePath) ?? this.images[0]
    let instruction = this.initialInstruction.trim()
    let exactText = extractExactTextHints(instruction).join(' / ')
    const references: LocalImageReference[] = []
    const preview = this.contentEl.createEl('img', { cls: 'ai-linzi-image-edit-preview' })
    const refreshPreview = () => {
      preview.src = this.app.vault.getResourcePath(selected.file)
      preview.alt = selected.file.basename
    }

    new Setting(this.contentEl)
      .setName('要修改哪张图?')
      .addDropdown((dropdown) => {
        this.images.forEach((item, index) => {
          dropdown.addOption(item.file.path, `${index + 1}. ${item.file.basename}`)
        })
        dropdown.setValue(selected.file.path).onChange((path) => {
          selected = this.images.find((item) => item.file.path === path) ?? this.images[0]
          refreshPreview()
        })
      })

    new Setting(this.contentEl)
      .setName('修改要求')
      .setDesc('例如:把标题里的错字改对，其他画面、人物和构图都保持不变。')
      .addTextArea((input) => {
        input.setValue(instruction).onChange((value) => (instruction = value))
        input.inputEl.rows = 3
        input.inputEl.addClass('ai-linzi-full-width')
      })

    new Setting(this.contentEl)
      .setName('必须写对的文字')
      .setDesc('可选。图片里有必须保留或改对的短文字时填写，用 / 分隔，最多 5 组。')
      .addText((input) => {
        input.setValue(exactText).onChange((value) => (exactText = value))
        input.inputEl.addClass('ai-linzi-full-width')
      })

    const referenceSetting = new Setting(this.contentEl)
      .setName('补充参考图（可选）')
      .setDesc('不添加也可以。需要参考另一张图的人物、物件或风格时，再从 Vault 或电脑选择，最多 2 张。')
    const referencesEl = this.contentEl.createDiv({ cls: 'ai-linzi-reference-list' })
    const refreshReferences = () =>
      renderReferenceGallery(referencesEl, references, (index) => {
        references.splice(index, 1)
        refreshReferences()
      })
    referenceSetting
      .addButton((button) =>
        button.setButtonText('选择 Vault 图片').onClick(() => {
          if (references.length >= 2) {
            new Notice('补充参考图最多 2 张')
            return
          }
          new VaultImageBrowserModal(this.app, async (file) => {
            try {
              references.push({
                name: file.name,
                dataUrl: await imageFileToReferenceDataUrl(this.plugin, file),
              })
              refreshReferences()
            } catch (error) {
              new Notice(`参考图读取失败：${error instanceof Error ? error.message : String(error)}`)
            }
          }).open()
        }),
      )
      .addButton((button) =>
        button.setButtonText('选择电脑图片').onClick(() => {
          chooseComputerImages(2 - references.length, async (files) => {
            for (const file of files) {
              try {
                references.push({ name: file.name, dataUrl: await browserImageToReferenceDataUrl(file) })
              } catch (error) {
                new Notice(`参考图读取失败：${error instanceof Error ? error.message : String(error)}`)
              }
            }
            refreshReferences()
          })
        }),
      )

    refreshPreview()
    refreshReferences()
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText('取消').onClick(() => this.close()))
      .addButton((button) =>
        button
          .setButtonText('生成修改版')
          .setCta()
          .onClick(() => {
            if (instruction.trim().length < 2) {
              new Notice('请先写清楚图片要修改什么')
              return
            }
            this.submitted = true
            this.resolve({
              image: selected,
              instruction: instruction.trim(),
              exactText: splitExactText(exactText),
              referenceImages: references.map((reference) => reference.dataUrl),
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

async function imageBlobToReferenceDataUrl(blob: Blob, errorMessage: string): Promise<string> {
  const objectUrl = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = objectUrl
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error(errorMessage))
    })
    // 多图请求要一起经过插件 API；压到 1280px 可以保留构图参考所需细节，同时避免
    // 2-3 张手机原图叠加后撞到云函数请求体上限。
    const scale = Math.min(1, 1280 / image.naturalWidth, 1280 / image.naturalHeight)
    const width = Math.max(1, Math.round(image.naturalWidth * scale))
    const height = Math.max(1, Math.round(image.naturalHeight * scale))
    const canvas = createEl('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('图片压缩失败')
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(image, 0, 0, width, height)
    return canvas.toDataURL('image/jpeg', 0.8)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

async function imageFileToReferenceDataUrl(plugin: AiLinziPlugin, file: TFile): Promise<string> {
  const binary = await plugin.app.vault.readBinary(file)
  const mime = file.extension.toLowerCase() === 'png' ? 'image/png' : 'image/jpeg'
  return imageBlobToReferenceDataUrl(
    new Blob([new Uint8Array(binary)], { type: mime }),
    '无法读取当前配图',
  )
}

export async function vaultImageToReferenceDataUrl(
  plugin: AiLinziPlugin,
  path: string,
): Promise<string> {
  const file = plugin.app.vault.getAbstractFileByPath(path)
  if (!(file instanceof TFile) || !IMAGE_EXTENSIONS.has(file.extension.toLowerCase())) {
    throw new Error('对话中的上一张图片已经移动或不存在')
  }
  return imageFileToReferenceDataUrl(plugin, file)
}

async function browserImageToReferenceDataUrl(file: File): Promise<string> {
  return imageBlobToReferenceDataUrl(file, `无法读取「${file.name}」`)
}

/** 拖拽/粘贴进对话框的外部图片（0.7.57）；与「从电脑上传图片」同一套转换。 */
export async function fileToReferenceDataUrl(file: File): Promise<string> {
  return browserImageToReferenceDataUrl(file)
}

function timestampForFilename(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

class IllustrationEditPreviewModal extends Modal {
  private submitted = false
  private resolve!: (value: 'replace' | 'retry' | null) => void
  readonly result: Promise<'replace' | 'retry' | null>

  constructor(
    app: App,
    private originalUrl: string,
    private candidateUrl: string,
  ) {
    super(app)
    this.result = new Promise((resolve) => (this.resolve = resolve))
    this.open()
  }

  onOpen() {
    this.titleEl.setText('确认修改后的配图')
    this.contentEl.createEl('p', {
      text: '先对比原图和修改版。只有点击“确认替换原图”后，当前文章里的图片才会改变。',
      cls: 'ai-linzi-plan-intro',
    })
    const compare = this.contentEl.createDiv({ cls: 'ai-linzi-image-compare' })
    const original = compare.createDiv()
    original.createEl('strong', { text: '原图' })
    original.createEl('img', { attr: { src: this.originalUrl, alt: '原图' } })
    const candidate = compare.createDiv()
    candidate.createEl('strong', { text: '修改版' })
    candidate.createEl('img', { attr: { src: this.candidateUrl, alt: '修改版' } })

    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText('保留原图').onClick(() => this.close()))
      .addButton((button) =>
        button.setButtonText('继续调整').onClick(() => {
          this.submitted = true
          this.resolve('retry')
          this.close()
        }),
      )
      .addButton((button) =>
        button
          .setButtonText('确认替换原图')
          .setCta()
          .onClick(() => {
            this.submitted = true
            this.resolve('replace')
            this.close()
          }),
      )
  }

  onClose() {
    if (!this.submitted) this.resolve(null)
    this.contentEl.empty()
  }
}

export async function runArticleIllustrationEdit(plugin: AiLinziPlugin, initialInstruction = ''): Promise<void> {
  const note = await getActiveNote(plugin)
  if (!note) return
  const images = findArticleImages(plugin, note.file, note.text)
  if (images.length === 0) {
    new Notice('当前笔记里没有找到本地 PNG/JPG/WebP 配图')
    return
  }
  let instruction = initialInstruction
  let selectedImagePath: string | undefined

  for (;;) {
    const request = await new IllustrationEditModal(
      plugin,
      images,
      instruction,
      selectedImagePath,
    ).result
    if (!request) return
    instruction = request.instruction
    selectedImagePath = request.image.file.path

    const working = new Notice('🎨 正在生成修改版…', 0)
    let imageUrl = ''
    try {
      const imageDataUrl = await imageFileToReferenceDataUrl(plugin, request.image.file)
      const characterReferenceImageDataUrl = await configuredIllustrationCharacterReference(plugin)
      const article = prepareWechatArticle(note.text).body
      const data = await callImageApi<{ imageUrl?: string }>(
        plugin,
        ARTICLE_ILLUSTRATION_API,
        {
          article: clip(article, 20_000, '文章'),
          mode: 'edit',
          characterReferenceImageDataUrl,
          edit: {
            imageDataUrl,
            instruction: request.instruction,
            exactText: request.exactText,
            referenceImages: request.referenceImages,
          },
        },
      )
      imageUrl = data.imageUrl ?? ''
      if (!imageUrl) throw new Error('服务端没有返回修改后的图片')
    } catch (error) {
      new Notice(`❌ 修改配图:${imageFailureMessage(error instanceof Error ? error.message : String(error))}`, 10000)
      return
    } finally {
      working.hide()
    }

    const decision = await new IllustrationEditPreviewModal(
      plugin.app,
      plugin.app.vault.getResourcePath(request.image.file),
      imageUrl,
    ).result
    if (decision === 'retry') continue
    if (decision !== 'replace') {
      new Notice('已保留原图，当前笔记没有改变')
      return
    }

    try {
      const originalBinary = await plugin.app.vault.readBinary(request.image.file)
      const modifiedBinary = await fetchImageBinary(imageUrl)
      if (request.image.file.extension.toLowerCase() === 'png') {
        const parent = request.image.file.parent?.path ?? ''
        const backupPath = uniqueVaultPath(
          plugin,
          normalizePath(
            `${parent ? `${parent}/` : ''}${request.image.file.basename}_修改前_${timestampForFilename()}.png`,
          ),
        )
        await plugin.app.vault.createBinary(backupPath, originalBinary)
        await plugin.app.vault.modifyBinary(request.image.file, modifiedBinary)
        new Notice(`✅ 已替换「${request.image.file.name}」\n原图备份:${backupPath}`, 10000)
      } else {
        const parent = request.image.file.parent?.path ?? ''
        const newPath = uniqueVaultPath(
          plugin,
          normalizePath(`${parent ? `${parent}/` : ''}${request.image.file.basename}_修改版.png`),
        )
        await plugin.app.vault.createBinary(newPath, modifiedBinary)
        await plugin.app.vault.process(note.file, (content) => {
          let out = content
          for (const target of request.image.linkTargets) out = out.split(target).join(newPath)
          return out
        })
        new Notice(`✅ 已确认修改版并替换文章引用:${newPath}`, 10000)
      }
      return
    } catch (error) {
      new Notice(`❌ 替换配图:${error instanceof Error ? error.message : String(error)}`, 10000)
      return
    }
  }
}

// ── 对话面板通用 AI 生图 ─────────────────────────────

export async function generateAiImage(
  plugin: AiLinziPlugin,
  instruction: string,
  ratio: AiImageRatio,
  referenceImages: string[] = [],
  sessionId?: string,
  editPreviousImage = false,
  preserveOriginalRatio = false,
  inheritStyle = false,
  signal?: AbortSignal,
): Promise<{ imageUrl: string; ratio: AiImageRatio }> {
  const data = await callImageApi<{ imageUrl?: string; ratio?: AiImageRatio }>(
    plugin,
    AI_IMAGE_API,
    {
      instruction: instruction.trim(),
      ratio,
      referenceImages: referenceImages.slice(0, 3),
      sessionId,
      editPreviousImage,
      preserveOriginalRatio,
      inheritStyle,
    },
    undefined,
    signal,
  )
  if (!data.imageUrl) throw new Error('服务端没有返回图片')
  return { imageUrl: data.imageUrl, ratio: data.ratio ?? ratio }
}

export async function saveAiImageToVault(
  plugin: AiLinziPlugin,
  imageUrl: string,
  instruction: string,
): Promise<string> {
  const folder = normalizePath(`${plugin.settings.outputFolder || 'AI霖子输出'}/AI生图`)
  await ensureFolder(plugin, folder)
  const title = sanitizeTitle(instruction).slice(0, 32) || 'AI生图'
  const path = uniqueVaultPath(
    plugin,
    normalizePath(`${folder}/${today()}_${timestampForFilename()}_${title}.png`),
  )
  await plugin.app.vault.createBinary(path, await fetchImageBinary(imageUrl))
  return path
}

export async function insertSavedAiImageIntoCurrentNote(
  plugin: AiLinziPlugin,
  path: string,
): Promise<void> {
  const image = plugin.app.vault.getAbstractFileByPath(path)
  if (!(image instanceof TFile)) throw new Error('对话中的图片已经移动或不存在')
  const file = plugin.rememberCurrentMarkdownFile()
  if (!file) throw new Error('请先打开一篇笔记再插入图片')
  const markdownView = plugin.app.workspace
    .getLeavesOfType('markdown')
    .map((leaf) => leaf.view)
    .find(
      (view): view is MarkdownView =>
        view instanceof MarkdownView && view.file?.path === file.path,
    )
  const embed = `![[${path}]]`
  if (markdownView) markdownView.editor.replaceSelection(`\n${embed}\n`)
  else await plugin.app.vault.process(file, (content) => `${content.trimEnd()}\n\n${embed}\n`)
}

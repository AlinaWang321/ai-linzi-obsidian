import { execFile } from 'child_process'
import { createHash } from 'crypto'
import { promises as fs } from 'fs'
import { homedir, tmpdir } from 'os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'path'
import {
  FileSystemAdapter,
  FuzzySuggestModal,
  Modal,
  Notice,
  Setting,
  TFile,
  normalizePath,
  requestUrl,
  type App,
} from 'obsidian'
import {
  ARTICLE_VIDEO_HORIZONTAL_BRAND,
  ARTICLE_VIDEO_HYPERFRAMES_MIN_VERSION,
  ARTICLE_VIDEO_NODE_MIN_MAJOR,
  ARTICLE_VIDEO_SCENE_TYPE_LABELS,
  ARTICLE_VIDEO_SOURCE_MAX_CHARS,
  articleVideoDisplayName,
  articleVideoHorizontalChapters,
  articleVideoHorizontalNumberLayout,
  articleVideoVerticalNumberLayout,
  applyArticleVideoPronunciations,
  articleVideoPlatform,
  articleVideoDurationFromText,
  explicitArticleVideoDurationFromText,
  isArticleVideoSourceExtension,
  mergeArticleVideoPronunciationOverrides,
  parseArticleVideoStoryboard,
  safeArticleVideoName,
  type ArticleVideoDuration,
  type ArticleVideoFormat,
  type ArticleVideoLaunchOptions,
  type ArticleVideoPronunciationOverride,
  type ArticleVideoScene,
  type ArticleVideoReviewState,
  type ArticleVideoFishModel,
  type ArticleVideoSetupState,
  type ArticleVideoStoryboard,
  type ArticleVideoVoiceProvider,
} from './article-video-core'
import { stripFrontmatter } from './article-format'
import { readLocalDocumentText } from './long-document'
import {
  articleVideoProcessFailureDetail,
  hasValidLocalSpeechSize,
  macSayAttempts,
  macSpeechFallbackInvocation,
  windowsSpeechInvocation,
} from './article-video-process'

const PROCESS_OUTPUT_LIMIT = 12 * 1024 * 1024

export interface ArticleVideoPluginHost {
  app: App
  settings: {
    outputFolder: string
    articleVideoFishVoiceId: string
    articleVideoFishModel: ArticleVideoFishModel
  }
  rememberCurrentMarkdownFile(): TFile | null
  getFishAudioApiKey(): string
  setFishAudioApiKey(value: string): Promise<void>
  saveSettings(): Promise<void>
  apiText(path: string, body: unknown, signal?: AbortSignal): Promise<string>
  reportSkillStatus(text: string, replaceId?: string): string | undefined
}

interface CommandInfo {
  ok: boolean
  command?: string
  argsPrefix?: string[]
  version?: string
}

export interface ArticleVideoEnvironmentReport {
  ok: boolean
  node: CommandInfo
  ffmpeg: CommandInfo
  ffprobe: CommandInfo
  hyperframes: CommandInfo
  chrome: CommandInfo
  missing: Array<'node' | 'ffmpeg' | 'hyperframes'>
}

interface ArticleVideoRunOptions {
  format: ArticleVideoFormat
  draftTarget: ArticleVideoDuration
  storyboard: ArticleVideoStoryboard
  voiceProvider: ArticleVideoVoiceProvider
  apiKey?: string
  voiceId?: string
  model: ArticleVideoFishModel
  pronunciations: ArticleVideoPronunciationOverride[]
}

export interface ArticleVideoDraftRequest extends ArticleVideoLaunchOptions {
  sourcePath: string
  sourceName: string
  sourceHash: string
  draftTarget: ArticleVideoDuration
}

export type ArticleVideoGenerationResult =
  | { status: 'setup-required'; setup: ArticleVideoSetupState }
  | { status: 'complete'; outputPath: string }

interface ProcessResult {
  stdout: string
  stderr: string
}

interface WorkflowRecord {
  version: 2 | 3
  format?: ArticleVideoFormat
  sourcePath: string
  sourceHash: string
  requestedDuration: ArticleVideoDuration
  voiceProvider: ArticleVideoVoiceProvider
  voiceConfigHash: string
  stage: 'storyboard' | 'narration' | 'build' | 'render' | 'complete' | 'failed'
  updatedAt: string
  output?: string
  error?: string
}

interface NarrationTimeline {
  totalDuration: number
  scenes: Array<{ id: string; start: number; duration: number; end: number }>
}

function commandCandidates(name: 'node' | 'ffmpeg' | 'ffprobe'): string[] {
  const executable = process.platform === 'win32' ? `${name}.exe` : name
  const candidates: string[] = []
  if (process.platform === 'darwin') {
    candidates.push(`/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`)
  }
  if (process.platform === 'win32' && name === 'node') {
    const root = process.env.ProgramFiles
    if (root) candidates.push(join(root, 'nodejs', 'node.exe'))
  }
  if (process.platform === 'win32' && (name === 'ffmpeg' || name === 'ffprobe')) {
    const localAppData = process.env.LOCALAPPDATA
    if (localAppData) {
      candidates.push(
        join(localAppData, 'Microsoft', 'WinGet', 'Links', `${name}.exe`),
        join(localAppData, 'Microsoft', 'WindowsApps', `${name}.exe`),
      )
    }
  }
  // 包管理器安装路径优先，避免系统 PATH 里残留的旧 Node.js 抢先命中。
  candidates.push(executable)
  return [...new Set(candidates)]
}

function safeProcessEnvironment(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const key of [
    'PATH', 'Path', 'PATHEXT', 'HOME', 'USERPROFILE', 'TMPDIR', 'TEMP', 'TMP',
    'SystemRoot', 'WINDIR', 'LANG', 'LC_ALL',
  ]) {
    if (process.env[key] !== undefined) env[key] = process.env[key]
  }
  return { ...env, ...extra }
}

function runProcess(
  command: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
  extraEnvironment: NodeJS.ProcessEnv = {},
): Promise<ProcessResult> {
  return new Promise((resolvePromise, reject) => {
    execFile(command, args, {
      cwd,
      env: safeProcessEnvironment(extraEnvironment),
      timeout: timeoutMs,
      maxBuffer: PROCESS_OUTPUT_LIMIT,
      windowsHide: true,
      shell: false,
      encoding: 'utf8',
    }, (error, stdout, stderr) => {
      const processError = error
      if (processError) {
        const detail = articleVideoProcessFailureDetail(stdout, stderr, processError.message)
        const message = processError.killed
          ? `本机步骤超时：${basename(command)}`
          : `${basename(command)} 执行失败${detail ? `：${detail}` : ''}`
        reject(Object.assign(new Error(message), { code: processError.code }))
        return
      }
      resolvePromise({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
    })
  })
}

async function probeCommand(
  name: 'node' | 'ffmpeg' | 'ffprobe',
): Promise<CommandInfo> {
  const args = name === 'ffmpeg' || name === 'ffprobe' ? ['-version'] : ['--version']
  for (const command of commandCandidates(name)) {
    try {
      const result = await runProcess(command, args, process.cwd(), 8_000)
      const version = `${result.stdout || result.stderr}`.trim().split('\n')[0]
      return { ok: true, command, version }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (code !== 'ENOENT') continue
    }
  }
  return { ok: false }
}

function numericVersion(value: string | undefined): [number, number, number] | undefined {
  const match = value?.match(/(?:^|\D)(\d+)\.(\d+)\.(\d+)(?:\D|$)/u)
  if (!match) return undefined
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function versionAtLeast(value: string | undefined, minimum: string): boolean {
  const current = numericVersion(value)
  const required = numericVersion(minimum)
  if (!current || !required) return false
  for (let index = 0; index < 3; index += 1) {
    if (current[index] > required[index]) return true
    if (current[index] < required[index]) return false
  }
  return true
}

function hyperframesBinPath(pkg: { bin?: string | Record<string, string> }): string | undefined {
  if (typeof pkg.bin === 'string') return pkg.bin
  if (!pkg.bin || typeof pkg.bin !== 'object') return undefined
  return pkg.bin.hyperframes ?? Object.values(pkg.bin)[0]
}

async function installedHyperframesPackage(
  nodeCommand: string | undefined,
): Promise<CommandInfo | undefined> {
  if (!nodeCommand) return undefined
  const roots = new Set<string>()
  if (process.platform === 'win32') {
    for (const prefix of [process.env.APPDATA && join(process.env.APPDATA, 'npm'), process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'npm')]) {
      if (prefix) roots.add(join(prefix, 'node_modules', 'hyperframes'))
    }
    const windowsPath = process.env.Path ?? process.env.PATH ?? ''
    for (const prefix of windowsPath.split(';').filter(Boolean)) {
      roots.add(join(prefix, 'node_modules', 'hyperframes'))
    }
  } else {
    roots.add(join(homedir(), '.npm-global', 'lib', 'node_modules', 'hyperframes'))
    roots.add('/opt/homebrew/lib/node_modules/hyperframes')
    roots.add('/usr/local/lib/node_modules/hyperframes')
  }
  for (const root of roots) {
    try {
      const pkg = JSON.parse(await fs.readFile(join(root, 'package.json'), 'utf8')) as {
        version?: string
        bin?: string | Record<string, string>
      }
      const bin = hyperframesBinPath(pkg)
      if (!bin) continue
      const script = resolve(root, bin)
      await fs.access(script)
      if (!versionAtLeast(pkg.version, ARTICLE_VIDEO_HYPERFRAMES_MIN_VERSION)) {
        return {
          ok: false,
          command: nodeCommand,
          argsPrefix: [script],
          version: `${pkg.version ?? '未知版本'}（需要 ${ARTICLE_VIDEO_HYPERFRAMES_MIN_VERSION}+）`,
        }
      }
      return {
        ok: true,
        command: nodeCommand,
        argsPrefix: [script],
        version: pkg.version ?? ARTICLE_VIDEO_HYPERFRAMES_MIN_VERSION,
      }
    } catch {
      // 继续看下一个 npm 全局目录。
    }
  }
  return undefined
}

async function cachedHyperframes(nodeCommand: string | undefined): Promise<CommandInfo | undefined> {
  if (!nodeCommand) return undefined
  const root = join(homedir(), '.npm', '_npx')
  try {
    for (const entry of await fs.readdir(root)) {
      const packageRoot = join(root, entry, 'node_modules', 'hyperframes')
      const packagePath = join(packageRoot, 'package.json')
      try {
        const pkg = JSON.parse(await fs.readFile(packagePath, 'utf8')) as {
          version?: string
          bin?: string | Record<string, string>
        }
        const bin = hyperframesBinPath(pkg)
        if (!bin) continue
        const script = resolve(packageRoot, bin)
        await fs.access(script)
        if (versionAtLeast(pkg.version, ARTICLE_VIDEO_HYPERFRAMES_MIN_VERSION)) {
          return {
            ok: true,
            command: nodeCommand,
            argsPrefix: [script],
            version: pkg.version ?? ARTICLE_VIDEO_HYPERFRAMES_MIN_VERSION,
          }
        }
      } catch {
        // 继续看下一条 npx 缓存。
      }
    }
  } catch {
    return undefined
  }
  return undefined
}

async function detectChrome(): Promise<CommandInfo> {
  const candidates = process.platform === 'darwin'
    ? [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
      ]
    : process.platform === 'win32'
      ? [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        ]
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  for (const candidate of candidates) {
    try {
      await fs.access(candidate)
      return { ok: true, command: candidate, version: '已找到' }
    } catch {
      // 继续。
    }
  }
  return { ok: false, version: '未在常见位置找到（HyperFrames 可使用自带浏览器）' }
}

async function detectHyperframes(nodeCommand: string | undefined): Promise<CommandInfo> {
  const installed = await installedHyperframesPackage(nodeCommand)
  if (installed?.ok) return installed
  const executable = process.platform === 'win32' ? 'hyperframes.cmd' : 'hyperframes'
  const candidates = [
    ...(process.platform === 'darwin'
      ? [
          `/opt/homebrew/bin/${executable}`,
          `/usr/local/bin/${executable}`,
          join(homedir(), '.npm-global', 'bin', executable),
        ]
      : []),
    executable,
  ]
  let outdated: CommandInfo | undefined
  for (const command of process.platform === 'win32' ? [] : [...new Set(candidates)]) {
    try {
      const result = await runProcess(command, ['--version'], process.cwd(), 8_000)
      const version = result.stdout.trim().split('\n')[0] || result.stderr.trim().split('\n')[0] || '已安装'
      if (versionAtLeast(version, ARTICLE_VIDEO_HYPERFRAMES_MIN_VERSION)) {
        return { ok: true, command, version }
      }
      outdated ??= {
        ok: false,
        command,
        version: `${version}（需要 ${ARTICLE_VIDEO_HYPERFRAMES_MIN_VERSION}+）`,
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') continue
    }
  }
  const cached = await cachedHyperframes(nodeCommand)
  return cached
    ?? installed
    ?? outdated
    ?? { ok: false, version: '未安装' }
}

export async function detectArticleVideoEnvironment(): Promise<ArticleVideoEnvironmentReport> {
  const [node, ffmpeg, ffprobe, chrome] = await Promise.all([
    probeCommand('node'),
    probeCommand('ffmpeg'),
    probeCommand('ffprobe'),
    detectChrome(),
  ])
  const hyperframes = await detectHyperframes(node.command)
  const major = Number(node.version?.match(/v?(\d+)/u)?.[1] ?? 0)
  node.ok = node.ok && major >= ARTICLE_VIDEO_NODE_MIN_MAJOR
  const missing: Array<'node' | 'ffmpeg' | 'hyperframes'> = []
  if (!node.ok) missing.push('node')
  if (!ffmpeg.ok || !ffprobe.ok) missing.push('ffmpeg')
  if (!hyperframes.ok) missing.push('hyperframes')
  return {
    ok: node.ok && ffmpeg.ok && ffprobe.ok && hyperframes.ok,
    node,
    ffmpeg,
    ffprobe,
    hyperframes,
    chrome,
    missing,
  }
}

function storyboardFingerprint(storyboard: ArticleVideoStoryboard): string {
  return createHash('sha256').update(JSON.stringify(storyboard)).digest('hex')
}

class ArticleVideoSourceModal extends FuzzySuggestModal<TFile> {
  private submitted = false
  private resolvePromise: (file: TFile | null) => void = () => undefined
  readonly result = new Promise<TFile | null>((resolvePromise) => {
    this.resolvePromise = resolvePromise
  })

  constructor(app: App, private readonly files: TFile[], private readonly format: ArticleVideoFormat) {
    super(app)
    this.limit = 80
    this.emptyStateText = '没有找到可处理的 MD、TXT、PDF 或 DOCX 文章'
    this.setPlaceholder('输入文件名或 Vault 路径搜索文章')
    this.setInstructions([
      { command: '↑↓', purpose: '选择' },
      { command: '↵', purpose: '确认' },
      { command: 'esc', purpose: '取消' },
    ])
    this.open()
  }

  onOpen(): void {
    void super.onOpen()
    this.titleEl.setText(`${articleVideoDisplayName(this.format)} · 选择一篇文章`)
  }

  getItems(): TFile[] {
    return this.files
  }

  getItemText(file: TFile): string {
    return `${file.basename} ${file.extension.toLocaleUpperCase()} ${file.path}`
  }

  renderSuggestion(match: { item: TFile }, element: HTMLElement): void {
    const file = match.item
    element.createDiv({
      text: `${file.basename} · ${file.extension.toLocaleUpperCase()}`,
      cls: 'ai-linzi-transcript-source-name',
    })
    element.createEl('small', { text: file.path, cls: 'ai-linzi-transcript-source-path' })
  }

  selectSuggestion(match: { item: TFile }, evt: MouseEvent | KeyboardEvent): void {
    this.submitted = true
    this.resolvePromise(match.item)
    super.selectSuggestion(match as never, evt)
  }

  onChooseItem(file: TFile): void {
    this.submitted = true
    this.resolvePromise(file)
  }

  onClose(): void {
    super.onClose()
    window.setTimeout(() => {
      if (!this.submitted) this.resolvePromise(null)
    }, 0)
  }
}

async function articleVideoSourceText(plugin: ArticleVideoPluginHost, file: TFile): Promise<string> {
  const result = await readLocalDocumentText(
    plugin.app,
    file,
    ARTICLE_VIDEO_SOURCE_MAX_CHARS,
    'skill',
  )
  const sourceText = file.extension.toLocaleLowerCase() === 'md'
    ? stripFrontmatter(result.text).trim()
    : result.text.trim()
  if (sourceText.length < 100) {
    throw new Error(`《${file.name}》内容太少，至少需要 100 字才能生成短视频。`)
  }
  return sourceText
}

async function selectArticleVideoSource(
  plugin: ArticleVideoPluginHost,
  format: ArticleVideoFormat,
): Promise<{ file: TFile; text: string } | null> {
  const activePath = plugin.app.workspace.getActiveFile()?.path
  const files = plugin.app.vault.getFiles()
    .filter((file) => isArticleVideoSourceExtension(file.extension))
    .sort((left, right) => {
      if (left.path === activePath) return -1
      if (right.path === activePath) return 1
      return left.path.localeCompare(right.path, 'zh-CN')
    })
  if (files.length === 0) {
    throw new Error('Vault 中没有可处理的 MD、TXT、PDF 或 DOCX 文章。')
  }
  const file = await new ArticleVideoSourceModal(plugin.app, files, format).result
  if (!file) return null
  return { file, text: await articleVideoSourceText(plugin, file) }
}

class ArticleVideoSetupModal extends Modal {
  private resolvePromise: (value: ArticleVideoLaunchOptions | null) => void = () => undefined
  private submitted = false
  private readonly options: ArticleVideoLaunchOptions
  private enteredApiKey = ''
  private readonly hasStoredFishKey: boolean
  private storedVoiceId: string
  private fishSettingsEl?: HTMLElement
  readonly result: Promise<ArticleVideoLaunchOptions | null>

  constructor(
    app: App,
    private readonly sourceName: string,
    defaults: ArticleVideoLaunchOptions,
    private readonly plugin: ArticleVideoPluginHost,
  ) {
    super(app)
    this.options = { ...defaults }
    this.hasStoredFishKey = Boolean(plugin.getFishAudioApiKey())
    this.storedVoiceId = plugin.settings.articleVideoFishVoiceId.trim()
    this.result = new Promise((resolvePromise) => { this.resolvePromise = resolvePromise })
  }

  private refreshFishSettings(): void {
    if (this.fishSettingsEl) this.fishSettingsEl.toggle(this.options.voiceProvider === 'fish')
  }

  onOpen(): void {
    const { contentEl } = this
    contentEl.empty()
    this.modalEl.addClass('ai-linzi-article-video-setup-modal')
    contentEl.createEl('h2', { text: articleVideoDisplayName(this.options.format) })
    contentEl.createEl('p', {
      text: `已锁定所选文章《${this.sourceName}》。确认下面 4 项后，完整脚本会直接出现在主对话；这里不编辑第几幕。`,
      cls: 'setting-item-description',
    })

    new Setting(contentEl)
      .setName('短视频名字')
      .setDesc('只用于本机项目文件夹，系统已经按文章标题预填。')
      .addText((input) => {
        input.inputEl.maxLength = 48
        input.setValue(this.options.projectName)
          .onChange((value) => { this.options.projectName = value.trim() })
      })

    new Setting(contentEl)
      .setName('视频标题')
      .setDesc('会显示在成片底部；不加 Article to Video 或 AI霖子水印。')
      .addText((input) => {
        input.inputEl.maxLength = 40
        input.setValue(this.options.videoTitle)
          .onChange((value) => { this.options.videoTitle = value.trim() })
      })

    new Setting(contentEl)
      .setName('视频主题')
      .setDesc('告诉 AI 这条视频最想讲透什么；脚本事实仍只来自所选文章。')
      .addTextArea((input) => {
        input.inputEl.rows = 3
        input.inputEl.maxLength = 160
        input.setValue(this.options.theme)
          .onChange((value) => { this.options.theme = value.trim() })
      })

    new Setting(contentEl)
      .setName('配音方式')
      .setDesc('没有 Fish Audio API 时，直接使用电脑自带的免费配音。')
      .addDropdown((dropdown) => dropdown
        .addOption('local', '本机免费配音（默认，无需 API）')
        .addOption('fish', 'Fish Audio（音质更好，需要 API）')
        .setValue(this.options.voiceProvider)
        .onChange((value) => {
          this.options.voiceProvider = value === 'fish' ? 'fish' : 'local'
          this.refreshFishSettings()
        }))

    this.fishSettingsEl = contentEl.createDiv({ cls: 'ai-linzi-article-video-fish-settings' })
    new Setting(this.fishSettingsEl)
      .setName('Fish Audio API Key')
      .setDesc(this.hasStoredFishKey
        ? '当前设备已有安全配置；留空即可继续使用，输入新值会替换。'
        : '只保存在当前设备 SecretStorage，不进入文章、脚本、日志或 AI 对话。')
      .addText((input) => {
        input.inputEl.type = 'password'
        input.inputEl.autocomplete = 'off'
        input.setPlaceholder(this.hasStoredFishKey ? '已安全配置（无需重复填写）' : '粘贴自己的 Fish Audio API Key')
          .onChange((value) => { this.enteredApiKey = value.trim() })
      })
    new Setting(this.fishSettingsEl)
      .setName('Fish Audio 音色 ID')
      .setDesc('使用自己的声音、公开声音或已获得授权的声音。')
      .addText((input) => input
        .setPlaceholder('Fish Audio voice / reference ID')
        .setValue(this.storedVoiceId)
        .onChange((value) => { this.storedVoiceId = value.trim() }))
    this.refreshFishSettings()

    contentEl.createEl('p', {
      text: '下一步只生成脚本到主对话，不会立即配音、安装环境或渲染视频。脚本确认后才连续完成后续步骤。',
      cls: 'setting-item-description',
    })

    new Setting(contentEl)
      .addButton((button) => button.setButtonText('取消').onClick(() => this.close()))
      .addButton((button) => {
        button.setCta().setButtonText('确认，生成脚本')
        button.onClick(async () => {
          this.options.projectName = safeArticleVideoName(this.options.projectName)
          this.options.videoTitle = this.options.videoTitle.trim().slice(0, 40)
          this.options.theme = this.options.theme.trim().slice(0, 160)
          if (!this.options.projectName || !this.options.videoTitle || !this.options.theme) {
            new Notice('请确认短视频名字、视频标题和主题。系统已经预填，通常不需要重新写。', 7000)
            return
          }
          if (this.options.voiceProvider === 'fish' && !this.hasStoredFishKey && !this.enteredApiKey) {
            new Notice('选择 Fish Audio 时需要填写自己的 API Key；也可以改选“本机免费配音”。', 7000)
            return
          }
          if (this.options.voiceProvider === 'fish' && !this.storedVoiceId) {
            new Notice('选择 Fish Audio 时还需要填写音色 ID；也可以改选“本机免费配音”。', 7000)
            return
          }
          if (this.enteredApiKey) await this.plugin.setFishAudioApiKey(this.enteredApiKey)
          if (this.options.voiceProvider === 'fish') {
            this.plugin.settings.articleVideoFishVoiceId = this.storedVoiceId
            await this.plugin.saveSettings()
          }
          this.submitted = true
          this.resolvePromise({ ...this.options })
          this.close()
        })
      })
  }

  onClose(): void {
    this.contentEl.empty()
    if (!this.submitted) this.resolvePromise(null)
  }
}

function dateStamp(date = new Date()): string {
  const pad = (value: number) => `${value}`.padStart(2, '0')
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`
}

function vaultBasePath(plugin: ArticleVideoPluginHost): string {
  const adapter = plugin.app.vault.adapter
  if (!(adapter instanceof FileSystemAdapter)) {
    throw new Error('文章转短视频只支持桌面端本地 Vault。')
  }
  return adapter.getBasePath()
}

function articleVideoOutputRoot(plugin: ArticleVideoPluginHost): string {
  const base = vaultBasePath(plugin)
  const outputFolder = normalizePath(plugin.settings.outputFolder || 'AI霖子输出')
    .replace(/^\/+|\/+$/gu, '')
  const root = resolve(base, outputFolder, '文章转短视频')
  const relativeRoot = relative(base, root)
  if (
    !outputFolder ||
    outputFolder.split('/').some((part) => !part || part === '..' || part.startsWith('.')) ||
    !relativeRoot ||
    relativeRoot === '..' ||
    relativeRoot.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) ||
    isAbsolute(relativeRoot)
  ) {
    throw new Error('“AI霖子输出文件夹”设置不安全，请改为 Vault 内的普通相对路径。')
  }
  return root
}

async function uniqueProjectPath(plugin: ArticleVideoPluginHost, title: string): Promise<string> {
  const root = articleVideoOutputRoot(plugin)
  await fs.mkdir(root, { recursive: true })
  const stem = `${dateStamp()}_${safeArticleVideoName(title)}`
  for (let suffix = 0; suffix < 100; suffix += 1) {
    const candidate = join(root, suffix === 0 ? stem : `${stem}_${String(suffix + 1).padStart(2, '0')}`)
    try {
      await fs.access(candidate)
    } catch {
      return candidate
    }
  }
  throw new Error('今天的同名视频项目过多，请稍后换一个标题再试。')
}

async function writeWorkflow(project: string, record: WorkflowRecord): Promise<void> {
  await fs.mkdir(project, { recursive: true })
  await fs.writeFile(join(project, 'workflow.json'), `${JSON.stringify(record, null, 2)}\n`, 'utf8')
}

function projectVaultPath(plugin: ArticleVideoPluginHost, project: string): string {
  return normalizePath(relative(vaultBasePath(plugin), project).replaceAll('\\', '/'))
}

async function findResumableProject(
  plugin: ArticleVideoPluginHost,
  sourcePath: string,
  sourceHash: string,
  requestedDuration: ArticleVideoDuration,
  voiceProvider: ArticleVideoVoiceProvider,
  voiceConfigHash: string,
  format: ArticleVideoFormat,
): Promise<{ project: string; storyboard: ArticleVideoStoryboard; timings: NarrationTimeline } | null> {
  const root = articleVideoOutputRoot(plugin)
  let entries
  try {
    entries = await fs.readdir(root, { withFileTypes: true })
  } catch {
    return null
  }
  const directories = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort().reverse()
  for (const name of directories) {
    const project = join(root, name)
    try {
      const workflow = JSON.parse(await fs.readFile(join(project, 'workflow.json'), 'utf8')) as WorkflowRecord
      const workflowFormat: ArticleVideoFormat = workflow.format ?? 'vertical'
      if (
        ![2, 3].includes(workflow.version) ||
        workflowFormat !== format ||
        workflow.stage === 'complete' ||
        workflow.sourcePath !== sourcePath ||
        workflow.sourceHash !== sourceHash ||
        workflow.requestedDuration !== requestedDuration ||
        workflow.voiceProvider !== voiceProvider ||
        workflow.voiceConfigHash !== voiceConfigHash
      ) continue
      const storyboard = parseArticleVideoStoryboard(
        await fs.readFile(join(project, 'storyboard.json'), 'utf8'),
        requestedDuration,
      )
      if (!storyboard) continue
      const timings = JSON.parse(await fs.readFile(join(project, 'timings.json'), 'utf8')) as NarrationTimeline
      if (
        !Number.isFinite(timings.totalDuration) ||
        timings.totalDuration <= 0 ||
        !Array.isArray(timings.scenes) ||
        timings.scenes.length !== storyboard.scenes.length ||
        timings.scenes.some((scene) => !Number.isFinite(scene.start) || !Number.isFinite(scene.duration) || scene.duration <= 0)
      ) continue
      await fs.access(join(project, 'audio', 'narration.wav'))
      return { project, storyboard, timings }
    } catch {
      // 这不是可无损续跑的项目，继续检查下一个；绝不猜测或覆盖。
    }
  }
  return null
}

async function fishSpeech(
  text: string,
  output: string,
  options: ArticleVideoRunOptions,
): Promise<void> {
  if (!options.apiKey || !options.voiceId) throw new Error('Fish Audio 配置不完整，请重新选择配音方式。')
  let lastError = 'Fish Audio 请求失败'
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await requestUrl({
        url: 'https://api.fish.audio/v1/tts',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          'Content-Type': 'application/json',
          model: options.model,
        },
        body: JSON.stringify({
          text,
          reference_id: options.voiceId,
          format: 'wav',
          normalize: true,
          latency: 'normal',
          prosody: { speed: 1, volume: 0 },
        }),
        throw: false,
      })
      if (response.status >= 200 && response.status < 300) {
        await fs.writeFile(output, Buffer.from(response.arrayBuffer))
        return
      }
      lastError = `Fish Audio 请求失败（HTTP ${response.status}）：${response.text.slice(0, 500)}`
      if (response.status < 500) break
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
    await new Promise((resolvePromise) => window.setTimeout(resolvePromise, 1_500))
  }
  throw new Error(lastError)
}

async function macChineseVoice(project: string): Promise<string | undefined> {
  try {
    const result = await runProcess('/usr/bin/say', ['-v', '?'], project, 10_000)
    const voices = result.stdout.split(/\r?\n/gu)
      .map((line) => /^(.+?)\s+(zh_(?:CN|TW|HK))\s+#/u.exec(line.trim()))
      .filter((match): match is RegExpExecArray => Boolean(match))
    // Tingting is the long-standing system Mandarin voice and is more reliable
    // for file export than some of the newer novelty voices listed first.
    const preferred = voices.find((match) => match[1]?.trim() === 'Tingting')
      ?? voices.find((match) => match[2] === 'zh_CN')
      ?? voices[0]
    return preferred?.[1]?.trim()
  } catch {
    return undefined
  }
}

async function localSpeech(
  text: string,
  output: string,
  project: string,
  index: number,
): Promise<void> {
  const nonce = `${process.pid}-${Date.now()}-${index}`
  const textFile = join(tmpdir(), `ai-linzi-local-voice-${nonce}.txt`)
  const temporaryAudio = join(tmpdir(), `ai-linzi-local-voice-${nonce}.${process.platform === 'win32' ? 'wav' : 'aiff'}`)
  await fs.writeFile(textFile, text, 'utf8')
  const assertValidAudio = async (filePath: string): Promise<void> => {
    const file = await fs.stat(filePath)
    if (!hasValidLocalSpeechSize(file.size)) {
      throw new Error('系统配音没有写入有效音频。请确认电脑已安装可用的中文系统语音，或改用 Fish Audio。')
    }
  }
  try {
    if (process.platform === 'darwin') {
      const voice = await macChineseVoice(project)
      const attempts = macSayAttempts(voice, textFile, temporaryAudio)
      let lastError: unknown
      for (const args of attempts) {
        try {
          await fs.rm(temporaryAudio, { force: true })
          await runProcess('/usr/bin/say', args, tmpdir(), 120_000)
          await assertValidAudio(temporaryAudio)
          await fs.copyFile(temporaryAudio, output)
          return
        } catch (error) {
          lastError = error
        }
      }
      try {
        await fs.rm(temporaryAudio, { force: true })
        const fallback = macSpeechFallbackInvocation(textFile, temporaryAudio)
        await runProcess(fallback.command, fallback.args, tmpdir(), 120_000, fallback.environment ?? {})
        await assertValidAudio(temporaryAudio)
        await fs.copyFile(temporaryAudio, output)
        return
      } catch (error) {
        lastError = error
      }
      throw lastError instanceof Error ? lastError : new Error('macOS 系统配音失败')
    }
    if (process.platform === 'win32') {
      const invocation = windowsSpeechInvocation(textFile, temporaryAudio)
      await runProcess(
        invocation.command,
        invocation.args,
        tmpdir(),
        120_000,
        invocation.environment ?? {},
      )
      await assertValidAudio(temporaryAudio)
      await fs.copyFile(temporaryAudio, output)
      return
    }
    throw new Error('当前系统没有可用的本机免费配音。请改用 macOS、Windows，或在启动弹框选择 Fish Audio。')
  } finally {
    await Promise.allSettled([
      fs.rm(textFile, { force: true }),
      fs.rm(temporaryAudio, { force: true }),
    ])
  }
}

async function audioDuration(ffprobe: string, file: string, cwd: string): Promise<number> {
  const result = await runProcess(
    ffprobe,
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file],
    cwd,
    30_000,
  )
  const value = Number(result.stdout.trim())
  if (!Number.isFinite(value) || value <= 0) throw new Error(`无法测量配音时长：${basename(file)}`)
  return value
}

async function buildNarration(
  project: string,
  storyboard: ArticleVideoStoryboard,
  environment: ArticleVideoEnvironmentReport,
  options: ArticleVideoRunOptions,
  progress: (current: number, total: number) => void,
): Promise<NarrationTimeline> {
  const ffmpeg = environment.ffmpeg.command
  const ffprobe = environment.ffprobe.command
  if (!ffmpeg || !ffprobe) throw new Error('FFmpeg / FFprobe 路径丢失，请重新运行环境检测。')
  const audioDir = join(project, 'audio')
  const rawDir = join(audioDir, '.voice-parts')
  await fs.mkdir(rawDir, { recursive: true })
  const normalizedFiles: string[] = []
  const timings: Array<{ id: string; start: number; duration: number; end: number }> = []
  let cursor = 0
  for (let index = 0; index < storyboard.scenes.length; index += 1) {
    progress(index + 1, storyboard.scenes.length)
    const scene = storyboard.scenes[index]
    const spokenVoiceover = applyArticleVideoPronunciations(scene.voiceover, options.pronunciations)
    const prefix = `${String(index + 1).padStart(2, '0')}-${scene.id}`
    const raw = join(rawDir, `${prefix}.${options.voiceProvider === 'fish' || process.platform === 'win32' ? 'wav' : 'aiff'}`)
    const normalized = join(audioDir, `${prefix}.wav`)
    if (options.voiceProvider === 'fish') {
      await fishSpeech(spokenVoiceover, raw, options)
    } else {
      await localSpeech(spokenVoiceover, raw, project, index)
    }
    await runProcess(
      ffmpeg,
      ['-nostdin', '-y', '-i', raw, '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', normalized],
      project,
      90_000,
    )
    const duration = await audioDuration(ffprobe, normalized, project)
    timings.push({ id: scene.id, start: cursor, duration, end: cursor + duration })
    cursor += duration
    normalizedFiles.push(normalized)
  }
  const concatInputs = normalizedFiles.flatMap((file) => ['-i', file])
  await runProcess(
    ffmpeg,
    [
      '-nostdin', '-y', ...concatInputs,
      '-filter_complex', `concat=n=${normalizedFiles.length}:v=0:a=1[outa]`,
      '-map', '[outa]', '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le',
      join(audioDir, 'narration.wav'),
    ],
    project,
    180_000,
  )
  const result = { totalDuration: cursor, scenes: timings }
  await fs.writeFile(join(project, 'timings.json'), `${JSON.stringify(result, null, 2)}\n`, 'utf8')
  return result
}

function escapeHtml(value: unknown): string {
  const safeValue = typeof value === 'string'
    ? value
    : typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : ''
  return safeValue
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function sceneBody(scene: ArticleVideoScene): string {
  if (scene.type === 'number') {
    const numberLayout = articleVideoVerticalNumberLayout(scene.number ?? '')
    const unit = scene.unit ? `<small>${escapeHtml(scene.unit)}</small>` : ''
    return `<div class="number${numberLayout.wide ? ' number-wide' : ''}" style="--vertical-number-size:${numberLayout.fontSize}px">${escapeHtml(scene.number)}${unit}</div><h1>${escapeHtml(scene.headline)}</h1><p>${escapeHtml(scene.support)}</p>`
  }
  if (scene.type === 'comparison') {
    return `<h1>${escapeHtml(scene.headline)}</h1><div class="compare"><article><b>${escapeHtml(scene.left?.label)}</b><strong>${escapeHtml(scene.left?.value)}</strong></article><i>VS</i><article class="right"><b>${escapeHtml(scene.right?.label)}</b><strong>${escapeHtml(scene.right?.value)}</strong></article></div>`
  }
  if (scene.type === 'quote') {
    return `<div class="quote-mark">“</div><h1 class="quote">${escapeHtml(scene.headline)}</h1><p>${escapeHtml(scene.support)}</p>`
  }
  if (scene.items && scene.items.length > 0) {
    return `<h1>${escapeHtml(scene.headline)}</h1><p>${escapeHtml(scene.support)}</p><div class="items">${scene.items.map((entry, index) => `<article><span>${String(index + 1).padStart(2, '0')}</span><div><strong>${escapeHtml(entry.title)}</strong>${entry.detail ? `<small>${escapeHtml(entry.detail)}</small>` : ''}</div></article>`).join('')}</div>`
  }
  return `<div class="accent"></div><h1>${escapeHtml(scene.headline)}</h1><p>${escapeHtml(scene.support)}</p>`
}

function horizontalSceneBody(scene: ArticleVideoScene): string {
  const eyebrow = `<div class="eyebrow">${escapeHtml(scene.eyebrow ?? ARTICLE_VIDEO_SCENE_TYPE_LABELS[scene.type])}</div>`
  const support = scene.support ? `<p>${escapeHtml(scene.support)}</p>` : ''
  if (scene.type === 'number') {
    const numberLayout = articleVideoHorizontalNumberLayout(scene.number ?? '')
    return `${eyebrow}<div class="metric-stage"><div class="metric-rings" data-layout-allow-overflow><i></i><i></i><i></i></div><div class="capacity-meter" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><b></b></div><div class="number${numberLayout.wide ? ' number-wide' : ''}" style="--number-size:${numberLayout.fontSize}px">${escapeHtml(scene.number)}<small>${escapeHtml(scene.unit)}</small></div><div class="metric-copy"><h1>${escapeHtml(scene.headline)}</h1>${support}</div></div>`
  }
  if (scene.type === 'comparison') {
    return `${eyebrow}<h1>${escapeHtml(scene.headline)}</h1>${support}<div class="compare"><div class="balance-axis" aria-hidden="true"><b></b></div><article><b>${escapeHtml(scene.left?.label)}</b><strong>${escapeHtml(scene.left?.value)}</strong></article><i>VS</i><article class="right"><b>${escapeHtml(scene.right?.label)}</b><strong>${escapeHtml(scene.right?.value)}</strong></article></div>`
  }
  if (scene.type === 'quote') {
    return `${eyebrow}<div class="quote-stage"><div class="quote-mark">“</div><div><h1 class="quote">${escapeHtml(scene.headline)}</h1><div class="quote-beam" aria-hidden="true"><i></i></div>${support}</div></div>`
  }
  if (scene.type === 'flow' && scene.items) {
    return `${eyebrow}<h1>${escapeHtml(scene.headline)}</h1>${support}<div class="flow-stage"><div class="flow-pulse" aria-hidden="true"></div>${scene.items.map((entry, index) => `<article><span>${String(index + 1).padStart(2, '0')}</span><strong>${escapeHtml(entry.title)}</strong>${entry.detail ? `<small>${escapeHtml(entry.detail)}</small>` : ''}</article>${index < scene.items!.length - 1 ? '<i aria-hidden="true">→</i>' : ''}`).join('')}</div>`
  }
  if (scene.type === 'timeline' && scene.items) {
    return `${eyebrow}<h1>${escapeHtml(scene.headline)}</h1>${support}<div class="semantic-timeline"><div class="timeline-rail"></div><div class="timeline-cursor" aria-hidden="true"></div>${scene.items.map((entry, index) => `<article><span>${String(index + 1).padStart(2, '0')}</span><strong>${escapeHtml(entry.title)}</strong>${entry.detail ? `<small>${escapeHtml(entry.detail)}</small>` : ''}</article>`).join('')}</div>`
  }
  if (scene.type === 'steps' && scene.items) {
    return `${eyebrow}<h1>${escapeHtml(scene.headline)}</h1>${support}<div class="steps-stage"><div class="step-spark" aria-hidden="true"></div>${scene.items.map((entry, index) => `<article><span>${String(index + 1).padStart(2, '0')}</span><div><strong>${escapeHtml(entry.title)}</strong>${entry.detail ? `<small>${escapeHtml(entry.detail)}</small>` : ''}</div></article>`).join('')}</div>`
  }
  if (scene.type === 'summary' && scene.items) {
    if (scene.items.length === 2) {
      return `${eyebrow}<h1>${escapeHtml(scene.headline)}</h1>${support}<div class="fork-stage"><div class="fork-core"></div><div class="fork-pulse" aria-hidden="true"></div>${scene.items.map((entry, index) => `<article class="fork-${index + 1}"><span>路径 ${index + 1}</span><strong>${escapeHtml(entry.title)}</strong>${entry.detail ? `<small>${escapeHtml(entry.detail)}</small>` : ''}</article>`).join('')}</div>`
    }
    return `${eyebrow}<h1>${escapeHtml(scene.headline)}</h1>${support}<div class="summary-stage"><div class="summary-core" aria-hidden="true"></div>${scene.items.map((entry, index) => `<article><span>${String(index + 1).padStart(2, '0')}</span><strong>${escapeHtml(entry.title)}</strong>${entry.detail ? `<small>${escapeHtml(entry.detail)}</small>` : ''}</article>`).join('')}</div>`
  }
  return `<div class="hook-stage"><div class="hook-signal" data-layout-allow-overflow><i></i><i></i><i></i><b></b></div><div class="hook-copy">${eyebrow}<div class="accent"></div><h1>${escapeHtml(scene.headline)}</h1>${support}</div></div>`
}

function splitCaption(text: string, max = 18): string[] {
  const clauses = `${text}`.split(/(?<=[，。！？；：])/u).filter(Boolean)
  const chunks: string[] = []
  for (const clause of clauses) {
    let rest = clause.trim()
    while (rest.length > max) {
      chunks.push(rest.slice(0, max))
      rest = rest.slice(max)
    }
    if (rest) chunks.push(rest)
  }
  return chunks.length > 0 ? chunks : [text]
}

function srtTime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds * 1_000))
  const hours = Math.floor(total / 3_600_000)
  const minutes = Math.floor((total % 3_600_000) / 60_000)
  const secs = Math.floor((total % 60_000) / 1_000)
  const ms = total % 1_000
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`
}

export async function buildVerticalProjectHtml(
  project: string,
  storyboard: ArticleVideoStoryboard,
  timings: NarrationTimeline,
): Promise<void> {
  const captions: Array<{ text: string; start: number; end: number }> = []
  storyboard.scenes.forEach((scene, index) => {
    const timing = timings.scenes[index]
    const chunks = splitCaption(scene.voiceover)
    const weights = chunks.map((chunk) => Math.max(3, chunk.replace(/[，。！？；：]/gu, '').length))
    const totalWeight = weights.reduce((sum, value) => sum + value, 0)
    let cursor = timing.start
    chunks.forEach((chunk, part) => {
      const duration = timing.duration * weights[part] / totalWeight
      captions.push({ text: chunk, start: cursor, end: cursor + duration })
      cursor += duration
    })
  })
  const sceneHtml = storyboard.scenes.map((scene, index) => {
    const timing = timings.scenes[index]
    return `<section id="scene-${index + 1}" class="clip scene scene-${scene.type}" data-start="${timing.start.toFixed(3)}" data-duration="${timing.duration.toFixed(3)}" data-track-index="1"><div class="grid"></div><header><b>${String(index + 1).padStart(2, '0')} / ${String(storyboard.scenes.length).padStart(2, '0')}</b></header><main>${sceneBody(scene)}</main><footer><span>${escapeHtml(storyboard.title)}</span></footer></section>`
  }).join('\n')
  const captionHtml = captions.map((caption, index) => `<div id="caption-${index + 1}" class="clip caption" data-start="${caption.start.toFixed(3)}" data-duration="${Math.max(0.2, caption.end - caption.start - 0.02).toFixed(3)}" data-track-index="2"><span>${escapeHtml(caption.text)}</span></div>`).join('\n')
  const brand = storyboard.brand
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=1080,height=1440"><title>${escapeHtml(storyboard.title)}</title><style>
@font-face{font-family:InfoSans;src:local("PingFang SC"),local("Microsoft YaHei"),local("Noto Sans CJK SC")}@font-face{font-family:InfoSerif;src:local("Songti SC"),local("STSong")}
:root{--bg:${brand.background};--ink:${brand.primary};--accent:${brand.accent}}*{box-sizing:border-box;margin:0;padding:0}html,body,#root{width:1080px;height:1440px;overflow:hidden;background:var(--bg);color:var(--ink);font-family:InfoSans,sans-serif}.scene{position:absolute;inset:0;background:radial-gradient(circle at 86% 12%,rgba(242,140,40,.13),transparent 24%),var(--bg);overflow:hidden}.grid{position:absolute;inset:0;opacity:.08;background-image:linear-gradient(var(--ink) 1px,transparent 1px),linear-gradient(90deg,var(--ink) 1px,transparent 1px);background-size:72px 72px;mask-image:linear-gradient(to bottom,black,transparent 72%)}header{position:absolute;z-index:2;top:66px;left:78px;right:78px;padding-bottom:22px;border-bottom:2px solid rgba(23,59,108,.18);display:flex;justify-content:flex-end;font-size:24px;font-weight:850;letter-spacing:2px}main{position:absolute;z-index:2;left:78px;right:78px;top:174px;bottom:250px;display:flex;flex-direction:column;justify-content:center;gap:32px}h1{font-size:84px;line-height:1.18;letter-spacing:-3px;text-wrap:balance}p{font-size:35px;line-height:1.5;font-weight:620;max-width:900px}.accent{width:180px;height:12px;background:var(--accent);transform:skewX(-26deg)}.quote-mark{font-family:InfoSerif,serif;font-size:240px;line-height:.35;color:var(--accent)}h1.quote{font-family:InfoSerif,serif;font-size:78px;line-height:1.34}.number{display:flex;align-items:flex-end;gap:20px;max-width:100%;color:var(--accent);font-size:var(--vertical-number-size,310px);line-height:.8;font-weight:950;letter-spacing:-16px;white-space:nowrap}.number small{font-size:58px;letter-spacing:0;margin-bottom:30px}.number.number-wide{align-items:flex-start;flex-direction:column;justify-content:center;gap:16px;letter-spacing:-5px}.number.number-wide small{margin:0 0 0 4px;font-size:42px;line-height:1;letter-spacing:3px}.compare{position:relative;display:grid;grid-template-columns:1fr 1fr;gap:28px;align-items:stretch}.compare article{height:470px;padding:42px 34px;border:3px solid var(--ink);border-radius:26px;display:flex;flex-direction:column;justify-content:center;gap:34px;background:#fffdf5}.compare article.right{background:var(--ink);color:var(--bg);box-shadow:14px 16px 0 var(--accent)}.compare b{font-size:27px;letter-spacing:3px}.compare strong{font-size:48px;line-height:1.36}.compare i{position:absolute;z-index:3;left:50%;top:50%;transform:translate(-50%,-50%);width:88px;height:88px;border:4px solid var(--ink);border-radius:50%;display:grid;place-items:center;background:var(--accent);font-style:normal;font-size:25px;font-weight:950}.items{display:grid;grid-template-columns:1fr 1fr;gap:20px}.items article{min-height:170px;padding:24px;border:2px solid var(--ink);border-radius:18px;background:#fffdf5;display:flex;gap:20px;align-items:center;box-shadow:7px 8px 0 rgba(23,59,108,.12)}.items span{flex:none;width:58px;height:58px;border:2px solid var(--ink);border-radius:12px;display:grid;place-items:center;background:var(--accent);font-weight:900}.items strong{display:block;font-size:34px;line-height:1.22}.items small{display:block;margin-top:8px;font-size:22px;line-height:1.35;opacity:.72}footer{position:absolute;z-index:2;left:78px;right:78px;bottom:54px;display:flex;justify-content:flex-end;text-align:right;font-size:19px;font-weight:700;opacity:.62;white-space:nowrap;overflow:hidden}.caption{position:absolute;z-index:10;left:78px;right:78px;bottom:120px;height:88px;display:flex;align-items:center;justify-content:center;text-align:center}.caption span{max-width:900px;padding:15px 28px;border-radius:14px;background:rgba(23,59,108,.93);color:white;font-size:34px;line-height:1.35;font-weight:800;box-shadow:0 8px 24px rgba(0,0,0,.12)}.scene main>*{animation:rise .7s cubic-bezier(.22,.85,.3,1) both}.scene main>*:nth-child(2){animation-delay:.12s}.scene main>*:nth-child(3){animation-delay:.24s}@keyframes rise{from{opacity:0;transform:translateY(34px)}to{opacity:1;transform:translateY(0)}}
</style></head><body><div id="root" data-composition-id="main" data-no-timeline data-width="1080" data-height="1440" data-duration="${timings.totalDuration.toFixed(3)}" data-fps="30">${sceneHtml}${captionHtml}<audio id="narration-audio" src="audio/narration.wav" data-start="0" data-duration="${timings.totalDuration.toFixed(3)}" data-track-index="10" data-volume="1"></audio></div></body></html>`
  await fs.writeFile(join(project, 'index.html'), html, 'utf8')
  await fs.writeFile(
    join(project, 'captions.srt'),
    captions.map((caption, index) => `${index + 1}\n${srtTime(caption.start)} --> ${srtTime(caption.end)}\n${caption.text}\n`).join('\n'),
    'utf8',
  )
  await fs.writeFile(join(project, 'index.motion.json'), `${JSON.stringify({
    duration: Number(timings.totalDuration.toFixed(3)),
    assertions: [
      { kind: 'staysInFrame', selector: '.scene:first-of-type h1' },
      { kind: 'staysInFrame', selector: '.caption:first-of-type' },
      ...storyboard.scenes.flatMap((scene, index) => scene.type === 'number'
        ? [
            { kind: 'staysInFrame', selector: `#scene-${index + 1} .number` },
            { kind: 'staysInFrame', selector: `#scene-${index + 1} h1` },
          ]
        : []),
    ],
  }, null, 2)}\n`, 'utf8')
}

export async function buildHorizontalProjectHtml(
  project: string,
  storyboard: ArticleVideoStoryboard,
  timings: NarrationTimeline,
): Promise<void> {
  const captions: Array<{ text: string; start: number; end: number }> = []
  storyboard.scenes.forEach((scene, index) => {
    const timing = timings.scenes[index]
    const chunks = splitCaption(scene.voiceover, 22)
    const weights = chunks.map((chunk) => Math.max(3, chunk.replace(/[，。！？；：]/gu, '').length))
    const totalWeight = weights.reduce((sum, value) => sum + value, 0)
    let cursor = timing.start
    chunks.forEach((chunk, part) => {
      const duration = timing.duration * weights[part] / totalWeight
      captions.push({ text: chunk, start: cursor, end: cursor + duration })
      cursor += duration
    })
  })
  const totalScenes = storyboard.scenes.length
  const chapters = articleVideoHorizontalChapters(storyboard.scenes)
  const sceneHtml = storyboard.scenes.map((scene, index) => {
    const timing = timings.scenes[index]
    const sceneStart = timing.start.toFixed(3)
    const sceneDuration = timing.duration.toFixed(3)
    const progressStart = (timing.start / timings.totalDuration).toFixed(6)
    const progressEnd = (timing.end / timings.totalDuration).toFixed(6)
    const currentChapter = Math.max(0, chapters.findIndex((chapter) => index >= chapter.startScene && index <= chapter.endScene))
    const chapterLabels = chapters.map((chapter, chapterIndex) => {
      const state = chapterIndex < currentChapter ? ' complete' : chapterIndex === currentChapter ? ' active' : ''
      return `<span class="chapter-label${state}">${escapeHtml(chapter.title)}</span>`
    }).join('')
    const dividers = chapters.slice(1).map(() => '<b aria-hidden="true"></b>').join('')
    return `<section id="scene-${index + 1}" class="clip scene scene-${scene.type}" data-start="${sceneStart}" data-duration="${sceneDuration}" data-track-index="1" style="--scene-start:${sceneStart}s;--progress-start:${progressStart};--progress-end:${progressEnd};--scene-duration:${sceneDuration}s;--chapter-count:${chapters.length}"><div class="grid" data-layout-allow-overflow></div><div class="orb orb-blue" data-layout-allow-overflow></div><div class="orb orb-orange" data-layout-allow-overflow></div><div class="sweep" data-layout-allow-overflow></div><header><span>${escapeHtml(storyboard.title)}</span><b>${String(index + 1).padStart(2, '0')} / ${String(totalScenes).padStart(2, '0')}</b></header><main>${horizontalSceneBody(scene)}</main><div class="timeline chapter-timeline" aria-label="视频章节进度"><div class="chapter-fill"></div><div class="chapter-dividers">${dividers}</div><div class="chapter-labels">${chapterLabels}</div><i></i></div></section>`
  }).join('\n')
  const captionHtml = captions.map((caption, index) => {
    const captionStart = caption.start.toFixed(3)
    const captionDuration = Math.max(0.2, caption.end - caption.start - 0.02).toFixed(3)
    return `<div id="caption-${index + 1}" class="clip caption horizontal-caption" data-start="${captionStart}" data-duration="${captionDuration}" data-track-index="2" style="--caption-start:${captionStart}s"><span>${escapeHtml(caption.text)}</span></div>`
  }).join('\n')
  const brand = ARTICLE_VIDEO_HORIZONTAL_BRAND
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=1280,height=720"><title>${escapeHtml(storyboard.title)}</title><style>
@font-face{font-family:InfoSans;src:local("PingFang SC"),local("Microsoft YaHei"),local("Noto Sans CJK SC")}@font-face{font-family:InfoSerif;src:local("Songti SC"),local("STSong")}
:root{--bg:${brand.background};--blue:${brand.primary};--blue-soft:#4D8CFF;--blue-deep:#18316E;--orange:${brand.accent};--warm:#F8F5F0;--muted:#AAB8D1}*{box-sizing:border-box;margin:0;padding:0}html,body,#root{width:1280px;height:720px;overflow:hidden;background:var(--bg);color:var(--warm);font-family:InfoSans,sans-serif}.scene{position:absolute;inset:0;overflow:hidden;background:linear-gradient(135deg,#050B16 0%,#071326 58%,#050B16 100%)}.grid{position:absolute;inset:-80px;opacity:.12;background-image:linear-gradient(rgba(77,140,255,.55) 1px,transparent 1px),linear-gradient(90deg,rgba(77,140,255,.55) 1px,transparent 1px);background-size:64px 64px;transform:perspective(700px) rotateX(58deg) translateY(180px) scale(1.15);transform-origin:center bottom;animation:gridDrift var(--scene-duration) linear var(--scene-start) both}.orb{position:absolute;border-radius:50%;opacity:.75}.orb-blue{width:360px;height:360px;right:-110px;top:-150px;border:2px solid rgba(77,140,255,.45);box-shadow:0 0 80px rgba(0,87,255,.28),inset 0 0 60px rgba(0,87,255,.12);animation:orbitBlue var(--scene-duration) ease-in-out var(--scene-start) both}.orb-orange{width:190px;height:190px;left:-70px;bottom:-90px;background:rgba(243,152,0,.12);box-shadow:0 0 80px rgba(243,152,0,.22);animation:orbitOrange var(--scene-duration) ease-in-out var(--scene-start) both}.sweep{position:absolute;top:-20%;left:-28%;width:22%;height:150%;background:linear-gradient(90deg,transparent,rgba(77,140,255,.08),transparent);transform:rotate(18deg);animation:sweep var(--scene-duration) ease-in-out var(--scene-start) both}header{position:absolute;z-index:3;left:72px;right:72px;top:42px;display:flex;align-items:center;justify-content:space-between;color:var(--muted);font-size:17px;font-weight:800;letter-spacing:3px;animation:headerIn .55s cubic-bezier(.2,.85,.25,1) calc(var(--scene-start) + .08s) both}header span{display:flex;align-items:center;gap:12px}header span:before{content:"";width:42px;height:4px;border-radius:9px;background:linear-gradient(90deg,var(--blue),var(--orange));box-shadow:0 0 18px rgba(0,87,255,.65)}header b{color:var(--warm);font-size:18px}main{position:absolute;z-index:3;left:86px;right:86px;top:105px;bottom:150px;display:flex;flex-direction:column;justify-content:center;gap:18px;transform-origin:center;animation:cameraDrift var(--scene-duration) ease-in-out var(--scene-start) both}h1{max-width:1080px;font-size:58px;line-height:1.08;letter-spacing:-2.2px;text-wrap:balance;text-shadow:0 10px 36px rgba(0,0,0,.34)}p{max-width:980px;color:var(--muted);font-size:24px;line-height:1.4;font-weight:620}.scene main>h1:not(.quote){animation:rise .7s cubic-bezier(.2,.85,.25,1) calc(var(--scene-start) + .12s) both}.scene main>p{animation:rise .7s cubic-bezier(.2,.85,.25,1) calc(var(--scene-start) + .28s) both}.eyebrow{width:max-content;padding:7px 14px;border:1px solid rgba(77,140,255,.52);border-radius:999px;background:rgba(0,87,255,.12);color:var(--blue-soft);font-size:17px;font-weight:900;letter-spacing:2px;animation:eyebrowIn .48s ease-out calc(var(--scene-start) + .05s) both}.accent{width:148px;height:8px;border-radius:8px;background:linear-gradient(90deg,var(--blue),var(--blue-soft),var(--orange));box-shadow:0 0 26px rgba(0,87,255,.55);transform-origin:left;animation:draw .75s cubic-bezier(.2,.8,.2,1) calc(var(--scene-start) + .05s) both}.hook-stage{display:grid;grid-template-columns:340px 1fr;gap:52px;align-items:center}.hook-signal{position:relative;width:310px;height:310px;display:grid;place-items:center}.hook-signal i{position:absolute;border:2px solid rgba(77,140,255,.55);border-radius:50%;animation:hookOrbit var(--scene-duration) ease-in-out var(--scene-start) both}.hook-signal i:nth-child(1){width:300px;height:300px}.hook-signal i:nth-child(2){width:220px;height:220px;border-color:rgba(243,152,0,.55);animation-direction:reverse}.hook-signal i:nth-child(3){width:140px;height:140px}.hook-signal b{width:64px;height:64px;border-radius:18px;background:linear-gradient(145deg,var(--blue),var(--blue-soft));box-shadow:0 0 50px rgba(0,87,255,.75);animation:corePulse var(--scene-duration) ease-in-out var(--scene-start) both}.hook-copy{display:flex;flex-direction:column;gap:18px}.hook-copy h1{animation:rise .7s cubic-bezier(.2,.85,.25,1) calc(var(--scene-start) + .15s) both}.hook-copy p{animation:rise .7s cubic-bezier(.2,.85,.25,1) calc(var(--scene-start) + .3s) both}.metric-stage{position:relative;display:grid;grid-template-columns:430px 1fr;gap:40px;align-items:center;min-height:300px}.metric-rings{position:absolute;left:6px;width:340px;height:340px}.metric-rings i{position:absolute;inset:0;border:2px solid rgba(77,140,255,.32);border-radius:50%;animation:ringExpand 1.1s ease-out calc(var(--scene-start) + .05s) both}.metric-rings i:nth-child(2){inset:38px;border-color:rgba(243,152,0,.4);animation-delay:calc(var(--scene-start) + .17s)}.metric-rings i:nth-child(3){inset:76px;animation-delay:calc(var(--scene-start) + .29s)}.number{position:relative;z-index:2;display:flex;align-items:flex-end;justify-content:center;gap:18px;color:var(--orange);font-size:180px;line-height:.72;font-weight:950;letter-spacing:-10px;text-shadow:0 0 42px rgba(243,152,0,.22);animation:numberPop .82s cubic-bezier(.18,.9,.22,1.14) calc(var(--scene-start) + .15s) both}.number small{margin-bottom:12px;color:var(--warm);font-size:40px;letter-spacing:0}.metric-copy{display:flex;flex-direction:column;gap:18px}.metric-copy h1,.metric-copy p{animation:rise .72s ease-out calc(var(--scene-start) + .3s) both}.compare{position:relative;display:grid;grid-template-columns:1fr 1fr;gap:28px;width:100%;max-width:1080px}.compare article{height:205px;padding:28px 34px;border:1px solid rgba(77,140,255,.45);border-radius:24px;background:linear-gradient(145deg,rgba(24,49,110,.62),rgba(7,19,38,.9));display:flex;flex-direction:column;justify-content:center;gap:20px;box-shadow:0 20px 60px rgba(0,0,0,.28);animation:cardLeft .75s cubic-bezier(.2,.85,.25,1) calc(var(--scene-start) + .22s) both}.compare article.right{border-color:rgba(243,152,0,.65);background:linear-gradient(145deg,rgba(243,152,0,.16),rgba(7,19,38,.92));animation-name:cardRight;animation-delay:calc(var(--scene-start) + .34s)}.compare b{color:var(--blue-soft);font-size:20px;letter-spacing:3px}.compare article.right b{color:var(--orange)}.compare strong{font-size:36px;line-height:1.2}.compare i{position:absolute;z-index:4;left:50%;top:50%;transform:translate(-50%,-50%);width:64px;height:64px;border:2px solid rgba(248,245,240,.8);border-radius:50%;display:grid;place-items:center;background:var(--bg);color:var(--orange);font-size:18px;font-style:normal;font-weight:950;box-shadow:0 0 28px rgba(0,87,255,.42);animation:pulse var(--scene-duration) ease-in-out var(--scene-start) both}.quote-stage{position:relative;display:grid;grid-template-columns:120px 1fr;gap:20px;align-items:center}.quote-mark{position:static;color:var(--orange);font-family:InfoSerif,serif;font-size:210px;line-height:.4;opacity:.9;animation:quotePop .7s cubic-bezier(.2,.9,.25,1.2) calc(var(--scene-start) + .04s) both}h1.quote{max-width:980px;padding:0;font-family:InfoSerif,serif;font-size:58px;line-height:1.22;animation:rise .75s cubic-bezier(.2,.85,.25,1) calc(var(--scene-start) + .16s) both}.flow-stage{display:flex;align-items:stretch;gap:10px;width:100%}.flow-stage article{flex:1;min-width:0;padding:24px 18px;border:1px solid rgba(77,140,255,.45);border-radius:20px;background:rgba(7,19,38,.84);display:flex;flex-direction:column;gap:9px;justify-content:center;animation:flowNode .65s ease-out calc(var(--scene-start) + .25s) both}.flow-stage article:nth-of-type(2){animation-delay:calc(var(--scene-start) + .4s)}.flow-stage article:nth-of-type(3){animation-delay:calc(var(--scene-start) + .55s)}.flow-stage article:nth-of-type(4){animation-delay:calc(var(--scene-start) + .7s)}.flow-stage article span,.steps-stage article span,.summary-stage article span{color:var(--orange);font-size:16px;font-weight:900;letter-spacing:2px}.flow-stage article strong{font-size:24px}.flow-stage article small{color:var(--muted);font-size:16px;line-height:1.3}.flow-stage>i{align-self:center;color:var(--blue-soft);font-size:34px;font-style:normal;transform-origin:left;animation:connectorDraw .45s ease-out calc(var(--scene-start) + .48s) both}.semantic-timeline{position:relative;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:18px;padding-top:30px}.timeline-rail{position:absolute;left:3%;right:3%;top:54px;height:4px;background:linear-gradient(90deg,var(--blue),var(--blue-soft),var(--orange));transform-origin:left;animation:railDraw 1s ease-out calc(var(--scene-start) + .2s) both}.semantic-timeline article{position:relative;padding-top:58px;display:flex;flex-direction:column;gap:8px;animation:cardRise .6s ease-out calc(var(--scene-start) + .35s) both}.semantic-timeline article:nth-of-type(3){animation-delay:calc(var(--scene-start) + .5s)}.semantic-timeline article:nth-of-type(4){animation-delay:calc(var(--scene-start) + .65s)}.semantic-timeline article:nth-of-type(5){animation-delay:calc(var(--scene-start) + .8s)}.semantic-timeline article span{position:absolute;top:0;width:50px;height:50px;border:3px solid var(--blue-soft);border-radius:50%;display:grid;place-items:center;background:var(--bg);color:var(--warm);font-weight:900;box-shadow:0 0 24px rgba(0,87,255,.45)}.semantic-timeline article strong{font-size:25px}.semantic-timeline article small{color:var(--muted);font-size:16px;line-height:1.3}.steps-stage{display:flex;align-items:flex-end;gap:16px;min-height:220px}.steps-stage article{flex:1;min-width:0;min-height:calc(118px + var(--step) * 30px);padding:20px;border:1px solid rgba(77,140,255,.4);border-radius:18px 18px 4px 4px;background:linear-gradient(180deg,rgba(0,87,255,.2),rgba(7,19,38,.92));display:flex;align-items:flex-start;gap:14px;animation:stepRise .7s ease-out calc(var(--scene-start) + .22s + var(--step) * .14s) both}.steps-stage article span{flex:none}.steps-stage article strong{display:block;font-size:24px}.steps-stage article small{display:block;margin-top:7px;color:var(--muted);font-size:16px;line-height:1.25}.fork-stage{position:relative;display:grid;grid-template-columns:1fr 1fr;gap:120px;padding-top:48px}.fork-stage:before{content:"";position:absolute;left:50%;top:0;width:3px;height:48px;background:var(--blue-soft);transform-origin:top;animation:verticalDraw .4s ease-out calc(var(--scene-start) + .2s) both}.fork-core{position:absolute;left:18%;right:18%;top:47px;height:3px;background:linear-gradient(90deg,var(--blue),var(--orange));transform-origin:center;animation:forkDraw .6s ease-out calc(var(--scene-start) + .45s) both}.fork-stage article{position:relative;min-height:150px;padding:26px 30px;border:1px solid rgba(77,140,255,.45);border-radius:22px;background:rgba(7,19,38,.9);display:flex;flex-direction:column;gap:10px;animation:cardRise .65s ease-out calc(var(--scene-start) + .72s) both}.fork-stage article:last-child{border-color:rgba(243,152,0,.6)}.fork-stage article span{color:var(--blue-soft);font-size:17px;font-weight:900;letter-spacing:2px}.fork-stage article:last-child span{color:var(--orange)}.fork-stage article strong{font-size:31px}.fork-stage article small{color:var(--muted);font-size:18px;line-height:1.3}.summary-stage{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.summary-stage article{padding:20px 24px;border:1px solid rgba(77,140,255,.36);border-radius:18px;background:rgba(7,19,38,.84);display:grid;grid-template-columns:46px 1fr;gap:12px;align-items:center;animation:converge .65s ease-out calc(var(--scene-start) + .28s) both}.summary-stage article:nth-child(2){animation-delay:calc(var(--scene-start) + .42s)}.summary-stage article:nth-child(3){animation-delay:calc(var(--scene-start) + .56s)}.summary-stage article:nth-child(4){animation-delay:calc(var(--scene-start) + .7s)}.summary-stage article strong{font-size:24px}.summary-stage article small{grid-column:2;color:var(--muted);font-size:16px}.timeline{position:absolute;z-index:5;left:72px;right:72px;bottom:28px;height:6px;border-radius:99px;background:rgba(248,245,240,.13);overflow:hidden;box-shadow:inset 0 0 0 1px rgba(248,245,240,.06)}.timeline i{display:block;height:100%;width:100%;border-radius:inherit;background:linear-gradient(90deg,var(--blue),var(--blue-soft) 55%,var(--orange));box-shadow:0 0 16px rgba(77,140,255,.68);transform:scaleX(var(--progress-start));transform-origin:left;animation:progress var(--scene-duration) linear var(--scene-start) both}.horizontal-caption{position:absolute;z-index:10;left:100px;right:100px;bottom:53px;height:64px;display:flex;align-items:center;justify-content:center;text-align:center}.horizontal-caption span{max-width:1040px;padding:0;color:var(--warm);font-family:InfoSerif,serif;font-size:28px;line-height:1.32;font-weight:760;white-space:nowrap;animation:captionIn .28s cubic-bezier(.2,.85,.25,1) calc(var(--caption-start) + .03s) both}@keyframes rise{from{opacity:0;transform:translateY(28px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}@keyframes draw{from{opacity:0;transform:scaleX(0)}to{opacity:1;transform:scaleX(1)}}@keyframes eyebrowIn{from{opacity:0;transform:translateX(-18px)}to{opacity:1;transform:none}}@keyframes hookOrbit{from{transform:rotate(-18deg) scale(.94)}to{transform:rotate(22deg) scale(1.04)}}@keyframes corePulse{0%,100%{transform:scale(.86);box-shadow:0 0 28px rgba(0,87,255,.45)}50%{transform:scale(1.08);box-shadow:0 0 58px rgba(243,152,0,.5)}}@keyframes ringExpand{from{opacity:0;transform:scale(.55)}to{opacity:1;transform:scale(1)}}@keyframes quotePop{from{opacity:0;transform:translateY(18px) scale(.6) rotate(-8deg)}to{opacity:.9;transform:none}}@keyframes numberPop{from{opacity:0;transform:translateY(34px) scale(.72)}to{opacity:1;transform:none}}@keyframes cardLeft{from{opacity:0;transform:translateX(-44px) rotateY(7deg)}to{opacity:1;transform:none}}@keyframes cardRight{from{opacity:0;transform:translateX(44px) rotateY(-7deg)}to{opacity:1;transform:none}}@keyframes cardRise{from{opacity:0;transform:translateY(32px) scale(.96)}to{opacity:1;transform:none}}@keyframes flowNode{from{opacity:0;transform:translateX(-24px) scale(.94)}to{opacity:1;transform:none}}@keyframes connectorDraw{from{opacity:0;transform:scaleX(0)}to{opacity:1;transform:scaleX(1)}}@keyframes railDraw{from{transform:scaleX(0)}to{transform:scaleX(1)}}@keyframes stepRise{from{opacity:0;transform:translateY(70px)}to{opacity:1;transform:none}}@keyframes verticalDraw{from{transform:scaleY(0)}to{transform:scaleY(1)}}@keyframes forkDraw{from{transform:scaleX(0)}to{transform:scaleX(1)}}@keyframes converge{from{opacity:0;transform:translateX(36px) scale(.94)}to{opacity:1;transform:none}}@keyframes headerIn{from{opacity:0;transform:translateY(-12px)}to{opacity:1;transform:none}}@keyframes captionIn{from{opacity:0;transform:translateY(12px) scale(.98)}to{opacity:1;transform:none}}@keyframes cameraDrift{from{transform:translate3d(-5px,4px,0) scale(.996)}to{transform:translate3d(7px,-5px,0) scale(1.006)}}@keyframes pulse{0%,100%{box-shadow:0 0 20px rgba(0,87,255,.3);transform:translate(-50%,-50%) scale(.94)}50%{box-shadow:0 0 38px rgba(243,152,0,.55);transform:translate(-50%,-50%) scale(1.08)}}@keyframes progress{from{transform:scaleX(var(--progress-start))}to{transform:scaleX(var(--progress-end))}}@keyframes gridDrift{from{background-position:0 0,0 0}to{background-position:64px 32px,64px 32px}}@keyframes orbitBlue{from{transform:translate(0,0) scale(.92)}to{transform:translate(-50px,36px) scale(1.08)}}@keyframes orbitOrange{from{transform:translate(0,0) scale(.9)}to{transform:translate(52px,-30px) scale(1.12)}}@keyframes sweep{0%,15%{transform:translateX(0) rotate(18deg);opacity:0}38%{opacity:1}72%,100%{transform:translateX(760%) rotate(18deg);opacity:0}}
header{letter-spacing:2px}header span{max-width:900px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}header span:before{flex:none}main{bottom:158px}
.capacity-meter{position:absolute;left:34px;bottom:4px;width:328px;height:20px;display:grid;grid-template-columns:repeat(5,1fr);gap:7px;opacity:.85}.capacity-meter i{border-radius:4px;background:rgba(77,140,255,.18);border:1px solid rgba(77,140,255,.35);animation:capacityCell .35s ease-out calc(var(--scene-start) + .2s) both}.capacity-meter i:nth-child(2){animation-delay:calc(var(--scene-start) + .38s)}.capacity-meter i:nth-child(3){animation-delay:calc(var(--scene-start) + .56s)}.capacity-meter i:nth-child(4){animation-delay:calc(var(--scene-start) + .74s)}.capacity-meter i:nth-child(5){animation-delay:calc(var(--scene-start) + .92s);background:rgba(243,152,0,.7);border-color:var(--orange)}.capacity-meter b{position:absolute;left:0;top:-8px;width:100%;height:3px;background:linear-gradient(90deg,var(--blue),var(--orange));transform-origin:left;animation:capacityFill calc(var(--scene-duration) * .72) ease-out calc(var(--scene-start) + .12s) both}
.balance-axis{position:absolute;z-index:0;left:12%;right:12%;top:50%;height:3px;background:linear-gradient(90deg,var(--blue-soft),var(--orange));transform-origin:center;animation:balanceTilt var(--scene-duration) ease-in-out var(--scene-start) both}.balance-axis b{position:absolute;left:50%;top:-22px;width:44px;height:44px;border:2px solid var(--warm);border-radius:50%;background:var(--bg);transform:translateX(-50%);box-shadow:0 0 24px rgba(77,140,255,.5)}.compare article,.compare>i{z-index:2}
.quote-beam{position:relative;margin-top:18px;width:min(720px,90%);height:8px;border-radius:8px;background:rgba(77,140,255,.14);overflow:hidden}.quote-beam i{display:block;width:100%;height:100%;background:linear-gradient(90deg,var(--orange),var(--blue-soft));transform-origin:left;animation:quoteDraw calc(var(--scene-duration) * .7) cubic-bezier(.2,.8,.2,1) calc(var(--scene-start) + .24s) both;box-shadow:0 0 20px rgba(243,152,0,.48)}
.flow-stage{position:relative}.flow-pulse{position:absolute;z-index:5;left:1%;top:50%;width:14px;height:14px;border-radius:50%;background:var(--orange);box-shadow:0 0 22px var(--orange);animation:flowTravel calc(var(--scene-duration) * .84) linear calc(var(--scene-start) + .25s) both;pointer-events:none}.flow-stage article,.flow-stage>i{position:relative;z-index:2}
.timeline-cursor{position:absolute;z-index:4;left:3%;top:45px;width:22px;height:22px;border:4px solid var(--orange);border-radius:50%;background:var(--warm);box-shadow:0 0 24px rgba(243,152,0,.75);animation:timelineTravel calc(var(--scene-duration) * .82) ease-in-out calc(var(--scene-start) + .3s) both}
.steps-stage{position:relative}.step-spark{position:absolute;z-index:4;left:8%;bottom:20px;width:18px;height:18px;border-radius:5px;background:var(--orange);box-shadow:0 0 24px rgba(243,152,0,.75);animation:stepTravel calc(var(--scene-duration) * .8) cubic-bezier(.2,.8,.2,1) calc(var(--scene-start) + .25s) both}.steps-stage article{position:relative;z-index:2;min-height:118px;animation:stepRise .7s ease-out calc(var(--scene-start) + .22s) both}.steps-stage article:nth-of-type(2){min-height:148px;animation-delay:calc(var(--scene-start) + .36s)}.steps-stage article:nth-of-type(3){min-height:178px;animation-delay:calc(var(--scene-start) + .5s)}.steps-stage article:nth-of-type(4){min-height:208px;animation-delay:calc(var(--scene-start) + .64s)}
.fork-pulse{position:absolute;z-index:5;left:50%;top:39px;width:18px;height:18px;border-radius:50%;background:var(--orange);box-shadow:0 0 24px rgba(243,152,0,.76);animation:forkChoose calc(var(--scene-duration) * .74) ease-in-out calc(var(--scene-start) + .36s) both}.summary-stage{position:relative}.summary-core{position:absolute;z-index:0;left:50%;top:50%;width:120px;height:120px;border:2px solid rgba(243,152,0,.42);border-radius:50%;transform:translate(-50%,-50%);box-shadow:0 0 42px rgba(0,87,255,.28);animation:summaryPulse var(--scene-duration) ease-in-out var(--scene-start) both}.summary-stage article{position:relative;z-index:2}
.timeline.chapter-timeline{left:0;right:0;bottom:0;height:38px;border-radius:0;background:rgba(248,245,240,.13);overflow:visible;box-shadow:none}.chapter-fill{position:absolute;inset:0;background:rgba(0,87,255,.18)}.chapter-dividers{position:absolute;inset:0;display:grid;grid-template-columns:repeat(var(--chapter-count),1fr)}.chapter-dividers b{grid-row:1;width:3px;height:22px;align-self:center;justify-self:end;background:rgba(248,245,240,.82)}.chapter-dividers b:nth-child(1){grid-column:1}.chapter-dividers b:nth-child(2){grid-column:2}.chapter-dividers b:nth-child(3){grid-column:3}.chapter-dividers b:nth-child(4){grid-column:4}.chapter-labels{position:absolute;inset:0;display:grid;grid-template-columns:repeat(var(--chapter-count),1fr);align-items:center;text-align:center}.chapter-label{color:rgba(170,184,209,.52);font-size:19px;font-weight:900;font-style:italic;letter-spacing:2px;transform:skewX(-8deg)}.chapter-label.complete{color:rgba(248,245,240,.72)}.chapter-label.active{color:var(--warm);text-shadow:0 0 16px rgba(77,140,255,.8)}.timeline.chapter-timeline>i{position:absolute;left:0;bottom:0;height:7px;width:100%;background:linear-gradient(90deg,var(--blue),var(--blue-soft) 55%,var(--orange));box-shadow:0 0 16px rgba(77,140,255,.68);transform:scaleX(var(--progress-start));transform-origin:left;animation:progress var(--scene-duration) linear var(--scene-start) both}.horizontal-caption{bottom:49px}
@keyframes capacityCell{from{opacity:.15;transform:scaleY(.2)}to{opacity:1;transform:none}}@keyframes capacityFill{from{transform:scaleX(0)}to{transform:scaleX(1)}}@keyframes balanceTilt{0%,100%{transform:rotate(-2deg)}50%{transform:rotate(2deg)}}@keyframes quoteDraw{from{transform:scaleX(0)}to{transform:scaleX(1)}}@keyframes flowTravel{0%{left:1%;opacity:0}10%{opacity:1}90%{opacity:1}100%{left:98%;opacity:0}}@keyframes timelineTravel{from{left:3%}to{left:94%}}@keyframes stepTravel{0%{left:8%;bottom:20px;opacity:0}12%{opacity:1}38%{left:34%;bottom:60px}65%{left:62%;bottom:105px}90%{opacity:1}100%{left:91%;bottom:158px;opacity:0}}@keyframes forkChoose{0%{transform:translate(-50%,0);opacity:0}18%{opacity:1}46%{transform:translate(-50%,12px)}100%{transform:translate(-340px,70px);opacity:.9}}@keyframes summaryPulse{0%,100%{transform:translate(-50%,-50%) scale(.72);opacity:.2}50%{transform:translate(-50%,-50%) scale(1.18);opacity:.7}}
.chapter-fill{transform:scaleX(var(--progress-start));transform-origin:left;animation:progress var(--scene-duration) linear var(--scene-start) both}
.chapter-label{color:rgba(190,202,225,.76)}.chapter-label.complete{color:rgba(248,245,240,.82)}
.eyebrow,header{animation-delay:var(--scene-start)}
@keyframes eyebrowIn{from{opacity:.45;transform:translateX(-18px)}to{opacity:1;transform:none}}
@keyframes headerIn{from{opacity:.35;transform:translateY(-12px)}to{opacity:1;transform:none}}
@keyframes rise{from{opacity:.28;transform:translateY(28px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}
.quote-stage{margin-top:18px}.quote-mark{font-size:168px;line-height:.62}
.scene-number main{gap:28px}.metric-stage{grid-template-columns:460px minmax(0,1fr);gap:28px;margin-top:12px}.number{font-size:var(--number-size,180px);white-space:nowrap}.number.number-wide{align-items:flex-start;flex-direction:column;justify-content:center;gap:10px;letter-spacing:-6px}.number.number-wide small{margin:0 0 0 4px;font-size:30px;line-height:1;letter-spacing:4px}
</style></head><body><div id="root" data-composition-id="main" data-no-timeline data-start="0" data-width="1280" data-height="720" data-duration="${timings.totalDuration.toFixed(3)}" data-fps="30">${sceneHtml}${captionHtml}<audio id="narration-audio" src="audio/narration.wav" data-start="0" data-duration="${timings.totalDuration.toFixed(3)}" data-track-index="10" data-volume="1"></audio></div></body></html>`
  await fs.writeFile(join(project, 'index.html'), html, 'utf8')
  await fs.writeFile(
    join(project, 'captions.srt'),
    captions.map((caption, index) => `${index + 1}\n${srtTime(caption.start)} --> ${srtTime(caption.end)}\n${caption.text}\n`).join('\n'),
    'utf8',
  )
  await fs.writeFile(join(project, 'index.motion.json'), `${JSON.stringify({
    duration: Number(timings.totalDuration.toFixed(3)),
    assertions: [
      { kind: 'keepsMoving', maxStaticSec: 1 },
      { kind: 'staysInFrame', selector: '.scene:first-of-type h1' },
      { kind: 'staysInFrame', selector: '.horizontal-caption:first-of-type' },
      { kind: 'staysInFrame', selector: '.scene:first-of-type .timeline' },
    ],
  }, null, 2)}\n`, 'utf8')
}

async function renderProject(
  project: string,
  environment: ArticleVideoEnvironmentReport,
  expectedDuration: number,
  format: ArticleVideoFormat,
): Promise<{ output: string; validation: Record<string, unknown> }> {
  const command = environment.hyperframes.command
  if (!command) throw new Error('没有找到已安装的 HyperFrames，请按首次设置卡片完成安装后重试。')
  const env = { HYPERFRAMES_NO_TELEMETRY: '1' }
  const commandPrefix = environment.hyperframes.argsPrefix ?? []
  await runProcess(command, [...commandPrefix, 'check', project, '--snapshots'], project, 5 * 60_000, env)
  const output = join(project, 'renders', 'final.mp4')
  await fs.mkdir(dirname(output), { recursive: true })
  await runProcess(
    command,
    [...commandPrefix, 'render', project, '--output', output, '--fps', '30', '--quality', 'standard', '--format', 'mp4'],
    project,
    15 * 60_000,
    env,
  )
  const ffprobe = environment.ffprobe.command
  if (!ffprobe) throw new Error('FFprobe 路径丢失，无法核验成片。')
  const probe = await runProcess(
    ffprobe,
    ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', output],
    project,
    30_000,
  )
  const media = JSON.parse(probe.stdout) as {
    format?: { duration?: string; size?: string }
    streams?: Array<{ codec_type?: string; codec_name?: string; width?: number; height?: number; avg_frame_rate?: string }>
  }
  const video = media.streams?.find((stream) => stream.codec_type === 'video')
  const audio = media.streams?.find((stream) => stream.codec_type === 'audio')
  const duration = Number(media.format?.duration ?? 0)
  const checks = {
    outputExists: true,
    hasVideo: Boolean(video),
    hasAudio: Boolean(audio),
    correctDimensions: format === 'horizontal'
      ? video?.width === 1280 && video?.height === 720
      : video?.width === 1080 && video?.height === 1440,
    durationClose: Math.abs(duration - expectedDuration) <= 0.45,
  }
  const validation = {
    ok: Object.values(checks).every(Boolean),
    generatedAt: new Date().toISOString(),
    renderer: environment.hyperframes.version ?? `hyperframes@${ARTICLE_VIDEO_HYPERFRAMES_MIN_VERSION}+`,
    output: 'renders/final.mp4',
    expectedDuration,
    media: { duration, sizeBytes: Number(media.format?.size ?? 0), video, audio },
    checks,
    note: '技术核验通过不等于用户已经完成观看验收。',
  }
  await fs.writeFile(join(project, 'validation.json'), `${JSON.stringify(validation, null, 2)}\n`, 'utf8')
  if (!validation.ok) throw new Error('MP4 已生成，但尺寸、音轨或时长核验未全部通过。')
  return { output, validation }
}

function userFacingError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message
    .replace(/Bearer\s+[A-Za-z0-9._-]+/giu, 'Bearer [已隐藏]')
    .replace(/[A-Za-z0-9_-]{30,}/gu, '[已隐藏]')
    .slice(0, 1_000)
}

async function readLockedSource(
  plugin: ArticleVideoPluginHost,
  locked: Pick<ArticleVideoReviewState, 'sourcePath' | 'sourceName' | 'sourceHash'>,
): Promise<string> {
  const file = plugin.app.vault.getAbstractFileByPath(locked.sourcePath)
  if (!(file instanceof TFile)) {
    throw new Error(`已锁定的文章《${locked.sourceName}》被移动或删除，请重新发起视频任务。`)
  }
  if (!isArticleVideoSourceExtension(file.extension)) {
    throw new Error(`已锁定的文章《${locked.sourceName}》格式不再受支持，请重新发起视频任务。`)
  }
  const sourceText = await articleVideoSourceText(plugin, file)
  const sourceHash = createHash('sha256').update(sourceText).digest('hex')
  if (sourceHash !== locked.sourceHash) {
    throw new Error(`已锁定的文章《${locked.sourceName}》在审稿期间发生了变化。为避免脚本与原文错位，请重新发起视频任务。`)
  }
  return sourceText
}

async function readLockedArticle(
  plugin: ArticleVideoPluginHost,
  review: ArticleVideoReviewState,
): Promise<string> {
  return readLockedSource(plugin, review)
}

function articleTitleDefaults(sourceName: string, sourceText: string): { title: string; theme: string } {
  const heading = sourceText.match(/^\s*#\s+(.+)$/mu)?.[1]
  const title = (heading || sourceName)
    .replace(/^\d{4}[._-]\d{1,2}[._-]\d{1,2}[_\s-]*/u, '')
    .replace(/[《》]/gu, '')
    .trim()
    .slice(0, 40) || '我的短视频'
  return {
    title,
    theme: `讲清楚“${title}”最核心的观点与行动建议`.slice(0, 160),
  }
}

export async function requestArticleVideoDraft(
  plugin: ArticleVideoPluginHost,
  requestText = '',
  format: ArticleVideoFormat = 'vertical',
): Promise<ArticleVideoDraftRequest | null> {
  const selected = await selectArticleVideoSource(plugin, format)
  if (!selected) return null
  const { file, text: sourceText } = selected
  const sourcePath = file.path
  const sourceName = file.basename
  const sourceHash = createHash('sha256').update(sourceText).digest('hex')
  const defaults = articleTitleDefaults(sourceName, sourceText)
  const hasFish = Boolean(plugin.getFishAudioApiKey() && plugin.settings.articleVideoFishVoiceId.trim())
  const launch: ArticleVideoLaunchOptions = {
    format,
    projectName: safeArticleVideoName(defaults.title),
    videoTitle: defaults.title,
    theme: defaults.theme,
    voiceProvider: hasFish ? 'fish' : 'local',
  }
  const modal = new ArticleVideoSetupModal(plugin.app, sourceName, launch, plugin)
  modal.open()
  const approved = await modal.result
  if (!approved) return null
  await readLockedSource(plugin, { sourcePath, sourceName, sourceHash })
  return {
    ...approved,
    sourcePath,
    sourceName,
    sourceHash,
    draftTarget: articleVideoDurationFromText(requestText),
  }
}

/**
 * 服务端对不认识的时长档位会取最接近的档；旧服务端更是直接回落 60 秒。
 * 响应里的 durationTarget 是服务端真正采用的目标，和本机目标不一致时必须明说，
 * 不能把 60 秒稿当成 150 秒稿展示给用户。
 */
function assertServerDurationTarget(rawStoryboard: string, expected: ArticleVideoDuration): void {
  let declared: unknown
  try {
    declared = (JSON.parse(rawStoryboard) as { durationTarget?: unknown }).durationTarget
  } catch {
    return
  }
  if (typeof declared !== 'number' || declared === expected) return
  throw new Error(
    `服务端按 ${declared} 秒起草，而不是你要求的 ${expected} 秒；当前云端版本还不支持这个时长档位，请先更新 AI霖子服务端后再试。上一版脚本已保留。`,
  )
}

export async function prepareArticleVideoDraft(
  plugin: ArticleVideoPluginHost,
  draft: ArticleVideoDraftRequest,
): Promise<ArticleVideoReviewState> {
  const sourceText = await readLockedSource(plugin, draft)
  const rawStoryboard = await plugin.apiText('/api/plugin/v1/skills/article-to-video', {
    mode: 'draft',
    text: sourceText,
    sourceTitle: draft.sourceName,
    videoTitle: draft.videoTitle,
    theme: draft.theme,
    duration: draft.draftTarget,
    format: draft.format,
    style: draft.format === 'horizontal' ? 'horizontal-ai-explainer' : 'minimal-infographic',
  })
  assertServerDurationTarget(rawStoryboard, draft.draftTarget)
  const parsed = parseArticleVideoStoryboard(rawStoryboard, draft.draftTarget) ?? undefined
  const storyboard = parsed ? {
    ...parsed,
    title: draft.videoTitle,
    brand: draft.format === 'horizontal' ? { ...ARTICLE_VIDEO_HORIZONTAL_BRAND } : parsed.brand,
  } : undefined
  if (!storyboard) {
    throw new Error('AI 返回的脚本没有通过结构校验，系统已停止；没有创建项目，也没有消耗 Fish Audio 额度。')
  }
  return {
    kind: 'article-video-review',
    sourcePath: draft.sourcePath,
    sourceName: draft.sourceName,
    sourceHash: draft.sourceHash,
    format: draft.format,
    draftTarget: draft.draftTarget,
    projectName: draft.projectName,
    theme: draft.theme,
    voiceProvider: draft.voiceProvider,
    storyboard,
    revision: 0,
    phase: 'draft',
  }
}

export async function reviseArticleVideoDraft(
  plugin: ArticleVideoPluginHost,
  review: ArticleVideoReviewState,
  instruction: string,
): Promise<ArticleVideoReviewState> {
  const change = instruction.trim()
  if (!change || change.length > 1_000) throw new Error('请用 1–1000 字说明要修改哪一幕或哪句话。')
  const draftTarget = explicitArticleVideoDurationFromText(change) ?? review.draftTarget
  const pronunciations = mergeArticleVideoPronunciationOverrides(review.pronunciations, change)
  const pronunciationGuard = pronunciations.length > 0
    ? `\n\n配音读音替换由客户端单独处理：${pronunciations.map((item) => `字幕保留“${item.display}”，配音读“${item.spoken}”`).join('；')}。你必须保留字幕、屏幕文字和 voiceover 中的正确字形，不要把可见文字替换成同音字。`
    : ''
  const sourceText = await readLockedArticle(plugin, review)
  const rawStoryboard = await plugin.apiText('/api/plugin/v1/skills/article-to-video', {
    mode: 'revise',
    text: sourceText,
    sourceTitle: review.sourceName,
    theme: review.theme,
    duration: draftTarget,
    format: review.format ?? 'vertical',
    style: (review.format ?? 'vertical') === 'horizontal'
      ? 'horizontal-ai-explainer'
      : 'minimal-infographic',
    currentStoryboard: review.storyboard,
    instruction: `${change}${pronunciationGuard}`,
  })
  assertServerDurationTarget(rawStoryboard, draftTarget)
  const parsedStoryboard = parseArticleVideoStoryboard(rawStoryboard, draftTarget)
  if (!parsedStoryboard) throw new Error('修改后的脚本没有通过结构校验，上一版脚本仍然保留，请换一种说法再试。')
  const storyboard = (review.format ?? 'vertical') === 'horizontal'
    ? { ...parsedStoryboard, brand: { ...ARTICLE_VIDEO_HORIZONTAL_BRAND } }
    : parsedStoryboard
  return {
    ...review,
    storyboard,
    draftTarget,
    pronunciations,
    revision: review.revision + 1,
    phase: 'draft',
    setup: undefined,
    error: undefined,
    outputPath: undefined,
  }
}

export async function generateConfirmedArticleVideo(
  plugin: ArticleVideoPluginHost,
  review: ArticleVideoReviewState,
): Promise<ArticleVideoGenerationResult> {
  await readLockedArticle(plugin, review)
  const apiKey = plugin.getFishAudioApiKey()
  const voiceId = plugin.settings.articleVideoFishVoiceId.trim()
  if (review.voiceProvider === 'fish' && (!apiKey || !voiceId)) {
    return {
      status: 'setup-required',
      setup: {
        kind: 'fish-audio',
        message: '这版脚本选择了 Fish Audio，但当前设备缺少 API Key 或音色 ID。可以补充配置后继续，也可以重新发起并选择本机免费配音。',
      },
    }
  }
  const statusId = plugin.reportSkillStatus('🔎 脚本已确认，正在自动检测本机视频环境…')
  let environment: ArticleVideoEnvironmentReport
  try {
    environment = await detectArticleVideoEnvironment()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    plugin.reportSkillStatus(`❌ 环境检测没有完成：${message}`, statusId)
    throw error
  }
  if (!environment.ok) {
    const missing = environment.missing.map((item) => item === 'node'
      ? 'Node.js 22+'
      : item === 'ffmpeg'
        ? 'FFmpeg / FFprobe'
        : `HyperFrames ${ARTICLE_VIDEO_HYPERFRAMES_MIN_VERSION}+`)
    plugin.reportSkillStatus(`⚠️ 环境检测已结束，仍未识别到：${missing.join('、')}。请按设置卡修复后重新检测。`, statusId)
    return {
      status: 'setup-required',
      setup: {
        kind: 'environment',
        platform: articleVideoPlatform(process.platform),
        missing,
        message: '本轮检测已经结束。正式市场版不会代替用户安装或更新本机依赖；请按下面的官方步骤修复未识别项，再点击“安装完成，重新检测并继续”。文章和脚本不会丢失。',
      },
    }
  }
  plugin.reportSkillStatus('✅ 本机视频环境检测通过，正在继续生成视频…', statusId)

  const format: ArticleVideoFormat = review.format ?? 'vertical'
  const storyboard = format === 'horizontal'
    ? { ...review.storyboard, brand: { ...ARTICLE_VIDEO_HORIZONTAL_BRAND } }
    : review.storyboard
  const model = plugin.settings.articleVideoFishModel
  const voiceConfigHash = createHash('sha256')
    .update(`${review.voiceProvider}|${review.voiceProvider === 'fish' ? `${voiceId}|${model}` : process.platform}|${JSON.stringify(review.pronunciations ?? [])}`)
    .digest('hex')
  const options: ArticleVideoRunOptions = {
    format,
    draftTarget: review.draftTarget,
    storyboard,
    voiceProvider: review.voiceProvider,
    apiKey,
    voiceId,
    model,
    pronunciations: review.pronunciations ?? [],
  }
  const resumable = await findResumableProject(
    plugin,
    review.sourcePath,
    review.sourceHash,
    review.draftTarget,
    review.voiceProvider,
    voiceConfigHash,
    format,
  )
  let project = ''
  const workflowBase: Omit<WorkflowRecord, 'stage' | 'updatedAt'> = {
    version: 3,
    format,
    sourcePath: review.sourcePath,
    sourceHash: review.sourceHash,
    requestedDuration: review.draftTarget,
    voiceProvider: review.voiceProvider,
    voiceConfigHash,
  }
  try {
    let timings: NarrationTimeline
    const canReuseNarration = Boolean(
      resumable && storyboardFingerprint(resumable.storyboard) === storyboardFingerprint(storyboard),
    )
    if (canReuseNarration && resumable) {
      project = resumable.project
      timings = resumable.timings
      plugin.reportSkillStatus('♻️ 脚本和配音方式与上次完全一致，正在复用已有配音，不会重复消耗配音额度。', statusId)
      await writeWorkflow(project, {
        ...workflowBase,
        stage: 'narration',
        updatedAt: new Date().toISOString(),
      })
    } else {
      const projectName = `${review.projectName || storyboard.title || review.sourceName}_${format === 'horizontal' ? '横版' : '竖版'}`
      project = await uniqueProjectPath(plugin, projectName)
      await fs.mkdir(project, { recursive: false })
      await fs.writeFile(join(project, 'storyboard.json'), `${JSON.stringify(storyboard, null, 2)}\n`, 'utf8')
      await writeWorkflow(project, {
        ...workflowBase,
        stage: 'storyboard',
        updatedAt: new Date().toISOString(),
      })
      const voiceLabel = review.voiceProvider === 'fish' ? 'Fish Audio' : '本机免费声音'
      plugin.reportSkillStatus(`🎙️ 1/3 正在用${voiceLabel}生成 ${storyboard.scenes.length} 段配音…`, statusId)
      timings = await buildNarration(
        project,
        storyboard,
        environment,
        options,
        (currentIndex, total) => plugin.reportSkillStatus(
          `🎙️ 1/3 ${voiceLabel}配音 ${currentIndex}/${total}：《${storyboard.scenes[currentIndex - 1]?.headline ?? ''}》`,
          statusId,
        ),
      )
      await writeWorkflow(project, {
        ...workflowBase,
        stage: 'narration',
        updatedAt: new Date().toISOString(),
      })
    }

    plugin.reportSkillStatus(
      format === 'horizontal'
        ? '🎨 2/3 正在本机构建无水印的深色蓝橙横版动画和字幕…'
        : '🎨 2/3 正在本机构建无水印的淡黄极简信息图和字幕…',
      statusId,
    )
    if (format === 'horizontal') await buildHorizontalProjectHtml(project, storyboard, timings)
    else await buildVerticalProjectHtml(project, storyboard, timings)
    await writeWorkflow(project, {
      ...workflowBase,
      stage: 'build',
      updatedAt: new Date().toISOString(),
    })
    plugin.reportSkillStatus('🎬 3/3 正在本机渲染 MP4 并核验尺寸、时长和音轨…', statusId)
    await writeWorkflow(project, {
      ...workflowBase,
      stage: 'render',
      updatedAt: new Date().toISOString(),
    })
    const result = await renderProject(project, environment, timings.totalDuration, format)
    const outputPath = normalizePath(relative(vaultBasePath(plugin), result.output).replaceAll('\\', '/'))
    await writeWorkflow(project, {
      ...workflowBase,
      stage: 'complete',
      updatedAt: new Date().toISOString(),
      output: outputPath,
    })
    plugin.reportSkillStatus(
      `✅ ${articleVideoDisplayName(format)} 已完成\n\n成片：${outputPath}\n分镜：${normalizePath(`${projectVaultPath(plugin, project)}/storyboard.json`)}\n字幕：${normalizePath(`${projectVaultPath(plugin, project)}/captions.srt`)}\n技术核验：通过（${format === 'horizontal' ? '1280×720' : '1080×1440'}、含音轨）。请完整观看后再验收。`,
      statusId,
    )
    new Notice('✅ 视频已生成。', 8000)
    return { status: 'complete', outputPath }
  } catch (error) {
    const message = userFacingError(error)
    if (project) {
      try {
        await writeWorkflow(project, {
          ...workflowBase,
          stage: 'failed',
          updatedAt: new Date().toISOString(),
          error: message,
        })
      } catch {
        // 不用诊断文件写入失败覆盖真正错误。
      }
    }
    plugin.reportSkillStatus(
      `❌ ${articleVideoDisplayName(format)} 已停止：${message}${project ? `\n\n已保留可检查项目：${projectVaultPath(plugin, project)}` : '\n\n没有创建视频项目。'}\n修复后在原脚本卡片点击继续即可。`,
      statusId,
    )
    throw error
  }
}

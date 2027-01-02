/**
 * 用户手边的文件：当前打开的笔记、选中的附件、上一篇聊过的笔记。
 *
 * 请求里只带标题和代号（@1、@2…），正文由 AI 自己判断要不要读。代号在发送
 * 瞬间就绑定准确路径，之后切换标签页不会换成别的文件。用户点了 × 的文件由
 * 本机直接拦下，优先于勾选、自动补读和一切工具调用。
 */

import { selectLockedConversationSource, type ConversationVaultSource } from './current-note-intent'

/** found＝上一问在库里另外找到的，列出来让 AI 直接读，不用重新搜。 */
export type SceneFileRole = 'current' | 'attachment' | 'previous' | 'found'
const SCENE_MAX_FOUND = 4

export interface SceneFile {
  ref: string
  role: SceneFileRole
  title: string
  path: string
}

export interface SceneForApi {
  items: { ref: string; role: SceneFileRole; title: string }[]
  /** 用户把当前打开的笔记点掉了；只告诉 AI 这件事，不带标题和路径。 */
  currentExcluded?: true
  /** 上次读文件以后，用户换了一篇打开。没有这句提醒，AI 会接着讲上一位客户。 */
  currentChanged?: true
  /** 上次查资料是在库里另外找的，用的不是清单里那篇。没有这句提醒，AI 会把“这位”当成打开那篇里的人。 */
  foundElsewhere?: true
  alsoElsewhere?: true
}

/** 上次查资料那一轮：当时打开的是哪篇、用到了哪些文件。 */
export interface LastSourcedTurn {
  /** 空字符串＝当时没打开笔记；没有这一项＝旧版存的对话，不知道。 */
  openNotePath?: string
  sources: { path: string; kind?: string; attached?: boolean }[]
}

/**
 * 搜索会顺带搜出别的客户。没读正文、答案里也没提到的，和这条回答无关，不能让下一句“这个客户”指到他身上。
 */
const GENERIC_TITLE_WORDS =
  /咨询|记录|笔记|复盘|方案|计划|总结|跟进|档案|客户|学员|老师|会议|纪要|逐字稿|文档|资料|大纲|草稿|模板|清单|内容|文章|课程|产品|第?[一二三四五六七八九十\d]+[次期版篇场份节月日年]?/gu

export function sourcesBehindAnswer<T extends { path: string; kind?: string }>(sources: T[], answer: string): T[] {
  return sources.filter((source) => {
    if (source.kind !== undefined && source.kind !== 'search') return true
    const title = sceneFileTitle(source.path)
    // “咨询记录”这种谁的文件名里都有的词，提到了也说明不了是哪一位。
    return answer.includes(title) && title.replace(GENERIC_TITLE_WORDS, '').trim().length > 0 ||
      answer.includes(`《${title}》`) ||
      title.split(/[\s_\-—·、，（）()【】[\]]+/u)
        .some((name) => name.replace(GENERIC_TITLE_WORDS, '').trim().length >= 2 && answer.includes(name))
  })
}

/** 上次查资料以后，用户换没换笔记；上次用的是不是清单里那篇，还是在库里另外找的。 */
export function relateToLastTurn(input: {
  currentPath?: string
  previousPath?: string
  attachmentPaths: string[]
  lastSourced?: LastSourcedTurn
}): { currentChanged: boolean; foundElsewhere: boolean; alsoElsewhere: boolean; foundPaths: string[] } {
  const { currentPath, lastSourced: last } = input
  if (!currentPath || last?.openNotePath === undefined) return { currentChanged: false, foundElsewhere: false, alsoElsewhere: false, foundPaths: [] }
  const same = (a: string, b: string) => normalizeScenePath(a) === normalizeScenePath(b)
  // 只是出现在搜索结果里，不算读过。
  const read = (path: string) => last.sources.some((source) =>
    source.kind !== undefined && source.kind !== 'search' && same(source.path, path))
  // 真读过打开那篇以外的文件，答案就出自读过的那几份，搜索结果里顺带出现的不算；当时是附件的也不算另外找的。
  const solid = last.sources.filter((source) => source.kind !== undefined && source.kind !== 'search')
  const used = (solid.some((source) => !same(source.path, last.openNotePath ?? '')) ? solid : last.sources)
    .filter((source) => !source.attached)
  const others = (known: string[]) => [...new Set(used.map((source) => source.path))]
    .filter((path) => !known.some((item) => same(path, item)))
  const usedOther = (known: string[]) => others(known).length > 0
  const near = [currentPath, ...input.attachmentPaths, ...(input.previousPath ? [input.previousPath] : [])]
  // 换过以后，“刚才那位”只有在上次读的正是“上一篇”时，才能指上一篇。
  if (!same(last.openNotePath, currentPath)) {
    // 上一篇没读、或者读了它又另外找到别的：“刚才那位”都不能直接当成上一篇，要看前面最近聊的是谁。
    const foundElsewhere = Boolean(input.previousPath &&
      (!read(input.previousPath) || usedOther([input.previousPath, ...input.attachmentPaths])))
    return { currentChanged: true, foundElsewhere, alsoElsewhere: false, foundPaths: others(near) }
  }
  const foundElsewhere = !read(currentPath) && usedOther([currentPath, ...input.attachmentPaths])
  // 先白读了打开的这篇、再去库里找到别的：答案说的是哪份，只有看前面的回答才知道。
  const alsoElsewhere = read(currentPath) && usedOther(near)
  return { currentChanged: false, foundElsewhere, alsoElsewhere, foundPaths: foundElsewhere || alsoElsewhere ? others(near) : [] }
}

/**
 * “刚才那篇”是哪篇：最近读过的、不是现在打开的这篇。换到新笔记又问了几句以后，仍要能说出刚才那篇，
 * 所以围着现在这篇问的几轮跳过去，不占名额（名额 6 条＝三问三答）。
 */
export function previousNotePath(
  turns: { sources?: (ConversationVaultSource & { attached?: boolean })[] }[],
  currentPath: string | undefined,
): string | undefined {
  const isCurrent = (path: string) => currentPath !== undefined && normalizeScenePath(path) === normalizeScenePath(currentPath)
  let budget = 6
  let foundOther = false
  let skipped = false
  const attached = new Set<string>()
  for (let index = turns.length - 1; index >= 0 && budget > 0; index--, budget--) {
    const sources = turns[index].sources ?? []
    for (const source of sources) if (source.attached) attached.add(normalizeScenePath(source.path))
    const path = selectLockedConversationSource(sources)
    const others = sources.filter((source) => !source.attached && !isCurrent(source.path))
    if (path && !isCurrent(path)) {
      // 当过附件的：还选着时本来就在清单里，清除以后不该再回来；也不能退回更早聊的那一位。
      // 中间另外查过别的客户，“刚才那位”就说不准是谁，不翻出更早的。
      return attached.has(normalizeScenePath(path)) || (skipped && foundOther) ? undefined : path
    }
    if (path) {
      if (foundOther || others.length > 0) {
        // 同一问里另外读过一份：上一问的由“刚才在库里找到的”去列；更早的，那份就是“刚才那篇”。不再往前翻。
        const read = [...new Set(others.filter((source) => source.kind !== undefined && source.kind !== 'search').map((source) => source.path))]
        return skipped && !foundOther && read.length === 1 && !attached.has(normalizeScenePath(read[0])) ? read[0] : undefined
      }
      skipped = true
      budget += 2
    } else if (others.length > 0) foundOther = true
  }
  return undefined
}

/** 本机读取总闸：任何工具、补读、续跑在碰文件之前都要问一次。 */
export interface VaultReadAccess {
  isDenied: (path: string) => boolean
  /** 这个文件夹里有没有被点掉的文件；整夹移动、删除前要查。 */
  deniedUnder?: (folder: string) => string | undefined
  /** 服务端打开新方式后，读取结果才附带“没读全”的说明；关闭时和旧版一致。 */
  limitNotes?: () => boolean
  /** 马上要读这一篇的正文；callId 是哪一次调用。 */
  reading?: (path: string, callId?: string) => void
  /** 先找再写打开后，搜索放宽一些，片段给短一些（只用来挑文件）。 */
  broadSearch?: () => boolean
}

export const SCENE_MAX_FILES = 24
export const SCENE_TITLE_MAX_CHARS = 120
export const EXCLUDED_FILE_TOOL_MESSAGE =
  '用户点了 ×，这份文件现在不能读。不要换别的方式再试，也不要猜它的内容；' +
  '需要用到它时，告诉用户重新打开或重新勾选这份文件就能恢复。'
export const EXCLUDED_CURRENT_NOTE_MESSAGE =
  '这份文件你已经点了 ×，AI 看不到它。需要用它时，把它关掉再重新打开，然后重新发送。'

export function normalizeScenePath(path: string): string {
  return path.normalize('NFC').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
}

export function sceneFileTitle(path: string): string {
  const name = (path.split('/').at(-1) ?? path).replace(/\.md$/iu, '')
  // 标题是用户资料，不能带换行或协议标记混进系统说明。
  const clean = name.replace(/[\p{Cc}<>]/gu, ' ').replace(/\s+/gu, ' ').trim()
  return (clean || '未命名').slice(0, SCENE_TITLE_MAX_CHARS)
}

/** 每份文件显示的名字：不重名就用标题，重名的带上刚好能分清的上级文件夹，例如“记录（甲/咨询）”。 */
export function distinctSceneTitles(paths: string[]): Map<string, string> {
  const groups = new Map<string, string[]>()
  for (const key of new Set(paths.map(normalizeScenePath))) {
    const title = sceneFileTitle(key)
    groups.set(title, [...(groups.get(title) ?? []), key])
  }
  const titles = new Map<string, string>()
  for (const [title, keys] of groups) {
    if (keys.length === 1) {
      titles.set(keys[0], title)
      continue
    }
    const label = (key: string, depth: number) =>
      key.split('/').slice(0, -1).slice(-depth).map(sceneFileTitle).join('/') || '根目录'
    let depth = 1
    while (depth < 12 && new Set(keys.map((key) => label(key, depth))).size < keys.length) depth += 1
    for (const key of keys) titles.set(key, `${title}（${label(key, depth)}）`)
  }
  return titles
}

function decodeLink(target: string): string {
  try {
    return decodeURIComponent(target)
  } catch {
    return target
  }
}

/** obsidian://open?vault=…&file=… 里指的那份文件。 */
function obsidianLinkTarget(uri: string): string {
  let target = (/[?&](?:file|path)=([^&#]*)/iu.exec(uri)?.[1] ?? '').replace(/[.,;:!?'"]+$/u, '')
  while (target.endsWith(')') && target.split(')').length > target.split('(').length) target = target.slice(0, -1)
  return decodeLink(target)
}

/** 把指向笔记的链接（双链、Markdown 链接、obsidian:// 链接）从文字里取出来，剩下的文字另外返回。 */
function splitNoteLinks(text: string): { targets: string[]; rest: string } {
  const targets: string[] = []
  // 链接上显示的字说的就是它指向的那份，不再当普通文字找一遍。
  const take = (target: string): string => {
    targets.push(target)
    return ' '
  }
  const rest = text
    .replace(/\[\[([^[\]|]+?)\\?(?:\|[^[\]]*)?\]\]/gu, (_all, target: string) => take(target))
    .replace(/\[[^[\]]*\]\(<?((?:[^()<>]|\([^()]*\))*)>?\)/gu, (all: string, raw: string) => {
      if (/^obsidian:/iu.test(raw)) return take(obsidianLinkTarget(raw))
      const target = raw.replace(/\s+"[^"]*"$/u, '')
      return /^[a-z][a-z0-9+.-]*:/iu.test(target) ? all : take(decodeLink(target))
    })
    .replace(/obsidian:\/\/[^\s<>，。：；！？、（）《》「」“”]+/giu, (uri) => {
      // Obsidian 复制出来的链接只有英文字符；后面直接接着写的中文多半是用户自己的话。
      const copied = /^[\x21-\x7e]+/u.exec(uri)?.[0] ?? uri
      take(obsidianLinkTarget(copied))
      if (copied === uri) return ' '
      // 手写的链接也可能带中文文件名，两种都认。
      if (!/%[0-9a-f]{2}/iu.test(copied)) take(obsidianLinkTarget(uri))
      return ` ${uri.slice(copied.length)} `
    })
  return { targets, rest }
}

/** 这段文字有没有提到这份文件。太短的名字（如「1」）到处会撞上，只认明确指文件的写法。 */
export function mentionsSceneFile(
  text: string,
  path: string,
  nearby: {
    /** 库里以同样文字结尾的更长文件名（“工作笔记.md”之于“笔记.md”），先去掉再找。 */
    longerNames?: string[]
    /** 正和它一起显示的同名文件：“计划（日报）”指日报/计划，不指归档/日报/计划。 */
    sameTitle?: string[]
  } = {},
): boolean {
  const plain = (value: string) => normalizeScenePath(value).replace(/\.md$/iu, '')
  const own = plain(path)
  const others = (nearby.sameTitle ?? []).map(plain)
  const { targets, rest } = splitNoteLinks(text.normalize('NFC'))
  // 链接写明了指哪份：带文件夹的按路径对，只写名字的按名字对。
  const linked = targets.some((raw) => {
    const target = plain(raw.split('#')[0].trim().replace(/^(?:\.{1,2}\/)+/u, '')).toLowerCase()
    if (!target || others.some((other) => other.toLowerCase() === target)) return false
    return own.toLowerCase() === target || own.toLowerCase().endsWith(`/${target}`) || target.endsWith(`/${own.toLowerCase()}`)
  })
  if (linked) return true

  const title = sceneFileTitle(path)
  // “周记（甲/咨询）”是插件自己给同名文件起的显示名。
  const labelsOf = (value: string) => {
    const folders = value.split('/').slice(0, -1).map(sceneFileTitle)
    return folders.length > 0 ? folders.map((_, index) => folders.slice(index).join('/')) : ['根目录']
  }
  const fullLabels = new Set(others.map((other) => labelsOf(other)[0]))
  const labels = labelsOf(own).filter((label, index) => index === 0 || !fullLabels.has(label))
  // 说的是另一份同名文件，先去掉再找。
  const aboutOthers = [
    ...(nearby.longerNames ?? []),
    ...others.flatMap((other) => [
      ...labelsOf(other).filter((label) => !labels.includes(label)).map((label) => `${title}（${label}）`),
      ...(other.includes('/') && !own.endsWith(`/${other}`) ? [other] : []),
    ]),
  ]
  const words = aboutOthers.reduce((left, other) => left.split(other).join(' '), rest)
  if (title.length >= 3) return words.includes(title)
  const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const name = normalizeScenePath(path).split('/').at(-1) ?? title
  // 普通引号里的词（“计划”）不算提到文件。
  return new RegExp(
    `${escaped(title)}（(?:${labels.map(escaped).join('|')})）|《(?:[^《》]*/)?${escaped(title)}(?:\\.md)?》|${escaped(name)}`, 'u',
  ).test(words)
}

export function buildSceneFiles(input: {
  currentPath?: string
  attachmentPaths?: string[]
  previousPath?: string
  foundPaths?: string[]
  isDenied?: (path: string) => boolean
}): SceneFile[] {
  const files: SceneFile[] = []
  const seen = new Set<string>()
  const add = (path: string | undefined, role: SceneFileRole) => {
    if (!path || files.length >= SCENE_MAX_FILES) return
    const key = normalizeScenePath(path)
    if (!key || seen.has(key) || input.isDenied?.(path)) return
    seen.add(key)
    files.push({ ref: `@${files.length + 1}`, role, title: sceneFileTitle(path), path })
  }
  add(input.currentPath, 'current')
  for (const path of input.attachmentPaths ?? []) add(path, 'attachment')
  add(input.previousPath, 'previous')
  for (const path of (input.foundPaths ?? []).slice(0, SCENE_MAX_FOUND)) add(path, 'found')
  const titles = distinctSceneTitles(files.map((file) => file.path))
  return files.map((file) => ({ ...file, title: titles.get(normalizeScenePath(file.path)) ?? file.title }))
}

export function sceneForApi(
  files: SceneFile[],
  currentExcluded: boolean,
  since: { currentChanged?: boolean; foundElsewhere?: boolean; alsoElsewhere?: boolean } = {},
): SceneForApi {
  const hasCurrent = files.some((file) => file.role === 'current')
  return {
    items: files.map(({ ref, role, title }) => ({ ref, role, title })),
    ...(currentExcluded ? { currentExcluded: true as const } : {}),
    ...(since.currentChanged && hasCurrent ? { currentChanged: true as const } : {}),
    ...(since.foundElsewhere && hasCurrent ? { foundElsewhere: true as const } : {}),
    ...(since.alsoElsewhere && hasCurrent ? { alsoElsewhere: true as const } : {}),
  }
}

/** 'unknown' 表示写了代号但清单里没有；undefined 表示这不是代号，按普通路径处理。 */
export function resolveSceneRef(
  value: unknown,
  files: SceneFile[],
  /** 库里真有这个准确路径时，以真实路径为准，不拿标题去猜。 */
  pathExists: (path: string) => boolean = () => false,
): SceneFile | 'unknown' | undefined {
  if (typeof value !== 'string') return undefined
  const code = /^\s*@(\d{1,2})\s*$/u.exec(value)
  if (code) return files.find((file) => file.ref === `@${code[1]}`) ?? 'unknown'
  const wanted = normalizeScenePath(value.trim())
  if (!wanted) return undefined
  const byPath = files.find((file) => normalizeScenePath(file.path) === wanted)
  if (byPath) return byPath
  if (pathExists(wanted)) return undefined
  // 模型有时在代号后面顺手带上标题，例如“@1《纪要》”。
  const loose = /^@(\d{1,2})(?=[\s《:：])/u.exec(wanted)
  if (loose) return files.find((file) => file.ref === `@${loose[1]}`) ?? 'unknown'
  // 或者直接写标题。只有清单里唯一对应时才认，避免读错同名文件。
  const title = wanted.replace(/^《|》$/gu, '').replace(/\.md$/iu, '')
  const exact = files.filter((file) => file.title === title)
  if (exact.length === 1) return exact[0]
  if (wanted.includes('/')) return undefined
  const byTitle = files.filter((file) => file.title === title || sceneFileTitle(file.path) === title)
  return byTitle.length === 1 ? byTitle[0] : undefined
}

const PLAN_BLOCK = /<<<VAULT_ORGANIZE_PLAN>>>[\s\S]*?<<<VAULT_ORGANIZE_PLAN_END>>>/gu

/** 操作方案里若直接写了代号，换成发送时锁定的真实路径；普通回答里的文字一律不动。 */
export function resolveSceneRefsInPlanText(text: string, files: SceneFile[]): string {
  if (files.length === 0 || !text.includes('@')) return text
  return text.replace(PLAN_BLOCK, (block) => block.replace(
    /("(?:path|from)"\s*:\s*)"@(\d{1,2})"/gu,
    (whole, prefix: string, digits: string) => {
      const file = files.find((item) => item.ref === `@${digits}`)
      return file ? `${prefix}${JSON.stringify(file.path)}` : whole
    },
  ))
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

const CONTENT_PATH = /"path"\s*:\s*("(?:[^"\\]|\\.)*")/gu

/**
 * 发送前的最后一道检查：被点掉的文件无论从哪条路进来，都不能出现在请求里。
 * 只看带路径的结构化字段；别的文件正文里碰巧提到它的名字不算。
 */
export function findDeniedPathInRequest(
  body: Record<string, unknown>,
  isDenied: (path: string) => boolean,
): string | undefined {
  const check = (value: unknown): string | undefined =>
    typeof value === 'string' && value && isDenied(value) ? value : undefined
  const fromOutput = (output: unknown): string | undefined => {
    if (typeof output !== 'string') return undefined
    for (const match of output.matchAll(CONTENT_PATH)) {
      try {
        const hit = check(JSON.parse(match[1]))
        if (hit) return hit
      } catch {
        // 截断的 JSON 片段跳过；完整字段仍会逐个检查。
      }
    }
    return undefined
  }
  if (isRecord(body.noteContext)) {
    const hit = check(body.noteContext.path)
    if (hit) return hit
  }
  if (isRecord(body.authorizedContent) && Array.isArray(body.authorizedContent.items)) {
    for (const item of body.authorizedContent.items) {
      const hit = isRecord(item) ? check(item.path) : undefined
      if (hit) return hit
    }
  }
  const pendingTask = isRecord(body.vaultAgent) ? body.vaultAgent.pendingTask : undefined
  for (const checkpoint of [body.batchCheckpoint, isRecord(pendingTask) ? pendingTask.batchCheckpoint : undefined]) {
    if (!isRecord(checkpoint)) continue
    for (const list of [checkpoint.remainingPaths, checkpoint.failedPaths, checkpoint.partialReads]) {
      if (!Array.isArray(list)) continue
      for (const item of list) {
        const hit = check(isRecord(item) ? item.path : item)
        if (hit) return hit
      }
    }
  }
  const agentResults = isRecord(body.vaultAgent) ? body.vaultAgent.toolResults : undefined
  for (const results of [agentResults, body.toolOutputs]) {
    if (!Array.isArray(results)) continue
    for (const item of results) {
      const hit = isRecord(item) ? fromOutput(item.output) : undefined
      if (hit) return hit
    }
  }
  return fromOutput(body.taskMemory)
}

/**
 * AI 说读完了某份，其实只搜到片段或只读了开头。按真正交给它的内容核对，返回第一份说过头的。
 */
export function findOverclaimedRead(
  answer: string,
  items: { title: string; path?: string; kind: string; full?: boolean }[],
): { title: string; path?: string; kind: string } | undefined {
  const sentences = answer.split(/[。！？!?\n]/u)
  return items.find((item) => {
    if (item.full || item.kind === 'inline') return false
    const base = (one: { title: string; path?: string }) => (one.path ? sceneFileTitle(one.path) : one.title)
    // 同名的几份要带上文件夹才算点名，读完甲的不能算成没读完乙的。
    const title = items.some((other) => other !== item && base(other) === base(item)) ? item.title : base(item)
    if (title.length < 2) return false
    const claim = item.kind === 'search'
      ? /读了|读完|读过|看了|看完|看过|通读|全文|从头到尾/u
      : /读完|看完|通读|全文|从头到尾|完整(?:地)?(?:读|看)/u
    return sentences.some((sentence) => {
      const at = sentence.indexOf(title)
      if (at < 0 || NOT_READ.test(sentence)) return false
      // 老实说了只看一部分的不算；“读完了《甲》，以下是摘要”不是在说只读了摘要。
      if (/(?:只|仅|才)(?:是)?(?:看|读|搜)/u.test(sentence.slice(Math.max(0, at - 12), at))) return false
      if (/^[》」”"]?(?:的|里|中)?(?:搜索(?:到的)?)?(?:片段|摘要|一?部分|开头|前面|前\s*[\d,，]+)/u.test(sentence.slice(at + title.length))) return false
      return claim.test(sentence.slice(Math.max(0, at - 16), at + title.length + 16))
    })
  })
}

const READ_VERB = '(?:读了|读完|读过|看了|看完|看过|根据|基于|依据|按照|参考了|结合了|从)'
const NOT_READ = /(?:没有?|未|不|别|无需|不用|尚未|还没)(?:有|能|再|去|会|需要)?(?:读|看|打开|参考|使用|用)/u

/**
 * AI 说用了某份文件、本轮却没有任何读取回执。只认清单里的准确标题，否定句
 * （“我没有读《A》”）不算。找到后由调用方让 AI 先读再答，本机不替它决定。
 */
export function findUnreadSceneClaim(input: {
  answer: string
  files: SceneFile[]
  /** 本轮真的读到正文的，以及仍在对话里、之前读过的路径。 */
  knownPaths: ReadonlySet<string>
}): SceneFile | undefined {
  const sentences = input.answer.split(/[。！？!?\n]/u)
  const known = (file: SceneFile) => input.knownPaths.has(normalizeScenePath(file.path))
  for (const file of input.files) {
    // 刚才在库里找到的，可能只看过片段；提到标题不等于声称读了全文。
    if (file.role === 'found' || known(file)) continue
    const sameTitle = input.files.filter((other) => other !== file && sceneFileTitle(other.path) === sceneFileTitle(file.path))
    // 同名的几份里读过任何一份，只写标题就无法断定说的是哪份；带了文件夹的写法才算点名。
    const title = sameTitle.some(known) ? file.title : sceneFileTitle(file.path)
    if (title.length < 2) continue
    // 同名的另一份写成《纪要（乙）》时，说的是乙，不算提到这份。
    const longer = input.files.filter((other) => other !== file).flatMap((other) => [other.title, sceneFileTitle(other.path)])
      .filter((other) => other !== title && other !== file.title && other.includes(title))
    for (const raw of sentences) {
      // “本周计划”里也有“计划”两个字，先把说别的文件的部分去掉。
      const sentence = longer.reduce((rest, other) => rest.split(other).join(' '), raw)
        .replace(/《([^《》]*)》/gu, (all, inner: string) => {
          const named = inner.replace(/\.md$/iu, '')
          return named === title || named.endsWith(`/${title}`) || named.startsWith(`${title}（`) ? all : ' '
        })
      const at = sentence.indexOf(title)
      if (at < 0 || NOT_READ.test(sentence)) continue
      const near = sentence.slice(Math.max(0, at - 16), at + title.length + 16)
      if (new RegExp(READ_VERB, 'u').test(near) || /(?:里|中)(?:写|提到|说|记录|的内容)/u.test(near)) {
        return file
      }
    }
  }
  return undefined
}

const titleKey = (text: string): string =>
  text.normalize('NFKC').toLocaleLowerCase().replace(/[\s_\-—·.,，。、（）()《》「」“”"'的]/gu, '')

/**
 * “在明年的三件事里加一条”“何姐的跟进里补一句”没说是笔记，AI 会当成云端任务或客户管理去写。
 * 库里正好有这个名字的笔记，就是要改那篇。点名说任务、待办、客户管理的不算。
 */
export function namedNoteToEdit(question: string, titles: string[]): string | undefined {
  const text = question.normalize('NFKC').replace(/\s+/g, '')
  if (text.length > 400) return undefined
  const match = /(?:^|[,，。;；!！?？:：])(?:请|麻烦|帮我|你|再|顺便)*(?:在|往|给|把|将)?([^,，。;；!！?？:：]{2,24}?)(?:这篇|那篇|这份|那份)?(?:笔记|文档)?(?:里面|里边|里|中|后面|末尾|最后).{0,40}?(?:加|补|添|写上|写进|改成|改为|改一下|删掉|去掉|换成)/u.exec(text)
  if (!match) return undefined
  // 只看他要写到哪里：“加一条《客户管理入门》”里的客户管理是内容，不是去处。
  // 明说要云端任务、要到点提醒他的，不是改笔记；书名号、引号里和冒号后面是要写进去的字，不算。
  const end = match.index + match[0].length
  const instruction = text.slice(match.index, end) + text.slice(end).split(/[:：]/u)[0].replace(/《[^》]*》|“[^”]*”|「[^」]*」|"[^"]*"/gu, '')
  if (/任务|待办|客户管理|客户库|客户系统|管理系统|crm|工作台/iu.test(match[1]) ||
    /提醒我/u.test(text.slice(0, end)) || /云端任务|任务清单|提醒我|定时提醒/u.test(instruction)) return undefined
  const key = titleKey(match[1])
  if (key.length < 3) return undefined
  // 名字要对得上。他没说日期、编号时，标题前面带日期、编号的也认；说了就必须一样（2026年计划 / 2025年计划）。
  return titles.find((title) => titleKey(title) === key) ??
    (/^\d/u.test(key) ? undefined : titles.find((title) => titleKey(title).replace(/^\d+/u, '') === key))
}

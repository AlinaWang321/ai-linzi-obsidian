/**
 * 主对话当前笔记的最小授权判断。
 *
 * v0.7.18 起不再让用户维护一个长期勾选状态。只有本轮文字明确要求处理当前
 * 打开的内容，或正在继续上一轮已经读取过的当前笔记任务，才读取单篇正文。
 */

const THIS_NOTE =
  /(?:当前|这篇|这份|这个|正在打开的|刚打开的|我打开的|屏幕上的).{0,8}(?:笔记|文档|文件|文章|逐字稿|稿子|内容|记录|会议|周报|日报|复盘)/u

/**
 * “润色这段，参考我写过的口播：「……」”：要改的文字就在这句话里，不是打开的那篇。
 * 只认引号紧跟着“这段”，或中间只隔一句“参考/结合……”的；
 * “这段开头换成「……」”“改这段，保留原句：「……」”改的还是打开的那篇，不算。
 */
const PASTED_PASSAGE =
  /这段(?:话|文字|内容)?(?:(?!换成|改成|改为|写成|替换|加上|插入|补上|删掉|保留|留下|开头|结尾)[^,。;:"“「『]){0,12}(?:,(?:参考|结合|根据|基于|按|照)[^,。;:"“「『]{0,30}[:,]|[:,]?)["“「『][^"”」』]{8}/u

/** “这段”说的是用户自己贴在这句话里的文字。文字要先去掉空白、转成半角标点。 */
function meansPastedPassage(normalized: string): boolean {
  return !THIS_NOTE.test(normalized) && !normalized.includes('打开') && PASTED_PASSAGE.test(normalized)
}

const CURRENT_NOTE_ACTION =
  /(?:读|读取|看看|查看|分析|总结|整理|提炼|检查|评价|诊断|建议|判断|回答|规划|设计|生成|变成|转成|转换(?:成|为)|做|写|修改|改写|润色|续写|翻译|压缩|扩写|优化|排版|配图|处理|覆盖|替换全文|整篇替换|写回|更新到|更新进|删除|删掉|移入回收站|移入废纸篓)/u

// 当前笔记正文属于用户材料。提到“当前笔记”不等于授权；只要同一句里明确
// 说不要读取/使用/附带，否定语义就必须先于上面的关键词命中。这里单独处理
// 内容来源，不和“不要写入”混用，避免把只读请求误判成“不要读取”。
const SOURCE_DENIAL = '(?:不要|不得|不用|无需|别|勿|禁止|不允许|不准)'
const SOURCE_ACTION =
  '(?:读(?:取)?|使用|参考|查看|分析|处理|带上|附带|载入|上传|发送(?:给模型)?|作为(?:本轮)?(?:主要)?材料|当作(?:本轮)?(?:主要)?材料)'
const CURRENT_NOTE_SOURCE =
  '(?:(?:当前|这篇|这份|这个|正在打开的|刚打开的|我打开的|屏幕上的).{0,8}(?:笔记|文档|文件|文章|逐字稿|稿子|内容|记录|会议|周报|日报|复盘)|这段(?:文字|内容)?)'
const CLAUSE_CHARS = '[^，,。！!？?；;\\n]'

const CURRENT_NOTE_SOURCE_DENIAL = new RegExp(
  `(?:${SOURCE_DENIAL}(?!只(?:${SOURCE_ACTION}))${CLAUSE_CHARS}{0,24}?${SOURCE_ACTION}${CLAUSE_CHARS}{0,16}?${CURRENT_NOTE_SOURCE}` +
    `|${SOURCE_DENIAL}${CLAUSE_CHARS}{0,24}?${CURRENT_NOTE_SOURCE}${CLAUSE_CHARS}{0,16}?${SOURCE_ACTION}` +
    `|${CURRENT_NOTE_SOURCE}${CLAUSE_CHARS}{0,16}?${SOURCE_DENIAL}${CLAUSE_CHARS}{0,16}?${SOURCE_ACTION})`,
  'u',
)

const ALL_USER_CONTENT_SOURCE =
  '(?:(?:(?:任何|全部|所有)(?:我的|本地|业务|用户)?|(?:我的|本地|业务|用户))(?:文件|笔记|文档|文章|材料|内容|正文))'
const ALL_USER_CONTENT_SOURCE_DENIAL = new RegExp(
  `(?:${SOURCE_DENIAL}(?!只(?:${SOURCE_ACTION}))${CLAUSE_CHARS}{0,24}?${SOURCE_ACTION}${CLAUSE_CHARS}{0,16}?${ALL_USER_CONTENT_SOURCE}` +
    `|${ALL_USER_CONTENT_SOURCE}${CLAUSE_CHARS}{0,20}?${SOURCE_DENIAL}${CLAUSE_CHARS}{0,16}?${SOURCE_ACTION})`,
  'u',
)

const CURRENT_NOTE_SCOPE_EXPANSION = new RegExp(
  `${SOURCE_DENIAL}(?:只|仅)${SOURCE_ACTION}${CLAUSE_CHARS}{0,12}?${CURRENT_NOTE_SOURCE}` +
    `${CLAUSE_CHARS}{0,28}?(?:还要|也要|同时|并且|结合|参考)`,
  'u',
)

const CONTINUING_CURRENT_NOTE =
  /^(?:继续|接着|再(?:帮我)?|然后|按这个|基于这个|把它|把这篇|把这段|改成|修改为|再改|再优化|再润色|再短一点|再长一点|同样)/u

const ACTIVE_CURRENT_NOTE_REFERENCE =
  /(?:当前|正在打开的|刚打开的|我打开的|屏幕上的).{0,8}(?:笔记|文档|文件|文章|逐字稿|稿子|内容|记录|会议|周报|日报|复盘)/u

const CURRENT_NOTE_RECOVERY =
  /^(?:(?:就是|(?:这|它)(?:就是|明明是|已经是)?)(?:完整(?:版|的)?|全文|全部内容)|(?:你)?为什么(?:读|看|找|识别)(?:不|没)(?:到|了)?|(?:你)?(?:读|看|找)(?:错|漏)(?:了|的)?|重新(?:读|看|处理)(?:这篇|这份|这个|刚才|上面)|就是(?:这篇|这份|这个)|按(?:刚才|上面|前面)(?:那篇|那份|的内容)?继续)/u

export type CurrentNoteReference = 'active' | 'locked' | 'none'

export interface ConversationVaultSource {
  sourceId: string
  path: string
  kind?: 'current-note' | 'search' | 'read' | 'batch-read'
}

const SOURCE_RANK = { 'current-note': 3, read: 2, 'batch-read': 1, search: 0 } as const

/** 同一份文件既读过又被搜到时，留“读过”的那条，否则下一轮不知道“上一篇”是哪篇。 */
export function keepStrongestSources<T extends ConversationVaultSource>(sources: T[]): T[] {
  const byPath = new Map<string, T>()
  const rank = (source: T) => SOURCE_RANK[source.kind ?? 'search']
  for (const source of sources) {
    const known = byPath.get(source.path)
    if (!known || rank(source) >= rank(known)) byPath.set(source.path, source)
  }
  return [...byPath.values()]
}

/**
 * 延续对话只锁定高置信来源：显式当前笔记，或本轮唯一一份被 read_note
 * 真正读取的正文。搜索候选和批量读取永远不能偷偷变成下一轮的“这篇文章”。
 */
export function selectLockedConversationSource(
  sources: ConversationVaultSource[],
): string | undefined {
  const current = sources.find((source) =>
    source.kind === 'current-note' || source.sourceId.startsWith('current-note:'),
  )
  if (current?.path) return current.path
  const readPaths = [...new Set(
    sources
      .filter((source) => source.kind === 'read')
      .map((source) => source.path)
      .filter(Boolean),
  )]
  return readPaths.length === 1 ? readPaths[0] : undefined
}

const BROADER_VAULT_SCOPE =
  /(?:(?:整个|全部|全库|全仓库).{0,4}(?:vault|obsidian|知识库|仓库|文件|笔记|资料)|(?:其他|相关|更多).{0,4}(?:笔记|文档|文件|资料|内容)|(?:vault|obsidian|知识库|仓库|文件夹|目录)(?:里|中|内|下)?)/iu

const BROADER_VAULT_ACTION =
  /(?:搜索|查找|检索|遍历|扫描|对照|结合|参考|关联|补充)/u

export interface OpenMarkdownSelection {
  activePath?: string
  recentRootPath?: string
  lastActivePath?: string
  openPaths: string[]
}

/**
 * “最近打开过”不等于“当前仍授权”。只有仍存在于 Markdown 标签页里的文件，
 * 才能成为当前笔记；所有标签页关闭后必须返回 undefined。
 */
export function selectCurrentOpenMarkdownPath(
  selection: OpenMarkdownSelection,
): string | undefined {
  const open = new Set(selection.openPaths)
  for (const candidate of [
    selection.activePath,
    selection.recentRootPath,
    selection.lastActivePath,
  ]) {
    if (candidate && open.has(candidate)) return candidate
  }
  return selection.openPaths.length === 1 ? selection.openPaths[0] : undefined
}

export function isExplicitCurrentNoteIntent(text: string): boolean {
  const normalized = text.normalize('NFKC').replace(/\s+/g, '')
  if (
    isAllUserContentSourceExplicitlyDenied(normalized) ||
    isCurrentNoteSourceExplicitlyDenied(normalized)
  ) return false
  if (!THIS_NOTE.test(normalized) && !normalized.includes('这段')) return false
  return CURRENT_NOTE_ACTION.test(normalized)
}

/**
 * 只说了“这段”，冒号、引号或换行后面还跟着一些字：可能是自己贴的。打开着笔记时照旧带上那篇；
 * 一篇都没打开时不该报“请先点开笔记”，也不按话里出现的文件名去找别的笔记，交给 AI 看这句话本身。
 */
export function mayCarryOwnPassage(text: string): boolean {
  const normalized = text.normalize('NFKC').replace(/\s+/g, '')
  return meansPastedPassage(normalized) || (!THIS_NOTE.test(normalized) && /这段[^]{0,60}?[:：“「『"\n][^]{20}/u.test(text))
}

/** 明确拒绝读取当前打开/上文锁定的那篇材料。 */
export function isCurrentNoteSourceExplicitlyDenied(text: string): boolean {
  const normalized = text.normalize('NFKC').replace(/\s+/g, '')
  // “不要只读取当前笔记，还要结合其他资料”是在扩大范围，当前笔记仍获授权。
  if (CURRENT_NOTE_SCOPE_EXPANSION.test(normalized)) return false
  return CURRENT_NOTE_SOURCE_DENIAL.test(normalized)
}

/** 明确拒绝读取任何用户/业务正文；Skill 自身的说明和脚本不属于这里。 */
export function isAllUserContentSourceExplicitlyDenied(text: string): boolean {
  const normalized = text.normalize('NFKC').replace(/\s+/g, '')
  return ALL_USER_CONTENT_SOURCE_DENIAL.test(normalized)
}

export function shouldUseCurrentNote(text: string, continuingCurrentNoteTask = false): boolean {
  const normalized = text.normalize('NFKC').replace(/\s+/g, '')
  if (
    isAllUserContentSourceExplicitlyDenied(normalized) ||
    isCurrentNoteSourceExplicitlyDenied(normalized)
  ) return false
  if (!continuingCurrentNoteTask && meansPastedPassage(normalized)) return false
  if (isExplicitCurrentNoteIntent(normalized)) return true
  return continuingCurrentNoteTask && CONTINUING_CURRENT_NOTE.test(normalized)
}

/**
 * 当前笔记来源优先级：
 * 1. “当前/正在打开”明确指向此刻的编辑器标签；
 * 2. “这篇/继续/为什么读不到”在已有来源时沿用上文锁定路径；
 * 3. 上文没有来源时，“这篇笔记”回退到当前打开的 Markdown。
 */
export function resolveCurrentNoteReference(
  text: string,
  hasLockedContext: boolean,
  /** 填 false 就不管话里有没有贴文字，判断和 0.7.133 完全一样。 */
  seesPassage = true,
): CurrentNoteReference {
  const normalized = text.normalize('NFKC').replace(/\s+/g, '')
  if (
    isAllUserContentSourceExplicitlyDenied(normalized) ||
    isCurrentNoteSourceExplicitlyDenied(normalized)
  ) return 'none'
  // 已经锁定一篇时照旧跟着那一篇：“继续改这段：「……」”不能丢掉它，去读此刻打开的别的笔记。
  if (seesPassage && !hasLockedContext && meansPastedPassage(normalized)) return 'none'
  if (isExplicitCurrentNoteIntent(normalized)) {
    if (ACTIVE_CURRENT_NOTE_REFERENCE.test(normalized)) return 'active'
    return hasLockedContext ? 'locked' : 'active'
  }
  if (hasLockedContext && (
    CONTINUING_CURRENT_NOTE.test(normalized) ||
    CURRENT_NOTE_RECOVERY.test(normalized)
  )) return 'locked'
  return 'none'
}

/**
 * “处理这篇笔记”已经把正文锁定，不应再自动把同名/相似文件搜一遍。
 * 只有用户同时明确要求把搜索范围扩到知识库、目录、其他资料时，才进入 Vault 工具循环。
 */
export function shouldSearchVaultBeyondCurrentNote(text: string): boolean {
  const normalized = text.normalize('NFKC').replace(/\s+/g, '')
  return BROADER_VAULT_SCOPE.test(normalized) && BROADER_VAULT_ACTION.test(normalized)
}

const NOTE_OBJECT =
  /(?:当前|这篇|这份|这个|正在打开的|刚打开的|我打开的|屏幕上的).{0,8}(?:笔记|文档|文件|文章|逐字稿|稿子|内容|记录|会议|周报|日报|复盘)/u
const PASTED_TEXT_MIN_CHARS = 800

/** “不要用这篇、不用当前笔记”：只认否定词紧跟着“用”和笔记，不碰“不要用太正式的语气改这篇”。 */
const REFUSES_CURRENT_NOTE = new RegExp(
  `(?:(?:不要|别|不得|不必|无需|不用|先别|先不)(?:再)?(?:用|使用|看|管|参考|读)?(?:到|上|我)?${CURRENT_NOTE_SOURCE}` +
    // “当前笔记不要用，……”：后面必须断句，免得把“这篇笔记不要用太正式的语气”当成不用这篇。
    `|${CURRENT_NOTE_SOURCE}(?:就|先|都)?(?:不要|别|不必|无需|不用)(?:再)?(?:用|使用|看|管|参考|读|带)(?:了|啦|它|上)?(?=$|[,，。.！!？?；;]))`, 'u')

export function refusesCurrentNote(text: string): boolean {
  return REFUSES_CURRENT_NOTE.test(text.normalize('NFKC').replace(/\s+/g, ''))
}

const NOTE_PART = /(?:(?:当前|打开的|这[篇份个])?(?:笔记|文档|文件|文章|逐字稿|稿子|内容|记录|会议|周报|日报|复盘|这段)|这[篇份])(?:的|里|中)(?:原|旧|小|大|副)?(?:标题|题目|开头|结尾|语气|口吻|风格|格式|结构|排版|观点|说法|名字|配图|图片)/gu

/** “不要用这篇文章的原标题”说的是标题，不是整篇：判断要不要用那篇之前先拿掉这种说法。 */
export function withoutNoteParts(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, '').replace(NOTE_PART, '')
}

/**
 * 明确点名“当前这篇笔记”。“这段文字”和贴了一大段内容的消息不算：那多半是
 * 在说用户自己贴的文字，交给 AI 结合手边文件清单判断。
 */
export function namesCurrentNote(text: string): boolean {
  const normalized = text.normalize('NFKC').replace(/\s+/g, '')
  return normalized.length <= PASTED_TEXT_MIN_CHARS && NOTE_OBJECT.test(normalized)
}

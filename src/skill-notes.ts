import { isAllUserContentSourceExplicitlyDenied, isCurrentNoteSourceExplicitlyDenied, refusesCurrentNote, withoutNoteParts } from './current-note-intent'
import { refusesNamedFile } from './local-skill-core'
import { deniesNotes } from './vault-agent-core'

/**
 * 技能按钮动笔前，决定这次用哪几篇笔记。
 * 顺序：先听用户这次说的 → 没说就按技能的规矩 → 都没写才由 AI 判断。搜索和读取都在本机。
 */
export type NoteAwareSkill = 'wechat-writer' | 'topic-radar'

export const SKILL_NOTES_LIMITS = {
  /** 判断材料够不够，只看打开那篇的开头。 */
  current: 6_000,
  candidates: 24,
  excerpt: 900,
  perNote: 20_000,
  longest: 200_000,
  total: 80_000,
} as const

export interface SkillNoteDecision {
  useCurrent: boolean
  queries: string[]
  use: string[]
  missing: string
}

export interface SkillNote {
  path: string
  title: string
  folder: string
  date: string
  text: string
  /** 太长，只带了前面一部分。 */
  partial: boolean
  /** AI 以前写的、还没发布的稿子，里面的经历不能当真事。 */
  draft?: boolean
}

export interface SkillNotesResult {
  useCurrent: boolean
  notes: SkillNote[]
  /** 用户点名要、却没找到的。 */
  missing: string
  searched: boolean
  /** 中途断了：没翻成，要停下来告诉用户，不自作主张换成别的笔记。 */
  failed: boolean
  /** 打开的那篇给 AI 看过，最后没用上。 */
  sawCurrent: boolean
}

export interface SkillNotesDeps {
  /** 云端回来的内容先核对格式再用。 */
  ask: (body: Record<string, unknown>) => Promise<unknown>
  search: (query: string) => Promise<{ path: string; excerpt: string }[]>
  read: (path: string, maxChars: number) => Promise<{ text: string; partial: boolean }>
  describe: (path: string) => { title: string; folder: string; date: string; draft?: boolean }
  progress: (text: string) => void
  /** 插件和 Skill 的文件夹、点过 × 的：每次要发出去之前都重新问一遍。 */
  blocked: (path: string) => boolean
}

const plain = (text: string) => text.normalize('NFKC').replace(/[^\S\n]+/gu, '')
const clauses = (text: string) => plain(text).split(/[,，。;；!！?？\n]/u).filter(Boolean)
const NEGATED = /不要|别(?!的|人|处|家)|不用|不必|无需|不想|不许|不准|不需要|不看|不读|不翻|不找|不查|不参考|不引用|勿|禁止/u
const OPEN_NOTE = '(?:(?:这|本|当前这?|打开的?[这那]?|正在看的?[这那]?)一?(?:篇|份)|(?:当前|打开的|正在看的)(?:笔记|文档|文章|稿子))'
const POINTS = new RegExp(`(?:用|看|据|参考|结合|按|照|基于|把|将|从|以|就|只|改写|扩写)(?:我)?${OPEN_NOTE}|(?:当前|打开的|正在看的)(?:笔记|文档|文章|稿子)`, 'u')
// “别用这篇的语气”说的是语气，不算。
const REFUSES = new RegExp(`(?:不要|别|不用|不必|无需|不想|不许|不准|不需要|不|勿|禁止)(?:再|去)?(?:用|使用|看|查看|读|读取|管|参考|结合|根据|引用|打开|翻)(?:到|上)?${OPEN_NOTE}(?!的|里|中)`, 'u')

/** 不要用打开的这篇。 */
export function refusesOpenNote(request: string): boolean {
  const said = withoutNoteParts(request)
  return refusesCurrentNote(said) || isCurrentNoteSourceExplicitlyDenied(said) || REFUSES.test(said)
}

/** 说的就是要用打开的那一篇。“这篇文章写给新手”说的是要写的那篇，“别用这篇”是不要，都不算。 */
export function pointsAtOpenNote(request: string): boolean {
  return !refusesOpenNote(request) && clauses(request).some((part) => !NEGATED.test(part) && POINTS.test(part))
}

/** 这半句是在点名要某些笔记。“根据常识写”“结合我说的写”不算。 */
const asksForNotes = (part: string) => !NEGATED.test(part) && (/《[^》]+》/u.test(part) ||
  /(?:结合|参考|根据|基于|引用|用|看看|找找|翻翻|按)[^,，]{0,16}(?:笔记|复盘|记录|文章|资料|档案|文档|逐字稿|[那几][篇份]|以前|之前|过去|(?:写|讲|说)过)/u.test(part))

/** 整句都是不要看笔记。“不要看客户笔记，结合复盘写”只是不要其中一部分，“不要看当前笔记”只是不要这一篇。 */
export function refusesAllNotes(request: string): boolean {
  if (isAllUserContentSourceExplicitlyDenied(request)) return true
  const parts = clauses(request)
  return parts.some((part) => deniesNotes(part) && !refusesOpenNote(part)) && !parts.some(asksForNotes)
}

/** 话里提到不看、不用笔记，又没认准是哪一种：先不把正文发出去，只让 AI 按他的话判断。 */
export function mentionsRefusal(request: string): boolean {
  return clauses(request).some((part) => NEGATED.test(part) && /笔记|资料|文件|文档|文章|档案|记录|稿|当前|打开的|[这那本][篇份]/u.test(part))
}

/**
 * 话里有“某样东西别看”的意思：搜到的先只给标题，不给片段，由 AI 按他的话挑，挑中了才读正文。
 * 宁可多认：认多了只是少给几段片段。这里不去猜他不让看的是哪一篇，猜不准。
 */
const HOLDS_BACK = /不(?!错|过是|仅|但|光|断|论|管|同|知道|是|会|敢|够|太|怎么|好意思)|别(?!的|人|处|家)|勿|禁|拒|无需|避免|除了|除外|除开|排除|忽略|跳过|保密|机密|私密|私人|隐私|自己[看留]|放着|没(?:有)?(?:权限|资格|必要)|没你|无权|无关|甭|略过|内部|只有我/gu
const KEPT_BACK = /[读翻查《碰动拿提传]|看(?!好|重|到|来|起)|用(?!太|得|词|语|户|心|力)|打开|参考|引用|结合|带上|发给|发出|公开|泄露|说出去|给(?:你|AI|ai)|笔记|资料|文件|文档|文章|材料|素材|档案|记录|日记|复盘|名单|稿|当前|[这那][一几]?[篇份本]|\.[a-z]{2,4}/u
export function holdsSomethingBack(request: string): boolean {
  return request.normalize('NFKC').split(/[,，。;；!！?？\n]/u).some((part) => {
    const rest = part.replace(HOLDS_BACK, '')
    return rest !== part && KEPT_BACK.test(rest)
  })
}

const letters = (text: string) => text.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/**
 * 用户的话里提到了这篇的名字（或其中连着三个字以上）：只给标题就够 AI 判断要不要用，片段先不发。
 * 这样不管他用什么说法说“别看”，都不会在 AI 挑中之前把内容带出去。
 */
export function namesNote(request: string, title: string): boolean {
  const said = letters(request), name = letters(title)
  if (name.length < 3) return Boolean(name) && said.includes(name)
  return Array.from({ length: name.length - 2 }, (_, at) => name.slice(at, at + 3)).some((piece) => /\D/u.test(piece) && said.includes(piece))
}

/** 说了要存、要改文件：和云端 lib/plugin-text-skill.ts 的 textSkillSaves 同一个意思。 */
export function asksToSave(text: string): boolean {
  return /存(?!在)|写[入进到]|放[进到]|加[进到]|补进|新建|创建|追加|更新|覆盖|导出/u.test(text)
}

/** 用户补充的话接在原话后面；前后说得不一样，以最后说的为准。 */
export const SUPPLEMENT = '\n\n补充：'
export function openNoteStance(request: string): 'use' | 'refuse' | undefined {
  for (const part of request.split(SUPPLEMENT).reverse()) {
    if (refusesOpenNote(part)) return 'refuse'
    if (pointsAtOpenNote(part)) return 'use'
    if (refusesAllNotes(part)) return 'refuse'
  }
  return undefined
}

/** 除了打开的那篇，还点名要别的：“根据当前笔记，结合《定价复盘》写”。多认了也不要紧，当前这篇照样带着。 */
export function pointsBeyondOpenNote(request: string, openTitle = ''): boolean {
  const named = [...request.matchAll(/《([^》\n]{1,80})》/gu)].map((one) => one[1].trim())
  if (named.some((title) => title !== openTitle.replace(/\.[^.]+$/u, ''))) return true
  return /(?:当前|打开的|这[篇份])[^,，。;；!?！？]{0,6}(?:和|跟|与|加上)[^,，。;；!?！？]{0,12}(?:笔记|复盘|记录|文章|资料|逐字稿|[那几][篇份])|(?:结合|参考|对照|加上|连同|根据|按照?|照着|套用)[^,，。;；!?！？]{0,16}(?:(?:以前|之前|过去|别的|其他|另外|那几|几)[^,，。;；!?！？]{0,8}(?:篇|份|笔记|文章|记录|复盘|资料)|(?:写|讲|说|做)过的)/u
    .test(request.normalize('NFKC').replace(/\s+/gu, ''))
}

function decision(value: unknown): SkillNoteDecision {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const strings = (list: unknown) => Array.isArray(list) ? list.filter((one): one is string => typeof one === 'string' && Boolean(one.trim())) : []
  if (typeof raw.useCurrent !== 'boolean') throw new Error('没有收到能用的结果')
  return { useCurrent: raw.useCurrent, queries: strings(raw.queries).slice(0, 4), use: strings(raw.use).slice(0, 5), missing: typeof raw.missing === 'string' ? raw.missing.trim() : '' }
}

export async function chooseSkillNotes(
  input: { skill: NoteAwareSkill; request: string; current?: { path: string; title: string; text: string; draft?: boolean }; openPath?: string; maxTotal?: number },
  deps: SkillNotesDeps,
): Promise<SkillNotesResult> {
  const { request } = input
  // 说了不要用打开的这篇，就连开头也不发给 AI 判断；像是在拒绝又没认准的，也先只给标题。
  const stance = openNoteStance(request)
  const unwanted = (path: string) => refusesNamedFile(request, path)
  const titlesOnly = holdsSomethingBack(request)
  const current = input.current && stance !== 'refuse' && !unwanted(input.current.path) && !deps.blocked(input.current.path) ? input.current : undefined
  const result: SkillNotesResult = { useCurrent: false, notes: [], missing: '', searched: false, failed: false, sawCurrent: false }
  // 以前超过这个字数的笔记写不了公众号、不会发出去；现在也先只给标题。
  const tooLong = (current?.text.length ?? 0) > SKILL_NOTES_LIMITS.longest
  const withheld = Boolean(current) && stance !== 'use' && (tooLong || mentionsRefusal(request))
  const openPath = input.openPath ?? input.current?.path
  // 说了不要看，就一篇都不找，打开的那篇也不发出去，除非他说的就是这一篇。
  if (refusesAllNotes(request.split(SUPPLEMENT).at(-1) ?? request)) return { ...result, useCurrent: Boolean(current) && stance === 'use' }

  const base = {
    skill: input.skill,
    request,
    ...(current ? { current: { title: current.title, ...(withheld ? { withheld } : { text: current.text.slice(0, SKILL_NOTES_LIMITS.current) }), totalChars: current.text.length, ...(current.draft ? { draft: true } : {}) } } : {}),
  }
  const searched: string[] = []
  const found = new Map<string, string>()
  let picked: string[] = []
  // 云端断了也只用他自己点了名的，不拿打开的那篇顶替。
  result.useCurrent = Boolean(current) && stance === 'use'
  result.sawCurrent = Boolean(current) && !withheld
  try {
    let step = decision(await deps.ask(base))
    result.useCurrent ||= Boolean(current) && step.useCurrent
    result.missing = step.missing
    for (let round = 1; round <= 2 && step.queries.length > 0; round += 1) {
      deps.progress(`正在你的笔记里找：${step.queries.join('、')}`)
      result.searched = true
      const lists: { path: string; excerpt: string }[][] = []
      for (const query of step.queries) {
        searched.push(query)
        lists.push(await deps.search(query))
      }
      // 每个词的第一名先进清单，免得一个词就把名额占满。
      for (let rank = 0; rank < Math.max(0, ...lists.map((list) => list.length)); rank += 1) {
        for (const list of lists) {
          const hit = list[rank]
          // 打开的那篇单独处理；说了不要用它，也不能从搜索里又冒出来。
          if (!hit || hit.path === input.current?.path || (stance === 'refuse' && hit.path === openPath) || unwanted(hit.path) || found.has(hit.path) || found.size >= SKILL_NOTES_LIMITS.candidates) continue
          found.set(hit.path, titlesOnly || namesNote(request, deps.describe(hit.path).title) ? '' : hit.excerpt.slice(0, SKILL_NOTES_LIMITS.excerpt))
        }
      }
      const paths = [...found.keys()].filter((path) => !deps.blocked(path))
      const { current: opened, ...rest } = base
      step = decision(await deps.ask({
        ...rest, ...(opened && current && !deps.blocked(current.path) ? { current: opened } : {}), searched, last: round === 2,
        candidates: paths.map((path, index) => ({ ref: `n${index + 1}`, ...deps.describe(path), excerpt: found.get(path) })),
      }))
      result.missing = step.missing
      picked = step.use.map((ref) => paths[Number(ref.replace(/\D/gu, '')) - 1]).filter((path): path is string => Boolean(path))
      if (picked.length > 0) break
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    result.failed = true
  }

  let left = Math.min((input.maxTotal ?? Infinity) - (result.useCurrent ? current?.text.length ?? 0 : 0), SKILL_NOTES_LIMITS.total)
  for (const path of new Set(picked)) {
    if (left < 200) break
    try {
      const { text, partial } = await deps.read(path, Math.min(SKILL_NOTES_LIMITS.perNote, left))
      if (!text.trim()) continue
      left -= text.length
      result.notes.push({ path, ...deps.describe(path), text, partial })
    } catch {
      // 刚被移走或打不开的那篇跳过，别的照用。
    }
  }
  return withoutBlocked(result, current?.path, deps.blocked)
}

/** 找笔记、等用户回答的这段时间里又点了 ×：已经读到的也拿掉。 */
export function withoutBlocked(result: SkillNotesResult, currentPath: string | undefined, blocked: (path: string) => boolean): SkillNotesResult {
  return {
    ...result,
    useCurrent: result.useCurrent && Boolean(currentPath) && !blocked(currentPath!),
    notes: result.notes.filter((one) => !blocked(one.path)),
  }
}

/** 要不要停下来问一句：没连上、点名的没找到，或者找了一圈什么都没有。 */
export function skillNotesQuestion(result: SkillNotesResult): string | undefined {
  if (result.failed) return '刚才没连上，没能去翻你的笔记。'
  const got = result.notes.map((one) => `《${one.title}》`).join('')
  if (result.missing) return `没找到「${result.missing}」。${got ? `找到了相近的${got}，会用它们写。` : ''}`
  return result.searched && !result.notes.length && !result.useCurrent ? '你的笔记里没有找到和这件事有关的内容。' : undefined
}

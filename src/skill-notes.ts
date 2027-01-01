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
  /** 只要路径：AI 挑中之前，搜到的内容一个字都不发。 */
  search: (query: string) => Promise<string[]>
  /** 在本机查这几个词在不在这篇里，只回有的那几个；正文不发。 */
  contains: (path: string, words: string[]) => Promise<string[]>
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
const LEAD = '(?:用|看|据|参考|结合|按|照|基于|把|将|从|以|就|只|改写|扩写)(?:我)?'
const POINTS = new RegExp(`${LEAD}${OPEN_NOTE}|(?:当前|打开的|正在看的)(?:笔记|文档|文章|稿子)`, 'u')
// “用这份报价”“用这篇文章告别内耗”后面还跟着名字，说的可能是另一篇，不算说清楚了。
const SURE = new RegExp(`${LEAD}${OPEN_NOTE}(?:笔记|文章|文档|稿子|内容)?(?=$|[^\\p{L}]|[来写改扩缩润整变发讲成做当作为的里中就吧啊呢])|(?:当前|打开的|正在看的)(?:笔记|文档|文章|稿子)`, 'u')
const SKIPS = /算了|跳过|忽略|除了|除外|以外|撇开|抛开|放一边/u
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

const titleKey = (text: string) => plain(text).replace(/\.md$/iu, '').toLocaleLowerCase()
const sameTitle = (one: string, other: string) => titleKey(one) === titleKey(other)

/** 这半句是在点名要某些笔记。“根据常识写”“结合我说的写”不算。 */
const asksForNotes = (part: string) => !NEGATED.test(part) && (/《[^《》]{1,80}》/u.test(part) ||
  /(?:结合|参考|根据|基于|引用|用|看看|找找|翻翻|按)[^,，]{0,16}(?:笔记|复盘|记录|文章|资料|档案|文档|逐字稿|[那几][篇份]|以前|之前|过去|(?:写|讲|说)过)/u.test(part))

/** 整句都是不要看笔记。“不要看客户笔记，结合复盘写”只是不要其中一部分，“不要看当前笔记”只是不要这一篇。 */
export function refusesAllNotes(request: string): boolean {
  if (isAllUserContentSourceExplicitlyDenied(request)) return true
  const parts = clauses(request)
  return parts.some((part) => deniesNotes(part) && !refusesOpenNote(part)) && !parts.some(asksForNotes)
}

/** 话里提到不看、不用笔记，又没认准是哪一种：先不把正文发出去，只让 AI 按他的话判断。 */
export function mentionsRefusal(request: string): boolean {
  return clauses(request).some((part) => (NEGATED.test(part) || SKIPS.test(part)) && /笔记|资料|文件|文档|文章|档案|记录|稿|当前|打开的|[这那本][篇份]/u.test(part))
}

/** 说了只用什么，或者别的不要看。 */
const saysOnly = (text: string) => clauses(text).some((part) => /(?:只|仅|光)(?:能|许|准|要|需|可以)?(?:用|看|读|参考|根据|结合|按|照|从|拿)/u.test(part) ||
  (NEGATED.test(part) && /别的|其[他它余]|剩下/u.test(part)))
/** 书名号里点的不是打开的这篇。 */
const namesOther = (request: string, openTitle: string) =>
  [...request.matchAll(/《([^《》]{1,80})》/gu)].some((hit) => !sameTitle(hit[1], openTitle))

/** 点了另一篇的名字，或者说了只用什么：打开的这篇多半不在里面，先只给标题，AI 按他的话选中了才发正文。 */
export function limitsToOthers(request: string, openTitle: string): boolean {
  return saysOnly(request) || namesOther(request, openTitle)
}

/** 用户补充的话接在原话后面；前后说得不一样，以最后说的为准。 */
export const SUPPLEMENT = '\n\n补充：'
/** 说得一清二楚就是打开的这篇：没点别的篇名，也没有一句像在说它不要看。“别的都不看”“不要太长”不影响。 */
function surelyOpenNote(part: string, openTitle: string): boolean {
  const all = clauses(part)
  const negative = (one: string) => NEGATED.test(one) || SKIPS.test(one)
  const onlyOthers = (one: string) => /别的|其[他它余]|剩下/u.test(one) && !new RegExp(OPEN_NOTE, 'u').test(one)
  return !namesOther(part, openTitle) &&
    all.some((one) => !negative(one) && !/包括|连同?|以及/u.test(one) && SURE.test(one)) &&
    !all.some((one) => (negative(one) && /[看读用翻找管]|参考|引用|结合|笔记|算了/u.test(one) && !onlyOthers(one)) || (/包括|连同?|以及/u.test(one) && POINTS.test(one)))
}

/**
 * 认定就是要用打开的这篇（'use'），正文会先给 AI 看、最后一定用上，所以只认一清二楚的说法，而且得是他最后说的。
 * 其余的都不认定：话里有“不要、只用、别的篇名”的先只给标题，由 AI 按原话选，选中了照样用得上。
 * 以前是列“不算”的说法，用户换一种说法就漏（2027-01-01 连着补了四次）。
 */
export function openNoteStance(request: string, openTitle = ''): 'use' | 'refuse' | undefined {
  const parts = request.split(SUPPLEMENT)
  for (const [index, part] of [...parts.entries()].reverse()) {
    if (refusesOpenNote(part)) return 'refuse'
    if (pointsAtOpenNote(part)) return index === parts.length - 1 && surelyOpenNote(part, openTitle) ? 'use' : undefined
    if (refusesAllNotes(part)) return 'refuse'
  }
  return undefined
}

/** 打开的这篇先只给标题：他的话像在说不要它、只要别的，补充时改了口，或者提到了它却没说清是要用它。 */
function openNoteInDoubt(request: string, openTitle: string): boolean {
  const added = plain(request.split(SUPPLEMENT).slice(1).join('\n'))
  // “日记不用”“除了日记都行”：直接叫它的名字说不要。
  const names = titleKey(openTitle).split(/[^\p{L}]+/u).filter((one) => one.length > 1)
  const byName = clauses(request).some((part) => (NEGATED.test(part) || SKIPS.test(part) || /不算|不发/u.test(part)) && names.some((one) => part.toLocaleLowerCase().includes(one)))
  return byName || mentionsRefusal(request) || limitsToOthers(request, openTitle) || /打开|开着|正在看|当前(?:这|那|笔记|文)/u.test(plain(request)) ||
    NEGATED.test(added) || SKIPS.test(added) || /[这本]一?[个篇份]/u.test(added) || (Boolean(added) && titleKey(added).includes(titleKey(openTitle)))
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
  const stance = openNoteStance(request, input.current?.title)
  const unwanted = (path: string) => refusesNamedFile(request, path)
  const current = input.current && stance !== 'refuse' && !unwanted(input.current.path) && !deps.blocked(input.current.path) ? input.current : undefined
  const result: SkillNotesResult = { useCurrent: false, notes: [], missing: '', searched: false, failed: false, sawCurrent: false }
  // 以前超过这个字数的笔记写不了公众号、不会发出去；现在也先只给标题。
  const tooLong = (current?.text.length ?? 0) > SKILL_NOTES_LIMITS.longest
  const withheld = Boolean(current) && (tooLong || (stance !== 'use' && openNoteInDoubt(request, current!.title)))
  const openPath = input.openPath ?? input.current?.path
  // 说了不要看，就一篇都不找，打开的那篇也不发出去，除非他说的就是这一篇。
  // “用这份报价写，别的笔记不要看”没说清是不是打开的这篇，照样让 AI 按原话找那一份。
  const last = request.split(SUPPLEMENT).at(-1) ?? request
  if (refusesAllNotes(last) && (stance !== undefined || !pointsAtOpenNote(last))) return { ...result, useCurrent: Boolean(current) && stance === 'use' }

  const base = {
    skill: input.skill,
    request,
    ...(current ? { current: { title: current.title, ...(withheld ? { withheld } : { text: current.text.slice(0, SKILL_NOTES_LIMITS.current) }), totalChars: current.text.length, ...(current.draft ? { draft: true } : {}) } } : {}),
  }
  const searched: string[] = []
  /** 搜到的笔记。用户说“别看某一篇”的说法认不全，所以挑中之前只给 AI 标题和“要找的词里面有没有”，不给片段。 */
  const found = new Set<string>()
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
      const lists: string[][] = []
      for (const query of step.queries) {
        searched.push(query)
        lists.push(await deps.search(query))
      }
      // 每个词的第一名先进清单，免得一个词就把名额占满。
      for (let rank = 0; rank < Math.max(0, ...lists.map((list) => list.length)); rank += 1) {
        for (const list of lists) {
          const hit = list[rank]
          // 打开的那篇单独处理；说了不要用它，也不能从搜索里又冒出来。
          if (!hit || hit === input.current?.path || (stance === 'refuse' && hit === openPath) || unwanted(hit)) continue
          if (found.size < SKILL_NOTES_LIMITS.candidates) found.add(hit)
        }
      }
      // 逐个词查：“王老师 课程大纲”只中了“课程大纲”的，要让 AI 看见里面没有“王老师”，不然它会拿这篇冒充（2027-01-01）。
      const words = [...new Set(searched.flatMap((query) => query.split(/\s+/u)).filter(Boolean))].slice(0, 24)
      const inside = new Map<string, string>()
      for (const path of found) {
        if (deps.blocked(path)) continue
        const has = await deps.contains(path, words).catch(() => undefined)
        const lacks = words.filter((word) => !has?.includes(word))
        inside.set(path, has ? [has.length ? `里面有：${has.join('、')}` : '', lacks.length ? `没有：${lacks.join('、')}` : ''].filter(Boolean).join('；') : '没能打开核对')
      }
      const paths = [...inside.keys()].filter((path) => !deps.blocked(path))
      const { current: opened, ...rest } = base
      step = decision(await deps.ask({
        ...rest, ...(opened && current && !deps.blocked(current.path) ? { current: opened } : {}), searched, last: round === 2,
        candidates: paths.map((path, index) => ({ ref: `n${index + 1}`, ...deps.describe(path), excerpt: inside.get(path) })),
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

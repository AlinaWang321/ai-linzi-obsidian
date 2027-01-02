/**
 * 新稿自动存：哪些能直接存、存到哪、是不是在改上一份。
 * 这里只做判断，不碰文件；写文件走 LocalVaultAgent，只新建、不覆盖。
 */
import { splitFrontmatter } from './note-patch'
import { normalizeFolderKey } from './vault-agent-core'

/** 已经自动存下来的一份新稿；跟着那条消息存在本机历史里，不发给 AI。 */
export interface SavedDraft {
  path: string
  title: string
  /** AI 标的类型（方案、公众号文章…）；另存一份时放回同一类。 */
  kind?: string
  /** 原样存的，插件没在最前面加属性：里面的属性都是 AI 写的正文的一部分。 */
  asIs?: true
  /** 存进去那一刻的内容指纹：用来看后来有没有被动过。 */
  hash: string
  /** 正在写。写完会去掉；中途关掉 Obsidian 的，下次按文件在不在算。 */
  saving?: true
  /** 一次存好几份时，这一份没存上。 */
  failed?: true
  /** 存好以后他自己又改过：AI 手里的是旧稿，要改得先读现在的。 */
  touched?: true
  /** 改过它、还没撤回的那几次（执行记录的编号，先后排）；撤回时用来认“这份原来就是 AI 存的”。 */
  revisedBy?: string[]
  removedAt?: number
}

/** 一次最多自动存几篇；再多就先问。 */
export const AUTO_SAVE_MAX_NOTES = 3

/** 内容指纹：只用来比“是不是还是那份”，不用来保密。 */
export function draftHash(text: string): string {
  let one = 0xdeadbeef
  let two = 0x41c6ce57
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    one = Math.imul(one ^ code, 2654435761)
    two = Math.imul(two ^ code, 1597334677)
  }
  one = Math.imul(one ^ (one >>> 16), 2246822507) ^ Math.imul(two ^ (two >>> 13), 3266489909)
  two = Math.imul(two ^ (two >>> 16), 2246822507) ^ Math.imul(one ^ (one >>> 13), 3266489909)
  return `${text.length.toString(36)}-${(two >>> 0).toString(36)}${(one >>> 0).toString(36)}`
}

const KEEP = '(?:落到|存(?!钱|款|在|折|单|量|货|活|储|疑)|保存|落盘|写(?:入|进|到)(?:$|[,，。；;！!、]|[^,，。；;！!、]{0,8}?(?:库|笔记|文件|目录|硬盘|电脑|本地|vault|obsidian))|(?:新|创)?建笔记)'
// “分别存、特别存”里的“别”不是不要；“别忘了存”是要存。
const DONT = '(?:不要|不用|不必|不需要|不想|无需|先别|先不|暂时不|暂不|(?<![分特个级区类识告])别(?!忘|漏)|勿|甭|不(?:着)?急(?:着|于)?|不忙(?:着)?)'
const NOT_SAVE = [
  // “不要另存一份、不用再存一份”说的是不要多一份，不是不让存。
  new RegExp(`${DONT}(?!(?:帮我|给我)?(?:另|(?:再|多)(?:存|保存)(?:一|两|1)?(?:份|篇)))[^,，。；;！!、]{0,8}${KEEP}`, 'u'),
  /不(?:保存|落盘|写[入进](?:$|[,，。；;！!、]|笔记|文件|库)|新?建笔记|存(?:了|档|下来|进|到|成|盘|$|[,，。；;！!、)）]))/u,
  /先(?:别|不要|不)写/u,
  /(?:只|就|直接)(?:需要)?(?:在|发在|写在)(?:这里|聊天|对话)/u,
  /(?:don'?t|donot|without)(?:sav|writ|creat)/u,
]
const LOOK_FIRST = [/先(?:给|让|发)我(?:看|过目|审|确认)/u]
/** “等我点头再保存”：要他对着稿子点头，光说“好，继续写”不算。 */
const AFTER_NOD = [
  /(?:确认|同意|看过|看完|满意)(?:了|后|之后|以后|完)?(?:我)?(?:再|才)(?:帮我|给我)?(?:存|保存|写入|写进|建|新建|创建)/u,
  /(?:确认|同意)之?前(?:不要|别|不)|等[^,，。；;！!]{0,12}(?:再|才)[^,，。；;！!]{0,4}(?:存|保存|写入|写进|建|新建|创建)/u,
]
/** 整句只是在点头，没带别的要求。 */
const JUST_NOD = /^(?:好的?|可以|行|没问题|ok|同意|确认|就这样|通过|满意|看过了?|看完了?)(?:[了吧的啊呀,，。！!~、]|好的?|可以|行|没问题|就这样)*$/u
/** 整个一小句就是叫存：“好，保存吧”“存到客户文件夹”。话里带着问、带着“以后、会、能”的都不算，留给他点确认。 */
const SAVE_NOW = /^(?:好的?|可以了?|行|那|就|现在|请|你|帮我|给我|替我|直接|把?(?:它|这份|这篇|稿子|方案|文章))*(?:存|保存|落盘)(?:(?:下来|一下|起来|好|了|吧|啊|呀|就行|就好|即可)*|(?:到|进|在|成|为)[^?？有没会能是要怎哪什吗呢么后前时]{1,20})$/u
const saysSave = (said: string) => (said.match(/[^。；;！!?？]+[?？]?/gu) ?? [])
  .filter((sentence) => !/[?？]$/u.test(sentence))
  .some((sentence) => sentence.replace(/[。；;！!]/gu, '').split(/[,，、]/u).some((clause) => SAVE_NOW.test(clause)))
const AGREES = /^(?:好的?|可以|行|没问题|ok|同意|确认|就这样|通过|满意|继续)(?:$|[了吧的啊呀,，。！!、~])/u
const squeeze = (text: string) => text.normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu, '')

/** 这一句里说了不要存；“不要存到默认目录，存到北京”后半句改了口的，以后说的为准。 */
function refuses(said: string): boolean {
  for (const clause of said.split(/[,，。；;！!]/u).reverse()) {
    if (NOT_SAVE.some((rule) => rule.test(clause))) return true
    if (/^(?:就|请|直接|改成|改为)?(?:存|保存)(?:到|进|在)/u.test(clause) && saysSave(clause)) return false
  }
  return NOT_SAVE.some((rule) => rule.test(said)) && !said.split(/[,，。；;！!]/u).some((clause) => NOT_SAVE.some((rule) => rule.test(clause)))
}

/** 用户说了先别存：这次照旧出确认卡，由他自己点。误伤只是多点一下。 */
export function saysNotToSave(question: string): boolean {
  const said = squeeze(question)
  return refuses(said) || [...LOOK_FIRST, ...AFTER_NOD].some((rule) => rule.test(said))
}

/**
 * 说过的“先别存”后面几句也算数，直到他说存，或者这份已经存好。said 是他说过的话，最新的在前。
 * “先给我看看”说的是看过以后再定：他回了“可以、好”才算看过。
 */
export function savingRefused(said: string[]): boolean {
  let agreed = false
  let nodded = false
  for (const [index, one] of said.entries()) {
    // 前面贴过的长材料里碰巧有这几个字不算，只看头尾。
    const words = index > 0 && one.length > 400 ? `${squeeze(one.slice(0, 200))}。${squeeze(one.slice(-200))}` : squeeze(one)
    if (refuses(words)) return true
    if (AFTER_NOD.some((rule) => rule.test(words))) {
      if (!nodded) return true
      continue
    }
    if (LOOK_FIRST.some((rule) => rule.test(words))) {
      if (!agreed) return true
      // 看过了也只算过了“先看看”这一关，更早说的“先别存”还在。
      continue
    }
    if (saysSave(words)) return false
    agreed ||= AGREES.test(words)
    nodded ||= JUST_NOD.test(words)
  }
  return false
}

const FILE_KIND = '(?:word|docx|pdf|pptx?|幻灯片|演示文稿|课件|excel|xlsx|电子表格|html|网页)'
const WANTS_FILE = new RegExp('(?:做|生成|导出|输出|转|存|写|制作|出|给我|要|来).{0,30}?(?<!(?:这个|这份|那个|那份|这张|那张|根据|参考|关于|上传的|里的|附件)\\s*)' + FILE_KIND +
  // “Word 版的课程计划”“PPT 课件”要的是文件；“PPT 大纲”“怎么做 PPT 的公众号”要的是文字。
  '(?:\\s*(?:版本?|格式)(?!\\s*的?(?:里|中|上))|(?!\\s*(?:文件|文档)?\\s*的?\\s*(?:里|中|上|内容|大纲|提纲|脚本|文案|讲稿|稿|公众号|文章|笔记|教程|课(?!件)|方法|技巧|经验|转|改成)))', 'iu')
// “不要做 PPT”才是不要；“不要超过十页的 PPT”“不要大纲只要 PPT”都还是要。
const NO_FILE = new RegExp(`(?:不(?:要|用|需要|必|是|想要?)|别(?!忘)|无需|无须|没必要)(?:再|先|给我|帮我|要|用|做|制作|生成|转成?|导出|输出|存成?|写成?|出|成|为|一?[份个张]|\\s)*${FILE_KIND}`, 'iu')

/** 他要的是 Word、PDF、PPT、表格、网页这类文件：交一篇笔记不算交付，也不自动存。拿不准的按不是算。 */
export function asksForFile(text: string): boolean {
  return text.normalize('NFKC').split(/[,，。；;！!？?\n]/u).some((clause) => WANTS_FILE.test(clause) && !NO_FILE.test(clause))
}

/** 标记写在代码块里的是在讲格式，不是要存。 */
export function markerInCode(text: string, marker: string): boolean {
  const at = text.indexOf(marker)
  if (at < 0) return false
  const before = text.slice(0, at)
  const fences = before.match(/^[^\S\n]*(?:`{3,}|~{3,})/gmu)?.length ?? 0
  const line = before.slice(before.lastIndexOf('\n') + 1)
  return fences % 2 === 1 || (line.match(/`/gu)?.length ?? 0) % 2 === 1
}

const tidy = (path: string) => path.normalize('NFKC').trim().replace(/[\\／]+/gu, '/').replace(/\/{2,}/gu, '/').replace(/^\/+|\/+$/gu, '')

/**
 * AI 说要存到某个文件夹时，只有用户（或他自己写的 Skill）真的提到过它才照办；
 * 对不上的返回 undefined，由调用方放进输出文件夹，绝不猜一个地方。
 */
export function namedFolder(asked: string, said: string, folders: string[]): string | undefined {
  // 文件夹名里就有“／”的（A／B测试）：一字不差地写出来了，就是它，不当成 A 里的 B测试。
  const literal = folders.find((folder) => folder === asked.trim())
  if (literal?.includes('／') && said.includes(literal)) return literal
  const wanted = tidy(asked)
  const segments = wanted.split('/')
  if (!wanted || segments.some((segment) => !segment.trim() || segment.startsWith('.'))) return undefined
  const words = tidy(said).toLocaleLowerCase()
  const spoken = normalizeFolderKey(words)
  const key = (segment: string) => normalizeFolderKey(segment)
  // 纯数字、一个字母的名字要前后不挨着别的字母数字才算说到；一个汉字的要写成“到稿、稿文件夹”那样。
  const alone = (segment: string) => {
    const name = segment.trim().toLocaleLowerCase()
    if (/^[a-z0-9]+$/u.test(name)) return key(name).length < 2 && new RegExp(`(?<![a-z0-9])${name}(?![a-z0-9])`, 'u').test(words)
    return /^\p{Script=Han}$/u.test(name) && new RegExp(`[到进在/「“"'《]\\s*${name}\\s*(?:$|[/」”"'》,，。；;！!、]|(?:这个|那个)?(?:文件夹|目录)|[里下中](?:$|[,，。；;！!、]))`, 'u').test(words)
  }
  const mentions = (segment: string) => (key(segment).length >= 2 && spoken.includes(key(segment))) || alone(segment)
  const last = segments[segments.length - 1]
  // “A／B测试”是一个名字，没照原样写出来的不算它。
  const same = (one: string, other: string) => !one.includes('／') && tidy(one).toLocaleLowerCase() === tidy(other).toLocaleLowerCase()
  const sameName = (one: string, other: string) => key(one) && key(other) ? key(one) === key(other) : one.toLocaleLowerCase() === other.toLocaleLowerCase()
  const existing = folders.find((folder) => folder === wanted) ?? folders.find((folder) => same(folder, wanted))
  // 整条路径他一字不差地写出来了：就是那里，还没有的就新建，不拿别处同名的顶上。
  const at = segments.length > 1 ? words.indexOf(wanted.toLocaleLowerCase()) : -1
  if (at >= 0 && words[at - 1] !== '/') return existing ?? wanted
  if (!mentions(last)) return undefined
  const sameEnd = (folder: string, count: number) => {
    const parts = folder.split('/')
    return parts.length >= count && segments.slice(-count).every((segment, index) => sameName(parts.slice(-count)[index], segment))
  }
  // 上几级他也说了的（上海分部的营销部里的方案），只认那几级都对得上的；没说过上一级，才按库里唯一同名的那个。
  let count = 1
  while (count < segments.length && mentions(segments[segments.length - 1 - count])) count += 1
  const twins = folders.filter((folder) => sameEnd(folder, count))
  if (twins.length === 1) return twins[0]
  if (twins.length > 1) {
    // 重名的文件夹：他连上一级也说了才算说清楚。
    const parent = segments.at(-2)
    return existing && parent && mentions(parent) ? existing : undefined
  }
  // 还没有的文件夹：路径里没有他没说过、库里也没有的一级。
  const known = (index: number) => folders.some((folder) => same(folder, segments.slice(0, index + 1).join('/')))
  return segments.every((segment, index) => mentions(segment) || known(index)) ? wanted : undefined
}

const NO = '(?<![要能可好是])(?:不(?:要|用|必|需要|想|能|许|准)?|无需|无须|别|勿|甭)(?:帮我|给我|替我|再|又|先|自动|另外|另|多)*'
const COPY = /(?:再|另外?|多)(?:帮我|给我|替我)?(?:存|保存|放|复制|拷贝)(?:一|两|1)?(?:份|篇)|(?:复制|拷贝)(?:一|两|1)(?:份|篇)|另存(?:为|到|成)/u
const NOT_COPY = new RegExp(`${NO}(?:存|保存|放|复制|拷贝)`, 'u')
const AGAIN = /(?:再|另外?|重新?|新)(?:帮我|给我)?(?:写|来|出|做|起|拟|生成)(?:一|两|1)?(?:份|篇|版|个|条|套)|换(?:个|一个)?(?:主题|话题|选题|题目)/u
// “原来的标题、原文的风格”说的是一处，不是整份。
const ORIGINAL = '(?:原稿|原件|原文|原版|原来)(?!的(?![稿那不别保留]|$))'
/** “别动原稿、原来那份留着、原稿不要修改”：原来的不动，要的是另一份。 */
const KEEPS_ORIGINAL = new RegExp(`(?:不|别|勿|甭|保留|留着)[^]*${ORIGINAL}|${ORIGINAL}[^]*(?:不|别|勿|甭|保留|留)`, 'u')

/**
 * 他要不要另一份。said 是和这份稿子有关的话，最新的在前；同一句里改口的，以后说的为准。
 * 不带 again 只认“再存一份”（内容一样也照存）；带上时“再写一版、别动原稿”也算。
 * 只用来决定另存，不用来猜该改哪一份。
 */
export function wantsAnother(said: string[], again = false): boolean {
  for (const [index, one] of said.entries()) {
    const words = index > 0 && one.length > 400 ? `${squeeze(one.slice(0, 200))}。${squeeze(one.slice(-200))}` : squeeze(one)
    const clauses = (words.match(/[^。；;！!?？]+[?？]?/gu) ?? [])
      // 问“再存一份会覆盖吗”“如果再存一份”的不算在要。
      .filter((sentence) => !(/[?？吗么呢]$/u.test(sentence) && /会|区别|什么|怎么|哪/u.test(sentence)))
      .flatMap((sentence) => sentence.split(/[,，。；;！!]/u))
      .filter((clause) => clause && !/如果|要是|假如|假设|的话|是不是|要不要|有没有/u.test(clause))
    for (const clause of clauses.reverse()) {
      if (NOT_COPY.test(clause)) return false
      if (COPY.test(clause) || (again && (AGAIN.test(clause) || KEEPS_ORIGINAL.test(clause)))) return true
      if (new RegExp(ORIGINAL, 'u').test(clause)) return false
    }
  }
  return false
}

const folderOf = (path: string) => path.split('/').slice(0, -1).join('/')

/** 每份存过的稿子一个编号，写在给 AI 看的记录里；它改哪一份，就把哪一份的编号写回来。 */
export const draftMark = (messageId: string, index: number): string =>
  draftHash(`${messageId}/${index}`).replace(/[^0-9a-z]/gu, '').slice(-4).padStart(4, '0')

/**
 * 这一稿是在改这条对话里存过的哪一份；是的话要先看对比再改，不再多出一份。
 * 不听口语猜：AI 写明了编号（revises），标题、类型又和那份一样，才算；少一样就当新稿另存，原来的不动。
 * 他说了要另一份、或点名放到别的文件夹（folder）的，也另存。
 */
export function revisionOf(
  said: string[], draft: { title: string; kind?: string; revises?: string }, kept: { mark: string; draft: SavedDraft }[], folder?: string,
): SavedDraft | undefined {
  const hits = draft.revises ? kept.filter((one) => one.mark === draft.revises).map((one) => one.draft) : []
  const [target] = hits
  // 编号只有四位，万一两份撞上了就不认。
  if (!target || hits.some((one) => one.path !== target.path)) return undefined
  if (target.removedAt || target.saving || target.failed || target.title !== draft.title) return undefined
  if ((target.kind ?? '其他') !== draft.kind) return undefined
  if (wantsAnother(said, true) || (folder !== undefined && folderOf(target.path) !== folder)) return undefined
  return target
}

/** 像是在接着改那份稿子（再短一点、换个开头、把第三条删掉）。只在 AI 一个字没答、只要求转文件通道时用；调用方要先确认上一条回复就是那份稿子。 */
export function editsDraftInChat(said: string): boolean {
  const words = squeeze(said).replace(/(?:标题|名字|题目)(?:不(?:用|必|需要)(?:管|动|改|变|换)|不变|不动|照旧)/gu, '')
  return words.length <= 40 && !asksForFile(said) &&
    !/[:?「『"《]|标题|题目|文件|目录|笔记|移到|挪到|移动|重命名|改名|归档|归类|整理|回收站|表格|客户管理|CRM|任务|图|视频/iu.test(words) &&
    !/给我|帮我想|几[个条种句]|[两三四五六七八九十0-9]+[个种]|备选|建议|意见|想法|思路|怎么|如何|哪|为什么|什么|吗|呢|会不会|能不能|是不是|要不要|这一?[句段]|这几/u.test(words) &&
    /再.{0,4}(?:短|长|精简|口语|正式|活泼|直接|具体)|改[成得短长软硬写]|改一?下|换成|换个|删掉|去掉|删除第|缩短|精简|扩写|润色|重写|加一?[句段条个]|加上|补上|(?:语气|口气|开头|结尾).{1,}/u.test(words)
}

/** 接着改稿，AI 却要转文件通道时，重来那一次附在他这句话后面的提醒。 */
export const HAND_IN_REMINDER = '\n\n（插件提醒：他说的是上面插件记录里存过的稿子，那边看不到你们前面聊了什么，就在这里改。现在把改好的整篇放进新建笔记标记，第一行写上那一份的编号；不要只写在回答里，不要说“我先去读”，也不要转去别的通道。他要的其实只是意见、几个点子或几个标题，就直接回答；真分不清是哪一份，就问他。）'

/** 边写边显示时把新建笔记的标记藏起来，正文照常一行行出来。 */
export function withoutDraftMarkers(text: string): string {
  return text
    .replace(/<<<新建笔记\s+标题=[^>\n]*>>>\r?\n?/gu, '')
    .replace(/\r?\n?<<<新建笔记结束>>>/gu, '')
    .replace(/<(?:<(?:<(?:新(?:建(?:笔(?:记[^>\n]*>{0,2})?)?)?)?)?)?$/u, '')
}

const CUSTOMER_PATH = /客户|学员|咨询|会员档案|个案|CRM/iu

/** 这条对话里读过的文件有没有像客户资料的。 */
export const looksLikeCustomerNote = (path: string) => CUSTOMER_PATH.test(path)

/** “用刚才第一份文案覆盖当前笔记”里，除了指哪一份以外的话。多出别的字（第二段、最后一条、不要、一起……）就不算标准说法。 */
const REPLACE_WORDS = /请|麻烦|帮我|直接|就|把|用|拿|将|刚才|刚刚|上面|写好?|存好?|那|这|的|一份|份|篇|版本?|文案|文章|稿子?|成稿|方案|正文|全文|全部|整篇|完整|内容|来|去|覆盖|替换|替掉|换掉|掉|写回|更新|到|进|成|当前|打开|笔记|文档|里|吧|一下|[,，。.!！、]/gu

/** 一次写了好几份，他要用的是哪一份：只认标准说法（第几份、最后一份、或者标题，只指着一份），其余返回 undefined，不猜。 */
export function pickDraft(said: string, titles: string[]): number | undefined {
  if (titles.length < 2) return titles.length - 1
  let words = squeeze(said)
  const meant = new Set<number>()
  const names = titles.map(squeeze)
  // 长的标题先认：《活动方案》不能把《活动方案二》里的那几个字算成自己。同名的两份，说标题等于没说清。
  for (const name of [...new Set(names)].sort((a, b) => b.length - a.length)) {
    if (!name || !words.includes(name)) continue
    names.forEach((one, index) => { if (one === name) meant.add(index) })
    words = words.replaceAll(name, '')
  }
  words = words.replace(/第([一二三四五1-5])[份篇版]/gu, (_all, nth: string) => { meant.add(('一二三四五'.indexOf(nth) + 1 || Number(nth)) - 1); return '' })
    .replace(/最后(?:那|这)?一?[份篇版]/gu, () => { meant.add(titles.length - 1); return '' })
  const [only] = meant
  return meant.size === 1 && only < titles.length && !words.replace(/[《》“”"「」]/gu, '').replace(REPLACE_WORDS, '') ? only : undefined
}

/** 稿子最前面真正的属性区：每行都像“名字: 值”才算。拿 --- 当分隔线、中间写正文的不算。 */
export function ownProperties(text: string): { frontmatter: string; body: string } {
  const split = splitFrontmatter(text.trimStart())
  const lines = split.frontmatter.split(/\r?\n/u).filter((line) => line.trim() && line.trim() !== '---')
  const fits = lines.some((line) => /^[^\s:#-][^:]*:(?:\s|$)/u.test(line)) && lines.every((line) => /^(?:[^\s:#-][^:]*:(?:\s|$)|\s+\S|-\s|#)/u.test(line))
  return fits ? split : { frontmatter: '', body: text }
}

/** 存着的这份和 AI 刚写的是不是同一份：插件存的时候加在最前面的属性不算；AI 自己写的属性多了、少了、变了都不是同一份。 */
export function sameDraft(saved: string, written: string, asIs = false): boolean {
  return saved.trim() === written.trim() || (!asIs && splitFrontmatter(saved).body.trim() === written.trim())
}

/**
 * 改存过的稿子时，真正要换进去的正文；整篇替换会留着文件最前面的属性，所以要先对一下。
 * 属性被改过的返回 undefined：当新稿另存，不把两段属性叠在一起。
 */
export function revisedBody(saved: string, written: string, asIs: boolean, said: string): string | undefined {
  const next = ownProperties(written)
  if (next.frontmatter) return next.frontmatter.trim() === splitFrontmatter(saved).frontmatter.trim() ? next.body : undefined
  // AI 改稿时常漏写属性：他没提过属性、标签的，原来的照旧留着。
  return asIs && /属性|标签|yaml|frontmatter|元数据/iu.test(said) ? undefined : written
}

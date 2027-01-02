import { refusesNamedFile } from './local-skill-core'

/**
 * 「锁定的是哪一篇」和「这一轮带不带它的正文」分开存（0.7.135，开关 workTarget）。
 * 锁定哪一篇仍按原来的规矩记；这里只判断两件事：要改的文字是不是就贴在这句话里（那就不带任何笔记），
 * 以及他点名要参考的是哪一篇。认不准的一律照旧，所以只会比原来少发，不会换成另一篇发出去。
 */

/** 前半句提到了笔记、文件，那段话就是笔记里的，不是贴进来的。 */
const SAYS_NOTE = /笔记|文档|文件|文章|逐字稿|稿|打开|屏幕|选中|光标|《|\.(?:md|txt|docx?|pdf)/iu
/** “把这段改成：……”“这段开头：……”说的是要换成什么，冒号后面不是要处理的原文。 */
const SAYS_REPLACEMENT = /换成|改成|改为|写成|替换|变成|加上|插入|补上|补充|删掉|删除|保留|留下|开头|结尾|前面|后面|要求|问题/u
/** “改这段：口语一点”冒号后面是要求，不是原文。 */
const ONLY_A_REQUEST = /^(?:请|要|再|更|把|改|写|换|缩|加|删|去|别|不|用|语气|风格|口吻|字数)|(?:一点|一些|点儿?|字以内|字左右)[。！!~～]*$/u

/** 技能名字里的“稿、文章、笔记”不算在说笔记。 */
const SKILL_NAME = /(?:请|再)?(?:帮我)?(?:继续)?(?:用|调用|使用|按)[^,。:\n]{1,40}?(?:技能|skill)/iu

const OWN_TEXT = /这段(话|文字|内容|文案)?([^:“”"「」『』\n]{0,40})([:“"「『\n])\s*(\S[^]*)$/u

/** “润色这段话：今晚见”“改这段「……」”：返回贴进来的那段文字；说的是笔记里的一段、或认不准时返回空。 */
export function carriedText(text: string): string | undefined {
  const said = text.normalize('NFKC').trim()
  const found = OWN_TEXT.exec(said)
  if (!found) return undefined
  const [, named, between, mark, rest] = found
  const before = said.slice(0, found.index).replace(SKILL_NAME, '')
  if (SAYS_NOTE.test(before) || SAYS_NOTE.test(between) || SAYS_REPLACEMENT.test(before) || SAYS_REPLACEMENT.test(between)) return undefined
  const quoted = /^[:\n]?\s*[“"「『]/u.test(mark + rest)
  const passage = rest.replace(/^[“"「『]/u, '').trim()
  const plain = passage.replace(/\s+/gu, '')
  if (plain.length < 2 || (!quoted && plain.length <= 20 && ONLY_A_REQUEST.test(plain))) return undefined
  // 只说了「这段」、后面又没用引号：至少像一句完整的话才算，免得把要求当成原文。
  if (!named && !quoted && plain.length < 8) return undefined
  return passage
}

/** 贴进来的这段本来就是那篇笔记里的：他要改的是笔记。 */
export function comesFromNote(passage: string, note: string): boolean {
  const plain = (value: string) => value.normalize('NFKC').replace(/[\s“”"「」『』]+/gu, '')
  const head = plain(passage).slice(0, 200)
  return head.length >= 6 && plain(note).includes(head)
}

const REFERENCE = /(?:^|[,。;:!?\s])(?:请)?(?:再|并|同时|也)?(?:参考|对照|结合|参照|仿照)(?:一下|下)?(?:我(?:写过)?的|之前的|那篇)?((?:《[^》\n]{1,80}》(?:和|、|与|跟)?){1,3})/gu
const ANY_REFUSAL = /不要|不用|不必|无需|不需要|不许|不准|不能|不得|不该|不可|不想|不希望|禁止|严禁|[勿莫别]|没权限|避开|跳过|除了|忽略|只看|只读|只用/u

/** 《篇名》或带扩展名的写法：说的是一份文件。 */
const LOOKS_LIKE_FILE = /[《》]|\.(?:md|markdown|txt|docx?|pdf|xlsx?|csv|pptx?|html?)(?![a-z0-9])/iu
/** “参考《清单》读后感、《清单》的读后感、《清单》（公开版）”说的都是另一份：篇名后面只认停下、“的写法、的结构……”和“改短、把这篇……”。 */
const STOP = '$|[,，。;；:：!！?？、\\n)）]'
const REFERENCE_ENDS = new RegExp(`^(?:\\s|这篇|那篇|这份|那份|文件|笔记|文档)*(?:${STOP}` +
  `|的(?:写法|结构|语气|风格|口吻|格式|排版|开头|结尾|标题|思路|框架|逻辑|节奏|内容|观点|案例|例子|数据|用词|句式|长度|篇幅)(?:${STOP}|\\s|和|来|把|改|写|重写|润色)` +
  `|(?:来|再|帮我)*(?:(?:把|将)(?:这|那|当前|我|它|打开|全文|正文|开头|结尾|《)|(?:改写?|重写|写|润色|缩短|调整|修改|优化)(?:一下|这|当前|我|成|得|短|${STOP})))`, 'u')

/** 全角半角统一，但文件名里的“／”不能变成分文件夹的“/”：“A／B测试”是一个名字，不是 A 文件夹里的 B测试。 */
const flat = (value: string) => value.replace(/[^／℀℁℅℆]+/gu, (part) => part.normalize('NFKC'))
// 希腊字母 Σ 在词尾会变成 ς，统一成 σ，免得同一个名字对不上。
const plain = (value: string) => flat(value).toLocaleLowerCase().replace(/ς/gu, 'σ')
const withoutType = (path: string) => path.replace(/\.[a-z0-9]{1,8}$/iu, '')
const loose = (value: string) => plain(value).replace(/[\s\u200b-\u200d\u2060《》“”"'「」『』()[\]【】,，。;；:：!！?？、·_／-]+/gu, '')
/** 库里还有名字里带着它的另一份（清单（第2版）、旧清单、清单.pdf）：只写《清单》说不准是哪份，要写完整路径。他说了不要读的那几份也算：哪份真是他不要的，话里未必分得清。 */
function hasNearName(path: string, files: string[]): boolean {
  const own = loose(stemOf(path))
  return files.some((other) => other !== path && loose(nameOf(other)).includes(own))
}
/** 同一个文件夹里还有同名的 PDF、Word（全角半角、大小写不同也算同名），或这篇就叫“清单.pdf.md”、旁边真有清单.pdf：不写全就说不准是哪份。 */
function hasSibling(path: string, files: string[]): boolean {
  const own = plain(withoutType(path))
  return files.some((other) => other !== path && (plain(withoutType(other)) === own || plain(other) === own))
}
/** “用公开文件夹里那份、归档里的不看”：没写是哪个文件，但说明了挑哪份、不看哪份，不猜。 */
const PICKS_COPY = /那(?:一)?[份篇个]|(?:文件夹|目录)(?:里|下|中|的|那)|路径/u
const SKIPS_SOME = /[不别勿莫](?:要|用|必|许|准|能|得|该|需要)?(?:再|去|给我)*(?:看|读|参考|参照|碰|打开|处理|带|管|考虑|包括|包含)/u

/** “改这篇，参考《某某》”：点名要参考的篇名。同一句里有任何“别、不要、除了”就不多带，照原来的样子。 */
export function referencedTitles(text: string): string[] {
  const said = flat(text)
  if (said.length > 800 || ANY_REFUSAL.test(said) || SKIPS_SOME.test(said)) return []
  const groups = [...said.matchAll(REFERENCE)].filter((found) => {
    const rest = said.slice(found.index + found[0].length)
    // 这半句后面还有文件名（“参考《清单》的内容.md”），说的就不是《清单》。
    return REFERENCE_ENDS.test(rest) && !LOOKS_LIKE_FILE.test(rest.split(/[,，。;；:：!！?？\n]/u)[0])
  })
  return [...new Set(groups.flatMap((found) => [...found[1].matchAll(/《([^》\n]+)》/gu)].map((item) => item[1].trim())))].slice(0, 3)
}

const nameOf = (path: string) => plain(path.split('/').at(-1) ?? path)

/**
 * 他说了不要读这一份没有：库里名字更长、又包着它的那些不算提到它。
 * 写明了文件夹或格式、库里真有那一份的（“不要读北京/报价单.md、报价单.pdf”），说的是那一份，不连累同名的别的；
 * 从最外层写起、库里正好有的，就是那一份，不连累更深一层的“今年/北京/报价单.md”。
 */
export function refusesFile(question: string, path: string, files: string[]): boolean {
  const said = plain(question)
  const stem = plain(stemOf(path))
  if (!stem || !said.includes(stem)) return false
  const whole = (one: string) => [`/${plain(one)}`, `/${withoutType(plain(one))}`, ...(one.includes('/') ? [plain(one), withoutType(plain(one))] : [])]
  const own = new Set(whole(path))
  const mine = [...own]
  const others = files.filter((other) => other !== path && plain(stemOf(other)) === stem).flatMap((other) => {
    const parts = plain(other).split('/')
    const tails = parts.flatMap((_, at) => { const tail = parts.slice(at).join('/'); return at < parts.length - 1 ? [tail, withoutType(tail)] : [tail] })
    return [...whole(other).filter((form) => !own.has(form)), ...tails.filter((form) => !mine.some((one) => one.endsWith(`/${form}`)))]
  })
  if (others.length === 0) return refusesNamedFile(said, path, files)
  const stand = ['另一份.md', '甲乙.md'].find((one) => !one.includes(stem)) ?? '\uFFFC'
  // 一遍划完，长的先认：自己的完整路径原样留着，别的那几份换成不相干的名字。
  const forms = [...new Set([...mine, ...others])].sort((one, other) => other.length - one.length)
  const known = new RegExp(forms.map((form) => form.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('|'), 'gu')
  return refusesNamedFile(said.replace(known, (form) => own.has(form) ? form : stand), path, files)
}

const stemOf = (path: string) => (path.split('/').at(-1) ?? path).replace(/\.[a-z0-9]{1,8}$/iu, '')

/**
 * 篇名要和笔记名完全一样，而且库里没有名字相近的另一份；有的话要写完整路径（《归档/清单》，最外层的写《/清单》）。
 * text 是原话，target 是要改的那篇的篇名，files 是库里的全部文件（PDF、Word、正在改的那篇都算）。near 是没带上的那几份的路径，给提示用。
 */
export function findReferenced(titles: string[], paths: string[], text = '', target = '', files = paths): { found: string[]; unclear: string[]; near: string[] } {
  const key = (value: string) => flat(value).trim().replace(/^\/+/u, '').replace(/\.md$/iu, '').toLocaleLowerCase()
  const found: string[] = []
  const unclear: string[] = []
  const near: string[] = []
  const said = target ? flat(text).split(`《${flat(target)}》`).join('') : flat(text)
  const outside = titles.reduce((left, title) => left.replace(new RegExp(`(?:[这那][份篇个])?《\\s*${flat(title).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\s*》(?:[这那][份篇个])?`, 'u'), '\uFFFC'), said)
  for (const title of titles) {
    // 写了文件夹的，从库的最外层对起；只写篇名的，按篇名找。
    const whole = title.includes('/')
    const same = paths.filter((path) => key(path) === key(title) || (!whole && key(path).endsWith(`/${key(title)}`)))
    // 别处又写到这个名字（“路径是 公开/《清单》的读后感.md”）的不猜；写了完整路径的，别处说“保留清单格式”不要紧，又写了另一个文件才算。
    const own = loose(stemOf(title))
    const again = whole ? outside.split(/[\s,，。;；:：!！?？、]+/u).some((one) => LOOKS_LIKE_FILE.test(one) && loose(one).includes(own)) : loose(outside).includes(own)
    // 写了完整路径就是它，只防同一个文件夹里还有同名的 PDF、Word。
    const clear = same.length === 1 && !again && (whole
      ? /\.md$/iu.test(title) || !hasSibling(same[0], files)
      : !PICKS_COPY.test(outside) && !hasNearName(same[0], files))
    if (clear) found.push(same[0])
    else { unclear.push(title); near.push(...same.slice(0, 1)) }
  }
  return { found: [...new Set(found)], unclear, near }
}

/** 名字前面这半句必须从头到尾就是“（只/再）读、处理、用……”：“处理公用日记.md”“处理公开/日记.md”说的都是另一份。“参考”不算：参考的那份不是要处理的那份。 */
const ASKS_FOR_IT = new RegExp('(?:^|[\\n,，。;；:：!！?？、()（）])(?:\\s|请|你|帮我|麻烦|那就|就|只|再|也|并|然后|接着|而是|改成?|直接)*' +
  '(?:(?:用|按|调用|使用)[^\\n,，。;；:：!！?？、]{1,40}?(?:技能|skill))?(?:\\s|来|去|请|你|帮我|再|只|就)*' +
  '(?:读取?|看看?|用|改写?|重写|写|把|将|处理|总结|润色|分析|整理|打开|根据|基于|精简|缩短|翻译)(?:一下)?' +
  // “处理文档清单.md”说的是《文档清单》，不是《清单》：中间隔着空格或引号，“文档、笔记、这份”才算多余的字。
  '(?:(?:这份|那份|这篇|那篇)?(?:文件|笔记|文档)?[\\s“"\'「『]+)?$', 'iu')
/** 名字后面也要停下：“处理《清单》读后感”说的是另一份。只有“把……缩短、把……改成口语”这样的话可以接着说。 */
const NAME_ENDS = /^[\s”"'」』]*(?:(?:这|那)[篇份个])?(?:文件|笔记|文档)?(?:就行|就好|即可|吧|哦|\s)*(?:$|[,，。;；:：!！?？、\n)）])/u
const THEN_DO = /^[\s”"'」』]*(?:再|来|帮我|给我)*(?:精简|缩短|压缩|改写?|重写|写|润色|总结|处理|翻译|整理|分析|缩)(?:一下|一遍|(?:到|成|得|为)[^,，。;；:：!！?？、\n\uFFFC《》“”"'「」『』.]{1,12})?吧?\s*(?:$|[,，。;；:：!！?？、\n)）])/u
const OBJECT_FIRST = /(?:把|将)(?:(?:这份|那份|这篇|那篇)?(?:文件|笔记|文档)?[\s“"'「『]*)$/u

/**
 * 找到的是他说了不要读的那份：只有另一份被写出完整文件名、完整路径或《篇名》时才改用它，否则这一轮不带文件。
 * 整句里提到的每一份都要认得清：有一份对不上、认不准，就一份也不换，免得拿名字差不多的顶上。
 */
export function otherNamedFile(question: string, paths: string[], files = paths): string | undefined {
  // 技能名外面的书名号不是篇名。
  let said = flat(question).toLocaleLowerCase().replace(SKILL_NAME, (one) => one.replace(/[《》]/gu, ''))
  const forms = new Map<string, Set<string>>()
  for (const path of paths) {
    const full = plain(path)
    const routes = [full, `/${full}`]
    for (const form of [...routes, nameOf(path), ...[...routes, nameOf(path)].flatMap((one) => [`《${one}》`, `《${withoutType(one)}》`])]) {
      if (said.includes(form)) forms.set(form, (forms.get(form) ?? new Set()).add(path))
    }
  }
  const named = new Set<string>()
  let whole = true
  const full = new Set(paths.flatMap((path) => [plain(path), `/${plain(path)}`].flatMap((one) => [one, `《${one}》`])))
  // 长名字先认、认完划掉：“私密日记.md”里的“日记.md”不是另一份文件。
  for (const [form, found] of [...forms].sort(([one], [other]) => other.length - one.length)) {
    const pieces = said.split(form)
    said = pieces.join('\uFFFC')
    if (pieces.length < 2) continue
    const wanted = [...found].filter((path) => !refusesFile(question, path, paths))
    if (wanted.length === 0) continue
    for (let index = 0; index < pieces.length - 1; index += 1) {
      const before = pieces.slice(0, index + 1).join('\uFFFC')
      const after = pieces.slice(index + 1).join('\uFFFC')
      if (!ASKS_FOR_IT.test(form.startsWith('《') ? `${before}“` : before)) return undefined
      if (!NAME_ENDS.test(after) && !(OBJECT_FIRST.test(before) && THEN_DO.test(after))) return undefined
    }
    for (const path of wanted) named.add(path)
    // 写到扩展名的路径才说得准；没写的，同一个文件夹里不能还有同名的别的文件。
    whole &&= form.includes('/') && (full.has(form) || !wanted.some((path) => hasSibling(path, files)))
  }
  const [only] = named
  if (named.size !== 1 || LOOKS_LIKE_FILE.test(said)) return undefined
  if (whole) return only
  // 划掉说了不要读的那几份以后，别处还写到这个名字（“路径是 老清单”）、或又挑了哪份不看哪份的，不猜。
  const left = refusedGone(question, paths, said)
  if (loose(left).includes(loose(stemOf(only)))) return undefined
  const clauses = left.replace(/(?:[这那][份篇个])?(?:文件|笔记|文档)?[\s“"]*\uFFFC[\s”"]*(?:[这那][份篇个])?/gu, '\uFFFC').split(/[,，。;；:：!！?？\n]/u)
  if (clauses.some((one) => PICKS_COPY.test(one) || (!one.includes('\uFFFC') && SKIPS_SOME.test(one)))) return undefined
  return hasNearName(only, files) ? undefined : only
}

/** 把说了不要读的那几份的名字划掉，没写扩展名的也认。 */
function refusedGone(question: string, paths: string[], said: string): string {
  return paths.filter((path) => refusesFile(question, path, paths)).reduce((text, path) => text.split(stemOf(nameOf(path))).join('\uFFFC'), said)
}

/** 除了说了不要读的，他是不是还点了别的文件：没认准是哪份时提醒他写完整路径。 */
export function namesAnotherFile(question: string, paths: string[]): boolean {
  const said = flat(question).toLocaleLowerCase().replace(SKILL_NAME, (one) => one.replace(/[《》]/gu, ''))
  return LOOKS_LIKE_FILE.test(refusedGone(question, paths, said).replace(/《?[^\s,，。;；:：!！?？、《》]*\uFFFC(?:\.[a-z0-9]{1,5})?》?/gu, ''))
}

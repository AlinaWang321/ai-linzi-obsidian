/**
 * 对话直接创建笔记 · 标记块协议(v0.6.34,2026-07-30 Alina 拍板「对话操作 vault 文件」v1)
 *
 * 服务端在渠道指令里教模型输出:
 *   <<<新建笔记 标题=xxx>>>
 *   (正文 markdown)
 *   <<<新建笔记结束>>>
 * 插件把标记块从展示文本中剥离,渲染成确认卡;用户点击后才通过 actions.writeOutput
 * 落盘(白名单输出文件夹/日期前缀/只新建不覆盖/frontmatter 标来源)。
 * 安全边界:标题在这里净化(去路径字符),路径由 writeOutput 统一拼装,模型永远碰不到路径。
 */

import { DRAFT_KIND_NAMES } from './output-routing'

export interface CreateNoteBlock {
  title: string
  body: string
  /** 新稿自动存才有：这是哪一类稿子，以及用户说过要存到哪个文件夹。 */
  kind?: string
  folder?: string
  /** AI 说这是在改存过的哪一份（那份的编号）。 */
  revises?: string
}

export interface CreateNoteExtraction {
  cleanText: string
  blocks: CreateNoteBlock[]
}

/** 单条回复最多接受的新建笔记块(与服务端指令一致) */
export const CREATE_NOTE_MAX_BLOCKS = 3

const BLOCK_RE = /<<<新建笔记\s+标题=([^>\n]{1,420})>>>\r?\n?([\s\S]*?)\r?\n?<<<新建笔记结束>>>/g

/** 标题净化:去掉路径/frontmatter 危险字符,限长(与服务端指令的字符集一致) */
export function sanitizeNoteTitle(raw: string): string {
  // 顺序要点:先把危险字符换成空格并折叠,再剥「前导点+空格」——
  // 否则 `../../etc/passwd` 这类输入折叠后会重新以点开头(隐藏文件),测试 4 抓过这个 bug。
  return raw
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+/, '')
    .slice(0, 60)
    .trim()
}

/** 自动存新稿时 AI 会多写几项：“方案初稿 类型=方案 存到=客户/张三”，改存过的那份时写“类型=方案 改=编号”。没写类型的就是以前的写法，照旧解析。 */
const KIND_RE = new RegExp(`\\s类型=(${DRAFT_KIND_NAMES.join('|')})(?=\\s|$)`, 'u')

function readHeader(raw: string, drafts: boolean): { title: string; kind?: string; folder?: string; revises?: string } {
  const mark = drafts ? KIND_RE.exec(raw) : null
  if (!mark) return { title: raw.length > 80 ? '' : sanitizeNoteTitle(raw) }
  const rest = raw.slice(mark.index + mark[0].length)
  const revises = /\s改=([0-9a-z]{4})(?=\s|$)/u.exec(rest)
  const folder = /^\s+存到=(.+)$/u.exec(revises ? rest.replace(revises[0], '') : rest)?.[1].trim()
  return {
    title: sanitizeNoteTitle(raw.slice(0, mark.index)),
    kind: mark[1],
    ...(folder ? { folder: folder.slice(0, 300) } : {}),
    ...(revises ? { revises: revises[1] } : {}),
  }
}

/**
 * 从助手回复中提取新建笔记块;展示文本剥离标记,超出上限的块忽略。
 * drafts=false：没开过自动存的人，“类型=…”照旧当成标题里的字。
 */
export function extractCreateNoteBlocks(text: string, drafts = true): CreateNoteExtraction {
  const blocks: CreateNoteBlock[] = []
  const cleanText = text
    .replace(BLOCK_RE, (match, rawTitle: string, rawBody: string) => {
      const header = readHeader(rawTitle, drafts)
      // 太长的标题以前就不算标记块，原样留着。
      if (!header.kind && rawTitle.length > 80) return match
      const body = rawBody.trim()
      if (blocks.length < CREATE_NOTE_MAX_BLOCKS) {
        // AI 偶尔把同一份稿子原样交两遍：只算一份。要放到两个文件夹的是两份。
        const again = header.kind && blocks.some((one) => one.title === header.title && one.kind === header.kind && one.folder === header.folder && one.revises === header.revises && one.body === body)
        if (header.title && body && !again) blocks.push({ ...header, body })
        return ''
      }
      // 多出来的稿子不存，但正文要让用户看得到。
      return header.kind ? `\n\n${body}\n\n` : ''
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { cleanText, blocks }
}

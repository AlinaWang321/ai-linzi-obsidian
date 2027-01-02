import type { VaultAgentToolResult } from './vault-agent-core'
import { distinctSceneTitles, normalizeScenePath, sceneFileTitle } from './scene-files'

/** 一条回答到底用了哪些文件。只按实际交给 AI 的内容算，不看 AI 自己怎么说。 */
export interface ReadReceiptItem {
  title: string
  path?: string
  kind: 'read' | 'search' | 'inline' | 'empty'
  /** 从开头连续交给 AI 的字数；不是从头读的为 0。 */
  fromStart?: number
  /** 一共交给 AI 的字数。 */
  chars?: number
  full?: boolean
}

export interface ReadReceipt {
  /** 报错之类的提示消息：没有用到文件内容，也不显示回执。 */
  hidden?: true
  items: ReadReceiptItem[]
  /** 真的在库里搜过，但一份相关的都没有。 */
  searchedNothing?: true
  /** 本机索引还没建完就搜的，没找到不等于没有。 */
  indexing?: true
  /** 太多显示不下的，只留路径；点 × 时用来判断这份有没有用过。 */
  more?: string[]
}

interface Coverage {
  title: string
  path: string
  ranges: [number, number][]
  total: number
  /** 文件本身比本机能读的更长，读到末尾也不能说“全文”。 */
  sourceTruncated: boolean
  empty: boolean
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

export function mergeRanges(ranges: [number, number][]): [number, number][] {
  const merged: [number, number][] = []
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const last = merged.at(-1)
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else merged.push([start, end])
  }
  return merged
}

const READ_RECEIPT_MAX_ITEMS = 300
export const READ_RECEIPT_MAX_MORE = 5_000

export class ReadLedger {
  private nearby: string[] = []
  private reads = new Map<string, Coverage>()
  private searches = new Map<string, string>()
  private inline = new Map<string, ReadReceiptItem>()
  private renames: ((path: string) => string)[] = []
  private searched = false
  private indexing = false

  /** 重复喂同一批结果不会重复计数。 */
  absorb(results: VaultAgentToolResult[]): void {
    for (const result of results) {
      if (!result.ok) continue
      let data: unknown
      try {
        data = JSON.parse(result.output)
      } catch {
        this.absorbTruncated(result)
        continue
      }
      if (!isRecord(data)) continue
      if (result.name === 'read_note') this.addRead(data)
      if (result.name === 'vault_search' && Array.isArray(data.matches)) {
        this.searched = true
        this.indexing ||= isRecord(data.index) && data.index.complete === false
        for (const match of data.matches) {
          if (isRecord(match) && typeof match.path === 'string') this.addSearch(match.path)
        }
      }
      if (result.name === 'read_recent_documents' && Array.isArray(data.documents)) {
        for (const document of data.documents) if (isRecord(document)) this.addRead(document)
      }
    }
  }

  /** 不经过读取工具、但确实交给 AI 的一段正文（经营周报分批、续跑前已读部分）。 */
  addRange(path: string, offset: number, length: number, total: number, sourceTruncated = false): void {
    this.cover(path, offset, length, total, sourceTruncated)
  }

  /** 这一轮手边有哪些文件：只读了同名里的一份时，回执也写清是哪个文件夹的。 */
  nameAgainst(paths: string[]): void {
    this.nearby = paths
  }

  /** 正文随请求真正发出去时才记；没走到这一步的，回执里不会写“读了”。 */
  addRequest(body: { noteContext?: unknown; authorizedContent?: unknown }): void {
    const items: unknown[] = isRecord(body.authorizedContent) && Array.isArray(body.authorizedContent.items)
      ? body.authorizedContent.items
      : []
    for (const item of [body.noteContext, ...items]) {
      if (!isRecord(item) || typeof item.filename !== 'string' || typeof item.text !== 'string') continue
      const source = typeof item.path === 'string' ? item.path : item.filename
      const uploaded = source.startsWith('computer-upload/')
      // 电脑里不同文件夹的两份同名表格是两份，按各自的编号记。
      this.addInline({ key: source, filename: item.filename, path: uploaded ? undefined : source, chars: item.text.length })
    }
  }

  /** 正在生成时文件改了名：已经读到的、之后重复喂进来的旧结果，都记在新路径上。 */
  rename(moved: (path: string) => string): void {
    this.renames.push(moved)
    this.reads = new Map([...this.reads.values()].map((item) => {
      const path = moved(item.path)
      return [normalizeScenePath(path), { ...item, path, title: sceneFileTitle(path) }]
    }))
    this.searches = new Map([...this.searches.values()].map((old) => [normalizeScenePath(moved(old)), moved(old)]))
    this.inline = new Map([...this.inline].map(([key, item]) => item.path
      ? [normalizeScenePath(moved(item.path)), { ...item, path: moved(item.path), title: sceneFileTitle(moved(item.path)) }]
      : [key, item]))
    this.nearby = this.nearby.map(moved)
  }

  /** 这份文件现在的路径；生成过程中没改过名就是原路径。 */
  currentPath(path: string): string {
    return this.renames.reduce((now, moved) => moved(now), path)
  }

  /** 正文随这条消息一起带上（按钮直读、改笔记、电脑里的表格）。 */
  addInline(input: { key?: string; filename: string; path?: string; chars: number }): void {
    const path = input.path && this.currentPath(input.path)
    const key = path ? normalizeScenePath(path) : input.key ?? input.filename
    if (this.inline.has(key)) return
    this.inline.set(key, {
      title: sceneFileTitle(path ?? input.filename),
      path,
      kind: 'inline',
      fromStart: input.chars,
      chars: input.chars,
      full: true,
    })
  }

  /** 真正拿到过正文（或搜索摘要）的路径。 */
  contentPaths(): Set<string> {
    return new Set([
      ...[...this.reads.values()].filter((item) => !item.empty).map((item) => normalizeScenePath(item.path)),
      ...this.searches.keys(),
      ...[...this.inline.values()].flatMap((item) => (item.path ? [normalizeScenePath(item.path)] : [])),
    ])
  }

  /** 读过正文的路径，不含只看了搜索摘要的。 */
  readPaths(): Set<string> {
    return new Set(
      [...this.reads.values()].filter((item) => !item.empty).map((item) => normalizeScenePath(item.path)),
    )
  }

  /** 正文交到过 AI 手里的路径：读到的，加上随消息带上的。 */
  deliveredPaths(): Set<string> {
    return new Set([...this.readPaths(), ...[...this.inline.values()].flatMap((item) => (item.path ? [normalizeScenePath(item.path)] : []))])
  }

  /** 这一轮有没有任何正文交到 AI 手里，电脑里的表格也算。 */
  deliveredAnything(): boolean {
    return this.inline.size > 0 || this.readPaths().size > 0
  }

  usedSearch(): boolean {
    return this.searches.size > 0
  }

  /** 整篇都在 AI 手里：随消息带上的全文，或从头到尾读完。文件比本机能读的更长时，读到头也不算。 */
  isFullyRead(path: string): boolean {
    const key = normalizeScenePath(path)
    if (this.inline.get(key)?.full) return true
    const item = this.reads.get(key)
    if (!item || item.empty || item.sourceTruncated) return false
    const first = mergeRanges(item.ranges)[0]
    return Boolean(first && first[0] === 0 && first[1] >= item.total)
  }

  toReceipt(): ReadReceipt {
    const items: ReadReceiptItem[] = [...this.inline.values()]
    const shown = new Set([...this.inline.values()].flatMap((item) => (item.path ? [normalizeScenePath(item.path)] : [])))
    for (const [key, item] of this.reads) {
      if (shown.has(key)) continue
      shown.add(key)
      const merged = mergeRanges(item.ranges)
      const fromStart = merged[0]?.[0] === 0 ? merged[0][1] : 0
      const chars = merged.reduce((sum, [start, end]) => sum + end - start, 0)
      items.push({
        title: item.title,
        path: item.path,
        kind: item.empty ? 'empty' : 'read',
        fromStart,
        chars,
        full: !item.empty && !item.sourceTruncated && fromStart >= item.total,
      })
    }
    for (const [key, path] of this.searches) {
      if (shown.has(key)) continue
      items.push({ title: sceneFileTitle(path), path, kind: 'search' })
    }
    const more = items.slice(READ_RECEIPT_MAX_ITEMS, READ_RECEIPT_MAX_ITEMS + READ_RECEIPT_MAX_MORE)
      .flatMap((item) => (item.path ? [item.path] : []))
    return {
      items: withDistinctTitles(items.slice(0, READ_RECEIPT_MAX_ITEMS), this.nearby),
      ...(more.length > 0 ? { more } : {}),
      ...(this.searched && items.length === 0 ? { searchedNothing: true as const, ...(this.indexing ? { indexing: true as const } : {}) } : {}),
    }
  }

  addSearch(found: string): void {
    const path = this.currentPath(found)
    this.searches.set(normalizeScenePath(path), path)
  }

  private addRead(data: Record<string, unknown>): void {
    if (typeof data.path !== 'string' || !data.path) return
    const text = typeof data.text === 'string'
      ? data.text
      : typeof data.content === 'string'
        ? data.content
        : ''
    const offset = typeof data.offset === 'number' ? data.offset : 0
    const total = typeof data.totalChars === 'number'
      ? data.totalChars
      : typeof data.chars === 'number'
        ? data.chars
        : offset + text.length
    this.cover(data.path, offset, text.length, total, data.sourceTruncated === true)
  }

  /** 预算用满时最后一条会被截成半截 JSON：只承认读到了一部分。 */
  private absorbTruncated(result: VaultAgentToolResult): void {
    if (result.name !== 'read_note') return
    const path = /"path"\s*:\s*("(?:[^"\\]|\\.)*")/u.exec(result.output)?.[1]
    const textAt = result.output.search(/"text"\s*:\s*"/u)
    if (!path || textAt < 0) return
    const offset = Number(/"offset"\s*:\s*(\d+)/u.exec(result.output)?.[1] ?? 0)
    const kept = Math.max(0, result.output.length - textAt - 60)
    this.cover(JSON.parse(path) as string, offset, kept, Number.MAX_SAFE_INTEGER, true)
  }

  private cover(
    readPath: string,
    offset: number,
    length: number,
    total: number,
    sourceTruncated: boolean,
  ): void {
    const path = this.currentPath(readPath)
    const key = normalizeScenePath(path)
    const current = this.reads.get(key) ?? {
      title: sceneFileTitle(path),
      path,
      ranges: [],
      total,
      sourceTruncated: false,
      empty: true,
    }
    if (length > 0) {
      current.ranges.push([offset, offset + length])
      current.empty = false
    }
    current.total = total
    current.sourceTruncated ||= sourceTruncated
    this.reads.set(key, current)
  }
}

/** 两份同名文件要能分清，标题后面带上所在文件夹。 */
function withDistinctTitles(items: ReadReceiptItem[], nearby: string[]): ReadReceiptItem[] {
  const titles = distinctSceneTitles([...nearby, ...items.flatMap((item) => (item.path ? [item.path] : []))])
  return items.map((item) => item.path
    ? { ...item, title: titles.get(normalizeScenePath(item.path)) ?? item.title }
    : item)
}

/** 回执里的一小段；带 path 的是文件标题，点一下能打开。 */
export interface ReadReceiptPart {
  text: string
  path?: string
}

const titled = (item: ReadReceiptItem): ReadReceiptPart => ({
  text: `《${item.title}》`,
  ...(item.path ? { path: item.path } : {}),
})

function listTitles(items: ReadReceiptItem[], max: number): ReadReceiptPart[] {
  const shown = items.slice(0, max).map(titled)
  return items.length > max ? [...shown, { text: `等 ${items.length} 份` }] : shown
}

/** 显示在回答下面的一行小字，拆成一段段，标题能点开。 */
export function readReceiptParts(receipt: ReadReceipt): ReadReceiptPart[] {
  const groups: ReadReceiptPart[][] = []
  const full = receipt.items.filter((item) => (item.kind === 'read' || item.kind === 'inline') && item.full)
  const partial = receipt.items.filter((item) => item.kind === 'read' && !item.full)
  const empty = receipt.items.filter((item) => item.kind === 'empty')
  const search = receipt.items.filter((item) => item.kind === 'search')
  if (full.length > 0) groups.push([{ text: '读了' }, ...listTitles(full, 4), { text: '全文' }])
  for (const item of partial.slice(0, 4)) {
    const count = (item.fromStart || item.chars || 0).toLocaleString('zh-CN')
    groups.push([{ text: '只读了' }, titled(item), { text: `${item.fromStart ? '前' : '中间'} ${count} 字` }])
  }
  if (partial.length > 4) groups.push([{ text: `另有 ${partial.length - 4} 份只读了一部分` }])
  if (empty.length > 0) groups.push([...listTitles(empty, 3), { text: '里没读到文字' }])
  if (search.length > 0) groups.push([{ text: '只看了' }, ...listTitles(search, 3), { text: '的片段，没读全文' }])
  if (groups.length === 0) {
    return [{ text: !receipt.searchedNothing ? '这次直接回答，没有读文件'
      : receipt.indexing ? '在库里找过，暂时没找到；笔记还在本机建索引，过一会儿再问一次会更准' : '在库里找过，没找到相关的笔记' }]
  }
  return groups.flatMap((group, index) => (index > 0 ? [{ text: ' · ' }, ...group] : group))
}

export function formatReadReceipt(receipt: ReadReceipt): string {
  return readReceiptParts(receipt).map((part) => part.text).join('')
}

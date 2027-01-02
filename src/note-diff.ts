/**
 * 改旧笔记前给用户看的对比：只列动到的段落，按“现在文件里的内容”和“将要写进去的内容”算，
 * 不用 AI 自己说改了什么。
 */
export interface NoteChange {
  /** 原来的文字；空字符串表示这里是新加的。 */
  before: string
  /** 改成的文字；空字符串表示这里会删掉。 */
  after: string
  /** 在原来那份里从第几行开始（从 1 数）。 */
  line: number
}

const lines = (text: string) => text.replace(/\r\n?/gu, '\n').replace(/\n+$/u, '').split('\n')
/** 只去掉头尾的空行，段首的缩进要留着（列表、代码靠它）。 */
const trimBlankLines = (text: string) => text.replace(/^(?:[^\S\n]*\n)+|(?:\n[^\S\n]*)+$/gu, '')
/** 两边都很长、差得又多时不逐行比，整段列出来；只影响好不好看，不影响写什么。 */
const MAX_CELLS = 4_000_000

/** 最长公共子序列，返回成对的行号。 */
function matches(before: string[], after: string[]): [number, number][] {
  const width = after.length + 1
  if (before.length * after.length > MAX_CELLS) return []
  const table = new Uint32Array((before.length + 1) * width)
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      table[i * width + j] = before[i] === after[j]
        ? table[(i + 1) * width + j + 1] + 1
        : Math.max(table[(i + 1) * width + j], table[i * width + j + 1])
    }
  }
  const pairs: [number, number][] = []
  for (let i = 0, j = 0; i < before.length && j < after.length;) {
    if (before[i] === after[j]) pairs.push([i++, j++])
    else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i += 1
    else j += 1
  }
  return pairs
}

export function diffNote(beforeText: string, afterText: string): NoteChange[] {
  const before = lines(beforeText)
  const after = lines(afterText)
  let head = 0
  while (head < before.length && head < after.length && before[head] === after[head]) head += 1
  let tail = 0
  while (
    tail < before.length - head && tail < after.length - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) tail += 1
  const oldPart = before.slice(head, before.length - tail)
  const newPart = after.slice(head, after.length - tail)
  const changes: NoteChange[] = []
  let i = 0
  let j = 0
  for (const [nextI, nextJ] of [...matches(oldPart, newPart), [oldPart.length, newPart.length] as [number, number]]) {
    if (nextI > i || nextJ > j) {
      const last = changes.at(-1)
      const change = { before: oldPart.slice(i, nextI).join('\n'), after: newPart.slice(j, nextJ).join('\n'), line: head + i + 1 }
      // 中间只隔着空行的两处，看起来就是一处。
      const gap = last ? oldPart.slice(last.line - 1 - head + (last.before ? last.before.split('\n').length : 0), i) : []
      if (last && gap.length > 0 && gap.every((line) => !line.trim())) {
        last.before = trimBlankLines([last.before, ...gap, change.before].join('\n'))
        last.after = trimBlankLines([last.after, ...gap, change.after].join('\n'))
      } else changes.push(change)
    }
    i = nextI + 1
    j = nextJ + 1
  }
  return changes
}

/** 只多了或少了空行：看不出差别，也要让用户知道确实动了。 */
export const isBlankChange = (change: NoteChange) => !change.before.trim() && !change.after.trim()

/** 自动存下来的新稿、改旧笔记前的对比、改完后的撤回：只负责显示和点击，写文件由外面做。 */
import { Notice, setIcon } from 'obsidian'
import type { SavedDraft } from './auto-save'
import { diffNote, isBlankChange } from './note-diff'
import type { VaultActionRecord } from './vault-agent'

const fileTitle = (path: string) => (path.split('/').at(-1) ?? path).replace(/\.md$/iu, '')

function textLink(parent: HTMLElement, text: string, run: () => void | Promise<void>, title = ''): void {
  const link = parent.createEl('a', { text, href: '#', attr: title ? { title } : {} })
  link.onclick = (event) => {
    event.preventDefault()
    void Promise.resolve(run()).catch((error: unknown) =>
      new Notice(error instanceof Error ? error.message : String(error), 8000))
  }
}

export interface SavedDraftHost {
  exists(path: string): boolean
  open(path: string): void
  discard(draft: SavedDraft): Promise<void>
  /** 这一份没存上，单独再存一次。 */
  retry(draft: SavedDraft): Promise<void>
}

/** “已存到《…》 · 不要这份”，一行小字，不套框。 */
export function renderSavedDraftLine(parent: HTMLElement, draft: SavedDraft, host: SavedDraftHost): void {
  const line = parent.createDiv({ cls: 'ai-linzi-saved-draft-line' })
  setIcon(line.createSpan({ cls: 'ai-linzi-saved-draft-icon' }), draft.removedAt ? 'trash-2' : draft.failed ? 'file-x' : 'file-check')
  const words = line.createSpan()
  if (draft.removedAt) {
    words.setText(`《${fileTitle(draft.path)}》已移进回收站`)
    return
  }
  if (draft.saving) {
    words.setText('正在存…')
    return
  }
  if (draft.failed) {
    words.appendText('这份没存上 · ')
    textLink(words, '存下来', () => host.retry(draft))
    return
  }
  if (!host.exists(draft.path)) {
    words.setText(`存过《${fileTitle(draft.path)}》，后来移走或删掉了`)
    return
  }
  const folder = draft.path.split('/').slice(0, -1).join('/')
  words.appendText(folder ? `已存到「${folder}」：` : '已存好：')
  textLink(words, fileTitle(draft.path), () => host.open(draft.path), draft.path)
  words.appendText(' · ')
  textLink(words, '不要这份', () => host.discard(draft))
}

const SHOWN_CHANGES = 6

/** 还没展开给他看的改动：看完之前不能点确认。 */
export interface HiddenChanges {
  waiting: Map<string, { count: number; show: () => void }>
  changed(): void
}

/** 一篇笔记改了哪几处：按文件现在的内容和将要写进去的内容比出来，不用 AI 自己说的。返回有没有真的改动。folder：库里有同名的，写明是哪个文件夹里的。 */
export function renderNoteChanges(parent: HTMLElement, path: string, before: string, after: string, folder = '', hidden?: HiddenChanges): boolean {
  if (before === after) {
    parent.createDiv({ text: `《${fileTitle(path)}》现在就是这样，不用改。`, cls: 'ai-linzi-change-head' })
    return false
  }
  const changes = diffNote(before, after)
  const head = parent.createDiv({
    text: changes.length > 0 ? `《${fileTitle(path)}》改 ${changes.length} 处` : `《${fileTitle(path)}》只有空行和换行变了`,
    cls: 'ai-linzi-change-head',
    attr: { title: path },
  })
  if (folder) head.createSpan({ text: ` · 在「${folder}」里的那篇`, cls: 'ai-linzi-change-note' })
  const list = parent.createDiv({ cls: 'ai-linzi-change-list' })
  const show = (from: number, to: number) => {
    for (const change of changes.slice(from, to)) {
      const item = list.createDiv({ cls: 'ai-linzi-change' })
      if (isBlankChange(change)) {
        item.createDiv({ text: `第 ${change.line} 行附近的空行变了`, cls: 'ai-linzi-change-note' })
        continue
      }
      if (change.before.trim()) item.createDiv({ text: change.before, cls: 'ai-linzi-patch-text ai-linzi-patch-old' })
      if (change.after.trim()) item.createDiv({ text: change.after, cls: 'ai-linzi-patch-text ai-linzi-patch-new' })
    }
  }
  show(0, SHOWN_CHANGES)
  if (changes.length > SHOWN_CHANGES) {
    const more = parent.createDiv({ cls: 'ai-linzi-saved-draft-line' })
    const count = changes.length - SHOWN_CHANGES
    const expand = () => {
      show(SHOWN_CHANGES, changes.length)
      more.remove()
      hidden?.waiting.delete(path)
      hidden?.changed()
    }
    hidden?.waiting.set(path, { count, show: expand })
    textLink(more, `还有 ${count} 处，全部展开`, expand)
  }
  return true
}

export interface UndoHost {
  undo(id: string): Promise<void>
  keepOriginal(id: string, path: string): Promise<string>
  open(path: string): void
  /** 这会儿正在改，还没结束。 */
  running(id: string): boolean
  /** 撤回以后，AI 写好的那一版还能另存成一份。 */
  saveUndone(id: string): Promise<void>
}

/** 这次只改了已有的笔记，没有新建、移动、删除：改完就剩一行字，不再摆着整张确认卡。 */
export const onlyChangedNotes = (record: VaultActionRecord): boolean =>
  Boolean(record.backedUp && record.updatedNotes?.length) && !record.undoneAt && record.moves.length === 0 &&
  record.createdFolders.length === 0 && !record.createdNotes?.length && !record.trashedNotes?.length && !record.createdArtifacts?.length

/** 改完以后那一行：撤回，或者撤回的结果。alone＝没有卡片包着，自己把改了哪篇说清楚。 */
export function renderUndoLine(parent: HTMLElement, record: VaultActionRecord, host: UndoHost, alone = false): void {
  if (!record.backedUp) return
  const line = parent.createDiv({ cls: 'ai-linzi-saved-draft-line' })
  if (alone) setIcon(line.createSpan({ cls: 'ai-linzi-saved-draft-icon' }), record.writesUndoneAt ? 'undo-2' : 'file-check')
  if (record.pending && !record.writesUndoneAt) {
    const words = line.createSpan()
    if (host.running(record.id)) {
      words.setText('正在改…')
      return
    }
    words.appendText('上次改到一半中断了，可能只改了一部分 · ')
    textLink(words, '撤回已经改的', () => host.undo(record.id))
    return
  }
  if (!record.writesUndoneAt) {
    const words = line.createSpan({ attr: { title: '改之前的原样留在这台电脑上' } })
    const paths = record.updatedNotes ?? []
    if (alone) {
      words.appendText('已改好：')
      for (const [index, path] of paths.slice(0, 3).entries()) {
        if (index > 0) words.appendText('、')
        textLink(words, fileTitle(path), () => host.open(path), path)
      }
      words.appendText(paths.length > 3 ? ` 等 ${paths.length} 篇 · ` : ' · ')
    } else {
      words.appendText('改之前的原样留在这台电脑上 · ')
    }
    textLink(words, '撤回这次修改', () => host.undo(record.id))
    return
  }
  const left = record.undoKept ?? []
  const done = (record.updatedNotes?.length ?? 0) - left.length
  if (done > 0) {
    const words = line.createSpan({ text: done > 1 ? `已撤回 ${done} 篇，恢复成改之前的样子` : '已撤回，恢复成改之前的样子' })
    words.appendText(' · ')
    textLink(words, done > 1 ? `把撤回的 ${done} 版各另存一份` : '把撤回的那一版另存一份', () => host.saveUndone(record.id))
  }
  for (const item of left) {
    const kept = parent.createDiv({ cls: 'ai-linzi-saved-draft-line' })
    const words = kept.createSpan({
      text: item.reason === 'changed'
        ? `《${fileTitle(item.path)}》后来又改过，没有动它 · `
        : `《${fileTitle(item.path)}》移走或删掉了，没有动它 · `,
    })
    textLink(words, '把改之前的另存一份', async () => {
      const path = await host.keepOriginal(record.id, item.path)
      new Notice(`已另存为「${path}」`, 6000)
      host.open(path)
    })
  }
}

export const STILL_WRITING_MESSAGE = '这次修改还没写完，等它写完再撤回。'

/** 命令面板里撤销以后说的话：按真正撤回了几篇说，没动的那几篇也说清楚。 */
/** writes：这次撤的是正文；不是的话撤的是移动。 */
export function undoneMessage(record: VaultActionRecord, writes: boolean): string {
  const left = record.undoKept ?? []
  if (!writes) {
    const kept = record.backedUp && !record.writesUndoneAt ? (record.updatedNotes?.length ?? 0) : 0
    return `✅ 已把「${record.planTitle}」移动/重命名的 ${record.moves.length} 项放回原位置` +
      (kept > 0 ? `。改过的 ${kept} 篇正文还没撤回，再撤销一次、或在那条对话的卡片上撤回。` : '')
  }
  const done = (record.updatedNotes?.length ?? 0) - left.length
  const kept = left.length > 0
    ? `${left.slice(0, 3).map((item) => `《${fileTitle(item.path)}》`).join('、')}${left.length > 3 ? ` 等 ${left.length} 篇` : ''}` +
      `${left.every((item) => item.reason === 'missing') ? '移走或删掉了' : left.some((item) => item.reason === 'missing') ? '后来又改过，或者移走了' : '后来又改过'}，没有动。要改之前的原样，可以在那条对话的卡片上另存一份。`
    : ''
  if (done > 0) return `✅ 已撤回 ${done} 篇，恢复成改之前的样子。${kept}`
  return kept ? `没有撤回：${kept}` : '没有要撤回的修改。'
}

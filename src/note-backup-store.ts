/**
 * 改旧笔记之前留的那份原样。
 * 放在这台设备的 IndexedDB 里：不进 data.json、不进插件文件夹，免得用户的笔记正文跟着 Git 或同步盘出去。
 */
export interface NoteBackupItem {
  path: string
  /** 改之前的完整内容。 */
  before: string
  /** 我们写进去的完整内容；撤回前要核对文件现在还是不是它。 */
  after: string
  /** 已经动到这一篇了。没动到的，撤回时不碰：现在的内容是用户自己写的。 */
  reached?: boolean
  /** 已经撤回来了，再撤时不碰。 */
  undone?: boolean
}

export interface NoteBackup {
  /** 一次确认一个编号，和卡片上记的对得上。 */
  id: string
  /** 哪个笔记库的。几个库共用同一个本机数据库，清理时不能动别的库。 */
  vault?: string
  createdAt: number
  items: NoteBackupItem[]
}

export interface NoteBackupStore {
  put(backup: NoteBackup): Promise<void>
  get(id: string): Promise<NoteBackup | undefined>
  delete(id: string): Promise<void>
  /** 从新到旧，不带正文。 */
  list(): Promise<{ id: string; createdAt: number; chars: number }[]>
}

/** 一个字按两个字节算，最多占 50MB。 */
export const NOTE_BACKUP_LIMITS = { count: 50, days: 30, chars: 25_000_000 } as const

const DATABASE_NAME = 'ai-linzi-note-backups'
const STORE_NAME = 'backups'

export class MemoryNoteBackupStore implements NoteBackupStore {
  private readonly records = new Map<string, NoteBackup>()

  async put(backup: NoteBackup): Promise<void> {
    this.records.set(backup.id, { ...backup, items: backup.items.map((item) => ({ ...item })) })
  }

  async get(id: string): Promise<NoteBackup | undefined> {
    return this.records.get(id)
  }

  async delete(id: string): Promise<void> {
    this.records.delete(id)
  }

  async list(): Promise<{ id: string; createdAt: number; chars: number }[]> {
    return [...this.records.values()].map(summary).sort((one, other) => other.createdAt - one.createdAt)
  }
}

const summary = (backup: NoteBackup) => ({
  id: backup.id,
  createdAt: backup.createdAt,
  chars: backup.items.reduce((total, item) => total + item.before.length + item.after.length, 0),
})

function finished(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('本机备份没有写成'))
    transaction.onabort = () => reject(transaction.error ?? new Error('本机备份没有写成'))
  })
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('本机备份读不出来'))
  })
}

class IndexedDbNoteBackupStore implements NoteBackupStore {
  constructor(private readonly db: IDBDatabase, private readonly vault: string) {}

  async put(backup: NoteBackup): Promise<void> {
    const transaction = this.db.transaction(STORE_NAME, 'readwrite')
    const done = finished(transaction)
    transaction.objectStore(STORE_NAME).put({ ...backup, vault: this.vault })
    await done
  }

  async get(id: string): Promise<NoteBackup | undefined> {
    const backup = await result(this.db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(id)) as NoteBackup | undefined
    return backup?.vault === this.vault ? backup : undefined
  }

  async delete(id: string): Promise<void> {
    const transaction = this.db.transaction(STORE_NAME, 'readwrite')
    const done = finished(transaction)
    transaction.objectStore(STORE_NAME).delete(id)
    await done
  }

  async list(): Promise<{ id: string; createdAt: number; chars: number }[]> {
    const all = await result(this.db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll()) as NoteBackup[]
    return all.filter((one) => one.vault === this.vault).map(summary).sort((one, other) => other.createdAt - one.createdAt)
  }
}

/** 打不开就直接报错：没有地方留原样，就不能改用户的笔记，不拿内存里那份顶替。 */
export function openNoteBackupStore(
  vault: string,
  factory: IDBFactory | undefined = typeof window === 'undefined' ? undefined : window.indexedDB,
): Promise<NoteBackupStore> {
  return new Promise((resolve, reject) => {
    if (!factory) { reject(new Error('这台设备没有能放备份的地方')); return }
    const request = factory.open(DATABASE_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: 'id' })
    }
    request.onsuccess = () => {
      // 别的窗口要升级时让开，免得互相卡住。
      request.result.onversionchange = () => request.result.close()
      resolve(new IndexedDbNoteBackupStore(request.result, vault))
    }
    request.onerror = () => reject(request.error ?? new Error('本机备份打不开'))
    request.onblocked = () => reject(new Error('本机备份被另一个窗口占着，关掉多余的 Obsidian 窗口再试'))
  })
}

/** 写进去再读回来，一字不差才算留好了。 */
export async function keepNoteBackup(store: NoteBackupStore, backup: NoteBackup): Promise<void> {
  await store.put(backup)
  const kept = await store.get(backup.id)
  const same = kept?.items.length === backup.items.length &&
    backup.items.every((item, index) => kept.items[index].path === item.path && kept.items[index].before === item.before && kept.items[index].after === item.after)
  if (!same) throw new Error('没能留好一份原样，这次没有改动任何笔记')
}

/** 清掉太旧、太多的；正在用的那份（keep）不清。 */
export async function pruneNoteBackups(
  store: NoteBackupStore, keep?: string, now = Date.now(), limits: { count: number; days: number; chars: number } = NOTE_BACKUP_LIMITS,
): Promise<string[]> {
  const gone: string[] = []
  let chars = 0
  for (const [index, one] of (await store.list()).entries()) {
    chars += one.chars
    if (one.id === keep) continue
    if (index >= limits.count || now - one.createdAt > limits.days * 86_400_000 || chars > limits.chars) {
      await store.delete(one.id)
      gone.push(one.id)
    }
  }
  return gone
}

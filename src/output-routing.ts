/**
 * 技能产出的本地目录路由。
 * 这里只根据已经确定的内容类型和平台机械分流，不包含任何 AI 判断。
 */
export function outputSubfolder(contentType: unknown, platform: string, skill = ''): string {
  if (contentType === '选题') return '选题'
  if (contentType === '公众号文章') return '公众号文章'
  if (skill === '谈单复盘' || skill === '销售复盘') return '销售复盘'
  if (platform === '小红书') return '小红书'
  if (platform === '口播') return '口播脚本'
  if (platform === '朋友圈') return '朋友圈'
  return ''
}

/**
 * 对话里自动存的新稿分哪几类。名字就是 AI 在「类型」里写的，也是子文件夹名（口播除外）。
 * AI 写了别的，就当“其他”，直接放在输出文件夹里。
 */
const DRAFT_KINDS: Record<string, { platform: string; folder: string; public?: true }> = {
  方案: { platform: '通用', folder: '方案' },
  公众号文章: { platform: '公众号', folder: '公众号文章', public: true },
  小红书: { platform: '小红书', folder: '小红书', public: true },
  口播: { platform: '口播', folder: '口播脚本', public: true },
  朋友圈: { platform: '朋友圈', folder: '朋友圈', public: true },
  选题: { platform: '通用', folder: '选题' },
  销售复盘: { platform: '内部', folder: '销售复盘' },
}

export const DRAFT_KIND_NAMES = [...Object.keys(DRAFT_KINDS), '其他']

export interface DraftKind {
  name: string
  platform: string
  /** 输出文件夹下面的子文件夹；空字符串就是输出文件夹本身。 */
  folder: string
  /** 写给别人看的：用到客户笔记时要提醒核对名字。 */
  public: boolean
}

export function isKnownDraftKind(raw: string | undefined): boolean {
  return raw !== undefined && DRAFT_KIND_NAMES.includes(raw.trim())
}

export function draftKind(raw: string): DraftKind {
  const name = raw.trim()
  const known = Object.prototype.hasOwnProperty.call(DRAFT_KINDS, name) ? DRAFT_KINDS[name] : undefined
  return { name: known ? name : '其他', platform: known?.platform ?? '通用', folder: known?.folder ?? '', public: known?.public === true }
}

/** 输出文件夹下面的这个子文件夹放的是哪一类；认不出来就不说。 */
export function draftKindOfFolder(folder: string): string | undefined {
  return Object.keys(DRAFT_KINDS).find((name) => DRAFT_KINDS[name].folder === folder)
}

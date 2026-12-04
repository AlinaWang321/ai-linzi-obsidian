/**
 * 逐字稿结构长图 · 纯逻辑（不依赖 Obsidian，可在 Node 测试里直接加载）
 *
 * 私有后端负责提示词、模型与计费，返回一整页 HTML+CSS；本机这里负责第二层清洗：
 * 只保留白名单标签与 class/style 等无害属性、去掉一切外部资源，再交给
 * src/transcript-visual.ts 装进 SVG 图片渲染。整个过程不把 HTML 插进 Obsidian 页面，
 * 浏览器对「图片里的网页」本身就不运行脚本、不发网络请求。
 */

export const TRANSCRIPT_VISUAL_SKILL_NAME = '逐字稿结构长图'
export const TRANSCRIPT_VISUAL_OUTPUT_FOLDER = '逐字稿结构长图'
/** 与私有后端 lib/skills/transcript-visual.ts 保持一致 */
export const TRANSCRIPT_VISUAL_TEXT_MIN = 800
export const TRANSCRIPT_VISUAL_TEXT_MAX = 200_000

/** 画布宽度固定 1080（与提示词一致）；导出 2 倍清晰度 */
export const VISUAL_CANVAS_WIDTH = 1080
export const VISUAL_EXPORT_SCALE = 2
/** 先按这个高度量一次内容；内容顶到底再放大一档 */
export const VISUAL_MEASURE_HEIGHTS = [9_000, 16_000] as const
/** Chromium 单边画布上限 32767，留余量 */
export const VISUAL_MAX_CANVAS_SIDE = 32_000
export const VISUAL_FALLBACK_BACKGROUND = '#FAF6EE'

/** 允许保留的标签（其余一律连同内容删除） */
export const VISUAL_ALLOWED_TAGS = new Set([
  'html', 'head', 'body', 'style', 'title',
  'div', 'span', 'p', 'br', 'hr', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'ins', 'mark', 'small', 'sub', 'sup', 'code', 'pre', 'blockquote', 'q', 'cite',
  'figure', 'figcaption', 'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'colgroup', 'col', 'label', 'abbr', 'time',
])

/** 允许保留的属性（事件、链接、资源类属性全部不在名单里） */
export const VISUAL_ALLOWED_ATTRIBUTES = new Set(['class', 'id', 'style', 'lang', 'dir', 'colspan', 'rowspan', 'span', 'title'])

/**
 * CSS 第二层清洗：
 * - 去掉 @import、@font-face、url()、image-set()、expression() 等一切外部资源入口；
 * - 去掉 text-transform（避免把「Alina霖子」变成全大写）；
 * - vh / vw 这类视口单位在图片里会撑成整张画布高度，统一改成 auto；
 * - position: fixed / sticky 改成 static（图片里没有滚动，固定定位只会错位）。
 */
export function sanitizeVisualCss(css: string): string {
  return css
    .replace(/@import[^;]*;?/gi, '')
    .replace(/@font-face\s*\{[^}]*\}/gi, '')
    .replace(/(?:-webkit-)?image-set\s*\([^)]*\)/gi, 'none')
    .replace(/url\s*\([^)]*\)/gi, 'none')
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/(?:behavior|-moz-binding)\s*:[^;}]*/gi, '')
    .replace(/text-transform\s*:[^;}]*;?/gi, '')
    .replace(/-?\d*\.?\d+\s*(?:d|s|l)?v(?:h|w|min|max)\b/gi, 'auto')
    .replace(/position\s*:\s*(?:fixed|sticky)/gi, 'position: static')
}

/** 只认完整 HTML 页面；服务端已做过提取，这里再兜一次（防代码围栏或前后说明混进来） */
export function extractVisualHtml(text: string): string | null {
  const source = text ?? ''
  const match = /<!DOCTYPE\s+html[\s\S]*?<\/html\s*>/i.exec(source) ?? /<html[\s>][\s\S]*?<\/html\s*>/i.exec(source)
  return match ? match[0].trim() : null
}

/** 本机文件名：YYYY.MM.DD_逐字稿名_结构长图（去掉 Vault 不允许的字符，过长截断） */
export function transcriptVisualPngBase(date: string, sourceBasename: string): string {
  const safe = sourceBasename
    // 逐字稿名本身常以日期开头（2026.12.04_ / 20261204-），去掉免得文件名里日期出现两次
    .replace(/^\s*\d{4}[.\-_]?\d{2}[.\-_]?\d{2}(?:\d{6})?[\s_\-.]*/, '')
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
    .trim()
  return `${date}_${safe || '逐字稿'}_结构长图`
}

/**
 * 从下往上找最后一行「有像素」的位置（alpha > 0）。rows 按行给出 RGBA 数据，
 * 返回内容高度（行数）；全透明返回 0。供渲染层按分块读回的像素调用。
 */
export function lastOpaqueRow(rgba: Uint8ClampedArray, width: number, height: number): number {
  for (let row = height - 1; row >= 0; row--) {
    const start = row * width * 4
    for (let x = 0; x < width; x++) {
      if (rgba[start + x * 4 + 3] !== 0) return row + 1
    }
  }
  return 0
}

/** 最终导出的缩放：默认 2 倍，超过画布单边上限时按比例降低 */
export function exportScaleFor(contentHeight: number): number {
  const scaled = contentHeight * VISUAL_EXPORT_SCALE
  if (scaled <= VISUAL_MAX_CANVAS_SIDE) return VISUAL_EXPORT_SCALE
  return Math.max(1, Math.floor((VISUAL_MAX_CANVAS_SIDE / contentHeight) * 100) / 100)
}

/** 状态文案里的字数（中文千分位） */
export function formatChars(count: number): string {
  return count.toLocaleString('zh-CN')
}

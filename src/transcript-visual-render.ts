/**
 * 逐字稿结构长图 · 本机渲染层（不依赖 Obsidian API，便于在真实浏览器里单独验证）
 *
 * 安全做法：HTML 只在 DOMParser 生成的惰性文档里按白名单清洗，然后装进 SVG 图片
 * （data:image/svg+xml）里解码、画到画布上——浏览器对图片里的网页不运行脚本、
 * 不发网络请求；全程不把 HTML 插进 Obsidian 页面。
 */
import {
  VISUAL_ALLOWED_ATTRIBUTES,
  VISUAL_ALLOWED_TAGS,
  VISUAL_CANVAS_WIDTH,
  VISUAL_FALLBACK_BACKGROUND,
  VISUAL_MEASURE_HEIGHTS,
  exportScaleFor,
  lastOpaqueRow,
  sanitizeVisualCss,
} from './transcript-visual-core'

const XHTML_NS = 'http://www.w3.org/1999/xhtml'
const SVG_NS = 'http://www.w3.org/2000/svg'

/**
 * 第二层清洗（白名单）：在 DOMParser 生成的惰性文档里进行——这种文档不执行脚本、
 * 不加载资源，也从不挂到 Obsidian 页面上。返回可放进 SVG foreignObject 的 XHTML。
 */
export function sanitizeVisualDocument(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const element of Array.from(doc.querySelectorAll('*'))) {
    if (!VISUAL_ALLOWED_TAGS.has(element.localName.toLowerCase())) {
      element.remove()
      continue
    }
    for (const attribute of Array.from(element.attributes)) {
      if (!VISUAL_ALLOWED_ATTRIBUTES.has(attribute.name.toLowerCase())) {
        element.removeAttribute(attribute.name)
      } else if (attribute.name.toLowerCase() === 'style') {
        element.setAttribute('style', sanitizeVisualCss(attribute.value))
      }
    }
    if (element.localName.toLowerCase() === 'style') {
      element.textContent = sanitizeVisualCss(element.textContent ?? '')
    }
  }
  doc.documentElement.setAttribute('xmlns', XHTML_NS)
  // 版心归零放在 <head> 最前面，模型自己写的 body 样式仍可覆盖（DOMParser 总会补出 head）
  const reset = `<style>html,body{margin:0;}body{width:${VISUAL_CANVAS_WIDTH}px;box-sizing:border-box;}</style>`
  return new XMLSerializer()
    .serializeToString(doc.documentElement)
    .replace(/<head(\s[^>]*)?>/, (open) => `${open}${reset}`)
}

/** 把 XHTML 装进 SVG 图片并解码。图片上下文里浏览器不跑脚本、不发网络请求。 */
async function loadVisualImage(xhtml: string, height: number): Promise<HTMLImageElement> {
  const svg =
    `<svg xmlns="${SVG_NS}" width="${VISUAL_CANVAS_WIDTH}" height="${height}">` +
    `<foreignObject x="0" y="0" width="100%" height="100%">${xhtml}</foreignObject></svg>`
  const image = new Image()
  image.decoding = 'async'
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await image.decode()
  return image
}

function newCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = createEl('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前设备无法创建图片画布')
  return { canvas, ctx }
}

/** 1 倍清晰度量一次：返回内容真实高度、是否顶到画布底部、左上角背景色 */
async function measureVisual(xhtml: string, height: number): Promise<{ contentHeight: number; touchesBottom: boolean; background: string }> {
  const image = await loadVisualImage(xhtml, height)
  const { ctx } = newCanvas(VISUAL_CANVAS_WIDTH, height)
  ctx.drawImage(image, 0, 0)
  const chunk = 256
  let contentHeight = 0
  for (let top = Math.max(0, height - chunk); ; top = Math.max(0, top - chunk)) {
    const rows = Math.min(chunk, height - top)
    const data = ctx.getImageData(0, top, VISUAL_CANVAS_WIDTH, rows).data
    const found = lastOpaqueRow(data, VISUAL_CANVAS_WIDTH, rows)
    if (found > 0) {
      contentHeight = top + found
      break
    }
    if (top === 0) break
  }
  const corner = ctx.getImageData(2, 2, 1, 1).data
  const background = corner[3] === 255
    ? `rgb(${corner[0]}, ${corner[1]}, ${corner[2]})`
    : VISUAL_FALLBACK_BACKGROUND
  return { contentHeight, touchesBottom: contentHeight >= height - 2, background }
}

/** HTML → PNG 字节。先量高度，再按真实高度 2 倍清晰度导出，四周透明处补背景色。 */
export async function renderVisualHtmlToPng(html: string): Promise<ArrayBuffer> {
  const xhtml = sanitizeVisualDocument(html)
  let measured: { contentHeight: number; touchesBottom: boolean; background: string } | null = null
  for (const height of VISUAL_MEASURE_HEIGHTS) {
    measured = await measureVisual(xhtml, height)
    if (!measured.touchesBottom) break
  }
  if (!measured || measured.contentHeight < 200) {
    throw new Error('长图内容没有画出来，请稍后重试')
  }
  const contentHeight = measured.contentHeight
  const scale = exportScaleFor(contentHeight)
  const image = await loadVisualImage(xhtml, contentHeight)
  const { canvas, ctx } = newCanvas(
    Math.round(VISUAL_CANVAS_WIDTH * scale),
    Math.round(contentHeight * scale),
  )
  ctx.fillStyle = measured.background
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.scale(scale, scale)
  ctx.drawImage(image, 0, 0, VISUAL_CANVAS_WIDTH, contentHeight)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('长图导出失败，请稍后重试')
  return blob.arrayBuffer()
}

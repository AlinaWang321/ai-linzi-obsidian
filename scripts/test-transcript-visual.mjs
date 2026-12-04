import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtemp, readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const tempDir = await mkdtemp(path.join(os.tmpdir(), 'ai-linzi-transcript-visual-'))
const outfile = path.join(tempDir, 'core.mjs')
await build({
  entryPoints: [fileURLToPath(new URL('../src/transcript-visual-core.ts', import.meta.url))],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
})
const core = await import(pathToFileURL(outfile).href)

// ── 与私有后端一致的边界 ──
assert.equal(core.TRANSCRIPT_VISUAL_TEXT_MIN, 800)
assert.equal(core.TRANSCRIPT_VISUAL_TEXT_MAX, 200_000)
assert.equal(core.TRANSCRIPT_VISUAL_OUTPUT_FOLDER, '逐字稿结构长图')
assert.equal(core.VISUAL_CANVAS_WIDTH, 1080)

// ── 白名单：危险标签和属性都不在里面 ──
for (const tag of ['script', 'iframe', 'img', 'svg', 'object', 'embed', 'link', 'meta', 'form', 'input', 'a', 'video', 'audio', 'template', 'base']) {
  assert.equal(core.VISUAL_ALLOWED_TAGS.has(tag), false, `${tag} 不应在白名单`)
}
for (const tag of ['div', 'style', 'body', 'h1', 'strong', 'table']) {
  assert.equal(core.VISUAL_ALLOWED_TAGS.has(tag), true, `${tag} 应在白名单`)
}
for (const attribute of ['onload', 'onerror', 'href', 'src', 'srcset', 'action', 'xlink:href', 'background']) {
  assert.equal(core.VISUAL_ALLOWED_ATTRIBUTES.has(attribute), false, `${attribute} 不应在白名单`)
}

// ── CSS：外部资源、视口单位、全大写、固定定位 ──
const css = core.sanitizeVisualCss(
  '@import url("https://evil.example/a.css");@font-face{font-family:x;src:url(f.woff)}' +
  '.a{background:url(https://evil.example/b.png) no-repeat;color:#E8722A}' +
  '.b{background-image:image-set("x.png" 1x)}.c{min-height:100vh;width:50vw;height:100dvh}' +
  '.d{text-transform:uppercase;letter-spacing:2px}.e{position:fixed;top:0}.f{position:sticky}',
)
for (const banned of ['@import', '@font-face', 'url(', 'image-set', 'evil.example', '100vh', '50vw', '100dvh', 'text-transform', 'fixed', 'sticky']) {
  assert.ok(!css.includes(banned), `CSS 清洗后仍含 ${banned}：${css}`)
}
assert.ok(css.includes('color:#E8722A'))
assert.ok(css.includes('letter-spacing:2px'))
assert.ok(css.includes('min-height:auto'))
assert.ok(css.includes('position: static'))
assert.equal(core.sanitizeVisualCss('.x{padding:30px 34px;font-size:22px}'), '.x{padding:30px 34px;font-size:22px}', '普通样式原样保留')

// ── 提取：去掉代码围栏和前后说明 ──
const page = '<!DOCTYPE html><html><head><style>body{margin:0}</style></head><body><p>正文</p></body></html>'
assert.equal(core.extractVisualHtml(`这是代码：\n\`\`\`html\n${page}\n\`\`\`\n完`), page)
assert.equal(core.extractVisualHtml('没有代码'), null)

// ── 文件名 ──
assert.equal(core.transcriptVisualPngBase('2026.12.04', '20261204霖子视频号直播逐字稿'), '2026.12.04_霖子视频号直播逐字稿_结构长图')
assert.equal(core.transcriptVisualPngBase('2026.12.04', 'a/b:c*?"<>|#^[x]'), '2026.12.04_a b c x _结构长图'.replace(' _', '_'))
assert.equal(core.transcriptVisualPngBase('2026.12.04', '   '), '2026.12.04_逐字稿_结构长图')
assert.equal(core.transcriptVisualPngBase('2026.12.04', '2026.12.04_虚构直播逐字稿'), '2026.12.04_虚构直播逐字稿_结构长图', '去掉重复日期')
assert.equal(core.transcriptVisualPngBase('2026.12.04', '20261129084402-11月合伙人密训-逐字稿文本-1'), '2026.12.04_11月合伙人密训-逐字稿文本-1_结构长图', '腾讯会议时间戳也去掉')
assert.equal(core.transcriptVisualPngBase('2026.12.04', '2026'), '2026.12.04_2026_结构长图', '只有年份的名字不误删')
assert.ok(core.transcriptVisualPngBase('2026.12.04', '长'.repeat(80)).length <= '2026.12.04__结构长图'.length + 40)

// ── 量高度：从下往上找最后一行有像素的位置 ──
const width = 3
const rows = 5
const rgba = new Uint8ClampedArray(width * rows * 4)
assert.equal(core.lastOpaqueRow(rgba, width, rows), 0, '全透明 = 0')
rgba[(2 * width + 1) * 4 + 3] = 255 // 第 3 行（下标 2）中间一个点不透明
assert.equal(core.lastOpaqueRow(rgba, width, rows), 3)
rgba[(4 * width) * 4 + 3] = 10
assert.equal(core.lastOpaqueRow(rgba, width, rows), 5)

// ── 导出倍率：超长时降倍率，不突破画布上限 ──
assert.equal(core.exportScaleFor(4_700), 2)
assert.equal(core.exportScaleFor(16_000), 2)
const tall = core.exportScaleFor(20_000)
assert.ok(tall < 2 && tall >= 1 && 20_000 * tall <= core.VISUAL_MAX_CANVAS_SIDE)

// ── 渲染层源码约束：不把 HTML 插进页面、不用 innerHTML / eval ──
const renderSource = (await readFile(new URL('../src/transcript-visual-render.ts', import.meta.url), 'utf8')) + (await readFile(new URL('../src/transcript-visual.ts', import.meta.url), 'utf8'))
for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'eval(', 'new Function', 'document.body.append', 'appendChild(']) {
  assert.ok(!renderSource.includes(banned), `渲染层不应使用 ${banned}`)
}
assert.ok(renderSource.includes("data:image/svg+xml"), '必须以 SVG 图片方式渲染')
assert.ok(renderSource.includes('DOMParser'), '必须在惰性文档里清洗')

// ── 入口已注册且按需加载 ──
const mainSource = await readFile(new URL('../src/main.ts', import.meta.url), 'utf8')
assert.ok(mainSource.includes("id: 'transcript-visual'"))
assert.ok(mainSource.includes("await import('./transcript-visual')"), '渲染器只能在真正调用时加载')
assert.ok(!/^import .*from '\.\/transcript-visual'/m.test(mainSource), '不得在启动时静态导入')

console.log('test-transcript-visual: all assertions passed')

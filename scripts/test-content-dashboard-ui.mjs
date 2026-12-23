import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const source = await readFile(new URL('../src/content-dashboard.ts', import.meta.url), 'utf8')
const styles = await readFile(new URL('../styles.css', import.meta.url), 'utf8')

for (const label of ['发布日历', '数据分析']) {
  assert.match(source, new RegExp(label), `missing dashboard label: ${label}`)
}
// 2026-12-23 Alina：内容板块以 OPC 工作台为主，插件删掉发布矩阵和创作管线
for (const gone of ['发布矩阵', '创作管线', 'PlatformStatusModal', 'updatePlatformStatus']) {
  assert.doesNotMatch(source, new RegExp(gone), `should be removed: ${gone}`)
}
assert.doesNotMatch(styles, /ai-linzi-dashboard-(matrix|pipeline)/)

assert.match(source, /📷 截图导入数据/)
assert.match(source, /chooseComputerAiImageReferences/)
assert.match(source, /chat\/history\?sessionId=/)
assert.match(source, /AI霖子已根据你主动选择的截图预填数据/)
assert.match(source, /内容看板\/平台数据\.md/)
assert.match(source, /只有点击“保存数据”后才会写入本地 Vault/)
assert.match(source, /↻ 正在刷新…/)
assert.match(source, /✓ 已刷新/)
assert.match(source, /✨ 正在打开…/)
assert.match(source, /'aria-busy': String\(this\.headerAction === 'refresh'\)/)
assert.match(source, /refresh\.disabled = this\.headerAction !== null/)
assert.match(source, /newTopic\.disabled = this\.headerAction !== null/)

for (const selector of [
  '.ai-linzi-dashboard-cal-day',
  '.ai-linzi-dashboard-platform-icon.is-planned',
  '.ai-linzi-dashboard-account-grid',
  '.ai-linzi-dashboard-top-list',
  '.ai-linzi-dashboard-header-feedback.is-visible',
  '.ai-linzi-dashboard-header-actions button:active:not(:disabled)',
  '.ai-linzi-dashboard-header-actions button.is-loading',
]) {
  assert.equal(styles.includes(selector), true, `missing dashboard style: ${selector}`)
}

// 打开默认数据分析，页签顺序 数据分析 → 发布日历
assert.match(source, /private mode: DashboardMode = 'data'/)
assert.match(source, /\['data', '数据分析'\],\s*\['calendar', '发布日历'\],\s*\]/)
// 0.7.129：数据分析优先读 OPC 工作台（只读），读不到照旧本地
assert.match(source, /\/api\/plugin\/v1\/content-metrics/)
assert.match(source, /parseOpcContentResponse/)
assert.match(source, /localPlatformsWithoutOpc\(data, PLATFORM_IDS\)/)
assert.match(source, /在 OPC 查看 ↗/)
assert.match(source, /去 OPC 工作台 ↗/)
assert.match(source, /OPC 工作台的内容数据暂时读不到，先显示本地记录/)
assert.doesNotMatch(source, /content-metrics['`][^)]*method: 'POST'/)
for (const selector of ['.ai-linzi-dashboard-account-grid.is-opc', '.ai-linzi-dashboard-hint.is-opc.is-stale', '.ai-linzi-dashboard-platform-icon.is-bilibili', '.ai-linzi-dashboard-platform-icon.is-youtube', '.ai-linzi-dashboard-platform-icon.is-x']) {
  assert.equal(styles.includes(selector), true, `missing OPC data style: ${selector}`)
}

assert.match(source, /\/api\/plugin\/v1\/content-calendar\?month=/)
assert.doesNotMatch(source, /content-calendar[^\n]*method:/)

console.log('content dashboard UI contract tests passed')

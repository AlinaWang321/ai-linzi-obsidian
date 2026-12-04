import { Notice, normalizePath } from 'obsidian'
import { friendlyErrorMessage } from './friendly-error'
import type AiLinziPlugin from './main'
import { selectTranscriptSource } from './transcript-source'
import {
  TRANSCRIPT_VISUAL_OUTPUT_FOLDER,
  TRANSCRIPT_VISUAL_SKILL_NAME,
  TRANSCRIPT_VISUAL_TEXT_MAX,
  TRANSCRIPT_VISUAL_TEXT_MIN,
  extractVisualHtml,
  formatChars,
  transcriptVisualPngBase,
} from './transcript-visual-core'
import { renderVisualHtmlToPng } from './transcript-visual-render'

function fileDate(): string {
  const date = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`
}

async function ensureFolder(plugin: AiLinziPlugin, folder: string): Promise<void> {
  const parts = normalizePath(folder).split('/')
  let current = ''
  for (const part of parts) {
    current = current ? `${current}/${part}` : part
    if (!plugin.app.vault.getAbstractFileByPath(current)) {
      await plugin.app.vault.createFolder(current).catch(() => {})
    }
  }
}

function uniquePngPath(plugin: AiLinziPlugin, folder: string, base: string): string {
  let path = normalizePath(`${folder}/${base}.png`)
  for (let index = 2; plugin.app.vault.getAbstractFileByPath(path); index++) {
    path = normalizePath(`${folder}/${base}_${index}.png`)
  }
  return path
}

export async function runTranscriptVisual(plugin: AiLinziPlugin): Promise<void> {
  const source = await selectTranscriptSource(
    plugin,
    TRANSCRIPT_VISUAL_SKILL_NAME,
    TRANSCRIPT_VISUAL_TEXT_MAX,
  )
  if (!source) return
  const { file: sourceFile, text: transcript } = source
  const statusId = plugin.reportSkillStatus(
    `🗺️ ${TRANSCRIPT_VISUAL_SKILL_NAME} · 已锁定《${sourceFile.basename}》（${formatChars(transcript.length)} 字）。`,
  )
  if (transcript.length < TRANSCRIPT_VISUAL_TEXT_MIN) {
    new Notice(`这份逐字稿只有 ${transcript.length} 字；结构长图至少需要 ${TRANSCRIPT_VISUAL_TEXT_MIN} 字`, 7000)
    plugin.reportSkillStatus(
      `⚠️ ${TRANSCRIPT_VISUAL_SKILL_NAME}已停止：《${sourceFile.basename}》只有 ${transcript.length} 字，至少需要 ${TRANSCRIPT_VISUAL_TEXT_MIN} 字。`,
      statusId,
    )
    return
  }
  if (transcript.length > TRANSCRIPT_VISUAL_TEXT_MAX) {
    new Notice(`这份逐字稿有 ${formatChars(transcript.length)} 字，超过 ${formatChars(TRANSCRIPT_VISUAL_TEXT_MAX)} 字上限，请拆成两份`, 8000)
    plugin.reportSkillStatus(
      `⚠️ ${TRANSCRIPT_VISUAL_SKILL_NAME}已停止：《${sourceFile.basename}》有 ${formatChars(transcript.length)} 字，超过 ${formatChars(TRANSCRIPT_VISUAL_TEXT_MAX)} 字上限，请按上下半场拆成两份。`,
      statusId,
    )
    return
  }

  plugin.reportSkillStatus(
    `🤖 AI霖子正在读《${sourceFile.basename}》，整理结构并画成长图…约 20–40 秒，完成后会自动打开图片。`,
    statusId,
  )
  const running = new Notice('🤖 AI霖子正在整理逐字稿并画结构长图…（约 20–40 秒）', 0)
  try {
    const response = await plugin.apiText('/api/plugin/v1/skills/transcript-visual', { transcript })
    const html = extractVisualHtml(response)
    if (!html) throw new Error('结构长图内容格式不完整，请稍后重试')
    const png = await renderVisualHtmlToPng(html)
    const root = normalizePath(plugin.settings.outputFolder || 'AI霖子输出')
    const folder = normalizePath(`${root}/${TRANSCRIPT_VISUAL_OUTPUT_FOLDER}`)
    await ensureFolder(plugin, folder)
    const path = uniquePngPath(plugin, folder, transcriptVisualPngBase(fileDate(), sourceFile.basename))
    const created = await plugin.app.vault.createBinary(path, png)
    await plugin.app.workspace.getLeaf('tab').openFile(created)
    plugin.reportSkillStatus(
      // 路径放进行内代码：文件名里的下划线不会被当成斜体
      `✅ 结构长图已生成并打开：\`${path}\`\n不满意可以再运行一次，每次都会另存一张新图，不会覆盖旧图。`,
      statusId,
    )
    new Notice(`✅ 结构长图已生成：${path}`, 8000)
  } catch (error) {
    const message = friendlyErrorMessage(error instanceof Error ? error.message : String(error))
    plugin.reportSkillStatus(`❌ ${TRANSCRIPT_VISUAL_SKILL_NAME}失败：${message}`, statusId)
    new Notice(`❌ ${TRANSCRIPT_VISUAL_SKILL_NAME}：${message}`, 9000)
  } finally {
    running.hide()
  }
}

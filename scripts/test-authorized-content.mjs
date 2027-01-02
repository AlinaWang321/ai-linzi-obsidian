import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const main = await readFile(new URL('../src/main.ts', import.meta.url), 'utf8')
const selector = await readFile(new URL('../src/content-selector.ts', import.meta.url), 'utf8')

assert.match(main, /private authorizedContentPaths: string\[\] = \[\]/)
assert.match(main, /private authorizedContentFolderPaths: string\[\] = \[\]/)
assert.match(main, /private uploadedSpreadsheetAttachments:/)
assert.match(main, /private chatImageAttachments: LocalImageReference\[\] = \[\]/)
assert.match(main, /requireProAccess\('多笔记与文件夹授权'\)/)
assert.match(main, /requireProAccess\('主对话图片附件'\)/)
assert.match(
  main,
  /authorizedContent = localSkillHasPrimaryInput \|\| skillUpdaterTurn\s*\?\s*undefined\s*:\s*await this\.authorizedContentContext\(noteContext\?\.path, sceneTurn \|\| starterWithAttachments, referenced\)/,
  '已有主要输入的 Skill 和 Skill 更新专用轮都不能顺带发送附件栏里的其他资料',
)
assert.match(main, /vaultAccess: true,/, '主对话的当前模型必须默认获得插件级 Vault 工具能力')
assert.doesNotMatch(
  main,
  /vaultAccess:[\s\S]{0,180}(?:authorizedContentPaths|uploadedSpreadsheetAttachments)/,
  '用户点名或附加文件只缩小优先范围，不能关闭整个 Vault 的按需搜索能力',
)
const modelRouting = main.match(/const modelDecidesVaultUse =[\s\S]*?const useVaultAgent/)?.[0] ?? ''
assert.doesNotMatch(modelRouting, /authorizedContentPaths/, '精确授权资料仍应能让 Luna 输出只新建的成品方案')
assert.match(main, /imageAttachments: imageAttachments\.map/)
assert.match(main, /从 Obsidian 知识库选择/)
assert.match(main, /从电脑临时选择/)
assert.match(main, /\.png,\.jpg,\.jpeg,\.webp,\.xlsx/)
assert.match(main, /localPathContext: this\.localPathContext\(\)/)
assert.match(main, /下一条消息带上/)
assert.match(main, /this\.clearChatImageAttachments\(\)/)
assert.match(main, /private loadConvo[\s\S]*?this\.clearAuthorizedContent\(\)/)
assert.match(main, /enterInterviewMode\(\)[\s\S]*?this\.clearAuthorizedContent\(\)/)
assert.match(main, /exitInterviewMode\(\)[\s\S]*?this\.clearAuthorizedContent\(\)/)
const savedConvo = main.match(/interface SavedConvo \{[\s\S]*?\n\}/)?.[0] ?? ''
assert.doesNotMatch(savedConvo, /authorizedContent/, '授权路径和正文不能写进插件历史')
assert.doesNotMatch(savedConvo, /Spreadsheet|xlsx/i, '电脑 Excel 的正文和文件身份不能写进插件历史')

assert.match(selector, /文件夹浏览、搜索与勾选全部发生在用户自己的 Vault/)
assert.match(selector, /getFiles\(\)/)
assert.match(selector, /isLocalSearchExtension/)
assert.match(selector, /getAllLoadedFiles\(\)/)
assert.match(selector, /搜索全部文件的标题或路径/)
assert.match(selector, /添加当前文件夹/)
assert.match(selector, /isInsideFolder/)
assert.match(selector, /expandedFolders = new Set<string>\(\[''\]\)/)
assert.match(selector, /renderFolderChildren/)
assert.match(selector, /aria-expanded/)
assert.match(selector, /maxFiles/)
assert.match(selector, /maxTotalChars/)
assert.match(selector, /maxPerFileChars/)
assert.match(selector, /作为长文任务处理/)
assert.match(selector, /mode: 'long-document'/)
assert.match(selector, /folderPaths: string\[\]/)
assert.match(selector, /selectedFolderRoots/)

console.log('authorized content tests: ok')

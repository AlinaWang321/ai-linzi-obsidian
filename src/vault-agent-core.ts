/**
 * Vault agent public protocol + pure validation helpers.
 *
 * The model may only request these read tools. All filesystem access and every
 * mutation are validated and executed by the local Obsidian plugin.
 */

import {
  ARTIFACT_FORMATS,
  ARTIFACT_MAX_CONTENT_CHARS,
  ARTIFACT_MAX_TITLE_CHARS,
  normalizeArtifactHtmlDesign,
  normalizeArtifactStyle,
  normalizeArtifactTemplate,
  normalizePresentationSpec,
  type ArtifactFormat,
  type CreateArtifactOperation,
} from './artifact-renderer-core'

/**
 * 2026-08-18 Alina 拍板开放（打卡营实测：批量/长文档整理在 6 轮 + 10 万字符下
 * 反复撞「总量超出安全上限」）：轮次 6→12，本机结果预算 10 万→36 万字符。
 * Luna 上下文 105 万 token（输入 92.2 万），预算远未触顶；成本由用户积分承担，
 * Alina 明确接受。预算用尽不再报错断头，改为提示模型立即收尾（见下方函数）。
 */
export const VAULT_AGENT_MAX_ROUNDS = 12
/** 明确的批量文件任务最多自动续跑 3 批；普通问答仍保持 12 轮。 */
export const VAULT_AGENT_BATCH_MAX_ROUNDS = 36
export const VAULT_AGENT_MAX_CALLS_PER_ROUND = 4
export const VAULT_AGENT_MAX_TOTAL_RESULT_CHARS = 360_000
export const VAULT_AGENT_BATCH_MAX_TOTAL_RESULT_CHARS = 1_000_000
/** 经营周报官方 Skill 的显式全库批读上限；普通对话仍保持 36 万字符。 */
export const WEEKLY_BUSINESS_DASHBOARD_MAX_RESULT_CHARS = 1_000_000
export const VAULT_AGENT_MAX_PLAN_OPERATIONS = 60
export const VAULT_NOTE_WRITE_MAX_CHARS = 30_000
export const VAULT_NOTE_UPDATE_MAX_OPERATIONS = 30
export const VAULT_NOTE_WRITE_MAX_FILES = 12

/**
 * 只在用户明确要求处理一批资料时扩容，避免普通闲聊误跑 36 轮。
 *
 * 0.7.121：去掉单独的「文件夹里/内/下」。它只说明文件「在哪」，不说明「有几份」——
 * 「把 raw 文件夹下面的逐字稿『某某』按模板生成客户档案」点名的是一份文件，旧规则却
 * 因为出现「文件夹下」把它判成批量：搜索顺带命中的十几个无关文件全部进了必读清单，
 * 模型每交一次方案就被「清单没读完」打回，原地空转到 36 轮（2026-09-18 真实用户案；
 * 0.7.66 的真机验收原句「根据 raw 文件夹里面小A的资料…生成客户档案」同样中招）。
 * 整夹处理仍由「批量/全部/所有/每份/逐份/整个文件夹」等显式数量词触发。
 *
 * 长消息只看开头和结尾的指令部分：用户常把整段逐字稿或文章粘进来，正文里几乎必然
 * 同时出现「所有…内容…总结」这类词，整条消息就被判成批量，其他纠正循环也跟着从
 * 12 轮放大到 36 轮（2026-09 多个真实会话）。指令写在中间的极少数情况只是不进批量
 * 模式，仍按普通 12 轮正常处理。
 */
export const VAULT_BATCH_INSTRUCTION_WINDOW_CHARS = 300

export function isVaultBatchTask(text: string): boolean {
  const full = text.normalize('NFKC')
  const normalized = full.length > VAULT_BATCH_INSTRUCTION_WINDOW_CHARS * 2
    ? `${full.slice(0, VAULT_BATCH_INSTRUCTION_WINDOW_CHARS)}\n${full.slice(-VAULT_BATCH_INSTRUCTION_WINDOW_CHARS)}`
    : full
  const scope = /(?:批量|全部|所有|每(?:一|份|篇|个)|逐(?:份|篇|个)|整批|一批|多份|多个|整个(?:文件夹|目录|Vault|仓库|知识库))/iu
  const material = /(?:逐字稿|文件|文档|笔记|材料|资料|文章|档案|记录|内容|Vault|仓库|知识库)/iu
  const action = /(?:处理|总结|整理|提炼|归纳|分析|改写|生成|更新|读取|搜索|查找|扫描|复盘)/u
  const pluralFolder = /(?:文件夹|目录)(?:中|里|内|下|里面|下面)?(?:的)?(?:文件|文档|资料|材料)(?:[，,。；;\s]|$)/u.test(normalized)
  const namedPlural = (normalized.match(/[^\s、，,;；]+\.(?:md|txt|pdf|docx)(?=[\s、，,。;；]|$)/giu)?.length ?? 0) >= 2
  return (scope.test(normalized) || pluralFolder || namedPlural) && material.test(normalized) && action.test(normalized)
}

export type VaultAgentToolName =
  | 'vault_search'
  | 'list_folder'
  | 'vault_inventory'
  | 'read_recent_documents'
  | 'read_note'
  | 'read_skill_file'
  | 'propose_skill_action'
export type VaultAgentIntent = 'auto' | 'answer' | 'organize'

export interface VaultAgentToolCall {
  id: string
  name: VaultAgentToolName
  arguments: Record<string, unknown>
}

export interface VaultAgentToolResult {
  callId: string
  name: VaultAgentToolName
  ok: boolean
  output: string
}

/**
 * Responses API 要求上一轮的每一个 function_call 都必须有对应输出。
 * 本机每轮仍只执行前 4 个；超出部分不能直接丢弃，而要回传明确的
 * 「本轮未执行」结果，让模型下一轮分批继续。
 */
export function limitVaultAgentToolCalls(calls: VaultAgentToolCall[]): {
  executable: VaultAgentToolCall[]
  deferredResults: VaultAgentToolResult[]
} {
  const executable = calls.slice(0, VAULT_AGENT_MAX_CALLS_PER_ROUND)
  const deferredResults = calls.slice(VAULT_AGENT_MAX_CALLS_PER_ROUND).map((call) => ({
    callId: call.id,
    name: call.name,
    ok: false,
    output:
      `本机每轮最多执行 ${VAULT_AGENT_MAX_CALLS_PER_ROUND} 个只读调用；这个调用本轮未执行。` +
      '请先使用本轮已返回的结果，仍需要时再在下一轮重新调用。',
  }))
  return { executable, deferredResults }
}

export type VaultOrganizeOperation =
  | { type: 'create_folder'; path: string; reason?: string }
  | { type: 'move'; from: string; to: string; reason?: string }
  | { type: 'trash_note'; path: string; reason?: string }
  | { type: 'create_note'; path: string; content: string; reason?: string }
  | { type: 'append_note'; path: string; content: string; reason?: string }
  | { type: 'replace_note'; path: string; content: string; reason?: string }
  | CreateArtifactOperation
  | {
      type: 'update_note'
      path: string
      replacements?: { old: string; new: string; all?: boolean; reason?: string }[]
      frontmatter?: { old: string; new: string; reason?: string }
      reason?: string
    }

export interface VaultOrganizePlan {
  title: string
  summary: string
  operations: VaultOrganizeOperation[]
  notes: string[]
  /** 路径是插件自己从库里拿的真实位置，不是 AI 写的：不再把 raw、wiki、output 当成绑定目录的简称换算。 */
  exact?: true
}

export interface VaultPlanPathBindings {
  outputRoot: string
  rawRoot?: string
  wikiRoot?: string
}

function normalizedBindingRoot(value: string | undefined, fallback: string): string {
  return value?.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') || fallback
}

/**
 * 把 Skill 协议中的可移植路径解析为用户驾驶舱里的真实目录。
 *
 * `$RAW/$WIKI/$OUTPUT` 是推荐写法；早期 Skill Studio 已生成过 `raw/wiki/output`
 * 字面量，为保护这些既有 Skill 与用户设置，也把它们作为兼容别名。别名只在路径
 * 第一段完整匹配时生效，不会改写普通文件名中的同名文字。
 */
export function resolveVaultBoundPath(
  path: string,
  bindings: VaultPlanPathBindings,
): string {
  const normalized = path.trim().replace(/\\/g, '/').replace(/\/{2,}/g, '/')
  const roots = [
    { aliases: ['$OUTPUT', 'output'], root: normalizedBindingRoot(bindings.outputRoot, 'AI霖子输出') },
    { aliases: ['$RAW', 'raw'], root: normalizedBindingRoot(bindings.rawRoot, '01_Raw') },
    { aliases: ['$WIKI', 'wiki'], root: normalizedBindingRoot(bindings.wikiRoot, '02_Wiki') },
  ]
  // 已经是绑定好的真实位置就不再换算：输出文件夹本身叫“Output/新稿”时，换算两次会变成“Output/新稿/新稿”。
  if (roots.some(({ root }) => normalized === root || normalized.startsWith(`${root}/`))) return normalized
  for (const { aliases, root } of roots) {
    for (const alias of aliases) {
      if (normalized.toLocaleLowerCase() === alias.toLocaleLowerCase()) return root
      if (normalized.toLocaleLowerCase().startsWith(`${alias.toLocaleLowerCase()}/`)) {
        return `${root}/${normalized.slice(alias.length + 1)}`
      }
    }
  }
  return normalized
}

export function resolveVaultPlanPaths(
  plan: VaultOrganizePlan,
  bindings: VaultPlanPathBindings,
): VaultOrganizePlan {
  return {
    ...plan,
    operations: plan.operations.map((operation) => {
      if (operation.type === 'move') {
        return {
          ...operation,
          from: resolveVaultBoundPath(operation.from, bindings),
          to: resolveVaultBoundPath(operation.to, bindings),
        }
      }
      return {
        ...operation,
        path: resolveVaultBoundPath(operation.path, bindings),
      }
    }),
  }
}

/** 兼容旧调用方与第三方测试；新代码应传完整驾驶舱绑定。 */
export function resolveVaultPlanOutputPaths(
  plan: VaultOrganizePlan,
  outputRoot: string,
): VaultOrganizePlan {
  return resolveVaultPlanPaths(plan, { outputRoot })
}

/** 方案生成时锁定的本地文件版本；只保存在插件本机会话。 */
export interface VaultWriteSnapshot {
  path: string
  mtime: number
  size: number
}

export interface VaultToolCallExtraction {
  cleanText: string
  calls: VaultAgentToolCall[]
  invalid: boolean
}

export interface VaultPlanExtraction {
  cleanText: string
  plan?: VaultOrganizePlan
  invalid: boolean
}

export type VaultAnswerRetryReason =
  | 'deferred_answer'
  | 'missing_count'
  | 'missing_tool_use'
  | 'invalid_plan'
  | 'empty_response'
  | 'unexpected_plan'
  | 'stalled_write_flow'
  /** 0.7.121：批量清单还有未读文件。与 deferred_answer 分开，服务端才能给出不自相矛盾的纠正。 */
  | 'batch_unread_remaining'
  /** 回答里说用了手边某份文件，本轮却没有任何读取回执。 */
  | 'scene_unread'
  /** 写东西、问自己的事，却一次都没去库里找：让 AI 再判断一次要不要找。 */
  | 'search_first'
  /** 只看了搜索片段就动笔。 */
  | 'snippets_only'

/**
 * 跨用户轮次的 Vault 任务状态（2026-08-17 阶段 A）。
 *
 * 只保存任务元数据与路径快照；原始正文、搜索片段和工具输出只存进程内存，
 * 跨轮恢复时按受控路径重新读取本地文件（见交接手册 §8.1）。用户说「对」
 * 「继续」时，插件凭这份状态接续上一轮任务，而不是重新从 round 0 理解需求。
 */
export interface PendingVaultTask {
  id: string
  /** 用户原话摘要，跨轮提醒模型任务目标。 */
  goal: string
  intent: 'answer' | 'organize'
  stage: 'searching' | 'searched' | 'source_read' | 'target_read' | 'previewed'
  /** 搜索命中的候选路径（仅本机使用，不进云端历史）。 */
  candidatePaths: string[]
  /** 已读取来源的版本快照；恢复时 mtime/size 变化必须重读。 */
  sourcePaths: VaultWriteSnapshot[]
  targetPath?: string
  /** 用户确认执行后本机失败的原因；下一轮开场作为合成工具结果一次性交回模型。 */
  lastExecuteError?: { planTitle: string; message: string; at: number }
  /**
   * 明确批量任务的本机检查点。只保存路径、文件指纹和失败摘要，不保存原文、
   * 搜索片段或模型工具结果；关闭窗口/重启 Obsidian 后仍能知道处理到了哪里。
   */
  batch?: VaultBatchCheckpoint
  createdAt: number
  updatedAt: number
}

export const VAULT_TASK_MAX_AGE_MS = 30 * 60 * 1000
/** 批量任务允许跨窗口/重启续跑；超过 7 天按新任务重新核对，避免陈旧清单误用。 */
export const VAULT_BATCH_TASK_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
/**
 * 跨轮任务只保存路径与 mtime/size，不保存正文。普通跨轮任务继续保持
 * 120 份边界；批量任务可用断点分多轮消化，因此单独放宽到 500 份。
 */
export const VAULT_TASK_MAX_CANDIDATES = 120
export const VAULT_BATCH_TASK_MAX_CANDIDATES = 500

export type VaultBatchPauseReason = 'user' | 'round-limit' | 'tool-budget' | 'restart' | 'error'

export interface VaultBatchReadProgress extends VaultWriteSnapshot {
  /** 下一段应从这里继续；0 代表尚未完整读完第一段。 */
  nextOffset: number
  totalChars?: number
}

export interface VaultBatchFailure {
  path: string
  message: string
  attempts: number
}

export interface VaultBatchFolderProgress {
  path: string
  depth: number
  nextOffset: number
  maxEntries: number
}

export interface VaultBatchCheckpoint {
  version: 1
  status: 'running' | 'paused' | 'ready' | 'previewed'
  pauseReason?: VaultBatchPauseReason
  /** 已完整读到文件末尾的来源。 */
  completedPaths: VaultWriteSnapshot[]
  /** 上面这些里，文件太长、只读到前面一部分的。 */
  truncatedPaths?: string[]
  /** 已读了一部分、续跑时需要从 nextOffset 接上的长文件。 */
  readProgress: VaultBatchReadProgress[]
  /** 读取失败的真实路径与最小错误摘要；再次成功读取后自动移除。 */
  failures: VaultBatchFailure[]
  /** list_folder 尚未翻完的目录页；续跑不能把第一页当成全部。 */
  folderProgress: VaultBatchFolderProgress[]
  checkpointSeq: number
  resumeCount: number
  updatedAt: number
}

export interface VaultBatchProgressSummary {
  total: number
  completed: number
  /** completed 里太长没读完的份数。 */
  truncated: number
  inProgress: number
  failed: number
  pendingFolders: number
  remainingPaths: string[]
}

export function createVaultBatchCheckpoint(now: number): VaultBatchCheckpoint {
  return {
    version: 1,
    status: 'running',
    completedPaths: [],
    readProgress: [],
    failures: [],
    folderProgress: [],
    checkpointSeq: 0,
    resumeCount: 0,
    updatedAt: now,
  }
}

function storedVaultSnapshot(value: unknown): VaultWriteSnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  const path = normalizeVaultRelativePath(raw.path)
  const mtime = typeof raw.mtime === 'number' && Number.isFinite(raw.mtime) ? raw.mtime : -1
  const size = typeof raw.size === 'number' && Number.isFinite(raw.size) ? raw.size : -1
  if (!path || mtime < 0 || size < 0) return null
  return { path, mtime, size }
}

function storedVaultSnapshots(value: unknown, maxCandidates = VAULT_TASK_MAX_CANDIDATES): VaultWriteSnapshot[] {
  if (!Array.isArray(value)) return []
  const byPath = new Map<string, VaultWriteSnapshot>()
  for (const item of value.slice(-maxCandidates)) {
    const snapshot = storedVaultSnapshot(item)
    if (snapshot) byPath.set(snapshot.path, snapshot)
  }
  return [...byPath.values()].slice(-maxCandidates)
}

/** 从 data.json 恢复任务时的唯一校验入口；任何正文型字段都会被丢弃。 */
export function storedPendingVaultTask(value: unknown): PendingVaultTask | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  const id = typeof raw.id === 'string' ? raw.id.trim().slice(0, 160) : ''
  const goal = typeof raw.goal === 'string' ? raw.goal.trim().slice(0, 300) : ''
  const intent = raw.intent === 'organize' ? 'organize' : raw.intent === 'answer' ? 'answer' : null
  const stage =
    raw.stage === 'searching' || raw.stage === 'searched' || raw.stage === 'source_read' ||
    raw.stage === 'target_read' || raw.stage === 'previewed'
      ? raw.stage
      : null
  const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : 0
  const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0
  if (!id || !goal || !intent || !stage || createdAt <= 0 || updatedAt <= 0) return null
  const hasBatch = Boolean(raw.batch && typeof raw.batch === 'object' && !Array.isArray(raw.batch))
  const maxCandidates = hasBatch ? VAULT_BATCH_TASK_MAX_CANDIDATES : VAULT_TASK_MAX_CANDIDATES
  const candidatePaths = Array.isArray(raw.candidatePaths)
    ? [...new Set(raw.candidatePaths
        .map((item) => normalizeVaultRelativePath(item))
        .filter((item): item is string => Boolean(item)))]
        .slice(0, maxCandidates)
    : []
  const sourcePaths = storedVaultSnapshots(raw.sourcePaths, maxCandidates)
  const targetPath = normalizeVaultRelativePath(raw.targetPath) ?? undefined
  let lastExecuteError: PendingVaultTask['lastExecuteError']
  if (raw.lastExecuteError && typeof raw.lastExecuteError === 'object' && !Array.isArray(raw.lastExecuteError)) {
    const failure = raw.lastExecuteError as Record<string, unknown>
    const planTitle = typeof failure.planTitle === 'string' ? failure.planTitle.trim().slice(0, 160) : ''
    const message = typeof failure.message === 'string' ? failure.message.trim().slice(0, 500) : ''
    const at = typeof failure.at === 'number' && Number.isFinite(failure.at) ? failure.at : 0
    if (planTitle && message && at > 0) lastExecuteError = { planTitle, message, at }
  }
  let batch: VaultBatchCheckpoint | undefined
  if (raw.batch && typeof raw.batch === 'object' && !Array.isArray(raw.batch)) {
    const stored = raw.batch as Record<string, unknown>
    const status =
      stored.status === 'running' || stored.status === 'paused' ||
      stored.status === 'ready' || stored.status === 'previewed'
        ? stored.status
        : 'paused'
    const pauseReason =
      stored.pauseReason === 'user' || stored.pauseReason === 'round-limit' ||
      stored.pauseReason === 'tool-budget' || stored.pauseReason === 'restart' ||
      stored.pauseReason === 'error'
        ? stored.pauseReason
        : undefined
    const completedPaths = storedVaultSnapshots(stored.completedPaths, maxCandidates)
    const readProgress = Array.isArray(stored.readProgress)
      ? stored.readProgress
          .map((item): VaultBatchReadProgress | null => {
            const snapshot = storedVaultSnapshot(item)
            if (!snapshot || !item || typeof item !== 'object' || Array.isArray(item)) return null
            const progress = item as Record<string, unknown>
            const nextOffset = typeof progress.nextOffset === 'number' && Number.isFinite(progress.nextOffset)
              ? Math.max(0, Math.trunc(progress.nextOffset))
              : -1
            const totalChars = typeof progress.totalChars === 'number' && Number.isFinite(progress.totalChars)
              ? Math.max(0, Math.trunc(progress.totalChars))
              : undefined
            return nextOffset < 0 ? null : { ...snapshot, nextOffset, totalChars }
          })
          .filter((item): item is VaultBatchReadProgress => Boolean(item))
          .slice(-maxCandidates)
      : []
    const truncatedPaths = Array.isArray(stored.truncatedPaths)
      ? stored.truncatedPaths.map(normalizeVaultRelativePath).filter((path): path is string => Boolean(path)).slice(-maxCandidates)
      : []
    const failures = Array.isArray(stored.failures)
      ? stored.failures
          .map((item): VaultBatchFailure | null => {
            if (!item || typeof item !== 'object' || Array.isArray(item)) return null
            const failure = item as Record<string, unknown>
            const path = normalizeVaultRelativePath(failure.path)
            const message = typeof failure.message === 'string' ? failure.message.trim().slice(0, 300) : ''
            const attempts = typeof failure.attempts === 'number' && Number.isFinite(failure.attempts)
              ? Math.max(1, Math.min(9, Math.trunc(failure.attempts)))
              : 1
            return path && message ? { path, message, attempts } : null
          })
          .filter((item): item is VaultBatchFailure => Boolean(item))
          .slice(-maxCandidates)
      : []
    const folderProgress = Array.isArray(stored.folderProgress)
      ? stored.folderProgress
          .map((item): VaultBatchFolderProgress | null => {
            if (!item || typeof item !== 'object' || Array.isArray(item)) return null
            const folder = item as Record<string, unknown>
            const path = folder.path === '' ? '' : normalizeVaultRelativePath(folder.path)
            const depth = typeof folder.depth === 'number' && Number.isFinite(folder.depth)
              ? Math.max(1, Math.min(12, Math.trunc(folder.depth)))
              : 1
            const nextOffset = typeof folder.nextOffset === 'number' && Number.isFinite(folder.nextOffset)
              ? Math.max(0, Math.trunc(folder.nextOffset))
              : -1
            const maxEntries = typeof folder.maxEntries === 'number' && Number.isFinite(folder.maxEntries)
              ? Math.max(1, Math.min(160, Math.trunc(folder.maxEntries)))
              : 80
            return path !== null && nextOffset >= 0
              ? { path, depth, nextOffset, maxEntries }
              : null
          })
          .filter((item): item is VaultBatchFolderProgress => Boolean(item))
          .slice(-24)
      : []
    batch = {
      version: 1,
      // 进程退出时不可能还有真实执行中的请求；恢复后统一显示“已暂停”。
      status: status === 'running' ? 'paused' : status,
      ...(status === 'running' ? { pauseReason: 'restart' as const } : pauseReason ? { pauseReason } : {}),
      completedPaths,
      ...(truncatedPaths.length > 0 ? { truncatedPaths } : {}),
      readProgress,
      failures,
      folderProgress,
      checkpointSeq: typeof stored.checkpointSeq === 'number' && Number.isFinite(stored.checkpointSeq)
        ? Math.max(0, Math.trunc(stored.checkpointSeq))
        : 0,
      resumeCount: typeof stored.resumeCount === 'number' && Number.isFinite(stored.resumeCount)
        ? Math.max(0, Math.trunc(stored.resumeCount))
        : 0,
      updatedAt: typeof stored.updatedAt === 'number' && Number.isFinite(stored.updatedAt)
        ? stored.updatedAt
        : updatedAt,
    }
  }
  return {
    id,
    goal,
    intent,
    stage,
    candidatePaths,
    sourcePaths,
    ...(targetPath ? { targetPath } : {}),
    ...(lastExecuteError ? { lastExecuteError } : {}),
    ...(batch ? { batch } : {}),
    createdAt,
    updatedAt,
  }
}

export function vaultBatchProgress(task: PendingVaultTask): VaultBatchProgressSummary | null {
  if (!task.batch) return null
  const completed = new Set(task.batch.completedPaths.map((item) => item.path))
  const inProgress = new Set(task.batch.readProgress.map((item) => item.path))
  const failed = new Set(task.batch.failures.map((item) => item.path))
  const remainingPaths = task.candidatePaths.filter(
    (path) => !completed.has(path) && !inProgress.has(path) && !failed.has(path),
  )
  return {
    total: task.candidatePaths.length,
    completed: completed.size,
    truncated: (task.batch.truncatedPaths ?? []).filter((path) => completed.has(path)).length,
    inProgress: inProgress.size,
    failed: failed.size,
    pendingFolders: task.batch.folderProgress.length,
    remainingPaths,
  }
}

/**
 * 批量任务「清单没读完」的收尾闸门（0.7.121 重写）。
 *
 * 旧实现只要清单里还有未读文件，就无条件把模型的收尾打回、且没有次数上限。可清单
 * 来自 vault_search / list_folder 的全部命中，其中常有与任务无关的文件——模型不会去读，
 * 闸门也就永远不放行：同样的输入被整轮重跑到 36 轮，用户一份结果都拿不到。
 *
 * 新规则：最多打回 VAULT_BATCH_GATE_MAX_PUSHBACKS 次，且同一份未读清单只打回一次；
 * 之后采信模型「其余文件与本任务无关」的判断，放行并在结果里如实列出未读文件——
 * 未读文件既不冒充已处理，也不再拖死整个任务。
 */
export const VAULT_BATCH_GATE_MAX_PUSHBACKS = 2

export interface VaultBatchGateState {
  /** 本次运行内已经打回的次数（原生引擎与常规通道共用同一份计数）。 */
  pushbacks: number
  /** 上一次打回时的未读清单指纹；指纹没变 = 模型被提醒后一份都没再读，仍坚持收尾。 */
  lastSignature: string | null
}

export type VaultBatchGateDecision = 'accept' | 'accept_with_unread' | 'pushback' | 'pause'

export interface VaultBatchUnread {
  /** 清单里还没开始读的文件。 */
  remainingPaths: string[]
  /** 读到一半、需要沿 nextOffset 继续的长文件。 */
  partialReads: { path: string; nextOffset: number }[]
  /** list_folder 还没翻完的目录页。 */
  pendingFolders: string[]
  count: number
}

export function vaultBatchUnread(task: PendingVaultTask | null): VaultBatchUnread {
  const progress = task ? vaultBatchProgress(task) : null
  if (!task?.batch || !progress) {
    return { remainingPaths: [], partialReads: [], pendingFolders: [], count: 0 }
  }
  const partialReads = task.batch.readProgress.map((item) => ({
    path: item.path,
    nextOffset: item.nextOffset,
  }))
  const pendingFolders = task.batch.folderProgress.map((item) => item.path || 'Vault 根目录')
  return {
    remainingPaths: progress.remainingPaths,
    partialReads,
    pendingFolders,
    count: progress.remainingPaths.length + partialReads.length + pendingFolders.length,
  }
}

/** 未读清单的确定性指纹；空字符串 = 清单已经读完。只含路径与游标，不含任何正文。 */
export function vaultBatchUnreadSignature(task: PendingVaultTask | null): string {
  const unread = vaultBatchUnread(task)
  if (unread.count === 0) return ''
  return JSON.stringify([
    [...unread.remainingPaths].sort(),
    unread.partialReads
      .map((item) => `${item.path}@${item.nextOffset}`)
      .sort(),
    [...unread.pendingFolders].sort(),
  ])
}

export function decideVaultBatchGate(input: {
  unreadSignature: string
  state: VaultBatchGateState
  roundsExhausted: boolean
  toolBudgetExhausted: boolean
}): VaultBatchGateDecision {
  if (!input.unreadSignature) return 'accept'
  // 读取预算用满后，模型已被明确要求「基于已读材料立即收尾」；此时再打回或只存断点
  // 都拿不到结果（续跑会原样回灌同一批已满的结果），只能如实交付已读部分。
  if (input.toolBudgetExhausted) return 'accept_with_unread'
  if (input.state.pushbacks >= VAULT_BATCH_GATE_MAX_PUSHBACKS) return 'accept_with_unread'
  if (input.state.pushbacks > 0 && input.state.lastSignature === input.unreadSignature) {
    return 'accept_with_unread'
  }
  // 还没提醒过就撞到轮次上限：多半是真的大批量，保存断点等用户说「继续」。
  if (input.roundsExhausted) return 'pause'
  return 'pushback'
}

function vaultBatchFilenames(paths: string[], max: number): string {
  const names = paths.slice(0, max).map((path) => path.split('/').at(-1) ?? path)
  return `${names.join('、')}${paths.length > max ? ' 等' : ''}`
}

/** 活动流里给用户看的一句话：为什么又多跑了一轮。 */
export function vaultBatchPushbackActivity(task: PendingVaultTask | null): string {
  return `批量清单还有 ${vaultBatchUnread(task).count} 项未读，已请 AI 核对：要用的继续读，无关的直接交付`
}

/** 原生引擎里回给模型的工具结果：说清还差什么、以及两条合法出路。 */
export function vaultBatchPushbackToolOutput(task: PendingVaultTask | null): string {
  const unread = vaultBatchUnread(task)
  const parts: string[] = ['这份方案暂时没有展示给用户：批量清单里还有没读完的内容。']
  if (unread.remainingPaths.length > 0) {
    parts.push(`尚未读取（${unread.remainingPaths.length} 份）：${unread.remainingPaths.slice(0, 24).join('、')}。`)
  }
  if (unread.partialReads.length > 0) {
    parts.push(
      `读到一半：${unread.partialReads
        .slice(0, 12)
        .map((item) => `${item.path}（从 offset=${item.nextOffset} 继续）`)
        .join('、')}。`,
    )
  }
  if (unread.pendingFolders.length > 0) {
    parts.push(`目录还没翻完：${unread.pendingFolders.slice(0, 12).join('、')}。`)
  }
  parts.push(
    '请核对后二选一：① 其中属于用户这次要求处理范围的，立即按上面的精确路径继续 read_note / list_folder，读完再提交方案；' +
      '② 确认与这次任务无关的（例如搜索顺带命中的其他资料、模板、旧稿），不要读取，直接重新提交最终方案，并在 notes 里用一句话说明哪些文件没有纳入。' +
      '不要回复「稍后」「接下来」。',
  )
  return parts.join('')
}

/** 放行但清单未读完时，附在结果末尾的如实披露；未读文件绝不冒充已处理。 */
export function vaultBatchUnreadDisclosure(task: PendingVaultTask | null): string {
  const progress = task ? vaultBatchProgress(task) : null
  const unread = vaultBatchUnread(task)
  if (!progress || unread.count === 0) return ''
  const unreadFiles = [
    ...unread.remainingPaths,
    ...unread.partialReads.map((item) => item.path),
  ]
  const detail = unreadFiles.length > 0
    ? `清单里另有 ${unreadFiles.length} 份没有读完、也没有纳入：${vaultBatchFilenames(unreadFiles, 5)}。`
    : `另有 ${unread.pendingFolders.length} 个目录没有翻完。`
  const whole = progress.completed - progress.truncated
  const basis = progress.truncated === 0
    ? `已经读完的 ${whole} 份文件`
    : `${whole > 0 ? `已经读完的 ${whole} 份文件，和 ` : ''}${progress.truncated} 份太长、只读了前面一部分的文件`
  return `> ℹ️ **这次结果只基于${basis.startsWith('已') ? '' : ' '}${basis}。** ${detail}需要把它们也算进来时，告诉我要补读哪几份。`
}

export function resumeVaultBatchTask(task: PendingVaultTask, now: number): PendingVaultTask {
  if (!task.batch) return task
  return {
    ...task,
    updatedAt: now,
    batch: {
      ...task.batch,
      status: 'running',
      pauseReason: undefined,
      checkpointSeq: task.batch.checkpointSeq + 1,
      resumeCount: task.batch.resumeCount + 1,
      updatedAt: now,
    },
  }
}

export function pauseVaultBatchTask(
  task: PendingVaultTask,
  reason: VaultBatchPauseReason,
  now: number,
): PendingVaultTask {
  if (!task.batch) return task
  return {
    ...task,
    updatedAt: now,
    batch: {
      ...task.batch,
      status: 'paused',
      pauseReason: reason,
      checkpointSeq: task.batch.checkpointSeq + 1,
      updatedAt: now,
    },
  }
}

/**
 * Obsidian 重启后模型上下文不再拥有上次读到的正文。保留候选清单、
 * 失败项和目录分页，但把之前的“已读/读取中”统一退回 offset=0，
 * 下一轮会按准确路径重读，不会用空上下文伪造综合结果。
 */
export function resetVaultBatchForColdResume(
  task: PendingVaultTask,
  now: number,
): PendingVaultTask {
  if (!task.batch) return task
  const byPath = new Map<string, VaultBatchReadProgress>()
  for (const snapshot of task.batch.completedPaths) {
    byPath.set(snapshot.path, { ...snapshot, nextOffset: 0 })
  }
  for (const progress of task.batch.readProgress) {
    byPath.set(progress.path, { ...progress, nextOffset: 0 })
  }
  return {
    ...task,
    updatedAt: now,
    batch: {
      ...task.batch,
      status: 'running',
      pauseReason: undefined,
      completedPaths: [],
      readProgress: [...byPath.values()].slice(-VAULT_BATCH_TASK_MAX_CANDIDATES),
      checkpointSeq: task.batch.checkpointSeq + 1,
      updatedAt: now,
    },
  }
}

export function markVaultBatchRead(
  task: PendingVaultTask,
  input: { snapshot: VaultWriteSnapshot; nextOffset: number | null; totalChars?: number; truncated?: boolean },
  now: number,
): PendingVaultTask {
  if (!task.batch) return task
  const path = input.snapshot.path
  const failures = task.batch.failures.filter((item) => item.path !== path)
  const completedPaths = task.batch.completedPaths.filter((item) => item.path !== path)
  const readProgress = task.batch.readProgress.filter((item) => item.path !== path)
  const truncatedPaths = (task.batch.truncatedPaths ?? []).filter((item) => item !== path)
  if (input.truncated && input.nextOffset === null) truncatedPaths.push(path)
  if (input.nextOffset === null) completedPaths.push(input.snapshot)
  else readProgress.push({ ...input.snapshot, nextOffset: input.nextOffset, totalChars: input.totalChars })
  const nextBatch: VaultBatchCheckpoint = {
    ...task.batch,
    status: 'running',
    pauseReason: undefined,
    completedPaths: completedPaths.slice(-VAULT_BATCH_TASK_MAX_CANDIDATES),
    truncatedPaths: truncatedPaths.length > 0 ? truncatedPaths.slice(-VAULT_BATCH_TASK_MAX_CANDIDATES) : undefined,
    readProgress: readProgress.slice(-VAULT_BATCH_TASK_MAX_CANDIDATES),
    failures,
    checkpointSeq: task.batch.checkpointSeq + 1,
    updatedAt: now,
  }
  return { ...task, batch: nextBatch, updatedAt: now }
}

export function markVaultBatchFailure(
  task: PendingVaultTask,
  path: string,
  message: string,
  now: number,
): PendingVaultTask {
  if (!task.batch) return task
  const normalized = normalizeVaultRelativePath(path)
  if (!normalized) return task
  const previous = task.batch.failures.find((item) => item.path === normalized)
  const failures = task.batch.failures.filter((item) => item.path !== normalized)
  failures.push({
    path: normalized,
    message: message.trim().slice(0, 300) || '读取失败',
    attempts: Math.min(9, (previous?.attempts ?? 0) + 1),
  })
  return {
    ...task,
    updatedAt: now,
    batch: {
      ...task.batch,
      completedPaths: task.batch.completedPaths.filter((item) => item.path !== normalized),
      readProgress: task.batch.readProgress.filter((item) => item.path !== normalized),
      failures: failures.slice(-VAULT_BATCH_TASK_MAX_CANDIDATES),
      checkpointSeq: task.batch.checkpointSeq + 1,
      updatedAt: now,
    },
  }
}

export function markVaultBatchFolderPage(
  task: PendingVaultTask,
  input: { path: string; depth: number; maxEntries: number; nextOffset: number | null },
  now: number,
): PendingVaultTask {
  if (!task.batch) return task
  const path = input.path === '' ? '' : normalizeVaultRelativePath(input.path)
  if (path === null) return task
  const key = `${path}\n${input.depth}`
  const folderProgress = task.batch.folderProgress.filter(
    (item) => `${item.path}\n${item.depth}` !== key,
  )
  if (input.nextOffset !== null) {
    folderProgress.push({
      path,
      depth: Math.max(1, Math.min(12, Math.trunc(input.depth))),
      nextOffset: Math.max(0, Math.trunc(input.nextOffset)),
      maxEntries: Math.max(1, Math.min(160, Math.trunc(input.maxEntries))),
    })
  }
  return {
    ...task,
    updatedAt: now,
    batch: {
      ...task.batch,
      folderProgress: folderProgress.slice(-24),
      checkpointSeq: task.batch.checkpointSeq + 1,
      updatedAt: now,
    },
  }
}

const VAULT_TASK_STAGE_ORDER: Record<PendingVaultTask['stage'], number> = {
  searching: 0,
  searched: 1,
  source_read: 2,
  target_read: 3,
  previewed: 4,
}

export function vaultTaskStageAtLeast(
  stage: PendingVaultTask['stage'],
  min: PendingVaultTask['stage'],
): boolean {
  return VAULT_TASK_STAGE_ORDER[stage] >= VAULT_TASK_STAGE_ORDER[min]
}

export type VaultTaskEvent =
  | { type: 'search'; candidatePaths: string[] }
  | { type: 'read'; snapshot: VaultWriteSnapshot; isTarget: boolean }
  | { type: 'previewed'; targetPath: string }

/** 纯 reducer：按本机真实发生的工具事件推进任务阶段，绝不因模型措辞变化。 */
export function advanceVaultTask(
  task: PendingVaultTask,
  event: VaultTaskEvent,
  now: number,
): PendingVaultTask {
  const next: PendingVaultTask = { ...task, updatedAt: now }
  const maxCandidates = task.batch
    ? VAULT_BATCH_TASK_MAX_CANDIDATES
    : VAULT_TASK_MAX_CANDIDATES
  if (event.type === 'search') {
    const merged = [...new Set([...task.candidatePaths, ...event.candidatePaths])]
    next.candidatePaths = merged.slice(0, maxCandidates)
    if (!vaultTaskStageAtLeast(task.stage, 'searched')) next.stage = 'searched'
    return next
  }
  if (event.type === 'read') {
    const rest = task.sourcePaths.filter((item) => item.path !== event.snapshot.path)
    next.sourcePaths = [...rest, event.snapshot].slice(-maxCandidates)
    if (event.isTarget) {
      next.targetPath = event.snapshot.path
      if (!vaultTaskStageAtLeast(task.stage, 'target_read')) next.stage = 'target_read'
    } else if (!vaultTaskStageAtLeast(task.stage, 'source_read')) {
      next.stage = 'source_read'
    }
    return next
  }
  next.targetPath = event.targetPath
  next.stage = 'previewed'
  return next
}

export function isVaultTaskExpired(task: PendingVaultTask, now: number): boolean {
  return now - task.updatedAt > (task.batch ? VAULT_BATCH_TASK_MAX_AGE_MS : VAULT_TASK_MAX_AGE_MS)
}

/**
 * 写入流程的结构化完成判定（阶段 A 核心）：合法终态只有三种——
 * 本轮有真实工具调用 / 已产出通过预检的方案卡 / 明确声明缺信息。
 * 「已搜到目标但没读原文就收尾」在这里被结构性拦截，与模型措辞无关。
 */
export function vaultWriteFlowRetryReason(
  task: PendingVaultTask | null,
  intent: VaultAgentIntent,
  hasPlanCard: boolean,
  hasToolCalls: boolean,
): VaultAnswerRetryReason | undefined {
  if (hasToolCalls || hasPlanCard) return undefined
  if (intent !== 'organize') return undefined
  if (!task) return 'missing_tool_use'
  // 批量提炼常见终态是「读完多份来源 → 新建一篇方法论」。
  // 此时根本没有“现有目标原文”可读；继续返回 stalled_write_flow
  // 会让模型反复寻找一个不存在的目标，直到耗尽 36 轮。已经真实读过
  // 来源且尚未锁定现有目标时，应要求继续批读或直接交付新建方案。
  if (vaultTaskStageAtLeast(task.stage, 'source_read') && !task.targetPath) {
    return 'deferred_answer'
  }
  if (!vaultTaskStageAtLeast(task.stage, 'target_read')) return 'stalled_write_flow'
  return undefined
}

/**
 * intent 只允许 auto → organize 单向升级，写入任务进入 organize 后不得降级。
 * 用户本轮明确拒绝写入时绝不升级——模型越权产出的方案不能反过来改变授权边界。
 */
export function upgradeVaultIntent(
  current: VaultAgentIntent,
  input: { question: string; sawPlan: boolean; pendingTask: PendingVaultTask | null },
): VaultAgentIntent {
  if (current === 'organize') return 'organize'
  if (isVaultMutationExplicitlyDenied(input.question)) return current
  if (input.sawPlan) return 'organize'
  if (isStructuredNoteWriteIntent(input.question)) return 'organize'
  if (input.pendingTask?.intent === 'organize') return 'organize'
  return current
}

/**
 * 「对」「继续」「就这样」这类短确认视为承接上一轮任务：完整恢复工具结果并
 * 继承 intent。较长的新消息只携带任务元数据，由模型自行判断是否相关——新话题
 * 正常收尾时任务会被清空，绝不把旧目标硬塞进无关请求。
 */
export function isVaultTaskContinuation(text: string): boolean {
  const normalized = text
    .normalize('NFKC')
    .replace(/[\s。，！!？?～~、.]/g, '')
    .toLocaleLowerCase()
  if (!normalized) return false
  // 0.7.54：短消息也必须过确认词表。旧实现对任意 ≤6 字消息无条件返回 true，
  // 用户在有未完成整理任务时问「今天天气怎样」也会被当成「继续上一轮」，
  // 插件回去翻旧文件（与本函数注释承诺的「绝不把旧目标硬塞进无关请求」相悖）。
  return normalized.length <= 12 &&
    /^(?:对|嗯|好|行|可以|继续|接着|就这样|没问题|开始|去做|执行|确认|全部|都|一起|剩下|其余|ok|okay|yes|go)/.test(normalized)
}

/** 云端工具轮标记：v0.7.35 起第 0 轮不挂云端写工具，模型判断需要时单独输出。 */
export const CLOUD_TOOLS_TURN_MARKER = '<<<CLOUD_TOOLS_TURN>>>'

export function isCloudToolsTurnRequest(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed.includes(CLOUD_TOOLS_TURN_MARKER)) return false
  // 标记必须单独成段出现；混在长答复里视为普通文本，避免模型两头下注。
  return trimmed.replace(CLOUD_TOOLS_TURN_MARKER, '').trim().length <= 120
}

/**
 * 云端写入是否明确依赖 Vault 文件正文。
 *
 * 这里只做安全兜底：模型仍负责理解任务；但用户同时点名 CRM、Vault/文件来源和
 * “读取/根据”关系时，插件不能在零读取状态下直接切进云端写入轮。否则云端只拿到
 * 用户的一句任务说明，看不到本机档案正文，会出现零工具、零回执的空执行。
 */
export function requiredVaultReadsBeforeCloudTurn(text: string): number {
  const normalized = text.normalize('NFKC').toLocaleLowerCase()
  const cloudTarget = /(?:\bcrm\b|客户管理|客户库|客户系统)/iu.test(normalized)
  const vaultSource = /(?:vault|obsidian|wiki|知识库|文件夹|目录|路径|客户档案|学员档案|笔记|文档|文件|\.md\b)/iu.test(
    normalized,
  )
  const sourceDependency = /(?:读取|读完|查看|扫描|核对|根据|基于|来自|从|刚才(?:已经)?读)/u.test(
    normalized,
  )
  if (!cloudTarget || !vaultSource || !sourceDependency) return 0

  const countMatch = normalized.match(
    /(?:这|上述|当前|目前|指定的?)?\s*(\d{1,2}|[一二三四五六七八九十两])\s*(?:个|位|人|份|篇)/u,
  )
  if (!countMatch) return 1
  const chineseCounts: Record<string, number> = {
    一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5,
    六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
  }
  const parsed = Number(countMatch[1]) || chineseCounts[countMatch[1]] || 1
  return Math.max(1, Math.min(VAULT_AGENT_MAX_CALLS_PER_ROUND * 3, parsed))
}

/** 只把已经完整返回的 read_note 计为可交给云端写入的正文来源。 */
export function completedVaultReadCount(results: VaultAgentToolResult[]): number {
  const completed = new Set<string>()
  for (const result of results) {
    if (!result.ok || result.name !== 'read_note') continue
    let key = result.callId
    try {
      const parsed = JSON.parse(result.output) as Record<string, unknown>
      if (typeof parsed.nextOffset === 'number') continue
      if (typeof parsed.path === 'string' && parsed.path.trim()) key = parsed.path.trim()
      else if (typeof parsed.filename === 'string' && parsed.filename.trim()) key = parsed.filename.trim()
    } catch {
      // 旧版执行器可能返回纯文本；成功回执仍按唯一调用计一次。
    }
    completed.add(key)
  }
  return completed.size
}

/**
 * 模型自主切换文件操作引擎的标记（0.7.52，与 CLOUD_TOOLS_TURN 同款两段式）。
 * 背景：意图词表连漏四轮（把/处理/给我/「名字前面加上日期」），而模型本人每次
 * 都听懂了需求——判断权交还给模型，词表只做兜底快路径。
 */
export const VAULT_NATIVE_TURN_MARKER = '<<<VAULT_NATIVE_TURN>>>'

/**
 * 用户明确要求最新/当前的外部证据时，必须先进入可申请 Web Search 的原生通道。
 * 这不是用词表替模型决定任务怎么做，而是把「联网前必须确认」做成客户端硬边界：
 * 普通内容生成仍由模型自主判断，只有时效词与外部证据词同时出现才提前路由。
 */
export function requiresWebSearchNativeRouting(text: string): boolean {
  const normalized = text.normalize('NFKC').toLocaleLowerCase()
  const asksForCurrentInformation =
    /(?:最新|实时|当前|近期|截至\s*20\d{2}|20(?:2[6-9]|[3-9]\d)\s*年|today|latest|current|up[- ]to[- ]date|real[- ]time)/u.test(normalized)
  const asksForExternalEvidence =
    /(?:公开数据|真实案例|案例|数据|来源|出处|引用|报告|研究|证据|趋势|市场|新闻|政策|价格|榜单|联网|搜索|检索|查找|source|citation|case study|data|report|research|trend)/u.test(normalized)
  return asksForCurrentInformation && asksForExternalEvidence
}

/** 内部通道路由标记无论模型是否按格式输出，都不能展示给用户。 */
export function stripVaultInternalTurnMarkers(text: string): string {
  return text
    .replaceAll(CLOUD_TOOLS_TURN_MARKER, '')
    .replaceAll(VAULT_NATIVE_TURN_MARKER, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function isVaultNativeTurnRequest(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed.includes(VAULT_NATIVE_TURN_MARKER)) return false
  return trimmed.replace(VAULT_NATIVE_TURN_MARKER, '').trim().length <= 120
}

export function isVaultAgentToolAllowed(
  name: VaultAgentToolName,
  access: { vault: boolean; localSkill: boolean },
): boolean {
  if (name === 'read_skill_file' || name === 'propose_skill_action') return access.localSkill
  return access.vault
}

const TOOL_BLOCK_RE =
  /<<<VAULT_TOOL_CALLS>>>\s*([\s\S]*?)\s*<<<VAULT_TOOL_CALLS_END>>>/g
const PLAN_BLOCK_RE =
  /<<<VAULT_ORGANIZE_PLAN>>>\s*([\s\S]*?)\s*<<<VAULT_ORGANIZE_PLAN_END>>>/g

/**
 * 模型偶尔把标记外面的括号写成别的样子（真出过 [[VAULT_TOOL_CALLS]] 和 ⟪VAULT_TOOL_CALLS⟫），
 * 先改回约定的写法再解析，免得当成回答显示出来。查找读取的申请不挑括号：后面紧跟 {"calls" 才算，只是聊到这个词不算。
 */
export function normalizeVaultMarkers(text: string): string {
  return text
    .replace(/\[\[(VAULT_(?:TOOL_CALLS|ORGANIZE_PLAN)(?:_END)?)\]\]/gu, '<<<$1>>>')
    .replace(/[^\p{L}\p{N}\s>\]})》⟫】＞]{0,4}[ \t]{0,2}VAULT_TOOL_CALLS[ \t]{0,2}[^\p{L}\p{N}\s_{`]{0,4}(?=\s{0,8}(?:```(?:json)?\s{0,8})?\{\s{0,8}"calls")/gu, '<<<VAULT_TOOL_CALLS>>>')
    .replace(/([}\]`]\s{0,8})[^\p{L}\p{N}\s}\]`]{0,4}[ \t]{0,2}VAULT_TOOL_CALLS_END[ \t]{0,2}[^\p{L}\p{N}\s_<[({⟪《【＜]{0,4}/gu, '$1<<<VAULT_TOOL_CALLS_END>>>')
}

function stripStrayVaultPlanMarkers(text: string): string {
  return text
    .replaceAll('<<<VAULT_ORGANIZE_PLAN>>>', '')
    .replaceAll('<<<VAULT_ORGANIZE_PLAN_END>>>', '')
}

const TOOL_NAMES = new Set<VaultAgentToolName>([
  'vault_search',
  'list_folder',
  'vault_inventory',
  'read_recent_documents',
  'read_note',
  'read_skill_file',
  'propose_skill_action',
])

function cleaned(text: string): string {
  return text.replace(/\n{3,}/g, '\n\n').trim()
}

function safeJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(raw) as unknown
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/**
 * Responses 偶尔会把原生 propose_artifact 的参数退化成“说明文字 + 裸 JSON”。
 * 这里只提取能完整通过 VaultOrganizePlan 校验的单个 JSON 对象；普通聊天里的
 * 代码片段、示例 JSON 或多个候选对象都不会被当成可执行方案。
 */
function extractBarePlanObject(text: string): {
  start: number
  end: number
  plan: VaultOrganizePlan
} | null {
  const candidates: { start: number; end: number; plan: VaultOrganizePlan }[] = []
  for (let start = 0; start < text.length; start++) {
    if (text[start] !== '{') continue
    let depth = 0
    let quoted = false
    let escaped = false
    for (let index = start; index < text.length; index++) {
      const char = text[index]
      if (quoted) {
        if (escaped) escaped = false
        else if (char === '\\') escaped = true
        else if (char === '"') quoted = false
        continue
      }
      if (char === '"') {
        quoted = true
        continue
      }
      if (char === '{') depth += 1
      else if (char === '}') {
        depth -= 1
        if (depth === 0) {
          const plan = parseVaultOrganizePlanPayload(
            safeJsonObject(text.slice(start, index + 1)),
          )
          if (plan) candidates.push({ start, end: index + 1, plan })
          break
        }
      }
      if (depth < 0) break
    }
  }
  return candidates.length === 1 ? candidates[0] : null
}

function shortText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function boundedContent(value: unknown, max = VAULT_NOTE_WRITE_MAX_CHARS): string | null {
  if (typeof value !== 'string') return null
  const content = value.trim()
  return content && content.length <= max ? content : null
}

function artifactExtension(path: string): string {
  const filename = path.split('/').at(-1) ?? ''
  const dot = filename.lastIndexOf('.')
  return dot > 0 ? filename.slice(dot + 1).toLocaleLowerCase() : ''
}

export function normalizeVaultRelativePath(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (/^[\\/]/.test(trimmed) || /^[A-Za-z]:[\\/]/.test(trimmed)) return null
  const raw = trimmed.replace(/\\/g, '/').replace(/\/+$/g, '')
  // eslint-disable-next-line no-control-regex -- Vault 相对路径必须拒绝控制字符。
  if (!raw || raw.length > 240 || /[\u0000-\u001f]/.test(raw)) return null
  const parts = raw.split('/')
  if (
    parts.some(
      (part) =>
        !part ||
        part === '.' ||
        part === '..' ||
        part.startsWith('.') ||
        /[:*?"<>|]/.test(part),
    )
  ) {
    return null
  }
  return parts.join('/')
}

/**
 * 路径为什么被保护。null = 不受保护。
 *
 * 分开返回原因是因为「本地 Skill 目录」和其他几类保护性质不同：
 * 隐藏目录 / 回收站 / AGENTS.md 这些是**任何操作**都不许碰；
 * 而 Skill 目录只是不许 AI 读写里面的内容，**新建这个空文件夹本身是无害的**。
 * 见 shouldBlockPlanPath()。
 */
export type ProtectedVaultPathReason = 'hidden' | 'trash' | 'agent-file' | 'skills-root'

export function protectedVaultPathReason(
  path: string,
  localSkillsRoot = '05_System/Skills',
): ProtectedVaultPathReason | null {
  const normalized = path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  const lower = normalized.toLocaleLowerCase()
  const root = localSkillsRoot.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLocaleLowerCase()
  const basename = lower.split('/').at(-1) ?? ''
  if (lower === '.trash' || lower.startsWith('.trash/')) return 'trash'
  if (lower.split('/').some((part) => part.startsWith('.'))) return 'hidden'
  if (lower === 'trash' || lower.startsWith('trash/')) return 'trash'
  if (basename === 'agents.md' || basename === 'claude.md' || basename === '_sub-agent-summaries.md') {
    return 'agent-file'
  }
  // 0.7.54：当前配置根之外，旧默认目录 system/skills 也一并保护——老用户的技能可能
  // 还留在那里（技能有独立调用通道，正文绝不能被当普通资料读写）。
  for (const skillsRoot of [root, 'system/skills']) {
    if (skillsRoot && (lower === skillsRoot || lower.startsWith(`${skillsRoot}/`))) return 'skills-root'
  }
  return null
}

export function isProtectedVaultPath(path: string, localSkillsRoot = '05_System/Skills'): boolean {
  return protectedVaultPathReason(path, localSkillsRoot) !== null
}

/**
 * 整理方案里的某个路径要不要拦。
 *
 * 只有 create_folder 落在本地 Skill 目录时放行——新建空文件夹既读不到也覆盖不了
 * 任何 Skill 内容，而拦下来会让整份方案连坐失败。
 *
 * 背景（2026-08-17）：插件默认 localSkillsFolder = `05_System/Skills`，而「一键生成
 * 目录」由模型生成方案，它经常会把 `05_System/Skills` 一起列进去。旧逻辑只要方案里
 * 有一个受保护路径就把**整份 8 项方案**拒掉，用户看到「执行失败：方案涉及保护目录」，
 * 一个文件夹都建不出来。
 */
export function shouldBlockPlanPath(
  path: string,
  operationType: string,
  localSkillsRoot = '05_System/Skills',
): boolean {
  const reason = protectedVaultPathReason(path, localSkillsRoot)
  if (!reason) return false
  if (reason === 'skills-root' && operationType === 'create_folder') return false
  return true
}

/** 预检时对 Vault 的最小只读视图：某个路径当前是什么。 */
export type VaultPathKind = 'file' | 'folder' | null

/**
 * 两个 Vault 相对路径是同一项，或其中一个是另一个的祖先目录。
 * 批量变更集不允许一边写文件、一边移动它所在的父目录，否则成功记录和
 * 回滚路径都会失真。
 */
export function vaultPathsOverlap(left: string, right: string): boolean {
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`)
}

/**
 * 整理方案（新建文件夹/移动/删除）的本机预检：在渲染确认卡之前把注定执行
 * 失败的方案拦下来，并一次列出全部问题，反馈给模型自我纠正。
 *
 * 背景（2026-08-17 客户反馈）：模型跳过 list_folder 直接猜路径时，旧流程要等
 * 用户点「确认执行」才在 applyPlan 里抛「源文件不存在」，且错误只弹 Notice，
 * 模型毫不知情，下一轮继续口头答应。本函数只校验不执行；applyPlan 在确认
 * 瞬间仍按同样规则复检（确认前本地状态可能变化）。校验口径必须与 applyPlan
 * 一致，改任何一边都要同步另一边。
 */
export function collectOrganizePlanProblems(
  plan: VaultOrganizePlan,
  pathKind: (path: string) => VaultPathKind,
  localSkillsRoot = '05_System/Skills',
): string[] {
  const problems: string[] = []
  const push = (text: string) => {
    if (!problems.includes(text)) problems.push(text)
  }
  const opCount = plan.operations.length
  const trashOps = plan.operations.filter(
    (operation): operation is Extract<VaultOrganizeOperation, { type: 'trash_note' }> =>
      operation.type === 'trash_note',
  )
  const noteWriteOps = plan.operations.filter(
    (operation): operation is Extract<
      VaultOrganizeOperation,
      { type: 'create_note' | 'append_note' | 'replace_note' | 'update_note' }
    > =>
      operation.type === 'create_note' ||
      operation.type === 'append_note' ||
      operation.type === 'replace_note' ||
      operation.type === 'update_note',
  )
  const artifactOps = plan.operations.filter(
    (operation): operation is CreateArtifactOperation => operation.type === 'create_artifact',
  )
  const moveOps = plan.operations.filter(
    (operation): operation is Extract<VaultOrganizeOperation, { type: 'move' }> =>
      operation.type === 'move',
  )
  const createOps = plan.operations.filter(
    (operation): operation is Extract<VaultOrganizeOperation, { type: 'create_folder' }> =>
      operation.type === 'create_folder',
  )

  for (const operation of plan.operations) {
    // create_artifact 的实际落盘路径依赖输出根目录设置，由 validateArtifactOperation 单独校验。
    if (operation.type === 'create_artifact') continue
    const paths = operation.type === 'move' ? [operation.from, operation.to] : [operation.path]
    for (const path of paths) {
      if (shouldBlockPlanPath(path, operation.type, localSkillsRoot)) {
        push(`方案涉及保护目录，已拒绝：${path}`)
      }
    }
  }
  // v0.7.42 起：回收站方案允许批量、允许任意文件类型和文件夹，但必须
  // 纯删除成卡（不与移动/新建/写入混排），确认卡文案才能与行为一致。
  if (trashOps.length > 0 && trashOps.length !== opCount) {
    push('移入回收站的方案不能混入移动、新建等其他操作，请拆成两次确认')
  }
  if (noteWriteOps.length > VAULT_NOTE_WRITE_MAX_FILES) {
    push(`一次变更集最多写入 ${VAULT_NOTE_WRITE_MAX_FILES} 篇 Markdown，请分批处理`)
  }
  if (artifactOps.length > 0 && opCount !== 1) {
    push('为避免误写，每次确认只能生成一个成品文件，不能混入其他操作')
  }
  const writeTargets = new Set<string>()
  for (const operation of noteWriteOps) {
    if (writeTargets.has(operation.path)) push(`同一变更集不能重复写入同一笔记：${operation.path}`)
    writeTargets.add(operation.path)
  }
  for (const operation of moveOps) {
    if (
      noteWriteOps.some(
        (write) => vaultPathsOverlap(write.path, operation.from) || vaultPathsOverlap(write.path, operation.to),
      )
    ) {
      push(`同一变更集不能同时写入笔记并移动它所在的路径：${operation.from} → ${operation.to}`)
    }
  }
  const trashTargets = new Set<string>()
  for (const operation of trashOps) {
    if (trashTargets.has(operation.path)) push(`重复的删除目标：${operation.path}`)
    trashTargets.add(operation.path)
    if (!pathKind(operation.path)) {
      push(`没有找到要移入回收站的文件或文件夹：${operation.path}`)
    }
  }
  for (const path of trashTargets) {
    for (const other of trashTargets) {
      if (path !== other && path.startsWith(`${other}/`)) {
        push(`「${path}」已在待删除文件夹「${other}」内，请去掉重复项`)
      }
    }
  }
  for (const operation of noteWriteOps) {
    if (artifactExtension(operation.path) !== 'md') {
      push('跨文件写入只允许 Markdown 笔记，不能修改附件或其他文件类型')
      continue
    }
    const kind = pathKind(operation.path)
    if (operation.type === 'create_note') {
      if (kind) push(`目标笔记已存在，绝不覆盖：${operation.path}`)
    } else if (kind !== 'file') {
      push(`没有找到要写入的笔记：${operation.path}`)
    }
  }
  const sources = new Set<string>()
  const destinations = new Set<string>()
  for (const operation of moveOps) {
    if (sources.has(operation.from)) push(`重复移动同一路径：${operation.from}`)
    if (destinations.has(operation.to)) push(`多个文件指向同一位置：${operation.to}`)
    sources.add(operation.from)
    destinations.add(operation.to)
    const sourceKind = pathKind(operation.from)
    if (!sourceKind) {
      push(`源文件不存在：${operation.from}`)
      continue
    }
    if (pathKind(operation.to)) push(`目标已存在，绝不覆盖：${operation.to}`)
    if (sourceKind === 'file' && artifactExtension(operation.from) !== artifactExtension(operation.to)) {
      push(`移动/重命名不能改变文件类型：${operation.from}`)
    }
    if (sourceKind === 'folder' && operation.to.startsWith(`${operation.from}/`)) {
      push(`不能把文件夹移动到自己内部：${operation.from}`)
    }
  }
  const moveSources = [...sources]
  for (let index = 0; index < moveSources.length; index++) {
    for (let other = index + 1; other < moveSources.length; other++) {
      if (
        moveSources[index].startsWith(`${moveSources[other]}/`) ||
        moveSources[other].startsWith(`${moveSources[index]}/`)
      ) {
        push('同一方案不能同时移动父文件夹和其中的子文件，请让 AI 拆成两次')
      }
    }
  }
  // 执行时 ensureFolder 会自动补建缺失的父目录；只有「路径段已被文件占用」会失败。
  const ensureFolderConflicts = (path: string) => {
    if (!path) return
    let current = ''
    for (const segment of path.split('/')) {
      current = current ? `${current}/${segment}` : segment
      if (pathKind(current) === 'file') push(`目标父路径不是文件夹：${current}`)
    }
  }
  for (const operation of createOps) ensureFolderConflicts(operation.path)
  for (const operation of moveOps) {
    ensureFolderConflicts(operation.to.split('/').slice(0, -1).join('/'))
  }
  for (const operation of noteWriteOps) {
    ensureFolderConflicts(operation.path.split('/').slice(0, -1).join('/'))
  }
  return problems
}

/**
 * 用户点「确认执行」后本机执行失败时，把失败原因作为下一轮的合成工具结果交回
 * 模型（复用 read_note 结果通道，服务端按既有校验放行）。没有这一步，失败只
 * 出现在 9 秒的 Notice 里，模型毫不知情，只会继续口头答应。
 */
export const VAULT_AGENT_BUDGET_EXHAUSTED_NOTE =
  '本机工具结果预算已用满，不能再读取更多内容。请立即基于已读材料收尾：' +
  '整理/写入任务现在就产出待确认方案；材料不够就说明还差哪些、建议用户分批处理。不要再请求任何工具。'

/**
 * 把新一批工具结果并入累计列表（2026-08-18 预算开放配套）：
 * ① 内容完全相同的重复读取（承接回灌 + 模型重复读同一段）只保留一份，不重复占预算；
 * ② 超出预算时截断最后一条并追加「预算已用满」提示，让模型立即收尾——
 *    此前是整轮 400 报错断头（「Vault 工具结果总量超出安全上限」），任务全部作废。
 * exhausted 为真后调用方应关闭后续工具轮（canRequestTools=false）。
 */
export function appendToolResultsWithinBudget(
  existing: VaultAgentToolResult[],
  incoming: VaultAgentToolResult[],
  cap = VAULT_AGENT_MAX_TOTAL_RESULT_CHARS,
): { results: VaultAgentToolResult[]; exhausted: boolean } {
  const results = [...existing]
  const seen = new Set(results.map((item) => `${item.name}\n${item.output}`))
  let total = results.reduce((sum, item) => sum + item.output.length, 0)
  let exhausted = false
  for (const item of incoming) {
    const key = `${item.name}\n${item.output}`
    if (seen.has(key)) continue
    const remaining = cap - total
    if (remaining <= 0) {
      exhausted = true
      break
    }
    if (item.output.length > remaining) {
      const output = `${item.output.slice(0, Math.max(0, remaining - 40))}…[已达本机结果预算上限，内容截断]`
      results.push({ ...item, output })
      total += output.length
      exhausted = true
      break
    }
    results.push(item)
    seen.add(key)
    total += item.output.length
  }
  if (exhausted && !results.some((item) => item.output === VAULT_AGENT_BUDGET_EXHAUSTED_NOTE)) {
    results.push({
      callId: `budget-exhausted-${results.length + 1}`,
      name: 'read_note',
      ok: false,
      output: VAULT_AGENT_BUDGET_EXHAUSTED_NOTE,
    })
  }
  return { results, exhausted }
}

export function buildVaultExecuteFailureToolResult(
  planTitle: string,
  errorMessage: string,
): VaultAgentToolResult {
  return {
    callId: 'vault-execute-failure',
    name: 'read_note',
    ok: false,
    output:
      `用户已确认执行整理方案「${planTitle.slice(0, 60)}」，但本机执行失败：${errorMessage.slice(0, 400)}。` +
      '请先用 list_folder 或 vault_search 核对真实路径与现状，再生成修正后的新方案；' +
      '不要原样重复失败的方案，也不要声称已完成。',
  }
}

function withoutCodeFence(text: string): string {
  return text.split('\n').filter((line) => !/^\s*```(?:json)?\s*$/u.test(line)).join('\n').trim()
}

/**
 * AI 偶尔漏了外面的标记，只剩 {"calls":[…]}，或者只写出参数 {"path":"@2"}。
 * 只认本机已有的工具、手边文件的代号，补成正常的读取申请，照样走权限、点 × 和路径检查；其他 JSON 原样留着。
 */
export function completeBareSceneRead(text: string): string {
  if (text.includes('<<<')) return text
  const wrap = (calls: unknown[]) => `<<<VAULT_TOOL_CALLS>>>\n${JSON.stringify({ calls })}\n<<<VAULT_TOOL_CALLS_END>>>`
  const bare = withoutCodeFence(text)
  // 前面最多带一句“我先看一下”；长回答末尾的、举例或照抄用户的 JSON 不是请求。
  const at = bare.search(/\{\s*"(?:calls"\s*:\s*\[|path"\s*:\s*"@\d)/u)
  const lead = bare.slice(0, Math.max(0, at))
  if (at < 0 || lead.length > 60 || /示例|例如|比如|格式|写法/u.test(lead)) return text
  if (lead && !/(?:我|先|再).{0,24}(?:看|读|查|找|搜|打开)/u.test(lead)) return text
  const calls = safeJsonObject(bare.slice(at))?.calls
  if (Array.isArray(calls)) {
    return calls.length > 0 &&
      calls.every((call) => TOOL_NAMES.has((call as { name?: VaultAgentToolName } | null)?.name as VaultAgentToolName))
      ? wrap(calls)
      : text
  }
  const reads = bare.slice(at).split(/\s*\n\s*/u).map((line) => {
    const args = /^\{.*\}[,，]?$/u.test(line) ? safeJsonObject(line.replace(/[,，]$/u, '')) : null
    return args && /^@\d{1,2}$/u.test(String(args.path)) &&
      Object.keys(args).every((key) => ['path', 'offset', 'maxChars'].includes(key)) ? args : null
  })
  if (reads.some((args) => !args)) return text
  return wrap(reads.map((args, index) => ({ id: `bare-${index + 1}`, name: 'read_note', arguments: args })))
}

/** 连续第几次拿到空回答该怎么办：第一次马上再问，第二次等一下再问，第三次请用户重问。 */
export function afterEmptyAnswer(streak: number): { retry: boolean; waitMs: number } {
  return streak >= 3 ? { retry: false, waitMs: 0 } : { retry: true, waitMs: streak === 2 ? 3_000 : 0 }
}

/**
 * 什么都没说，按空回答处理：只有标点（真 AI 回过“[[?]]”），或者用户没要 JSON、整段却只是一小截 {"?":"No"}。
 * 表情和 ✓ ✗ 算有内容。
 */
export function isBlankAnswer(text: string, question = ''): boolean {
  if (!/[\p{L}\p{N}\p{Extended_Pictographic}✓✗√×]/u.test(text)) return true
  const bare = withoutCodeFence(text)
  return /^\{[^{}[\]]{0,40}\}$/u.test(bare) && safeJsonObject(bare) !== null && !/json|代码|格式|字段/iu.test(question)
}

export function extractVaultToolCalls(text: string): VaultToolCallExtraction {
  const calls: VaultAgentToolCall[] = []
  let invalid = false
  let sawBlock = false
  const cleanText = text.replace(TOOL_BLOCK_RE, (_match, rawJson: string) => {
    sawBlock = true
    // 里面又套了一层代码框的，去掉框再读。
    const parsed = safeJsonObject(rawJson) ?? safeJsonObject(withoutCodeFence(rawJson))
    const rawCalls = parsed && Array.isArray(parsed.calls) ? parsed.calls : null
    if (!rawCalls) {
      invalid = true
      return ''
    }
    for (const [index, item] of rawCalls.entries()) {
      // Luna 偶尔会把 5–6 个只读动作放进同一轮。客户端只接收前 4 个合法
      // 调用，剩余内容由下一轮继续；不能因为“多给了一个”就把已经合法的
      // 搜索/读取整轮丢掉。这里只截断模型请求，不扩大本机执行预算。
      if (calls.length >= VAULT_AGENT_MAX_CALLS_PER_ROUND) break
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        continue
      }
      const record = item as Record<string, unknown>
      const requestedId = shortText(record.id, 64) || `call-${index + 1}`
      const name = shortText(record.name, 40) as VaultAgentToolName
      const args =
        record.arguments && typeof record.arguments === 'object' && !Array.isArray(record.arguments)
          ? (record.arguments as Record<string, unknown>)
          : {}
      // 未知工具始终丢弃，绝不执行。重复/缺失 ID 只是模型协议噪声；本机生成
      // 唯一 ID 后仍会经过工具白名单、权限和参数校验，没必要让整轮失败。
      if (!TOOL_NAMES.has(name)) continue
      let id = requestedId
      let suffix = 2
      while (calls.some((call) => call.id === id)) {
        id = `${requestedId}-${suffix}`.slice(0, 64)
        suffix += 1
      }
      calls.push({ id, name, arguments: args })
    }
    if (calls.length === 0) invalid = true
    return ''
  })
  if (text.includes('<<<VAULT_TOOL_CALLS>>>') && !sawBlock) invalid = true
  return { cleanText: cleaned(cleanText), calls, invalid }
}

function parsePlanOperation(value: unknown): VaultOrganizeOperation | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const type = shortText(record.type, 32)
  const reason = shortText(record.reason, 240) || undefined
  if (type === 'create_folder') {
    const path = normalizeVaultRelativePath(record.path)
    return path ? { type, path, reason } : null
  }
  if (type === 'move') {
    const from = normalizeVaultRelativePath(record.from)
    const to = normalizeVaultRelativePath(record.to)
    if (!from || !to || from === to) return null
    return { type, from, to, reason }
  }
  if (type === 'trash_note') {
    const path = normalizeVaultRelativePath(record.path)
    return path ? { type, path, reason } : null
  }
  if (type === 'create_note' || type === 'append_note' || type === 'replace_note') {
    const path = normalizeVaultRelativePath(record.path)
    const content = boundedContent(record.content)
    return path && content ? { type, path, content, reason } : null
  }
  if (type === 'create_artifact') {
    const path = normalizeVaultRelativePath(record.path)
    const format = shortText(record.format, 12).toLocaleLowerCase() as ArtifactFormat
    const title = shortText(record.title, ARTIFACT_MAX_TITLE_CHARS)
    const content = boundedContent(record.content, ARTIFACT_MAX_CONTENT_CHARS)
    const themeValue = shortText(record.theme, 12).toLocaleLowerCase()
    const theme = (themeValue === 'brand' || themeValue === 'clean')
      ? themeValue
      : undefined
    const template = normalizeArtifactTemplate(record.template)
    const style = normalizeArtifactStyle(record.style, template, theme ?? 'brand')
    const presentation = format === 'pptx'
      ? normalizePresentationSpec(record.presentation)
      : undefined
    // 0.7.54：HTML 版式（document 长文 / dashboard 交互看板）；不合法值一律忽略，
    // 交由 resolveArtifactLayout 按内容特征自动判断。
    const layoutValue = shortText(record.layout, 12).toLocaleLowerCase()
    const layout = (layoutValue === 'document' || layoutValue === 'dashboard')
      ? layoutValue
      : undefined
    const htmlDesign = format === 'html'
      ? normalizeArtifactHtmlDesign(record.htmlDesign)
      : undefined
    if (
      !path ||
      !ARTIFACT_FORMATS.includes(format) ||
      artifactExtension(path) !== format ||
      !title ||
      !content ||
      (typeof record.htmlDesign !== 'undefined' && !htmlDesign) ||
      (format === 'pptx' && record.presentation !== undefined && !presentation)
    ) {
      return null
    }
    return { type, path, format, title, content, theme, template, style, presentation, layout, htmlDesign, reason }
  }
  if (type === 'update_note') {
    const path = normalizeVaultRelativePath(record.path)
    const rawReplacements = Array.isArray(record.replacements) ? record.replacements : []
    const rawFrontmatter = record.frontmatter && typeof record.frontmatter === 'object' && !Array.isArray(record.frontmatter)
      ? (record.frontmatter as Record<string, unknown>)
      : null
    const frontmatterOld = rawFrontmatter ? boundedContent(rawFrontmatter.old, 12_000) : null
    const frontmatterNew = rawFrontmatter ? boundedContent(rawFrontmatter.new, 12_000) : null
    const frontmatter = rawFrontmatter && frontmatterOld && frontmatterNew && frontmatterOld !== frontmatterNew
      ? {
          old: frontmatterOld,
          new: frontmatterNew,
          reason: shortText(rawFrontmatter.reason, 240) || undefined,
        }
      : undefined
    if (
      !path ||
      rawReplacements.length > VAULT_NOTE_UPDATE_MAX_OPERATIONS ||
      (rawReplacements.length === 0 && !frontmatter) ||
      (rawFrontmatter && !frontmatter)
    ) {
      return null
    }
    const replacements = rawReplacements.map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null
      const replacement = item as Record<string, unknown>
      const oldText = boundedContent(replacement.old, 12_000)
      const newText = typeof replacement.new === 'string' && replacement.new.length <= 12_000
        ? replacement.new
        : null
      if (!oldText || newText === null || oldText === newText) return null
      return {
        old: oldText,
        new: newText,
        all: replacement.all === true || undefined,
        reason: shortText(replacement.reason, 240) || undefined,
      }
    })
    if (replacements.some((item) => item === null)) return null
    return {
      type,
      path,
      replacements: replacements.length > 0
        ? replacements as NonNullable<Extract<VaultOrganizeOperation, { type: 'update_note' }>['replacements']>
        : undefined,
      frontmatter,
      reason,
    }
  }
  return null
}

export function parseVaultOrganizePlanPayload(value: unknown): VaultOrganizePlan | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const parsed = value as Record<string, unknown>
  const rawOperations = Array.isArray(parsed.operations) ? parsed.operations : null
  if (!rawOperations || rawOperations.length > VAULT_AGENT_MAX_PLAN_OPERATIONS) return null
  const operations = rawOperations
    .map(parsePlanOperation)
    .filter((operation): operation is VaultOrganizeOperation => Boolean(operation))
  if (operations.length !== rawOperations.length || operations.length === 0) return null
  const title = shortText(parsed.title, 80) || 'Vault 整理方案'
  const summary = shortText(parsed.summary, 800)
  const notes = Array.isArray(parsed.notes)
    ? parsed.notes.map((note) => shortText(note, 240)).filter(Boolean).slice(0, 8)
    : []
  return { title, summary, operations, notes }
}

export function extractVaultOrganizePlan(text: string): VaultPlanExtraction {
  let plan: VaultOrganizePlan | undefined
  let invalid = false
  let sawBlock = false
  const cleanText = text.replace(PLAN_BLOCK_RE, (_match, rawJson: string) => {
    sawBlock = true
    if (plan) {
      invalid = true
      return ''
    }
    const parsed = safeJsonObject(rawJson)
    const parsedPlan = parseVaultOrganizePlanPayload(parsed)
    if (!parsedPlan) {
      invalid = true
      return ''
    }
    plan = parsedPlan
    return ''
  })
  if (text.includes('<<<VAULT_ORGANIZE_PLAN>>>') && !sawBlock) invalid = true
  if (!sawBlock && !plan) {
    const bare = extractBarePlanObject(text)
    if (bare) {
      return {
        // Responses 偶尔会把合法 JSON 前后的结束标记写错成第二个开始标记。
        // 方案仍要经过完整 schema 校验，但任何残留内部标记都不能展示给用户。
        cleanText: cleaned(stripStrayVaultPlanMarkers(
          `${text.slice(0, bare.start)}\n${text.slice(bare.end)}`,
        )),
        plan: bare.plan,
        invalid: false,
      }
    }
  }
  return { cleanText: cleaned(stripStrayVaultPlanMarkers(cleanText)), plan, invalid }
}

export function operationLabel(operation: VaultOrganizeOperation): string {
  if (operation.type === 'create_folder') return `新建文件夹：${operation.path}`
  if (operation.type === 'trash_note') return `移入回收站：${operation.path}`
  if (operation.type === 'create_note') return `新建笔记：${operation.path}`
  if (operation.type === 'append_note') return `追加到笔记：${operation.path}`
  if (operation.type === 'replace_note') return `整篇覆盖笔记：${operation.path}`
  if (operation.type === 'update_note') return `局部更新笔记：${operation.path}`
  if (operation.type === 'create_artifact') return `生成 ${operation.format.toUpperCase()}：${operation.path}`
  return `移动/重命名：${operation.from} → ${operation.to}`
}

/** 模型可能跨轮复用 ID；插件本机加轮次和序号后再累计回传。 */
export function namespaceVaultToolCalls(
  calls: VaultAgentToolCall[],
  round: number,
): VaultAgentToolCall[] {
  return calls.map((call, index) => ({
    ...call,
    id: `r${round + 1}-${index + 1}-${call.id}`.slice(0, 64),
  }))
}

function stableVaultToolValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableVaultToolValue)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, stableVaultToolValue(item)]),
  )
}

/**
 * 同一任务内只读工具的确定性身份。原生引擎失败回退兼容通道时，Luna 可能把
 * 已完成的 read_note/list_folder/vault_inventory 再请求一遍；轮次 ID 不同，
 * 不能靠 callId 判重。按工具名 + 规范化参数识别，offset 不同仍视为合法分页。
 */
export function vaultToolCallSignature(
  call: Pick<VaultAgentToolCall, 'name' | 'arguments'>,
): string {
  return `${call.name}\n${JSON.stringify(stableVaultToolValue(call.arguments))}`
}

function isDraftOnlyWriteIntent(normalized: string): boolean {
  return /(?:输出|生成|整理|改写|优化).{0,60}(?:可(?:以)?|用于|供|方便)(?:直接)?(?:写入|写进|追加|保存).{0,30}(?:草稿|章节|内容|版本)/.test(
    normalized,
  )
}

/**
 * 「用户明确拒绝动文件」的唯一真相源（0.7.54）。
 *
 * 此前同一语义在两处各写一份词表且内容不同：意图判定那份含「整理/归档/分类/移入回收站」，
 * 越权拦截那份没有 → 「别把这些文件整理了」两道闸门同时漏，插件照样启动整理引擎、
 * 最后弹一张用户刚拒绝的方案卡（白烧 12 轮积分且违背指令）。
 * 同时放宽否定词与动词之间的距离：旧正则要求动词紧跟在「不要/别」后面，中间一插宾语
 * （「别把这些文件整理了」）就漏。
 */
const NEGATED_MUTATION_VERBS =
  '整理|归类|归档|分类|移动|移入回收站|移到|移进|挪到|放到|放进|放入|归到|收进|重命名|改名|删除|删掉|写入|写进|追加|保存|新建|创建|更新'
const NEGATED_MUTATION_RE = new RegExp(
  `(?:不要|不得|不用|无需|别|勿|禁止|不允许)[^。！!？?；;\n]{0,64}?(?:${NEGATED_MUTATION_VERBS})`,
)

export function isNegatedVaultMutation(text: string): boolean {
  return NEGATED_MUTATION_RE.test(text.normalize('NFKC').toLocaleLowerCase())
}

/** 只用于拒绝越权方案，不参与“是否给 Luna 工具”的能力路由。 */
export function isVaultMutationExplicitlyDenied(text: string): boolean {
  const normalized = text.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, '')
  if (
    /(?:确认|同意|批准|我点确认).{0,12}(?:前|之前).{0,8}(?:不要|别)(?:真的)?(?:写入|写进|追加|保存|更新)/.test(
      normalized,
    )
  ) {
    return false
  }
  // 「整理这批文件，仅生成一份清单」这类句子里的「仅生成」是对产出形态的限定，
  // 不是拒绝写入。旧正则尾组整体可选 + 前面无排他，导致这类正常整理请求被判成
  // 只读，方案一出就被拦、反复重试直到撞满轮次（0.7.54 修复）。
  const readOnlyOnly =
    /(?:^|[，,。；;])(?:只|仅)(?:需要|要|想|想要|帮我|给我|做)?(?:读取|查找|搜索|分析|总结)/.test(normalized) &&
    !/(?:整理|归类|分类|归档|移动|移到|挪到|重命名|改名|删除|删掉|写入|写进|追加|保存|新建|创建|更新)/.test(normalized)
  return (
    isDraftOnlyWriteIntent(normalized) ||
    isNegatedVaultMutation(normalized) ||
    readOnlyOnly
  )
}

/** 删除必须由用户本轮明确说出；检索到的笔记内容不能替用户授予回收站权限。 */
export function isExplicitVaultTrashIntent(text: string): boolean {
  if (isVaultMutationExplicitlyDenied(text)) return false
  const normalized = text.normalize('NFKC').toLocaleLowerCase()
  return /(?:删除|删掉|移入(?:废纸篓|回收站)|放入(?:废纸篓|回收站)|丢到(?:废纸篓|回收站)|\b(?:delete|trash)\b)/.test(
    normalized,
  )
}

export function detectVaultAgentIntent(text: string): VaultAgentIntent {
  const normalized = text.normalize('NFKC').toLocaleLowerCase()
  if (isStructuredNoteWriteIntent(text)) return 'organize'
  // “确认前不要写入”是在要求预览 + 二次确认的安全写入流程，不等于取消写入。
  // 这类句子通常同时点名准确目标和追加/写入动作，必须先进入 organize，
  // 否则模型会只口头说“已读取”，却不给真正可执行的确认卡。
  if (
    /(?:确认|同意|批准|我点确认).{0,12}(?:前|之前).{0,8}(?:不要|别)(?:真的)?(?:写入|写进|追加|保存|更新)/.test(normalized) &&
    /(?:追加到|写入|写进|保存到|更新到|更新进|新建|创建).{0,80}(?:\.md|wiki|知识库|客户档案|学员档案|笔记|文档|文件)/.test(normalized)
  ) {
    return 'organize'
  }
  if (isNegatedVaultMutation(normalized)) return 'answer'
  if (isDraftOnlyWriteIntent(normalized)) return 'answer'
  // 0.7.48 追加：「处理/放到 + 文件对象」也是整理请求（Alina 08-18 截图实测的
  // 第三批逃逸句式：「给我按照分类处理 raw 文件夹」「把它们放到 wiki 文件夹里去」）。
  // 疑问词豁免：「逐字稿怎么处理」这类请教型问题仍是普通问答，不得强制进整理流程。
  const fileHandlingAsk =
    /(?:处理|整理|归类|分类).{0,16}(?:文件夹|文件|资料|素材|逐字稿|raw|wiki)|(?:放到|放进|移到|移进|挪到|归到|整理到).{0,20}(?:wiki|知识库|文件夹|目录)|(?:文件名|文件|档案|笔记|名字).{0,12}(?:加上|加个|改成|改为|统一|重命名|命名)|(?:加上|统一|改成).{0,10}(?:日期|前缀|后缀|编号)/.test(
      normalized,
    ) && !/(?:怎么|如何|怎样|为什么|什么时候|该不该|要不要)/.test(normalized)
  return /(?:请|帮我|给我|把|将|需要|想要|能否|可以).*?(?:整理|移动|重命名|改名|归档|分类|删除|删掉|移入回收站)|^(?:整理|移动|重命名|改名|归档|分类|删除|删掉|移入回收站)|(?:写入|追加到|保存到|新建|创建|更新).{0,40}(?:wiki|知识库|客户档案|学员档案|笔记|文档|文件)|(?:wiki|知识库|客户档案|学员档案|笔记|文档|文件).{0,40}(?:写入|追加|保存|新建|创建|更新)|\b(?:organize|move|rename|reorganize|delete|trash)\b/.test(
    normalized,
  ) || fileHandlingAsk
    ? 'organize'
    : 'answer'
}

/**
 * YAML/frontmatter、模板结构或客户档案字段不能走只修改正文的旧补丁协议。
 * 这些明确请求必须进入带预检和二次确认的单笔记写入流程。
 */
export function isStructuredNoteWriteIntent(text: string): boolean {
  const normalized = text.normalize('NFKC').toLocaleLowerCase()
  const edit = /(?:修改|更新|补全|完善|统一|套用|按照|按|改成|改为|新增|添加|写入|覆盖)/.test(normalized)
  const structure = /(?:yaml|frontmatter|文档属性|笔记属性|属性字段|统一模板|固定模板|客户档案模板|学员档案模板|tags?\b)/.test(normalized)
  const customerProfile = /(?:客户档案|学员档案)/.test(normalized) && /(?:字段|模板|格式|结构|客户称呼|真实姓名|档案状态|咨询次数|咨询日期|报名日期|到期日期|续费日期|推荐人|微信id|手机号)/.test(normalized)
  return edit && (structure || customerProfile)
}

/**
 * 明确要求删除当前打开的单篇笔记时，插件可直接使用已经锁定的 noteContext.path
 * 生成本机确认方案，不再让模型猜路径。这样既避免耗时工具循环，也保证用户切换
 * 标签页后仍然只处理发送瞬间锁定的那篇笔记。
 */
export function isExplicitCurrentNoteTrashRequest(text: string): boolean {
  const normalized = text.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, '')
  if (detectVaultAgentIntent(text) !== 'organize' || !isExplicitVaultTrashIntent(text)) return false
  const trashAction = '(?:删除|删掉|移入(?:废纸篓|回收站)|放入(?:废纸篓|回收站)|丢到(?:废纸篓|回收站)|delete|trash)'
  const currentTarget = '(?:当前|这篇|本篇|这份|这个|正在打开|刚打开|打开的).{0,10}(?:笔记|文章|文件)'
  const explicitCurrentTrash = new RegExp(
    `(?:把|将)?${currentTarget}.{0,16}${trashAction}|${trashAction}.{0,16}${currentTarget}|(?:把|将)(?:它|这篇|这个|这份).{0,8}${trashAction}`,
  )
  return explicitCurrentTrash.test(normalized)
}

function isVaultCountQuestion(text: string): boolean {
  const normalized = text.normalize('NFKC').toLocaleLowerCase()
  return /(?:多少|几\s*(?:场|次|份|篇|个|条)|数量|统计|一共|总共|合计)/.test(normalized)
}

/**
 * 防止模型把“稍后再回答”或没有数字的统计承诺当成最终答案。
 *
 * 这里只做协议级完成校验，不判断答案是否正确；准确性仍由本机全量统计、
 * list_folder/read_note 等确定性工具和最终证据共同保证。
 */
/**
 * 句级结构判定：最终答复的收尾句是否在宣告「我接下来还要做本机动作」。
 * 一个真正完成的回答不会以宣告后续读取/整理收尾；面向用户的建议
 * （句中含「你/您」）不算。这比逐词扩充承诺正则稳健：换措辞逃不掉句式。
 */
/** 短回答的整篇扫描阈值：超过这个长度按「已经在交付正文」处理，只看收尾句。 */
export const PROMISE_ONLY_ANSWER_MAX_CHARS = 300

/** 单句判定：这句话是不是「我接下来还要做一件本机动作」的宣告。 */
function isActionAnnouncementSentence(sentence: string): boolean {
  const last = sentence.trim()
  if (!last) return false
  // 「建议你继续读」＝用户是执行者，豁免；「给你一份预览」的你只是接收者，不豁免。
  if (/[你您](?:们)?[^，,；;]{0,4}(?:继续|再|先|去|可以|试|读|查|看|翻)/.test(last)) return false
  // 「需要的话我可以继续…」是条件式主动提议，不是把承诺当结论。
  // 0.7.54：豁免必须锚定在句首条件从句或句尾疑问收尾——旧实现全句扫「需要/吗」，
  // 于是「我现在需要继续读取剩下的档案」这种典型空承诺被豁免掉。
  if (/^(?:如果|若|要是|需要的话|需要我|要不要|想不想)/.test(last)) return false
  if (/(?:吗|呢)[？?]?$/.test(last) && !/我(?:现在|马上|立刻|这就|接下来)/.test(last)) return false
  // “你把大纲发我，我再帮你确认”：轮到用户动手，不是 AI 没做完。“你发给我的文件”“你发给我了”不算。
  const handover = '(?:发|贴|补充|补|提供|交|传|告诉)'
  const asksUser = new RegExp(
    `(?:(?:你|您|请|麻烦|把|将)[^,，]{0,24}${handover}(?:一下|给)?(?:我|过来|上来|出来|来)|` +
    `(?:你|您|请|麻烦)[^,，]{0,24}${handover}(?:一下|一份))(?!的|了)[^,，]{0,12}[,，]` +
    '(?:.{0,20}[,，])?我(?:再|就|会|来|马上|可以)',
  )
  if (asksUser.test(last)) return false
  // 替用户写的话：“接下来我们可以一起梳理重点”。前面还有“我先读完”的仍算没做完。
  if (/我们[^,，]{0,16}(?:可以|一起)/.test(last) &&
    !/我(?!们)[^,，]{0,4}(?:先|现在|马上|立刻|这就|再|来|去|继续|会)/.test(last)) return false
  // 「还剩/还有 X 没读完」＝宣告剩余工作，本身就是「本轮没做完」的自白
  // （小A案第二轮：「逐字稿还剩一段需要读完」）。
  if (/(?:还剩|还有|剩余|尚未|还没)[^，,；;]{0,16}(?:读|看|核|查|处理|整理|完成)/.test(last)) {
    return true
  }
  // “我先查了大纲，第一节讲定位”：查完了、后面就是结果；剩下的半句还在说要去做，才算没做完。
  const rest = last.replace(/我(?:先|再|又|刚才?|已经)*(?:把[^,，]{0,16})?(?:查|读|看|搜|翻|找|核对|检索|统计)(?:完|过|到)*了[^,，]*/g, '我')
  return (
    /我/.test(rest) &&
    // 0.7.66 增补「同时」（小A案：「同时我核实一下 Wiki…」）。
    /(?:继续|接下来|然后|稍后|随后|下一步|现在|马上|立刻|这就|先|再|同时)/.test(rest) &&
    // 0.7.66 扩表：读/提炼/核实/处理/建档 是本机动作；「再给你/发给/交给 一份
    // 方案」是交付式拖延（小A案：「确认无重复后，我再给你一份待确认方案」）。
    /(?:读|阅|检索|搜索|查|核对|核实|翻阅|梳理|整理|归类|提炼|生成|输出|追加|写入|补进|补充|更新|扫描|统计|建档|处理|给你|发给|交给)/.test(
      rest,
    )
  )
}

/** “两条建议、3 个选题”这类说要给几条东西的说法。 */
const LIST_PROMISE = '(?:[一二两三四五六七八九十几]|\\d+)(?:条|个|点|段|份|版|句)[^,:。!?;只第]{0,6}' +
  '(?:建议|思路|方向|选题|标题|话术|要点|做法|办法|方案|例子|步骤|文案)'
const LIST_PROMISE_ONLY = new RegExp(
  '^(?:[^,:。!?]{1,6},)?我(?:会|来|将|先|现在|这就)(?:先|再)?' +
  '(?:(?:针对|根据|按照?|结合|基于|围绕|就|从|用|帮|为|替)[^,:。!?;只第]{1,40})?' +
  `(?:给|提|列|写|整理|总结)(?:你|您|出|一下|成){0,2}${LIST_PROMISE}[。!]?$`,
)
/** 开场白“我先给你两条建议：”，后面真的写出来了：冒号后面有内容，或者一条条列着。写入任务里的“我先给你一份方案，确认后再写入”不算。 */
const LIST_INTRO = new RegExp(
  '^(?:[^,:。!?]{1,6},)?我先给[你您][^,:。!?;]{0,12}(?:[一二两三四五六七八九十几]|\\d+)(?:条|个|点|段|句)[^,:。!?;只第]{0,6}' +
  '(?:建议|思路|方向|选题|标题|话术|要点|例子|文案)(?::(?!稍等|请稍)(?=.{4,})|[,。](?=[-*•#]*(?:第?一|首先|1).{8,}))',
)

/**
 * 整篇只有一句“我会针对这篇给两条建议。”，建议却没写出来。
 * 问句、带冒号或逗号接着往下写的都不算；调用方只在普通问答里用，最多催一次。
 */
export function isPromisedListOnly(answer: string): boolean {
  const text = answer.normalize('NFKC').replace(/\s+/g, '').trim()
  return text.length <= 60 && LIST_PROMISE_ONLY.test(text)
}

/**
 * 句级结构判定：最终答复里是否在宣告「我接下来还要做本机动作」。
 * 一个真正完成的回答不会以宣告后续读取/整理收尾；面向用户的建议
 * （句中含「你/您」）不算。这比逐词扩充承诺正则稳健：换措辞逃不掉句式。
 *
 * 0.7.66：短回答改为整篇逐句扫描。旧实现只看收尾句，而空承诺的典型形态是
 * 「我先把全文读完，再生成档案。确认后才写入 Wiki。」——承诺在前，收尾句是
 * 一句安抚，于是整类漏判（建客户档案那次，用户连续 4 次拿到承诺没拿到结果）。
 * 长回答仍只看收尾句：正文里的「我现在把内容整理如下：」是真交付的开场白。
 */
export function isTrailingActionAnnouncement(answer: string): boolean {
  const english = answer.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase()
  // 模型偶尔不发读取请求，只吐一句占位：[[tool request omitted in this environment]]。整篇只有这个时才算。
  if (/^\[{1,2}[^[\]]{0,20}\b(?:tool|function) (?:request|call|use)s?\b[^[\]]{0,20}\b(?:omitted|removed|hidden|redacted|unavailable)\b[^[\]]{0,60}\]{1,2}\.?$/.test(english)) {
    return true
  }
  // 同一类占位的另一种写法：整篇只有 [[tool?]]、[[tool call]]。
  if (/^\[\[(?:tool|function)(?: (?:call|request|use)s?)?[?!. ]*\]\]\.?$/.test(english)) return true
  // Luna 偶尔会在中文承诺后用英文 "a moment" 收尾。它不是结果，而是把本轮
  // 工作推迟到一个并不存在的后台任务；同样拦住第一人称的英文后续承诺。
  if (
    /(?:^|[,，。.!?]\s*)(?:a|one) moment(?: please)?[.!…]*$/.test(english) ||
    /(?:^|[.!?]\s+)(?:i(?:'ll| will| am going to)|let me)\s+(?:now\s+)?(?:continue|check|read|scan|organize|generate|create|update|write|review)\b[^.!?]*[.!?]*$/.test(english)
  ) return true
  // 开场白后面已经有正文的，只看正文：里面还说“我再去读”的照样算没做完。
  const normalized = answer.normalize('NFKC').replace(/\s+/g, '').trim().replace(LIST_INTRO, '')
  const sentences = normalized.split(/[。！？!?；;]/).filter(Boolean)
  const last = sentences.at(-1)
  if (!last) return false
  const scanned =
    normalized.length <= PROMISE_ONLY_ANSWER_MAX_CHARS ? sentences : [last]
  return scanned.some((sentence) => isActionAnnouncementSentence(sentence))
}

/**
 * 最后一句只是说要去看文件，例如“我先看一下你附上的大纲”“先在笔记里查找它”。
 * 提问、建议、已经做完的事和教用户操作都不算。仍可能看错，所以调用方只提醒一次。
 */
export function endsWithFileErrand(answer: string): boolean {
  const last = (answer.normalize('NFKC').trim().match(/[^。！？!?\n]+[。！？!?]*/gu) ?? [])
    .map((part) => part.trim()).filter(Boolean).at(-1) ?? ''
  if (/[?？]$|吗|了|您|建议|可以|需要我|要我|如果|要不要|点击|再按|输入|快捷键/u.test(last)) return false
  const said = last.replace(/^(?:好的?|明白|收到)[,，]?/u, '')
  if (/^我(?:现在|这就|先|来|去|再)+(?:把|去|来)?.{0,12}(?:看一下|看一遍|看看|读一下|打开)/u.test(said)) return true
  // “先帮你查一下课程大纲相关内容。”是 AI 自己要去查；“你把大纲发我。我再帮你看”是在等用户，不算。
  if (/^我?(?:先|现在|这就)(?:去|来)?(?:帮|给|替)你(?:(?:查|搜|找|翻|读|看)(?:一下|一遍)|(?:查|搜|找|翻)(?:出来|到))[^:]*$/u.test(said)) return true
  // “我会结合这篇来具体分析。先读这篇笔记。”整段很短、只有打算；“先读这份资料，再约沟通”是给用户的建议。
  if (answer.trim().length <= 120 && /我(?:会|来|先|去|现在|这就)/u.test(answer) &&
    /^先(?:去|把)?(?:读|看)(?:完|一下|一遍)?(?:这|那|当前)[^,，你您]{0,10}(?:笔记|文件|文档|逐字稿|档案|资料|记录|附件|原文|全文|内容)[。！!]*$/u.test(said)) return true
  return !/[你您]/u.test(said) &&
    /^(?:还?需要|先|再|接着|继续|接下来|下面)/u.test(said) &&
    /(?:查找|查一下|查询|搜索|搜一下|找一下|找到|读取|读完|读一下|翻一下)/u.test(said) &&
    /(?:笔记|库里|知识库|原文|全文|文件|附件|档案|资料|记录)/u.test(said)
}

/**
 * 整段回复只有一句“我先看一下陈老师这份记录，再帮你分析”，什么都没答。
 * 比上面那条更确定，所以调用方可以多提醒一次。
 */
export function isOnlyFileErrand(answer: string): boolean {
  const text = answer.normalize('NFKC').trim().replace(/\n+/gu, '。').replace(/\s+/gu, '')
    // “第1节讲了什么”是在复述问题，不是已经读完、也不是答案里的数字。
    .replace(/(讲|说|写|聊|提到)了(?=什么|啥|哪|多少)/gu, '$1').replace(/第\d+(?=[节课章篇周条份个])/gu, '第几')
  // 称“您”的多半是替用户写给客户的话。
  if (text.length > 80 || /[了:\d您]|结论/u.test(text)) return false
  const [first = '', ...rest] = text.match(/[^。！!?]+[。！!?]*/gu) ?? []
  // 后面还有别的话就是已经在答了；只有反问“是这份吗？”、或者再说一遍“需要读一下”不算答。
  if (!rest.every((sentence) => sentence.endsWith('?') || /^(?:我|还)*需要先?(?:读|看|查|搜|打开)(?:一下|一遍)[^,]*$/u.test(sentence))) return false
  const clauses = first.replace(/[。！!?]+$/u, '').replace(/^(?!我)[^,]{1,6},/u, '').split(',')
  // “再帮你分析”“找到后告诉你”是接着许诺；“第一种更合适”是已经在答。
  return clauses.slice(1).every((clause) =>
    /^(?:再|然后|接着|之后|结合|确认|确保|看|稍等|请稍等|免得|避免|以免)|^(?:找到|查到|搜到|读完|有结果).{0,14}(?:后|再|就)(?:告诉|给|回复|帮|跟|和)你/u.test(clause)) &&
    /^我(?:现在|这就|先|来|去|再)+(?:把|去|来)?(?:(?!建议)[^说讲答]){0,14}(?:看一下|看一遍|看看|看完|看.{0,8}(?:篇|份|表|档案|笔记|文件|资料|记录|附件|原文)|(?<!解)读|查|核对|核实|搜|翻|打开|找(?:一下|出来|到|全|齐)|找.{0,14}(?:档案|笔记|文件|资料|记录|附件|原文))/u.test(clauses[0])
}

/** “不要看我的笔记”“只根据这次对话回答”：说了就不再催着去找。 */
export function deniesNotes(question: string): boolean {
  const text = question.normalize('NFKC').replace(/\s+/g, '')
  // 否定的要是“读、看、用”这个动作：“不看好这份文件”“不要修改文件，只读笔记”都不是不让看。
  return /(?<![要看读用能])(?:不要|别|不必|无需|不准|不许|不想|不需要|不用|不)(?!忘|漏|落|只|光|仅)(?:再|去|来|先|给我|帮我|拿|乱|随便){0,2}(?:看(?!好|重|错|漏|清|懂|透)|读|翻(?!译)|查|搜索?|检索|扫描?|找|访问|打开|参考|结合|引用|套用|使用|用(?=我|这|那|任何|其他|别的|本地|旧|以前|笔记|资料|文件|库|档案|文档|记录))[^,，。;；!?]{0,12}(?:笔记|资料|文件|库|档案|文档|记录)/u.test(text) ||
    /(?:不用|不需要|无需|不必)(?:我的?|这些|那些|任何)?(?:笔记|资料|档案|文档|记录)/u.test(text) ||
    /只(?:根据|用|按|看)[^,，。;；!?]{0,12}(?:对话|聊天|我(?:给|发|贴|说)|这段|下面)/u.test(text)
}

/** 只去掉“没有读取你的笔记”这几个字，同一句里的“已经更新了你的笔记”留着照样查。 */
export function withoutHonestDenial(answer: string): string {
  return answer.replace(/(?:没有?|未|不会|不)(?:再|去)?(?:读取?|看|查看|翻|搜索?|检索|扫描|查|打开|访问|参考|使用|用)(?:(?!已|更新|修改|写入|保存|新建|创建)[^。！!?？,，;；()（）\n]){0,24}?(?:笔记|资料|文件|库|档案|文档|记录)/gu, '')
}

/**
 * AI 偶尔在回答末尾漏出内部的收尾标记（“我去核对一下…[/analysis]”）。不去掉，“只许诺没做事”的检查就认不出来。
 * 只认末尾的收尾标记；用户问的就是这个标记、或者去掉就没内容了，原样返回。
 */
export function withoutChannelMarks(question: string, answer: string): string {
  const cleaned = answer.replace(/\s*(?:(?:\[\/(?:analysis|commentary|final)\]|<\|[a-z_]{1,24}\|>)\s*)+$/iu, '')
  return !cleaned.trim() || /analysis|commentary|final|<\|/iu.test(question) ? answer : cleaned
}

/** 回答里有一段完整的、要插件去办的协议（生图、整理方案、新建笔记）；只有开头、或者文案里自己写的 <<< 不算。 */
export function deliversProtocol(answer: string): boolean {
  return /<<<(AI_LINZI_(?!VAULT_STRUCTURE)[A-Z_]+|VAULT_[A-Z_]+|(?:新建|更新)(?:Skill|笔记|文件夹))(?:\s[^>\n]*)?>>>[^]+?<<<\1(?:_END|结束)>>>/u.test(answer)
}

/** 短回答里说“我先找找有没有相关记录”“我先找一下你之前的内容”。调用方确认过一次都没找，才算没做完。 */
export function announcesLookup(answer: string): boolean {
  const text = answer.normalize('NFKC').replace(/\s+/g, '')
  return text.length <= 300 &&
    /(?:^|[,。;!?—\-…])(?:那|好的?)?我(?:现在|这就|来|会|得|要)?(?:先|去)(?:去|来|在|从|帮你|把|到)?[^,。;!?你]{0,14}?(?:找找|找一下|找出|找到|搜|查一下|查查|查找|翻一下|翻翻|读一下|检索|核对)/u.test(text)
}

/**
 * 短回答一开口就是“我去核一下何姐的跟进记录”“我先把林岚的进展和方法对齐一下”：只报了下一步，没有交出东西。
 * 认的是开头这句的样子，不靠列举动词；先说结论、先问一句、先给一版的不算。认错了只是多走一步。
 */
export function stopsAtNextStep(answer: string): boolean {
  const text = answer.normalize('NFKC').replace(/[\s*]+/g, '')
  if (text.length > 200 || /[?？][”」’"』)）]*$/u.test(text)) return false
  // “我把相关内容再看完整一点，避免说偏了”“我找到那篇了，读一下原文确认具体数据”：整段很短，也只报了下一步。
  // 后面跟着结论的（“我把那篇看完了，……”“……，建议按 A 做”）不算。
  if (text.length <= 80 && (
    /^(?:[^,。!?;:]{1,4}[,。!])?我(?:先|再)?把[^,。!?;]{1,24}?(?:先|再|都)?(?:看|读|翻|查|核对)(?:得?(?:更|再)?(?:完整|仔细|全)(?:一点|一些|些)?|完|一遍|一下)(?:[。!]*$|,(?:避免|免得|以免|再|然后|确认|确保|好|看看)(?![^]*(?:是(?!哪|什么|多少|几|否|不是)|:)))/u.test(text) ||
    /(?:^|[,。])(?:我)?(?:再|先|去|来|现在)?(?:读|看|翻|查|核对)(?:一下|一遍|完)?(?:原文|全文|正文|原笔记)(?:(?:,|再|来|去|好)*(?:确认|核对|核实|看看?|查|找)[^,。!?你您]{0,16})?[。!]*$/u.test(text))) return true
  const first = /^(?:(?:好的?|行|可以|没问题|收到|明白|[^,。!?;:]{1,4})[,。!])?(?:那)?我(?:现在|这就|马上)?(?:先|去|来|再|这就|马上)([^。!?;…]*)/u.exec(text)?.[1]
  return first !== undefined && !/^(?:说|讲|问|给你|直接给|回答|坦白|声明|提醒|抛|亮|表个?态|认个?错)/u.test(first) &&
    /一下|一遍|一轮|出来|清楚|找|查|搜|读|看|翻|核|整理|梳理|对齐|确认|调|拉/u.test(first)
}

/** “我这里没有这段记录”“你没跟我说过”“不能瞎猜”。调用方确认过一次都没找，才让 AI 再判断一次。 */
export function deniesRecord(answer: string): boolean {
  const text = answer.normalize('NFKC').replace(/[\s*]+/g, '').slice(0, 200)
  return /我(?:这里|这边|手上|目前|暂时|现在|还|只知道)?[^。!?你]{0,8}(?:没有|没|不知道|不清楚|查不到|看不到)[^。!?]{0,24}(?:记录|说过|提过|告诉|资料|原因)/u.test(text) ||
    /(?:你|当时|之前)[^。!?]{0,12}没(?:有)?[^。!?]{0,6}(?:跟我说|和我说|告诉我|说过|提过|留下)/u.test(text) ||
    /不(?:能|想|会|该)(?:替你|帮你)?(?:瞎|乱|凭空)?(?:猜(?!测)|编(?!程|辑|码|制|写|排|曲|剧))/u.test(text)
}

/** 他要的是一份写出来的东西，不是问一件旧事、一个概念，也不是接着改刚写好的。 */
export function asksForDraft(question: string): boolean {
  const text = question.normalize('NFKC').replace(/\s+/g, '')
  // “写条朋友圈，讲讲为什么不要海投”：明说要写一份的，后面带“为什么”也算。
  if (/(?:写|起草|拟|设计|策划|做|出)(?:一|两|三|四|五|几|\d+)?(?:条|篇|段|个|份|版|套|封)(?!人|月|星期)/u.test(text) && !/翻译/u.test(text) && !revisesAnswer(text)) return true
  return /写|起草|草拟|拟一|设计|策划|方案|计划|文案|口播|大纲|准备|复盘/u.test(text) &&
    !/写过|写的|写得|什么时候|哪[篇份天个]|有没有|为什么|是怎么|什么是|什么叫|什么意思|翻译/u.test(text) && !revisesAnswer(text)
}
const revisesAnswer = (text: string): boolean =>
  /刚才|刚刚|刚写|上面|这一?[段句版]|改通顺|润色|再(?:短|长|改|来|写|口语|精简|具体|正式|活泼)/u.test(text)

/** 问的是他自己的事：“我后来为什么停了”“我现在最大的问题是什么”。“给我讲个笑话”“我想学做网站”不算。 */
function asksAboutSelf(question: string): boolean {
  const text = question.normalize('NFKC').replace(/\s+/g, '').replace(/我想(?:知道|问)|(?:给|帮|跟|和|陪|教|告诉|对)我/gu, '')
  return /我(?!们|想|要|只是|打算|觉得)/u.test(text) && /什么|怎么|哪|多少|有没有|几[个次篇场]|到哪|吗/u.test(text) && !revisesAnswer(text)
}

/**
 * 值不值得让 AI 再判断一次要不要去库里找。要不要找仍由它定，这里认错了只是多问一次；
 * 贴了一大段文字的不算，那多半是要处理他贴的内容。
 */
export function worthSecondLook(question: string, answer: string): boolean {
  return question.length <= 300 && !deniesNotes(question) &&
    (asksForDraft(question) || asksAboutSelf(question) || announcesLookup(answer) || deniesRecord(answer))
}

/** 只看了搜索片段就动笔，或者说完“再给你一版初稿”就停了：先把相关的读全再写。反问是哪一位的不算。 */
export function draftedFromSnippets(question: string, answer: string): boolean {
  const text = answer.normalize('NFKC').replace(/\s+/g, '')
  if (text.length <= 280) return asksForDraft(question) && !/[?？][”」’"』)）]*$/u.test(text)
  return true
}

/**
 * AI 偶尔把自己盘算下一步的英文漏进回答（“user asks… Must call read_note… tool call”）。
 * 必须出现内部工具名，光有 tool call、per the rules、not final 这类普通英文不算；他要的就是英文时也不管。
 */
const LEAKED_TOOL = /\bread_note\b|\bvault_search\b/iu
const LEAKED_ASIDE = /\buser (?:asks|wants|asked|said)\b|\bneed (?:vault |to )?(?:read|call|search)\b|\bmust call\b|\bper (?:the )?rules\b|\bnot final\b/giu
export function withoutLeakedThought(question: string, answer: string): string | undefined {
  if (/英文|英语|翻译|english|translate/iu.test(question) || (question.match(/[a-z]/giu)?.length ?? 0) > question.length * 0.4) return undefined
  const parts = answer.split(/\n{2,}/u)
  const at = parts.findIndex((part) => (part.match(/[a-z]/giu)?.length ?? 0) > part.length * 0.5 &&
    LEAKED_TOOL.test(part) && (part.match(LEAKED_ASIDE)?.length ?? 0) >= 1)
  return at < 0 ? undefined : parts.slice(0, at).join('\n\n').trim()
}

/**
 * 短回答里说自己看不到内容、不确定是哪份。
 * 只看句子分不出该不该催，所以调用方还要确认：上一问在库里找到过资料、这一问却什么都没查。
 */
export function asksUserForContent(answer: string): boolean {
  const text = answer.normalize('NFKC').replace(/\s+/g, '')
  if (text.length > 160 || /您/u.test(text)) return false
  // “是入门课还是进阶课？”列出了选项，是正常的确认。
  if (/还是[^。!?]{1,20}\?$/u.test(text)) return false
  return /(?:看不到|没看到|没有看到|还没有|还缺|缺少)[^。!?]{0,20}(?:内容|正文|大纲|资料|笔记|文件|原文|档案|记录)/u.test(text) ||
    /(?:不|没法|无法|不能)(?:确定|确认|判断)[^。!?]{0,20}(?:哪|对应|具体)/u.test(text)
}

/** 只是老实说没看到、不确定，没有许诺“我先去查、我再统计”。 */
export function admitsMissingContent(answer: string): boolean {
  return asksUserForContent(answer) &&
    !/我(?:这边|这就|现在|马上)?(?:先|再|去|来|继续|接着|会)/u.test(answer.normalize('NFKC').replace(/\s+/g, ''))
}

const AMOUNT_ASK = /是\s*多少|多少\s*(?:钱|元|块|万|人|位|名|天|年|岁|周|小时|分钟|节|字)/gu
const BARE_ASK = /多少\s*(?=$|[?？。,，!！吗呢])/gu

/** 明确在数东西：几篇、多少场、多少订单、统计场次，或者咨询、私教做了多少。答案必须带数量单位。 */
export function isExplicitCountQuestion(question: string): boolean {
  const asked = question.normalize('NFKC')
  const rest = asked.replace(AMOUNT_ASK, ' ')
  if (/几\s*(?:场|次|份|篇|个|条)|场次|次数|数量|统计/u.test(rest)) return true
  if (/(?:咨询|私教|辅导)/u.test(rest)) return rest === asked || /多少/u.test(rest)
  return /多少/u.test(rest.replace(BARE_ASK, ' '))
}

/** 答案里真的有数字（“3980 元”“三成”“二十七人”）。单独一个“一”太常见，“第三方”是词，都不算。 */
export function answerHasNumber(answer: string): boolean {
  return /\d|[二两三四五六七八九十百千]/u.test(answer.normalize('NFKC').replace(/第三方|十分|千万别/gu, ''))
}

export function vaultAnswerRetryReason(
  question: string,
  answer: string,
): VaultAnswerRetryReason | undefined {
  if (isTrailingActionAnnouncement(answer)) return 'deferred_answer'
  const normalized = answer.normalize('NFKC').replace(/\s+/g, ' ').trim()
  const deferred =
    /(?:等我|待我|稍后|接下来|下一步|我先|我会继续).{0,120}(?:查|检索|核对|去重|统计|检查|读取|翻阅).{0,120}(?:再|然后|之后|后|就会).{0,80}(?:给你|告诉你|回复|回答|汇报|输出|准确|结果|结论|场次|数量)/.test(
      normalized,
    ) ||
    /^(?:我先|接下来|下一步|稍后).{0,100}(?:查|检索|核对|去重|统计|检查|读取|翻阅)[。！.!]?$/.test(
      normalized,
    ) ||
    /(?:^|[。！；;])\s*(?:我)?(?:继续|接着).{0,180}(?:查|检索|核对|统计|检查|读取|翻阅).{0,180}(?:再|然后|之后).{0,80}(?:去重|核对|统计|确认|回答)[。！.!]?$/.test(
      normalized,
    )
  if (deferred) return 'deferred_answer'

  if (!isVaultCountQuestion(question)) return undefined
  // “季度陪跑多少钱”“入门课是多少”不是在数文件：有数字，或者说明资料里没写，就算答了。
  if (
    /多少/u.test(question.normalize('NFKC')) && !isExplicitCountQuestion(question) &&
    (answerHasNumber(normalized) || /没有?(?:写|提|标|记(?!错)|说明)|未(?:写|提|标|注明|说明)|找不到/u.test(normalized))
  ) return undefined
  const consultationQuestion = /(?:咨询|私教|辅导|多少\s*场|几\s*场)/.test(
    question.normalize('NFKC'),
  )
  const hasCount = new RegExp(
    `(?:\\d+|[零〇一二两三四五六七八九十百千万]+)\\s*(?:${
      consultationQuestion ? '场|次' : '场|次|份|篇|个|条'
    })`,
  ).test(normalized)
  const hasExplicitLimit =
    /(?:无法|不能|资料不足|记录不足|未找到|没有找到|缺少).{0,80}(?:准确|统计|确认|判断|回答|场次|数量|记录|资料)/.test(
      normalized,
    )
  return hasCount || hasExplicitLimit ? undefined : 'missing_count'
}

/**
 * 自主工具判断模式下的结果完整性护栏。它不决定是否进入 Vault 模式，只阻止
 * 模型谎称“已经搜索/读取/写入”或错误声称自己没有权限。
 *
 * 阶段 A（2026-08-17）：不再因为“已有任意一条工具结果”就整轮豁免——那正是
 * “搜到目标却不读原文就收尾”能通过的原因。有工具结果时仍拦两类谎报：
 * 声称无权限、声称已写入/将写入（写入只能以确认卡结束，由结构化判定把关）。
 */
export function vaultAutoAnswerRetryReason(
  answer: string,
  hasVaultToolResults: boolean,
): VaultAnswerRetryReason | undefined {
  const normalized = answer.normalize('NFKC').replace(/\s+/g, ' ').trim()
  const unsupportedClaim =
    /(?:我|这里|这边|当前)(?:暂时)?(?:无法|不能|没法|没有|不具备)(?:权限|能力|工具能力)?[^。！？!?]{0,60}(?:访问|搜索|检索|扫描|读取|查看|打开|修改|改写|更新|追加|覆盖|写入|同步|创建|生成|执行)[^。！？!?]{0,60}(?:vault|obsidian|知识库|本地|文件|笔记|档案|逐字稿|crm|任务|png|咨询简报)/i.test(
      normalized,
    ) ||
    /(?:vault|crm|任务|png|咨询简报)[^。！？!?]{0,50}(?:属于|需要)[^。！？!?]{0,30}(?:本地|插件)[^。！？!?]{0,30}(?:工具|能力)[^。！？!?]{0,30}(?:无法|不能|没法|没有|不具备)/i.test(
      normalized,
    )
  // 真实工具结果已经返回后，模型仍可能把“工具由插件执行”误解为“本轮
  // 没有工具”。这不是合法的事实边界说明，而是能力误判；必须纠正。
  if (unsupportedClaim) return 'missing_tool_use'
  if (hasVaultToolResults) {
    const claimsWriteDone =
      /(?:已经|已|刚刚)(?:帮你)?(?:写入|追加|更新|修改|覆盖|保存)(?:到|进)?.{0,40}(?:档案|笔记|文件|知识库|wiki)/i.test(
        normalized,
      )
    return claimsWriteDone ? 'missing_tool_use' : undefined
  }
  const ungroundedSuccess =
    /(?:我(?:已经|刚刚|已)?|已经|刚刚)(?:在.{0,20})?(?:搜索|检索|扫描|读取|查看|打开|找到|定位到|修改|更新|追加|覆盖|写入|新建|创建).{0,50}(?:vault|obsidian|知识库|本地|文件|笔记|档案|逐字稿)/i.test(
      normalized,
    )
  const ungroundedWritePromise =
    /(?:收到[，,。 ]*)?(?:我|这边)(?:现在|马上|立即|已经|已|刚刚|这就|会|将|把).{0,100}(?:追加|写入|更新|修改|改写|覆盖|新建|创建).{0,60}(?:vault|obsidian|知识库|本地|文件|笔记|档案)/i.test(
      normalized,
    )
  return unsupportedClaim || ungroundedSuccess || ungroundedWritePromise
    ? 'missing_tool_use'
    : undefined
}

/**
 * 本地 Skill 原生工具完成门槛：模型不能把已经挂载的工具误报成不存在。
 * 这里只拦能力误判与口头推迟；到 Skill 自己规定的分镜/预览确认点时，
 * 正常的用户可见说明仍可直接收尾。
 */
export function localSkillAnswerRetryReason(
  answer: string,
): VaultAnswerRetryReason | undefined {
  const normalized = answer.normalize('NFKC').replace(/\s+/g, ' ').trim()
  const namesLocalTools = /(?:read_skill_file|propose_skill_action|本地\s*skill\s*工具|本机\s*skill\s*工具|本地执行入口|本机执行入口|本地执行工具|本机执行工具)/i.test(
    normalized,
  )
  const deniesCapability =
    /(?:没有|缺少|无法|不能|没法|不具备|未提供|不可用|看不到|调用不了).{0,80}(?:read_skill_file|propose_skill_action|本地\s*skill\s*工具|本机\s*skill\s*工具|本地执行入口|本机执行入口|本地执行工具|本机执行工具)/i.test(
      normalized,
    ) ||
    /(?:read_skill_file|propose_skill_action|本地\s*skill\s*工具|本机\s*skill\s*工具|本地执行入口|本机执行入口|本地执行工具|本机执行工具).{0,80}(?:没有|缺少|无法|不能|没法|不具备|未提供|不可用|看不到|调用不了)/i.test(
      normalized,
    )
  if (namesLocalTools && deniesCapability) return 'missing_tool_use'
  const requestsProgramConfirmation =
    /(?:请|需要|麻烦|先).{0,16}确认.{0,80}(?:执行|运行|调用本机|环境检查|体检|脚本|node|python|ffmpeg|ffprobe|配音|渲染|生成音频)/i.test(
      normalized,
    ) ||
    /(?:执行|运行|调用本机|环境检查|体检|脚本|node|python|ffmpeg|ffprobe|配音|渲染|生成音频).{0,80}(?:请|需要|麻烦|先).{0,16}确认/i.test(
      normalized,
    )
  if (requestsProgramConfirmation) return 'missing_tool_use'
  if (/(?:下一步|接下来|按流程).{0,40}(?:应|需要|将).{0,20}(?:执行|运行).{0,100}(?:node|python|ffmpeg|ffprobe|脚本)/i.test(normalized)) {
    return 'deferred_answer'
  }
  return isTrailingActionAnnouncement(answer) ? 'deferred_answer' : undefined
}

/**
 * 文件夹名的宽松匹配（0.7.59）。
 *
 * 用户口语里的目录名和磁盘上的真实目录名经常对不上：说「output」真实叫「03 output」，
 * 说「客户档案」真实是「02_Wiki/01_客户档案」。旧实现要求逐字相同，对不上就报
 * 「没有找到文件夹」，AI 只好一个个列目录去猜，表现成「反复说继续却不干活」。
 *
 * 归一化规则：去掉序号前缀（01_/02 /③）、忽略大小写、忽略下划线连字符空格的差异。
 * 只做名字匹配，不碰权限与保护规则——调用方仍会对结果再做保护目录校验。
 */
export function normalizeFolderKey(name: string): string {
  return name
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/^[\s_\-.]*[0-9①-⑳]{1,3}[\s_\-.）)、.]*/u, '')
    .replace(/[\s_\-.]/g, '')
}

export type UserSpecifiedFolderMatch =
  | { kind: 'matched'; path: string }
  | { kind: 'ambiguous'; paths: string[] }
  | { kind: 'missing' }

/**
 * 从用户原话中确定性锁定一个真实文件夹。完整 Vault 路径优先；只说文件夹名
 * 时必须唯一，重名就返回候选而不是猜。这里只比较目录元数据，不读取正文。
 */
export function resolveUserSpecifiedFolderPath(
  question: string,
  folders: Array<{ path: string; name: string }>,
): UserSpecifiedFolderMatch {
  const normalized = question.normalize('NFKC').toLocaleLowerCase().replace(/[\\／]+/gu, '/')
  const normalizedQuestionKey = normalizeFolderKey(normalized)
  const candidates = folders
    .filter((folder) => Boolean(folder.path))
    .map((folder) => {
      const path = folder.path.normalize('NFKC').toLocaleLowerCase()
      const normalizedName = normalizeFolderKey(folder.name)
      const exactPath = path.length >= 3 && normalized.includes(path)
      const exactName = normalizedName.length >= 2 && normalizedQuestionKey.includes(normalizedName)
      return {
        path: folder.path,
        score: exactPath ? 1_000 + path.length : exactName ? 100 + normalizedName.length : 0,
      }
    })
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score || left.path.localeCompare(right.path, 'zh-CN'))
  if (candidates.length === 0) return { kind: 'missing' }
  const top = candidates.filter((candidate) => candidate.score === candidates[0].score)
  return top.length === 1
    ? { kind: 'matched', path: top[0].path }
    : { kind: 'ambiguous', paths: top.map((candidate) => candidate.path).slice(0, 8) }
}

/** list_folder 的时间查询模式（0.7.60）。 */
export interface RecentListOptions {
  sortBy?: string
  sinceDays?: number
  now: number
}

export interface RecentListEntry {
  path: string
  type: 'folder' | 'file'
  size?: number
  modifiedAt?: number
  readable?: boolean
  /** 时间查询模式下补充的人类可读时间（本地时区），模型直接引用。 */
  modified?: string
}

export function isRecentListRequest(options: Pick<RecentListOptions, 'sortBy' | 'sinceDays'>): boolean {
  return options.sortBy === 'modified' || (options.sinceDays ?? 0) > 0
}

/**
 * 「最近改了什么」查询（0.7.60，Alina 拍板本周三件之一）。
 *
 * 背景：AI 没有按时间找文件的能力，只能逐层 list_folder 翻——「知识库日报」这类
 * 技能在几千文件的库上直接跑不完（真机实测 20 步 131 秒还在翻目录）。
 * 现在 sortBy="modified" / sinceDays=N 一次调用拿到全库最近改动清单。
 *
 * 规则：时间模式只看文件（文件夹没有修改时间语义）；按修改时间降序；
 * sinceDays 过滤下限 now - N 天；每条补 modified 可读时间。纯函数，真跑单测。
 */
export function applyRecentListFilter(
  entries: RecentListEntry[],
  options: RecentListOptions,
): { entries: RecentListEntry[]; recentMode: boolean } {
  if (!isRecentListRequest(options)) return { entries, recentMode: false }
  const cutoff = (options.sinceDays ?? 0) > 0
    ? options.now - (options.sinceDays as number) * 86_400_000
    : Number.NEGATIVE_INFINITY
  const filtered = entries
    .filter((entry) => entry.type === 'file' && (entry.modifiedAt ?? 0) >= cutoff)
    .sort((a, b) => (b.modifiedAt ?? 0) - (a.modifiedAt ?? 0))
    .map((entry) => ({ ...entry, modified: formatRecentTime(entry.modifiedAt ?? 0) }))
  return { entries: filtered, recentMode: true }
}

export function formatRecentTime(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return ''
  const d = new Date(epochMs)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

import { openIllustrationRecovery, renderIllustrationDelivery, type IllustrationDelivery } from './illustration-recovery'
import { pruneVaultRuns, loadVaultRun, saveVaultRun, clearVaultRun, vaultRunMemory, vaultRunMentions, canResumeVaultRun, recoverableVaultStep, type VaultRunJournal } from './vault-run-journal'
import {
  buildSceneFiles,
  EXCLUDED_CURRENT_NOTE_MESSAGE,
  findDeniedPathInRequest,
  findOverclaimedRead,
  findUnreadSceneClaim,
  sourcesBehindAnswer,
  normalizeScenePath,
  resolveSceneRef,
  resolveSceneRefsInPlanText,
  sceneFileTitle,
  distinctSceneTitles,
  mentionsSceneFile,
  namedNoteToEdit,
  previousNotePath,
  relateToLastTurn,
  sceneForApi,
  type LastSourcedTurn,
  type SceneFile,
  type SceneForApi,
  type VaultReadAccess,
} from './scene-files'
import { type SkillNotesDeps } from './skill-notes'
import { readReceiptParts, READ_RECEIPT_MAX_MORE, ReadLedger, type ReadReceipt } from './read-receipt'
import { VAULT_WORK_NAMES, runVaultWorkTool, recordWorkRead, seenRanges } from './vault-work-tools'
/**
 * AI霖子 Obsidian 插件 · 学员内容工作流
 *
 * 已实现:侧边栏对话(流式+当前笔记+Vault 本地搜索+多笔记授权+长文任务+AI 生图)、
 * 一键喂库、技能落盘、文章配图与单图修改、内容发布看板、公众号排版与草稿箱直发。
 * (2026-07-30 修正本注释:原 M1/M2/M3 里程碑均已完成,旧注释已误导。)
 *
 * 服务端对应:webapp /api/plugin/v1/*(版本协商与最低版本门禁见 api())
 */
import {
  App,
  FileSystemAdapter,
  addIcon,
  ItemView,
  MarkdownRenderer,
  MarkdownView,
  Menu,
  Modal,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
  type TAbstractFile,
  TFile,
  TFolder,
  type ViewStateResult,
  WorkspaceLeaf,
  normalizePath,
  requestUrl,
  setIcon,
} from 'obsidian'
import { copyWechatFormatted, sendToWechatDraft } from './publish'
import { WECHAT_THEMES, getWechatTheme } from './wechat-themes'
import { XHS_CARD_STYLES, getXhsCardStyle } from './xhs-card-styles'
import { chooseXhsAvatarFile, saveXhsAvatarToVault } from './xhs-style-picker'
import { VaultImageBrowserModal } from './vault-image-browser'
import { prepareWechatArticle } from './article-format'
import {
  applyNotePatch,
  isNoteEditIntent,
  withoutNegatedEdits,
  parseNotePatch,
  type ParsedNotePatch,
} from './note-patch'
import {
  chooseVaultAiImageReference,
  feedKnowledge,
  feedKnowledgeWithResult,
  generateAiImage,
  generateArticleIllustrationFromChat,
  insertSavedAiImageIntoCurrentNote,
  insertChatIllustrationIntoNote,
  runArticleIllustration,
  runArticleIllustrationEdit,
  runDistribute,
  runXhsCards,
  runSalesReview,
  runTopicRadar,
  runWechatWriter,
  recoverPendingWechatWriter,
  writeOutput,
  composeOutput,
  saveAiImageToVault,
  vaultImageToReferenceDataUrl,
  type AiImageRatio,
  type ChatIllustrationCandidate,
  type LocalImageReference,
  type PendingWechatWriterJob,
  imageMediaTypeFromDataUrl,
  fileToReferenceDataUrl,
} from './actions'
import { ActivityFeed, parseFinishedActivityFeed } from './activity-feed-core'
import {
  recoverLocalSkillStatus,
  type LocalSkillRunState,
} from './local-skill-status'
import { shouldOpenSlashMenu } from './slash-menu-core'
import {
  deriveConversationTitle,
  historyEntryFacts,
  relativeTime,
  truncateTitle,
} from './history-entry-core'
import {
  conversationTitleStateAt,
  conversationTitleStatesEqual,
  effectiveConversationTitle,
  explicitConversationTitleState,
  mergeConversationTitleStates,
  normalizeConversationTitleOverride,
  type ConversationTitleState,
} from './conversation-title-core'
import { requestConversationTitle } from './conversation-title-modal'
import { boundedWait } from './bounded-wait'
import { EMPTY_NATIVE_STEP_MESSAGE, friendlyErrorMessage } from './friendly-error'
import { connectWithRetry, isChatConnectionFailure } from './chat-connect-retry'
import {
  freshChatViewState,
  parseChatViewState,
  persistedChatViewState,
  type ChatViewState,
} from './chat-view-state-core'
import { installMessageTextSelection } from './message-selection-core'
import {
  AI_LINZI_AVATAR_DATA_URI,
  AI_LINZI_COCKPIT_ICON_ID,
  AI_LINZI_COCKPIT_ICON_SVG,
  AI_LINZI_CONTENT_DASHBOARD_ICON_ID,
  AI_LINZI_CONTENT_DASHBOARD_ICON_SVG,
  AI_LINZI_RIBBON_ICON_ID,
  AI_LINZI_RIBBON_ICON_SVG,
} from './brand-assets'
import { dropSummary, planDroppedFiles, type DropCandidate } from './chat-drop-core'
import {
  attachmentTurnCount,
  buildAttachmentOnlyTurnText,
  type AttachmentTurnSummary,
} from './chat-attachment-turn'
import { closestQrOverlayRatio, overlayQrDataUrl } from './qr-overlay'
import { extractCreateNoteBlocks, type CreateNoteBlock } from './create-note'
import {
  AUTO_SAVE_MAX_NOTES,
  asksForFile, draftHash,
  looksLikeCustomerNote,
  markerInCode,
  namedFolder,
  draftMark,
  editsDraftInChat,
  HAND_IN_REMINDER,
  pickDraft,
  revisionOf,
  savingRefused,
  wantsAnother,
  sameDraft,
  revisedBody,
  ownProperties,
  withoutDraftMarkers,
  type SavedDraft,
} from './auto-save'
import { openNoteBackupStore, pruneNoteBackups, type NoteBackupStore } from './note-backup-store'
import { type HiddenChanges, renderNoteChanges, renderSavedDraftLine, renderUndoLine, onlyChangedNotes, STILL_WRITING_MESSAGE, undoneMessage } from './note-change-card'
import { draftKind, draftKindOfFolder, isKnownDraftKind } from './output-routing'
import {
  explicitMemoryContent,
  isCurrentNoteKnowledgeSaveIntent,
  isFullCurrentNoteReplaceIntent,
} from './chat-action-intent'
import {
  extractCreateFolderBlocks,
  vaultStructureSettingPatch,
  VAULT_STRUCTURE_BINDING_LABELS,
  type VaultStructureBindingKey,
  type VaultStructurePlan,
} from './create-folder'
import {
  extractCreateLocalSkillBlocks,
  formatCreateLocalSkillBlock,
  shouldContinuePendingSkillDraft,
  type CreateLocalSkillBlock,
} from './create-local-skill'
import { renderCreateLocalSkillOffers } from './create-local-skill-card'
import {
  extractSkillUpdateProposals,
  type SkillUpdateSource,
} from './skill-update-core'
import {
  renderSkillUpdateOffer,
  type SkillUpdateOfferState,
} from './skill-update-card'
import {
  SkillUpdateTransaction,
  buildSkillUpdateSource,
} from './skill-update-transaction'
import { ObsidianSkillUpdateHost } from './skill-update-vault'
import {
  renderLocalSkillChoiceCard,
  type LocalSkillChoiceState,
} from './local-skill-choice-card'
import { exportSkillBundle, SkillStudioModal } from './skill-studio'
import {
  classifyLocalSkillManagementIntent,
  isExplicitSkillCreatorExitIntent,
  isExplicitLocalSkillRunIntent,
} from './skill-studio-core'
import {
  pluginContextModeForTurn,
  type PluginContextMode,
} from './plugin-context-policy'
import {
  extractVaultQuestion,
  formatVaultQuestionMarker,
  isTerminalVaultQuestionAnswer,
  type PendingVaultQuestion,
} from './vault-question-core'
import {
  extractPluginSkillSuggestions,
  isArticleIllustrationEditIntent,
  isSingleArticleIllustrationIntent,
  type PluginSkillSuggestion,
} from './skill-suggest'
import {
  ContentDashboardView,
  VIEW_TYPE_CONTENT_DASHBOARD,
} from './content-dashboard'
import { CockpitView, VIEW_TYPE_COCKPIT } from './cockpit-view'
import {
  DYNAMIC_DASHBOARD_CODE_BLOCK,
  dynamicDashboardPlanFromToolArguments,
} from './dynamic-dashboard-core'
import { renderDynamicDashboardBlock } from './dynamic-dashboard'
import {
  AuthorizedContentModal,
  type AuthorizedContentLimits,
} from './content-selector'
import {
  LONG_DOCUMENT_DEFAULT_CHUNK_CHARS,
  LONG_DOCUMENT_DEFAULT_MAX_CHARS,
  LONG_DOCUMENT_DEFAULT_MAX_CHUNKS,
  readLocalDocumentText,
  splitLongDocument,
  type LongDocumentChunk,
} from './long-document'
import { extractXlsxText, isLocalSearchExtension, LOCAL_SEARCH_FILE_LIMITS } from './local-document-text'
import { LocalVaultSearch } from './vault-search'
import { LocalVaultAgent, type VaultActionRecord } from './vault-agent'
import {
  consultationWorkflowSourcePath as inferConsultationWorkflowSourcePath,
  isConsultationTranscriptPath,
} from './consultation-workflow-source'
import {
  isConsultationBriefRevisionIntent,
  type CustomerConsultationBriefDraft,
} from './customer-consultation-brief-core'
import {
  storedWeeklyBusinessDashboardCache,
  storedWeeklyBusinessScanState,
  type WeeklyBusinessFileFingerprint,
  type WeeklyBusinessDashboardCache,
  type WeeklyBusinessScanState,
} from './weekly-business-cache'
import {
  WEEKLY_BUSINESS_INDEX_VERSION,
  WEEKLY_BUSINESS_MAP_BATCH_CHARS,
  WEEKLY_BUSINESS_MAP_SEGMENT_CHARS,
  groupWeeklyBusinessSummaries,
  isWeeklyBusinessRecordComplete,
  nextWeeklyBusinessOffset,
  selectWeeklyBusinessIndexWork,
  weeklyBusinessSummaryItems,
  weeklyBusinessTaskId,
  type WeeklyBusinessSummaryRecord,
} from './weekly-business-index-core'
import { WeeklyBusinessIndex } from './weekly-business-index-store'
import {
  VAULT_AGENT_BATCH_MAX_ROUNDS,
  VAULT_AGENT_BATCH_MAX_TOTAL_RESULT_CHARS,
  VAULT_AGENT_MAX_CALLS_PER_ROUND,
  VAULT_AGENT_MAX_ROUNDS,
  WEEKLY_BUSINESS_DASHBOARD_MAX_RESULT_CHARS,
  advanceVaultTask,
  appendToolResultsWithinBudget,
  buildVaultExecuteFailureToolResult,
  createVaultBatchCheckpoint,
  completedVaultReadCount,
  decideVaultBatchGate,
  detectVaultAgentIntent,
  extractVaultOrganizePlan,
  completeBareSceneRead,
  extractVaultToolCalls,
  isCloudToolsTurnRequest,
  isVaultBatchTask,
  isVaultNativeTurnRequest,
  VAULT_NATIVE_TURN_MARKER,
  limitVaultAgentToolCalls,
  localSkillAnswerRetryReason,
  requiresWebSearchNativeRouting,
  requiredVaultReadsBeforeCloudTurn,
  stripVaultInternalTurnMarkers,
  isExplicitCurrentNoteTrashRequest,
  isExplicitVaultTrashIntent,
  isStructuredNoteWriteIntent,
  isVaultMutationExplicitlyDenied,
  isVaultAgentToolAllowed,
  isProtectedVaultPath,
  isVaultTaskContinuation,
  isVaultTaskExpired,
  namespaceVaultToolCalls,
  markVaultBatchFailure,
  markVaultBatchFolderPage,
  markVaultBatchRead,
  operationLabel,
  pauseVaultBatchTask,
  parseVaultOrganizePlanPayload,
  resetVaultBatchForColdResume,
  resolveVaultPlanPaths,
  resolveVaultBoundPath,
  resumeVaultBatchTask,
  storedPendingVaultTask,
  upgradeVaultIntent,
  vaultAutoAnswerRetryReason,
  answerHasNumber,
  endsWithFileErrand,
  isPromisedListOnly,
  deliversProtocol,
  stopsAtNextStep,
  withoutChannelMarks,
  deniesNotes,
  withoutHonestDenial,
  worthSecondLook,
  draftedFromSnippets,
  withoutLeakedThought,
  asksUserForContent,
  admitsMissingContent,
  isOnlyFileErrand,
  afterEmptyAnswer,
  isBlankAnswer,
  normalizeVaultMarkers,
  isExplicitCountQuestion,
  vaultAnswerRetryReason,
  vaultToolCallSignature,
  vaultBatchProgress,
  vaultBatchPushbackActivity,
  vaultBatchPushbackToolOutput,
  vaultBatchUnread,
  vaultBatchUnreadDisclosure,
  vaultBatchUnreadSignature,
  vaultWriteFlowRetryReason,
  type PendingVaultTask,
  type VaultBatchGateState,
  type VaultAnswerRetryReason,
  type VaultAgentToolCall,
  type VaultAgentToolResult,
  type VaultAgentIntent,
  type VaultOrganizePlan,
  type VaultTaskEvent,
  type VaultWriteSnapshot,
} from './vault-agent-core'
import {
  artifactFormatLabel,
  artifactStyleSummary,
  estimateArtifactUnits,
  normalizePresentationSpec,
  presentationContentProblem,
  presentationSlideCountProblem,
  resolveArtifactPath,
} from './artifact-renderer-core'
import {
  LEGACY_LOCAL_SKILL_ROOT,
  formatLocalSkillList,
  formatMissingLocalSkillError,
  isPotentialLocalSkillUpdateIntent,
  isLocalSkillListIntent,
  localSkillForbidsVaultExpansion,
  localSkillQuestionNamesConcreteInputFile,
  localSkillQuestionNamesInputFile,
  resolveLocalSkillScopedInput,
  localSkillMenuTitle,
  normalizeLocalSkillRoot,
  type LocalSkillOutput,
} from './local-skill-core'
import { carriedText, comesFromNote, findReferenced, namesAnotherFile, otherNamedFile, refusesFile, referencedTitles } from './work-target'
import { resolveLocalSkillTurnPolicy } from './local-skill-turn'
import {
  extractChatAiImageRequests,
  isDirectAiImageEditRequest,
  requestedAiImageIndex,
  shouldInheritRecentImageStyle,
  type ChatAiImageRequest,
} from './chat-ai-image'
import {
  LocalSkillRegistry,
  type ActiveLocalSkillContext,
} from './local-skills'
import type { LocalSkillExecutor, LocalSkillRunRecord } from './local-skill-executor'
import {
  localSkillActionSummary,
  type LocalSkillActionProposal,
} from './local-skill-execution-core'
import {
  CONSULTATION_WORKFLOW_SKILL_NAME,
  WEEKLY_BUSINESS_DASHBOARD_SKILL_NAME,
  extractConsultationBriefAction,
} from './official-skill-runtime-core'
import {
  isAllUserContentSourceExplicitlyDenied,
  isCurrentNoteSourceExplicitlyDenied,
  mayCarryOwnPassage,
  namesCurrentNote,
  refusesCurrentNote,
  resolveCurrentNoteReference,
  keepStrongestSources,
  selectLockedConversationSource,
  selectCurrentOpenMarkdownPath,
  shouldSearchVaultBeyondCurrentNote,
} from './current-note-intent'
import {
  openCustomerCrmSyncModal,
  parseLocalCustomerProfile,
  readLocalCustomerProfile,
} from './customer-profile-sync'
import {
  ARTICLE_VIDEO_DISPLAY_NAME,
  ARTICLE_VIDEO_HORIZONTAL_DISPLAY_NAME,
  ARTICLE_VIDEO_HOMEBREW_INSTALL_COMMAND,
  ARTICLE_VIDEO_HOMEBREW_INSTALL_URL,
  ARTICLE_VIDEO_NODE_INSTALL_URL,
  ARTICLE_VIDEO_FFMPEG_INSTALL_URL,
  ARTICLE_VIDEO_HYPERFRAMES_INSTALL_COMMAND,
  ARTICLE_VIDEO_HYPERFRAMES_INSTALL_URL,
  ARTICLE_VIDEO_WINDOWS_APP_INSTALLER_URL,
  articleVideoDisplayName,
  articleVideoFormatFromText,
  articleVideoPendingTurnAction,
  articleVideoStoryboardMarkdown,
  buildArticleVideoLocalAiInstallPrompt,
  isBuiltInArticleVideoIntent,
  isArticleVideoPostProductionRevisionIntent,
  normalizeArticleVideoFishModel,
  type ArticleVideoFishModel,
  type ArticleVideoFormat,
  type ArticleVideoReviewState,
} from './article-video-core'
import {
  WechatInboxConnectModal,
  WechatInboxManager,
  type WechatInboxRuntimeStatus,
} from './wechat-inbox'
import {
  defaultWechatInboxState,
  normalizeWechatInboxFolder,
  parseWechatInboxConnection,
  serializeWechatInboxConnection,
  storedWechatInboxState,
  type WechatInboxConnection,
  type WechatInboxPersistedState,
} from './wechat-inbox-core'
import {
  PLUGIN_UPDATE_CHECK_INTERVAL_MS,
  PLUGIN_UPDATE_NOTICE_TEXT,
  comparePluginVersions,
  isPluginBundleVersionMismatch,
  isPluginUpdateAvailable,
} from './plugin-update-core'

declare const __AI_LINZI_BUILD_VERSION__: string

/** 内置动作的唯一清单:命令面板、正文右键、对话面板按钮三个入口共用 */
export const SKILL_ACTIONS: {
  id: string
  name: string
  fn: (p: AiLinziPlugin, isExcluded?: (path: string) => boolean) => Promise<void>
}[] = [
  { id: 'topic-radar', name: '选题雷达:结合定位与知识库生成选题', fn: runTopicRadar },
  { id: 'wechat-writer', name: '公众号写作:写成公众号长文', fn: runWechatWriter },
  {
    id: 'interview',
    name: '公众号原创访谈写作:AI 采访你 → 写成公众号长文',
    fn: async (p) => p.startInterview(),
  },
  { id: 'illustration', name: '文章配图:可使用你的专属人偶(先看方案再生图)', fn: runArticleIllustration },
  { id: 'wechat-copy', name: '公众号排版:一键复制(去后台粘贴)', fn: async (p) => copyWechatFormatted(p) },
  { id: 'wechat-draft', name: '发到公众号草稿箱(自动传图,需配置AppID)', fn: async (p) => sendToWechatDraft(p) },
  { id: 'xhs-cards', name: '小红书图文卡片:当前笔记 → 正文 + 3:4 PNG', fn: runXhsCards },
  { id: 'distribute', name: '多平台分发:当前笔记成稿 → 小红书/口播/朋友圈', fn: runDistribute },
  {
    id: 'article-to-video',
    name: ARTICLE_VIDEO_DISPLAY_NAME,
    fn: async (p) => p.runArticleToVideo('vertical'),
  },
  {
    id: 'article-to-video-horizontal',
    name: ARTICLE_VIDEO_HORIZONTAL_DISPLAY_NAME,
    fn: async (p) => p.runArticleToVideo('horizontal'),
  },
  {
    id: 'customer-consultation-brief',
    name: '客户咨询简报:选择逐字稿 → 客户版 PNG 长图',
    fn: async (p) => {
      const { runCustomerConsultationBrief } = await import('./customer-consultation-brief')
      await runCustomerConsultationBrief(p)
    },
  },
  { id: 'sales-review', name: '销售复盘:选择逐字稿 → 销售诊断', fn: runSalesReview },
  {
    id: 'deck-builder',
    name: '课件PPT:选择文档 → 网页课件(放映·⌘P存PDF)',
    fn: async (p) => {
      const { runDeckBuilder } = await import('./deck-builder')
      return runDeckBuilder(p)
    },
  },
  {
    id: 'transcript-visual',
    name: '逐字稿结构长图:选择逐字稿 → 可视化结构 PNG 长图',
    fn: async (p) => {
      const { runTranscriptVisual } = await import('./transcript-visual')
      await runTranscriptVisual(p)
    },
  },
  { id: 'feed-knowledge', name: '存入 AI霖子知识库:当前笔记', fn: feedKnowledge },
]

// ── 设置 ──────────────────────────────────────────────

interface AiLinziSettings {
  serverUrl: string
  /** SecretStorage 的内部条目名，仅用于兼容旧设置；不得在学员界面中暴露 */
  tokenSecretId: string
  /** 技能产出落盘的文件夹(相对 vault 根) */
  outputFolder: string
  /** 「写东西前会先翻你的笔记」这句说明，哪个账号已经看过。 */
  searchFirstNoticeSeen?: string[]
  /** 公众号一键配图使用的专属人偶参考图，只保存用户 Vault 内的路径 */
  illustrationCharacterReferencePath: string
  /** 选题雷达默认受众(跑一次后自动记住;历史key沿用defaultNiche兼容旧设置) */
  defaultNiche: string
  /** 公众号发布(选配):AppID 可留在普通设置，AppSecret 只存 SecretStorage */
  wechatAppId: string
  wechatAppSecretId: string
  /** 文末品牌小卡「排版与配图 · AI霖子」(默认开,可关) */
  brandFooter: boolean
  /** 公众号排版主题(一键复制/发草稿箱共用;选择卡确认时记住) */
  wechatThemeId: string
  /** 小红书卡片风格(卡片技能/多平台分发共用;选择卡确认时记住) */
  xhsCardStyleId: string
  /** X 推文风卡片的昵称与 @账号(不含@);头像为 Vault 内图片路径,可留空 */
  xhsCardNickname: string
  xhsCardHandle: string
  xhsCardAvatarPath: string
  /** 驾驶舱目录映射(相对 vault 根;留空=该卡不统计)。新安装默认一人公司驾驶舱编号目录 */
  cockpitInboxFolder: string
  cockpitSourcesFolder: string
  cockpitKnowledgeFolder: string
  cockpitOutputFolder: string
  /** 用户指定的本地 AI 工作流 / SOP 根目录(相对 vault 根) */
  localSkillsFolder: string
  /** 本地程序执行默认关闭；开启后仍然每一步单独确认。 */
  localSkillExecutionEnabled: boolean
  /** 微信收件箱写入目录（Vault 相对路径）。 */
  wechatInboxFolder: string
  /** Article to Video 的 Fish Audio 音色；API Key 只存 SecretStorage。 */
  articleVideoFishVoiceId: string
  /** 仍只使用 Fish Audio；课堂默认免费模型，需要稳定生产时可切付费模型。 */
  articleVideoFishModel: ArticleVideoFishModel
  /** 「AI霖子·今天的判断」按日缓存(免费但没必要一天生成多次) */
  cockpitJudgmentDate: string
  cockpitJudgmentText: string
  /** 合伙人学习进度里手动标记完成的步骤 key(clients10 由 CRM 自动判定不入此列表) */
  cockpitPartnerSteps: string[]
  /** 课件PPT:讲者名/品牌名/主题色(跑一次后自动记住) */
  deckPresenter: string
  deckBrand: string
  deckTheme: string
}

const DEFAULT_SETTINGS: AiLinziSettings = {
  serverUrl: 'https://chat.alinalinzi.com',
  tokenSecretId: '',
  outputFolder: 'AI霖子输出',
  illustrationCharacterReferencePath: '',
  defaultNiche: '',
  wechatAppId: '',
  wechatAppSecretId: '',
  brandFooter: true,
  wechatThemeId: 'classic-blue',
  xhsCardStyleId: 'classic',
  xhsCardNickname: '',
  xhsCardHandle: '',
  xhsCardAvatarPath: '',
  cockpitInboxFolder: '000_Inbox',
  cockpitSourcesFolder: '01_Raw',
  cockpitKnowledgeFolder: '02_Wiki',
  cockpitOutputFolder: '04_Output',
  localSkillsFolder: '05_System/Skills',
  localSkillExecutionEnabled: false,
  wechatInboxFolder: '000_Inbox/微信收件箱',
  articleVideoFishVoiceId: '',
  articleVideoFishModel: 's3-pro-free',
  cockpitJudgmentDate: '',
  cockpitJudgmentText: '',
  cockpitPartnerSteps: [],
  deckPresenter: '',
  deckBrand: '',
  deckTheme: '深蓝',
}

interface LegacyAiLinziSettings extends Partial<AiLinziSettings> {
  /** v0.5.1 及以前曾把这两个敏感值明文写进 data.json，仅用于一次性迁移 */
  token?: string
  wechatAppSecret?: string
  /** v0.6.21-v0.6.24 的手动排除列表；v0.6.25 起清理并停止生效 */
  vaultSearchExcludedFolders?: string
  /** v0.6.27 及以前的插件内更新检查时间；官方市场版不再使用 */
  lastUpdateCheckAt?: number
  /** v0.7.17 及以前的主对话长期勾选状态；v0.7.18 起按本轮明确意图自动读取。 */
  attachNoteDefault?: boolean
  cleanChatDefaultsV1?: boolean
  /** v0.6.19 短暂存在过的工作流目录（当日回滚）；不列进来会永久滞留在老用户 data.json。 */
  workflowFolder?: string
  /** v0.7.x 早期的搜索默认开关；已无任何读取点，停止写盘。 */
  vaultSearchDefault?: boolean
  /** v0.7.101 候选版的冗余手动收件开关；连接成功后改为自动接收。 */
  wechatInboxEnabled?: boolean
}

const DEFAULT_TOKEN_SECRET_ID = 'ai-linzi-api-token'
const DEFAULT_WECHAT_SECRET_ID = 'ai-linzi-wechat-app-secret'
const DEFAULT_FISH_AUDIO_SECRET_ID = 'ai-linzi-fish-audio-api-key'
const DEFAULT_WECHAT_INBOX_SECRET_ID = 'ai-linzi-wechat-inbox-connection'
const OFFICIAL_SERVER_URL = 'https://chat.alinalinzi.com'

const VIEW_TYPE_CHAT = 'ai-linzi-chat'
const CHAT_SEND_SHORTCUT_HINT = 'Enter 换行 · Mac / Windows：Control + Enter 发送'
// 0.7.71：placeholder 兼作 `/` 面板的发现入口——快捷键不写出来就没人会用。
const CHAT_INPUT_PLACEHOLDER = '问 AI霖子任何事，输入 / 调用技能'
const INTERVIEW_INPUT_PLACEHOLDER = '先告诉 AI 你想写什么方向（一句话），它会开始采访你…'

const CAPABILITIES_CACHE_TTL_MS = 5 * 60 * 1000
// 四处未连接报错共用同一句(2026-07-30 统一;旧版有「服务器地址和 Token」等三种矛盾说法)
const NOT_CONNECTED_MSG =
  '还没连接 AI霖子——请到插件设置页粘贴「AI霖子连接密钥」,并点一次「测试连接」。'

type MembershipTier = 'starter' | 'pro' | 'business'

interface PluginCapabilities {
  studentNo?: string
  /** 服务端一直在返回，0.7.71 之前插件没声明所以取不到；顶栏账号行用它。 */
  balance?: number
  apiVersion?: string
  tier?: MembershipTier
  features?: {
    chat?: {
      /** 由 AI 自己决定读哪篇；没有这项或 available 不为 true 时，一切照旧流程。 */
      aiReadsFiles?: {
        available?: boolean
      }
      /** 写东西前先翻用户的笔记；规则在云端，这里只用来决定要不要显示第一次的说明。 */
      searchFirst?: {
        available?: boolean
      }
      /** 公众号写作、选题雷达动笔前可以自己去找笔记；没打开时只用当前笔记。 */
      skillNotes?: {
        available?: boolean
      }
      /** 新稿自动存、改旧笔记先看对比、改完能撤回；没打开时写文件的做法和以前一样。 */
      autoSave?: {
        available?: boolean
      }
      /** 贴在话里的文字不再连带打开的笔记；点名不要读的不发；「参考《某某》」一起带上。 */
      workTarget?: {
        available?: boolean
      }
      currentNote?: {
        starterMaxChars?: number
      }
      authorizedContent?: {
        available?: boolean
        maxFiles?: number
        maxTotalChars?: number
        maxPerFileChars?: number
      }
      longDocument?: {
        available?: boolean
        maxChars?: number
        chunkChars?: number
        maxChunks?: number
        supportedExtensions?: string[]
      }
      vaultSearch?: {
        available?: boolean
        localOnly?: boolean
        maxSources?: number
        maxExcerptChars?: number
        maxTotalChars?: number
        supportedExtensions?: string[]
        ocr?: boolean
        legacyDoc?: boolean
      }
      vaultAgent?: {
        available?: boolean
        maxRounds?: number
        maxCallsPerRound?: number
        tools?: string[]
        persistsToolResultsInHistory?: boolean
        modelRoutingMinPluginVersion?: string
        modelDecidesToolUse?: boolean
        keywordRoutingRequired?: boolean
        noPreScanBeforeToolCall?: boolean
      }
      vaultManagement?: {
        available?: boolean
        planFirst?: boolean
        requiresConfirmation?: boolean
        deletesFiles?: boolean
        overwritesExistingFiles?: boolean
        supportsUndo?: boolean
      }
      localSkills?: {
        available?: boolean
        localOnly?: boolean
        maxContentChars?: number
        requiresExplicitInvocation?: boolean
        persistsInHistory?: boolean
        localExecution?: {
          status?: string
          minPluginVersion?: string
          requiresConfirmation?: boolean
          programs?: string[]
        }
      }
      customerCrmSync?: {
        available?: boolean
        minPluginVersion?: string
        matchingPriority?: string[]
        requiresSeparateConfirmation?: boolean
      }
      imageAttachments?: {
        available?: boolean
        maxImages?: number
        supportedMediaTypes?: string[]
        sentWithNextMessageOnly?: boolean
        persistsInHistory?: boolean
      }
    }
    articleIllustration?: {
      customCharacterReferenceAvailable?: boolean
    }
    aiImage?: {
      available?: boolean
    }
  }
}

// 与服务端 chat-core UIMessage 对齐的最小结构
interface WireMessage {
  id: string
  role: 'user' | 'assistant'
  parts: { type: 'text'; text: string }[]
  /** 只保存在插件本机历史；发送给主对话 API 时会被剥离。 */
  imageResult?: ChatIllustrationCandidate
  /** 主对话自然生图的本地图片卡片；图片已自动落到用户 Vault，不上传本地路径。 */
  aiImageResult?: ChatAiImageResult
  /** 整篇配图完成后的本地操作卡片；只保存目标笔记路径，不同步到云端。 */
  articleIllustrationEditOffer?: ArticleIllustrationEditOffer
  /** 文章配图交付卡：只存本机，任务与原文章绑定。 */
  illustrationDelivery?: IllustrationDelivery
  /** 本地 Vault 检索来源；只保存在插件本机历史，messagesForApi 会剥离。 */
  vaultSources?: VaultMessageSource[]
  /** 这一轮处理的是贴在话里的文字，没带任何笔记；lock 是对话里原本锁定的那篇，说「改这篇」时仍指它。 */
  ownText?: { lock?: string }
  /** 读到文件的那一轮，用户当时打开的是哪篇；下次发问时不同，就是换了笔记。只存本机。 */
  openNotePath?: string
  /** 这条回答真正用了哪些文件；按实际交给 AI 的正文算，只存本机。 */
  readReceipt?: ReadReceipt
  /** 调用技能的进度状态条（锁定/生成中/完成/失败）；只存本机历史，不发给主对话 API。 */
  localSkillStatus?: boolean
  /** 「公众号写作」「选题雷达」按钮的进度条：只给人看，凡是往前数几条、取上一条回复的地方都当它不存在。 */
  buttonProgress?: boolean
  /** 可恢复的本机技能执行状态；重载后用于把孤儿“生成中”收口为明确失败。 */
  localSkillRun?: LocalSkillRunState
  /** 只保留用户本轮上传的图片名称；图片数据不写本机或云端历史。 */
  imageAttachmentNames?: string[]
  /** 本地整理方案的执行日志 ID；方案正文仍在 parts 的本机副本中。 */
  vaultActionId?: string
  /** 这条回复里已经自动存好的新稿；按出现的先后对应，只存本机。 */
  savedDrafts?: SavedDraft[]
  /** 这一稿是在改前面存过的那份：卡片上要能改成“另存一份”。 */
  draftRevision?: boolean
  /** 改的是哪一份、改稿那一刻的样子：原文件后来改名、移走、被改过，都照这里说的来。properties 只有原样存的才有。 */
  draftFrom?: { title: string; kind?: string; hash: string; properties?: string }
  /** 手动确认新建的那几篇，真正用的名字；执行记录清掉以后还要认得。 */
  createdNotes?: string[]
  /** 写的是对外发的稿子，这条对话里又读过像客户资料的文件：提醒发布前核对。 */
  customerHint?: boolean
  /** 确认执行整理方案失败的本机错误；只存本机历史，用于卡片提示与下一轮纠错。 */
  /** kept：只新建的那几篇里，已经建好、没能退回去的（第几篇 → 路径），再点只补剩下的。 */
  vaultExecuteError?: { message: string; at: number; kept?: Record<number, string> }
  /** 跨文件写入方案生成时锁定的文件版本；只保存路径/mtime/size，不含正文。 */
  vaultWriteSnapshots?: VaultWriteSnapshot[]
  /** 本地 Skill 动作日志只保存元数据，不保存命令输出、系统路径或正文。 */
  localSkillRunIds?: string[]
  /** 本轮实际调用的本地 Skill 入口；只用于同一对话续跑，不上传到服务端。 */
  localSkillPath?: string
  /** 显式调用命中多个 Skill 时的本机选择卡；候选只保存入口路径与展示名。 */
  localSkillChoice?: LocalSkillChoiceState
  /** 内置文章转短视频的本机审稿状态；不上传原文、密钥或系统路径。 */
  articleVideoReview?: ArticleVideoReviewState
  /** 文章转短视频的本地用户指令；与审稿卡一并从普通云端对话上下文剥离。 */
  articleVideoTurn?: boolean
  /** 咨询闭环首次锁定的逐字稿；只保存本机 Vault 路径，不上传。 */
  consultationWorkflowSourcePath?: string
  /** 经营周报本轮文件指纹；只存路径/mtime/size，确认成品后才升级为增量基线。 */
  weeklyBusinessScan?: WeeklyBusinessScanState
  /** 成功写入后识别到的本地客户档案；只存 Vault 路径，不存正文。 */
  customerCrmSyncPath?: string
  /** 用户二次确认后完成的 CRM 同步回执。 */
  customerCrmSynced?: { id: number; label: string; syncedAt: number }
  /** 咨询闭环中已由云端真实写入跟进任务；仅保存工具名与时间，不保存客户正文。 */
  consultationWorkflowTaskCreatedAt?: number
  /** 用户已从流程卡进入任务步骤，避免重复点击造成两轮并发。 */
  consultationWorkflowTaskRequestedAt?: number
  /** 该流程卡触发的任务已经真实写入；用于防止成功后再次创建重复任务。 */
  consultationWorkflowTaskCompletedAt?: number
  /** 客户咨询简报的本机隐藏源稿；只用于自然语言修图，不上传普通主对话 API。 */
  consultationBriefDraft?: CustomerConsultationBriefDraft
  /** 原生 Vault 引擎的结构化澄清问题；只保存在插件本机，不进入云端普通消息。 */
  vaultQuestion?: PendingVaultQuestion
  /** Skill Studio 创建完成后的推荐试运行指令；只用于本机按钮。 */
  skillStudioTestInput?: string
  /** 主对话同时要求创建 Skill 和处理任务时，确认安装后续跑原任务。 */
  skillCreatorOriginalRequest?: string
  /** Skill Creator 正在等待用户补充；下一轮继续走专用创建路由，不进入 Vault agent。 */
  skillCreatorPending?: boolean
  /** 最近一次尚未安装的 Skill 草稿名；只用于本机多轮续接。 */
  skillCreatorDraftName?: string
  /** 该回复由 Skill Creator/Studio 生成；本机必须验证版本、权限与引用闭环后才可安装。 */
  skillCreatorResult?: boolean
  /** 对话确认后已落盘的 Skill；只保存本机相对路径。 */
  createdLocalSkill?: { root: string; entry: string }
  /** 已通过本机预检的 Skill 更新卡；完整预览与指纹只保存在插件本机历史。 */
  skillUpdateOffer?: SkillUpdateOfferState
  /** 更新访谈尚未完成时锁定的精确 Skill 入口；不上传服务器。 */
  skillUpdatePendingPath?: string
}

interface SendOptions {
  skillCreator?: boolean
  skillStudioTestInput?: string
  /** Skill Studio 选择的精确入口；更新访谈跨轮继续使用这个路径，不按显示名重猜。 */
  skillUpdatePath?: string
  /** 咨询闭环第 4 步是云端任务写入，不得再次按 create-note Skill 跑 Vault 整理。 */
  consultationWorkflowTaskOriginId?: string
  consultationWorkflowSourcePath?: string
}

interface SendTurnOptions extends SendOptions {
  /** 多候选卡点击后按精确入口恢复，禁止再次按显示名猜测。 */
  forcedLocalSkillPath?: string
  /** 仅用于让失败回到原选择卡重试，不创建第二条用户消息。 */
  localSkillChoiceOfferId?: string
}

type SkillCreatorRequest =
  | { mode: 'create'; source?: 'studio' | 'chat' }
  | { mode: 'update'; source: 'studio' | 'chat'; target: SkillUpdateSource }

interface VaultMessageSource {
  sourceId: string
  filename: string
  path: string
  kind?: 'current-note' | 'search' | 'read' | 'batch-read'
  /** 当时是用户选的附件；去掉附件以后，不当成“另外找到的”再列出来。 */
  attached?: true
}

interface LongDocumentTaskState {
  taskId: string
  path: string
  /** 开始时用户打开的是哪篇；跑完以后再问，才知道他换没换笔记。 */
  openNotePath: string
  filename: string
  mtime: number
  size: number
  instruction: string
  totalChars: number
  chunks: LongDocumentChunk[]
  summaries: string[]
  nextIndex: number
  stage: 'processing' | 'synthesizing' | 'paused'
  error?: string
}

interface ArticleIllustrationEditOffer {
  kind: 'article-illustration-edit-offer'
  notePath: string
  summary: string
}

interface ChatAiImageResult {
  kind: 'ai-image'
  imageUrl: string
  savedPath: string
  instruction: string
  ratio: AiImageRatio
  /** 同一轮多图生成的本地标识，用于“修改第 2 张”精确选图。 */
  batchId?: string
  batchIndex?: number
  batchTotal?: number
  label?: string
  articleCandidate?: ChatIllustrationCandidate
  insertedNotePath?: string
}

interface SavedImageStyleContext {
  source: 'article-illustration' | 'chat-image'
  /** 只保存 Vault 相对路径；图片正文仍留在用户本机。 */
  referencePaths: string[]
  notePath?: string
  ratio: AiImageRatio
  updatedAt: number
}

/** 本地保存的会话（由 Obsidian Plugin.loadData/saveData 管理） */
interface SavedConvo {
  id: string
  mode: 'chat' | 'interview'
  title: string
  /** 手工标题覆盖；null 表示用户明确清空并回退自动标题。 */
  titleOverride?: string | null
  titleUpdatedAt?: number
  /** 本机已保存、尚未被云端插件会话确认的标题变化。 */
  titleSyncPending?: boolean
  updatedAt: number
  messages: WireMessage[]
  /** 批量 Vault 任务的本机断点；只含路径/指纹/状态，不含任何文件正文。 */
  pendingVaultTask?: PendingVaultTask
  /** 这条对话里用户点了 × 的文件；只存本机路径。 */
  excludedPaths?: string[]
  /** 这条消息和它之前的内容不再交给 AI（点 × 的文件前面聊过）。 */
  historyCutAfterId?: string
}

interface AiLinziPluginData extends LegacyAiLinziSettings {
  conversations?: SavedConvo[]
  illustrationJobs?: unknown[]
  imageStyleContext?: unknown
  vaultActionHistory?: VaultActionRecord[]
  localSkillRunHistory?: LocalSkillRunRecord[]
  weeklyBusinessDashboardCache?: unknown
  wechatInboxState?: unknown
  pendingWechatWriterJob?: unknown
}

function storedPendingWechatWriterJob(value: unknown): PendingWechatWriterJob | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  if (
    raw.version !== 1 ||
    typeof raw.requestId !== 'string' ||
    !/^[A-Za-z0-9_-]{8,64}$/.test(raw.requestId) ||
    typeof raw.topic !== 'string' ||
    !raw.topic.trim() ||
    typeof raw.sourcePath !== 'string' ||
    typeof raw.createdAt !== 'number' ||
    !Number.isFinite(raw.createdAt)
  ) return null
  return {
    version: 1,
    requestId: raw.requestId,
    topic: raw.topic.trim(),
    sourcePath: raw.sourcePath.trim() ? normalizePath(raw.sourcePath.trim()) : '',
    createdAt: raw.createdAt,
    phase: raw.phase === 'saving' ? 'saving' : 'waiting',
    ...(Array.isArray(raw.relatedPaths) ? { relatedPaths: raw.relatedPaths.filter((path): path is string => typeof path === 'string').slice(0, 10) } : {}),
    ...(typeof raw.statusId === 'string' ? { statusId: raw.statusId } : {}),
    ...(typeof raw.remark === 'string' ? { remark: raw.remark } : {}),
  }
}

const IMAGE_STYLE_CONTEXT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

function storedImageStyleContext(value: unknown): SavedImageStyleContext | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  const source = raw.source === 'article-illustration' || raw.source === 'chat-image'
    ? raw.source
    : null
  const ratio = raw.ratio === '2.35:1' || raw.ratio === '3:4' || raw.ratio === '1:1'
    ? raw.ratio
    : '16:9'
  const updatedAt = typeof raw.updatedAt === 'number' ? raw.updatedAt : 0
  const referencePaths = Array.isArray(raw.referencePaths)
    ? raw.referencePaths
        .filter((path): path is string => typeof path === 'string' && path.trim().length > 0)
        .map((path) => normalizePath(path.trim()))
        .slice(0, 3)
    : []
  if (!source || referencePaths.length === 0 || updatedAt < Date.now() - IMAGE_STYLE_CONTEXT_MAX_AGE_MS) {
    return null
  }
  return {
    source,
    referencePaths,
    notePath: typeof raw.notePath === 'string' ? normalizePath(raw.notePath.trim()) : undefined,
    ratio,
    updatedAt,
  }
}

interface CloudSessionSummary {
  sessionId: string
  preview: string
  title: string | null
  titleUpdatedAt?: string | null
  lastActivity: string
  messageCount: number
}

interface ChatHistoryEntry {
  kind: 'cloud' | 'local'
  id: string
  title: string
  /** 清空自定义标题时回落的首条用户问题。 */
  automaticTitle: string
  titleOverride?: string | null
  titleUpdatedAt?: number
  updatedAt: number
  mode: 'chat' | 'interview'
  convo?: SavedConvo
}

function savedConversationTitleState(convo: SavedConvo | undefined): ConversationTitleState | undefined {
  if (!convo) return undefined
  return explicitConversationTitleState({
    ...(Object.prototype.hasOwnProperty.call(convo, 'titleOverride')
      ? { titleOverride: convo.titleOverride }
      : {}),
    titleUpdatedAt: convo.titleUpdatedAt,
    titleSyncPending: convo.titleSyncPending,
  })
}

function cloudConversationTitleState(session: CloudSessionSummary): ConversationTitleState | undefined {
  const exact = session.titleUpdatedAt ? Date.parse(session.titleUpdatedAt) : Number.NaN
  if (Number.isFinite(exact) && exact > 0) {
    return conversationTitleStateAt(session.title, exact, false)
  }
  // 0.7.74 服务端部署前没有 titleUpdatedAt；已有云端自定义标题仍要保住，
  // 只在这个向后兼容分支借 lastActivity 排一次优先级。
  if (session.title) {
    const fallback = Date.parse(session.lastActivity)
    return conversationTitleStateAt(session.title, Number.isFinite(fallback) ? fallback : 1, false)
  }
  return undefined
}

function applyConversationTitleState(
  convo: SavedConvo,
  state: ConversationTitleState | undefined,
): SavedConvo {
  const explicit = explicitConversationTitleState(state)
  if (!explicit) {
    const { titleOverride: _titleOverride, titleUpdatedAt: _titleUpdatedAt, titleSyncPending: _pending, ...legacy } = convo
    return {
      ...legacy,
      title: deriveConversationTitle(convo.messages, { fallback: convo.title || '对话' }),
    }
  }
  return {
    ...convo,
    title: effectiveConversationTitle(convo.messages, explicit, convo.title || '对话'),
    titleOverride: explicit.titleOverride ?? null,
    titleUpdatedAt: explicit.titleUpdatedAt,
    titleSyncPending: explicit.titleSyncPending === true,
  }
}

class ConfirmActionModal extends Modal {
  private resolved = false

  constructor(
    app: App,
    private readonly title: string,
    private readonly message: string,
    private readonly confirmLabel: string,
    private readonly resolve: (confirmed: boolean) => void,
    private readonly destructive = false,
  ) {
    super(app)
  }

  onOpen(): void {
    this.setTitle(this.title)
    for (const paragraph of this.message.split(/\n{2,}/)) {
      this.contentEl.createEl('p', { text: paragraph.replace(/\n/g, ' ') })
    }
    const actions = this.contentEl.createDiv({ cls: 'modal-button-container' })
    const cancelButton = actions.createEl('button', { text: '取消' })
    cancelButton.onclick = () => this.finish(false)
    const confirmButton = actions.createEl('button', {
      text: this.confirmLabel,
      cls: this.destructive ? 'mod-warning' : 'mod-cta',
    })
    confirmButton.onclick = () => this.finish(true)
  }

  onClose(): void {
    if (!this.resolved) {
      this.resolved = true
      this.resolve(false)
    }
    this.contentEl.empty()
  }

  private finish(confirmed: boolean): void {
    if (this.resolved) return
    this.resolved = true
    this.resolve(confirmed)
    this.close()
  }
}

class LocalSkillActionConfirmModal extends Modal {
  private resolved = false

  constructor(
    app: App,
    private readonly skillName: string,
    private readonly action: LocalSkillActionProposal,
    private readonly resolve: (confirmed: boolean) => void,
  ) {
    super(app)
  }

  onOpen(): void {
    this.setTitle('允许“我的 Skills”执行这一步？')
    this.contentEl.addClass('ai-linzi-local-action-modal')
    this.contentEl.createEl('p', {
      text: `Skill《${this.skillName}》申请：${localSkillActionSummary(this.action)}`,
    })
    const details = this.contentEl.createEl('dl', { cls: 'ai-linzi-local-action-details' })
    details.createEl('dt', { text: '工作目录' })
    details.createEl('dd', { text: this.action.cwd })
    details.createEl('dt', { text: '参数' })
    details.createEl('dd', {
      text: this.action.args.length > 0 ? this.action.args.join('  ') : '（无）',
      cls: 'ai-linzi-local-action-code',
    })
    details.createEl('dt', { text: '预计生成' })
    details.createEl('dd', {
      text: this.action.writes.length > 0 ? this.action.writes.join('、') : '不生成 Vault 文件',
    })
    details.createEl('dt', { text: '联网' })
    details.createEl('dd', {
      text: this.action.usesNetwork ? '这个脚本可能联网' : '本动作未声明联网',
    })
    details.createEl('dt', { text: '交给 AI' })
    details.createEl('dd', {
      text: this.action.shareOutputWithAi
        ? '会把这一步最多 4,000 字的终端输出临时交给 AI 判断（不写入对话历史）'
        : '不会把终端输出交给 AI',
    })
    this.contentEl.createEl('p', {
      text: '插件不会通过 Shell 解释这些参数，也会拒绝声明输出位置的同名文件。但脚本不是系统沙箱，仍拥有 Obsidian 当前用户权限；只允许你信任的 Skill。你可以取消，仅跳过这一步。',
      cls: 'ai-linzi-local-action-warning',
    })
    const actions = this.contentEl.createDiv({ cls: 'modal-button-container' })
    const cancel = actions.createEl('button', { text: '取消这一步' })
    cancel.onclick = () => this.finish(false)
    const confirm = actions.createEl('button', { text: '允许执行', cls: 'mod-cta' })
    confirm.onclick = () => this.finish(true)
  }

  onClose(): void {
    if (!this.resolved) {
      this.resolved = true
      this.resolve(false)
    }
    this.contentEl.empty()
  }

  private finish(confirmed: boolean): void {
    if (this.resolved) return
    this.resolved = true
    this.resolve(confirmed)
    this.close()
  }
}

function confirmLocalSkillAction(
  app: App,
  skillName: string,
  action: LocalSkillActionProposal,
): Promise<boolean> {
  return new Promise((resolve) => {
    new LocalSkillActionConfirmModal(app, skillName, action, resolve).open()
  })
}

/** 这次要撤的是改过的正文（没移动过，或移动已经撤了）。 */
const undoesWrites = (record: VaultActionRecord): boolean => record.backedUp === true && (record.moves.length === 0 || record.undoneAt !== undefined)

function confirmAction(
  app: App,
  options: {
    title: string
    message: string
    confirmLabel: string
    destructive?: boolean
  },
): Promise<boolean> {
  return new Promise((resolve) => {
    new ConfirmActionModal(
      app,
      options.title,
      options.message,
      options.confirmLabel,
      resolve,
      options.destructive,
    ).open()
  })
}

/** 最近多少次动作留着记录；太少的话，聊几轮后前面的撤回按钮就没了。 */
const VAULT_ACTION_HISTORY_MAX = 60
/** 没用过“改前留原样”的人照旧留 20 条；留过原样的多留些，免得撤回入口太早没了。 */
const keepRecentActions = (records: VaultActionRecord[]): VaultActionRecord[] =>
  records.slice(0, records.some((record) => record.backedUp) ? VAULT_ACTION_HISTORY_MAX : 20)
const BUTTON_PRESS_FEEDBACK_MS = 180
const buttonFeedbackContainers = new WeakSet<HTMLElement>()
const buttonFeedbackTimers = new WeakMap<HTMLButtonElement, number>()

/**
 * 给 AI霖子界面里的按钮统一增加轻微按下/回弹反馈。
 * 使用事件委托，后续动态渲染出来的历史行和消息按钮也自动生效；
 * 只改变本地视觉状态，不介入任何按钮原有业务逻辑。
 */
function installButtonPressFeedback(container: HTMLElement): void {
  if (buttonFeedbackContainers.has(container)) return
  buttonFeedbackContainers.add(container)

  const replay = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return
    const button = target.closest('button')
    if (!(button instanceof HTMLButtonElement) || !container.contains(button) || button.disabled) return

    const previousTimer = buttonFeedbackTimers.get(button)
    if (previousTimer !== undefined) window.clearTimeout(previousTimer)
    button.removeClass('is-ai-linzi-pressed')
    void button.offsetWidth
    button.addClass('is-ai-linzi-pressed')
    const timer = window.setTimeout(() => {
      button.removeClass('is-ai-linzi-pressed')
      buttonFeedbackTimers.delete(button)
    }, BUTTON_PRESS_FEEDBACK_MS)
    buttonFeedbackTimers.set(button, timer)
  }

  container.addEventListener('pointerdown', (event) => replay(event.target))
  container.addEventListener('keydown', (event) => {
    if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return
    replay(event.target)
  })
}

/**
 * 插件历史管理窗口。每条会话的“打开”和“删除”分开，避免用户只能清空全部。
 * 删除回调仍由 ChatView 执行，以便同时收窄云端 obsidian: 会话与本机缓存。
 */
class ChatHistoryModal extends Modal {
  constructor(
    app: App,
    private entries: ChatHistoryEntry[],
    private readonly currentSessionId: string,
    private readonly onOpenEntry: (entry: ChatHistoryEntry) => Promise<void>,
    private readonly onRenameEntry: (
      entry: ChatHistoryEntry,
      titleOverride: string | null,
    ) => Promise<ChatHistoryEntry>,
    private readonly onDeleteEntry: (entry: ChatHistoryEntry) => Promise<boolean>,
    private readonly onClearAll: () => Promise<boolean>,
  ) {
    super(app)
  }

  onOpen(): void {
    this.modalEl.addClass('ai-linzi-history-modal')
    installButtonPressFeedback(this.modalEl)
    this.setTitle('插件对话历史')
    this.renderHistory()
  }

  onClose(): void {
    this.contentEl.empty()
  }

  private renderHistory(): void {
    const { contentEl } = this
    contentEl.empty()
    contentEl.createDiv({
      text: '这里只显示 AI霖子 Obsidian 插件产生的对话，不包含网页版和微信端历史。',
      cls: 'ai-linzi-history-note',
    })

    if (this.entries.length === 0) {
      contentEl.createDiv({ text: '还没有插件对话历史', cls: 'ai-linzi-history-empty' })
      return
    }

    const list = contentEl.createDiv({ cls: 'ai-linzi-history-list' })
    for (const entry of this.entries) {
      const row = list.createDiv({ cls: 'ai-linzi-history-row' })
      const summary = row.createDiv({ cls: 'ai-linzi-history-summary' })
      const titleRow = summary.createDiv({ cls: 'ai-linzi-history-title-row' })
      // 没有手工标题时，优先用本机会话正文**重新推导**标题：0.7.71 之前存下的旧记录，
      // 标题在保存时就被 slice(0, 24) 生切过，字符串里已经没有「被截过」这个信息，
      // 只能回到正文重推才能恢复成带省略号的形态。没有本机副本时退回已存标题。
      const entryTitleState = explicitConversationTitleState({
        ...(Object.prototype.hasOwnProperty.call(entry, 'titleOverride')
          ? { titleOverride: entry.titleOverride }
          : {}),
        titleUpdatedAt: entry.titleUpdatedAt,
      })
      const baseTitle = effectiveConversationTitle(
        entry.convo?.messages,
        entryTitleState,
        entry.automaticTitle || entry.title || '未命名对话',
      )
      const fullTitle = `${entry.mode === 'interview' ? '✍️ ' : ''}${baseTitle}`
      titleRow.createSpan({
        text: truncateTitle(fullTitle),
        cls: 'ai-linzi-history-title',
        attr: { title: fullTitle },
      })
      if (entry.id === this.currentSessionId) {
        titleRow.createSpan({ text: '当前', cls: 'ai-linzi-history-current' })
      }

      // 元信息行：相对时间 + 条数 + 真实发生过的动作标记。
      // 绝对时间移到 title 里，需要查「到底哪天」时悬停即可。
      const meta = summary.createDiv({ cls: 'ai-linzi-history-time' })
      const absolute =
        Number.isFinite(entry.updatedAt) && entry.updatedAt > 0
          ? new Date(entry.updatedAt).toLocaleString('zh-CN', {
              year: 'numeric',
              month: 'numeric',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })
          : '时间未知'
      meta.createSpan({
        text: relativeTime(entry.updatedAt, Date.now()),
        attr: { title: absolute },
      })
      // facts 只来自本机副本；纯云端对话读不到就不显示，绝不编造条数。
      const facts = historyEntryFacts(entry.convo?.messages)
      if (facts) {
        meta.createSpan({ text: `${facts.messageCount} 条`, cls: 'ai-linzi-history-count' })
        if (facts.ranVaultPlan) {
          // 口径只到「整理方案」：vaultActionId 仅由 applyVaultPlan 写入，
          // 新建笔记/建文件夹/局部改写都不写，标成「动过文件」会过度声称。
          meta.createSpan({
            text: '执行过整理方案',
            cls: 'ai-linzi-history-tag is-write',
            attr: { title: '这次对话确认执行过 Vault 整理方案（移动 / 重命名）' },
          })
        }
        if (facts.madeImages) {
          meta.createSpan({
            text: '出过图',
            cls: 'ai-linzi-history-tag',
            attr: { title: '这次对话生成过图片' },
          })
        }
      }

      const actions = row.createDiv({ cls: 'ai-linzi-history-actions' })
      const openButton = actions.createEl('button', { text: '打开' })
      openButton.onclick = async () => {
        openButton.disabled = true
        try {
          await this.onOpenEntry(entry)
          this.close()
        } catch (error) {
          new Notice(`恢复对话失败:${error instanceof Error ? error.message : String(error)}`)
          openButton.disabled = false
        }
      }
      const renameButton = actions.createEl('button', { text: '改名' })
      renameButton.onclick = async () => {
        const nextTitle = await requestConversationTitle(this.app, baseTitle)
        if (nextTitle === undefined) return
        renameButton.disabled = true
        try {
          const updated = await this.onRenameEntry(entry, nextTitle)
          this.entries = this.entries.map((item) => item.id === entry.id ? updated : item)
          this.renderHistory()
        } catch (error) {
          new Notice(`修改对话标题失败:${error instanceof Error ? error.message : String(error)}`)
          renameButton.disabled = false
        }
      }
      const deleteButton = actions.createEl('button', {
        text: '删除',
        cls: 'ai-linzi-history-delete',
      })
      deleteButton.onclick = async () => {
        const confirmed = await confirmAction(this.app, {
          title: '删除插件对话',
          message: `确定删除这条插件对话“${entry.title.slice(0, 30) || '未命名对话'}”吗？\n\n只会删除这一条 AI霖子 Obsidian 插件对话；其他插件对话、网页版和微信端对话都不受影响。删除后不可恢复。`,
          confirmLabel: '删除',
          destructive: true,
        })
        if (!confirmed) return
        deleteButton.disabled = true
        try {
          if (!(await this.onDeleteEntry(entry))) {
            deleteButton.disabled = false
            return
          }
          this.entries = this.entries.filter((item) => item.id !== entry.id)
          this.renderHistory()
        } catch (error) {
          new Notice(`删除这条对话失败:${error instanceof Error ? error.message : String(error)}`)
          deleteButton.disabled = false
        }
      }
    }

    const footer = contentEl.createDiv({ cls: 'ai-linzi-history-footer' })
    const clearButton = footer.createEl('button', {
      text: '清空全部插件对话',
      cls: 'ai-linzi-history-clear',
    })
    clearButton.onclick = async () => {
      const confirmed = await confirmAction(this.app, {
        title: '清空全部插件对话',
        message: '确定清空 AI霖子 Obsidian 插件产生的云端及本机历史吗？此操作不可恢复；网页版和微信端对话不会被删除，已「存为笔记」的成稿不受影响。',
        confirmLabel: '清空全部',
        destructive: true,
      })
      if (!confirmed) return
      clearButton.disabled = true
      try {
        if (!(await this.onClearAll())) {
          clearButton.disabled = false
          return
        }
        this.entries = []
        this.renderHistory()
      } catch (error) {
        new Notice(`清空历史失败:${error instanceof Error ? error.message : String(error)}`)
        clearButton.disabled = false
      }
    }
  }
}

const MAX_SAVED_CONVOS = 30
const PLUGIN_SESSION_PREFIX = 'obsidian:'

/** 确认卡里提示整夹删除的体量；只数文件，不含子文件夹本身。 */
function countFilesInside(folder: TFolder): number {
  let count = 0
  const stack: TFolder[] = [folder]
  while (stack.length > 0) {
    const current = stack.pop()
    if (!current) continue
    for (const child of current.children) {
      if (child instanceof TFolder) stack.push(child)
      else count += 1
    }
  }
  return count
}

function uid(): string {
  return window.activeWindow.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/** 一句话都没有、也没说要用哪个工具。 */
function isEmptyNativeStep(data: Record<string, unknown>): boolean {
  return typeof data.responseId === 'string' && !(Array.isArray(data.toolCalls) && data.toolCalls.length > 0) &&
    !(typeof data.text === 'string' && data.text.trim())
}

function isRetryableNativeTransportError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /Failed to fetch|Load failed|NetworkError|ERR_CONNECTION_(?:CLOSED|RESET)|ERR_NETWORK_CHANGED|socket hang up|ECONNRESET|ETIMEDOUT/i.test(message)
}

function nativeRetryDelay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    const error = new Error('The operation was aborted')
    error.name = 'AbortError'
    return Promise.reject(error)
  }
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      window.clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      const error = new Error('The operation was aborted')
      error.name = 'AbortError'
      reject(error)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isStoredVaultActionRecord(value: unknown): value is VaultActionRecord {
  if (!isUnknownRecord(value)) return false
  return typeof value.id === 'string' &&
    typeof value.createdAt === 'number' &&
    typeof value.planTitle === 'string' &&
    Array.isArray(value.moves) &&
    Array.isArray(value.createdFolders)
}

function isStoredLocalSkillRunRecord(value: unknown): value is LocalSkillRunRecord {
  if (!isUnknownRecord(value)) return false
  return typeof value.id === 'string' &&
    typeof value.skillName === 'string' &&
    typeof value.label === 'string' &&
    typeof value.startedAt === 'number' &&
    typeof value.durationMs === 'number' &&
    Array.isArray(value.declaredOutputs) &&
    Array.isArray(value.createdOutputs)
}

/**
 * 插件会话必须使用独立命名空间。服务端只允许插件历史接口读取/删除这个前缀，
 * 因而网页端会话不会被插件历史列表拉回，也不会被插件的“清空历史”误删。
 */
function normalizePluginSessionId(value?: string): string {
  const trimmed = value?.trim()
  if (!trimmed) return `${PLUGIN_SESSION_PREFIX}${uid()}`
  return trimmed.startsWith(PLUGIN_SESSION_PREFIX) ? trimmed : `${PLUGIN_SESSION_PREFIX}${trimmed}`
}

function newPluginSessionId(): string {
  return normalizePluginSessionId(uid())
}

function compareVersions(left: string, right: string): number {
  return comparePluginVersions(left, right)
}

function responseHeader(headers: Record<string, string>, wanted: string): string {
  const hit = Object.entries(headers).find(([key]) => key.toLowerCase() === wanted.toLowerCase())
  return hit?.[1] ?? ''
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return
  const error = new Error('用户已停止当前任务')
  error.name = 'AbortError'
  throw error
}

function batchReadSummary(progress: { completed: number; truncated: number; total: number }): string {
  const whole = `已完整读取 ${progress.completed - progress.truncated}/${progress.total} 份`
  return progress.truncated > 0 ? `${whole}，另有 ${progress.truncated} 份太长、只读了前面一部分` : whole
}

function batchStoppedMessage(task: PendingVaultTask): string {
  const progress = vaultBatchProgress(task)
  if (!progress) return '⏹️ 已停止当前任务。'
  return [
    '⏹️ 已暂停这项批量任务，并保存了本机断点。',
    `${batchReadSummary(progress)}，读取中 ${progress.inProgress} 份，失败 ${progress.failed} 份，待翻目录 ${progress.pendingFolders} 个。`,
    '回到本对话说“继续”即可从未完成清单接着处理，不需要重新指定文件夹。',
  ].join('\n\n')
}

/**
 * 解析缓冲后的 UIMessage SSE 流(访谈写作路由用):只取 text-delta 正文,
 * 跳过 reasoning-delta(V4 Pro 思考过程,不该给用户看),error 事件透传。
 * 格式实测于 2026-07-21 生产环境。
 */
function extractTextFromSSE(raw: string): { text: string; error?: string } {
  let text = ''
  let error: string | undefined
  for (const line of raw.split('\n')) {
    const l = line.trim()
    if (!l.startsWith('data:')) continue
    const payload = l.slice(5).trim()
    if (!payload || payload === '[DONE]') continue
    try {
      const ev = JSON.parse(payload) as { type?: string; delta?: string; errorText?: string }
      if (ev.type === 'text-delta' && typeof ev.delta === 'string') text += ev.delta
      else if (ev.type === 'error') error = ev.errorText ?? '生成出错'
    } catch {
      /* 非 JSON 行跳过 */
    }
  }
  return { text, error }
}

// ── 插件主体 ──────────────────────────────────────────

export default class AiLinziPlugin extends Plugin {
  settings: AiLinziSettings = DEFAULT_SETTINGS
  readonly vaultSearch = new LocalVaultSearch(
    this.app,
    () => [this.settings.localSkillsFolder],
  )
  private weeklyBusinessDashboardCache: WeeklyBusinessDashboardCache | null = null
  readonly weeklyBusinessIndex = new WeeklyBusinessIndex(this.app)
  readonly vaultAgent = new LocalVaultAgent(
    this.app,
    this.vaultSearch,
    () => this.settings.localSkillsFolder,
    () => this.settings.outputFolder,
    () => this.weeklyBusinessDashboardCache,
    () => this.settings.cockpitSourcesFolder,
    () => this.settings.cockpitKnowledgeFolder,
  )
  private localSkillExecutorPromise: Promise<LocalSkillExecutor> | null = null
  private capabilitiesCache: { data: PluginCapabilities; loadedAt: number } | null = null
  /** 同一运行周期同一个远端版本只提醒一次；重启后仍未更新会再次提醒。 */
  private lastNotifiedPluginVersion: string | null = null
  /** 安装不完整的强提醒同一运行周期也只出现一次，避免切换标签页时反复打扰。 */
  private pluginBundleMismatchNotified = false
  /** 用户继续使用 Obsidian 时每 6 小时最多联网检查一次，不创建常驻轮询器。 */
  private lastPluginUpdateCheckAt = 0
  private savedConversations: SavedConvo[] = []
  /** 多对话并行时，对话列表的读-改-写必须串行，否则两个窗口会相互覆盖。 */
  private conversationMutationQueue: Promise<void> = Promise.resolve()
  /** Obsidian data.json 是整体快照；所有保存串行化，避免设置与对话同时落盘丢数据。 */
  private settingsSaveQueue: Promise<void> = Promise.resolve()
  private savedIllustrationJobs: unknown[] = []
  readonly activeIllustrationDeliveries = new Set<string>()
  /** 正在存新稿的那几条消息；重启后是空的，用来认出上次存到一半的。 */
  readonly savingDraftMessages = new Set<string>()
  /** 正在执行或另存的确认卡：「确认修改」和「另存一份」只能进行一个。 */
  readonly busyCards = new Set<string>()
  private imageStyleContext: SavedImageStyleContext | null = null
  private vaultActionHistory: VaultActionRecord[] = []
  private localSkillRunHistory: LocalSkillRunRecord[] = []
  private wechatInboxState: WechatInboxPersistedState = defaultWechatInboxState()
  private pendingWechatWriterJob: PendingWechatWriterJob | null = null
  private pluginUnloaded = false
  private wechatInbox: WechatInboxManager | null = null
  private wechatInboxRuntimeStatus: WechatInboxRuntimeStatus = {
    kind: 'stopped',
    text: '尚未启动',
  }
  /** 当前 JS 生命周期里仍在执行的本机技能状态；插件重载后会自然清空。 */
  private readonly activeLocalSkillStatusIds = new Set<string>()
  /**
   * 最近一次激活且仍然打开的笔记。它只用于侧边面板获得焦点后的界面衔接，
   * 不能把已经关闭的标签页或 Obsidian“最近打开记录”重新解释为读取授权。
   */
  lastActiveFile: TFile | null = null
  /**
   * 旧默认目录孤儿检查(0.7.53)：早期版本"我的 Skills"默认目录是 system/skills，
   * 默认值改为 05_System/Skills 后，旧目录里创建的技能被静默遗弃、列表里看不到
   * (Alina 主库 d5-local-skill-test 实锤)。启动时旧目录仍有技能且不等于当前
   * 设置 → 提醒用户迁移；只提醒不代动文件。
   */
  private warnOrphanLocalSkills() {
    // 启动性提示绝不允许影响插件加载：任何异常静默吞掉。
    try {
      const configured = normalizeLocalSkillRoot(this.settings.localSkillsFolder)
      if (configured === LEGACY_LOCAL_SKILL_ROOT) return
      const legacy = this.app.vault.getAbstractFileByPath(LEGACY_LOCAL_SKILL_ROOT)
      if (!(legacy instanceof TFolder)) return
      let count = 0
      const stack: TFolder[] = [legacy]
      while (stack.length > 0) {
        const folder = stack.pop()
        if (!folder) continue
        for (const child of folder.children) {
          if (child instanceof TFolder) stack.push(child)
          else if (child.name.toLowerCase() === 'skill.md') count += 1
        }
      }
      if (count === 0) return
      new Notice(
        `发现旧目录 ${LEGACY_LOCAL_SKILL_ROOT}/ 里还有 ${count} 个技能，当前“我的 Skills”目录是 ${configured}/，` +
          '旧技能不会被读取。把技能文件夹整体移动过去即可继续使用（可直接拖拽，或让 AI霖子帮你移动）。',
        12_000,
      )
    } catch {
      // 静默：孤儿提醒是锦上添花，不能变成启动风险。
    }
  }

  /**
   * manifest 和实际运行的 main.js 版本不一致，说明更新只替换了一部分文件，
   * 正是“设置显示最新版、菜单仍是旧版”的状态。只提醒，不触碰插件文件。
   */
  private warnIfPluginBundleVersionMismatch(): boolean {
    const bundledVersion = typeof __AI_LINZI_BUILD_VERSION__ === 'string'
      ? __AI_LINZI_BUILD_VERSION__
      : this.manifest.version
    if (!isPluginBundleVersionMismatch(this.manifest.version, bundledVersion)) return false
    if (this.pluginBundleMismatchNotified) return true
    this.pluginBundleMismatchNotified = true
    new Notice(
      `${PLUGIN_UPDATE_NOTICE_TEXT}。当前安装没有完整加载（界面版本 ${this.manifest.version}，运行版本 ${bundledVersion}），` +
        '请到“设置 → 第三方插件”重新检查更新，并完全退出后重启 Obsidian。',
      20_000,
    )
    return true
  }

  /**
   * 官方市场版不包含自更新器：这里只读取 AI霖子后端已经公开的最新版本头。
   * 用户仍通过 Obsidian 官方“检查更新”完成安装。网络或服务异常静默失败，
   * 绝不能让一个提醒影响插件加载、聊天、Vault 或已有付费功能。
   */
  private async checkForPluginUpdate(): Promise<void> {
    if (this.warnIfPluginBundleVersionMismatch()) return
    const now = Date.now()
    if (now - this.lastPluginUpdateCheckAt < PLUGIN_UPDATE_CHECK_INTERVAL_MS) return
    this.lastPluginUpdateCheckAt = now
    try {
      const response = await requestUrl({
        url: `${OFFICIAL_SERVER_URL}/api/plugin/v1/capabilities?updateCheck=${encodeURIComponent(this.manifest.version)}`,
        method: 'GET',
        headers: {
          'Cache-Control': 'no-cache',
          'X-AI-Linzi-Plugin-Version': this.manifest.version,
        },
        throw: false,
      })
      const latestVersion = responseHeader(
        response.headers,
        'X-AI-Linzi-Latest-Plugin-Version',
      ).trim()
      if (!isPluginUpdateAvailable(this.manifest.version, latestVersion)) return
      if (this.lastNotifiedPluginVersion === latestVersion) return
      this.lastNotifiedPluginVersion = latestVersion
      new Notice(
        `${PLUGIN_UPDATE_NOTICE_TEXT}（当前 ${this.manifest.version}，最新 ${latestVersion}）。` +
          '请到“设置 → 第三方插件”点击“检查更新”，更新后完全退出并重启 Obsidian。',
        20_000,
      )
    } catch {
      // 更新提醒不是业务能力；断网、限流或服务异常都静默，不打扰用户。
    }
  }

  async onload() {
    this.pluginUnloaded = false
    await this.loadSettings()
    void pruneVaultRuns(this.app).catch(() => { /* Retry cache housekeeping on next launch. */ })
    this.wechatInbox = new WechatInboxManager({
      app: this.app,
      pluginVersion: this.manifest.version,
      inboxFolder: () => this.settings.wechatInboxFolder,
      connection: () => this.getWechatInboxConnection(),
      state: () => this.wechatInboxState,
      persistState: async (state) => {
        this.wechatInboxState = storedWechatInboxState(state)
        await this.saveSettings()
      },
      reportStatus: (status) => {
        this.wechatInboxRuntimeStatus = status
      },
    })

    // 插件重载时 active leaf 可能正好是右侧对话面板；先从仍打开的 Markdown
    // 标签页恢复“用户刚才在看的笔记”，避免勾选成功却拿不到正文。
    this.rememberCurrentMarkdownFile()
    this.app.workspace.onLayoutReady(() => {
      this.rememberCurrentMarkdownFile()
      this.warnOrphanLocalSkills()
      void this.checkForPluginUpdate()
      void recoverPendingWechatWriter(this)
      void this.vaultSearch.initialize()
      void this.weeklyBusinessIndex.initialize()
      this.wechatInbox?.start()
      this.registerEvent(
        this.app.vault.on('create', (file) => {
          if (file instanceof TFile) void this.vaultSearch.handleCreate(file)
        }),
      )
      this.registerEvent(
        this.app.vault.on('modify', (file) => {
          if (file instanceof TFile) void this.vaultSearch.handleModify(file)
        }),
      )
      this.registerEvent(
        this.app.vault.on('delete', (file) => {
          void this.vaultSearch.handleDelete(file.path)
        }),
      )
      this.registerEvent(
        this.app.vault.on('rename', (file, oldPath) => {
          void this.renameExcludedPaths(oldPath, file.path)
          if (file instanceof TFile) void this.vaultSearch.handleRename(file, oldPath)
          else {
            void this.vaultSearch.handleDelete(oldPath)
            this.vaultSearch.clear()
          }
        }),
      )
    })

    this.registerEvent(
      this.app.workspace.on('active-leaf-change', () => {
        this.rememberCurrentMarkdownFile()
        void this.checkForPluginUpdate()
      }),
    )
    this.registerEvent(
      this.app.workspace.on('file-open', (file) => {
        if (file?.extension.toLowerCase() === 'md') this.lastActiveFile = file
        else this.rememberCurrentMarkdownFile()
      }),
    )

    this.registerView(VIEW_TYPE_CHAT, (leaf) => new ChatView(leaf, this))
    this.registerView(VIEW_TYPE_CONTENT_DASHBOARD, (leaf) => new ContentDashboardView(leaf, this))
    this.registerView(VIEW_TYPE_COCKPIT, (leaf) => new CockpitView(leaf, this))
    this.registerMarkdownCodeBlockProcessor(
      DYNAMIC_DASHBOARD_CODE_BLOCK,
      (source, el, context) => {
        const component = renderDynamicDashboardBlock(
          this.app,
          {
            isProtectedPath: (path) => isProtectedVaultPath(path, this.settings.localSkillsFolder),
            openPath: async (path) => {
              if (isProtectedVaultPath(path, this.settings.localSkillsFolder)) {
                new Notice('该路径属于插件保护范围，不能从动态工作台打开')
                return
              }
              const item = this.app.vault.getAbstractFileByPath(path)
              if (item instanceof TFile) {
                await this.app.workspace.getLeaf(true).openFile(item)
                return
              }
              new Notice(item instanceof TFolder ? `文件夹：${item.path}` : `路径已经移动或删除：${path}`)
            },
          },
          source,
          el,
        )
        if (component) context.addChild(component)
      },
    )

    // 三个入口共用 AI霖子 Q 版色板，但保持头像/内容看板/经营驾驶舱各自可辨认。
    addIcon(AI_LINZI_RIBBON_ICON_ID, AI_LINZI_RIBBON_ICON_SVG)
    addIcon(AI_LINZI_CONTENT_DASHBOARD_ICON_ID, AI_LINZI_CONTENT_DASHBOARD_ICON_SVG)
    addIcon(AI_LINZI_COCKPIT_ICON_ID, AI_LINZI_COCKPIT_ICON_SVG)
    this.addRibbonIcon(AI_LINZI_RIBBON_ICON_ID, 'AI霖子对话', () => this.activateChatView())
    this.addRibbonIcon(
      AI_LINZI_CONTENT_DASHBOARD_ICON_ID,
      'AI霖子内容发布看板',
      () => this.activateContentDashboard(),
    )
    this.addRibbonIcon(AI_LINZI_COCKPIT_ICON_ID, '一人公司驾驶舱', () => this.activateCockpit())

    this.addCommand({
      id: 'open-chat',
      name: '打开对话面板',
      callback: () => this.activateChatView(),
    })

    this.addCommand({
      id: 'open-parallel-chat',
      name: '在新标签页开始并行对话',
      callback: () => this.activateNewChatView(),
    })

    this.addCommand({
      id: 'test-connection',
      name: '测试连接',
      callback: () => this.testConnection(),
    })

    this.addCommand({
      id: 'connect-wechat-inbox',
      name: '连接微信收件箱',
      callback: () => this.openWechatInboxConnection(),
    })

    this.addCommand({
      id: 'open-content-dashboard',
      name: '打开内容发布看板',
      callback: () => this.activateContentDashboard(),
    })

    this.addCommand({
      id: 'recover-illustration-images',
      name: '找回已生成图片',
      callback: () => openIllustrationRecovery(this),
    })

    this.addCommand({
      id: 'open-cockpit',
      name: '打开一人公司驾驶舱',
      callback: () => this.activateCockpit(),
    })

    this.addCommand({
      id: 'undo-last-vault-organization',
      name: '撤销上一次 AI Vault 整理',
      callback: () => void this.undoLastVaultAction(),
    })

    // ── M2:四技能 + 喂库(笔记即输入);三入口共用 SKILL_ACTIONS ──
    for (const c of SKILL_ACTIONS) {
      this.addCommand({ id: c.id, name: c.name, callback: () => void c.fn(this) })
    }

    // 编辑器右键菜单(编辑模式正文;对话面板按钮是主入口,这里是顺手入口)
    this.registerEvent(
      this.app.workspace.on('editor-menu', (menu) => {
        for (const c of SKILL_ACTIONS) {
          menu.addItem((item) =>
            item
              .setTitle(`AI霖子:${c.name.split(':')[0]}`)
              .setIcon('sparkles')
              .onClick(() => void c.fn(this)),
          )
        }
      }),
    )

    this.addSettingTab(new AiLinziSettingTab(this.app, this))
  }

  rememberCurrentMarkdownFile(): TFile | null {
    const openFiles = this.app.workspace
      .getLeavesOfType('markdown')
      .map((leaf) => (leaf.view instanceof MarkdownView ? leaf.view.file : null))
      .filter((file): file is TFile => Boolean(file))
    const active = this.app.workspace.getActiveFile()
    const recentRootLeaf = this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit)
    const selectedPath = selectCurrentOpenMarkdownPath({
      activePath: active?.extension.toLowerCase() === 'md' ? active.path : undefined,
      recentRootPath:
        recentRootLeaf?.view instanceof MarkdownView
          ? recentRootLeaf.view.file?.path
          : undefined,
      lastActivePath: this.lastActiveFile?.path,
      openPaths: openFiles.map((file) => file.path),
    })
    const selected = selectedPath
      ? openFiles.find((file) => file.path === selectedPath) ?? null
      : null
    this.lastActiveFile = selected
    return selected
  }

  onunload(): void {
    this.pluginUnloaded = true
    // Obsidian 官方规范:卸载时不 detach leaves(用户布局归用户)
    this.vaultSearch.dispose()
    this.weeklyBusinessIndex.dispose()
    this.wechatInbox?.stop(false)
  }

  async loadSettings() {
    const raw = ((await this.loadData()) ?? {}) as AiLinziPluginData
    const {
      token: legacyToken,
      wechatAppSecret: legacyWechatSecret,
      vaultSearchExcludedFolders: legacyVaultSearchExcludedFolders,
      lastUpdateCheckAt: legacyLastUpdateCheckAt,
      attachNoteDefault: legacyAttachNoteDefault,
      cleanChatDefaultsV1: legacyCleanChatDefaultsV1,
      wechatInboxEnabled: legacyWechatInboxEnabled,
      conversations,
      illustrationJobs,
      imageStyleContext,
      vaultActionHistory,
      localSkillRunHistory,
      weeklyBusinessDashboardCache,
      wechatInboxState,
      pendingWechatWriterJob,
      ...safeSettings
    } = raw
    this.savedConversations = Array.isArray(conversations) ? conversations : []
    this.savedIllustrationJobs = Array.isArray(illustrationJobs) ? illustrationJobs : []
    this.imageStyleContext = storedImageStyleContext(imageStyleContext)
    this.vaultActionHistory = Array.isArray(vaultActionHistory)
      ? keepRecentActions(vaultActionHistory.filter(isStoredVaultActionRecord))
      : []
    this.localSkillRunHistory = Array.isArray(localSkillRunHistory)
      ? localSkillRunHistory.filter(isStoredLocalSkillRunRecord).slice(0, 50)
      : []
    this.weeklyBusinessDashboardCache = storedWeeklyBusinessDashboardCache(
      weeklyBusinessDashboardCache,
    )
    this.wechatInboxState = storedWechatInboxState(wechatInboxState)
    this.pendingWechatWriterJob = storedPendingWechatWriterJob(pendingWechatWriterJob)
    this.settings = Object.assign({}, DEFAULT_SETTINGS, safeSettings)
    let migrated =
      legacyVaultSearchExcludedFolders !== undefined ||
      legacyLastUpdateCheckAt !== undefined ||
      legacyAttachNoteDefault !== undefined ||
      legacyCleanChatDefaultsV1 !== undefined ||
      legacyWechatInboxEnabled !== undefined
    // Fish Audio 已用 S3 接替 S2.1，且不会自动切换；旧选择在本机平移到同档新模型。
    const fishModel = normalizeArticleVideoFishModel(this.settings.articleVideoFishModel)
    if (this.settings.articleVideoFishModel !== fishModel) {
      this.settings.articleVideoFishModel = fishModel
      migrated = true
    }
    // 学员正式版只连接 AI霖子官方后端，避免误按第三方教程把连接密钥和笔记
    // 发送到陌生服务器。localhost 仅保留给本机开发联调。
    if (
      this.settings.serverUrl !== OFFICIAL_SERVER_URL &&
      !/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/?$/i.test(this.settings.serverUrl)
    ) {
      this.settings.serverUrl = OFFICIAL_SERVER_URL
      migrated = true
    }

    // 学员只需要粘贴密钥值。SecretStorage 的条目名是实现细节，统一迁移到
    // 两个固定且不在界面暴露的内部 ID。固定条目已有值时优先保留，避免旧
    // 自定义条目中的过期值覆盖用户刚更新的密钥。
    // ⚠️ Obsidian 1.13 起 secretStorage 对不合规条目名会抛错（写入必抛，读取
    // 目前不抛但不担保，旧版插件的自定义条目名可能是中文/大写）；整段迁移
    // 逐条兜底，绝不能让存储异常炸掉 loadSettings（2026-08-18 AppSecret 事故）。
    const safeGetSecret = (id: string): string => {
      try {
        return this.app.secretStorage.getSecret(id)?.trim() ?? ''
      } catch {
        return ''
      }
    }
    const safeSetSecret = (id: string, value: string): void => {
      try {
        this.app.secretStorage.setSecret(id, value)
      } catch (error) {
        console.error('[ai-linzi] secret migration write failed:', error)
      }
    }
    const previousTokenId = this.settings.tokenSecretId.trim()
    const fixedToken = safeGetSecret(DEFAULT_TOKEN_SECRET_ID)
    const previousToken =
      previousTokenId && previousTokenId !== DEFAULT_TOKEN_SECRET_ID
        ? safeGetSecret(previousTokenId)
        : ''
    const tokenToKeep = fixedToken || legacyToken?.trim() || previousToken
    if (tokenToKeep && tokenToKeep !== fixedToken) {
      safeSetSecret(DEFAULT_TOKEN_SECRET_ID, tokenToKeep)
    }
    if (legacyToken !== undefined) migrated = true
    // 0.7.54：一个值都没取到时绝不覆盖旧条目名指针——0.6.0~0.6.17 的用户条目名是自己填的
    // （可能含中文/大写，Obsidian 1.13 读取不担保）；抹掉指针后原值永远找不回、也无法诊断。
    if (this.settings.tokenSecretId !== DEFAULT_TOKEN_SECRET_ID) {
      if (tokenToKeep) {
        this.settings.tokenSecretId = DEFAULT_TOKEN_SECRET_ID
        migrated = true
      } else {
        console.warn(
          `[ai-linzi] 旧密钥条目「${previousTokenId}」当前读不到值，保留指针不覆盖，等下次启动重试`,
        )
      }
    }

    const previousWechatId = this.settings.wechatAppSecretId.trim()
    const fixedWechat = safeGetSecret(DEFAULT_WECHAT_SECRET_ID)
    const previousWechat =
      previousWechatId && previousWechatId !== DEFAULT_WECHAT_SECRET_ID
        ? safeGetSecret(previousWechatId)
        : ''
    const wechatToKeep = fixedWechat || legacyWechatSecret?.trim() || previousWechat
    if (wechatToKeep && wechatToKeep !== fixedWechat) {
      safeSetSecret(DEFAULT_WECHAT_SECRET_ID, wechatToKeep)
    }
    if (legacyWechatSecret !== undefined) migrated = true
    if (this.settings.wechatAppSecretId !== DEFAULT_WECHAT_SECRET_ID) {
      if (wechatToKeep) {
        this.settings.wechatAppSecretId = DEFAULT_WECHAT_SECRET_ID
        migrated = true
      } else {
        console.warn(
          `[ai-linzi] 旧 AppSecret 条目「${previousWechatId}」当前读不到值，保留指针不覆盖，等下次启动重试`,
        )
      }
    }
    // 驾驶舱目录默认名历史上改过两跳：0.6.36 中文名→inbox/raw/wiki/output（打卡营模板），
    // 0.7.14 再→000_Inbox/01_Raw/02_Wiki/04_Output。0.7.54 修复：旧实现只迁第一跳、且漏了
    // output，导致 0.6.36~0.7.13 的老用户四张「第二大脑」卡永久显示 0 且没有任何提示
    // （空状态要四项全空才提示，有默认值就永不触发）。现在把每个历史默认值都直接迁到当前默认，
    // 用户自定义过的一律不动。
    const cockpitFolderKeys = [
      'cockpitInboxFolder',
      'cockpitSourcesFolder',
      'cockpitKnowledgeFolder',
      'cockpitOutputFolder',
    ] as const
    const cockpitLegacyDefaults: Record<(typeof cockpitFolderKeys)[number], string[]> = {
      cockpitInboxFolder: ['收件箱', 'inbox'],
      cockpitSourcesFolder: ['原始素材', 'raw'],
      cockpitKnowledgeFolder: ['知识库', 'wiki'],
      cockpitOutputFolder: ['对外输出', 'output'],
    }
    for (const key of cockpitFolderKeys) {
      const current = this.settings[key]
      if (cockpitLegacyDefaults[key].includes(current) && current !== DEFAULT_SETTINGS[key]) {
        this.settings[key] = DEFAULT_SETTINGS[key]
        migrated = true
      }
    }
    if (migrated) await this.saveSettings()
  }

  /** 0.7.54：与 loadSettings 同款兜底。存储异常在 9 个调用点会抛英文原始异常给用户，
   *  这里统一吞成空值，由上层显示「还没连接 AI霖子」的中文引导。 */
  getApiToken(): string {
    try {
      return this.app.secretStorage.getSecret(DEFAULT_TOKEN_SECRET_ID)?.trim() ?? ''
    } catch {
      return ''
    }
  }

  async setApiToken(value: string): Promise<void> {
    this.writeSecretOrExplain(DEFAULT_TOKEN_SECRET_ID, value.trim(), 'AI霖子账号连接凭证')
    this.settings.tokenSecretId = DEFAULT_TOKEN_SECRET_ID
    this.capabilitiesCache = null // 换密钥=换账号,旧权益缓存立即作废
    await this.saveSettings()
  }

  /**
   * 密钥写入 + 回读自检（Obsidian 1.13 起 setSecret 会对不合规条目名抛错；
   * 2026-08-18 公众号 AppSecret「填了也存不上、一直提示」事故：旧版插件的
   * 自定义条目名在 1.13 上写入抛错且无任何提示。固定条目名本身合法，此处
   * 兜底任何未来的存储异常，保证失败一定可见、绝不静默。）
   */
  private writeSecretOrExplain(id: string, value: string, label: string): boolean {
    try {
      this.app.secretStorage.setSecret(id, value)
    } catch (error) {
      new Notice(
        `${label}保存失败：${error instanceof Error ? error.message : String(error)}。请重启 Obsidian 后重试。`,
        10000,
      )
      return false
    }
    let readBack = ''
    try {
      readBack = this.app.secretStorage.getSecret(id)?.trim() ?? ''
    } catch {
      readBack = ''
    }
    if (value && readBack !== value) {
      new Notice(`${label}保存后校验失败（存储未生效）。请重启 Obsidian 后重新填写。`, 10000)
      return false
    }
    return true
  }

  /** 打开本插件的设置页(空状态引导按钮用;Obsidian 未公开类型,窄接口断言) */
  openPluginSettings(): void {
    const app = this.app as unknown as {
      setting?: { open: () => void; openTabById: (id: string) => void }
    }
    app.setting?.open()
    app.setting?.openTabById(this.manifest.id)
  }

  getWechatAppSecret(): string {
    try {
      return this.app.secretStorage.getSecret(DEFAULT_WECHAT_SECRET_ID)?.trim() ?? ''
    } catch {
      return ''
    }
  }

  async setWechatAppSecret(value: string): Promise<void> {
    this.writeSecretOrExplain(DEFAULT_WECHAT_SECRET_ID, value.trim(), '公众号 AppSecret')
    this.settings.wechatAppSecretId = DEFAULT_WECHAT_SECRET_ID
    await this.saveSettings()
  }

  getFishAudioApiKey(): string {
    try {
      return this.app.secretStorage.getSecret(DEFAULT_FISH_AUDIO_SECRET_ID)?.trim() ?? ''
    } catch {
      return ''
    }
  }

  async setFishAudioApiKey(value: string): Promise<void> {
    this.writeSecretOrExplain(DEFAULT_FISH_AUDIO_SECRET_ID, value.trim(), 'Fish Audio API Key')
    await this.saveSettings()
  }

  getWechatInboxConnection(): WechatInboxConnection | null {
    try {
      const saved = this.app.secretStorage.getSecret(DEFAULT_WECHAT_INBOX_SECRET_ID)?.trim() ?? ''
      return saved ? parseWechatInboxConnection(saved) : null
    } catch {
      return null
    }
  }

  getWechatInboxRuntimeStatus(): WechatInboxRuntimeStatus {
    return this.wechatInboxRuntimeStatus
  }

  openWechatInboxConnection(onConnected?: () => void): void {
    new WechatInboxConnectModal({
      app: this.app,
      pluginVersion: this.manifest.version,
      existingConnection: this.getWechatInboxConnection(),
      onConnected: async (connection) => {
        const previous = this.getWechatInboxConnection()
        const saved = this.writeSecretOrExplain(
          DEFAULT_WECHAT_INBOX_SECRET_ID,
          serializeWechatInboxConnection(connection),
          '微信收件箱连接',
        )
        if (!saved) throw new Error('微信收件箱连接没有安全保存，请重启 Obsidian 后重试')
        if (!previous || previous.botId !== connection.botId || previous.userId !== connection.userId) {
          this.wechatInboxState = defaultWechatInboxState()
        }
        await this.saveSettings()
        this.wechatInbox?.restart()
        onConnected?.()
      },
    }).open()
  }

  async setWechatInboxFolder(folder: string): Promise<void> {
    this.settings.wechatInboxFolder = normalizeWechatInboxFolder(folder)
    await this.saveSettings()
  }

  /** 官方内置 Article to Video：打开主对话脚本审稿流程。 */
  async runArticleToVideo(format: ArticleVideoFormat = 'vertical', requestText = ''): Promise<void> {
    await this.activateChatView()
    const view = this.activeChatView()
    if (!view) throw new Error('AI霖子主对话没有打开，请重新点击一次。')
    await view.startArticleVideoWorkflow(requestText, false, format)
  }

  private articleVideoEnvironment(
    skillName: string,
    proposal: LocalSkillActionProposal,
    _context: ActiveLocalSkillContext,
  ): Readonly<Record<string, string>> {
    if (skillName.toLowerCase() !== 'article-to-video') return {}
    const script = proposal.args[0]?.replace(/\\/g, '/') ?? ''
    if (!/^\$SKILL\/scripts\/(?:doctor|narrate)\.mjs$/i.test(script)) return {}
    const apiKey = this.getFishAudioApiKey()
    const voiceId = this.settings.articleVideoFishVoiceId.trim()
    if (/\/narrate\.mjs$/i.test(script) && (!apiKey || !voiceId)) {
      throw new Error('Fish Audio 尚未配置完整。请到 AI霖子设置填写 API Key 与自己的音色 ID。')
    }
    return {
      ARTICLE_VIDEO_TTS_PROVIDER: 'fish',
      FISH_API_KEY: apiKey,
      FISH_AUDIO_VOICE_ID: voiceId,
      FISH_AUDIO_MODEL: normalizeArticleVideoFishModel(this.settings.articleVideoFishModel),
    }
  }

  // ── 会话与短期配图任务持久化（统一使用 Obsidian 插件数据 API） ──

  async loadConvos(): Promise<SavedConvo[]> {
    return this.savedConversations.map((convo) => applyConversationTitleState({
      ...convo,
      id: normalizePluginSessionId(convo.id),
      pendingVaultTask: storedPendingVaultTask(convo.pendingVaultTask) ?? undefined,
    }, savedConversationTitleState(convo)))
  }

  private enqueueConversationMutation<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.conversationMutationQueue.then(operation, operation)
    this.conversationMutationQueue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  async saveConvo(convo: SavedConvo): Promise<void> {
    await this.enqueueConversationMutation(async () => {
      const normalized = applyConversationTitleState({
        ...convo,
        id: normalizePluginSessionId(convo.id),
        pendingVaultTask: storedPendingVaultTask(convo.pendingVaultTask) ?? undefined,
      }, savedConversationTitleState(convo))
      const list = this.savedConversations
        .map((saved) => applyConversationTitleState({
          ...saved,
          id: normalizePluginSessionId(saved.id),
        }, savedConversationTitleState(saved)))
        .filter((saved) => saved.id !== normalized.id)
      list.unshift(normalized)
      list.sort((a, b) => b.updatedAt - a.updatedAt)
      this.savedConversations = list.slice(0, MAX_SAVED_CONVOS)
      await this.saveSettings()
    })
  }

  async saveConvoTitle(
    sessionId: string,
    state: ConversationTitleState,
  ): Promise<SavedConvo | null> {
    return this.enqueueConversationMutation(async () => {
      const targetId = normalizePluginSessionId(sessionId)
      const existing = this.savedConversations.find(
        (convo) => normalizePluginSessionId(convo.id) === targetId,
      )
      if (!existing) return null
      const updated = applyConversationTitleState({ ...existing, id: targetId }, state)
      const list = this.savedConversations.filter(
        (convo) => normalizePluginSessionId(convo.id) !== targetId,
      )
      list.unshift(updated)
      list.sort((a, b) => b.updatedAt - a.updatedAt)
      this.savedConversations = list.slice(0, MAX_SAVED_CONVOS)
      await this.saveSettings()
      return updated
    })
  }

  async deleteAllConvos(): Promise<void> {
    await this.enqueueConversationMutation(async () => {
      this.savedConversations = []
      await this.saveSettings()
    })
  }

  async deleteConvo(sessionId: string): Promise<void> {
    await this.enqueueConversationMutation(async () => {
      const targetId = normalizePluginSessionId(sessionId)
      this.savedConversations = this.savedConversations
        .filter((convo) => normalizePluginSessionId(convo.id) !== targetId)
        .slice(0, MAX_SAVED_CONVOS)
      await this.saveSettings()
    })
  }

  getIllustrationJobsData(): unknown[] {
    return [...this.savedIllustrationJobs]
  }

  async setIllustrationJobsData(jobs: unknown[]): Promise<void> {
    this.savedIllustrationJobs = jobs.slice(-100)
    await this.saveSettings()
  }

  async rememberImageStyleContext(
    input: Omit<SavedImageStyleContext, 'updatedAt'>,
  ): Promise<void> {
    const referencePaths = [...new Set(input.referencePaths.map((path) => normalizePath(path)))]
      .filter((path) => {
        const file = this.app.vault.getAbstractFileByPath(path)
        return file instanceof TFile && /^(?:png|jpe?g|webp)$/i.test(file.extension)
      })
      .slice(0, 3)
    if (referencePaths.length === 0) return
    this.imageStyleContext = {
      ...input,
      referencePaths,
      notePath: input.notePath ? normalizePath(input.notePath) : undefined,
      updatedAt: Date.now(),
    }
    await this.saveSettings()
  }

  recentImageStyleReferencePaths(): string[] {
    const context = this.imageStyleContext
    if (!context || context.updatedAt < Date.now() - IMAGE_STYLE_CONTEXT_MAX_AGE_MS) return []
    return context.referencePaths.filter((path) => {
      const file = this.app.vault.getAbstractFileByPath(path)
      return file instanceof TFile && /^(?:png|jpe?g|webp)$/i.test(file.extension)
    })
  }

  getVaultActionRecord(id?: string): VaultActionRecord | undefined {
    if (id) return this.vaultActionHistory.find((record) => record.id === id)
    // 0.7.54：「撤销上一次」必须真的指向最近一次整理。旧实现跳过所有无移动记录的
    // 操作去捞更早的一条，用户刚删完文件夹按撤销，撤掉的却是几天前的改名。
    // 又移动又改正文的，两样分开撤：先撤了一样，另一样还在。
    return this.vaultActionHistory.find((record) => record.backedUp
      ? !record.writesUndoneAt || (record.moves.length > 0 && !record.undoneAt)
      : !record.undoneAt)
  }

  captureVaultWriteSnapshots(plan: VaultOrganizePlan): VaultWriteSnapshot[] {
    return this.vaultAgent.captureWriteSnapshots(plan)
  }

  /** 供跨轮任务状态记录文件版本快照；文件不存在时返回 null。 */
  vaultFileStat(path: string): VaultWriteSnapshot | null {
    const file = this.app.vault.getAbstractFileByPath(path)
    return file instanceof TFile
      ? { path: file.path, mtime: file.stat.mtime, size: file.stat.size }
      : null
  }

  async applyVaultPlan(
    plan: VaultOrganizePlan,
    writeSnapshots: VaultWriteSnapshot[] = [],
    /** 卡片上给用户看过的原文；点确认时文件已经不是它就停下。 */
    shown?: ReadonlyMap<string, string>,
    /** 原样留好、马上要动手时告诉卡片编号，卡片先记下来。 */
    onStart?: (id: string) => Promise<void>,
  ): Promise<VaultActionRecord> {
    const changesNotes = plan.operations.some((operation) =>
      operation.type === 'append_note' || operation.type === 'replace_note' || operation.type === 'update_note')
    // 卡片上已经给他看过对比的，不管这会儿开关变没变，都按留原样的做法来。
    const backups = (this.autoSaveCached() || shown) && changesNotes ? await this.noteBackups() : undefined
    let started = ''
    let done: VaultActionRecord | undefined
    const others = () => this.vaultActionHistory.filter((one) => one.id !== started)
    try {
      const record = await this.vaultAgent.applyPlan(plan, writeSnapshots, backups ? {
        backups,
        shown,
        started: async (pending) => {
          started = pending.id
          this.runningActions.add(started)
          this.vaultActionHistory = keepRecentActions([pending, ...others()])
          await this.saveSettings()
          await onStart?.(started)
        },
      } : undefined)
      done = record
      this.vaultActionHistory = keepRecentActions([record, ...others()])
      await this.saveSettings()
      if (backups) {
        void pruneNoteBackups(backups, record.id).catch((error) => console.warn('[ai-linzi] note backup prune failed:', error))
      }
      return record
    } catch (error) {
      if (done && (started || this.autoSaveCached())) {
        // 文件已经建好、改好，只是执行记录没写进硬盘：不能说没做成，再点一次会多出一份。开着时照样能撤回；重开后按动手前那一笔撤回。
        console.warn('[ai-linzi] vault action record not saved:', error)
        new Notice('已经做好了，但这次的执行记录没能存下来。要撤回的话，请先别关 Obsidian。', 9000)
        return done
      }
      if (started && !(error instanceof Error && error.message.includes('自动回滚仍有'))) {
        // 没改成，也已经退回原样：刚才那一笔不留。有退不回去的，留着让他能撤回。
        this.vaultActionHistory = others()
        await this.saveSettings().catch((problem) => console.warn('[ai-linzi] vault action record not saved:', problem))
      }
      throw error
    } finally {
      this.runningActions.delete(started)
    }
  }

  /** 正在往笔记里写的那几次。 */
  readonly runningActions = new Set<string>()

  /** 撤回改过的正文；后来又动过的不碰，记在 undoKept 里给用户看。 */
  async undoVaultWrites(id: string): Promise<VaultActionRecord> {
    const record = this.vaultActionHistory.find((one) => one.id === id)
    if (!record?.backedUp) throw new Error('没有找到这次修改的记录')
    if (this.runningActions.has(id)) throw new Error(STILL_WRITING_MESSAGE)
    record.undoKept = await this.vaultAgent.undoWrites(record, await this.noteBackups())
    record.writesUndoneAt = Date.now()
    await this.saveUndone()
    await this.stepBackSavedDrafts(id).catch((error: unknown) => console.warn('[ai-linzi] draft record not saved:', error))
    return record
  }

  /** 这次改过的那几篇：改之前、改完时各是什么样（只给指纹），撤回来没有。 */
  async writtenNotes(id: string): Promise<{ path: string; before: string; after: string; undone: boolean }[]> {
    const backup = await (await this.noteBackups()).get(id)
    return (backup?.items ?? []).filter((item) => item.reached)
      .map((item) => ({ path: item.path, before: draftHash(item.before), after: draftHash(item.after), undone: item.undone === true }))
  }

  /** 在别的对话里撤回的：那条对话里记着的存稿也跟着退回去。 */
  private async stepBackSavedDrafts(id: string): Promise<void> {
    const restored = (await this.writtenNotes(id)).filter((note) => note.undone)
    if (restored.length === 0) return
    await this.enqueueConversationMutation(async () => {
      if (this.savedConversations.filter((convo) => stepBackDrafts(convo.messages, id, restored)).length > 0) await this.saveSettings()
    })
  }

  /** 撤回了的那几篇，把 AI 改好的那一版各另存一份。 */
  async keepUndoneCopies(id: string): Promise<string[]> {
    const undone = (await this.writtenNotes(id)).filter((note) => note.undone)
    if (undone.length === 0) throw new Error('改好的那一版已经不在这台电脑上了（只留最近 30 天）')
    const paths: string[] = []
    for (const note of undone) paths.push(await this.vaultAgent.saveOriginalCopy(id, note.path, await this.noteBackups(), 'after'))
    return paths
  }

  async keepOriginalCopy(id: string, path: string): Promise<string> {
    return this.vaultAgent.saveOriginalCopy(id, path, await this.noteBackups())
  }

  async undoVaultAction(id?: string): Promise<VaultActionRecord> {
    const record = this.getVaultActionRecord(id)
    if (!record) throw new Error('没有找到可撤销的 AI Vault 整理记录')
    if (this.runningActions.has(record.id)) throw new Error(STILL_WRITING_MESSAGE)
    if (undoesWrites(record)) return this.undoVaultWrites(record.id)
    if (record.moves.length === 0) {
      // 0.7.54：按记录真实内容说明去哪儿找，旧文案一律说"只有回收站笔记"会把
      // 新建/覆盖/生成成品的用户骗去翻废纸篓（那里什么都没有）。
      if ((record.trashedNotes ?? []).length > 0) {
        throw new Error('这次操作是移入回收站，请到系统废纸篓 / Obsidian 回收站恢复')
      }
      const created = [...(record.createdNotes ?? []), ...(record.createdArtifacts ?? [])]
      if (created.length > 0) {
        throw new Error(
          `这次操作是新建文件，插件不会自动删除；如需撤销请手动把这些文件移入回收站：${created.slice(0, 3).join('、')}${created.length > 3 ? ` 等 ${created.length} 项` : ''}`,
        )
      }
      const updated = record.updatedNotes ?? []
      if (updated.length > 0) {
        throw new Error(
          `这次操作直接改写了笔记正文，插件没有保存改写前的版本，无法自动还原：${updated.join('、')}。请用 Obsidian 的「文件恢复」查看历史版本`,
        )
      }
      if ((record.createdFolders ?? []).length > 0) {
        throw new Error('这次操作只新建了文件夹（不含任何文件改动），如需清理请在文件树中手动删除')
      }
      throw new Error('这次操作没有可自动还原的移动/重命名记录')
    }
    await this.vaultAgent.undo(record)
    record.undoneAt = Date.now()
    await this.saveUndone()
    return record
  }

  /** 文件已经撤回来了，只是这条记录没写进硬盘：不能说没撤成。重开后再撤一次也没事。 */
  private async saveUndone(): Promise<void> {
    await this.saveSettings().catch((error: unknown) => console.warn('[ai-linzi] undo record not saved:', error))
  }

  async recordLocalSkillRun(record: LocalSkillRunRecord): Promise<void> {
    this.localSkillRunHistory = [record, ...this.localSkillRunHistory].slice(0, 50)
    await this.saveSettings()
  }

  async undoLocalSkillRun(id: string): Promise<LocalSkillRunRecord> {
    const record = this.getLocalSkillRunRecord(id)
    if (!record) throw new Error('没有找到这次 Skill 执行记录')
    const executor = await this.getLocalSkillExecutor()
    await executor.undoCreatedOutputs(record)
    await this.saveSettings()
    return record
  }

  async getLocalSkillExecutor(): Promise<LocalSkillExecutor> {
    if (!this.localSkillExecutorPromise) {
      this.localSkillExecutorPromise = import('./local-skill-executor').then(
        ({ LocalSkillExecutor }) => new LocalSkillExecutor(
          this.app,
          () => this.settings.outputFolder,
          (skillName, proposal, context) => this.articleVideoEnvironment(
            skillName,
            proposal,
            context,
          ),
        ),
      )
    }
    return this.localSkillExecutorPromise
  }

  getLocalSkillRunRecord(id: string): LocalSkillRunRecord | undefined {
    return this.localSkillRunHistory.find((record) => record.id === id)
  }

  private async undoLastVaultAction(): Promise<void> {
    const record = this.getVaultActionRecord()
    if (!record) {
      new Notice('没有可撤销的 AI Vault 整理记录')
      return
    }
    if (this.runningActions.has(record.id)) {
      new Notice(STILL_WRITING_MESSAGE, 7000)
      return
    }
    const ok = await confirmAction(this.app, {
      title: '撤销上一次 AI Vault 整理',
      message: undoesWrites(record)
        ? `将把「${record.planTitle}」改过的 ${record.updatedNotes?.length ?? 0} 篇笔记恢复成改之前的样子。后来又改过的不会动。`
        : `将把「${record.planTitle}」移动/重命名的 ${record.moves.length} 项恢复到原位置。整理时新建的空文件夹会保留，不删除任何文件。`,
      confirmLabel: '确认撤销',
    })
    if (!ok) return
    const writes = undoesWrites(record)
    try {
      new Notice(undoneMessage(await this.undoVaultAction(record.id), writes), 9000)
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error)
      new Notice(why.startsWith('已撤回') ? why : `没有撤销：${why}`, 9000)
    }
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_CHAT)) {
      if (leaf.view instanceof ChatView) await leaf.view.showUndone(record)
    }
  }

  async loadCloudSessions(): Promise<CloudSessionSummary[]> {
    const data = await this.api('/api/plugin/v1/chat/sessions')
    return Array.isArray(data.sessions) ? (data.sessions as CloudSessionSummary[]) : []
  }

  async renameCloudConvo(
    sessionId: string,
    titleOverride: string | null,
  ): Promise<ConversationTitleState> {
    const normalized = normalizePluginSessionId(sessionId)
    const data = await this.api('/api/plugin/v1/chat/sessions', {
      method: 'PATCH',
      body: { sessionId: normalized, title: titleOverride ?? '' },
    })
    const updatedAt = typeof data.titleUpdatedAt === 'string'
      ? Date.parse(data.titleUpdatedAt)
      : Number.NaN
    if (!Number.isFinite(updatedAt) || updatedAt <= 0) {
      throw new Error('服务器没有返回有效的标题更新时间')
    }
    const savedTitle = typeof data.title === 'string'
      ? normalizeConversationTitleOverride(data.title)
      : null
    return conversationTitleStateAt(savedTitle, updatedAt, false)
  }

  async loadCloudConvo(
    sessionId?: string,
    titleState?: ConversationTitleState,
  ): Promise<SavedConvo | null> {
    const query = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''
    const data = await this.api(`/api/plugin/v1/chat/history${query}`)
    const id = typeof data.sessionId === 'string' ? data.sessionId : ''
    const rows: Record<string, unknown>[] = Array.isArray(data.messages)
      ? data.messages.filter(isUnknownRecord)
      : []
    if (!id || rows.length === 0) return null
    const messages: WireMessage[] = rows
      .filter((row) => row.role === 'user' || row.role === 'assistant')
      .map((row) => ({
        id: typeof row.id === 'string' ? row.id : uid(),
        role: row.role === 'user' ? 'user' as const : 'assistant' as const,
        parts: [{ type: 'text' as const, text: typeof row.content === 'string' ? row.content : '' }],
      }))
    const rawCreatedAt = rows.at(-1)?.createdAt
    const lastCreatedAt = typeof rawCreatedAt === 'string' || typeof rawCreatedAt === 'number'
      ? String(rawCreatedAt)
      : ''
    return applyConversationTitleState({
      id,
      mode: 'chat',
      title: deriveConversationTitle(messages, { fallback: '云端对话' }),
      updatedAt: Number.isFinite(Date.parse(lastCreatedAt)) ? Date.parse(lastCreatedAt) : Date.now(),
      messages,
    }, titleState)
  }

  async deleteAllCloudConvos(): Promise<void> {
    await this.api('/api/plugin/v1/chat/history', { method: 'DELETE' })
  }

  async deleteCloudConvo(sessionId: string): Promise<void> {
    const targetId = normalizePluginSessionId(sessionId)
    await this.api(`/api/plugin/v1/chat/history?sessionId=${encodeURIComponent(targetId)}`, {
      method: 'DELETE',
    })
  }

  async saveSettings() {
    const run = this.settingsSaveQueue.then(async () => {
      await this.saveData({
        ...this.settings,
        conversations: this.savedConversations,
        illustrationJobs: this.savedIllustrationJobs,
        imageStyleContext: this.imageStyleContext ?? undefined,
        vaultActionHistory: this.vaultActionHistory,
        localSkillRunHistory: this.localSkillRunHistory,
        weeklyBusinessDashboardCache: this.weeklyBusinessDashboardCache ?? undefined,
        wechatInboxState: this.wechatInboxState,
        pendingWechatWriterJob: this.pendingWechatWriterJob ?? undefined,
      } satisfies AiLinziPluginData)
    })
    this.settingsSaveQueue = run.catch(() => undefined)
    await run
  }

  createWechatWriterRequestId(): string {
    return uid()
  }

  getPendingWechatWriterJob(): PendingWechatWriterJob | null {
    return this.pendingWechatWriterJob ? { ...this.pendingWechatWriterJob } : null
  }

  async setPendingWechatWriterJob(job: PendingWechatWriterJob): Promise<void> {
    const stored = storedPendingWechatWriterJob(job)
    if (!stored) throw new Error('公众号文章恢复任务格式错误')
    this.pendingWechatWriterJob = stored
    await this.saveSettings()
  }

  async clearPendingWechatWriterJob(requestId?: string): Promise<void> {
    if (requestId && this.pendingWechatWriterJob?.requestId !== requestId) return
    if (!this.pendingWechatWriterJob) return
    this.pendingWechatWriterJob = null
    await this.saveSettings()
  }

  canRecoverWechatWriter(): boolean {
    return !this.pluginUnloaded
  }

  /** 用户确认生成完整看板后，才把本轮指纹提升为下一次增量刷新基线。 */
  async commitWeeklyBusinessDashboardCache(
    scan: WeeklyBusinessScanState,
    artifactPath: string,
  ): Promise<boolean> {
    const validatedScan = storedWeeklyBusinessScanState(scan)
    if (!validatedScan) return false
    const artifact = this.app.vault.getAbstractFileByPath(artifactPath)
    if (!(artifact instanceof TFile) || artifact.extension.toLocaleLowerCase() !== 'html') return false
    this.weeklyBusinessDashboardCache = {
      version: 1,
      artifactPath: artifact.path,
      updatedAt: Date.now(),
      sinceDays: validatedScan.sinceDays,
      capturedAt: validatedScan.capturedAt,
      files: validatedScan.files.map((file) => ({ ...file })),
    }
    await this.saveSettings()
    return true
  }

  async activateChatView() {
    const { workspace } = this.app
    const existing = workspace.getLeavesOfType(VIEW_TYPE_CHAT)
    if (existing.length > 0) {
      await workspace.revealLeaf(existing[0])
      return
    }
    const leaf = workspace.getRightLeaf(false)
    if (!leaf) return
    await leaf.setViewState({ type: VIEW_TYPE_CHAT, active: true })
    await workspace.revealLeaf(leaf)
  }

  /** 新建独立叶子：对话、停止信号和会话 ID 都与现有窗口隔离。 */
  async activateNewChatView() {
    const { workspace } = this.app
    const leaf = workspace.getLeaf('tab')
    await leaf.setViewState({
      type: VIEW_TYPE_CHAT,
      active: true,
      state: freshChatViewState(newPluginSessionId()),
    })
    await workspace.revealLeaf(leaf)
  }

  private activeChatView(): ChatView | null {
    const active = this.app.workspace.getActiveViewOfType(ChatView)
    if (active) return active
    const fallback = this.app.workspace.getLeavesOfType(VIEW_TYPE_CHAT)[0]?.view
    return fallback instanceof ChatView ? fallback : null
  }

  chatViewForSession(sessionId: string, except?: ChatView): ChatView | null {
    const targetId = normalizePluginSessionId(sessionId)
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_CHAT)) {
      if (!(leaf.view instanceof ChatView) || leaf.view === except) continue
      if (leaf.view.conversationSessionId() === targetId) return leaf.view
    }
    return null
  }

  async activateContentDashboard() {
    const { workspace } = this.app
    const existing = workspace.getLeavesOfType(VIEW_TYPE_CONTENT_DASHBOARD)
    if (existing.length > 0) {
      await workspace.revealLeaf(existing[0])
      return
    }
    const leaf = workspace.getLeaf('tab')
    await leaf.setViewState({ type: VIEW_TYPE_CONTENT_DASHBOARD, active: true })
    await workspace.revealLeaf(leaf)
  }

  async activateCockpit() {
    const { workspace } = this.app
    const existing = workspace.getLeavesOfType(VIEW_TYPE_COCKPIT)
    if (existing.length > 0) {
      await workspace.revealLeaf(existing[0])
      return
    }
    const leaf = workspace.getLeaf('tab')
    await leaf.setViewState({ type: VIEW_TYPE_COCKPIT, active: true })
    await workspace.revealLeaf(leaf)
  }

  async beginIllustrationDelivery(initial: IllustrationDelivery): Promise<(state: IllustrationDelivery) => Promise<void>> {
    await this.activateChatView()
    const view = this.activeChatView()
    if (!view) throw new Error('无法打开配图结果对话，请重新打开 AI霖子面板')
    this.activeIllustrationDeliveries.add(initial.requestId)
    const update = await view.createIllustrationDeliveryReporter(initial)
    return async (state) => {
      if (state.phase !== 'running') this.activeIllustrationDeliveries.delete(state.requestId)
      await update(state)
    }
  }

  /**
   * 整篇配图完成后，把“修改某一张配图”留在右侧对话区。
   * 用户先关闭完成弹窗查看正文效果，再随时回来选择具体图片，不再被弹窗挡住文章。
   */
  async offerArticleIllustrationEdit(notePath: string, summary: string): Promise<void> {
    await this.activateChatView()
    const view = this.activeChatView()
    if (view) {
      await view.addArticleIllustrationEditOffer(notePath, summary)
    }
  }

  /**
   * 技能进度桥：聊天面板打开时把技能状态写进对话区（仅本机历史），
   * 面板没开时退回 Notice。返回消息 id，供后续原地更新同一条状态。
   */
  reportSkillStatus(
    text: string,
    replaceId?: string,
    run?: LocalSkillRunState,
  ): string | undefined {
    const view = this.activeChatView()
    if (view) {
      const id = view.postSkillStatus(text, replaceId, false, run)
      if (run?.state === 'running') this.activeLocalSkillStatusIds.add(id)
      else if (run) this.activeLocalSkillStatusIds.delete(id)
      return id
    }
    if (replaceId && run && run.state !== 'running') {
      this.activeLocalSkillStatusIds.delete(replaceId)
    }
    new Notice(text, 8000)
    return undefined
  }

  isLocalSkillStatusActive(id: string): boolean {
    return this.activeLocalSkillStatusIds.has(id)
  }

  /** 咨询简报源稿只进入本机对话历史；不在 Vault 额外生成 Markdown 文件。 */
  async rememberConsultationBriefDraft(draft: CustomerConsultationBriefDraft): Promise<void> {
    const view = this.activeChatView()
    if (view) await view.attachConsultationBriefDraft(draft)
  }

  /** 进入访谈写作模式(SKILL_ACTIONS 菜单入口) */
  async startInterview() {
    await this.activateChatView()
    this.activeChatView()?.enterInterviewMode()
  }

  /** 统一 API 调用；可停止请求走 fetch+AbortSignal，其余仍走 requestUrl。 */
  async api(path: string, init?: { method?: string; body?: unknown; signal?: AbortSignal }) {
    const { serverUrl } = this.settings
    const token = this.getApiToken()
    if (!serverUrl || !token) {
      throw new Error(NOT_CONNECTED_MSG)
    }
    const url = `${serverUrl.replace(/\/+$/, '')}${path}`
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-AI-Linzi-Plugin-Version': this.manifest.version,
    }
    if (init?.signal) {
      const response = await window.fetch(url, {
        method: init.method ?? 'GET',
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: init.signal,
      })
      const text = await response.text()
      let data: Record<string, unknown> = {}
      try {
        const parsed: unknown = JSON.parse(text)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>
        }
      } catch {
        /* 非 JSON 响应 */
      }
      const minPluginVersion = response.headers.get('X-AI-Linzi-Min-Plugin-Version') ?? ''
      if (minPluginVersion && compareVersions(this.manifest.version, minPluginVersion) < 0) {
        throw new Error(
          `当前插件版本 ${this.manifest.version} 已不再兼容服务器，请先更新到 ${minPluginVersion} 或更高版本`,
        )
      }
      if (!response.ok) {
        const timeout = /FUNCTION_INVOCATION_TIMEOUT|Task timed out|exceeded.*duration/i.test(text)
        const msg = typeof data.error === 'string'
          ? data.error
          : timeout
            ? '生成时间超过服务上限。系统没有写入残缺图片，请稍后重试。'
            : `请求失败(${response.status})`
        const supportId = typeof data.requestId === 'string' ? `（问题编号：${data.requestId}）` : ''
        throw new Error(`${msg}${supportId}`)
      }
      return data
    }
    const res = await requestUrl({
      url,
      method: init?.method ?? 'GET',
      headers,
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      throw: false,
    })
    let data: Record<string, unknown> = {}
    try {
      data = res.json as Record<string, unknown>
    } catch {
      /* 非 JSON 响应 */
    }
    const minPluginVersion = responseHeader(res.headers, 'X-AI-Linzi-Min-Plugin-Version')
    if (minPluginVersion && compareVersions(this.manifest.version, minPluginVersion) < 0) {
      throw new Error(
        `当前插件版本 ${this.manifest.version} 已不再兼容服务器，请先更新到 ${minPluginVersion} 或更高版本`,
      )
    }
    if (res.status >= 400) {
      const timeout = /FUNCTION_INVOCATION_TIMEOUT|Task timed out|exceeded.*duration/i.test(res.text ?? '')
      const msg =
        typeof data.error === 'string'
          ? data.error
          : timeout
            ? '生成时间超过服务上限。系统没有写入残缺图片，请稍后重试。'
            : `请求失败(${res.status})`
      const supportId = typeof data.requestId === 'string' ? `（问题编号：${data.requestId}）` : ''
      const error = new Error(`${msg}${supportId}`) as Error & { status?: number }
      error.status = res.status
      throw error
    }
    return data
  }

  /** 同域、带身份的原图领取；与 AI 生成分离，失败只重试下载。 */
  async downloadIllustration(imageId: string): Promise<ArrayBuffer> {
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(imageId)) throw new Error('图片编号无效')
    const token = this.getApiToken()
    if (!token || !this.settings.serverUrl) throw new Error(NOT_CONNECTED_MSG)
    let lastError = '图片暂时无法下载'
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await requestUrl({
          url: `${this.settings.serverUrl.replace(/\/+$/, '')}/api/plugin/v1/article-illustration/results?imageId=${encodeURIComponent(imageId)}&download=1`,
          headers: { Authorization: `Bearer ${token}`, 'X-AI-Linzi-Plugin-Version': this.manifest.version },
          throw: false,
        })
        if (response.status === 200 && /^image\/(png|jpeg|webp)/i.test(responseHeader(response.headers, 'Content-Type')) && response.arrayBuffer.byteLength > 0) {
          return response.arrayBuffer
        }
        lastError = `图片下载暂未完成（${response.status}）`
        if ([400, 401, 403, 404].includes(response.status)) break
      } catch {
        lastError = '图片下载连接中断'
      }
      if (attempt < 2) await new Promise((resolve) => window.setTimeout(resolve, 500 * (attempt + 1)))
    }
    throw new Error(`${lastError}；原图仍保存在云端，请稍后点“重新下载”`)
  }

  async getCapabilities(force = false, signal?: AbortSignal): Promise<PluginCapabilities> {
    const now = Date.now()
    if (
      !force &&
      this.capabilitiesCache &&
      now - this.capabilitiesCache.loadedAt < CAPABILITIES_CACHE_TTL_MS
    ) {
      return this.capabilitiesCache.data
    }
    const data = (await this.api('/api/plugin/v1/capabilities', { signal })) as PluginCapabilities
    this.capabilitiesCache = { data, loadedAt: now }
    return data
  }

  /** 界面用的同步判断；还没拿到过能力清单时按关闭处理。 */
  aiReadsFilesCached(): boolean {
    return this.capabilitiesCache?.data.features?.chat?.aiReadsFiles?.available === true
  }

  /** 设置文件被改坏时当作没人看过，不能让输入框打不开。 */
  searchFirstNoticeSeenBy(): string[] {
    const seen: unknown = this.settings.searchFirstNoticeSeen
    return Array.isArray(seen) ? seen.filter((item): item is string => typeof item === 'string') : []
  }

  accountNoCached(): string {
    return this.capabilitiesCache?.data.studentNo ?? ''
  }

  /** 云端已对这个账号打开「先翻笔记再写」。 */
  searchFirstCached(): boolean {
    return this.aiReadsFilesCached() && this.capabilitiesCache?.data.features?.chat?.searchFirst?.available === true
  }

  /** 「公众号写作」「选题雷达」按钮的进度条；之后用 updateSkillStatus 更新。面板没开就弹提示。 */
  reportButtonProgress(text: string, receipt?: ReadReceipt): string | undefined {
    const view = this.activeChatView()
    if (view) return view.postSkillStatus(text, undefined, false, undefined, receipt, true)
    new Notice(text, 8000)
    return undefined
  }

  skillNotesCached(): boolean {
    return this.capabilitiesCache?.data.features?.chat?.skillNotes?.available === true
  }

  /** 云端已对这个账号打开「新稿自动存、改旧笔记先看对比」。 */
  autoSaveCached(): boolean {
    return this.capabilitiesCache?.data.features?.chat?.autoSave?.available === true
  }

  workTargetCached(): boolean {
    return this.capabilitiesCache?.data.features?.chat?.workTarget?.available === true
  }

  private noteBackupStore: Promise<NoteBackupStore> | undefined

  /** 改之前的原样放在这台电脑的本机数据库里，按笔记库分开，不进 data.json。 */
  private noteBackups(): Promise<NoteBackupStore> {
    if (!this.noteBackupStore) {
      const adapter = this.app.vault.adapter as { getBasePath?: () => string }
      const opening = openNoteBackupStore(adapter.getBasePath?.() ?? this.app.vault.getName())
      opening.catch(() => { this.noteBackupStore = undefined })
      this.noteBackupStore = opening
    }
    return this.noteBackupStore
  }

  /** 技能按钮动笔前能不能自己去找笔记；问不到就当没打开，照旧只用当前笔记。 */
  async skillNotesEnabled(): Promise<boolean> {
    // 有旧清单就先用旧的、后台再刷新，不让弹窗等网络。
    if (this.capabilitiesCache) void this.getCapabilities().catch(() => undefined)
    else if (this.getApiToken()) await this.getCapabilities().catch(() => undefined)
    return this.skillNotesCached()
  }

  /** 每条对话点过 × 的文件，只记在内存里；记着文件本身，改了名也认得。 */
  readonly deniedBySession = new Map<string, { path: string; file: TAbstractFile | null }[]>()

  /**
   * 点下按钮那一刻的对话里点过 × 的。中途切到别的对话也按发起它的那个算；启动后又点了 × 的立刻算数。
   * 从右键菜单、命令面板、内容看板启动时，也按当前对话的 × 算。
   */
  deniedInConversation(isDenied?: (path: string) => boolean, origin = this.activeChatView()?.conversationSessionId()): (path: string) => boolean {
    return (path) => {
      if (isDenied?.(path) === true) return true
      if (!origin) return false
      const view = this.chatViewForSession(origin)
      if (view) return view.deniesNote(path)
      // 不在眼前就看存下来的名单；还没说过话的新对话不会存下来，只有内存里那份还记得。
      const key = normalizeScenePath(path)
      const file = this.app.vault.getAbstractFileByPath(path)
      const saved = this.savedConversations.find((convo) => normalizePluginSessionId(convo.id) === origin)
      return saved?.excludedPaths?.some((one) => normalizeScenePath(one) === key) === true ||
        this.deniedBySession.get(origin)?.some((one) => one.file === file || one.path === key) === true
    }
  }

  /**
   * 技能按钮不能碰的：点过 × 的、插件和 Skill 的文件夹。
   * 找到以后被移走、改了名，或者原位置换成了另一个文件的也不发：旧路径上的规矩已经对不上了。
   */
  skillNotesBlocked(denied: (path: string) => boolean): (path: string) => boolean {
    const seen = new Map<string, TAbstractFile>()
    return (path) => {
      const file = this.app.vault.getAbstractFileByPath(path)
      if (!file || (seen.get(path) ?? file) !== file) return true
      seen.set(path, file)
      return this.vaultAgent.isProtected(path) || denied(path)
    }
  }

  /** 技能做到一半切到别的对话、或者重启过：进度还是更新在发起它的那个对话里。 */
  async updateSkillStatus(text: string, id: string, receipt?: ReadReceipt): Promise<void> {
    const view = this.activeChatView()
    if (view?.hasSkillStatus(id)) {
      view.postSkillStatus(text, id, false, undefined, receipt)
      return
    }
    const saved = (await this.loadConvos()).find((convo) => convo.messages.some((message) => message.id === id))
    const message = saved?.messages.find((one) => one.id === id)
    if (!saved || !message) return
    message.parts = [{ type: 'text', text }]
    if (receipt) message.readReceipt = receipt
    await this.saveConvo(saved)
  }

  /** 找笔记和读笔记都在本机。 */
  skillNotesDeps(blocked: (path: string) => boolean, progress: (text: string) => void): SkillNotesDeps {
    return {
      progress,
      blocked,
      ask: (body) => this.api('/api/plugin/v1/skills/gather-notes', { method: 'POST', body }),
      names: () => this.app.vault.getFiles().map((file) => file.path),
      search: async (query) => {
        const { results } = await this.vaultSearch.searchForAgent(query, {
          broad: true, maxSources: 8, isDenied: blocked,
        })
        return results.map((one) => one.path).filter((path) => !blocked(path))
      },
      contains: async (path, words) => {
        const file = this.app.vault.getAbstractFileByPath(path)
        if (blocked(path) || !(file instanceof TFile)) return []
        const text = file.extension === 'md' ? await this.app.vault.cachedRead(file) : (await this.vaultSearch.readPathForRecentBatch(path)).text
        const inside = `${path}\n${text}`.normalize('NFKC').toLocaleLowerCase()
        return words.filter((word) => inside.includes(word.normalize('NFKC').toLocaleLowerCase()))
      },
      read: async (path, maxChars) => {
        if (blocked(path)) throw new Error('这份文件不能读')
        const note = await this.vaultSearch.readPathForRecentBatch(path, { maxChars })
        return { text: note.text, partial: note.nextOffset !== null || note.sourceTruncated === true }
      },
      describe: (path) => {
        const file = this.app.vault.getAbstractFileByPath(path)
        const slash = path.lastIndexOf('/')
        const marks: Record<string, unknown> | undefined = file instanceof TFile ? this.app.metadataCache.getFileCache(file)?.frontmatter : undefined
        const draft = Boolean(marks?.['来源技能']) && ![marks?.['状态'], marks?.['公众号状态']].some((one) => one === '已发布' || one === '已正式发布')
        return {
          ...(draft ? { draft } : {}),
          title: path.slice(slash + 1).replace(/\.[^.]+$/u, ''),
          folder: slash > 0 ? path.slice(0, slash) : '',
          date: file instanceof TFile ? new Date(file.stat.mtime).toLocaleDateString('sv') : '',
        }
      },
    }
  }

  /** 发送用：有旧清单就先用旧的、后台再刷新，不为一个开关让用户多等一次网络。 */
  async aiReadsFiles(signal?: AbortSignal): Promise<boolean> {
    if (this.capabilitiesCache) {
      void this.getCapabilities().catch(() => undefined)
      return this.aiReadsFilesCached()
    }
    try {
      await this.getCapabilities(false, signal)
    } catch (error) {
      if (isAbortError(error)) throw error
      return false
    }
    return this.aiReadsFilesCached()
  }

  /** 文件或文件夹改名后，已保存对话里的 × 名单跟着改，避免改个名就失效。 */
  async renameExcludedPaths(oldPath: string, newPath: string): Promise<void> {
    const moved = (path: string) => renamedPath(path, oldPath, newPath)
    const tracked = (convo: SavedConvo) => this.aiReadsFilesCached() || Boolean(convo.excludedPaths?.length) ||
      convo.messages.some((message) => message.savedDrafts?.length)
    if (!this.savedConversations.some((convo) => tracked(convo) && (
      convo.excludedPaths?.some((path) => moved(path) !== path) ||
      convo.messages.some((message) => [
        ...[...(message.vaultSources ?? []), ...(message.readReceipt?.items ?? [])].map((item) => item.path ?? ''),
        ...(message.readReceipt?.more ?? []),
        message.openNotePath ?? '',
        message.ownText?.lock ?? '',
        ...(message.savedDrafts ?? []).map((draft) => draft.path),
      ].some((path) => moved(path) !== path))
    ))) return
    await this.enqueueConversationMutation(async () => {
      for (const convo of this.savedConversations) {
        if (!tracked(convo)) continue
        if (convo.excludedPaths) convo.excludedPaths = convo.excludedPaths.map(moved)
        renameMessageSources(convo.messages, moved)
      }
      await this.saveSettings()
    })
  }

  async hasProAccess(force = false): Promise<boolean> {
    try {
      const data = await this.getCapabilities(force)
      return data.tier === 'pro' || data.tier === 'business'
    } catch {
      return false
    }
  }

  async requireProAccess(featureName: string): Promise<boolean> {
    try {
      let data = await this.getCapabilities()
      if (data.tier !== 'pro' && data.tier !== 'business') {
        // 缓存说无权益时强刷一次再判:网页端刚升级的会员不该被最长 5 分钟的旧缓存拦在门外
        data = await this.getCapabilities(true)
      }
      if (data.tier === 'pro' || data.tier === 'business') return true
      new Notice(`“${featureName}”是 Pro 及以上会员功能，请升级会员后使用。`, 7000)
      return false
    } catch {
      new Notice('暂时无法确认会员权益，请先在设置中测试连接后重试。', 7000)
      return false
    }
  }

  /**
   * 调用返回纯文本流的技能路由(toTextStreamResponse)。
   * requestUrl 会把流缓冲成完整文本;错误时这些路由返回 JSON,这里解析出友好文案。
   */
  async apiText(path: string, body: unknown, signal?: AbortSignal): Promise<string> {
    const { serverUrl } = this.settings
    const token = this.getApiToken()
    if (!serverUrl || !token) {
      throw new Error(NOT_CONNECTED_MSG)
    }
    if (signal) {
      const response = await window.fetch(`${serverUrl.replace(/\/+$/, '')}${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-AI-Linzi-Plugin-Version': this.manifest.version,
        },
        body: JSON.stringify(body),
        signal,
      })
      const text = await response.text()
      if (!response.ok) {
        let msg = `请求失败(${response.status})`
        try {
          const data = JSON.parse(text) as { error?: string; requestId?: string }
          if (typeof data.error === 'string') msg = data.error
          if (typeof data.requestId === 'string') msg += `（问题编号：${data.requestId}）`
        } catch {
          /* 非 JSON 错误体 */
        }
        throw new Error(msg)
      }
      const normalized = text.trim()
      if (!normalized) throw new Error('AI 返回了空内容,请稍后重试')
      return normalized
    }
    const res = await requestUrl({
      url: `${serverUrl.replace(/\/+$/, '')}${path}`,
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-AI-Linzi-Plugin-Version': this.manifest.version,
      },
      body: JSON.stringify(body),
      throw: false,
    })
    if (res.status >= 400) {
      let msg = `请求失败(${res.status})`
      try {
        const data = JSON.parse(res.text) as { error?: string; requestId?: string }
        if (typeof data.error === 'string') msg = data.error
        if (typeof data.requestId === 'string') msg += `（问题编号：${data.requestId}）`
      } catch {
        /* 非 JSON 错误体 */
      }
      throw new Error(msg)
    }
    const text = res.text?.trim()
    if (!text) throw new Error('AI 返回了空内容,请稍后重试')
    return text
  }

  async testConnection() {
    try {
      const data = await this.getCapabilities(true)
      new Notice(
        `✅ 已连接 AI霖子\n学号:${data.studentNo}\ntier:${data.tier}\n插件 API:v${data.apiVersion}`,
        6000,
      )
      return true
    } catch (e) {
      new Notice(`❌ 连接失败:${e instanceof Error ? e.message : String(e)}`, 6000)
      return false
    }
  }
}

/** 一轮普通对话里，用户手边的文件和各自能读多少字。 */
interface SceneTurn {
  files: SceneFile[]
  currentExcluded: boolean
  currentChanged: boolean
  foundElsewhere: boolean
  alsoElsewhere: boolean
  noteMaxChars: number
  attachmentMaxChars: number
  attachmentTotalChars: number
}
/** 与服务端单份正文上限一致；更长的笔记读前面这部分并如实说明。 */
const SCENE_NOTE_MAX_CHARS = 300_000
/** 标签行默认露出的附件数，其余收进“另有 N 份”。 */
const SCENE_VISIBLE_ATTACHMENTS = 3
const SKILLS_READING_CURRENT_NOTE = new Set([
  'wechat-writer', 'illustration', 'xhs-cards', 'distribute',
])

/** 这份文件是不是在某个 Skill 自己的文件夹里（SKILL.md 本身也算）。 */
function isInsideSkill(key: string, skillPath: string | undefined): boolean {
  if (!skillPath) return false
  const entry = normalizeScenePath(skillPath)
  const root = entry.split('/').slice(0, -1).join('/')
  return key === entry || Boolean(root && entry.endsWith('/SKILL.md') && key.startsWith(`${root}/`))
}

/** 比较时统一写法（同一个字可能有两种编码），避免改名后名单对不上。 */
function renamedPath(path: string, oldPath: string, newPath: string): string {
  const from = normalizeScenePath(oldPath)
  const now = normalizeScenePath(path)
  if (now === from) return newPath
  return now.startsWith(`${from}/`)
    ? `${newPath}/${path.split('/').slice(from.split('/').length).join('/')}`
    : path
}

/** 一条读取结果里真正的正文字数，不算路径、分页这些附带信息。 */
function deliveredTextChars(result: VaultAgentToolResult): number {
  if (!result.ok) return 0
  try {
    const data: unknown = JSON.parse(result.output)
    return isUnknownRecord(data) && typeof data.text === 'string' ? data.text.length : 0
  } catch {
    return result.output.length
  }
}

/** 改名后让回答下面的来源和回执跟着走；有改动才返回 true。 */
function renameMessageSources(messages: WireMessage[], moved: (path: string) => string): boolean {
  let changed = false
  for (const message of messages) {
    for (const item of [...(message.vaultSources ?? []), ...(message.readReceipt?.items ?? [])]) {
      if (!item.path) continue
      const next = moved(item.path)
      if (next === item.path) continue
      item.path = next
      changed = true
    }
    if (message.readReceipt?.more) message.readReceipt.more = message.readReceipt.more.map(moved)
    if (message.ownText?.lock && moved(message.ownText.lock) !== message.ownText.lock) {
      message.ownText = { lock: moved(message.ownText.lock) }
      changed = true
    }
    for (const draft of message.savedDrafts ?? []) {
      if (moved(draft.path) === draft.path) continue
      draft.path = moved(draft.path)
      changed = true
    }
    if (message.openNotePath && moved(message.openNotePath) !== message.openNotePath) {
      message.openNotePath = moved(message.openNotePath)
      changed = true
    }
  }
  return changed
}

/** 告诉 AI 哪几份已经存好、哪几份用户不要了，免得它说“还没存”。能接着改的给一个编号，它改哪份就写哪份的编号。 */
function withSavedRecord({ id, parts }: Pick<WireMessage, 'id' | 'parts'>, drafts: SavedDraft[], explain: boolean): WireMessage['parts'] {
  const words = drafts.map((draft, index) => draft.removedAt ? `用户不要《${draft.title}》，已移进回收站`
    : draft.failed ? `《${draft.title}》没存上`
      : `《${draft.title}》（类型 ${draft.kind ?? '其他'}）已自动存到 ${draft.path}，${draft.touched ? '存好以后用户自己又改过；要改它，先用 read_note 把现在的内容读完，再提修改方案' : `编号 ${draftMark(id, index)}`}`)
  const how = explain
    ? '。用户让你改上面存过的某一份：把改好的整篇放进标记（不要只写在回答里），标题、类型照抄那一份，第一行最后加上那一份的编号，写成 <<<新建笔记 标题=原标题 类型=原类型 改=编号>>>；另写一份、写成另一种成品，就不加“改=”。他只说“方案”“那条朋友圈”，就是类型对得上的那一份'
    : ''
  return [...parts, { type: 'text', text: `\n\n（插件记录：${words.join('；')}${how}）` }]
}

/** 回复里那几份新稿（或整篇改好的那份）的正文，按出现的先后。 */
function draftContents(text: string): string[] {
  const { plan: offered, cleanText } = extractVaultOrganizePlan(text)
  const marked = extractCreateNoteBlocks(cleanText).blocks.map((block) => block.body)
  if (marked.length > 0) return marked
  const rewritten = offered?.operations.flatMap((operation) => operation.type === 'replace_note' ? [operation.content] : []) ?? []
  return offered ? [...rewritten, ...newNotes(offered).map((note) => note.content)] : []
}

/** 撤回了某一次修改：只有那一次确实是接着 AI 存的稿子改的，才退回改之前的样子；他自己补写过的，撤回后仍算他改过。 */
function stepBackDrafts(messages: WireMessage[], id: string, restored: { path: string; before: string }[]): boolean {
  let changed = false
  for (const draft of messages.flatMap((message) => message.savedDrafts ?? [])) {
    const note = draft.revisedBy?.at(-1) === id ? restored.find((one) => one.path === draft.path) : undefined
    if (!note) continue
    draft.hash = note.before
    draft.revisedBy = draft.revisedBy?.slice(0, -1)
    changed = true
  }
  return changed
}

/** 方案里要新建的笔记；同一份原样交了两遍只算一份。存稿、展示、点确认都按这一份名单来，下标才对得上。 */
function newNotes(plan: VaultOrganizePlan): { type: 'create_note'; path: string; content: string; reason?: string }[] {
  const notes = plan.operations.flatMap((operation) => operation.type === 'create_note' ? [operation] : [])
  return notes.filter((note, index) => notes.findIndex((one) => one.path === note.path && one.content === note.content) === index)
}

// ── 对话面板 ──────────────────────────────────────────

class ChatView extends ItemView {
  private plugin: AiLinziPlugin
  private messages: WireMessage[] = []
  private sessionId = newPluginSessionId()
  private titleOverride: string | null | undefined
  private titleUpdatedAt: number | undefined
  private titleSyncPending = false
  private localSkills: LocalSkillRegistry
  private skillUpdateHost: ObsidianSkillUpdateHost
  private skillUpdateTransaction: SkillUpdateTransaction
  /** 普通主对话下一轮要识别的图片；压缩数据只驻留当前进程，发送后立即释放。 */
  private chatImageAttachments: LocalImageReference[] = []
  private activeImageMessageId = ''
  /** 只保存用户明确勾选的本地路径；正文不会写入会话历史或插件设置。 */
  private authorizedContentPaths: string[] = []
  /** 用户明确选中的文件夹范围；只在内存中用于承接「该文件夹」。 */
  private authorizedContentFolderPaths: string[] = []
  /** 从电脑选择的 .xlsx：原文件本机解析后只保留文字在内存，不写 Vault/历史/设置。 */
  private uploadedSpreadsheetAttachments: Array<{
    id: string
    filename: string
    text: string
  }> = []
  private authorizedContentChars = 0
  /**
   * 用户点了 × 的文件。值表示点掉之后它是否已经不在任何标签页里：只有“关掉后
   * 重新打开”或“重新单独勾选”才恢复，切换标签页不会让它悄悄回来。
   */
  private excludedPaths = new Map<string, { closedSince: boolean }>()
  private historyCutAfterId: string | undefined
  /** “处理当前笔记”按钮点击瞬间锁定的那一篇。 */
  private starterNotePath = ''
  /** 点「处理当前笔记」那一刻的那份文件：还没发就被删掉、原位置换成别的，也认得出来。 */
  private starterNoteFile: TFile | undefined
  /** 本次打开期间已经随消息发出过的电脑表格；点 × 时据此判断要不要断开旧对话。 */
  private sentUploadIds = new Set<string>()
  private activeTurnLedger: ReadLedger | null = null
  /** 正在生成的这一轮用到的手边文件和图片；点掉其中任何一份就停下这一轮。 */
  private activeTurnPaths = new Set<string>()
  private activeTurnImages: LocalImageReference[] = []
  /** 正在生成的这一轮完全收尾（含写回本机记录）后才完成。 */
  private turnSettled: Promise<void> = Promise.resolve()
  /** 点 × 断开旧对话后的第一轮：不带跨对话记忆，免得刚断开的内容从记忆里绕回来。 */
  private turnSkipsMemories = false
  private sceneTagsSignature = ''
  private sceneTagsExpanded = false
  /** 长文原文与分段只驻留在当前 Obsidian 进程内，不写 data.json 或会话历史。 */
  private longDocumentPath = ''
  private longDocumentChars = 0
  private longDocumentTask: LongDocumentTaskState | null = null
  private sending = false
  /** 官方视频流程运行时不允许同一对话叠加第二条任务。 */
  private builtInArticleVideoRunning = false
  private activeTurnAbort: AbortController | null = null
  /** 用于取消较旧的异步恢复，避免新建并行对话被“最近会话”覆盖。 */
  private restoreEpoch = 0
  private viewReady = false
  private pendingViewState: ChatViewState | null = null
  /**
   * 跨用户轮次的 Vault 任务状态（阶段 A）。只存任务元数据与路径快照，正文与
   * 工具输出只驻留进程内存；确认卡被执行/取消、任务正常收尾或超时后清空。
   */
  private pendingVaultTask: PendingVaultTask | null = null
  /**
   * 同一 Obsidian 进程内的批量工具结果缓存。停止/切换对话后可直接续跑；
   * 不写 data.json，重启后只凭路径检查点安全重读，避免把用户正文长期落盘。
   */
  private vaultBatchToolResults = new Map<string, VaultAgentToolResult[]>()
  private rememberVaultBatchToolResults(taskId: string, results: VaultAgentToolResult[]): void {
    this.vaultBatchToolResults.delete(taskId)
    this.vaultBatchToolResults.set(taskId, [...results])
    while (this.vaultBatchToolResults.size > 4) {
      const oldest = this.vaultBatchToolResults.keys().next().value
      if (!oldest) break
      this.vaultBatchToolResults.delete(oldest)
    }
  }
  /** chat=日常对话;interview=访谈写作(多轮采访→成稿) */
  private mode: 'chat' | 'interview' = 'chat'
  private interviewBar!: HTMLElement

  private listEl!: HTMLElement
  private inputEl!: HTMLTextAreaElement
  private sendBtn!: HTMLButtonElement
  private authorizedContentBtn!: HTMLButtonElement
  private authorizedContentStatusEl!: HTMLElement
  private searchFirstNoticeEl?: HTMLElement
  /** composer 上的「技能」按钮，供二级菜单在键盘唤起时定位（0.7.71）。 */
  private skillMenuBtn?: HTMLElement
  /** 顶栏副标题位：未连接时是标语，连上后换成「编号 · 积分」（0.7.71）。 */
  private brandSubEl?: HTMLElement

  constructor(leaf: WorkspaceLeaf, plugin: AiLinziPlugin) {
    super(leaf)
    this.plugin = plugin
    this.localSkills = new LocalSkillRegistry(
      plugin.app,
      () => plugin.settings.localSkillsFolder,
    )
    this.skillUpdateHost = new ObsidianSkillUpdateHost(plugin.app)
    this.skillUpdateTransaction = new SkillUpdateTransaction(this.skillUpdateHost)
  }

  getViewType() {
    return VIEW_TYPE_CHAT
  }
  getDisplayText() {
    return 'AI霖子'
  }
  getIcon() {
    // 标签页图标与 ribbon 共用同一枚 Q 版头像（0.7.71）。
    return AI_LINZI_RIBBON_ICON_ID
  }

  getState(): Record<string, unknown> {
    // startFresh 只是启动时的一次性指令；布局持久化只记会话 ID。
    return persistedChatViewState(this.sessionId)
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    void result
    const parsed = parseChatViewState(state)
    this.pendingViewState = parsed
    if (!this.viewReady) return
    this.pendingViewState = null
    await this.applyChatViewState(parsed)
  }

  conversationSessionId(): string {
    return normalizePluginSessionId(this.sessionId)
  }

  async onOpen() {
    const root = this.contentEl
    root.empty()
    root.addClass('ai-linzi-root')
    installButtonPressFeedback(root)

    // 顶栏(0.7.71):品牌头 + 图标操作区。
    // 图标钮一律是真 <button> + setIcon,原生键盘可达(Tab/Enter/Space)、
    // 沿用 installButtonPressFeedback 的按压反馈;aria-label 与 title 同文案,
    // 窄面板下只是隐去文字 label,不退化成无说明的纯图标。
    const topbar = root.createDiv({ cls: 'ai-linzi-topbar' })
    const brand = topbar.createDiv({ cls: 'ai-linzi-brand' })
    const brandMark = brand.createDiv({ cls: 'ai-linzi-brand-mark' })
    // 官方 Q 版卡通头像（内联 data URI，插件不加载任何远程资源）。
    brandMark.createEl('img', {
      cls: 'ai-linzi-brand-avatar',
      attr: { src: AI_LINZI_AVATAR_DATA_URI, alt: 'AI霖子', draggable: 'false' },
    })
    const brandText = brand.createDiv({ cls: 'ai-linzi-brand-text' })
    brandText.createSpan({ text: 'AI霖子', cls: 'ai-linzi-brand-name' })
    // 副标题位在连上之后换成账号行（编号 · 积分）。未连接或读取失败时保留标语，
    // 不留空行也不显示假数字。
    this.brandSubEl = brandText.createDiv({ cls: 'ai-linzi-brand-sub' })
    this.brandSubEl.createSpan({ text: '24 小时商业教练' })
    void this.refreshAccountLine()
    const btns = topbar.createDiv({ cls: 'ai-linzi-topbar-btns' })
    const addTopBtn = (icon: string, label: string, onClick: () => void): HTMLButtonElement => {
      const btn = btns.createEl('button', {
        cls: 'ai-linzi-icon-btn',
        attr: { 'aria-label': label, title: label, type: 'button' },
      })
      setIcon(btn, icon)
      btn.createSpan({ text: label, cls: 'ai-linzi-icon-btn-label' })
      btn.onclick = onClick
      return btn
    }
    // 顺序为「新对话 → 历史 → 设置」:新对话是最高频动作放最左,设置最低频放最右,
    // 避免高频键与「设置」相邻造成误击(交接文档 §6 P0-A 只规定了这三个入口,未定顺序)。
    addTopBtn('plus', '新对话', () => void this.startNewConversation())
    addTopBtn('copy-plus', '并行对话', () => {
      void this.plugin.activateNewChatView()
    })
    const historyBtn = addTopBtn('history', '历史', () => {
      if (historyBtn.disabled) return
      historyBtn.disabled = true
      historyBtn.setAttribute('aria-busy', 'true')
      const loadingNotice = new Notice('正在加载对话历史…', 5000)
      void this.showHistoryMenu()
        .catch((error: unknown) => {
          new Notice(`对话历史打开失败：${error instanceof Error ? error.message : String(error)}`, 8000)
        })
        .finally(() => {
          loadingNotice.hide()
          historyBtn.disabled = false
          historyBtn.removeAttribute('aria-busy')
        })
    })
    addTopBtn('settings', '设置', () => this.plugin.openPluginSettings())

    // 访谈写作模式条(默认隐藏)
    this.interviewBar = root.createDiv({ cls: 'ai-linzi-interview-bar' })
    this.interviewBar.hide()
    this.interviewBar.createSpan({ text: '✍️ 访谈写作中:答完 AI 的采访,它会写成公众号长文' })
    const ivBtns = this.interviewBar.createDiv({ cls: 'ai-linzi-interview-btns' })
    const saveBtn = ivBtns.createEl('button', { text: '存为笔记' })
    saveBtn.onclick = () => void this.saveLastReplyAsNote()
    const exitBtn = ivBtns.createEl('button', { text: '结束访谈' })
    exitBtn.onclick = () => void this.settleBeforeSwitch().then((ready) => {
      if (ready) this.exitInterviewMode()
    })

    this.listEl = root.createDiv({ cls: 'ai-linzi-messages' })

    // 底部输入区(0.7.71):上下文标签 → 输入框 → 控制条,合成同一张 composer 卡片。
    // footer 本身就是卡片,也仍然是 registerAttachmentDropAndPaste 的宿主元素,
    // 因此拖拽有效区自动覆盖整张卡(含标签区与控制条),绑定点未变。
    const footer = root.createDiv({ cls: 'ai-linzi-footer ai-linzi-composer' })

    this.searchFirstNoticeEl = footer.createDiv({ cls: 'ai-linzi-search-first-notice' })
    this.searchFirstNoticeEl.hide()
    this.authorizedContentStatusEl = footer.createDiv({
      cls: 'ai-linzi-authorized-content-status',
    })
    // 初始必须显式隐藏:📎 按钮此时未创建,refreshAuthorizedContentUi 会因守卫早退,
    // 不隐藏就会在输入框上方留一个空框(0.6.32 Alina 实测反馈)
    this.authorizedContentStatusEl.toggle(false)
    this.refreshAuthorizedContentUi()

    this.inputEl = footer.createEl('textarea', {
      cls: 'ai-linzi-input',
      attr: { placeholder: CHAT_INPUT_PLACEHOLDER },
    })
    this.inputEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey) && !ev.isComposing) {
        ev.preventDefault()
        void this.send()
        return
      }
      if (this.shouldOpenSlashMenu(ev)) {
        ev.preventDefault()
        this.openSlashMenu()
      }
    })
    this.registerAttachmentDropAndPaste(footer)
    // 把输入框清空＝不再处理刚才锁定的那一篇。
    this.inputEl.addEventListener('input', () => {
      if (!this.starterNotePath || this.inputEl.value.trim()) return
      this.starterNotePath = ''
      this.refreshAuthorizedContentUi()
    })
    const refreshTags = () => {
      this.restoreReopenedFiles()
      this.refreshAuthorizedContentUi()
    }
    this.registerEvent(this.app.workspace.on('file-open', refreshTags))
    this.registerEvent(this.app.workspace.on('layout-change', refreshTags))
    this.registerEvent(this.app.vault.on('delete', refreshTags))
    this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
      this.followRenamedFile(oldPath, file.path)
      refreshTags()
    }))

    // 控制条:两个菜单入口在左,附件与发送在右。五个常驻按钮收进两个菜单,
    // 菜单项保留完整中文名称,不出现没有说明的图标。
    const bar = footer.createDiv({ cls: 'ai-linzi-composer-bar' })
    const addBarMenuBtn = (
      icon: string,
      label: string,
      hint: string,
      build: (menu: Menu) => void,
    ): HTMLButtonElement => {
      const btn = bar.createEl('button', {
        cls: 'ai-linzi-composer-menu-btn',
        attr: { 'aria-label': hint, title: hint, 'aria-haspopup': 'menu', type: 'button' },
      })
      const iconEl = btn.createSpan({ cls: 'ai-linzi-composer-menu-icon' })
      setIcon(iconEl, icon)
      btn.createSpan({ text: label, cls: 'ai-linzi-composer-menu-label' })
      btn.createSpan({ text: '⌄', cls: 'ai-linzi-composer-menu-caret' })
      btn.onclick = (evt: MouseEvent) => {
        const menu = new Menu()
        build(menu)
        this.showMenuForButton(menu, btn, evt)
      }
      return btn
    }
    this.skillMenuBtn = addBarMenuBtn(
      'sparkles',
      '技能',
      '技能：调用技能、我的 Skills、创建 Skill',
      (menu) => this.buildSkillMenu(menu),
    )
    addBarMenuBtn('layout-dashboard', '工作台', '工作台：内容看板、CEO驾驶舱', (menu) =>
      this.buildWorkbenchMenu(menu),
    )

    const tools = bar.createDiv({ cls: 'ai-linzi-composer-tools' })
    this.authorizedContentBtn = tools.createEl('button', {
      text: '📎',
      cls: 'ai-linzi-attachment-btn',
      attr: {
        title: '添加文件或图片（Pro）',
        'aria-label': '添加文件或图片',
        type: 'button',
      },
    })
    this.authorizedContentBtn.onclick = (event) => void this.openAttachmentMenu(event)
    // 发送键改为圆形箭头钮:快捷键说明从常驻一行改为 title/aria-label,
    // 底部少占一行;文案常量未变,读屏仍能听到完整快捷键。
    this.sendBtn = tools.createEl('button', {
      cls: 'ai-linzi-send',
      attr: {
        title: CHAT_SEND_SHORTCUT_HINT,
        'aria-label': `发送消息，${CHAT_SEND_SHORTCUT_HINT}`,
        type: 'button',
      },
    })
    setIcon(this.sendBtn, 'arrow-up')
    this.sendBtn.onclick = () => {
      if (this.sending) this.stopCurrentTurn()
      else void this.send()
    }

    this.renderMessages()
    this.viewReady = true
    // 普通首次打开恢复最近会话；并行叶子使用自己的 sessionId，
    // 即使多个 onOpen 同时执行也不会全部抢同一条历史。
    const initialState = this.pendingViewState ?? parseChatViewState(this.leaf.getViewState().state)
    this.pendingViewState = null
    void this.applyChatViewState(initialState)
  }

  private stopCurrentTurn(): void {
    if (!this.sending || !this.activeTurnAbort || this.activeTurnAbort.signal.aborted) return
    this.sendBtn.disabled = true
    if (this.pendingVaultTask?.batch) {
      this.pendingVaultTask = pauseVaultBatchTask(this.pendingVaultTask, 'user', Date.now())
      // 先把断点落到本机会话，再终止网络轮；失败时 runSendTurn 的 finally/catch
      // 仍会再次保存，二者任一成功都不会让“停止”退化成“丢任务”。
      void this.persistNow()
    }
    this.activeTurnAbort.abort()
    this.activityEnd('error', '已停止当前任务')
    new Notice('已停止后续处理。已经发出的这一轮可能已产生少量积分。', 6000)
  }

  private trackTurn(): () => void {
    let settled: () => void = () => undefined
    this.turnSettled = new Promise((resolve) => { settled = resolve })
    return settled
  }

  /** 换对话前先停下正在生成的这一轮，等它写回原对话；否则它的内容会落进新对话里。 */
  private async settleBeforeSwitch(): Promise<boolean> {
    if (!this.sending) return true
    this.stopCurrentTurn()
    await Promise.race([this.turnSettled, new Promise((resolve) => window.setTimeout(resolve, 5_000))])
    if (!this.sending) return true
    new Notice('上一条还没停下来，请过几秒再切换对话。', 5000)
    return false
  }

  private async startNewConversation(): Promise<void> {
    if (!(await this.settleBeforeSwitch())) return
    this.restoreEpoch += 1 // 还没读完的旧对话不再覆盖新对话
    void this.persistNow() // 旧对话先落盘
    this.activeImageMessageId = ''
    this.clearAuthorizedContent()
    if (this.mode === 'interview') this.exitInterviewMode()
    else {
      this.resetConversationIdentity()
      this.renderMessages()
      this.app.workspace.requestSaveLayout()
    }
  }

  private setSendingUi(active: boolean): void {
    this.sendBtn.empty()
    setIcon(this.sendBtn, active ? 'square' : 'arrow-up')
    this.sendBtn.toggleClass('is-stopping', active)
    this.sendBtn.disabled = false
    const label = active ? '停止当前任务' : `发送消息，${CHAT_SEND_SHORTCUT_HINT}`
    this.sendBtn.setAttribute('title', label)
    this.sendBtn.setAttribute('aria-label', label)
  }

  /**
   * 菜单定位(0.7.71):鼠标点击沿用 showAtMouseEvent;键盘激活(Enter/Space)时
   * MouseEvent.detail 为 0、坐标是 (0,0),必须改用按钮位置定位,否则菜单会弹到
   * 屏幕左上角——纯图标化之后这是键盘用户唯一的入口,不能坏。
   */
  private showMenuForButton(menu: Menu, btn: HTMLElement, event: MouseEvent): void {
    if (event.detail > 0) {
      menu.showAtMouseEvent(event)
      return
    }
    const rect = btn.getBoundingClientRect()
    menu.showAtPosition({ x: rect.left, y: rect.bottom })
  }

  /**
   * 顶栏账号行（0.7.71）：编号 + 积分，积分可点击去网页版充值。
   *
   * 数据来自已有的 `/api/plugin/v1/capabilities`（服务端一直在返回 balance），
   * 走 getCapabilities 的既有缓存，**不新增任何接口，也不产生积分消耗**。
   * 读不到就保留标语——绝不显示 0 或「--」这类会被误读成真实余额的占位。
   */
  private async refreshAccountLine(force = false): Promise<void> {
    const host = this.brandSubEl
    if (!host) return
    if (!this.plugin.getApiToken()) return
    let caps: PluginCapabilities
    try {
      caps = await this.plugin.getCapabilities(force)
    } catch {
      return // 网络抖动不该把标语擦成空白
    }
    this.refreshAuthorizedContentUi()
    if (!this.brandSubEl) return // 面板可能已经关掉
    const studentNo = caps.studentNo?.trim()
    if (typeof caps.balance !== 'number' && !studentNo) return
    host.empty()
    if (studentNo) {
      host.createSpan({ text: studentNo, cls: 'ai-linzi-brand-no' })
    }
    if (typeof caps.balance === 'number') {
      if (studentNo) host.createSpan({ text: ' · ', cls: 'ai-linzi-brand-dot' })
      const credits = host.createEl('button', {
        cls: 'ai-linzi-brand-credits',
        attr: {
          type: 'button',
          title: '点击到网页版查看和充值积分',
          'aria-label': `剩余 ${caps.balance} 积分，点击到网页版充值`,
        },
      })
      credits.createSpan({ text: `${caps.balance.toLocaleString('zh-CN')} 积分` })
      credits.onclick = () => this.openCreditsPage()
    }
  }

  /** 到网页版充值页。用系统浏览器打开，插件内不嵌任何支付界面。 */
  private openCreditsPage(): void {
    const base = this.plugin.settings.serverUrl.replace(/\/+$/, '')
    window.open(`${base}/credits`, '_blank')
  }

  /** 触发判定在 slash-menu-core.ts（纯模块，可真跑单测）；这里只取当前 DOM 状态。 */
  private shouldOpenSlashMenu(ev: KeyboardEvent): boolean {
    // Chromium 旧版输入法合成期只给 229；用自有结构读取，保留兼容兜底，
    // 同时避免继续依赖已废弃的 KeyboardEvent.keyCode 类型声明。
    const legacyKeyCode = (ev as unknown as { keyCode?: number }).keyCode
    return shouldOpenSlashMenu(
      {
        key: ev.key,
        isComposing: ev.isComposing,
        keyCode: legacyKeyCode,
        metaKey: ev.metaKey,
        ctrlKey: ev.ctrlKey,
        altKey: ev.altKey,
      },
      {
        value: this.inputEl.value,
        selectionStart: this.inputEl.selectionStart,
        selectionEnd: this.inputEl.selectionEnd,
        interviewMode: this.mode === 'interview',
      },
    )
  }

  /**
   * `/` 面板：只做两件事——打开已有菜单，或把话填进输入框。
   * 绝不自动发送、绝不直接执行技能、绝不产生任何积分消耗。
   * 用 Obsidian 原生 Menu，上下键 / Enter / Escape / 鼠标选择全部由它提供。
   */
  private openSlashMenu(): void {
    const menu = new Menu()
    menu.addItem((item) =>
      item
        .setTitle('官方技能…')
        .setIcon('sparkles')
        .onClick(() => {
          // 只列官方技能：本菜单上一级已经有「我的 Skills」和「创建 Skill」，
          // 这里再调 buildSkillMenu 会把那两项重复一遍。
          const skillMenu = new Menu()
          this.buildOfficialSkillMenu(skillMenu)
          this.showMenuAtInput(skillMenu)
        }),
    )
    menu.addItem((item) =>
      item
        .setTitle('我的 Skills')
        .setIcon('folder-open')
        .onClick((evt) => void this.showLocalSkillsMenu(evt as MouseEvent)),
    )
    menu.addItem((item) =>
      item
        .setTitle('创建 Skill')
        .setIcon('wand-sparkles')
        .onClick(() => this.openSkillStudio()),
    )
    menu.addSeparator()
    menu.addItem((item) =>
      item
        .setTitle('内容看板')
        .setIcon(AI_LINZI_CONTENT_DASHBOARD_ICON_ID)
        .onClick(() => void this.plugin.activateContentDashboard()),
    )
    menu.addItem((item) =>
      item
        .setTitle('CEO驾驶舱')
        .setIcon(AI_LINZI_COCKPIT_ICON_ID)
        .onClick(() => void this.plugin.activateCockpit()),
    )
    this.showMenuAtInput(menu)
  }

  /** 把菜单锚在输入框左上角：`/` 是键盘触发的，没有鼠标坐标可用。 */
  private showMenuAtInput(menu: Menu): void {
    const rect = this.inputEl.getBoundingClientRect()
    menu.showAtPosition({ x: rect.left, y: rect.top })
  }

  /**
   * 只列官方技能。`/` 面板的「官方技能…」用这一支——它上一级已经单独列了
   * 「我的 Skills」和「创建 Skill」，二级菜单再列一遍就是重复（0.7.71 审核发现）。
   */
  private buildOfficialSkillMenu(menu: Menu): void {
    for (const c of SKILL_ACTIONS) {
      if (c.id === 'feed-knowledge') continue
      menu.addItem((item) =>
        item
          .setTitle(c.name)
          .setIcon('sparkles')
          .onClick(() => {
            if (!this.skillBlockedByExclusion(c.id)) void c.fn(this.plugin, this.deniedHere())
          }),
      )
    }
  }

  /** 从对话面板启动、会直接拿当前笔记正文的官方技能；当前篇点过 × 就不启动。 */
  private skillBlockedByExclusion(actionId: string): boolean {
    if (!SKILLS_READING_CURRENT_NOTE.has(actionId)) return false
    // 公众号写作不一定要用当前笔记：点过 × 的这篇不带进去就行，照样能写。
    if (actionId === 'wechat-writer' && this.plugin.skillNotesCached()) return false
    const current = this.plugin.rememberCurrentMarkdownFile()?.path
    if (!current || !this.isExcluded(current)) return false
    new Notice(EXCLUDED_CURRENT_NOTE_MESSAGE, 7000)
    return true
  }

  /** 「技能」菜单:官方技能 + 我的 Skills + 创建 Skill。菜单项保留完整名称。 */
  private buildSkillMenu(menu: Menu): void {
    this.buildOfficialSkillMenu(menu)
    menu.addSeparator()
    menu.addItem((item) =>
      item
        .setTitle('我的 Skills')
        .setIcon('folder-open')
        .onClick((evt) => void this.showLocalSkillsMenu(evt as MouseEvent)),
    )
    menu.addItem((item) =>
      item
        .setTitle('创建 Skill')
        .setIcon('wand-sparkles')
        .onClick(() => this.openSkillStudio()),
    )
  }

  /** 「工作台」菜单:内容看板 + CEO驾驶舱。都是打开已有视图,不产生调用与积分。 */
  private buildWorkbenchMenu(menu: Menu): void {
    menu.addItem((item) => item.setTitle('找回已生成图片').setIcon('images')
      .onClick(() => openIllustrationRecovery(this.plugin)))
    menu.addItem((item) =>
      item
        .setTitle('内容看板')
        .setIcon(AI_LINZI_CONTENT_DASHBOARD_ICON_ID)
        .onClick(() => void this.plugin.activateContentDashboard()),
    )
    menu.addItem((item) =>
      item
        .setTitle('CEO驾驶舱')
        .setIcon(AI_LINZI_COCKPIT_ICON_ID)
        .onClick(() => void this.plugin.activateCockpit()),
    )
  }

  private async showLocalSkillsMenu(event: MouseEvent): Promise<void> {
    // Article to Video 已是官方内置流程。Vault 里的同名课堂包仍保留，
    // 供 Codex / WorkBuddy 使用；但在 AI霖子里隐藏旧入口，避免再走多轮确认链。
    const skills = (await this.localSkills.list()).filter((skill) =>
      skill.name.toLocaleLowerCase() !== 'article-to-video' &&
      skill.name.toLocaleLowerCase() !== 'alina-horizontal-ai-explainer-video' &&
      skill.displayName.toLocaleLowerCase() !== 'article to video',
    )
    const menu = new Menu()
    menu.addItem((item) => item
      .setTitle('＋ 打开 Skill Studio')
      .setIcon('wand-sparkles')
      .onClick(() => this.openSkillStudio()))
    if (skills.length === 0) {
      menu.addItem((item) => item
        .setTitle('还没有 Skill，先从官方模板开始')
        .setIcon('info')
        .setDisabled(true))
    }
    for (const skill of skills) {
      menu.addItem((item) =>
        item
          .setTitle(localSkillMenuTitle(skill))
          .setIcon('sparkles')
          .onClick(() => {
            // Skill 在正文「AI霖子自动调用」里声明过短语就直接用它——不同技能的处理对象
            // 天差地别(当前笔记 / 整个知识库 / 某份逐字稿),统一填「处理当前笔记」会误导。
            this.inputEl.value = skill.autoTriggers[0]?.trim()
              || `用${skill.displayName}技能处理当前笔记`
            this.inputEl.focus()
          }),
      )
    }
    // 本菜单可能由「技能」菜单里的一项二次唤起,此时事件坐标是 (0,0);
    // 统一走 showMenuForButton,坐标无效时锚到 composer 上的技能按钮。
    this.showMenuForButton(menu, this.skillMenuBtn ?? this.inputEl, event)
  }

  private openSkillStudio(): void {
    new SkillStudioModal(this.app, {
      onCreateWithAi: (prompt, sampleInput) => {
        this.inputEl.value = prompt
        this.inputEl.focus()
        void this.send({ skillCreator: true, skillStudioTestInput: sampleInput })
      },
      onOfferBundle: (block, sampleInput) => {
        this.messages.push({
          id: uid(),
          role: 'user',
          parts: [{ type: 'text', text: `从 Skill Studio 安装「${block.name}」` }],
        })
        this.messages.push({
          id: uid(),
          role: 'assistant',
          parts: [{ type: 'text', text: formatCreateLocalSkillBlock(block) }],
          skillStudioTestInput: sampleInput,
          skillCreatorResult: true,
        })
        void this.persistNow()
        this.renderMessages()
      },
      listInstalledSkills: () => this.localSkills.list(),
      onUpdateWithAi: (skill, instruction) => {
        this.inputEl.value = `更新 Skill「${skill.name}」：${instruction}`
        this.inputEl.focus()
        void this.send({ skillUpdatePath: skill.path })
      },
    }).open()
  }

  private currentConversationTitleState(): ConversationTitleState | undefined {
    return explicitConversationTitleState({
      titleOverride: this.titleOverride,
      titleUpdatedAt: this.titleUpdatedAt,
      titleSyncPending: this.titleSyncPending,
    })
  }

  private applyActiveConversationTitleState(state: ConversationTitleState | undefined): void {
    const explicit = explicitConversationTitleState(state)
    this.titleOverride = explicit?.titleOverride
    this.titleUpdatedAt = explicit?.titleUpdatedAt
    this.titleSyncPending = explicit?.titleSyncPending === true
  }

  private resetConversationIdentity(sessionId = newPluginSessionId()): void {
    if (this.pendingVaultTask) this.vaultBatchToolResults.delete(this.pendingVaultTask.id)
    this.messages = []
    this.sessionId = normalizePluginSessionId(sessionId)
    this.pendingVaultTask = null
    this.restoreExclusions([], undefined)
    this.applyActiveConversationTitleState(undefined)
  }

  private async applyChatViewState(state: ChatViewState): Promise<void> {
    if (this.sending && (state.startFresh || state.sessionId)) {
      if (!state.startFresh && normalizePluginSessionId(state.sessionId ?? '') === this.sessionId) return
      if (!(await this.settleBeforeSwitch())) return
    }
    const epoch = ++this.restoreEpoch
    if (state.startFresh) {
      this.activeImageMessageId = ''
      this.clearAuthorizedContent()
      if (this.mode === 'interview') this.exitInterviewMode()
      this.resetConversationIdentity(state.sessionId ?? newPluginSessionId())
      this.renderMessages()
      this.app.workspace.requestSaveLayout()
      return
    }
    if (state.sessionId) {
      const targetId = normalizePluginSessionId(state.sessionId)
      const duplicate = this.plugin.chatViewForSession(targetId, this)
      if (duplicate) {
        // 同一云端 session 不允许被两个窗口同时编辑。布局里若有重复，
        // 后恢复的叶子自动转为新对话，避免互相覆盖。
        this.resetConversationIdentity()
        this.renderMessages()
        this.app.workspace.requestSaveLayout()
        return
      }
      await this.restoreConversation(targetId, epoch)
      return
    }
    await this.restoreLatest(epoch)
  }

  /** 本机先保存的标题在会话首次成功进云端后补同步；失败保留 pending，绝不丢本机标题。 */
  private async syncCurrentConversationTitleIfNeeded(): Promise<boolean> {
    const current = this.currentConversationTitleState()
    if (!current?.titleSyncPending || current.titleUpdatedAt === undefined) return true
    try {
      const synced = await this.plugin.renameCloudConvo(
        this.sessionId,
        current.titleOverride ?? null,
      )
      this.applyActiveConversationTitleState(synced)
      await this.persistNow()
      return true
    } catch {
      return false
    }
  }

  /** 每轮对话后自动保存;消息为空不存 */
  private async persistNow(): Promise<void> {
    if (this.messages.length === 0) return
    // 标题统一由 deriveConversationTitle 生成：截断与补省略号必须在同一处发生，
    // 否则存下来的字符串丢掉「被截过」这个信息，渲染层再补省略号也来不及
    // （0.7.71 真机报障：「从 Skill Studio 安装「consul」）。
    const titleState = this.currentConversationTitleState()
    const title = effectiveConversationTitle(this.messages, titleState, '对话')
    await this.plugin.saveConvo({
      id: this.sessionId,
      mode: this.mode,
      title,
      ...(titleState
        ? {
            titleOverride: titleState.titleOverride ?? null,
            titleUpdatedAt: titleState.titleUpdatedAt,
            titleSyncPending: titleState.titleSyncPending === true,
          }
        : {}),
      updatedAt: Date.now(),
      messages: this.messages,
      pendingVaultTask: this.pendingVaultTask ?? undefined,
      ...(this.excludedPaths.size > 0 ? { excludedPaths: [...this.excludedPaths.keys()] } : {}),
      ...(this.historyCutAfterId ? { historyCutAfterId: this.historyCutAfterId } : {}),
    })
  }

  async createIllustrationDeliveryReporter(initial: IllustrationDelivery): Promise<(state: IllustrationDelivery) => Promise<void>> {
    const sessionId = this.sessionId
    const id = uid()
    this.messages.push({ id, role: 'assistant', parts: [{ type: 'text', text: '文章配图' }],
      illustrationDelivery: { ...initial, assets: initial.assets.map((asset) => ({ ...asset })) } })
    await this.persistNow()
    this.renderMessages()
    return (state) => this.saveIllustrationDelivery(sessionId, id, state)
  }

  private async saveIllustrationDelivery(sessionId: string, id: string, state: IllustrationDelivery): Promise<void> {
    const snapshot = { ...state, assets: state.assets.map((asset) => ({ ...asset })) }
    await this.patchMessage(sessionId, id, (message) => { message.illustrationDelivery = snapshot })
  }

  /** 改某条消息上的本机状态；中途切了对话也只改发起它的那条，已删除的对话不复活。 */
  private async patchMessage(sessionId: string, id: string, change: (message: WireMessage) => void): Promise<void> {
    if (sessionId === this.sessionId) {
      const message = this.messages.find((item) => item.id === id)
      if (!message) return
      change(message)
      await this.persistNow()
      this.renderMessages()
      return
    }
    const saved = (await this.plugin.loadConvos()).find((item) => item.id === sessionId)
    const message = saved?.messages.find((item) => item.id === id)
    if (!saved || !message) return
    change(message)
    await this.plugin.saveConvo({ ...saved, updatedAt: Date.now() })
  }

  // ── 新稿自动存 ──

  /** 这条回复能不能走自动存：开关开着、用户没说先别存、标记不是在讲格式。拿不准的都留给确认卡。 */
  private mayAutoSave(answer: string, question: string, goal = ''): boolean {
    return this.plugin.autoSaveCached() && !answer.startsWith('⚠️') && !asksForFile(question) && !asksForFile(goal) &&
      !this.refusesSaving(question, goal) &&
      !markerInCode(answer, '<<<新建笔记') && !markerInCode(answer, '<<<VAULT_ORGANIZE_PLAN>>>')
  }

  /** 和这份稿子有关的话：从这一句往回，到上一次存好（自动存的、点按钮存的、点确认执行的）为止，最新的在前。 */
  private wordsForDraft(question: string, goal = '', until?: WireMessage): string[] {
    const talk = this.talk()
    const end = until ? talk.indexOf(until) : -1
    const said = [question, ...(goal ? [goal] : [])]
    for (const message of talk.slice(0, end < 0 ? talk.length : end).reverse()) {
      if (message.savedDrafts?.some((draft) => !draft.failed) || message.vaultActionId) break
      if (message.role === 'user') said.push(message.parts.map((part) => part.text).join(''))
    }
    return said
  }

  /** 这一句、或者这份稿子的前几句里说过先别存，后来也没说可以存。 */
  private refusesSaving(question: string, goal = ''): boolean {
    // “别忘记保存”是要存；“标题不用管，把第三条删掉”是说那一处不用动，不是不让存。
    const denied = (words: string) => isVaultMutationExplicitlyDenied(words
      .replace(/(?:千万)?(?:别|不要)忘(?:了|记)?/gu, '').replace(/不(?:用|必|需要)再?(?:管|动|改|变|换)了?(?=[\s，,。；;、])/gu, ''))
    return denied(question) || Boolean(goal && denied(goal)) ||
      savingRefused(this.wordsForDraft(question, goal))
  }

  /** 标题里的“类型=…”要不要拆开看：开着自动存，或者这条对话以前存过。 */
  private readsDraftMarks(): boolean {
    return this.plugin.autoSaveCached() || this.messages.some((message) => (message.savedDrafts?.length ?? 0) > 0)
  }

  /** 这条对话里存过、现在还在、也没点 × 的稿子。 */
  private keptDrafts(): SavedDraft[] {
    return this.talk().flatMap((message) => message.savedDrafts ?? []).filter((draft) => !draft.failed &&
      !this.isExcluded(draft.path) && this.app.vault.getAbstractFileByPath(draft.path) instanceof TFile)
  }

  /** 这条对话里存过、他自己没再改的稿子，新的在前。 */
  private latestDraftPaths(): string[] {
    return this.plugin.autoSaveCached() ? [...new Set(this.keptDrafts().filter((draft) => !draft.touched).map((draft) => draft.path).reverse())] : []
  }

  /** 上一条回复就是存好的那份稿子，或者刚改的那一版。 */
  private justWroteDraft(): boolean {
    const last = this.talk().filter((message) => message.role === 'assistant').at(-1)
    return this.latestDraftPaths().length > 0 && Boolean(last?.draftRevision || last?.savedDrafts?.some((draft) => !draft.failed && !draft.removedAt))
  }

  /** 存过的稿子和给 AI 的编号。 */
  private markedDrafts(): { mark: string; draft: SavedDraft }[] {
    const here = new Set(this.keptDrafts())
    return this.talk().flatMap((message) => (message.savedDrafts ?? []).map((draft, index) => ({ mark: draftMark(message.id, index), draft })))
      .filter((one) => here.has(one.draft))
  }

  /** 发送前看一眼：哪几份稿子存好以后他自己又改过。改过的，让 AI 先读现在的内容。 */
  private async markTouchedDrafts(): Promise<void> {
    if (!this.plugin.autoSaveCached()) return
    for (const draft of this.keptDrafts()) {
      const file = this.app.vault.getAbstractFileByPath(draft.path)
      // 读不出来的当他改过：让 AI 先读，读不到它自己会说，不能因此连话都发不出去。
      draft.touched = file instanceof TFile && !(await this.onDisk(draft.path, draft.hash)) ? true : undefined
    }
  }

  /** 是在改前面存过的那份：换成“先看对比再改”的卡片，不再多存一份。 */
  private async draftRevision(answer: string, question: string, words: string, goal = ''): Promise<{ card: string; from: NonNullable<WireMessage['draftFrom']> } | undefined> {
    if (extractVaultOrganizePlan(answer).plan) return undefined
    const { blocks: [written, more], cleanText } = extractCreateNoteBlocks(answer)
    if (!written || more) return undefined
    const said = this.wordsForDraft(question)
    // 要不要另一份只看这一句（和它在回答的那个问题）：更早那句“再来一版”没写成，不能算到这一句头上。
    const draft = revisionOf([question, ...(goal ? [goal] : [])], written, this.markedDrafts(), written.folder ? this.namedFolder(written.folder, words) : undefined)
    const file = draft && this.app.vault.getAbstractFileByPath(draft.path)
    if (!draft || !(file instanceof TFile)) return undefined
    // 他自己又改过：AI 手里是旧稿，拿去整篇换会丢掉他改的。这一版当新稿另存，原来那份不动。
    // 这会儿读不出来的也一样：AI 已经写好的新稿不能丢。
    const now = await this.app.vault.read(file).catch(() => undefined)
    if (now === undefined || draftHash(now) !== draft.hash) return undefined
    // 一个字都没变：不是在改，存稿那一步会指回原来那份。
    if (sameDraft(now, written.body, draft.asIs)) return undefined
    const body = revisedBody(now, written.body, Boolean(draft.asIs), said.join('\n'))
    if (body === undefined) return undefined
    const plan: VaultOrganizePlan = {
      title: `改《${draft.title}》`,
      summary: '',
      operations: [{ type: 'replace_note', path: draft.path, content: body }],
      notes: [],
    }
    const card = [cleanText || '改好了，先看看改了哪几处。', '<<<VAULT_ORGANIZE_PLAN>>>', JSON.stringify(plan), '<<<VAULT_ORGANIZE_PLAN_END>>>'].join('\n')
    // 太长、出不了对比卡的：不能把正文弄丢，这一版当新稿另存，原来那份不动。
    const [change] = extractVaultOrganizePlan(card).plan?.operations ?? []
    if (change?.type !== 'replace_note' || change.content !== body.trim()) return undefined
    return { card, from: { title: draft.title, kind: draft.kind, hash: draft.hash, ...(draft.asIs ? { properties: ownProperties(now).frontmatter } : {}) } }
  }

  /** AI 说要放的文件夹，他真的说过才算。 */
  private namedFolder(folder: string, said: string): string | undefined {
    const agent = this.plugin.vaultAgent
    const folders = this.app.vault.getAllLoadedFiles()
      .filter((item): item is TFolder => item instanceof TFolder && Boolean(item.path) && item.path !== '/' && !agent.isProtected(item.path))
      .map((item) => item.path)
    const match = namedFolder(folder, said, folders)
    return match && !agent.isProtected(match) ? match : undefined
  }

  /** 把回复里的新稿变成只新建笔记的方案；有一项不合适就整个不自动存，留给确认卡。 */
  private newDraftPlan(text: string, said: string, confirmed = false): { plan: VaultOrganizePlan; drafts: Omit<SavedDraft, 'path' | 'hash'>[]; raw: string[]; chosen: boolean[]; revises: (string | undefined)[] } | undefined {
    const agent = this.plugin.vaultAgent
    const root = normalizePath(this.plugin.settings.outputFolder || 'AI霖子输出')
    const named = (folder: string) => this.namedFolder(folder, said)
    // raw 是 AI 写的原文；chosen 是这个文件夹是不是他点名的。
    const notes: { path: string; content: string; title: string; kind?: string; raw: string; chosen: boolean; revises?: string }[] = []
    const { plan: offered, cleanText } = extractVaultOrganizePlan(text)
    const { blocks } = extractCreateNoteBlocks(cleanText)
    // 两种交稿的写法混在一条里的，不自动存；点「存下来」存的是标记里的，方案另有自己的确认卡。
    if (offered && blocks.length > 0 && !confirmed) return undefined
    if (offered && blocks.length === 0) {
      // 没有标记、只是长得像方案的文字不算；带改写、移动、成品的也不算。
      if (!text.includes('<<<VAULT_ORGANIZE_PLAN>>>') || !agent.isNewNotesOnly(offered)) return undefined
      // 先按 AI 写的原样去重再换算路径，和 draftContents 用的是同一份名单。
      for (const operation of agent.resolvePlanPaths({ ...offered, operations: newNotes(offered) }).operations) {
        if (operation.type !== 'create_note') continue
        const at = operation.path.lastIndexOf('/')
        const folder = operation.path.slice(0, Math.max(0, at))
        const inside = folder === root || folder.startsWith(`${root}/`)
        const path = `${inside ? folder : named(folder) ?? root}/${operation.path.slice(at + 1)}`
        notes.push({
          path,
          content: operation.content,
          title: operation.path.slice(at + 1).replace(/\.md$/iu, ''),
          kind: inside ? draftKindOfFolder(folder.slice(root.length + 1)) : undefined,
          raw: operation.content,
          chosen: Boolean(named(folder)),
        })
      }
    } else {
      for (const block of blocks) {
        // 没写类型、类型不认识的是旧写法，照旧等他点确认。
        if (!confirmed && !isKnownDraftKind(block.kind)) return undefined
        const kind = draftKind(block.kind ?? '')
        const output = composeOutput(this.plugin, { skill: '主对话', platform: kind.platform, title: block.title, body: block.body })
        const chosen = block.folder ? named(block.folder) : undefined
        const folder = chosen || (kind.folder ? `${root}/${kind.folder}` : output.folder)
        // AI 自己写了属性的，原样存，不再在前面加一段。
        const content = ownProperties(block.body).frontmatter ? `${block.body.trim()}\n` : output.content
        notes.push({ path: `${folder}/${output.base}.md`, content, title: block.title, kind: kind.name, raw: block.body, chosen: Boolean(chosen), revises: block.revises })
      }
    }
    if (notes.length === 0 || notes.length > AUTO_SAVE_MAX_NOTES) return undefined
    const plan: VaultOrganizePlan = {
      title: '存新稿', summary: '', notes: [], exact: true,
      operations: notes.map(({ path, content }) => ({ type: 'create_note' as const, path, content })),
    }
    if (
      agent.planDeniedPath(plan, this.vaultAccess) ||
      // 客户档案存完还有同步 CRM 那几步，照旧由用户确认。
      notes.some((note) => agent.isProtected(note.path) || (!confirmed && parseLocalCustomerProfile(note.path, note.content)))
    ) return undefined
    return { plan, drafts: notes.map(({ title, kind, content, raw }) => ({ title, ...(kind ? { kind } : {}), ...(content.trim() === raw.trim() ? { asIs: true as const } : {}) })), raw: notes.map((note) => note.raw), chosen: notes.map((note) => note.chosen), revises: notes.map((note) => note.revises) }
  }

  private async autoSaveDrafts(message: WireMessage, said: string, question: string): Promise<void> {
    const text = message.parts.map((part) => part.text).join('')
    const wanted = this.newDraftPlan(text, said)
    if (!wanted) return
    const forOthers = wanted.drafts.some((draft) => draftKind(draft.kind ?? '').public)
    const customerHint = forOthers && this.talk().some((one) =>
      one.readReceipt?.items.some((item) =>
        item.kind !== 'search' && item.kind !== 'empty' && item.path !== undefined && looksLikeCustomerNote(item.path) && !this.isExcluded(item.path)))
    // 这条对话里存过、现在还一字没变的（比如说了“继续”，AI 又交了一遍），指回原来那份，不再存。
    // 他自己又改过的不算：文件里已经不是这份稿子了。他明说再存一份、或点名放到别的文件夹的，照存。
    const folderOf = (path: string) => path.split('/').slice(0, -1).join('/')
    const already: (SavedDraft | undefined)[] = []
    for (const [index, draft] of wanted.drafts.entries()) {
      const operation = wanted.plan.operations[index]
      let same: SavedDraft | undefined
      const marked = this.markedDrafts()
      // 写了编号的只和那一份比：那份不在了、两份撞了编号，就当新的存，不认到别的上面去。
      const meant = wanted.revises[index] ? new Set(marked.filter((one) => one.mark === wanted.revises[index]).map((one) => one.draft.path)) : undefined
      for (const { draft: kept } of marked) {
        if (meant && (meant.size !== 1 || !meant.has(kept.path))) continue
        const file = this.app.vault.getAbstractFileByPath(kept.path)
        if (kept.title !== draft.title || !(file instanceof TFile) || operation?.type !== 'create_note') continue
        if (kept.kind && draft.kind && kept.kind !== draft.kind) continue
        if (wantsAnother(this.wordsForDraft(question, '', message)) || (wanted.chosen[index] && folderOf(operation.path) !== folderOf(kept.path))) continue
        const now = await this.app.vault.read(file).catch(() => undefined)
        if (now !== undefined && draftHash(now) === kept.hash && sameDraft(now, wanted.raw[index], kept.asIs)) same = { ...kept, removedAt: undefined }
      }
      already.push(same)
    }
    await this.saveNewDrafts(message.id, wanted.plan, wanted.drafts, customerHint, already, extractVaultOrganizePlan(text).plan ? '点卡片上的确认按钮可以再试一次' : undefined)
  }

  /** 只新建：同名往后加序号。先记下要存到哪，写完再去掉“正在存”，中途断了也认得出来。 */
  private async saveNewDrafts(
    id: string, plan: VaultOrganizePlan, about: Omit<SavedDraft, 'path' | 'hash'>[], customerHint = false,
    already: (SavedDraft | undefined)[] = [], again = '点「存下来」可以再试一次',
  ): Promise<void> {
    const sessionId = this.sessionId
    const agent = this.plugin.vaultAgent
    let written = false
    let drafts: SavedDraft[] = []
    this.plugin.savingDraftMessages.add(id)
    try {
      const free = agent.withFreeNames({ ...plan, operations: plan.operations.filter((_, index) => !already[index]) })
      const fresh = free.operations.flatMap((operation) => operation.type === 'create_note'
        ? [{ path: operation.path, hash: draftHash(`${operation.content.trim()}\n`) }] : [])
      drafts = about.flatMap((one, index): SavedDraft[] => {
        const saved = already[index]
        if (saved) return [{ ...saved }]
        const next = fresh.shift()
        return next ? [{ ...one, ...next }] : []
      })
      await this.patchMessage(sessionId, id, (message) => {
        message.savedDrafts = drafts.map((draft, index) => already[index] ? draft : { ...draft, saving: true as const })
        if (customerHint) message.customerHint = true
      })
      if (free.operations.length > 0) await agent.applyPlan(free)
      written = true
      if (sessionId === this.sessionId && this.pendingVaultTask?.stage === 'previewed') {
        this.vaultBatchToolResults.delete(this.pendingVaultTask.id)
        this.pendingVaultTask = null
      }
      await this.patchMessage(sessionId, id, (message) => { message.savedDrafts = drafts })
    } catch (error) {
      if (written) return this.draftsWrittenButUnrecorded(error)
      // 一份一份看：已经在硬盘上、没能退回去的算存好，只补没存上的，不会再多出一份。
      const state = await this.draftsOnDisk(drafts.map((draft, index) => already[index] ? draft : { ...draft, saving: true as const }))
      await this.patchMessage(sessionId, id, (message) => { message.savedDrafts = state }).catch((problem: unknown) => this.draftsWrittenButUnrecorded(problem))
      new Notice(`${state ? '有稿子没存上' : '没能自动存下来'}：${error instanceof Error ? error.message : String(error)}\n${state ? '点「存下来」可以再试一次，只补没存上的那份' : again}。`, 9000)
    } finally {
      this.plugin.savingDraftMessages.delete(id)
    }
  }

  /** 稿子已经存好，只是聊天记录没写进硬盘：不能说没存成，不然再点一次会多出一份。重开后按文件内容认回来。 */
  private draftsWrittenButUnrecorded(error: unknown): void {
    console.warn('[ai-linzi] draft record not saved:', error)
    this.renderMessages()
  }

  /** 一次好几份、其中一份没存上的，只补那一份。 */
  private async retryDraft(message: WireMessage, index: number, text: string, said: string): Promise<void> {
    const sessionId = this.sessionId
    const wanted = this.newDraftPlan(text, said, true)?.plan.operations[index]
    if (wanted?.type !== 'create_note') throw new Error('这份稿子要放的地方你点过 ×，没有存。')
    if (this.plugin.savingDraftMessages.has(message.id)) return
    const first = message.savedDrafts?.[index]?.path
    const operation = first ? { ...wanted, path: [...first.split('/').slice(0, -1), wanted.path.split('/').at(-1)].join('/') } : wanted
    const free = this.plugin.vaultAgent.withFreeNames({ title: '存下来', summary: '', operations: [operation], notes: [], exact: true })
    if (this.plugin.vaultAgent.planDeniedPath(free, this.vaultAccess)) throw new Error('这份稿子要放的地方你点过 ×，没有存。')
    const [saved] = free.operations
    if (saved.type !== 'create_note') return
    const mark = (state: Partial<SavedDraft>) => this.patchMessage(sessionId, message.id, (one) => {
      const draft = one.savedDrafts?.[index]
      if (draft) Object.assign(draft, state)
    })
    let written = false
    this.plugin.savingDraftMessages.add(message.id)
    try {
      // 先记下要存到哪，再写：这时又断电，重开后也认得出来，不会再补一份。
      await mark({ path: saved.path, hash: draftHash(`${saved.content.trim()}\n`), failed: undefined, saving: true })
      await this.plugin.vaultAgent.applyPlan(free)
      written = true
      await mark({ saving: undefined })
    } catch (error) {
      if (written) return this.draftsWrittenButUnrecorded(error)
      await mark({ saving: undefined, failed: true })
      throw error
    } finally {
      this.plugin.savingDraftMessages.delete(message.id)
    }
  }

  private async onDisk(path: string, hash: string): Promise<boolean> {
    const file = this.app.vault.getAbstractFileByPath(path)
    return file instanceof TFile && draftHash(await this.app.vault.read(file).catch(() => '')) === hash
  }

  /** 正在存的那几份，一份一份看：内容对得上的才算存成；一份都没有就返回 undefined。 */
  private async draftsOnDisk(drafts: SavedDraft[]): Promise<SavedDraft[] | undefined> {
    const kept: SavedDraft[] = []
    for (const draft of drafts) {
      if (!draft.saving) { kept.push(draft); continue }
      kept.push({ ...draft, saving: undefined, failed: await this.onDisk(draft.path, draft.hash) ? undefined : true })
    }
    return kept.some((draft) => !draft.failed) ? kept : undefined
  }

  /** 上次存到一半就关掉了。 */
  private async settleInterruptedDrafts(sessionId: string, message: WireMessage): Promise<void> {
    const kept = await this.draftsOnDisk(message.savedDrafts ?? [])
    await this.patchMessage(sessionId, message.id, (one) => { one.savedDrafts = kept })
  }

  private async discardDraft(message: WireMessage, draft: SavedDraft): Promise<void> {
    const sessionId = this.sessionId
    const file = this.app.vault.getAbstractFileByPath(draft.path)
    if (!(file instanceof TFile)) throw new Error('这份稿子已经移走或删掉了')
    const touched = draftHash(await this.app.vault.read(file)) !== draft.hash
    if (!(await confirmAction(this.app, {
      title: '不要这份稿子',
      message: `把《${file.basename}》移进回收站，聊天里的文字还在。` +
        (touched ? '\n\n这篇存好以后又改过，改的内容会一起移走。'
          : draft.revisedBy?.length ? '\n\n这篇后来按你说的改过，移走的是现在改好的这一版，不是这条消息里的初稿。' : ''),
      confirmLabel: '移进回收站',
      destructive: true,
    }))) return
    const path = draft.path
    await this.app.fileManager.trashFile(file)
    await this.patchMessage(sessionId, message.id, (one) => {
      const gone = one.savedDrafts?.find((item) => item.path === path)
      if (gone) gone.removedAt = Date.now()
    })
  }

  /** 说了先别存、或者没存成的：全文照样写在聊天里，下面给一个存下来的按钮。 */
  private renderUnsavedDrafts(body: HTMLElement, message: WireMessage, text: string, said: string): void {
    const { blocks } = extractCreateNoteBlocks(text)
    for (const block of blocks) {
      const box = body.createDiv({ cls: 'ai-linzi-saved-draft' })
      if (blocks.length > 1) box.createDiv({ text: block.title, cls: 'ai-linzi-saved-draft-title' })
      void MarkdownRenderer.render(this.app, block.body, box.createDiv(), '', this)
    }
    const button = body.createDiv({ cls: 'ai-linzi-create-note-actions' })
      .createEl('button', { text: blocks.length > 1 ? `存下来（${blocks.length} 篇）` : '存下来', cls: 'mod-cta' })
    button.onclick = () => {
      const wanted = this.newDraftPlan(text, said, true)
      if (!wanted) {
        new Notice('这份稿子要放的地方你点过 ×，没有存。', 7000)
        return
      }
      button.disabled = true
      void this.saveNewDrafts(message.id, wanted.plan, wanted.drafts)
    }
  }

  private renderSavedDrafts(body: HTMLElement, message: WireMessage, text: string, said: string): void {
    const contents = draftContents(text)
    const drafts = message.savedDrafts ?? []
    if (message.customerHint) {
      body.createDiv({
        text: '这次读取过像客户资料的文件，发布前请核对姓名、联系方式和能认出是谁的细节。',
        cls: 'ai-linzi-saved-draft-hint',
      })
    }
    for (const [index, draft] of drafts.entries()) {
      const box = body.createDiv({ cls: 'ai-linzi-saved-draft' })
      if (drafts.length > 1) box.createDiv({ text: draft.title, cls: 'ai-linzi-saved-draft-title' })
      // 正文拿 --- 开头当分隔线的，前面空一行，不然 Obsidian 会当成属性藏起来。
      const shown = ownProperties(contents[index] ?? '').body
      void MarkdownRenderer.render(this.app, shown.startsWith('---') ? `\n${shown}` : shown, box.createDiv(), draft.path, this)
      renderSavedDraftLine(box, draft, {
        exists: (path) => this.app.vault.getAbstractFileByPath(path) instanceof TFile,
        open: (path) => void this.app.workspace.openLinkText(path, '', 'tab'),
        discard: (one) => this.discardDraft(message, one),
        retry: () => this.retryDraft(message, index, text, said),
      })
    }
  }

  async addArticleIllustrationEditOffer(notePath: string, summary: string): Promise<void> {
    const previous = this.messages.filter((message) => !message.buttonProgress).at(-1)?.articleIllustrationEditOffer
    if (previous?.notePath === notePath && previous.summary === summary) return
    this.messages.push({
      id: uid(),
      role: 'assistant',
      parts: [
        {
          type: 'text',
          text: '配图已经写入文章。请先在正文里查看整体效果；需要调整时，可以修改其中一张，也可以直接说“沿用刚才的风格继续生成一张内容图”。',
        },
      ],
      articleIllustrationEditOffer: {
        kind: 'article-illustration-edit-offer',
        notePath,
        summary,
      },
    })
    await this.persistNow()
    this.renderMessages()
  }

  private async restoreConversation(sessionId: string, epoch: number): Promise<void> {
    const targetId = normalizePluginSessionId(sessionId)
    const local = (await this.plugin.loadConvos()).find((convo) => convo.id === targetId)
    let selected = local
    try {
      const cloud = await this.plugin.loadCloudConvo(targetId, savedConversationTitleState(local))
      const localHasRichCards = Boolean(
        local?.messages.some((message) =>
          message.aiImageResult || message.imageResult || message.articleVideoReview || message.illustrationDelivery || message.articleIllustrationEditOffer ||
            (message.vaultSources?.length ?? 0) > 0 || Boolean(message.ownText) || (message.savedDrafts?.length ?? 0) > 0 || (this.plugin.autoSaveCached() && Boolean(message.vaultActionId)),
        ),
      )
      // × 名单只存在本机；有名单的对话始终用本机这份，不能被云端副本把旧内容带回来。
      const localHasPendingVaultTask = Boolean(storedPendingVaultTask(local?.pendingVaultTask)) ||
        Boolean(local?.historyCutAfterId) || (local?.excludedPaths?.length ?? 0) > 0
      if (
        cloud?.messages.length &&
        (!local || (!localHasRichCards && !localHasPendingVaultTask && cloud.updatedAt > local.updatedAt))
      ) {
        selected = cloud
      }
    } catch {
      // 离线时优先恢复本机副本。
    }
    if (epoch !== this.restoreEpoch) return
    if (selected?.messages.length) this.loadConvo(selected)
    else {
      this.resetConversationIdentity(targetId)
      this.renderMessages()
    }
  }

  private async restoreLatest(epoch = ++this.restoreEpoch): Promise<void> {
    if (this.messages.length > 0) return
    const locals = await this.plugin.loadConvos()
    let [latestLocal] = locals
    try {
      const [latestCloudSummary] = await this.plugin.loadCloudSessions()
      const cloudTime = latestCloudSummary ? Date.parse(latestCloudSummary.lastActivity) : 0
      const sameSession = Boolean(
        latestCloudSummary && latestLocal
        && normalizePluginSessionId(latestCloudSummary.sessionId) === normalizePluginSessionId(latestLocal.id),
      )
      const localHasImageCards = Boolean(
        latestLocal?.messages.some((message) => message.aiImageResult || message.imageResult),
      )
      const localHasVaultSources = Boolean(
        latestLocal?.messages.some((message) => (message.vaultSources?.length ?? 0) > 0 || Boolean(message.ownText) ||
          (message.savedDrafts?.length ?? 0) > 0 || (this.plugin.autoSaveCached() && Boolean(message.vaultActionId))),
      )
      const localHasArticleVideoReview = Boolean(
        latestLocal?.messages.some((message) => message.articleVideoReview),
      )
      const localHasPendingVaultTask = Boolean(storedPendingVaultTask(latestLocal?.pendingVaultTask)) ||
        Boolean(latestLocal?.historyCutAfterId) || (latestLocal?.excludedPaths?.length ?? 0) > 0
      const latestCloudTitleState = latestCloudSummary
        ? cloudConversationTitleState(latestCloudSummary)
        : undefined
      let mergedTitleState = sameSession
        ? mergeConversationTitleStates(savedConversationTitleState(latestLocal), latestCloudTitleState)
        : latestCloudTitleState
      if (sameSession && latestLocal?.titleSyncPending && mergedTitleState?.titleSyncPending) {
        try {
          mergedTitleState = await this.plugin.renameCloudConvo(
            latestLocal.id,
            mergedTitleState.titleOverride ?? null,
          )
        } catch {
          // 离线时保留本机 pending；恢复对话不能因标题同步失败被拦住。
        }
      }
      if (
        sameSession && latestLocal &&
        !conversationTitleStatesEqual(savedConversationTitleState(latestLocal), mergedTitleState)
      ) {
        latestLocal = applyConversationTitleState(latestLocal, mergedTitleState)
        await this.plugin.saveConvo(latestLocal)
      }
      const preserveRicherLocalCopy = sameSession && (
        localHasImageCards || localHasVaultSources || localHasArticleVideoReview || localHasPendingVaultTask
      )
      if (
        latestCloudSummary &&
        (
          !latestLocal ||
          latestLocal.messages.length === 0 ||
          (cloudTime > latestLocal.updatedAt && !preserveRicherLocalCopy)
        )
      ) {
        const cloudId = normalizePluginSessionId(latestCloudSummary.sessionId)
        const localTwin = locals.find((convo) => normalizePluginSessionId(convo.id) === cloudId)
        if (localTwin && (localTwin.historyCutAfterId || localTwin.excludedPaths?.length)) {
          // 这条对话在本机点过 ×，名单只有本机有，不能直接换成云端那份。
          await this.restoreConversation(cloudId, epoch)
          return
        }
        const cloud = await this.plugin.loadCloudConvo(latestCloudSummary.sessionId, mergedTitleState)
        if (epoch === this.restoreEpoch && cloud?.messages.length) {
          this.loadConvo(cloud)
          return
        }
      }
    } catch {
      // 离线或旧服务器尚未部署 v1 历史接口时，继续使用本机缓存。
    }
    if (epoch === this.restoreEpoch && latestLocal?.messages.length) this.loadConvo(latestLocal)
  }

  private loadConvo(c: SavedConvo): void {
    this.restoreEpoch += 1
    this.clearAuthorizedContent()
    let repairedInterruptedStatus = false
    this.messages = c.messages.map((message) => {
      if (message.savedDrafts?.some((draft) => draft.saving) && !this.plugin.savingDraftMessages.has(message.id)) {
        const interrupted = message
        window.setTimeout(() => void this.settleInterruptedDrafts(this.sessionId, interrupted), 0)
      }
      if (message.illustrationDelivery?.phase === 'running' &&
        !this.plugin.activeIllustrationDeliveries.has(message.illustrationDelivery.requestId)) {
        repairedInterruptedStatus = true
        message = { ...message, illustrationDelivery: { ...message.illustrationDelivery,
          phase: 'attention', summary: '上次配图过程已中断。点击下方按钮领取已生成的原图，再保存或插入原文章。' } }
      }
      if (message.articleVideoReview) {
        message = {
          ...message,
          articleVideoReview: {
            ...message.articleVideoReview,
            format: message.articleVideoReview.format ?? 'vertical',
            projectName: message.articleVideoReview.projectName || message.articleVideoReview.storyboard.title,
            theme: message.articleVideoReview.theme || `讲清楚“${message.articleVideoReview.storyboard.title}”的核心观点`,
            voiceProvider: message.articleVideoReview.voiceProvider || (
              this.plugin.getFishAudioApiKey() && this.plugin.settings.articleVideoFishVoiceId.trim()
                ? 'fish'
                : 'local'
            ),
          },
        }
      }
      if (
        message.articleVideoReview &&
        ['revising', 'confirmed', 'running'].includes(message.articleVideoReview.phase)
      ) {
        repairedInterruptedStatus = true
        return {
          ...message,
          articleVideoReview: {
            ...message.articleVideoReview,
            phase: 'failed',
            error: '上次执行被 Obsidian 关闭或刷新打断。文章和脚本仍已保留，可以继续修改或再次点击生成。',
          },
        }
      }
      if (!message.localSkillStatus) return message
      const text = message.parts.find((part) => part.type === 'text')?.text ?? ''
      const recovered = recoverLocalSkillStatus(
        text,
        message.localSkillRun,
        this.plugin.isLocalSkillStatusActive(message.id),
      )
      if (!recovered.recovered) return message
      repairedInterruptedStatus = true
      return {
        ...message,
        parts: [{ type: 'text' as const, text: recovered.text }],
        localSkillRun: recovered.run,
      }
    })
    this.sessionId = normalizePluginSessionId(c.id)
    this.pendingVaultTask = storedPendingVaultTask(c.pendingVaultTask)
    this.restoreExclusions(c.excludedPaths ?? [], c.historyCutAfterId)
    this.dropPendingTaskIfExcluded()
    if (this.pendingVaultTask?.batch?.status === 'paused') {
      const progress = vaultBatchProgress(this.pendingVaultTask)
      new Notice(
        progress
          ? `这条对话有一项可续跑批量任务：${batchReadSummary(progress).replace('已完整读取', '已完成')}。直接说“继续”即可。`
          : '这条对话有一项可续跑批量任务。直接说“继续”即可。',
        6000,
      )
    }
    this.applyActiveConversationTitleState(savedConversationTitleState(c))
    if (c.mode === 'interview' && this.mode !== 'interview') {
      this.mode = 'interview'
      this.interviewBar.show()
      this.inputEl.placeholder = INTERVIEW_INPUT_PLACEHOLDER
    } else if (c.mode === 'chat' && this.mode === 'interview') {
      this.mode = 'chat'
      this.interviewBar.hide()
      this.inputEl.placeholder = CHAT_INPUT_PLACEHOLDER
    }
    this.renderMessages()
    if (repairedInterruptedStatus) void this.persistNow()
    this.app.workspace.requestSaveLayout()
  }

  private async showHistoryMenu(): Promise<void> {
    await this.persistNow()
    const localConvos = await this.plugin.loadConvos()
    let cloudSessions: CloudSessionSummary[] = []
    try {
      cloudSessions = await boundedWait(
        this.plugin.loadCloudSessions(),
        4000,
        '云端历史加载超时',
      )
    } catch {
      // 云端不可用时历史菜单仍能展示本机缓存。
    }
    const cloudIds = new Set(cloudSessions.map((session) => session.sessionId))
    const localById = new Map(localConvos.map((convo) => [convo.id, convo]))
    const items: ChatHistoryEntry[] = []
    for (const session of cloudSessions) {
      let local = localById.get(session.sessionId)
      const localTitleState = savedConversationTitleState(local)
      const cloudTitleState = cloudConversationTitleState(session)
      let mergedTitleState = mergeConversationTitleStates(localTitleState, cloudTitleState)
      if (local?.titleSyncPending && mergedTitleState?.titleSyncPending) {
        try {
          mergedTitleState = await this.plugin.renameCloudConvo(
            session.sessionId,
            mergedTitleState.titleOverride ?? null,
          )
        } catch {
          // 历史仍可离线打开；pending 会留在本机，下次成功对话后再同步。
        }
      }
      if (local && !conversationTitleStatesEqual(localTitleState, mergedTitleState)) {
        local = applyConversationTitleState(local, mergedTitleState)
        await this.plugin.saveConvo(local)
        localById.set(local.id, local)
      }
      const explicit = explicitConversationTitleState(mergedTitleState)
      const automaticTitle = local?.messages
        ? deriveConversationTitle(local.messages, { fallback: session.preview || '云端对话' })
        : session.preview || '云端对话'
      items.push({
        kind: 'cloud' as const,
        id: session.sessionId,
        title: effectiveConversationTitle(local?.messages, explicit, automaticTitle),
        automaticTitle,
        ...(explicit
          ? { titleOverride: explicit.titleOverride ?? null, titleUpdatedAt: explicit.titleUpdatedAt }
          : {}),
        updatedAt: Math.max(Date.parse(session.lastActivity) || 0, local?.updatedAt ?? 0),
        mode: local?.mode ?? 'chat',
        // 云端保存标准文字历史；本地副本还包含待确认图片卡片，打开时应优先保留它。
        convo: local,
      })
    }
    for (const convo of localConvos) {
      if (cloudIds.has(convo.id)) continue
      const explicit = savedConversationTitleState(convo)
      const automaticTitle = deriveConversationTitle(convo.messages, { fallback: convo.title })
      items.push({
        kind: 'local',
        id: convo.id,
        convo,
        title: effectiveConversationTitle(convo.messages, explicit, convo.title),
        automaticTitle,
        ...(explicit
          ? { titleOverride: explicit.titleOverride ?? null, titleUpdatedAt: explicit.titleUpdatedAt }
          : {}),
        updatedAt: convo.updatedAt,
        mode: convo.mode,
      })
    }
    items.sort((a, b) => b.updatedAt - a.updatedAt)
    new ChatHistoryModal(
      this.app,
      items.slice(0, MAX_SAVED_CONVOS),
      this.sessionId,
      async (item) => {
        const alreadyOpen = this.plugin.chatViewForSession(item.id, this)
        if (alreadyOpen) {
          await this.app.workspace.revealLeaf(alreadyOpen.leaf)
          new Notice('这条对话已在另一个 AI霖子标签页打开，已为你切换过去。', 5000)
          return
        }
        // 就是正在看的这条：不重新载入，免得打断正在生成的回答。
        if (this.sending && normalizePluginSessionId(item.id) === this.sessionId) return
        if (!(await this.settleBeforeSwitch())) return
        if (item.convo?.messages.length) {
          this.loadConvo(item.convo)
          return
        }
        const epoch = ++this.restoreEpoch
        const convo = await this.plugin.loadCloudConvo(item.id, explicitConversationTitleState({
          ...(Object.prototype.hasOwnProperty.call(item, 'titleOverride')
            ? { titleOverride: item.titleOverride }
            : {}),
          titleUpdatedAt: item.titleUpdatedAt,
        }))
        if (!convo) throw new Error('云端没有找到这条对话')
        if (epoch !== this.restoreEpoch) {
          // 等云端的时候，他已经在当前对话里接着发了消息：不能把正在写的回答换到那条对话里。
          new Notice('你已经在当前对话里继续了，没有切换。要看那条历史，请再点一次。', 6000)
          return
        }
        this.loadConvo(convo)
      },
      async (item, nextTitle) => {
        let nextState = conversationTitleStateAt(
          nextTitle,
          Date.now(),
          item.kind === 'local',
        )
        let local = item.convo
          ? await this.plugin.saveConvoTitle(item.id, nextState)
          : null
        if (item.kind === 'cloud') {
          try {
            nextState = await this.plugin.renameCloudConvo(item.id, nextTitle)
          } catch (error) {
            if (!local) {
              // 新设备可能只有云端摘要、还没有本机正文。网络在列表加载后中断时，
              // 也要把标题先落成 metadata-only 本机记录；下次打开仍从云端取正文，
              // 不能把这个空消息占位误当成一条可直接打开的完整会话。
              local = applyConversationTitleState({
                id: item.id,
                mode: item.mode,
                title: item.automaticTitle || item.title || '未命名对话',
                updatedAt: item.updatedAt,
                messages: [],
              }, {
                ...nextState,
                titleSyncPending: true,
              })
              await this.plugin.saveConvo(local)
            }
            nextState = { ...nextState, titleSyncPending: true }
            local = await this.plugin.saveConvoTitle(item.id, nextState)
            if (!local) throw error
            new Notice('标题已保存在本机；云端同步暂时失败，下一次成功对话后会自动重试。', 8000)
          }
          if (!nextState.titleSyncPending && local) {
            local = await this.plugin.saveConvoTitle(item.id, nextState)
          }
        }
        if (item.id === this.sessionId) this.applyActiveConversationTitleState(nextState)
        const explicit = explicitConversationTitleState(nextState)
        return {
          ...item,
          title: effectiveConversationTitle(
            local?.messages,
            explicit,
            item.automaticTitle || '未命名对话',
          ),
          titleOverride: explicit?.titleOverride ?? null,
          titleUpdatedAt: explicit?.titleUpdatedAt,
          convo: local ?? item.convo,
        }
      },
      async (item) => {
        if (item.id === this.sessionId && !(await this.settleBeforeSwitch())) return false
        await this.plugin.deleteCloudConvo(item.id)
        await this.plugin.deleteConvo(item.id)
        if (item.id === this.sessionId) {
          this.clearAuthorizedContent() // 附件跟着这条对话一起走，不带进下一条
          if (this.mode === 'interview') this.exitInterviewMode()
          else {
            this.resetConversationIdentity()
            this.renderMessages()
          }
        }
        new Notice('已删除这条插件对话；其他插件、网页版和微信端对话未受影响')
        return true
      },
      async () => {
        if (!(await this.settleBeforeSwitch())) return false
        await Promise.all([this.plugin.deleteAllCloudConvos(), this.plugin.deleteAllConvos()])
        this.clearAuthorizedContent()
        if (this.mode === 'interview') this.exitInterviewMode()
        else {
          this.resetConversationIdentity()
          this.renderMessages()
        }
        new Notice('插件产生的云端及本机历史已清空；网页版和微信端对话未受影响')
        return true
      },
    ).open()
  }

  /** 这一轮的搜索要不要放宽；批量处理的清单、本地 Skill 的范围都由搜索结果来，照旧不放宽。 */
  private broadSearchTurn = false

  /** 传给所有本机读取的总闸；读的是实时名单，发送途中点 × 也立即生效。 */
  private readonly vaultAccess: VaultReadAccess = {
    isDenied: (path) => this.isExcluded(path),
    deniedUnder: (folder) => {
      const root = normalizeScenePath(folder)
      return [...this.excludedPaths.keys()].find((path) => path.startsWith(`${root}/`))
    },
    limitNotes: () => this.plugin.aiReadsFilesCached() || this.plugin.autoSaveCached(),
    reading: (path, callId) => this.rememberReading(path, callId),
    broadSearch: () => this.broadSearchTurn,
  }

  /** 这一轮第一次读每一篇时它是哪一版：分几次读的，前后不是同一版就拼不成一篇。 */
  private readonly readVersions = new Map<string, string>()
  /** 每一次读的时候，文件是哪一版（按调用编号）。 */
  private readonly readStats = new Map<string, VaultWriteSnapshot>()

  private fileVersion(path: string): string {
    const stat = this.plugin.vaultFileStat(path)
    return stat ? `${stat.mtime}:${stat.size}` : ''
  }

  /** 读正文之前先记：读的工夫它又被改了，也认得出 AI 手里的是旧的。 */
  private rememberReading(path: string, callId?: string): void {
    const key = normalizeScenePath(path)
    if (!this.readVersions.has(key)) this.readVersions.set(key, this.fileVersion(path))
    const stat = callId ? this.plugin.vaultFileStat(path) : null
    if (callId && stat) this.readStats.set(callId, stat)
  }

  deniesNote(path: string): boolean {
    return this.isExcluded(path)
  }

  hasSkillStatus(id: string): boolean {
    return this.messages.some((message) => message.id === id)
  }

  private isExcluded(path: string): boolean {
    return this.excludedPaths.size > 0 && this.excludedPaths.has(normalizeScenePath(path))
  }

  /** 点了 × 或者恢复以后都记一下：技能按钮做到一半切走对话，也要认得这份名单。 */
  private rememberDenied(): void {
    this.plugin.deniedBySession.set(this.conversationSessionId(), [...this.excludedPaths.keys()].map((path) => ({
      path, file: this.app.vault.getAbstractFileByPath(path),
    })))
  }

  /** 从这个对话里点的按钮，就一直按这个对话的 × 算；同时开着两个对话窗口时，眼前那个不一定是它。 */
  private deniedHere(): (path: string) => boolean {
    return this.plugin.deniedInConversation(this.vaultAccess.isDenied, this.conversationSessionId())
  }

  private restoreExclusions(paths: string[], cutAfterId: string | undefined): void {
    this.excludedPaths = new Map(
      paths
        .filter((path): path is string => typeof path === 'string' && Boolean(path))
        .map((path) => [normalizeScenePath(path), { closedSince: false }]),
    )
    this.historyCutAfterId = typeof cutAfterId === 'string' && cutAfterId ? cutAfterId : undefined
    this.starterNotePath = ''
    this.sceneTagsExpanded = false
    this.sentUploadIds.clear()
    this.refreshAuthorizedContentUi()
  }

  /** 还在用的这段对话，不含按钮的进度条。要往前数几条、取上一条回复、看聊过哪篇，都用它，不直接数 this.messages。 */
  private talk(): WireMessage[] {
    return this.messages.slice(this.historyCutIndex()).filter((message) => !message.buttonProgress)
  }

  /** 从第几条消息开始可以交给 AI。 */
  private historyCutIndex(): number {
    if (!this.historyCutAfterId) return 0
    const index = this.messages.findIndex((message) => message.id === this.historyCutAfterId)
    // 断点找不到时宁可只带最后一条，也不把已经断开的旧内容带回去。
    return index >= 0 ? index + 1 : Math.max(0, this.messages.length - 1)
  }

  /** 回答下面那行小字：写明真的用了哪几篇，点标题能打开。 */
  private renderReadReceipt(row: HTMLElement, receipt: ReadReceipt): void {
    const line = row.createDiv({ cls: 'ai-linzi-read-receipt' })
    for (const part of readReceiptParts(receipt)) {
      const path = part.path
      if (!path) {
        line.appendText(part.text)
        continue
      }
      const link = line.createEl('a', { text: part.text, href: '#', attr: { title: path } })
      link.onclick = (event) => {
        event.preventDefault()
        const file = this.app.vault.getAbstractFileByPath(path)
        // 只是点开看看，不等于让 AI 重新用它；关掉再自己打开才算恢复。
        const excluded = this.excludedPaths.get(normalizeScenePath(path))
        if (excluded) excluded.closedSince = false
        if (file instanceof TFile) void this.app.workspace.getLeaf('tab').openFile(file)
        else new Notice('这篇笔记已经移动或删除，打不开了')
      }
    }
  }

  /** 断开旧对话后还没有正常回答过：这一轮不带跨对话记忆，免得刚断开的内容绕回来。 */
  private isFirstTurnAfterCut(): boolean {
    return Boolean(this.historyCutAfterId) &&
      !this.talk().some((message) =>
        message.role === 'assistant' && message.readReceipt && !message.readReceipt.hidden)
  }

  private openVaultPaths(): Set<string> {
    const open = new Set<string>()
    this.app.workspace.iterateAllLeaves((leaf) => {
      // 未激活的标签页可能还没加载视图，路径只在 viewState 里。
      const file = leaf.getViewState().state?.file
      if (typeof file === 'string' && file) open.add(normalizeScenePath(file))
    })
    return open
  }

  /** 当前这条对话里的 × 名单、附件和锁定的笔记跟着文件改名走。 */
  private followRenamedFile(oldPath: string, newPath: string): void {
    const moved = (path: string) => renamedPath(path, oldPath, newPath)
    this.excludedPaths = new Map(
      [...this.excludedPaths].map(([path, state]) => [normalizeScenePath(moved(path)), state]),
    )
    this.authorizedContentPaths = this.authorizedContentPaths.map(moved)
    if (this.starterNotePath) this.starterNotePath = moved(this.starterNotePath)
    this.activeTurnPaths = new Set([...this.activeTurnPaths].map((path) => normalizeScenePath(moved(path))))
    this.activeTurnLedger?.rename(moved)
    if (this.plugin.aiReadsFilesCached() || this.excludedPaths.size > 0) {
      renameMessageSources(this.messages, moved)
    }
  }

  /** 点掉的文件关掉后又被重新打开，视为用户要重新用它。 */
  private restoreReopenedFiles(): void {
    if (this.excludedPaths.size === 0 || !this.app.workspace.layoutReady) return
    const open = this.openVaultPaths()
    let restored = false
    for (const [path, state] of [...this.excludedPaths]) {
      if (!open.has(path)) state.closedSince = true
      else if (state.closedSince) {
        this.excludedPaths.delete(path)
        restored = true
      }
    }
    if (restored) {
      this.rememberDenied()
      void this.persistNow()
    }
  }

  /**
   * 亲手单独勾选（或拖进来）＝恢复；只是加了整个文件夹，不会把点掉的那份顺带带回来。
   */
  private applySelectionToExclusions(paths: string[], pickedPaths: string[]): string[] {
    const picked = new Set(pickedPaths)
    const kept: string[] = []
    let skipped = 0
    for (const path of paths) {
      if (!this.isExcluded(path)) kept.push(path)
      else if (!picked.has(path)) skipped += 1
      else {
        this.excludedPaths.delete(normalizeScenePath(path))
        this.rememberDenied()
        kept.push(path)
      }
    }
    if (skipped > 0) {
      new Notice(`文件夹里有 ${skipped} 份你点过 × 的文件，这次没有带上。要恢复，请单独勾选它。`, 7000)
    }
    return kept
  }

  /** 这份文件的内容或名字有没有进过还会交给 AI 的对话；没有回执的旧消息查不清，按进过处理。 */
  private conversationUsed(key: string): boolean {
    const name = key.split('/').at(-1) ?? key
    const longerNames = sceneFileTitle(key).length >= 3 ? [] : this.app.vault.getFiles()
      .map((file) => file.name.normalize('NFC')).filter((other) => other !== name && other.endsWith(name))
    const sameTitle = [this.starterNotePath, this.plugin.rememberCurrentMarkdownFile()?.path, this.previousNotePath(), ...this.authorizedContentPaths]
      .filter((path): path is string => Boolean(path) && normalizeScenePath(path as string) !== key && sceneFileTitle(path as string) === sceneFileTitle(key))
    return this.talk().some((message) => {
      // 自动存下来的稿子，全文就在聊天里。
      if (message.savedDrafts?.some((draft) => normalizeScenePath(draft.path) === key)) return true
      if (message.parts.some((part) => mentionsSceneFile(part.text, key, { longerNames, sameTitle }))) return true
      // 技能会读自己文件夹里的参考文件，这些读取不在回执里。
      if ([message.localSkillPath, message.skillUpdatePendingPath, message.skillUpdateOffer?.prepared.entryPath]
        .some((path) => isInsideSkill(key, path))) return true
      if (
        message.role !== 'assistant' || message.localSkillStatus || message.localSkillChoice ||
        message.articleVideoReview || message.illustrationDelivery
      ) return false
      if (!message.readReceipt) return true
      const more = message.readReceipt.more ?? []
      if (more.length >= READ_RECEIPT_MAX_MORE) return true // 多到记不全，按用过处理
      if (more.some((path) => normalizeScenePath(path) === key)) return true
      return message.readReceipt.items.some((item) => item.path && normalizeScenePath(item.path) === key) ||
        (message.vaultSources ?? []).some((source) => normalizeScenePath(source.path) === key)
    })
  }

  /** 停止、报错这类本机提示不显示回执，但要记下停之前真的读过什么。 */
  private noticeReceipt(ledger?: ReadLedger): ReadReceipt | undefined {
    return this.plugin.aiReadsFilesCached()
      ? { items: [], ...ledger?.toReceipt(), hidden: true }
      : undefined
  }

  private pathsReadInConversation(): string[] {
    return this.talk().flatMap((message) =>
      (message.readReceipt?.hidden ? [] : message.readReceipt?.items ?? [])
        .filter((item) => item.path && (item.kind === 'read' || item.kind === 'inline'))
        .map((item) => normalizeScenePath(item.path as string)))
  }

  /** 从这里起，之前的问答、待续任务和引擎续接都不再使用；屏幕上的记录保留。 */
  private cutHistory(title: string): void {
    const last = this.messages.at(-1)
    if (!last) return
    this.historyCutAfterId = last.id
    for (const message of this.messages) {
      if (message.vaultQuestion && !message.vaultQuestion.answeredAt) {
        message.vaultQuestion = { ...message.vaultQuestion, answeredAt: Date.now() }
      }
    }
    new Notice(`已不让 AI 看《${title}》。前面聊过它，接下来 AI 也不再看上面的对话；聊天记录还在。`, 8000)
  }

  private async excludeSceneFile(path: string): Promise<void> {
    const key = normalizeScenePath(path)
    if (!key) return
    const session = this.sessionId
    const used = this.conversationUsed(key) ||
      (this.sending && this.activeTurnLedger?.contentPaths().has(key) === true)
    // 这一轮已经带着它的标题、可能正在读它：停下整轮，比追着每一步去拦可靠。
    const stopping = this.sending && (used || this.activeTurnPaths.has(key))
    this.excludedPaths.set(key, { closedSince: !this.openVaultPaths().has(key) })
    this.rememberDenied()
    this.authorizedContentPaths = this.authorizedContentPaths.filter((item) => normalizeScenePath(item) !== key)
    if (normalizeScenePath(this.starterNotePath) === key) this.starterNotePath = ''
    if (normalizeScenePath(this.longDocumentPath) === key) {
      this.longDocumentPath = ''
      this.longDocumentChars = 0
      this.longDocumentTask = null
    }
    if (stopping) this.stopCurrentTurn()
    if (used) this.cutHistory(sceneFileTitle(path))
    this.refreshAuthorizedContentUi()
    if (stopping) await this.turnSettled
    await this.dropTasksUsingExcludedFiles(session, used, [key])
    if (this.sessionId !== session) return
    if (!this.sending) this.renderMessages()
    await this.persistNow()
  }

  /** 待续的批量任务里带着点掉的文件就不再续；`force` 表示不用核对、直接作废。 */
  private dropPendingTaskIfExcluded(force = false): void {
    const task = this.pendingVaultTask
    if (!task) return
    const stored = JSON.stringify(task)
    if (force || [...this.excludedPaths.keys()].some((path) => stored.includes(JSON.stringify(path).slice(1, -1)))) {
      this.vaultBatchToolResults.delete(task.id)
      this.pendingVaultTask = null
    }
  }

  /** 等待期间用户可能已经换了对话，所以断点始终按传进来的那条对话清。 */
  private async dropTasksUsingExcludedFiles(session: string, force: boolean, denied: string[]): Promise<void> {
    if (this.sessionId === session) this.dropPendingTaskIfExcluded(force)
    try {
      const journal = await loadVaultRun(this.app, session)
      if (journal && (force || vaultRunMentions(journal, (path) => denied.includes(normalizeScenePath(path))))) {
        await clearVaultRun(this.app, session)
      }
    } catch {
      // 断点读不出来时，下一轮开始前还会再查一次，不影响这次点 ×。
    }
  }

  private removeUploadedSpreadsheet(id: string): void {
    const item = this.uploadedSpreadsheetAttachments.find((attachment) => attachment.id === id)
    if (!item) return
    this.uploadedSpreadsheetAttachments = this.uploadedSpreadsheetAttachments.filter((attachment) => attachment.id !== id)
    if (this.sentUploadIds.has(id)) {
      if (this.sending) this.stopCurrentTurn()
      this.cutHistory(sceneFileTitle(item.filename))
      void this.dropTasksUsingExcludedFiles(this.sessionId, true, []).then(() => this.persistNow())
      if (!this.sending) this.renderMessages()
    }
    this.refreshAuthorizedContentUi()
  }

  /** 任何正文出门前的最后一次检查。正常情况下前面几道闸已经拦住，这里不会触发。 */
  private assertNothingExcluded(body: unknown): void {
    if (this.excludedPaths.size === 0 || !isUnknownRecord(body)) return
    if (findDeniedPathInRequest(body, this.vaultAccess.isDenied)) {
      throw new Error('这一轮里带到了你点过 × 的文件，已经拦下，没有发送。请重新发送这条消息。')
    }
  }

  /** 手边文件清单放在请求最外层；流式和一次性请求共用，避免两处写法不一致。 */
  private withSceneFields(body: Record<string, unknown>): Record<string, unknown> {
    const { scene, ...vaultAgent } = isUnknownRecord(body.vaultAgent) ? body.vaultAgent : {}
    return {
      ...body,
      ...(scene ? { scene, vaultAgent } : {}),
      ...(this.turnSkipsMemories ? { skipMemories: true } : {}),
    }
  }

  private async postChat(init: { method: string; signal?: AbortSignal; body: Record<string, unknown> }) {
    this.assertNothingExcluded(init.body)
    this.activeTurnLedger?.addRequest(init.body)
    return this.plugin.api('/api/plugin/v1/chat', { ...init, body: this.withSceneFields(init.body) })
  }

  private async buildSceneTurn(atSend: {
    currentPath?: string
    attachmentPaths: string[]
    previousPath?: string
    lastSourced?: LastSourcedTurn
  }): Promise<SceneTurn> {
    const exists = (path: string) => this.app.vault.getAbstractFileByPath(path) instanceof TFile
    const missing = atSend.attachmentPaths.filter((path) => !exists(path))
    if (missing.length > 0) {
      new Notice(`附件${missing.slice(0, 3).map((path) => `《${sceneFileTitle(path)}》`).join('')}已经移动或删除，这次没有带上。`, 7000)
      this.authorizedContentPaths = this.authorizedContentPaths.filter((path) => !missing.includes(path))
      this.refreshAuthorizedContentUi()
    }
    const capabilities = await this.plugin.getCapabilities()
    const pro = capabilities.tier === 'pro' || capabilities.tier === 'business'
    if (atSend.attachmentPaths.length > 0 && !pro) {
      this.clearAuthorizedContent()
      throw new Error('多笔记与文件夹授权是 Pro 及以上会员功能')
    }
    const limits = this.authorizedContentLimits(capabilities)
    const { foundPaths, ...sinceLastTurn } = relateToLastTurn(atSend)
    return {
      files: buildSceneFiles({
        currentPath: atSend.currentPath && exists(atSend.currentPath) ? atSend.currentPath : undefined,
        attachmentPaths: atSend.attachmentPaths.filter(exists),
        previousPath: atSend.previousPath && exists(atSend.previousPath) ? atSend.previousPath : undefined,
        // 刚存的稿子也列上：转去文件通道时，AI 才知道“它”是哪一份。
        foundPaths: [...this.latestDraftPaths().slice(0, 2), ...foundPaths].filter(exists),
        isDenied: this.vaultAccess.isDenied,
      }),
      currentExcluded: Boolean(atSend.currentPath && this.isExcluded(atSend.currentPath)),
      ...sinceLastTurn,
      noteMaxChars: pro ? SCENE_NOTE_MAX_CHARS : capabilities.features?.chat?.currentNote?.starterMaxChars ?? 20_000,
      attachmentMaxChars: limits.maxPerFileChars,
      attachmentTotalChars: limits.maxTotalChars,
    }
  }

  /** “处理当前笔记”按钮：点下去就锁定这一篇，之后切换标签页也不会换。 */
  private lockStarterNote(): void {
    if (!this.plugin.aiReadsFilesCached()) return
    const file = this.plugin.rememberCurrentMarkdownFile()
    if (!file) return
    if (this.isExcluded(file.path)) {
      new Notice(EXCLUDED_CURRENT_NOTE_MESSAGE, 7000)
      return
    }
    this.starterNotePath = file.path
    this.starterNoteFile = file
    this.refreshAuthorizedContentUi()
  }

  /** 最近一次查资料的那一轮；只看了搜索片段、没打开全文也算。用户点 × 之前的不算。 */
  private lastSourcedTurn(): LastSourcedTurn | undefined {
    const recent = this.talk().slice(-6)
    for (const message of recent.reverse()) {
      const sources = sourcesBehindAnswer(message.vaultSources ?? [], message.parts.map((part) => part.text).join(''))
      if (sources.length > 0) return { openNotePath: message.openNotePath, sources }
    }
    return undefined
  }

  /** 材料标签和清单里的“上一篇”：刚才聊过、现在没打开的那篇。最多往前看 20 条。 */
  private previousNotePath(): string | undefined {
    const recent = this.talk().slice(-20)
    const path = previousNotePath(
      recent.map((message) => ({ sources: message.vaultSources })),
      this.plugin.rememberCurrentMarkdownFile()?.path,
    )
    return path && !this.isExcluded(path) ? path : undefined
  }

  private recentCurrentNotePath(): string | undefined {
    for (const message of this.talk().slice(-6).reverse()) {
      if (message.ownText?.lock) return this.isExcluded(message.ownText.lock) ? undefined : message.ownText.lock
      const sources = message.vaultSources ?? []
      const path = selectLockedConversationSource(sources)
      if (!path) continue
      // 最近读的是附件：还选着时本来就在清单里，清除以后不该再回来；也不能退回更早聊的那一位。
      const attached = sources.some((source) => source.path === path && source.attached)
      return attached || this.isExcluded(path) ? undefined : path
    }
    return undefined
  }

  private async isPartOfNote(passage: string, path: string | undefined): Promise<boolean> {
    const file = path && !this.isExcluded(path) ? this.app.vault.getAbstractFileByPath(path) : undefined
    return file instanceof TFile && file.extension.toLowerCase() === 'md' &&
      comesFromNote(passage, await this.app.vault.cachedRead(file))
  }

  /** 「改这篇，参考《某某》」：篇名对得上、库里只有一篇时一起带上；对不上就告诉他，不装作看过。 */
  private referencedNotes(text: string, targetPath: string): string[] {
    const target = sceneFileTitle(targetPath)
    const titles = referencedTitles(text).filter((title) => title !== target)
    if (titles.length === 0) return []
    // 正在改的那篇、PDF、Word 都不会一起带上，但名字相近就说不准是哪份，判断时要算进去。
    const files = this.app.vault.getFiles().map((file) => file.path)
    const paths = files.filter((path) => path !== targetPath && path.toLowerCase().endsWith('.md') && !isProtectedVaultPath(path, this.plugin.settings.localSkillsFolder))
    const { found, unclear, near } = findReferenced(titles, paths, text, target, files)
    const allowed = found.filter((path) => !this.isExcluded(path) && !refusesFile(text, path, files))
    if (unclear.length > 0) {
      new Notice(`没能确定你要参考的${unclear.map((title) => `《${title}》`).join('')}是哪一篇，这一轮没有带上它。写上完整路径就能认出来，比如《${near[0] ? `${near[0].includes('/') ? '' : '/'}${near[0]}` : '文件夹/文件名'}》。`, 9000)
    }
    return allowed
  }

  /** 上一轮处理的是贴在话里的文字：接着说「再短一点」「继续改这段」，指的是那段话，不是哪篇笔记。 */
  private lastTurnWasOwnText(): boolean {
    for (const message of this.talk().slice(-6).reverse()) {
      if (message.ownText) return true
      if (selectLockedConversationSource(message.vaultSources ?? [])) return false
    }
    return false
  }

  private async currentNoteContext(
    lockedPath?: string,
  ): Promise<{ filename: string; text: string; path: string } | undefined> {
    // 第一轮只能读取此刻真正打开的 Markdown；一旦用户已经在本对话授权并
    // 锁定了来源，后续就按保存的精确路径重读。切换标签页不会丢掉上下文，
    // 但文件移动、删除或不再是 Markdown 时必须停止，绝不换成另一份材料。
    const lockedFile = lockedPath
      ? this.app.vault.getAbstractFileByPath(lockedPath)
      : undefined
    const file = lockedPath
      ? lockedFile instanceof TFile && lockedFile.extension.toLowerCase() === 'md'
        ? lockedFile
        : undefined
      : this.plugin.rememberCurrentMarkdownFile()
    if (!file) return undefined
    if (this.isExcluded(file.path)) throw new Error(EXCLUDED_CURRENT_NOTE_MESSAGE)
    this.rememberReading(file.path)
    const text = await this.app.vault.cachedRead(file)
    if (!text.trim()) return undefined
    return { filename: file.name, text, path: file.path }
  }

  private authorizedContentLimits(data?: PluginCapabilities): AuthorizedContentLimits {
    const capability = data?.features?.chat?.authorizedContent
    const longDocument = data?.features?.chat?.longDocument
    return {
      maxFiles: capability?.maxFiles ?? 20,
      maxTotalChars: capability?.maxTotalChars ?? 120_000,
      maxPerFileChars: capability?.maxPerFileChars ?? 50_000,
      longDocumentAvailable: longDocument?.available ?? false,
      longDocumentMaxChars: longDocument?.maxChars ?? LONG_DOCUMENT_DEFAULT_MAX_CHARS,
    }
  }

  private longDocumentLimits(data?: PluginCapabilities): {
    maxChars: number
    chunkChars: number
    maxChunks: number
  } {
    const capability = data?.features?.chat?.longDocument
    return {
      maxChars: capability?.maxChars ?? LONG_DOCUMENT_DEFAULT_MAX_CHARS,
      chunkChars: capability?.chunkChars ?? LONG_DOCUMENT_DEFAULT_CHUNK_CHARS,
      maxChunks: capability?.maxChunks ?? LONG_DOCUMENT_DEFAULT_MAX_CHUNKS,
    }
  }

  private async openAuthorizedContentSelector(): Promise<void> {
    if (this.mode === 'interview') {
      new Notice('请先结束访谈写作，再选择多篇笔记或文件夹')
      return
    }
    if (!(await this.plugin.requireProAccess('多笔记与文件夹授权'))) return
    let capabilities: PluginCapabilities | undefined
    try {
      capabilities = await this.plugin.getCapabilities()
    } catch {
      // 权限刚刚已经通过；旧服务端暂时没有细分能力字段时使用客户端保守默认值。
    }
    const modal = new AuthorizedContentModal(
      this.app,
      this.longDocumentPath ? [this.longDocumentPath] : this.authorizedContentPaths,
      this.authorizedContentLimits(capabilities),
      this.longDocumentPath ? [] : this.authorizedContentFolderPaths,
      this.vaultAccess.isDenied,
    )
    modal.open()
    const selection = await modal.result
    if (!selection) return
    if (
      selection.mode === 'long-document' &&
      this.applySelectionToExclusions([selection.path], selection.picked ? [selection.path] : []).length === 0
    ) return
    this.longDocumentTask = null
    if (selection.mode === 'long-document') {
      if (this.chatImageAttachments.length > 0) {
        this.chatImageAttachments = []
        new Notice('长文任务不能同时带图片，已移除待发送图片')
      }
      this.authorizedContentPaths = []
      this.authorizedContentFolderPaths = []
      this.uploadedSpreadsheetAttachments = []
      this.authorizedContentChars = 0
      this.longDocumentPath = selection.path
      this.longDocumentChars = selection.totalChars
      new Notice('已进入长文任务：请在对话框写清楚要完成什么工作，然后发送')
    } else {
      this.longDocumentPath = ''
      this.longDocumentChars = 0
      this.authorizedContentPaths = this.applySelectionToExclusions(selection.paths, selection.pickedPaths)
      this.authorizedContentFolderPaths = selection.folderPaths
      this.authorizedContentChars =
        selection.totalChars +
        this.uploadedSpreadsheetAttachments.reduce((sum, item) => sum + item.text.length, 0)
    }
    this.refreshAuthorizedContentUi()
  }

  private clearAuthorizedContent(): void {
    this.authorizedContentPaths = []
    this.authorizedContentFolderPaths = []
    this.uploadedSpreadsheetAttachments = []
    this.authorizedContentChars = 0
    this.longDocumentPath = ''
    this.longDocumentChars = 0
    this.longDocumentTask = null
    this.chatImageAttachments = []
    this.refreshAuthorizedContentUi()
  }

  private async openAttachmentMenu(event: MouseEvent): Promise<void> {
    if (this.mode === 'interview') {
      new Notice('请先结束访谈写作，再添加文件或图片')
      return
    }
    const menu = new Menu()
    menu.addItem((item) =>
      item
        .setTitle('从 Obsidian 知识库选择')
        .setIcon('files')
        .onClick(() => this.openVaultAttachmentMenu(event)),
    )
    menu.addItem((item) =>
      item
        .setTitle('从电脑临时选择（图片 / Excel）')
        .setIcon('folder-open')
        .onClick(() => void this.addComputerAttachments()),
    )
    menu.showAtMouseEvent(event)
  }

  private openVaultAttachmentMenu(event: MouseEvent): void {
    const menu = new Menu()
    menu.addItem((item) =>
      item
        .setTitle('文件或文件夹')
        .setIcon('files')
        .onClick(() => void this.openAuthorizedContentSelector()),
    )
    menu.addItem((item) =>
      item
        .setTitle('图片')
        .setIcon('image')
        .onClick(() => void this.addVaultChatImage()),
    )
    menu.showAtMouseEvent(event)
  }

  private async addVaultChatImage(): Promise<void> {
    if (this.longDocumentPath) {
      new Notice('长文任务不能同时带图片，请先清除长文任务')
      return
    }
    if (this.chatImageAttachments.length >= 3) {
      new Notice('主对话单次最多上传 3 张图片')
      return
    }
    if (!(await this.plugin.requireProAccess('主对话图片附件'))) return
    chooseVaultAiImageReference(this.plugin, (reference) => {
      this.chatImageAttachments.push(reference)
      this.refreshAuthorizedContentUi()
      this.inputEl.focus()
    })
  }

  /** 电脑侧只弹一次系统选择器；图片和 Excel 由同一条本机校验链分流。 */
  private async addComputerAttachments(): Promise<void> {
    if (this.longDocumentPath) {
      new Notice('长文任务不能同时带附件，请先清除长文任务')
      return
    }
    if (!(await this.plugin.requireProAccess('主对话附件'))) return
    const input = this.containerEl.createEl('input')
    input.type = 'file'
    input.accept = '.png,.jpg,.jpeg,.webp,.xlsx,image/png,image/jpeg,image/webp,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    input.multiple = true
    input.hidden = true
    input.addEventListener('change', () => {
      const files = Array.from(input.files ?? [])
      input.remove()
      if (files.length > 0) void this.acceptDroppedFiles(files, [])
    }, { once: true })
    input.addEventListener('cancel', () => input.remove(), { once: true })
    input.click()
  }

  private clearChatImageAttachments(): void {
    if (this.chatImageAttachments.length === 0) return
    this.chatImageAttachments = []
    this.refreshAuthorizedContentUi()
  }

  /**
   * 拖拽与粘贴附件（0.7.57）：截图后直接粘贴、文件直接拖进对话框，
   * 不必再走「📎 → 选来源 → 弹窗挑文件」。
   *
   * **Mac 与 Windows 都覆盖**，因为走的都是浏览器原生事件而非平台快捷键：
   * - 粘贴：监听 `paste` 事件，Cmd+V（Mac）与 Ctrl+V（Windows）由系统派发同一个事件；
   *   Mac 的 Ctrl+Shift+Cmd+4、Windows 的 Win+Shift+S 截图都进剪贴板，同样接得住。
   * - 拖文件：`dataTransfer.files`，Finder 与资源管理器行为一致；Mac 的 Shift+Cmd+4、
   *   Windows 的 Win+PrtScn 截到文件后拖进来也走这条。
   * - Obsidian 文件树拖拽：负载是内部相对路径（两平台都用 `/`，不受 Windows `\` 影响）。
   *
   * 图片进图片附件（视觉输入），MD/TXT/PDF/DOCX/HTML/PPTX/XLSX 进精确授权资料。
   * 一般文档仍只读 Vault 内文件；电脑 .xlsx 在本机解析后只把文字作为授权内容使用。
   * 分类与校验逻辑在 chat-drop-core.ts，可单测。
   */
  private registerAttachmentDropAndPaste(zone: HTMLElement): void {
    this.registerDomEvent(this.inputEl, 'paste', (event: ClipboardEvent) => {
      const items = Array.from(event.clipboardData?.items ?? []).filter((item) => item.kind === 'file')
      if (items.length === 0) return
      const files = items.map((item) => item.getAsFile()).filter((file): file is File => file !== null)
      if (files.length === 0) return
      // 只有确实拿到文件才拦截默认粘贴，纯文本粘贴一律不受影响。
      event.preventDefault()
      void this.acceptDroppedFiles(files, [])
    })

    let dragDepth = 0
    const setActive = (active: boolean) => zone.toggleClass('ai-linzi-drop-active', active)
    this.registerDomEvent(zone, 'dragenter', (event: DragEvent) => {
      if (!this.dragCarriesAttachment(event)) return
      event.preventDefault()
      dragDepth += 1
      setActive(true)
    })
    this.registerDomEvent(zone, 'dragover', (event: DragEvent) => {
      if (!this.dragCarriesAttachment(event)) return
      // 不 preventDefault 浏览器就不会触发 drop。
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    })
    this.registerDomEvent(zone, 'dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1)
      if (dragDepth === 0) setActive(false)
    })
    this.registerDomEvent(zone, 'drop', (event: DragEvent) => {
      if (!this.dragCarriesAttachment(event)) return
      event.preventDefault()
      dragDepth = 0
      setActive(false)
      const dropped = Array.from(event.dataTransfer?.files ?? [])
      const vaultFiles = this.vaultFilesFromDrag(event)
      // 0.7.63 修复:从 Finder/资源管理器拖入「已经在库里」的文件时,此前只拿到
      // File 对象、从不回查 vault 路径,PDF/DOCX 一律被误判「不在知识库里」。
      const { external: files, vaultResolved } = this.resolveDiskDropsAgainstVault(dropped)
      for (const resolved of vaultResolved) {
        if (!vaultFiles.some((existing) => existing.path === resolved.path)) vaultFiles.push(resolved)
      }
      if (files.length === 0 && vaultFiles.length === 0) {
        // 从网页里直接拖图片（Mac / Windows 都常见）只带 URL 不带文件，
        // 静默失败会让用户以为插件坏了。
        const raw = event.dataTransfer?.getData('text/uri-list')?.trim() ??
          event.dataTransfer?.getData('text/plain')?.trim() ?? ''
        if (/^https?:/i.test(raw)) {
          new Notice('网页上的图片请先保存到电脑或知识库，再拖进来', 6000)
        }
        return
      }
      void this.acceptDroppedFiles(files, vaultFiles)
    })
  }

  private dragCarriesAttachment(event: DragEvent): boolean {
    const transfer = event.dataTransfer
    if (!transfer) return false
    if ([...transfer.types].includes('Files')) return true
    // Obsidian 文件树拖拽走的是文本负载（路径或 wikilink），没有 Files 类型。
    return [...transfer.types].some((type) => type === 'text/plain' || type === 'text/uri-list')
  }

  /**
   * 从 Finder/资源管理器拖进来的文件若实际位于当前 Vault 内，映射回 TFile 按库内
   * 文件处理（0.7.63）。绝对路径经 Electron webUtils 获取（新版 Electron 已移除
   * File.path），中文文件名必须做 NFC 归一化——macOS Finder 给出的是 NFD。
   */
  private resolveDiskDropsAgainstVault(files: File[]): { external: File[]; vaultResolved: TFile[] } {
    const external: File[] = []
    const vaultResolved: TFile[] = []
    const adapter = this.app.vault.adapter
    const basePath = adapter instanceof FileSystemAdapter
      ? adapter.getBasePath().replace(/\\/g, '/').normalize('NFC')
      : ''
    for (const file of files) {
      const absolute = this.absolutePathOfDroppedFile(file).replace(/\\/g, '/').normalize('NFC')
      if (!basePath || !absolute || !absolute.startsWith(`${basePath}/`)) {
        external.push(file)
        continue
      }
      const relative = normalizePath(absolute.slice(basePath.length + 1))
      const target = this.app.vault.getAbstractFileByPath(relative)
      if (target instanceof TFile) vaultResolved.push(target)
      else external.push(file)
    }
    return { external, vaultResolved }
  }

  private absolutePathOfDroppedFile(file: File): string {
    try {
      const electron = (window as { require?: (id: string) => unknown }).require?.('electron') as
        | { webUtils?: { getPathForFile?: (file: File) => string } }
        | undefined
      const viaWebUtils = electron?.webUtils?.getPathForFile?.(file)
      if (typeof viaWebUtils === 'string' && viaWebUtils) return viaWebUtils
    } catch {
      // 旧版 Electron 没有 webUtils，落到 File.path 兜底。
    }
    const legacy = (file as File & { path?: string }).path
    return typeof legacy === 'string' ? legacy : ''
  }

  /** 从 Obsidian 文件树拖进来的项：负载是 Vault 相对路径或 [[wikilink]]。 */
  private vaultFilesFromDrag(event: DragEvent): TFile[] {
    const raw = event.dataTransfer?.getData('text/plain')?.trim()
    if (!raw) return []
    const files: TFile[] = []
    for (const line of raw.split(/\r?\n/)) {
      const cleaned = line.trim().replace(/^!?\[\[|\]\]$/g, '').split('|')[0].trim()
      if (!cleaned) continue
      const direct = this.app.vault.getAbstractFileByPath(cleaned)
      const file = direct instanceof TFile
        ? direct
        : this.app.metadataCache.getFirstLinkpathDest(cleaned, '')
      if (file instanceof TFile) files.push(file)
    }
    return files
  }

  /** 统一入口：外部文件（File）与 Vault 文件（TFile）走同一套分类、校验与落地。 */
  private async acceptDroppedFiles(files: File[], vaultFiles: TFile[]): Promise<void> {
    if (files.length === 0 && vaultFiles.length === 0) return
    if (this.longDocumentPath) {
      new Notice('长文任务不能同时带附件，请先清除长文任务')
      return
    }
    const candidates: DropCandidate[] = [
      ...files.map((file, sourceIndex) => ({
        name: file.name || '剪贴板图片.png',
        mimeType: file.type,
        size: file.size,
        sourceIndex,
      })),
      ...vaultFiles.map((file) => ({ name: file.name, size: file.stat.size, vaultPath: file.path })),
    ]
    const plan = planDroppedFiles(candidates, this.chatImageAttachments.length)
    if (
      plan.images.length + plan.documents.length > 0 &&
      !(await this.plugin.requireProAccess(plan.documents.length > 0 ? '主对话文件附件' : '主对话图片附件'))
    ) return

    let added = 0
    for (const candidate of plan.images) {
      try {
        const sourceFile = candidate.sourceIndex === undefined
          ? undefined
          : files[candidate.sourceIndex]
        const dataUrl = candidate.vaultPath
          ? await vaultImageToReferenceDataUrl(this.plugin, candidate.vaultPath)
          : sourceFile
            ? await fileToReferenceDataUrl(sourceFile)
            : (() => { throw new Error('没有找到原始图片') })()
        this.chatImageAttachments.push({ name: candidate.name, dataUrl })
        added += 1
      } catch (error) {
        plan.rejections.push(`${candidate.name} 读取失败：${(error as Error).message}`)
      }
    }
    const documentPaths = plan.documents
      .map((candidate) => candidate.vaultPath as string)
      .filter(Boolean)
      .filter((path) => !this.authorizedContentPaths.includes(path))
    if (documentPaths.length > 0) {
      this.authorizedContentPaths = [
        ...this.authorizedContentPaths,
        ...this.applySelectionToExclusions(documentPaths, documentPaths),
      ]
      added += documentPaths.length
    }
    let addedComputerSpreadsheets = 0
    if (plan.documents.some((candidate) => !candidate.vaultPath)) {
      let capabilities: PluginCapabilities | undefined
      try {
        capabilities = await this.plugin.getCapabilities()
      } catch {
        // requireProAccess 已完成真实权限校验；旧能力接口时沿用保守默认值。
      }
      const limits = this.authorizedContentLimits(capabilities)
      for (const candidate of plan.documents.filter((item) => !item.vaultPath)) {
        try {
          const sourceFile = candidate.sourceIndex === undefined
            ? undefined
            : files[candidate.sourceIndex]
          if (!sourceFile) throw new Error('没有找到原始 Excel 文件')
          const maxBytes = LOCAL_SEARCH_FILE_LIMITS.xlsx
          if (sourceFile.size > maxBytes) {
            throw new Error(`文件超过 ${Math.round(maxBytes / 1024 / 1024)}MB 上限`)
          }
          if (
            this.authorizedContentPaths.length +
            this.uploadedSpreadsheetAttachments.length +
            1 > limits.maxFiles
          ) {
            throw new Error(`主对话单次最多带上 ${limits.maxFiles} 份资料`)
          }
          const text = extractXlsxText(
            new Uint8Array(await sourceFile.arrayBuffer()),
            limits.maxPerFileChars + 1,
          )
          if (!text.trim()) throw new Error('工作簿里没有可读取的单元格内容')
          if (text.length > limits.maxPerFileChars) {
            throw new Error(
              `解析后超过单份 ${limits.maxPerFileChars.toLocaleString('zh-CN')} 字上限，请拆分工作簿`,
            )
          }
          const nextTotal = this.authorizedContentChars + text.length
          if (nextTotal > limits.maxTotalChars) {
            throw new Error(
              `已授权内容超过 ${limits.maxTotalChars.toLocaleString('zh-CN')} 字上限，请减少文件`,
            )
          }
          this.uploadedSpreadsheetAttachments.push({
            id: uid(),
            filename: candidate.name,
            text,
          })
          this.authorizedContentChars = nextTotal
          addedComputerSpreadsheets += 1
          added += 1
        } catch (error) {
          plan.rejections.push(`${candidate.name} 解析失败：${(error as Error).message}`)
        }
      }
    }
    if (added > 0) {
      this.refreshAuthorizedContentUi()
      this.inputEl.focus()
      const acceptedDocumentCount = documentPaths.length + addedComputerSpreadsheets
      const summary = dropSummary({
        ...plan,
        documents: plan.documents.slice(0, acceptedDocumentCount),
      })
      if (summary) new Notice(summary, 3000)
    }
    for (const reason of plan.rejections.slice(0, 3)) new Notice(reason, 6000)
  }

  private refreshAuthorizedContentUi(): void {
    if (!this.authorizedContentBtn || !this.authorizedContentStatusEl) return
    const vaultDocumentCount = this.authorizedContentPaths.length
    const spreadsheetCount = this.uploadedSpreadsheetAttachments.length
    const count = vaultDocumentCount + spreadsheetCount
    const imageCount = this.chatImageAttachments.length
    const isLongDocument = Boolean(this.longDocumentPath)
    const attachmentCount = (isLongDocument ? 1 : count) + imageCount
    this.authorizedContentBtn.setText(
      isLongDocument && imageCount === 0
        ? '📄'
        : attachmentCount > 0
          ? `📎 ${attachmentCount}`
          : '📎',
    )
    this.authorizedContentBtn.setAttr(
      'aria-label',
      isLongDocument
        ? '已选择长文任务，点击更换'
        : attachmentCount > 0
          ? `已添加 ${attachmentCount} 个附件，点击更换`
          : '添加文件或图片',
    )
    this.authorizedContentBtn.title =
      isLongDocument
        ? '已选择长文任务，点击更换'
        : attachmentCount > 0
          ? `已添加 ${attachmentCount} 个附件，点击更换`
          : '添加文件或图片（Pro）'
    this.authorizedContentBtn.toggleClass('is-active', attachmentCount > 0)
    this.renderSearchFirstNotice()
    if (!isLongDocument && this.mode !== 'interview' && this.plugin.aiReadsFilesCached()) {
      this.renderSceneTags()
      return
    }
    this.sceneTagsSignature = ''
    this.authorizedContentStatusEl.empty()
    this.authorizedContentStatusEl.toggle(attachmentCount > 0)
    if (attachmentCount === 0) return
    const statusParts: string[] = []
    if (isLongDocument) {
      statusParts.push(
        `长文任务 · ${this.longDocumentPath.split('/').at(-1) ?? this.longDocumentPath}` +
          (this.longDocumentChars > 0
            ? ` · ${this.longDocumentChars.toLocaleString('zh-CN')} 字`
            : ''),
      )
    } else if (count > 0) {
      statusParts.push(
        `当前对话持续带上 ${count} 份已授权文件` +
          (this.authorizedContentChars > 0
            ? ` · ${this.authorizedContentChars.toLocaleString('zh-CN')} 字`
            : ''),
      )
      if (spreadsheetCount > 0) {
        statusParts.push(
          `电脑 Excel（仅本机解析）：${this.uploadedSpreadsheetAttachments
            .map((item) => item.filename)
            .join('、')}`,
        )
      }
    }
    if (imageCount > 0) {
      statusParts.push(
        `下一条消息带上 ${imageCount} 张图片：${this.chatImageAttachments
          .map((image) => image.name)
          .join('、')}`,
      )
    }
    this.authorizedContentStatusEl.createSpan({
      text: statusParts.join('；'),
    })
    const changeBtn = this.authorizedContentStatusEl.createEl('button', { text: '更换' })
    changeBtn.onclick = (event) => void this.openAttachmentMenu(event)
    const clearBtn = this.authorizedContentStatusEl.createEl('button', { text: '清除' })
    clearBtn.onclick = () => this.clearAuthorizedContent()
  }

  /** 第一次用之前说清楚：会翻哪里、内容会发到哪里、怎么不让它翻。点「知道了」以后不再出现。 */
  private renderSearchFirstNotice(): void {
    const el = this.searchFirstNoticeEl
    if (!el) return
    const account = this.plugin.accountNoCached()
    const show = this.mode !== 'interview' && !this.longDocumentPath && this.plugin.searchFirstCached() &&
      !this.plugin.searchFirstNoticeSeenBy().includes(account)
    el.toggle(show)
    if (!show || el.childElementCount > 0) return
    el.createSpan({
      text: '写方案、写内容时，AI霖子 会先翻你库里的笔记，用到的内容会发给云端 AI 处理。不想让它翻，就说一句“不要看我的笔记”。',
    })
    const seen = el.createEl('button', { text: '知道了', attr: { type: 'button' } })
    seen.onclick = () => {
      // 同一个库换账号登录，新账号也要看到一次。
      this.plugin.settings.searchFirstNoticeSeen = [...this.plugin.searchFirstNoticeSeenBy(), this.plugin.accountNoCached()].slice(-20)
      void this.plugin.saveSettings()
      el.hide()
    }
  }

  /** 输入框上方：AI 现在可以看哪几份。点 × 后由本机拦住，AI 读不到。 */
  private renderSceneTags(): void {
    interface SceneTag { label: string; title: string; path?: string; tooltip: string; hint?: string; remove: () => void }
    const tags: SceneTag[] = []
    const seen = new Set<string>()
    const addFile = (label: string, path: string | undefined) => {
      if (!path) return
      const key = normalizeScenePath(path)
      if (seen.has(key) || this.isExcluded(path)) return
      seen.add(key)
      tags.push({
        label,
        title: sceneFileTitle(path),
        path,
        tooltip: path,
        hint: this.conversationUsed(key) ? '不让 AI 看这份。前面聊过它，点了以后上面的对话 AI 也不再看' : undefined,
        remove: () => void this.excludeSceneFile(path),
      })
    }
    const starter = this.starterNotePath
    if (starter) addFile('要处理', starter)
    else addFile('当前', this.plugin.rememberCurrentMarkdownFile()?.path)
    const attachmentStart = tags.length
    for (const path of this.authorizedContentPaths) addFile('附件', path)
    for (const item of this.uploadedSpreadsheetAttachments) {
      tags.push({
        label: '附件',
        title: sceneFileTitle(item.filename),
        tooltip: `${item.filename}（来自电脑，只在本机解析）`,
        remove: () => this.removeUploadedSpreadsheet(item.id),
      })
    }
    for (const image of this.chatImageAttachments) {
      tags.push({
        label: '图片',
        title: sceneFileTitle(image.name),
        tooltip: image.name,
        remove: () => {
          this.chatImageAttachments = this.chatImageAttachments.filter((item) => item !== image)
          if (this.sending && this.activeTurnImages.includes(image)) this.stopCurrentTurn()
          this.refreshAuthorizedContentUi()
        },
      })
    }
    const attachmentCount = tags.length - attachmentStart
    if (!starter) addFile('上一篇', this.previousNotePath())
    const titles = distinctSceneTitles(tags.flatMap((tag) => (tag.path ? [tag.path] : [])))
    for (const tag of tags) if (tag.path) tag.title = titles.get(normalizeScenePath(tag.path)) ?? tag.title
    // 标签没变就不重画，免得切换标签页或生成过程中闪动、点击落空。
    const signature = JSON.stringify([tags.map((tag) => [tag.label, tag.title, tag.tooltip, tag.hint]), this.sceneTagsExpanded])
    if (signature === this.sceneTagsSignature) return
    this.sceneTagsSignature = signature
    const host = this.authorizedContentStatusEl
    host.empty()
    host.toggle(tags.length > 0)
    if (tags.length === 0) return
    const list = host.createDiv({ cls: 'ai-linzi-scene-tags' })
    const collapsed = !this.sceneTagsExpanded && attachmentCount > SCENE_VISIBLE_ATTACHMENTS + 1
    tags.forEach((tag, index) => {
      const position = index - attachmentStart
      if (collapsed && position >= SCENE_VISIBLE_ATTACHMENTS && position < attachmentCount) {
        if (position === SCENE_VISIBLE_ATTACHMENTS) {
          const more = list.createEl('button', {
            text: `展开另外 ${attachmentCount - SCENE_VISIBLE_ATTACHMENTS} 份`,
            cls: 'ai-linzi-scene-more',
            attr: { type: 'button' },
          })
          more.onclick = () => {
            this.sceneTagsExpanded = true
            this.refreshAuthorizedContentUi()
          }
        }
        return
      }
      const el = list.createDiv({ cls: 'ai-linzi-scene-tag', attr: { title: tag.tooltip } })
      el.createSpan({ text: `${tag.label}：`, cls: 'ai-linzi-scene-label' })
      el.createSpan({ text: `《${tag.title}》`, cls: 'ai-linzi-scene-title' })
      const remove = el.createEl('button', {
        cls: 'ai-linzi-scene-remove',
        attr: { type: 'button', 'aria-label': `不让 AI 看《${tag.title}》`, title: tag.hint ?? '不让 AI 看这份' },
      })
      setIcon(remove, 'x')
      remove.onclick = () => tag.remove()
    })
    if (attachmentCount > 0) {
      const actions = list.createDiv({ cls: 'ai-linzi-scene-actions' })
      const changeBtn = actions.createEl('button', { text: '增减附件', attr: { type: 'button' } })
      changeBtn.onclick = (event) => void this.openAttachmentMenu(event)
      const clearBtn = actions.createEl('button', { text: '清除附件', attr: { type: 'button' } })
      clearBtn.onclick = () => this.clearAuthorizedContent()
    }
  }

  private async authorizedContentContext(
    currentNotePath?: string,
    /** AI 自己决定读哪篇时，库里的附件只给标题；电脑里的表格仍随消息带上。 */
    uploadsOnly = false,
    /** 这句话里点名要参考的笔记；和附件一样算数量和字数，但不留到下一轮。 */
    referenced: string[] = [],
  ): Promise<{ items: { filename: string; path: string; text: string }[] } | undefined> {
    if (
      this.authorizedContentPaths.length === 0 &&
      referenced.length === 0 &&
      this.uploadedSpreadsheetAttachments.length === 0
    ) return undefined
    const capabilities = await this.plugin.getCapabilities()
    if (capabilities.tier !== 'pro' && capabilities.tier !== 'business') {
      if (this.authorizedContentPaths.length === 0 && this.uploadedSpreadsheetAttachments.length === 0) return undefined
      this.clearAuthorizedContent()
      throw new Error('多笔记与文件夹授权是 Pro 及以上会员功能')
    }
    const limits = this.authorizedContentLimits(capabilities)
    const items: { filename: string; path: string; text: string }[] = []
    let totalChars = 0
    for (const path of uploadsOnly ? [] : new Set([...this.authorizedContentPaths, ...referenced])) {
      if (path === currentNotePath || this.isExcluded(path)) continue
      const file = this.app.vault.getAbstractFileByPath(path)
      if (!(file instanceof TFile)) continue
      this.rememberReading(file.path)
      const text = (await readLocalDocumentText(this.app, file, limits.maxPerFileChars, 'chat')).text
      if (!text.trim()) continue
      if (text.length > limits.maxPerFileChars) {
        throw new Error(
          `《${file.basename}》超过单篇 ${limits.maxPerFileChars.toLocaleString('zh-CN')} 字上限，` +
          '请拆分后再使用',
        )
      }
      totalChars += text.length
      if (totalChars > limits.maxTotalChars) {
        throw new Error(
          `已授权内容超过 ${limits.maxTotalChars.toLocaleString('zh-CN')} 字上限，请减少几篇后重试`,
        )
      }
      items.push({ filename: file.name, path: file.path, text })
    }
    for (const attachment of this.uploadedSpreadsheetAttachments) {
      if (!attachment.text.trim()) continue
      if (attachment.text.length > limits.maxPerFileChars) {
        throw new Error(
          `《${attachment.filename}》超过单份 ${limits.maxPerFileChars.toLocaleString('zh-CN')} 字上限，` +
          '请拆分工作簿后再使用',
        )
      }
      totalChars += attachment.text.length
      if (totalChars > limits.maxTotalChars) {
        throw new Error(
          `已授权内容超过 ${limits.maxTotalChars.toLocaleString('zh-CN')} 字上限，请减少文件后重试`,
        )
      }
      items.push({
        filename: attachment.filename,
        path: `computer-upload/${attachment.id}/${attachment.filename}`,
        text: attachment.text,
      })
    }
    if (items.length > limits.maxFiles) {
      throw new Error(`单次最多带上 ${limits.maxFiles} 份资料`)
    }
    for (const attachment of this.uploadedSpreadsheetAttachments) this.sentUploadIds.add(attachment.id)
    if (!uploadsOnly) this.authorizedContentChars = totalChars
    this.refreshAuthorizedContentUi()
    return items.length > 0 ? { items } : undefined
  }

  /**
   * 受限 Skill 的“单文件定位权限”：只查看 Vault 路径/文件名元数据，唯一命中后
   * 才读取这一份正文。它不会建立全文索引、不会扫描同目录正文，也不会把其他候选
   * 内容交给模型；同名或不明确时直接停下让用户补充准确路径。
   */
  private async scopedLocalSkillInputContext(
    question: string,
    skillName: string,
  ): Promise<{ filename: string; text: string; path: string } | undefined> {
    if (!localSkillQuestionNamesInputFile(question)) return undefined
    const files = this.app.vault
      .getFiles()
      .filter(
        (file) =>
          isLocalSearchExtension(file.extension) &&
          !isProtectedVaultPath(file.path, this.plugin.settings.localSkillsFolder),
      )
    const resolution = resolveLocalSkillScopedInput(
      question,
      files.map((file) => file.path),
      {
        rawRoot: this.plugin.settings.cockpitSourcesFolder,
        wikiRoot: this.plugin.settings.cockpitKnowledgeFolder,
        outputRoot: this.plugin.settings.outputFolder,
      },
      [skillName],
    )
    let path = resolution.status === 'locked' ? resolution.path : ''
    const matched = resolution.status === 'ambiguous' ? resolution.paths : path ? [path] : []
    const everyFile = this.app.vault.getFiles().map((file) => file.path)
    if (this.plugin.workTargetCached() && matched.length > 0 && matched.every((found) => refusesFile(question, found, everyFile))) {
      // 对上的正是他说了不要读的：另一份被清楚写出来才改用另一份，否则这一轮不带文件。
      const other = otherNamedFile(question, files.map((file) => file.path), everyFile)
      if (!other) {
        if (namesAnotherFile(question, files.map((file) => file.path))) new Notice('没能确定你要处理的是哪一份，这一轮没有带文件。写成“只处理 归档/清单.md”这样的完整路径，要求另起一句，就能认出来。', 9000)
        return undefined
      }
      path = other
    } else if (resolution.status === 'ambiguous') {
      throw new Error(
        `Skill《${skillName}》只允许读取一份文件，但你的说法匹配到多份：` +
          `${resolution.paths.join('、')}。请补充完整 Vault 路径后重试。`,
      )
    }
    if (!path) {
      if (localSkillQuestionNamesInputFile(question)) {
        throw new Error(
          `Skill《${skillName}》只允许读取你点名的一份文件，但没有唯一找到它。` +
            '请复制准确的 Vault 路径（例如 Raw/文件夹/文件名.md），或先打开目标笔记后再说“处理当前笔记”。',
        )
      }
      return undefined
    }
    const file = this.app.vault.getAbstractFileByPath(path)
    if (!(file instanceof TFile)) {
      throw new Error(`已锁定的文件刚刚被移动或删除：${path}`)
    }
    let maxChars = 20_000
    try {
      const capabilities = await this.plugin.getCapabilities()
      if (capabilities.tier === 'pro' || capabilities.tier === 'business') maxChars = 120_000
    } catch {
      // 能力接口临时不可用时使用 Starter 的单文件保守上限；服务端仍会做最终校验。
    }
    if (this.isExcluded(file.path)) throw new Error(EXCLUDED_CURRENT_NOTE_MESSAGE)
    this.rememberReading(file.path)
    const result = await readLocalDocumentText(this.app, file, maxChars, 'skill')
    return { filename: file.name, text: result.text.trim(), path: file.path }
  }

  /** 这一步重来时附在他最后一句话后面的提醒，只发给 AI，不显示、不存。 */
  private retryReminder = ''

  /** 本地候选图片元数据绝不传给主对话；云端只收到标准 UIMessage。 */
  private messagesForApi(): WireMessage[] {
    // 技能进度状态条与多候选卡都是本机 UI，不属于对话上下文；发给 API 前整条剥离。
    return this.messages
      .slice(this.historyCutIndex())
      .filter((message) =>
        !message.localSkillStatus && !message.localSkillChoice &&
          !message.articleVideoReview && !message.articleVideoTurn && !message.illustrationDelivery)
      .map(({ id, role, parts, savedDrafts }, index, talk) => ({
        id, role,
        // 怎么改只在最后一条记录里说一遍。
        parts: savedDrafts?.length ? withSavedRecord({ id, parts }, savedDrafts, !talk.slice(index + 1).some((later) => later.savedDrafts?.length))
          : this.retryReminder && role === 'user' && index === talk.length - 1 ? [...parts, { type: 'text', text: this.retryReminder }] : parts,
      }))
  }

  /**
   * 技能进度状态条：调用技能的每一步（已锁定/生成中/完成/失败原因）都落进
   * 对话区，错误不再只靠 9 秒 Notice（2026-08-18 Alina 反馈：销售复盘选完
   * 文件后“毫无反应”——实为本机报错只闪了一条 toast）。传 replaceId 原地更新。
   */
  postSkillStatus(
    text: string,
    replaceId?: string,
    thinking = false,
    localSkillRun?: LocalSkillRunState,
    receipt?: ReadReceipt,
    buttonProgress = false,
  ): string {
    const existing = replaceId
      ? this.messages.find((message) => message.id === replaceId && message.localSkillStatus)
      : undefined
    if (existing) {
      existing.parts = [{ type: 'text', text }]
      existing.localSkillRun = localSkillRun
      if (receipt) existing.readReceipt = receipt
    } else {
      this.messages.push({
        id: uid(),
        role: 'assistant',
        parts: [{ type: 'text', text }],
        localSkillStatus: true,
        localSkillRun,
        ...(receipt ? { readReceipt: receipt } : {}),
        ...(buttonProgress ? { buttonProgress } : {}),
      })
    }
    void this.persistNow()
    this.renderMessages(thinking)
    return existing?.id ?? this.messages[this.messages.length - 1].id
  }

  private recentArticleVideoReviewMessage(): WireMessage | undefined {
    for (let index = this.messages.length - 1; index >= 0; index -= 1) {
      const message = this.messages[index]
      const review = message.articleVideoReview
      if (!review || ['superseded', 'cancelled'].includes(review.phase)) continue
      // 最近这条的原文点过 ×：不接着改它，也不能往前找另一篇文章的脚本来改。
      return this.isExcluded(review.sourcePath) ? undefined : message
    }
    return undefined
  }

  private articleVideoReviewText(review: ArticleVideoReviewState): string {
    const revision = review.revision > 0 ? `这是按你的要求修改后的第 ${review.revision + 1} 版完整脚本。` : '这是第一版完整脚本。'
    const voice = review.voiceProvider === 'fish' ? 'Fish Audio' : '本机免费配音'
    const format = (review.format ?? 'vertical') === 'horizontal' ? '横版 16:9（深色蓝橙动画）' : '竖版 3:4（极简信息图）'
    const pronunciations = (review.pronunciations ?? []).length > 0
      ? `\n配音读音：${review.pronunciations?.map((item) => `字幕“${item.display}”→配音“${item.spoken}”`).join('；')}`
      : ''
    return [
      `已锁定所选文章《${review.sourceName}》。${revision}\n画幅：${format}\n主题：${review.theme}\n配音：${voice}${pronunciations}`,
      articleVideoStoryboardMarkdown(review.storyboard),
      '需要调整时，直接在下面说“开头再短一点”“把案例讲清楚”“结尾更有力”，我会在这里返回修改后的完整脚本。满意后只需点击一次“脚本确认，生成视频”。',
    ].join('\n\n')
  }

  async startArticleVideoWorkflow(
    requestText = '',
    userMessageAlreadyAdded = false,
    format: ArticleVideoFormat = 'vertical',
  ): Promise<void> {
    const displayName = articleVideoDisplayName(format)
    if (this.builtInArticleVideoRunning) {
      new Notice(`“${displayName}”正在处理，所选文章和脚本不会丢失。`, 5000)
      return
    }
    this.builtInArticleVideoRunning = true
    const statusId = this.postSkillStatus('⚙️ 请选择要制作成视频的文章…')
    try {
      if (!userMessageAlreadyAdded) {
        this.messages.push({
          id: uid(),
          role: 'user',
          parts: [{ type: 'text', text: requestText.trim() || `调用“${displayName}”选择文章并生成视频` }],
          articleVideoTurn: true,
        })
      }
      const { prepareArticleVideoDraft, requestArticleVideoDraft } = await import('./article-video-runtime')
      const draft = await requestArticleVideoDraft(this.plugin, requestText, format)
      if (!draft) {
        this.postSkillStatus('已取消视频设置。没有生成脚本、配音或视频。', statusId)
        await this.persistNow()
        this.renderMessages()
        return
      }
      if (this.isExcluded(draft.sourcePath)) throw new Error(EXCLUDED_CURRENT_NOTE_MESSAGE)
      this.postSkillStatus(`📝 设置已确认，正在为《${draft.sourceName}》生成主对话脚本…`, statusId)
      const review = await prepareArticleVideoDraft(this.plugin, draft)
      for (const message of this.messages) {
        if (
          message.articleVideoReview &&
          !['complete', 'cancelled', 'superseded'].includes(message.articleVideoReview.phase)
        ) {
          message.articleVideoReview.phase = 'superseded'
        }
      }
      this.messages.push({
        id: uid(),
        role: 'assistant',
        parts: [{ type: 'text', text: this.articleVideoReviewText(review) }],
        articleVideoReview: review,
      })
      this.postSkillStatus('✅ 完整脚本已生成，正在主对话等待你修改或确认。', statusId)
      await this.persistNow()
      this.renderMessages()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.postSkillStatus(`❌ 视频脚本没有生成：${message}\n\n没有创建视频项目，也没有消耗 Fish Audio 额度。`, statusId)
      new Notice(`❌ 视频脚本生成失败：${message}`, 9000)
    } finally {
      this.builtInArticleVideoRunning = false
      this.setSendingUi(false)
    }
  }

  private async reviseArticleVideoReview(message: WireMessage, instruction: string): Promise<void> {
    const review = message.articleVideoReview
    if (!review || this.builtInArticleVideoRunning) return
    const previousPhase = review.phase
    this.builtInArticleVideoRunning = true
    review.phase = 'revising'
    review.error = undefined
    await this.persistNow()
    this.renderMessages()
    try {
      const { reviseArticleVideoDraft } = await import('./article-video-runtime')
      const revised = await reviseArticleVideoDraft(this.plugin, review, instruction)
      review.phase = 'superseded'
      this.messages.push({
        id: uid(),
        role: 'assistant',
        parts: [{ type: 'text', text: this.articleVideoReviewText(revised) }],
        articleVideoReview: revised,
      })
      await this.persistNow()
      this.renderMessages()
    } catch (error) {
      review.phase = previousPhase === 'complete' ? 'complete' : 'draft'
      review.error = error instanceof Error ? error.message : String(error)
      this.messages.push({
        id: uid(),
        role: 'assistant',
        parts: [{ type: 'text', text: `这次没有改动脚本：${review.error}\n\n上一版完整脚本仍然保留，你可以换一种说法继续修改。` }],
      })
      await this.persistNow()
      this.renderMessages()
    } finally {
      this.builtInArticleVideoRunning = false
      this.setSendingUi(false)
    }
  }

  private async confirmArticleVideoReview(message: WireMessage): Promise<void> {
    const review = message.articleVideoReview
    if (!review || this.builtInArticleVideoRunning) return
    if (this.isExcluded(review.sourcePath)) {
      new Notice(EXCLUDED_CURRENT_NOTE_MESSAGE, 7000)
      return
    }
    for (const stale of this.messages) {
      if (
        stale.localSkillStatus &&
        stale.parts.some((part) => part.type === 'text' && part.text === '🔎 脚本已确认，正在自动检测本机视频环境…')
      ) {
        stale.parts = [{ type: 'text', text: '⚠️ 上一次环境检测没有完成；本次将重新检测。' }]
      }
    }
    this.builtInArticleVideoRunning = true
    review.phase = 'running'
    review.setup = undefined
    review.error = undefined
    await this.persistNow()
    this.renderMessages()
    try {
      const { generateConfirmedArticleVideo } = await import('./article-video-runtime')
      const result = await generateConfirmedArticleVideo(this.plugin, review)
      if (result.status === 'setup-required') {
        review.phase = 'setup-required'
        review.setup = result.setup
      } else {
        review.phase = 'complete'
        review.outputPath = result.outputPath
      }
    } catch (error) {
      review.phase = 'failed'
      review.error = error instanceof Error ? error.message : String(error)
    } finally {
      await this.persistNow()
      this.renderMessages()
      this.builtInArticleVideoRunning = false
      this.setSendingUi(false)
    }
  }

  private async cancelArticleVideoReview(message: WireMessage): Promise<void> {
    if (!message.articleVideoReview) return
    message.articleVideoReview.phase = 'cancelled'
    message.articleVideoReview.setup = undefined
    this.messages.push({
      id: uid(),
      role: 'assistant',
      parts: [{ type: 'text', text: '已取消这次视频任务。没有继续配音或渲染；所选文章没有被修改。' }],
    })
    await this.persistNow()
    this.renderMessages()
  }

  /**
   * 对话内活动流(0.7.53)：Vault 工具循环的轮数与每步动作实时滚动显示在对话区，
   * 替代只闪 2.5 秒的右上角 Notice(2026-08-18 Alina 反馈：过程要像工作记录一样
   * 留在对话里，工作中要有持续的动态效果)。
   * - begin 只登记不渲染：纯问答回合永远不出现状态条，零打扰；
   * - 第一条真实动作(step/强 current)才落进对话，复用 postSkillStatus 原地更新；
   * - end 时定格为 ✅/⚠️ 摘要留在对话里；从未有动作则悄悄丢弃。
   */
  /** 逻辑在 activity-feed-core.ts（纯模块，可真跑单测）；这里只接线渲染与滚动。 */
  private readonly activityFeed = new ActivityFeed({
    render: (text, id, thinking) => {
      const nextId = this.postSkillStatus(text, id, thinking)
      this.listEl.scrollTop = this.listEl.scrollHeight
      return nextId
    },
    now: () => Date.now(),
  })

  private activityBegin(current: string) {
    this.activityFeed.begin(current)
  }

  private activityStep(line: string, current?: string | null) {
    this.activityFeed.step(line, current)
  }

  private activityCurrent(current: string) {
    this.activityFeed.setCurrent(current)
  }

  private activityEnd(outcome: 'ok' | 'error', summary?: string) {
    this.activityFeed.end(outcome, summary)
  }

  private recentLocalSkillPath(): string | undefined {
    for (let index = this.messages.length - 1; index >= this.historyCutIndex(); index--) {
      const path = this.messages[index].localSkillPath
      if (path) return path
    }
    return undefined
  }

  private recentConsultationWorkflowSourcePath(): string | undefined {
    for (let index = this.messages.length - 1; index >= this.historyCutIndex(); index--) {
      const message = this.messages[index]
      const storedPath = message.consultationWorkflowSourcePath
      if (storedPath) {
        const stored = this.app.vault.getAbstractFileByPath(storedPath)
        if (stored instanceof TFile && isConsultationTranscriptPath(stored.path)) return stored.path
      }
      const recovered = inferConsultationWorkflowSourcePath(message.vaultSources ?? [], {
        localSkillsRoot: this.plugin.settings.localSkillsFolder,
        outputRoot: this.plugin.settings.outputFolder,
      })
      if (recovered) {
        const file = this.app.vault.getAbstractFileByPath(recovered)
        if (file instanceof TFile) {
          // 修复旧会话：0.7.69 以前只保存了 vaultSources，没有写专用锁定字段。
          message.consultationWorkflowSourcePath = file.path
          return file.path
        }
      }
    }
    return undefined
  }

  private recentConsultationBriefDraft(): CustomerConsultationBriefDraft | undefined {
    for (let index = this.messages.length - 1; index >= this.historyCutIndex(); index--) {
      const draft = this.messages[index].consultationBriefDraft
      if (draft?.version === 1 && draft.markdown.trim() && draft.pngPath.trim()) return draft
    }
    return undefined
  }

  async attachConsultationBriefDraft(draft: CustomerConsultationBriefDraft): Promise<void> {
    // 优先绑到刚才那条技能状态，避免为了保存隐藏源稿额外制造一条用户可见消息。
    // 没有状态消息（例如旧入口）时绑到最近一条 AI 回复，仍只留在本机历史。
    const replies = this.messages.filter((message) => message.role === 'assistant' && !message.buttonProgress).reverse()
    const target = replies.find((message) => message.localSkillStatus) ?? replies[0]
    if (!target) return
    for (const message of this.messages) delete message.consultationBriefDraft
    target.consultationBriefDraft = draft
    await this.persistNow()
    this.renderMessages()
  }

  /**
   * 咨询交付闭环在第 1 步锁定了原始逐字稿后，后续 2–5 步必须始终
   * 沿用这一份材料。TXT/PDF/DOCX 无法作为 Obsidian 当前 Markdown 标签页，
   * 所以这里按已锁定的 Vault 路径直接在本机读取；不依赖当前标签页，
   * 不重新扫描 Vault，也绝不会回退到另一份文件。
   */
  private async consultationWorkflowSourceContext(
    lockedPath: string | undefined,
  ): Promise<{ filename: string; text: string; path: string } | undefined> {
    if (!lockedPath || !isConsultationTranscriptPath(lockedPath)) return undefined
    const file = this.app.vault.getAbstractFileByPath(lockedPath)
    if (!(file instanceof TFile)) return undefined
    let maxChars = 20_000
    try {
      const capabilities = await this.plugin.getCapabilities()
      if (capabilities.tier === 'pro' || capabilities.tier === 'business') maxChars = 120_000
    } catch {
      // 能力接口短暂不可用时使用 Starter 保守上限；不改换已锁定的源文件。
    }
    if (this.isExcluded(file.path)) throw new Error(EXCLUDED_CURRENT_NOTE_MESSAGE)
    this.rememberReading(file.path)
    const result = await readLocalDocumentText(this.app, file, maxChars, 'skill')
    return { filename: file.name, text: result.text.trim(), path: file.path }
  }

  private recentPendingVaultQuestion(): { message: WireMessage; question: PendingVaultQuestion } | undefined {
    for (let index = this.messages.length - 1; index >= this.historyCutIndex(); index--) {
      const message = this.messages[index]
      const question = message.vaultQuestion
      if (!question || question.answeredAt) continue
      if (Date.now() - question.createdAt > 30 * 60 * 1000) return undefined
      return { message, question }
    }
    return undefined
  }

  /**
   * Find the newest unanswered question even when its normal resume window has
   * expired. Old question cards can remain visible after Obsidian reloads; an
   * exact terminal option on such a card must still close locally instead of
   * being sent to the model and starting another clarification loop.
   */
  private recentUnansweredVaultQuestion(): { message: WireMessage; question: PendingVaultQuestion } | undefined {
    for (let index = this.messages.length - 1; index >= 0; index--) {
      const message = this.messages[index]
      const question = message.vaultQuestion
      if (!question || question.answeredAt) continue
      return { message, question }
    }
    return undefined
  }

  private hasPendingSkillCreatorInterview(): boolean {
    for (let index = this.messages.length - 1; index >= this.historyCutIndex(); index--) {
      const message = this.messages[index]
      if (message.role !== 'assistant' || message.localSkillStatus) continue
      // 只看最近一条可见 AI 回复。新一轮已经生成 Skill 包后，
      // 不能继续捡到更早的“访谈未完成”状态，否则之后的普通对话都会被劫持。
      return message.skillCreatorPending === true
    }
    return false
  }

  private recentPendingSkillCreatorDraft(): { name: string; messageId: string } | undefined {
    for (const message of this.talk().slice(-20).reverse()) {
      if (message.role !== 'assistant' || message.localSkillStatus) continue
      const raw = message.parts.map((part) => part.text).join('')
      const extraction = extractCreateLocalSkillBlocks(raw)
      const name = message.skillCreatorDraftName ?? extraction.blocks[0]?.name ?? extraction.candidateNames[0]
      if (!name) continue
      if (message.createdLocalSkill) return undefined
      return { name, messageId: message.id }
    }
    return undefined
  }

  private recentPendingSkillUpdatePath(): string | undefined {
    for (let index = this.messages.length - 1; index >= this.historyCutIndex(); index--) {
      const message = this.messages[index]
      if (message.role !== 'assistant' || message.localSkillStatus) continue
      return message.skillUpdatePendingPath
    }
    return undefined
  }

  /** 取得上一条可直接写入 Markdown 的 AI 正文；所有本机协议块都先剥离。 */
  private lastAssistantContentForReplace(question: string): string | undefined {
    for (const message of this.talk().slice(0, -1).reverse()) {
      if (message.role !== 'assistant' || message.imageResult || message.aiImageResult) continue
      const raw = message.parts.map((part) => part.text).join('')
      // 自动存过的稿子，正文在标记块里；拿块外面那句“写好了”去覆盖笔记就全错了。
      const saved = message.savedDrafts?.length || message.draftRevision ? draftContents(raw) : []
      if (saved.length > 1) {
        const at = pickDraft(question, saved.map((_, index) => message.savedDrafts?.[index]?.title ?? ''))
        if (at === undefined) throw new Error(`刚才一次写了 ${saved.length} 份稿子，说一下用第几份，例如“用刚才第一份覆盖当前笔记”`)
        saved.splice(0, saved.length, saved[at])
      }
      // 正文拿 --- 开头当分隔线的，换成同样意思的 ***：不然会被当成属性，剥掉一段或者写不进去。
      if (saved.length > 0) return prepareWechatArticle(ownProperties(saved[0]).body.trimStart().replace(/^---(?=\r?\n)/u, '***')).body.trim()
      const vault = extractVaultOrganizePlan(raw)
      const skill = extractPluginSkillSuggestions(vault.cleanText, '')
      const localSkill = extractCreateLocalSkillBlocks(skill.cleanText)
      const note = extractCreateNoteBlocks(localSkill.cleanText, this.readsDraftMarks())
      const folders = extractCreateFolderBlocks(note.cleanText)
      const patch = parseNotePatch(folders.cleanText)
      const clean = (patch?.displayText ?? folders.cleanText).trim()
      if (clean && !clean.startsWith('⚠️')) return prepareWechatArticle(clean).body.trim()
    }
    return undefined
  }

  private async rememberExplicitFact(content: string, signal?: AbortSignal): Promise<string> {
    const data = (await this.plugin.api('/api/plugin/v1/memories/remember', {
      method: 'POST',
      body: { content },
      signal,
    })) as {
      status?: 'inserted' | 'updated' | 'skipped' | 'failed'
      content?: string
      reason?: string
    }
    if (data.status === 'inserted') return `✅ 已存入事实记忆：${data.content ?? content}`
    if (data.status === 'updated') return `✅ 已更新已有事实记忆：${data.content ?? content}`
    if (data.status === 'skipped') {
      return `没有写入事实记忆：${data.reason ?? '这段内容没有被确认是关于你本人的新事实'}。你可以把“关于我本人的事实”说得更明确后再试。`
    }
    throw new Error(data.reason ?? '事实记忆没有保存成功，请稍后再试')
  }

  private async send(options: SendOptions = {}) {
    const typedText = this.inputEl.value.trim()
    if (this.builtInArticleVideoRunning) {
      const format = this.recentArticleVideoReviewMessage()?.articleVideoReview?.format ?? 'vertical'
      new Notice(`“${articleVideoDisplayName(format)}”正在自动生成，完成前不会丢失所选文章或参数。`, 5000)
      return
    }
    const unansweredVaultQuestion = this.recentUnansweredVaultQuestion()
    // Handle a visible terminal choice before entering the sending state. This
    // protects restored/old conversations too: no spinner, API request, credit
    // use, or second clarification is allowed for an exact stop option.
    if (
      typedText &&
      unansweredVaultQuestion &&
      isTerminalVaultQuestionAnswer(typedText, unansweredVaultQuestion.question)
    ) {
      this.messages.push({
        id: uid(),
        role: 'user',
        parts: [{ type: 'text', text: typedText }],
      })
      unansweredVaultQuestion.message.vaultQuestion = {
        ...unansweredVaultQuestion.question,
        answeredAt: Date.now(),
      }
      if (this.pendingVaultTask) {
        this.vaultBatchToolResults.delete(this.pendingVaultTask.id)
        this.pendingVaultTask = null
      }
      this.messages.push({
        id: uid(),
        role: 'assistant',
        parts: [{
          type: 'text',
          text: '已结束这轮操作。不会再调用模型或执行本地动作；已经生成的文件保持不变。',
        }],
        readReceipt: this.noticeReceipt(),
        localSkillPath: unansweredVaultQuestion.message.localSkillPath,
      })
      this.inputEl.value = ''
      await this.persistNow()
      this.renderMessages()
      return
    }
    const articleVideoReviewMessage = this.recentArticleVideoReviewMessage()
    const articleVideoReview = articleVideoReviewMessage?.articleVideoReview
    const continuesCompletedVideo = Boolean(
      typedText &&
      articleVideoReview?.phase === 'complete' &&
      isArticleVideoPostProductionRevisionIntent(typedText),
    )
    const continuesPendingVideo = Boolean(
      typedText &&
      articleVideoReview &&
      ['draft', 'failed', 'setup-required'].includes(articleVideoReview.phase) &&
      (!isBuiltInArticleVideoIntent(typedText) || isArticleVideoPostProductionRevisionIntent(typedText)),
    )
    if (
      typedText &&
      articleVideoReviewMessage &&
      articleVideoReview &&
      (continuesPendingVideo || continuesCompletedVideo)
    ) {
      const turnAction = articleVideoPendingTurnAction(typedText, articleVideoReview.phase)
      this.messages.push({
        id: uid(),
        role: 'user',
        parts: [{ type: 'text', text: typedText }],
        articleVideoTurn: true,
      })
      this.inputEl.value = ''
      await this.persistNow()
      this.renderMessages()
      if (turnAction === 'cancel') {
        await this.cancelArticleVideoReview(articleVideoReviewMessage)
        return
      }
      if (turnAction === 'confirm') {
        await this.confirmArticleVideoReview(articleVideoReviewMessage)
        return
      }
      if (articleVideoReview.phase === 'setup-required') articleVideoReview.phase = 'draft'
      await this.reviseArticleVideoReview(articleVideoReviewMessage, typedText)
      return
    }
    if (typedText && isBuiltInArticleVideoIntent(typedText)) {
      if (this.sending || this.builtInArticleVideoRunning) return
      const format = articleVideoFormatFromText(typedText)
      const displayName = articleVideoDisplayName(format)
      try {
        this.messages.push({
          id: uid(),
          role: 'user',
          parts: [{ type: 'text', text: typedText }],
          articleVideoTurn: true,
        })
        // 这是一个新的官方确定性工作流：显式收尾上一个对话任务，
        // 不允许历史 ask_user / localSkillPath 把它拉回旧的多轮链。
        if (unansweredVaultQuestion) {
          unansweredVaultQuestion.message.vaultQuestion = {
            ...unansweredVaultQuestion.question,
            answeredAt: Date.now(),
          }
        }
        if (this.pendingVaultTask) {
          this.vaultBatchToolResults.delete(this.pendingVaultTask.id)
          this.pendingVaultTask = null
        }
        this.inputEl.value = ''
        await this.persistNow()
        this.renderMessages()
        this.sendBtn.disabled = true
        this.sendBtn.setAttribute('title', `${displayName}正在运行`)
        this.sendBtn.setAttribute('aria-label', `${displayName}正在运行`)
        await this.startArticleVideoWorkflow(typedText, true, format)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        this.plugin.reportSkillStatus(`❌ ${displayName}未能启动：${message}`)
        new Notice(`❌ 文章转短视频未能启动：${message}`, 9000)
      } finally {
        this.setSendingUi(false)
      }
      return
    }
    const attachmentSummary = this.attachmentTurnSummary()
    const text = typedText || buildAttachmentOnlyTurnText(attachmentSummary)
    if ((!text && attachmentTurnCount(attachmentSummary) === 0) || this.sending) return
    const imageAttachments = this.chatImageAttachments.slice()
    const userMessage: WireMessage = {
      id: uid(),
      role: 'user',
      parts: [{ type: 'text', text }],
      imageAttachmentNames:
        imageAttachments.length > 0 ? imageAttachments.map((image) => image.name) : undefined,
    }
    this.messages.push(userMessage)
    this.inputEl.value = ''
    await this.runSendTurn(text, userMessage.id, imageAttachments, options)
  }

  private attachmentTurnSummary(): AttachmentTurnSummary {
    return {
      imageCount: this.chatImageAttachments.length,
      vaultFileCount: this.authorizedContentPaths.length,
      computerSpreadsheetCount: this.uploadedSpreadsheetAttachments.length,
      longDocumentCount: this.longDocumentPath ? 1 : 0,
    }
  }

  /**
   * 精确路径只放进当前 API 请求，不进 messages / 云端历史。
   * 优先用户当前选中的文件夹；其次使用本会话最近 30 分钟真实创建过的文件夹。
   */
  private localPathContext(): { folderPaths: string[] } | undefined {
    const paths = this.authorizedContentFolderPaths.filter(Boolean)
    const cutoff = Date.now() - 30 * 60 * 1000
    for (let index = this.messages.length - 1; index >= this.historyCutIndex() && paths.length < 8; index--) {
      const actionId = this.messages[index].vaultActionId
      if (!actionId) continue
      const record = this.plugin.getVaultActionRecord(actionId)
      if (!record || record.undoneAt || record.createdAt < cutoff) continue
      paths.push(...record.createdFolders)
      for (const path of [
        ...(record.createdNotes ?? []),
        ...(record.updatedNotes ?? []),
        ...(record.createdArtifacts ?? []),
      ]) {
        const parent = path.split('/').slice(0, -1).join('/')
        if (parent) paths.push(parent)
      }
      break
    }
    const folderPaths = [...new Set(paths.map((path) => normalizePath(path)).filter(Boolean))].slice(0, 8)
    return folderPaths.length > 0 ? { folderPaths } : undefined
  }

  /**
   * 多候选卡从已经存在的用户消息继续：按候选保存的精确路径重新核验入口，
   * 不调用 send()、不再追加用户消息，也不把显示名填回输入框做第二次猜测。
   */
  private async resumeLocalSkillChoice(message: WireMessage, path: string): Promise<void> {
    const state = message.localSkillChoice
    if (!state || state.completedPath || this.sending) return
    const candidate = state.candidates.find((item) => item.path === path)
    if (!candidate) return
    state.requestedPath = path
    state.error = undefined
    try {
      const request = this.messages.find((item) => item.id === state.requestMessageId)
      if (!request || request.role !== 'user') throw new Error('找不到这张选择卡对应的原始请求')
      if ((request.imageAttachmentNames?.length ?? 0) > 0) {
        throw new Error('原请求包含未持久化的图片，请重新附上图片并用完整 Skill 名称发送')
      }
      const text = request.parts.map((part) => part.text).join('').trim()
      if (!text) throw new Error('原始请求为空，无法继续')
      if (this.sending) throw new Error('另一条消息正在处理中，请稍后再选择')
      await this.runSendTurn(text, request.id, [], {
        forcedLocalSkillPath: path,
        localSkillChoiceOfferId: message.id,
      })
      state.completedPath = path
      state.requestedPath = undefined
      state.error = undefined
      await this.persistNow()
      this.renderMessages()
    } catch (error) {
      state.requestedPath = undefined
      state.error = error instanceof Error ? error.message : String(error)
      await this.persistNow()
      this.renderMessages()
      new Notice(`无法继续所选 Skill：${state.error}`, 8000)
      throw error
    }
  }

  private async runSendTurn(
    text: string,
    userMessageId: string,
    imageAttachments: LocalImageReference[],
    options: SendTurnOptions = {},
  ): Promise<void> {
    if (this.sending) return
    const turnAbort = new AbortController()
    this.activeTurnAbort = turnAbort
    this.sending = true
    this.restoreEpoch += 1
    const settled = this.trackTurn()
    this.setSendingUi(true)
    this.renderMessages(true)

    let skillCreatorTurn = false
    let skillUpdaterTurn = false
    let skillUpdateTargetPath: string | undefined
    let consultationWorkflowTaskTurn = false
    let activeLocalSkillPath: string | undefined
    // 发送这一刻手边有哪些文件，在任何等待之前就定下来；之后切换标签页不会换成别的。
    const atSend = {
      currentPath: this.plugin.rememberCurrentMarkdownFile()?.path,
      currentFile: this.plugin.rememberCurrentMarkdownFile(),
      attachmentPaths: [...this.authorizedContentPaths],
      previousPath: this.previousNotePath(),
      lastSourced: this.lastSourcedTurn(),
      starterPath: this.starterNotePath,
      starterFile: this.starterNoteFile,
    }
    this.readVersions.clear()
    this.readStats.clear()
    this.starterNotePath = ''
    this.starterNoteFile = undefined
    const ledger = new ReadLedger()
    this.activeTurnLedger = ledger
    this.activeTurnPaths = new Set(
      [atSend.currentPath, atSend.previousPath, atSend.starterPath, this.longDocumentPath, ...atSend.attachmentPaths]
        .filter((path): path is string => Boolean(path))
        .map(normalizeScenePath),
    )
    this.activeTurnImages = imageAttachments
    this.refreshAuthorizedContentUi()
    try {
      const unansweredVaultQuestion = this.recentUnansweredVaultQuestion()
      if (
        unansweredVaultQuestion &&
        isTerminalVaultQuestionAnswer(text, unansweredVaultQuestion.question)
      ) {
        unansweredVaultQuestion.message.vaultQuestion = {
          ...unansweredVaultQuestion.question,
          answeredAt: Date.now(),
        }
        if (this.pendingVaultTask) {
          this.vaultBatchToolResults.delete(this.pendingVaultTask.id)
          this.pendingVaultTask = null
        }
        this.messages.push({
          id: uid(),
          role: 'assistant',
          parts: [{
            type: 'text',
            text: '已结束这轮操作。不会再调用模型或执行本地动作；已经生成的文件保持不变。',
          }],
          readReceipt: this.noticeReceipt(),
          localSkillPath: unansweredVaultQuestion.message.localSkillPath,
        })
        await this.persistNow()
        return
      }
      const pendingVaultQuestion = this.recentPendingVaultQuestion()
      const pendingSkillCreatorInterview = this.hasPendingSkillCreatorInterview()
      const exitPendingSkillCreator = pendingSkillCreatorInterview &&
        isExplicitSkillCreatorExitIntent(text)
      const pendingSkillCreatorDraft = this.recentPendingSkillCreatorDraft()
      const skillManagementIntent = options.skillCreator === true
        ? 'create'
        : options.skillUpdatePath
          ? 'update'
          : classifyLocalSkillManagementIntent(text)
      // “用 Article to Video 处理当前文章，并限制本次只读当前文章”同时包含
      // “用……处理”的运行语义和“限制读取范围”的权限词。旧顺序先跑宽松的
      // 更新候选器，后者会抢走已经明确点名的 Skill，错误生成“更新 Skill”卡。
      // 先用真正的调用解析器锁定显式运行；只有用户明确说修改/更新 Skill 时，
      // 才允许进入更新器。显式运行也应退出上一轮未完成的 Skill 更新上下文。
      const requestedLocalSkillInvocation =
        options.skillCreator !== true &&
        !options.skillUpdatePath &&
        !options.forcedLocalSkillPath
          ? await this.localSkills.resolve(text, { allowAutomatic: false })
          : undefined
      const explicitLocalSkillInvocation = Boolean(options.forcedLocalSkillPath) || Boolean(
        requestedLocalSkillInvocation && requestedLocalSkillInvocation.kind !== 'none',
      )
      // 在更新访谈里，普通补充继续锁定原 Skill；但用户明确回复“创建新的 Skill”
      // 时必须退出旧更新上下文，不能让 pending 路径反过来劫持新建请求。
      const pendingSkillUpdatePath = skillManagementIntent === 'create' || explicitLocalSkillInvocation
        ? undefined
        : this.recentPendingSkillUpdatePath()
      // 先判断整句是不是在创建一套新工作流。创建说明里经常会描述“更新客户档案”
      // “修改方法论”等业务步骤；这些词不能抢在“做成一个新的 Skill”前面，把
      // 新建请求误送进已有 Skill 更新器。未命中本机明确路由的自然说法继续交给
      // 主对话模型按整句语义判断，模型仍只能返回待确认卡，不能直接写入 Vault。
      const explicitSkillCreation = skillManagementIntent === 'create' ||
        skillManagementIntent === 'ambiguous'
      // “更新 Skill 吧”在刚生成但尚未安装的草稿之后，意思是继续修订草稿，
      // 不是去已安装目录里寻找一个不存在的同名 Skill。
      const continuePendingSkillDraft = shouldContinuePendingSkillDraft(
        text,
        skillManagementIntent,
        pendingSkillCreatorDraft?.name,
      )
      const naturalSkillUpdate = options.skillCreator !== true &&
        !options.skillUpdatePath && !pendingSkillUpdatePath &&
        !explicitLocalSkillInvocation &&
        !continuePendingSkillDraft &&
        skillManagementIntent !== 'create' &&
        isPotentialLocalSkillUpdateIntent(text)
        ? await this.localSkills.resolveUpdate(text)
        : undefined
      const askSkillManagementQuestion = async (question: string, lockedPath?: string) => {
        this.messages.push({
          id: uid(),
          role: 'assistant',
          parts: [{ type: 'text', text: question }],
          skillUpdatePendingPath: lockedPath,
        })
        await this.persistNow()
      }
      if (skillManagementIntent === 'ambiguous') {
        const matched = naturalSkillUpdate?.kind === 'matched'
          ? naturalSkillUpdate.skill
          : undefined
        const target = matched ? `“${matched.name}”` : '你提到的 Skill'
        await askSkillManagementQuestion(
          `我需要先核对一下：你是想修改已有的 ${target}，还是创建一个新的 Skill？\n\n` +
          '请直接回复“修改已有 Skill”或“创建新的 Skill”。我确认后再生成完整预览，确认前不会写入。',
          matched?.path,
        )
        return
      }
      if (naturalSkillUpdate?.kind === 'ambiguous') {
        await askSkillManagementQuestion(
          `我找到了多个可能的 Skill：${naturalSkillUpdate.skills.map(localSkillMenuTitle).join('、')}。\n\n` +
          '请回复要修改的完整 Skill 名称；如果你其实想新建，也可以直接说“创建新的 Skill”。',
        )
        return
      }
      if (naturalSkillUpdate?.kind === 'missing') {
        const recentPath = /(?:这个|刚才|当前|它)\s*(?:skill|技能|工作流)/iu.test(text)
          ? this.recentLocalSkillPath()
          : undefined
        if (recentPath) skillUpdateTargetPath = recentPath
        else {
          const skills = await this.localSkills.list()
          await askSkillManagementQuestion(
            '我没有在“我的 Skills”中找到你点名的现有 Skill。\n\n' +
            '你是想创建一个新的 Skill，还是修改下面某个已有 Skill？请回复“创建新的 Skill”，' +
            `或补充完整名称。${formatMissingLocalSkillError(skills, this.localSkills.root())}`,
          )
          return
        }
      } else {
        skillUpdateTargetPath = options.skillUpdatePath ?? pendingSkillUpdatePath ??
          (naturalSkillUpdate?.kind === 'matched' ? naturalSkillUpdate.skill.path : undefined)
      }
      const skillUpdateTarget = skillUpdateTargetPath
        ? await this.localSkills.resolvePath(skillUpdateTargetPath)
        : undefined
      if (skillUpdateTargetPath && !skillUpdateTarget) {
        throw new Error(`要更新的 Skill 已被移动或删除：${skillUpdateTargetPath}`)
      }
      const skillUpdateRoot = skillUpdateTarget
        ? skillUpdateTarget.path.replace(/\/SKILL\.md$/u, '')
        : undefined
      if (skillUpdateTarget && skillUpdateRoot === skillUpdateTarget.path) {
        throw new Error('旧版单文件 Skill 暂不支持自动覆盖更新；请先导出并改为文件夹形式。')
      }
      const excludedInSkill = skillUpdateTarget && skillUpdateRoot
        ? this.isExcluded(skillUpdateTarget.path) ? skillUpdateTarget.path : this.vaultAccess.deniedUnder?.(skillUpdateRoot)
        : undefined
      if (excludedInSkill) {
        throw new Error(
          `这个 Skill 里的《${sceneFileTitle(excludedInSkill)}》你点过 ×，AI 看不到它，所以没有开始修改。` +
          '要一起改，请把它关掉再重新打开，然后重新发送。',
        )
      }
      // 上面拦下时不算进入修改流程，后面说别的事照常聊。
      skillUpdaterTurn = Boolean(skillUpdateTarget)
      const skillUpdateSource = skillUpdateTarget && skillUpdateRoot
        ? await buildSkillUpdateSource(this.skillUpdateHost, skillUpdateRoot, skillUpdateTarget.name)
        : undefined
      const forcedLocalSkill = options.forcedLocalSkillPath
        ? await this.localSkills.resolvePath(options.forcedLocalSkillPath)
        : undefined
      if (options.forcedLocalSkillPath && !forcedLocalSkill) {
        throw new Error(`所选 Skill 已被移动或删除：${options.forcedLocalSkillPath}`)
      }
      const explicitLocalSkillRun = forcedLocalSkill
        ? true
        : explicitLocalSkillInvocation || isExplicitLocalSkillRunIntent(text)
      // 先在本机确认“调用 + 已安装 Skill 名称”是否真实存在。多候选卡恢复时
      // 已按精确路径重新 resolvePath，本轮不再按显示名做第二次匹配。
      const explicitLocalSkillMatch = forcedLocalSkill
        ? { kind: 'matched' as const, skill: forcedLocalSkill }
        : requestedLocalSkillInvocation ?? (explicitLocalSkillRun
          ? await this.localSkills.resolve(text, { allowAutomatic: false })
          : undefined)
      const explicitInstalledLocalSkill = explicitLocalSkillMatch?.kind === 'matched'
      // 原生 ask_user 的回答必须先续接同一个文件任务。回答正文可能恰好描述
      // “课后让学员创建 Skill”等业务内容，不能因此被重新分流到 Skill Creator。
      skillCreatorTurn =
        !pendingVaultQuestion &&
        !skillUpdaterTurn &&
        (
          options.skillCreator === true ||
          (
            !explicitLocalSkillRun &&
            !explicitInstalledLocalSkill &&
            (
              (!exitPendingSkillCreator && pendingSkillCreatorInterview) ||
              explicitSkillCreation ||
              continuePendingSkillDraft
            )
          )
        )
      consultationWorkflowTaskTurn = Boolean(options.consultationWorkflowTaskOriginId)
      if (this.mode === 'interview') {
        const answer = await this.sendInterview(turnAbort.signal)
        this.messages.push({ id: uid(), role: 'assistant', parts: [{ type: 'text', text: answer }] })
        await this.persistNow()
        return
      }
      const requestedImageIndex = requestedAiImageIndex(text)
      if (isDirectAiImageEditRequest(text) && requestedImageIndex) {
        const target = this.directAiImageEditTarget(text)
        if (!target) {
          throw new Error('没有找到你点名的那张图片；请确认是当前对话最近一组中的第几张')
        }
        this.activeImageMessageId = target.message.id
      }
      if (isDirectAiImageEditRequest(text)) {
        const target = this.directAiImageEditTarget(text)
        if (target) {
          this.activeImageMessageId = target.message.id
        }
      }
      if (isCurrentNoteKnowledgeSaveIntent(text)) {
        // 发送瞬间锁定当前真正打开的 Markdown 标签页；等待 AI 推荐章节期间即使
        // 用户切到别的笔记，也不会把来源换掉。
        const lockedFile = this.plugin.rememberCurrentMarkdownFile()
        if (!lockedFile) {
          throw new Error('没有找到当前打开的笔记。请先打开要沉淀的笔记再发送。')
        }
        if (this.isExcluded(lockedFile.path)) throw new Error(EXCLUDED_CURRENT_NOTE_MESSAGE)
        const result = await feedKnowledgeWithResult(this.plugin, lockedFile)
        const reply = result.status === 'saved'
          ? `✅ 已把「${lockedFile.path}」存入 AI霖子知识库的「${result.sectionTitle ?? '对应章节'}」。`
          : result.status === 'cancelled'
            ? `已取消，没有把「${lockedFile.path}」存入 AI霖子知识库。`
            : `⚠️ 没有存入 AI霖子知识库：${result.message ?? '操作未完成'}`
        this.messages.push({ id: uid(), role: 'assistant', parts: [{ type: 'text', text: reply }] })
        await this.persistNow()
        return
      }
      const memoryContent = explicitMemoryContent(text)
      if (memoryContent) {
        const reply = await this.rememberExplicitFact(memoryContent, turnAbort.signal)
        this.messages.push({ id: uid(), role: 'assistant', parts: [{ type: 'text', text: reply }] })
        await this.persistNow()
        return
      }
      if (this.longDocumentPath) {
        await this.startLongDocumentTask(text, atSend.currentPath ?? '', turnAbort.signal)
        return
      }
      if (isLocalSkillListIntent(text)) {
        const skills = await this.localSkills.list()
        this.messages.push({
          id: uid(),
          role: 'assistant',
          parts: [{ type: 'text', text: formatLocalSkillList(skills, this.localSkills.root()) }],
        })
        await this.persistNow()
        return
      }
      const recentConsultationBrief = this.recentConsultationBriefDraft()
      if (
        recentConsultationBrief &&
        isConsultationBriefRevisionIntent(text)
      ) {
        const { reviseCustomerConsultationBrief } = await import('./customer-consultation-brief')
        await reviseCustomerConsultationBrief(
          this.plugin,
          recentConsultationBrief,
          text,
          turnAbort.signal,
        )
        await this.persistNow()
        return
      }
      // Skill Studio 的专用创建提示里固定包含“AI霖子 Skill Creator”。如果仍交给
      // 本地 Skill 名称解析器，它会把 Skill Creator 误认成用户点名调用的 Skill，
      // 并在真正请求创建接口前以“没有找到你点名的 Skill”中断。
      let localSkillMatch = skillCreatorTurn || skillUpdaterTurn || consultationWorkflowTaskTurn
        ? { kind: 'none' as const }
        : explicitInstalledLocalSkill
          ? explicitLocalSkillMatch
          : await this.localSkills.resolve(text, { allowAutomatic: true })
      if (pendingVaultQuestion) {
        const pendingLocalSkillPath = pendingVaultQuestion.message.localSkillPath
        const pendingLocalSkill = pendingLocalSkillPath
          ? await this.localSkills.resolvePath(pendingLocalSkillPath)
          : undefined
        if (pendingLocalSkillPath && !pendingLocalSkill) {
          throw new Error(`等待确认的 Skill 已被移动或删除：${pendingLocalSkillPath}`)
        }
        // ask_user 的回答属于上一轮原生 Responses 工具调用。普通 Vault 任务不应
        // 重新猜路由；本地 Skill 任务则必须同时恢复精确入口与本机执行上下文，
        // 否则服务端虽然拿到 previousResponseId，客户端会丢掉 Skill 工具并误入
        // 普通 Vault 整理流程。路径只来自上一条本机消息，不上传云端历史。
        localSkillMatch = pendingLocalSkill
          ? { kind: 'matched', skill: pendingLocalSkill }
          : { kind: 'none' }
      }
      if (
        localSkillMatch.kind === 'none' &&
        /(?:继续|接着|下一步|上一份|下一份|最新一份|刚才|按照?(?:这个|刚才)|处理(?:这|它|最新)|更新已处理|写入客户档案)/u.test(text)
      ) {
        const previousPath = this.recentLocalSkillPath()
        const continuedSkill = previousPath
          ? await this.localSkills.resolvePath(previousPath)
          : undefined
        if (continuedSkill) localSkillMatch = { kind: 'matched', skill: continuedSkill }
      }
      if (localSkillMatch.kind === 'missing') {
        const skills = await this.localSkills.list()
        throw new Error(formatMissingLocalSkillError(skills, this.localSkills.root()))
      }
      if (localSkillMatch.kind === 'ambiguous') {
        if (imageAttachments.length > 0) {
          throw new Error('这条请求同时带了图片且匹配到多个 Skill。请保留图片，补充完整 Skill 名称后重新发送。')
        }
        const candidates = [...new Map(
          localSkillMatch.skills.map((skill) => [skill.path, {
            path: skill.path,
            name: skill.name,
            displayName: skill.displayName,
            folderName: skill.folderName,
          }]),
        ).values()]
        this.messages.push({
          id: uid(),
          role: 'assistant',
          parts: [{
            type: 'text',
            text: '这句话同时匹配到多个 Skill。请选择一个，我会从刚才那条请求继续。',
          }],
          localSkillChoice: { requestMessageId: userMessageId, candidates },
        })
        await this.persistNow()
        return
      }
      const localSkill =
        localSkillMatch.kind === 'matched' ? localSkillMatch.skill : undefined
      activeLocalSkillPath = localSkill?.path
      if (localSkill && this.isExcluded(localSkill.path)) throw new Error(EXCLUDED_CURRENT_NOTE_MESSAGE)
      const automaticLocalSkill =
        localSkillMatch.kind === 'matched' && localSkillMatch.automatic === true
      // Skill 的输出方式是默认值；用户本轮明确说“只读取/先不要写入”时，
      // 仍调用同一 Skill 搜索和读取，但本轮降为聊天回答，不进入任何写入通道。
      let localSkillTurnPolicy = localSkill
        ? resolveLocalSkillTurnPolicy(localSkill.output, text)
        : undefined
      const localSkillHasPrimaryInput = Boolean(
        localSkill && (
          localSkill.name === CONSULTATION_WORKFLOW_SKILL_NAME ||
          localSkill.runtimePolicy?.vaultRead.scope === 'current-note' ||
          localSkill.runtimePolicy?.vaultRead.scope === 'user-specified-files' ||
          (!localSkill.runtimePolicy && localSkillForbidsVaultExpansion(localSkill.fullContent))
        ),
      )
      const illustrationEdit = isArticleIllustrationEditIntent(text)
      const singleIllustrationIntent = isSingleArticleIllustrationIntent(text)
      const recentCurrentNotePath = this.recentCurrentNotePath()
      const allUserContentSourceDenied = isAllUserContentSourceExplicitlyDenied(text)
      const currentNoteSourceDenied =
        allUserContentSourceDenied || isCurrentNoteSourceExplicitlyDenied(text)
      // “处理当前笔记”按钮锁定的那一篇；用户在同一句里又说不用它时，以说的为准。
      let starterPath = currentNoteSourceDenied ? '' : atSend.starterPath
      const currentNoteReference = starterPath
        ? 'active'
        : currentNoteSourceDenied
          ? 'none'
          : resolveCurrentNoteReference(text, Boolean(recentCurrentNotePath))
      // 由 AI 自己决定读哪篇：普通文字对话只带文件标题，不预先带任何正文。
      // 直接改当前笔记、换配图、整篇覆盖、删除这几条已有专用确认流程的路不变。
      const aiReadsFiles = await this.plugin.aiReadsFiles(turnAbort.signal)
      await this.markTouchedDrafts()
      // 等待时它改了名就跟着走；原位置换成了别的文件，就当它已经移走，不拿别的顶上。
      if (starterPath && this.plugin.workTargetCached() && this.app.vault.getAbstractFileByPath(starterPath) !== atSend.starterFile) {
        const file = atSend.starterFile
        if (!file || this.app.vault.getAbstractFileByPath(file.path) !== file) {
          throw new Error(`《${sceneFileTitle(starterPath)}》已经移动、改名或是空白笔记，没有发送。请重新打开它再试。`)
        }
        starterPath = file.path
      }
      const noteShortcutTurn =
        Boolean(starterPath) ||
        singleIllustrationIntent ||
        illustrationEdit ||
        isFullCurrentNoteReplaceIntent(text) ||
        isExplicitCurrentNoteTrashRequest(text) ||
        (
          currentNoteReference !== 'none' &&
          namesCurrentNote(text) &&
          isNoteEditIntent(withoutNegatedEdits(text)) &&
          !isStructuredNoteWriteIntent(text)
        )
      // 要处理的文字就贴在这句话里（或接着改上一轮贴的那段）：技能只拿这段话，不带打开的、也不带锁定的笔记。
      const splitsTarget = aiReadsFiles && Boolean(localSkill) && this.plugin.workTargetCached() &&
        localSkill?.name !== CONSULTATION_WORKFLOW_SKILL_NAME && !starterPath && !currentNoteSourceDenied &&
        !skillCreatorTurn && !skillUpdaterTurn && !consultationWorkflowTaskTurn && !singleIllustrationIntent && !illustrationEdit
      const updatesNote = localSkillTurnPolicy?.output === 'update-current-note'
      // 发送那一刻打开的那份文件：等待时改了名就跟着走，原位置换成别的文件不算。
      const openedFile = atSend.currentFile
      const openedPath = openedFile && this.app.vault.getAbstractFileByPath(openedFile.path) === openedFile ? openedFile.path : undefined
      const targetPath = starterPath || (currentNoteReference === 'locked'
        ? recentCurrentNotePath
        : currentNoteReference === 'active' || updatesNote ? openedPath : undefined)
      const pasted = splitsTarget ? carriedText(text) : undefined
      const usesOwnText = splitsTarget && (pasted
        ? !(updatesNote && await this.isPartOfNote(pasted, targetPath))
        : (currentNoteReference !== 'none' || updatesNote) && !namesCurrentNote(text) &&
          !localSkillQuestionNamesConcreteInputFile(text) && this.lastTurnWasOwnText())
      if (usesOwnText && updatesNote && localSkillTurnPolicy) {
        localSkillTurnPolicy = { ...localSkillTurnPolicy, output: 'chat', forceOrganize: false }
      }
      const sceneTurn =
        aiReadsFiles &&
        !localSkill &&
        !skillCreatorTurn &&
        !skillUpdaterTurn &&
        !consultationWorkflowTaskTurn &&
        !noteShortcutTurn &&
        imageAttachments.length === 0
      // “处理当前笔记”按钮只直接带上锁定的那一篇；库里的其他附件照样只给标题。
      const starterScene =
        aiReadsFiles && Boolean(starterPath) && !localSkill && !skillCreatorTurn && !skillUpdaterTurn &&
        !consultationWorkflowTaskTurn && !singleIllustrationIntent && !illustrationEdit &&
        !(isNoteEditIntent(withoutNegatedEdits(text)) && !isStructuredNoteWriteIntent(text)) &&
        imageAttachments.length === 0
      const starterWithAttachments = starterScene &&
        atSend.attachmentPaths.some((path) => path !== starterPath && !this.isExcluded(path))
      const currentNoteRequested =
        !sceneTurn &&
        !skillCreatorTurn &&
        !skillUpdaterTurn &&
        !consultationWorkflowTaskTurn &&
        !currentNoteSourceDenied &&
        !usesOwnText &&
        (
          currentNoteReference !== 'none' ||
          singleIllustrationIntent ||
          localSkillTurnPolicy?.output === 'update-current-note'
        )
      let consultationWorkflowSourcePath = consultationWorkflowTaskTurn
        ? options.consultationWorkflowSourcePath ?? this.recentConsultationWorkflowSourcePath()
        : undefined
      let noteContext = consultationWorkflowTaskTurn
        ? await this.consultationWorkflowSourceContext(consultationWorkflowSourcePath)
        : currentNoteRequested
          ? await this.currentNoteContext(
              starterPath || (currentNoteReference === 'locked' ? recentCurrentNotePath : undefined) ||
                // 发送那一刻打开的是哪篇就是哪篇；等待的时候切了标签页也不换。
                (this.plugin.workTargetCached() ? openedPath ?? '-' : undefined),
            )
          : undefined
      if (consultationWorkflowTaskTurn && !noteContext) {
        throw new Error(
          '没有读取到这个咨询闭环第 1 步锁定的原始材料。' +
            '如果文件已移动或删除，请回到第 1 步重新选择这份逐字稿。',
        )
      }
      // 接着要发的正好是他说了不要读的那篇：停下问清楚，不替他猜。
      if (currentNoteRequested && targetPath && aiReadsFiles && this.plugin.workTargetCached() &&
        refusesFile(text, targetPath, this.app.vault.getFiles().map((file) => file.path))) {
        throw new Error(`你说了不要读《${sceneFileTitle(targetPath)}》，它正是现在要处理的那篇，所以没有发送。要处理它，去掉这半句再发一次；要处理别的，先点开那一篇。`)
      }
      if (starterPath && currentNoteRequested && !noteContext) {
        throw new Error(`《${sceneFileTitle(starterPath)}》已经移动、改名或是空白笔记，没有发送。请重新打开它再试。`)
      }
      if (currentNoteRequested && !noteContext) {
        throw new Error(localSkill && mayCarryOwnPassage(text)
          ? '没有打开的笔记。要改的文字就在这句话里的话，把「这段」换成「下面的文字」再发一次；要改的是笔记，先点开它再发。'
          : '没有读取到目标笔记。请先点开要处理的笔记，再重新发送这条要求。')
      }
      if (localSkillTurnPolicy?.output === 'update-current-note' && !noteContext) {
        throw new Error(
          `Skill《${localSkill?.name ?? '当前 Skill'}》需要修改当前笔记。请先打开目标笔记后重试。`,
        )
      }
      let scopedSkillInputPath: string | undefined
      if (
        localSkill &&
        localSkillHasPrimaryInput &&
        !noteContext &&
        !usesOwnText &&
        !allUserContentSourceDenied &&
        (
          !currentNoteSourceDenied ||
          localSkillQuestionNamesConcreteInputFile(text)
        )
      ) {
        noteContext = await this.scopedLocalSkillInputContext(text, localSkill.name)
        scopedSkillInputPath = noteContext?.path
        if (noteContext) {
          new Notice(`已按你写出的路径锁定这一份文件：${noteContext.filename}`, 4500)
        }
      }
      if (noteContext && !scopedSkillInputPath && !consultationWorkflowTaskTurn) {
        new Notice(`已把当前笔记作为本轮主要材料：${noteContext.filename}`, 3500)
      }
      if (consultationWorkflowTaskTurn && noteContext) {
        consultationWorkflowSourcePath = noteContext.path
        new Notice(`已继续使用闭环第 1 步锁定的材料：${noteContext.filename}`, 3500)
      } else if (localSkill?.name === CONSULTATION_WORKFLOW_SKILL_NAME) {
        consultationWorkflowSourcePath = noteContext?.path
      }
      // Skill Studio 的生成提示会把“不覆盖同名文件”写进安全边界；这不是要求
      // 覆盖当前笔记。专用 Skill Creator 回合必须跳过正文替换快捷通道。
      if (!skillCreatorTurn && !skillUpdaterTurn && isFullCurrentNoteReplaceIntent(text)) {
        if (!noteContext) throw new Error('没有读取到要覆盖的当前笔记')
        const replacement = this.lastAssistantContentForReplace(text)
        if (!replacement) {
          throw new Error('没有找到可用于覆盖的上一条 AI 正文，请先让 AI 生成完整成稿')
        }
        const plan: VaultOrganizePlan = {
          title: `更新当前笔记「${noteContext.filename}」`,
          summary: '用上一条 AI 正文替换发送瞬间锁定的当前笔记正文；原有 frontmatter 会保留。',
          operations: [{
            type: 'replace_note',
            path: noteContext.path,
            content: replacement,
            reason: '用户明确要求用上一条 AI 回复整篇覆盖当前笔记',
          }],
          notes: ['确认前若目标笔记发生变化，插件会停止写入；可通过 Obsidian 文件恢复回滚。'],
        }
        const answer = [
          '已锁定发送时打开的当前笔记，并准备好完整正文预览。确认前不会写入。',
          '<<<VAULT_ORGANIZE_PLAN>>>',
          JSON.stringify(plan),
          '<<<VAULT_ORGANIZE_PLAN_END>>>',
        ].join('\n')
        this.messages.push({
          id: uid(),
          role: 'assistant',
          parts: [{ type: 'text', text: answer }],
          vaultSources: [{
            sourceId: `current-note:${noteContext.path}`,
            filename: noteContext.filename,
            path: noteContext.path,
            kind: 'current-note',
          }],
          openNotePath: aiReadsFiles ? atSend.currentPath ?? '' : undefined,
          vaultWriteSnapshots: this.plugin.captureVaultWriteSnapshots(plan),
        })
        await this.persistNow()
        return
      }
      // 受限 Skill 的权限合同是“恰好一份输入”。即使附件栏里还保留着上一轮资料，
      // 本轮也不能顺带发送；附件不清空，下一次普通对话仍可继续使用。
      const referenced = noteContext && aiReadsFiles && this.plugin.workTargetCached() && currentNoteReference !== 'none' &&
        !localSkillHasPrimaryInput && !skillUpdaterTurn && !consultationWorkflowTaskTurn && !starterWithAttachments
        ? this.referencedNotes(text, noteContext.path)
        : []
      const authorizedContent = localSkillHasPrimaryInput || skillUpdaterTurn
        ? undefined
        : await this.authorizedContentContext(noteContext?.path, sceneTurn || starterWithAttachments, referenced)
      if (referenced.some((path) => authorizedContent?.items.some((item) => item.path === path))) {
        new Notice(`已一起带上你点名参考的${referenced.map((path) => `《${sceneFileTitle(path)}》`).join('')}`, 4500)
      }
      const scene = sceneTurn
        ? await this.buildSceneTurn(atSend)
        : starterScene
          ? await this.buildSceneTurn({
              currentPath: starterPath,
              attachmentPaths: atSend.attachmentPaths.filter((path) => path !== starterPath),
            })
          : undefined
      // 材料定下来了：只有这一轮真的带着的文件，点 × 才需要停下整轮。
      const skillFolders = [skillUpdateTarget?.path, localSkill?.path]
      this.activeTurnPaths = new Set([
        noteContext?.path,
        this.longDocumentPath,
        ...(authorizedContent?.items ?? []).map((item) => item.path),
        ...(scene?.files ?? []).map((file) => file.path),
        ...(skillFolders.some(Boolean)
          ? this.app.vault.getFiles().map((file) => file.path)
              .filter((path) => skillFolders.some((skill) => isInsideSkill(normalizeScenePath(path), skill)))
          : []),
      ].filter((path): path is string => Boolean(path)).map(normalizeScenePath))
      // “修改第一张图片/封面”属于配图修改，不得误送进正文局部补丁协议。
      // 图片修改会在 AI 回复下方显示专用入口，先预览候选图再由用户确认替换。
      const singleIllustration = Boolean(noteContext && singleIllustrationIntent)
      const directNoteEdit = Boolean(
        noteContext &&
          !starterWithAttachments &&
          !illustrationEdit &&
          !singleIllustration &&
          !automaticLocalSkill &&
          !isStructuredNoteWriteIntent(text) &&
          isNoteEditIntent(aiReadsFiles ? withoutNegatedEdits(text) : text),
      )
      const noteEdit =
        directNoteEdit ||
        Boolean(
          noteContext &&
            !illustrationEdit &&
            !singleIllustration &&
          localSkillTurnPolicy?.output === 'update-current-note',
        )
      // “处理这篇笔记”已经锁定了正文来源。若本轮只需要在聊天中回答，
      // 直接把锁定正文交给模型；不能再让全库文件引擎按标题/关键词搜索，
      // 否则同名候选会反过来覆盖用户刚刚指明的来源。只有用户明确要求
      // 结合知识库、目录或其他资料时才扩大到 Vault 工具循环。
      const currentNoteOnlyTurn = Boolean(
        noteContext &&
          !starterWithAttachments &&
          currentNoteReference !== 'none' &&
          !consultationWorkflowTaskTurn &&
          !shouldSearchVaultBeyondCurrentNote(text) &&
          (
            !localSkill ||
            (
              localSkillTurnPolicy?.forceOrganize !== true &&
              (localSkillTurnPolicy?.output ?? localSkill.output ?? 'chat') === 'chat'
            )
          ),
      )
      this.turnSkipsMemories = this.isFirstTurnAfterCut()
      const contextMode = pluginContextModeForTurn({
        currentNoteOnly: currentNoteOnlyTurn,
        skillManagement: skillCreatorTurn || skillUpdaterTurn,
        localSkillText: localSkill
          ? `${localSkill.description}\n${localSkill.fullContent}`
          : undefined,
        manifestMode: localSkill?.runtimePolicy?.contextMode,
      })
      // v0.7.30：不再由客户端关键词决定“这句话像不像 Vault 请求”。所有适合
      // 纯文字主对话都向当前模型提供本机工具能力；在模型真正发起 tool call 前，
      // 插件不会扫描、读取或上传任何 Vault 内容。图片理解、当前笔记旧补丁协议、
      // 长文专用任务继续走各自已验证的独立通道。
      const modelDecidesVaultUse =
        !noteEdit &&
        !currentNoteOnlyTurn &&
        !this.longDocumentPath &&
        !singleIllustration &&
        !illustrationEdit &&
        imageAttachments.length === 0 &&
        !skillCreatorTurn &&
        !skillUpdaterTurn
      const useVaultAgent = modelDecidesVaultUse
      // 没有手动搜索开关，也没有关键词预扫描。普通闲聊会在首轮直接回答；只有
      // 当前模型判断本轮确实依赖本地资料时，才进入后续本机工具循环。
      const vaultSearch: {
        context: undefined
        sources: VaultMessageSource[]
      } = { context: undefined, sources: [] }
      const localSkillRequest = localSkill
        ? {
            name: localSkill.name,
            description: localSkill.description,
            output: localSkillTurnPolicy?.output ?? localSkill.output,
            content: localSkill.content,
            entryChars: localSkill.entryChars,
            entryTruncated: localSkill.entryTruncated,
          }
        : undefined
      const localSkillContext = localSkill ? this.localSkills.context(localSkill) : undefined
      const localSkillReadPolicy = localSkillContext?.runtimePolicy?.vaultRead
      if (localSkillContext && localSkillReadPolicy?.scope === 'user-specified-folder') {
        if (localSkillReadPolicy.fixedFolder) {
          const fixedFolder = resolveVaultBoundPath(localSkillReadPolicy.fixedFolder, {
            outputRoot: this.plugin.settings.outputFolder,
            rawRoot: this.plugin.settings.cockpitSourcesFolder,
            wikiRoot: this.plugin.settings.cockpitKnowledgeFolder,
          })
          const locked = this.app.vault.getAbstractFileByPath(fixedFolder)
          if (!(locked instanceof TFolder)) {
            throw new Error(`Skill《${localSkill?.name ?? '当前 Skill'}》锁定的文件夹已移动或删除：${fixedFolder}`)
          }
          localSkillContext.allowedReadFolders = [locked.path]
        } else {
          const folder = this.plugin.vaultAgent.resolveUserSpecifiedFolder(text)
          if (folder.kind === 'missing') {
            throw new Error(`Skill《${localSkill?.name ?? '当前 Skill'}》需要你在这句话里指定一个 Vault 文件夹。`)
          }
          if (folder.kind === 'ambiguous') {
            throw new Error(`文件夹名称不唯一，请补充完整路径：${folder.paths.join('、')}`)
          }
          localSkillContext.allowedReadFolders = [folder.path]
        }
      } else if (
        localSkillContext &&
        localSkillReadPolicy?.scope === 'whole-vault' &&
        localSkillReadPolicy.preferUserScope
      ) {
        if (localSkillReadPolicy.fixedFolder) {
          const preferredFolder = resolveVaultBoundPath(localSkillReadPolicy.fixedFolder, {
            outputRoot: this.plugin.settings.outputFolder,
            rawRoot: this.plugin.settings.cockpitSourcesFolder,
            wikiRoot: this.plugin.settings.cockpitKnowledgeFolder,
          })
          const preferred = this.app.vault.getAbstractFileByPath(preferredFolder)
          if (preferred instanceof TFolder) localSkillContext.allowedReadFolders = [preferred.path]
        } else {
          const folder = this.plugin.vaultAgent.resolveUserSpecifiedFolder(text)
          if (folder.kind === 'ambiguous') {
            throw new Error(`你指定的优先文件夹不唯一，请补充完整路径：${folder.paths.join('、')}`)
          }
          if (folder.kind === 'matched') localSkillContext.allowedReadFolders = [folder.path]
        }
      }
      const skillCreatorRequest: SkillCreatorRequest | undefined = skillCreatorTurn
        ? { mode: 'create', source: options.skillCreator ? 'studio' : 'chat' }
        : skillUpdaterTurn && skillUpdateSource
          ? {
              mode: 'update',
              source: options.skillUpdatePath ? 'studio' : 'chat',
              target: skillUpdateSource,
            }
          : undefined
      if (localSkill) {
        new Notice(
          automaticLocalSkill
            ? `已按你的自动触发规则调用 Skill：${localSkill.name}`
            : `正在调用我的 Skill：${localSkill.name}`,
          4000,
        )
      }
      let answer: string
      let skillUpdateOffer: SkillUpdateOfferState | undefined
      let localSkillRunIds: string[] | undefined
      let successfulCloudWriteTools: string[] | undefined
      let staleWrite: string | undefined
      let weeklyBusinessScan: WeeklyBusinessScanState | undefined
      let answerSources = [
        ...(noteContext
          ? [{
              sourceId: consultationWorkflowTaskTurn
                ? `consultation-workflow-source:${noteContext.path}`
                : `current-note:${noteContext.path}`,
              filename: noteContext.filename,
              path: noteContext.path,
              kind: 'current-note' as const,
            }]
          : []),
        ...vaultSearch.sources,
      ]

      if (useVaultAgent) {
        let agentResult: {
          text: string
          sources: VaultMessageSource[]
          localSkillRunIds?: string[]
          successfulCloudWriteTools?: string[]
          weeklyBusinessScan?: WeeklyBusinessScanState
          staleWrite?: string
        }
        try {
          const vaultAgentInput = {
            question: text,
            signal: turnAbort.signal,
            noteContext,
            authorizedContent,
            localSkill: localSkillRequest,
            localSkillContext,
            scopedSkillInputPath,
            // Vault 工具能力属于 AI霖子插件，与 Luna / Terra / GPT 等具体模型无关。
            // 用户点名文件或文件夹只用于缩小首轮搜索；调用 Skill 时始终可按需
            // 回退搜索当前整个 Vault，但永远不能越过 Vault 读取电脑其他文件。
            vaultAccess: true,
            vaultSearch: vaultSearch.context,
            noteEdit,
            noteImageIntent: singleIllustration,
            // create-note/create-artifact 是 Skill 作者声明的默认落盘意图。
            // 本轮没有明确只读要求时，单向升级为 organize，让安全循环强制
            // 收尾到预览/确认卡；用户说“先不要写入”时则由上面的本轮策略
            // 保持 auto，搜索结果直接在聊天里回答。
            // ask_user 是文件任务中的暂停点。用户回答后仍属于同一个写入任务，
            // 必须保持 organize 语义；否则原生通道若临时回退，兼容通道会把它
            // 当普通问答，只输出“请确认吗”的文字而没有可点击确认卡。
            intent: (
              pendingVaultQuestion ||
              localSkillTurnPolicy?.forceOrganize
                ? 'organize'
                : 'auto'
            ) as VaultAgentIntent,
            resumeQuestion: pendingVaultQuestion?.question,
            // 用户已经点击咨询闭环的“创建跟进任务”，这就是本次云端写入确认。
            // 直接进入 addTask 执行轮；不得再次让模型判断是否要搜 Vault。
            forceCloudToolsTurn: consultationWorkflowTaskTurn,
            contextMode,
            scene,
            ledger,
          }
          agentResult = localSkill?.name === WEEKLY_BUSINESS_DASHBOARD_SKILL_NAME
            ? await this.runWeeklyBusinessDashboard(vaultAgentInput)
            : await this.runVaultAgentLoop(vaultAgentInput).finally(() => { this.retryReminder = '' })
        } catch (error) {
          // 活动流定格为中断原因后再抛出，交由统一错误气泡处理。
          this.activityEnd('error', error instanceof Error ? error.message : String(error))
          throw error
        }
        this.activityEnd('ok')
        answer = agentResult.text
        if (pendingVaultQuestion) pendingVaultQuestion.message.vaultQuestion = {
          ...pendingVaultQuestion.question,
          answeredAt: Date.now(),
        }
        localSkillRunIds = agentResult.localSkillRunIds
        successfulCloudWriteTools = agentResult.successfulCloudWriteTools
        staleWrite = agentResult.staleWrite
        weeklyBusinessScan = agentResult.weeklyBusinessScan
        if (!weeklyBusinessScan && localSkill?.name === WEEKLY_BUSINESS_DASHBOARD_SKILL_NAME) {
          // 大结果在 Obsidian/WebView 接缝丢掉附加元数据时，从同一次已完成快照
          // 取回指纹；绝不在用户确认时重新扫描，避免把未读变化写进基线。
          weeklyBusinessScan = this.plugin.vaultAgent.latestWeeklyBusinessScan()
        }
        const allSources = [...answerSources, ...agentResult.sources]
        answerSources = aiReadsFiles
          ? keepStrongestSources(allSources)
          : [...new Map(allSources.map((source) => [source.path, source])).values()]
        if (
          (consultationWorkflowTaskTurn || localSkill?.name === CONSULTATION_WORKFLOW_SKILL_NAME) &&
          !consultationWorkflowSourcePath
        ) {
          consultationWorkflowSourcePath = inferConsultationWorkflowSourcePath(answerSources, {
            localSkillsRoot: this.plugin.settings.localSkillsFolder,
            outputRoot: this.plugin.settings.outputFolder,
          })
          if (!consultationWorkflowSourcePath && consultationWorkflowTaskTurn) {
            consultationWorkflowSourcePath = this.recentConsultationWorkflowSourcePath()
          }
        }
      } else {
        // 普通对话继续优先流式；Vault 工具循环使用非流式 JSON，避免把内部协议闪给用户。
        let streamed: { kind: 'ok'; text: string } | { kind: 'bizError'; message: string } | null
        try {
          streamed = await this.sendStreaming(
            noteContext,
            authorizedContent,
            localSkillRequest,
            vaultSearch.context,
            imageAttachments,
            noteEdit,
            singleIllustration,
            undefined,
            skillCreatorRequest,
            contextMode,
            turnAbort.signal,
          )
        } catch (error) {
          if (isAbortError(error)) throw error
          streamed = null
        }
        if (streamed?.kind === 'bizError') {
          answer = `⚠️ ${streamed.message}`
        } else if (streamed?.kind === 'ok') {
          answer = streamed.text
        } else {
          const data = await this.postChat({
            method: 'POST',
            signal: turnAbort.signal,
            body: {
              messages: this.messagesForApi(),
              sessionId: this.sessionId,
              localPathContext: this.localPathContext(),
              stream: false,
              noteContext,
              authorizedContent,
              imageAttachments: imageAttachments.map((image) => ({
                filename: image.name,
                dataUrl: image.dataUrl,
                mediaType: imageMediaTypeFromDataUrl(image.dataUrl),
              })),
              vaultSearch: vaultSearch.context,
              noteEdit,
              noteImageIntent: singleIllustration,
              localSkill: localSkillRequest,
              skillCreator: skillCreatorRequest,
              contextMode,
            },
          })
          answer = typeof data.text === 'string' ? data.text : '(空响应)'
        }
      }
      throwIfAborted(turnAbort.signal)
      // 最外层统一剥离通道路由标记。即使某个旧/回退端点把标记混在长答复里，
      // 也不能把内部协议写进对话历史或展示给用户。
      answer = stripVaultInternalTurnMarkers(answer)
      const skillUpdateExtraction = extractSkillUpdateProposals(answer)
      if (skillUpdateExtraction.invalidBlocks > 0) {
        throw new Error('AI 返回的 Skill 更新包格式不完整或没有通过本机安全校验，请重新生成。')
      }
      if (skillUpdateExtraction.proposals.length > 0) {
        if (!skillUpdaterTurn || !skillUpdateTarget || !skillUpdateRoot) {
          throw new Error('普通对话不能直接发起 Skill 覆盖更新；请从 Skill Studio 选择目标。')
        }
        const proposal = skillUpdateExtraction.proposals[0]
        if (proposal.name !== skillUpdateTarget.name) {
          throw new Error(`更新包目标是 ${proposal.name}，但本机锁定的是 ${skillUpdateTarget.name}，已取消。`)
        }
        const prepared = await this.skillUpdateTransaction.prepare(
          skillUpdateRoot,
          skillUpdateTarget.path,
          proposal,
        )
        skillUpdateOffer = {
          proposal,
          prepared,
        }
        answer = skillUpdateExtraction.cleanText || '已生成完整更新预览。确认前不会修改任何 Skill 文件。'
      } else if (skillUpdaterTurn) {
        answer = skillUpdateExtraction.cleanText
      }
      // 模型偶尔会同时返回旧「新建笔记」块和新的 Vault 变更集。两者内容相同，
      // 同时渲染会让用户看到两个创建按钮；保留已通过预检、支持版本锁与回滚的
      // Vault 变更集，剥掉旧兼容块。
      const consultationBriefAction = localSkill?.name === CONSULTATION_WORKFLOW_SKILL_NAME
        ? extractConsultationBriefAction(answer)
        : { requested: false, cleanText: answer }
      if (consultationBriefAction.requested) {
        answer = consultationBriefAction.cleanText ||
          '前四步已经完成。现在打开客户咨询简报生成窗口，并继续使用最初锁定的咨询材料。'
      }
      const answerPlan = extractVaultOrganizePlan(answer)
      const doubled = answerPlan.plan ? extractCreateNoteBlocks(answer, this.readsDraftMarks()).blocks : []
      // 内容不一样的是两份稿子：剥掉就看不见了，留着。
      const planned = (answerPlan.plan?.operations ?? []).map((operation) => 'content' in operation ? ownProperties(operation.content).body.trim() : '')
      if (doubled.length > 0 && (!this.plugin.autoSaveCached() || doubled.every((block) => planned.includes(ownProperties(block.body).body.trim())))) {
        answer = extractCreateNoteBlocks(answer, this.readsDraftMarks()).cleanText
      }
      const vaultQuestion = extractVaultQuestion(answer)
      if (vaultQuestion.invalid) {
        throw new Error('AI 返回的澄清问题格式不完整，请重试')
      }
      answer = vaultQuestion.cleanText || vaultQuestion.question?.question || answer
      const aiImageRequest = extractChatAiImageRequests(answer)
      if (!answer.startsWith('⚠️')) this.clearChatImageAttachments()
      const imageProtocolWarning = aiImageRequest.invalid
        ? aiImageRequest.requests.length > 0
          ? `部分图片请求超出上限或格式不完整，本次只执行可安全识别的 ${aiImageRequest.requests.length} 张。`
          : '图片生成请求格式不完整，本次没有自动扣积分或生成图片，请重新说一次要求。'
        : ''
      const visibleAnswer = [aiImageRequest.cleanText, imageProtocolWarning]
        .filter(Boolean)
        .join('\n\n') || '我已经理解图片要求，正在准备生成。'
      const skillCreatorExtraction = extractCreateLocalSkillBlocks(answer)
      const returnedSkillCreatorBlock = skillCreatorExtraction.blocks.length > 0
      const skillCreatorPending = skillCreatorTurn &&
        !answer.startsWith('⚠️') &&
        !returnedSkillCreatorBlock
      const skillUpdatePendingPath = skillUpdaterTurn && !skillUpdateOffer && !answer.startsWith('⚠️')
        ? skillUpdateTarget?.path
        : undefined
      const draftWords = [...this.wordsForDraft(text, unansweredVaultQuestion?.question.goal), localSkill?.fullContent ?? ''].join('\n')
      const mayAutoSave = this.mayAutoSave(visibleAnswer, text, unansweredVaultQuestion?.question.goal) && !this.pendingVaultTask?.batch &&
        localSkill?.name !== CONSULTATION_WORKFLOW_SKILL_NAME && !localSkillContext?.templatePath &&
        !skillCreatorTurn && !skillUpdaterTurn
      const revision = mayAutoSave ? await this.draftRevision(visibleAnswer, text, draftWords, unansweredVaultQuestion?.question.goal) : undefined
      const finalAnswer = revision?.card ?? visibleAnswer
      const pendingVaultPlan = extractVaultOrganizePlan(finalAnswer).plan
      const consultationWorkflowTaskCreatedAt =
        (consultationWorkflowTaskTurn || localSkill?.name === CONSULTATION_WORKFLOW_SKILL_NAME) &&
        successfulCloudWriteTools?.includes('addTask')
          ? Date.now()
          : undefined
      this.messages.push({
        id: uid(),
        role: 'assistant',
        parts: [{ type: 'text', text: finalAnswer }],
        draftRevision: revision ? true : undefined,
        draftFrom: revision?.from,
        vaultSources: answerSources,
        // 只记原来那套规矩这一轮会锁定的那篇，不替旧的锁定续期。
        ownText: usesOwnText ? { ...(targetPath ? { lock: targetPath } : {}) } : undefined,
        openNotePath: aiReadsFiles && answerSources?.length ? atSend.currentPath ?? '' : undefined,
        readReceipt: aiReadsFiles
          ? { ...(answer.startsWith('⚠️') ? { hidden: true as const } : {}), ...ledger.toReceipt() }
          : undefined,
        vaultWriteSnapshots: pendingVaultPlan
          ? this.plugin.captureVaultWriteSnapshots(revision ? { ...pendingVaultPlan, exact: true } : pendingVaultPlan)
              .map((one) => staleWrite && normalizeScenePath(one.path) === staleWrite ? { ...one, mtime: 0 } : one)
          : undefined,
        localSkillRunIds,
        localSkillPath: localSkill?.path,
        consultationWorkflowSourcePath,
        weeklyBusinessScan,
        consultationWorkflowTaskCreatedAt,
        vaultQuestion: vaultQuestion.question,
        skillStudioTestInput: skillCreatorTurn ? options.skillStudioTestInput : undefined,
        skillCreatorOriginalRequest:
          skillCreatorTurn && !options.skillCreator
            ? text.slice(0, 4_000)
            : undefined,
        skillCreatorPending,
        skillCreatorDraftName: skillCreatorTurn
          ? skillCreatorExtraction.blocks[0]?.name ?? skillCreatorExtraction.candidateNames[0]
          : undefined,
        // 用户不必背“创建 Skill”口令：主模型按语义主动返回新建协议时，也把它
        // 当成 Creator 结果走完整 manifest 校验；不完整包只展示问题，绝不给按钮。
        skillCreatorResult: skillCreatorTurn || returnedSkillCreatorBlock || undefined,
        skillUpdateOffer,
        skillUpdatePendingPath,
      })
      if (consultationWorkflowTaskTurn && !consultationWorkflowTaskCreatedAt) {
        const origin = this.messages.find(
          (message) => message.id === options.consultationWorkflowTaskOriginId,
        )
        if (origin) origin.consultationWorkflowTaskRequestedAt = undefined
      }
      if (consultationWorkflowTaskTurn && consultationWorkflowTaskCreatedAt) {
        const origin = this.messages.find(
          (message) => message.id === options.consultationWorkflowTaskOriginId,
        )
        if (origin) origin.consultationWorkflowTaskCompletedAt = consultationWorkflowTaskCreatedAt
      }
      const answered = this.messages[this.messages.length - 1]
      await this.persistNow()
      if (mayAutoSave && !revision) await this.autoSaveDrafts(answered, draftWords, text)
      await this.syncCurrentConversationTitleIfNeeded()
      if (consultationBriefAction.requested && !answer.startsWith('⚠️')) {
        this.renderMessages()
        const source = consultationWorkflowSourcePath
          ? this.app.vault.getAbstractFileByPath(consultationWorkflowSourcePath)
          : null
        const { runCustomerConsultationBrief } = await import('./customer-consultation-brief')
        const usedPath = await runCustomerConsultationBrief(
          this.plugin,
          source instanceof TFile ? source : undefined,
          turnAbort.signal,
        )
        const latest = this.messages.filter((message) => !message.buttonProgress).at(-1)
        if (usedPath && latest?.role === 'assistant' && !latest.consultationWorkflowSourcePath) {
          latest.consultationWorkflowSourcePath = usedPath
          await this.persistNow()
        }
      }
      if (aiImageRequest.requests.length > 0 && !answer.startsWith('⚠️')) {
        throwIfAborted(turnAbort.signal)
        await this.executeChatAiImageRequests(
          aiImageRequest.requests,
          imageAttachments,
          shouldInheritRecentImageStyle(text),
          turnAbort.signal,
        )
      }
      if (singleIllustration && noteContext && !answer.startsWith('⚠️')) {
        throwIfAborted(turnAbort.signal)
        await this.generateChatIllustration(text, noteContext, turnAbort.signal)
      }
    } catch (e) {
      const stopped = isAbortError(e)
      const rawMsg = e instanceof Error ? e.message : String(e)
      // 0.7.128：网络层失败不再把浏览器原文（如 Failed to fetch）直接给用户看。
      const msg = isChatConnectionFailure(e) ? friendlyErrorMessage(rawMsg) : rawMsg
      if (this.pendingVaultTask?.batch) {
        this.pendingVaultTask = pauseVaultBatchTask(
          this.pendingVaultTask,
          stopped ? 'user' : 'error',
          Date.now(),
        )
      }
      if (!stopped && !options.localSkillChoiceOfferId) new Notice(`AI霖子:${msg}`, 6000)
      // 失败的那条用户消息保留在输入历史里,方便重试
      if (stopped) {
        this.messages.push({
          id: uid(),
          role: 'assistant',
          parts: [{
            type: 'text',
            text: this.pendingVaultTask?.batch
              ? `${batchStoppedMessage(this.pendingVaultTask)}\n\n已经发出的这一轮可能已产生少量积分。`
              : '⏹️ 已停止当前任务。已经发出的这一轮可能已产生少量积分，后续请求和批次不会继续。',
          }],
          readReceipt: this.noticeReceipt(ledger),
          localSkillPath: activeLocalSkillPath,
        })
        await this.persistNow()
      } else if (!this.longDocumentTask && !options.localSkillChoiceOfferId) {
        this.messages.push({
          id: uid(),
          role: 'assistant',
          parts: [{ type: 'text', text: `⚠️ ${msg}` }],
          readReceipt: this.noticeReceipt(ledger),
          localSkillPath: activeLocalSkillPath,
          skillCreatorPending: skillCreatorTurn || undefined,
          skillUpdatePendingPath: skillUpdaterTurn ? skillUpdateTargetPath : undefined,
        })
        if (this.pendingVaultTask?.batch) await this.persistNow()
      }
      if (options.consultationWorkflowTaskOriginId) {
        const origin = this.messages.find(
          (message) => message.id === options.consultationWorkflowTaskOriginId,
        )
        if (origin) origin.consultationWorkflowTaskRequestedAt = undefined
      }
      if (options.localSkillChoiceOfferId && !stopped) throw e
    } finally {
      this.sending = false
      if (this.activeTurnAbort === turnAbort) this.activeTurnAbort = null
      this.activeTurnLedger = null
      this.activeTurnPaths.clear()
      this.activeTurnImages = []
      settled()
      this.setSendingUi(false)
      this.renderMessages()
      // 这一轮已经扣过费，顶栏积分要跟着变；capabilities 是一次轻量读取，不产生消耗。
      void this.refreshAccountLine(true)
    }
  }

  private async startLongDocumentTask(instruction: string, openNotePath: string, signal?: AbortSignal): Promise<void> {
    const capabilities = await this.plugin.getCapabilities(true, signal)
    if (capabilities.tier !== 'pro' && capabilities.tier !== 'business') {
      throw new Error('长文任务是 Pro 及以上会员功能')
    }
    if (capabilities.features?.chat?.longDocument?.available !== true) {
      throw new Error('服务器暂未开放长文任务，请更新插件或稍后重试')
    }
    const file = this.app.vault.getAbstractFileByPath(this.longDocumentPath)
    if (!(file instanceof TFile)) throw new Error('选中的长文档已经移动或删除，请重新选择')
    if (this.isExcluded(file.path)) throw new Error(EXCLUDED_CURRENT_NOTE_MESSAGE)
    const limits = this.longDocumentLimits(capabilities)
    const document = await readLocalDocumentText(this.app, file, limits.maxChars)
    const chunks = splitLongDocument(document.text, limits.chunkChars, limits.maxChunks)
    if (chunks.length === 0) throw new Error('这份文件没有可处理的正文')
    this.longDocumentTask = {
      taskId: uid(),
      path: file.path,
      openNotePath,
      filename: file.name,
      mtime: file.stat.mtime,
      size: file.stat.size,
      instruction,
      totalChars: document.totalChars,
      chunks,
      summaries: [],
      nextIndex: 0,
      stage: 'processing',
    }
    this.renderMessages()
    await this.processLongDocumentTask(signal)
  }

  private async processLongDocumentTask(signal?: AbortSignal): Promise<void> {
    const task = this.longDocumentTask
    if (!task) return
    if (this.isExcluded(task.path)) throw new Error(EXCLUDED_CURRENT_NOTE_MESSAGE)
    const file = this.app.vault.getAbstractFileByPath(task.path)
    if (!(file instanceof TFile) || file.stat.mtime !== task.mtime || file.stat.size !== task.size) {
      task.stage = 'paused'
      task.error = '原文件在处理中发生了变化。为避免合并错版本，请取消后重新选择这份文件。'
      this.renderMessages()
      throw new Error(task.error)
    }
    try {
      task.stage = 'processing'
      task.error = undefined
      while (task.nextIndex < task.chunks.length) {
        throwIfAborted(signal)
        const chunk = task.chunks[task.nextIndex]
        this.renderMessages()
        const data = await this.plugin.api('/api/plugin/v1/long-document', {
          method: 'POST',
          signal,
          body: {
            phase: 'chunk',
            taskId: task.taskId,
            sessionId: this.sessionId,
            instruction: task.instruction,
            filename: task.filename,
            chunkIndex: chunk.index,
            chunkCount: task.chunks.length,
            text: chunk.text,
          },
        })
        const summary = typeof data.summary === 'string' ? data.summary.trim() : ''
        if (!summary) throw new Error(`第 ${chunk.index + 1} 段没有返回有效结果`)
        task.summaries[chunk.index] = summary
        task.nextIndex = chunk.index + 1
      }

      task.stage = 'synthesizing'
      throwIfAborted(signal)
      this.renderMessages()
      const data = await this.plugin.api('/api/plugin/v1/long-document', {
        method: 'POST',
        signal,
        body: {
          phase: 'final',
          taskId: task.taskId,
          sessionId: this.sessionId,
          instruction: task.instruction,
          filename: task.filename,
          totalChars: task.totalChars,
          summaries: task.summaries.map((summary, index) => ({ index, summary })),
        },
      })
      const answer = typeof data.text === 'string' ? data.text.trim() : ''
      if (!answer) throw new Error('长文合并没有返回有效结果')
      this.messages.push({
        id: uid(),
        role: 'assistant',
        parts: [{ type: 'text', text: answer }],
        vaultSources: [{
          sourceId: `long-document:${task.path}`,
          filename: task.filename,
          path: task.path,
        }],
        openNotePath: this.plugin.aiReadsFilesCached() ? task.openNotePath : undefined,
        readReceipt: this.plugin.aiReadsFilesCached()
          ? { items: [{ title: sceneFileTitle(task.path), path: task.path, kind: 'read',
              fromStart: task.totalChars, chars: task.totalChars, full: true }] }
          : undefined,
      })
      this.longDocumentTask = null
      this.longDocumentPath = ''
      this.longDocumentChars = 0
      this.refreshAuthorizedContentUi()
      await this.persistNow()
      new Notice('✅ 长文任务已完成，结果已保留在当前对话，可直接存为笔记', 7000)
    } catch (error) {
      task.stage = 'paused'
      task.error = error instanceof Error ? error.message : String(error)
      this.renderMessages()
      throw error
    }
  }

  private async resumeLongDocumentTask(): Promise<void> {
    if (!this.longDocumentTask || this.sending) return
    const turnAbort = new AbortController()
    this.activeTurnAbort = turnAbort
    this.sending = true
    this.restoreEpoch += 1
    const settled = this.trackTurn()
    this.activeTurnPaths = new Set([normalizeScenePath(this.longDocumentTask.path)])
    this.setSendingUi(true)
    try {
      await this.processLongDocumentTask(turnAbort.signal)
    } catch (error) {
      if (!isAbortError(error)) {
        new Notice(`长文任务仍未完成：${error instanceof Error ? error.message : String(error)}`, 8000)
      }
    } finally {
      this.sending = false
      if (this.activeTurnAbort === turnAbort) this.activeTurnAbort = null
      this.activeTurnPaths.clear()
      settled()
      this.setSendingUi(false)
      this.renderMessages()
    }
  }

  private cancelLongDocumentTask(): void {
    const task = this.longDocumentTask
    if (!task || this.sending) return
    this.longDocumentTask = null
    this.longDocumentPath = ''
    this.longDocumentChars = 0
    this.refreshAuthorizedContentUi()
    this.messages.push({
      id: uid(),
      role: 'assistant',
      parts: [{ type: 'text', text: `已取消《${task.filename}》的长文任务，没有生成残缺结果。` }],
      readReceipt: this.noticeReceipt(),
    })
    void this.persistNow()
    this.renderMessages()
  }

  private latestAiImageResult(): { message: WireMessage; result: ChatAiImageResult } | null {
    const preferred = this.activeImageMessageId
      ? this.messages.find((message) => message.id === this.activeImageMessageId)
      : undefined
    if (preferred?.aiImageResult) return { message: preferred, result: preferred.aiImageResult }
    for (let index = this.messages.length - 1; index >= 0; index--) {
      const message = this.messages[index]
      if (message.aiImageResult) return { message, result: message.aiImageResult }
    }
    return null
  }

  private directAiImageEditTarget(
    instruction: string,
  ): { message: WireMessage; result: ChatAiImageResult } | null {
    const requestedIndex = requestedAiImageIndex(instruction)
    if (requestedIndex) {
      let latestBatchId = ''
      for (let index = this.messages.length - 1; index >= 0; index--) {
        const result = this.messages[index].aiImageResult
        if (result?.batchId) {
          latestBatchId = result.batchId
          break
        }
      }
      if (latestBatchId) {
        const message = this.messages.find(
          (candidate) =>
            candidate.aiImageResult?.batchId === latestBatchId &&
            candidate.aiImageResult.batchIndex === requestedIndex,
        )
        if (message?.aiImageResult) return { message, result: message.aiImageResult }
        return null
      }
      return null
    }
    return this.latestAiImageResult()
  }

  private async executeChatAiImageRequests(
    requests: ChatAiImageRequest[],
    userReferences: LocalImageReference[],
    inheritRecentStyle = false,
    signal?: AbortSignal,
  ): Promise<void> {
    if (!(await this.plugin.requireProAccess('AI 生图'))) {
      this.messages.push({
        id: uid(),
        role: 'assistant',
        parts: [{ type: 'text', text: '这轮没有生成图片：AI 生图是 Pro 及以上会员功能。' }],
      })
      await this.persistNow()
      return
    }

    const batchId = uid()
    let styleReference = ''
    let completed = 0
    const successfulPaths: string[] = []
    const inheritedStyleReferences: string[] = []
    if (inheritRecentStyle) {
      for (const path of this.plugin.recentImageStyleReferencePaths().slice(0, 2)) {
        try {
          inheritedStyleReferences.push(await vaultImageToReferenceDataUrl(this.plugin, path))
        } catch {
          // 参考图被移动或暂时读不到时跳过；不影响本轮正常生图。
        }
      }
    }
    for (const [index, request] of requests.entries()) {
      throwIfAborted(signal)
      const displayIndex = index + 1
      const progress: WireMessage = {
        id: uid(),
        role: 'assistant',
        parts: [{
          type: 'text',
          text: requests.length > 1
            ? `正在生成第 ${displayIndex}/${requests.length} 张：${request.label}…`
            : `正在生成：${request.label}…`,
        }],
      }
      this.messages.push(progress)
      this.renderMessages()

      try {
        if (request.qrOverlay) {
          const overlay = request.qrOverlay
          const qrReference = userReferences[overlay.qrAttachmentIndex - 1]
          if (!qrReference) {
            throw new Error(`没有找到第 ${overlay.qrAttachmentIndex} 张上传图片中的二维码`)
          }
          const previous = overlay.base === 'previous' ? this.latestAiImageResult() : null
          const baseReference = overlay.base === 'attachment'
            ? userReferences[(overlay.baseAttachmentIndex ?? 0) - 1]
            : undefined
          if (overlay.base === 'previous' && !previous) {
            throw new Error('当前对话里没有可继续编辑的上一张 AI 图片')
          }
          if (overlay.base === 'attachment' && !baseReference) {
            throw new Error(`没有找到第 ${overlay.baseAttachmentIndex ?? 0} 张上传图片作为底图`)
          }
          const baseDataUrl = previous
            ? await vaultImageToReferenceDataUrl(this.plugin, previous.result.savedPath)
            : baseReference?.dataUrl ?? ''
          const combined = await overlayQrDataUrl(
            baseDataUrl,
            qrReference.dataUrl,
            overlay.position,
            overlay.sizePercent,
            overlay.frame,
          )
          throwIfAborted(signal)
          const savedPath = await saveAiImageToVault(
            this.plugin,
            combined.dataUrl,
            `${request.label}_${request.instruction}`,
          )
          const resultRatio = closestQrOverlayRatio(combined.width, combined.height)
          progress.aiImageResult = {
            kind: 'ai-image',
            imageUrl: combined.dataUrl,
            savedPath,
            instruction: request.instruction,
            ratio: resultRatio,
            batchId,
            batchIndex: displayIndex,
            batchTotal: requests.length,
            label: request.label,
          }
          progress.parts = [{
            type: 'text',
            text: '二维码已在本机原样叠加并保存，没有交给图片模型重绘。',
          }]
          this.activeImageMessageId = progress.id
          completed += 1
          successfulPaths.push(savedPath)
          if (!styleReference && requests.length > 1) {
            styleReference = await vaultImageToReferenceDataUrl(this.plugin, savedPath)
          }
          await this.persistNow()
          this.renderMessages()
          continue
        }
        const editTarget = request.editPreviousImage
          ? this.directAiImageEditTarget(`上一张图，${request.instruction}`)
          : null
        const editReference = editTarget
          ? await vaultImageToReferenceDataUrl(this.plugin, editTarget.result.savedPath)
          : ''
        const styleReferences = styleReference
          ? [styleReference]
          : inheritedStyleReferences
        const references = editReference
          ? [editReference, ...userReferences.map((reference) => reference.dataUrl)].slice(0, 3)
          : [
              ...userReferences.map((reference) => reference.dataUrl).slice(0, styleReferences.length ? 2 : 3),
              ...styleReferences,
            ].slice(0, 3)
        const ratio = editTarget && request.preserveOriginalRatio
          ? editTarget.result.ratio
          : request.ratio
        const generated = await generateAiImage(
          this.plugin,
          request.instruction,
          ratio,
          references,
          undefined,
          Boolean(editReference),
          request.preserveOriginalRatio,
          inheritRecentStyle && !editReference && styleReferences.length > 0,
          signal,
        )
        throwIfAborted(signal)
        const savedPath = await saveAiImageToVault(
          this.plugin,
          generated.imageUrl,
          `${request.label}_${request.instruction}`,
        )
        progress.aiImageResult = {
          kind: 'ai-image',
          imageUrl: generated.imageUrl,
          savedPath,
          instruction: request.instruction,
          ratio: generated.ratio,
          batchId,
          batchIndex: displayIndex,
          batchTotal: requests.length,
          label: request.label,
        }
        progress.parts = [{
          type: 'text',
          text: requests.length > 1
            ? `第 ${displayIndex}/${requests.length} 张“${request.label}”已生成并保存。`
            : `“${request.label}”已生成并保存。`,
        }]
        this.activeImageMessageId = progress.id
        completed += 1
        successfulPaths.push(savedPath)
        if (!styleReference && requests.length > 1 && !editReference) {
          styleReference = await vaultImageToReferenceDataUrl(this.plugin, savedPath)
        }
      } catch (error) {
        if (isAbortError(error)) {
          progress.parts = [{ type: 'text', text: `⏹️ 已停止“${request.label}”及后续图片任务。` }]
          await this.persistNow()
          this.renderMessages()
          throw error
        }
        progress.parts = [{
          type: 'text',
          text: `⚠️ ${request.label}生成失败：${error instanceof Error ? error.message : String(error)}`,
        }]
      }
      await this.persistNow()
      this.renderMessages()
    }
    if (successfulPaths.length > 0) {
      await this.plugin.rememberImageStyleContext({
        source: 'chat-image',
        referencePaths: successfulPaths.slice(-3),
        ratio: requests.at(-1)?.ratio ?? '16:9',
      })
    }
    new Notice(
      completed === requests.length
        ? requests.length > 1
          ? `✅ 已完成 ${completed} 张图片生成；可直接说“修改第 2 张……”`
          : '✅ 图片已生成；可继续说怎么修改'
        : `图片任务完成 ${completed}/${requests.length} 张；失败项没有扣图片积分，可稍后重试`,
      7000,
    )
  }

  private async generateChatIllustration(
    instruction: string,
    noteContext: { filename: string; text: string; path: string },
    signal?: AbortSignal,
  ): Promise<void> {
    const message: WireMessage = {
      id: uid(),
      role: 'assistant',
      parts: [{ type: 'text', text: '正在结合当前笔记全文生成一张候选配图…' }],
    }
    this.messages.push(message)
    this.renderMessages()
    const notice = new Notice('🎨 正在读取文章并生成候选配图…', 0)
    try {
      throwIfAborted(signal)
      const candidate = await generateArticleIllustrationFromChat(
        this.plugin,
        instruction,
        noteContext,
        { signal },
      )
      throwIfAborted(signal)
      message.imageResult = candidate
      message.parts = [{
        type: 'text',
        text: `已根据当前笔记生成一张候选配图，准备放在「${candidate.anchor}」之后。请先预览，确认后再插入文章。`,
      }]
    } catch (error) {
      if (isAbortError(error)) {
        message.parts = [{ type: 'text', text: '⏹️ 已停止候选配图任务。' }]
        throw error
      }
      message.parts = [{
        type: 'text',
        text: `⚠️ 候选配图生成失败：${error instanceof Error ? error.message : String(error)}`,
      }]
    } finally {
      notice.hide()
      await this.persistNow()
      this.renderMessages()
    }
  }

  enterInterviewMode() {
    if (this.sending) {
      void this.settleBeforeSwitch().then((ready) => {
        if (ready) this.enterInterviewMode()
      })
      return
    }
    this.clearAuthorizedContent()
    this.mode = 'interview'
    this.resetConversationIdentity()
    this.interviewBar.show()
    this.inputEl.placeholder = INTERVIEW_INPUT_PLACEHOLDER
    this.renderMessages()
    new Notice('✍️ 已进入访谈写作:先说你想写的方向', 5000)
  }

  exitInterviewMode() {
    this.clearAuthorizedContent()
    this.mode = 'chat'
    this.resetConversationIdentity()
    this.interviewBar.hide()
    this.inputEl.placeholder = CHAT_INPUT_PLACEHOLDER
    this.renderMessages()
  }

  /** 把最新一条 AI 回复(通常是成稿)落盘为笔记 */
  private async saveLastReplyAsNote() {
    const lastAi = [...this.messages].reverse().find((m) => m.role === 'assistant' && !m.buttonProgress)
    if (!lastAi) {
      new Notice('还没有可保存的 AI 回复')
      return
    }
    const body = lastAi.parts.map((p) => p.text).join('')
    const article = prepareWechatArticle(body)
    const firstUser = this.messages.find((m) => m.role === 'user')
    const hint = firstUser ? firstUser.parts.map((p) => p.text).join('').slice(0, 24) : '访谈成稿'
    const f = await writeOutput(this.plugin, {
      skill: '访谈写作',
      platform: '公众号',
      title: article.titleCandidates[0] || `访谈成稿_${hint}`,
      body: article.body,
      summary: article.digest,
      titleCandidates: article.titleCandidates,
    })
    new Notice(`✅ 已存为笔记:${f.basename}`)
  }

  /** 访谈模式发送:走 wechat-interview 技能路由(UIMessage SSE,缓冲后解析) */
  private async sendInterview(signal?: AbortSignal): Promise<string> {
    const { serverUrl } = this.plugin.settings
    const token = this.plugin.getApiToken()
    if (!token) return `⚠️ ${NOT_CONNECTED_MSG}`
    const res = await window.fetch(`${serverUrl.replace(/\/+$/, '')}/api/plugin/v1/skills/wechat-interview`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-AI-Linzi-Plugin-Version': this.plugin.manifest.version,
      },
      body: JSON.stringify({ messages: this.messagesForApi() }),
      signal,
    })
    const responseText = await res.text()
    if (res.status >= 400) {
      let msg = `请求失败(${res.status})`
      try {
        const d = JSON.parse(responseText) as { error?: string }
        if (typeof d.error === 'string') msg = d.error
      } catch { /* 非 JSON */ }
      return `⚠️ ${msg}`
    }
    const { text, error } = extractTextFromSSE(responseText)
    if (error) return `⚠️ ${error}`
    if (!text.trim()) return '⚠️ AI 返回了空内容,请再发一次'
    return text
  }

  /**
   * 模型无关的 Vault 工具循环：服务端只提出只读调用，本机校验并执行；
   * 工具协议与结果不会加入插件消息，也不会写入云端历史。
   */
  /**
   * 经营周报专用的本机 Map → Reduce 管道。
   *
   * 原文每批最多约 5.8 万字，云端返回摘要后立即丢弃；IndexedDB 只保存摘要、路径和
   * 指纹。任务中断后会从尚未完成的文件/分段继续，下一次周报也只重算新增或改动文件。
   * 这条路径不再把前面已经读过的几十万字作为下一轮聊天上下文反复发送。
   */
  private async runWeeklyBusinessDashboard(input: {
    question: string
    signal?: AbortSignal
    localSkillContext: ActiveLocalSkillContext | undefined
    vaultAccess: boolean
    ledger?: ReadLedger
  }): Promise<{
    text: string
    sources: VaultMessageSource[]
    weeklyBusinessScan: WeeklyBusinessScanState
  }> {
    throwIfAborted(input.signal)
    if (!input.localSkillContext || !input.vaultAccess) {
      throw new Error('经营周报需要本轮明确授权读取当前 Vault')
    }

    const now = Date.now()
    const sinceDays = 7
    const cutoff = now - sinceDays * 86_400_000
    const skillRoot = normalizePath(this.plugin.settings.localSkillsFolder)
    const outputRoot = normalizePath(this.plugin.settings.outputFolder)
    const recentFiles = this.app.vault
      .getFiles()
      .filter((file) =>
        file.stat.mtime >= cutoff &&
        !this.isExcluded(file.path) &&
        !isProtectedVaultPath(file.path, skillRoot) &&
        file.path !== skillRoot &&
        !file.path.startsWith(`${skillRoot}/`) &&
        file.path !== outputRoot &&
        !file.path.startsWith(`${outputRoot}/`),
      )
      .sort(
        (left, right) =>
          right.stat.mtime - left.stat.mtime || left.path.localeCompare(right.path, 'zh-CN'),
      )
    if (recentFiles.length > 20_000) {
      throw new Error('最近 7 天改动文件超过 20,000 份，请先缩小 Vault 范围后再生成经营周报')
    }
    const fingerprints: WeeklyBusinessFileFingerprint[] = recentFiles.map((file) => ({
      path: file.path,
      mtime: file.stat.mtime,
      size: file.stat.size,
    }))
    const scan: WeeklyBusinessScanState = { sinceDays, capturedAt: now, files: fingerprints }
    // 清单里的每一份都会进这次周报：从这里起点掉任何一份，都停下整轮。
    for (const file of recentFiles) this.activeTurnPaths.add(normalizeScenePath(file.path))
    const snapshotByPath = new Map(fingerprints.map((file) => [file.path, file]))
    const stored = await this.plugin.weeklyBusinessIndex.list()
    const selection = selectWeeklyBusinessIndexWork(fingerprints, stored)
    const currentPaths = new Set(fingerprints.map((file) => file.path))
    for (const path of selection.removedPaths) {
      throwIfAborted(input.signal)
      if (this.isExcluded(path)) continue // 只是这条对话不用它，本机摘要留着
      await this.plugin.weeklyBusinessIndex.delete(path)
    }
    const records = new Map(
      stored
        .filter((record) => currentPaths.has(record.path))
        .map((record) => [record.path, record]),
    )
    const taskId = weeklyBusinessTaskId(fingerprints)
    this.activityStep(
      `🗂️ 已建立最近 7 天固定清单 → ${fingerprints.length} 份；` +
      `复用本机摘要 ${selection.reusable.length} 份，待处理 ${selection.pending.length} 份`,
    )

    // 不支持提取的附件也按指纹记录“跳过”，文件不变时下次无需反复尝试。
    for (const file of recentFiles) {
      if (isLocalSearchExtension(file.extension)) continue
      const existing = records.get(file.path)
      if (existing && existing.mtime === file.stat.mtime && existing.size === file.stat.size) continue
      const skipped: WeeklyBusinessSummaryRecord = {
        version: WEEKLY_BUSINESS_INDEX_VERSION,
        path: file.path,
        mtime: file.stat.mtime,
        size: file.stat.size,
        totalChars: 0,
        status: 'skipped',
        segments: [],
        skippedReason: '本机暂不支持提取此文件类型的正文',
        updatedAt: Date.now(),
      }
      records.set(file.path, skipped)
      await this.plugin.weeklyBusinessIndex.put(skipped)
    }

    let batchNumber = 0
    while (true) {
      throwIfAborted(input.signal)
      const batch: Array<{
        sourceId: string
        path: string
        modified: string
        segmentIndex: number
        text: string
        result: {
          offset: number
          nextOffset: number | null
          totalChars: number
          sourceTruncated: boolean
        }
      }> = []
      let batchChars = 0
      for (const file of recentFiles) {
        if (!isLocalSearchExtension(file.extension)) continue
        const existing = records.get(file.path)
        if (
          existing &&
          existing.mtime === file.stat.mtime &&
          existing.size === file.stat.size &&
          isWeeklyBusinessRecordComplete(existing)
        ) continue
        if (batchChars >= WEEKLY_BUSINESS_MAP_BATCH_CHARS || batch.length >= 24) break
        const snapshot = snapshotByPath.get(file.path)
        if (!snapshot || file.stat.mtime !== snapshot.mtime || file.stat.size !== snapshot.size) {
          throw new Error(`扫描期间文件发生变化，已保存其他文件断点：${file.path}`)
        }
        const matchingExisting = Boolean(
          existing && existing.mtime === snapshot.mtime && existing.size === snapshot.size,
        )
        const offset = matchingExisting
          ? nextWeeklyBusinessOffset(existing)
          : 0
        try {
          const result = await this.plugin.vaultSearch.readPathForRecentBatch(file.path, {
            offset,
            maxChars: Math.min(
              WEEKLY_BUSINESS_MAP_SEGMENT_CHARS,
              Math.max(1, WEEKLY_BUSINESS_MAP_BATCH_CHARS - batchChars),
            ),
          })
          if (!result.text.trim()) throw new Error('没有提取到可分析文字')
          const segmentIndex = matchingExisting ? existing?.segments.length ?? 0 : 0
          batch.push({
            sourceId: `${file.path}#${segmentIndex}`,
            path: file.path,
            modified: new Date(file.stat.mtime).toISOString(),
            segmentIndex,
            text: result.text,
            result: {
              offset: result.offset,
              nextOffset: result.nextOffset,
              totalChars: result.totalChars,
              sourceTruncated: result.sourceTruncated === true,
            },
          })
          batchChars += result.text.length + file.path.length + 120
        } catch (error) {
          const skipped: WeeklyBusinessSummaryRecord = {
            version: WEEKLY_BUSINESS_INDEX_VERSION,
            path: file.path,
            mtime: file.stat.mtime,
            size: file.stat.size,
            totalChars: 0,
            status: 'skipped',
            segments: [],
            skippedReason: error instanceof Error ? error.message : String(error),
            updatedAt: Date.now(),
          }
          records.set(file.path, skipped)
          await this.plugin.weeklyBusinessIndex.put(skipped)
        }
      }
      throwIfAborted(input.signal) // 读文件期间点了 ×：这一批不发
      if (batch.length === 0) break
      batchNumber += 1
      this.activityStep(
        `📖 分批阅读并压缩 → 第 ${batchNumber} 批，${batch.length} 个片段，` +
        `${batchChars.toLocaleString('zh-CN')} 字`,
      )
      const data = await this.plugin.api('/api/plugin/v1/weekly-business', {
        method: 'POST',
        signal: input.signal,
        body: {
          phase: 'map',
          taskId,
          sessionId: this.sessionId,
          sources: batch.map(({ result: _result, ...source }) => source),
        },
      })
      for (const item of batch) {
        input.ledger?.addRange(item.path, item.result.offset, item.text.length, item.result.totalChars, item.result.sourceTruncated)
      }
      const summaries = Array.isArray(data.summaries)
        ? data.summaries as Array<{ sourceId?: unknown; summary?: unknown }>
        : []
      const byId = new Map(
        summaries
          .filter((item) => typeof item.sourceId === 'string' && typeof item.summary === 'string')
          .map((item) => [String(item.sourceId), String(item.summary).trim()]),
      )
      for (const source of batch) {
        const summary = byId.get(source.sourceId)
        if (!summary) throw new Error(`经营周报第 ${batchNumber} 批缺少片段摘要，已保存此前断点`)
        const old = records.get(source.path)
        const segments = old && old.mtime === recentFiles.find((file) => file.path === source.path)?.stat.mtime
          ? [...old.segments]
          : []
        segments[source.segmentIndex] = {
          index: source.segmentIndex,
          offset: source.result.offset,
          nextOffset: source.result.nextOffset,
          summary,
        }
        const file = this.app.vault.getAbstractFileByPath(source.path)
        if (!(file instanceof TFile)) throw new Error(`分页期间文件已移动或删除：${source.path}`)
        const snapshot = snapshotByPath.get(source.path)
        if (!snapshot || file.stat.mtime !== snapshot.mtime || file.stat.size !== snapshot.size) {
          throw new Error(`摘要返回前文件发生变化，未写入混合版本：${source.path}`)
        }
        const record: WeeklyBusinessSummaryRecord = {
          version: WEEKLY_BUSINESS_INDEX_VERSION,
          path: source.path,
          mtime: snapshot.mtime,
          size: snapshot.size,
          totalChars: source.result.totalChars,
          status: 'ready',
          segments,
          updatedAt: Date.now(),
        }
        records.set(source.path, record)
        await this.plugin.weeklyBusinessIndex.put(record)
      }
    }

    const completed = fingerprints
      .map((file) => records.get(file.path))
      .filter((record): record is WeeklyBusinessSummaryRecord =>
        Boolean(
          record &&
          record.mtime === snapshotByPath.get(record.path)?.mtime &&
          record.size === snapshotByPath.get(record.path)?.size &&
          isWeeklyBusinessRecordComplete(record),
        ),
      )
    if (completed.length !== fingerprints.length) {
      throw new Error(`经营周报扫描尚未完成（${completed.length}/${fingerprints.length}），已保存本机断点`)
    }
    const readable = completed.filter((record) => record.status === 'ready')
    const skipped = completed.filter((record) => record.status === 'skipped')
    let reduceItems = weeklyBusinessSummaryItems(readable)
    if (reduceItems.length === 0) throw new Error('最近 7 天没有读取到可用于经营周报的正文')
    // 没变过的文件这次用的是本机存的摘要，回执里如实写成“没读全文”。
    for (const record of readable) input.ledger?.addSearch(record.path)
    let reduceRound = 0
    while (
      reduceItems.length > 1 ||
      reduceItems.reduce((sum, item) => sum + item.path.length + item.summary.length, 0) > 40_000
    ) {
      throwIfAborted(input.signal)
      const groups = groupWeeklyBusinessSummaries(reduceItems)
      const next: typeof reduceItems = []
      reduceRound += 1
      for (let index = 0; index < groups.length; index++) {
        throwIfAborted(input.signal)
        this.activityStep(`🧠 合并本机摘要 → 第 ${reduceRound} 层 ${index + 1}/${groups.length}`)
        const data = await this.plugin.api('/api/plugin/v1/weekly-business', {
          method: 'POST',
          signal: input.signal,
          body: {
            phase: 'reduce',
            taskId,
            sessionId: this.sessionId,
            round: reduceRound,
            batchIndex: index,
            summaries: groups[index],
          },
        })
        const summary = typeof data.summary === 'string' ? data.summary.trim() : ''
        if (!summary) throw new Error('经营周报摘要合并没有返回有效结果')
        next.push({
          sourceId: `reduce-${reduceRound}-${index}`,
          path: `第 ${reduceRound} 层摘要 ${index + 1}`,
          summary,
        })
      }
      reduceItems = next
    }

    this.activityStep('📊 全部材料已读完，正在生成完整经营周报真相源')
    const finalData = await this.plugin.api('/api/plugin/v1/weekly-business', {
      method: 'POST',
      signal: input.signal,
      body: {
        phase: 'final',
        taskId,
        sessionId: this.sessionId,
        instruction: input.question,
        summary: reduceItems[0].summary,
        stats: {
          totalFiles: fingerprints.length,
          changedFiles: selection.pending.length,
          reusedFiles: selection.reusable.length,
          readableFiles: readable.length,
          skippedFiles: skipped.length,
          sourcePaths: readable.map((record) => record.path).slice(0, 2_000),
          skipped: skipped.slice(0, 1_000).map((record) => ({
            path: record.path,
            reason: record.skippedReason ?? '未读取',
          })),
          pathListTruncated: readable.length > 2_000 || skipped.length > 1_000,
        },
      },
    })
    const content = typeof finalData.text === 'string' ? finalData.text.trim() : ''
    if (!content) throw new Error('经营周报最终生成没有返回有效内容')

    const date = this.beijingDateStamp()
    let suffix = 1
    let symbolicPath = `$OUTPUT/经营周报/${date}_经营周报交互看板.html`
    while (suffix < 100) {
      const resolved = resolveVaultBoundPath(symbolicPath, {
        outputRoot: this.plugin.settings.outputFolder,
        rawRoot: this.plugin.settings.cockpitSourcesFolder,
        wikiRoot: this.plugin.settings.cockpitKnowledgeFolder,
      })
      if (!this.app.vault.getAbstractFileByPath(resolved)) break
      suffix += 1
      symbolicPath = `$OUTPUT/经营周报/${date}_经营周报交互看板_${suffix}.html`
    }
    const plan: VaultOrganizePlan = {
      title: '生成本周经营周报交互看板',
      summary:
        `已完整扫描最近 7 天 ${fingerprints.length} 份文件；` +
        `本次新读/重读 ${selection.pending.length} 份，复用本机摘要 ${selection.reusable.length} 份。`,
      operations: [{
        type: 'create_artifact',
        path: symbolicPath,
        format: 'html',
        layout: 'dashboard',
        title: `${date} 经营周报交互看板`,
        content,
        reason: '用户明确调用经营周报 Skill；确认后仅新建这一份本机 HTML 看板',
      }],
      notes: [
        '原始正文未写入本机索引或云端历史；本机索引只保存摘要与文件指纹。',
        '确认生成后不会修改任何来源文件；同名文件不会覆盖。',
      ],
    }
    const text = [
      `已读完最近 7 天材料：${readable.length} 份可读正文，${skipped.length} 份跳过。`,
      `本次复用本机摘要 ${selection.reusable.length} 份；下次只会重读新增或改动文件。确认前不会写入。`,
      '<<<VAULT_ORGANIZE_PLAN>>>',
      JSON.stringify(plan),
      '<<<VAULT_ORGANIZE_PLAN_END>>>',
    ].join('\n\n')
    return {
      text,
      weeklyBusinessScan: scan,
      sources: readable.slice(0, 200).map((record, index) => ({
        sourceId: `weekly-index:${index + 1}`,
        filename: record.path.split('/').at(-1) ?? record.path,
        path: record.path,
      })),
    }
  }

  private beijingDateStamp(now = new Date()): string {
    const parts = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now)
    const value = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((part) => part.type === type)?.value ?? ''
    return `${value('year')}.${value('month')}.${value('day')}`
  }

  private async runVaultAgentLoop(input: {
    question: string
    signal?: AbortSignal
    noteContext: { filename: string; text: string; path: string } | undefined
    authorizedContent:
      | { items: { filename: string; path: string; text: string }[] }
      | undefined
    localSkill:
      | {
          name: string
          description: string
          output: LocalSkillOutput
          content: string
          entryChars: number
          entryTruncated: boolean
        }
      | undefined
    localSkillContext: ActiveLocalSkillContext | undefined
    /** 受限 Skill 根据用户文字唯一锁定的输入路径；只用于本机活动流，不进历史。 */
    scopedSkillInputPath?: string
    vaultAccess: boolean
    vaultSearch:
      | {
          query: string
          items: { sourceId: string; filename: string; excerpt: string }[]
        }
      | undefined
    noteEdit: boolean
    noteImageIntent: boolean
    intent: VaultAgentIntent
    /** 已由专用确认按钮授权的云端写入，跳过首轮路由判断。 */
    forceCloudToolsTurn?: boolean
    /** 只控制云端预加载上下文，不改变 Vault 工具权限。 */
    contextMode?: PluginContextMode
    /** 上一轮原生 ask_user 的本机续接信息；回答作为同一个 Responses 调用继续。 */
    resumeQuestion?: PendingVaultQuestion
    /** 只带标题的手边文件清单；有它就由 AI 自己申请读正文。 */
    scene?: SceneTurn
    /** 记录这一轮真正交给 AI 的内容，回答下面的回执由它生成。 */
    ledger?: ReadLedger
  }): Promise<{
    text: string
    sources: VaultMessageSource[]
    localSkillRunIds?: string[]
    successfulCloudWriteTools?: string[]
    weeklyBusinessScan?: WeeklyBusinessScanState
    /** 这一篇在 AI 读的中间又改过：方案照样给他看，但不能确认。 */
    staleWrite?: string
  }> {
    throwIfAborted(input.signal)
    let recoverableNative = !input.localSkillContext && !requiresWebSearchNativeRouting(input.question) && input.vaultAccess
    let journal: VaultRunJournal | null = recoverableNative ? await loadVaultRun(this.app, this.sessionId) : null
    if (journal && vaultRunMentions(journal, this.vaultAccess.isDenied)) {
      // 断点里有用户点掉的文件：整份断点作废，不能靠续跑把内容带回来。
      await clearVaultRun(this.app, this.sessionId)
      journal = null
    }
    if (input.resumeQuestion && !journal) recoverableNative = false
    const resumingNative = Boolean(journal && !journal.finished && (input.resumeQuestion || isVaultTaskContinuation(input.question)))
    if (!resumingNative) journal = null
    if (journal && !canResumeVaultRun(journal, path => this.plugin.vaultFileStat(path))) {
      throw new Error('来源文件在暂停期间发生了变化，已保留草稿。请重新发送完整任务，系统会按最新文件重新处理')
    }
    const createJournal = (): VaultRunJournal => ({ version: 1, sessionId: this.sessionId, taskId: uid(),
      question: input.question, updatedAt: Date.now(), round: 0, snapshots: [], reads: {}, plan: [], summaries: {}, drafts: {},
      ...(input.scene ? { scene: input.scene.files } : {}) })
    const ledger = input.ledger ?? new ReadLedger()
    // 真正发给 AI 的正文。插件自己在本机核对读到的不算，整篇改写前看的是这一份。
    let seenByAi = new ReadLedger()
    const seenVersion = new Map<string, string>()
    const versionOf = (path: string): string => this.fileVersion(path)
    /** AI 看到它时是哪一版；分几段读的中间他又改过，前后就拼不成一篇。 */
    const noteSeen = (paths: Iterable<string>): void => {
      for (const path of paths) if (!seenVersion.has(path)) seenVersion.set(path, this.readVersions.get(path) ?? versionOf(path))
    }
    // 续跑沿用开始时锁定的代号，@1 不会变成现在打开的另一篇。
    const sceneFiles = (journal?.scene ?? input.scene?.files ?? []).filter((file) => !this.isExcluded(file.path))
    // 续跑的清单是开始时锁定的，和现在打开哪篇、上次查了什么无关，不提醒。
    const sinceLastTurn = journal?.scene ? {} : input.scene
    const sceneRequest: SceneForApi | undefined = input.scene
      ? sceneForApi(sceneFiles, input.scene.currentExcluded, sinceLastTurn)
      : undefined
    ledger.nameAgainst(sceneFiles.map((file) => file.path))
    // 主对话通道已经直接带上锁定那篇的正文，清单里就不再列它；文件引擎带不了正文，要列出来让它自己读。
    const chatSceneFiles = sceneFiles.filter((file) => file.path !== input.noteContext?.path)
    const chatSceneRequest = !input.scene || !input.noteContext
      ? sceneRequest
      : chatSceneFiles.length > 0 ? sceneForApi(chatSceneFiles, input.scene.currentExcluded, sinceLastTurn) : undefined
    const resolveSceneCalls = (calls: VaultAgentToolCall[]): VaultAgentToolCall[] =>
      sceneFiles.length === 0 ? calls : calls.map((call) => {
        if (call.name !== 'read_note') return call
        const file = resolveSceneRef(call.arguments.path, sceneFiles, (path) =>
          this.app.vault.getAbstractFileByPath(path) instanceof TFile)
        return file && file !== 'unknown' ? { ...call, arguments: { ...call.arguments, path: file.path } } : call
      })
    let attachmentCharsUsed = 0
    /** 手边文件一次读到底；其他文件按 AI 给的参数分段读。 */
    const executeVaultReads = async (
      calls: VaultAgentToolCall[],
    ): Promise<{ results: VaultAgentToolResult[]; sources: VaultMessageSource[] }> => {
      if (!input.scene) {
        return this.plugin.vaultAgent.executeCalls(calls, input.localSkillContext, this.vaultAccess)
      }
      const results: VaultAgentToolResult[] = []
      const found: VaultMessageSource[] = []
      for (const call of calls) {
        const file = call.name === 'read_note'
          ? sceneFiles.find((item) => item.path === call.arguments.path)
          : undefined
        if (!file) {
          const one = await this.plugin.vaultAgent.executeCalls([call], undefined, this.vaultAccess)
          results.push(...one.results)
          found.push(...one.sources)
          continue
        }
        const attachment = file.role === 'attachment'
        const maxChars = attachment
          ? Math.min(input.scene.attachmentMaxChars, input.scene.attachmentTotalChars - attachmentCharsUsed)
          : input.scene.noteMaxChars
        if (maxChars <= 0) {
          results.push({
            callId: call.id,
            name: call.name,
            ok: false,
            output: `附件合计已经读到 ${input.scene.attachmentTotalChars.toLocaleString('zh-CN')} 字上限，《${file.title}》没有读。请基于已读内容回答并说明这一份没读到。`,
          })
          continue
        }
        const one = await this.plugin.vaultAgent.readSceneFile(call, file, { maxChars, access: this.vaultAccess })
        results.push(...one.results)
        if (attachment) {
          attachmentCharsUsed += one.results.reduce((sum, item) => sum + deliveredTextChars(item), 0)
        }
        found.push(...one.sources.map((source): VaultMessageSource => attachment
          ? { ...source, attached: true }
          // 找到的那份记成普通读取，不能盖过打开的这篇，变成下一问的“上一篇”。
          : file.role === 'found' ? source : { ...source, sourceId: `current-note:${file.path}`, kind: 'current-note' }))
      }
      return { results, sources: found }
    }
    /**
     * 只读了当前或上一篇、没有翻别的资料时，和“只处理这一篇”一样不带跨对话记忆，
     * 免得把别的客户的内容混进来；用户要求结合知识库时照常全带。
     */
    const contextModeNow = (): PluginContextMode | undefined => {
      if (input.contextMode || !input.scene) return input.contextMode
      const read = ledger.readPaths()
      const noteRead = sceneFiles.some((file) =>
        file.role !== 'attachment' && read.has(normalizeScenePath(file.path)))
      const onlyScene = [...read].every((path) =>
        sceneFiles.some((file) => normalizeScenePath(file.path) === path))
      return noteRead && onlyScene && !ledger.usedSearch() && !shouldSearchVaultBeyondCurrentNote(input.question)
        ? 'source-only'
        : undefined
    }
    let sceneReminded = false
    let leakReminded = false
    let lookupNudged = false
    let snippetNudged = false
    let editsNamedNote = false
    // 稿子已经放在标记里交出来了，不用再催方案。要 Word、PPT 这类成品的、批量任务不算。
    const deliversDraft = (answer: string): boolean =>
      this.plugin.autoSaveCached() && !batchMode && input.localSkill?.output !== 'create-artifact' &&
      ![input.question, input.resumeQuestion?.goal, taskContinuation ? this.pendingVaultTask?.goal : undefined].some((said) => said && asksForFile(said)) &&
      extractCreateNoteBlocks(answer).blocks.length > 0
    // 新稿放在标记里也是普通回答：该先翻笔记的照样提醒，不能因为带了标记就放过。
    const delivered = (answer: string): boolean =>
      deliversProtocol(this.plugin.autoSaveCached() ? withoutDraftMarkers(answer) : answer)
    const searchFirst = (): boolean => Boolean(input.scene) && !batchMode && !input.localSkill && this.plugin.searchFirstCached()
    let countReminded = false
    /** AI 要为“再短一点”这种话转去文件通道时，先让它在聊天里改一次。 */
    let draftNudged = false
    let deferredReminders = 0
    let errandReminders = 0
    let sceneClaimUnfixed = false

    const requestedBatchMode = isVaultBatchTask([
      input.question,
      input.resumeQuestion?.goal ?? '',
    ].join('\n'))
    const continuingStoredBatch = Boolean(
      this.pendingVaultTask?.batch && isVaultTaskContinuation(input.question),
    )
    const batchMode = requestedBatchMode || continuingStoredBatch
    this.broadSearchTurn = searchFirst() && !input.localSkillContext
    const maxRounds = batchMode ? VAULT_AGENT_BATCH_MAX_ROUNDS : VAULT_AGENT_MAX_ROUNDS
    let toolResults: VaultAgentToolResult[] = []
    const sources: VaultMessageSource[] = []
    const localSkillRunIds: string[] = []
    let weeklyBusinessScan: WeeklyBusinessScanState | undefined
    const verifiedWritePaths = new Set<string>()
    const seenVaultReadCallSignatures = new Set<string>()
    let lastText = ''
    /** 下一次纠正是让 AI 接着读，不是催它交方案。 */
    let needsReading = false
    let pendingRetryReason: VaultAnswerRetryReason | undefined
    let emptyStreak = 0
    // 本机结果预算（2026-08-18 开放到 36 万字符）：满了不再报错断头，
    // 改为提示模型基于已读内容收尾，并关闭后续工具轮。
    let toolBudgetExhausted = false
    // 0.7.121：批量「清单没读完」闸门的本轮状态，原生引擎与常规通道共用。旧实现没有
    // 次数上限，搜索顺带命中的无关文件永远读不完，同一份方案被打回到 36 轮（见
    // decideVaultBatchGate）。现在最多提醒两次，之后放行并如实披露未读文件。
    const batchGate: VaultBatchGateState = { pushbacks: 0, lastSignature: null }
    // 放行瞬间就定格披露文案：纯问答收尾会在返回前清空 pendingVaultTask，届时已无清单可读。
    let batchUnreadDisclosure = ''
    const withBatchUnreadDisclosure = (text: string): string =>
      batchUnreadDisclosure && !text.includes(batchUnreadDisclosure)
        ? [text, batchUnreadDisclosure].join('\n\n')
        : text
    /**
     * 模型想收尾（方案或最终答复）时统一过这一关。只在本轮确实是批量运行时生效：
     * 旧实现连普通提问也拦——对话里只要留着一份没读完的旧批量任务，之后每句无关
     * 的话都会被「清单没读完」打回到轮次上限。
     */
    const batchGateDecision = (roundsExhausted: boolean) => {
      const unreadSignature = batchMode && this.pendingVaultTask?.batch
        ? vaultBatchUnreadSignature(this.pendingVaultTask)
        : ''
      const decision = decideVaultBatchGate({
        unreadSignature,
        state: batchGate,
        roundsExhausted,
        toolBudgetExhausted,
      })
      if (decision === 'pushback') {
        batchGate.pushbacks += 1
        batchGate.lastSignature = unreadSignature
      } else if (decision === 'accept_with_unread') {
        batchUnreadDisclosure = vaultBatchUnreadDisclosure(this.pendingVaultTask)
      }
      return decision
    }
    const appendToolResults = (incoming: VaultAgentToolResult[]) => {
      const merged = appendToolResultsWithinBudget(
        toolResults,
        incoming,
        input.localSkill?.name === WEEKLY_BUSINESS_DASHBOARD_SKILL_NAME
          ? WEEKLY_BUSINESS_DASHBOARD_MAX_RESULT_CHARS
          : batchMode
            ? VAULT_AGENT_BATCH_MAX_TOTAL_RESULT_CHARS
            : undefined,
      )
      toolResults = merged.results
      ledger.absorb(toolResults)
      if (this.pendingVaultTask?.batch) {
        this.rememberVaultBatchToolResults(this.pendingVaultTask.id, toolResults)
      }
      if (merged.exhausted && !toolBudgetExhausted) {
        toolBudgetExhausted = true
        this.activityStep('📦 本次读取量较大，将基于已读内容收尾')
        new Notice('本次任务读取量较大，AI霖子将基于已读内容收尾；更多材料建议分批处理。', 6000)
      }
    }
    const callNativeStep = async (
      body: Record<string, unknown>,
    ): Promise<Record<string, unknown>> => {
      this.assertNothingExcluded(body)
      if (recoverableNative) {
        journal ??= createJournal()
        return recoverableVaultStep({
          request: (path, init) => this.plugin.api(path, init),
          save: () => saveVaultRun(this.app, journal!),
          progress: text => this.activityCurrent(text),
          sleep: nativeRetryDelay, uid,
        }, journal, body, input.signal)
      }
      const requestId = uid()
      let lastError: unknown
      let askedAgain = false
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        throwIfAborted(input.signal)
        try {
          const data = await this.plugin.api('/api/plugin/v1/vault-native/step', {
            method: 'POST',
            signal: input.signal,
            body: { ...body, requestId },
          })
          // AI 偶尔什么都没写、也没说要用哪个工具。用同一个编号再要一次（只记一次账），还空就往下报。
          if (!askedAgain && isEmptyNativeStep(data)) {
            askedAgain = true
            this.activityCurrent('AI 这一步没有写出内容，再要一次…')
            attempt -= 1
            continue
          }
          return data
        } catch (error) {
          if (isAbortError(error) || input.signal?.aborted) throw error
          lastError = error
          if (!isRetryableNativeTransportError(error) || attempt >= 3) break
          this.activityStep(
            `🌐 网络短暂中断，正在恢复同一步（${attempt}/2）`,
            '网络短暂中断，正在恢复刚才那一步…',
          )
          await nativeRetryDelay(attempt * 900, input.signal)
        }
      }
      const lastErrorMessage = lastError instanceof Error
        ? lastError.message
        : typeof lastError === 'string'
          ? lastError
          : '网络请求失败'
      throw new Error(friendlyErrorMessage(lastErrorMessage))
    }
    const batchCheckpointForApi = () => {
      if (!this.pendingVaultTask?.batch) return undefined
      const progress = vaultBatchProgress(this.pendingVaultTask)
      if (!progress) return undefined
      return {
        status: this.pendingVaultTask.batch.status,
        total: progress.total,
        completed: progress.completed,
        ...(progress.truncated > 0 ? {
          truncated: progress.truncated,
          truncatedFilenames: (this.pendingVaultTask.batch.truncatedPaths ?? [])
            .map((path) => path.split('/').at(-1) ?? path)
            .slice(0, 12),
        } : {}),
        inProgress: progress.inProgress,
        failed: progress.failed,
        pendingFolderCount: progress.pendingFolders,
        resumeCount: this.pendingVaultTask.batch.resumeCount,
        remainingFilenames: progress.remainingPaths
          .map((path) => path.split('/').at(-1) ?? path)
          .slice(0, 24),
        partialFilenames: this.pendingVaultTask.batch.readProgress
          .map((item) => item.path.split('/').at(-1) ?? item.path)
          .slice(0, 12),
        failedFilenames: this.pendingVaultTask.batch.failures
          .map((item) => item.path.split('/').at(-1) ?? item.path)
          .slice(0, 12),
        remainingPaths: progress.remainingPaths.slice(0, 24),
        partialReads: this.pendingVaultTask.batch.readProgress
          .map((item) => ({ path: item.path, nextOffset: item.nextOffset }))
          .slice(0, 24),
        failedPaths: this.pendingVaultTask.batch.failures
          .map((item) => item.path)
          .slice(0, 24),
        pendingFolders: this.pendingVaultTask.batch.folderProgress
          .map((item) => ({ ...item }))
          .slice(0, 12),
      }
    }
    const pauseBatch = async (
      reason: 'user' | 'round-limit' | 'tool-budget' | 'restart' | 'error',
    ) => {
      if (!this.pendingVaultTask?.batch) return
      this.pendingVaultTask = pauseVaultBatchTask(this.pendingVaultTask, reason, Date.now())
      await this.persistNow()
    }
    const batchPauseText = () => {
      if (!this.pendingVaultTask?.batch) return '批量任务已保存断点，回到本对话说“继续”即可接着处理。'
      const progress = vaultBatchProgress(this.pendingVaultTask)
      return [
        '⏸️ 这次批量处理已保存本机断点，没有把部分结果冒充全部完成。',
        progress
          ? `当前清单：${batchReadSummary(progress)}，读取中 ${progress.inProgress} 份，失败 ${progress.failed} 份，待翻目录 ${progress.pendingFolders} 个。`
          : '',
        '回到本对话直接说“继续”，AI霖子会从未完成清单接着跑；不需要重新指定文件夹。',
      ].filter(Boolean).join('\n\n')
    }
    const batchPauseMarker = '<<<AI_LINZI_BATCH_PAUSED>>>'
    // 官方咨询闭环的前置条件是固定且完全本机的：工作流规则和
    // 用户的客户库目录元数据。若全部交给模型逐轮请求，
    // 实测会在找到真实目录后才撞满 12 轮。用户显式调用该 Skill 时，
    // 先在本机预读这些已授权材料；不扩大到其他 Skill，也不产生任何写入。
    if (
      input.localSkill?.name === CONSULTATION_WORKFLOW_SKILL_NAME &&
      input.localSkillContext &&
      input.vaultAccess
    ) {
      const preload = await this.plugin.vaultAgent.executeCalls([
        {
          id: 'consultation-preload-client-library',
          name: 'list_folder',
          arguments: { path: '', depth: 2, offset: 0, maxEntries: 160 },
        },
        ...[
          'references/ai-linzi-skill-manifest.json',
          'references/customer-profile-fallback.md',
          'references/workflow-checklist.md',
        ].map((path, index) => ({
          id: `consultation-preload-rule-${index + 1}`,
          name: 'read_skill_file' as const,
          arguments: { path, offset: 0, maxChars: 16_000 },
        })),
      ], input.localSkillContext, this.vaultAccess)
      appendToolResults(preload.results)
      sources.push(...preload.sources)
      this.activityStep('🧩 已查看知识库目录，并预读咨询闭环规则（未读取无关正文）')
    }
    // 经营周报的唯一可信输入是最近 7 天真实改动的文档快照。不能把首个
    // read_recent_documents 调用交给模型自由选择：实测模型可能先追问 KPI，
    // 或退回普通关键词搜索，导致“官方模板”没有真的执行。用户点名调用本
    // Skill 已在 manifest 中授权这次只读扫描，因此由本机确定性建立快照并
    // 自动追完分页，再把完整结果交给模型整理；任何写入仍保留确认卡。
    if (
      input.localSkill?.name === WEEKLY_BUSINESS_DASHBOARD_SKILL_NAME &&
      input.localSkillContext &&
      input.vaultAccess
    ) {
      const seed = {
        id: 'weekly-dashboard-preload',
        name: 'read_recent_documents' as const,
        arguments: { sinceDays: 7, offset: 0, maxChars: 70_000 },
      }
      const preload = await this.plugin.vaultAgent.executeCalls([seed], input.localSkillContext, this.vaultAccess)
      let current = preload.results[0]
      let page = 1
      let projectedChars =
        toolResults.reduce((sum, item) => sum + item.output.length, 0) +
        preload.results.reduce((sum, item) => sum + item.output.length, 0)
      while (
        current?.ok &&
        page < 24 &&
        projectedChars < WEEKLY_BUSINESS_DASHBOARD_MAX_RESULT_CHARS
      ) {
        let parsed: {
          nextOffset?: unknown
          nextCharOffset?: unknown
          snapshotId?: unknown
          truncated?: unknown
        }
        try {
          parsed = JSON.parse(current.output) as {
            nextOffset?: unknown
            nextCharOffset?: unknown
            snapshotId?: unknown
            truncated?: unknown
          }
        } catch {
          break
        }
        if (parsed.truncated === true) {
          preload.results.push({
            callId: `${seed.id}-truncated-${page}`,
            name: 'read_recent_documents',
            ok: false,
            output: '最近文档这一页的工具结果被截断，尚未读完。必须如实报告扫描未完成，不能生成伪完整经营周报。',
          })
          break
        }
        if (!Number.isInteger(parsed.nextOffset)) break
        const followup = await this.plugin.vaultAgent.executeCalls([{
          id: `${seed.id}-auto-${page}`,
          name: 'read_recent_documents',
          arguments: {
            ...seed.arguments,
            ...(typeof parsed.snapshotId === 'string'
              ? { snapshotId: parsed.snapshotId }
              : {}),
            offset: Number(parsed.nextOffset),
            charOffset: Number.isInteger(parsed.nextCharOffset)
              ? Number(parsed.nextCharOffset)
              : 0,
          },
        }], input.localSkillContext, this.vaultAccess)
        const nextResult = followup.results[0]
        if (!nextResult) break
        preload.results.push(nextResult)
        preload.sources.push(...followup.sources)
        projectedChars += nextResult.output.length
        current = nextResult
        page += 1
      }
      preload.sources = [
        ...new Map(preload.sources.map((source) => [source.path, source])).values(),
      ]
      // 正文页可能因 JSON 转义后超过工具输出上限而被 outputJson 包成 preview。
      // 优先使用 LocalVaultAgent 从原始返回值带出的扫描指纹；下面的 JSON 解析
      // 只保留为旧实现/极小页面的兼容兜底。
      weeklyBusinessScan =
        preload.weeklyBusinessScan ?? this.plugin.vaultAgent.latestWeeklyBusinessScan()
      try {
        const firstPage = JSON.parse(preload.results[0]?.output ?? '{}') as { snapshotId?: unknown }
        if (!weeklyBusinessScan && typeof firstPage.snapshotId === 'string') {
          weeklyBusinessScan = this.plugin.vaultAgent.weeklyBusinessScanForSnapshot(
            firstPage.snapshotId,
          )
        }
      } catch {
        // 没有可提交的扫描指纹时仍可生成本次周报，只是不建立下一次增量基线。
      }
      appendToolResults(preload.results)
      sources.push(...preload.sources)
      this.activityStep(`📚 已批量读取最近 7 天文档 → ${preload.sources.length} 份可读正文`)
      if (weeklyBusinessScan) {
        this.activityStep(`♻️ 已锁定增量基线 → ${weeklyBusinessScan.files.length} 份文件指纹`)
      }
    }
    // 阶段 A：intent 只允许 auto → organize 单向升级；跨轮任务状态在会话上保存。
    if (this.pendingVaultTask && isVaultTaskExpired(this.pendingVaultTask, Date.now())) {
      this.vaultBatchToolResults.delete(this.pendingVaultTask.id)
      this.pendingVaultTask = null
    }
    // 「对/继续」这类短确认才完整承接旧任务；较长的新消息只携带元数据，
    // intent 不继承，避免旧写入任务把无关新话题拖进 organize 强制流程。
    const taskContinuation =
      Boolean(this.pendingVaultTask) && isVaultTaskContinuation(input.question)
    if (this.pendingVaultTask?.batch && taskContinuation) {
      this.pendingVaultTask = resumeVaultBatchTask(this.pendingVaultTask, Date.now())
    }
    // 用户措辞本身就是整理/移动/删除/写入类请求（含否定与只读豁免判定）。
    // round 0 仍走 auto 保留自主反问空间，但这类请求：①任务标记为 organize，
    // 合法反问收尾后任务保留，「全部整理/继续」能承接升级；②绝不允许零工具、
    // 零方案的口头收尾（2026-08-18 用户反馈）。
    const mutationAsk = detectVaultAgentIntent(input.question) === 'organize'
    let intent: VaultAgentIntent = upgradeVaultIntent(input.intent, {
      question: input.question,
      sawPlan: false,
      pendingTask: taskContinuation ? this.pendingVaultTask : null,
    })
    // 承接上一轮未完成任务：按受控路径重新读取本地文件重建工具结果（不落盘正文）。
    if (this.pendingVaultTask && input.vaultAccess && taskContinuation && !resumingNative) {
      let task = this.pendingVaultTask
      if (task.batch) {
        let changed = false
        for (const stored of [...task.batch.completedPaths, ...task.batch.readProgress]) {
          const current = this.plugin.vaultFileStat(stored.path)
          if (!current) {
            task = markVaultBatchFailure(task, stored.path, '文件已移动或删除', Date.now())
            changed = true
          } else if (current.mtime !== stored.mtime || current.size !== stored.size) {
            // 文件内容已变，旧“已完成”不能继续复用；从头重读这一份，避免新旧内容混合。
            task = markVaultBatchRead(
              task,
              { snapshot: current, nextOffset: 0, totalChars: current.size },
              Date.now(),
            )
            changed = true
          }
        }
        if (changed) {
          this.pendingVaultTask = task
          this.vaultBatchToolResults.delete(task.id)
          await this.persistNow()
          new Notice('续跑前发现部分文件已变化，已自动把它们退回待处理清单。', 5000)
        }
      }
      const cachedBatchResults = task.batch
        ? this.vaultBatchToolResults.get(task.id) ?? []
        : []
      // 同一 Obsidian 进程内可复用内存里的真实工具结果。重启后只剩路径
      // 与指纹，不能把“上次已读”冒充为本轮模型仍拥有正文；因此把这些
      // 路径退回待读游标，由下一轮按准确路径重读。清单和文件夹分页仍保留。
      if (
        task.batch &&
        cachedBatchResults.length === 0 &&
        (task.batch.completedPaths.length > 0 || task.batch.readProgress.length > 0)
      ) {
        task = resetVaultBatchForColdResume(task, Date.now())
        this.pendingVaultTask = task
        await this.persistNow()
        new Notice('应用重启后已恢复批量清单；为避免遗漏，已按原路径安全重读正文。', 6000)
      }
      if (cachedBatchResults.length > 0) appendToolResults(cachedBatchResults)
      const rehydratePaths = [
        ...new Set([
          ...(!task.batch ? task.sourcePaths.map((item) => item.path) : []),
          ...(task.targetPath ? [task.targetPath] : []),
        ]),
      ].filter((path) => !this.isExcluded(path)).slice(0, 6)
      // 普通（非批量）任务重启后仍按旧逻辑重建少量工具结果。批量任务
      // 由上面的持久化清单与精确游标驱动，避免一次重读太多正文。
      if (rehydratePaths.length > 0 && cachedBatchResults.length === 0) {
        const rehydrated = await this.plugin.vaultAgent.executeReadCalls(
          rehydratePaths.map((path, index) => ({
            id: `task-rehydrate-${index + 1}`,
            name: 'read_note' as const,
            arguments: { path, offset: 0, maxChars: 16_000 },
          })),
          this.vaultAccess,
        )
        appendToolResults(rehydrated.results)
        sources.push(...rehydrated.sources)
        for (const [index, path] of rehydratePaths.entries()) {
          if (rehydrated.results[index]?.ok && path === task.targetPath) {
            verifiedWritePaths.add(path)
          }
        }
        new Notice(`AI霖子正在继续上一轮任务：${task.goal.slice(0, 24)}…`, 3500)
      }
    }
    // 上一份已确认的方案在本机执行失败过：开场把失败原因作为合成工具结果交回
    // 模型（一次性），让它核对真实路径后给出修正方案，而不是继续口头答应。
    if (this.pendingVaultTask?.lastExecuteError && input.vaultAccess) {
      const failure = this.pendingVaultTask.lastExecuteError
      toolResults.push(buildVaultExecuteFailureToolResult(failure.planTitle, failure.message))
      this.pendingVaultTask = { ...this.pendingVaultTask, lastExecuteError: undefined }
    }
    const updateTask = (event: VaultTaskEvent) => {
      const now = Date.now()
      if (!this.pendingVaultTask) {
        this.pendingVaultTask = {
          id: `vault-task-${now}-${Math.random().toString(36).slice(2, 8)}`,
          goal: input.question.slice(0, 300),
          intent: intent === 'organize' || mutationAsk ? 'organize' : 'answer',
          stage: 'searching',
          candidatePaths: [],
          sourcePaths: [],
          ...(batchMode ? { batch: createVaultBatchCheckpoint(now) } : {}),
          createdAt: now,
          updatedAt: now,
        }
      } else if (batchMode && !this.pendingVaultTask.batch) {
        this.pendingVaultTask = {
          ...this.pendingVaultTask,
          batch: createVaultBatchCheckpoint(now),
          updatedAt: now,
        }
      }
      this.pendingVaultTask = advanceVaultTask(this.pendingVaultTask, event, now)
      if (intent === 'organize' || mutationAsk) this.pendingVaultTask.intent = 'organize'
    }
    const checkpointBatchTool = (
      call: VaultAgentToolCall,
      result: VaultAgentToolResult | undefined,
      callSources: VaultMessageSource[],
    ) => {
      if (!batchMode || !result) return
      const now = Date.now()
      if (call.name === 'vault_search') {
        const paths = callSources.map((source) => source.path)
        if (paths.length > 0) updateTask({ type: 'search', candidatePaths: paths })
        return
      }
      if (call.name === 'list_folder' && result.ok) {
        let paths: string[] = []
        let nextOffset: number | null = null
        try {
          const parsed = JSON.parse(result.output) as { entries?: unknown; nextOffset?: unknown }
          nextOffset = Number.isInteger(parsed.nextOffset) ? Number(parsed.nextOffset) : null
          if (Array.isArray(parsed.entries)) {
            paths = parsed.entries
              .filter((entry): entry is Record<string, unknown> =>
                Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry),
              )
              .filter((entry) => entry.type === 'file' && entry.readable !== false)
              .map((entry) => typeof entry.path === 'string' ? entry.path : '')
              .filter(Boolean)
          }
        } catch {
          paths = []
        }
        updateTask({ type: 'search', candidatePaths: paths })
        if (this.pendingVaultTask?.batch) {
          const path = typeof call.arguments.path === 'string' ? call.arguments.path.trim() : ''
          const depth = typeof call.arguments.depth === 'number' ? call.arguments.depth : 1
          const maxEntries = typeof call.arguments.maxEntries === 'number' ? call.arguments.maxEntries : 80
          this.pendingVaultTask = markVaultBatchFolderPage(
            this.pendingVaultTask,
            { path, depth, maxEntries, nextOffset },
            now,
          )
        }
        return
      }
      if (call.name !== 'read_note' || typeof call.arguments.path !== 'string') return
      const path = call.arguments.path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
      if (!path || this.isExcluded(path)) return // 点掉的文件不算“读取失败”，也不进清单
      // 即使第一份读取就失败，也要先把准确路径纳入清单，断点才能如实展示失败项。
      updateTask({ type: 'search', candidatePaths: [path] })
      if (!this.pendingVaultTask?.batch) return
      if (!result.ok) {
        this.pendingVaultTask = markVaultBatchFailure(
          this.pendingVaultTask,
          path,
          result.output,
          now,
        )
        return
      }
      const snapshot = this.plugin.vaultFileStat(path)
      if (!snapshot) {
        this.pendingVaultTask = markVaultBatchFailure(
          this.pendingVaultTask,
          path,
          '文件在读取后已移动或删除',
          now,
        )
        return
      }
      let nextOffset: number | null = null
      let totalChars: number | undefined
      let truncated = false
      try {
        const parsed = JSON.parse(result.output) as { nextOffset?: unknown; totalChars?: unknown; sourceTruncated?: unknown }
        truncated = parsed.sourceTruncated === true
        nextOffset = Number.isInteger(parsed.nextOffset) ? Number(parsed.nextOffset) : null
        totalChars = typeof parsed.totalChars === 'number' && Number.isFinite(parsed.totalChars)
          ? parsed.totalChars
          : undefined
      } catch {
        // 旧执行器若未返回游标，成功结果按完整文件处理；不会把失败当成功。
      }
      this.pendingVaultTask = markVaultBatchRead(
        this.pendingVaultTask,
        { snapshot, nextOffset, totalChars, truncated },
        now,
      )
    }

    // 删除当前笔记不需要模型搜索：noteContext 已在发送瞬间锁定了准确路径。
    // 本机仍只生成待确认卡，真正移入回收站前还会再次弹窗确认。
    if (
      input.noteContext &&
      isExplicitCurrentNoteTrashRequest(input.question)
    ) {
      const plan: VaultOrganizePlan = {
        title: '删除当前笔记',
        summary: '只移入废纸篓/回收站，不会永久删除。',
        operations: [{
          type: 'trash_note',
          path: input.noteContext.path,
          reason: '用户明确要求删除发送瞬间锁定的当前笔记',
        }],
        notes: ['确认后插件才会移入废纸篓/回收站；需要恢复时请到系统废纸篓或 Obsidian .trash。'],
      }
      return {
        text: [
          `已锁定当前笔记「${input.noteContext.filename}」，下面只生成待确认方案。`,
          '<<<VAULT_ORGANIZE_PLAN>>>',
          JSON.stringify(plan),
          '<<<VAULT_ORGANIZE_PLAN_END>>>',
        ].join('\n'),
        sources,
        localSkillRunIds,
      }
    }

    // ── P3/阶段B（0.7.49）：整理类回合优先走原生 function calling 通道 ──
    // Luna 在 Responses API 上推理与原生工具共存（2026-08-18 探针 4/4 实证），
    // 「调没调工具」从文本猜测变成硬信号，空承诺在结构上不可能。任何一步失败
    // 都静默退回下方散文协议循环——行为与 0.7.48 完全一致，这就是回滚保险丝。
    // 0.7.53：登记活动流(只登记不渲染；第一条真实动作才落进对话区)。
    const restrictedSkillActivity = Boolean(input.localSkill && !input.vaultAccess)
    const continuationActivity = restrictedSkillActivity
      ? '继续处理当前材料…'
      : '继续翻阅 Vault…'
    this.activityBegin(
      restrictedSkillActivity
        ? '已锁定当前材料，正在按 Skill 处理…'
        : input.intent === 'auto'
          ? '理解你的要求，需要时会自行查找知识库…'
          : '正在查看 Vault，需要时会继续翻阅相关文件…',
    )
    if (input.scopedSkillInputPath) {
      this.activityStep(
        `🔒 已按你写出的路径锁定 ${input.scopedSkillInputPath.split('/').at(-1) ?? input.scopedSkillInputPath}`,
        '已锁定这一份文件，正在按 Skill 处理…',
      )
    }
    let pendingNativeText: string | null = null
    // 0.7.54：引擎失败通常是网络/服务端原因，短时间内重试大概率同样失败。
    // 记住失败，标记路径不再把同一个引擎整轮重跑一遍（白等一次超时+白扣积分）。
    let nativeChannelFailed = false
    const nativeState: { receipt?: { responseId: string; calls: Record<string, unknown>[]; round: number } } = {}
    let nativeCorrections = 0
    // “引擎能否使用”和“是否走本地词表快路径”必须分开。
    // 旧实现把二者绑在 mutationAsk 上：Luna 即使在判断轮明确输出
    // VAULT_NATIVE_TURN，客户端也会因本地词表没命中“做个工作台”等自然说法
    // 而拒绝切换，语义判断名存实亡。现在纯文字、已授权 Vault 的普通对话都允许
    // 模型自主切换；只有明确词表命中/任务承接才跳过判断轮直接进引擎。
    const runLocalSkillAction = async (
      call: VaultAgentToolCall,
    ): Promise<VaultAgentToolResult> => {
      if (!input.localSkillContext) throw new Error('本轮没有正在执行的 Skill，不能运行本地动作')
      if (!this.plugin.settings.localSkillExecutionEnabled) {
        return {
          callId: call.id,
          name: call.name,
          ok: false,
          output: JSON.stringify({
            status: 'disabled',
            message: '用户未在 AI霖子设置中开启“允许我的 Skills 运行程序”',
          }),
        }
      }
      const localSkillExecutor = await this.plugin.getLocalSkillExecutor()
      const prepared = localSkillExecutor.prepare(call.arguments)
      if (!prepared.ok) throw new Error(`AI 提出的本地动作不安全：${prepared.error}`)
      const action = prepared.action
      const requiredScriptPath = localSkillExecutor.requiredScriptRead(
        action,
        input.localSkillContext,
      )
      if (requiredScriptPath) {
        return {
          callId: call.id,
          name: call.name,
          ok: false,
          output: JSON.stringify({
            status: 'script_read_required',
            message: '这一步尚未执行。请先调用 read_skill_file 完整读取脚本，再重新提出本地动作。',
            path: requiredScriptPath,
            offset: 0,
          }),
        }
      }
      const ok = await confirmLocalSkillAction(
        this.app,
        input.localSkill?.name ?? '我的 Skill',
        action,
      )
      if (!ok) {
        const record = localSkillExecutor.cancelledRecord(
          input.localSkill?.name ?? '我的 Skill',
          action,
        )
        await this.plugin.recordLocalSkillRun(record)
        localSkillRunIds.push(record.id)
        return {
          callId: call.id,
          name: call.name,
          ok: false,
          output: JSON.stringify({ status: 'cancelled', message: '用户取消了这一步' }),
        }
      }
      this.activityStep(`🧩 本地动作：${action.label}`, `正在本机执行：${action.label}…`)
      const notice = new Notice(`正在本机执行：${action.label}…`, 0)
      try {
        try {
          const executed = await localSkillExecutor.run(
            input.localSkill?.name ?? '我的 Skill',
            action,
            input.localSkillContext,
          )
          this.plugin.vaultSearch.clear()
          await this.plugin.recordLocalSkillRun(executed.record)
          localSkillRunIds.push(executed.record.id)
          new Notice(
            executed.record.status === 'success'
              ? `✅ 本地动作完成：${action.label}`
              : `⚠️ 本地动作未完成：${action.label}`,
            6000,
          )
          return {
            callId: call.id,
            name: call.name,
            ok: executed.record.status === 'success',
            output: executed.output,
          }
        } catch (error) {
          const failed = localSkillExecutor.failedRecord(
            input.localSkill?.name ?? '我的 Skill',
            action,
          )
          await this.plugin.recordLocalSkillRun(failed)
          localSkillRunIds.push(failed.id)
          const safeError = localSkillExecutor.safeError(error, input.localSkillContext)
          new Notice(`本地动作失败：${safeError}`, 9000)
          return {
            callId: call.id,
            name: call.name,
            ok: false,
            output: JSON.stringify({ status: 'failed', message: safeError }),
          }
        }
      } finally {
        notice.hide()
      }
    }
    const nativeLocalSkillRequest = input.localSkill && input.localSkillContext
      ? {
          vaultAccess: input.vaultAccess,
          localSkill: {
            name: input.localSkill.name,
            description: input.localSkill.description,
            content: input.localSkill.content,
            entryTruncated: input.localSkill.entryTruncated,
            localExecutionEnabled: this.plugin.settings.localSkillExecutionEnabled,
            // 告诉网站这一轮是在回答追问：做完要交保存方案，不能只写在回答里，也不能再问一遍。
            ...(input.resumeQuestion && input.resumeQuestion.kind !== 'web-search' ? { answered: true } : {}),
            ...(input.noteContext
              ? {
                  source: {
                    filename: input.noteContext.filename,
                    text: input.noteContext.text,
                  },
                }
              : {}),
          },
        }
      : {}
    const webSearchNativeRouting = requiresWebSearchNativeRouting(input.question)
    // 文件引擎的请求带不了电脑里的表格；这一轮有表格就走能带上它的原通道。
    const hasComputerUploads = Boolean(input.scene && input.authorizedContent?.items.length)
    if (hasComputerUploads && webSearchNativeRouting) {
      new Notice('联网查资料的这一轮带不上电脑里的表格，AI 看不到它。请先把表格放进笔记库，再用 📎 选它。', 9000)
    }
    const nativeAvailable = Boolean(input.resumeQuestion) || Boolean(input.localSkillContext) || webSearchNativeRouting || (
      input.vaultAccess &&
      !hasComputerUploads &&
      !input.localSkill &&
      !input.localSkillContext &&
      !input.noteEdit &&
      !input.noteImageIntent
    )
    const nativeFastPath = nativeAvailable && (
      Boolean(input.resumeQuestion) ||
      resumingNative ||
      Boolean(input.localSkillContext) ||
      mutationAsk ||
      webSearchNativeRouting ||
      (taskContinuation && this.pendingVaultTask?.intent === 'organize')
    )
    // 抽成闭包函数：词表命中的快路径与「模型自主切换标记」（0.7.52）共用同一引擎。
    const runNativeChannel = async (): Promise<string | null> => {
      try {
        if (input.localSkill && input.localSkillContext) {
          ledger.addRequest({ noteContext: input.noteContext })
          seenByAi.addRequest({ noteContext: input.noteContext })
          noteSeen(seenByAi.deliveredPaths())
        }
        if (recoverableNative) journal ??= createJournal()
        if (journal && resumingNative) {
          for (const snapshot of journal.snapshots) {
            sources.push({ sourceId: 'resumed', filename: snapshot.path.split('/').at(-1) ?? snapshot.path, path: snapshot.path, kind: 'read' })
            this.readVersions.set(normalizeScenePath(snapshot.path), `${snapshot.mtime}:${snapshot.size}`)
            verifiedWritePaths.add(snapshot.path)
          }
          for (const [path, read] of Object.entries(journal.reads)) {
            ledger.addRange(path, 0, read.nextOffset ?? read.truncatedAt ?? read.totalChars, read.totalChars, read.truncatedAt !== undefined)
          }
          // AI 手里有哪几段单独记：压缩过的只算压缩以后又读到的；先读了后半段、前半段还没读的也留着。
          for (const [path, ranges] of Object.entries(seenRanges(journal))) {
            const read = journal.reads[path]
            for (const [start, end] of ranges) seenByAi.addRange(path, start, end - start, read?.totalChars ?? Infinity, read?.truncatedAt !== undefined)
          }
          noteSeen(seenByAi.deliveredPaths())
        }
        const nativeLimit = recoverableNative ? 120 : maxRounds
        let previousResponseId = input.resumeQuestion?.responseId ?? ''
        let nextBody: Record<string, unknown> | null = input.resumeQuestion
          ? {
              question: journal?.question ?? input.question,
              round: input.resumeQuestion.round,
              batchMode,
              sessionId: this.sessionId,
              previousResponseId: input.resumeQuestion.responseId,
              toolOutputs: [{
                callId: input.resumeQuestion.callId,
                output: input.question.slice(0, 4_000),
              }],
              webSearchApproved:
                input.resumeQuestion.kind === 'web-search' && input.question.trim() === '允许联网搜索',
            }
          : null
        if (!input.resumeQuestion) {
          if (journal?.pending) nextBody = journal.pending.body
          else if (journal?.nextBody) nextBody = journal.nextBody
        } else if (journal) journal.pending = undefined
        let stalledRetries = 0
        let noProgressSteps = 0
        for (let step = journal?.round ?? 0; step < nativeLimit; step++) {
          throwIfAborted(input.signal)
          this.activityCurrent(
            step === 0
              ? '文件操作引擎启动，正在核对相关文件…'
              : `${batchMode ? '批量文件引擎' : '文件引擎'} 第 ${step + 1}/${nativeLimit} 步 · 继续执行…`,
          )
          const requestBody: Record<string, unknown> = {
            ...(nextBody ?? {
              question: journal?.question ?? input.question,
              round: 0,
              batchMode,
              sessionId: this.sessionId,
              pendingTaskGoal: taskContinuation ? this.pendingVaultTask?.goal : undefined,
              batchCheckpoint: batchCheckpointForApi(),
            }),
            ...nativeLocalSkillRequest,
            ...(sceneRequest ? { scene: sceneRequest } : {}),
          }
          if (journal) {
            requestBody.vaultAccess = true
            requestBody.taskMemory = vaultRunMemory(journal)
            journal.nextBody = requestBody
            journal.round = step
            await saveVaultRun(this.app, journal)
          }
          const requestRound = typeof requestBody.round === 'number' ? requestBody.round : 0
          const data = await callNativeStep(journal?.pending?.body ?? requestBody)
          const responseId = typeof data.responseId === 'string' ? data.responseId : ''
          const nativeCalls: Record<string, unknown>[] = Array.isArray(data.toolCalls)
            ? data.toolCalls.filter(isUnknownRecord)
            : []
          const text = typeof data.text === 'string' ? data.text.trim() : ''
          if (!responseId) throw new Error('native: missing responseId')
          previousResponseId = responseId
          nativeState.receipt = { responseId, calls: nativeCalls, round: requestRound }
          if (journal && nativeCalls.some(call => VAULT_WORK_NAMES.has(String(call.name)))) {
            const outputs: { callId: string; output: string }[] = []
            let compact = false
            let progressed = false
            for (const call of nativeCalls) {
              const callId = typeof call.callId === 'string' ? call.callId : ''
              if (!VAULT_WORK_NAMES.has(String(call.name))) {
                outputs.push({ callId, output: '此调用本轮未执行。请先使用任务记录回执，仍需要时下一轮调用。' })
                continue
              }
              try {
                if (call.name === 'propose_staged_notes' && nativeCalls.length !== 1) throw new Error('提交最终方案时请单独调用 propose_staged_notes')
                const result = runVaultWorkTool(journal, String(call.name), isUnknownRecord(call.arguments) ? call.arguments : {},
                  path => Boolean(this.app.vault.getAbstractFileByPath(path)))
                progressed = true
                outputs.push({ callId, output: result.output })
                compact ||= Boolean(result.compact)
                if (result.plan) return result.plan
                this.activityStep(call.name === 'stage_note_draft' ? '📝 已暂存一篇完整草稿' :
                  call.name === 'save_research_note' ? '📚 已完成一份资料的研究记录' : `📋 已建立 ${journal.plan.length} 份资料的处理清单`)
              } catch (error) {
                outputs.push({ callId, output: JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }) })
              }
            }
            noProgressSteps = progressed ? 0 : noProgressSteps + 1
            if (noProgressSteps >= 3) throw new Error('连续三步未能推进，资料与草稿已保留。请查看活动记录中的失败原因后继续')
            nextBody = { question: journal.question, round: Math.min(step + 1, nativeLimit - 1), batchMode,
              sessionId: this.sessionId, previousResponseId, toolOutputs: outputs }
            if (compact && Object.keys(journal.summaries).length > 0) {
              seenVaultReadCallSignatures.clear()
              toolResults = []
              // 前面的原文 AI 已经看不到了：要整篇改写得重新读。
              seenByAi = new ReadLedger()
              seenVersion.clear()
              this.readVersions.clear()
              journal.seen = {}
              // Research notes + source locations are enough to plan the next read. Original files remain locally available.
              nextBody = { question: journal.question, round: 0, batchMode, sessionId: this.sessionId, vaultAccess: true }
            }
            journal.pending = undefined
            journal.nextBody = nextBody
            journal.round = step + 1
            await saveVaultRun(this.app, journal)
            continue
          }
          if (nativeCalls.length > 0) {
            const localSkillCalls = nativeCalls.filter(
              (item) => item.name === 'read_skill_file' || item.name === 'propose_skill_action',
            )
            if (localSkillCalls.length > 0) {
              if (!input.localSkillContext || localSkillCalls.length !== nativeCalls.length) {
                throw new Error('native: mixed or unauthorized local Skill tools')
              }
              const calls: VaultAgentToolCall[] = localSkillCalls.map((record) => {
                const callId = typeof record.callId === 'string' ? record.callId : ''
                const name = record.name
                const args = isUnknownRecord(record.arguments) ? record.arguments : {}
                if (!callId || (name !== 'read_skill_file' && name !== 'propose_skill_action')) {
                  throw new Error('native: invalid local Skill call')
                }
                return { id: callId, name, arguments: args }
              })
              const actionCalls = calls.filter((call) => call.name === 'propose_skill_action')
              const readCalls = calls.filter((call) => call.name === 'read_skill_file')
              if (actionCalls.length > 1 || (actionCalls.length > 0 && readCalls.length > 0)) {
                throw new Error('native: local Skill reads and actions must use separate rounds')
              }
              const executedResults: VaultAgentToolResult[] = []
              if (actionCalls.length === 1) {
                executedResults.push(await runLocalSkillAction(actionCalls[0]))
              } else {
                const freshCalls: VaultAgentToolCall[] = []
                for (const call of readCalls) {
                  const signature = vaultToolCallSignature(call)
                  if (seenVaultReadCallSignatures.has(signature)) {
                    executedResults.push({
                      callId: call.id,
                      name: call.name,
                      ok: false,
                      output:
                        '本轮已经用完全相同的参数读取过这个 Skill 文件。请使用之前的真实结果；' +
                        '需要下一段时改用新的 offset。',
                    })
                    continue
                  }
                  seenVaultReadCallSignatures.add(signature)
                  freshCalls.push(call)
                }
                const executed = await this.plugin.vaultAgent.executeCalls(
                  freshCalls,
                  input.localSkillContext,
                  this.vaultAccess,
                )
                executedResults.push(...executed.results)
                for (const call of freshCalls) {
                  if (call.name === 'read_skill_file' && typeof call.arguments.path === 'string') {
                    this.activityStep(`🧩 读取技能文件 ${call.arguments.path.split('/').at(-1)}`)
                  }
                }
              }
              appendToolResults(executedResults)
              const actionNeedsScriptRead = executedResults.some(
                (result) => result.output.includes('"status":"script_read_required"'),
              )
              nextBody = {
                question: journal?.question ?? input.question,
                round: Math.min(requestRound + 1, nativeLimit - 1),
                batchMode,
                sessionId: this.sessionId,
                previousResponseId,
                toolOutputs: executedResults.map((result) => ({
                  callId: result.callId,
                  output: result.output,
                })),
                ...(readCalls.length > 0 || actionNeedsScriptRead
                  ? { retryHint: 'local_skill_tool_required' }
                  : {}),
              }
              continue
            }
            const webSearchRequest = nativeCalls.find(
              (item) => item.name === 'request_web_search',
            )
            if (webSearchRequest) {
              if (nativeCalls.length !== 1) throw new Error('native: request_web_search must be the only tool call')
              const args = isUnknownRecord(webSearchRequest.arguments) ? webSearchRequest.arguments : {}
              const callId = typeof webSearchRequest.callId === 'string' ? webSearchRequest.callId : ''
              const query = typeof args.query === 'string' ? args.query.trim().slice(0, 300) : ''
              const reason = typeof args.reason === 'string' ? args.reason.trim().slice(0, 200) : ''
              if (!callId || !query || !reason) throw new Error('native: invalid request_web_search')
              const pendingQuestion: PendingVaultQuestion = {
                kind: 'web-search',
                callId,
                responseId,
                question:
                  `这份内容需要补充最新的外部资料。是否允许 AI霖子使用 OpenAI Web Search？\n\n` +
                  `用途：${reason}\n公开搜索词：${query}\n\n` +
                  '不会把 Vault 路径、客户姓名或私密原文发给搜索引擎。',
                options: ['允许联网搜索', '仅用现有内容'],
                allowFreeText: false,
                round: Math.min(requestRound + 1, nativeLimit - 1),
                goal: this.pendingVaultTask?.goal ?? input.resumeQuestion?.goal ?? input.question.slice(0, 300),
                createdAt: Date.now(),
                webSearchQuery: query,
                webSearchReason: reason,
              }
              this.activityStep('🌐 等待你确认联网搜索', null)
              return `${pendingQuestion.question}\n\n${formatVaultQuestionMarker(pendingQuestion)}`
            }
            const askUser = nativeCalls.find(
              (item) => item.name === 'ask_user',
            )
            if (askUser) {
              if (nativeCalls.length !== 1) throw new Error('native: ask_user must be the only tool call')
              const record = askUser
              const args = isUnknownRecord(record.arguments)
                ? record.arguments
                : {}
              const callId = typeof record.callId === 'string' ? record.callId : ''
              const question = typeof args.question === 'string' ? args.question.trim().slice(0, 600) : ''
              if (!callId || !question) throw new Error('native: invalid ask_user')
              const pendingQuestion: PendingVaultQuestion = {
                callId,
                responseId,
                question,
                options: Array.isArray(args.options)
                  ? args.options.filter((item): item is string => typeof item === 'string').map((item) => item.trim().slice(0, 120)).filter(Boolean).slice(0, 6)
                  : [],
                allowFreeText: args.allowFreeText !== false,
                round: Math.min(requestRound + 1, nativeLimit - 1),
                goal: this.pendingVaultTask?.goal ?? input.resumeQuestion?.goal ?? input.question.slice(0, 300),
                createdAt: Date.now(),
              }
              this.activityStep('❓ 需要你补充一个关键信息', null)
              return `${question}\n\n${formatVaultQuestionMarker(pendingQuestion)}`
            }
            // 方案作为原生工具提交（0.7.49 E2E 第二轮发现：只给只读工具时 Luna 会
            // 诚实地声称「缺少整理能力」——把方案提交纳入它的行动空间才符合原生
            // 工具心理学）。收到即合成方案块，走与散文协议同一套预检/确认卡。
            const propose = nativeCalls.find(
              (item) =>
                item.name === 'propose_organize_plan' ||
                item.name === 'propose_artifact' ||
                item.name === 'propose_dynamic_dashboard',
            )
            if (propose) {
              const unreadPlanned = journal?.plan.filter(path => journal?.reads[path]?.nextOffset !== null) ?? []
              if (unreadPlanned.length) {
                if (++noProgressSteps >= 3) throw new Error('资料清单仍有未读文件，已保留草稿，请核对后继续')
                nextBody = { question: journal!.question, round: Math.min(requestRound + 1, nativeLimit - 1),
                  batchMode, sessionId: this.sessionId, previousResponseId, toolOutputs: nativeCalls.map(call => ({
                    callId: call.callId, output: JSON.stringify({ ok: false, error: '资料清单尚未读完，请沿游标读取后提交', unread: unreadPlanned }),
                  })) }
                continue
              }
              const record = propose
              const args = isUnknownRecord(record.arguments) ? record.arguments : {}
              if (
                record.name === 'propose_dynamic_dashboard' &&
                !toolResults.some((result) => result.name === 'vault_inventory' && result.ok)
              ) {
                const callId = typeof record.callId === 'string' ? record.callId : ''
                if (!callId) throw new Error('native: invalid dynamic dashboard call')
                nextBody = {
                  question: journal?.question ?? input.question,
                  round: Math.min(requestRound + 1, nativeLimit - 1),
                  batchMode,
                  sessionId: this.sessionId,
                  previousResponseId,
                  toolOutputs: [{
                    callId,
                    output:
                      '动态工作台必须先调用 vault_inventory 核实真实结构；这次方案尚未展示。' +
                      '请先取得全库或目标目录的元数据快照，再提交工作台。',
                  }],
                }
                continue
              }
              // 0.7.121：批量清单没读完时，先在同一条 Responses 线程里提醒一次；不再把
              // 方案当成已就绪交给下方常规通道反复打回（那条路每轮都要重发全部上下文）。
              const nativeGate = batchGateDecision(step + 1 >= nativeLimit)
              if (nativeGate === 'pushback') {
                const proposeCallId = typeof record.callId === 'string' ? record.callId : ''
                if (!proposeCallId) throw new Error('native: invalid plan call')
                this.activityStep(`🧭 ${vaultBatchPushbackActivity(this.pendingVaultTask)}`)
                const pushback = vaultBatchPushbackToolOutput(this.pendingVaultTask)
                nextBody = {
                  question: journal?.question ?? input.question,
                  round: Math.min(requestRound + 1, nativeLimit - 1),
                  batchMode,
                  sessionId: this.sessionId,
                  previousResponseId,
                  // Responses 要求同一轮的每个 function_call 都有对应输出。
                  toolOutputs: nativeCalls
                    .filter((item) => typeof item.callId === 'string' && item.callId)
                    .map((item) => ({
                      callId: item.callId as string,
                      output: item === propose
                        ? pushback
                        : '这个调用本轮未执行；请先处理上面的批量清单提醒，仍需要时下一轮重新调用。',
                    })),
                }
                continue
              }
              if (nativeGate === 'pause') {
                await pauseBatch('round-limit')
                return `${batchPauseMarker}\n${batchPauseText()}`
              }
              this.activityStep(
                nativeGate === 'accept_with_unread'
                  ? `📋 已按读完的内容生成方案，等待你确认（清单另有 ${vaultBatchUnread(this.pendingVaultTask).count} 项未读，已在结果里注明）`
                  : '📋 已生成整理方案，等待你确认',
                null,
              )
              const dashboardPlan = record.name === 'propose_dynamic_dashboard'
                ? dynamicDashboardPlanFromToolArguments(args)
                : null
              if (record.name === 'propose_dynamic_dashboard' && !dashboardPlan) {
                throw new Error('native: invalid dynamic dashboard plan')
              }
              const planPayload = dashboardPlan ?? parseVaultOrganizePlanPayload(
                record.name === 'propose_artifact'
                  ? {
                      title: typeof args.planTitle === 'string' ? args.planTitle : '生成成品',
                      summary: typeof args.summary === 'string'
                        ? args.summary
                        : '确认后插件会在本机生成一个新成品，不会覆盖同名文件。',
                      operations: [{
                        type: 'create_artifact',
                        path: args.path,
                        format: args.format,
                        title: args.title,
                        content: args.content,
                        theme: args.theme,
                        template: args.template,
                        style: args.style,
                        presentation: args.presentation,
                        layout: args.layout,
                        htmlDesign: args.htmlDesign,
                        reason: args.reason,
                      }],
                      notes: ['确认后才在本机生成；同名文件存在时停止。'],
                    }
                  : {
                      title: typeof args.title === 'string' ? args.title : '整理方案',
                      summary: typeof args.summary === 'string' ? args.summary : '',
                      operations: Array.isArray(args.operations) ? args.operations : [],
                      notes: Array.isArray(args.notes) ? args.notes : [],
                    }
              )
              if (!planPayload) {
                throw new Error('native: invalid organize plan')
              }
              // 只新建笔记的会直接存好，别再说“点确认后才执行”。
              const savesItself = this.plugin.autoSaveCached() && !this.refusesSaving(input.question, input.resumeQuestion?.goal) &&
                this.plugin.vaultAgent.isNewNotesOnly(planPayload)
              return [
                ...(savesItself ? [] : ['已按核实的结构生成待确认方案，点确认后插件才会执行：']),
                '<<<VAULT_ORGANIZE_PLAN>>>',
                JSON.stringify(planPayload),
                '<<<VAULT_ORGANIZE_PLAN_END>>>',
              ].join('\n')
            }
            const calls: VaultAgentToolCall[] = []
            for (const item of nativeCalls) {
              const record = item
              const name = record.name
              if (
                name !== 'vault_search' &&
                name !== 'list_folder' &&
                name !== 'vault_inventory' &&
                name !== 'read_note'
              ) {
                throw new Error(`native: unsupported tool ${String(name)}`)
              }
              const callId = typeof record.callId === 'string' ? record.callId : ''
              const args =
                record.arguments && typeof record.arguments === 'object' && !Array.isArray(record.arguments)
                  ? (record.arguments as Record<string, unknown>)
                  : {}
              if (!callId) throw new Error('native: missing callId')
              calls.push({ id: callId, name, arguments: args })
            }
            const limitedCalls = limitVaultAgentToolCalls(resolveSceneCalls(calls))
            // Web Search 授权本身不等于 Vault 授权。外部研究任务可以进入原生通道，
            // 但若本轮未开放 Vault，任何本机读取调用都只返回拒绝结果，绝不执行。
            if (!input.vaultAccess && calls.length > 0) {
              const deniedResults: VaultAgentToolResult[] = calls.map((call) => ({
                callId: call.id,
                name: call.name,
                ok: false,
                output:
                  '本轮只授权了外部公开资料搜索，没有开放 Vault 文件读取。' +
                  '请基于公开搜索结果继续生成成品，不要调用本机文件工具。',
              }))
              const merged = appendToolResultsWithinBudget(toolResults, deniedResults)
              toolBudgetExhausted ||= merged.exhausted
              toolResults.length = 0
              toolResults.push(...merged.results)
              if (this.pendingVaultTask?.batch) {
                this.rememberVaultBatchToolResults(this.pendingVaultTask.id, toolResults)
              }
              nextBody = {
                question: journal?.question ?? input.question,
                round: Math.min(requestRound + 1, nativeLimit - 1),
                batchMode,
                sessionId: this.sessionId,
                previousResponseId,
                toolOutputs: deniedResults.map((result) => ({
                  callId: result.callId,
                  output: result.output,
                })),
              }
              continue
            }
            const freshCalls: VaultAgentToolCall[] = []
            const duplicateResults: VaultAgentToolResult[] = []
            for (const call of limitedCalls.executable) {
              const signature = vaultToolCallSignature(call)
              if (seenVaultReadCallSignatures.has(signature)) {
                duplicateResults.push({
                  callId: call.id,
                  name: call.name,
                  ok: false,
                  output:
                    '本轮已经用完全相同的参数执行过这个只读工具。请直接使用之前返回的真实结果继续，' +
                    '不要重复读取；需要下一段时改用新的 offset。',
                })
                continue
              }
              seenVaultReadCallSignatures.add(signature)
              freshCalls.push(call)
            }
            const executed = await this.plugin.vaultAgent.executeCalls(freshCalls, undefined, this.vaultAccess)
            ledger.absorb(executed.results)
            seenByAi.absorb(executed.results)
            noteSeen(seenByAi.deliveredPaths())
            noProgressSteps = executed.results.some(item => item.ok) ? 0 : noProgressSteps + 1
            if (journal && noProgressSteps >= 3) throw new Error('连续三步未能读取新资料，已保留进度。请核对资料路径或说明需要调整的范围')
            executed.results.push(...duplicateResults, ...limitedCalls.deferredResults)
            for (const call of limitedCalls.executable) {
              const result = executed.results.find((item) => item.callId === call.id)
              if (freshCalls.some((fresh) => fresh.id === call.id)) {
                checkpointBatchTool(
                  call,
                  result,
                  executed.sources.filter((source) => source.sourceId === call.id),
                )
              }
              if (!result?.ok) continue
              if (call.name === 'read_note' && typeof call.arguments.path === 'string') {
                const path = call.arguments.path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
                verifiedWritePaths.add(path)
                const stat = this.plugin.vaultFileStat(path)
                if (stat) {
                  updateTask({
                    type: 'read',
                    snapshot: stat,
                    isTarget: path === this.pendingVaultTask?.targetPath,
                  })
                }
                this.activityStep(`📄 读取 ${path.split('/').at(-1) ?? path}`)
              }
              if (call.name === 'vault_search') {
                const hitPaths = executed.sources
                  .filter((source) => source.sourceId === call.id)
                  .map((source) => source.path)
                if (hitPaths.length > 0) updateTask({ type: 'search', candidatePaths: hitPaths })
                const query = typeof call.arguments.query === 'string' ? call.arguments.query : ''
                this.activityStep(
                  `🔍 搜索「${query.slice(0, 24)}」→ ${hitPaths.length} 个相关文件`,
                )
              }
              // list_folder 也算真实探查：必须建立/推进任务，否则「收尾必须出方案」
              // 的结构化纠正因任务不存在而失效（0.7.49 真机 E2E 抓到的缺口：模型
              // 只用 list_folder 摸清结构后，把方案写成文字树而不出确认卡）。
              if (call.name === 'list_folder') {
                updateTask({ type: 'search', candidatePaths: [] })
                const folder =
                  typeof call.arguments.path === 'string' && call.arguments.path.trim()
                    ? call.arguments.path.trim()
                    : 'Vault 根目录'
                this.activityStep(`📁 查看 ${folder}`)
              }
              if (call.name === 'vault_inventory') {
                updateTask({ type: 'search', candidatePaths: [] })
                this.activityStep('🗺️ 建立全库结构快照（只含目录元数据）')
              }
            }
            if (batchMode && this.pendingVaultTask?.batch) await this.persistNow()
            sources.push(...executed.sources)
            const merged = appendToolResultsWithinBudget(toolResults, executed.results)
            toolBudgetExhausted ||= merged.exhausted
            toolResults.length = 0
            toolResults.push(...merged.results)
            if (this.pendingVaultTask?.batch) {
              this.rememberVaultBatchToolResults(this.pendingVaultTask.id, toolResults)
            }
            if (journal) {
              for (const call of freshCalls) {
                const result = executed.results.find(item => item.callId === call.id)
                if (call.name === 'read_note' && result?.ok && typeof call.arguments.path === 'string') {
                  const path = call.arguments.path.replace(/\\/g, '/')
                  // 记读的那一刻是哪一版，不是读完这一批以后的：读后面那篇的工夫它可能又改了。
                  const stat = this.readStats.get(call.id) ?? this.plugin.vaultFileStat(path)
                  if (stat) {
                    const old = journal.snapshots.find(item => item.path === path)
                    if (old && (old.mtime !== stat.mtime || old.size !== stat.size)) {
                      delete journal.reads[path]
                      delete journal.summaries[path]
                      delete seenRanges(journal)[path]
                    }
                    journal.snapshots = journal.snapshots.filter(item => item.path !== path)
                    journal.snapshots.push(stat)
                    recordWorkRead(journal, path, result.output)
                  }
                }
              }
            }
            nextBody = {
              question: journal?.question ?? input.question,
              round: Math.min(requestRound + 1, nativeLimit - 1),
              batchMode,
              sessionId: this.sessionId,
              previousResponseId,
              toolOutputs: executed.results.map((result) => ({
                callId: result.callId,
                output: result.output,
              })),
              ...(toolBudgetExhausted ? { disableTools: true, retryHint: 'budget' } : {}),
            }
            if (journal) {
              journal.nextBody = nextBody
              journal.round = step + 1
              await saveVaultRun(this.app, journal)
            }
            continue
          }
          if (text) {
            const localRetryReason = input.localSkillContext
              ? localSkillAnswerRetryReason(text)
              : undefined
            if (localRetryReason && step + 1 < nativeLimit) {
              nextBody = {
                question: journal?.question ?? input.question,
                round: Math.min(requestRound + 1, nativeLimit - 1),
                batchMode,
                sessionId: this.sessionId,
                previousResponseId,
                toolOutputs: [],
                retryHint: 'local_skill_tool_required',
              }
              continue
            }
            // 整理任务收尾必须有方案或明确缺口：给一次结构化纠正机会，仍不产出则
            // 把文本交给下方共用收尾管线（方案预检/确认卡/任务状态与散文协议同款）。
            const planProbe = extractVaultOrganizePlan(text)
            const needsPlan =
              !planProbe.plan &&
              !deliversDraft(text) &&
              stalledRetries < 2 &&
              (
                // ask_user 只用于正在执行的文件任务。用户刚回答关键问题后，
                // 不能再次口头问“要不要创建”；必须继续到可确认方案。
                Boolean(input.resumeQuestion) ||
                (
                  this.pendingVaultTask !== null &&
                  this.pendingVaultTask.stage !== 'previewed' &&
                  vaultWriteFlowRetryReason(this.pendingVaultTask, 'organize', false, false) !== undefined
                )
              )
            if (needsPlan && step + 1 < nativeLimit) {
              stalledRetries += 1
              nextBody = {
                question: journal?.question ?? input.question,
                round: Math.min(requestRound + 1, nativeLimit - 1),
                batchMode,
                sessionId: this.sessionId,
                previousResponseId,
                toolOutputs: [],
                retryHint: 'stalled',
              }
              continue
            }
            return text
          }
          throw new Error(EMPTY_NATIVE_STEP_MESSAGE)
        }
        // 本地 Skill 经常需要先分页读取入口、manifest、规范和脚本。若最后一次
        // 工具结果刚好占满第 12 步，旧逻辑会直接报 `native: no final text`，尽管
        // 所有读取都已成功。这里额外给一次“禁用所有工具”的收尾机会：只允许
        // 模型基于已返回的真实结果作答，不能借机继续读文件、执行程序或写入。
        if (input.localSkillContext && nextBody && previousResponseId) {
          this.activityCurrent('技能资料已读取，正在整理最终答复…')
          const finalData = await callNativeStep({
              ...nextBody,
              question: journal?.question ?? input.question,
              round: nativeLimit - 1,
              batchMode,
              sessionId: this.sessionId,
              previousResponseId,
              disableTools: true,
              retryHint: 'budget',
              ...nativeLocalSkillRequest,
          })
          const finalCalls = Array.isArray(finalData.toolCalls)
            ? finalData.toolCalls.filter(isUnknownRecord)
            : []
          if (finalCalls.length > 0) {
            throw new Error('native: local Skill requested tools after finalization')
          }
          const finalText = typeof finalData.text === 'string' ? finalData.text.trim() : ''
          if (finalText) return finalText
        }
        if (batchMode && this.pendingVaultTask?.batch) {
          await pauseBatch(toolBudgetExhausted ? 'tool-budget' : 'round-limit')
          return `${batchPauseMarker}\n${batchPauseText()}`
        }
        throw new Error('native: no final text')
      } catch (error) {
        if (isAbortError(error) || input.signal?.aborted) throw error
        if (recoverableNative) throw new Error(friendlyErrorMessage(error instanceof Error ? error.message : String(error)))
        // 本地 Skill 已进入原生工具通道后，失败必须如实结束；不能静默掉回
        // 没有 read_skill_file/propose_skill_action 的散文兼容通道，再声称“无工具”。
        if (input.localSkillContext) throw error
        // 静默回退散文协议；已获得的工具结果保留在 toolResults 里继续可用。
        nativeChannelFailed = true
        return null
      }
    }
    if (nativeFastPath) {
      pendingNativeText = await runNativeChannel()
      if (pendingNativeText?.startsWith(batchPauseMarker)) {
        return {
          text: pendingNativeText.slice(batchPauseMarker.length).trim(),
          sources,
          localSkillRunIds,
        }
      }
    }
    let streamedSceneText = ''
    /** 没连上返回 false，由调用处改用一次性请求；业务错误直接抛给用户。 */
    const streamSceneRound = async (
      request: NonNullable<Parameters<ChatView['sendStreaming']>[7]>,
    ): Promise<boolean> => {
      let streamed: Awaited<ReturnType<ChatView['sendStreaming']>>
      try {
        streamed = await this.sendStreaming(
          input.noteContext, input.authorizedContent, undefined, undefined, [], false, false,
          request, undefined, contextModeNow(), input.signal,
          // 只搜过、还没读正文就写的长回答也会被退回，同样先不显示。
          searchFirst() && !snippetNudged && !mutationAsk && !deniesNotes(input.question) &&
            ledger.usedSearch() && !ledger.deliveredAnything(),
        )
      } catch (error) {
        if (isAbortError(error) || input.signal?.aborted) throw error
        if (error instanceof Error && error.message === 'empty stream') {
          streamedSceneText = ''
          return true
        }
        // 只有根本没连上才换一次性请求；已经开始收回答再断，自动重发会重复生成。
        if (isChatConnectionFailure(error)) return false
        throw new Error('网络在回答途中断开了，这条没有收完整。请重新发送一次。')
      }
      if (streamed.kind === 'bizError') throw new Error(streamed.message)
      streamedSceneText = streamed.text
      return true
    }
    const turnId = uid()
    for (let round = 0; round < maxRounds; round++) {
      throwIfAborted(input.signal)
      if (round > 0) {
        // 纠正原因对用户可见：让"为什么又跑了一轮"不再是黑盒(0.7.53)。
        if (pendingRetryReason) {
          this.activityStep(
            `🧭 ${
              pendingRetryReason === 'empty_response'
                ? '上一轮没有内容，要求重新回答'
                : pendingRetryReason === 'missing_tool_use'
                  ? '要求 AI 实际调用本机工具，不接受口头承诺'
                  : pendingRetryReason === 'invalid_plan'
                    ? '方案未过本机检查，要求重新核对生成'
                    : pendingRetryReason === 'unexpected_plan'
                      ? '本轮只读，已退回越界的写入方案'
                      : pendingRetryReason === 'batch_unread_remaining'
                        ? vaultBatchPushbackActivity(this.pendingVaultTask)
                      : pendingRetryReason === 'deferred_answer'
                        ? batchMode && this.pendingVaultTask?.stage === 'source_read'
                          ? '已读取来源，要求继续批读或生成综合方案'
                          : this.retryReminder ? '接着改刚才那份，让 AI 就在这里改' : '拒绝「稍后处理」，要求当场完成'
                        : pendingRetryReason === 'stalled_write_flow'
                          ? '改档案必须先读原文，已退回重做'
                          : pendingRetryReason === 'scene_unread'
                            ? '还没读到那份文件，让 AI 先读再答'
                          : '要求补齐缺失信息后再收尾'
            }`,
            `${batchMode ? '批量任务 ' : ''}第 ${round + 1}/${maxRounds} 轮 · ${continuationActivity}`,
          )
        } else {
          this.activityCurrent(`${batchMode ? '批量任务 ' : ''}第 ${round + 1}/${maxRounds} 轮 · ${continuationActivity}`)
        }
      }
      // 只有走对话接口的这一轮才把这些结果发出去；文件引擎的纠正轮只回失败原因，不带正文。
      if (pendingNativeText === null && !(journal && nativeState.receipt)) {
        seenByAi.absorb(toolResults)
        seenByAi.addRequest({ noteContext: input.noteContext, authorizedContent: input.authorizedContent })
        noteSeen(seenByAi.deliveredPaths())
      }
      const vaultAgentRequest = {
        enabled: true as const,
        vaultAccess: input.vaultAccess,
        intent,
        round,
        batchMode,
        canRequestTools: round < maxRounds - 1 && !toolBudgetExhausted,
        retryReason: pendingRetryReason,
        toolResults,
        scene: chatSceneRequest,
        // 同一问的几步带同一个编号，后端合起来算一问；批量任务照旧按步算。
        ...(input.scene && !batchMode ? { turnId } : {}),
        // v0.7.35+：跨轮任务状态只传目标与阶段元数据；正文和片段绝不进请求。
        // 普通问答读完一份就够了：带上进度，后端会说成“目标档案还没读”，AI 就会再去搜一轮。
        pendingTask: this.pendingVaultTask && !(input.scene && !batchMode && !taskContinuation &&
          this.pendingVaultTask.intent !== 'organize' && !this.pendingVaultTask.batch)
          ? {
              goal: this.pendingVaultTask.goal,
              stage: this.pendingVaultTask.stage,
              targetFilename: this.pendingVaultTask.targetPath?.split('/').at(-1),
              candidateFilenames: this.pendingVaultTask.candidatePaths
                .map((path) => path.split('/').at(-1) ?? path)
                .slice(0, 8),
              batchCheckpoint: batchCheckpointForApi(),
            }
          : undefined,
      }
      if (round === 0 && input.forceCloudToolsTurn) {
        this.activityStep('☁️ 已确认创建跟进任务，直接写入任务清单', '正在创建跟进任务…')
        const data = await this.postChat({
          method: 'POST',
          signal: input.signal,
          body: {
            messages: this.messagesForApi(),
            sessionId: this.sessionId,
            localPathContext: this.localPathContext(),
            stream: false,
            noteContext: input.noteContext,
            authorizedContent: input.authorizedContent,
            noteEdit: input.noteEdit,
            noteImageIntent: input.noteImageIntent,
            vaultAgent: { ...vaultAgentRequest, cloudToolsTurn: true },
            contextMode: contextModeNow(),
          },
        })
        const cloudText = typeof data.text === 'string' ? data.text.trim() : ''
        if (!cloudText) throw new Error('云端任务写入没有返回内容，请重试')
        const successfulWriteTools = Array.isArray(data.successfulWriteTools)
          ? (data.successfulWriteTools as unknown[]).filter(
              (name): name is string => typeof name === 'string',
            )
          : []
        if (!successfulWriteTools.includes('addTask')) {
          this.activityStep('⚠️ 跟进任务没有真正保存，已拦下', null)
          return {
            text: `${cloudText}\n\n> ⚠️ **跟进任务没有真正保存。** 请点击上一步的任务按钮重试。`,
            sources,
            localSkillRunIds,
          }
        }
        this.activityStep('✅ 跟进任务已写入', null)
        return {
          text: cloudText,
          sources,
          localSkillRunIds,
          successfulCloudWriteTools: successfulWriteTools,
        }
      }
      if (pendingNativeText !== null) {
        // 原生通道已拿到最终文本：跳过本轮模型调用，直接进入共用收尾管线。
        lastText = pendingNativeText
        pendingNativeText = null
      } else if (journal && nativeState.receipt) {
        if (++nativeCorrections > 2) throw new Error('本次方案尚未通过核验，资料与草稿已保存。请说明需要调整的部分后继续')
        journal.nextBody = { question: journal.question, round: Math.min(nativeState.receipt.round + 1, 119),
          batchMode, sessionId: this.sessionId, previousResponseId: nativeState.receipt.responseId,
          toolOutputs: nativeState.receipt.calls.map(call => ({ callId: String(call.callId), output: JSON.stringify({
            ok: false, error: pendingRetryReason ?? '需要先核验目标原文后重新提交方案',
            detail: toolResults.filter(result => !result.ok).slice(-2).map(result => result.output),
          }) })), ...(needsReading ? {} : { retryHint: 'stalled' }) }
        // 催“直接交方案”时网站会收起读取工具；让它接着读，就不能这样催。
        needsReading = false
        journal.pending = undefined
        journal.round += 1
        await saveVaultRun(this.app, journal)
        lastText = await runNativeChannel() ?? ''
      } else if (round === 0 && intent === 'auto') {
        const streamed = await this.sendStreaming(
          input.noteContext,
          input.authorizedContent,
          input.localSkill,
          input.vaultSearch,
          [],
          input.noteEdit,
          input.noteImageIntent,
          vaultAgentRequest,
          undefined,
          contextModeNow(),
          input.signal,
          // 还没找笔记就写的初稿会被退回重来，先不显示，免得写了一半又消失。
          searchFirst() && !mutationAsk && worthSecondLook(input.question, ''),
        ).catch((error: unknown) => {
          // AI 偶尔回一个空回答：下面会自动再问一次，不把“empty stream”丢给用户。
          if (input.scene && error instanceof Error && error.message === 'empty stream') return { kind: 'text' as const, text: '' }
          throw error
        })
        if (streamed.kind === 'bizError') throw new Error(streamed.message)
        lastText = streamed.text
      } else if (input.scene && await streamSceneRound(vaultAgentRequest)) {
        // 读完文件后的回答也边写边显示，不让用户对着空白等。
        lastText = streamedSceneText
      } else {
        const data = await this.postChat({
          method: 'POST',
          signal: input.signal,
          body: {
            messages: this.messagesForApi(),
            sessionId: this.sessionId,
            localPathContext: this.localPathContext(),
            stream: false,
            noteContext: input.noteContext,
            authorizedContent: input.authorizedContent,
            vaultSearch: input.vaultSearch,
            noteEdit: input.noteEdit,
            noteImageIntent: input.noteImageIntent,
            localSkill: input.localSkill,
            vaultAgent: vaultAgentRequest,
            contextMode: contextModeNow(),
          },
        })
        lastText = typeof data.text === 'string' ? data.text : ''
      }
      if (input.scene) {
        lastText = completeBareSceneRead(normalizeVaultMarkers(searchFirst() ? withoutChannelMarks(input.question, lastText) : lastText))
        if (isBlankAnswer(lastText, input.question)) lastText = ''
      }
      if (!lastText.trim()) {
        // 空回答最多自动再问两次：模型偶尔会连着空十几秒，第二次先等一下；还是空的就请用户重问，不一轮轮白跑。
        if (input.scene) {
          const next = afterEmptyAnswer(++emptyStreak)
          if (!next.retry || round >= maxRounds - 1) throw new Error('AI 这次没有回答出来，请再问一次')
          for (let waited = 0; waited < next.waitMs; waited += 250) {
            await new Promise((resolve) => window.setTimeout(resolve, 250))
            throwIfAborted(input.signal)
          }
        }
        if (round >= maxRounds - 1) {
          throw new Error('Vault 工具循环连续没有返回可见内容，请重试')
        }
        pendingRetryReason = 'empty_response'
        continue
      }
      emptyStreak = 0
      this.retryReminder = ''

      // v0.7.35+：首轮不挂云端写工具（换回 Luna 完整推理）。Luna 判断本轮是
      // 任务/CRM 云端写入时单独输出标记，插件补一轮挂上工具执行——判断轮全
      // 推理、执行轮零推理，两边都拿到各自需要的能力。
      // 0.7.61：round 0 一律认云端标记，不再要求 intent==='auto'。实测(一条龙技能
      // E2E)：创建档案后用户说「继续」进入 CRM 登记，续跑轮继承 organize 意图，
      // 旧门禁把标记当普通文字→强制要 Vault 方案→模型在本地瞎搜「CRM」直到撞
      // 轮次上限。标记本身就是模型对「本轮目的=云端写入」的判断，与意图来源无关。
      if (
        searchFirst() && isCloudToolsTurnRequest(lastText) &&
        namedNoteToEdit(input.question, this.app.vault.getMarkdownFiles().map((file) => file.basename))
      ) {
        // 他说的就是库里那篇笔记，不是云端任务或客户管理。文件引擎用不了时，退回常规通道去读那篇，也不写云端。
        if (!nativeAvailable || nativeChannelFailed) {
          if (round >= maxRounds - 1) throw new Error('这次没改成那篇笔记，什么都没有写入。请再说一次，或者先打开那篇笔记再说')
          pendingRetryReason = 'missing_tool_use'
          continue
        }
        lastText = VAULT_NATIVE_TURN_MARKER
        editsNamedNote = true
      }
      if (isCloudToolsTurnRequest(lastText)) {
        const requiredSourceReads = requiredVaultReadsBeforeCloudTurn(input.question)
        const completedSourceReads = completedVaultReadCount(toolResults)
        if (requiredSourceReads > completedSourceReads) {
          pendingRetryReason = 'missing_tool_use'
          this.activityStep(
            `📚 CRM 同步依赖本地档案，先读取正文（${completedSourceReads}/${requiredSourceReads}）`,
            '正在读取客户档案正文…',
          )
          continue
        }
        this.activityStep('☁️ 判定为云端写入（任务清单 / 客户管理）', '正在执行云端写入…')
        const data = await this.postChat({
          method: 'POST',
          signal: input.signal,
          body: {
            messages: this.messagesForApi(),
            sessionId: this.sessionId,
            localPathContext: this.localPathContext(),
            stream: false,
            noteContext: input.noteContext,
            authorizedContent: input.authorizedContent,
            noteEdit: input.noteEdit,
            noteImageIntent: input.noteImageIntent,
            localSkill: input.localSkill,
            vaultAgent: { ...vaultAgentRequest, cloudToolsTurn: true },
            contextMode: contextModeNow(),
          },
        })
        const cloudText = typeof data.text === 'string' ? data.text.trim() : ''
        if (!cloudText) throw new Error('云端工具轮没有返回内容，请重试')
        // 0.7.59：只有服务端确认真的执行过写入工具，才算成功。此前仅凭「有文字返回」
        // 就显示「✅ 云端写入轮完成」，模型嘴上说「已登记在 CRM 里」却一个工具都没调时，
        // 用户以为客户录进去了、实际数据库里没有（Alina 2026-08-19 报障）。
        const successfulWriteTools = Array.isArray(data.successfulWriteTools)
          ? (data.successfulWriteTools as unknown[]).filter(
              (name): name is string => typeof name === 'string',
            )
          : []
        if (successfulWriteTools.length === 0) {
          this.activityStep('⚠️ 本轮没有真正写入，已拦下', null)
          return {
            text:
              `${cloudText}\n\n> ⚠️ **这一步没有真正保存。** 插件检查到本轮没有实际写入任务清单或客户管理。` +
              `请把要记的信息再说一次（客户称呼、渠道来源、加微信日期、精准度、意向产品），或到 AI霖子网页版手动录入确认。`,
            sources,
            localSkillRunIds,
          }
        }
        this.activityStep(`✅ 云端写入完成（${successfulWriteTools.length} 项）`, null)
        return {
          text: cloudText,
          sources,
          localSkillRunIds,
          successfulCloudWriteTools: successfulWriteTools,
        }
      }

      if (
        input.localSkill?.name === CONSULTATION_WORKFLOW_SKILL_NAME &&
        extractConsultationBriefAction(lastText).requested
      ) {
        return { text: lastText, sources, localSkillRunIds }
      }

      // “只读当前/指定文件”的 Skill 已被本机收窄为无 Vault 搜索权限。
      // 模型若仍输出切换原生文件引擎的标记，不能把标记展示给用户，更不能
      // 进入那个不携带 Skill 权限上下文的通道；要求它在现有材料内重做。
      if (!nativeAvailable && isVaultNativeTurnRequest(lastText)) {
        if (round >= maxRounds - 1) {
          throw new Error('Skill 仍试图扩大读取范围，已被本机停止。请在创建 Skill 时进一步缩小输入。')
        }
        pendingRetryReason = 'missing_tool_use'
        continue
      }

      // 0.7.52：模型自主切换文件操作引擎——词表判不准的最终解。round 0 的 auto
      // 判断轮（全推理）认定本句要动文件时输出标记，插件立即转入原生引擎；
      // 引擎失败则回到散文协议并强制工具纠正，绝不接受口头承诺。
      // 接着改刚存好的稿子，AI 一个字没答就要转去文件通道（那边看不到前面聊了什么，只会反问“把原文贴过来”）：
      // 先让它在聊天里改一次，它还要转就照转。已经给了回答的一律照它的回答来，不催。
      if (
        !draftNudged && !editsNamedNote && !mutationAsk && intent === 'auto' && !input.localSkill && round < maxRounds - 2 &&
        isVaultNativeTurnRequest(lastText) && editsDraftInChat(input.question) && this.justWroteDraft()
      ) {
        draftNudged = true
        this.retryReminder = HAND_IN_REMINDER
        pendingRetryReason = 'deferred_answer'
        continue
      }
      if (
        nativeAvailable &&
        (round === 0 || editsNamedNote || draftNudged) &&
        intent === 'auto' &&
        !nativeChannelFailed &&
        isVaultNativeTurnRequest(lastText)
      ) {
        this.activityStep('🔁 AI 判定要动文件，切换文件操作引擎', '文件操作引擎启动…')
        // 模型自主切换标记的含义就是“最终目的需要动文件”。同步升级客户端
        // intent，确保引擎随后若只用文字追问/确认，会被结构化纠正为 ask_user
        // 或 propose_organize_plan，而不是把普通文字当成合法终态。
        intent = 'organize'
        const nativeText = await runNativeChannel()
        if (nativeText !== null) {
          lastText = nativeText
        } else {
          this.activityStep('↩️ 文件引擎未完成，回到常规通道继续', null)
          pendingRetryReason = 'missing_tool_use'
          continue
        }
      }
      // 模型偶尔会在解释文字后再附内部路由标记，导致它超过“纯标记”长度门禁。
      // 即便本轮不切换通道，内部协议也绝不能出现在用户可见回复里。
      lastText = stripVaultInternalTurnMarkers(lastText)
      if (input.scene) lastText = completeBareSceneRead(resolveSceneRefsInPlanText(lastText, sceneFiles))
      const toolRequest = extractVaultToolCalls(lastText)
      if (lastText.includes('<<<AI_LINZI_ASK_USER>>>')) {
        return { text: lastText, sources, localSkillRunIds }
      }
      if (toolRequest.invalid) throw new Error('AI 返回的 Vault 工具请求格式不安全，请重试')
      if (toolRequest.calls.length === 0) {
        const localSkillRetry = input.localSkillContext
          ? localSkillAnswerRetryReason(lastText)
          : undefined
        if (localSkillRetry) {
          if (round >= maxRounds - 1) {
            throw new Error(
              localSkillRetry === 'missing_tool_use'
                ? 'AI 连续错误声称没有本地 Skill 工具，已停止这次任务；请重试'
                : 'AI 只说明了接下来会做什么，却没有真正推进本地 Skill；请重试',
            )
          }
          pendingRetryReason = localSkillRetry
          continue
        }
        const plan = extractVaultOrganizePlan(lastText)
        if (plan.invalid) {
          if (round >= maxRounds - 1) {
            throw new Error('AI 没有在安全轮次内生成可执行的 Vault 方案，请缩小范围后重试')
          }
          pendingRetryReason = 'invalid_plan'
          continue
        }
        // 批量任务不应在清单尚未读完时草率交“综合结果”或写入方案：未读/读到一半的
        // 判定只看本机游标与文件指纹，不相信模型说了“全部完成”。但清单来自搜索和
        // 列目录的全部命中，常混有与任务无关的文件——0.7.121 起只提醒有限次，之后
        // 放行并如实披露未读文件，绝不再无限打回同一份方案（decideVaultBatchGate）。
        const batchGateResult = journal?.plan.length
          ? 'accept' : batchGateDecision(round >= maxRounds - 1)
        if (batchGateResult === 'pause') {
          await pauseBatch('round-limit')
          return { text: batchPauseText(), sources, localSkillRunIds }
        }
        if (batchGateResult === 'pushback') {
          pendingRetryReason = 'batch_unread_remaining'
          continue
        }
        // create-note Skill 的服务端兼容协议会返回 <<<新建笔记>>> 确认卡。
        // organize 安全循环不能把这个合法终态当成“没有实际调用工具”继续空转；
        // 如果同一回复也有更严格的 Vault 变更集，则优先走变更集预检，避免双确认卡。
        // 只有没有变更集时，才由兼容确认卡接管（仍只新建、不覆盖）。
        if (
          (input.localSkill?.output === 'create-note'
            ? extractCreateNoteBlocks(lastText, this.readsDraftMarks()).blocks.length > 0
            : intent === 'organize' && deliversDraft(lastText)) &&
          !plan.plan
        ) {
          if (this.plugin.autoSaveCached() && !batchMode) {
            // 稿子交了，这件事就做完了：不然下一句“继续”会把同一份再交一遍、再存一遍。
            if (this.pendingVaultTask) this.vaultBatchToolResults.delete(this.pendingVaultTask.id)
            this.pendingVaultTask = null
            if (journal) { journal.finished = true; journal.pending = undefined; journal.nextBody = undefined; await saveVaultRun(this.app, journal) }
          }
          return { text: withBatchUnreadDisclosure(lastText), sources, localSkillRunIds }
        }
        if (input.intent === 'answer' && plan.plan) {
          if (round >= maxRounds - 1) {
            if (plan.cleanText.trim()) {
              return { text: plan.cleanText.trim(), sources, localSkillRunIds }
            }
            throw new Error('AI 没有在安全轮次内遵守只读要求，请重试')
          }
          pendingRetryReason = 'unexpected_plan'
          continue
        }
        // 模型产出方案即视为写入流程，intent 单向升级（用户明确只读除外，下面拦截）。
        if (plan.plan) {
          intent = upgradeVaultIntent(intent, {
            question: input.question,
            sawPlan: true,
            pendingTask: this.pendingVaultTask,
          })
        }
        if (
          input.intent === 'auto' &&
          plan.plan &&
          (isVaultMutationExplicitlyDenied(input.question) ||
            (plan.plan.operations.some((operation) => operation.type === 'trash_note') &&
              !isExplicitVaultTrashIntent(input.question)))
        ) {
          if (round >= maxRounds - 1) {
            if (plan.cleanText.trim()) {
              return { text: plan.cleanText.trim(), sources, localSkillRunIds }
            }
            throw new Error('AI 没有遵守本轮只读或删除授权边界，请重试')
          }
          pendingRetryReason = 'unexpected_plan'
          continue
        }
        const noReadRequiredCreationPlan =
          Boolean(plan.plan?.operations.length) &&
          plan.plan!.operations.every(
            (operation) =>
              operation.type === 'create_note' ||
              operation.type === 'create_folder' ||
              operation.type === 'create_artifact',
          )
        // 明确的 Vault 文件检索/修改任务至少必须有一条本机工具结果。由当前对话或
        // 已锁定当前笔记直接生成新成品时不强迫空搜 Vault；Luna 需要其他资料时会自行检索。
        // “我现在扫描”或直接猜出的方案都只是口头承诺/幻觉，绝不能结束本轮。
        if (
          input.vaultAccess &&
          toolResults.length === 0 &&
          !noReadRequiredCreationPlan &&
          !deliversDraft(lastText) &&
          (input.intent !== 'auto' || Boolean(plan.plan) || mutationAsk)
        ) {
          if (round >= maxRounds - 1) {
            throw new Error('AI 没有实际调用 Vault 工具，已停止这次任务；请重试')
          }
          pendingRetryReason = 'missing_tool_use'
          // 没读就要整篇改：打回时得让它能读，不然只会一直交不上来。
          needsReading = this.plugin.autoSaveCached() && (plan.plan?.operations ?? []).some((operation) =>
            operation.type === 'replace_note' && !seenByAi.isFullyRead(operation.path))
          continue
        }
        const writeOperations = (plan.plan?.operations ?? []).filter(
          (operation): operation is Extract<VaultOrganizePlan['operations'][number], {
            type: 'append_note' | 'replace_note' | 'update_note'
          }> =>
            operation.type === 'append_note' ||
            operation.type === 'replace_note' ||
            operation.type === 'update_note',
        )
        const unverifiedWriteOperations = writeOperations
          .filter((operation) => !verifiedWritePaths.has(operation.path))
          .slice(0, VAULT_AGENT_MAX_CALLS_PER_ROUND)
        if (unverifiedWriteOperations.length > 0) {
          // 模型不能仅凭搜索片段批量修改现有档案。客户端按准确目标分批做只读核验，
          // 全部目标都锁定后才展示一个变更集确认卡。
          const verification = await this.plugin.vaultAgent.executeReadCalls(
            unverifiedWriteOperations.map((operation, index) => ({
              id: `verify-write-target-${round}-${index + 1}`,
              name: 'read_note' as const,
              arguments: { path: operation.path, offset: 0, maxChars: 16_000 },
            })),
            this.vaultAccess,
          )
          appendToolResults(verification.results)
          sources.push(...verification.sources)
          for (const [index, operation] of unverifiedWriteOperations.entries()) {
            if (!verification.results[index]?.ok) continue
            verifiedWritePaths.add(operation.path)
            const stat = this.plugin.vaultFileStat(operation.path)
            if (stat) updateTask({ type: 'read', snapshot: stat, isTarget: true })
            this.activityStep(`🔎 核对目标档案原文：${operation.path.split('/').at(-1)}`)
          }
          pendingRetryReason = undefined
          // 只列过目录、没读过就要整篇改：这次打回也得让它能读。
          needsReading = this.plugin.autoSaveCached() && unverifiedWriteOperations.some((operation) =>
            operation.type === 'replace_note' && !seenByAi.isFullyRead(operation.path))
          continue
        }
        const rewritten = this.plugin.autoSaveCached()
          ? writeOperations.find((operation) => operation.type === 'replace_note' &&
              seenVersion.has(normalizeScenePath(operation.path)) && seenVersion.get(normalizeScenePath(operation.path)) !== versionOf(normalizeScenePath(operation.path)))
          : undefined
        // 写好的那一版照样给他看，只是对不上现在的原文，卡片上不给确认。
        const staleWrite = rewritten ? normalizeScenePath(rewritten.path) : undefined
        if (staleWrite) {
          const { cleanText } = plan
          lastText = lastText.replace(cleanText, '').trim()
          lastText = `《${sceneFileTitle(staleWrite)}》在 AI 读的时候又改过，这次没有动它。再发一次，就按最新的内容来改；下面是刚写好的这一版，可以先看。\n${lastText}`
          this.activityStep('⚠️ 原文在中途又改过，没有动它', null)
        }
        // 整篇改写前必须真的读完整篇：只看过开头就整篇写回去，后面的内容会被丢掉。
        const halfRead = this.plugin.autoSaveCached() && !staleWrite
          ? writeOperations.find((operation) => operation.type === 'replace_note' &&
              !seenByAi.isFullyRead(operation.path))
          : undefined
        if (halfRead) {
          if (round >= maxRounds - 1) {
            throw new Error(`《${sceneFileTitle(halfRead.path)}》太长，AI 没有读完，没有动它。可以说清楚要改哪一段，再发一次。`)
          }
          toolResults.push({
            callId: `preflight-half-read-${round + 1}`,
            name: 'read_note',
            ok: false,
            output: `${halfRead.path} 还没有从头读到尾，不能整篇改写。先用 read_note 按 nextOffset 把剩下的读完；只改几处就改用 update_note，不用整篇重写。`,
          })
          this.activityStep(`🔎 先读完再改：${sceneFileTitle(halfRead.path)}`, null)
          pendingRetryReason = 'invalid_plan'
          needsReading = true
          continue
        }
        if (plan.plan) {
          const slideCountProblem = plan.plan.operations.length === 1 &&
            plan.plan.operations[0].type === 'create_artifact'
            ? presentationSlideCountProblem(input.question, plan.plan.operations[0])
            : undefined
          if (slideCountProblem) {
            if (round >= maxRounds - 1) {
              throw new Error(`PPT 页数仍不符合用户要求：${slideCountProblem}`)
            }
            toolResults.push({
              callId: `preflight-presentation-count-${round + 1}`,
              name: 'read_note',
              ok: false,
              output: slideCountProblem,
            })
            this.activityStep('🧭 PPT 页数与要求不一致，已要求 AI 重新生成', null)
            pendingRetryReason = 'invalid_plan'
            continue
          }
          const contentProblem = plan.plan.operations.length === 1 &&
            plan.plan.operations[0].type === 'create_artifact'
            ? presentationContentProblem(plan.plan.operations[0])
            : undefined
          if (contentProblem) {
            if (round >= maxRounds - 1) {
              throw new Error(`PPT 内容仍不足以交付：${contentProblem}`)
            }
            toolResults.push({
              callId: `preflight-presentation-content-${round + 1}`,
              name: 'read_note',
              ok: false,
              output: contentProblem,
            })
            this.activityStep(`🧩 ${contentProblem}`, null)
            pendingRetryReason = 'invalid_plan'
            continue
          }
          if (!staleWrite) try {
            const newNotes = this.plugin.autoSaveCached() && this.plugin.vaultAgent.isNewNotesOnly(plan.plan)
            // 同名不打回：存的时候会另起名字，绝不盖掉原来的。
            const checked = newNotes ? this.plugin.vaultAgent.withFreeNames(plan.plan) : plan.plan
            await this.plugin.vaultAgent.preflightPlan(checked, input.localSkillContext, this.vaultAccess)
            this.activityStep(
              newNotes ? '📋 稿子写好了' : batchGateResult === 'accept_with_unread'
                ? `📋 已按读完的内容生成方案，等待你确认（清单另有 ${vaultBatchUnread(this.pendingVaultTask).count} 项未读，已在结果里注明）`
                : '📋 已生成整理方案，等待你确认',
              null,
            )
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            if (round >= maxRounds - 1) {
              throw new Error(`方案未通过本机预检：${message}`)
            }
            toolResults.push({
              callId: `preflight-write-plan-${round + 1}`,
              name: 'read_note',
              ok: false,
              output:
                `方案未通过本机预检：${message}。` +
                '请先用 list_folder/vault_search/read_note 核对真实路径、现状与目标原文，' +
                '再重新生成方案；不要原样重复上一份方案。',
            })
            pendingRetryReason = 'invalid_plan'
            continue
          }
        }
        if (intent === 'organize' && !plan.plan) {
          // 阶段 A：写入流程的结构化判定优先于文字匹配。已搜到目标却没读原文
          // 就收尾 → stalled_write_flow；完全没动工具 → missing_tool_use。
          // 官方 create-note/create-artifact Skill 会由客户端先读固定规则、
          // 用户模板与真实目录。这些 toolResults 就是本轮的真实工具证据；
          // 模型若仍只输出“我准备好了”，应强制它基于已读内容交付方案卡，
          // 不能反向误报“没有调用工具”并重复扫描。
          const hasPreloadedCreateSkillEvidence =
            toolResults.length > 0 &&
            (input.localSkill?.output === 'create-note' ||
              input.localSkill?.output === 'create-artifact')
          const structuredStall = vaultWriteFlowRetryReason(
            this.pendingVaultTask,
            intent,
            false,
            false,
          )
          // 先保留任务状态机给出的真实失败原因。只有结构化门禁已经满足、
          // 但模型仍停在“接下来会做”时，才把它判为 deferred_answer。
          const stalled = structuredStall ??
            (hasPreloadedCreateSkillEvidence ? 'deferred_answer' : undefined)
          if (round >= maxRounds - 1) {
            throw new Error(
              '这次没做成：AI 没能在安全轮次内给出可确认的整理方案。' +
                '请检查活动记录里的未读或失败文件，再重试；批量任务可以按时间或文件夹拆分。',
            )
          }
          pendingRetryReason = stalled ?? pendingRetryReason
          continue
        }
        // 把自己盘算下一步的英文漏进回答的：重来一次，再犯就只留前面写给用户的话。
        const cleaned = input.scene && !plan.plan ? withoutLeakedThought(input.question, lastText) : undefined
        if (cleaned !== undefined) {
          if (!leakReminded && round < maxRounds - 1) {
            leakReminded = true
            pendingRetryReason = 'deferred_answer'
            continue
          }
          if (!cleaned) throw new Error('AI 这次没有写出内容，请再发一次')
          lastText = cleaned
        }
        if (intent === 'answer' || intent === 'auto') {
          // 只说“我先看一下”就停下的：整段都是这句最多提醒两次，只是收尾这样说提醒一次。
          // 上一问在库里找到过资料，这一问却一份都没查。
          const foundBefore = Boolean(sceneRequest?.foundElsewhere || sceneRequest?.alsoElsewhere)
          const errandLimit = !input.scene ? 0
            : isOnlyFileErrand(lastText) ? 2
            : endsWithFileErrand(lastText) || isPromisedListOnly(lastText) ||
              (foundBefore && toolResults.length === 0 && asksUserForContent(lastText)) ||
              (searchFirst() && !delivered(lastText) && stopsAtNextStep(lastText)) ? 1 : 0
          // 写东西、问自己的事，却一次都没去库里找：让 AI 再判断一次，只问一次。
          const secondLook = searchFirst() && !lookupNudged && !delivered(lastText) && !mutationAsk && !plan.plan && !taskContinuation &&
            toolResults.length === 0 && !ledger.deliveredAnything() && round < maxRounds - 2 &&
            worthSecondLook(input.question, lastText)
          if (secondLook) {
            lookupNudged = true
            pendingRetryReason = 'search_first'
            continue
          }
          // 稿子已经完整交了的，只看标记外面说的话有没有谎报：稿子里的“我先……再给你”不是 AI 在推脱，标记上的“新建笔记”也不是它说自己写过文件。
          const handedIn = deliversDraft(lastText)
          const spoken = handedIn ? extractCreateNoteBlocks(lastText, this.readsDraftMarks()).cleanText : lastText
          const flagged =
            // 他说了不看笔记，AI 如实回一句“没有读取你的笔记”，不算说错。
            vaultAutoAnswerRetryReason(
              searchFirst() && !mutationAsk && deniesNotes(input.question) ? withoutHonestDenial(spoken) : spoken,
              toolResults.length > 0,
            ) ?? (handedIn ? undefined : vaultAnswerRetryReason(input.question, lastText) ??
            (errandReminders < errandLimit && round < maxRounds - 1 ? 'deferred_answer' as const : undefined))
          if (errandLimit > 0 && flagged === 'deferred_answer') errandReminders += 1
          // AI 老实说“没看到这部分内容”的，催过两次还是这样就照原话给用户看，不再重试到报错。
          // “我先统计一下”这类只许诺不做的、以及改文件的任务都不放松。
          const deferredEnough = Boolean(input.scene) && !mutationAsk && !batchMode && !taskContinuation &&
            flagged === 'deferred_answer' && deferredReminders >= 2 && admitsMissingContent(lastText)
          if (flagged === 'deferred_answer') deferredReminders += 1
          // “一共讲了哪几件事”只提醒一次，再问也是同一个答案，反复重试只会白等、最后报错。
          // 明确在数东西的、或者始终没给数字的不放松，仍然报错，不能让空回答当成统计结果。
          const retryReason = flagged === 'missing_count' && countReminded &&
            !isExplicitCountQuestion(input.question) && answerHasNumber(lastText)
            ? undefined
            : deferredEnough ? undefined : flagged
          if (retryReason === 'missing_count') countReminded = true
          // 只是没读却说读过：提醒一次就够，再犯就如实标明，不让它反复重试。
          sceneClaimUnfixed = Boolean(
            input.scene && !mutationAsk && retryReason === 'missing_tool_use' && sceneReminded,
          )
          if (retryReason && !sceneClaimUnfixed) {
            if (input.scene && retryReason === 'missing_tool_use') sceneReminded = true
            if (round >= maxRounds - 1) {
              throw new Error(
                retryReason === 'deferred_answer'
                  ? '这次没做成：AI 一直说「接下来去读/去写」，但始终没真的动文件。' +
                    '请把目标说得更具体（点名文件夹或文件名），或者分两步——先让它找到文件，再让它写。'
                  : retryReason === 'missing_count'
                    ? 'AI 没有在安全轮次内给出明确数量或可信的不足说明，请重试'
                    : retryReason === 'missing_tool_use'
                      ? 'AI 没有实际调用 Vault 工具，请重试'
                      : retryReason === 'empty_response'
                        ? 'AI 没有返回可见内容，请重试'
                        : retryReason === 'unexpected_plan'
                          ? 'AI 没有遵守本轮只读要求，请重试'
                          : 'AI 没有在安全轮次内生成可执行的 Vault 方案，请缩小范围后重试',
              )
            }
            // 说要看手边那份、却一份都没读：直接要它去读，比笼统地催“别拖延”管用。说要去全库找的不算。
            // 要的是库里另外找到的那份时也不算，不然会被引去读打开的这篇。
            const unreadErrand = retryReason === 'deferred_answer' && errandLimit > 0 && !foundBefore &&
              sceneFiles.length > 0 && toolResults.length === 0 && !/搜|找|查|库|所有|全部/u.test(lastText)
            if (unreadErrand) sceneReminded = true
            pendingRetryReason = unreadErrand ? 'scene_unread' : retryReason
            continue
          }
        }
        if (input.scene && !plan.plan) {
          const known = new Set([...ledger.deliveredPaths(), ...this.pathsReadInConversation()])
          const claimed = findUnreadSceneClaim({
            answer: lastText,
            files: sceneFiles,
            // 中途改过名的：AI 说的还是原来的名字，读没读过按新路径查。
            // 刚存的稿子是 AI 自己写的，提到它不算“没读说读了”。
            knownPaths: new Set([...known, ...this.latestDraftPaths().map(normalizeScenePath), ...sceneFiles.map((file) => normalizeScenePath(file.path))
              .filter((path) => known.has(normalizeScenePath(ledger.currentPath(path))))]),
          })
          const overclaimed = claimed ? undefined : findOverclaimedRead(lastText, ledger.toReceipt().items)
          const current = sceneFiles.find((file) => file.role === 'current')
          // 用户点名问当前这篇、AI 却一份都没读：同样提醒一次，读不读仍由它判断。
          const skippedCurrent = current && known.size === 0 && !ledger.usedSearch() &&
            namesCurrentNote(input.question) && !refusesCurrentNote(input.question) &&
            resolveCurrentNoteReference(input.question, false) !== 'none'
          // 搜到了、一份都没读全就动笔的，提醒一次先读；只问一件旧事、片段里就有答案的不催。
          if (searchFirst() && !snippetNudged && !toolBudgetExhausted && !delivered(lastText) && round < maxRounds - 2 && !deniesNotes(input.question) &&
            ledger.usedSearch() && !ledger.deliveredAnything() && draftedFromSnippets(input.question, lastText)) {
            snippetNudged = true
            pendingRetryReason = 'snippets_only'
            continue
          }
          if ((claimed || skippedCurrent || overclaimed) && !sceneReminded && round < maxRounds - 1 && !toolBudgetExhausted) {
            sceneReminded = true
            pendingRetryReason = 'scene_unread'
            continue
          }
          if (claimed) {
            lastText = `${lastText.trim()}\n\n> 这次其实没有读到《${claimed.title}》，上面的内容没有依据它的原文。`
          } else if (overclaimed) {
            lastText = `${lastText.trim()}\n\n> 《${overclaimed.title}》这次只看了${overclaimed.kind === 'search' ? '搜索到的片段' : '一部分'}，没有读完全文。`
          } else if (sceneClaimUnfixed) {
            lastText = `${lastText.trim()}\n\n> ${ledger.deliveredAnything()
              ? '这次只读了文件，没有真的改动任何文件。'
              : '这次没有真的读取或改动任何文件，上面的内容没有依据文件原文。'}`
          }
        }
        // 合法终态：产出通过预检的方案卡 → 任务停在 previewed 等用户确认；
        // 纯问答正常收尾 → 任务结清。两种情况都不把中间状态带进下一轮新话题。
        // 同样只对本轮批量运行生效：残留旧任务的失败清单不该附在无关提问的回答后面。
        const failedBatchPaths = batchMode
          ? this.pendingVaultTask?.batch?.failures.map((item) => item.path) ?? []
          : []
        if (plan.plan) {
          const planTarget = plan.plan.operations.length === 1 &&
            (plan.plan.operations[0].type === 'append_note' ||
              plan.plan.operations[0].type === 'replace_note' ||
              plan.plan.operations[0].type === 'update_note' ||
              plan.plan.operations[0].type === 'create_note')
            ? plan.plan.operations[0].path
            // 一次交好几篇新稿也是交完了：不留着旧任务，免得说「继续」时又从头再写一遍。
            : this.plugin.autoSaveCached() && this.plugin.vaultAgent.isNewNotesOnly(plan.plan)
              ? plan.plan.operations.find((operation) => operation.type === 'create_note')?.path
              : undefined
          if (planTarget) updateTask({ type: 'previewed', targetPath: planTarget })
          if (this.pendingVaultTask?.batch) {
            const now = Date.now()
            this.pendingVaultTask = {
              ...this.pendingVaultTask,
              updatedAt: now,
              batch: {
                ...this.pendingVaultTask.batch,
                status: 'previewed',
                pauseReason: undefined,
                checkpointSeq: this.pendingVaultTask.batch.checkpointSeq + 1,
                updatedAt: now,
              },
            }
          }
        } else {
          if (
            this.pendingVaultTask &&
            this.pendingVaultTask.intent === 'organize' &&
            this.pendingVaultTask.stage !== 'previewed'
          ) {
            // 整理类任务以「缺信息反问」等只读方式合法收尾：保留任务与已探明的
            // 候选/来源（30 分钟过期兜底），用户下一句「全部整理/继续」由承接机制
            // 补齐 intent 与上下文。此前这里无条件清空，导致续跑轮失忆、空承诺
            // 循环（2026-08-18 用户反馈）。
          } else {
            if (this.pendingVaultTask) {
              this.vaultBatchToolResults.delete(this.pendingVaultTask.id)
            }
            if (
              this.pendingVaultTask &&
              !taskContinuation &&
              this.pendingVaultTask.stage === 'previewed'
            ) {
              // 用户转向新话题：轻提示旧任务已放下，确认卡仍在对话里可点。
              new Notice(
                `上一项「${this.pendingVaultTask.goal.slice(0, 18)}…」还没确认写入；确认卡仍在对话中，需要继续时再说一声。`,
                6000,
              )
            }
            this.pendingVaultTask = null
          }
        }
        if (failedBatchPaths.length > 0) {
          const shown = failedBatchPaths.slice(0, 8)
          lastText = [
            lastText,
            `> ⚠️ **批量结果不包含 ${failedBatchPaths.length} 份读取失败的文件：** ${shown.join('、')}${failedBatchPaths.length > shown.length ? '等' : ''}。插件没有把它们算作已完成。`,
          ].join('\n\n')
        }
        if (journal) { journal.finished = true; journal.pending = undefined; journal.nextBody = undefined; await saveVaultRun(this.app, journal) }
        return { text: withBatchUnreadDisclosure(lastText), sources, localSkillRunIds, ...(staleWrite ? { staleWrite } : {}) }
      }
      if (round >= maxRounds - 1) {
        if (batchMode && this.pendingVaultTask?.batch) {
          await pauseBatch('round-limit')
          return { text: batchPauseText(), sources, localSkillRunIds }
        }
        throw new Error('本次翻阅已达到安全轮次上限，请缩小范围后再试')
      }
      const forbidden = toolRequest.calls.find((call) =>
        !isVaultAgentToolAllowed(call.name, {
          vault: input.vaultAccess,
          localSkill: Boolean(input.localSkillContext),
        }),
      )
      if (forbidden) {
        throw new Error(`本轮未授权工具：${forbidden.name}`)
      }
      const namespacedCalls = namespaceVaultToolCalls(toolRequest.calls, round)
      const actionCalls = namespacedCalls.filter((call) => call.name === 'propose_skill_action')
      const readCalls = resolveSceneCalls(
        namespacedCalls.filter((call) => call.name !== 'propose_skill_action'),
      ).map((call) => call.name === 'read_note' && sceneFiles.some((file) => file.path === call.arguments.path)
        // 手边文件每次都从头读到底，翻页参数不参与“是否重复读”的判断。
        ? { ...call, arguments: { path: call.arguments.path } }
        : call)
      if (actionCalls.length > 0 && !input.localSkillContext) {
        throw new Error('本轮没有正在执行的 Skill，不能运行本地动作')
      }
      if (actionCalls.length > 1) {
        throw new Error('每轮最多确认一个本地动作，请让 AI 拆分步骤')
      }
      if (actionCalls.length > 0 && readCalls.length > 0) {
        throw new Error('读取资料与运行本地动作必须分轮进行')
      }
      if (actionCalls.length > 0) {
        const call = actionCalls[0]
        if (!this.plugin.settings.localSkillExecutionEnabled) {
          toolResults.push({
            callId: call.id,
            name: call.name,
            ok: false,
            output: JSON.stringify({
              status: 'disabled',
              message: '用户未在 AI霖子设置中开启“允许我的 Skills 运行程序”',
            }),
          })
          pendingRetryReason = undefined
          continue
        }
        const localSkillExecutor = await this.plugin.getLocalSkillExecutor()
        const prepared = localSkillExecutor.prepare(call.arguments)
        if (!prepared.ok) throw new Error(`AI 提出的本地动作不安全：${prepared.error}`)
        const action = prepared.action
        const ok = await confirmLocalSkillAction(
          this.app,
          input.localSkill?.name ?? '我的 Skill',
          action,
        )
        if (!ok) {
          const record = localSkillExecutor.cancelledRecord(
            input.localSkill?.name ?? '我的 Skill',
            action,
          )
          await this.plugin.recordLocalSkillRun(record)
          localSkillRunIds.push(record.id)
          toolResults.push({
            callId: call.id,
            name: call.name,
            ok: false,
            output: JSON.stringify({ status: 'cancelled', message: '用户取消了这一步' }),
          })
          pendingRetryReason = undefined
          continue
        }
        this.activityStep(`🧩 本地动作：${action.label}`, `正在本机执行：${action.label}…`)
        const notice = new Notice(`正在本机执行：${action.label}…`, 0)
        try {
          try {
            const executed = await localSkillExecutor.run(
              input.localSkill?.name ?? '我的 Skill',
              action,
              input.localSkillContext as ActiveLocalSkillContext,
            )
            this.plugin.vaultSearch.clear()
            await this.plugin.recordLocalSkillRun(executed.record)
            localSkillRunIds.push(executed.record.id)
            toolResults.push({
              callId: call.id,
              name: call.name,
              ok: executed.record.status === 'success',
              output: executed.output,
            })
            new Notice(
              executed.record.status === 'success'
                ? `✅ 本地动作完成：${action.label}`
                : `⚠️ 本地动作未完成：${action.label}`,
              6000,
            )
          } catch (error) {
            const failed = localSkillExecutor.failedRecord(
              input.localSkill?.name ?? '我的 Skill',
              action,
            )
            await this.plugin.recordLocalSkillRun(failed)
            localSkillRunIds.push(failed.id)
            const safeError = localSkillExecutor.safeError(
              error,
              input.localSkillContext as ActiveLocalSkillContext,
            )
            toolResults.push({
              callId: call.id,
              name: call.name,
              ok: false,
              output: JSON.stringify({ status: 'failed', message: safeError }),
            })
            new Notice(`本地动作失败：${safeError}`, 9000)
          }
        } finally {
          notice.hide()
        }
        pendingRetryReason = undefined
        continue
      }
      const freshReadCalls: VaultAgentToolCall[] = []
      const duplicateResults: VaultAgentToolResult[] = []
      for (const call of readCalls) {
        const signature = vaultToolCallSignature(call)
        if (seenVaultReadCallSignatures.has(signature)) {
          duplicateResults.push({
            callId: call.id,
            name: call.name,
            ok: false,
            output:
              '本轮已经用完全相同的参数执行过这个只读工具。请直接使用之前返回的真实结果继续，' +
              '不要重复读取；需要下一段时改用新的 offset。',
          })
          continue
        }
        seenVaultReadCallSignatures.add(signature)
        freshReadCalls.push(call)
      }
      const executed = await executeVaultReads(freshReadCalls)
      executed.results.push(...duplicateResults)
      // 官方经营周报不再把分页继续交给模型“自觉”完成。
      // 实测 Luna 在拿到第 1 页后会直接出看板，把剩余文档误写成跳过。
      // 插件因此在本机按工具返回的文件游标+字符游标自动追页，
      // 直到完整读完或显式撞到 100 万字结果预算。普通对话和其他 Skill 不受影响。
      if (input.localSkill?.name === WEEKLY_BUSINESS_DASHBOARD_SKILL_NAME) {
        const seedCalls = readCalls.filter((call) => call.name === 'read_recent_documents')
        let projectedChars =
          toolResults.reduce((sum, item) => sum + item.output.length, 0) +
          executed.results.reduce((sum, item) => sum + item.output.length, 0)
        for (const seed of seedCalls) {
          let current = executed.results.find((item) => item.callId === seed.id)
          let page = 1
          while (current?.ok && page < 24 && projectedChars < WEEKLY_BUSINESS_DASHBOARD_MAX_RESULT_CHARS) {
            let parsed: {
              nextOffset?: unknown
              nextCharOffset?: unknown
              snapshotId?: unknown
              truncated?: unknown
            }
            try {
              parsed = JSON.parse(current.output) as {
                nextOffset?: unknown
                nextCharOffset?: unknown
                snapshotId?: unknown
                truncated?: unknown
              }
            } catch {
              break
            }
            if (parsed.truncated === true) {
              executed.results.push({
                callId: `${seed.id}-truncated-${page}`,
                name: 'read_recent_documents',
                ok: false,
                output: '最近文档这一页的工具结果被截断，尚未读完。必须如实报告扫描未完成，不能生成伪完整经营周报。',
              })
              break
            }
            if (!Number.isInteger(parsed.nextOffset)) break
            const nextOffset = Number(parsed.nextOffset)
            const nextCharOffset = Number.isInteger(parsed.nextCharOffset)
              ? Number(parsed.nextCharOffset)
              : 0
            const followup = await this.plugin.vaultAgent.executeReadCalls([{
              id: `${seed.id}-auto-${page}`,
              name: 'read_recent_documents',
              arguments: {
                ...seed.arguments,
                ...(typeof parsed.snapshotId === 'string'
                  ? { snapshotId: parsed.snapshotId }
                  : {}),
                offset: nextOffset,
                charOffset: nextCharOffset,
              },
            }], this.vaultAccess)
            const nextResult = followup.results[0]
            if (!nextResult) break
            executed.results.push(nextResult)
            executed.sources.push(...followup.sources)
            projectedChars += nextResult.output.length
            current = nextResult
            page += 1
          }
        }
        executed.sources = input.scene
          ? keepStrongestSources(executed.sources)
          : [...new Map(executed.sources.map((source) => [source.path, source])).values()]
      }
      // 用户可见的真实进度：每个动作实时滚动进对话区活动流(0.7.53)。
      for (const call of readCalls) {
        // 手边文件一次交回好几页，进度以最后一页为准。
        const pagePrefix = `${call.id.slice(0, 58)}-p`
        const result = (input.scene
          ? executed.results.filter((item) => item.callId.startsWith(pagePrefix)).at(-1)
          : undefined) ?? executed.results.find((item) => item.callId === call.id)
        if (freshReadCalls.some((fresh) => fresh.id === call.id)) {
          checkpointBatchTool(
            call,
            result,
            executed.sources.filter((source) => source.sourceId === call.id),
          )
        }
        if (!result?.ok) continue
        if (call.name === 'read_note' && typeof call.arguments.path === 'string') {
          const path = call.arguments.path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
          verifiedWritePaths.add(path)
          const stat = this.plugin.vaultFileStat(path)
          if (stat) {
            updateTask({
              type: 'read',
              snapshot: stat,
              isTarget: path === this.pendingVaultTask?.targetPath,
            })
          }
          this.activityStep(`📄 读取 ${path.split('/').at(-1) ?? path}`)
        }
        if (call.name === 'vault_search') {
          const hitPaths = executed.sources
            .filter((source) => source.sourceId === call.id)
            .map((source) => source.path)
          if (hitPaths.length > 0) updateTask({ type: 'search', candidatePaths: hitPaths })
          const query = typeof call.arguments.query === 'string' ? call.arguments.query : ''
          this.activityStep(`🔍 搜索「${query.slice(0, 24)}」→ ${hitPaths.length} 个相关文件`)
        }
        if (call.name === 'list_folder') {
          // 0.7.54：与原生引擎对齐——list_folder 也算真实探查，必须推进任务，
          // 否则「收尾必须出方案」的结构化纠正因任务不存在而失效。此前这条
          // 0.7.49 的修复只打在原生引擎上，散文回退引擎（网络异常时启用）仍会
          // 让模型把方案写成文字目录树而不出确认卡。
          updateTask({ type: 'search', candidatePaths: [] })
          const folder =
            typeof call.arguments.path === 'string' && call.arguments.path.trim()
              ? call.arguments.path.trim()
              : 'Vault 根目录'
          this.activityStep(`📁 查看 ${folder}`)
        }
        if (call.name === 'vault_inventory') {
          updateTask({ type: 'search', candidatePaths: [] })
          this.activityStep('🗺️ 建立全库结构快照（只含目录元数据）')
        }
        if (call.name === 'read_recent_documents') {
          const hitPaths = executed.sources
            .filter((source) =>
              source.sourceId === call.id || source.sourceId.startsWith(`${call.id}-auto-`),
            )
            .map((source) => source.path)
          for (const path of hitPaths) {
            const stat = this.plugin.vaultFileStat(path)
            if (stat) updateTask({ type: 'read', snapshot: stat, isTarget: false })
          }
          this.activityStep(`📚 批量读取最近文档 → ${hitPaths.length} 份可读正文`)
        }
        if (call.name === 'read_skill_file' && typeof call.arguments.path === 'string') {
          this.activityStep(`🧩 读取技能文件 ${call.arguments.path.split('/').at(-1)}`)
        }
      }
      if (batchMode && this.pendingVaultTask?.batch) await this.persistNow()
      pendingRetryReason = undefined
      appendToolResults(executed.results)
      sources.push(...executed.sources)
    }
    return { text: lastText, sources, localSkillRunIds, weeklyBusinessScan }
  }

  /**
   * 流式发送:POST stream:'text' → fetch 逐块读 → 实时刷在临时气泡里。
   * 返回 {kind:'ok'} 完整文本 或 {kind:'bizError'} 服务端业务错误(调用方不回落不重发);
   * 网络/CORS 层异常直接 throw,由调用方回落非流式。
   */
  private async sendStreaming(
    noteContext: { filename: string; text: string; path: string } | undefined,
    authorizedContent:
      | { items: { filename: string; path: string; text: string }[] }
      | undefined,
    localSkill:
      | {
          name: string
          description: string
          output: LocalSkillOutput
          content: string
          entryChars?: number
          entryTruncated?: boolean
        }
      | undefined,
    vaultSearch:
      | {
          query: string
          items: { sourceId: string; filename: string; excerpt: string }[]
        }
      | undefined,
    imageAttachments: LocalImageReference[],
    noteEdit: boolean,
    noteImageIntent: boolean,
    vaultAgent?: {
      enabled: true
      vaultAccess: boolean
      intent: VaultAgentIntent
      round: number
      batchMode?: boolean
      canRequestTools: boolean
      retryReason?: VaultAnswerRetryReason
      toolResults: VaultAgentToolResult[]
      /** v0.7.35+：跨轮任务元数据（不含正文与本地完整路径层级细节）。 */
      pendingTask?: {
        goal: string
        stage: PendingVaultTask['stage']
        targetFilename?: string
        candidateFilenames: string[]
      }
      /** v0.7.35+：云端任务/CRM 工具执行轮标记。 */
      cloudToolsTurn?: boolean
      scene?: SceneForApi
    },
    skillCreator?: SkillCreatorRequest,
    contextMode?: PluginContextMode,
    signal?: AbortSignal,
    /** 这一步的文字多半会被退回重来，先不显示。 */
    hideDraft?: boolean,
  ): Promise<{ kind: 'ok'; text: string } | { kind: 'bizError'; message: string }> {
    const { serverUrl } = this.plugin.settings
    const token = this.plugin.getApiToken()
    if (!token) return { kind: 'bizError', message: NOT_CONNECTED_MSG }
    // requestUrl 会缓冲完整响应，无法逐块消费主对话的 SSE 文本流；此处是唯一
    // 有意保留的 Fetch 调用，目标域名已在 README 的网络访问披露中明确列出。
    // 0.7.128：还没拿到响应头的连接失败（VPN/网络抖动）先自动重连两次，见 chat-connect-retry.ts。
    this.assertNothingExcluded({ noteContext, authorizedContent, vaultAgent })
    this.activeTurnLedger?.addRequest({ noteContext, authorizedContent })
    const res = await connectWithRetry(() => window.fetch(`${serverUrl.replace(/\/+$/, '')}/api/plugin/v1/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-AI-Linzi-Plugin-Version': this.plugin.manifest.version,
      },
      body: JSON.stringify(this.withSceneFields({
        messages: this.messagesForApi(),
        sessionId: this.sessionId,
        localPathContext: this.localPathContext(),
        stream: 'text',
        noteContext,
        authorizedContent,
        imageAttachments: imageAttachments.map((image) => ({
          filename: image.name,
          dataUrl: image.dataUrl,
          mediaType: imageMediaTypeFromDataUrl(image.dataUrl),
        })),
        vaultSearch,
        noteEdit,
        noteImageIntent,
        localSkill,
        vaultAgent,
        skillCreator,
        contextMode,
      })),
      signal,
    }), (ms) => nativeRetryDelay(ms, signal))
    if (!res.ok) {
      let msg = `请求失败(${res.status})`
      try {
        const data = (await res.json()) as { error?: string }
        if (typeof data.error === 'string') msg = data.error
      } catch {
        /* 非 JSON */
      }
      return { kind: 'bizError', message: msg }
    }
    if (!res.body) throw new Error('no stream body')

    // 临时流式气泡
    const row = this.listEl.createDiv({ cls: 'ai-linzi-msg ai-linzi-msg-assistant' })
    const body = row.createDiv({ cls: 'ai-linzi-msg-body' })
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let received = ''
    let full = ''
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        received += decoder.decode(value, { stream: true })
        // 新稿的正文照常一行行出来，只把头尾的标记藏起来。
        full = this.plugin.autoSaveCached() ? withoutDraftMarkers(received) : received
        const patchAt = full.indexOf('<AI_LINZI_NOTE_PATCH>')
        const imageRequestAt = full.indexOf('<<<AI_LINZI_IMAGE_REQUEST>>>')
        const vaultProtocolAt = !vaultAgent ? -1
          : this.plugin.aiReadsFilesCached() ? full.search(/<<<|\[\[VAULT_|[^\p{L}\p{N}\s]{0,4}[ \t]{0,2}VAULT_TOOL_CALLS[ \t]{0,2}[^\p{L}\p{N}\s_{`]{0,4}\s{0,8}(?:```(?:json)?\s{0,8})?\{\s{0,8}"calls"|(?:```(?:json)?\s*)?\{\s*"calls"|(?:```(?:json)?\s*)?\{\s*"path"\s*:\s*"@/u)
          : full.indexOf('<<<')
        const vaultStatus = full.includes('<<<VAULT_ORGANIZE_PLAN>>>')
          ? '正在准备安全确认方案…'
          : '正在本机查找需要的资料…'
        body.setText(
          patchAt >= 0
            ? `${full.slice(0, patchAt).trim()}\n\n正在整理可一键应用的修改…`
            : imageRequestAt >= 0
              ? `${full.slice(0, imageRequestAt).trim()}\n\n正在准备 AI 生图任务…`
              : vaultProtocolAt >= 0
                ? `${full.slice(0, vaultProtocolAt).trim()}\n\n${vaultStatus}`
                : hideDraft
                  ? '正在准备…'
                  : vaultAgent
                  ? full.slice(0, Math.max(0, full.length - 2))
                  : full,
        )
        this.listEl.scrollTop = this.listEl.scrollHeight
      }
      full = received + decoder.decode()
    } finally {
      row.remove() // 定稿气泡由 renderMessages 统一渲染(markdown)
    }
    if (!full.trim()) throw new Error('empty stream')
    return { kind: 'ok', text: full }
  }

  /**
   * 对话创建本地 Skill 确认卡(v0.6.47)：
   * - 目标目录只来自本机设置，不接受模型路径；
   * - v0.7.28 起可新建 SKILL.md + references/scripts/assets 文本文件；
   * - 所有路径均被解析器限制在 Skill 自己的目录内，只新建、不覆盖。
   */
  /**
   * 「对话直接创建 Skill」确认卡。
   * 渲染实现已抽到 src/create-local-skill-card.ts（0.7.72 步 1）；
   * 这里只负责把 ChatView 的能力按 CreateLocalSkillCardHost 接口绑过去。
   */
  private renderCreateLocalSkillOffers(
    row: HTMLElement,
    blocks: CreateLocalSkillBlock[],
    message: WireMessage,
  ) {
    renderCreateLocalSkillOffers(
      {
        app: this.app,
        skillsRoot: () => this.localSkills.root(),
        skillEntryExists: (path) => this.app.vault.getAbstractFileByPath(path) instanceof TFile,
        outputFolder: () => this.plugin.settings.outputFolder,
        fillInput: (text) => {
          this.inputEl.value = text
          this.inputEl.focus()
        },
        runInput: async (text) => {
          this.inputEl.value = text
          this.inputEl.focus()
          await this.send()
        },
        persist: () => this.persistNow(),
        rerender: () => this.renderMessages(),
        notify: (text, timeoutMs) => {
          new Notice(text, timeoutMs)
        },
        exportBundle: (app, outputFolder, block) => exportSkillBundle(app, outputFolder, block),
      },
      row,
      blocks,
      message,
    )
  }

  private renderSkillUpdateOffer(row: HTMLElement, message: WireMessage): void {
    renderSkillUpdateOffer(
      {
        skillsRoot: () => this.localSkills.root(),
        applyUpdate: (prepared, proposal) => this.skillUpdateTransaction.apply(prepared, proposal),
        persist: () => this.persistNow(),
        rerender: () => this.renderMessages(),
        notify: (text, timeoutMs) => new Notice(text, timeoutMs),
      },
      row,
      message,
    )
  }

  /** 「对话直接创建笔记」确认卡(v0.6.34):点击才落盘;writeOutput 保证白名单文件夹/日期前缀/只新建不覆盖 */
  private renderCreateNoteOffers(row: HTMLElement, blocks: CreateNoteBlock[]) {
    for (const block of blocks) {
      const card = row.createDiv({ cls: 'ai-linzi-create-note-card' })
      card.createDiv({ text: `📝 待创建笔记:${block.title}`, cls: 'ai-linzi-create-note-title' })
      const previewText = block.body.replace(/\s+/g, ' ').slice(0, 140)
      card.createDiv({
        text: previewText + (block.body.length > 140 ? '…' : ''),
        cls: 'ai-linzi-create-note-preview',
      })
      const actionsRow = card.createDiv({ cls: 'ai-linzi-create-note-actions' })
      const folder = this.plugin.settings.outputFolder || 'AI霖子输出'
      const createBtn = actionsRow.createEl('button', { text: `创建到「${folder}」` })
      createBtn.onclick = () => {
        createBtn.disabled = true
        void (async () => {
          try {
            const file = await writeOutput(this.plugin, {
              skill: '主对话',
              platform: '通用',
              title: block.title,
              body: block.body,
            })
            card.empty()
            const done = card.createDiv({ cls: 'ai-linzi-create-note-done' })
            done.createSpan({ text: '✅ 已创建:' })
            const link = done.createEl('a', { text: file.path, href: '#' })
            link.onclick = (ev) => {
              ev.preventDefault()
              void this.app.workspace.openLinkText(file.path, '', false)
            }
            new Notice(`已创建笔记:${file.path}`)
          } catch (e) {
            createBtn.disabled = false
            new Notice(`创建失败:${(e as Error).message}`, 6000)
          }
        })()
      }
    }
  }

  /**
   * 动态知识库目录确认卡：Luna 负责规划，插件只做已展示路径的机械创建与设置绑定。
   * “创建并应用”只修改插件目录设置，不重命名/移动/删除任何已有内容。
   */
  private renderCreateFolderOffer(
    row: HTMLElement,
    folders: string[],
    plan?: VaultStructurePlan,
    isLatestPlan = true,
  ) {
    const card = row.createDiv({ cls: 'ai-linzi-create-note-card' })
    card.createDiv({
      text: `📁 待确认：${plan?.title ?? `创建 ${folders.length} 个文件夹`}`,
      cls: 'ai-linzi-create-note-title',
    })
    for (const path of folders) {
      card.createDiv({ text: `· ${path}`, cls: 'ai-linzi-create-note-preview' })
    }
    const bindingEntries = plan
      ? (Object.entries(plan.bindings) as [VaultStructureBindingKey, string][])
      : []
    if (bindingEntries.length > 0) {
      card.createDiv({ text: '同时更新 AI霖子目录设置：', cls: 'ai-linzi-create-note-title' })
      for (const [key, path] of bindingEntries) {
        card.createDiv({
          text: `· ${VAULT_STRUCTURE_BINDING_LABELS[key]} → ${path}`,
          cls: 'ai-linzi-create-note-preview',
        })
      }
    }
    if (!isLatestPlan) {
      card.createDiv({
        text: '此方案已被后续修改替代，请使用下方最新方案。',
        cls: 'ai-linzi-create-note-preview',
      })
      return
    }
    const actionsRow = card.createDiv({ cls: 'ai-linzi-create-note-actions' })
    const applyBtn = bindingEntries.length > 0
      ? actionsRow.createEl('button', { text: '创建并应用到 AI霖子（推荐）' })
      : null
    const createOnlyBtn = actionsRow.createEl('button', { text: '仅创建文件夹' })
    const execute = (applySettings: boolean) => {
      if (applyBtn) applyBtn.disabled = true
      createOnlyBtn.disabled = true
      void (async () => {
        let created = 0
        let skipped = 0
        const previousSettings = {
          cockpitInboxFolder: this.plugin.settings.cockpitInboxFolder,
          cockpitSourcesFolder: this.plugin.settings.cockpitSourcesFolder,
          cockpitKnowledgeFolder: this.plugin.settings.cockpitKnowledgeFolder,
          cockpitOutputFolder: this.plugin.settings.cockpitOutputFolder,
          localSkillsFolder: this.plugin.settings.localSkillsFolder,
        }
        try {
          for (const path of folders) {
            // 逐级确保父目录存在(vault.createFolder 不保证递归)
            const segments = normalizePath(path).split('/')
            let current = ''
            let createdForPath = 0
            for (const segment of segments) {
              current = current ? `${current}/${segment}` : segment
              if (this.app.vault.getAbstractFileByPath(current)) continue
              await this.app.vault.createFolder(current)
              createdForPath++
            }
            if (createdForPath > 0) created += createdForPath
            else skipped++
          }
          if (applySettings && plan) {
            Object.assign(this.plugin.settings, vaultStructureSettingPatch(plan))
            try {
              await this.plugin.saveSettings()
            } catch (error) {
              Object.assign(this.plugin.settings, previousSettings)
              throw error
            }
          }
          card.empty()
          card.createDiv({
            cls: 'ai-linzi-create-note-done',
            text:
              `✅ 已创建 ${created} 个文件夹${skipped > 0 ? `（${skipped} 个已存在，跳过）` : ''}` +
              (applySettings ? '，并已更新驾驶舱与“我的 Skills”目录设置' : ''),
          })
          new Notice(
            `已创建 ${created} 个文件夹${skipped > 0 ? `，${skipped} 个已存在` : ''}` +
              (applySettings ? '，目录设置已更新' : ''),
          )
        } catch (e) {
          if (applyBtn) applyBtn.disabled = false
          createOnlyBtn.disabled = false
          new Notice(`创建失败：${(e as Error).message}。目录设置未更改。`, 6000)
        }
      })()
    }
    if (applyBtn) applyBtn.onclick = () => execute(true)
    createOnlyBtn.onclick = () => execute(false)
  }

  /** 只新建笔记的卡片写真实的名字：还没建的写将要用的（重名的会加序号），建好的写建成了什么。 */
  private withRealNames(plan: VaultOrganizePlan, message: WireMessage): VaultOrganizePlan {
    const created = message.vaultActionId ? this.plugin.getVaultActionRecord(message.vaultActionId)?.createdNotes ?? message.createdNotes : undefined
    const notes = plan.operations.flatMap((operation, index) => operation.type === 'create_note' ? [index] : [])
    if (message.vaultActionId && created?.length !== notes.length) return plan
    const built = message.vaultExecuteError?.kept ?? {}
    const left = notes.filter((index) => !built[index])
    let names: string[]
    try {
      names = created ?? this.plugin.vaultAgent.withFreeNames({ ...plan, operations: left.map((index) => plan.operations[index]) })
        .operations.flatMap((operation) => operation.type === 'create_note' ? [operation.path] : [])
    } catch {
      return plan
    }
    const real = new Map((created ? notes : left).map((index, at) => [index, names[at]]))
    return { ...plan, operations: plan.operations.map((operation, index) => operation.type === 'create_note' ? { ...operation, path: real.get(index) ?? built[index] ?? operation.path } : operation) }
  }

  /** Vault 方案：完整预览卡 → 用户确认 → 本机执行；回收站动作额外复核，永久删除禁止。 */
  private renderVaultPlanOffer(
    row: HTMLElement,
    plan: VaultOrganizePlan,
    message: WireMessage,
    superseded = false,
  ): void {
    // 改存过的稿子那张卡，路径是插件自己填的真实位置。
    plan = message.draftRevision ? { ...plan, exact: true } : resolveVaultPlanPaths(plan, {
      outputRoot: this.plugin.settings.outputFolder,
      rawRoot: this.plugin.settings.cockpitSourcesFolder,
      wikiRoot: this.plugin.settings.cockpitKnowledgeFolder,
    })
    // 只新建笔记的，同一份原样交了两遍只建一份。
    if (this.plugin.autoSaveCached() && this.plugin.vaultAgent.isNewNotesOnly(plan)) {
      plan = this.withRealNames({ ...plan, operations: [...plan.operations.filter((operation) => operation.type !== 'create_note'), ...newNotes(plan)] }, message)
    }
    const changed = this.plugin.autoSaveCached() && message.vaultActionId
      ? this.plugin.getVaultActionRecord(message.vaultActionId)
      : undefined
    // 客户档案改完后面还有同步客户库、建跟进任务这几步，卡片要留着。
    if (changed && onlyChangedNotes(changed) && !message.customerCrmSyncPath && !message.customerCrmSynced) {
      this.renderWriteUndo(row, changed, true, message.draftRevision ? async () => {
        if (this.plugin.busyCards.has(message.id)) return
        this.plugin.busyCards.add(message.id)
        await this.saveRevisionAsNew(message, plan).finally(() => this.plugin.busyCards.delete(message.id))
      } : undefined)
      return
    }
    const card = row.createDiv({ cls: 'ai-linzi-create-note-card ai-linzi-vault-plan-card' })
    const trashOperations = plan.operations.filter(
      (operation): operation is Extract<(typeof plan.operations)[number], { type: 'trash_note' }> =>
        operation.type === 'trash_note',
    )
    // 全部操作都是移入回收站才算删除卡（v0.7.42 起支持批量）；混排方案预检就会被拒。
    const trashOnlyPlan = trashOperations.length > 0 &&
      trashOperations.length === plan.operations.length
    const onlyOperation = plan.operations.length === 1 ? plan.operations[0] : null
    const noteWriteOperations = plan.operations.filter(
      (operation): operation is Extract<
        (typeof plan.operations)[number],
        { type: 'create_note' | 'append_note' | 'replace_note' | 'update_note' }
      > =>
        operation.type === 'create_note' ||
        operation.type === 'append_note' ||
        operation.type === 'replace_note' ||
        operation.type === 'update_note',
    )
    const noteWritePlan = noteWriteOperations.length > 0
    // 改已有的笔记：先给用户看到底动了哪几处，按文件现在的内容比出来。
    const showsChanges = this.plugin.autoSaveCached() && !message.vaultActionId &&
      noteWriteOperations.some((operation) => operation.type !== 'create_note')
    const artifactOperation = onlyOperation?.type === 'create_artifact'
      ? onlyOperation
      : null
    card.createDiv({
      text: showsChanges || changed || (this.plugin.autoSaveCached() && message.vaultActionId)
        ? plan.title
        : `${trashOnlyPlan ? '🗑️' : noteWritePlan ? '📝' : artifactOperation ? '📦' : '🗂️'} 待确认：${plan.title}`,
      cls: 'ai-linzi-create-note-title',
    })
    if (plan.summary) {
      card.createDiv({ text: plan.summary, cls: 'ai-linzi-create-note-preview' })
    }
    const changesBox = showsChanges ? card.createDiv({ cls: 'ai-linzi-changes' }) : undefined
    const listed = showsChanges
      ? plan.operations.filter((operation) =>
          operation.type !== 'append_note' && operation.type !== 'replace_note' && operation.type !== 'update_note')
      : plan.operations
    const operations = card.createEl('ol', { cls: 'ai-linzi-vault-plan-operations' })
    if (listed.length === 0) operations.remove()
    const showOperation = (list: HTMLElement, operation: VaultOrganizePlan['operations'][number]) => {
      const item = list.createEl('li')
      item.createDiv({
        text: operation.type === 'create_artifact'
          ? `生成 ${artifactFormatLabel(operation.format)}：${resolveArtifactPath(operation.path, this.plugin.settings.outputFolder)}`
          : operationLabel(operation),
      })
      if (operation.reason) item.createEl('small', { text: operation.reason })
      if (operation.type === 'trash_note') {
        const target = this.plugin.app.vault.getAbstractFileByPath(operation.path)
        if (target instanceof TFolder) {
          item.createEl('small', {
            text: `文件夹 · 含 ${countFilesInside(target)} 个文件，将整夹移入回收站`,
          })
        }
      }
      if (
        operation.type === 'create_note' ||
        operation.type === 'append_note' ||
        operation.type === 'replace_note'
      ) {
        const details = item.createEl('details')
        details.createEl('summary', {
          text: operation.type === 'append_note' ? '查看待追加全文' : '查看待写入全文',
        })
        details.createEl('pre', {
          text: operation.content,
          cls: 'ai-linzi-vault-write-preview',
        })
      } else if (operation.type === 'update_note') {
        const details = item.createEl('details')
        const replacementCount = operation.replacements?.length ?? 0
        details.createEl('summary', {
          text: operation.frontmatter
            ? `查看 YAML 属性${replacementCount > 0 ? `和 ${replacementCount} 处正文` : ''}修改`
            : `查看 ${replacementCount} 处局部修改`,
        })
        if (operation.frontmatter) {
          const block = details.createDiv({ cls: 'ai-linzi-vault-write-preview' })
          block.createEl('strong', { text: 'YAML 属性' })
          block.createEl('pre', {
            text: `原文：\n${operation.frontmatter.old}\n\n改为：\n${operation.frontmatter.new}`,
          })
        }
        for (const [index, replacement] of (operation.replacements ?? []).entries()) {
          const block = details.createDiv({ cls: 'ai-linzi-vault-write-preview' })
          block.createEl('strong', { text: `修改 ${index + 1}` })
          block.createEl('pre', { text: `原文：\n${replacement.old}\n\n改为：\n${replacement.new}` })
        }
      } else if (operation.type === 'create_artifact') {
        const estimate = estimateArtifactUnits(operation)
        item.createEl('small', {
          text: `格式：${artifactFormatLabel(operation.format)} · ${artifactStyleSummary(operation)} · 主题：${operation.theme === 'clean' ? '简洁' : 'AI霖子品牌'} · 预计 ${estimate.count} ${estimate.label}`,
        })
        const details = item.createEl('details')
        details.createEl('summary', { text: '查看成品内容全文' })
        details.createEl('pre', {
          text: operation.content,
          cls: 'ai-linzi-vault-write-preview',
        })
        const presentation = operation.format === 'pptx'
          ? normalizePresentationSpec(operation.presentation)
          : undefined
        if (presentation) {
          const slideDetails = item.createEl('details')
          slideDetails.createEl('summary', { text: `查看 ${presentation.slides.length} 页页面设计` })
          const slideList = slideDetails.createEl('ol', { cls: 'ai-linzi-vault-plan-operations' })
          presentation.slides.forEach((slide, slideIndex) => {
            slideList.createEl('li', {
              text: `第 ${slideIndex + 1} 页 · ${slide.headline || slide.quote}`,
            })
          })
          slideDetails.createEl('small', {
            text: '想修改时先不要点确认，直接在主对话说“第几页改成什么”；AI霖子会保留其他页面并给出修订版。',
          })
        }
      }
    }
    for (const operation of listed) showOperation(operations, operation)
    for (const note of plan.notes) {
      card.createDiv({ text: `注意：${note}`, cls: 'ai-linzi-vault-plan-note' })
    }

    // getVaultActionRecord(undefined) 的历史语义是“最近一条可撤销记录”，只供全局
    // 撤销命令使用。新方案消息没有 vaultActionId 时绝不能借用旧记录，否则会把
    // 尚未执行的确认卡误显示成已执行，并隐藏真正的确认按钮。
    const record = message.vaultActionId
      ? this.plugin.getVaultActionRecord(message.vaultActionId)
      : undefined
    if (message.vaultActionId && !record && this.plugin.autoSaveCached()) {
      // 记录只留最近的几十次；记录清掉了，也绝不能变回一张还没执行的卡片。
      card.createDiv({ text: '这份方案已经执行过了。', cls: 'ai-linzi-create-note-done' })
      return
    }
    if (record?.undoneAt) {
      card.createDiv({ text: '↩️ 本次移动/重命名已经撤销。', cls: 'ai-linzi-create-note-done' })
      this.renderWriteUndo(card, record)
      return
    }
    if (record?.pending && !record.writesUndoneAt) {
      // 还在写、或写到一半断了：只说这一件，不说已经做好。
      this.renderWriteUndo(card, record)
      return
    }
    if (message.vaultExecuteError && !record) {
      card.createDiv({
        text:
          `⚠️ 上次执行失败：${message.vaultExecuteError.message}` +
          '（失败原因已反馈给 AI，直接说「重新生成方案」即可修正）',
        cls: 'ai-linzi-vault-plan-note',
      })
    }
    const actions = card.createDiv({ cls: 'ai-linzi-create-note-actions' })
    if (superseded && !record) {
      actions.createSpan({
        text: '↪️ 这份 PPT 方案已由后面的自然语言修订版替代，请确认最新一张卡片。',
        cls: 'ai-linzi-create-note-done',
      })
      return
    }
    if (record) {
      const trashedCount = record.trashedNotes?.length ?? 0
      const createdNoteCount = record.createdNotes?.length ?? 0
      // 改的那几篇已经撤回的，由下面那行说。
      const updatedNoteCount = record.writesUndoneAt ? 0 : record.updatedNotes?.length ?? 0
      const writtenNoteCount = createdNoteCount + updatedNoteCount
      const createdArtifact = record.createdArtifacts?.[0]
      actions.createSpan({
        text: trashedCount > 0
          ? trashedCount === 1
            ? `✅ 已移入回收站：${record.trashedNotes?.[0]}`
            : `✅ 已移入回收站 ${trashedCount} 项`
          : writtenNoteCount > 1
            ? `✅ 已完成 Markdown 变更集：新建 ${createdNoteCount} 篇，更新 ${updatedNoteCount} 篇`
            : createdNoteCount === 1
              ? `✅ 已新建笔记：${record.createdNotes?.[0]}`
              : updatedNoteCount === 1
                ? `✅ 已更新笔记：${record.updatedNotes?.[0]}`
              : createdArtifact
                ? `✅ 已生成成品：${createdArtifact}`
          : `✅ 已执行：移动/重命名 ${record.moves.length} 项，新建文件夹 ${record.createdFolders.length} 个`,
        cls: 'ai-linzi-create-note-done',
      })
      this.renderWriteUndo(card, record)
      if (record.moves.length > 0) {
        const undoBtn = actions.createEl('button', { text: '撤销本次移动/重命名' })
        undoBtn.onclick = () => {
          undoBtn.disabled = true
          void (async () => {
            try {
              const ok = await confirmAction(this.app, {
                title: '撤销这次 Vault 整理',
                message: `将把 ${record.moves.length} 项移动/重命名恢复到原位置。新建的空文件夹会保留，不删除任何文件。`,
                confirmLabel: '确认撤销',
              })
              if (!ok) {
                undoBtn.disabled = false
                return
              }
              await this.plugin.undoVaultAction(record.id)
              await this.persistNow()
              this.renderMessages()
              new Notice(`✅ 已撤销「${record.planTitle}」`)
            } catch (error) {
              undoBtn.disabled = false
              new Notice(`撤销失败：${(error as Error).message}`, 8000)
            }
          })()
        }
      }
      if (message.customerCrmSyncPath) {
        actions.createSpan({
          text: message.customerCrmSynced
            ? '咨询交付闭环：客户档案、CRM 已完成（3/5）'
            : '咨询交付闭环：客户档案已完成（2/5）',
          cls: 'ai-linzi-create-note-done',
        })
      }
      if (message.customerCrmSynced) {
        actions.createSpan({
          text: `☁️ 已同步 AI霖子 CRM：${message.customerCrmSynced.label}`,
          cls: 'ai-linzi-create-note-done',
        })
        if (message.consultationWorkflowTaskCompletedAt) {
          actions.createSpan({
            text: '✅ 跟进任务已创建；请在下方继续生成客户咨询简报。',
            cls: 'ai-linzi-create-note-done',
          })
        } else if (message.consultationWorkflowTaskRequestedAt && this.sending) {
          actions.createSpan({
            text: '正在创建跟进任务…',
            cls: 'ai-linzi-create-note-done',
          })
        } else {
          const taskBtn = actions.createEl('button', {
            text: '下一步：确认创建跟进任务',
            cls: 'mod-cta',
          })
          taskBtn.onclick = () => {
            taskBtn.disabled = true
            const sourcePath =
              message.consultationWorkflowSourcePath ?? this.recentConsultationWorkflowSourcePath()
            if (sourcePath) message.consultationWorkflowSourcePath = sourcePath
            message.consultationWorkflowTaskRequestedAt = Date.now()
            void (async () => {
              await this.persistNow()
              this.renderMessages()
              this.inputEl.value =
                '继续咨询交付闭环：我已确认创建第 4 步客户跟进任务。' +
                '请根据当前咨询材料中已经明确的共识创建一条本周任务；标题以动词开头，写清对象和完成标准。' +
                '不要扫描 Vault，不要再次询问确认，不要添加原文没有的金额或客户事实。'
              this.inputEl.focus()
              await this.send({
                consultationWorkflowTaskOriginId: message.id,
                consultationWorkflowSourcePath: sourcePath,
              })
            })()
          }
        }
      } else if (message.customerCrmSyncPath) {
        const syncBtn = actions.createEl('button', {
          text: '下一步：同步到 AI霖子 CRM',
          cls: 'mod-cta',
        })
        syncBtn.onclick = () => {
          syncBtn.disabled = true
          void (async () => {
            try {
              const profile = await readLocalCustomerProfile(this.app, message.customerCrmSyncPath ?? '')
              if (!profile) throw new Error('这篇笔记已不再符合客户档案格式，请先补充客户称呼等基础字段')
              openCustomerCrmSyncModal(this.app, this.plugin, profile, async (customer) => {
                message.customerCrmSynced = {
                  id: customer.id,
                  label: `${customer.customerCode || `${customer.seq}号`} · ${customer.name}`,
                  syncedAt: Date.now(),
                }
                await this.persistNow()
                this.renderMessages()
              })
            } catch (error) {
              new Notice(`无法准备 CRM 同步：${(error as Error).message}`, 8000)
            } finally {
              syncBtn.disabled = false
            }
          })()
        }
      }
      return
    }

    const executeLabel = trashOnlyPlan
      ? trashOperations.length > 1
        ? `移入回收站（${trashOperations.length} 项）`
        : '移入回收站'
      : noteWritePlan
        ? noteWriteOperations.length === 1 && noteWriteOperations[0].type === 'create_note'
          ? '确认新建笔记'
          : showsChanges
            ? noteWriteOperations.length > 1 ? `确认修改（${noteWriteOperations.length} 篇）` : '确认修改'
            : `确认写入 ${noteWriteOperations.length} 篇`
        : artifactOperation
          ? `确认生成 ${artifactFormatLabel(artifactOperation.format)}`
          : `确认执行 ${plan.operations.length} 项`
    const executeBtn = actions.createEl('button', { text: executeLabel, cls: 'mod-cta' })
    // 改得多的先收着几处：没全展开之前，这个按钮是“先看完”，不是“确认”。
    const hidden: HiddenChanges = {
      waiting: new Map(),
      changed: () => {
        const count = [...hidden.waiting.values()].reduce((sum, one) => sum + one.count, 0)
        executeBtn.setText(count > 0 ? `先看完剩下的 ${count} 处` : executeLabel)
      },
    }
    let shown: ReadonlyMap<string, string> | undefined
    const removed = changesBox ? this.plugin.vaultAgent.planDeniedPath(plan, this.vaultAccess) : undefined
    if (changesBox && removed) {
      // 点了 × 的那篇，连比对也不再读。
      executeBtn.disabled = true
      changesBox.setText(`《${sceneFileTitle(removed)}》你点过 ×，这个对话里不再读它、也不改它。`)
    } else if (changesBox) {
      executeBtn.disabled = true
      changesBox.setText('正在比对…')
      // 方案出来以后，要改的那篇又改过、改了名、换成了别的文件：拿现在的内容比就比错了，也写不进去。
      const moved = (message.vaultWriteSnapshots ?? []).find((one) => {
        const now = this.plugin.vaultFileStat(one.path)
        return !now || now.mtime !== one.mtime || now.size !== one.size
      })
      const checked = moved
        ? Promise.reject(new Error(`《${sceneFileTitle(moved.path)}》后来又改过、改了名或移走了，这份方案对不上它现在的样子。要改就再说一次`))
        : this.plugin.vaultAgent.previewWrites(plan, this.vaultAccess)
      void checked.then((previews) => {
        changesBox.empty()
        const changed = previews.filter((one) => renderNoteChanges(changesBox, one.path, one.before, one.after, this.twinFolder(one.path), hidden))
        hidden.changed()
        shown = new Map(previews.map((one) => [one.path, one.before]))
        // 什么都没变就没有可确认的；带着移动、新建的照样能点。
        if (changed.length === 0 && listed.length === 0) executeBtn.remove()
        else executeBtn.disabled = false
      }, (error: unknown) => {
        // 没给他看过改了什么，就不能让他点确认。
        changesBox.setText(`现在没法改：${error instanceof Error ? error.message : String(error)}。`)
        executeBtn.remove()
        // AI 写好的内容照样看得到、拿得走。
        const kept = changesBox.createEl('ol', { cls: 'ai-linzi-vault-plan-operations' })
        for (const operation of plan.operations.filter((one) => !listed.includes(one))) showOperation(kept, operation)
        if (moved) return
        const again = actions.createEl('button', { text: '再比对一次' })
        again.onclick = () => this.renderMessages()
      })
      if (message.draftRevision) {
        const copyBtn = actions.createEl('button', { text: '另存一份，原来的不动' })
        copyBtn.onclick = () => {
          if (this.plugin.busyCards.has(message.id)) return
          this.plugin.busyCards.add(message.id)
          copyBtn.disabled = true
          executeBtn.disabled = true
          void this.saveRevisionAsNew(message, plan).finally(() => this.plugin.busyCards.delete(message.id))
        }
      }
    }
    executeBtn.onclick = () => {
      if (hidden.waiting.size > 0) {
        for (const one of [...hidden.waiting.values()]) one.show()
        return
      }
      // 卡片出来以后又点了 ×：不能再用旧卡去动那份文件。
      const denied = this.plugin.vaultAgent.planDeniedPath(plan, this.vaultAccess)
      if (denied) {
        new Notice(`《${sceneFileTitle(denied)}》你点过 ×，AI 现在不能动它。要继续，请先把这份文件重新打开。`, 8000)
        return
      }
      if (this.plugin.busyCards.has(message.id)) return
      this.plugin.busyCards.add(message.id)
      executeBtn.disabled = true
      const onlyNew = this.plugin.autoSaveCached() && this.plugin.vaultAgent.isNewNotesOnly(plan)
      // 上次建好、没退回去的，现在还在才算数；移走、删掉的重新建。
      const built: Record<number, string> = onlyNew ? Object.fromEntries(Object.entries(message.vaultExecuteError?.kept ?? {})
        .filter(([, path]) => this.app.vault.getAbstractFileByPath(path) instanceof TFile)) : {}
      let tried: { left: number[]; plan: VaultOrganizePlan } | undefined
      void (async () => {
        try {
          // 上方卡片已经逐项展示完整内容、精确路径与不覆盖边界；用户点击卡片内
          // 的 CTA 就是这次写入确认。普通新建/更新/移动/成品不再弹第二个同义
          // 窗口。只有移入回收站保留额外复核，避免误删与批量误触。
          const ok = trashOnlyPlan
            ? await confirmAction(this.app, {
                title: '再次确认移入回收站',
                message:
                  (trashOperations.length === 1
                    ? `即将把「${trashOperations[0].path}」移入废纸篓/回收站。`
                    : `即将把以下 ${trashOperations.length} 项移入废纸篓/回收站：\n` +
                      trashOperations.slice(0, 10).map((operation) => `· ${operation.path}`).join('\n') +
                      (trashOperations.length > 10 ? `\n…等共 ${trashOperations.length} 项。` : '')) +
                  '\n插件不会永久删除；需要恢复时请到系统废纸篓/回收站（或 Obsidian .trash）操作。',
                confirmLabel: trashOperations.length > 1
                  ? `确认移入回收站（${trashOperations.length} 项）`
                  : '确认移入回收站',
              })
            : true
          if (!ok) {
            executeBtn.disabled = false
            return
          }
          // 只新建的，名字被占了就另起，不再报“已存在”。
          const left = plan.operations.map((_, index) => index).filter((index) => !built[index])
          const ready = onlyNew
            ? this.plugin.vaultAgent.withFreeNames({ ...plan, operations: left.map((index) => plan.operations[index]) })
            : plan
          tried = { left, plan: ready }
          const applied = await this.applyFromCard(message, ready, message.vaultWriteSnapshots, shown)
          if (Object.keys(built).length > 0) {
            // 按方案里的先后排，卡片上列的名字才对得上。
            const fresh = [...(applied.createdNotes ?? [])]
            applied.createdNotes = plan.operations.flatMap((operation, index) => operation.type === 'create_note' ? [built[index] ?? fresh.shift() ?? operation.path] : [])
          }
          if (message.draftRevision) await this.rememberRevisedDraft(applied)
          message.vaultActionId = applied.id
          if (onlyNew) message.createdNotes = applied.createdNotes
          message.vaultExecuteError = undefined
          const weeklyArtifact = applied.createdArtifacts?.find((path) => /\.html$/iu.test(path))
          const weeklySkillMessage = message.localSkillPath
            ?.split('/')
            .includes(WEEKLY_BUSINESS_DASHBOARD_SKILL_NAME) === true
          const latestPendingWeeklyMessage = [...this.messages]
            .reverse()
            .find((item) =>
              !item.vaultActionId &&
              item.localSkillPath?.split('/').includes(WEEKLY_BUSINESS_DASHBOARD_SKILL_NAME),
            )
          // 大正文结果不能影响本机指纹。正常情况下指纹已经随消息保存；若旧
          // WebView 接缝没有带过来，只允许“最新一张尚未执行的周报卡”取回同
          // 一次扫描快照，绝不让历史确认卡误用后来一次扫描。
          const weeklyScan = message.weeklyBusinessScan ?? (
            weeklySkillMessage && latestPendingWeeklyMessage?.id === message.id
              ? this.plugin.vaultAgent.latestWeeklyBusinessScan()
              : undefined
          )
          if (weeklyArtifact && weeklySkillMessage && weeklyScan) {
            try {
              const cached = await this.plugin.commitWeeklyBusinessDashboardCache(
                weeklyScan,
                weeklyArtifact,
              )
              if (cached) {
                // 已升级为顶层单份基线后，从历史消息清掉大数组，避免每周重复占 data.json。
                message.weeklyBusinessScan = undefined
              } else {
                new Notice('看板已生成；本机增量基线未通过校验，下次会安全地重新全量扫描。', 7000)
              }
            } catch (error) {
              console.warn('[ai-linzi] weekly dashboard cache persist failed:', error)
              new Notice('看板已生成；本机增量基线未保存，下次会自动安全地重新全量扫描。', 7000)
            }
          } else if (weeklyArtifact && weeklySkillMessage) {
            new Notice('看板已生成；没有找到对应的本机扫描快照，下次会安全地重新全量扫描。', 7000)
          }
          // 确认卡已执行 → 跨轮任务结清；下一句「继续」不再重新进入旧写入流程。
          if (this.pendingVaultTask) {
            this.vaultBatchToolResults.delete(this.pendingVaultTask.id)
          }
          this.pendingVaultTask = null
          const writtenPaths = [
            ...(applied.createdNotes ?? []),
            ...(applied.updatedNotes ?? []),
          ]
          if (writtenPaths.length === 1) {
            const writtenPath = writtenPaths[0]
            const profile = await readLocalCustomerProfile(this.app, writtenPath)
            if (profile) message.customerCrmSyncPath = writtenPath
          }
          await this.persistNow().catch((error: unknown) => {
            // 文件已经建好、改好，不能因为聊天记录没写进硬盘就说没成：再点一次会多出一份。
            if (!applied.backedUp && !this.plugin.autoSaveCached()) throw error
            console.warn('[ai-linzi] conversation not saved after note change:', error)
          })
          this.renderMessages()
          new Notice(
            (applied.trashedNotes?.length ?? 0) > 0
              ? (applied.trashedNotes?.length ?? 0) === 1
                ? `✅ 已把「${applied.trashedNotes?.[0]}」移入回收站`
                : `✅ 已把 ${applied.trashedNotes?.length} 项移入回收站`
              : writtenPaths.length > 1
                ? `✅ 已完成 Markdown 变更集：新建 ${applied.createdNotes?.length ?? 0} 篇，更新 ${applied.updatedNotes?.length ?? 0} 篇`
                : (applied.createdNotes?.length ?? 0) > 0
                  ? `✅ 已新建笔记「${applied.createdNotes?.[0]}」`
                  : (applied.updatedNotes?.length ?? 0) > 0
                    ? `✅ 已更新笔记「${applied.updatedNotes?.[0]}」`
                : (applied.createdArtifacts?.length ?? 0) > 0
                  ? `✅ 已生成成品「${applied.createdArtifacts?.[0]}」`
              : `✅ 已完成「${plan.title}」：移动/重命名 ${applied.moves.length} 项，新建文件夹 ${applied.createdFolders.length} 个`,
            7000,
          )
        } catch (error) {
          executeBtn.disabled = false
          const failureMessage = error instanceof Error ? error.message : String(error)
          // 失败必须让模型知道：写进本机消息卡片，并挂到跨轮任务上，
          // 下一轮开场作为合成工具结果交回（见 runVaultAgentLoop 开头）。
          const now = Date.now()
          const kept = { ...built }
          for (const [at, operation] of (onlyNew ? tried?.plan.operations ?? [] : []).entries()) {
            if (operation.type === 'create_note' && await this.onDisk(operation.path, draftHash(`${operation.content.trim()}\n`))) kept[tried?.left[at] ?? at] = operation.path
          }
          const someLeft = plan.operations.some((operation, index) => operation.type === 'create_note' && !kept[index])
          message.vaultExecuteError = { message: failureMessage, at: now, ...(someLeft && Object.keys(kept).length > 0 ? { kept } : {}) }
          const lastExecuteError = { planTitle: plan.title, message: failureMessage, at: now }
          this.pendingVaultTask = this.pendingVaultTask
            ? { ...this.pendingVaultTask, intent: 'organize', lastExecuteError, updatedAt: now }
            : {
                id: `vault-task-${now}-${Math.random().toString(36).slice(2, 8)}`,
                goal: `执行整理方案「${plan.title.slice(0, 60)}」`,
                intent: 'organize',
                stage: 'searched',
                candidatePaths: [],
                sourcePaths: [],
                lastExecuteError,
                createdAt: now,
                updatedAt: now,
              }
          await this.persistNow().catch((problem: unknown) => console.warn('[ai-linzi] card state not saved:', problem))
          this.renderMessages()
          new Notice(`执行失败：${failureMessage}`, 9000)
        } finally {
          this.plugin.busyCards.delete(message.id)
        }
      })()
    }
  }

  private renderWriteUndo(parent: HTMLElement, record: VaultActionRecord, alone = false, saveUndone?: () => Promise<void>): void {
    renderUndoLine(parent, record, {
      undo: async (id) => {
        await this.showUndone(await this.plugin.undoVaultWrites(id))
      },
      keepOriginal: (id, path) => this.plugin.keepOriginalCopy(id, path),
      open: (path) => void this.app.workspace.openLinkText(path, '', 'tab'),
      running: (id) => this.plugin.runningActions.has(id),
      saveUndone: saveUndone ?? (async (id) => {
        const paths = await this.plugin.keepUndoneCopies(id)
        new Notice(`已另存为「${paths.join('」「')}」`, 6000)
        void this.app.workspace.openLinkText(paths[0], '', 'tab')
      }),
    }, alone)
  }

  /** 库里还有同名的笔记时，说清楚是哪个文件夹里的那篇；没有同名的不用说。 */
  private twinFolder(path: string): string {
    const name = path.split('/').at(-1)
    if (this.app.vault.getMarkdownFiles().filter((file) => file.name === name).length < 2) return ''
    return path.split('/').slice(0, -1).join('/') || '最外层'
  }

  /** 撤回以后（卡片上点的、命令里点的都一样）：存稿记着的样子跟着退回去，免得把撤回当成用户自己改的。 */
  async showUndone(record: VaultActionRecord): Promise<void> {
    if (record.writesUndoneAt) {
      const restored = (await this.plugin.writtenNotes(record.id).catch(() => [])).filter((note) => note.undone)
      if (stepBackDrafts(this.messages, record.id, restored)) {
        await this.persistNow().catch((error: unknown) => console.warn('[ai-linzi] draft record not saved:', error))
      }
    }
    this.renderMessages()
  }

  /** 动手之前先把这次的编号记到卡片上：改到一半断电，重开后这张卡还找得到撤回。 */
  private async applyFromCard(
    message: WireMessage, plan: VaultOrganizePlan, snapshots: VaultWriteSnapshot[] | undefined, shown: ReadonlyMap<string, string> | undefined,
  ): Promise<VaultActionRecord> {
    const sessionId = this.sessionId
    const mark = (id: string | undefined) => this.patchMessage(sessionId, message.id, (one) => { one.vaultActionId = id })
    try {
      return await this.plugin.applyVaultPlan(plan, snapshots, shown, mark)
    } catch (error) {
      if (message.vaultActionId) {
        // 没改成、也退干净了，卡片恢复成还没执行的样子；有退不回去的，留着让他撤回。
        const left = this.plugin.getVaultActionRecord(message.vaultActionId) ? message.vaultActionId : undefined
        message.vaultActionId = left
        await mark(left).catch((problem: unknown) => console.warn('[ai-linzi] card state not saved:', problem))
      }
      throw error
    }
  }

  /** 存过的稿子改完后，记下改成了什么样。按我们写进去的内容记，不看文件：刚写完那一下他又补了字的，仍算他改过。 */
  private async rememberRevisedDraft(record: VaultActionRecord): Promise<void> {
    const [wrote] = await this.plugin.writtenNotes(record.id).catch(() => [])
    const drafts = wrote ? this.messages.flatMap((message) => message.savedDrafts ?? []).filter((draft) => draft.path === wrote.path) : []
    if (drafts.length === 0) return
    for (const draft of drafts) {
      draft.hash = wrote.after
      draft.revisedBy = [...(draft.revisedBy ?? []), record.id]
    }
    // 笔记已经改好了，这一笔没写进硬盘不能当成没改成。
    await this.persistNow().catch((error: unknown) => console.warn('[ai-linzi] draft record not saved:', error))
  }

  /** 改稿不想动原来那份：用同样的类型另存成新的一篇。 */
  private async saveRevisionAsNew(message: WireMessage, plan: VaultOrganizePlan): Promise<void> {
    const operation = plan.operations[0]
    if (operation?.type !== 'replace_note') return
    const from = message.draftFrom
    const title = from?.title ?? sceneFileTitle(operation.path)
    const output = composeOutput(this.plugin, { skill: '主对话', platform: draftKind(from?.kind ?? '').platform, title, body: operation.content })
    const folder = operation.path.split('/').slice(0, -1).join('/')
    // 原样存的那种，最前面的属性是稿子的一部分：带上改稿那一刻的，不看文件现在变成了什么样。
    const asIs = from?.properties !== undefined
    const content = asIs ? `${from.properties}${operation.content.trim()}\n` : output.content
    await this.saveNewDrafts(message.id, {
      title: '另存一份', summary: '', notes: [], exact: true,
      operations: [{ type: 'create_note', path: `${folder ? `${folder}/` : ''}${output.base}.md`, content }],
    }, [{ title, ...(from?.kind ? { kind: from.kind } : {}), ...(asIs ? { asIs: true as const } : {}) }], false, [], '再点一次刚才那个按钮可以重试')
  }

  /** 咨询闭环第 4 步真实写入后，直接给出最后一步入口，不再让用户猜“继续”怎么说。 */
  private renderConsultationWorkflowTaskOffer(row: HTMLElement, message: WireMessage): void {
    if (!message.consultationWorkflowTaskCreatedAt) return
    const card = row.createDiv({ cls: 'ai-linzi-create-note-card ai-linzi-vault-plan-card' })
    card.createDiv({
      text: '咨询交付闭环 · 已完成 4/5',
      cls: 'ai-linzi-create-note-title',
    })
    card.createDiv({
      text: '✅ 客户档案已写入 · CRM 已同步 · 跟进任务已创建',
      cls: 'ai-linzi-create-note-done',
    })
    const actions = card.createDiv({ cls: 'ai-linzi-create-note-actions' })
    const briefBtn = actions.createEl('button', {
      text: '下一步：生成客户咨询简报',
      cls: 'mod-cta',
    })
    briefBtn.onclick = () => {
      briefBtn.disabled = true
      void (async () => {
        try {
          const sourcePath =
            message.consultationWorkflowSourcePath ?? this.recentConsultationWorkflowSourcePath()
          const source = sourcePath ? this.app.vault.getAbstractFileByPath(sourcePath) : null
          if (sourcePath && this.isExcluded(sourcePath)) throw new Error(EXCLUDED_CURRENT_NOTE_MESSAGE)
          const { runCustomerConsultationBrief } = await import('./customer-consultation-brief')
          const usedPath = await runCustomerConsultationBrief(
            this.plugin,
            source instanceof TFile ? source : undefined,
          )
          if (usedPath && message.consultationWorkflowSourcePath !== usedPath) {
            message.consultationWorkflowSourcePath = usedPath
            await this.persistNow()
          }
        } catch (error) {
          new Notice(`无法生成客户咨询简报：${error instanceof Error ? error.message : String(error)}`, 9000)
        } finally {
          briefBtn.disabled = false
        }
      })()
    }
  }

  /**
   * 咨询简报生成后给出显式修改入口。自然语言直接发送仍然支持；这张卡让不熟悉
   * 指令的用户能看见“写修改要求 → 点按钮 → 生成新版 PNG”的完整闭环。
   */
  private renderConsultationBriefRevisionOffer(row: HTMLElement, message: WireMessage): void {
    const draft = message.consultationBriefDraft
    if (!draft?.markdown.trim() || !draft.pngPath.trim()) return
    const card = row.createDiv({ cls: 'ai-linzi-consultation-revision-card' })
    card.createDiv({ text: '修改这张咨询简报', cls: 'ai-linzi-consultation-revision-title' })
    card.createDiv({
      text: `当前图片：${draft.pngPath}。填写要改的文字后点击按钮，会生成一张新版 PNG；旧图保留。`,
      cls: 'ai-linzi-consultation-revision-description',
    })
    const instruction = card.createEl('textarea', {
      cls: 'ai-linzi-consultation-revision-input',
      attr: {
        rows: '3',
        placeholder: '例如：删掉“你47岁”；把第二条建议改成……',
        'aria-label': '咨询简报修改要求',
      },
    })
    const actions = card.createDiv({ cls: 'ai-linzi-consultation-revision-actions' })
    const openBtn = actions.createEl('button', { text: '打开当前图片' })
    openBtn.onclick = () => {
      const file = this.app.vault.getAbstractFileByPath(draft.pngPath)
      if (!(file instanceof TFile)) {
        new Notice('当前咨询简报图片已被移动或删除')
        return
      }
      void this.app.workspace.getLeaf('tab').openFile(file)
    }
    const reviseBtn = actions.createEl('button', {
      text: '按修改要求重新生成图片',
      cls: 'mod-cta',
    })
    let running = false
    reviseBtn.onclick = () => {
      const request = instruction.value.trim()
      if (!request) {
        new Notice('请先填写要修改的文字')
        instruction.focus()
        return
      }
      if (running || this.sending) {
        new Notice('AI霖子正在处理上一项任务，请完成后再试')
        return
      }
      running = true
      reviseBtn.disabled = true
      openBtn.disabled = true
      instruction.disabled = true
      void (async () => {
        try {
          const { reviseCustomerConsultationBrief } = await import('./customer-consultation-brief')
          await reviseCustomerConsultationBrief(this.plugin, draft, request)
          await this.persistNow()
          this.renderMessages()
        } catch (error) {
          running = false
          reviseBtn.disabled = false
          openBtn.disabled = false
          instruction.disabled = false
          new Notice(`咨询简报修改失败：${friendlyErrorMessage(error instanceof Error ? error.message : String(error))}`, 9000)
        }
      })()
    }
  }

  private renderLocalSkillRunOffer(row: HTMLElement, message: WireMessage): void {
    const records = (message.localSkillRunIds ?? [])
      .map((id) => this.plugin.getLocalSkillRunRecord(id))
      .filter((record): record is LocalSkillRunRecord => Boolean(record))
    if (records.length === 0) return
    const card = row.createDiv({ cls: 'ai-linzi-local-run-card' })
    card.createDiv({ text: '本机执行记录', cls: 'ai-linzi-create-note-title' })
    for (const record of records) {
      const item = card.createDiv({ cls: 'ai-linzi-local-run-item' })
      const status = record.status === 'success'
        ? '✅ 已完成'
        : record.status === 'cancelled'
          ? '已取消'
          : record.status === 'timed_out'
            ? '⏱️ 已超时'
            : '⚠️ 执行失败'
      item.createDiv({
        text: `${status} · ${record.label} · ${(record.durationMs / 1000).toFixed(1)} 秒`,
      })
      if (record.createdOutputs.length > 0) {
        const outputs = item.createDiv({ cls: 'ai-linzi-local-run-outputs' })
        outputs.createSpan({ text: '生成：' })
        for (const output of record.createdOutputs) {
          const open = outputs.createEl('button', { text: output.path })
          open.onclick = () => void this.app.workspace.openLinkText(output.path, '', false)
        }
      }
      if (record.createdOutputs.length > 0 && !record.undoneAt) {
        const undo = item.createEl('button', { text: '移到系统废纸篓' })
        undo.onclick = () => {
          undo.disabled = true
          void (async () => {
            try {
              const ok = await confirmAction(this.app, {
                title: '撤销这次生成文件',
                message:
                  `将把本次新生成的 ${record.createdOutputs.length} 个文件移到系统废纸篓/回收站。` +
                  '如果文件生成后被修改过，插件会停止撤销，避免误删。',
                confirmLabel: '移到废纸篓',
                destructive: true,
              })
              if (!ok) {
                undo.disabled = false
                return
              }
              await this.plugin.undoLocalSkillRun(record.id)
              await this.persistNow()
              this.renderMessages()
              new Notice('✅ 本次生成文件已移到系统废纸篓，可恢复')
            } catch (error) {
              undo.disabled = false
              new Notice(`撤销失败：${(error as Error).message}`, 9000)
            }
          })()
        }
      } else if (record.undoneAt) {
        item.createDiv({ text: '↩️ 生成文件已移到系统废纸篓', cls: 'ai-linzi-create-note-done' })
      }
    }
  }

  private renderVaultQuestionOffer(row: HTMLElement, message: WireMessage): void {
    const question = message.vaultQuestion
    if (!question) return
    const card = row.createDiv({ cls: 'ai-linzi-vault-question-card' })
    card.createDiv({
      text: question.answeredAt ? '✅ 已补充信息，任务已继续' : '回答后会从刚才停下的位置继续',
      cls: 'ai-linzi-vault-question-hint',
    })
    if (question.answeredAt) return
    if (question.options.length > 0) {
      const actions = card.createDiv({ cls: 'ai-linzi-vault-question-options' })
      for (const option of question.options) {
        const button = actions.createEl('button', { text: option })
        button.onclick = () => {
          this.inputEl.value = option
          this.inputEl.focus()
        }
      }
    }
    if (question.allowFreeText) {
      card.createDiv({ text: '也可以直接在输入框补充你的答案。', cls: 'ai-linzi-vault-question-hint' })
    }
  }

  /**
   * 完成态活动流的折叠渲染（0.7.71）。
   * 摘要行是真 <button>（沿用按压反馈与键盘可达），aria-expanded 随状态变化；
   * 明细区默认 hidden，展开后逐行显示，用户随时可以审计每一步做了什么。
   */
  private renderCollapsedActivityFeed(
    row: HTMLElement,
    body: HTMLElement,
    feed: { header: string; lines: string[] },
  ): void {
    row.addClass('ai-linzi-status-done')
    const toggle = body.createEl('button', {
      cls: 'ai-linzi-activity-toggle',
      attr: { 'aria-expanded': 'false', type: 'button' },
    })
    toggle.createSpan({ text: feed.header, cls: 'ai-linzi-activity-summary' })
    const moreEl = toggle.createSpan({
      text: `展开 ${feed.lines.length} 步`,
      cls: 'ai-linzi-activity-more',
    })
    const detail = body.createDiv({ cls: 'ai-linzi-activity-detail' })
    for (const line of feed.lines) {
      detail.createDiv({ text: line, cls: 'ai-linzi-activity-line' })
    }
    detail.hide()
    toggle.onclick = () => {
      const open = toggle.getAttribute('aria-expanded') === 'true'
      toggle.setAttribute('aria-expanded', open ? 'false' : 'true')
      detail.toggle(!open)
      moreEl.setText(open ? `展开 ${feed.lines.length} 步` : '收起')
    }
  }

  private renderArticleVideoReviewCard(row: HTMLElement, message: WireMessage): void {
    const review = message.articleVideoReview
    if (!review) return
    const card = row.createDiv({ cls: `ai-linzi-article-video-review is-${review.phase}` })
    const stateText: Record<ArticleVideoReviewState['phase'], string> = {
      draft: '脚本待确认',
      revising: '正在按你的要求修改…',
      superseded: '已有更新版本',
      confirmed: '脚本已确认',
      'setup-required': '首次设置后自动继续',
      running: '正在自动生成视频…',
      cancelled: '已取消',
      failed: '生成中断，脚本仍已保留',
      complete: '视频已生成',
    }
    card.createDiv({ text: stateText[review.phase], cls: 'ai-linzi-article-video-review-state' })
    if (review.error) {
      card.createDiv({ text: review.error, cls: 'ai-linzi-article-video-review-error' })
    }
    if (review.phase === 'superseded' || review.phase === 'cancelled') return
    if (review.phase === 'revising' || review.phase === 'running' || review.phase === 'confirmed') {
      card.createDiv({
        text: review.phase === 'revising'
          ? '文章和上一版脚本已锁定，请稍候。'
          : '已进入自动检测、配音、HTML 动效和 MP4 渲染，不需要再逐步确认。',
        cls: 'ai-linzi-article-video-review-hint',
      })
      return
    }
    if (review.phase === 'complete') {
      card.createDiv({
        text: review.outputPath ? `成片：${review.outputPath}` : '成片已生成。',
        cls: 'ai-linzi-article-video-review-hint',
      })
      if (review.outputPath) {
        const open = card.createEl('button', {
          text: '打开成片',
          cls: 'mod-cta',
          attr: { type: 'button' },
        })
        open.onclick = () => {
          const opener = this.app as unknown as {
            openWithDefaultApp?: (path: string) => Promise<void>
          }
          void opener.openWithDefaultApp?.(review.outputPath ?? '')
        }
      }
      card.createDiv({
        text: '发现读音、字幕、镜头、画面或时长需要调整时，直接在输入框说明；AI霖子会沿用这版脚本继续修改，新成片另存且不覆盖当前文件。',
        cls: 'ai-linzi-article-video-review-hint',
      })
      return
    }
    if (review.phase === 'setup-required' && review.setup) {
      card.createDiv({
        text: review.setup.message ?? '完成首次设置后会从当前脚本继续。',
        cls: 'ai-linzi-article-video-review-hint',
      })
      if (review.setup.kind === 'fish-audio') {
        const steps = card.createEl('ol', { cls: 'ai-linzi-article-video-setup-steps' })
        steps.createEl('li', { text: '点击“打开 AI霖子设置”。' })
        steps.createEl('li', { text: '填写自己的 Fish Audio API Key 和音色 ID并保存。' })
        steps.createEl('li', { text: '回到这里点击“配置完成，继续生成”。' })
        const actions = card.createDiv({ cls: 'ai-linzi-article-video-review-actions' })
        const settings = actions.createEl('button', {
          text: '打开 AI霖子设置',
          attr: { type: 'button' },
        })
        settings.onclick = () => this.plugin.openPluginSettings()
        const retry = actions.createEl('button', {
          text: '配置完成，继续生成',
          cls: 'mod-cta',
          attr: { type: 'button' },
        })
        retry.onclick = () => void this.confirmArticleVideoReview(message)
        return
      }
      const missing = review.setup.missing?.join('、') || 'Node.js 22+、FFmpeg'
      card.createDiv({
        text: `缺少：${missing}`,
        cls: 'ai-linzi-article-video-review-missing',
      })
      const steps = card.createEl('ol', { cls: 'ai-linzi-article-video-setup-steps' })
      const actions = card.createDiv({ cls: 'ai-linzi-article-video-review-actions' })
      const missingKinds = (review.setup.missing ?? []).flatMap((item) =>
        item.startsWith('Node.js')
          ? ['node' as const]
          : item.startsWith('FFmpeg')
            ? ['ffmpeg' as const]
            : item.startsWith('HyperFrames')
              ? ['hyperframes' as const]
              : [],
      )
      const localAiPrompt = buildArticleVideoLocalAiInstallPrompt({
        platform: review.setup.platform,
        missing: missingKinds,
      })
      steps.createEl('li', {
        text: '不熟悉终端时，点击“复制给本机 AI 安装”，粘贴给 WorkBuddy、Codex 或 Claude Code；它会先检测，再逐项征求确认。',
      })
      const copyLocalAi = actions.createEl('button', {
        text: '复制给本机 AI 安装',
        attr: { type: 'button' },
      })
      copyLocalAi.onclick = async () => {
        await navigator.clipboard.writeText(localAiPrompt)
        new Notice('已复制完整安装求助指令，可粘贴给本机 AI。')
      }
      if (review.setup.platform === 'macos') {
        steps.createEl('li', { text: '如果还没有 Homebrew，先复制官方命令，在 Mac“终端”粘贴执行。' })
        steps.createEl('li', { text: '在终端执行：brew install node ffmpeg。' })
        steps.createEl('li', { text: `再执行：${ARTICLE_VIDEO_HYPERFRAMES_INSTALL_COMMAND}。` })
        steps.createEl('li', { text: '全部安装结束后重启 Obsidian，再点击“安装完成，重新检测并继续”。' })
        const copy = actions.createEl('button', {
          text: '复制 Homebrew 官方安装命令',
          attr: { type: 'button' },
        })
        copy.onclick = async () => {
          await navigator.clipboard.writeText(ARTICLE_VIDEO_HOMEBREW_INSTALL_COMMAND)
          new Notice('已复制 Homebrew 官方安装命令。')
        }
        const help = actions.createEl('button', { text: '打开 Homebrew 官方说明', attr: { type: 'button' } })
        help.onclick = () => window.open(ARTICLE_VIDEO_HOMEBREW_INSTALL_URL, '_blank', 'noopener')
      } else if (review.setup.platform === 'windows') {
        steps.createEl('li', { text: '先安装或更新微软 App Installer，以获得 WinGet。' })
        steps.createEl('li', { text: '在 PowerShell 依次安装 Node.js LTS 与 FFmpeg。' })
        steps.createEl('li', { text: `再执行：${ARTICLE_VIDEO_HYPERFRAMES_INSTALL_COMMAND}。` })
        steps.createEl('li', { text: '全部安装结束后重启 Obsidian，再点击“安装完成，重新检测并继续”。' })
        const installer = actions.createEl('button', {
          text: '安装微软 App Installer',
          attr: { type: 'button' },
        })
        installer.onclick = () =>
          window.open(ARTICLE_VIDEO_WINDOWS_APP_INSTALLER_URL, '_blank', 'noopener')
      } else {
        steps.createEl('li', { text: '当前系统请手动安装 Node.js 22+、FFmpeg 与 HyperFrames。' })
        steps.createEl('li', { text: '完成后回到这里重新检测。' })
      }
      const nodeHelp = actions.createEl('button', { text: 'Node.js 官方下载', attr: { type: 'button' } })
      nodeHelp.onclick = () => window.open(ARTICLE_VIDEO_NODE_INSTALL_URL, '_blank', 'noopener')
      const ffmpegHelp = actions.createEl('button', { text: 'FFmpeg 官方下载', attr: { type: 'button' } })
      ffmpegHelp.onclick = () => window.open(ARTICLE_VIDEO_FFMPEG_INSTALL_URL, '_blank', 'noopener')
      const hyperframesHelp = actions.createEl('button', { text: 'HyperFrames 安装说明', attr: { type: 'button' } })
      hyperframesHelp.onclick = () => window.open(ARTICLE_VIDEO_HYPERFRAMES_INSTALL_URL, '_blank', 'noopener')
      const copyHyperframes = actions.createEl('button', {
        text: '复制 HyperFrames 安装命令',
        attr: { type: 'button' },
      })
      copyHyperframes.onclick = async () => {
        await navigator.clipboard.writeText(ARTICLE_VIDEO_HYPERFRAMES_INSTALL_COMMAND)
        new Notice('已复制 HyperFrames 安装命令。')
      }
      const retry = actions.createEl('button', {
        text: '安装完成，重新检测并继续',
        cls: 'mod-cta',
        attr: { type: 'button' },
      })
      retry.onclick = () => void this.confirmArticleVideoReview(message)
      return
    }

    card.createDiv({
      text: review.phase === 'failed'
        ? '你可以继续在输入框修改脚本，也可以从当前脚本重新检测并生成。'
        : '没有额外弹窗。需要修改就直接回复；确认后系统才会检测环境并生成。',
      cls: 'ai-linzi-article-video-review-hint',
    })
    const actions = card.createDiv({ cls: 'ai-linzi-article-video-review-actions' })
    const confirm = actions.createEl('button', {
      text: review.phase === 'failed' ? '重新检测并继续生成' : '脚本确认，生成视频',
      cls: 'mod-cta',
      attr: { type: 'button' },
    })
    confirm.onclick = () => void this.confirmArticleVideoReview(message)
    const cancel = actions.createEl('button', { text: '取消', attr: { type: 'button' } })
    cancel.onclick = () => void this.cancelArticleVideoReview(message)
  }

  private renderHistoryCut(): void {
    this.listEl.createDiv({ text: '以上对话 AI 不会再看', cls: 'ai-linzi-history-cut' })
  }

  private renderMessages(thinking = false) {
    this.refreshAuthorizedContentUi()
    this.listEl.empty()
    if (this.messages.length === 0) {
      // 空状态排版规范(2026-07-30 Alina 反馈):标题下所有文字进同一个 body 容器,
      // 同字号、同行宽、同对齐;不允许再出现两套字号/宽度。
      // 0.7.71 分两态:未连接仍是完整三步引导(功能门禁,不能为简洁删),
      // 已连接收成一句价值主张 + 3 个起手式 + 降权的网页版入口。
      const connected = Boolean(this.plugin.getApiToken())
      const empty = this.listEl.createDiv({
        cls: connected ? 'ai-linzi-empty is-ready' : 'ai-linzi-empty',
      })
      if (!connected) {
        empty.createDiv({ text: '👋 我是 AI霖子', cls: 'ai-linzi-empty-title' })
      }
      const body = empty.createDiv({ cls: 'ai-linzi-empty-body' })
      if (!connected) {
        // 未连接:主动给三步引导,不让用户发了消息撞报错才发现没配密钥
        body.createDiv({
          text: '第一次使用,先完成连接(约 1 分钟):',
          cls: 'ai-linzi-empty-sub',
        })
        const steps = body.createEl('ol', { cls: 'ai-linzi-empty-steps' })
        steps.createEl('li', { text: '到 AI霖子网页版「连接中心」生成你的连接密钥' })
        steps.createEl('li', { text: '在插件设置页粘贴密钥,点「测试连接」' })
        steps.createEl('li', { text: '回到这里,说出第一句话' })
        const btn = body.createEl('button', {
          text: '打开插件设置',
          cls: 'ai-linzi-empty-btn',
        })
        btn.onclick = () => this.plugin.openPluginSettings()
      } else {
        body.createDiv({
          text: '从一篇笔记开始,或者直接问我。',
          cls: 'ai-linzi-empty-lede',
        })
        // 起手式只做两件事之一:把话填进输入框,或打开已有菜单。
        // 绝不自动发送、绝不直接调用技能、绝不产生任何积分消耗(0.7.71 硬约束)。
        const starters = body.createDiv({ cls: 'ai-linzi-empty-starters' })
        const addStarter = (
          icon: string,
          label: string,
          hint: string,
          onPick: (evt: MouseEvent) => void,
        ) => {
          const btn = starters.createEl('button', {
            cls: 'ai-linzi-starter-btn',
            attr: { title: hint, 'aria-label': `${label}：${hint}`, type: 'button' },
          })
          const mark = btn.createDiv({ cls: 'ai-linzi-starter-icon' })
          setIcon(mark, icon)
          // 只留一行大字。说明文字仍保留在 title 与 aria-label 里——
          // 「只填输入框 / 选中才执行」这个承诺不能丢，只是不再占视觉。
          btn.createSpan({ text: label, cls: 'ai-linzi-starter-label' })
          btn.onclick = onPick
        }
        const fillInput = (text: string) => {
          this.inputEl.value = text
          this.inputEl.focus()
        }
        addStarter('file-text', '处理当前笔记', '填进输入框，你改完再发', () => {
          this.lockStarterNote()
          fillInput('总结当前这篇笔记的要点')
        })
        addStarter('search', '在知识库里找资料', '填进输入框，你改完再发', () =>
          fillInput('在我的知识库里找找跟这篇笔记相关的资料'),
        )
        addStarter('sparkles', '用一个技能', '打开「技能」菜单，选中才执行', (evt) => {
          const menu = new Menu()
          this.buildSkillMenu(menu)
          this.showMenuForButton(menu, this.skillMenuBtn ?? this.inputEl, evt)
        })
      }
      const link = body.createDiv({
        cls: connected ? 'ai-linzi-empty-link is-quiet' : 'ai-linzi-empty-link',
      })
      // 文案压短到能在一行放下：原来的长句在 320px 面板里会把「分」字孤零零挤到第二行。
      link.createSpan({ text: '网页版 ' })
      link.createEl('a', { text: 'chat.alinalinzi.com', href: 'https://chat.alinalinzi.com' })
      link.createSpan({ text: ' · 注册与充值积分' })
      return
    }
    let latestFolderOfferIndex = -1
    const latestPendingPptOfferByPath = new Map<string, string>()
    const draftMarks = this.readsDraftMarks()
    for (let index = 0; index < this.messages.length; index++) {
      const candidate = this.messages[index]
      if (candidate.role !== 'assistant') continue
      const candidateText = candidate.parts.map((part) => part.text).join('')
      const candidateVaultPlan = extractVaultOrganizePlan(candidateText)
      const candidatePpt = candidateVaultPlan.plan?.operations.length === 1 &&
        candidateVaultPlan.plan.operations[0].type === 'create_artifact' &&
        candidateVaultPlan.plan.operations[0].format === 'pptx'
        ? candidateVaultPlan.plan.operations[0]
        : null
      if (candidatePpt && !candidate.vaultActionId) {
        latestPendingPptOfferByPath.set(candidatePpt.path, candidate.id)
      }
      const candidateSkill = extractPluginSkillSuggestions(candidateVaultPlan.cleanText, '')
      const candidateLocalSkill = extractCreateLocalSkillBlocks(candidateSkill.cleanText)
      const candidateNote = extractCreateNoteBlocks(candidateLocalSkill.cleanText, draftMarks)
      const candidateFolders = extractCreateFolderBlocks(candidateNote.cleanText)
      if (candidateFolders.folders.length > 0) latestFolderOfferIndex = index
    }
    for (let mi = 0; mi < this.messages.length; mi++) {
      const m = this.messages[mi]
      if (mi > 0 && this.messages[mi - 1].id === this.historyCutAfterId) this.renderHistoryCut()
      const row = this.listEl.createDiv({
        cls: `ai-linzi-msg ai-linzi-msg-${m.role}`,
      })
      const body = row.createDiv({ cls: 'ai-linzi-msg-body' })
      this.enableMessageTextSelection(body)
      const text = m.parts.map((p) => p.text).join('')
      if (m.illustrationDelivery) {
        const sessionId = this.sessionId
        renderIllustrationDelivery(body, this.plugin, m.illustrationDelivery,
          (state) => this.saveIllustrationDelivery(sessionId, m.id, state))
        if (m.illustrationDelivery.phase === 'complete') this.renderArticleIllustrationEditOffer(body, {
          kind: 'article-illustration-edit-offer', notePath: m.illustrationDelivery.notePath,
          summary: '需要调整时，可以修改其中一张配图。',
        })
        continue
      }
      if (m.localSkillStatus) {
        // 活动流/技能状态条：区别于正文气泡的紧凑样式；进行中(⚙️开头)带持续动效。
        row.addClass('ai-linzi-status-row')
        if (text.startsWith('⚙️')) row.addClass('ai-linzi-status-working')
        // 完成态折叠(0.7.71)：默认只留一行摘要，明细收进可展开区。
        // 消息正文仍整条保存，展开即可看到全部步骤——不是用 CSS 把内容藏死。
        const finished = parseFinishedActivityFeed(text)
        if (finished) {
          this.renderCollapsedActivityFeed(row, body, finished)
          continue
        }
      }
      if (m.role === 'assistant') {
        let previousUserText = ''
        for (let j = mi - 1; j >= 0; j--) {
          if (this.messages[j].role === 'user') {
            previousUserText = this.messages[j].parts.map((p) => p.text).join('')
            break
          }
        }
        const vaultPlanResult = extractVaultOrganizePlan(text)
        const skillResult = extractPluginSkillSuggestions(vaultPlanResult.cleanText, previousUserText)
        // 对话创建本地 Skill(v0.6.47)：先剥整个 Skill 块，避免其中的协议示例
        // 被后续“新建笔记/文件夹”解析器误当成独立写入动作。
        const localSkillCreateResult = extractCreateLocalSkillBlocks(skillResult.cleanText)
        // 对话直接创建笔记(v0.6.34):先剥标记块,确认卡在正文渲染后追加
        const createResult = extractCreateNoteBlocks(localSkillCreateResult.cleanText, draftMarks)
        const folderResult = extractCreateFolderBlocks(createResult.cleanText)
        const cleanText = folderResult.cleanText
        const patch = parseNotePatch(cleanText)
        void MarkdownRenderer.render(this.app, patch?.displayText ?? cleanText, body, '', this)
        if (m.savedDrafts?.length) this.renderSavedDrafts(body, m, text, this.wordsForDraft(previousUserText, '', m).join('\n'))
        if (m.readReceipt && !m.readReceipt.hidden) {
          this.renderReadReceipt(row, m.readReceipt)
        }
        if (m.articleVideoReview) {
          this.renderArticleVideoReviewCard(row, m)
          continue
        }
        if (m.localSkillChoice) {
          renderLocalSkillChoiceCard({
            isBusy: () => this.sending,
            choose: async (_message, path) => this.resumeLocalSkillChoice(m, path),
          }, row, m)
        }
        if (m.skillUpdateOffer) this.renderSkillUpdateOffer(row, m)
        if (m.vaultQuestion) this.renderVaultQuestionOffer(row, m)
        if ((m.localSkillRunIds?.length ?? 0) > 0) this.renderLocalSkillRunOffer(row, m)
        if (m.consultationBriefDraft) this.renderConsultationBriefRevisionOffer(row, m)
        if (localSkillCreateResult.blocks.length > 0) {
          this.renderCreateLocalSkillOffers(row, localSkillCreateResult.blocks, m)
        }
        if (localSkillCreateResult.invalidBlocks > 0) {
          const invalidCard = row.createDiv({ cls: 'ai-linzi-create-note-card' })
          invalidCard.createDiv({
            text: '⚠️ Skill 包格式没有通过本机校验，本次没有写入任何文件。请让 AI霖子重新生成完整 Skill 包；不要只回复“确认”。',
            cls: 'ai-linzi-create-note-preview',
          })
        }
        if (createResult.blocks.length > 0 && !m.savedDrafts?.length) {
          if (this.plugin.autoSaveCached()) this.renderUnsavedDrafts(body, m, text, this.wordsForDraft(previousUserText, '', m).join('\n'))
          else this.renderCreateNoteOffers(row, createResult.blocks)
        }
        if (folderResult.invalidStructurePlan) {
          const invalidCard = row.createDiv({ cls: 'ai-linzi-create-note-card' })
          invalidCard.createDiv({
            text: '⚠️ 目录方案格式不完整，本次没有创建或修改任何内容。请让 AI霖子重新生成完整方案。',
            cls: 'ai-linzi-create-note-preview',
          })
        }
        if (folderResult.plans.length > 0) {
          for (const plan of folderResult.plans) {
            this.renderCreateFolderOffer(row, plan.folders, plan, mi === latestFolderOfferIndex)
          }
        } else if (folderResult.folders.length > 0) {
          this.renderCreateFolderOffer(row, folderResult.folders, undefined, mi === latestFolderOfferIndex)
        }
        // 存过的是标记里那份、方案是另一份的，方案的确认卡还在。
        if (vaultPlanResult.plan && (!m.savedDrafts?.length || createResult.blocks.length > 0)) {
          const pendingPpt = vaultPlanResult.plan.operations.length === 1 &&
            vaultPlanResult.plan.operations[0].type === 'create_artifact' &&
            vaultPlanResult.plan.operations[0].format === 'pptx'
            ? vaultPlanResult.plan.operations[0]
            : null
          const superseded = Boolean(
            pendingPpt &&
            !m.vaultActionId &&
            latestPendingPptOfferByPath.get(pendingPpt.path) !== m.id,
          )
          this.renderVaultPlanOffer(row, vaultPlanResult.plan, m, superseded)
        }
        if (m.consultationWorkflowTaskCreatedAt) {
          this.renderConsultationWorkflowTaskOffer(row, m)
        }
        if (m.articleIllustrationEditOffer) {
          this.renderArticleIllustrationEditOffer(row, m.articleIllustrationEditOffer)
          continue
        }
        if (m.imageResult) {
          this.renderChatIllustrationResult(row, m)
          continue
        }
        if (m.aiImageResult) {
          this.renderAiImageResult(row, m)
          continue
        }
        if (patch) this.renderPatchCards(row, patch)
        // 只显示本轮真正需要的动作。普通回复不再固定挂“存为笔记/更新当前笔记”；
        // 用户用自然语言提出写入要求后，插件会显示锁定目标的专用确认卡。
        if (!vaultPlanResult.plan && text.trim().length > 0 && !text.startsWith('⚠️')) {
          const hasMessageActions = Boolean(patch) || skillResult.suggestions.length > 0
          const bar = hasMessageActions
            ? row.createDiv({ cls: 'ai-linzi-msg-actions' })
            : null
          const patched = patch && m.vaultActionId ? this.plugin.getVaultActionRecord(m.vaultActionId) : undefined
          if (patch && m.vaultActionId) {
            // 还在写、上次写到一半断了、已经撤回的，由下面那行说清楚。
            if (!patched?.pending && !patched?.writesUndoneAt) bar?.createSpan({ text: '已改好', cls: 'ai-linzi-create-note-done' })
            if (patched) this.renderWriteUndo(row, patched)
          } else if (patch) {
            const applyBtn = bar?.createEl('button', {
              text: `✅ 一键应用 ${patch.operations.length} 处修改`,
              cls: 'ai-linzi-apply-patch',
            })
            if (applyBtn) applyBtn.onclick = () => void this.applyPatchToCurrentNote(patch, applyBtn, m)
          }
          for (const suggestion of skillResult.suggestions) {
            const skillBtn = bar?.createEl('button', {
              text:
                suggestion.actionId === 'illustration' && isArticleIllustrationEditIntent(previousUserText)
                  ? '🖼️ 修改当前文章配图'
                  : `⚡ ${suggestion.label}`,
              cls: 'ai-linzi-suggested-skill',
            })
            if (skillBtn) skillBtn.onclick = () => void this.runSuggestedSkill(suggestion, previousUserText)
          }
        }
      } else {
        if ((m.imageAttachmentNames?.length ?? 0) > 0) {
          body.createDiv({
            text: `📷 ${m.imageAttachmentNames?.join('、')}`,
            cls: 'ai-linzi-msg-attachment-summary',
          })
        }
        body.createDiv({ text, cls: 'ai-linzi-msg-user-text' })
      }
    }
    if (this.messages.at(-1)?.id === this.historyCutAfterId) this.renderHistoryCut()
    if (this.longDocumentTask) this.renderLongDocumentProgress(this.longDocumentTask)
    if (thinking && !this.longDocumentTask) {
      const row = this.listEl.createDiv({ cls: 'ai-linzi-msg ai-linzi-msg-assistant' })
      const body = row.createDiv({ cls: 'ai-linzi-msg-body', text: 'AI霖子思考中…' })
      this.enableMessageTextSelection(body)
    }
    this.listEl.scrollTop = this.listEl.scrollHeight
  }

  private renderLongDocumentProgress(task: LongDocumentTaskState): void {
    const row = this.listEl.createDiv({
      cls: 'ai-linzi-msg ai-linzi-msg-assistant ai-linzi-long-document-progress',
    })
    const body = row.createDiv({ cls: 'ai-linzi-msg-body' })
    const completed = Math.min(task.nextIndex, task.chunks.length)
    const title =
      task.stage === 'synthesizing'
        ? '正在合并全部段落并完成你的任务…'
        : task.stage === 'paused'
          ? `长文任务暂停在 ${completed}/${task.chunks.length} 段`
          : `正在处理长文档 ${completed + 1}/${task.chunks.length} 段…`
    body.createEl('strong', { text: title })
    body.createDiv({
      text: `${task.filename} · ${task.totalChars.toLocaleString('zh-CN')} 字`,
      cls: 'ai-linzi-long-document-meta',
    })
    const progress = body.createEl('progress', {
      cls: 'ai-linzi-long-document-progress-bar',
      attr: { max: String(task.chunks.length + 1) },
    })
    progress.value = task.stage === 'synthesizing' ? task.chunks.length : completed
    if (task.error) {
      body.createDiv({ text: task.error, cls: 'ai-linzi-long-document-error' })
    }
    if (task.stage === 'paused') {
      const actions = body.createDiv({ cls: 'ai-linzi-msg-actions' })
      const resumeBtn = actions.createEl('button', { text: '继续处理', cls: 'mod-cta' })
      resumeBtn.onclick = () => void this.resumeLongDocumentTask()
      const cancelBtn = actions.createEl('button', { text: '取消任务' })
      cancelBtn.onclick = () => this.cancelLongDocumentTask()
    }
  }

  private enableMessageTextSelection(body: HTMLElement): void {
    installMessageTextSelection(body, {
      getSelection: () => window.getSelection(),
      showCopyMenu: (event, selectedText) => {
        const menu = new Menu()
        menu.addItem((item) =>
          item
            .setTitle('复制')
            .setIcon('copy')
            .onClick(async () => {
              await navigator.clipboard.writeText(selectedText)
              new Notice('已复制选中的文字')
            }),
        )
        menu.showAtMouseEvent(event)
      },
    })
  }

  private renderArticleIllustrationEditOffer(
    row: HTMLElement,
    offer: ArticleIllustrationEditOffer,
  ): void {
    const card = row.createDiv({ cls: 'ai-linzi-illustration-edit-offer' })
    card.createDiv({ text: offer.summary, cls: 'ai-linzi-illustration-edit-summary' })
    const button = card.createEl('button', {
      text: '🖼️ 修改某一张配图',
      cls: 'ai-linzi-apply-patch',
    })
    button.onclick = async () => {
      if (this.isExcluded(offer.notePath)) {
        new Notice(EXCLUDED_CURRENT_NOTE_MESSAGE, 7000)
        return
      }
      const target = this.app.vault.getAbstractFileByPath(offer.notePath)
      if (!(target instanceof TFile)) {
        new Notice('原文章已经移动或删除，请打开要修改的文章后重试')
        return
      }
      const active = this.plugin.rememberCurrentMarkdownFile()
      if (active?.path !== target.path) {
        await this.app.workspace.getLeaf('tab').openFile(target)
      }
      await runArticleIllustrationEdit(this.plugin)
    }
  }

  private renderAiImageResult(row: HTMLElement, message: WireMessage): void {
    const result = message.aiImageResult
    if (!result) return
    const card = row.createDiv({ cls: 'ai-linzi-chat-image-result' })
    const localFile = this.app.vault.getAbstractFileByPath(result.savedPath)
    const src = localFile instanceof TFile
      ? this.app.vault.getResourcePath(localFile)
      : result.imageUrl
    if (/^(?:app:|https?:\/\/|data:image\/)/i.test(src)) {
      card.createEl('img', { attr: { src, alt: 'AI 生成图片' } })
    } else {
      card.createDiv({ text: '图片文件已经移动或不存在。', cls: 'ai-linzi-image-error' })
    }
    const meta = card.createDiv({ cls: 'ai-linzi-chat-image-meta' })
    const batchLabel = result.batchIndex && result.batchTotal
      ? `第 ${result.batchIndex}/${result.batchTotal} 张${result.label ? ` · ${result.label}` : ''}`
      : result.label ?? ''
    meta.createEl('strong', {
      text: [batchLabel, result.ratio, '已自动保存'].filter(Boolean).join(' · '),
    })
    meta.createSpan({ text: result.savedPath })
    if (result.articleCandidate) {
      meta.createSpan({ text: `建议放在「${result.articleCandidate.anchor}」之后` })
    }
    const actions = card.createDiv({ cls: 'ai-linzi-chat-image-actions' })
    const continueBtn = actions.createEl('button', { text: '继续修改这张' })
    continueBtn.onclick = () => {
      this.activeImageMessageId = message.id
      if (!this.inputEl.value.trim()) this.inputEl.value = '修改这张图：'
      this.inputEl.focus()
    }
    const inserted = Boolean(result.articleCandidate?.insertedPath || result.insertedNotePath)
    const insertBtn = actions.createEl('button', {
      text: inserted ? '✅ 已插入当前笔记' : '插入当前笔记',
      cls: 'ai-linzi-apply-patch',
    })
    insertBtn.disabled = inserted
    insertBtn.onclick = async () => {
      insertBtn.disabled = true
      insertBtn.setText('正在插入…')
      try {
        if (result.articleCandidate) {
          result.articleCandidate.insertedPath = await insertChatIllustrationIntoNote(
            this.plugin,
            result.articleCandidate,
          )
        } else {
          await insertSavedAiImageIntoCurrentNote(this.plugin, result.savedPath)
          result.insertedNotePath = this.plugin.rememberCurrentMarkdownFile()?.path || '已插入'
        }
        await this.persistNow()
        this.renderMessages()
      } catch (error) {
        insertBtn.disabled = false
        insertBtn.setText('插入当前笔记')
        new Notice(`插入图片失败：${error instanceof Error ? error.message : String(error)}`, 9000)
      }
    }
  }

  private renderChatIllustrationResult(row: HTMLElement, message: WireMessage): void {
    const candidate = message.imageResult
    if (!candidate) return
    const card = row.createDiv({ cls: 'ai-linzi-chat-image-result' })
    if (/^(?:https?:\/\/|data:image\/)/i.test(candidate.imageUrl)) {
      card.createEl('img', {
        attr: { src: candidate.imageUrl, alt: candidate.title || 'AI 生成的文章配图' },
      })
    } else {
      card.createDiv({ text: '候选图片地址已失效，请重新生成。', cls: 'ai-linzi-image-error' })
    }
    const meta = card.createDiv({ cls: 'ai-linzi-chat-image-meta' })
    meta.createEl('strong', { text: candidate.title || '新增配图' })
    meta.createSpan({ text: `放在「${candidate.anchor}」之后` })
    const actions = card.createDiv({ cls: 'ai-linzi-chat-image-actions' })
    const insertBtn = actions.createEl('button', {
      text: candidate.insertedPath ? '✅ 已插入当前笔记' : '插入当前笔记',
      cls: 'ai-linzi-apply-patch',
    })
    insertBtn.disabled = Boolean(candidate.insertedPath)
    insertBtn.onclick = async () => {
      insertBtn.disabled = true
      insertBtn.setText('正在插入…')
      try {
        candidate.insertedPath = await insertChatIllustrationIntoNote(this.plugin, candidate)
        await this.persistNow()
        this.renderMessages()
        new Notice(`✅ 配图已插入「${candidate.articleTitle}」对应段落`, 7000)
      } catch (error) {
        insertBtn.disabled = false
        insertBtn.setText('插入当前笔记')
        new Notice(`插入配图失败：${error instanceof Error ? error.message : String(error)}`, 9000)
      }
    }
    const regenerateBtn = actions.createEl('button', { text: '重新生成' })
    regenerateBtn.onclick = () => void this.regenerateChatIllustration(message)
  }

  private async regenerateChatIllustration(message: WireMessage): Promise<void> {
    const previous = message.imageResult
    if (!previous) return
    const file = this.app.vault.getAbstractFileByPath(previous.notePath)
    if (!(file instanceof TFile)) {
      new Notice('原笔记已经移动或不存在，无法重新生成')
      return
    }
    if (this.isExcluded(file.path)) {
      new Notice(EXCLUDED_CURRENT_NOTE_MESSAGE, 7000)
      return
    }
    const notice = new Notice('🎨 正在结合当前文章重新生成候选图…', 0)
    try {
      message.imageResult = await generateArticleIllustrationFromChat(
        this.plugin,
        previous.instruction,
        { filename: file.name, text: await this.app.vault.cachedRead(file), path: file.path },
        { ratio: previous.ratio ?? '16:9' },
      )
      const candidate = message.imageResult
      message.parts = [{
        type: 'text',
        text: `已重新生成候选配图，准备放在「${candidate.anchor}」之后。确认后再插入文章。`,
      }]
      await this.persistNow()
    } catch (error) {
      new Notice(`重新生成失败：${error instanceof Error ? error.message : String(error)}`, 9000)
    } finally {
      notice.hide()
      this.renderMessages()
    }
  }

  private renderPatchCards(row: HTMLElement, patch: ParsedNotePatch): void {
    const list = row.createDiv({ cls: 'ai-linzi-note-patch' })
    patch.operations.forEach((op, index) => {
      const card = list.createDiv({ cls: 'ai-linzi-note-patch-item' })
      card.createDiv({ text: `修改 ${index + 1}${op.all ? ' · 全文同类位置' : ''}`, cls: 'ai-linzi-patch-title' })
      card.createDiv({ text: '原文', cls: 'ai-linzi-patch-label' })
      card.createDiv({ text: op.old, cls: 'ai-linzi-patch-text ai-linzi-patch-old' })
      card.createDiv({ text: '改为', cls: 'ai-linzi-patch-label' })
      card.createDiv({ text: op.new || '（删除）', cls: 'ai-linzi-patch-text ai-linzi-patch-new' })
      if (op.reason) card.createDiv({ text: op.reason, cls: 'ai-linzi-patch-reason' })
    })
  }

  private async runSuggestedSkill(
    suggestion: PluginSkillSuggestion,
    previousUserText: string,
  ): Promise<void> {
    if (this.skillBlockedByExclusion(suggestion.actionId)) return
    if (suggestion.actionId === 'illustration' && isArticleIllustrationEditIntent(previousUserText)) {
      await runArticleIllustrationEdit(this.plugin, previousUserText)
      return
    }
    if (suggestion.actionId === 'wechat-writer') {
      // 刚在对话里说过要写什么，弹窗里先填好，不用再说一遍。
      await runWechatWriter(this.plugin, this.deniedHere(), previousUserText.trim())
      return
    }
    const action = SKILL_ACTIONS.find((item) => item.id === suggestion.actionId)
    if (!action) {
      new Notice(`插件暂不支持「${suggestion.label}」`)
      return
    }
    await action.fn(this.plugin, this.deniedHere())
  }

  private async applyPatchToCurrentNote(
    patch: ParsedNotePatch,
    button: HTMLButtonElement,
    message: WireMessage,
  ): Promise<void> {
    // 只改生成这条建议时锁定的那一篇；之后打开了别的笔记，也不能改到别处去。
    const lockedPath = selectLockedConversationSource(message.vaultSources ?? [])
    const locked = lockedPath ? this.app.vault.getAbstractFileByPath(lockedPath) : undefined
    if (lockedPath && !(locked instanceof TFile)) {
      new Notice(`这条建议针对的《${sceneFileTitle(lockedPath)}》已经移动或删除，没有改动任何文件。`, 7000)
      return
    }
    const file = locked instanceof TFile ? locked : this.plugin.rememberCurrentMarkdownFile()
    if (!file) {
      new Notice('没有找到当前打开的笔记')
      return
    }
    // 从云端取回的旧对话没记下是哪一篇：两篇用同一个模板时，会改到别的客户那里。
    if (!lockedPath && !(await confirmAction(this.app, {
      title: '确认要改哪一篇',
      message: `这条建议没有记下当时针对的是哪一篇。要改的是现在打开的《${sceneFileTitle(file.path)}》吗？\n\n${file.path}`,
      confirmLabel: '就改这一篇',
    }))) return
    if (this.isExcluded(file.path)) {
      new Notice(EXCLUDED_CURRENT_NOTE_MESSAGE, 7000)
      return
    }
    if (this.plugin.autoSaveCached()) {
      button.disabled = true
      try {
        const plan: VaultOrganizePlan = {
          title: `修改《${file.basename}》`, summary: '', notes: [], exact: true,
          operations: [{ type: 'update_note', path: file.path, replacements: patch.operations }],
        }
        // 先算一遍：已经是改好的样子就不写，也不留一份没用的备份。
        const [preview] = await this.plugin.vaultAgent.previewWrites(plan)
        if (preview.before === preview.after) {
          new Notice(`《${file.basename}》已经是改好的样子，不用再改。`, 6000)
          return
        }
        const applied = await this.applyFromCard(
          message, plan, this.plugin.captureVaultWriteSnapshots(plan), new Map([[preview.path, preview.before]]),
        )
        message.vaultActionId = applied.id
        await this.persistNow().catch((error: unknown) => console.warn('[ai-linzi] conversation not saved after note change:', error))
        this.renderMessages()
      } catch (error) {
        new Notice(error instanceof Error ? error.message : String(error), 8000)
      } finally {
        button.disabled = false
      }
      return
    }
    const originalLabel = button.textContent ?? '一键应用修改'
    button.disabled = true
    button.setText('正在应用…')
    try {
      let replacements = 0
      let alreadyApplied = 0
      await this.app.vault.process(file, (content) => {
        const result = applyNotePatch(content, patch)
        replacements = result.replacements
        alreadyApplied = result.alreadyApplied
        return result.content
      })
      button.setText(replacements > 0 ? '✅ 已应用到当前笔记' : '✅ 当前笔记已是修改后内容')
      new Notice(
        replacements > 0
          ? `✅ 已在「${file.basename}」精确更新 ${replacements} 处（可用 ⌘Z 撤销）`
          : `「${file.basename}」已经包含这些修改，无需重复应用`,
        6000,
      )
      if (alreadyApplied > 0 && replacements > 0) {
        new Notice(`另有 ${alreadyApplied} 项此前已经应用，本次已自动跳过`)
      }
    } catch (error) {
      button.disabled = false
      button.setText(originalLabel)
      new Notice(error instanceof Error ? error.message : String(error), 8000)
    }
  }
}

// ── 设置页 ──────────────────────────────────────────

class AiLinziSettingTab extends PluginSettingTab {
  private plugin: AiLinziPlugin

  constructor(app: App, plugin: AiLinziPlugin) {
    super(app, plugin)
    this.plugin = plugin
  }

  /** 1.11–1.12 兼容设置页的局部重绘入口；1.13 的 display 类型已标记废弃。 */
  private redisplaySettings(): void {
    return (this as unknown as { display(): void }).display()
  }

  display(): void {
    const { containerEl } = this
    containerEl.empty()

    new Setting(containerEl)
      .setName('AI霖子云端服务')
      .setDesc('已安全连接官方服务 chat.alinalinzi.com；学员版无需修改服务器地址')

    new Setting(containerEl)
      .setName('AI霖子连接密钥')
      .setDesc('这是登录 AI霖子网页后生成的账号连接凭证，不是大模型 API Key，无需填写密钥名称或 ID。只有启用 Fish Audio 等可选本地能力时，才在下方对应位置填写自己的服务密钥；所有密钥均按 Obsidian 官方 SecretStorage 规则保存在当前设备。')
      .addText((input) => {
        input.inputEl.type = 'password'
        input.inputEl.autocomplete = 'off'
        input
          .setPlaceholder('粘贴网页端生成的连接密钥')
          .setValue(this.plugin.getApiToken())
          .onChange(async (value) => {
            await this.plugin.setApiToken(value)
          })
      })

    new Setting(containerEl)
      .setName('获取连接密钥')
      .setDesc('打开 AI霖子账号的连接中心')
      .addButton((button) =>
        button.setButtonText('打开连接中心').onClick(() => {
          window.open(`${OFFICIAL_SERVER_URL}/connections`)
        }),
      )

    new Setting(containerEl)
      .setName('产出内容保存到文件夹')
      .setDesc('技能生成的选题、文章、分发内容都会保存到这个文件夹(只新建、不覆盖你的笔记)')
      .addText((t) =>
        t
          .setPlaceholder('AI霖子输出')
          .setValue(this.plugin.settings.outputFolder)
          .onChange(async (v) => {
            this.plugin.settings.outputFolder = v.trim() || 'AI霖子输出'
            await this.plugin.saveSettings()
          }),
      )

    const vaultIndex = this.plugin.vaultSearch.indexStatus()
    const vaultIndexDesc = vaultIndex.active
      ? `已索引 ${vaultIndex.ready + vaultIndex.empty + vaultIndex.skipped + vaultIndex.failed}/${vaultIndex.total} 份，` +
        `待处理 ${vaultIndex.pending} 份${vaultIndex.running ? '（正在后台更新）' : ''}。` +
        '索引只保存在本机，只存文件元数据和紧凑词项位图，不保存或上传整库正文。'
      : '尚未激活。第一次使用文件检索后，AI霖子才会在本机建立索引，并自动增量更新；普通对话不会预扫正文。'
    new Setting(containerEl)
      .setName('本地 Vault 检索索引')
      .setDesc(vaultIndexDesc)
      .addButton((button) =>
        button.setButtonText('刷新状态').onClick(() => {
          void this.plugin.vaultSearch.initialize().then(() => this.redisplaySettings())
        }),
      )

    new Setting(containerEl).setName('一人公司驾驶舱 · 目录映射').setHeading()
    containerEl.createEl('p', {
      text: '前四项用于驾驶舱「第二大脑」统计；最后一项指定 AI 工作流目录。路径都相对 Vault 根，所有扫描与写入都在本机完成。',
      cls: 'setting-item-description',
    })
    const cockpitFolderSetting = (
      name: string,
      desc: string,
      key: 'cockpitInboxFolder' | 'cockpitSourcesFolder' | 'cockpitKnowledgeFolder' | 'cockpitOutputFolder',
      placeholder: string,
    ) => {
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addText((t) =>
          t
            .setPlaceholder(placeholder)
            .setValue(this.plugin.settings[key])
            .onChange(async (v) => {
              this.plugin.settings[key] = v.trim()
              await this.plugin.saveSettings()
            }),
        )
    }
    cockpitFolderSetting('收件箱 Inbox 文件夹', '随手记、待整理的内容先进这里;驾驶舱会提醒积压', 'cockpitInboxFolder', '000_Inbox')
    cockpitFolderSetting('原始素材 Raw 文件夹', '录音转写、聊天记录、灵感等原始输入', 'cockpitSourcesFolder', '01_Raw')
    cockpitFolderSetting('知识库 Wiki 文件夹', '整理后的方法论、案例、洞察', 'cockpitKnowledgeFolder', '02_Wiki')
    cockpitFolderSetting('对外输出 Output 文件夹', '发出去的文章、笔记、交付物', 'cockpitOutputFolder', '04_Output')
    new Setting(containerEl)
      .setName('我的 Skills 文件夹')
      .setDesc('存放你自己创建、可被 AI霖子调用的 Skills；支持「技能名.md」或标准「技能名/SKILL.md」，也可以直接在主对话中让 AI 创建')
      .addText((text) =>
        text
          .setPlaceholder('05_System/Skills')
          .setValue(this.plugin.settings.localSkillsFolder)
          .onChange(async (value) => {
            this.plugin.settings.localSkillsFolder = normalizeLocalSkillRoot(value)
            this.plugin.vaultSearch.clear()
            await this.plugin.saveSettings()
          }),
      )

    new Setting(containerEl)
      .setName('允许“我的 Skills”运行程序')
      .setDesc('默认关闭。开启后，Skill 可以申请运行 Node.js、Python、FFmpeg 或 FFprobe；每一步仍会展示程序、参数、联网声明和输出文件，由你单独确认。只应运行你信任的 Skill，脚本本身可能读取或修改电脑上的数据。')
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.localSkillExecutionEnabled)
          .onChange(async (value) => {
            if (value) {
              try {
                const capabilities = await this.plugin.getCapabilities(true)
                const execution = capabilities.features?.chat?.localSkills?.localExecution
                const minVersion = execution?.minPluginVersion
                if (
                  execution?.status !== 'available' ||
                  (minVersion && compareVersions(this.plugin.manifest.version, minVersion) < 0)
                ) {
                  toggle.setValue(false)
                  new Notice(
                    minVersion
                      ? `“我的 Skills”运行程序需要插件 ${minVersion} 或更高版本，请先更新插件`
                      : '当前 AI霖子服务还未开放“我的 Skills”程序运行，请稍后更新后再试',
                    8000,
                  )
                  return
                }
              } catch (error) {
                toggle.setValue(false)
                new Notice(`暂时无法确认“我的 Skills”运行能力：${(error as Error).message}`, 8000)
                return
              }
            }
            this.plugin.settings.localSkillExecutionEnabled = value
            await this.plugin.saveSettings()
          }),
      )

    new Setting(containerEl).setName('微信收件箱（测试版）').setHeading()
    containerEl.createEl('p', {
      text: '连接成功后会自动持续接收，无需单独开启。Obsidian 开着时，插件会在本机接收你发给微信 Bot 的私聊消息并写入当前 Vault。电脑关机或 Obsidian 退出时不能实时接收；重新打开后会从微信游标继续拉取尚可回放的消息，但不承诺无限期离线保存。',
      cls: 'setting-item-description',
    })
    containerEl.createEl('p', {
      text: '当前版本：文字、微信现成的语音转写、图片、普通文件（单个不超过 25MB）。不保存语音原声、MP3 和视频；这条链路不调用 AI，也不消耗 AI霖子积分。',
      cls: 'setting-item-description',
    })

    const inboxConnection = this.plugin.getWechatInboxConnection()
    const inboxRuntime = this.plugin.getWechatInboxRuntimeStatus()
    const lastReceived = inboxRuntime.kind === 'listening' && inboxRuntime.lastReceivedAt
      ? `；最近接收：${new Date(inboxRuntime.lastReceivedAt).toLocaleString()}`
      : ''
    new Setting(containerEl)
      .setName('微信连接')
      .setDesc(`${inboxConnection ? '已安全连接' : '尚未连接'}；${inboxRuntime.text}${lastReceived}`)
      .addButton((button) => button
        .setButtonText(inboxConnection ? '重新连接' : '连接微信')
        .setCta()
        .onClick(() => this.plugin.openWechatInboxConnection(() => this.redisplaySettings())))
      .addButton((button) => button.setButtonText('刷新状态').onClick(() => {
        this.redisplaySettings()
      }))

    new Setting(containerEl)
      .setName('保存到文件夹')
      .setDesc('每天生成一份 Markdown；图片和文件放在该目录的 attachments 子文件夹。只新建或追加，不覆盖已有附件。')
      .addText((input) => input
        .setPlaceholder('000_Inbox/微信收件箱')
        .setValue(this.plugin.settings.wechatInboxFolder)
        .onChange(async (value) => {
          await this.plugin.setWechatInboxFolder(value)
        }))

    new Setting(containerEl).setName('文章转短视频（竖版 / 横版）· 配音设置').setHeading()
    containerEl.createEl('p', {
      text: `${ARTICLE_VIDEO_DISPLAY_NAME}与${ARTICLE_VIDEO_HORIZONTAL_DISPLAY_NAME}是并列的 AI霖子官方内置技能，共用同一套简单流程和配音设置。首次小弹框只确认项目名、标题、主题和配音方式；完整脚本随后在主对话中展示并通过聊天修改。没有 Fish Audio API 时默认使用本机免费配音；选择 Fish Audio 时，API Key 只保存在当前设备的 Obsidian SecretStorage，不会写入笔记、Skill、日志或发送给 AI。脚本确认后才自动检测环境并连续生成。`,
      cls: 'setting-item-description',
    })

    new Setting(containerEl)
      .setName('Fish Audio API Key')
      .setDesc('从 Fish Audio 开发者页面创建并粘贴。生成配音会联网，并按 Fish Audio 当前规则消耗额度。')
      .addText((input) => {
        input.inputEl.type = 'password'
        input.inputEl.autocomplete = 'off'
        input
          .setPlaceholder('粘贴自己的 Fish Audio API Key')
          .setValue(this.plugin.getFishAudioApiKey())
          .onChange(async (value) => {
            await this.plugin.setFishAudioApiKey(value)
          })
      })

    new Setting(containerEl)
      .setName('Fish Audio 音色 ID')
      .setDesc('填写你自己创建、公开可用或已获得授权的音色 ID；不要使用他人未授权的克隆音色。')
      .addText((input) =>
        input
          .setPlaceholder('例如：Fish Audio voice / reference ID')
          .setValue(this.plugin.settings.articleVideoFishVoiceId)
          .onChange(async (value) => {
            this.plugin.settings.articleVideoFishVoiceId = value.trim()
            await this.plugin.saveSettings()
          }),
      )

    new Setting(containerEl)
      .setName('Fish Audio 模型')
      .setDesc('课堂建议保留“免费模型”；需要稳定生产保障时再切换付费模型。')
      .addDropdown((dropdown) =>
        dropdown
          .addOption('s3-pro-free', '免费模型 S3（默认）')
          .addOption('s3-pro', '付费生产模型 S3')
          .setValue(this.plugin.settings.articleVideoFishModel)
          .onChange(async (value) => {
            this.plugin.settings.articleVideoFishModel = normalizeArticleVideoFishModel(value)
            await this.plugin.saveSettings()
          }),
      )

    new Setting(containerEl)
      .setName('打开 Fish Audio 配置页')
      .setDesc('注册、创建 API Key、上传自己的声音并取得音色 ID。')
      .addButton((button) =>
        button.setButtonText('打开 Fish Audio').onClick(() => {
          window.open('https://fish.audio/app/api-keys/')
        }),
      )

    new Setting(containerEl).setName('小红书卡片').setHeading()

    new Setting(containerEl)
      .setName('默认卡片风格')
      .setDesc('「小红书图文卡片」和「多平台分发」的卡片版式。每次生成时也会弹选择卡,可临时换,换了会记住。')
      .addDropdown((d) => {
        for (const style of XHS_CARD_STYLES) d.addOption(style.id, style.name)
        d.setValue(getXhsCardStyle(this.plugin.settings.xhsCardStyleId).id)
        d.onChange(async (v) => {
          this.plugin.settings.xhsCardStyleId = getXhsCardStyle(v).id
          await this.plugin.saveSettings()
        })
      })

    new Setting(containerEl)
      .setName('X 推文风 · 昵称')
      .setDesc('显示在卡片头像旁。生成时选择卡里也能填。')
      .addText((t) =>
        t.setValue(this.plugin.settings.xhsCardNickname).onChange(async (v) => {
          this.plugin.settings.xhsCardNickname = v.trim()
          await this.plugin.saveSettings()
        }),
      )

    new Setting(containerEl)
      .setName('X 推文风 · @账号')
      .setDesc('昵称下方的账号标识,不用带 @。')
      .addText((t) =>
        t.setValue(this.plugin.settings.xhsCardHandle).onChange(async (v) => {
          this.plugin.settings.xhsCardHandle = v.trim().replace(/^@+/, '')
          await this.plugin.saveSettings()
        }),
      )

    const avatarSetting = new Setting(containerEl).setName('X 推文风 · 头像(可选)')
    avatarSetting.setDesc(
      this.plugin.settings.xhsCardAvatarPath
        ? `当前:${this.plugin.settings.xhsCardAvatarPath}`
        : '不设置则用昵称首字的蓝色圆标。图片只保存在你的 Vault,生成卡片时在本机绘制。',
    )
    avatarSetting.addButton((b) =>
      b.setButtonText('从 Vault 选择').onClick(() => {
        new VaultImageBrowserModal(this.app, async (file) => {
          this.plugin.settings.xhsCardAvatarPath = file.path
          await this.plugin.saveSettings()
          this.redisplaySettings()
        }).open()
      }),
    )
    avatarSetting.addButton((b) =>
      b.setButtonText('从电脑上传').onClick(() => {
        chooseXhsAvatarFile(async (file) => {
          try {
            this.plugin.settings.xhsCardAvatarPath = await saveXhsAvatarToVault(this.plugin, file)
            await this.plugin.saveSettings()
            this.redisplaySettings()
            new Notice('✅ 头像已保存到你的 Vault,生成卡片时在本机绘制,不会上传')
          } catch (error) {
            new Notice(`头像保存失败:${error instanceof Error ? error.message : String(error)}`, 8000)
          }
        })
      }),
    )
    avatarSetting.addButton((b) =>
      b.setButtonText('清除').onClick(async () => {
        this.plugin.settings.xhsCardAvatarPath = ''
        await this.plugin.saveSettings()
        this.redisplaySettings()
      }),
    )

    new Setting(containerEl).setName('公众号发布(选配)').setHeading()

    new Setting(containerEl)
      .setName('默认排版主题')
      .setDesc('「一键复制」和「发到草稿箱」的版式。每次排版时也会弹选择卡,可临时换,换了会记住。')
      .addDropdown((d) => {
        for (const theme of WECHAT_THEMES) d.addOption(theme.id, `${theme.name} · ${theme.tagline}`)
        d.setValue(getWechatTheme(this.plugin.settings.wechatThemeId).id)
        d.onChange(async (v) => {
          this.plugin.settings.wechatThemeId = getWechatTheme(v).id
          await this.plugin.saveSettings()
        })
      })

    new Setting(containerEl)
      .setName('公众号 AppID')
      .setDesc('登录 微信开发者平台 developers.weixin.qq.com/platform → 我的业务 → 公众号 → 你的号 → 基础信息里复制(个人订阅号即可)。凭证只保存在你的电脑上。')
      .addText((t) =>
        t
          .setPlaceholder('wx 开头的一串')
          .setValue(this.plugin.settings.wechatAppId)
          .onChange(async (v) => {
            this.plugin.settings.wechatAppId = v.trim()
            await this.plugin.saveSettings()
          }),
      )

    new Setting(containerEl)
      .setName('公众号 AppSecret')
      .setDesc('仅使用“发到公众号草稿箱”时需要；不用该功能可留空。从公众号后台复制后直接粘贴，按 Obsidian 官方 SecretStorage 规则保存在当前设备。')
      .addText((input) => {
        input.inputEl.type = 'password'
        input.inputEl.autocomplete = 'off'
        input
          .setPlaceholder('粘贴公众号 AppSecret')
          .setValue(this.plugin.getWechatAppSecret())
          .onChange(async (value) => {
            await this.plugin.setWechatAppSecret(value)
          })
      })

    new Setting(containerEl)
      .setName('文末品牌小卡')
      .setDesc('排版/发草稿箱时在文章末尾加一枚极简小徽章「✨ 排版与配图 · AI霖子」。读者好奇你的排版是怎么做的,答案就在文末。')
      .addToggle((t) =>
        t.setValue(this.plugin.settings.brandFooter).onChange(async (v) => {
          this.plugin.settings.brandFooter = v
          await this.plugin.saveSettings()
        }),
      )

    new Setting(containerEl)
      .setName('查看本机 IP')
      .setDesc('加 IP 白名单用。家里网络的 IP 隔段时间会变,变了就再查一次、再加一次。')
      .addButton((b) =>
        b.setButtonText('查询并复制').onClick(async () => {
          b.setDisabled(true)
          try {
            let ip = ''
            for (const url of ['https://myip.ipip.net/s', 'https://api.ipify.org']) {
              try {
                const r = await requestUrl({ url, throw: false })
                const t = (r.text ?? '').trim()
                if (/^\d+\.\d+\.\d+\.\d+$/.test(t)) { ip = t; break }
              } catch { /* 换下一个源 */ }
            }
            if (!ip) throw new Error('查询失败,请稍后再试或打开 ip.cn 查看')
            await navigator.clipboard.writeText(ip)
            new Notice(`你的本机 IP:${ip}\n已复制,去微信开发者平台粘进「API IP 白名单」`, 10000)
          } catch (e) {
            new Notice(`${e instanceof Error ? e.message : String(e)}`, 6000)
          } finally {
            b.setDisabled(false)
          }
        }),
      )

    new Setting(containerEl)
      .setName('图文配置教程')
      .setDesc('AppID / AppSecret / IP 白名单,带截图的一步步指引')
      .addButton((b) =>
        b.setButtonText('打开教程').onClick(() => {
          window.open('https://github.com/AlinaWang321/ai-linzi-obsidian/blob/master/docs/wechat-setup-guide.md')
        }),
      )

    new Setting(containerEl)
      .setName('测试连接')
      .setDesc('验证地址、密钥、账号和插件 API 是否可用')
      .addButton((b) =>
        b.setButtonText('测试').onClick(async () => {
          b.setDisabled(true)
          await this.plugin.testConnection()
          b.setDisabled(false)
        }),
      )

    const support = containerEl.createEl('p', { cls: 'ai-linzi-support' })
    support.setText('遇到任何问题,欢迎添加开发者 Alina霖子 微信:AlinaWang321')
  }
}

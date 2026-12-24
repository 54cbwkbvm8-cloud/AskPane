import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import type { Appearance } from '../design/theme'

export const native = isTauri()
export const maxInputBytes = 2000
export type Chunk = { id: number; session: number; seq: number; text: string }
export type HistoryItem = { role: 'user' | 'assistant'; content: string }
export type ThinkingEffort = 'off' | 'low' | 'medium' | 'high'
export type AiProvider = 'deepseek' | 'openai' | 'anthropic' | 'google' | 'compatible'
export type CredentialState = 'configured' | 'missing'
export type ProviderCredentials = Record<AiProvider, CredentialState>
export type AiStatus = {
  compatible_origin?: string
  credential: CredentialState
  credentials?: ProviderCredentials
  provider?: AiProvider
  model: string
  mode: 'quiz' | 'global_assistant'
  thinking_effort?: ThinkingEffort
  streaming: boolean
  images: boolean
  timeout_seconds: number
}
type AiRequest = {
  id: number
  session: number
  text: string
  history: HistoryItem[]
  attachmentIds?: number[]
  imageGrant?: string
  projectId?: string
  pluginContext?: string
}
type Terminal = { status: 'completed' | 'cancelled' } | { status: 'timed_out' | 'failed'; code: string }
export type WindowAction = 'topmost' | 'passive' | 'compact' | 'activate' | 'shortcut' | 'close_to_tray' | 'restore_position'
export type ShortcutAction = 'visibility' | 'assistant' | 'quiz' | 'pet' | 'region' | 'screen' | 'compact'
export type ShortcutBindings = Partial<Record<ShortcutAction, string>>
export type ShortcutSnapshot = {
  revision: number; configured: ShortcutBindings; effective: Record<string, ShortcutAction>
  problem: 'invalid' | 'duplicate' | 'conflict' | 'storage' | 'rollback' | 'stale' | null
}
type ShortcutOperation = { kind: 'read' } | { kind: 'reset'; revision: number }
  | { kind: 'replace'; revision: number; bindings: ShortcutBindings }

export function manageShortcuts(operation: ShortcutOperation) {
  return invoke<ShortcutSnapshot>('shortcut_bindings', { operation })
}

export type PetAction = 'start' | 'status' | 'toggle' | 'stop' | 'thinking' | 'responding' | 'listening' | 'error' | 'idle' | 'dismiss' | 'theme' | { answer: { text: string } }
export type PetStatus = { trusted: boolean; visible: boolean | null; state: string | null; visibility_event: boolean }

export const inputFits = (text: string) => new TextEncoder().encode(text.trim()).length <= maxInputBytes

const browserChunks = ['### 浏览器离线演示\n\n', '这段示例来自浏览器测试。', '\n\n`source: browser fixture`']

export function getAiStatus() {
  return invoke<AiStatus>('ai_status')
}

export function saveAiKey(key: string, target?: string, provider?: AiProvider) {
  return invoke<void>('ai_save_key', { key, target, provider })
}

export type Persona = { strength: 'off' | 'light' | 'full'; style: 'classmate' | 'lab' | 'slow'; prompt: string }
export type AiSettingsInput = Pick<AiStatus, 'model' | 'mode' | 'timeout_seconds'> & {
  schema_version: 1
  system_prompt: string | null
  persona?: Persona
  provider?: AiProvider
  provider_models?: Partial<Record<AiProvider, string>>
  compatible_origin?: string
  thinking?: boolean
  thinking_effort?: ThinkingEffort
}
export type AiSettings = AiSettingsInput & {
  credential: CredentialState
  credentials?: ProviderCredentials
  provider: AiProvider
  origin: string
  source: 'defaults' | 'legacy' | 'legacy_invalid' | 'saved'
}
type AiSettingsAction =
  | { kind: 'get' | 'reset' }
  | { kind: 'test_connection'; provider?: AiProvider; model?: string; target?: string }
  | { kind: 'delete_key'; target?: string; provider?: AiProvider }
  | { kind: 'update'; settings: AiSettingsInput }

export type Attachment = {
  id: number; name: string; state: 'queued' | 'parsing' | 'ok' | 'error' | 'memory' | 'crashed' | 'cancelled' | 'timeout'
  reason: string | null; kind: string | null; size_bytes: number | null; estimated_tokens: number | null
  truncated: boolean; preview: string | null; estimated_cny: number | null; pricing_date: string | null
}
type AttachmentAction =
  | { kind: 'choose' | 'clear' }
  | { kind: 'add_project_file'; project_id: string; relative_path: string }
  | { kind: 'parse' | 'retry' | 'remove'; id: number }
  | { kind: 'authorize'; ids: number[] }

export function manageAttachments(action: AttachmentAction) {
  return invoke<Attachment[]>('attachment_manage', { action })
}

export function appearancePreferences(update?: Appearance) {
  return invoke<Appearance | null>('appearance_preferences', { update })
}

export function configureAi(action: AiSettingsAction) {
  return invoke<AiSettings | null>('ai_settings', { action })
}

export async function streamAnswer(request: AiRequest, onChunk: (chunk: Chunk) => void, signal: AbortSignal): Promise<Terminal> {
  const { id, session } = request
  if (!native) {
    for (const [seq, text] of browserChunks.entries()) {
      await new Promise(resolve => window.setTimeout(resolve, 130))
      if (signal.aborted) return { status: 'cancelled' }
      onChunk({ id, session, seq, text })
    }
    return { status: 'completed' }
  }
  const output = new Channel<Chunk>()
  output.onmessage = chunk => { if (!signal.aborted) onChunk(chunk) }
  const cancel = () => { void invoke('ai_cancel', { id, session }).catch(() => undefined) }
  if (signal.aborted) return { status: 'cancelled' }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    return await invoke<Terminal>('ai_start', { request, output })
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

export function updateWindow(operation: WindowAction, enabled: boolean) {
  return invoke<void>('window_policy', { operation, enabled })
}

export function getWindowOptions() {
  return invoke<{ passive: boolean; hotkey: boolean; compact: boolean; topmost: boolean; close_to_tray: boolean;
    restore_position: boolean; opacity: number; configuration_error: boolean }>('window_options')
}

export function saveWindowOpacity(percent: number) {
  return invoke<void>('window_opacity', { percent })
}

export function setWindowThemeIcon(dark: boolean) {
  return invoke<void>('window_theme_icon', { dark })
}

export function performPet(action: PetAction, dark: boolean) {
  return invoke<PetStatus>('pet_demo', { action, dark })
}

export function safeMessage(error: unknown) {
  switch (error) {
    case 'capture_empty': return '请选择至少 4 × 4 个物理像素。'
    case 'capture_limit': return '所选画面超过 829 万物理像素或图片大小上限。'
    case 'capture_target': return '无法获取所选屏幕。请检查显示器、窗口焦点或受保护画面。'
    case 'capture_busy': return '截图触发过于频繁，请稍后重试。'
    case 'capture_pet': return '无法确认桌宠已安全隐藏。请检查可信连接后重试。'
    case 'ui_configuration': return '外观配置无法读取。原文件保留。'
    case 'attachment_consent': return '请先核对附件与发送范围。'
    case 'attachment_limit': return '每条消息最多添加 5 个文件。'
    case 'attachment_changed': return '附件已改动或无法重新读取。请重新添加并确认。'
    case 'attachment_invalid': return '本次没有可发送的附件内容。'
    case 'history_busy': return '会话数据库暂时被占用，请稍后重试。'
    case 'history_full': return '历史空间不足或已达会话数量上限。'
    case 'history_corrupt': return '会话数据库无法读取。原文件保留。'
    case 'history_version': return '会话数据库版本不兼容。原文件保留。'
    case 'history_missing': return '这条会话已不存在。'
    case 'history_conflict': return '会话已更新，请重新选择该会话。'
    case 'history_storage': return '无法保存或读取会话。'
    case 'missing_component': return '缺少 AI 服务或其他配套组件。'
    case 'timeout': return '本地服务未及时响应。'
    case 'connect_timeout': return '连接服务超时，请检查网络。'
    case 'read_timeout': return '等待服务回复超时，请重试。'
    case 'credential_missing': return '请先在设置中保存当前服务的 API Key。'
    case 'api_key_invalid': return '服务商拒绝了 API Key，请检查设置。'
    case 'insufficient_balance': return '服务账户余额不足。'
    case 'permission_denied': return '服务商拒绝了访问权限。'
    case 'rate_limited': return '请求太频繁，请稍后重试。'
    case 'unsupported_model': return '配置的模型不可用，请检查模型设置。'
    case 'invalid_request': return '服务商拒绝了请求参数，请检查模型配置。'
    case 'tls_error': return '无法验证服务端的安全连接。'
    case 'dns_error': return '无法解析 AI 服务地址。'
    case 'connect_error':
    case 'network_error': return '无法连接 AI 服务，请检查网络。'
    case 'invalid_response': return 'AI 服务的流式回复无效或中断。'
    case 'response_limit': return '回复超过安全长度限制。'
    case 'server_error': return 'AI 服务暂时不可用，请稍后重试。'
    case 'credential_error': return '无法读取已保存的 API Key，请在设置中重新输入。'
    case 'ai_configuration':
    case 'config_error':
    case 'provider_unavailable': return '无法读取 AI 配置或当前接入方式不支持聊天。'
    case 'exited': return 'AI 服务意外退出。下次发送会重新启动服务。'
    case 'busy': return '操作暂不可用，组件忙碌或快捷键已占用。'
    case 'identity': return '本地组件身份核验失败。'
    case 'memory_full': return '本机记忆已达 50 条上限，请清理后再添加。'
    case 'memory_sensitive': return '检测到疑似密钥、Token 或密码，已拒绝存入记忆。'
    case 'cancelled': return '已停止生成。'
    default: return '本地操作未完成。'
  }
}

export type CaptureMode = 'region' | 'screen'
export type PixelBounds = { x: number; y: number; width: number; height: number }
export type PixelPoint = [number, number]
export type PixelSelection = { start: PixelPoint; end: PixelPoint }
export type CaptureDisplay = { bounds: PixelBounds; scale: number; preferred: boolean }
export type CaptureInfo = { width: number; height: number; source: CaptureMode | 'file'; ticket: number }

type CaptureOperation = { kind: 'list' | 'pick_image' | 'frame' | 'cancel' | 'clear' }
  | { kind: 'start'; request: number; mode: CaptureMode; bounds: PixelBounds }
  | { kind: 'authorize' | 'extract'; ticket: number }
  | { kind: 'outcome'; request: number }
  | { kind: 'commit'; selection: PixelSelection }
export type CaptureReply = { kind: 'displays'; displays: CaptureDisplay[] }
  | { kind: 'pending' }
  | { kind: 'extracted'; text: string }
  | { kind: 'authorized'; grant: string }
  | { kind: 'selecting'; bounds: PixelBounds }
  | { kind: 'preview'; image: CaptureInfo }
  | { kind: 'done' }

export function manageCapture(operation: CaptureOperation) {
  return invoke<CaptureReply>('screenshot_control', { operation })
}

export async function loadCaptureUrl() {
  const bytes = await invoke<ArrayBuffer>('screenshot_pixels')
  return URL.createObjectURL(new Blob([bytes], { type: 'image/png' }))
}

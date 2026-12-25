import { Channel, invoke } from '@tauri-apps/api/core'
import { native, type HistoryItem } from '../desktop/api'

/* ─────────────────────────── Local Computer Agent ─────────────────────────── */

export type AgentEvent =
  | { kind: 'step_started'; step: number; tool: string; read_only: boolean; target: string; summary: string }
  | { kind: 'approval_required'; approval_id: string; step: number; action_kind: string; tool: string; target: string; detail: string }
  | { kind: 'step_finished'; step: number; tool: string; status: string; duration_ms: number; output_preview: string }
  | { kind: 'text_delta'; text: string }
  | { kind: 'completed'; final_text: string }
  | { kind: 'failed'; code: string; message: string }
  | { kind: 'cancelled' }

export type AgentStepItem = {
  key: string
  step: number
  tool: string
  read_only: boolean
  target: string
  summary: string
  status: 'running' | 'waiting_approval' | 'ok' | 'rejected' | 'error'
  duration_ms?: number
  output_preview?: string
}

export type PendingApproval = {
  approval_id: string
  step: number
  action_kind: string
  tool: string
  target: string
  detail: string
}

export type AgentPermission = 'read_only' | 'ask' | 'auto_edit' | 'full_allow'

const AGENT_PERM_KEY = 'askpane.agent.permission.v1'

export function readSavedAgentPermissions(): { local: AgentPermission; cloud: AgentPermission } {
  const valid = (v: unknown): v is AgentPermission =>
    v === 'read_only' || v === 'ask' || v === 'auto_edit' || v === 'full_allow'
  try {
    const raw = globalThis.localStorage?.getItem(AGENT_PERM_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { local?: unknown; cloud?: unknown }
      return {
        local: valid(parsed.local) ? parsed.local : 'ask',
        cloud: valid(parsed.cloud) ? parsed.cloud : 'ask',
      }
    }
  } catch { /* ignore */ }
  return { local: 'ask', cloud: 'ask' }
}

export function saveAgentPermissions(local: AgentPermission, cloud: AgentPermission): void {
  try {
    globalThis.localStorage?.setItem(AGENT_PERM_KEY, JSON.stringify({ local, cloud }))
  } catch { /* ignore */ }
}

export async function runLocalComputer(
  request: {
    prompt: string
    history: HistoryItem[]
    project_id?: string | null
    root_dir?: string | null
    permission?: AgentPermission
  },
  onEvent: (ev: AgentEvent) => void,
): Promise<void> {
  if (!native) {
    onEvent({ kind: 'step_started', step: 1, tool: 'fs_list_dir', read_only: true, target: '.', summary: '列举授权目录文件' })
    onEvent({ kind: 'step_finished', step: 1, tool: 'fs_list_dir', status: 'ok', duration_ms: 8, output_preview: '["README.md"]' })
    onEvent({ kind: 'completed', final_text: '浏览器预览模式：请在 Windows 桌面端运行本地电脑代理。' })
    return
  }
  const channel = new Channel<AgentEvent>()
  channel.onmessage = onEvent
  await invoke<void>('local_computer_run', { request, channel })
}

export async function decideLocalApproval(approvalId: string, allow: boolean): Promise<void> {
  if (!native) return
  await invoke<void>('local_computer_decide', { approvalId, allow })
}

export async function cancelLocalComputer(): Promise<void> {
  if (!native) return
  await invoke<void>('local_computer_cancel')
}

/* ─────────────────────────── Cloud Computer (BYO Sandbox) ─────────────────────────── */

export type CloudHealthInfo = {
  endpoint: string
  status: string
  protocol_version: number
  runtime: string
  os: string
  max_task_seconds: number
}

export type CloudArtifactInfo = {
  name: string
  size_bytes: number
}

export type CloudTaskResult = {
  session_id: string
  task_id: string
  status: string
  exit_code: number | null
  duration_ms: number
  output: string
  artifacts: CloudArtifactInfo[]
}

export type CloudConfig = {
  schema_version: 1
  endpoint: string
  timeout_seconds: number
  last_health: CloudHealthInfo | null
}

export type CloudSnapshot = {
  config: CloudConfig
  token_configured: boolean
}

export type CloudAction =
  | { kind: 'read' }
  | { kind: 'save_config'; endpoint: string; timeout_seconds: number }
  | { kind: 'save_token'; token: string }
  | { kind: 'delete_token' }
  | { kind: 'test_health' }
  | { kind: 'download_artifact'; session_id: string; artifact_name: string }

export type CloudReply =
  | { kind: 'snapshot'; snapshot: CloudSnapshot }
  | { kind: 'health'; snapshot: CloudSnapshot; health: CloudHealthInfo }
  | { kind: 'downloaded'; path: string; size_bytes: number }

export type CloudRunRequest =
  | { kind: 'command'; session_id?: string | null; command: string; args: string[]; file_name?: string | null; file_content?: string | null }
  | { kind: 'agent'; prompt: string; session_id?: string | null; history: HistoryItem[]; project_id?: string | null; permission?: AgentPermission }

export type CloudEvent =
  | { kind: 'log'; stream: string; text: string }
  | { kind: 'task_finished'; result: CloudTaskResult }
  | { kind: 'text_delta'; text: string }
  | { kind: 'completed'; final_text: string; session_id: string | null; artifacts: CloudArtifactInfo[] }
  | { kind: 'failed'; code: string; message: string }
  | { kind: 'cancelled' }

const CLOUD_STORAGE_KEY = 'askpane.cloud.v1'

export function emptyCloudSnapshot(): CloudSnapshot {
  return {
    config: { schema_version: 1, endpoint: '', timeout_seconds: 30, last_health: null },
    token_configured: false,
  }
}

function readLocalCloud(): CloudSnapshot {
  try {
    const raw = globalThis.localStorage?.getItem(CLOUD_STORAGE_KEY)
    if (!raw) return emptyCloudSnapshot()
    const parsed = JSON.parse(raw) as CloudSnapshot
    if (parsed?.config?.schema_version === 1) return parsed
  } catch { /* fallback */ }
  return emptyCloudSnapshot()
}

function writeLocalCloud(snap: CloudSnapshot) {
  try { globalThis.localStorage?.setItem(CLOUD_STORAGE_KEY, JSON.stringify(snap)) } catch { /* ignore */ }
}

export async function manageCloudWorkspace(action: CloudAction): Promise<CloudReply> {
  if (native) return invoke<CloudReply>('cloud_workspace_manage', { action })
  const snap = readLocalCloud()
  switch (action.kind) {
    case 'read':
      return { kind: 'snapshot', snapshot: snap }
    case 'save_config': {
      const ep = action.endpoint.trim().replace(/\/$/, '')
      if (ep && !/^https:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,63}/i.test(ep)) throw 'bad_input'
      const next: CloudSnapshot = {
        ...snap,
        config: { schema_version: 1, endpoint: ep, timeout_seconds: action.timeout_seconds, last_health: null },
      }
      writeLocalCloud(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'save_token': {
      const next: CloudSnapshot = { ...snap, token_configured: true }
      writeLocalCloud(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'delete_token': {
      const next: CloudSnapshot = { ...snap, token_configured: false }
      writeLocalCloud(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'test_health': {
      const health: CloudHealthInfo = {
        endpoint: snap.config.endpoint,
        status: 'ok',
        protocol_version: 1,
        runtime: 'browser-mock',
        os: 'Linux',
        max_task_seconds: 60,
      }
      const next: CloudSnapshot = { ...snap, config: { ...snap.config, last_health: health } }
      writeLocalCloud(next)
      return { kind: 'health', snapshot: next, health }
    }
    case 'download_artifact':
      return { kind: 'downloaded', path: action.artifact_name, size_bytes: 0 }
  }
}

export async function runCloudWorkspace(
  request: CloudRunRequest,
  onEvent: (ev: CloudEvent) => void,
): Promise<void> {
  if (!native) {
    onEvent({ kind: 'log', stream: 'stdout', text: '[preview] cloud workspace task log line\n' })
    onEvent({ kind: 'completed', final_text: '浏览器预览模式：请在 Windows 桌面端连接云端沙箱。', session_id: 'preview-sess', artifacts: [] })
    return
  }
  const channel = new Channel<CloudEvent>()
  channel.onmessage = onEvent
  await invoke<void>('cloud_workspace_run', { request, channel })
}

export async function cancelCloudWorkspace(): Promise<void> {
  if (!native) return
  await invoke<void>('cloud_workspace_cancel')
}

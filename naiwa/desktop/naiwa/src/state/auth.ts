import { invoke } from '@tauri-apps/api/core'
import { native } from '../desktop/api'

export type AuthMode = 'account' | 'api'
export type UserTone = 'concise' | 'warm' | 'professional' | 'witty' | 'socratic'
export type UserDepth = 'brief' | 'balanced' | 'deep'

export type AuthProfile = {
  schema_version: 1
  logged_in: boolean
  mode: AuthMode | null
  server_url: string
  account: string | null
  nickname: string
  role: string
  tone: UserTone
  depth: UserDepth
  onboarding_completed: boolean
}

export type AuthSnapshot = {
  profile: AuthProfile
  local_server_running: boolean
  local_server_port: number | null
}

export type AuthAction =
  | { kind: 'read' }
  | { kind: 'start_local_server' }
  | { kind: 'stop_local_server' }
  | { kind: 'set_server_url'; server_url: string }
  | { kind: 'health' }
  | { kind: 'register'; account: string; nickname: string; password: string; recovery_phrase: string }
  | { kind: 'login'; account: string; password: string }
  | { kind: 'forgot_password'; account: string }
  | { kind: 'reset_password'; account: string; reset_code: string; recovery_phrase: string; new_password: string }
  | { kind: 'api_login'; nickname: string }
  | { kind: 'update_profile'; nickname?: string; role?: string; tone?: UserTone; depth?: UserDepth; onboarding_completed?: boolean }
  | { kind: 'logout' }

export type AuthReply =
  | { kind: 'snapshot'; snapshot: AuthSnapshot }
  | { kind: 'health'; snapshot: AuthSnapshot; mode: string }
  | { kind: 'reset_requested'; reset_code: string | null; expires_in_seconds: number; mode: string }
  | { kind: 'password_reset' }

export const DEFAULT_LOCAL_AUTH_URL = 'http://127.0.0.1:18420'

export function emptyAuthSnapshot(defaultLoggedIn = !native): AuthSnapshot {
  return {
    profile: {
      schema_version: 1,
      logged_in: defaultLoggedIn,
      mode: defaultLoggedIn ? 'api' : null,
      server_url: DEFAULT_LOCAL_AUTH_URL,
      account: null,
      nickname: '',
      role: '',
      tone: 'warm',
      depth: 'balanced',
      onboarding_completed: defaultLoggedIn,
    },
    local_server_running: false,
    local_server_port: null,
  }
}

const PREVIEW_KEY = 'askpane.auth.preview.v1'

function loadPreviewSnapshot(): AuthSnapshot {
  try {
    const raw = globalThis.localStorage?.getItem(PREVIEW_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as AuthSnapshot
      if (parsed?.profile?.schema_version === 1) return parsed
    }
  } catch { /* ignore */ }
  return emptyAuthSnapshot(true)
}

function savePreviewSnapshot(snap: AuthSnapshot) {
  try { globalThis.localStorage?.setItem(PREVIEW_KEY, JSON.stringify(snap)) } catch { /* ignore */ }
}

export async function manageAuth(action: AuthAction): Promise<AuthReply> {
  if (native) {
    return invoke<AuthReply>('auth_manage', { action })
  }
  const snap = loadPreviewSnapshot()
  switch (action.kind) {
    case 'read':
      return { kind: 'snapshot', snapshot: snap }
    case 'start_local_server': {
      const next = { ...snap, local_server_running: true, local_server_port: 18420 }
      savePreviewSnapshot(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'stop_local_server': {
      const next = { ...snap, local_server_running: false, local_server_port: null }
      savePreviewSnapshot(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'set_server_url': {
      const next = { ...snap, profile: { ...snap.profile, server_url: action.server_url.trim().replace(/\/$/, '') } }
      savePreviewSnapshot(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'health':
      return { kind: 'health', snapshot: snap, mode: 'local' }
    case 'register': {
      const next: AuthSnapshot = {
        ...snap,
        local_server_running: true,
        local_server_port: 18420,
        profile: {
          ...snap.profile,
          logged_in: true,
          mode: 'account',
          account: action.account.trim().toLowerCase(),
          nickname: action.nickname.trim(),
          onboarding_completed: false,
        },
      }
      savePreviewSnapshot(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'login': {
      const next: AuthSnapshot = {
        ...snap,
        profile: {
          ...snap.profile,
          logged_in: true,
          mode: 'account',
          account: action.account.trim().toLowerCase(),
          nickname: snap.profile.nickname || action.account.split('@')[0] || 'User',
        },
      }
      savePreviewSnapshot(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'forgot_password':
      return { kind: 'reset_requested', reset_code: '628491', expires_in_seconds: 600, mode: 'local' }
    case 'reset_password':
      return { kind: 'password_reset' }
    case 'api_login': {
      const next: AuthSnapshot = {
        ...snap,
        profile: {
          ...snap.profile,
          logged_in: true,
          mode: 'api',
          account: null,
          nickname: action.nickname.trim(),
          onboarding_completed: false,
        },
      }
      savePreviewSnapshot(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'update_profile': {
      const next: AuthSnapshot = {
        ...snap,
        profile: {
          ...snap.profile,
          ...(action.nickname !== undefined ? { nickname: action.nickname.trim() } : {}),
          ...(action.role !== undefined ? { role: action.role.trim() } : {}),
          ...(action.tone !== undefined ? { tone: action.tone } : {}),
          ...(action.depth !== undefined ? { depth: action.depth } : {}),
          ...(action.onboarding_completed !== undefined ? { onboarding_completed: action.onboarding_completed } : {}),
        },
      }
      savePreviewSnapshot(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'logout': {
      const next: AuthSnapshot = {
        ...snap,
        profile: { ...snap.profile, logged_in: false },
      }
      savePreviewSnapshot(next)
      return { kind: 'snapshot', snapshot: next }
    }
  }
}

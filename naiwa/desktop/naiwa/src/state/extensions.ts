import { invoke } from '@tauri-apps/api/core'
import { native } from '../desktop/api'

export type NativeExtensionStatus = {
  ocr_ready: boolean
  voice_ready: boolean
  pet_connected: boolean
  pet_visible: boolean | null
}

export type ExtensionsConfig = {
  schema_version: 1
  fs_enabled: boolean
  git_enabled: boolean
  command_enabled: boolean
  allowed_roots: string[]
}

export type McpToolInfo = {
  name: string
  description: string
  read_only_hint: boolean
}

export type McpServerConfig = {
  id: string
  name: string
  executable: string
  args: string[]
  working_dir: string | null
  enabled: boolean
  pending_review?: boolean
  source?: string | null
  allow_write_tools: boolean
  tools: McpToolInfo[]
  last_status: string | null
  last_checked_at: number | null
}

export type AuditEntry = {
  id: string
  timestamp: number
  source: string
  tool: string
  target: string
  approved: boolean
  status: string
  duration_ms: number
  summary: string
}

export type ExtensionsSnapshot = {
  native: NativeExtensionStatus
  config: ExtensionsConfig
  mcp: { schema_version: 1; servers: McpServerConfig[] }
  audit: AuditEntry[]
}

export type ExtensionAction =
  | { kind: 'read' }
  | { kind: 'set_builtins'; fs_enabled?: boolean; git_enabled?: boolean; command_enabled?: boolean }
  | { kind: 'pick_allowed_root' }
  | { kind: 'remove_allowed_root'; root: string }
  | { kind: 'pick_mcp_executable' }
  | { kind: 'pick_mcp_working_dir' }
  | { kind: 'add_mcp_server'; name: string; executable: string; args: string[]; working_dir?: string | null; allow_write_tools?: boolean }
  | { kind: 'set_mcp_enabled'; id: string; enabled: boolean }
  | { kind: 'import_mcp_config'; config_text: string }
  | { kind: 'approve_pending_mcp'; id: string }
  | { kind: 'remove_mcp_server'; id: string }
  | { kind: 'test_mcp_server'; id: string }
  | { kind: 'clear_audit' }

export type ExtensionReply =
  | { kind: 'snapshot'; snapshot: ExtensionsSnapshot }
  | { kind: 'picked'; path: string | null }

const EXT_STORAGE_KEY = 'askpane.extensions.v1'

export function defaultExtensionsSnapshot(): ExtensionsSnapshot {
  return {
    native: { ocr_ready: false, voice_ready: false, pet_connected: false, pet_visible: null },
    config: { schema_version: 1, fs_enabled: true, git_enabled: true, command_enabled: true, allowed_roots: [] },
    mcp: { schema_version: 1, servers: [] },
    audit: [],
  }
}

function readLocal(): ExtensionsSnapshot {
  try {
    const raw = globalThis.localStorage?.getItem(EXT_STORAGE_KEY)
    if (!raw) return defaultExtensionsSnapshot()
    const parsed = JSON.parse(raw) as ExtensionsSnapshot
    if (parsed?.config?.schema_version === 1) return parsed
  } catch { /* fallback */ }
  return defaultExtensionsSnapshot()
}

function writeLocal(snap: ExtensionsSnapshot) {
  try { globalThis.localStorage?.setItem(EXT_STORAGE_KEY, JSON.stringify(snap)) } catch { /* ignore */ }
}

const BLOCKED_SHELLS = new Set(['cmd', 'cmd.exe', 'powershell', 'powershell.exe', 'pwsh', 'pwsh.exe', 'bash', 'sh', 'zsh', 'wsl', 'wsl.exe'])

function parseMcpConfigBrowser(raw: string, baseOffset: number): { source: string; servers: McpServerConfig[] } {
  const trimmed = raw.trim()
  if (!trimmed) throw 'bad_input'
  const out: McpServerConfig[] = []
  const now = Date.now()
  if (trimmed.startsWith('{')) {
    const obj = JSON.parse(trimmed) as Record<string, unknown>
    const map = (obj.mcpServers && typeof obj.mcpServers === 'object' ? obj.mcpServers : obj) as Record<string, unknown>
    let idx = 0
    for (const [name, entry] of Object.entries(map)) {
      if (!entry || typeof entry !== 'object') continue
      const rec = entry as Record<string, unknown>
      const cmd = typeof rec.command === 'string' ? rec.command.trim() : ''
      if (!cmd) continue
      const base = cmd.split(/[\\/]/).pop()?.toLowerCase() ?? cmd.toLowerCase()
      if (BLOCKED_SHELLS.has(base)) throw 'bad_input'
      const args = Array.isArray(rec.args) ? rec.args.map(String) : []
      out.push({
        id: `mcp-imp-${now}-${baseOffset + idx++}`,
        name: name.trim(),
        executable: cmd,
        args,
        working_dir: typeof rec.cwd === 'string' ? rec.cwd : null,
        enabled: false,
        pending_review: true,
        source: 'claude_json',
        allow_write_tools: false,
        tools: [],
        last_status: 'pending_review',
        last_checked_at: null,
      })
    }
    if (!out.length) throw 'bad_input'
    return { source: 'claude_json', servers: out }
  }
  // Codex config.toml [mcp_servers.<name>]
  let curName: string | null = null
  let curCmd = ''
  let curArgs: string[] = []
  let curCwd: string | null = null
  let idx = 0
  const flush = () => {
    if (curName && curCmd) {
      const base = curCmd.split(/[\\/]/).pop()?.toLowerCase() ?? curCmd.toLowerCase()
      if (BLOCKED_SHELLS.has(base)) throw 'bad_input'
      out.push({
        id: `mcp-imp-${now}-${baseOffset + idx++}`,
        name: curName,
        executable: curCmd,
        args: curArgs,
        working_dir: curCwd,
        enabled: false,
        pending_review: true,
        source: 'codex_toml',
        allow_write_tools: false,
        tools: [],
        last_status: 'pending_review',
        last_checked_at: null,
      })
    }
    curName = null; curCmd = ''; curArgs = []; curCwd = null
  }
  for (const line of trimmed.split(/\r?\n/)) {
    const clean = line.replace(/#.*$/, '').trim()
    if (!clean) continue
    const sec = clean.match(/^\[mcp_servers\.("([^"]+)"|([A-Za-z0-9_-]+))\]$/)
    if (sec) {
      flush()
      curName = sec[2] || sec[3]
      continue
    }
    if (clean.startsWith('[')) { flush(); continue }
    if (!curName) continue
    const cmdM = clean.match(/^command\s*=\s*["']([^"']+)["']/)
    if (cmdM) curCmd = cmdM[1]
    const cwdM = clean.match(/^(?:cwd|working_dir)\s*=\s*["']([^"']+)["']/)
    if (cwdM) curCwd = cwdM[1]
    const argsM = clean.match(/^args\s*=\s*(\[.*\])/)
    if (argsM) {
      try { curArgs = (JSON.parse(argsM[1].replace(/'/g, '"')) as unknown[]).map(String) } catch { /* ignore */ }
    }
  }
  flush()
  if (!out.length) throw 'bad_input'
  return { source: 'codex_toml', servers: out }
}

export async function manageExtensions(action: ExtensionAction): Promise<ExtensionReply> {
  if (native) return invoke<ExtensionReply>('extensions_manage', { action })
  const snap = readLocal()
  switch (action.kind) {
    case 'read':
      return { kind: 'snapshot', snapshot: snap }
    case 'set_builtins': {
      const next: ExtensionsSnapshot = {
        ...snap,
        config: {
          ...snap.config,
          ...(action.fs_enabled !== undefined ? { fs_enabled: action.fs_enabled } : {}),
          ...(action.git_enabled !== undefined ? { git_enabled: action.git_enabled } : {}),
          ...(action.command_enabled !== undefined ? { command_enabled: action.command_enabled } : {}),
        },
      }
      writeLocal(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'pick_allowed_root':
      return { kind: 'snapshot', snapshot: snap }
    case 'remove_allowed_root': {
      const next: ExtensionsSnapshot = {
        ...snap,
        config: { ...snap.config, allowed_roots: snap.config.allowed_roots.filter(r => r !== action.root) },
      }
      writeLocal(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'pick_mcp_executable':
    case 'pick_mcp_working_dir':
      return { kind: 'picked', path: null }
    case 'add_mcp_server': {
      const server: McpServerConfig = {
        id: `mcp-${Date.now()}`,
        name: action.name.trim(),
        executable: action.executable.trim(),
        args: action.args,
        working_dir: action.working_dir ?? null,
        enabled: true,
        allow_write_tools: Boolean(action.allow_write_tools),
        tools: [],
        last_status: null,
        last_checked_at: null,
      }
      const next: ExtensionsSnapshot = {
        ...snap,
        mcp: { schema_version: 1, servers: [server, ...snap.mcp.servers] },
      }
      writeLocal(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'set_mcp_enabled': {
      const next: ExtensionsSnapshot = {
        ...snap,
        mcp: {
          schema_version: 1,
          servers: snap.mcp.servers.map(s => {
            if (s.id !== action.id) return s
            if (s.pending_review && action.enabled) return s
            return { ...s, enabled: action.enabled }
          }),
        },
      }
      writeLocal(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'import_mcp_config': {
      const parsed = parseMcpConfigBrowser(action.config_text, snap.mcp.servers.length)
      const next: ExtensionsSnapshot = {
        ...snap,
        mcp: { schema_version: 1, servers: [...parsed.servers, ...snap.mcp.servers] },
      }
      writeLocal(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'approve_pending_mcp': {
      const next: ExtensionsSnapshot = {
        ...snap,
        mcp: {
          schema_version: 1,
          servers: snap.mcp.servers.map(s => s.id === action.id ? { ...s, pending_review: false, enabled: true, last_status: 'approved' } : s),
        },
      }
      writeLocal(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'remove_mcp_server': {
      const next: ExtensionsSnapshot = {
        ...snap,
        mcp: { schema_version: 1, servers: snap.mcp.servers.filter(s => s.id !== action.id) },
      }
      writeLocal(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'test_mcp_server':
      return { kind: 'snapshot', snapshot: snap }
    case 'clear_audit': {
      const next: ExtensionsSnapshot = { ...snap, audit: [] }
      writeLocal(next)
      return { kind: 'snapshot', snapshot: next }
    }
  }
}

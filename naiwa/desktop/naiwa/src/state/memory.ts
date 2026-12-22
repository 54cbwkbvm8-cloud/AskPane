import { invoke } from '@tauri-apps/api/core'
import { native } from '../desktop/api'

export type MemoryCategory = 'preference' | 'background' | 'project' | 'other'
export type MemoryEntry = {
  id: string
  content: string
  category: MemoryCategory
  pinned: boolean
  created_at: number
  updated_at: number
}
export type MemorySnapshot = {
  schema_version: 1
  enabled: boolean
  items: MemoryEntry[]
}

export type MemoryAction =
  | { kind: 'read' }
  | { kind: 'set_enabled'; enabled: boolean }
  | { kind: 'add'; content: string; category: MemoryCategory; pinned?: boolean }
  | { kind: 'update'; id: string; content: string; category: MemoryCategory; pinned: boolean }
  | { kind: 'delete'; id: string }
  | { kind: 'forget_query'; query: string }
  | { kind: 'clear' }

export const MAX_MEMORY_ENTRIES = 50
export const MAX_MEMORY_CHARS = 120
export const MAX_MEMORY_INJECT_BYTES = 800
export const MAX_MEMORY_RECALL_ITEMS = 6

const storageKey = 'askpane.memory.preview.v1'

export function isSensitiveMemory(text: string): boolean {
  const lower = text.toLowerCase()
  if (lower.includes('-----begin ') || lower.includes('private key')) return true
  if (/(?:sk-|ghp_|gho_|github_pat_|aiza|akia|xoxb-|xoxp-|glpat-)[a-z0-9._-]{12,}/i.test(text)) return true
  if (/bearer\s+\S{10,}/i.test(text)) return true
  if (/(?:api_key|apikey|api key|access_token|secret_key|password|passwd|密码|密钥|口令|令牌)\s*(?:[:：=]|是|为)\s*[^\s，。,;]{6,}/i.test(text)) return true
  return false
}

export function normalizeMemoryText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

export type ExplicitMemoryCommand =
  | { kind: 'remember'; content: string }
  | { kind: 'forget'; query: string }

export function detectExplicitMemory(text: string): ExplicitMemoryCommand | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  const rememberZh = trimmed.match(/^(?:请)?(?:帮我)?记住(?:一下)?[：:\s,，]*(.+)$/s)
  if (rememberZh?.[1]) {
    const content = normalizeMemoryText(rememberZh[1]).slice(0, MAX_MEMORY_CHARS)
    return content ? { kind: 'remember', content } : null
  }
  const rememberEn = trimmed.match(/^(?:please\s+)?remember(?:\s+that)?[：:\s,]+(.+)$/is)
  if (rememberEn?.[1]) {
    const content = normalizeMemoryText(rememberEn[1]).slice(0, MAX_MEMORY_CHARS)
    return content ? { kind: 'remember', content } : null
  }
  const forgetZh = trimmed.match(/^(?:请)?(?:帮我)?忘记(?:关于)?[：:\s]*(.+?)(?:的记忆)?[。.!！]*$/s)
  if (forgetZh?.[1]) {
    const query = normalizeMemoryText(forgetZh[1])
    return query ? { kind: 'forget', query } : null
  }
  const forgetEn = trimmed.match(/^(?:please\s+)?forget(?:\s+about)?[：:\s]+(.+?)(?:\s+memory)?[.!]*$/is)
  if (forgetEn?.[1]) {
    const query = normalizeMemoryText(forgetEn[1])
    return query ? { kind: 'forget', query } : null
  }
  return null
}

function readLocalSnapshot(): MemorySnapshot {
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return { schema_version: 1, enabled: true, items: [] }
    const parsed = JSON.parse(raw) as Partial<MemorySnapshot>
    if (parsed.schema_version === 1 && typeof parsed.enabled === 'boolean' && Array.isArray(parsed.items)) {
      return { schema_version: 1, enabled: parsed.enabled, items: parsed.items }
    }
  } catch { /* fallback to empty */ }
  return { schema_version: 1, enabled: true, items: [] }
}

function writeLocalSnapshot(snapshot: MemorySnapshot) {
  try { window.localStorage.setItem(storageKey, JSON.stringify(snapshot)) } catch { /* ignore */ }
}

function applyLocalMemory(snapshot: MemorySnapshot, action: MemoryAction): MemorySnapshot {
  const now = Date.now()
  switch (action.kind) {
    case 'read':
      return snapshot
    case 'set_enabled':
      return { ...snapshot, enabled: action.enabled }
    case 'add': {
      const clean = normalizeMemoryText(action.content)
      if (!clean || Array.from(clean).length > MAX_MEMORY_CHARS) throw 'bad_input'
      if (isSensitiveMemory(clean)) throw 'memory_sensitive'
      const key = clean.toLowerCase()
      const existing = snapshot.items.find(item => item.content.toLowerCase() === key)
      if (existing) {
        return {
          ...snapshot,
          items: snapshot.items.map(item => item.id === existing.id
            ? { ...item, content: clean, category: action.category, pinned: item.pinned || Boolean(action.pinned), updated_at: now }
            : item),
        }
      }
      if (snapshot.items.length >= MAX_MEMORY_ENTRIES) throw 'memory_full'
      const id = `mem-${now}-${Math.random().toString(36).slice(2, 6)}`
      return {
        ...snapshot,
        items: [{ id, content: clean, category: action.category, pinned: Boolean(action.pinned), created_at: now, updated_at: now }, ...snapshot.items],
      }
    }
    case 'update': {
      const clean = normalizeMemoryText(action.content)
      if (!clean || Array.from(clean).length > MAX_MEMORY_CHARS) throw 'bad_input'
      if (isSensitiveMemory(clean)) throw 'memory_sensitive'
      return {
        ...snapshot,
        items: snapshot.items.map(item => item.id === action.id
          ? { ...item, content: clean, category: action.category, pinned: action.pinned, updated_at: now }
          : item),
      }
    }
    case 'delete':
      return { ...snapshot, items: snapshot.items.filter(item => item.id !== action.id) }
    case 'forget_query': {
      const q = normalizeMemoryText(action.query).toLowerCase()
      if (!q) throw 'bad_input'
      return { ...snapshot, items: snapshot.items.filter(item => !item.content.toLowerCase().includes(q)) }
    }
    case 'clear':
      return { ...snapshot, items: [] }
  }
}

export async function manageMemory(action: MemoryAction): Promise<MemorySnapshot> {
  if (native) {
    return invoke<MemorySnapshot>('memory_manage', { action })
  }
  const current = readLocalSnapshot()
  const next = applyLocalMemory(current, action)
  if (action.kind !== 'read') writeLocalSnapshot(next)
  return next
}

export function buildMemoryInjectionPreview(snapshot: MemorySnapshot, query: string): string | null {
  if (!snapshot.enabled || snapshot.items.length === 0) return null
  const encoder = new TextEncoder()
  const qLower = query.toLowerCase()
  const ranked = [...snapshot.items]
    .map(item => {
      const lower = item.content.toLowerCase()
      let score = item.pinned ? 6 : 0
      for (const word of qLower.split(/[^a-z0-9\u4e00-\u9fff]+/).filter(Boolean)) {
        if (word.length >= 2 && lower.includes(word)) score += 10
      }
      return { score, item }
    })
    .sort((a, b) => b.score - a.score || Number(b.item.pinned) - Number(a.item.pinned) || b.item.updated_at - a.item.updated_at)

  let block = '[用户长期记忆]'
  let count = 0
  for (const { item } of ranked) {
    if (count >= MAX_MEMORY_RECALL_ITEMS) break
    const line = `\n- ${item.content}`
    if (encoder.encode(block + line).length > MAX_MEMORY_INJECT_BYTES) continue
    block += line
    count += 1
  }
  return count > 0 ? block : null
}

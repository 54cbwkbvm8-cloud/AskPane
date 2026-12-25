import { invoke } from '@tauri-apps/api/core'
import { native } from '../desktop/api'
import type { IconName } from '../components/icons'
import {
  BUILTIN_CITATION,
  BUILTIN_CODE_REVIEW,
  BUILTIN_TABLE_CLEAN,
  BUILTIN_WEB_READER,
  builtinPluginSpecs,
  CODE_REVIEW_CONTEXT,
  type CustomPlugin,
  type PluginSnapshot,
} from './workspace'

export type SkillEntry = {
  id: string
  name: string
  slug: string
  description: string
  body: string
  enabled: boolean
  source: string
  file_path: string
  created_at: number
  updated_at: number
}

export type MarketplaceCatalogItem = {
  id: string
  kind: 'skill' | 'plugin' | string
  name: string
  slug: string
  description: string
  category: string
  source_path: string
  format: string
}

export type MarketplaceEntry = {
  repo: string
  branch: string
  title: string
  description: string
  source_url: string
  updated_at: number
  items: MarketplaceCatalogItem[]
}

export type SkillsFullSnapshot = {
  skills: SkillEntry[]
  marketplaces: MarketplaceEntry[]
}

export type ImportSummary = {
  skills_added: number
  plugins_added: number
  mcp_pending: number
  source_label: string
}

export type SkillReply =
  | { kind: 'snapshot'; snapshot: SkillsFullSnapshot }
  | { kind: 'imported'; snapshot: SkillsFullSnapshot; summary: ImportSummary }

export type SkillAction =
  | { kind: 'read' }
  | { kind: 'create_skill'; name: string; slug: string; description: string; body: string }
  | { kind: 'update_skill'; id: string; name: string; description: string; body: string }
  | { kind: 'set_skill_enabled'; id: string; enabled: boolean }
  | { kind: 'delete_skill'; id: string }
  | { kind: 'import_local_file' }
  | { kind: 'import_local_folder' }
  | { kind: 'import_skill_text'; markdown: string }
  | { kind: 'add_marketplace'; repo: string }
  | { kind: 'refresh_marketplace'; repo: string }
  | { kind: 'remove_marketplace'; repo: string }
  | { kind: 'install_marketplace_item'; repo: string; branch: string; item_kind: string; source_path: string }

const STORAGE_KEY = 'askpane.skills.v1'

export function emptySkillsSnapshot(): SkillsFullSnapshot {
  return { skills: [], marketplaces: [] }
}

function slugify(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'skill'
}

export function parseSkillMarkdownBrowser(raw: string, fallback = 'skill') {
  const norm = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  let name = fallback
  let description = ''
  let body = norm.trim()
  if (norm.startsWith('---\n')) {
    const end = norm.indexOf('\n---\n', 4)
    const finalEnd = end === -1 && norm.endsWith('\n---') ? norm.length - 4 : end
    if (finalEnd !== -1) {
      const fm = norm.slice(4, finalEnd)
      body = norm.slice(finalEnd + 5).trim()
      for (const line of fm.split('\n')) {
        const idx = line.indexOf(':')
        if (idx <= 0 || /^\s/.test(line)) continue
        const key = line.slice(0, idx).trim().toLowerCase()
        const val = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '').trim()
        if (key === 'name' && val) name = val.slice(0, 80)
        if (key === 'description' && val) description = val.slice(0, 280)
      }
    }
  }
  if (!description) {
    description = body.split('\n').find(l => l.trim())?.replace(/^#+\s*/, '').slice(0, 180) || `Skill ${name}`
  }
  return { name, slug: slugify(name), description, body }
}

function readLocal(): SkillsFullSnapshot {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return emptySkillsSnapshot()
    const parsed = JSON.parse(raw) as SkillsFullSnapshot
    if (parsed && Array.isArray(parsed.skills) && Array.isArray(parsed.marketplaces)) return parsed
  } catch { /* fallback */ }
  return emptySkillsSnapshot()
}

function writeLocal(snap: SkillsFullSnapshot) {
  try { globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(snap)) } catch { /* ignore */ }
}

function normalizeRepoInput(raw: string): string {
  const s = raw.trim().replace(/\.git$/i, '')
  const m = s.match(/^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/.*)?$/i)
    ?? s.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/)
  if (!m) throw 'bad_input'
  return `${m[1]}/${m[2]}`
}

export async function manageSkills(action: SkillAction): Promise<SkillReply> {
  if (native) return invoke<SkillReply>('skills_manage', { action })
  const snap = readLocal()
  const now = Date.now()
  switch (action.kind) {
    case 'read':
    case 'import_local_file':
    case 'import_local_folder':
      return { kind: 'snapshot', snapshot: snap }
    case 'create_skill': {
      const name = action.name.trim()
      const description = action.description.trim()
      const body = action.body.trim()
      if (!name || !description || !body) throw 'bad_input'
      const slug = slugify(action.slug || name)
      const entry: SkillEntry = {
        id: `skill-${slug}-${now}`,
        name,
        slug,
        description,
        body,
        enabled: true,
        source: 'custom',
        file_path: `skills/${slug}/SKILL.md`,
        created_at: now,
        updated_at: now,
      }
      const next: SkillsFullSnapshot = {
        ...snap,
        skills: [entry, ...snap.skills.filter(s => s.slug !== slug)],
      }
      writeLocal(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'update_skill': {
      const next: SkillsFullSnapshot = {
        ...snap,
        skills: snap.skills.map(s => s.id === action.id ? {
          ...s,
          name: action.name.trim(),
          description: action.description.trim(),
          body: action.body.trim(),
          updated_at: now,
        } : s),
      }
      writeLocal(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'set_skill_enabled': {
      const next: SkillsFullSnapshot = {
        ...snap,
        skills: snap.skills.map(s => s.id === action.id ? { ...s, enabled: action.enabled, updated_at: now } : s),
      }
      writeLocal(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'delete_skill': {
      const next: SkillsFullSnapshot = {
        ...snap,
        skills: snap.skills.filter(s => s.id !== action.id),
      }
      writeLocal(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'import_skill_text': {
      const parsed = parseSkillMarkdownBrowser(action.markdown)
      if (!parsed.body) throw 'bad_input'
      const entry: SkillEntry = {
        id: `skill-${parsed.slug}-${now}`,
        name: parsed.name,
        slug: parsed.slug,
        description: parsed.description,
        body: parsed.body,
        enabled: true,
        source: 'import-md',
        file_path: `skills/${parsed.slug}/SKILL.md`,
        created_at: now,
        updated_at: now,
      }
      const next: SkillsFullSnapshot = {
        ...snap,
        skills: [entry, ...snap.skills.filter(s => s.slug !== parsed.slug)],
      }
      writeLocal(next)
      return {
        kind: 'imported',
        snapshot: next,
        summary: { skills_added: 1, plugins_added: 0, mcp_pending: 0, source_label: 'SKILL.md' },
      }
    }
    case 'add_marketplace':
    case 'refresh_marketplace': {
      const repo = normalizeRepoInput(action.repo)
      const entry: MarketplaceEntry = {
        repo,
        branch: 'main',
        title: repo,
        description: `GitHub marketplace (${repo})`,
        source_url: `https://github.com/${repo}`,
        updated_at: now,
        items: [
          {
            id: `skill:skills/demo-review/SKILL.md`,
            kind: 'skill',
            name: 'Demo Code Checklist',
            slug: 'demo-code-checklist',
            description: 'Preview marketplace skill compatible with Claude & Codex SKILL.md.',
            category: 'Skill',
            source_path: 'skills/demo-review/SKILL.md',
            format: 'skill-md',
          },
        ],
      }
      const next: SkillsFullSnapshot = {
        ...snap,
        marketplaces: [entry, ...snap.marketplaces.filter(m => m.repo.toLowerCase() !== repo.toLowerCase())],
      }
      writeLocal(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'remove_marketplace': {
      const next: SkillsFullSnapshot = {
        ...snap,
        marketplaces: snap.marketplaces.filter(m => m.repo.toLowerCase() !== action.repo.toLowerCase()),
      }
      writeLocal(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'install_marketplace_item': {
      const mkt = snap.marketplaces.find(m => m.repo.toLowerCase() === action.repo.toLowerCase())
      const catalogItem = mkt?.items.find(i => i.source_path === action.source_path)
      const name = catalogItem?.name ?? action.source_path.split('/').pop() ?? 'marketplace-skill'
      const slug = slugify(name)
      const entry: SkillEntry = {
        id: `skill-${slug}-${now}`,
        name,
        slug,
        description: catalogItem?.description ?? `Installed from ${action.repo}`,
        body: `# ${name}\n\nInstalled declaratively from ${action.repo}.`,
        enabled: true,
        source: `github:${action.repo}/${action.source_path}`,
        file_path: `skills/${slug}/SKILL.md`,
        created_at: now,
        updated_at: now,
      }
      const next: SkillsFullSnapshot = {
        ...snap,
        skills: [entry, ...snap.skills.filter(s => s.slug !== slug)],
      }
      writeLocal(next)
      return {
        kind: 'imported',
        snapshot: next,
        summary: { skills_added: 1, plugins_added: 0, mcp_pending: 0, source_label: action.repo },
      }
    }
  }
}

/* ─────────────────────────── Composer @ Mention Helpers ─────────────────────────── */

export type MentionKind = 'builtin_plugin' | 'custom_plugin' | 'skill'

export type MentionCandidate = {
  id: string
  kind: MentionKind
  name: string
  alias: string
  description: string
  icon: IconName
  interactive: boolean
  instruction: string
  promptTemplate?: string
  customPlugin?: CustomPlugin
}

export type AttachedMention = {
  id: string
  kind: 'plugin' | 'skill'
  name: string
  instruction: string
}

const BUILTIN_ALIASES: Record<string, string[]> = {
  [BUILTIN_WEB_READER]: ['网页摘要', 'web', 'url', 'reader'],
  [BUILTIN_CODE_REVIEW]: ['代码审阅', 'code', 'review', 'cr'],
  [BUILTIN_TABLE_CLEAN]: ['表格公式', 'table', 'csv', 'excel', 'sheet'],
  [BUILTIN_CITATION]: ['引用格式', 'citation', 'bib', 'bibtex', 'apa'],
}

export function buildMentionCandidates(
  pluginSnapshot: PluginSnapshot,
  skills: SkillEntry[],
  isEn: boolean,
): MentionCandidate[] {
  const out: MentionCandidate[] = []
  for (const spec of builtinPluginSpecs) {
    if (!pluginSnapshot.builtin_enabled[spec.id]) continue
    const aliases = BUILTIN_ALIASES[spec.id] ?? []
    out.push({
      id: spec.id,
      kind: 'builtin_plugin',
      name: isEn ? spec.nameEn : spec.nameZh,
      alias: aliases[0] ?? spec.id,
      description: isEn ? spec.descEn : spec.descZh,
      icon: spec.icon,
      interactive: spec.id !== BUILTIN_CODE_REVIEW,
      instruction: spec.id === BUILTIN_CODE_REVIEW ? CODE_REVIEW_CONTEXT : '',
      promptTemplate: spec.id === BUILTIN_CODE_REVIEW
        ? (isEn ? 'Review this code for correctness, edge cases, and security:\n' : '请审阅以下代码：\n')
        : undefined,
    })
  }
  for (const plugin of pluginSnapshot.custom) {
    if (!plugin.enabled) continue
    out.push({
      id: plugin.id,
      kind: 'custom_plugin',
      name: plugin.name,
      alias: plugin.alias || plugin.name,
      description: plugin.description,
      icon: 'plugins',
      interactive: false,
      instruction: plugin.system_instruction,
      promptTemplate: plugin.prompt_template || undefined,
      customPlugin: plugin,
    })
  }
  for (const skill of skills) {
    if (!skill.enabled) continue
    out.push({
      id: skill.id,
      kind: 'skill',
      name: skill.name,
      alias: skill.slug,
      description: skill.description,
      icon: 'memory',
      interactive: false,
      instruction: skill.body,
    })
  }
  return out
}

export function filterMentionCandidates(candidates: MentionCandidate[], query: string): MentionCandidate[] {
  const q = query.trim().toLowerCase()
  if (!q) return candidates
  return candidates.filter(item => {
    const extraAliases = BUILTIN_ALIASES[item.id]?.join(' ') ?? ''
    return `${item.name} ${item.alias} ${item.description} ${extraAliases}`.toLowerCase().includes(q)
  })
}

export function extractAtMention(draft: string, caretPos?: number): { start: number; end: number; query: string } | null {
  const pos = caretPos === undefined ? draft.length : Math.min(Math.max(0, caretPos), draft.length)
  const before = draft.slice(0, pos)
  const match = before.match(/(?:^|\s)@([^\s@]{0,48})$/)
  if (!match) return null
  const query = match[1]
  const start = pos - query.length - 1
  return { start, end: pos, query }
}

const MAX_MENTION_CONTEXT_BYTES = 2400

function truncateUtf8(text: string, maxBytes: number): string {
  const enc = new TextEncoder()
  if (enc.encode(text).length <= maxBytes) return text
  let end = text.length
  while (end > 0 && enc.encode(text.slice(0, end)).length > maxBytes) {
    end = Math.floor(end * 0.85)
  }
  return `${text.slice(0, end).trimEnd()}…`
}

export function composeMentionContext(attached: AttachedMention[], activePluginContext?: string | null): string | undefined {
  const parts: string[] = []
  if (activePluginContext?.trim()) parts.push(activePluginContext.trim())
  if (attached.length > 0) {
    const perItemBudget = Math.max(400, Math.floor(MAX_MENTION_CONTEXT_BYTES / attached.length))
    for (const item of attached) {
      const tag = item.kind === 'skill' ? `[@技能: ${item.name}]` : `[@插件: ${item.name}]`
      parts.push(`${tag}\n${truncateUtf8(item.instruction.trim(), perItemBudget)}`)
    }
  }
  const combined = parts.join('\n\n').trim()
  return combined || undefined
}

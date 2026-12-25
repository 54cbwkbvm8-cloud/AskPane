import { invoke } from '@tauri-apps/api/core'
import { native } from '../desktop/api'
import type { IconName } from '../components/icons'

/* ─────────────────────────── Projects ─────────────────────────── */

export type ProjectStatus = 'active' | 'archived'

export type Project = {
  id: string
  name: string
  summary: string
  directory: string | null
  instruction: string
  status: ProjectStatus
  created_at: number
  updated_at: number
}

export type ProjectSnapshot = {
  schema_version: 1
  projects: Project[]
  session_projects: Record<string, string>
}

export type ProjectFileEntry = {
  relative_path: string
  size_bytes: number
}

export type ProjectReply =
  | { kind: 'snapshot'; snapshot: ProjectSnapshot }
  | { kind: 'picked'; directory: string | null }
  | { kind: 'files'; files: ProjectFileEntry[] }

export type ProjectAction =
  | { kind: 'read' }
  | { kind: 'pick_directory' }
  | { kind: 'create'; name: string; summary: string; directory: string | null; instruction: string }
  | { kind: 'update'; id: string; name: string; summary: string; directory: string | null; instruction: string }
  | { kind: 'set_status'; id: string; status: ProjectStatus }
  | { kind: 'delete'; id: string }
  | { kind: 'bind_session'; session_id: number; project_id: string | null }
  | { kind: 'list_files'; id: string }

export const MAX_PROJECT_INSTRUCTION_BYTES = 1500
const PROJECTS_STORAGE_KEY = 'askpane.projects.v1'

export function emptyProjectSnapshot(): ProjectSnapshot {
  return { schema_version: 1, projects: [], session_projects: {} }
}

function readLocalProjects(): ProjectSnapshot {
  try {
    const raw = globalThis.localStorage?.getItem(PROJECTS_STORAGE_KEY)
    if (!raw) return emptyProjectSnapshot()
    const parsed = JSON.parse(raw) as ProjectSnapshot
    if (parsed?.schema_version === 1 && Array.isArray(parsed.projects)) {
      return { schema_version: 1, projects: parsed.projects, session_projects: parsed.session_projects ?? {} }
    }
  } catch { /* fallback */ }
  return emptyProjectSnapshot()
}

function writeLocalProjects(snap: ProjectSnapshot) {
  try { globalThis.localStorage?.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(snap)) } catch { /* ignore */ }
}

export async function manageProjects(action: ProjectAction): Promise<ProjectReply> {
  if (native) return invoke<ProjectReply>('projects_manage', { action })
  const snap = readLocalProjects()
  const now = Date.now()
  switch (action.kind) {
    case 'read':
      return { kind: 'snapshot', snapshot: snap }
    case 'pick_directory':
      return { kind: 'picked', directory: null }
    case 'create': {
      const name = action.name.trim()
      if (!name) throw 'bad_input'
      if (new TextEncoder().encode(action.instruction.trim()).length > MAX_PROJECT_INSTRUCTION_BYTES) throw 'bad_input'
      const next: ProjectSnapshot = {
        ...snap,
        projects: [{
          id: `proj-${now}-${snap.projects.length}`,
          name,
          summary: action.summary.trim(),
          directory: action.directory,
          instruction: action.instruction.trim(),
          status: 'active',
          created_at: now,
          updated_at: now,
        }, ...snap.projects],
      }
      writeLocalProjects(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'update': {
      const name = action.name.trim()
      if (!name) throw 'bad_input'
      const next: ProjectSnapshot = {
        ...snap,
        projects: snap.projects.map(p => p.id === action.id ? {
          ...p, name, summary: action.summary.trim(), directory: action.directory,
          instruction: action.instruction.trim(), updated_at: now,
        } : p),
      }
      writeLocalProjects(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'set_status': {
      const next: ProjectSnapshot = {
        ...snap,
        projects: snap.projects.map(p => p.id === action.id ? { ...p, status: action.status, updated_at: now } : p),
      }
      writeLocalProjects(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'delete': {
      const session_projects = { ...snap.session_projects }
      for (const [sid, pid] of Object.entries(session_projects)) {
        if (pid === action.id) delete session_projects[sid]
      }
      const next: ProjectSnapshot = {
        ...snap,
        projects: snap.projects.filter(p => p.id !== action.id),
        session_projects,
      }
      writeLocalProjects(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'bind_session': {
      const session_projects = { ...snap.session_projects }
      if (action.project_id) session_projects[String(action.session_id)] = action.project_id
      else delete session_projects[String(action.session_id)]
      const next: ProjectSnapshot = { ...snap, session_projects }
      writeLocalProjects(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'list_files':
      return { kind: 'files', files: [] }
  }
}

/* ─────────────────────────── Plugins ─────────────────────────── */

export const BUILTIN_WEB_READER = 'plug-web-reader'
export const BUILTIN_CODE_REVIEW = 'plug-code-review'
export const BUILTIN_TABLE_CLEAN = 'plug-table-clean'
export const BUILTIN_CITATION = 'plug-bib'

export type BuiltinPluginSpec = {
  id: string
  icon: IconName
  nameZh: string
  nameEn: string
  descZh: string
  descEn: string
  tagZh: string
  tagEn: string
}

export const builtinPluginSpecs: BuiltinPluginSpec[] = [
  {
    id: BUILTIN_WEB_READER,
    icon: 'globe',
    nameZh: '网页摘要阅读器',
    nameEn: 'Web Page Reader',
    descZh: '按明确授权抓取公开 HTTPS 网页正文（公网 IPv4 固定、禁重定向与内网），提取干净摘要供模型提问。',
    descEn: 'Fetch explicitly approved public HTTPS pages (pinned IPv4, no redirects/LAN) and extract clean text.',
    tagZh: '文档工具',
    tagEn: 'Docs',
  },
  {
    id: BUILTIN_CODE_REVIEW,
    icon: 'edit',
    nameZh: '本地代码审阅助手',
    nameEn: 'Local Code Reviewer',
    descZh: '按正确性、边界条件、安全性与可维护性结构化审阅选定附件、项目代码或粘贴片段。',
    descEn: 'Structured review of attached files, project code, or pasted snippets for correctness and security.',
    tagZh: '开发效率',
    tagEn: 'Developer',
  },
  {
    id: BUILTIN_TABLE_CLEAN,
    icon: 'folder',
    nameZh: '表格清洗与公式生成',
    nameEn: 'Spreadsheet & Formula Helper',
    descZh: '本地解析 CSV / XLSX 表头、推断列类型、统计缺失值与采样行，辅助生成清洗步骤与公式。',
    descEn: 'Inspect CSV/XLSX headers, column types, missing counts, and sample rows to craft formulas.',
    tagZh: '数据分析',
    tagEn: 'Data',
  },
  {
    id: BUILTIN_CITATION,
    icon: 'memory',
    nameZh: '学术引用格式化',
    nameEn: 'Citation Formatter',
    descZh: '本地结构化校验并输出 BibTeX、APA 与 GB/T 7714 参考文献，显式提示缺失字段、绝不编造。',
    descEn: 'Deterministically format BibTeX, APA, and GB/T 7714 citations while flagging missing fields.',
    tagZh: '写作辅助',
    tagEn: 'Writing',
  },
]

export type CustomPlugin = {
  id: string
  name: string
  alias?: string
  description: string
  category: string
  system_instruction: string
  prompt_template: string
  source?: string
  enabled: boolean
  created_at: number
}

export type PluginSnapshot = {
  schema_version: 1
  builtin_enabled: Record<string, boolean>
  custom: CustomPlugin[]
}

export type CitationStyle = 'bibtex' | 'apa' | 'gbt7714'
export type CitationResult = {
  style: string
  formatted: string
  missing_fields: string[]
}

export type PluginReply =
  | { kind: 'snapshot'; snapshot: PluginSnapshot }
  | { kind: 'web_page'; title: string; url: string; text: string; truncated: boolean; byte_len: number }
  | { kind: 'table_summary'; kind_name?: string; sheet: string; row_count: number; summary_text: string; truncated: boolean }
  | { kind: 'citation'; result: CitationResult }

export type PluginAction =
  | { kind: 'read' }
  | { kind: 'set_enabled'; id: string; enabled: boolean }
  | { kind: 'create_custom'; name: string; alias: string; description: string; category: string; system_instruction: string; prompt_template: string }
  | { kind: 'import_declarative'; json_text: string }
  | { kind: 'import_from_file' }
  | { kind: 'remove_custom'; id: string }
  | { kind: 'run_web_reader'; url: string }
  | { kind: 'run_table_inspect'; csv_text?: string; project_id?: string; relative_path?: string }
  | { kind: 'run_citation_format'; raw_text: string; style: CitationStyle }

const PLUGINS_STORAGE_KEY = 'askpane.plugins.v1'

export function defaultPluginSnapshot(): PluginSnapshot {
  return {
    schema_version: 1,
    builtin_enabled: {
      [BUILTIN_WEB_READER]: true,
      [BUILTIN_CODE_REVIEW]: true,
      [BUILTIN_TABLE_CLEAN]: false,
      [BUILTIN_CITATION]: false,
    },
    custom: [],
  }
}

function readLocalPlugins(): PluginSnapshot {
  try {
    const raw = globalThis.localStorage?.getItem(PLUGINS_STORAGE_KEY)
    if (!raw) return defaultPluginSnapshot()
    const parsed = JSON.parse(raw) as PluginSnapshot
    if (parsed?.schema_version === 1) {
      return {
        schema_version: 1,
        builtin_enabled: { ...defaultPluginSnapshot().builtin_enabled, ...(parsed.builtin_enabled ?? {}) },
        custom: Array.isArray(parsed.custom) ? parsed.custom : [],
      }
    }
  } catch { /* fallback */ }
  return defaultPluginSnapshot()
}

function writeLocalPlugins(snap: PluginSnapshot) {
  try { globalThis.localStorage?.setItem(PLUGINS_STORAGE_KEY, JSON.stringify(snap)) } catch { /* ignore */ }
}

function formatCitationBrowser(rawText: string, style: CitationStyle): CitationResult {
  const fields: Record<string, string> = {}
  const map: Record<string, string> = {
    title: 'title', 标题: 'title', author: 'author', 作者: 'author', year: 'year', 年份: 'year',
    journal: 'journal', 期刊: 'journal', doi: 'doi', pages: 'pages', 页码: 'pages',
  }
  for (const line of rawText.split(/\r?\n/)) {
    const idx = line.search(/[:：=]/)
    if (idx > 0) {
      const k = map[line.slice(0, idx).trim().toLowerCase()]
      const v = line.slice(idx + 1).trim().replace(/^[{"\s]+|[}",\s]+$/g, '')
      if (k && v && !fields[k]) fields[k] = v
    }
  }
  const missing = ['author', 'year', 'title', 'journal'].filter(k => !fields[k])
  const author = fields.author ?? ''
  const year = fields.year ?? ''
  const title = fields.title ?? ''
  const journal = fields.journal ?? ''
  const doi = fields.doi ?? ''
  let formatted = rawText.trim()
  if (style === 'bibtex') {
    const lines = [`@${journal ? 'article' : 'misc'}{ref${year || 'nd'},`]
    for (const k of ['author', 'title', 'journal', 'year', 'pages', 'doi']) {
      if (fields[k]) lines.push(`  ${k} = {${fields[k]}},`)
    }
    lines.push('}')
    formatted = lines.join('\n')
  } else if (style === 'apa') {
    formatted = [author && `${author}.`, year && `(${year}).`, title && `${title}.`, journal && `*${journal}*.`, doi && `https://doi.org/${doi}`]
      .filter(Boolean).join(' ') || formatted
  } else {
    formatted = [author && `${author}.`, title && `${title}${journal ? '[J].' : '[Z].'}`, [journal, year].filter(Boolean).join(', ') && `${[journal, year].filter(Boolean).join(', ')}.`, doi && `DOI:${doi}.`]
      .filter(Boolean).join(' ') || formatted
  }
  return { style, formatted, missing_fields: missing }
}

export async function managePlugins(action: PluginAction): Promise<PluginReply> {
  if (native) return invoke<PluginReply>('plugins_manage', { action })
  const snap = readLocalPlugins()
  switch (action.kind) {
    case 'read':
      return { kind: 'snapshot', snapshot: snap }
    case 'set_enabled': {
      const next: PluginSnapshot = {
        ...snap,
        builtin_enabled: action.id in snap.builtin_enabled
          ? { ...snap.builtin_enabled, [action.id]: action.enabled }
          : snap.builtin_enabled,
        custom: snap.custom.map(c => c.id === action.id ? { ...c, enabled: action.enabled } : c),
      }
      writeLocalPlugins(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'create_custom': {
      const name = action.name.trim()
      const description = action.description.trim()
      const system_instruction = action.system_instruction.trim()
      if (!name || !description || !system_instruction) throw 'bad_input'
      const item: CustomPlugin = {
        id: `custom-${Date.now()}-${snap.custom.length}`,
        name,
        alias: action.alias.trim() || name.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff-]+/g, '-'),
        description,
        category: action.category.trim() || '自定义插件',
        system_instruction,
        prompt_template: action.prompt_template.trim(),
        source: 'custom',
        enabled: true,
        created_at: Date.now(),
      }
      const next: PluginSnapshot = { ...snap, custom: [item, ...snap.custom] }
      writeLocalPlugins(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'import_declarative': {
      const parsed = JSON.parse(action.json_text) as Record<string, unknown>
      const allowed = new Set(['name', 'alias', 'description', 'category', 'system_instruction', 'prompt_template'])
      if (!parsed || typeof parsed !== 'object' || Object.keys(parsed).some(k => !allowed.has(k))) throw 'bad_input'
      const name = String(parsed.name ?? '').trim()
      const description = String(parsed.description ?? '').trim()
      const system_instruction = String(parsed.system_instruction ?? '').trim()
      if (!name || !description || !system_instruction) throw 'bad_input'
      const item: CustomPlugin = {
        id: `custom-${Date.now()}-${snap.custom.length}`,
        name,
        alias: String(parsed.alias ?? '').trim() || name,
        description,
        category: String(parsed.category ?? '').trim() || '声明式模板',
        system_instruction,
        prompt_template: String(parsed.prompt_template ?? '').trim(),
        source: 'import',
        enabled: true,
        created_at: Date.now(),
      }
      const next: PluginSnapshot = { ...snap, custom: [item, ...snap.custom] }
      writeLocalPlugins(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'import_from_file':
      return { kind: 'snapshot', snapshot: snap }
    case 'remove_custom': {
      const next: PluginSnapshot = { ...snap, custom: snap.custom.filter(c => c.id !== action.id) }
      writeLocalPlugins(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'run_citation_format':
      return { kind: 'citation', result: formatCitationBrowser(action.raw_text, action.style) }
    case 'run_table_inspect': {
      const lines = (action.csv_text ?? '').trim().split(/\r?\n/).filter(Boolean)
      if (!lines.length) throw 'bad_input'
      return {
        kind: 'table_summary',
        sheet: 'CSV',
        row_count: Math.max(0, lines.length - 1),
        summary_text: `CSV | 行数: ${Math.max(0, lines.length - 1)}\n表头: ${lines[0]}\n采样:\n${lines.slice(1, 6).join('\n')}`,
        truncated: false,
      }
    }
    case 'run_web_reader':
      throw 'missing_component'
  }
}

export const CODE_REVIEW_CONTEXT =
  '请以资深工程师视角对用户提供的代码或附件执行结构化代码审阅，按以下四部分输出：\n1. 正确性与逻辑隐患\n2. 边界条件与异常处理\n3. 安全性与隐私风险\n4. 可维护性与最小改动建议\n请直接引用具体的函数名或行片段，不要凭空猜测未提供的上下文。'

/* ─────────────────────────── Schedules ─────────────────────────── */

export type Cadence =
  | { kind: 'daily'; hour: number; minute: number }
  | { kind: 'weekdays'; hour: number; minute: number }
  | { kind: 'weekly'; weekday: number; hour: number; minute: number }
  | { kind: 'monthly'; day: number; hour: number; minute: number }
  | { kind: 'interval'; minutes: number }

export type ExecutionKind =
  | { kind: 'local_reminder' }
  | { kind: 'ai_run'; allow_paid_api: boolean; project_id?: string | null; model?: string | null }

export type ScheduleTask = {
  id: string
  name: string
  cadence: Cadence
  execution: ExecutionKind
  prompt: string
  enabled: boolean
  consecutive_failures: number
  paused_reason: string | null
  last_run_at: number | null
  last_status: string | null
  last_slot: string | null
  created_at: number
  updated_at: number
}

export type RunRecord = {
  id: string
  task_id: string
  task_name: string
  kind: 'local_reminder' | 'ai_run' | string
  started_at: number
  duration_ms: number
  status: 'succeeded' | 'failed' | 'timeout' | string
  summary: string
  session_id: number | null
}

export type ScheduleSnapshot = {
  schema_version: 1
  tasks: ScheduleTask[]
  history: RunRecord[]
}

export type ScheduleInput = {
  name: string
  cadence: Cadence
  execution: ExecutionKind
  prompt: string
  enabled: boolean
}

export type ScheduleAction =
  | { kind: 'read' }
  | { kind: 'create'; input: ScheduleInput }
  | { kind: 'update'; id: string; input: ScheduleInput }
  | { kind: 'set_enabled'; id: string; enabled: boolean }
  | { kind: 'delete'; id: string }
  | { kind: 'run_now'; id: string }
  | { kind: 'clear_history' }

export type ScheduleReply =
  | { kind: 'snapshot'; snapshot: ScheduleSnapshot }
  | { kind: 'run_result'; snapshot: ScheduleSnapshot; record: RunRecord }

const SCHEDULES_STORAGE_KEY = 'askpane.schedules.v1'

export function emptyScheduleSnapshot(): ScheduleSnapshot {
  return { schema_version: 1, tasks: [], history: [] }
}

function readLocalSchedules(): ScheduleSnapshot {
  try {
    const raw = globalThis.localStorage?.getItem(SCHEDULES_STORAGE_KEY)
    if (!raw) return emptyScheduleSnapshot()
    const parsed = JSON.parse(raw) as ScheduleSnapshot
    if (parsed?.schema_version === 1 && Array.isArray(parsed.tasks)) {
      return { schema_version: 1, tasks: parsed.tasks, history: Array.isArray(parsed.history) ? parsed.history : [] }
    }
  } catch { /* fallback */ }
  return emptyScheduleSnapshot()
}

function writeLocalSchedules(snap: ScheduleSnapshot) {
  try { globalThis.localStorage?.setItem(SCHEDULES_STORAGE_KEY, JSON.stringify(snap)) } catch { /* ignore */ }
}

export async function manageSchedules(action: ScheduleAction): Promise<ScheduleReply> {
  if (native) return invoke<ScheduleReply>('schedules_manage', { action })
  const snap = readLocalSchedules()
  const now = Date.now()
  switch (action.kind) {
    case 'read':
      return { kind: 'snapshot', snapshot: snap }
    case 'create': {
      const { input } = action
      if (!input.name.trim() || !input.prompt.trim()) throw 'bad_input'
      if (input.execution.kind === 'ai_run' && input.enabled && !input.execution.allow_paid_api) throw 'bad_input'
      const task: ScheduleTask = {
        id: `sched-${now}-${snap.tasks.length}`,
        name: input.name.trim(),
        cadence: input.cadence,
        execution: input.execution,
        prompt: input.prompt.trim(),
        enabled: input.enabled,
        consecutive_failures: 0,
        paused_reason: null,
        last_run_at: null,
        last_status: null,
        last_slot: null,
        created_at: now,
        updated_at: now,
      }
      const next: ScheduleSnapshot = { ...snap, tasks: [task, ...snap.tasks] }
      writeLocalSchedules(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'update': {
      const { input } = action
      if (!input.name.trim() || !input.prompt.trim()) throw 'bad_input'
      if (input.execution.kind === 'ai_run' && input.enabled && !input.execution.allow_paid_api) throw 'bad_input'
      const next: ScheduleSnapshot = {
        ...snap,
        tasks: snap.tasks.map(t => t.id === action.id ? {
          ...t, name: input.name.trim(), cadence: input.cadence, execution: input.execution,
          prompt: input.prompt.trim(), enabled: input.enabled, updated_at: now,
          ...(input.enabled ? { consecutive_failures: 0, paused_reason: null } : {}),
        } : t),
      }
      writeLocalSchedules(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'set_enabled': {
      const next: ScheduleSnapshot = {
        ...snap,
        tasks: snap.tasks.map(t => t.id === action.id ? {
          ...t, enabled: action.enabled, updated_at: now,
          ...(action.enabled ? { consecutive_failures: 0, paused_reason: null } : {}),
        } : t),
      }
      writeLocalSchedules(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'delete': {
      const next: ScheduleSnapshot = { ...snap, tasks: snap.tasks.filter(t => t.id !== action.id) }
      writeLocalSchedules(next)
      return { kind: 'snapshot', snapshot: next }
    }
    case 'run_now': {
      const task = snap.tasks.find(t => t.id === action.id)
      if (!task) throw 'bad_input'
      const record: RunRecord = {
        id: `run-${now}`,
        task_id: task.id,
        task_name: task.name,
        kind: task.execution.kind,
        started_at: now,
        duration_ms: 4,
        status: 'succeeded',
        summary: task.prompt.slice(0, 200),
        session_id: null,
      }
      const next: ScheduleSnapshot = {
        ...snap,
        tasks: snap.tasks.map(t => t.id === task.id ? { ...t, last_run_at: now, last_status: 'succeeded', updated_at: now } : t),
        history: [record, ...snap.history].slice(0, 50),
      }
      writeLocalSchedules(next)
      return { kind: 'run_result', snapshot: next, record }
    }
    case 'clear_history': {
      const next: ScheduleSnapshot = { ...snap, history: [] }
      writeLocalSchedules(next)
      return { kind: 'snapshot', snapshot: next }
    }
  }
}

export function formatCadence(cadence: Cadence, isEn: boolean): string {
  const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
  const weekdaysZh = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日']
  const weekdaysEn = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  switch (cadence.kind) {
    case 'daily':
      return isEn ? `Daily · ${hhmm(cadence.hour, cadence.minute)}` : `每日 · ${hhmm(cadence.hour, cadence.minute)}`
    case 'weekdays':
      return isEn ? `Mon–Fri · ${hhmm(cadence.hour, cadence.minute)}` : `工作日（周一至周五）· ${hhmm(cadence.hour, cadence.minute)}`
    case 'weekly':
      return isEn
        ? `Every ${weekdaysEn[cadence.weekday] ?? 'Mon'} · ${hhmm(cadence.hour, cadence.minute)}`
        : `每${weekdaysZh[cadence.weekday] ?? '周一'} · ${hhmm(cadence.hour, cadence.minute)}`
    case 'monthly':
      return isEn
        ? `Monthly day ${cadence.day} · ${hhmm(cadence.hour, cadence.minute)}`
        : `每月 ${cadence.day} 日 · ${hhmm(cadence.hour, cadence.minute)}`
    case 'interval':
      return isEn ? `Every ${cadence.minutes} min` : `每隔 ${cadence.minutes} 分钟`
  }
}

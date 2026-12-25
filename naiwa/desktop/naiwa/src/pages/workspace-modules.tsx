import { DropdownMenu as RadixMenu } from 'radix-ui'
import { useEffect, useMemo, useState } from 'react'
import { Icon } from '../components/icons'
import { Badge, Button, Input, SearchInput, Switch, Textarea } from '../components/ui/controls'
import { AlertDialog, Dialog, SegmentedControl } from '../components/ui/surfaces'
import { useI18n } from '../design/i18n'
import { native, safeMessage } from '../desktop/api'
import {
  defaultExtensionsSnapshot,
  manageExtensions,
  type ExtensionsSnapshot,
} from '../state/extensions'
import {
  emptySkillsSnapshot,
  manageSkills,
  type ImportSummary,
  type SkillEntry,
  type SkillsFullSnapshot,
} from '../state/skills'
import {
  BUILTIN_CITATION,
  BUILTIN_CODE_REVIEW,
  BUILTIN_TABLE_CLEAN,
  BUILTIN_WEB_READER,
  builtinPluginSpecs,
  CODE_REVIEW_CONTEXT,
  defaultPluginSnapshot,
  emptyProjectSnapshot,
  emptyScheduleSnapshot,
  formatCadence,
  managePlugins,
  manageProjects,
  manageSchedules,
  MAX_PROJECT_INSTRUCTION_BYTES,
  type Cadence,
  type CitationResult,
  type CitationStyle,
  type CustomPlugin,
  type ExecutionKind,
  type PluginSnapshot,
  type Project,
  type ProjectFileEntry,
  type ProjectSnapshot,
  type ScheduleInput,
  type ScheduleSnapshot,
  type ScheduleTask,
} from '../state/workspace'

export type WorkspaceModulePage = 'projects' | 'plugins' | 'schedules' | 'extensions'

export type ActivePluginContext = {
  id: string
  name: string
  context: string
  draftPrefix?: string
}

export type WorkspaceModuleProps = {
  page: WorkspaceModulePage
  projectSnapshot?: ProjectSnapshot
  onProjectSnapshot?: (snap: ProjectSnapshot) => void
  onEnterProject?: (project: Project, newSession: boolean) => void
  pluginSnapshot?: PluginSnapshot
  onPluginSnapshot?: (snap: PluginSnapshot) => void
  skillsSnapshot?: SkillsFullSnapshot
  onSkillsSnapshot?: (snap: SkillsFullSnapshot) => void
  onExtensionsRefresh?: () => void
  onActivatePluginContext?: (ctx: ActivePluginContext) => void
  activeProject?: Project | null
  scheduleSnapshot?: ScheduleSnapshot
  onScheduleSnapshot?: (snap: ScheduleSnapshot) => void
  onOpenSession?: (sessionId: number) => void
  onOpenOcr?: () => void
  onOpenVoiceSettings?: () => void
  onOpenPetSettings?: () => void
  onPetToggle?: (start: boolean) => Promise<void>
}

function ProjectsView({
  externalSnapshot,
  onSnapshot,
  onEnterProject,
}: {
  externalSnapshot?: ProjectSnapshot
  onSnapshot?: (snap: ProjectSnapshot) => void
  onEnterProject?: (project: Project, newSession: boolean) => void
}) {
  const { t, isEn } = useI18n()
  const [localSnap, setLocalSnap] = useState<ProjectSnapshot>(externalSnapshot ?? emptyProjectSnapshot)
  const snapshot = externalSnapshot ?? localSnap
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'active' | 'archived'>('all')
  const [editing, setEditing] = useState<Project | 'new' | null>(null)
  const [name, setName] = useState('')
  const [summary, setSummary] = useState('')
  const [directory, setDirectory] = useState<string | null>(null)
  const [instruction, setInstruction] = useState('')
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (externalSnapshot) return
    let live = true
    void manageProjects({ kind: 'read' }).then(reply => {
      if (live && reply.kind === 'snapshot') setLocalSnap(reply.snapshot)
    }).catch(() => undefined)
    return () => { live = false }
  }, [externalSnapshot])

  function applySnap(next: ProjectSnapshot) {
    setLocalSnap(next)
    onSnapshot?.(next)
  }

  function openNew() {
    setName(''); setSummary(''); setDirectory(null); setInstruction('')
    setEditing('new')
    setNotice('')
  }

  function openEdit(project: Project) {
    setName(project.name)
    setSummary(project.summary)
    setDirectory(project.directory)
    setInstruction(project.instruction)
    setEditing(project)
    setNotice('')
  }

  async function pickFolder() {
    setWorking(true)
    setNotice('')
    try {
      const reply = await manageProjects({ kind: 'pick_directory' })
      if (reply.kind === 'picked' && reply.directory) {
        setDirectory(reply.directory)
      }
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function saveProject() {
    const cleanName = name.trim()
    if (!cleanName) return
    if (new TextEncoder().encode(instruction.trim()).length > MAX_PROJECT_INSTRUCTION_BYTES) {
      setNotice(isEn ? 'Project instructions exceed 1,500 UTF-8 bytes.' : '项目专属指令超过 1,500 UTF-8 字节上限。')
      return
    }
    setWorking(true)
    setNotice('')
    try {
      const reply = editing === 'new'
        ? await manageProjects({ kind: 'create', name: cleanName, summary, directory, instruction })
        : await manageProjects({ kind: 'update', id: editing!.id, name: cleanName, summary, directory, instruction })
      if (reply.kind === 'snapshot') {
        applySnap(reply.snapshot)
        setEditing(null)
        setNotice(t('projects.createdNotice'))
      }
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function toggleStatus(project: Project) {
    setWorking(true)
    setNotice('')
    try {
      const nextStatus = project.status === 'active' ? 'archived' : 'active'
      const reply = await manageProjects({ kind: 'set_status', id: project.id, status: nextStatus })
      if (reply.kind === 'snapshot') applySnap(reply.snapshot)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function deleteProject(id: string) {
    setWorking(true)
    setNotice('')
    try {
      const reply = await manageProjects({ kind: 'delete', id })
      if (reply.kind === 'snapshot') applySnap(reply.snapshot)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  const chatCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const pid of Object.values(snapshot.session_projects)) {
      counts[pid] = (counts[pid] ?? 0) + 1
    }
    return counts
  }, [snapshot.session_projects])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return snapshot.projects.filter(item => {
      if (filter !== 'all' && item.status !== filter) return false
      if (!q) return true
      return `${item.name} ${item.summary} ${item.directory ?? ''} ${item.instruction}`.toLowerCase().includes(q)
    })
  }, [snapshot.projects, query, filter])

  const instructionBytes = new TextEncoder().encode(instruction.trim()).length

  return <div className="module-page">
    <header className="module-header">
      <div>
        <div className="module-title-row"><h1>{t('projects.title')}</h1><Badge>{`${snapshot.projects.length}`}</Badge></div>
        <p className="muted">{t('projects.subtitle')}</p>
      </div>
      <Button variant="primary" onClick={openNew} disabled={working}><Icon name="plus" />{t('projects.new')}</Button>
    </header>
    <div className="module-controls">
      <SearchInput aria-label={t('projects.search')} placeholder={t('projects.search')} value={query} onChange={event => setQuery(event.target.value)} />
      <SegmentedControl label={t('projects.title')} value={filter} onValueChange={v => setFilter(v as 'all' | 'active' | 'archived')}
        options={[
          { value: 'all', label: t('projects.all') },
          { value: 'active', label: t('projects.active') },
          { value: 'archived', label: t('projects.archived') },
        ]} />
    </div>
    {notice && <p className="setting-notice" role="status">{notice}</p>}
    {visible.length === 0 ? <div className="module-empty">{t('projects.empty')}</div> : <div className="module-grid">
      {visible.map(item => <article key={item.id} className="module-card">
        <div className="module-card-head">
          <span className="module-card-icon"><Icon name="projects" /></span>
          <div className="module-card-titles">
            <strong>{item.name}</strong>
            <small className="muted" title={item.directory ?? ''}>{item.directory ?? t('projects.dirUnbound')}</small>
          </div>
          <Badge>{item.status === 'active' ? t('projects.active') : t('projects.archived')}</Badge>
        </div>
        {item.summary && <p className="module-card-desc">{item.summary}</p>}
        {item.instruction && <p className="module-card-meta">{item.instruction}</p>}
        <div className="module-card-foot">
          <small className="muted">{t('projects.chatCount', { count: chatCounts[item.id] ?? 0 })}</small>
          <div className="module-card-actions">
            {onEnterProject && item.status === 'active' && <Button variant="primary" disabled={working} onClick={() => onEnterProject(item, true)}>{t('projects.enterChat')}</Button>}
            <Button variant="ghost" disabled={working} onClick={() => openEdit(item)}>{t('common.edit')}</Button>
            <Button variant="ghost" disabled={working} onClick={() => void toggleStatus(item)}>{item.status === 'active' ? t('projects.archive') : t('projects.restore')}</Button>
            <AlertDialog title={isEn ? 'Delete Project?' : '删除项目？'} description={isEn ? 'Removes this project and unlinks associated chats (chat messages stay intact).' : '将删除该项目配置并解除会话关联，不会删除已有聊天消息或本地目录文件。'}
              confirm={t('common.delete')} trigger={<Button variant="ghost" disabled={working}>{t('common.delete')}</Button>}
              onConfirm={() => void deleteProject(item.id)} />
          </div>
        </div>
      </article>)}
    </div>}
    {editing && <Dialog open title={editing === 'new' ? t('projects.modalTitle') : t('projects.editTitle')} description={t('projects.modalDesc')}
      onOpenChange={open => { if (!open) setEditing(null) }}
      actions={<><Button onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={working || !name.trim() || instructionBytes > MAX_PROJECT_INSTRUCTION_BYTES} onClick={() => void saveProject()}>{t('common.save')}</Button></>}>
      <div className="memory-editor-form">
        <label className="memory-field"><span>{t('projects.nameLabel')}</span>
          <Input value={name} maxLength={80} placeholder={t('projects.namePlaceholder')} onChange={event => setName(event.target.value)} />
        </label>
        <label className="memory-field"><span>{t('projects.summaryLabel')}</span>
          <Input value={summary} maxLength={240} placeholder={t('projects.summaryPlaceholder')} onChange={event => setSummary(event.target.value)} />
        </label>
        <div className="memory-field">
          <span>{t('projects.dirLabel')}</span>
          <div className="module-row-inline">
            <Button type="button" disabled={working || !native} onClick={() => void pickFolder()}><Icon name="folder" />{t('projects.dirPick')}</Button>
            {directory && <Button type="button" variant="ghost" disabled={working} onClick={() => setDirectory(null)}>{t('projects.dirClear')}</Button>}
          </div>
          <small className="muted">{directory ?? t('projects.dirUnbound')}</small>
        </div>
        <label className="memory-field">
          <span>{`${t('projects.promptLabel')} (${instructionBytes} / ${MAX_PROJECT_INSTRUCTION_BYTES} B)`}</span>
          <Textarea rows={4} maxLength={1500} placeholder={t('projects.promptPlaceholder')} value={instruction} onChange={event => setInstruction(event.target.value)} />
        </label>
      </div>
    </Dialog>}
  </div>
}

export function PluginToolDialog({
  toolId,
  customPlugin,
  activeProject,
  onClose,
  onSendToChat,
}: {
  toolId: string | null
  customPlugin?: CustomPlugin | null
  activeProject?: Project | null
  onClose: () => void
  onSendToChat?: (ctx: ActivePluginContext) => void
}) {
  const { t, isEn } = useI18n()
  const [url, setUrl] = useState('')
  const [webResult, setWebResult] = useState<{ title: string; url: string; text: string; truncated: boolean; byte_len: number } | null>(null)
  const [csvText, setCsvText] = useState('')
  const [projectFiles, setProjectFiles] = useState<ProjectFileEntry[]>([])
  const [selectedFile, setSelectedFile] = useState('')
  const [tableResult, setTableResult] = useState<{ sheet: string; row_count: number; summary_text: string; truncated: boolean } | null>(null)
  const [citationInput, setCitationInput] = useState('')
  const [citationStyle, setCitationStyle] = useState<CitationStyle>('bibtex')
  const [citationResult, setCitationResult] = useState<CitationResult | null>(null)
  const [working, setWorking] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  useEffect(() => {
    if (toolId !== BUILTIN_TABLE_CLEAN || !activeProject?.directory || !native) return
    let live = true
    void manageProjects({ kind: 'list_files', id: activeProject.id }).then(reply => {
      if (live && reply.kind === 'files') {
        setProjectFiles(reply.files.filter(f => /\.(csv|tsv|xlsx)$/i.test(f.relative_path)))
      }
    }).catch(() => undefined)
    return () => { live = false }
  }, [toolId, activeProject?.id, activeProject?.directory])

  if (!toolId) return null

  if (toolId === BUILTIN_WEB_READER) {
    async function fetchPage() {
      if (!url.trim()) return
      setWorking(true); setErrorMsg('')
      try {
        const reply = await managePlugins({ kind: 'run_web_reader', url: url.trim() })
        if (reply.kind === 'web_page') setWebResult(reply)
      } catch (error) {
        setErrorMsg(safeMessage(error))
      } finally {
        setWorking(false)
      }
    }
    return <Dialog open title={t('plugins.webReaderTitle')} description={t('plugins.webReaderDesc')} onOpenChange={open => { if (!open) onClose() }}
      actions={<><Button onClick={onClose}>{t('common.close')}</Button>
        {webResult && onSendToChat && <Button variant="primary" onClick={() => {
          onSendToChat({
            id: BUILTIN_WEB_READER,
            name: `${t('plugins.webReaderTitle')}: ${webResult.title}`,
            context: `网页来源: ${webResult.url}\n标题: ${webResult.title}\n正文摘录${webResult.truncated ? '（已按安全上限截断）' : ''}:\n${webResult.text}`,
            draftPrefix: isEn ? 'Summarize the key points of this page: ' : '请总结这篇网页的核心要点：',
          })
          onClose()
        }}>{t('plugins.sendToChat')}</Button>}</>}>
      <div className="memory-editor-form">
        <div className="module-row-inline">
          <Input aria-label="HTTPS URL" placeholder="https://docs.python.org/3/" value={url} onChange={event => setUrl(event.target.value)} disabled={working} />
          <Button variant="primary" disabled={working || !url.trim()} onClick={() => void fetchPage()}>{t('plugins.webReaderFetch')}</Button>
        </div>
        {errorMsg && <p className="setting-notice" role="status">{errorMsg}</p>}
        {webResult && <div className="plugin-preview-box">
          <strong>{webResult.title}</strong> ({webResult.byte_len} B{webResult.truncated ? (isEn ? ', truncated' : '，已截断') : ''})
          {'\n\n'}{webResult.text}
        </div>}
      </div>
    </Dialog>
  }

  if (toolId === BUILTIN_TABLE_CLEAN) {
    async function inspectTable() {
      setWorking(true); setErrorMsg('')
      try {
        const reply = selectedFile && activeProject
          ? await managePlugins({ kind: 'run_table_inspect', project_id: activeProject.id, relative_path: selectedFile })
          : await managePlugins({ kind: 'run_table_inspect', csv_text: csvText })
        if (reply.kind === 'table_summary') setTableResult(reply)
      } catch (error) {
        setErrorMsg(safeMessage(error))
      } finally {
        setWorking(false)
      }
    }
    return <Dialog open title={t('plugins.tableTitle')} description={t('plugins.tableDesc')} onOpenChange={open => { if (!open) onClose() }}
      actions={<><Button onClick={onClose}>{t('common.close')}</Button>
        {tableResult && onSendToChat && <Button variant="primary" onClick={() => {
          onSendToChat({
            id: BUILTIN_TABLE_CLEAN,
            name: `${t('plugins.tableTitle')} (${tableResult.sheet})`,
            context: `表格结构摘要与采样：\n${tableResult.summary_text}\n请根据表头与数据类型协助生成准确的 Excel / CSV 清洗步骤、公式与校验说明。`,
            draftPrefix: isEn ? 'Suggest cleanup steps and Excel formulas for this table: ' : '请针对这张表给出数据清洗步骤和常用统计公式：',
          })
          onClose()
        }}>{t('plugins.sendToChat')}</Button>}</>}>
      <div className="memory-editor-form">
        {projectFiles.length > 0 && <label className="memory-field">
          <span>{isEn ? 'Or choose from active project' : '或选择当前项目中的表格文件'}</span>
          <select className="ui-field" value={selectedFile} onChange={event => setSelectedFile(event.target.value)}>
            <option value="">{isEn ? 'Paste CSV / TSV below' : '使用下方粘贴的 CSV / TSV'}</option>
            {projectFiles.map(f => <option key={f.relative_path} value={f.relative_path}>{f.relative_path}</option>)}
          </select>
        </label>}
        {!selectedFile && <Textarea rows={5} placeholder={'Item,Amount,Date\nApple,12.5,2026-01-01\nBanana,,2026-01-02'} value={csvText} onChange={event => setCsvText(event.target.value)} />}
        <div className="module-row-inline">
          <Button variant="primary" disabled={working || (!selectedFile && !csvText.trim())} onClick={() => void inspectTable()}>{t('plugins.tableAnalyze')}</Button>
        </div>
        {errorMsg && <p className="setting-notice" role="status">{errorMsg}</p>}
        {tableResult && <div className="plugin-preview-box">{tableResult.summary_text}</div>}
      </div>
    </Dialog>
  }

  if (toolId === BUILTIN_CITATION) {
    async function runCitation() {
      if (!citationInput.trim()) return
      setWorking(true); setErrorMsg('')
      try {
        const reply = await managePlugins({ kind: 'run_citation_format', raw_text: citationInput, style: citationStyle })
        if (reply.kind === 'citation') setCitationResult(reply.result)
      } catch (error) {
        setErrorMsg(safeMessage(error))
      } finally {
        setWorking(false)
      }
    }
    return <Dialog open title={t('plugins.citationTitle')} description={t('plugins.citationDesc')} onOpenChange={open => { if (!open) onClose() }}
      actions={<><Button onClick={onClose}>{t('common.close')}</Button>
        {citationResult && <Button onClick={() => void navigator.clipboard?.writeText(citationResult.formatted)}>{t('chat.copy')}</Button>}
        {citationResult && onSendToChat && <Button variant="primary" onClick={() => {
          onSendToChat({
            id: BUILTIN_CITATION,
            name: `${t('plugins.citationTitle')} (${citationResult.style.toUpperCase()})`,
            context: `待核对的引用条目（请勿编造任何缺失字段）：\n${citationResult.formatted}${citationResult.missing_fields.length ? `\n缺失字段: ${citationResult.missing_fields.join(', ')}` : ''}`,
          })
          onClose()
        }}>{t('plugins.sendToChat')}</Button>}</>}>
      <div className="memory-editor-form">
        <SegmentedControl label={t('plugins.citationTitle')} value={citationStyle} onValueChange={v => setCitationStyle(v as CitationStyle)}
          options={[{ value: 'bibtex', label: 'BibTeX' }, { value: 'apa', label: 'APA' }, { value: 'gbt7714', label: 'GB/T 7714' }]} />
        <Textarea rows={4} placeholder={'Author: Zhang San\nYear: 2026\nTitle: Desktop AI Safety\nJournal: Systems Review\nDOI: 10.1000/askpane'}
          value={citationInput} onChange={event => setCitationInput(event.target.value)} />
        <div className="module-row-inline">
          <Button variant="primary" disabled={working || !citationInput.trim()} onClick={() => void runCitation()}>{t('plugins.citationRun')}</Button>
        </div>
        {errorMsg && <p className="setting-notice" role="status">{errorMsg}</p>}
        {citationResult && <div className="plugin-preview-box">
          {citationResult.formatted}
          {citationResult.missing_fields.length > 0 && `\n\n⚠ ${isEn ? 'Missing fields (not fabricated)' : '缺失字段（未自动编造）'}: ${citationResult.missing_fields.join(', ')}`}
        </div>}
      </div>
    </Dialog>
  }

  if (customPlugin && onSendToChat) {
    return <Dialog open title={customPlugin.name} description={customPlugin.description} onOpenChange={open => { if (!open) onClose() }}
      actions={<><Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={() => {
          onSendToChat({
            id: customPlugin.id,
            name: customPlugin.name,
            context: customPlugin.system_instruction,
            draftPrefix: customPlugin.prompt_template || undefined,
          })
          onClose()
        }}>{t('plugins.sendToChat')}</Button></>}>
      <div className="plugin-preview-box">{customPlugin.system_instruction}</div>
    </Dialog>
  }

  return null
}

function McpImportDialog({
  open,
  working,
  onClose,
  onImport,
}: {
  open: boolean
  working: boolean
  onClose: () => void
  onImport: (configText: string) => Promise<void>
}) {
  const { t } = useI18n()
  const [text, setText] = useState('')
  if (!open) return null
  return <Dialog open title={t('plugins.mcpImportTitle')} description={t('plugins.mcpImportDesc')}
    onOpenChange={visible => { if (!visible) onClose() }}
    actions={<><Button onClick={onClose}>{t('common.cancel')}</Button>
      <Button variant="primary" disabled={working || !text.trim()} onClick={() => {
        void onImport(text).then(() => { setText(''); onClose() })
      }}>{t('common.confirm')}</Button></>}>
    <Textarea rows={8} aria-label={t('plugins.mcpImportTitle')}
      placeholder={'{\n  "mcpServers": {\n    "notes": { "command": "C:\\\\Tools\\\\notes-mcp.exe", "args": ["--stdio"] }\n  }\n}\n\n# 或 Codex config.toml:\n# [mcp_servers.docs]\n# command = "C:\\\\Tools\\\\docs-mcp.exe"\n# args = ["--stdio"]'}
      value={text} onChange={event => setText(event.target.value)} />
  </Dialog>
}

function PluginsView({
  externalSnapshot,
  onSnapshot,
  externalSkills,
  onSkillsSnapshot,
  onExtensionsRefresh,
  onActivatePluginContext,
  activeProject,
}: {
  externalSnapshot?: PluginSnapshot
  onSnapshot?: (snap: PluginSnapshot) => void
  externalSkills?: SkillsFullSnapshot
  onSkillsSnapshot?: (snap: SkillsFullSnapshot) => void
  onExtensionsRefresh?: () => void
  onActivatePluginContext?: (ctx: ActivePluginContext) => void
  activeProject?: Project | null
}) {
  const { t, isEn } = useI18n()
  const [localSnap, setLocalSnap] = useState<PluginSnapshot>(externalSnapshot ?? defaultPluginSnapshot)
  const snapshot = externalSnapshot ?? localSnap
  const [localSkills, setLocalSkills] = useState<SkillsFullSnapshot>(externalSkills ?? emptySkillsSnapshot)
  const skillsSnap = externalSkills ?? localSkills
  const [sectionTab, setSectionTab] = useState<'plugins' | 'skills' | 'marketplace'>('plugins')
  const [pluginFilter, setPluginFilter] = useState<'all' | 'enabled'>('all')
  const [query, setQuery] = useState('')
  const [activeTool, setActiveTool] = useState<{ id: string; custom?: CustomPlugin } | null>(null)
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')

  // Create custom plugin modal
  const [creatingPlugin, setCreatingPlugin] = useState(false)
  const [pName, setPName] = useState('')
  const [pAlias, setPAlias] = useState('')
  const [pCategory, setPCategory] = useState('')
  const [pDesc, setPDesc] = useState('')
  const [pSysInstr, setPSysInstr] = useState('')
  const [pPromptTpl, setPPromptTpl] = useState('')

  // Create / edit skill modal
  const [skillModal, setSkillModal] = useState<'new' | SkillEntry | null>(null)
  const [skillInputMode, setSkillInputMode] = useState<'form' | 'paste'>('form')
  const [sName, setSName] = useState('')
  const [sSlug, setSSlug] = useState('')
  const [sDesc, setSDesc] = useState('')
  const [sBody, setSBody] = useState('')
  const [sRawMd, setSRawMd] = useState('')

  // Marketplace add & MCP import modals
  const [marketInput, setMarketInput] = useState('')
  const [addingMarket, setAddingMarket] = useState(false)
  const [importingMcp, setImportingMcp] = useState(false)
  const [importingJson, setImportingJson] = useState(false)
  const [importJsonText, setImportJsonText] = useState('')

  useEffect(() => {
    if (!externalSnapshot) {
      let live = true
      void managePlugins({ kind: 'read' }).then(reply => {
        if (live && reply.kind === 'snapshot') setLocalSnap(reply.snapshot)
      }).catch(() => undefined)
      return () => { live = false }
    }
  }, [externalSnapshot])

  useEffect(() => {
    if (!externalSkills) {
      let live = true
      void manageSkills({ kind: 'read' }).then(reply => {
        if (live && reply.kind === 'snapshot') setLocalSkills(reply.snapshot)
      }).catch(() => undefined)
      return () => { live = false }
    }
  }, [externalSkills])

  function applySnap(next: PluginSnapshot) {
    setLocalSnap(next)
    onSnapshot?.(next)
  }

  function applySkills(next: SkillsFullSnapshot) {
    setLocalSkills(next)
    onSkillsSnapshot?.(next)
  }

  async function refreshPluginsFromHost() {
    const reply = await managePlugins({ kind: 'read' })
    if (reply.kind === 'snapshot') applySnap(reply.snapshot)
  }

  function formatSummary(summary: ImportSummary) {
    const mcpPart = summary.mcp_pending > 0
      ? t('plugins.marketMcpPendingNote', { count: summary.mcp_pending })
      : ''
    return t('plugins.marketInstalled', {
      skills: summary.skills_added,
      plugins: summary.plugins_added,
      mcp: mcpPart,
    })
  }

  async function togglePlugin(id: string, enabled: boolean) {
    setWorking(true); setNotice('')
    try {
      const reply = await managePlugins({ kind: 'set_enabled', id, enabled })
      if (reply.kind === 'snapshot') applySnap(reply.snapshot)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function createCustomPlugin() {
    if (!pName.trim() || !pDesc.trim() || !pSysInstr.trim()) return
    setWorking(true); setNotice('')
    try {
      const reply = await managePlugins({
        kind: 'create_custom',
        name: pName.trim(),
        alias: pAlias.trim(),
        description: pDesc.trim(),
        category: pCategory.trim() || (isEn ? 'Custom' : '自定义插件'),
        system_instruction: pSysInstr.trim(),
        prompt_template: pPromptTpl.trim(),
      })
      if (reply.kind === 'snapshot') {
        applySnap(reply.snapshot)
        setCreatingPlugin(false)
        setPName(''); setPAlias(''); setPCategory(''); setPDesc(''); setPSysInstr(''); setPPromptTpl('')
        setSectionTab('plugins')
        setNotice(isEn ? 'Custom plugin created.' : '已创建自定义插件，可在聊天框通过 @ 唤起。')
      }
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function importFromText() {
    if (!importJsonText.trim()) return
    setWorking(true); setNotice('')
    try {
      const reply = await managePlugins({ kind: 'import_declarative', json_text: importJsonText })
      if (reply.kind === 'snapshot') {
        applySnap(reply.snapshot)
        setImportJsonText('')
        setImportingJson(false)
        setNotice(isEn ? 'Declarative plugin imported.' : '已导入声明式插件。')
      }
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function removeCustom(id: string) {
    setWorking(true); setNotice('')
    try {
      const reply = await managePlugins({ kind: 'remove_custom', id })
      if (reply.kind === 'snapshot') applySnap(reply.snapshot)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  function openNewSkill() {
    setSName(''); setSSlug(''); setSDesc(''); setSBody(''); setSRawMd('')
    setSkillInputMode('form')
    setSkillModal('new')
    setNotice('')
  }

  function openEditSkill(skill: SkillEntry) {
    setSName(skill.name); setSSlug(skill.slug); setSDesc(skill.description); setSBody(skill.body)
    setSkillInputMode('form')
    setSkillModal(skill)
    setNotice('')
  }

  async function saveSkill() {
    setWorking(true); setNotice('')
    try {
      if (skillModal === 'new' && skillInputMode === 'paste') {
        if (!sRawMd.trim()) return
        const reply = await manageSkills({ kind: 'import_skill_text', markdown: sRawMd })
        if (reply.kind === 'imported' || reply.kind === 'snapshot') {
          applySkills(reply.snapshot)
          setSkillModal(null)
          setSectionTab('skills')
          setNotice(isEn ? 'SKILL.md imported.' : '已解析并落盘标准 SKILL.md 技能。')
        }
      } else if (skillModal === 'new') {
        if (!sName.trim() || !sDesc.trim() || !sBody.trim()) return
        const reply = await manageSkills({
          kind: 'create_skill',
          name: sName.trim(),
          slug: sSlug.trim(),
          description: sDesc.trim(),
          body: sBody.trim(),
        })
        if (reply.kind === 'snapshot') {
          applySkills(reply.snapshot)
          setSkillModal(null)
          setSectionTab('skills')
          setNotice(isEn ? 'Skill saved to skills/<slug>/SKILL.md.' : '已创建技能并写入 skills/<slug>/SKILL.md。')
        }
      } else if (skillModal) {
        const reply = await manageSkills({
          kind: 'update_skill',
          id: skillModal.id,
          name: sName.trim(),
          description: sDesc.trim(),
          body: sBody.trim(),
        })
        if (reply.kind === 'snapshot') {
          applySkills(reply.snapshot)
          setSkillModal(null)
          setNotice(isEn ? 'Skill updated.' : '技能已更新。')
        }
      }
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function toggleSkill(id: string, enabled: boolean) {
    setWorking(true); setNotice('')
    try {
      const reply = await manageSkills({ kind: 'set_skill_enabled', id, enabled })
      if (reply.kind === 'snapshot') applySkills(reply.snapshot)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function deleteSkill(id: string) {
    setWorking(true); setNotice('')
    try {
      const reply = await manageSkills({ kind: 'delete_skill', id })
      if (reply.kind === 'snapshot') applySkills(reply.snapshot)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function importLocal(kind: 'import_local_file' | 'import_local_folder') {
    if (!native) {
      setImportingJson(true)
      return
    }
    setWorking(true); setNotice('')
    try {
      const reply = await manageSkills({ kind })
      if (reply.kind === 'imported') {
        applySkills(reply.snapshot)
        await refreshPluginsFromHost()
        if (reply.summary.mcp_pending > 0) onExtensionsRefresh?.()
        setNotice(formatSummary(reply.summary))
      } else if (reply.kind === 'snapshot') {
        applySkills(reply.snapshot)
      }
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function addMarketplace(repoRaw: string) {
    const repo = repoRaw.trim()
    if (!repo) return
    setWorking(true); setNotice('')
    try {
      const reply = await manageSkills({ kind: 'add_marketplace', repo })
      if (reply.kind === 'snapshot') {
        applySkills(reply.snapshot)
        setMarketInput('')
        setAddingMarket(false)
        setSectionTab('marketplace')
        setNotice(isEn ? `Marketplace ${repo} added.` : `已添加插件市场：${repo}`)
      }
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function refreshMarketplace(repo: string) {
    setWorking(true); setNotice('')
    try {
      const reply = await manageSkills({ kind: 'refresh_marketplace', repo })
      if (reply.kind === 'snapshot') {
        applySkills(reply.snapshot)
        setNotice(isEn ? `Refreshed ${repo}.` : `已刷新市场：${repo}`)
      }
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function removeMarketplace(repo: string) {
    setWorking(true); setNotice('')
    try {
      const reply = await manageSkills({ kind: 'remove_marketplace', repo })
      if (reply.kind === 'snapshot') applySkills(reply.snapshot)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function installMarketItem(repo: string, branch: string, itemKind: string, sourcePath: string) {
    setWorking(true); setNotice('')
    try {
      const reply = await manageSkills({
        kind: 'install_marketplace_item',
        repo,
        branch,
        item_kind: itemKind,
        source_path: sourcePath,
      })
      if (reply.kind === 'imported') {
        applySkills(reply.snapshot)
        await refreshPluginsFromHost()
        if (reply.summary.mcp_pending > 0) onExtensionsRefresh?.()
        setNotice(formatSummary(reply.summary))
      }
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function importMcpConfigText(configText: string) {
    setWorking(true); setNotice('')
    try {
      await manageExtensions({ kind: 'import_mcp_config', config_text: configText })
      onExtensionsRefresh?.()
      setNotice(isEn
        ? 'MCP servers imported as Pending Review. Open Extensions to verify command & args and click Approve & Enable.'
        : '已导入 MCP 配置至「扩展」页待审核列表，请前往扩展页核对命令与参数后点击「确认启用」。')
    } catch (error) {
      setNotice(safeMessage(error))
      throw error
    } finally {
      setWorking(false)
    }
  }

  function launchBuiltin(id: string) {
    if (id === BUILTIN_CODE_REVIEW) {
      onActivatePluginContext?.({
        id: BUILTIN_CODE_REVIEW,
        name: isEn ? 'Local Code Reviewer' : '本地代码审阅助手',
        context: CODE_REVIEW_CONTEXT,
        draftPrefix: isEn ? 'Review this code for correctness, edge cases, and security:\n' : '请按正确性、边界条件、安全性和可维护性审阅以下代码：\n',
      })
      return
    }
    setActiveTool({ id })
  }

  const q = query.trim().toLowerCase()
  const visibleBuiltins = builtinPluginSpecs.filter(item => {
    const enabled = Boolean(snapshot.builtin_enabled[item.id])
    if (pluginFilter === 'enabled' && !enabled) return false
    if (!q) return true
    return (isEn ? `${item.nameEn} ${item.descEn}` : `${item.nameZh} ${item.descZh}`).toLowerCase().includes(q)
  })
  const visibleCustom = snapshot.custom.filter(item => {
    if (pluginFilter === 'enabled' && !item.enabled) return false
    if (!q) return true
    return `${item.name} ${item.alias ?? ''} ${item.description} ${item.category}`.toLowerCase().includes(q)
  })
  const visibleSkills = skillsSnap.skills.filter(item => {
    if (!q) return true
    return `${item.name} ${item.slug} ${item.description} ${item.source}`.toLowerCase().includes(q)
  })
  const totalCount = sectionTab === 'plugins'
    ? visibleBuiltins.length + visibleCustom.length
    : sectionTab === 'skills'
      ? visibleSkills.length
      : skillsSnap.marketplaces.reduce((sum, m) => sum + m.items.length, 0)

  return <div className="module-page">
    <header className="module-header">
      <div>
        <div className="module-title-row"><h1>{t('plugins.title')}</h1><Badge>{`${totalCount}`}</Badge></div>
        <p className="muted">{t('plugins.subtitle')}</p>
      </div>
      <div className="module-card-actions">
        <RadixMenu.Root>
          <RadixMenu.Trigger asChild>
            <Button variant="primary" disabled={working}><Icon name="plus" />{t('plugins.addMenu')}<Icon name="down" /></Button>
          </RadixMenu.Trigger>
          <RadixMenu.Portal>
            <RadixMenu.Content className="ui-popover composer-menu" side="bottom" align="end" sideOffset={6}>
              <RadixMenu.Item className="ui-menu-item composer-menu-item" onSelect={() => setCreatingPlugin(true)}>
                <Icon name="plugins" /><span>{t('plugins.createPlugin')}</span>
              </RadixMenu.Item>
              <RadixMenu.Item className="ui-menu-item composer-menu-item" onSelect={openNewSkill}>
                <Icon name="memory" /><span>{t('plugins.createSkill')}</span>
              </RadixMenu.Item>
              <RadixMenu.Separator className="ui-menu-sep" />
              <RadixMenu.Item className="ui-menu-item composer-menu-item" onSelect={() => void importLocal('import_local_file')}>
                <Icon name="paperclip" /><span>{t('plugins.importLocalFile')}</span>
              </RadixMenu.Item>
              <RadixMenu.Item className="ui-menu-item composer-menu-item" onSelect={() => void importLocal('import_local_folder')}>
                <Icon name="folder" /><span>{t('plugins.importLocalFolder')}</span>
              </RadixMenu.Item>
              <RadixMenu.Item className="ui-menu-item composer-menu-item" onSelect={() => setImportingMcp(true)}>
                <Icon name="extensions" /><span>{t('plugins.importMcpConfig')}</span>
              </RadixMenu.Item>
              <RadixMenu.Separator className="ui-menu-sep" />
              <RadixMenu.Item className="ui-menu-item composer-menu-item" onSelect={() => setAddingMarket(true)}>
                <Icon name="globe" /><span>{t('plugins.marketAdd')}</span>
              </RadixMenu.Item>
            </RadixMenu.Content>
          </RadixMenu.Portal>
        </RadixMenu.Root>
      </div>
    </header>
    <div className="module-controls">
      <SegmentedControl label={t('plugins.title')} value={sectionTab}
        onValueChange={v => setSectionTab(v as 'plugins' | 'skills' | 'marketplace')}
        options={[
          { value: 'plugins', label: `${t('plugins.tabPlugins')} (${builtinPluginSpecs.length + snapshot.custom.length})` },
          { value: 'skills', label: `${t('plugins.tabSkills')} (${skillsSnap.skills.length})` },
          { value: 'marketplace', label: `${t('plugins.tabMarketplace')} (${skillsSnap.marketplaces.length})` },
        ]} />
      <SearchInput aria-label={t('plugins.search')} placeholder={t('plugins.search')} value={query} onChange={event => setQuery(event.target.value)} />
      {sectionTab === 'plugins' && <SegmentedControl label={t('plugins.tabEnabled')} value={pluginFilter}
        onValueChange={v => setPluginFilter(v as 'all' | 'enabled')}
        options={[{ value: 'all', label: t('plugins.tabExplore') }, { value: 'enabled', label: t('plugins.tabEnabled') }]} />}
    </div>
    {notice && <p className="setting-notice" role="status">{notice}</p>}

    {sectionTab === 'plugins' && <div className="module-grid">
      {visibleBuiltins.map(item => {
        const enabled = Boolean(snapshot.builtin_enabled[item.id])
        return <article key={item.id} className="module-card">
          <div className="module-card-head">
            <span className="module-card-icon"><Icon name={item.icon} /></span>
            <div className="module-card-titles">
              <strong>{isEn ? item.nameEn : item.nameZh}</strong>
              <small className="muted">{isEn ? item.tagEn : item.tagZh}</small>
            </div>
            <Switch aria-label={isEn ? item.nameEn : item.nameZh} checked={enabled} disabled={working}
              onCheckedChange={checked => void togglePlugin(item.id, checked)} />
          </div>
          <p className="module-card-desc">{isEn ? item.descEn : item.descZh}</p>
          <div className="module-card-foot">
            <Badge>{t('plugins.statusBuiltin')}</Badge>
            {enabled && <Button variant="soft" onClick={() => launchBuiltin(item.id)}>{t('plugins.openTool')}</Button>}
          </div>
        </article>
      })}
      {visibleCustom.map(item => <article key={item.id} className="module-card">
        <div className="module-card-head">
          <span className="module-card-icon"><Icon name="plugins" /></span>
          <div className="module-card-titles">
            <strong>{item.name}</strong>
            <small className="muted">{`${item.category}${item.alias ? ` · @${item.alias}` : ''}`}</small>
          </div>
          <Switch aria-label={item.name} checked={item.enabled} disabled={working}
            onCheckedChange={checked => void togglePlugin(item.id, checked)} />
        </div>
        <p className="module-card-desc">{item.description}</p>
        <div className="module-card-foot">
          <Badge>{item.source || t('plugins.statusCustom')}</Badge>
          <div className="module-card-actions">
            {item.enabled && <Button variant="soft" onClick={() => setActiveTool({ id: item.id, custom: item })}>{t('plugins.openTool')}</Button>}
            <Button variant="ghost" disabled={working} onClick={() => void removeCustom(item.id)}>{t('common.delete')}</Button>
          </div>
        </div>
      </article>)}
    </div>}

    {sectionTab === 'skills' && (visibleSkills.length === 0
      ? <div className="module-empty">{t('plugins.skillsEmpty')}</div>
      : <div className="module-grid">
        {visibleSkills.map(skill => <article key={skill.id} className="module-card">
          <div className="module-card-head">
            <span className="module-card-icon"><Icon name="memory" /></span>
            <div className="module-card-titles">
              <strong>{skill.name}</strong>
              <small className="muted">{`@${skill.slug} · ${skill.file_path}`}</small>
            </div>
            <Switch aria-label={skill.name} checked={skill.enabled} disabled={working}
              onCheckedChange={checked => void toggleSkill(skill.id, checked)} />
          </div>
          <p className="module-card-desc">{skill.description}</p>
          <div className="module-card-foot">
            <Badge>{skill.source}</Badge>
            <div className="module-card-actions">
              <Button variant="ghost" disabled={working} onClick={() => openEditSkill(skill)}>{t('common.edit')}</Button>
              <Button variant="ghost" disabled={working} onClick={() => void deleteSkill(skill.id)}>{t('common.delete')}</Button>
            </div>
          </div>
        </article>)}
      </div>)}

    {sectionTab === 'marketplace' && <div className="module-stack">
      <div className="market-add-bar">
        <Input aria-label={t('plugins.marketRepoPlaceholder')} placeholder={t('plugins.marketRepoPlaceholder')}
          value={marketInput} disabled={working} onChange={event => setMarketInput(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void addMarketplace(marketInput) } }} />
        <Button variant="primary" disabled={working || !marketInput.trim()} onClick={() => void addMarketplace(marketInput)}>
          <Icon name="plus" />{t('plugins.marketAdd')}
        </Button>
      </div>
      {skillsSnap.marketplaces.length === 0 ? <div className="module-empty">{t('plugins.marketEmpty')}</div>
        : skillsSnap.marketplaces.map(mkt => {
          const items = mkt.items.filter(it => !q || `${it.name} ${it.slug} ${it.description} ${it.category}`.toLowerCase().includes(q))
          return <section key={mkt.repo} className="module-group">
            <div className="market-card-head">
              <div>
                <strong>{mkt.title}</strong>{' '}
                <small className="muted">{`${mkt.repo} (${mkt.branch}) · ${mkt.items.length}`}</small>
                <p className="muted" style={{ margin: '2px 0 0', fontSize: 12 }}>{mkt.description}</p>
              </div>
              <div className="module-card-actions">
                <Button variant="soft" disabled={working} onClick={() => void refreshMarketplace(mkt.repo)}>{t('plugins.marketRefresh')}</Button>
                <Button variant="ghost" disabled={working} onClick={() => void removeMarketplace(mkt.repo)}>{t('common.delete')}</Button>
              </div>
            </div>
            {items.length === 0 ? <div className="module-empty">{isEn ? 'No matching items in this repository.' : '该仓库中未发现匹配项。'}</div>
              : <div className="module-grid">
                {items.map(it => <article key={it.id} className="module-card">
                  <div className="module-card-head">
                    <span className="module-card-icon"><Icon name={it.kind === 'skill' ? 'memory' : 'plugins'} /></span>
                    <div className="module-card-titles">
                      <strong>{it.name}</strong>
                      <small className="muted">{it.source_path}</small>
                    </div>
                    <Badge>{it.kind === 'skill' ? t('mention.typeSkill') : t('mention.typePlugin')}</Badge>
                  </div>
                  <p className="module-card-desc">{it.description}</p>
                  <div className="module-card-foot">
                    <Badge>{it.format || it.category}</Badge>
                    <Button variant="primary" disabled={working}
                      onClick={() => void installMarketItem(mkt.repo, mkt.branch, it.kind, it.source_path)}>
                      {t('plugins.marketInstall')}
                    </Button>
                  </div>
                </article>)}
              </div>}
          </section>
        })}
    </div>}

    {creatingPlugin && <Dialog open title={t('plugins.createPluginTitle')} description={t('plugins.createPluginDesc')}
      onOpenChange={open => { if (!open) setCreatingPlugin(false) }}
      actions={<><Button onClick={() => setCreatingPlugin(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={working || !pName.trim() || !pDesc.trim() || !pSysInstr.trim()} onClick={() => void createCustomPlugin()}>{t('common.save')}</Button></>}>
      <div className="memory-editor-form">
        <label className="memory-field"><span>{t('plugins.pluginName')}</span>
          <Input value={pName} maxLength={64} placeholder={isEn ? 'e.g. PR Security Checklist' : '例如：PR 安全审阅清单'} onChange={e => setPName(e.target.value)} />
        </label>
        <div className="module-row-inline">
          <label className="memory-field" style={{ flex: 1 }}><span>{t('plugins.pluginAlias')}</span>
            <Input value={pAlias} maxLength={32} placeholder="pr-sec" onChange={e => setPAlias(e.target.value)} />
          </label>
          <label className="memory-field" style={{ flex: 1 }}><span>{t('plugins.pluginCategory')}</span>
            <Input value={pCategory} maxLength={32} placeholder={isEn ? 'Developer' : '开发效率'} onChange={e => setPCategory(e.target.value)} />
          </label>
        </div>
        <label className="memory-field"><span>{t('plugins.pluginDesc')}</span>
          <Input value={pDesc} maxLength={200} placeholder={isEn ? 'Short description of what this plugin does' : '简短说明该插件的作用'} onChange={e => setPDesc(e.target.value)} />
        </label>
        <label className="memory-field"><span>{t('plugins.pluginSysInstr')}</span>
          <Textarea rows={4} maxLength={2000} placeholder={isEn ? 'System instructions injected when called via @' : '通过 @ 唤起时注入本轮的系统指令…'} value={pSysInstr} onChange={e => setPSysInstr(e.target.value)} />
        </label>
        <label className="memory-field"><span>{t('plugins.pluginPromptTpl')}</span>
          <Input value={pPromptTpl} maxLength={500} placeholder={isEn ? 'Optional draft prefix…' : '可选：唤起时附带的提问前缀…'} onChange={e => setPPromptTpl(e.target.value)} />
        </label>
      </div>
    </Dialog>}

    {skillModal && <Dialog open title={skillModal === 'new' ? t('plugins.createSkillTitle') : t('plugins.editSkillTitle')} description={t('plugins.createSkillDesc')}
      onOpenChange={open => { if (!open) setSkillModal(null) }}
      actions={<><Button onClick={() => setSkillModal(null)}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={working || (skillInputMode === 'paste' ? !sRawMd.trim() : (!sName.trim() || !sDesc.trim() || !sBody.trim()))}
          onClick={() => void saveSkill()}>{t('common.save')}</Button></>}>
      <div className="memory-editor-form">
        {skillModal === 'new' && <SegmentedControl label={t('plugins.createSkillTitle')} value={skillInputMode}
          onValueChange={v => setSkillInputMode(v as 'form' | 'paste')}
          options={[
            { value: 'form', label: isEn ? 'Structured Form' : '表单创建' },
            { value: 'paste', label: t('plugins.pasteSkillMd') },
          ]} />}
        {skillModal === 'new' && skillInputMode === 'paste' ? <Textarea rows={9}
          placeholder={'---\nname: rust-audit\ndescription: Audit Rust code for safety and error handling\n---\n\n# Checklist\n1. Avoid unwrap() in production paths.\n2. Check integer overflow and bounds.'}
          value={sRawMd} onChange={e => setSRawMd(e.target.value)} />
          : <>
            <div className="module-row-inline">
              <label className="memory-field" style={{ flex: 1 }}><span>{t('plugins.skillName')}</span>
                <Input value={sName} maxLength={80} placeholder="e.g. Rust Safety Audit" onChange={e => setSName(e.target.value)} />
              </label>
              {skillModal === 'new' && <label className="memory-field" style={{ flex: 1 }}><span>{t('plugins.skillSlug')}</span>
                <Input value={sSlug} maxLength={48} placeholder="rust-safety-audit" onChange={e => setSSlug(e.target.value)} />
              </label>}
            </div>
            <label className="memory-field"><span>{t('plugins.skillDesc')}</span>
              <Input value={sDesc} maxLength={280} placeholder={isEn ? 'When and how to use this skill' : '描述该技能的适用场景与效果'} onChange={e => setSDesc(e.target.value)} />
            </label>
            <label className="memory-field"><span>{t('plugins.skillBody')}</span>
              <Textarea rows={7} maxLength={16000} placeholder={isEn ? '# Steps\n1. Inspect...' : '# 执行步骤\n1. 检查边界条件与错误处理…'} value={sBody} onChange={e => setSBody(e.target.value)} />
            </label>
          </>}
      </div>
    </Dialog>}

    {addingMarket && <Dialog open title={t('plugins.marketAdd')} description={t('plugins.marketAddDesc')}
      onOpenChange={open => { if (!open) setAddingMarket(false) }}
      actions={<><Button onClick={() => setAddingMarket(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={working || !marketInput.trim()} onClick={() => void addMarketplace(marketInput)}>{t('common.add')}</Button></>}>
      <Input aria-label={t('plugins.marketRepoPlaceholder')} placeholder={t('plugins.marketRepoPlaceholder')}
        value={marketInput} onChange={e => setMarketInput(e.target.value)} />
    </Dialog>}

    {importingJson && <Dialog open title={t('plugins.importTitle')} description={t('plugins.importDesc')}
      onOpenChange={open => { if (!open) setImportingJson(false) }}
      actions={<><Button onClick={() => setImportingJson(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={working || !importJsonText.trim()} onClick={() => void importFromText()}>{t('common.confirm')}</Button></>}>
      <Textarea rows={7} placeholder={'{\n  "name": "PR 审阅模板",\n  "alias": "pr-check",\n  "description": "按安全与回归清单检查补丁",\n  "category": "开发",\n  "system_instruction": "按安全性、边界与测试覆盖三栏输出。",\n  "prompt_template": "请审阅以下改动："\n}'}
        value={importJsonText} onChange={event => setImportJsonText(event.target.value)} />
    </Dialog>}

    <McpImportDialog open={importingMcp} working={working} onClose={() => setImportingMcp(false)} onImport={importMcpConfigText} />

    <PluginToolDialog key={activeTool?.id ?? 'closed'} toolId={activeTool?.id ?? null} customPlugin={activeTool?.custom ?? null} activeProject={activeProject}
      onClose={() => setActiveTool(null)} onSendToChat={onActivatePluginContext} />
  </div>
}

function SchedulesView({
  externalSnapshot,
  onSnapshot,
  projects,
  onOpenSession,
}: {
  externalSnapshot?: ScheduleSnapshot
  onSnapshot?: (snap: ScheduleSnapshot) => void
  projects: Project[]
  onOpenSession?: (sessionId: number) => void
}) {
  const { t, isEn } = useI18n()
  const [localSnap, setLocalSnap] = useState<ScheduleSnapshot>(externalSnapshot ?? emptyScheduleSnapshot)
  const snapshot = externalSnapshot ?? localSnap
  const [editing, setEditing] = useState<ScheduleTask | 'new' | null>(null)
  const [name, setName] = useState('')
  const [cadenceKind, setCadenceKind] = useState<Cadence['kind']>('weekdays')
  const [hour, setHour] = useState('9')
  const [minute, setMinute] = useState('0')
  const [weekday, setWeekday] = useState('1')
  const [monthDay, setMonthDay] = useState('1')
  const [intervalMin, setIntervalMin] = useState('60')
  const [execType, setExecType] = useState<'local_reminder' | 'ai_run'>('local_reminder')
  const [allowPaid, setAllowPaid] = useState(false)
  const [projectId, setProjectId] = useState('')
  const [prompt, setPrompt] = useState('')
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (externalSnapshot) return
    let live = true
    void manageSchedules({ kind: 'read' }).then(reply => {
      if (live && reply.kind === 'snapshot') setLocalSnap(reply.snapshot)
    }).catch(() => undefined)
    return () => { live = false }
  }, [externalSnapshot])

  function applySnap(next: ScheduleSnapshot) {
    setLocalSnap(next)
    onSnapshot?.(next)
  }

  function openNew() {
    setName(''); setCadenceKind('weekdays'); setHour('9'); setMinute('0'); setWeekday('1'); setMonthDay('1'); setIntervalMin('60')
    setExecType('local_reminder'); setAllowPaid(false); setProjectId(''); setPrompt('')
    setEditing('new'); setNotice('')
  }

  function openEdit(task: ScheduleTask) {
    setName(task.name)
    setCadenceKind(task.cadence.kind)
    if (task.cadence.kind === 'interval') {
      setIntervalMin(String(task.cadence.minutes))
    } else {
      setHour(String(task.cadence.hour))
      setMinute(String(task.cadence.minute))
      if (task.cadence.kind === 'weekly') setWeekday(String(task.cadence.weekday))
      if (task.cadence.kind === 'monthly') setMonthDay(String(task.cadence.day))
    }
    if (task.execution.kind === 'ai_run') {
      setExecType('ai_run')
      setAllowPaid(task.execution.allow_paid_api)
      setProjectId(task.execution.project_id ?? '')
    } else {
      setExecType('local_reminder')
      setAllowPaid(false)
      setProjectId('')
    }
    setPrompt(task.prompt)
    setEditing(task)
    setNotice('')
  }

  function buildCadence(): Cadence {
    const h = Math.min(23, Math.max(0, Number(hour) || 0))
    const m = Math.min(59, Math.max(0, Number(minute) || 0))
    switch (cadenceKind) {
      case 'daily': return { kind: 'daily', hour: h, minute: m }
      case 'weekdays': return { kind: 'weekdays', hour: h, minute: m }
      case 'weekly': return { kind: 'weekly', weekday: Math.min(7, Math.max(1, Number(weekday) || 1)), hour: h, minute: m }
      case 'monthly': return { kind: 'monthly', day: Math.min(28, Math.max(1, Number(monthDay) || 1)), hour: h, minute: m }
      case 'interval': return { kind: 'interval', minutes: Math.min(1440, Math.max(5, Number(intervalMin) || 60)) }
    }
  }

  async function saveTask() {
    if (!name.trim() || !prompt.trim()) return
    if (execType === 'ai_run' && !allowPaid) {
      setNotice(isEn ? 'Please confirm the API cost consent checkbox to enable AI scheduled runs.' : '启用 AI 定时执行前，请先勾选允许按计划调用 AI 服务并可能产生费用。')
      return
    }
    const execution: ExecutionKind = execType === 'ai_run'
      ? { kind: 'ai_run', allow_paid_api: allowPaid, project_id: projectId || null }
      : { kind: 'local_reminder' }
    const input: ScheduleInput = {
      name: name.trim(),
      cadence: buildCadence(),
      execution,
      prompt: prompt.trim(),
      enabled: true,
    }
    setWorking(true); setNotice('')
    try {
      const reply = editing === 'new'
        ? await manageSchedules({ kind: 'create', input })
        : await manageSchedules({ kind: 'update', id: editing!.id, input })
      if (reply.kind === 'snapshot') {
        applySnap(reply.snapshot)
        setEditing(null)
        setNotice(t('schedules.createdNotice'))
      }
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function runNow(task: ScheduleTask) {
    setWorking(true); setNotice('')
    try {
      const reply = await manageSchedules({ kind: 'run_now', id: task.id })
      if (reply.kind === 'run_result') {
        applySnap(reply.snapshot)
        setNotice(isEn
          ? `Run finished (${reply.record.status}, ${reply.record.duration_ms}ms): ${reply.record.summary}`
          : `试运行完成（${reply.record.status === 'succeeded' ? '成功' : reply.record.status} · ${reply.record.duration_ms}ms）：${reply.record.summary}`)
      }
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function toggleTask(task: ScheduleTask, enabled: boolean) {
    setWorking(true); setNotice('')
    try {
      const reply = await manageSchedules({ kind: 'set_enabled', id: task.id, enabled })
      if (reply.kind === 'snapshot') applySnap(reply.snapshot)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function removeTask(id: string) {
    setWorking(true); setNotice('')
    try {
      const reply = await manageSchedules({ kind: 'delete', id })
      if (reply.kind === 'snapshot') applySnap(reply.snapshot)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function clearHistory() {
    setWorking(true); setNotice('')
    try {
      const reply = await manageSchedules({ kind: 'clear_history' })
      if (reply.kind === 'snapshot') applySnap(reply.snapshot)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  return <div className="module-page">
    <header className="module-header">
      <div>
        <div className="module-title-row"><h1>{t('schedules.title')}</h1><Badge>{`${snapshot.tasks.length}`}</Badge></div>
        <p className="muted">{t('schedules.subtitle')}</p>
      </div>
      <Button variant="primary" disabled={working} onClick={openNew}><Icon name="plus" />{t('schedules.new')}</Button>
    </header>
    {notice && <p className="setting-notice" role="status">{notice}</p>}
    {snapshot.tasks.length === 0 ? <div className="module-empty">{t('schedules.empty')}</div> : <div className="module-stack">
      {snapshot.tasks.map(task => <article key={task.id} className="module-card module-schedule-row">
        <div className="module-card-head">
          <span className="module-card-icon"><Icon name="schedules" /></span>
          <div className="module-card-titles">
            <strong>{task.name}</strong>
            <small className="muted">{formatCadence(task.cadence, isEn)}</small>
          </div>
          <Badge>{task.execution.kind === 'local_reminder' ? (isEn ? 'Local · Free' : '本地提醒 · 0费用') : (isEn ? 'AI Run' : 'AI 定时执行')}</Badge>
          <Switch aria-label={task.name} checked={task.enabled} disabled={working}
            onCheckedChange={enabled => void toggleTask(task, enabled)} />
        </div>
        <p className="module-card-desc">{task.prompt}</p>
        {task.paused_reason && <p className="setting-notice" role="status">{task.paused_reason}</p>}
        <div className="module-card-foot">
          <small className="muted">{task.last_status ? `${isEn ? 'Last' : '上次'}: ${task.last_status}` : (isEn ? 'Never run' : '尚未运行')}</small>
          <div className="module-card-actions">
            <Button variant="soft" disabled={working} onClick={() => void runNow(task)}>{t('schedules.runNow')}</Button>
            <Button variant="ghost" disabled={working} onClick={() => openEdit(task)}>{t('common.edit')}</Button>
            <Button variant="ghost" disabled={working} onClick={() => void removeTask(task.id)}>{t('common.delete')}</Button>
          </div>
        </div>
      </article>)}
    </div>}

    <section className="module-group">
      <div className="module-row-inline" style={{ justifyContent: 'space-between' }}>
        <h2>{t('schedules.historyTitle')}</h2>
        {snapshot.history.length > 0 && <Button variant="ghost" disabled={working} onClick={() => void clearHistory()}>{t('schedules.clearHistory')}</Button>}
      </div>
      {snapshot.history.length === 0 ? <div className="module-empty">{t('schedules.historyEmpty')}</div> : <div className="module-stack">
        {snapshot.history.map(item => <div key={item.id} className="module-history-row">
          <div>
            <strong>{item.task_name}</strong>{' '}
            <small className="muted">{new Date(item.started_at).toLocaleString()} · {item.duration_ms}ms</small>
          </div>
          <div className="module-card-actions">
            <Badge>{item.status}</Badge>
            {item.session_id !== null && onOpenSession && <Button variant="soft" onClick={() => onOpenSession(item.session_id!)}>{t('schedules.openSession')}</Button>}
          </div>
          <p className="module-history-summary">{item.summary}</p>
        </div>)}
      </div>}
    </section>

    {editing && <Dialog open title={editing === 'new' ? t('schedules.modalTitle') : t('schedules.editTitle')} description={t('schedules.modalDesc')}
      onOpenChange={open => { if (!open) setEditing(null) }}
      actions={<><Button onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={working || !name.trim() || !prompt.trim() || (execType === 'ai_run' && !allowPaid)} onClick={() => void saveTask()}>{t('common.save')}</Button></>}>
      <div className="memory-editor-form">
        <label className="memory-field"><span>{t('schedules.taskName')}</span>
          <Input value={name} maxLength={80} placeholder={t('schedules.taskNamePlaceholder')} onChange={event => setName(event.target.value)} />
        </label>
        <label className="memory-field"><span>{t('schedules.cadence')}</span>
          <select className="ui-field" aria-label={t('schedules.cadence')} value={cadenceKind} onChange={event => setCadenceKind(event.target.value as Cadence['kind'])}>
            <option value="daily">{isEn ? 'Daily' : '每日指定时间'}</option>
            <option value="weekdays">{isEn ? 'Weekdays (Mon–Fri)' : '工作日（周一至周五）'}</option>
            <option value="weekly">{isEn ? 'Weekly' : '每周指定星期'}</option>
            <option value="monthly">{isEn ? 'Monthly' : '每月指定日期'}</option>
            <option value="interval">{isEn ? 'Fixed interval (minutes)' : '固定分钟间隔'}</option>
          </select>
        </label>
        {cadenceKind === 'interval' ? <label className="memory-field">
          <span>{isEn ? 'Interval minutes (5–1440)' : '间隔分钟数（5 至 1440）'}</span>
          <Input type="number" min={5} max={1440} value={intervalMin} onChange={event => setIntervalMin(event.target.value)} />
        </label> : <div className="module-row-inline">
          {cadenceKind === 'weekly' && <select className="ui-field" aria-label="weekday" value={weekday} onChange={event => setWeekday(event.target.value)}>
            <option value="1">{isEn ? 'Mon' : '周一'}</option><option value="2">{isEn ? 'Tue' : '周二'}</option>
            <option value="3">{isEn ? 'Wed' : '周三'}</option><option value="4">{isEn ? 'Thu' : '周四'}</option>
            <option value="5">{isEn ? 'Fri' : '周五'}</option><option value="6">{isEn ? 'Sat' : '周六'}</option>
            <option value="7">{isEn ? 'Sun' : '周日'}</option>
          </select>}
          {cadenceKind === 'monthly' && <Input aria-label="day" type="number" min={1} max={28} style={{ width: 84 }} value={monthDay} onChange={event => setMonthDay(event.target.value)} />}
          <Input aria-label="hour" type="number" min={0} max={23} style={{ width: 76 }} value={hour} onChange={event => setHour(event.target.value)} />
          <span>:</span>
          <Input aria-label="minute" type="number" min={0} max={59} style={{ width: 76 }} value={minute} onChange={event => setMinute(event.target.value)} />
        </div>}
        <label className="memory-field"><span>{t('schedules.execType')}</span>
          <select className="ui-field" aria-label={t('schedules.execType')} value={execType} onChange={event => setExecType(event.target.value as 'local_reminder' | 'ai_run')}>
            <option value="local_reminder">{t('schedules.typeReminder')}</option>
            <option value="ai_run">{t('schedules.typeAi')}</option>
          </select>
        </label>
        {execType === 'ai_run' && <>
          <label className="module-checkbox">
            <input type="checkbox" checked={allowPaid} onChange={event => setAllowPaid(event.target.checked)} />
            <span>{t('schedules.paidConsent')}</span>
          </label>
          {projects.length > 0 && <label className="memory-field"><span>{t('schedules.bindProject')}</span>
            <select className="ui-field" value={projectId} onChange={event => setProjectId(event.target.value)}>
              <option value="">{t('schedules.noProject')}</option>
              {projects.filter(p => p.status === 'active').map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>}
        </>}
        <label className="memory-field"><span>{t('schedules.prompt')}</span>
          <Textarea rows={3} maxLength={1500} placeholder={t('schedules.promptPlaceholder')} value={prompt} onChange={event => setPrompt(event.target.value)} />
        </label>
      </div>
    </Dialog>}
  </div>
}

function ExtensionsView({
  onOpenOcr,
  onOpenVoiceSettings,
  onOpenPetSettings,
  onPetToggle,
}: {
  onOpenOcr?: () => void
  onOpenVoiceSettings?: () => void
  onOpenPetSettings?: () => void
  onPetToggle?: (start: boolean) => Promise<void>
}) {
  const { t, isEn } = useI18n()
  const [snap, setSnap] = useState<ExtensionsSnapshot>(defaultExtensionsSnapshot)
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')
  const [addingMcp, setAddingMcp] = useState(false)
  const [importingMcp, setImportingMcp] = useState(false)
  const [mcpName, setMcpName] = useState('')
  const [mcpExe, setMcpExe] = useState('')
  const [mcpArgs, setMcpArgs] = useState('')
  const [mcpDir, setMcpDir] = useState<string | null>(null)
  const [mcpAllowWrite, setMcpAllowWrite] = useState(false)

  async function reload() {
    setWorking(true); setNotice('')
    try {
      const reply = await manageExtensions({ kind: 'read' })
      if (reply.kind === 'snapshot') setSnap(reply.snapshot)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  useEffect(() => {
    let live = true
    void manageExtensions({ kind: 'read' }).then(reply => {
      if (live && reply.kind === 'snapshot') setSnap(reply.snapshot)
    }).catch(() => undefined)
    return () => { live = false }
  }, [])

  async function applyAction(action: Parameters<typeof manageExtensions>[0], successMsg?: string) {
    setWorking(true); setNotice('')
    try {
      const reply = await manageExtensions(action)
      if (reply.kind === 'snapshot') setSnap(reply.snapshot)
      if (successMsg) setNotice(successMsg)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function pickMcpExe() {
    setWorking(true); setNotice('')
    try {
      const reply = await manageExtensions({ kind: 'pick_mcp_executable' })
      if (reply.kind === 'picked' && reply.path) setMcpExe(reply.path)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function pickMcpDir() {
    setWorking(true); setNotice('')
    try {
      const reply = await manageExtensions({ kind: 'pick_mcp_working_dir' })
      if (reply.kind === 'picked' && reply.path) setMcpDir(reply.path)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function saveMcpServer() {
    if (!mcpName.trim() || !mcpExe.trim()) return
    const args = mcpArgs.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    await applyAction(
      { kind: 'add_mcp_server', name: mcpName.trim(), executable: mcpExe.trim(), args, working_dir: mcpDir, allow_write_tools: mcpAllowWrite },
      isEn ? 'MCP server saved.' : '已添加外部 stdio MCP 服务。'
    )
    setMcpName(''); setMcpExe(''); setMcpArgs(''); setMcpDir(null); setMcpAllowWrite(false); setAddingMcp(false)
  }

  return <div className="module-page">
    <header className="module-header">
      <div>
        <div className="module-title-row"><h1>{t('extensions.title')}</h1><Badge>{`${snap.mcp.servers.length + 5}`}</Badge></div>
        <p className="muted">{t('extensions.subtitle')}</p>
      </div>
      <div className="module-card-actions">
        <Button variant="ghost" disabled={working} onClick={() => void reload()}>{t('extensions.refresh')}</Button>
        <Button variant="soft" disabled={working} onClick={() => setImportingMcp(true)}>{t('plugins.importMcpConfig')}</Button>
        <Button variant="primary" disabled={working} onClick={() => setAddingMcp(true)}><Icon name="plus" />{t('extensions.addMcp')}</Button>
      </div>
    </header>
    {notice && <p className="setting-notice" role="status">{notice}</p>}

    <section className="module-group">
      <h2>{t('extensions.catLocal')}</h2>
      <div className="module-grid">
        <article className="module-card">
          <div className="module-card-head">
            <span className="module-card-icon"><Icon name="folder" /></span>
            <div className="module-card-titles">
              <strong>{isEn ? 'Scoped Filesystem Tool' : '受控文件系统工具'}</strong>
              <small className="muted">list_dir · search_text · read_file_snippet · propose_file_edit</small>
            </div>
            <Switch aria-label={isEn ? 'Scoped Filesystem Tool' : '受控文件系统工具'} checked={snap.config.fs_enabled} disabled={working}
              onCheckedChange={v => void applyAction({ kind: 'set_builtins', fs_enabled: v })} />
          </div>
          <p className="module-card-desc">{isEn ? 'Strictly restricted to authorized folders; canonicalized, blocks symlinks and .env/key files. All edits require Diff approval.' : '严格限定在白名单目录或项目绑定目录内，拒绝符号链接与 .env/密钥文件；所有写入必须先经 Diff 审批。'}</p>
          <div className="module-card-foot">
            <Badge>{snap.config.fs_enabled ? t('extensions.statusConnected') : t('extensions.statusStopped')}</Badge>
            <Button variant="soft" disabled={working || !native} onClick={() => void applyAction({ kind: 'pick_allowed_root' })}>{t('extensions.addRoot')}</Button>
          </div>
        </article>
        <article className="module-card">
          <div className="module-card-head">
            <span className="module-card-icon"><Icon name="extensions" /></span>
            <div className="module-card-titles">
              <strong>{isEn ? 'Git Repository Context (Read-Only)' : 'Git 仓库上下文工具（只读）'}</strong>
              <small className="muted">status · diff · log · branch</small>
            </div>
            <Switch aria-label={isEn ? 'Git Repository Context' : 'Git 仓库上下文工具'} checked={snap.config.git_enabled} disabled={working}
              onCheckedChange={v => void applyAction({ kind: 'set_builtins', git_enabled: v })} />
          </div>
          <p className="module-card-desc">{isEn ? 'Direct argv git execution inside authorized folders; blocks all write/push/reset/clean commands.' : '仅在授权 Git 目录内执行只读白名单子命令（直接 argv 调用、无 Shell 拼接），严禁 push/reset/clean。'}</p>
          <div className="module-card-foot">
            <Badge>{snap.config.git_enabled ? t('extensions.statusConnected') : t('extensions.statusStopped')}</Badge>
          </div>
        </article>
      </div>
      <div className="module-card" style={{ marginTop: 10 }}>
        <div className="module-row-inline" style={{ justifyContent: 'space-between' }}>
          <strong>{isEn ? 'Authorized Workspace Folders' : '受控工具白名单目录'}</strong>
          <Button variant="soft" disabled={working || !native} onClick={() => void applyAction({ kind: 'pick_allowed_root' })}><Icon name="folder" />{t('extensions.addRoot')}</Button>
        </div>
        {snap.config.allowed_roots.length === 0 ? <small className="muted">{t('extensions.rootsEmpty')}</small>
          : <div className="module-stack">
            {snap.config.allowed_roots.map(root => <div key={root} className="module-row-inline" style={{ justifyContent: 'space-between' }}>
              <small>{root}</small>
              <Button variant="ghost" disabled={working} onClick={() => void applyAction({ kind: 'remove_allowed_root', root })}>{t('common.delete')}</Button>
            </div>)}
          </div>}
      </div>
    </section>

    <section className="module-group">
      <h2>{t('extensions.catMcp')}</h2>
      {snap.mcp.servers.length === 0 ? <div className="module-empty">{t('extensions.mcpEmpty')}</div> : <div className="module-grid">
        {snap.mcp.servers.map(srv => <article key={srv.id} className="module-card">
          <div className="module-card-head">
            <span className="module-card-icon"><Icon name="extensions" /></span>
            <div className="module-card-titles">
              <strong>{srv.name}</strong>
              <small className="muted" title={srv.executable}>{`${srv.executable}${srv.args.length ? ` ${srv.args.join(' ')}` : ''}`}</small>
            </div>
            {srv.pending_review
              ? <Badge>{t('plugins.mcpPendingBadge')}</Badge>
              : <Switch aria-label={srv.name} checked={srv.enabled} disabled={working}
                onCheckedChange={enabled => void applyAction({ kind: 'set_mcp_enabled', id: srv.id, enabled })} />}
          </div>
          <p className="module-card-desc">
            {srv.pending_review
              ? (isEn
                ? `Imported (${srv.source ?? 'config'}): review command & arguments carefully before enabling.`
                : `导入自 ${srv.source ?? '配置文件'}：请核对上方命令与参数确认安全后，再点击「确认启用」。`)
              : srv.tools.length > 0
                ? `${isEn ? 'Discovered tools' : '已发现工具'} (${srv.tools.length}): ${srv.tools.map(tl => tl.name).join(', ')}`
                : (isEn ? 'Click Test & Discover Tools to inspect capabilities via JSON-RPC 2.0 stdio.' : '点击「测试并发现工具」通过 JSON-RPC 2.0 stdio 读取工具清单。')}
          </p>
          <div className="module-card-foot">
            <Badge>{srv.pending_review ? t('plugins.mcpPendingBadge') : (srv.last_status === 'connected' ? t('extensions.statusRunning') : (srv.last_status ?? (isEn ? 'Not tested' : '未测试')))}</Badge>
            <div className="module-card-actions">
              {srv.pending_review
                ? <Button variant="primary" disabled={working} onClick={() => void applyAction({ kind: 'approve_pending_mcp', id: srv.id }, isEn ? 'MCP server approved and enabled.' : '已核验并启用 MCP 服务。')}>{t('plugins.mcpApproveEnable')}</Button>
                : <Button variant="soft" disabled={working || !native} onClick={() => void applyAction({ kind: 'test_mcp_server', id: srv.id })}>{t('extensions.mcpTest')}</Button>}
              <Button variant="ghost" disabled={working} onClick={() => void applyAction({ kind: 'remove_mcp_server', id: srv.id })}>{t('common.delete')}</Button>
            </div>
          </div>
        </article>)}
      </div>}
    </section>

    <section className="module-group">
      <h2>{t('extensions.catSystem')}</h2>
      <div className="module-grid">
        <article className="module-card">
          <div className="module-card-head">
            <span className="module-card-icon"><Icon name="capture" /></span>
            <div className="module-card-titles"><strong>{isEn ? 'Windows Local OCR' : 'Windows 本机 OCR'}</strong></div>
            <Badge>{snap.native.ocr_ready ? t('extensions.statusConnected') : t('extensions.statusMissing')}</Badge>
          </div>
          <p className="module-card-desc">{isEn ? 'Live status from Windows.Media.Ocr user profile language engine.' : '实时读取 Windows.Media.Ocr 本机语言包就绪状态，离线截图提字无需 API Key。'}</p>
          {onOpenOcr && <div className="module-card-foot"><Button variant="soft" disabled={!native} onClick={onOpenOcr}>{t('welcome.ocrAction')}</Button></div>}
        </article>
        <article className="module-card">
          <div className="module-card-head">
            <span className="module-card-icon"><Icon name="mic" /></span>
            <div className="module-card-titles"><strong>{isEn ? 'Offline Speech Engine' : '离线语音转写引擎'}</strong></div>
            <Badge>{snap.native.voice_ready ? t('extensions.statusConnected') : t('extensions.statusMissing')}</Badge>
          </div>
          <p className="module-card-desc">{isEn ? 'Checks whether local SenseVoice INT8 ONNX model and tokens.txt are installed.' : '实时检查本机 SenseVoice 离线转写模型安装状态，不上传原始音频。'}</p>
          {onOpenVoiceSettings && <div className="module-card-foot"><Button variant="soft" onClick={onOpenVoiceSettings}>{t('welcome.voiceAction')}</Button></div>}
        </article>
        <article className="module-card">
          <div className="module-card-head">
            <span className="module-card-icon"><Icon name="user" /></span>
            <div className="module-card-titles"><strong>{isEn ? 'Silent Desktop Pet Bridge' : '静音桌面桌宠联动'}</strong></div>
            <Badge>{snap.native.pet_connected ? `${t('extensions.statusRunning')}${snap.native.pet_visible === false ? (isEn ? ' · Hidden' : ' · 已隐藏') : ''}` : t('extensions.statusStopped')}</Badge>
          </div>
          <p className="module-card-desc">{isEn ? 'Verified named-pipe .NET 10 silent companion (15 .nwp animations, 0 audio).' : '实时检测经 PID/SID/Token 核验的 .NET 10 静音桌宠命名管道连接状态。'}</p>
          <div className="module-card-foot">
            {onPetToggle && native && <Button variant="soft" disabled={working} onClick={() => {
              setWorking(true)
              void onPetToggle(!snap.native.pet_connected).finally(() => void reload())
            }}>{snap.native.pet_connected ? (isEn ? 'Stop Pet' : '停止桌宠') : (isEn ? 'Start Pet' : '启动桌宠')}</Button>}
            {onOpenPetSettings && <Button variant="ghost" onClick={onOpenPetSettings}>{isEn ? 'Pet Settings' : '桌宠设置'}</Button>}
          </div>
        </article>
      </div>
    </section>

    <section className="module-group">
      <div className="module-row-inline" style={{ justifyContent: 'space-between' }}>
        <h2>{t('extensions.auditTitle')}</h2>
        {snap.audit.length > 0 && <Button variant="ghost" disabled={working} onClick={() => void applyAction({ kind: 'clear_audit' })}>{t('extensions.auditClear')}</Button>}
      </div>
      {snap.audit.length === 0 ? <div className="module-empty">{t('extensions.auditEmpty')}</div> : <div className="module-stack">
        {snap.audit.slice(0, 30).map(entry => <div key={entry.id} className="module-history-row">
          <div>
            <strong>{`${entry.source} · ${entry.tool}`}</strong>{' '}
            <small className="muted">{new Date(entry.timestamp).toLocaleString()} · {entry.duration_ms}ms · {entry.target}</small>
          </div>
          <Badge>{entry.status}</Badge>
          <p className="module-history-summary">{entry.summary}</p>
        </div>)}
      </div>}
    </section>

    {addingMcp && <Dialog open title={t('extensions.addMcp')} description={isEn ? 'Configure a local JSON-RPC 2.0 stdio MCP server. Direct executable argv only, no shell interpolation.' : '配置本机 JSON-RPC 2.0 over stdio MCP 服务（直接可执行程序 + 参数列表，禁止 Shell 拼接）。'}
      onOpenChange={open => { if (!open) setAddingMcp(false) }}
      actions={<><Button onClick={() => setAddingMcp(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={working || !mcpName.trim() || !mcpExe.trim()} onClick={() => void saveMcpServer()}>{t('common.save')}</Button></>}>
      <div className="memory-editor-form">
        <label className="memory-field"><span>{isEn ? 'Server name' : '服务名称'}</span>
          <Input value={mcpName} maxLength={64} placeholder="e.g. Local Notes MCP" onChange={event => setMcpName(event.target.value)} />
        </label>
        <div className="memory-field">
          <span>{isEn ? 'Executable (.exe)' : '可执行程序（经原生对话框选取）'}</span>
          <div className="module-row-inline">
            <Button type="button" disabled={working || !native} onClick={() => void pickMcpExe()}>{isEn ? 'Choose .exe' : '选择程序'}</Button>
            {!native && <Input value={mcpExe} placeholder="/path/to/mcp-server" onChange={event => setMcpExe(event.target.value)} />}
          </div>
          {mcpExe && <small className="muted">{mcpExe}</small>}
        </div>
        <label className="memory-field"><span>{isEn ? 'Arguments (one per line)' : '启动参数（每行一个，无 Shell 拼接）'}</span>
          <Textarea rows={3} value={mcpArgs} placeholder={'--stdio\n--readonly'} onChange={event => setMcpArgs(event.target.value)} />
        </label>
        <div className="memory-field">
          <span>{isEn ? 'Working directory (optional)' : '工作目录（可选）'}</span>
          <div className="module-row-inline">
            <Button type="button" disabled={working || !native} onClick={() => void pickMcpDir()}>{t('projects.dirPick')}</Button>
            {mcpDir && <Button type="button" variant="ghost" onClick={() => setMcpDir(null)}>{t('projects.dirClear')}</Button>}
          </div>
          {mcpDir && <small className="muted">{mcpDir}</small>}
        </div>
        <label className="module-checkbox">
          <input type="checkbox" checked={mcpAllowWrite} onChange={event => setMcpAllowWrite(event.target.checked)} />
          <span>{isEn ? 'Allow invoking write tools from this MCP server (still requires per-call approval)' : '允许调用此 MCP 的写工具（每次调用仍强制弹出人工审批卡片）'}</span>
        </label>
      </div>
    </Dialog>}
    <McpImportDialog open={importingMcp} working={working} onClose={() => setImportingMcp(false)}
      onImport={async text => {
        await applyAction({ kind: 'import_mcp_config', config_text: text }, isEn ? 'MCP config imported (pending review).' : '已导入 MCP 配置（待审核，核对后点击「确认启用」）。')
      }} />
  </div>
}

export function WorkspaceModule({
  page,
  projectSnapshot,
  onProjectSnapshot,
  onEnterProject,
  pluginSnapshot,
  onPluginSnapshot,
  skillsSnapshot,
  onSkillsSnapshot,
  onExtensionsRefresh,
  onActivatePluginContext,
  activeProject,
  scheduleSnapshot,
  onScheduleSnapshot,
  onOpenSession,
  onOpenOcr,
  onOpenVoiceSettings,
  onOpenPetSettings,
  onPetToggle,
}: WorkspaceModuleProps) {
  switch (page) {
    case 'projects':
      return <ProjectsView externalSnapshot={projectSnapshot} onSnapshot={onProjectSnapshot} onEnterProject={onEnterProject} />
    case 'plugins':
      return <PluginsView externalSnapshot={pluginSnapshot} onSnapshot={onPluginSnapshot}
        externalSkills={skillsSnapshot} onSkillsSnapshot={onSkillsSnapshot} onExtensionsRefresh={onExtensionsRefresh}
        onActivatePluginContext={onActivatePluginContext} activeProject={activeProject} />
    case 'schedules':
      return <SchedulesView externalSnapshot={scheduleSnapshot} onSnapshot={onScheduleSnapshot}
        projects={projectSnapshot?.projects ?? []} onOpenSession={onOpenSession} />
    case 'extensions':
      return <ExtensionsView onOpenOcr={onOpenOcr} onOpenVoiceSettings={onOpenVoiceSettings}
        onOpenPetSettings={onOpenPetSettings} onPetToggle={onPetToggle} />
  }
}

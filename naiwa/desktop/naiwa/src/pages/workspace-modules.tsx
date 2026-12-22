import { useMemo, useState } from 'react'
import { Icon, type IconName } from '../components/icons'
import { Badge, Button, Input, SearchInput, Switch, Textarea } from '../components/ui/controls'
import { Dialog, SegmentedControl } from '../components/ui/surfaces'
import { useI18n } from '../design/i18n'

export type WorkspaceModulePage = 'projects' | 'plugins' | 'schedules' | 'extensions'

type ProjectItem = {
  id: string
  nameZh: string
  nameEn: string
  summaryZh: string
  summaryEn: string
  folder: string
  status: 'active' | 'archived'
  instructionZh: string
  instructionEn: string
  chats: number
}

const seedProjects: ProjectItem[] = [
  {
    id: 'proj-askpane',
    nameZh: 'AskPane 桌面体验精修',
    nameEn: 'AskPane Desktop Polish',
    summaryZh: '统一暖极简设计令牌、DPI 排版与多模型交互方案。',
    summaryEn: 'Warm minimalist tokens, high-DPI spacing, and multi-model UX specs.',
    folder: '~/workspace/askpane',
    status: 'active',
    instructionZh: '优先给出可落地的 CSS/TSX 方案，保持零多余横线与 200% DPI 清晰度。',
    instructionEn: 'Prioritize actionable CSS/TSX changes with crisp 200% DPI layout.',
    chats: 6,
  },
  {
    id: 'proj-notes',
    nameZh: '技术文档与架构笔记',
    nameEn: 'Architecture & Technical Notes',
    summaryZh: '沉淀 Rust IPC 契约、隐私边界与版本发布说明。',
    summaryEn: 'Rust IPC contracts, local privacy boundaries, and release checklists.',
    folder: '~/docs/architecture',
    status: 'active',
    instructionZh: '回答采用结论先行与结构化要点，引用具体模块路径。',
    instructionEn: 'Lead with conclusions and bulleted facts referencing module paths.',
    chats: 4,
  },
  {
    id: 'proj-archive',
    nameZh: '季度产品复盘归档',
    nameEn: 'Quarterly Product Retrospective',
    summaryZh: '历史版本里程碑对比与用户反馈整理。',
    summaryEn: 'Milestone comparisons and user feedback archive.',
    folder: '~/archive/q4-review',
    status: 'archived',
    instructionZh: '汇总关键指标与后续行动项，避免冗余铺垫。',
    instructionEn: 'Summarize key outcomes and next actions concisely.',
    chats: 9,
  },
]

const seedPlugins = [
  {
    id: 'plug-web-reader',
    icon: 'globe' as IconName,
    enabled: true,
    builtin: true,
    nameZh: '网页摘要阅读器',
    nameEn: 'Web Page Reader',
    descZh: '按明确授权抓取公开文档并提取结构化要点，不自动访问私有内网。',
    descEn: 'Fetch explicitly approved public docs and extract structured takeaways.',
    tagZh: '文档工具',
    tagEn: 'Docs',
  },
  {
    id: 'plug-code-review',
    icon: 'edit' as IconName,
    enabled: true,
    builtin: true,
    nameZh: '本地代码审阅助手',
    nameEn: 'Local Code Reviewer',
    descZh: '结合选定文件片段检查边界条件、类型安全与可维护性建议。',
    descEn: 'Inspect selected snippets for edge cases, type safety, and clarity.',
    tagZh: '开发效率',
    tagEn: 'Developer',
  },
  {
    id: 'plug-table-clean',
    icon: 'folder' as IconName,
    enabled: false,
    builtin: false,
    nameZh: '表格清洗与公式生成',
    nameEn: 'Spreadsheet & Formula Helper',
    descZh: '辅助生成 Excel / CSV 清洗脚本与常用统计公式说明。',
    descEn: 'Draft Excel/CSV cleanup scripts and clear formula breakdowns.',
    tagZh: '数据分析',
    tagEn: 'Data',
  },
  {
    id: 'plug-bib',
    icon: 'memory' as IconName,
    enabled: false,
    builtin: false,
    nameZh: '学术引用格式化',
    nameEn: 'Citation Formatter',
    descZh: '一键整理 BibTeX、APA 与 GB/T 7714 参考文献条目。',
    descEn: 'Format BibTeX, APA, and IEEE references consistently.',
    tagZh: '写作辅助',
    tagEn: 'Writing',
  },
]

type ScheduleItem = {
  id: string
  nameZh: string
  nameEn: string
  cadenceZh: string
  cadenceEn: string
  promptZh: string
  promptEn: string
  enabled: boolean
}

const seedSchedules: ScheduleItem[] = [
  {
    id: 'sched-morning',
    nameZh: '工作日晨间聚焦清单',
    nameEn: 'Weekday Morning Focus Brief',
    cadenceZh: '每周一至周五 · 09:00',
    cadenceEn: 'Mon–Fri · 09:00',
    promptZh: '基于当前待办提醒我今天最重要的三项工作并给出时间块建议。',
    promptEn: 'Highlight top 3 priorities for today with a crisp time-block outline.',
    enabled: true,
  },
  {
    id: 'sched-weekly',
    nameZh: '周五进度周报草稿',
    nameEn: 'Friday Progress Summary',
    cadenceZh: '每周五 · 17:30',
    cadenceEn: 'Every Friday · 17:30',
    promptZh: '整理本周完成项、遗留风险与下周计划模板。',
    promptEn: 'Draft completed items, open risks, and next week milestones.',
    enabled: false,
  },
  {
    id: 'sched-review',
    nameZh: '本机记忆定期巡检提醒',
    nameEn: 'Monthly Memory Hygiene Check',
    cadenceZh: '每月 1 日 · 10:00',
    cadenceEn: '1st of Month · 10:00',
    promptZh: '提醒检查已存本机记忆条目，清理过期项目背景以保持低 Token 开销。',
    promptEn: 'Remind to prune stale local memories to keep prompt overhead minimal.',
    enabled: true,
  },
]

const extensionGroups = [
  {
    key: 'mcp' as const,
    items: [
      { id: 'ext-mcp-fs', icon: 'folder' as IconName, ready: false, nameZh: '受控文件系统 MCP', nameEn: 'Scoped Filesystem MCP', descZh: '仅在明确授权的白名单目录内只读检索或生成变更补丁。', descEn: 'Read-only search or patch generation strictly inside approved folders.' },
      { id: 'ext-mcp-git', icon: 'extensions' as IconName, ready: false, nameZh: 'Git 仓库上下文 MCP', nameEn: 'Git Repository MCP', descZh: '读取当前分支 diff 与提交摘要，禁止自动强推或改写历史。', descEn: 'Inspect branch diffs and logs without mutating Git history.' },
    ],
  },
  {
    key: 'local' as const,
    items: [
      { id: 'ext-ocr', icon: 'capture' as IconName, ready: true, nameZh: 'Windows 本机 OCR', nameEn: 'Windows Local OCR', descZh: '基于 Windows.Media.Ocr 的离线截图提字，无需 API Key。', descEn: 'Offline screenshot text extraction powered by Windows.Media.Ocr.' },
      { id: 'ext-voice', icon: 'mic' as IconName, ready: true, nameZh: '离线语音转写引擎', nameEn: 'Offline Speech Engine', descZh: '使用本机 sherpa-onnx 模型完成语音输入，不上传原始音频。', descEn: 'Local sherpa-onnx speech-to-text without uploading raw audio.' },
    ],
  },
  {
    key: 'system' as const,
    items: [
      { id: 'ext-pet', icon: 'user' as IconName, ready: true, nameZh: '静音桌面桌宠联动', nameEn: 'Silent Desktop Pet Bridge', descZh: '经 PID/SID/Token 核验的命名管道联动与右键快捷提问气泡。', descEn: 'Verified named-pipe desktop companion with quick-ask bubble.' },
      { id: 'ext-clipboard', icon: 'laptop' as IconName, ready: false, nameZh: '受控桌面自动化桥', nameEn: 'Controlled Desktop Automation', descZh: '面向“本地电脑”模式的可审计桌面操作扩展接口。', descEn: 'Auditable local automation bridge for upcoming Local Computer mode.' },
    ],
  },
]

function ProjectsView() {
  const { t, isEn } = useI18n()
  const [projects, setProjects] = useState<ProjectItem[]>(seedProjects)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'active' | 'archived'>('all')
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [folder, setFolder] = useState('')
  const [prompt, setPrompt] = useState('')
  const [notice, setNotice] = useState('')

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return projects.filter(item => {
      if (filter !== 'all' && item.status !== filter) return false
      if (!q) return true
      return (isEn ? `${item.nameEn} ${item.summaryEn}` : `${item.nameZh} ${item.summaryZh}`).toLowerCase().includes(q)
    })
  }, [projects, query, filter, isEn])

  function createPreview() {
    const clean = name.trim()
    if (!clean) return
    setProjects(prev => [{
      id: `proj-${Date.now()}`,
      nameZh: clean,
      nameEn: clean,
      summaryZh: prompt.trim() || '自定义预览项目工作区。',
      summaryEn: prompt.trim() || 'Custom preview project workspace.',
      folder: folder.trim() || '~/workspace/new-project',
      status: 'active',
      instructionZh: prompt.trim() || '沿用默认聊天模式指令。',
      instructionEn: prompt.trim() || 'Inherits default Chat mode instructions.',
      chats: 0,
    }, ...prev])
    setName(''); setFolder(''); setPrompt(''); setCreating(false)
    setNotice(t('projects.createdNotice'))
  }

  return <div className="module-page">
    <header className="module-header">
      <div>
        <div className="module-title-row"><h1>{t('projects.title')}</h1><Badge>{t('common.previewTag')}</Badge></div>
        <p className="muted">{t('projects.subtitle')}</p>
      </div>
      <Button variant="primary" onClick={() => setCreating(true)}><Icon name="plus" />{t('projects.new')}</Button>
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
    <div className="module-grid">
      {visible.map(item => <article key={item.id} className="module-card">
        <div className="module-card-head">
          <span className="module-card-icon"><Icon name="projects" /></span>
          <div className="module-card-titles">
            <strong>{isEn ? item.nameEn : item.nameZh}</strong>
            <small className="muted">{item.folder}</small>
          </div>
          <Badge>{item.status === 'active' ? t('projects.active') : t('projects.archived')}</Badge>
        </div>
        <p className="module-card-desc">{isEn ? item.summaryEn : item.summaryZh}</p>
        <p className="module-card-meta">{isEn ? item.instructionEn : item.instructionZh}</p>
      </article>)}
    </div>
    {creating && <Dialog open title={t('projects.modalTitle')} description={t('projects.modalDesc')}
      onOpenChange={open => { if (!open) setCreating(false) }}
      actions={<><Button onClick={() => setCreating(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={!name.trim()} onClick={createPreview}>{t('common.confirm')}</Button></>}>
      <div className="memory-editor-form">
        <label className="memory-field"><span>{t('projects.nameLabel')}</span>
          <Input value={name} maxLength={64} placeholder={t('projects.namePlaceholder')} onChange={event => setName(event.target.value)} />
        </label>
        <label className="memory-field"><span>{t('projects.dirLabel')}</span>
          <Input value={folder} maxLength={120} placeholder={t('projects.dirPlaceholder')} onChange={event => setFolder(event.target.value)} />
        </label>
        <label className="memory-field"><span>{t('projects.promptLabel')}</span>
          <Textarea rows={3} maxLength={500} placeholder={t('projects.promptPlaceholder')} value={prompt} onChange={event => setPrompt(event.target.value)} />
        </label>
      </div>
    </Dialog>}
  </div>
}

function PluginsView() {
  const { t, isEn } = useI18n()
  const [tab, setTab] = useState<'enabled' | 'explore'>('enabled')
  const [query, setQuery] = useState('')
  const [items, setItems] = useState(seedPlugins)

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter(item => {
      if (tab === 'enabled' && !item.enabled) return false
      if (!q) return true
      return (isEn ? `${item.nameEn} ${item.descEn}` : `${item.nameZh} ${item.descZh}`).toLowerCase().includes(q)
    })
  }, [items, tab, query, isEn])

  return <div className="module-page">
    <header className="module-header">
      <div>
        <div className="module-title-row"><h1>{t('plugins.title')}</h1><Badge>{t('common.previewTag')}</Badge></div>
        <p className="muted">{t('plugins.subtitle')}</p>
      </div>
    </header>
    <div className="module-controls">
      <SearchInput aria-label={t('plugins.search')} placeholder={t('plugins.search')} value={query} onChange={event => setQuery(event.target.value)} />
      <SegmentedControl label={t('plugins.title')} value={tab} onValueChange={v => setTab(v as 'enabled' | 'explore')}
        options={[{ value: 'enabled', label: t('plugins.tabEnabled') }, { value: 'explore', label: t('plugins.tabExplore') }]} />
    </div>
    <div className="module-grid">
      {visible.map(item => <article key={item.id} className="module-card">
        <div className="module-card-head">
          <span className="module-card-icon"><Icon name={item.icon} /></span>
          <div className="module-card-titles">
            <strong>{isEn ? item.nameEn : item.nameZh}</strong>
            <small className="muted">{isEn ? item.tagEn : item.tagZh}</small>
          </div>
          <Switch aria-label={isEn ? item.nameEn : item.nameZh} checked={item.enabled}
            onCheckedChange={checked => setItems(prev => prev.map(row => row.id === item.id ? { ...row, enabled: checked } : row))} />
        </div>
        <p className="module-card-desc">{isEn ? item.descEn : item.descZh}</p>
        <div className="module-card-foot">
          <Badge>{item.builtin ? t('plugins.statusBuiltin') : t('plugins.statusPreview')}</Badge>
        </div>
      </article>)}
    </div>
  </div>
}

function SchedulesView() {
  const { t, isEn } = useI18n()
  const [tasks, setTasks] = useState<ScheduleItem[]>(seedSchedules)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [cadence, setCadence] = useState('每周一至周五 · 09:30')
  const [prompt, setPrompt] = useState('')
  const [notice, setNotice] = useState('')

  function addTask() {
    const clean = name.trim()
    if (!clean) return
    setTasks(prev => [{
      id: `sched-${Date.now()}`,
      nameZh: clean, nameEn: clean,
      cadenceZh: cadence.trim() || '每日 · 09:00',
      cadenceEn: cadence.trim() || 'Daily · 09:00',
      promptZh: prompt.trim() || '按预设提示词执行定时整理。',
      promptEn: prompt.trim() || 'Run scheduled summary prompt.',
      enabled: true,
    }, ...prev])
    setName(''); setPrompt(''); setCreating(false)
    setNotice(t('schedules.createdNotice'))
  }

  return <div className="module-page">
    <header className="module-header">
      <div>
        <div className="module-title-row"><h1>{t('schedules.title')}</h1><Badge>{t('common.previewTag')}</Badge></div>
        <p className="muted">{t('schedules.subtitle')}</p>
      </div>
      <Button variant="primary" onClick={() => setCreating(true)}><Icon name="plus" />{t('schedules.new')}</Button>
    </header>
    {notice && <p className="setting-notice" role="status">{notice}</p>}
    <div className="module-stack">
      {tasks.map(task => <article key={task.id} className="module-card module-schedule-row">
        <div className="module-card-head">
          <span className="module-card-icon"><Icon name="schedules" /></span>
          <div className="module-card-titles">
            <strong>{isEn ? task.nameEn : task.nameZh}</strong>
            <small className="muted">{isEn ? task.cadenceEn : task.cadenceZh}</small>
          </div>
          <Switch aria-label={isEn ? task.nameEn : task.nameZh} checked={task.enabled}
            onCheckedChange={enabled => setTasks(prev => prev.map(row => row.id === task.id ? { ...row, enabled } : row))} />
        </div>
        <p className="module-card-desc">{isEn ? task.promptEn : task.promptZh}</p>
      </article>)}
    </div>
    {creating && <Dialog open title={t('schedules.modalTitle')} description={t('schedules.modalDesc')}
      onOpenChange={open => { if (!open) setCreating(false) }}
      actions={<><Button onClick={() => setCreating(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={!name.trim()} onClick={addTask}>{t('common.confirm')}</Button></>}>
      <div className="memory-editor-form">
        <label className="memory-field"><span>{t('schedules.taskName')}</span>
          <Input value={name} maxLength={64} placeholder={t('schedules.taskNamePlaceholder')} onChange={event => setName(event.target.value)} />
        </label>
        <label className="memory-field"><span>{t('schedules.cadence')}</span>
          <Input value={cadence} maxLength={64} onChange={event => setCadence(event.target.value)} />
        </label>
        <label className="memory-field"><span>{t('schedules.prompt')}</span>
          <Textarea rows={3} maxLength={500} placeholder={t('schedules.promptPlaceholder')} value={prompt} onChange={event => setPrompt(event.target.value)} />
        </label>
      </div>
    </Dialog>}
  </div>
}

function ExtensionsView() {
  const { t, isEn } = useI18n()
  const groupTitle = (key: 'mcp' | 'local' | 'system') =>
    key === 'mcp' ? t('extensions.catMcp') : key === 'local' ? t('extensions.catLocal') : t('extensions.catSystem')

  return <div className="module-page">
    <header className="module-header">
      <div>
        <div className="module-title-row"><h1>{t('extensions.title')}</h1><Badge>{t('common.previewTag')}</Badge></div>
        <p className="muted">{t('extensions.subtitle')}</p>
      </div>
    </header>
    {extensionGroups.map(group => <section key={group.key} className="module-group">
      <h2>{groupTitle(group.key)}</h2>
      <div className="module-grid">
        {group.items.map(item => <article key={item.id} className="module-card">
          <div className="module-card-head">
            <span className="module-card-icon"><Icon name={item.icon} /></span>
            <div className="module-card-titles">
              <strong>{isEn ? item.nameEn : item.nameZh}</strong>
            </div>
            <Badge>{item.ready ? t('extensions.statusConnected') : t('extensions.statusPlanned')}</Badge>
          </div>
          <p className="module-card-desc">{isEn ? item.descEn : item.descZh}</p>
        </article>)}
      </div>
    </section>)}
  </div>
}

export function WorkspaceModule({ page }: { page: WorkspaceModulePage }) {
  switch (page) {
    case 'projects': return <ProjectsView />
    case 'plugins': return <PluginsView />
    case 'schedules': return <SchedulesView />
    case 'extensions': return <ExtensionsView />
  }
}

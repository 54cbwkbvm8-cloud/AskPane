import { useState, type ComponentProps, type ReactNode, type Ref } from 'react'
import { brandAppIcon } from '../design/brand'
import { useI18n } from '../design/i18n'
import { Avatar, Button, IconButton, SearchInput } from './ui/controls'
import { Dialog, DropdownMenu, Tooltip } from './ui/surfaces'
import { Icon, type IconName } from './icons'
import type { Summary } from '../state/history'
import type { Project } from '../state/workspace'
import type { WorkspaceModulePage } from '../pages/workspace-modules'

export function NavigationItem({ icon, selected, children, ...props }: ComponentProps<typeof Button> & { icon: IconName; selected?: boolean }) {
  return <Button variant="ghost" className="nav" aria-current={selected ? 'page' : undefined} {...props}>
    <Icon name={icon} /><span>{children}</span>
  </Button>
}

type TitleBarProps = {
  title?: string
  conversationTitle?: string
  onClearConversation?: () => void
  dark?: boolean
  sidebar: boolean
  onSidebar: () => void
  toggleRef: Ref<HTMLButtonElement>
  actions?: { minimize: () => void; maximize: () => void; close: () => void; compact: () => void; maximized: boolean; compacted: boolean }
}

export function WindowTitleBar({ title, conversationTitle, onClearConversation, dark = false, sidebar, onSidebar, toggleRef, actions }: TitleBarProps) {
  const { t } = useI18n()
  return <header className="title" data-tauri-drag-region>
    <div className="title-brand" data-tauri-drag-region>
      <Tooltip text={t('title.toggleSidebar')}><IconButton ref={toggleRef} aria-label={t('title.toggleSidebar')} aria-controls="app-sidebar" aria-expanded={sidebar} onClick={onSidebar}><Icon name="panel" /></IconButton></Tooltip>
      <span className="title-mark" data-tauri-drag-region><img src={brandAppIcon(dark)} alt="" /></span>
      <strong className="title-app" data-tauri-drag-region>{title || 'AskPane'}</strong>
      {conversationTitle && <>
        <span className="title-sep" aria-hidden="true" data-tauri-drag-region>/</span>
        <h1 className="title-topic" title={conversationTitle} data-tauri-drag-region>{conversationTitle}</h1>
      </>}
    </div>
    {(onClearConversation || actions) && <div className="title-trailing" data-tauri-drag-region>
      {onClearConversation && <Button variant="ghost" className="title-action" onClick={onClearConversation}>{t('title.clearConversation')}</Button>}
      {actions && <div className="window-controls">
        <Tooltip text={actions.compacted ? t('title.exitCompact') : t('title.compact')}><IconButton aria-label={t('title.compact')} aria-pressed={actions.compacted} onClick={actions.compact}><Icon name="compact" /></IconButton></Tooltip>
        <Tooltip text={t('title.minimize')}><IconButton aria-label={t('title.minimize')} onClick={actions.minimize}><Icon name="minus" /></IconButton></Tooltip>
        <Tooltip text={actions.maximized ? t('title.restore') : t('title.maximize')}><IconButton aria-label={t('title.maximizeOrRestore')} onClick={actions.maximize}><Icon name={actions.maximized ? 'restore' : 'maximize'} /></IconButton></Tooltip>
        <Tooltip text={t('title.closeToTray')}><IconButton className="window-close" aria-label={t('title.closeWindow')} onClick={actions.close}><Icon name="close" /></IconButton></Tooltip>
      </div>}
    </div>}
  </header>
}

const moduleLinks: { id: WorkspaceModulePage; icon: IconName; labelKey: 'sidebar.projects' | 'sidebar.plugins' | 'sidebar.schedules' | 'sidebar.extensions' }[] = [
  { id: 'projects', icon: 'projects', labelKey: 'sidebar.projects' },
  { id: 'plugins', icon: 'plugins', labelKey: 'sidebar.plugins' },
  { id: 'schedules', icon: 'schedules', labelKey: 'sidebar.schedules' },
  { id: 'extensions', icon: 'extensions', labelKey: 'sidebar.extensions' },
]

type SidebarProps = {
  page: string
  gallery: boolean
  mode: string
  userName?: string | null
  query: string
  sessions: Summary[]
  activeId?: number
  userAvatar?: string | null
  waiting: boolean
  projects?: Project[]
  sessionProjects?: Record<string, string>
  onQuery: (value: string) => void
  onChat: () => void
  onModule?: (module: WorkspaceModulePage) => void
  onSelect: (id: number) => void
  onNewChat: () => void
  onNewProjectChat?: (project: Project) => void
  onEditProject?: (project: Project) => void
  onArchiveProject?: (project: Project) => void
  onDeleteProject?: (project: Project) => void
  onUnbindSession?: (sessionId: number) => void
  onSettings: () => void
  onGallery: () => void
  onRename: (session: Summary) => void
  onRemove: (session: Summary) => void
  onClear: () => void
}

export function AppSidebar({ page, gallery, mode, userName, query, sessions, activeId, userAvatar, waiting,
  projects = [], sessionProjects = {}, onQuery, onChat, onModule, onSelect,
  onNewChat, onNewProjectChat, onEditProject, onArchiveProject, onDeleteProject, onUnbindSession,
  onSettings, onGallery, onRename, onRemove, onClear }: SidebarProps) {
  const { t } = useI18n()
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({})

  const activeProjects = projects.filter(p => p.status === 'active')
  const activeProjectIds = new Set(activeProjects.map(p => p.id))
  const groupedByProject = new Map<string, Summary[]>()
  const looseSessions: Summary[] = []
  for (const session of sessions) {
    const pid = sessionProjects[String(session.id)]
    if (pid && activeProjectIds.has(pid)) {
      const bucket = groupedByProject.get(pid) ?? []
      bucket.push(session)
      groupedByProject.set(pid, bucket)
    } else {
      looseSessions.push(session)
    }
  }
  const searching = Boolean(query.trim())
  const visibleProjects = searching
    ? activeProjects.filter(p => (groupedByProject.get(p.id)?.length ?? 0) > 0 || p.name.toLowerCase().includes(query.trim().toLowerCase()))
    : activeProjects

  function isProjectOpen(projectId: string): boolean {
    if (searching) return true
    if (expandedProjects[projectId] !== undefined) return expandedProjects[projectId]
    if (activeId !== undefined && sessionProjects[String(activeId)] === projectId) return true
    return (groupedByProject.get(projectId)?.length ?? 0) > 0
  }

  function renderSessionRow(session: Summary, inProject: boolean) {
    const label = session.title === '新对话' ? t('sidebar.newChat') : session.title
    const menuItems = [
      { value: 'rename', label: t('sidebar.renameSession'), run: () => onRename(session) },
      ...(inProject && onUnbindSession ? [{ value: 'unbind', label: t('sidebar.removeFromProject'), run: () => onUnbindSession(session.id) }] : []),
      { value: 'delete', label: t('sidebar.deleteSession'), run: () => onRemove(session) },
    ]
    return <div className={`conversation-nav${inProject ? ' is-nested' : ''}`} key={session.id}>
      <NavigationItem icon="chat" aria-label={session.id === activeId ? t('title.currentChat') : label}
        title={label} selected={session.id === activeId && page === 'chat'} disabled={waiting} onClick={() => onSelect(session.id)}>{label}</NavigationItem>
      <DropdownMenu trigger={<IconButton className="conversation-menu" aria-label={`${label} menu`} disabled={waiting}><Icon name="more" /></IconButton>}
        items={menuItems} />
    </div>
  }

  return <aside id="app-sidebar" className="app-sidebar" aria-label={t('sidebar.nav')}>
    <div className="sidebar-top">
      <Button variant="soft" className="new-chat" onClick={onNewChat} disabled={waiting}><Icon name="plus" />{t('sidebar.newChat')}</Button>
      <SearchInput aria-label={t('sidebar.searchPlaceholder')} placeholder={t('sidebar.searchPlaceholder')} maxLength={128} value={query} onChange={event => onQuery(event.target.value)} />
      {onModule && <nav className="sidebar-modules" aria-label={t('sidebar.projects')}>
        {moduleLinks.map(item => <NavigationItem key={item.id} icon={item.icon} selected={page === item.id} onClick={() => onModule(item.id)}>
          {t(item.labelKey)}
        </NavigationItem>)}
      </nav>}
    </div>
    <div className="sidebar-list">
      {visibleProjects.length > 0 && <div className="sidebar-projects" role="tree" aria-label={t('sidebar.projects')}>
        <div className="sidebar-list-heading"><h2>{t('sidebar.projects')}</h2></div>
        {visibleProjects.map(project => {
          const open = isProjectOpen(project.id)
          const items = groupedByProject.get(project.id) ?? []
          const projectMenu = [
            ...(onEditProject ? [{ value: 'edit', label: t('sidebar.editProject'), run: () => onEditProject(project) }] : []),
            ...(onModule ? [{ value: 'open-page', label: t('sidebar.openProjects'), run: () => onModule('projects') }] : []),
            ...(onArchiveProject ? [{ value: 'archive', label: t('projects.archive'), run: () => onArchiveProject(project) }] : []),
            ...(onDeleteProject ? [{ value: 'delete', label: t('common.delete'), run: () => onDeleteProject(project) }] : []),
          ]
          return <div className="project-tree-node" key={project.id} role="treeitem" aria-expanded={open}>
            <div className="project-folder-row">
              <button type="button" className="project-folder-toggle" aria-expanded={open} title={project.name}
                onClick={() => setExpandedProjects(prev => ({ ...prev, [project.id]: !open }))}>
                <span className={`project-folder-chevron${open ? ' is-open' : ''}`} aria-hidden="true"><Icon name="chevron" /></span>
                <Icon name="folder" />
                <span className="project-folder-name">{project.name}</span>
              </button>
              <div className="project-folder-actions">
                {onNewProjectChat && <Tooltip text={t('sidebar.newProjectChat')}>
                  <IconButton className="project-folder-btn" aria-label={`${t('sidebar.newProjectChat')} ${project.name}`} disabled={waiting}
                    onClick={() => onNewProjectChat(project)}><Icon name="plus" /></IconButton>
                </Tooltip>}
                {projectMenu.length > 0 && <DropdownMenu
                  trigger={<IconButton className="project-folder-btn" aria-label={`${project.name} menu`} disabled={waiting}><Icon name="more" /></IconButton>}
                  items={projectMenu} />}
              </div>
            </div>
            {open && <div className="project-session-list" role="group">
              {items.length > 0 ? items.map(s => renderSessionRow(s, true))
                : <p className="project-session-empty">{t('sidebar.emptyProject')}</p>}
            </div>}
          </div>
        })}
      </div>}
      <div className="sidebar-list-heading"><h2>{t('sidebar.conversations')}</h2>{sessions.length > 0 && <Button variant="ghost" onClick={onClear} disabled={waiting}>{t('sidebar.clearHistory')}</Button>}</div>
      {looseSessions.length > 0 ? looseSessions.map(s => renderSessionRow(s, false))
        : searching ? (visibleProjects.length === 0 && <p className="sidebar-empty">{t('sidebar.noMatches')}</p>)
          : visibleProjects.length === 0 ? <NavigationItem icon="chat" aria-label={t('title.currentChat')} selected={page === 'chat'} onClick={onChat}>{t('title.currentChat')}</NavigationItem> : null}
    </div>
    <div className="sidebar-bottom">
      {gallery && <NavigationItem icon="gallery" selected={page === 'gallery'} onClick={onGallery}>{t('sidebar.gallery')}</NavigationItem>}
      <div className="profile-row">
        <Avatar user src={userAvatar ?? undefined} />
        <div className="profile-meta">
          <strong title={userName || t('sidebar.localUser')}>{userName || t('sidebar.localUser')}</strong>
          <small title={mode}>{mode}</small>
        </div>
        <Tooltip text={t('sidebar.settings')}>
          <IconButton className="profile-settings-btn" variant="ghost" aria-label={t('sidebar.settings')}
            aria-current={page === 'settings' ? 'page' : undefined} onClick={onSettings}>
            <Icon name="settings" />
          </IconButton>
        </Tooltip>
      </div>
    </div>
  </aside>
}

export function SettingsNavigation({ items, active, onSelect }: { items: { id: string; label: string; icon: IconName }[]; active: string; onSelect: (id: string) => void }) {
  const { t } = useI18n()
  return <nav className="settings-nav" aria-label={t('settings.navAria')}>{items.map(item =>
    <NavigationItem key={item.id} icon={item.icon} selected={active === item.id} onClick={() => onSelect(item.id)}>{item.label}</NavigationItem>)}</nav>
}

export function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  return <section className="settings-section"><h2>{title}</h2><div className="settings-group">{children}</div></section>
}

export function SettingsRow({ title, description, id, children }: { title: string; description: ReactNode; id?: string; children?: ReactNode }) {
  return <div className="setting"><div className="setting-copy"><strong id={id}>{title}</strong><p className="muted">{description}</p></div>
    {children && <div className="setting-actions">{children}</div>}
  </div>
}

export function Divider() {
  return <hr className="ui-divider" />
}

export function Card({ className = '', ...props }: ComponentProps<'section'>) {
  return <section className={`ui-card ${className}`} {...props} />
}

export function MobileSidebar({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const { t } = useI18n()
  return <Dialog title={t('sidebar.drawerTitle')} description={t('sidebar.drawerDesc')} open={open} onOpenChange={value => { if (!value) onClose() }}
    variant="drawer">{children}</Dialog>
}

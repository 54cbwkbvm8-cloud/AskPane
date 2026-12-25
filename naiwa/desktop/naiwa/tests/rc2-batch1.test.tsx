// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../src/design/i18n'
import { AppSidebar } from '../src/components/layout'
import { CopyAction } from '../src/components/markdown'
import { Settings } from '../src/pages/settings'
import { buildWelcomeGreeting, pickWelcomePrompts, PROMPT_CATALOG } from '../src/state/welcome'
import type { Project } from '../src/state/workspace'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('1.2.0-rc.2 Batch 1 UI & Welcome refinements', () => {
  it('removes Control Emphasis from Appearance settings and keeps Font Scale', () => {
    render(<I18nProvider language="zh-CN">
      <Settings theme="light" setTheme={vi.fn()} reduced={false} setReduced={vi.fn()} dark={false}
        aiStatus={null} onKeySaved={vi.fn()} historyEnabled={false} restoreLast={true}
        onHistory={vi.fn().mockResolvedValue(true)} onDeleteSavedHistory={vi.fn().mockResolvedValue(true)}
        fontScale={100} setFontScale={vi.fn()} personal={null} onPersonal={vi.fn()}
        assistantAvatar={null} onAssistantChange={vi.fn()} userAvatar={null} onAvatarChange={vi.fn()} />
    </I18nProvider>)
    expect(screen.queryByText('控件强度')).toBeNull()
    expect(screen.getByText('字号比例')).toBeTruthy()
  })

  it('places Settings inside the bottom profile row and renders collapsible multi-level project folders', () => {
    const projects: Project[] = [{
      id: 'proj-1', name: '前端架构', summary: '组件升级', directory: null, instruction: '',
      status: 'active', created_at: 1, updated_at: 1,
    }]
    const onNewProjectChat = vi.fn()
    const onSettings = vi.fn()
    const onSelect = vi.fn()
    render(<I18nProvider language="zh-CN">
      <AppSidebar
        page="chat" gallery={false} mode="聊天模式" userName="小明" query=""
        sessions={[
          { id: 10, title: '组件库评审', model: 'deepseek-flash', mode: 'global_assistant', created_at: 1, updated_at: 2, revision: 1 },
          { id: 11, title: '日常随笔', model: 'deepseek-flash', mode: 'global_assistant', created_at: 1, updated_at: 1, revision: 1 },
        ]}
        activeId={10} waiting={false} projects={projects} sessionProjects={{ '10': 'proj-1' }}
        onQuery={vi.fn()} onChat={vi.fn()} onModule={vi.fn()} onSelect={onSelect}
        onNewChat={vi.fn()} onNewProjectChat={onNewProjectChat} onSettings={onSettings}
        onGallery={vi.fn()} onRename={vi.fn()} onRemove={vi.fn()} onClear={vi.fn()} />
    </I18nProvider>)

    // Settings lives inside .profile-row next to username
    const profileRow = document.querySelector('.profile-row')!
    expect(within(profileRow as HTMLElement).getByText('小明')).toBeTruthy()
    const settingsBtn = within(profileRow as HTMLElement).getByRole('button', { name: '设置' })
    fireEvent.click(settingsBtn)
    expect(onSettings).toHaveBeenCalledOnce()

    // Multi-level project folder lists nested conversation & triggers new project chat
    expect(screen.getByRole('tree')).toBeTruthy()
    expect(screen.getByText('前端架构')).toBeTruthy()
    expect(screen.getByText('组件库评审')).toBeTruthy()
    expect(screen.getByText('日常随笔')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '在此项目新建对话 前端架构' }))
    expect(onNewProjectChat).toHaveBeenCalledWith(projects[0])
  })

  it('renders localized CopyAction in English and Chinese', () => {
    const { rerender } = render(<I18nProvider language="en"><CopyAction text="hello" label="Copy" /></I18nProvider>)
    expect(screen.getByRole('button', { name: 'Copy' }).textContent).toContain('Copy')
    rerender(<I18nProvider language="zh-CN"><CopyAction text="hello" label="复制" /></I18nProvider>)
    expect(screen.getByRole('button', { name: '复制' }).textContent).toContain('复制')
  })

  it('provides 40+ prompts, time-aware greeting with username, and deduplicated refreshes', () => {
    expect(PROMPT_CATALOG.length).toBeGreaterThanOrEqual(48)
    const afternoon = buildWelcomeGreeting('zh-CN', '小明', 15)
    expect(afternoon.heading).toContain('下午好')
    expect(afternoon.heading).toContain('小明')
    const morningEn = buildWelcomeGreeting('en', 'Alex', 9)
    expect(morningEn.heading).toContain('Good morning, Alex')

    const map = new Map<string, string>()
    const memStorage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v) },
    }
    const batch1 = pickWelcomePrompts({ locale: 'zh-CN', role: 'engineer', count: 4, nonce: 0, storage: memStorage })
    const batch2 = pickWelcomePrompts({ locale: 'zh-CN', role: 'engineer', count: 4, nonce: 1, storage: memStorage })
    expect(batch1).toHaveLength(4)
    expect(batch2).toHaveLength(4)
    const overlap = batch1.filter(a => batch2.some(b => b.id === a.id))
    expect(overlap.length).toBe(0)
  })
})

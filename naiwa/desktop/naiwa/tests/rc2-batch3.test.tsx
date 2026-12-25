// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Composer } from '../src/components/chat'
import { CloudAgentPanel, LocalAgentPanel } from '../src/components/agent-cards'
import { I18nProvider } from '../src/design/i18n'
import { saveAppearance } from '../src/design/theme'
import { App } from '../src/pages/app'
import { emptyCloudSnapshot, readSavedAgentPermissions, saveAgentPermissions } from '../src/state/agent'

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
})

afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('1.2.0-rc.2 Batch 3: 4-tier work mode permissions & high-risk confirmation', () => {
  it('shows mode + short permission label on Composer trigger and exposes 4-tier submenu', async () => {
    const onPermissionSelect = vi.fn()
    render(
      <I18nProvider language="zh-CN">
        <Composer
          draft=""
          busy={false}
          invalid={false}
          onDraft={vi.fn()}
          onSend={vi.fn()}
          onStop={vi.fn()}
          composerMode="local_computer"
          localPermission="auto_edit"
          onPermissionSelect={onPermissionSelect}
        />
      </I18nProvider>,
    )

    const trigger = screen.getByRole('button', { name: '切换工作模式' })
    expect(trigger.textContent).toContain('本地电脑 · 自动编辑')

    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
    const localSub = await screen.findByRole('menuitem', { name: /本地电脑/ })
    fireEvent.pointerMove(localSub)
    fireEvent.keyDown(localSub, { key: 'ArrowRight' })

    const readOnlyItem = await screen.findByRole('menuitemradio', { name: /仅规划 \/ 只读/ })
    expect(screen.getByRole('menuitemradio', { name: /每次询问/ })).toBeTruthy()
    expect(screen.getByRole('menuitemradio', { name: /自动编辑/ })).toBeTruthy()
    expect(screen.getByRole('menuitemradio', { name: /完全允许/ })).toBeTruthy()

    fireEvent.click(readOnlyItem)
    expect(onPermissionSelect).toHaveBeenCalledWith('local_computer', 'read_only')
  })

  it('persists local and cloud agent permissions safely', () => {
    expect(readSavedAgentPermissions()).toEqual({ local: 'ask', cloud: 'ask' })
    saveAgentPermissions('auto_edit', 'read_only')
    expect(readSavedAgentPermissions()).toEqual({ local: 'auto_edit', cloud: 'read_only' })
  })

  it('renders active permission badge in LocalAgentPanel and CloudAgentPanel in zh-CN and en', () => {
    const cloudSnap = {
      ...emptyCloudSnapshot(),
      config: { schema_version: 1 as const, endpoint: 'https://sandbox.example.com', timeout_seconds: 30, last_health: null },
      token_configured: true,
    }
    const { rerender } = render(
      <I18nProvider language="zh-CN">
        <LocalAgentPanel authorizedRoot="C:\\work" permission="read_only" steps={[]} pendingApproval={null} running={false} onApprove={vi.fn()} />
        <CloudAgentPanel snapshot={cloudSnap} permission="auto_edit" running={false} logs={[]} sessionId={null} artifacts={[]}
          onOpenSettings={vi.fn()} onRunCommand={vi.fn()} onCancel={vi.fn()} onDownloadArtifact={vi.fn()} />
      </I18nProvider>,
    )
    expect(screen.getByText('只读')).toBeTruthy()
    expect(screen.getByText('自动编辑')).toBeTruthy()

    rerender(
      <I18nProvider language="en">
        <LocalAgentPanel authorizedRoot="C:\\work" permission="full_allow" steps={[]} pendingApproval={null} running={false} onApprove={vi.fn()} />
      </I18nProvider>,
    )
    expect(screen.getByText('Full Allow')).toBeTruthy()
  })

  it('requires explicit high-risk confirmation before enabling full_allow in App', async () => {
    saveAppearance(localStorage, 'system', false, 'zh-CN')
    render(<App />)
    const trigger = screen.getByRole('button', { name: '切换工作模式' })
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
    const localSub = await screen.findByRole('menuitem', { name: /本地电脑/ })
    fireEvent.keyDown(localSub, { key: 'ArrowRight' })

    const fullAllowItem = await screen.findByRole('menuitemradio', { name: /完全允许/ })
    fireEvent.click(fullAllowItem)

    // Confirmation dialog must appear and permission must NOT yet be full_allow
    expect(await screen.findByText('确认切换至「完全允许」高风险权限？')).toBeTruthy()
    expect(readSavedAgentPermissions().local).toBe('ask')

    // Cancel leaves permission untouched
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(readSavedAgentPermissions().local).toBe('ask')

    // Re-open and confirm
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
    const localSub2 = await screen.findByRole('menuitem', { name: /本地电脑/ })
    fireEvent.keyDown(localSub2, { key: 'ArrowRight' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /完全允许/ }))
    fireEvent.click(await screen.findByRole('button', { name: '确认开启完全允许' }))

    expect(readSavedAgentPermissions().local).toBe('full_allow')
    expect(trigger.textContent).toContain('本地电脑 · 完全允许')
  })
})

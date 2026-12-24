// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Composer, previewModelOptions } from '../src/components/chat'
import { AppSidebar } from '../src/components/layout'
import { I18nProvider } from '../src/design/i18n'
import { MemorySettings } from '../src/pages/memory-settings'
import { WorkspaceModule } from '../src/pages/workspace-modules'
import {
  buildMemoryInjectionPreview,
  detectExplicitMemory,
  isSensitiveMemory,
  manageMemory,
  MAX_MEMORY_INJECT_BYTES,
  MAX_MEMORY_RECALL_ITEMS,
  type MemorySnapshot,
} from '../src/state/memory'

vi.mock('@tauri-apps/api/core', async original => ({
  ...await original<typeof import('@tauri-apps/api/core')>(),
  invoke: vi.fn(),
  isTauri: () => false,
}))

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  vi.clearAllMocks()
})

describe('RC.4 official preview models, thinking effort, and chat/local/cloud modes', () => {
  it('lists all latest verified official preview models grouped by OpenAI, Anthropic, and Google', async () => {
    const ids = previewModelOptions.map(item => item.id)
    expect(ids).toEqual([
      'gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna',
      'claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5',
      'gemini-4-carbon', 'gemini-4-neon', 'gemini-4-hydrogen',
    ])

    const onModelSelect = vi.fn()
    render(
      <Composer draft="" busy={false} invalid={false} onDraft={vi.fn()} onSend={vi.fn()} onStop={vi.fn()}
        selectedModel="deepseek-flash" activeModel="deepseek-flash" onModelSelect={onModelSelect} />
    )
    fireEvent.pointerDown(screen.getByRole('button', { name: '切换模型' }), { button: 0, ctrlKey: false })
    expect(await screen.findByText('OpenAI')).toBeTruthy()
    expect(screen.getByText('Anthropic')).toBeTruthy()
    expect(screen.getByText('Google')).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitemradio', { name: /gemini-4-carbon/ }))
    expect(onModelSelect).toHaveBeenCalledWith('gemini-4-carbon', 'google')
  })

  it('merges work modes into Chat + Local Computer + Cloud Computer previews without quiz rules', async () => {
    const onMode = vi.fn()
    render(
      <Composer draft="" busy={false} invalid={false} onDraft={vi.fn()} onSend={vi.fn()} onStop={vi.fn()}
        composerMode="chat" onComposerModeChange={onMode} />
    )
    fireEvent.pointerDown(screen.getByRole('button', { name: '切换工作模式' }), { button: 0, ctrlKey: false })
    expect(await screen.findByRole('menuitemradio', { name: /聊天模式/ })).toBeTruthy()
    expect(screen.getByRole('menuitemradio', { name: /本地电脑/ })).toBeTruthy()
    const cloud = screen.getByRole('menuitemradio', { name: /云端电脑/ })
    expect(screen.queryByRole('menuitemradio', { name: /搜题模式/ })).toBeNull()
    fireEvent.click(cloud)
    expect(onMode).toHaveBeenCalledWith('cloud_computer')
  })

  it('supports four thinking effort levels and syncs callbacks', async () => {
    const onThinking = vi.fn()
    render(
      <Composer draft="" busy={false} invalid={false} onDraft={vi.fn()} onSend={vi.fn()} onStop={vi.fn()}
        thinkingEffort="medium" onThinkingChange={onThinking} />
    )
    const trigger = screen.getByRole('button', { name: '切换思考强度' })
    expect(trigger.textContent).toContain('思考：中')
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
    expect(await screen.findByText(/DeepSeek 按开启\/关闭生效/)).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^低/ }))
    expect(onThinking).toHaveBeenCalledWith('low')
  })
})

describe('RC.4 cross-conversation low-token local memory', () => {
  it('detects explicit remember/forget instructions and blocks secrets', () => {
    expect(detectExplicitMemory('记住：我偏好用 Rust 写系统代码')).toEqual({ kind: 'remember', content: '我偏好用 Rust 写系统代码' })
    expect(detectExplicitMemory('Remember that I prefer concise replies')).toEqual({ kind: 'remember', content: 'I prefer concise replies' })
    expect(detectExplicitMemory('忘记关于 Rust 的记忆')).toEqual({ kind: 'forget', query: 'Rust' })
    expect(detectExplicitMemory('帮我解释什么是泛型')).toBeNull()

    expect(isSensitiveMemory('我的 key 是 sk-1234567890abcdef123456')).toBe(true)
    expect(isSensitiveMemory('Authorization: Bearer token_secret_999999')).toBe(true)
    expect(isSensitiveMemory('密码：MyPassword123')).toBe(true)
    expect(isSensitiveMemory('我喜欢喝乌龙茶')).toBe(false)
  })

  it('enforces CRUD, sensitive guard, Top-6 recall, 800-byte hard cap, and zero injection when disabled', async () => {
    await expect(manageMemory({ kind: 'add', content: 'sk-1234567890abcdef123456', category: 'other' })).rejects.toBe('memory_sensitive')
    let snap = await manageMemory({ kind: 'add', content: '我叫测试员，偏好用 Rust 开发 Windows 桌面软件', category: 'preference', pinned: true })
    expect(snap.items).toHaveLength(1)
    for (let i = 0; i < 12; i++) {
      snap = await manageMemory({ kind: 'add', content: `测试条目${i}：这是用于验证低字节预算限制的长期背景信息记录`, category: 'background' })
    }
    const block = buildMemoryInjectionPreview(snap, 'Rust Windows 开发问题')
    expect(block).toBeTruthy()
    expect(new TextEncoder().encode(block!).length).toBeLessThanOrEqual(MAX_MEMORY_INJECT_BYTES)
    expect(block!.split('\n').length - 1).toBeLessThanOrEqual(MAX_MEMORY_RECALL_ITEMS)
    expect(block).toContain('Rust 开发 Windows 桌面软件')

    const disabled: MemorySnapshot = { ...snap, enabled: false }
    expect(buildMemoryInjectionPreview(disabled, 'Rust')).toBeNull()

    const afterForget = await manageMemory({ kind: 'forget_query', query: '测试条目0' })
    expect(afterForget.items.some(item => item.content.includes('测试条目0'))).toBe(false)
  })

  it('renders MemorySettings with budget counter and CRUD actions', () => {
    const onAction = vi.fn().mockResolvedValue({ schema_version: 1, enabled: true, items: [] })
    render(
      <MemorySettings
        snapshot={{
          schema_version: 1,
          enabled: true,
          items: [{ id: 'm1', content: '偏好中文要点回复', category: 'preference', pinned: true, created_at: 1, updated_at: 1 }],
        }}
        onAction={onAction}
      />
    )
    expect(screen.getByText(/已存 1 \/ 50 条/)).toBeTruthy()
    expect(screen.getByText('偏好中文要点回复')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '删除' }))
    expect(onAction).toHaveBeenCalledWith({ kind: 'delete', id: 'm1' })
  })
})

describe('RC.4 sidebar four modules and live i18n language switching', () => {
  it('navigates across Projects, Plugins, Schedules, and Extensions and renders live English translation', () => {
    const onModule = vi.fn()
    const { rerender } = render(
      <I18nProvider language="zh-CN">
        <AppSidebar page="chat" gallery={false} mode="聊天模式" query="" sessions={[]} waiting={false}
          onQuery={vi.fn()} onChat={vi.fn()} onModule={onModule} onSelect={vi.fn()} onNewChat={vi.fn()}
          onSettings={vi.fn()} onGallery={vi.fn()} onRename={vi.fn()} onRemove={vi.fn()} onClear={vi.fn()} />
        <WorkspaceModule page="projects" />
      </I18nProvider>
    )
    expect(document.documentElement.lang).toBe('zh-CN')
    fireEvent.click(screen.getByRole('button', { name: '插件' }))
    expect(onModule).toHaveBeenCalledWith('plugins')
    expect(screen.getByRole('button', { name: '新建项目' })).toBeTruthy()

    rerender(
      <I18nProvider language="en">
        <AppSidebar page="schedules" gallery={false} mode="Chat" query="" sessions={[]} waiting={false}
          onQuery={vi.fn()} onChat={vi.fn()} onModule={onModule} onSelect={vi.fn()} onNewChat={vi.fn()}
          onSettings={vi.fn()} onGallery={vi.fn()} onRename={vi.fn()} onRemove={vi.fn()} onClear={vi.fn()} />
        <WorkspaceModule page="schedules" />
      </I18nProvider>
    )
    expect(document.documentElement.lang).toBe('en')
    expect(screen.getByRole('button', { name: 'New Chat' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Projects' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Extensions' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'New Schedule' })).toBeTruthy()
  })
})

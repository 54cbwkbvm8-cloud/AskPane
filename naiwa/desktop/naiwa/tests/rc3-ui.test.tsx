// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { ChatMessage, Composer } from '../src/components/chat'
import { WindowTitleBar } from '../src/components/layout'
import { ProfileAvatar } from '../src/components/profile-avatar'
import { Avatar } from '../src/components/ui/controls'
import { Settings } from '../src/pages/settings'

vi.mock('@tauri-apps/api/core', async original => ({
  ...await original<typeof import('@tauri-apps/api/core')>(),
  invoke: vi.fn(),
  isTauri: () => false,
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

it('shows conversation title and clear action in WindowTitleBar only on chat page and switches light/dark app logo', () => {
  const onClear = vi.fn()
  const { rerender } = render(
    <WindowTitleBar
      dark={false}
      conversationTitle="高等数学微积分复习讨论"
      onClearConversation={onClear}
      sidebar
      onSidebar={vi.fn()}
      toggleRef={createRef()}
    />
  )
  const logo = document.querySelector<HTMLImageElement>('.title-mark img')
  expect(logo?.getAttribute('src')).toBe('./askpane-light.png')
  const heading = screen.getByRole('heading', { level: 1, name: '高等数学微积分复习讨论' })
  expect(heading.getAttribute('title')).toBe('高等数学微积分复习讨论')
  fireEvent.click(screen.getByRole('button', { name: '清空当前会话' }))
  expect(onClear).toHaveBeenCalledOnce()

  rerender(
    <WindowTitleBar
      dark
      sidebar
      onSidebar={vi.fn()}
      toggleRef={createRef()}
    />
  )
  expect(document.querySelector<HTMLImageElement>('.title-mark img')?.getAttribute('src')).toBe('./askpane.png')
  expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
  expect(screen.queryByRole('button', { name: '清空当前会话' })).toBeNull()
})

it('switches default assistant avatar and about logo between light and dark without overwriting custom avatars', () => {
  const custom = 'data:image/png;base64,aW1hZ2U='
  const { rerender } = render(
    <>
      <Avatar dark={false} />
      <ChatMessage dark={false} message={{ id: 1, author: 'assistant', body: '你好', status: 'completed' }} />
      <ProfileAvatar assistant dark={false} image={null} onChange={vi.fn()} />
    </>
  )
  const lightImgs = Array.from(document.querySelectorAll<HTMLImageElement>('.ui-avatar img')).map(img => img.getAttribute('src'))
  expect(lightImgs).toEqual(['./assistant-light.png', './assistant-light.png', './assistant-light.png'])

  rerender(
    <>
      <Avatar dark />
      <ChatMessage dark assistantAvatar={custom} message={{ id: 1, author: 'assistant', body: '你好', status: 'completed' }} />
      <ProfileAvatar assistant dark image={null} onChange={vi.fn()} />
    </>
  )
  const darkImgs = Array.from(document.querySelectorAll<HTMLImageElement>('.ui-avatar img')).map(img => img.getAttribute('src'))
  expect(darkImgs).toEqual(['./assistant.png', custom, './assistant.png'])

  cleanup()
  const settingsProps = {
    startCategory: 'about',
    theme: 'light' as const, setTheme: vi.fn(),
    reduced: false, setReduced: vi.fn(),
    aiStatus: null, onKeySaved: vi.fn(),
    historyEnabled: false, restoreLast: true,
    onHistory: vi.fn().mockResolvedValue(true),
    onDeleteSavedHistory: vi.fn().mockResolvedValue(true),
    emphasis: 'lighter' as const, setEmphasis: vi.fn(),
    fontScale: 100, setFontScale: vi.fn(),
    personal: null, onPersonal: vi.fn(),
    assistantAvatar: null, onAssistantChange: vi.fn(),
    userAvatar: null, onAvatarChange: vi.fn(),
  }
  const view = render(<Settings {...settingsProps} dark={false} />)
  expect(document.querySelector<HTMLImageElement>('.about-logo')?.getAttribute('src')).toBe('./askpane-light.png')
  view.rerender(<Settings {...settingsProps} dark />)
  expect(document.querySelector<HTMLImageElement>('.about-logo')?.getAttribute('src')).toBe('./askpane.png')
})

it('opens composer mode, multi-model, and thinking menus upward, supports preview selection safely, and links to model settings', async () => {
  const onComposerModeChange = vi.fn()
  const onModelSelect = vi.fn()
  const onManageModels = vi.fn()
  const onThinkingChange = vi.fn()
  const { rerender } = render(
    <Composer
      draft=""
      busy={false}
      invalid={false}
      onDraft={vi.fn()}
      onSend={vi.fn()}
      onStop={vi.fn()}
      composerMode="chat"
      onComposerModeChange={onComposerModeChange}
      selectedModel="deepseek-flash"
      activeModel="deepseek-flash"
      onModelSelect={onModelSelect}
      onManageModels={onManageModels}
      thinkingEffort="off"
      onThinkingChange={onThinkingChange}
    />
  )

  const modeTrigger = screen.getByRole('button', { name: '切换工作模式' })
  expect(modeTrigger.textContent).toContain('聊天模式')
  fireEvent.pointerDown(modeTrigger, { button: 0, ctrlKey: false })
  const localOption = await screen.findByRole('menuitem', { name: /本地电脑/ })
  fireEvent.click(localOption)
  expect(onComposerModeChange).toHaveBeenCalledWith('local_computer')
  fireEvent.click(await screen.findByRole('menuitemradio', { name: /每次询问/ }))

  const modelTrigger = screen.getByRole('button', { name: '切换模型' })
  expect(modelTrigger.textContent).toContain('deepseek-flash')
  fireEvent.pointerDown(modelTrigger, { button: 0, ctrlKey: false })
  expect(await screen.findByText(/已配置 Key 的厂商可直接切换发送/)).toBeTruthy()
  const claudeOption = screen.getByRole('menuitemradio', { name: /claude-sonnet-5-6/ })
  fireEvent.click(claudeOption)
  expect(onModelSelect).toHaveBeenCalledWith('claude-sonnet-5-6', 'anthropic')

  const thinkingTrigger = screen.getByRole('button', { name: '切换思考强度' })
  expect(thinkingTrigger.textContent).toContain('关闭')
  fireEvent.pointerDown(thinkingTrigger, { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByRole('menuitemradio', { name: /^高/ }))
  expect(onThinkingChange).toHaveBeenCalledWith('high')

  rerender(
    <Composer
      draft=""
      busy={false}
      invalid={false}
      onDraft={vi.fn()}
      onSend={vi.fn()}
      onStop={vi.fn()}
      composerMode="local_computer"
      onComposerModeChange={onComposerModeChange}
      selectedModel="claude-sonnet-5-6"
      activeModel="claude-sonnet-5-6"
      activeProvider="anthropic"
      onModelSelect={onModelSelect}
      onManageModels={onManageModels}
      thinkingEffort="high"
      onThinkingChange={onThinkingChange}
    />
  )
  const updatedModelTrigger = screen.getByRole('button', { name: '切换模型' })
  expect(updatedModelTrigger.textContent).toContain('claude-sonnet-5-6')
  fireEvent.pointerDown(updatedModelTrigger, { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByRole('menuitem', { name: /管理多厂商模型与 API Key/ }))
  expect(onManageModels).toHaveBeenCalledOnce()

  rerender(
    <Composer
      draft=""
      busy
      invalid={false}
      onDraft={vi.fn()}
      onSend={vi.fn()}
      onStop={vi.fn()}
      composerMode="chat"
      selectedModel="deepseek-flash"
      activeModel="deepseek-flash"
      thinkingEffort="medium"
    />
  )
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '切换工作模式' }).disabled).toBe(true)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '切换模型' }).disabled).toBe(true)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '切换思考强度' }).disabled).toBe(true)
})

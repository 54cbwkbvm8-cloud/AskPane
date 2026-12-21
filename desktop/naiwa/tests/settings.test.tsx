// @vitest-environment jsdom
import { invoke } from '@tauri-apps/api/core'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { configureAi, saveAiKey, type AiSettings } from '../src/desktop/api'
import { Settings } from '../src/pages/settings'

vi.mock('@tauri-apps/api/core', async original => ({
  ...await original<typeof import('@tauri-apps/api/core')>(), invoke: vi.fn(),
}))

vi.mock('../src/desktop/api', async importOriginal => {
  const api = await importOriginal<typeof import('../src/desktop/api')>()
  return { ...api, native: true, configureAi: vi.fn(), saveAiKey: vi.fn(), getWindowOptions: vi.fn().mockResolvedValue({}) }
})

const ai: AiSettings = {
  schema_version: 1, model: 'deepseek-flash', mode: 'quiz', timeout_seconds: 60, system_prompt: null,
  credential: 'configured', provider: 'deepseek', origin: 'https://api.deepseek.com', source: 'saved',
}

function setup(historyEnabled = false) {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  const onHistory = vi.fn().mockResolvedValue(true)
  const onDeleteSavedHistory = vi.fn().mockResolvedValue(true)
  const onKeySaved = vi.fn()
  render(<Settings theme="system" setTheme={vi.fn()} reduced={false} setReduced={vi.fn()} dark={false}
    aiStatus={null} onKeySaved={onKeySaved} historyEnabled={historyEnabled} restoreLast={true} onHistory={onHistory}
    onDeleteSavedHistory={onDeleteSavedHistory}
    emphasis="lighter" setEmphasis={vi.fn()} fontScale={100} setFontScale={vi.fn()}
    personal={null} onPersonal={vi.fn()} assistantAvatar={null} onAssistantChange={vi.fn()} userAvatar={null} onAvatarChange={vi.fn()} />)
  return { onHistory, onKeySaved, onDeleteSavedHistory }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('clears saved conversations independently of the history switch', async () => {
  const { onHistory, onDeleteSavedHistory } = setup(false)
  fireEvent.click(screen.getByRole('button', { name: '隐私与安全' }))
  fireEvent.click(screen.getByRole('button', { name: '清除本机历史' }))
  const dialog = screen.getByRole('alertdialog')
  expect(onDeleteSavedHistory).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: '确认清除' }))
  await screen.findByText('已清除保存的本机历史。')
  expect(onDeleteSavedHistory).toHaveBeenCalledOnce()
  expect(onHistory).not.toHaveBeenCalled()
})

it('saves an edited model and tests only after the user confirms the disclosed request', async () => {
  const configure = vi.mocked(configureAi)
  configure.mockImplementation(async action => action.kind === 'test_connection' ? null : ai)
  const { onKeySaved } = setup()
  fireEvent.click(screen.getByRole('button', { name: 'AI 模型' }))
  const model = await screen.findByRole('textbox', { name: '模型名称' })
  fireEvent.change(model, { target: { value: 'deepseek-v4-pro' } })
  fireEvent.click(screen.getByRole('button', { name: '保存 AI 设置' }))
  await waitFor(() => expect(onKeySaved).toHaveBeenCalledOnce())
  expect(configure).toHaveBeenCalledWith({ kind: 'update', settings: {
    schema_version: 1, model: 'deepseek-v4-pro', mode: 'quiz', timeout_seconds: 60, system_prompt: null,
  } })

  const test = screen.getByRole('button', { name: '测试连接' })
  fireEvent.click(test)
  const dialog = screen.getByRole('alertdialog')
  expect(dialog.textContent).toContain('https://api.deepseek.com')
  expect(dialog.textContent).toContain('计费')
  expect(configure).not.toHaveBeenCalledWith({ kind: 'test_connection' })
  fireEvent.click(within(dialog).getByRole('button', { name: '开始测试' }))
  await screen.findByText('DeepSeek 连接测试通过。')
  expect(configure).toHaveBeenCalledWith({ kind: 'test_connection' })
})

it('clears entered credentials immediately and requires confirmation before deleting the saved key', async () => {
  const configure = vi.mocked(configureAi)
  configure.mockImplementation(async action => action.kind === 'get' ? ai : null)
  vi.mocked(saveAiKey).mockResolvedValue()
  const { onKeySaved } = setup()
  fireEvent.click(screen.getByRole('button', { name: 'AI 模型' }))
  await screen.findByDisplayValue('deepseek-flash')
  const field = screen.getByLabelText<HTMLInputElement>('DeepSeek API Key')
  fireEvent.change(field, { target: { value: 'synthetic-key' } })
  fireEvent.click(screen.getByRole('button', { name: '保存 Key' }))
  expect(field.value).toBe('')
  await screen.findByText('API Key 已加密保存。')
  expect(saveAiKey).toHaveBeenCalledWith('synthetic-key')
  expect(onKeySaved).toHaveBeenLastCalledWith('configured')
  fireEvent.click(screen.getByRole('button', { name: '删除 Key' }))
  expect(configure).not.toHaveBeenCalledWith({ kind: 'delete_key' })
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '确认删除' }))
  await screen.findByText('已删除本机保存的 API Key。')
  expect(configure).toHaveBeenCalledWith({ kind: 'delete_key' })
  expect(onKeySaved).toHaveBeenLastCalledWith('missing')
})

it('saves a mode change and restores the defaults only after confirmation', async () => {
  const configure = vi.mocked(configureAi)
  configure.mockImplementation(async action => action.kind === 'update' ? { ...ai, ...action.settings } : ai)
  setup()
  fireEvent.click(screen.getByRole('button', { name: '工作模式' }))
  const mode = await screen.findByRole<HTMLSelectElement>('combobox', { name: '工作模式' })
  fireEvent.change(mode, { target: { value: 'global_assistant' } })
  const prompt = '  合成提示词\n原样保存  '
  fireEvent.change(screen.getByRole('textbox', { name: '系统提示词' }), { target: { value: prompt } })
  fireEvent.click(screen.getByRole('button', { name: '保存 AI 设置' }))
  await screen.findByText('AI 设置已保存。')
  expect(configure).toHaveBeenCalledWith({ kind: 'update', settings: {
    schema_version: 1, model: 'deepseek-flash', mode: 'global_assistant', timeout_seconds: 60, system_prompt: prompt,
  } })
  fireEvent.click(screen.getByRole('button', { name: '恢复默认' }))
  expect(configure).not.toHaveBeenCalledWith({ kind: 'reset' })
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '确认恢复' }))
  await screen.findByText('已恢复默认 AI 设置。')
  expect(configure).toHaveBeenCalledWith({ kind: 'reset' })
  expect(mode.value).toBe('quiz')
})

it.each([false, true])('changes history consent only after confirmation (enabled=%s)', async historyEnabled => {
  const { onHistory } = setup(historyEnabled)
  fireEvent.click(screen.getByRole('button', { name: '隐私与安全' }))
  const action = historyEnabled ? '关闭会话保存' : '启用会话保存'
  fireEvent.click(screen.getByRole('button', { name: action }))
  const dialog = screen.getByRole('alertdialog')
  expect(dialog.textContent).toContain(historyEnabled ? '已保存的历史会保留在本机' : '会话标题和普通聊天消息以未加密形式保存在这台电脑')
  if (!historyEnabled) expect(dialog.textContent).toContain('提取内容、对该附件的直接回答及 API Key 不写入历史')
  fireEvent.click(within(dialog).getByRole('button', { name: '取消' }))
  expect(onHistory).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: action }))
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', {
    name: historyEnabled ? '确认关闭' : '确认启用',
  }))
  await waitFor(() => expect(onHistory).toHaveBeenCalledWith(!historyEnabled, true))
})


it('reads login registration without changing it and keeps the switch off on cancellation', async () => {
  const call = vi.mocked(invoke)
  call.mockResolvedValueOnce('disabled').mockRejectedValueOnce('cancelled').mockResolvedValueOnce('enabled')
  setup()
  fireEvent.click(screen.getByRole('button', { name: '通用' }))
  const control = await screen.findByRole<HTMLButtonElement>('switch', { name: '登录时启动' })
  await waitFor(() => expect(control.disabled).toBe(false))
  expect(call.mock.calls).toEqual([['login_start', { enabled: null }]])
  fireEvent.click(control)
  await waitFor(() => expect(control.disabled).toBe(false))
  expect(control.getAttribute('aria-checked')).toBe('false')
  fireEvent.click(control)
  await waitFor(() => expect(control.getAttribute('aria-checked')).toBe('true'))
  expect(call).toHaveBeenLastCalledWith('login_start', { enabled: true })
})

it('keeps another login registration untouched', async () => {
  vi.mocked(invoke).mockResolvedValueOnce('other')
  setup()
  fireEvent.click(screen.getByRole('button', { name: '通用' }))
  await screen.findByText('检测到其他版本的启动项，已保留原设置。')
  const control = screen.getByRole<HTMLButtonElement>('switch', { name: '登录时启动' })
  expect(control.disabled).toBe(true)
  fireEvent.click(control)
  expect(invoke).toHaveBeenCalledOnce()
})

it('discards unsaved credentials before changing destinations and disables testing until saved', async () => {
  const configure = vi.mocked(configureAi)
  configure.mockResolvedValue(ai)
  setup()
  fireEvent.click(screen.getByRole('button', { name: 'AI 模型' }))
  const address = await screen.findByRole('textbox', { name: 'API 地址' })
  fireEvent.change(screen.getByLabelText('DeepSeek API Key'), { target: { value: 'discard-me' } })
  fireEvent.change(address, { target: { value: 'https://compatible.example.org/v1' } })
  const field = screen.getByLabelText<HTMLInputElement>('DeepSeek API Key')
  expect(field.value).toBe('')
  expect(field.disabled).toBe(true)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '测试连接' }).disabled).toBe(true)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '删除 Key' }).disabled).toBe(true)
  expect(screen.getByRole<HTMLButtonElement>('switch', { name: '深度思考' }).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: '保存 AI 设置' }))
  await waitFor(() => expect(configure).toHaveBeenCalledWith({ kind: 'update',
    settings: expect.objectContaining({ compatible_origin: 'https://compatible.example.org/v1' }) }))
  expect(saveAiKey).not.toHaveBeenCalled()
})

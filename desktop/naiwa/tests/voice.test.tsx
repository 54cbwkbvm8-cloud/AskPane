// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { VoiceDialog, VoiceSettings } from '../src/components/voice'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  Channel: class { onmessage?: (value: unknown) => void },
}))
vi.mock('../src/desktop/api', () => ({ native: true, performPet: vi.fn().mockResolvedValue(undefined) }))

afterEach(() => { cleanup(); vi.mocked(invoke).mockReset() })

it('does not record or insert on open, requires explicit insertion after local editing', async () => {
  const insert = vi.fn()
  vi.mocked(invoke).mockResolvedValue({ text: '本地合成语音' })
  render(<VoiceDialog insert={insert} close={vi.fn()} />)
  expect(invoke).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('开始录音'))
  const field = await screen.findByLabelText('识别结果')
  expect(insert).not.toHaveBeenCalled()
  fireEvent.change(field, { target: { value: '  用户修订  ' } })
  fireEvent.click(screen.getByText('填入输入框'))
  expect(insert).toHaveBeenCalledWith('用户修订')
  expect(invoke).toHaveBeenCalledTimes(1)
  expect(invoke).toHaveBeenCalledWith('voice', expect.objectContaining({request: {kind:'record', device:''}}))
})

it('sends stop and cancel to the original operation and discards late results', async () => {
  let resolve!: (value: unknown) => void
  const pending = new Promise(done => { resolve = done })
  vi.mocked(invoke).mockReturnValueOnce(pending).mockResolvedValue({})
  const insert = vi.fn()
  const view = render(<VoiceDialog insert={insert} close={vi.fn()} />)
  fireEvent.click(screen.getByText('开始录音'))
  const id = (vi.mocked(invoke).mock.calls[0][1] as { id: number }).id
  fireEvent.click(screen.getByText('停止录音'))
  view.unmount()
  expect(invoke).toHaveBeenNthCalledWith(2, 'voice', expect.objectContaining({id, request:{kind:'stop'}}))
  expect(invoke).toHaveBeenNthCalledWith(3, 'voice', expect.objectContaining({id, request:{kind:'cancel'}}))
  await act(async () => { resolve({ text: '迟到的结果' }); await pending })
  expect(insert).not.toHaveBeenCalled()
})

it('model absence does not start a download without the user', async () => {
  vi.mocked(invoke).mockResolvedValue({ready:false, devices:[]})
  render(<VoiceSettings />)
  expect(invoke).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('检测设备与模型'))
  await screen.findByText('模型缺失或校验失败')
  expect(invoke).toHaveBeenCalledTimes(1)
  expect(invoke).toHaveBeenCalledWith('voice', expect.objectContaining({request:{kind:'status'}}))
})

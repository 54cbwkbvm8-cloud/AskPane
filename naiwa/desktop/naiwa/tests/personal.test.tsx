// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PersonalSettings, readStyle } from '../src/components/personal'

const mock = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mock.invoke, isTauri: () => true }))
afterEach(() => { cleanup(); mock.invoke.mockReset() })

it('never passes a user path to the picker and rejects remote background URLs', async () => {
  const style = { title: '', alias: '', fit: 'cover', dim: 55, blur: 0, color: false }
  mock.invoke.mockResolvedValueOnce({ style, photo: 'https://example.invalid/track' })
  await expect(readStyle('choose', style)).rejects.toBe('protocol')
  expect(mock.invoke).toHaveBeenCalledWith('chat_personalization', { action: { kind: 'choose', style } })
})

it('only applies the saved settings after a successful write', async () => {
  const change = vi.fn()
  render(<PersonalSettings saved={null} onChange={change} />)
  fireEvent.change(screen.getByLabelText('界面名称'), { target: { value: '  学习助手  ' } })
  const save = screen.getByRole('button', { name: '保存名称与背景' })
  mock.invoke.mockRejectedValueOnce('bad_input')
  fireEvent.click(save)
  await screen.findByText(/请检查名称/)
  expect(change).not.toHaveBeenCalled()
  const saved = { style: { title: '学习助手', alias: '', fit: 'cover', dim: 55, blur: 0, color: false }, photo: null }
  mock.invoke.mockResolvedValueOnce(saved)
  fireEvent.click(save)
  await screen.findByText(/已保存到本机/)
  expect(mock.invoke).toHaveBeenLastCalledWith('chat_personalization', { action: { kind: 'save', style: saved.style } })
  expect(change).toHaveBeenCalledWith(saved)
})

it('normalizes blur and dim slider fill positions across endpoints and midpoint', () => {
  render(<PersonalSettings saved={null} onChange={vi.fn()} />)
  const blur = screen.getByRole<HTMLInputElement>('slider', { name: '背景模糊' })
  for (const [value, percent] of [[0, '0%'], [12, '50%'], [24, '100%']] as const) {
    fireEvent.change(blur, { target: { value: String(value) } })
    expect(blur.style.getPropertyValue('--fill')).toBe(percent)
    expect(screen.getByText(`${value} px`)).toBeTruthy()
  }
  const dim = screen.getByRole<HTMLInputElement>('slider', { name: '背景遮罩' })
  for (const [value, percent] of [[0, '0%'], [50, '50%'], [100, '100%']] as const) {
    fireEvent.change(dim, { target: { value: String(value) } })
    expect(dim.style.getPropertyValue('--fill')).toBe(percent)
    expect(screen.getByText(`${value}%`)).toBeTruthy()
  }
})

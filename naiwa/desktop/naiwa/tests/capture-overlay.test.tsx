// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { CaptureOverlay } from '../src/pages/capture-overlay'

const transport = vi.hoisted(() => ({ manage: vi.fn(), read: vi.fn() }))
vi.mock('../src/desktop/api', async importOriginal => ({
  ...await importOriginal<typeof import('../src/desktop/api')>(),
  manageCapture: transport.manage,
  loadCaptureUrl: transport.read,
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('allows selecting and committing only once the snapshot has decoded', async () => {
  const release = vi.fn()
  vi.stubGlobal('URL', { revokeObjectURL: release })
  transport.manage.mockImplementation(async ({ kind }) => kind === 'frame'
    ? { kind: 'selecting', bounds: { x: -1200, y: 0, width: 1200, height: 800 } }
    : { kind: 'done' })
  transport.read.mockResolvedValue('blob:synthetic')
  const { container, unmount } = render(<CaptureOverlay />)
  const selection = screen.getByRole('region', { name: '截图选区' })
  const image = await waitFor(() => {
    const element = container.querySelector('img')
    expect(element).not.toBeNull()
    return element!
  })
  fireEvent.keyDown(selection, { key: 'Enter' })
  expect(screen.getByRole('status').textContent).toBe('正在加载截图…')
  expect(transport.manage).toHaveBeenCalledTimes(1)
  fireEvent.load(image)
  fireEvent.keyDown(selection, { key: 'Enter' })
  expect(screen.getByRole('status').textContent).toBe('600 × 400 像素')
  fireEvent.click(screen.getByRole('button', { name: '确认选区' }))
  await waitFor(() => expect(transport.manage).toHaveBeenCalledWith({
    kind: 'commit', selection: { start: [300, 200], end: [900, 600] },
  }))
  unmount()
  expect(release).toHaveBeenCalledWith('blob:synthetic')
})

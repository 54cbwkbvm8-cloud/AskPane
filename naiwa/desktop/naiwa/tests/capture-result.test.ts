// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { startCapture } from '../src/state/capture-result'
import type { CaptureReply } from '../src/desktop/api'

const manage = vi.hoisted(() => vi.fn())
vi.mock('../src/desktop/api', () => ({ manageCapture: manage }))
const bounds = { x: 0, y: 0, width: 3600, height: 2260 }
const preview = { kind: 'preview', image: { width: 900, height: 565, source: 'region' } }
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  manage.mockReset()
})

it('recovers a missing handoff using only the original request and ignores the late reply', async () => {
  vi.useFakeTimers()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  let late!: (reply: CaptureReply) => void
  manage.mockReturnValueOnce(new Promise<CaptureReply>(resolve => { late = resolve }))
    .mockResolvedValueOnce({ kind: 'pending' }).mockResolvedValueOnce(preview)
  const result = startCapture('region', bounds)
  const { request } = manage.mock.calls[0][0]
  await vi.advanceTimersByTimeAsync(3000)
  expect(manage).toHaveBeenCalledTimes(1)
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  await vi.advanceTimersByTimeAsync(1000)
  expect(await result).toEqual(preview)
  late({ kind: 'done' })
  window.dispatchEvent(new Event('focus'))
  expect(manage.mock.calls.map(([arg]) => arg)).toEqual([
    { kind: 'start', request, mode: 'region', bounds },
    { kind: 'outcome', request }, { kind: 'outcome', request },
  ])
  expect(vi.getTimerCount()).toBe(0)
})

it('propagates terminal cancellation without repeating consent or reading pixels', async () => {
  vi.useFakeTimers()
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  manage.mockReturnValueOnce(new Promise(() => {})).mockRejectedValueOnce('cancelled')
  const check = expect(startCapture('region', bounds)).rejects.toBe('cancelled')
  window.dispatchEvent(new Event('focus'))
  await check
  expect(manage).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
})

it('ends an unresponsive handoff without piling up parallel reads', async () => {
  vi.useFakeTimers()
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  manage.mockReturnValue(new Promise(() => {}))
  const check = expect(startCapture('screen', bounds)).rejects.toBe('timeout')
  await vi.advanceTimersByTimeAsync(120_000)
  await check
  expect(manage).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
})

it('normally resolves directly and removes listeners immediately', async () => {
  vi.useFakeTimers()
  manage.mockResolvedValueOnce(preview)
  expect(await startCapture('region', bounds)).toEqual(preview)
  window.dispatchEvent(new Event('focus'))
  document.dispatchEvent(new Event('visibilitychange'))
  expect(manage).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})

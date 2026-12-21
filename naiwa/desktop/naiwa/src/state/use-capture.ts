import { useCallback, useEffect, useRef, useState } from 'react'
import { startCapture } from './capture-result'
import { loadCaptureUrl, manageCapture, native, safeMessage, type CaptureDisplay, type CaptureInfo, type CaptureMode } from '../desktop/api'

export function useCapture(report: (message: string) => void) {
  const [entry, setEntry] = useState<{ mode: CaptureMode; displays: CaptureDisplay[] } | null>(null)
  const [picture, setPicture] = useState<(CaptureInfo & { url: string }) | null>(null)
  const [pending, setPending] = useState(false)
  const running = useRef(false)
  const revision = useRef(0)
  const objectUrl = useRef('')

  const forget = useCallback(() => {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    objectUrl.current = ''
    setPicture(null)
  }, [])

  const display = useCallback(async (info: CaptureInfo) => {
    const ticket = ++revision.current
    try {
      const url = await loadCaptureUrl()
      if (ticket !== revision.current) { URL.revokeObjectURL(url); return }
      forget()
      objectUrl.current = url
      setPicture({ ...info, url })
    } catch (error) {
      if (ticket === revision.current) report(safeMessage(error))
    }
  }, [forget, report])

  useEffect(() => () => {
    ++revision.current
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
  }, [])

  async function open(mode: CaptureMode) {
    if (!native || running.current) return
    try {
      const reply = await manageCapture({ kind: 'list' })
      if (reply.kind !== 'displays' || !reply.displays.length) throw 'capture_target'
      setEntry({ mode, displays: reply.displays })
    } catch (error) { report(safeMessage(error)) }
  }

  async function start(mode: CaptureMode, target: CaptureDisplay) {
    if (running.current) return
    running.current = true
    setPending(true)
    report('')
    try {
      const reply = await startCapture(mode, target.bounds)
      setEntry(null)
      forget()
      if (reply.kind === 'preview') await display(reply.image)
    } catch (error) {
      if (error === 'cancelled') setEntry(null)
      else report(safeMessage(error))
    } finally { setPending(false); running.current = false }
  }

  async function pick() {
    if (running.current || !native) return
    running.current = true
    const ticket = revision.current
    setPending(true)
    try {
      const reply = await manageCapture({ kind: 'pick_image' })
      if (ticket !== revision.current) { await manageCapture({ kind: 'clear' }); return }
      if (reply.kind === 'preview') await display(reply.image)
    } catch (error) {
      if (error !== 'cancelled') report(safeMessage(error))
    } finally { setPending(false); running.current = false }
  }

  async function process(kind: 'extract' | 'authorize', done: (value: string) => void) {
    if (!native || running.current || !picture) return
    running.current = true
    const current = revision.current
    setPending(true)
    try {
      const reply = await manageCapture({ kind, ticket: picture.ticket })
      if (current !== revision.current) return
      if (reply.kind === 'extracted') {
        if (reply.text.trim()) done(reply.text)
        else report('未识别到文字，请尝试缩小选区。')
      }
      if (reply.kind === 'authorized') done(reply.grant)
    } catch (error) {
      if (error !== 'cancelled') report(kind === 'extract' ? '无法在本机提取文字，请检查 Windows OCR 语言包或缩小选区。' : safeMessage(error))
    } finally { setPending(false); running.current = false }
  }

  async function remove() {
    ++revision.current
    forget()
    try { await manageCapture({ kind: 'clear' }) }
    catch (error) { report(safeMessage(error)) }
  }

  return { entry, open, pick, process, forget, close: () => { if (!running.current) setEntry(null) }, picture, start, pending, remove }
}

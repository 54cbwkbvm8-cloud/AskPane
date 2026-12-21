import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { loadCaptureUrl, manageCapture, safeMessage, type PixelBounds, type PixelPoint, type PixelSelection } from '../desktop/api'
import { Button } from '../components/ui/controls'

export function physicalPoint(client: PixelPoint, area: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, bounds: PixelBounds): PixelPoint {
  return [
    Math.min(bounds.width, Math.max(0, Math.round((client[0] - area.left) * bounds.width / Math.max(1, area.width)))),
    Math.min(bounds.height, Math.max(0, Math.round((client[1] - area.top) * bounds.height / Math.max(1, area.height)))),
  ]
}

function rectangle({ start, end }: PixelSelection) {
  return { x: Math.min(start[0], end[0]), y: Math.min(start[1], end[1]),
    width: Math.abs(start[0] - end[0]), height: Math.abs(start[1] - end[1]) }
}

export function CaptureOverlay() {
  const [bounds, setBounds] = useState<PixelBounds | null>(null)
  const [frame, setFrame] = useState('')
  const [imageLoaded, setImageLoaded] = useState(false)
  const [selection, setSelection] = useState<PixelSelection | null>(null)
  const [notice, setNotice] = useState('')
  const [working, setWorking] = useState(false)
  const selectionArea = useRef<HTMLDivElement>(null)
  const inFlight = useRef(false)
  const drag = useRef<PixelPoint | null>(null)
  const box = selection && rectangle(selection)

  useEffect(() => {
    let mounted = true
    let url = ''
    void Promise.all([manageCapture({ kind: 'frame' }), loadCaptureUrl()]).then(([reply, image]) => {
      if (!mounted) { URL.revokeObjectURL(image); return }
      url = image
      if (reply.kind === 'selecting') setBounds(reply.bounds)
      setFrame(url)
      selectionArea.current?.focus()
    }).catch(error => { if (mounted) setNotice(safeMessage(error)) })
    return () => { mounted = false; if (url) URL.revokeObjectURL(url) }
  }, [])

  function handlePointer(event: PointerEvent<HTMLDivElement>): PixelPoint | null {
    return bounds && physicalPoint([event.clientX, event.clientY], event.currentTarget.getBoundingClientRect(), bounds)
  }

  async function finish(confirm: boolean) {
    if (inFlight.current || (confirm && (!imageLoaded || !selection))) return
    inFlight.current = true
    setWorking(true)
    try {
      await manageCapture(confirm && selection ? { kind: 'commit', selection } : { kind: 'cancel' })
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      inFlight.current = false
      setWorking(false)
    }
  }

  function key(event: KeyboardEvent) {
    if (event.key === 'Escape') { event.preventDefault(); void finish(false); return }
    if (event.key === 'Enter' && event.target === selectionArea.current) {
      event.preventDefault()
      if (selection) { void finish(true); return }
      if (bounds && imageLoaded) setSelection({ start: [Math.round(bounds.width / 4), Math.round(bounds.height / 4)],
        end: [Math.round(bounds.width * 3 / 4), Math.round(bounds.height * 3 / 4)] })
      return
    }
    if (!bounds || !box || event.target !== selectionArea.current) return
    const directions: Record<string, PixelPoint> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const direction = directions[event.key]
    if (!direction) return
    event.preventDefault()
    const [dx, dy] = direction
    const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value))
    const x = event.shiftKey ? box.x : clamp(box.x + dx, bounds.width - box.width)
    const y = event.shiftKey ? box.y : clamp(box.y + dy, bounds.height - box.height)
    const right = clamp(x + box.width + (event.shiftKey ? dx : 0), bounds.width)
    const bottom = clamp(y + box.height + (event.shiftKey ? dy : 0), bounds.height)
    if (right - x >= 4 && bottom - y >= 4) setSelection({ start: [x, y], end: [right, bottom] })
  }

  return <section className="capture-overlay" aria-label="区域截图" onKeyDown={key}>
    <div ref={selectionArea} className="capture-selection" role="region" aria-label="截图选区" tabIndex={0}
      onPointerDown={event => {
        if (event.button !== 0 || working || !imageLoaded) return
        const point = handlePointer(event)
        if (!point) return
        event.currentTarget.focus()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = point
        setSelection({ start: point, end: point })
      }}
      onPointerMove={event => {
        const point = handlePointer(event)
        if (drag.current && point) setSelection({ start: drag.current, end: point })
      }}
      onPointerUp={event => {
        const point = handlePointer(event)
        if (drag.current && point) setSelection({ start: drag.current, end: point })
        drag.current = null
      }}
      onPointerCancel={() => { drag.current = null }}>
      {frame && <img alt="" draggable={false} src={frame} onLoad={() => setImageLoaded(true)}
        onError={() => setNotice('无法显示捕获的画面。请取消后重试。')} />}
      {bounds && box && <div className="capture-rectangle" style={{ left: `${box.x / bounds.width * 100}%`,
        top: `${box.y / bounds.height * 100}%`, width: `${box.width / bounds.width * 100}%`, height: `${box.height / bounds.height * 100}%` }} />}
    </div>
    <div className="capture-controls">
      <p role="status">{notice || (!imageLoaded ? '正在加载截图…' : box ? `${box.width} × ${box.height} 像素` : '拖动选区，或按 Enter 选择居中区域。')}</p>
      <Button onClick={() => void finish(false)} disabled={working}>取消</Button>
      <Button onClick={() => { setSelection(null); selectionArea.current?.focus() }} disabled={!selection || working}>重新选择</Button>
      <Button variant="primary" onClick={() => void finish(true)} disabled={!box || box.width < 4 || box.height < 4 || working}>确认选区</Button>
    </div>
  </section>
}

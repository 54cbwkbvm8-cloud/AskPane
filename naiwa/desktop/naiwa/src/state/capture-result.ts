import { manageCapture, type CaptureMode, type CaptureReply, type PixelBounds } from '../desktop/api'

// The native selector can stay open for 90 s. Only a visible main window
// with an outstanding user request may reconcile a lost IPC response.
// Neither a visibility change nor a timer can initiate a screen read.
export function startCapture(mode: CaptureMode, bounds: PixelBounds): Promise<CaptureReply> {
  const request = crypto.getRandomValues(new Uint32Array(1))[0]
  let reading = false
  let finished = false
  let timer: ReturnType<typeof setInterval>
  let deadline: ReturnType<typeof setTimeout>
  let reconcile: () => void
  return new Promise<CaptureReply>((resolve, reject) => {
    reconcile = () => {
      if (document.hidden || reading || finished) return
      reading = true
      void manageCapture({ kind: 'outcome', request }).then(reply => {
        if (reply.kind === 'preview') resolve(reply)
      }, reject).finally(() => { reading = false })
    }
    document.addEventListener('visibilitychange', reconcile)
    window.addEventListener('focus', reconcile)
    timer = setInterval(reconcile, 1000)
    deadline = setTimeout(() => reject('timeout'), 120_000)
    void manageCapture({ kind: 'start', request, mode, bounds }).then(resolve, reject)
  }).finally(() => {
    finished = true
    clearInterval(timer)
    clearTimeout(deadline)
    document.removeEventListener('visibilitychange', reconcile)
    window.removeEventListener('focus', reconcile)
  })
}

import { useEffect, useState } from 'react'
import { brandAppIcon } from '../design/brand'
import { useI18n } from '../design/i18n'
import { Button } from './ui/controls'

/**
 * Cold-start splash screen:
 * 1. Soft elastic entrance of the theme-matched AskPane rounded-square Logo.
 * 2. Continuous iOS "hello"-inspired cursive monoline SVG stroke animation writing "AskPane".
 * 3. Smooth fade-out (~2.0s normal, 0.35s when Reduce Motion is enabled), with subtle Skip button.
 */
export function SplashScreen({
  dark,
  reduced,
  onDone,
}: {
  dark: boolean
  reduced: boolean
  onDone: () => void
}) {
  const { isEn } = useI18n()
  const [exiting, setExiting] = useState(false)

  useEffect(() => {
    const exitDelay = reduced ? 240 : 1780
    const doneDelay = reduced ? 360 : 2120
    const t1 = window.setTimeout(() => setExiting(true), exitDelay)
    const t2 = window.setTimeout(() => onDone(), doneDelay)
    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
    }
  }, [reduced, onDone])

  // Flowing monoline cursive strokes inspired by iOS "hello" activation animation spelling "AskPane"
  const strokes = [
    // Cursive "A" (rising stem, apex loop, descending sweep + graceful crossbar into "s")
    { d: 'M 32 82 C 42 54, 54 22, 66 18 C 72 16, 75 26, 78 44 C 81 62, 85 78, 92 80 M 44 58 C 58 55, 76 52, 96 52', delay: '0.28s', dur: '0.42s' },
    // Crisp calligraphic "s" + flowing "k"
    { d: 'M 129 53 C 122 46, 108 49, 109 57 C 110 65, 132 65, 131 74 C 130 82, 113 83, 106 76', delay: '0.58s', dur: '0.26s' },
    { d: 'M 150 20 C 149 44, 148 64, 148 80 M 149 62 C 157 54, 168 47, 174 51 C 178 55, 162 65, 156 66 C 165 69, 173 79, 184 78', delay: '0.78s', dur: '0.32s' },
    // Capital cursive "P" (sweeping tall stem + airy upper bowl)
    { d: 'M 206 82 C 210 56, 214 32, 220 20 C 234 16, 256 20, 256 36 C 256 50, 236 56, 214 54', delay: '0.96s', dur: '0.32s' },
    // Flowing cursive "ane" connected ligature
    { d: 'M 278 56 C 266 52, 254 64, 258 74 C 262 82, 276 76, 282 60 C 282 72, 286 80, 294 78 C 302 76, 308 58, 312 56 C 314 64, 310 78, 310 78 C 316 64, 328 54, 336 58 C 340 60, 336 76, 344 78 C 354 80, 368 72, 376 62 C 382 54, 374 48, 366 56 C 358 64, 360 78, 374 80 C 386 81, 396 74, 404 66', delay: '1.16s', dur: '0.56s' },
  ]

  return <div className={`splash-overlay${exiting ? ' is-exiting' : ''}${reduced ? ' is-reduced' : ''}`}
    role="status" aria-label={isEn ? 'Starting AskPane' : '正在启动 AskPane'}>
    <div className="splash-stage">
      <div className="splash-logo-wrap">
        <img className="splash-logo" src={brandAppIcon(dark)} alt="" />
      </div>
      <svg className="splash-wordmark" viewBox="0 0 432 104" width="320" height="77" aria-label="AskPane" role="img">
        <defs>
          <linearGradient id="askpane-ink-grad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--app-text)" />
            <stop offset="55%" stopColor="var(--app-text)" />
            <stop offset="100%" stopColor="var(--app-muted)" />
          </linearGradient>
        </defs>
        {strokes.map((stroke, idx) => (
          <path
            key={idx}
            className="splash-stroke"
            d={stroke.d}
            pathLength={1000}
            fill="none"
            stroke="url(#askpane-ink-grad)"
            strokeWidth="4.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{
              animationDelay: stroke.delay,
              animationDuration: stroke.dur,
            }}
          />
        ))}
      </svg>
    </div>
    <Button type="button" variant="ghost" className="splash-skip" onClick={onDone}>
      {isEn ? 'Skip' : '跳过'}
    </Button>
  </div>
}

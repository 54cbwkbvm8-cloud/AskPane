import { Button, Textarea } from './ui/controls'
import { useState } from 'react'

/** Keep line breaks and table columns intact. Only join single spaces inside numbers on request. */
export function joinDigits(text: string) {
  return text.replace(/(\d) (?=\d)/g, '$1')
}

export function appendExtract(draft: string, text: string) {
  return draft && !draft.endsWith('\n') ? draft + '\n' + text : draft + text
}

export function OcrReview({ original, value, change }: {
  original: string
  value: string
  change: (text: string) => void
}) {
  const [before, setBefore] = useState<string>()
  const joined = joinDigits(value)
  return <section className="ocr-review">
    <label htmlFor="ocr-transcript">本机识别结果</label>
    <p className="muted" id="ocr-help">请对照原图校对数字、标点、公式和表格。填入后仍需手动发送。</p>
    <Textarea id="ocr-transcript" aria-describedby="ocr-help" className="ui-field" spellCheck={false}
      value={value} onChange={event => { setBefore(undefined); change(event.target.value) }} />
    <div>
      {before !== undefined ? <Button type="button" onClick={() => {
        change(before); setBefore(undefined)
      }}>撤销合并</Button> : joined !== value && <Button type="button" onClick={() => {
        setBefore(value); change(joined)
      }}>合并数字间的单空格</Button>}
      {value !== original && <Button type="button" onClick={() => {
        setBefore(undefined); change(original)
      }}>恢复识别原文</Button>}
    </div>
  </section>
}

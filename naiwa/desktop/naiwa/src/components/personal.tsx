import { invoke } from '@tauri-apps/api/core'
import { useState } from 'react'
import { native, safeMessage } from '../desktop/api'
import { SettingsRow, SettingsSection } from './layout'
import { Button, Input, Switch } from './ui/controls'

const defaults = { title: '', alias: '', fit: 'cover', blur: 0, dim: 55, color: false }
export type Personal = { style: typeof defaults; photo: string | null }
type Kind = 'save' | 'choose' | 'clear' | 'load'

export async function readStyle(kind: Kind = 'load', style = defaults) {
  const action = kind === 'load' || kind === 'clear' ? { kind } : { kind, style }
  const saved = await invoke<Personal | null>('chat_personalization', { action })
  if (saved?.photo && (!saved.photo.startsWith('data:image/png;base64,') || saved.photo.length > 8 * 1024 * 1024)) throw 'protocol'
  return saved
}

export function Wallpaper({ saved }: { saved: Personal | null }) {
  if (!saved?.photo) return null
  const { fit, blur, color, dim } = saved.style
  return <div className="backdrop-picture" aria-hidden="true">
    <img alt="" src={saved.photo} style={{ objectFit: fit === 'center' ? 'none' : fit === 'contain' ? 'contain' : 'cover',
      filter: 'grayscale(' + (color ? 0 : 1) + ') blur(' + blur + 'px)', opacity: 1 - dim / 100 }} />
  </div>
}

export function PersonalSettings({ saved, onChange }: { saved: Personal | null; onChange: (value: Personal | null) => void }) {
  const [style, setStyle] = useState(saved?.style ?? defaults)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  function change(patch: Partial<typeof defaults>) {
    setNotice('')
    setStyle(current => ({ ...current, ...patch }))
  }
  async function apply(kind: Kind) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      const value = await readStyle(kind, { ...style, title: style.title.trim(), alias: style.alias.trim() })
      setStyle(value?.style ?? defaults)
      onChange(value)
      setNotice(value ? '已保存到本机。' : '已恢复品牌名称和默认背景。')
    } catch (error) {
      setNotice(error === 'cancelled' ? '已取消，未更改。' : error === 'bad_input' ? '请检查名称或图片格式。图片最多 20 MiB，最长边 8192 像素，总计不超过 2400 万像素。' : safeMessage(error))
    } finally { setBusy(false) }
  }
  return <SettingsSection title="名称与聊天背景">
    <SettingsRow title="界面名称" description="留空使用 AskPane。">
      <Input aria-label="界面名称" maxLength={32} value={style.title} disabled={busy} placeholder="AskPane" onChange={e => change({ title: e.target.value })} />
    </SettingsRow>
    <SettingsRow title="软件别名" description="显示在托盘和任务栏，不改变安装名称。">
      <Input aria-label="软件别名" maxLength={32} value={style.alias} disabled={busy} placeholder="AskPane" onChange={e => change({ alias: e.target.value })} />
    </SettingsRow>
    <SettingsRow title="本机背景" description="选择后会一并保存当前设置。本机保留压缩后的图片，最长边 1600 像素，不随消息发送。">
      {saved?.photo && <img className="wallpaper-thumb" src={saved.photo} alt="当前背景" />}
      <Button disabled={busy || !native} onClick={() => void apply('choose')}>选择并应用图片</Button>
    </SettingsRow>
    <SettingsRow title="显示方式" description="填充会裁掉超出聊天区域的部分。">
      <select className="ui-field" aria-label="背景显示方式" disabled={busy} value={style.fit} onChange={e => change({ fit: e.target.value })}>
        <option value="cover">填充</option><option value="contain">完整显示</option><option value="center">居中</option>
      </select>
    </SettingsRow>
    <SettingsRow title="保留彩色" description="关闭时使用灰度背景。"><Switch aria-label="保留彩色" checked={style.color} disabled={busy} onCheckedChange={color => change({ color })} /></SettingsRow>
    <SettingsRow title="模糊" description={style.blur + ' px'}><Input type="range" aria-label="背景模糊" min={0} max={24} value={style.blur} disabled={busy} onChange={e => change({ blur: e.target.valueAsNumber })} /></SettingsRow>
    <SettingsRow title="背景遮罩" description={style.dim + '%'}><Input type="range" aria-label="背景遮罩" min={0} max={100} value={style.dim} disabled={busy} onChange={e => change({ dim: e.target.valueAsNumber })} /></SettingsRow>
    <SettingsRow title="应用设置" description={notice || '恢复默认仅清除本机背景副本和名称。'}>
      <Button disabled={busy || !native} onClick={() => void apply('clear')}>恢复名称与背景</Button>
      <Button disabled={busy || !native} variant="primary" onClick={() => void apply('save')}>保存名称与背景</Button>
    </SettingsRow>
  </SettingsSection>
}

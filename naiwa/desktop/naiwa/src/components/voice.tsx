import { Channel, invoke } from '@tauri-apps/api/core'
import { useEffect, useRef, useState } from 'react'
import { native, performPet } from '../desktop/api'
import { SettingsRow, SettingsSection } from './layout'
import { Button, Textarea } from './ui/controls'
import { Dialog, Select } from './ui/surfaces'

type Action = { kind: 'status' | 'import' | 'cancel' | 'stop' } | { kind: 'download'; source: string } | { kind: 'record'; device: string }
type Reply = { ready?: boolean; devices?: string[]; text?: string; error?: string; phase?: string; progress?: number }
const problems: Record<string, string> = {
  model: '请先在设置的“语音”中下载或导入模型。',
  cancelled: '已取消', silence: '未检测到语音，请重试。', speech: '未能识别，请重新录音。',
  audio: '请检查麦克风权限、输入设备与本地识别组件。', busy: '请等待上一项语音操作结束。',
  timeout: '操作超时，请重试。', operation: '操作失败，请检查网络或模型文件的完整性。',
}
let serial = 0
function call(id: number, request: Action, progress?: (event: Reply) => void) {
  const events = new Channel<Reply>()
  if (progress) events.onmessage = progress
  return invoke<Reply>('voice', { id, request, events })
}
function useVoice() {
  const active = useRef(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  function control(kind: 'stop' | 'cancel') {
    if (active.current) void call(active.current, { kind }).catch(() => undefined)
  }
  useEffect(() => () => {
    const id = active.current
    active.current = 0
    if (id) void call(id, { kind: 'cancel' }).catch(() => undefined)
  }, [])
  async function run(request: Action, label: string, done: (reply: Reply) => void) {
    if (active.current) return
    const id = ++serial
    active.current = id
    setBusy(true)
    setMessage(label)
    try {
      const reply = await call(id, request, update => {
        if (active.current !== id) return
        if (update.phase === 'recording') {
          void performPet('listening', false).catch(() => undefined)
          setMessage('正在聆听 · 静音 1.5 秒后停止')
        }
        else if (update.phase === 'recognizing') setMessage('正在本地识别…')
        else if (typeof update.progress === 'number') setMessage('下载中 ' + update.progress + '%')
      })
      if (id !== active.current) return
      if (reply.error) throw reply.error
      setMessage('')
      done(reply)
    } catch (error) {
      if (id === active.current) setMessage(problems[String(error)] ?? problems.operation)
    } finally {
      if (request.kind === 'record') void performPet('idle', false).catch(() => undefined)
      if (id === active.current) { active.current = 0; setBusy(false) }
    }
  }
  return { run, busy, control, message }
}

const deviceKey = 'naiwa.voice.input'
function selectedDevice() {
  try { return localStorage.getItem(deviceKey) ?? '' } catch { return '' }
}

export function VoiceSettings() {
  const { run, control, message, busy } = useVoice()
  const [devices, setDevices] = useState<string[]>([])
  const [device, setDevice] = useState(selectedDevice)
  const [source, setSource] = useState('github_release')
  const [ready, setReady] = useState<boolean>()
  const [download, setDownload] = useState(false)
  const [saveError, setSaveError] = useState(false)
  function apply(reply: Reply) {
    setReady(reply.ready)
    if (reply.devices) setDevices(reply.devices)
  }
  return <SettingsSection title="本地语音识别">
    <SettingsRow title="SenseVoice · 离线识别" description={ready === undefined ? '检测已安装的模型与输入设备，不会开始录音。' : ready ? '模型校验通过' : '模型缺失或校验失败'}>
      <Button disabled={!native || busy} onClick={() => void run({ kind: 'status' }, '检测中…', apply)}>检测设备与模型</Button>
    </SettingsRow>
    <SettingsRow title="麦克风" description={saveError ? '设备选择未保存' : device || '使用系统默认输入'}>
      <Select label="麦克风" value={device || 'default'} options={[{ label: '系统默认', value: 'default' }, ...Array.from(new Set([device, ...devices])).filter(Boolean).map(name => ({ label: name, value: name }))]}
        onChange={name => {
          const next = name === 'default' ? '' : name
          try { localStorage.setItem(deviceKey, next); setDevice(next); setSaveError(false) } catch { setSaveError(true) }
        }} />
    </SettingsRow>
    <SettingsRow title="本地导入" description="选择 model.int8.onnx，确认同目录有 tokens.txt。两项均需通过 SHA-256 校验。">
      <Button disabled={!native || busy} onClick={() => { setDownload(false); void run({ kind: 'import' }, '等待选择与校验…', apply) }}>选择模型</Button>
    </SettingsRow>
    <SettingsRow title="下载来源" description="仅在点击下载后连接所选站点。模型约 239 MB，归档下载可能更大。">
      <Select label="下载来源" value={source} options={[{ label: 'GitHub', value: 'github_release' }, { label: 'HF Mirror', value: 'hf_mirror' }]} onChange={setSource} />
    </SettingsRow>
    <SettingsRow title="安装模型" description={message || '下载完成后将自动校验。'}>
      {busy && download ? <Button onClick={() => control('cancel')}>取消下载</Button> :
        <Button disabled={!native || busy} onClick={() => { setDownload(true); void run({ kind: 'download', source }, '正在连接…', apply) }}>下载并校验</Button>}
    </SettingsRow>
  </SettingsSection>
}

export function VoiceDialog({ close, insert }: { close: () => void; insert: (text: string) => void }) {
  const { run, control, message, busy } = useVoice()
  const [text, setText] = useState('')
  useEffect(() => {
    function hide() { if (document.hidden) close() }
    document.addEventListener('visibilitychange', hide)
    return () => document.removeEventListener('visibilitychange', hide)
  }, [close])
  return <Dialog open title="语音输入" description="音频只在本机处理。最多录制 60 秒，识别后可编辑并填入输入框。"
    onOpenChange={open => { if (!open) close() }} actions={<>
      <Button onClick={close}>取消</Button>
      {busy ? <Button onClick={() => control('stop')}>停止录音</Button> :
        <Button onClick={() => void run({ kind: 'record', device: selectedDevice() }, '正在准备…', result => setText(result.text ?? ''))}>{text ? '重新录音' : '开始录音'}</Button>}
      <Button variant="primary" disabled={busy || !text.trim()} onClick={() => insert(text.trim())}>填入输入框</Button>
    </>}>
    <p role="status" className="setting-notice">{busy && <span className="voice-pulse" />}{message}</p>
    {text && <Textarea aria-label="识别结果" value={text} disabled={busy} onChange={event => setText(event.target.value)} />}
  </Dialog>
}

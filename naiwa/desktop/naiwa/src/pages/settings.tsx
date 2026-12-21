import { withPet } from '../desktop/edition'
import { PersonalSettings, type Personal } from '../components/personal'
import { VoiceSettings } from '../components/voice'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { version } from '../../package.json'
import { SettingsNavigation, SettingsRow, SettingsSection } from '../components/layout'
import type { IconName } from '../components/icons'
import { ProfileAvatar } from '../components/profile-avatar'
import { Badge, Button, Input, Switch, Textarea } from '../components/ui/controls'
import { AlertDialog, SegmentedControl } from '../components/ui/surfaces'
import { configureAi, getWindowOptions, native, performPet, safeMessage, saveAiKey, saveWindowOpacity, updateWindow,
  type Persona, type AiSettings, type AiSettingsInput, type AiStatus, type PetAction, type PetStatus, type WindowAction } from '../desktop/api'
import { themes, type Emphasis, type Theme } from '../design/theme'
import { ShortcutSettings } from './shortcut-settings'

type SettingsProps = {
  startCategory?: string
  theme: Theme
  setTheme: (theme: Theme) => void
  reduced: boolean
  setReduced: (reduced: boolean) => void
  dark: boolean
  aiStatus: AiStatus | null
  onKeySaved: (credential: AiStatus['credential']) => void
  historyEnabled: boolean
  restoreLast: boolean
  onHistory: (enabled: boolean, restoreLast: boolean) => Promise<boolean>
  onDeleteSavedHistory: () => Promise<boolean>
  emphasis: Emphasis
  setEmphasis: (value: Emphasis) => void
  fontScale: number
  setFontScale: (value: number) => void
  personal: Personal | null
  onPersonal: (value: Personal | null) => void
  assistantAvatar: string | null
  onAssistantChange: (value: string | null) => void
  userAvatar: string | null
  onAvatarChange: (value: string | null) => void
}

const availableThemes = themes.map(([value, label]) => ({ value, label }))
const emphasisOptions = [{ value: 'light', label: '轻' }, { value: 'lighter', label: '更轻' }, { value: 'faint', label: '最轻' }]
const fontOptions = [90, 100, 110, 120].map(value => ({ value: String(value), label: `${value}%` }))
const aiOrigin = 'https://api.deepseek.com'
const categories: { id: string; label: string; icon: IconName; description: string }[] = [
  { id: 'general', label: '通用', icon: 'settings', description: '调整应用窗口的显示方式。' },
  { id: 'appearance', label: '外观', icon: 'sun', description: '选择配色与页面动效。' },
  { id: 'models', label: 'AI 模型', icon: 'model', description: '设置服务地址、模型、超时与凭据。' },
  { id: 'modes', label: '工作模式', icon: 'chat', description: '选择回答方式与系统提示词。' },
  { id: 'shortcuts', label: '快捷键', icon: 'keyboard', description: '从 Windows 桌面快速唤出助手。' },
  { id: 'voice', label: '语音', icon: 'mic', description: '语音输入与本地识别。' },
  { id: 'pet', label: '桌宠', icon: 'capture', description: '管理当前桌宠会话。' },
  { id: 'personal', label: '个性化', icon: 'user', description: '管理显示在界面中的品牌与头像。' },
  { id: 'privacy', label: '隐私与安全', icon: 'shield', description: '查看密钥存储和本地数据的处理方式。' },
  { id: 'about', label: '关于', icon: 'info', description: '关于 AskPane。' },
]
const windowRows = [
  ['topmost', '保持置顶', '在普通桌面窗口上方显示'],
  ['passive', '唤出时不抢焦点', '点击输入框或托盘图标进入正常输入模式'],
  ['compact', '紧凑窗口', '缩小原生窗口，适合桌面边缘'],
  ['close_to_tray', '关闭时隐藏到托盘', '关闭后仍可从通知区或全局快捷键唤回。'],
  ['restore_position', '记住窗口位置和大小', '下次启动时还原到可用显示器范围内。'],
] as const

type AiDraft = Pick<AiSettingsInput, 'model' | 'mode'> & { timeout: string; prompt: string; persona?: Persona; address: string; thinking: boolean }

function requireSettings(result: AiSettings | null) {
  if (!result) throw 'config_error'
  return result
}

function draftFor(settings: AiSettings): AiDraft {
  return { address: settings.compatible_origin ?? aiOrigin, thinking: !!settings.thinking, model: settings.model, mode: settings.mode, timeout: String(settings.timeout_seconds), prompt: settings.system_prompt ?? '', persona: settings.persona }
}

function AiPreferences({ category, aiStatus, onSaved }: {
  category: 'models' | 'modes'; aiStatus: AiStatus | null; onSaved: (credential: AiStatus['credential']) => void
}) {
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [draft, setDraft] = useState<AiDraft | null>(null)
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')
  const [attempt, setAttempt] = useState(0)
  const models = category === 'models'

  useEffect(() => {
    if (!native) return
    let active = true
    void configureAi({ kind: 'get' }).then(requireSettings).then(result => {
      if (!active) return
      setSettings(result)
      setDraft(draftFor(result))
    }).catch(error => { if (active) setNotice(safeMessage(error)) })
    return () => { active = false }
  }, [attempt])

  async function perform(operation: () => Promise<void>) {
    setWorking(true)
    setNotice('')
    try {
      await operation()
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  function accept(result: AiSettings | null, message: string) {
    const next = requireSettings(result)
    setSettings(next)
    setDraft(draftFor(next))
    setNotice(message)
    onSaved(next.credential)
  }

  if (!native) return <SettingsSection title={models ? 'AI 服务' : '工作模式'}>
    <SettingsRow title={models ? 'DeepSeek 官方 API' : '回答方式'} description={models ? aiOrigin : modeLabel(aiStatus?.mode)} />
    <SettingsRow title="桌面设置" description="请在 Windows 桌面版修改 AI 配置。" />
  </SettingsSection>

  if (!settings || !draft) return <SettingsSection title="AI 设置">
    <SettingsRow title={notice ? '无法读取 AI 设置' : '正在读取 AI 设置'} description={notice || aiOrigin}>
      {notice && <Button onClick={() => { setNotice(''); setAttempt(value => value + 1) }}>重新读取</Button>}
    </SettingsRow>
  </SettingsSection>

  const saved = settings
  const current = draft
  const endpoint = current.address.trim().replace(/\/$/, '').toLowerCase()
  const custom = endpoint !== aiOrigin
  const canThink = !custom && ['deepseek-flash', 'deepseek-v4-pro'].includes(current.model)
  const changedTarget = endpoint !== saved.origin
  const label = saved.compatible_origin ? '兼容服务' : 'DeepSeek'
  const unsupported = changedTarget || saved.source === 'legacy_invalid'
  const credentialConfigured = saved.credential === 'configured'
  const settingSummary = changedTarget ? '先保存服务地址，再单独配置该地址的 Key。已有凭据不会转移。' : unsupported ? '旧配置无法安全读取。请保存此处的设置或恢复默认后再连接。'
    : saved.source === 'legacy' ? '当前值来自旧版。保存后将使用新版设置文件。' : '更改将在之后的请求中生效。'

  const persona: Persona = current.persona ?? { strength: 'light', style: 'classmate', prompt: '' }
  function update<K extends keyof AiDraft>(field: K, value: AiDraft[K]) {
    setDraft(previous => previous && { ...previous, [field]: value })
  }

  function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const timeout = Number(current.timeout)
    const prompt = current.prompt.trim() ? current.prompt : null
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(current.model)) {
      setNotice('模型名称限 1 至 128 个字母、数字、点、下划线或连字符，且须以字母或数字开头。')
      return
    }
    if (!/^[0-9]+$/.test(current.timeout) || timeout < 1 || timeout > 300) {
      setNotice('请输入 1 至 300 之间的整数秒数。')
      return
    }
    if (prompt && (new TextEncoder().encode(prompt).length > 4096 || Array.from(prompt).some(character =>
      /\p{Cc}/u.test(character) && character !== '\n' && character !== '\r' && character !== '\t'))) {
      setNotice('系统提示词最多 4,096 个 UTF-8 字节，只允许换行和制表等常用空白字符。')
      return
    }
    if (custom && !/^https:\/\/(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}(?:\/v1)?$/.test(endpoint)) {
      setNotice('仅支持公网 HTTPS 域名，可带 /v1。请移除端口、参数、账号和其他路径。')
      return
    }
    const next: AiSettingsInput = { ...(custom ? { compatible_origin: endpoint } : {}),
      ...(canThink && current.thinking ? { thinking: true } : {}), schema_version: 1, model: current.model, mode: current.mode,
      timeout_seconds: timeout, system_prompt: prompt, ...(current.persona ? { persona: current.persona } : {}) }
    void perform(async () => accept(await configureAi({ kind: 'update', settings: next }), 'AI 设置已保存。'))
  }

  function saveCredential(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const field = event.currentTarget.elements.namedItem('api-key')
    if (!(field instanceof HTMLInputElement)) return
    const key = field.value.trim()
    field.value = ''
    if (!key) return
    if (key.length > 512 || !/^[!-~]+$/.test(key)) { setNotice('API Key 只接受无空格的可打印字符。'); return }
    void perform(async () => {
      if (changedTarget || unsupported) return
      if (saved.compatible_origin) await saveAiKey(key, saved.compatible_origin)
      else await saveAiKey(key)
      setSettings(previous => previous && { ...previous, credential: 'configured' })
      setNotice('API Key 已加密保存。')
      onSaved('configured')
    })
  }

  return <>
    <SettingsSection title={models ? 'AI 服务' : '回答方式'}>
      {models && <SettingsRow title={saved.compatible_origin ? "OpenAI 兼容接口" : "DeepSeek 官方 API"} description={saved.origin}><Badge>{saved.compatible_origin ? "仅文字" : "官方"}</Badge></SettingsRow>}
      <form onSubmit={saveSettings} noValidate>
        {models ? <>
          <SettingsRow id="ai-address" title="API 地址" description="兼容服务仅支持公网 HTTPS 域名，可带 /v1。对话上下文也会发送给该服务，切换前建议新建会话。">
            <Input aria-labelledby="ai-address" autoComplete="off" spellCheck={false} maxLength={260}
              value={current.address} disabled={working} onChange={event => update('address', event.target.value)} />
          </SettingsRow>
          <SettingsRow id="setting-ai-model" title="模型名称" description={custom ? "填写服务商的文本模型 ID。" : "deepseek-flash 支持图片，deepseek-v4-pro 仅文字。"}>
            <Input aria-labelledby="setting-ai-model" value={current.model} maxLength={128} disabled={working}
              onChange={event => update('model', event.target.value)} />
          </SettingsRow>
          <SettingsRow id="ai-thinking" title="深度思考" description={canThink ? '开启后可能增加回复耗时和费用。' : '仅适用于已确认支持的官方模型。'}>
            <Switch aria-labelledby="ai-thinking" checked={canThink && current.thinking} disabled={working || !canThink} onCheckedChange={value => update('thinking', value)} />
          </SettingsRow>
          <SettingsRow id="setting-ai-timeout" title="请求超时" description="整数，1 至 300 秒。">
            <Input aria-labelledby="setting-ai-timeout" type="number" inputMode="numeric" min={1} max={300} value={current.timeout}
              disabled={working} onChange={event => update('timeout', event.target.value)} />
          </SettingsRow>
        </> : <>
          <SettingsRow id="setting-ai-mode" title="工作模式" description="搜题模式按步骤作答，助手模式直接回答。">
            <select className="ui-field" aria-labelledby="setting-ai-mode" value={current.mode} disabled={working}
              onChange={event => update('mode', event.target.value === 'quiz' ? 'quiz' : 'global_assistant')}>
              <option value="quiz">搜题模式</option><option value="global_assistant">助手模式</option>
            </select>
          </SettingsRow>
          <SettingsRow title="助手人设" description="控制语气强度，不影响搜题步骤和安全规则。">
            <select className="ui-field" aria-label="人设强度" disabled={working} value={persona.strength}
              onChange={event => update('persona', { ...persona, strength: event.target.value as Persona['strength'] })}>
              <option value="off">关闭</option><option value="light">轻度</option><option value="full">完整</option>
            </select>
          </SettingsRow>
          {persona.strength !== 'off' && <>
            <SettingsRow title="说话风格" description="选择助手的回答语气。">
              <select className="ui-field" aria-label="说话风格" disabled={working} value={persona.style}
                onChange={event => update('persona', { ...persona, style: event.target.value as Persona['style'] })}>
                <option value="classmate">池边同桌</option><option value="lab">实验室伙伴</option><option value="slow">慢慢游</option>
              </select>
            </SettingsRow>
            <SettingsRow title="语气偏好" description="随请求发给当前服务，请勿填写个人隐私或密钥。">
              <Textarea aria-label="语气偏好" value={persona.prompt} rows={3} maxLength={1200} disabled={working}
                onChange={event => update('persona', { ...persona, prompt: event.target.value })} />
            </SettingsRow>
          </>}
          <SettingsRow id="setting-ai-prompt" title="系统提示词" description="留空使用模式默认提示词。自定义内容将随聊天请求发给当前服务。">
            <Textarea aria-labelledby="setting-ai-prompt" value={current.prompt} rows={4} maxLength={4096} disabled={working}
              style={{ width: 'min(300px, 100%)', resize: 'vertical' }} onChange={event => update('prompt', event.target.value)} />
          </SettingsRow>
        </>}
        <SettingsRow title="AI 配置" description={settingSummary}>
          <AlertDialog title="恢复默认 AI 设置" description="恢复默认模型、工作模式和超时，并清除自定义系统提示词。已保存的 API Key 会保留。" confirm="确认恢复"
            trigger={<Button disabled={working}>恢复默认</Button>}
            onConfirm={() => void perform(async () => accept(await configureAi({ kind: 'reset' }), '已恢复默认 AI 设置。'))} />
          <Button type="submit" variant="primary" disabled={working}>保存 AI 设置</Button>
        </SettingsRow>
      </form>
    </SettingsSection>
    {models && <SettingsSection title="凭据与连接">
      <form key={saved.origin} onSubmit={saveCredential}>
        <SettingsRow title={label + " API Key"} description={credentialConfigured ? '已由 Windows 加密保存。输入新 Key 可替换。' : '未保存。输入后由 Windows 加密保存。'}>
          <Input key={saved.origin + String(changedTarget)} name="api-key" aria-label={label + " API Key"} type="password" autoComplete="off" maxLength={512} required
            disabled={working || unsupported} />
          <Button type="submit" disabled={working || unsupported}>保存 Key</Button>
          <AlertDialog title="删除本机 API Key" description="此操作会移除本机 Windows 账户为当前服务保存的 API Key。再次使用时需要重新输入。"
            confirm="确认删除" trigger={<Button disabled={working || changedTarget || !credentialConfigured}>删除 Key</Button>}
            onConfirm={() => void perform(async () => {
              await configureAi(saved.compatible_origin ? { kind: 'delete_key', target: saved.compatible_origin } : { kind: 'delete_key' })
              setSettings(previous => previous && { ...previous, credential: 'missing' })
              setNotice('已删除本机保存的 API Key。')
              onSaved('missing')
            })} />
        </SettingsRow>
      </form>
      <SettingsRow title="连接测试" description="使用已保存的模型和 Key 发送简短测试请求。服务商可能计费。">
        <AlertDialog title={`测试 ${label} 连接`} confirm="开始测试"
          description={`将向 ${saved.origin} 发送固定测试文本，最多请求 1 个输出 token，可能产生计费。聊天记录和附件不会发送。`}
          trigger={<Button disabled={working || unsupported || !credentialConfigured}>测试连接</Button>}
          onConfirm={() => void perform(async () => {
            setNotice('正在测试连接…')
            await configureAi({ kind: 'test_connection' })
            setNotice(label + ' 连接测试通过。')
          })} />
      </SettingsRow>
    </SettingsSection>}
    {notice && <p className="setting-notice" role="status">{notice}</p>}
  </>
}

function ManualBrowser() {
  const [waiting, setWaiting] = useState(false)
  const [result, setResult] = useState('')
  async function run(action: 'import' | 'open' | 'close') {
    setWaiting(true)
    try {
      const state = await invoke<string>('official_browser', { action })
      setResult(state === 'missing' ? '未安装或未通过校验。请导入匹配的官方网页组件 ZIP。'
        : state === 'installed' ? '组件校验通过。' : state === 'started' ? '已请求打开独立浏览器。' : '已关闭独立浏览器。')
    } catch (error) {
      setResult(error === 'cancelled' ? '已取消。' : error === 'busy' ? '请先关闭独立浏览器。' : '组件操作失败，请检查版本及文件完整性。')
    } finally { setWaiting(false) }
  }
  return <SettingsSection title="独立官网浏览器（可选）">
    <SettingsRow title="手动浏览" description="非官方组件。独立保存登录状态及缓存，网站处理你输入的内容。不会同步 API 对话或自动操作网页。">
      <Button disabled={!native || waiting} onClick={() => void run('open')}>打开</Button>
      <Button disabled={!native || waiting} onClick={() => void run('close')}>关闭</Button>
    </SettingsRow>
    <SettingsRow title="本地组件" description={result || '仅接受固定清单和文件哈希均匹配的组件。'}>
      <Button disabled={!native || waiting} onClick={() => void run('import')}>导入 ZIP</Button>
    </SettingsRow>
  </SettingsSection>
}

function modeLabel(mode?: AiStatus['mode']) {
  return mode === 'global_assistant' ? '助手模式' : '搜题模式'
}

function HistoryPreferences({ historyEnabled, restoreLast, onHistory, onDeleteSavedHistory }:
  Pick<SettingsProps, 'historyEnabled' | 'restoreLast' | 'onHistory' | 'onDeleteSavedHistory'>) {
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')

  async function update(operation: () => Promise<boolean>, failure: string, success = '') {
    setWorking(true)
    setNotice('')
    try {
      setNotice(await operation() ? success : failure)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  function change(enabled: boolean, restore: boolean) {
    return update(() => onHistory(enabled, restore), '无法修改会话保存设置，请稍后重试。')
  }

  return <>
    <SettingsSection title="数据与权限">
      <SettingsRow title="密钥存储" description="API Key 由当前 Windows 账户加密保存。" />
      <SettingsRow title="会话保存" description={historyEnabled ? '会话标题和消息保存在这台电脑。' : '会话仅留在运行内存中。'}>
        <AlertDialog title={historyEnabled ? '关闭会话保存？' : '启用会话保存？'}
          description={historyEnabled ? '已保存的历史会保留在本机。关闭后新会话只保留在内存中，重新开启时可查看之前保存的会话。'
            : '开启后，新会话标题和普通聊天消息以未加密形式保存在这台电脑。附件原件、提取内容、对该附件的直接回答及 API Key 不写入历史。'}
          confirm={historyEnabled ? '确认关闭' : '确认启用'}
          trigger={<Button disabled={!native || working}>{historyEnabled ? '关闭会话保存' : '启用会话保存'}</Button>}
          onConfirm={() => void change(!historyEnabled, restoreLast)} />
      </SettingsRow>
      <SettingsRow id="restore-last-conversation" title="启动时恢复上次会话" description="下次打开应用时继续上一条本地会话。">
        <Switch aria-labelledby="restore-last-conversation" checked={restoreLast && historyEnabled}
          disabled={!native || working || !historyEnabled} onCheckedChange={checked => void change(true, checked)} />
      </SettingsRow>
      <SettingsRow title="本机历史" description="会话保存关闭后仍可清除之前保存的历史。">
        <AlertDialog title="清除保存的本机历史？" description="将删除已写入这台电脑的会话和消息。此操作无法撤销。"
          confirm="确认清除" trigger={<Button disabled={!native || working}>清除本机历史</Button>}
          onConfirm={() => void update(onDeleteSavedHistory, '无法清除本机历史，请稍后重试。', '已清除保存的本机历史。')} />
      </SettingsRow>
    </SettingsSection>
    {notice && <p className="setting-notice" role="status">{notice}</p>}
  </>
}

type LoginState = 'enabled' | 'disabled' | 'other' | 'not_installed'

function LoginPreference() {
  const [state, setState] = useState<LoginState | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    void invoke<LoginState>('login_start', { enabled: null }).then(value => {
      if (alive) setState(value)
    }).catch(() => { if (alive) setError('无法读取登录启动项。') })
    return () => { alive = false }
  }, [])
  async function change(enabled: boolean) {
    setPending(true)
    setError('')
    try {
      const next = await invoke<LoginState>('login_start', { enabled })
      setState(next)
      if (next !== (enabled ? 'enabled' : 'disabled')) setError('启动项未更改。')
    } catch (cause) {
      if (cause !== 'cancelled') {
        setError('无法确认启动项，请重新打开通用设置。')
        setState(null)
      }
    } finally { setPending(false) }
  }
  const description = state === 'other' ? '检测到其他版本的启动项，已保留原设置。'
    : state === 'not_installed' ? '仅安装版可配置登录启动。'
    : state === 'enabled' ? '已登记当前账户的启动项，实际启动由 Windows 控制。'
    : '登录 Windows 时打开主助手，需在系统对话框中确认。'
  return <SettingsRow id="login-start" title="登录时启动" description={error || description}>
    <Switch aria-labelledby="login-start" disabled={pending || (state !== 'enabled' && state !== 'disabled')}
      checked={state === 'enabled'} onCheckedChange={enabled => void change(enabled)} />
  </SettingsRow>
}

export function Settings({ theme, setTheme, reduced, setReduced, dark, aiStatus, onKeySaved, historyEnabled, restoreLast, onHistory, onDeleteSavedHistory,
  emphasis, setEmphasis, fontScale, setFontScale, personal, onPersonal, assistantAvatar, onAssistantChange, userAvatar, onAvatarChange, startCategory }: SettingsProps) {
  const [category, setCategory] = useState(startCategory ?? 'appearance')
  const [options, setOptions] = useState({ topmost: true, passive: false, compact: false, close_to_tray: true, restore_position: true, opacity: 100 })
  const [transparency, setTransparency] = useState(100)
  const [working, setWorking] = useState(false)
  const [pet, setPet] = useState<PetStatus | null>(null)
  const petRevision = useRef(0)
  const [notice, setNotice] = useState('')
  const current = categories.find(item => item.id === category) ?? categories[1]
  useEffect(() => {
    if (!native || category !== 'general') return
    let active = true
    void getWindowOptions().then(result => {
      if (!active) return
      setOptions(result)
      setTransparency(result.opacity)
      if (result.configuration_error) setNotice(safeMessage('ui_configuration'))
    }).catch(() => { if (active) setNotice('无法读取原生窗口状态。') })
    return () => { active = false }
  }, [category])

  useEffect(() => {
    if (!withPet || !native || category !== 'pet') return
    let active = true
    const refresh = async () => {
      const requested = ++petRevision.current
      try {
        const status = await performPet('status', dark)
        if (active && requested === petRevision.current) setPet(status)
      } catch (error) {
        if (active && requested === petRevision.current) setNotice(safeMessage(error))
      }
    }
    void refresh()
    const subscription = listen('naiwa-pet-state-changed', () => { if (active) void refresh() })
    void subscription.catch(error => { if (active) setNotice(safeMessage(error)) })
    return () => {
      active = false
      void subscription.then(unlisten => unlisten(), () => undefined)
    }
  }, [category, dark])

  async function toggle(operation: Exclude<WindowAction, 'activate'>, enabled: boolean) {
    setNotice('')
    try {
      await updateWindow(operation, enabled)
      setOptions(current => ({ ...current, [operation]: enabled }))
    } catch (error) {
      setNotice(safeMessage(error))
    }
  }

  async function petAction(action: PetAction) {
    setWorking(true)
    setNotice('')
    const requested = ++petRevision.current
    try {
      const status = await performPet(action, dark)
      if (petRevision.current === requested) setPet(status)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  return <div className="settings-layout">
    <div className="settings-sidebar"><h1>设置</h1><SettingsNavigation items={categories} active={category}
      onSelect={value => { setNotice(''); setCategory(value) }} /></div>
    <div className="settings-main">
      <header className="settings-heading"><h1>{current.label}</h1><p>{current.description}</p></header>
      {category === 'appearance' && <SettingsSection title="界面显示">
        <SettingsRow title="主题" description="应用窗口与对话配色">
          <SegmentedControl value={theme} onValueChange={value => { if (value) setTheme(value as Theme) }} options={availableThemes} label="主题" />
        </SettingsRow>
        <SettingsRow id="reduce-label" title="减少动画" description="减少页面过渡、状态动画与按压缩放">
          <Switch aria-labelledby="reduce-label" checked={reduced} onCheckedChange={setReduced} />
        </SettingsRow>
        <SettingsRow title="控件强度" description="调整控件边框和选中状态的醒目程度。">
          <SegmentedControl label="控件强度" options={emphasisOptions} value={emphasis} onValueChange={value => setEmphasis(value as Emphasis)} />
        </SettingsRow>
        <SettingsRow title="字号比例" description="调整界面文字大小。">
          <SegmentedControl label="字号比例" options={fontOptions} value={String(fontScale)} onValueChange={value => setFontScale(Number(value))} />
        </SettingsRow>
      </SettingsSection>}
      {category === 'general' && <SettingsSection title="Windows 窗口">
        {native && <LoginPreference />}
        {windowRows.map(([key, name, description]) =>
          <SettingsRow key={key} id={`label-${key}`} title={name} description={description}>
            <Switch aria-labelledby={`label-${key}`} disabled={!native} checked={options[key]} onCheckedChange={enabled => void toggle(key, enabled)} />
          </SettingsRow>)}
        <SettingsRow title="窗口不透明度" description={`背景 ${options.opacity}% · 文字和控件保持清晰`}>
          <Input type="range" aria-label="窗口不透明度" min={20} max={100} step={1} value={transparency} disabled={!native || working}
            onChange={event => setTransparency(event.currentTarget.valueAsNumber)} />
          <Button disabled={!native || working || options.opacity === transparency} onClick={() => {
            setWorking(true)
            void saveWindowOpacity(transparency).then(() => setOptions(current => ({ ...current, opacity: transparency })))
              .catch(error => setNotice(safeMessage(error))).finally(() => setWorking(false))
          }}>应用透明度</Button>
        </SettingsRow>
      </SettingsSection>}
      {category === 'shortcuts' && <ShortcutSettings />}
      {(category === 'models' || category === 'modes') && <AiPreferences category={category} aiStatus={aiStatus} onSaved={onKeySaved} />}
      {category === 'models' && <ManualBrowser />}
      {category === 'voice' && <VoiceSettings />}
      {category === 'pet' && !withPet && <SettingsSection title="桌宠联动">
        <SettingsRow title="未包含桌宠组件" description="此公开版本未附带角色、动画和音效。桌宠快捷对话和显隐快捷键不可用，不影响主窗口问答。" />
      </SettingsSection>}
      {category === 'pet' && withPet && <SettingsSection title="桌宠联动">
        <SettingsRow title="快捷对话" description="右键桌宠选择“打开对话”。仅快捷对话的回答会显示在桌面气泡中。" />
        <SettingsRow title="桌宠状态" description={pet?.trusted ? `已验证身份 · ${pet.visible ? '可见' : '隐藏'}${pet.visibility_event ? ' · 收到可见性事件' : ''}` : '等待启动本地桌宠'}>
          <Button disabled={!native || working} onClick={() => void petAction('start')}>启动桌宠</Button>
          <Button disabled={working || !pet?.trusted} onClick={() => void petAction('toggle')}>切换显隐</Button>
          <Button disabled={working || !pet?.trusted} onClick={() => void petAction('dismiss')}>收起气泡</Button>
          <Button disabled={working || !pet?.trusted} onClick={() => void petAction('stop')}>停止桌宠</Button>
        </SettingsRow>
      </SettingsSection>}
      {category === 'personal' && <SettingsSection title="头像">
        <SettingsRow title="助手头像" description="仅用于聊天回复，不改变应用图标和桌宠。"><ProfileAvatar assistant image={assistantAvatar} onChange={onAssistantChange} /></SettingsRow>
        <SettingsRow title="用户头像" description="从本机选择图片作为用户头像。"><ProfileAvatar image={userAvatar} onChange={onAvatarChange} /></SettingsRow>
      </SettingsSection>}
      {category === 'personal' && native && <PersonalSettings saved={personal} onChange={onPersonal} />}
      {category === 'privacy' && <HistoryPreferences historyEnabled={historyEnabled} restoreLast={restoreLast} onHistory={onHistory} onDeleteSavedHistory={onDeleteSavedHistory} />}
      {category === 'about' && <SettingsSection title="应用信息">
        <SettingsRow title="AskPane" description="AI Assistant for Windows · 随时提问，专注不断。"><img className="about-logo" src="./askpane.png" alt="" /></SettingsRow>
        <SettingsRow title="当前版本" description={`v${version}`} />
      </SettingsSection>}
      {notice && <p className="setting-notice" role="status">{notice}</p>}
    </div>
  </div>
}

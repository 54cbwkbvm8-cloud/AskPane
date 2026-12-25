import { brandAppIcon } from '../design/brand'
import { useI18n } from '../design/i18n'
import { rememberPet } from '../desktop/edition'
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
import {
  configureAi, getWindowOptions, native, performPet, safeMessage, saveAiKey, saveWindowOpacity, updateWindow,
  type AiProvider, type AiSettings, type AiSettingsInput, type AiStatus, type CredentialState, type Persona,
  type PetAction, type PetStatus, type ThinkingEffort, type WindowAction,
} from '../desktop/api'
import { allProviderTabs, getProviderSpec, providerLabel, providerSupportsThinking } from '../design/providers'
import type { LanguagePreference, Theme } from '../design/theme'
import type { MemoryAction, MemorySnapshot } from '../state/memory'
import { MemorySettings } from './memory-settings'
import { ShortcutSettings } from './shortcut-settings'
import { emptyCloudSnapshot, manageCloudWorkspace, type CloudSnapshot } from '../state/agent'
import { manageAuth, type AuthSnapshot } from '../state/auth'

type SettingsProps = {
  startCategory?: string
  initialAiProvider?: AiProvider
  theme: Theme
  setTheme: (theme: Theme) => void
  language?: LanguagePreference
  setLanguage?: (language: LanguagePreference) => void
  reduced: boolean
  setReduced: (reduced: boolean) => void
  dark: boolean
  aiStatus: AiStatus | null
  onKeySaved: (credential: AiStatus['credential']) => void
  historyEnabled: boolean
  restoreLast: boolean
  onHistory: (enabled: boolean, restoreLast: boolean) => Promise<boolean>
  onDeleteSavedHistory: () => Promise<boolean>
  fontScale: number
  setFontScale: (value: number) => void
  personal: Personal | null
  onPersonal: (value: Personal | null) => void
  assistantAvatar: string | null
  onAssistantChange: (value: string | null) => void
  userAvatar: string | null
  onAvatarChange: (value: string | null) => void
  memorySnapshot?: MemorySnapshot
  onMemoryAction?: (action: MemoryAction) => Promise<MemorySnapshot>
  thinkingEffort?: ThinkingEffort
  onThinkingEffortSync?: (effort: ThinkingEffort) => void
  onCloudChanged?: (snapshot: CloudSnapshot) => void
  authSnapshot?: AuthSnapshot
  onAuthChanged?: (snapshot: AuthSnapshot) => void
  onReplaySplash?: () => void
  onReplayOnboarding?: () => void
}

const fontOptions = [90, 100, 110, 120].map(value => ({ value: String(value), label: `${value}%` }))
const aiOrigin = 'https://api.deepseek.com'

type AiDraft = Pick<AiSettingsInput, 'model' | 'mode'> & {
  provider: AiProvider
  timeout: string
  prompt: string
  persona?: Persona
  address: string
  thinkingEffort: ThinkingEffort
}

function requireSettings(result: AiSettings | null) {
  if (!result) throw 'config_error'
  return result
}

function savedProviderOf(settings: AiSettings): AiProvider {
  if (settings.compatible_origin) return 'compatible'
  return settings.provider ?? 'deepseek'
}

function credentialForProvider(settings: AiSettings, provider: AiProvider): CredentialState {
  if (settings.credentials && provider in settings.credentials) return settings.credentials[provider]
  return provider === savedProviderOf(settings) ? settings.credential : 'missing'
}

function effortFromSettings(settings: AiSettings): ThinkingEffort {
  if (settings.thinking_effort === 'off' || settings.thinking_effort === 'low' || settings.thinking_effort === 'medium' || settings.thinking_effort === 'high') {
    return settings.thinking_effort
  }
  return settings.thinking ? 'medium' : 'off'
}

function draftFor(settings: AiSettings, overrideProvider?: AiProvider): AiDraft {
  const savedProvider = savedProviderOf(settings)
  const provider = overrideProvider ?? savedProvider
  const spec = getProviderSpec(provider)
  const model = provider === savedProvider
    ? settings.model
    : settings.provider_models?.[provider] ?? spec?.defaultModel ?? ''
  const address = provider === 'compatible'
    ? (settings.compatible_origin ?? '')
    : (spec?.origin ?? aiOrigin)
  return {
    provider,
    address,
    thinkingEffort: effortFromSettings(settings),
    model,
    mode: settings.mode,
    timeout: String(settings.timeout_seconds),
    prompt: settings.system_prompt ?? '',
    persona: settings.persona,
  }
}

function AiPreferences({ category, initialProvider, aiStatus, thinkingEffort, onSaved, onThinkingEffortSync }: {
  category: 'models' | 'modes'
  initialProvider?: AiProvider
  aiStatus: AiStatus | null
  thinkingEffort?: ThinkingEffort
  onSaved: (credential: AiStatus['credential']) => void
  onThinkingEffortSync?: (effort: ThinkingEffort) => void
}) {
  const { t, isEn } = useI18n()
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [draft, setDraft] = useState<AiDraft | null>(null)
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')
  const [attempt, setAttempt] = useState(0)
  const appliedInitial = useRef(false)
  const models = category === 'models'

  useEffect(() => {
    if (!native) return
    let active = true
    void configureAi({ kind: 'get' }).then(requireSettings).then(result => {
      if (!active) return
      setSettings(result)
      const override = !appliedInitial.current ? initialProvider : undefined
      appliedInitial.current = true
      setDraft(draftFor(result, override))
    }).catch(error => { if (active) setNotice(safeMessage(error)) })
    return () => { active = false }
  }, [attempt, initialProvider, aiStatus?.model, aiStatus?.provider, aiStatus?.thinking_effort])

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
    onThinkingEffortSync?.(effortFromSettings(next))
    onSaved(next.credential)
  }

  const thinkingOptions = [
    { value: 'off', label: t('thinking.off') },
    { value: 'low', label: t('thinking.low') },
    { value: 'medium', label: t('thinking.medium') },
    { value: 'high', label: t('thinking.high') },
  ]

  if (!native) return <SettingsSection title={models ? t('settings.ai.serviceSection') : t('settings.ai.styleSection')}>
    <SettingsRow title={models ? 'DeepSeek / OpenAI / Anthropic / Google' : t('settings.ai.modeRowTitle')} description={models ? aiOrigin : t('mode.chat')} />
    {models && <SettingsRow title={t('settings.ai.thinkingTitle')} description={t('settings.ai.thinkingDesc')}>
      <SegmentedControl label={t('settings.ai.thinkingTitle')} value={thinkingEffort ?? 'off'} options={thinkingOptions}
        onValueChange={value => onThinkingEffortSync?.(value as ThinkingEffort)} />
    </SettingsRow>}
    <SettingsRow title={isEn ? 'Desktop setting' : '桌面设置'} description={isEn ? 'Modify full AI settings in the Windows desktop app.' : '请在 Windows 桌面版修改 AI 配置。'} />
  </SettingsSection>

  if (!settings || !draft) return <SettingsSection title={isEn ? 'AI Settings' : 'AI 设置'}>
    <SettingsRow title={notice ? (isEn ? 'Could not read AI settings' : '无法读取 AI 设置') : (isEn ? 'Loading AI settings' : '正在读取 AI 设置')} description={notice || aiOrigin}>
      {notice && <Button onClick={() => { setNotice(''); setAttempt(value => value + 1) }}>{isEn ? 'Retry' : '重新读取'}</Button>}
    </SettingsRow>
  </SettingsSection>

  const saved = settings
  const current = draft
  const savedProvider = savedProviderOf(saved)
  const endpoint = current.address.trim().replace(/\/$/, '').toLowerCase()
  const typedCustomOnDeepseek = current.provider === 'deepseek' && endpoint !== aiOrigin
  const effectiveProvider: AiProvider = typedCustomOnDeepseek ? 'compatible' : current.provider
  const custom = effectiveProvider === 'compatible'
  const spec = getProviderSpec(effectiveProvider)
  const targetOrigin = custom ? endpoint : (spec?.origin ?? aiOrigin)
  const canThink = !custom && providerSupportsThinking(effectiveProvider, current.model)
  const changedTarget = custom ? endpoint !== (saved.compatible_origin ?? '') : false
  const label = typedCustomOnDeepseek ? 'DeepSeek' : providerLabel(effectiveProvider, isEn)
  const unsupported = changedTarget || saved.source === 'legacy_invalid' || (custom && !saved.compatible_origin)
  const credentialConfigured = !changedTarget && credentialForProvider(saved, effectiveProvider) === 'configured'
  const isActiveProvider = effectiveProvider === savedProvider
  const settingSummary = changedTarget ? (isEn ? 'Save the endpoint first, then configure its key separately. Existing keys are not transferred.' : '先保存服务地址，再单独配置该地址的 Key。已有凭据不会转移。')
    : unsupported ? (isEn ? 'Save a valid configuration before connecting.' : '旧配置无法安全读取或尚未保存兼容地址。请先保存此处的设置或恢复默认。')
    : saved.source === 'legacy' ? (isEn ? 'Loaded from legacy config; saving upgrades to the new format.' : '当前值来自旧版。保存后将使用新版设置文件。')
    : !isActiveProvider ? (isEn ? 'Saving switches the active default provider & model to this tab.' : '保存后将把当前默认服务切换为此厂商与模型；上方凭据也可单独预先保存。')
    : (isEn ? 'Changes apply to subsequent requests.' : '更改将在之后的请求中生效。')

  const persona: Persona = current.persona ?? { strength: 'light', style: 'classmate', prompt: '' }
  function update<K extends keyof AiDraft>(field: K, value: AiDraft[K]) {
    setDraft(previous => previous && { ...previous, [field]: value })
  }

  function selectProviderTab(nextProvider: AiProvider) {
    if (working) return
    setNotice('')
    setDraft(previous => {
      if (!previous) return previous
      const nextSpec = getProviderSpec(nextProvider)
      const nextModel = nextProvider === savedProvider
        ? saved.model
        : saved.provider_models?.[nextProvider] ?? nextSpec?.defaultModel ?? ''
      const nextAddress = nextProvider === 'compatible'
        ? (saved.compatible_origin ?? '')
        : (nextSpec?.origin ?? aiOrigin)
      return { ...previous, provider: nextProvider, model: nextModel, address: nextAddress }
    })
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
    const effectiveEffort: ThinkingEffort = canThink ? current.thinkingEffort : 'off'
    const next: AiSettingsInput = {
      ...(custom ? { compatible_origin: endpoint } : effectiveProvider !== 'deepseek' ? { provider: effectiveProvider } : {}),
      ...(effectiveEffort !== 'off' ? { thinking: true, thinking_effort: effectiveEffort } : {}),
      schema_version: 1,
      model: current.model,
      mode: 'global_assistant',
      timeout_seconds: timeout,
      system_prompt: prompt,
      ...(current.persona ? { persona: current.persona } : {}),
    }
    void perform(async () => accept(await configureAi({ kind: 'update', settings: next }), isEn ? 'AI settings saved.' : 'AI 设置已保存。'))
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
      if (effectiveProvider === 'compatible') await saveAiKey(key, saved.compatible_origin!)
      else if (effectiveProvider === 'deepseek') await saveAiKey(key)
      else await saveAiKey(key, undefined, effectiveProvider)
      setSettings(previous => previous && {
        ...previous,
        ...(effectiveProvider === savedProvider ? { credential: 'configured' } : {}),
        credentials: {
          deepseek: credentialForProvider(previous, 'deepseek'),
          openai: credentialForProvider(previous, 'openai'),
          anthropic: credentialForProvider(previous, 'anthropic'),
          google: credentialForProvider(previous, 'google'),
          compatible: credentialForProvider(previous, 'compatible'),
          [effectiveProvider]: 'configured',
        },
      })
      setNotice(isEn ? 'API key encrypted and saved.' : 'API Key 已加密保存。')
      onSaved(effectiveProvider === savedProvider ? 'configured' : saved.credential)
    })
  }

  return <>
    <SettingsSection title={models ? t('settings.ai.serviceSection') : t('settings.ai.styleSection')}>
      {models && <div className="provider-tabs" role="tablist" aria-label={t('settings.ai.providerTabsAria')}>
        {allProviderTabs.map(tab => {
          const ready = credentialForProvider(saved, tab.id) === 'configured'
          const selected = current.provider === tab.id
          return <button key={tab.id} type="button" role="tab" aria-selected={selected} className="provider-tab"
            data-active={selected || undefined} disabled={working} onClick={() => selectProviderTab(tab.id)}>
            <span className="provider-dot" data-ready={ready || undefined} aria-hidden="true" />
            <span>{isEn ? tab.nameEn : tab.nameZh}</span>
            {savedProvider === tab.id && <Badge>{t('settings.ai.activeBadge')}</Badge>}
          </button>
        })}
      </div>}
      {models && <SettingsRow
        title={custom ? (isEn ? 'OpenAI Compatible API' : 'OpenAI 兼容接口') : (isEn ? `${providerLabel(effectiveProvider, true)} Official API` : `${providerLabel(effectiveProvider, false)} 官方 API`)}
        description={targetOrigin || (isEn ? 'Enter public HTTPS endpoint below' : '请在下方填写公网 HTTPS 服务地址')}>
        <Badge>{custom ? (isEn ? 'Text only' : '仅文字') : (isEn ? 'Official' : '官方')}</Badge>
      </SettingsRow>}
      <form onSubmit={saveSettings} noValidate>
        {models ? <>
          {(current.provider === 'deepseek' || current.provider === 'compatible') && <SettingsRow id="ai-address" title={isEn ? 'API Endpoint' : 'API 地址'} description={isEn ? 'Compatible services require a public HTTPS domain (optional /v1).' : '兼容服务仅支持公网 HTTPS 域名，可带 /v1。对话上下文也会发送给该服务，切换前建议新建会话。'}>
            <Input aria-labelledby="ai-address" autoComplete="off" spellCheck={false} maxLength={260}
              placeholder="https://compatible.example.org/v1"
              value={current.address} disabled={working} onChange={event => update('address', event.target.value)} />
          </SettingsRow>}
          {spec && !custom && <SettingsRow title={t('settings.ai.presetModel')} description={isEn ? 'Pick a verified official model or enter a custom ID below.' : '快捷选择已核验官方模型，或在下方填写自定义模型 ID。'}>
            <select className="ui-field" aria-label={t('settings.ai.presetModel')} disabled={working}
              value={spec.models.some(item => item.id === current.model) ? current.model : ''}
              onChange={event => { if (event.target.value) update('model', event.target.value) }}>
              {!spec.models.some(item => item.id === current.model) && <option value="">{isEn ? 'Custom model ID' : '自定义模型 ID'}</option>}
              {spec.models.map(item => <option key={item.id} value={item.id}>{`${item.label} · ${isEn ? item.detailEn : item.detailZh}`}</option>)}
            </select>
          </SettingsRow>}
          <SettingsRow id="setting-ai-model" title={isEn ? 'Model ID' : '模型名称'} description={custom ? (isEn ? 'Enter provider text model ID.' : '填写服务商的文本模型 ID。')
            : effectiveProvider === 'deepseek' ? (isEn ? 'deepseek-flash supports images; deepseek-v4-pro is text-only.' : 'deepseek-flash 支持图片，deepseek-v4-pro 仅文字。')
            : (isEn ? 'Official multimodal & tool-capable model ID.' : '官方模型支持图文输入与思考强度调节。')}>
            <Input aria-labelledby="setting-ai-model" value={current.model} maxLength={128} disabled={working}
              onChange={event => update('model', event.target.value)} />
          </SettingsRow>
          <SettingsRow id="ai-thinking" title={t('settings.ai.thinkingTitle')} description={canThink ? t('settings.ai.thinkingDesc') : t('settings.ai.thinkingUnsupported')}>
            <SegmentedControl label={t('settings.ai.thinkingTitle')} value={canThink ? current.thinkingEffort : 'off'}
              disabled={!canThink || working} options={thinkingOptions} onValueChange={value => {
                if (!canThink || working) return
                const effort = value as ThinkingEffort
                update('thinkingEffort', effort)
              }} />
          </SettingsRow>
          <SettingsRow id="setting-ai-timeout" title={isEn ? 'Request Timeout' : '请求超时'} description={isEn ? 'Integer, 1 to 300 seconds.' : '整数，1 至 300 秒。'}>
            <Input aria-labelledby="setting-ai-timeout" type="number" inputMode="numeric" min={1} max={300} value={current.timeout}
              disabled={working} onChange={event => update('timeout', event.target.value)} />
          </SettingsRow>
        </> : <>
          <SettingsRow title={t('settings.ai.modeRowTitle')} description={t('settings.ai.modeRowDesc')}>
            <Badge>{t('mode.chat')}</Badge>
          </SettingsRow>
          <SettingsRow title={t('settings.ai.personaTitle')} description={t('settings.ai.personaDesc')}>
            <select className="ui-field" aria-label={isEn ? 'Persona strength' : '人设强度'} disabled={working} value={persona.strength}
              onChange={event => update('persona', { ...persona, strength: event.target.value as Persona['strength'] })}>
              <option value="off">{isEn ? 'Off' : '关闭'}</option>
              <option value="light">{isEn ? 'Light' : '轻度'}</option>
              <option value="full">{isEn ? 'Full' : '完整'}</option>
            </select>
          </SettingsRow>
          {persona.strength !== 'off' && <>
            <SettingsRow title={isEn ? 'Tone preset' : '说话风格'} description={isEn ? 'Select the assistant conversational tone.' : '选择助手的回答语气。'}>
              <select className="ui-field" aria-label={isEn ? 'Tone preset' : '说话风格'} disabled={working} value={persona.style}
                onChange={event => update('persona', { ...persona, style: event.target.value as Persona['style'] })}>
                <option value="classmate">{isEn ? 'Desk Buddy' : '池边同桌'}</option>
                <option value="lab">{isEn ? 'Lab Partner' : '实验室伙伴'}</option>
                <option value="slow">{isEn ? 'Calm Guide' : '慢慢游'}</option>
              </select>
            </SettingsRow>
            <SettingsRow title={isEn ? 'Tone notes' : '语气偏好'} description={isEn ? 'Sent with chat requests; do not include secrets.' : '随请求发给当前服务，请勿填写个人隐私或密钥。'}>
              <Textarea aria-label={isEn ? 'Tone notes' : '语气偏好'} value={persona.prompt} rows={3} maxLength={1200} disabled={working}
                onChange={event => update('persona', { ...persona, prompt: event.target.value })} />
            </SettingsRow>
          </>}
          <SettingsRow id="setting-ai-prompt" title={isEn ? 'System Prompt' : '系统提示词'} description={isEn ? 'Leave empty for the default Chat prompt.' : '留空使用聊天模式默认提示词。自定义内容将随聊天请求发给当前服务。'}>
            <Textarea aria-labelledby="setting-ai-prompt" value={current.prompt} rows={4} maxLength={4096} disabled={working}
              style={{ width: 'min(300px, 100%)', resize: 'vertical' }} onChange={event => update('prompt', event.target.value)} />
          </SettingsRow>
        </>}
        <SettingsRow title={isEn ? 'AI Configuration' : 'AI 配置'} description={settingSummary}>
          <AlertDialog title={isEn ? 'Reset AI Settings' : '恢复默认 AI 设置'} description={isEn ? 'Reset model, timeout, and custom system prompt. Saved API keys remain intact.' : '恢复默认模型、思考强度和超时，并清除自定义系统提示词。已保存的 API Key 会保留。'} confirm={isEn ? 'Reset' : '确认恢复'}
            trigger={<Button disabled={working}>{t('settings.ai.reset')}</Button>}
            onConfirm={() => void perform(async () => accept(await configureAi({ kind: 'reset' }), isEn ? 'Default AI settings restored.' : '已恢复默认 AI 设置。'))} />
          <Button type="submit" variant="primary" disabled={working}>{t('settings.ai.save')}</Button>
        </SettingsRow>
      </form>
    </SettingsSection>
    {models && <SettingsSection title={isEn ? 'Credentials & Connection' : '凭据与连接'}>
      <form key={`${current.provider}:${targetOrigin}`} onSubmit={saveCredential}>
        <SettingsRow title={`${label} API Key`} description={credentialConfigured ? (isEn ? 'Encrypted via Windows DPAPI. Enter a new key to replace.' : '已由 Windows 加密保存。输入新 Key 可替换。') : (isEn ? 'Not saved. Encrypted locally via Windows DPAPI.' : '未保存。输入后由 Windows 加密保存。')}>
          <Input key={`${current.provider}:${targetOrigin}:${String(changedTarget)}`} name="api-key" aria-label={`${label} API Key`} type="password" autoComplete="off" maxLength={512} required
            disabled={working || unsupported} />
          <Button type="submit" disabled={working || unsupported}>{isEn ? 'Save Key' : '保存 Key'}</Button>
          <AlertDialog title={isEn ? 'Delete Local API Key' : '删除本机 API Key'} description={isEn ? 'Remove the encrypted API key saved for this service.' : '此操作会移除本机 Windows 账户为当前服务保存的 API Key。再次使用时需要重新输入。'}
            confirm={isEn ? 'Delete' : '确认删除'} trigger={<Button disabled={working || changedTarget || !credentialConfigured}>{isEn ? 'Delete Key' : '删除 Key'}</Button>}
            onConfirm={() => void perform(async () => {
              const action = effectiveProvider === 'compatible'
                ? { kind: 'delete_key' as const, target: saved.compatible_origin }
                : effectiveProvider === 'deepseek'
                  ? { kind: 'delete_key' as const }
                  : { kind: 'delete_key' as const, provider: effectiveProvider }
              await configureAi(action)
              setSettings(previous => previous && {
                ...previous,
                ...(effectiveProvider === savedProvider ? { credential: 'missing' } : {}),
                credentials: {
                  deepseek: credentialForProvider(previous, 'deepseek'),
                  openai: credentialForProvider(previous, 'openai'),
                  anthropic: credentialForProvider(previous, 'anthropic'),
                  google: credentialForProvider(previous, 'google'),
                  compatible: credentialForProvider(previous, 'compatible'),
                  [effectiveProvider]: 'missing',
                },
              })
              setNotice(isEn ? 'Saved API key deleted.' : '已删除本机保存的 API Key。')
              onSaved(effectiveProvider === savedProvider ? 'missing' : saved.credential)
            })} />
        </SettingsRow>
      </form>
      <SettingsRow title={isEn ? 'Connection Test' : '连接测试'} description={isEn ? 'Send a 1-token test request using saved model & key.' : '使用已保存的模型和 Key 发送简短测试请求。服务商可能计费。'}>
        <AlertDialog title={isEn ? `Test ${label}` : `测试 ${label} 连接`} confirm={isEn ? 'Run Test' : '开始测试'}
          description={`将向 ${targetOrigin} 发送固定测试文本，最多请求 1 个输出 token，可能产生计费。聊天记录和附件不会发送。`}
          trigger={<Button disabled={working || unsupported || !credentialConfigured}>{isEn ? 'Test Connection' : '测试连接'}</Button>}
          onConfirm={() => void perform(async () => {
            setNotice(isEn ? 'Testing connection…' : '正在测试连接…')
            const action = effectiveProvider === savedProvider && current.model === saved.model
              ? { kind: 'test_connection' as const }
              : { kind: 'test_connection' as const, provider: effectiveProvider, model: current.model }
            await configureAi(action)
            setNotice(isEn ? `${label} connection succeeded.` : `${label} 连接测试通过。`)
          })} />
      </SettingsRow>
    </SettingsSection>}
    {notice && <p className="setting-notice" role="status">{notice}</p>}
  </>
}

function CloudPreferences({ onCloudChanged }: { onCloudChanged?: (snapshot: CloudSnapshot) => void }) {
  const { isEn } = useI18n()
  const [snap, setSnap] = useState<CloudSnapshot>(emptyCloudSnapshot)
  const [endpoint, setEndpoint] = useState('')
  const [timeoutSec, setTimeoutSec] = useState('30')
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let live = true
    void manageCloudWorkspace({ kind: 'read' }).then(reply => {
      if (!live || reply.kind !== 'snapshot') return
      setSnap(reply.snapshot)
      setEndpoint(reply.snapshot.config.endpoint)
      setTimeoutSec(String(reply.snapshot.config.timeout_seconds))
    }).catch(() => undefined)
    return () => { live = false }
  }, [])

  function accept(next: CloudSnapshot, msg: string) {
    setSnap(next)
    setEndpoint(next.config.endpoint)
    setTimeoutSec(String(next.config.timeout_seconds))
    setNotice(msg)
    onCloudChanged?.(next)
  }

  async function saveConfig(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const timeoutVal = Math.min(60, Math.max(5, Number(timeoutSec) || 30))
    setWorking(true); setNotice('')
    try {
      const reply = await manageCloudWorkspace({ kind: 'save_config', endpoint: endpoint.trim(), timeout_seconds: timeoutVal })
      if (reply.kind === 'snapshot') accept(reply.snapshot, isEn ? 'Cloud sandbox endpoint saved.' : '云端沙箱配置已保存。')
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function saveToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const field = event.currentTarget.elements.namedItem('cloud-token')
    if (!(field instanceof HTMLInputElement)) return
    const token = field.value.trim()
    field.value = ''
    if (!token) return
    setWorking(true); setNotice('')
    try {
      const reply = await manageCloudWorkspace({ kind: 'save_token', token })
      if (reply.kind === 'snapshot') accept(reply.snapshot, isEn ? 'Cloud access token encrypted via DPAPI.' : '云端访问令牌已通过 DPAPI 加密保存。')
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function deleteToken() {
    setWorking(true); setNotice('')
    try {
      const reply = await manageCloudWorkspace({ kind: 'delete_token' })
      if (reply.kind === 'snapshot') accept(reply.snapshot, isEn ? 'Cloud access token deleted.' : '已删除云端访问令牌。')
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  async function testHealth() {
    setWorking(true); setNotice(isEn ? 'Testing sandbox health…' : '正在检查云端沙箱连通性…')
    try {
      const reply = await manageCloudWorkspace({ kind: 'test_health' })
      if (reply.kind === 'health') {
        accept(reply.snapshot, isEn
          ? `Connected: ${reply.health.runtime} on ${reply.health.os} (protocol v${reply.health.protocol_version})`
          : `连接成功：${reply.health.runtime} · ${reply.health.os}（协议 v${reply.health.protocol_version}）`)
      }
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  const savedEndpoint = snap.config.endpoint
  const dirtyEndpoint = endpoint.trim().replace(/\/$/, '') !== savedEndpoint

  return <>
    <SettingsSection title={isEn ? 'BYO Remote Sandbox (AskPane Cloud Workspace Protocol v1)' : '自托管远端沙箱（AskPane Cloud Workspace 协议 v1）'}>
      <SettingsRow title={isEn ? 'Architecture & Reference Server' : '开放协议与自托管说明'}
        description={isEn ? 'AskPane does not embed a fake cloud VM. Deploy tools/cloud-workspace-server on your own Docker/Linux host behind public HTTPS.' : 'AskPane 不伪造内置云主机。可使用仓库 tools/cloud-workspace-server 自托管参考服务端部署在自有 Docker/Linux 主机并通过公网 HTTPS 对接。'}>
        <Badge>{savedEndpoint && snap.token_configured ? (isEn ? 'Configured' : '已配置') : (isEn ? 'Not configured' : '未配置')}</Badge>
      </SettingsRow>
      <form onSubmit={saveConfig} noValidate>
        <SettingsRow id="cloud-endpoint" title={isEn ? 'Sandbox HTTPS Endpoint' : '云端沙箱 HTTPS 地址'}
          description={isEn ? 'Requires public HTTPS domain (pinned IPv4, no redirects).' : '生产环境仅支持公网 HTTPS 域名（固定 IPv4、禁重定向与内网）。'}>
          <Input aria-labelledby="cloud-endpoint" autoComplete="off" spellCheck={false} maxLength={260}
            placeholder="https://sandbox.example.org" value={endpoint} disabled={working}
            onChange={event => setEndpoint(event.target.value)} />
        </SettingsRow>
        <SettingsRow id="cloud-timeout" title={isEn ? 'Task Timeout (seconds)' : '单任务超时（秒）'}
          description={isEn ? 'Integer between 5 and 60 seconds.' : '整数，5 至 60 秒。'}>
          <Input aria-labelledby="cloud-timeout" type="number" min={5} max={60} value={timeoutSec}
            disabled={working} onChange={event => setTimeoutSec(event.target.value)} />
        </SettingsRow>
        <SettingsRow title={isEn ? 'Save Endpoint' : '保存端点配置'}
          description={dirtyEndpoint ? (isEn ? 'Save endpoint before setting the access token.' : '修改地址后请先保存，再配置独立令牌。') : (isEn ? 'Ready to manage access token and test connectivity.' : '已保存，可在下方配置令牌并测试连通性。')}>
          <Button type="submit" variant="primary" disabled={working}>{isEn ? 'Save Cloud Config' : '保存云端配置'}</Button>
        </SettingsRow>
      </form>
    </SettingsSection>
    <SettingsSection title={isEn ? 'Access Token & Connectivity' : '访问令牌与连通性'}>
      <form onSubmit={saveToken}>
        <SettingsRow title={isEn ? 'Bearer Access Token' : '云端访问令牌'}
          description={snap.token_configured ? (isEn ? 'Encrypted via Windows DPAPI and bound to this endpoint.' : '已由 Windows DPAPI 绑定此端点加密保存。') : (isEn ? 'Not saved. Encrypted via Windows DPAPI.' : '未保存。输入后由 Windows DPAPI 加密保存。')}>
          <Input name="cloud-token" aria-label={isEn ? 'Cloud Access Token' : '云端访问令牌'} type="password" autoComplete="off" maxLength={512}
            disabled={working || !savedEndpoint || dirtyEndpoint} required />
          <Button type="submit" disabled={working || !savedEndpoint || dirtyEndpoint}>{isEn ? 'Save Token' : '保存令牌'}</Button>
          <Button type="button" disabled={working || !snap.token_configured || dirtyEndpoint} onClick={() => void deleteToken()}>{isEn ? 'Delete Token' : '删除令牌'}</Button>
        </SettingsRow>
      </form>
      <SettingsRow title={isEn ? 'Remote Environment Health' : '远端环境健康检查'}
        description={snap.config.last_health
          ? `${snap.config.last_health.runtime} · ${snap.config.last_health.os} · protocol v${snap.config.last_health.protocol_version} (max ${snap.config.last_health.max_task_seconds}s)`
          : (isEn ? 'Probe /health on your configured sandbox.' : '向已保存的沙箱地址发起 /health 检查并获取运行环境信息。')}>
        <Button type="button" disabled={working || !savedEndpoint || dirtyEndpoint} onClick={() => void testHealth()}>{isEn ? 'Test Connection' : '测试连接'}</Button>
      </SettingsRow>
    </SettingsSection>
    {notice && <p className="setting-notice" role="status">{notice}</p>}
  </>
}

function ManualBrowser() {
  const { isEn } = useI18n()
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
  return <SettingsSection title={isEn ? 'Standalone Official Browser (Optional)' : '独立官网浏览器（可选）'}>
    <SettingsRow title={isEn ? 'Manual Browsing' : '手动浏览'} description={isEn ? 'Isolated profile; does not sync API chats or automate pages.' : '非官方组件。独立保存登录状态及缓存，网站处理你输入的内容。不会同步 API 对话或自动操作网页。'}>
      <Button disabled={!native || waiting} onClick={() => void run('open')}>{isEn ? 'Open' : '打开'}</Button>
      <Button disabled={!native || waiting} onClick={() => void run('close')}>{isEn ? 'Close' : '关闭'}</Button>
    </SettingsRow>
    <SettingsRow title={isEn ? 'Local Package' : '本地组件'} description={result || (isEn ? 'Accepts only manifest-verified archives.' : '仅接受固定清单和文件哈希均匹配的组件。')}>
      <Button disabled={!native || waiting} onClick={() => void run('import')}>{isEn ? 'Import ZIP' : '导入 ZIP'}</Button>
    </SettingsRow>
  </SettingsSection>
}

function HistoryPreferences({ historyEnabled, restoreLast, onHistory, onDeleteSavedHistory }:
  Pick<SettingsProps, 'historyEnabled' | 'restoreLast' | 'onHistory' | 'onDeleteSavedHistory'>) {
  const { isEn } = useI18n()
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
    <SettingsSection title={isEn ? 'Data & Permissions' : '数据与权限'}>
      <SettingsRow title={isEn ? 'Credential Storage' : '密钥存储'} description={isEn ? 'API keys are encrypted under the current Windows account.' : 'API Key 由当前 Windows 账户加密保存。'} />
      <SettingsRow title={isEn ? 'Conversation Storage' : '会话保存'} description={historyEnabled ? (isEn ? 'Titles and messages are stored locally on this PC.' : '会话标题和消息保存在这台电脑。') : (isEn ? 'Conversations remain in memory only.' : '会话仅留在运行内存中。')}>
        <AlertDialog title={historyEnabled ? '关闭会话保存？' : '启用会话保存？'}
          description={historyEnabled ? '已保存的历史会保留在本机。关闭后新会话只保留在内存中，重新开启时可查看之前保存的会话。'
            : '开启后，新会话标题和普通聊天消息以未加密形式保存在这台电脑。附件原件、提取内容、对该附件的直接回答及 API Key 不写入历史。'}
          confirm={historyEnabled ? '确认关闭' : '确认启用'}
          trigger={<Button disabled={!native || working}>{historyEnabled ? (isEn ? 'Disable Saving' : '关闭会话保存') : (isEn ? 'Enable Saving' : '启用会话保存')}</Button>}
          onConfirm={() => void change(!historyEnabled, restoreLast)} />
      </SettingsRow>
      <SettingsRow id="restore-last-conversation" title={isEn ? 'Restore last chat at launch' : '启动时恢复上次会话'} description={isEn ? 'Continue the previous local conversation on startup.' : '下次打开应用时继续上一条本地会话。'}>
        <Switch aria-labelledby="restore-last-conversation" checked={restoreLast && historyEnabled}
          disabled={!native || working || !historyEnabled} onCheckedChange={checked => void change(true, checked)} />
      </SettingsRow>
      <SettingsRow title={isEn ? 'Local History' : '本机历史'} description={isEn ? 'Clear saved conversations even when saving is disabled.' : '会话保存关闭后仍可清除之前保存的历史。'}>
        <AlertDialog title="清除保存的本机历史？" description="将删除已写入这台电脑的会话和消息。此操作无法撤销。"
          confirm="确认清除" trigger={<Button disabled={!native || working}>{isEn ? 'Clear Local History' : '清除本机历史'}</Button>}
          onConfirm={() => void update(onDeleteSavedHistory, '无法清除本机历史，请稍后重试。', '已清除保存的本机历史。')} />
      </SettingsRow>
    </SettingsSection>
    {notice && <p className="setting-notice" role="status">{notice}</p>}
  </>
}

type LoginState = 'enabled' | 'disabled' | 'other' | 'not_installed'

function LoginPreference() {
  const { t, isEn } = useI18n()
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
  const description = state === 'other' ? (isEn ? 'Another version startup entry detected and preserved.' : '检测到其他版本的启动项，已保留原设置。')
    : state === 'not_installed' ? (isEn ? 'Available for installed builds only.' : '仅安装版可配置登录启动。')
    : state === 'enabled' ? (isEn ? 'Registered for this Windows account.' : '已登记当前账户的启动项，实际启动由 Windows 控制。')
    : (isEn ? 'Start AskPane when signing into Windows (requires confirmation).' : '登录 Windows 时打开主助手，需在系统对话框中确认。')
  return <SettingsRow id="login-start" title={t('settings.general.loginStart')} description={error || description}>
    <Switch aria-labelledby="login-start" disabled={pending || (state !== 'enabled' && state !== 'disabled')}
      checked={state === 'enabled'} onCheckedChange={enabled => void change(enabled)} />
  </SettingsRow>
}

function AccountSection({
  snapshot,
  onChanged,
}: {
  snapshot: AuthSnapshot
  onChanged?: (snap: AuthSnapshot) => void
}) {
  const { isEn } = useI18n()
  const [nickname, setNickname] = useState(snapshot.profile.nickname)
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')

  async function saveNickname() {
    if (!nickname.trim()) return
    setWorking(true); setNotice('')
    try {
      const reply = await manageAuth({ kind: 'update_profile', nickname: nickname.trim() })
      if (reply.kind === 'snapshot') {
        onChanged?.(reply.snapshot)
        setNotice(isEn ? 'Display name updated.' : '用户名称已更新。')
      }
    } catch (err) {
      setNotice(String(err))
    } finally {
      setWorking(false)
    }
  }

  async function toggleServer() {
    setWorking(true); setNotice('')
    try {
      const reply = await manageAuth({ kind: snapshot.local_server_running ? 'stop_local_server' : 'start_local_server' })
      if (reply.kind === 'snapshot') onChanged?.(reply.snapshot)
    } catch (err) {
      setNotice(String(err))
    } finally {
      setWorking(false)
    }
  }

  async function logout() {
    setWorking(true); setNotice('')
    try {
      const reply = await manageAuth({ kind: 'logout' })
      if (reply.kind === 'snapshot') onChanged?.(reply.snapshot)
    } catch (err) {
      setNotice(String(err))
    } finally {
      setWorking(false)
    }
  }

  return <SettingsSection title={isEn ? 'Account & Sign-in' : '账号与登录'}>
    <SettingsRow
      title={isEn ? 'Sign-in Mode' : '当前登录方式'}
      description={snapshot.profile.mode === 'account'
        ? (isEn ? `Signed in as ${snapshot.profile.account ?? snapshot.profile.nickname} (${snapshot.profile.server_url})` : `账号登录：${snapshot.profile.account ?? snapshot.profile.nickname}（服务地址：${snapshot.profile.server_url}）`)
        : (isEn ? 'API Login (local DPAPI credentials, no remote account required)' : 'API 登录（使用本机 Windows DPAPI 加密凭据）')}>
      <Badge>{snapshot.profile.mode === 'account' ? (isEn ? 'Account' : '账号登录') : (isEn ? 'API Login' : 'API 登录')}</Badge>
    </SettingsRow>
    <SettingsRow title={isEn ? 'Display Name' : '用户名称'} description={isEn ? 'Displayed in the sidebar and welcome greeting.' : '显示在左侧栏左下角与首页问候语中。'}>
      <Input aria-label={isEn ? 'Profile Display Name' : '用户显示名称'} maxLength={40} value={nickname}
        disabled={working} onChange={e => setNickname(e.target.value)} />
      <Button type="button" variant="soft" disabled={working || !nickname.trim() || nickname.trim() === snapshot.profile.nickname}
        onClick={() => void saveNickname()}>{isEn ? 'Save' : '保存'}</Button>
    </SettingsRow>
    {snapshot.profile.mode === 'account' && <SettingsRow
      title={isEn ? 'Managed Local Auth Server' : '本机托管认证服务'}
      description={snapshot.local_server_running
        ? (isEn ? `Running on port ${snapshot.local_server_port ?? 18420} (exits cleanly with AskPane).` : `运行中（端口 ${snapshot.local_server_port ?? 18420}，随 AskPane 退出自动回收）。`)
        : (isEn ? 'Stopped (auto-starts when signing in locally).' : '未启动（使用本机地址登录时自动拉起）。')}>
      <Button type="button" variant="soft" disabled={working} onClick={() => void toggleServer()}>
        {snapshot.local_server_running ? (isEn ? 'Stop Server' : '停止服务') : (isEn ? 'Start Local Server' : '启动本地服务')}
      </Button>
    </SettingsRow>}
    <SettingsRow title={isEn ? 'Switch Account / Sign Out' : '退出登录 / 切换账号'}
      description={isEn ? 'Returns to the Sign-in screen without deleting local chats, projects, or API keys.' : '返回登录页以切换账号或登录方式，不会删除本机聊天记录、项目与 API Key。'}>
      <Button type="button" disabled={working} onClick={() => void logout()}>{isEn ? 'Sign Out' : '退出登录'}</Button>
    </SettingsRow>
    {notice && <p className="muted" role="status">{notice}</p>}
  </SettingsSection>
}

export function Settings({
  theme, setTheme, language = 'system', setLanguage, reduced, setReduced, dark, aiStatus, onKeySaved,
  historyEnabled, restoreLast, onHistory, onDeleteSavedHistory, fontScale, setFontScale,
  personal, onPersonal, assistantAvatar, onAssistantChange, userAvatar, onAvatarChange, startCategory, initialAiProvider,
  memorySnapshot, onMemoryAction, thinkingEffort, onThinkingEffortSync, onCloudChanged,
  authSnapshot, onAuthChanged, onReplaySplash, onReplayOnboarding,
}: SettingsProps) {
  const { t, isEn } = useI18n()
  const categories: { id: string; label: string; icon: IconName; description: string }[] = [
    { id: 'general', label: t('settings.cat.general'), icon: 'settings', description: t('settings.cat.generalDesc') },
    { id: 'appearance', label: t('settings.cat.appearance'), icon: 'sun', description: t('settings.cat.appearanceDesc') },
    { id: 'models', label: t('settings.cat.models'), icon: 'model', description: t('settings.cat.modelsDesc') },
    { id: 'cloud', label: t('settings.cat.cloud'), icon: 'cloud', description: t('settings.cat.cloudDesc') },
    { id: 'modes', label: t('settings.cat.modes'), icon: 'chat', description: t('settings.cat.modesDesc') },
    { id: 'memory', label: t('settings.cat.memory'), icon: 'memory', description: t('settings.cat.memoryDesc') },
    { id: 'shortcuts', label: t('settings.cat.shortcuts'), icon: 'keyboard', description: t('settings.cat.shortcutsDesc') },
    { id: 'voice', label: t('settings.cat.voice'), icon: 'mic', description: t('settings.cat.voiceDesc') },
    { id: 'pet', label: t('settings.cat.pet'), icon: 'capture', description: t('settings.cat.petDesc') },
    { id: 'personal', label: t('settings.cat.personal'), icon: 'user', description: t('settings.cat.personalDesc') },
    { id: 'privacy', label: t('settings.cat.privacy'), icon: 'shield', description: t('settings.cat.privacyDesc') },
    { id: 'about', label: t('settings.cat.about'), icon: 'info', description: t('settings.cat.aboutDesc') },
  ]
  const availableThemes = [
    { value: 'light', label: t('settings.appearance.themeLight') },
    { value: 'dark', label: t('settings.appearance.themeDark') },
    { value: 'system', label: t('settings.appearance.themeSystem') },
  ]
  const languageOptions = [
    { value: 'system', label: t('settings.general.langSystem') },
    { value: 'zh-CN', label: t('settings.general.langZh') },
    { value: 'en', label: t('settings.general.langEn') },
  ]
  const windowRows = [
    ['topmost', t('settings.general.topmost'), t('settings.general.topmostDesc')],
    ['passive', t('settings.general.passive'), t('settings.general.passiveDesc')],
    ['compact', t('settings.general.compact'), t('settings.general.compactDesc')],
    ['close_to_tray', t('settings.general.closeToTray'), t('settings.general.closeToTrayDesc')],
    ['restore_position', t('settings.general.restorePos'), t('settings.general.restorePosDesc')],
  ] as const

  const [category, setCategory] = useState(startCategory ?? 'appearance')
  const [options, setOptions] = useState({ topmost: true, passive: false, compact: false, close_to_tray: true, restore_position: true, opacity: 100 })
  const [transparency, setTransparency] = useState(100)
  const savedOpacity = useRef(100)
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
      savedOpacity.current = result.opacity
      document.body.style.setProperty('--window-opacity', String(result.opacity / 100))
      if (result.configuration_error) setNotice(safeMessage('ui_configuration'))
    }).catch(() => { if (active) setNotice('无法读取原生窗口状态。') })
    return () => {
      active = false
      document.body.style.setProperty('--window-opacity', String(savedOpacity.current / 100))
    }
  }, [category])

  useEffect(() => {
    if (!native || category !== 'pet') return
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
      if ((action === 'start' || action === 'stop') && !rememberPet(action === 'start')) {
        setNotice('本次操作已生效，但无法保存下次启动偏好。')
      }
      if (petRevision.current === requested) setPet(status)
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setWorking(false)
    }
  }

  return <div className="settings-layout">
    <div className="settings-sidebar"><h1>{t('settings.title')}</h1><SettingsNavigation items={categories} active={category}
      onSelect={value => { setNotice(''); setCategory(value) }} /></div>
    <div className="settings-main">
      <header className="settings-heading"><h1>{current.label}</h1><p>{current.description}</p></header>
      {category === 'appearance' && <SettingsSection title={t('settings.appearance.section')}>
        <SettingsRow title={t('settings.appearance.theme')} description={t('settings.appearance.themeDesc')}>
          <SegmentedControl value={theme} onValueChange={value => { if (value) setTheme(value as Theme) }} options={availableThemes} label={t('settings.appearance.theme')} />
        </SettingsRow>
        <SettingsRow id="reduce-label" title={t('settings.appearance.reduceMotion')} description={t('settings.appearance.reduceMotionDesc')}>
          <Switch aria-labelledby="reduce-label" checked={reduced} onCheckedChange={setReduced} />
        </SettingsRow>
        <SettingsRow title={t('settings.appearance.fontScale')} description={t('settings.appearance.fontScaleDesc')}>
          <SegmentedControl label={t('settings.appearance.fontScale')} options={fontOptions} value={String(fontScale)} onValueChange={value => setFontScale(Number(value))} />
        </SettingsRow>
      </SettingsSection>}
      {category === 'general' && <>
        {authSnapshot && <AccountSection snapshot={authSnapshot} onChanged={onAuthChanged} />}
        <SettingsSection title={t('settings.general.langSection')}>
          <SettingsRow title={t('settings.general.langTitle')} description={t('settings.general.langDesc')}>
            <SegmentedControl label={t('settings.general.langTitle')} options={languageOptions} value={language}
              onValueChange={value => { if (value === 'system' || value === 'zh-CN' || value === 'en') setLanguage?.(value) }} />
          </SettingsRow>
        </SettingsSection>
        <SettingsSection title={t('settings.general.windowSection')}>
          {native && <LoginPreference />}
          {windowRows.map(([key, name, description]) =>
            <SettingsRow key={key} id={`label-${key}`} title={name} description={description}>
              <Switch aria-labelledby={`label-${key}`} disabled={!native} checked={options[key]} onCheckedChange={enabled => void toggle(key, enabled)} />
            </SettingsRow>)}
          <SettingsRow title={t('settings.general.opacity')} description={t('settings.general.opacityDesc', { value: transparency })}>
            <Input type="range" aria-label={t('settings.general.opacity')} min={20} max={100} step={1} value={transparency} disabled={!native || working}
              onChange={event => {
                const next = event.currentTarget.valueAsNumber
                setTransparency(next)
                if (native) document.body.style.setProperty('--window-opacity', String(next / 100))
              }} />
            <Button disabled={!native || working || options.opacity === transparency} onClick={() => {
              setWorking(true)
              setNotice('')
              void saveWindowOpacity(transparency).then(() => {
                savedOpacity.current = transparency
                setOptions(current => ({ ...current, opacity: transparency }))
                document.body.style.setProperty('--window-opacity', String(transparency / 100))
              }).catch(error => {
                setTransparency(options.opacity)
                document.body.style.setProperty('--window-opacity', String(options.opacity / 100))
                setNotice(safeMessage(error))
              }).finally(() => setWorking(false))
            }}>{t('settings.general.applyOpacity')}</Button>
          </SettingsRow>
        </SettingsSection>
      </>}
      {category === 'shortcuts' && <ShortcutSettings />}
      {(category === 'models' || category === 'modes') && <AiPreferences category={category} initialProvider={initialAiProvider} aiStatus={aiStatus}
        thinkingEffort={thinkingEffort} onSaved={onKeySaved} onThinkingEffortSync={onThinkingEffortSync} />}
      {category === 'models' && <ManualBrowser />}
      {category === 'cloud' && <CloudPreferences onCloudChanged={onCloudChanged} />}
      {category === 'memory' && memorySnapshot && onMemoryAction && <MemorySettings snapshot={memorySnapshot} onAction={onMemoryAction} />}
      {category === 'voice' && <VoiceSettings />}
      {category === 'pet' && <SettingsSection title={isEn ? 'Desktop Pet Bridge' : '桌宠联动'}>
        <SettingsRow title={isEn ? 'Quick Chat' : '快捷对话'} description={isEn ? 'Right-click the pet and choose Open Chat. Only quick-chat replies show in the desktop bubble. Silent mode.' : '右键桌宠选择“打开对话”。仅快捷对话的回答会显示在桌面气泡中。下次打开会沿用启动或停止的选择。本版桌宠为静音模式。'} />
        <SettingsRow title={isEn ? 'Pet Status' : '桌宠状态'} description={pet?.trusted ? `已验证身份 · ${pet.visible ? '可见' : '隐藏'}${pet.visibility_event ? ' · 收到可见性事件' : ''}` : (isEn ? 'Waiting to start local desktop pet' : '等待启动本地桌宠')}>
          <Button disabled={!native || working} onClick={() => void petAction('start')}>{isEn ? 'Start Pet' : '启动桌宠'}</Button>
          <Button disabled={working || !pet?.trusted} onClick={() => void petAction('toggle')}>{isEn ? 'Toggle Visibility' : '切换显隐'}</Button>
          <Button disabled={working || !pet?.trusted} onClick={() => void petAction('dismiss')}>{isEn ? 'Dismiss Bubble' : '收起气泡'}</Button>
          <Button disabled={working || !pet?.trusted} onClick={() => void petAction('stop')}>{isEn ? 'Stop Pet' : '停止桌宠'}</Button>
        </SettingsRow>
      </SettingsSection>}
      {category === 'personal' && <SettingsSection title={isEn ? 'Avatars' : '头像'}>
        <SettingsRow title={isEn ? 'Assistant Avatar' : '助手头像'} description={isEn ? 'Used in chat replies only.' : '仅用于聊天回复，不改变应用图标和桌宠。'}><ProfileAvatar assistant dark={dark} image={assistantAvatar} onChange={onAssistantChange} /></SettingsRow>
        <SettingsRow title={isEn ? 'User Avatar' : '用户头像'} description={isEn ? 'Choose a local image as your avatar.' : '从本机选择图片作为用户头像。'}><ProfileAvatar dark={dark} image={userAvatar} onChange={onAvatarChange} /></SettingsRow>
      </SettingsSection>}
      {category === 'personal' && native && <PersonalSettings saved={personal} onChange={onPersonal} />}
      {category === 'privacy' && <HistoryPreferences historyEnabled={historyEnabled} restoreLast={restoreLast} onHistory={onHistory} onDeleteSavedHistory={onDeleteSavedHistory} />}
      {category === 'about' && <SettingsSection title={t('settings.ai.aboutSection')}>
        <SettingsRow title="AskPane" description={t('settings.ai.aboutTagline')}><img className="about-logo" src={brandAppIcon(dark)} alt="" /></SettingsRow>
        <SettingsRow title={t('settings.ai.currentVersion')} description={`v${version}`} />
        {onReplaySplash && <SettingsRow title={isEn ? 'Startup Animation' : '启动动画'} description={isEn ? 'Replay the AskPane Logo and cursive hello-style startup animation.' : '重播冷启动 Logo 与仿 iOS 手写描边书写 AskPane 动画。'}>
          <Button type="button" variant="soft" onClick={onReplaySplash}>{isEn ? 'Replay Startup Animation' : '重播启动动画'}</Button>
        </SettingsRow>}
        {onReplayOnboarding && <SettingsRow title={isEn ? 'First-Time Onboarding' : '首次引导与表格教学'} description={isEn ? 'Revisit role/tone preferences and the interactive spreadsheet tutorial.' : '重新调整职位/语气/深度偏好或重温交互式表格动画教程。'}>
          <Button type="button" variant="soft" onClick={onReplayOnboarding}>{isEn ? 'Replay Onboarding' : '重温首次引导'}</Button>
        </SettingsRow>}
      </SettingsSection>}
      {notice && <p className="setting-notice" role="status">{notice}</p>}
    </div>
  </div>
}

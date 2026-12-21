import { withPet } from '../desktop/edition'
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { SettingsRow, SettingsSection } from '../components/layout'
import { Button, Input, Switch } from '../components/ui/controls'
import { manageShortcuts, native, safeMessage, type ShortcutAction, type ShortcutBindings, type ShortcutSnapshot } from '../desktop/api'

const actions: [ShortcutAction, string][] = [
  ['visibility', '显示或隐藏窗口'],
  ['assistant', '唤出通用助手'],
  ['quiz', '唤出搜题模式'],
  ['pet', '显示或隐藏桌宠'],
  ['region', '区域截图'],
  ['screen', '当前屏幕截图'],
  ['compact', '切换紧凑窗口'],
]
const messages = {
  invalid: '键位无效。使用 Ctrl、Alt、Win 中至少一个修饰键，再按字母、数字、空格或 F1–F24。',
  duplicate: '有两个操作使用了同一个组合键。',
  conflict: 'Windows 未能注册全部键位。请检查其他应用的快捷键或系统保留键位。',
  storage: '快捷键配置无法读取或保存。请检查应用的数据目录。',
  rollback: 'Windows 未能完整恢复旧键位。各行显示当前实际已注册的组合键。',
  stale: '快捷键已由其他操作修改。已重新读取设置，请核对后重试。',
} satisfies Record<NonNullable<ShortcutSnapshot['problem']>, string>

export function shortcutFromKey(event: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>) {
  if (!event.ctrlKey && !event.altKey && !event.metaKey) return null
  const key = /^(Key[A-Z]|Digit[0-9])$/.test(event.code) ? event.code.at(-1)
    : /^(F([1-9]|1[0-9]|2[0-4])|Space)$/.test(event.code) ? event.code : null
  return key ? [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Super', key].filter(Boolean).join('+') : null
}

export function ShortcutSettings() {
  const [state, setState] = useState<ShortcutSnapshot | null>(null)
  const [draft, setDraft] = useState<ShortcutBindings>({})
  const [recording, setRecording] = useState<ShortcutAction | null>(null)
  const [notice, setNotice] = useState('')
  const busy = useRef(false)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (!native) return
    let live = true
    void manageShortcuts({ kind: 'read' }).then(snapshot => {
      if (!live) return
      setState(snapshot)
      setDraft(snapshot.configured)
      setNotice(snapshot.problem ? messages[snapshot.problem] : '')
    }).catch(error => { if (live) setNotice(safeMessage(error)) })
    return () => { live = false }
  }, [])

  function edit(action: ShortcutAction, value: string) {
    setDraft(current => ({ ...current, [action]: value }))
  }

  async function save(event?: FormEvent, reset = false, values: ShortcutBindings = draft) {
    event?.preventDefault()
    if (!state || busy.current) return
    busy.current = true
    setPending(true)
    try {
      const bindings = Object.fromEntries(Object.entries(values).filter(([, value]) => value?.trim()))
      const next = await manageShortcuts(reset ? { kind: 'reset', revision: state.revision }
        : { kind: 'replace', revision: state.revision, bindings })
      setState(next)
      if (!next.problem || next.problem === 'stale' || next.problem === 'rollback') setDraft(next.configured)
      setNotice(next.problem ? messages[next.problem] : reset ? '默认键位已恢复。' : '快捷键已保存并在 Windows 生效。')
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setPending(false)
      busy.current = false
    }
  }

  const visibility = Object.values(state?.effective ?? {}).includes('visibility')
  return <SettingsSection title="快捷键配置">
    <SettingsRow id="visibility-shortcut-label" title="全局快捷键" description="启用或关闭窗口显隐键。">
      <Switch aria-labelledby="visibility-shortcut-label" checked={visibility} disabled={!state || pending}
        onCheckedChange={enabled => {
          if (!state) return
          void save(undefined, false, { ...state.configured, visibility: enabled ? state.configured.visibility || 'Ctrl+Alt+F10' : '' })
        }} />
    </SettingsRow>
    <p className="muted">按键录入或直接输入组合键。留空即可禁用该操作。Windows 已占用的键位可手动输入以检查冲突。</p>
    <form onSubmit={event => void save(event)}>
      {actions.filter(([action]) => withPet || action !== 'pet').map(([action, label]) => {
        const registered = Object.entries(state?.effective ?? {}).filter(([, value]) => value === action).map(([chord]) => chord.replace('Super', 'Win'))
        return <SettingsRow key={action} title={label} description={state ? registered.join('、') || '当前未注册' : 'Windows 桌面设置'}>
          <Input aria-label={`${label}键位`} value={draft[action] ?? ''} maxLength={36} disabled={!state || pending} placeholder="未设置"
            onChange={event => edit(action, event.currentTarget.value)} onBlur={() => setRecording(null)}
            onKeyDown={event => {
              if (recording !== action) return
              if (event.key === 'Tab') return
              event.preventDefault()
              if (event.key === 'Escape') { setRecording(null); return }
              if (event.key === 'Backspace' || event.key === 'Delete') { edit(action, ''); setRecording(null); return }
              const chord = shortcutFromKey(event)
              if (chord) { edit(action, chord); setRecording(null) }
            }} onFocus={event => { if (recording === action) event.currentTarget.select() }}
            id={`shortcut-${action}`} />
          <Button type="button" disabled={!state || pending} aria-label={`录入${label}`}
            onClick={() => { document.getElementById(`shortcut-${action}`)?.focus(); setRecording(action) }}>
            {recording === action ? '请按组合键' : '录入'}
          </Button>
        </SettingsRow>
      })}
      <div className="setting-actions">
        <Button type="submit" variant="primary" disabled={!state || pending}>保存快捷键</Button>
        <Button type="button" disabled={!state || pending} onClick={event => void save(event, true)}>恢复默认键位</Button>
      </div>
    </form>
    {notice && <p role="status" className="setting-notice">{notice}</p>}
  </SettingsSection>
}

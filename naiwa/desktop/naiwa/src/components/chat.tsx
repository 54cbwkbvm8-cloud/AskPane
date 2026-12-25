import { DropdownMenu as RadixMenu } from 'radix-ui'
import { lazy, memo, Suspense, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react'
import { useI18n } from '../design/i18n'
import { officialProviders, providerForKnownModel, type ProviderModelOption } from '../design/providers'
import type { AiProvider, ProviderCredentials, ThinkingEffort } from '../desktop/api'
import type { AgentPermission } from '../state/agent'
import type { Message } from '../state/conversation'
import { extractAtMention, filterMentionCandidates, type AttachedMention, type MentionCandidate } from '../state/skills'
import { Avatar, Button, IconButton, Textarea } from './ui/controls'
import { LoadingIndicator } from './ui/status'
import { Tooltip } from './ui/surfaces'
import { Icon, type IconName } from './icons'

const Markdown = lazy(() => import('./markdown'))
const CopyAction = lazy(() => import('./markdown').then(module => ({ default: module.CopyAction })))

type Actions = { edit?: () => void; regenerate?: () => void; remove?: () => void; saveMemory?: () => void }

export function MessageActions({ text, edit, regenerate, remove, saveMemory }: { text: string } & Actions) {
  const { t } = useI18n()
  return <div className="message-actions">
    {text && <Suspense><CopyAction label={t('chat.copy')} text={text} /></Suspense>}
    {saveMemory && text && <IconButton aria-label={t('chat.saveMemory')} title={t('chat.saveMemory')} onClick={saveMemory}><Icon name="memory" /></IconButton>}
    {edit && <IconButton aria-label={t('chat.edit')} title={t('chat.edit')} onClick={edit}><Icon name="edit" /></IconButton>}
    {regenerate && <IconButton aria-label={t('chat.regenerate')} title={t('chat.regenerate')} onClick={regenerate}><Icon name="retry" /></IconButton>}
    {remove && <IconButton aria-label={t('chat.deleteTurn')} title={t('chat.deleteTurn')} onClick={remove}><Icon name="close" /></IconButton>}
  </div>
}

export const UserMessage = memo(function UserMessage({ message, actions, avatar }: { message: Message; actions?: Actions; avatar?: string | null }) {
  return <article className="message user" aria-label="你">
    {avatar && <Avatar user src={avatar} />}<div className="user-content"><div className="bubble">{message.body}</div><MessageActions text={message.body} {...actions} /></div>
  </article>
})

export function ThinkingIndicator() {
  const { t } = useI18n()
  return <LoadingIndicator label={t('chat.thinking')} />
}

export function StreamingIndicator() {
  const { t } = useI18n()
  return <span className="streaming-indicator" role="status">{t('chat.generating')}</span>
}

export const AssistantMessage = memo(function AssistantMessage({ message, streaming, actions, avatar, dark }: { avatar?: string | null; dark?: boolean; message: Message; streaming: boolean; actions?: Actions }) {
  const { t } = useI18n()
  return <article className="message assistant" aria-label="AskPane">
    <Avatar dark={dark} src={avatar ?? undefined} /><div className="answer">
      <div className="message-byline"><strong>AskPane</strong>{streaming && message.body && <StreamingIndicator />}</div>
      <div className="bubble">
        {message.body ? <Suspense fallback={<div className="message-fallback">{message.body}</div>}><Markdown text={message.body} /></Suspense> : streaming ? <ThinkingIndicator /> : null}
      </div>
      {!streaming && message.status && message.status !== 'completed' && <p className="muted">
        {message.status === 'cancelled' ? t('chat.stopped') : message.status === 'failed' ? t('chat.failed') : t('chat.interrupted')}
      </p>}
      {!streaming && <MessageActions text={message.body} {...actions} />}
    </div>
  </article>
})

export const ChatMessage = memo(function ChatMessage({ message, streaming = false, assistantAvatar, userAvatar, dark, onEdit, onRegenerate, onRemove, onSaveMemory }: {
  message: Message
  streaming?: boolean
  assistantAvatar?: string | null
  userAvatar?: string | null
  dark?: boolean
  onEdit?: (id: number) => void
  onRegenerate?: (id: number) => void
  onRemove?: (id: number) => void
  onSaveMemory?: (body: string) => void
}) {
  const remove = onRemove && (() => onRemove(message.id))
  const saveMemory = onSaveMemory && message.body.trim() ? () => onSaveMemory(message.body) : undefined
  return message.author === 'assistant'
    ? <AssistantMessage avatar={assistantAvatar} dark={dark} message={message} streaming={streaming} actions={{ remove, saveMemory, regenerate: onRegenerate && (() => onRegenerate(message.id)) }} />
    : <UserMessage message={message} avatar={userAvatar} actions={{ remove, saveMemory, edit: onEdit && (() => onEdit(message.id)) }} />
})

export const ChatBubble = ChatMessage

export function AttachmentChip({ name, error, onRemove, onDetails, detail }: { name: string; error?: boolean; onRemove?: () => void; onDetails?: () => void; detail?: string }) {
  return <div className="attachment-chip" data-error={error || undefined}><Icon name={error ? 'warning' : 'paperclip'} />
    {onDetails ? <button className="attachment-name" title={name} type="button" onClick={onDetails}>{name}</button> : <span title={name}>{name}</span>}
    {error ? <strong>{detail ?? '解析失败'}</strong> : detail && <small>{detail}</small>}
    {onRemove && <IconButton aria-label={`移除 ${name}`} onClick={onRemove}><Icon name="close" /></IconButton>}
  </div>
}

export function ScreenshotPreview({ src, onRemove }: { src: string; onRemove?: () => void }) {
  return <figure className="screenshot-preview"><img src={src} alt="本地截图预览" />
    {onRemove && <IconButton aria-label="移除截图" onClick={onRemove}><Icon name="close" /></IconButton>}
  </figure>
}

export function StopGeneratingButton({ onStop, stopping }: { onStop: () => void; stopping?: boolean }) {
  const { t } = useI18n()
  return <IconButton className="send" variant="primary" aria-label={t('chat.stop')} disabled={stopping} onClick={onStop}><Icon name="stop" /></IconButton>
}

export function ScrollToBottom({ onClick }: { onClick: () => void }) {
  const { t } = useI18n()
  return <Tooltip text={t('chat.backToBottom')}><IconButton className="scroll-bottom" variant="soft" aria-label={t('chat.backToBottom')} onClick={onClick}><Icon name="down" /></IconButton></Tooltip>
}

export type WorkMode = 'quiz' | 'global_assistant'
export type ComposerMode = 'chat' | 'local_computer' | 'cloud_computer'

export type ComposerModelOption = ProviderModelOption

export const connectedDeepSeekModels: ComposerModelOption[] = officialProviders[0].models

export const previewModelGroups: { provider: string; providerId: AiProvider; items: ComposerModelOption[] }[] = officialProviders
  .slice(1)
  .map(spec => ({ provider: spec.nameEn, providerId: spec.id, items: spec.models }))

export const previewModelOptions: ComposerModelOption[] = previewModelGroups.flatMap(group => group.items)

function buildProviderGroups(activeProvider: AiProvider, activeModel?: string, compatibleOrigin?: string) {
  const groups: { providerId: AiProvider; label: string; items: ComposerModelOption[] }[] = []
  if (compatibleOrigin) {
    let host = '兼容服务'
    try { host = new URL(compatibleOrigin).hostname } catch { /* fallback */ }
    const modelId = activeProvider === 'compatible' && activeModel ? activeModel : 'custom-model'
    groups.push({
      providerId: 'compatible',
      label: host,
      items: [{ id: modelId, label: modelId, detailZh: `兼容服务 · ${host}`, detailEn: `Compatible · ${host}`, provider: 'compatible' }],
    })
  }
  for (const spec of officialProviders) {
    const items = [...spec.models]
    if (activeProvider === spec.id && activeModel && !items.some(item => item.id === activeModel)) {
      items.unshift({ id: activeModel, label: activeModel, detailZh: '当前自定义模型', detailEn: 'Configured model', provider: spec.id })
    }
    groups.push({ providerId: spec.id, label: spec.nameEn, items })
  }
  return groups
}

type ComposerProps = {
  draft: string
  busy: boolean
  stopping?: boolean
  invalid: boolean
  onDraft: (draft: string) => void
  onSend: (event: FormEvent) => void
  onStop: () => void
  onIntent?: () => void
  onVoice?: () => void
  onAttachments?: () => void
  onCapture?: () => void
  hasAttachments?: boolean
  editor?: Ref<HTMLTextAreaElement>
  children?: ReactNode
  composerMode?: ComposerMode
  onComposerModeChange?: (mode: ComposerMode) => void
  localPermission?: AgentPermission
  cloudPermission?: AgentPermission
  onPermissionSelect?: (mode: 'local_computer' | 'cloud_computer', permission: AgentPermission) => void
  selectedModel?: string
  activeModel?: string
  activeProvider?: AiProvider
  credentials?: ProviderCredentials
  compatibleOrigin?: string
  modelPending?: boolean
  onModelSelect?: (model: string, provider: AiProvider) => void
  onManageModels?: () => void
  thinkingEffort?: ThinkingEffort
  thinkingPending?: boolean
  thinkingSupported?: boolean
  onThinkingChange?: (effort: ThinkingEffort) => void
  mentionCandidates?: MentionCandidate[]
  attachedMentions?: AttachedMention[]
  onSelectMention?: (candidate: MentionCandidate) => void
  onRemoveMention?: (id: string) => void
}

function PendingTool({ label, icon }: { label: string; icon: IconName }) {
  return <Tooltip text={`${label} · 尚未接入`}><span className="composer-tool" tabIndex={0} aria-label={`${label}，尚未接入`} role="button" aria-disabled="true"><Icon name={icon} /></span></Tooltip>
}

export function Composer({ draft, busy, stopping, invalid, onDraft, onSend, onStop, onIntent, onVoice, onAttachments, onCapture, hasAttachments, editor, children,
  composerMode = 'chat', onComposerModeChange, localPermission = 'ask', cloudPermission = 'ask', onPermissionSelect, selectedModel, activeModel, activeProvider = 'deepseek', credentials, compatibleOrigin, modelPending = false, onModelSelect, onManageModels,
  thinkingEffort = 'off', thinkingPending = false, thinkingSupported = true, onThinkingChange,
  mentionCandidates = [], attachedMentions = [], onSelectMention, onRemoveMention }: ComposerProps) {
  const { t, isEn } = useI18n()
  const form = useRef<HTMLFormElement>(null)
  const composing = useRef(false)
  const [caretPos, setCaretPos] = useState<number | undefined>(undefined)
  const [mentionDismissedFor, setMentionDismissedFor] = useState<string | null>(null)
  const [mentionIndex, setMentionIndex] = useState(0)

  const activeMention = useMemo(() => {
    if (!onSelectMention || busy) return null
    const parsed = extractAtMention(draft, caretPos)
    if (!parsed) return null
    if (mentionDismissedFor === `${parsed.start}:${parsed.query}`) return null
    return parsed
  }, [draft, caretPos, onSelectMention, busy, mentionDismissedFor])

  const filteredMentions = useMemo(
    () => (activeMention ? filterMentionCandidates(mentionCandidates, activeMention.query) : []),
    [activeMention, mentionCandidates],
  )
  const safeMentionIdx = filteredMentions.length > 0 ? Math.min(mentionIndex, filteredMentions.length - 1) : 0

  function pickMention(candidate: MentionCandidate) {
    if (!activeMention || !onSelectMention) return
    const before = draft.slice(0, activeMention.start)
    const after = draft.slice(activeMention.end)
    const nextDraft = `${before}${after.replace(/^\s+/, '')}`
    onDraft(nextDraft)
    setCaretPos(before.length)
    setMentionDismissedFor(null)
    setMentionIndex(0)
    onSelectMention(candidate)
  }
  useLayoutEffect(() => {
    const input = form.current?.querySelector('textarea')
    if (!input) return
    const measure = () => {
      input.style.blockSize = '0px'
      const height = Math.max(36, input.scrollHeight)
      input.style.blockSize = `${height}px`
      input.style.overflowY = input.clientHeight < height ? 'auto' : 'hidden'
    }
    measure()
    if (typeof ResizeObserver === 'undefined' || !input.parentElement) return
    let width = input.clientWidth
    const observer = new ResizeObserver(() => {
      if (width === input.clientWidth) return
      width = input.clientWidth
      measure()
    })
    observer.observe(input.parentElement)
    return () => observer.disconnect()
  }, [draft])

  const modeChoices: { value: ComposerMode; label: string; description: string; icon: IconName }[] = [
    { value: 'chat', label: t('mode.chat'), description: t('mode.chatDesc'), icon: 'chat' },
    { value: 'local_computer', label: t('mode.localComputer'), description: t('mode.localComputerDesc'), icon: 'laptop' },
    { value: 'cloud_computer', label: t('mode.cloudComputer'), description: t('mode.cloudComputerDesc'), icon: 'cloud' },
  ]
  const permissionChoices: { value: AgentPermission; label: string; shortLabel: string; description: string }[] = [
    { value: 'read_only', label: t('perm.read_only'), shortLabel: t('perm.read_only.short'), description: t('perm.read_only.desc') },
    { value: 'ask', label: t('perm.ask'), shortLabel: t('perm.ask.short'), description: t('perm.ask.desc') },
    { value: 'auto_edit', label: t('perm.auto_edit'), shortLabel: t('perm.auto_edit.short'), description: t('perm.auto_edit.desc') },
    { value: 'full_allow', label: t('perm.full_allow'), shortLabel: t('perm.full_allow.short'), description: t('perm.full_allow.desc') },
  ]
  const shortPermLabel = (perm: AgentPermission) => permissionChoices.find(item => item.value === perm)?.shortLabel ?? perm
  const currentModeChoice = modeChoices.find(item => item.value === composerMode) ?? modeChoices[0]
  const modeButtonLabel = composerMode === 'local_computer'
    ? `${currentModeChoice.label} · ${shortPermLabel(localPermission)}`
    : composerMode === 'cloud_computer'
      ? `${currentModeChoice.label} · ${shortPermLabel(cloudPermission)}`
      : currentModeChoice.label

  const providerGroups = buildProviderGroups(activeProvider, activeModel, compatibleOrigin)
  const displayModel = selectedModel || activeModel || 'deepseek-flash'
  const selectedRadioKey = `${activeProvider}::${displayModel}`
  const isConfigured = (provider: AiProvider) => !credentials || credentials[provider] === 'configured'

  const thinkingChoices: { value: ThinkingEffort; label: string; description: string }[] = [
    { value: 'off', label: t('thinking.off'), description: t('thinking.offDesc') },
    { value: 'low', label: t('thinking.low'), description: t('thinking.lowDesc') },
    { value: 'medium', label: t('thinking.medium'), description: t('thinking.mediumDesc') },
    { value: 'high', label: t('thinking.high'), description: t('thinking.highDesc') },
  ]
  const activeThinking = thinkingChoices.find(item => item.value === thinkingEffort) ?? thinkingChoices[0]
  const effectiveThinking = thinkingSupported ? activeThinking : thinkingChoices[0]

  return <form ref={form} className="composer column" onSubmit={onSend}>
    {activeMention && <div className="mention-popover" role="listbox" aria-label={t('mention.header')}>
      <div className="mention-popover-head">{t('mention.header')}</div>
      {filteredMentions.length === 0 ? <div className="mention-empty">{t('mention.empty')}</div>
        : filteredMentions.slice(0, 8).map((item, idx) => <button key={item.id} type="button" role="option"
          aria-selected={idx === safeMentionIdx}
          className={`mention-item${idx === safeMentionIdx ? ' is-active' : ''}`}
          onMouseDown={event => event.preventDefault()}
          onMouseEnter={() => setMentionIndex(idx)}
          onClick={() => pickMention(item)}>
          <Icon name={item.icon} />
          <span className="mention-item-copy">
            <span className="mention-item-title">
              <strong>{`@${item.name}`}</strong>
              <span className="composer-preview-pill">{item.kind === 'skill' ? t('mention.typeSkill') : t('mention.typePlugin')}</span>
            </span>
            <small>{item.description}</small>
          </span>
        </button>)}
    </div>}
    {(children || attachedMentions.length > 0) && <div className="composer-extras">
      {attachedMentions.map(item => <span key={item.id} className="mention-chip">
        <Icon name={item.kind === 'skill' ? 'memory' : 'plugins'} />
        <strong>{`@${item.name}`}</strong>
        <small>{item.kind === 'skill' ? t('mention.typeSkill') : t('mention.typePlugin')}</small>
        {onRemoveMention && <IconButton type="button" aria-label={t('mention.removeAria', { name: item.name })} onClick={() => onRemoveMention(item.id)}><Icon name="close" /></IconButton>}
      </span>)}
      {children}
    </div>}
    <Textarea ref={editor} aria-label={t('chat.inputPlaceholder')} placeholder={t('chat.inputPlaceholder')} rows={1} maxLength={2000} aria-invalid={invalid}
      value={draft} onPointerDown={onIntent}
      onChange={event => {
        setMentionDismissedFor(null)
        setMentionIndex(0)
        setCaretPos(event.target.selectionStart ?? event.target.value.length)
        onDraft(event.target.value)
      }}
      onSelect={event => setCaretPos(event.currentTarget.selectionStart ?? event.currentTarget.value.length)}
      onCompositionStart={() => { composing.current = true }}
      onCompositionEnd={() => { composing.current = false }} onKeyDown={event => {
        if (activeMention) {
          if (event.key === 'Escape') {
            event.preventDefault()
            setMentionDismissedFor(`${activeMention.start}:${activeMention.query}`)
            return
          }
          if (filteredMentions.length > 0) {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setMentionIndex(i => (i + 1) % Math.min(filteredMentions.length, 8))
              return
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault()
              const count = Math.min(filteredMentions.length, 8)
              setMentionIndex(i => (i - 1 + count) % count)
              return
            }
            if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && !composing.current) {
              event.preventDefault()
              pickMention(filteredMentions[safeMentionIdx])
              return
            }
          }
        }
        if (event.key !== 'Enter' || event.shiftKey || composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
        event.preventDefault()
        if (!busy && !stopping && !invalid && (draft.trim() || hasAttachments)) event.currentTarget.form?.requestSubmit()
      }} />
    <div className="composer-toolbar">
      <div className="composer-tools">
        <div className="composer-icon-tools">
          {onAttachments ? <Tooltip text={t('chat.addAttachment')}><IconButton type="button" aria-label={t('chat.addAttachment')} disabled={busy} onClick={onAttachments}><Icon name="paperclip" /></IconButton></Tooltip>
            : <PendingTool label={t('chat.addAttachment')} icon="paperclip" />}
          {onCapture ? <Tooltip text={t('chat.capture')}><IconButton type="button" aria-label={t('chat.capture')} disabled={busy} onClick={onCapture}><Icon name="capture" /></IconButton></Tooltip>
            : <PendingTool label={t('chat.capture')} icon="capture" />}
          {onVoice ? <Tooltip text={t('chat.voice')}><IconButton type="button" aria-label={t('chat.voice')} disabled={busy} onClick={onVoice}><Icon name="mic" /></IconButton></Tooltip>
            : <PendingTool label={t('chat.voice')} icon="mic" />}
        </div>
        <div className="composer-selectors">
          <RadixMenu.Root>
            <RadixMenu.Trigger asChild>
              <Button type="button" variant="ghost" className="composer-select composer-mode-btn" aria-label={t('mode.buttonAria')} disabled={busy} title={modeButtonLabel}>
                <span>{modeButtonLabel}</span>
                <Icon name="down" />
              </Button>
            </RadixMenu.Trigger>
            <RadixMenu.Portal>
              <RadixMenu.Content className="ui-popover composer-menu" side="top" align="start" sideOffset={8} collisionPadding={12}>
                <RadixMenu.Label className="composer-menu-label">{t('mode.menuLabel')}</RadixMenu.Label>
                <RadixMenu.Item className="ui-menu-item composer-menu-item" onSelect={() => onComposerModeChange?.('chat')}>
                  <span className="composer-item-copy">
                    <span className="composer-item-title"><strong>{modeChoices[0].label}</strong></span>
                    <small>{modeChoices[0].description}</small>
                  </span>
                  <span className="composer-item-check" aria-hidden="true">{composerMode === 'chat' && <Icon name="check" />}</span>
                </RadixMenu.Item>
                {(['local_computer', 'cloud_computer'] as const).map(agentMode => {
                  const choice = modeChoices.find(item => item.value === agentMode)!
                  const currentPerm = agentMode === 'local_computer' ? localPermission : cloudPermission
                  const active = composerMode === agentMode
                  return <RadixMenu.Sub key={agentMode}>
                    <RadixMenu.SubTrigger className="ui-menu-item composer-menu-item composer-submenu-trigger"
                      onClick={() => onComposerModeChange?.(agentMode)}>
                      <span className="composer-item-copy">
                        <span className="composer-item-title">
                          <strong>{choice.label}</strong>
                          <span className="composer-preview-pill">{shortPermLabel(currentPerm)}</span>
                        </span>
                        <small>{choice.description}</small>
                      </span>
                      <span className="composer-submenu-tail" aria-hidden="true">
                        {active && <Icon name="check" />}
                        <Icon name="chevron" />
                      </span>
                    </RadixMenu.SubTrigger>
                    <RadixMenu.Portal>
                      <RadixMenu.SubContent className="ui-popover composer-menu composer-submenu" sideOffset={6} alignOffset={-4} collisionPadding={12}>
                        <RadixMenu.Label className="composer-menu-label">{choice.label}</RadixMenu.Label>
                        <RadixMenu.RadioGroup value={currentPerm}>
                          {permissionChoices.map(perm => <RadixMenu.RadioItem key={perm.value} value={perm.value}
                            className="ui-menu-item composer-menu-item"
                            onSelect={() => {
                              if (onPermissionSelect) onPermissionSelect(agentMode, perm.value)
                              else onComposerModeChange?.(agentMode)
                            }}>
                            <span className="composer-item-copy">
                              <span className="composer-item-title"><strong>{perm.label}</strong></span>
                              <small>{perm.description}</small>
                            </span>
                            <span className="composer-item-check" aria-hidden="true">{active && currentPerm === perm.value && <Icon name="check" />}</span>
                          </RadixMenu.RadioItem>)}
                        </RadixMenu.RadioGroup>
                      </RadixMenu.SubContent>
                    </RadixMenu.Portal>
                  </RadixMenu.Sub>
                })}
                <p className="composer-preview-note" data-active={composerMode !== 'chat' || undefined}>{t('mode.previewFooter')}</p>
              </RadixMenu.Content>
            </RadixMenu.Portal>
          </RadixMenu.Root>

          <RadixMenu.Root>
            <RadixMenu.Trigger asChild>
              <Button type="button" variant="ghost" className="composer-select composer-model-btn" aria-label={t('model.buttonAria')} disabled={busy || modelPending} title={displayModel}>
                <span className="composer-model-name">{displayModel}</span>
                <Icon name="down" />
              </Button>
            </RadixMenu.Trigger>
            <RadixMenu.Portal>
              <RadixMenu.Content className="ui-popover composer-menu composer-model-menu" side="top" align="start" sideOffset={8} collisionPadding={12}>
                <div className="composer-model-scroll">
                  <RadixMenu.RadioGroup value={selectedRadioKey} onValueChange={value => {
                    const sep = value.indexOf('::')
                    if (sep > 0) {
                      const prov = value.slice(0, sep) as AiProvider
                      const id = value.slice(sep + 2)
                      onModelSelect?.(id, prov)
                    } else {
                      const guessed = providerForKnownModel(value) ?? activeProvider
                      onModelSelect?.(value, guessed)
                    }
                  }}>
                    {providerGroups.map((group, idx) => {
                      const configured = isConfigured(group.providerId)
                      return <RadixMenu.Group key={group.providerId}>
                        <RadixMenu.Label className={`composer-provider-header${idx > 0 ? ' composer-menu-label-spaced' : ''}`}>
                          <span className="composer-provider-label-inline">{group.label}</span>
                          {credentials && <span className={`composer-cred-pill${configured ? ' is-ready' : ''}`}>
                            {configured ? t('model.keyConfigured') : t('model.keyMissing')}
                          </span>}
                        </RadixMenu.Label>
                        {group.items.map(item => {
                          const radioVal = `${group.providerId}::${item.id}`
                          const checked = selectedRadioKey === radioVal
                          return <RadixMenu.RadioItem key={radioVal} value={radioVal} className="ui-menu-item composer-menu-item">
                            <span className="composer-item-copy">
                              <span className="composer-item-title"><strong>{item.label}</strong></span>
                              <small>{isEn ? item.detailEn : item.detailZh}</small>
                            </span>
                            <span className="composer-item-check" aria-hidden="true">{checked && <Icon name="check" />}</span>
                          </RadixMenu.RadioItem>
                        })}
                      </RadixMenu.Group>
                    })}
                  </RadixMenu.RadioGroup>
                </div>
                <p className="composer-preview-note">{t('model.previewNotice')}</p>
                {onManageModels && <div className="composer-menu-footer">
                  <RadixMenu.Item className="ui-menu-item composer-manage-item" onSelect={onManageModels}>
                    <span>{t('model.manage')}</span><Icon name="chevron" />
                  </RadixMenu.Item>
                </div>}
              </RadixMenu.Content>
            </RadixMenu.Portal>
          </RadixMenu.Root>

          <RadixMenu.Root>
            <RadixMenu.Trigger asChild>
              <Button type="button" variant="ghost" className="composer-select composer-thinking-btn" aria-label={t('thinking.buttonAria')}
                disabled={busy || thinkingPending} title={`${t('thinking.menuLabel')}: ${effectiveThinking.label}`}>
                <Icon name="brain" />
                <span className="composer-thinking-label">{isEn ? `${t('thinking.prefix')}: ${effectiveThinking.label}` : `${t('thinking.prefix')}：${effectiveThinking.label}`}</span>
                <Icon name="down" />
              </Button>
            </RadixMenu.Trigger>
            <RadixMenu.Portal>
              <RadixMenu.Content className="ui-popover composer-menu composer-thinking-menu" side="top" align="start" sideOffset={8} collisionPadding={12}>
                <RadixMenu.Label className="composer-menu-label">{t('thinking.menuLabel')}</RadixMenu.Label>
                <RadixMenu.RadioGroup value={effectiveThinking.value} onValueChange={value => {
                  if (value === 'off' || value === 'low' || value === 'medium' || value === 'high') onThinkingChange?.(value)
                }}>
                  {thinkingChoices.map(choice => <RadixMenu.RadioItem key={choice.value} value={choice.value}
                    disabled={!thinkingSupported && choice.value !== 'off'} className="ui-menu-item composer-menu-item">
                    <span className="composer-item-copy"><strong>{choice.label}</strong><small>{choice.description}</small></span>
                    <span className="composer-item-check" aria-hidden="true">{effectiveThinking.value === choice.value && <Icon name="check" />}</span>
                  </RadixMenu.RadioItem>)}
                </RadixMenu.RadioGroup>
                <p className="composer-preview-note">{thinkingSupported ? t('thinking.footer') : t('thinking.unsupported')}</p>
              </RadixMenu.Content>
            </RadixMenu.Portal>
          </RadixMenu.Root>
        </div>
      </div>
      {busy || stopping ? <StopGeneratingButton stopping={stopping} onStop={onStop} />
        : <IconButton type="submit" variant="primary" className="send" aria-label={t('chat.send')} disabled={(!draft.trim() && !hasAttachments) || invalid}><Icon name="arrow" /></IconButton>}
    </div>
  </form>
}

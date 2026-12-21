import { Wallpaper, readStyle, type Personal } from '../components/personal'
import { OcrReview, appendExtract } from '../components/ocr-review'
import { VoiceDialog } from '../components/voice'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { listen } from '@tauri-apps/api/event'
import { AnimatePresence, motion, MotionConfig, useAnimationControls, useReducedMotion } from 'motion/react'
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { AttachmentChip, ChatMessage, Composer, ScreenshotPreview, ScrollToBottom } from '../components/chat'
import { Icon } from '../components/icons'
import { Button, Input, Textarea } from '../components/ui/controls'
import { Dialog, Select, SegmentedControl } from '../components/ui/surfaces'
import { AppSidebar, MobileSidebar, WindowTitleBar } from '../components/layout'
import { ConnectionStatus, EmptyState, ErrorState } from '../components/ui/status'
import { syntheticConversation } from './sample'
import { performPet, appearancePreferences, configureAi, getAiStatus, getWindowOptions, inputFits, native, safeMessage, updateWindow, type AiStatus, type ShortcutAction } from '../desktop/api'
import { initialAppearance, resolveTheme, saveAppearance, setDesignTokens, type Appearance } from '../design/theme'
import { useChat } from '../state/use-chat'
import { useCapture } from '../state/use-capture'
import { useAttachments, describeAttachment, canRetryAttachment } from '../state/use-attachments'
import { loadProfileAvatar } from '../components/profile-avatar'
import { Settings } from './settings'

const nativeWindow = native ? getCurrentWindow() : null
const galleryEnabled = import.meta.env.DEV || import.meta.env.VITE_M3_PREVIEW === '1'
const Gallery = galleryEnabled ? lazy(() => import('./gallery')) : null
const welcomePrompts = ['解释一个概念', '拆解一道题', '帮我梳理思路']
const compactQuery = '(max-width: 660px)'

function demoConversation() {
  if (!galleryEnabled) return []
  const count = Number(new URLSearchParams(location.search).get('messages') ?? (!native ? 2 : 0))
  return syntheticConversation(Number.isInteger(count) && count >= 0 ? Math.min(count, 300) : 0)
}

type ResizeDirection = Parameters<ReturnType<typeof getCurrentWindow>['startResizeDragging']>[0]
const resizeDirections: ResizeDirection[] = ['North', 'East', 'South', 'West', 'NorthEast', 'NorthWest', 'SouthEast', 'SouthWest']
type Page = 'chat' | 'settings' | 'gallery'
type ChatAction = { kind: 'rename' | 'delete'; id: number; title: string }
  | { kind: 'edit' | 'regenerate' | 'remove'; id: number }
  | { kind: 'clear_history' | 'clear_messages' }

export function App() {
  const [appearance, setAppearance] = useState<Appearance>(() => ({ schema_version: 1, ...initialAppearance(), emphasis: 'lighter', font_scale: 100 }))
  const { theme, reduced: lessMotion, emphasis, font_scale: fontScale } = appearance
  const appearanceRevision = useRef(0)
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const systemReduce = useReducedMotion()
  const shellMotion = useAnimationControls()
  const isClosing = useRef(false)
  const [page, setPage] = useState<Page>('chat')
  const [sidebar, setSidebar] = useState(true)
  const [drawer, setDrawer] = useState(false)
  const [narrow, setNarrow] = useState(() => matchMedia(compactQuery).matches)
  const [maximized, setMaximized] = useState(false)
  const [compacted, setCompacted] = useState(false)
  const [awayFromBottom, setAwayFromBottom] = useState(false)
  const [quick, setQuick] = useState<string | null>(null)
  const [settingsStart, setSettingsStart] = useState('appearance')
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [notice, setNotice] = useState('')
  const statusRevision = useRef<symbol | null>(null)
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null)
  const [serviceLabel, setServiceLabel] = useState('正在检查 AI 服务…')
  const chat = useChat(demoConversation, aiStatus, setServiceLabel)
  const attachments = useAttachments(setNotice)
  const capture = useCapture(setNotice)
  const [captureDisplay, setCaptureDisplay] = useState<string | null>(null)
  const [recognized, setRecognized] = useState<string | null>(null)
  const reviewSession = useRef(0)
  const [originalText, setOriginalText] = useState('')
  function closeReview() {
    ++reviewSession.current
    setOriginalText('')
    setRecognized(null)
    setPictureOpen(false)
  }
  const [pictureOpen, setPictureOpen] = useState(false)
  const { messages, busy } = chat
  const [chatAction, setChatAction] = useState<ChatAction | null>(null)
  const [actionText, setActionText] = useState<string | null>(null)
  const editMessage = useCallback((id: number) => { setActionText(null); setChatAction({ kind: 'edit', id }) }, [])
  const regenerate = useCallback((id: number) => setChatAction({ kind: 'regenerate', id }), [])
  const removeMessage = useCallback((id: number) => setChatAction({ kind: 'remove', id }), [])
  const list = useRef<HTMLDivElement>(null)
  const followBottom = useRef(true)
  const sidebarToggle = useRef<HTMLButtonElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const reduced = lessMotion || Boolean(systemReduce)
  const mode = resolveTheme(theme, systemDark)
  const invalid = !inputFits(draft)

  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    function sync() { setSystemDark(media.matches) }
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  useLayoutEffect(() => {
    setDesignTokens(mode, reduced)
    document.documentElement.dataset.emphasis = emphasis
    document.documentElement.style.setProperty('--ui-scale', String(fontScale / 100))
  }, [mode, reduced, emphasis, fontScale])
  useEffect(() => {
    if (!native) return
    let present = true
    const revision = appearanceRevision.current
    const cached: Appearance = { schema_version: 1, ...initialAppearance(), emphasis: 'lighter', font_scale: 100 }
    void appearancePreferences().then(async value => {
      if (!present || revision !== appearanceRevision.current) return
      const saved = value ?? await appearancePreferences(cached)
      if (saved && present && revision === appearanceRevision.current) setAppearance(saved)
    }).catch(error => { if (present) setNotice(safeMessage(error)) })
    return () => { present = false }
  }, [])
  const appearancePending = useRef(false)
  function applyAppearance(patch: Partial<Appearance>) {
    if (appearancePending.current) return
    appearanceRevision.current++
    const value = { ...appearance, ...patch }
    if (!native) { setAppearance(value); return }
    appearancePending.current = true
    void appearancePreferences(value).then(saved => { if (saved) setAppearance(saved) })
      .catch(error => setNotice(safeMessage(error))).finally(() => { appearancePending.current = false })
  }
  const [personal, setPersonal] = useState<Personal | null>(null)
  useEffect(() => {
    if (!native) return
    let live = true
    void readStyle().then(style => { if (live) setPersonal(style) })
      .catch(error => { if (live) setNotice(safeMessage(error)) })
    return () => { live = false }
  }, [])
  const [assistantAvatar, setAssistantAvatar] = useState<string | null>(null)
  const [userAvatar, setUserAvatar] = useState<string | null>(null)
  useEffect(() => {
    if (!native) return
    let live = true
    // The two reads share the native file picker lock.
    async function restoreAvatars() {
      for (const assistant of [false, true]) {
        if (!live) return
        try {
          const image = await loadProfileAvatar(assistant)
          if (live) (assistant ? setAssistantAvatar : setUserAvatar)(image)
        } catch (error) {
          if (live) setNotice(safeMessage(error))
        }
      }
    }
    void restoreAvatars()
    return () => { live = false }
  }, [])
  useEffect(() => { saveAppearance(globalThis.localStorage, theme, lessMotion) }, [theme, lessMotion])
  useEffect(() => {
    const media = matchMedia(compactQuery)
    const sync = () => { setNarrow(media.matches); setDrawer(false) }
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])
  useEffect(() => {
    if (!nativeWindow) return
    const window = nativeWindow
    let alive = true
    let ticket = 0
    function sync() {
      const current = ++ticket
      void Promise.all([window.isMaximized(), getWindowOptions()]).then(([isMaximized, options]) => {
        if (!alive || current !== ticket) return
        setMaximized(isMaximized)
        setCompacted(options.compact)
        document.body.style.setProperty('--window-opacity', String(options.opacity / 100))
      }).catch(() => undefined)
    }
    sync()
    globalThis.addEventListener('resize', sync)
    return () => { alive = false; globalThis.removeEventListener('resize', sync) }
  }, [])
  useEffect(() => {
    if (!nativeWindow) return
    if (reduced) shellMotion.set({ opacity: 1, scale: 1 })
    else void shellMotion.start({ opacity: 1, scale: 1, transition: { duration: 0.14, ease: 'easeOut' } })
  }, [reduced, shellMotion])
  useEffect(() => {
    const sync = () => { document.documentElement.dataset.inactive = document.hidden ? 'yes' : 'no' }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])
  useLayoutEffect(() => {
    const scroller = list.current
    const content = scroller?.firstElementChild
    if (!scroller || !content || page !== 'chat') return
    let frame = 0
    const update = () => {
      if (frame) cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (followBottom.current) scroller.scrollTop = scroller.scrollHeight
      })
    }
    update()
    if (typeof ResizeObserver === 'undefined') return () => cancelAnimationFrame(frame)
    const observer = new ResizeObserver(update)
    observer.observe(content)
    observer.observe(scroller)
    return () => { cancelAnimationFrame(frame); observer.disconnect() }
  }, [page])

  const refreshService = useCallback(() => {
    const revision = Symbol()
    statusRevision.current = revision
    void getAiStatus().then(status => {
      if (revision !== statusRevision.current) return
      setAiStatus(status)
      setServiceLabel((status.compatible_origin ? new URL(status.compatible_origin).hostname : 'AI 服务就绪') + (status.credential === 'missing' ? ' · 待配置 API Key' : ''))
    }).catch(error => {
      if (revision !== statusRevision.current) return
      setAiStatus(null)
      setServiceLabel(safeMessage(error))
    })
  }, [])
  useEffect(() => {
    if (!native) return
    refreshService()
    return () => { statusRevision.current = null }
  }, [refreshService])

  const petEvent = useEffectEvent((action: string) => {
    if (action === 'stop') { chat.stop(); return }
    if (action === 'close') return
    if (action === 'settings' || action === 'about') {
      setSettingsStart(action === 'about' ? 'about' : 'appearance')
      navigate('settings')
      return
    }
    if (action === 'screen' || action === 'region') {
      navigate('chat')
      setCaptureDisplay(null)
      void capture.open(action)
      return
    }
    navigate('chat')
    if (action === 'chat' && !busy) setQuick('')
    if (action === 'show') scrollToLatest()
    if (action === 'copy') {
      const last = [...messages].reverse().find(message => message.author === 'assistant' && message.body)
      if (last) void navigator.clipboard.writeText(last.body).then(() => setNotice('已复制上一条回答。'), () => setNotice('复制失败，请在消息旁点击复制。'))
    }
  })
  useEffect(() => {
    if (native) void performPet('theme', mode === 'dark').catch(() => undefined)
  }, [mode])

  const selectMode = useEffectEvent(async (action: ShortcutAction | 'settings') => {
    if (action === 'settings') { setSettingsStart('appearance'); navigate('settings'); return }
    if (action === 'region' || action === 'screen') {
      navigate('chat')
      setCaptureDisplay(null)
      void capture.open(action)
      return
    }
    if (action !== 'quiz' && action !== 'assistant') return
    navigate('chat')
    const mode = action === 'quiz' ? 'quiz' : 'global_assistant'
    try {
      const current = await configureAi({ kind: 'get' })
      if (!current) throw 'ai_configuration'
      if (current.mode !== mode) {
        const { schema_version, model, timeout_seconds, system_prompt, persona, compatible_origin, thinking } = current
        await configureAi({ kind: 'update', settings: { schema_version, model, mode, timeout_seconds, system_prompt, persona, compatible_origin, thinking } })
      }
      refreshService()
    } catch (error) {
      setNotice(safeMessage(error))
    }
  })
  useEffect(() => {
    if (!native) return
    let live = true
    const petEvents = listen<string>('naiwa-pet-action', event => { if (live) petEvent(event.payload) })
    void petEvents.catch(error => { if (live) setNotice(safeMessage(error)) })
    const subscribed = listen<ShortcutAction | 'settings'>('naiwa-shortcut', event => {
      if (live) void selectMode(event.payload)
    })
    void subscribed.catch(error => { if (live) setNotice(safeMessage(error)) })
    const opacity = listen<number>('naiwa-window-opacity', event => {
      if (live) document.body.style.setProperty('--window-opacity', String(event.payload / 100))
    })
    void opacity.catch(error => { if (live) setNotice(safeMessage(error)) })
    const alerts = listen<string>('naiwa-system-error', event => { if (live) setNotice(safeMessage(event.payload)) })
    void alerts.catch(error => { if (live) setNotice(safeMessage(error)) })
    return () => {
      live = false
      for (const subscription of [subscribed, opacity, alerts, petEvents]) void subscription.then(stop => stop(), () => undefined)
    }
  }, [])

  function discardDraft() {
    setDraft('')
    if (native) {
      setQuick(null)
      void attachments.clear()
      void performPet('dismiss', false).catch(() => undefined)
      if (capture.picture || capture.pending) void capture.remove()
    }
    closeReview()
    setVoiceOpen(false)
    setNotice('')
  }

  function prepareChatView() {
    followBottom.current = true
    setAwayFromBottom(false)
    setDrawer(false)
    discardDraft()
    setPage('chat')
    requestAnimationFrame(() => editor.current?.focus())
  }

  function submit(ids?: number[], imageGrant?: string) {
    if (!chat.send(draft.trim() || (imageGrant ? '请分析这张图片。' : ids?.length ? '请分析这些附件。' : ''), undefined, ids, imageGrant)) return false
    setDraft('')
    setNotice('')
    followBottom.current = true
    setAwayFromBottom(false)
    return true
  }

  function send(event: FormEvent) {
    event.preventDefault()
    if (attachments.parsing) return
    if (attachments.items.some(item => item.state === 'ok')) {
      attachments.setConfirmation(true)
      return
    }
    submit()
  }

  async function newChat() {
    if (await chat.newChat()) {
      chat.setQuery('')
      prepareChatView()
    }
  }

  async function selectChat(id: number) {
    if (id === chat.activeSession?.id) { navigate('chat'); return }
    if (await chat.select(id)) prepareChatView()
  }

  const actionValue = actionText ?? (chatAction?.kind === 'rename' ? chatAction.title
    : chatAction?.kind === 'edit' ? chat.questionFor(chatAction.id) ?? '' : '')

  async function confirmChatAction() {
    if (!chatAction) return
    const action = chatAction
    switch (action.kind) {
      case 'rename':
        if (!actionValue.trim() || !(await chat.rename(action.id, actionValue))) return
        break
      case 'delete':
        if (!(await chat.remove(action.id))) return
        if (action.id === chat.activeSession?.id) discardDraft()
        break
      case 'clear_history':
        if (!(await chat.clearHistory())) return
        discardDraft()
        break
      case 'clear_messages':
        if (!(await chat.clearMessages())) return
        discardDraft()
        break
      case 'remove': if (!(await chat.removeTurn(action.id))) return; break
      case 'edit':
      case 'regenerate': {
        const question = action.kind === 'edit' ? actionValue : chat.questionFor(action.id) ?? ''
        if (!chat.send(question.trim(), action.id)) return
        followBottom.current = true
        setAwayFromBottom(false)
        break
      }
    }
    setChatAction(null)
    setActionText(null)
  }

  function runWindowAction(action: () => Promise<void>) {
    setNotice('')
    void action().catch(error => setNotice(safeMessage(error)))
  }

  async function closeWindow() {
    if (!nativeWindow || isClosing.current) return
    isClosing.current = true
    try {
      if (!reduced) await shellMotion.start({ opacity: 0, scale: 0.98, transition: { duration: 0.12, ease: 'easeIn' } })
      await nativeWindow.close()
    } finally {
      shellMotion.set({ opacity: 1, scale: 1 })
      isClosing.current = false
    }
  }

  function navigate(next: Page) {
    setDrawer(false)
    setPage(next)
  }

  function scrollToLatest() {
    followBottom.current = true
    setAwayFromBottom(false)
    const scroller = list.current
    if (scroller) scroller.scrollTop = scroller.scrollHeight
  }

  const displaySelection = capture.entry && (captureDisplay ??
    String(Math.max(0, capture.entry.displays.findIndex(display => display.preferred))))
  const topic = chat.activeSession?.title === '新对话' || !chat.activeSession?.title
    ? '当前对话' : chat.activeSession.title
  const modeLabel = aiStatus?.mode === 'quiz' ? '搜题模式' : '助手模式'
  const window = nativeWindow
  const activeId = chat.activeSession?.id
  const navigation = <AppSidebar page={page} gallery={galleryEnabled} mode={modeLabel} query={chat.query} onQuery={chat.setQuery}
    activeId={activeId} userAvatar={userAvatar} sessions={chat.sessions} waiting={chat.loading || chat.mutating} onChat={() => navigate('chat')}
    onSelect={id => { void selectChat(id) }} onNewChat={() => { void newChat() }} onSettings={() => { setSettingsStart('appearance'); navigate('settings') }} onGallery={() => navigate('gallery')}
    onRename={item => { setActionText(null); setChatAction({ kind: 'rename', id: item.id, title: item.title }) }}
    onRemove={item => setChatAction({ kind: 'delete', id: item.id, title: item.title })}
    onClear={() => setChatAction({ kind: 'clear_history' })} />
  const actionTitle = chatAction && {
    rename: '重命名会话', delete: '删除会话', clear_history: '清空所有会话', clear_messages: '清空当前会话',
    remove: '删除此轮消息', edit: '编辑消息', regenerate: '重新生成回答',
  }[chatAction.kind]
  const attachmentDetail = attachments.detail

  return <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
    <motion.div initial={window && !reduced ? { opacity: 0, scale: 0.98 } : false} animate={shellMotion} className="shell" data-native={window ? 'yes' : undefined}>
      {window && resizeDirections.map(direction => <div aria-hidden="true" key={direction} className={`resize resize-${direction.toLowerCase()}`}
        onPointerDown={event => { if (event.button === 0) runWindowAction(() => window.startResizeDragging(direction)) }} />)}
      <WindowTitleBar title={personal?.style.title} sidebar={narrow ? drawer : sidebar} onSidebar={() => narrow ? setDrawer(value => !value) : setSidebar(value => !value)}
        toggleRef={sidebarToggle} actions={window ? {
          maximize: () => runWindowAction(() => window.toggleMaximize()), minimize: () => runWindowAction(() => window.minimize()),
          close: () => runWindowAction(closeWindow),
          compact: () => runWindowAction(async () => {
            const options = await getWindowOptions()
            await updateWindow('compact', !options.compact)
          }),
          maximized, compacted,
        } : undefined} />
      <div className="workspace">
        {!narrow && <div className="sidebar-slot" data-open={sidebar} inert={!sidebar}>{navigation}</div>}
        {narrow && <MobileSidebar open={drawer} onClose={() => {
          setDrawer(false)
          requestAnimationFrame(() => sidebarToggle.current?.focus())
        }}>{navigation}</MobileSidebar>}
        <main className="app-main" id="main">
          <AnimatePresence mode="wait" initial={false}>
            <motion.section key={page} className={page === 'chat' ? 'pane chat-pane' : 'pane page-pane'}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : 0.14 }}>
              {page === 'chat' && <>
                <header className="chat-header"><div className="chat-header-inner">
                  <h1>{topic}</h1>{messages.length > 0 && <Button variant="ghost" onClick={() => setChatAction({ kind: 'clear_messages' })}>清空当前会话</Button>}<ConnectionStatus state={busy ? 'busy' : 'idle'}>{native ? serviceLabel : '浏览器验证 · 合成答案'}</ConnectionStatus>
                </div></header>
                <div className="chat-body">
                  <Wallpaper saved={personal} />
                  <div className="conversation" ref={list} aria-label="对话内容" role="region" tabIndex={0}
                    onScroll={event => {
                      const node = event.currentTarget
                      const atEnd = node.scrollHeight - node.scrollTop - node.clientHeight < 56
                      followBottom.current = atEnd
                      setAwayFromBottom(!atEnd)
                    }}>
                    <div className="column message-list" data-empty={!messages.length}>
                      {messages.length > 0 ? messages.map(message => <ChatMessage assistantAvatar={assistantAvatar} key={message.id} message={message} streaming={message.id === chat.activeReply} userAvatar={userAvatar}
                          onEdit={busy ? undefined : editMessage} onRegenerate={busy ? undefined : regenerate} onRemove={busy ? undefined : removeMessage} />)
                        : native && aiStatus?.credential === 'missing'
                          ? <EmptyState title="欢迎使用 AskPane">
                            <div className="welcome-setup">
                              <p>配置 API Key 后即可在线提问。发送问题或测试连接可能产生费用。</p>
                              <Button variant="primary" onClick={() => { setSettingsStart('models'); navigate('settings') }}>
                                配置 AI 服务<Icon name="chevron" />
                              </Button>
                              <div className="welcome-prompts">
                                <Button disabled={capture.pending} onClick={() => { setCaptureDisplay(null); void capture.open('region') }}><Icon name="capture" />截图提取文字</Button>
                                <Button onClick={() => { setSettingsStart('voice'); navigate('settings') }}><Icon name="mic" />配置离线语音</Button>
                              </div>
                              <small>本机文字识别和离线转写无需 API Key。</small>
                            </div>
                          </EmptyState>
                          : <EmptyState title="今天想聊什么？"><div className="welcome-prompts">
                          {welcomePrompts.map(prompt => <Button key={prompt} onClick={() => { setDraft(prompt); editor.current?.focus() }}>{prompt}<Icon name="chevron" /></Button>)}
                        </div></EmptyState>}
                    </div>
                  </div>
                  {awayFromBottom && <ScrollToBottom onClick={scrollToLatest} />}
                </div>
                <div className="composer-region">
                  {(notice || chat.notice || invalid) && <div className="column"><ErrorState>{notice || chat.notice || '问题超过 2,000 字节，请缩短后发送。'}</ErrorState></div>}
                  <Composer draft={draft} busy={busy} stopping={chat.stopping} invalid={invalid || chat.loading || chat.mutating || attachments.parsing} onDraft={setDraft} onSend={send} onStop={chat.stop} editor={editor}
                    model={aiStatus ? `${modeLabel} · ${aiStatus.model}` : modeLabel}
                    onCapture={native ? () => { setCaptureDisplay(null); void capture.open('region') } : undefined}
                    onVoice={native ? () => setVoiceOpen(true) : undefined}
                    onAttachments={native ? () => { void attachments.choose() } : undefined}
                    hasAttachments={attachments.items.some(item => item.state === 'ok')}
                    onIntent={native ? () => { void updateWindow('activate', true).then(() => editor.current?.focus()).catch(() => undefined) } : undefined}>
                    {capture.picture && <div className="capture-preview" role="group"
                      aria-label={`截图预览 ${capture.picture.width} × ${capture.picture.height} 像素`}>
                      <ScreenshotPreview src={capture.picture.url} onRemove={() => void capture.remove()} />
                      <div><Button type="button" variant="ghost" onClick={() => setPictureOpen(true)}>查看与识别</Button>
                        <p className="muted">{capture.picture.width} × {capture.picture.height} 像素 · 仅在本机预览，文字问答不会上传截图</p>
                      </div>
                    </div>}
                    {attachments.items.map(item => <AttachmentChip key={item.id} name={item.name}
                      detail={describeAttachment(item)} error={!['ok', 'queued', 'parsing'].includes(item.state)}
                      onDetails={() => attachments.setDetailId(item.id)} onRemove={() => { void attachments.remove(item.id) }} />)}
                  </Composer>
                </div>
              </>}
              {page === 'settings' && <Settings personal={personal} onPersonal={setPersonal} key={settingsStart} startCategory={settingsStart} theme={theme} setTheme={choice => applyAppearance({ theme: choice })} reduced={lessMotion} setReduced={choice => applyAppearance({ reduced: choice })} dark={mode === 'dark'} aiStatus={aiStatus}
                emphasis={emphasis} setEmphasis={choice => applyAppearance({ emphasis: choice })} fontScale={fontScale} setFontScale={choice => applyAppearance({ font_scale: choice })}
                userAvatar={userAvatar} onAvatarChange={setUserAvatar} assistantAvatar={assistantAvatar} onAssistantChange={setAssistantAvatar} historyEnabled={chat.historyEnabled} restoreLast={chat.restoreLast}
                onHistory={async (enabled, restoreLast) => {
                  const changed = await chat.setPreferences(enabled, restoreLast)
                  if (changed && enabled !== chat.historyEnabled) discardDraft()
                  return changed
                }}
                onDeleteSavedHistory={async () => {
                  const cleared = await chat.clearSavedHistory()
                  if (cleared && chat.historyEnabled) discardDraft()
                  return cleared
                }}
                onKeySaved={credential => {
                  setAiStatus(previous => previous && { ...previous, credential })
                  setServiceLabel(credential === 'missing' ? 'AI 服务就绪 · 待配置 API Key' : '正在检查 AI 服务…')
                  refreshService()
                }} />}
              {page === 'gallery' && Gallery && <Suspense fallback={<p className="muted">正在打开基础组件…</p>}><div className="gallery"><Gallery /></div></Suspense>}
            </motion.section>
          </AnimatePresence>
        </main>
      </div>
      {quick !== null && <Dialog open title="桌宠快捷对话" description="使用当前会话上下文和模型。回答会出现在桌面气泡及主窗口，请注意周围环境。"
        onOpenChange={open => { if (!open) setQuick(null) }}
        actions={<><Button onClick={() => setQuick(null)}>取消</Button><Button variant="primary" disabled={busy || !quick.trim() || !inputFits(quick) || chat.loading || chat.mutating}
          onClick={() => { if (chat.send(quick.trim(), undefined, undefined, undefined, mode === 'dark')) setQuick(null) }}>发送并显示气泡</Button></>}>
        <Textarea autoFocus aria-label="快捷提问" value={quick} rows={3} onChange={event => setQuick(event.target.value)} />
      </Dialog>}
      {voiceOpen && <VoiceDialog close={() => setVoiceOpen(false)} insert={text => {
        setDraft(value => value + text)
        setVoiceOpen(false)
        requestAnimationFrame(() => editor.current?.focus())
      }} />}
      {capture.entry && displaySelection !== null && <Dialog open title="屏幕截图" onOpenChange={open => { if (!open) capture.close() }}
        description="截图只保存在内存中，用于本地预览。请在确认前检查所选屏幕。"
        actions={<><Button onClick={capture.close} disabled={capture.pending}>取消</Button>
          <Button variant="primary" disabled={capture.pending} onClick={() => {
            if (capture.entry) void capture.start(capture.entry.mode, capture.entry.displays[Number(displaySelection)])
          }}>继续截图</Button></>}>
        <div className="capture-options">
          <Button disabled={capture.pending} onClick={() => { capture.close(); void capture.pick() }}>从本地选择图片</Button>
          <SegmentedControl label="截图范围" value={capture.entry.mode} options={[{ value: 'region', label: '区域截图' }, { value: 'screen', label: '全屏截图' }]}
            onValueChange={value => { if (!capture.pending && (value === 'region' || value === 'screen')) void capture.open(value) }} />
          <Select label="显示器" value={displaySelection} onChange={setCaptureDisplay}
            options={capture.entry.displays.map(({ bounds, scale }, index) => ({
              value: String(index), label: `显示器 ${index + 1} · ${bounds.width} × ${bounds.height} · ${Math.round(scale * 100)}%`
            }))} />
          {notice && <p role="status" className="setting-notice">{notice}</p>}
        </div>
      </Dialog>}
      {capture.picture && pictureOpen && <Dialog open title="图片预览" description="提取文字在本机进行。只有单独确认图片提问才会发送整张图片，普通发送不含图片。"
        onOpenChange={open => { if (!open) closeReview() }}
        actions={<>
          {recognized === null && <Button disabled={capture.pending} onClick={() => {
            const session = ++reviewSession.current
            void capture.process('extract', text => {
              if (session !== reviewSession.current) return
              setOriginalText(text)
              setRecognized(text)
            })
          }}>{capture.pending ? '处理中…' : '本机提取文字'}</Button>}
          {recognized !== null && <Button disabled={!recognized.trim() || !inputFits(appendExtract(draft, recognized))} onClick={() => {
            setDraft(appendExtract(draft, recognized)); closeReview(); requestAnimationFrame(() => editor.current?.focus())
          }}>填入输入框</Button>}
          {aiStatus?.images && <Button variant="primary" disabled={busy || invalid || chat.mutating || chat.loading || capture.pending || attachments.items.length > 0}
            onClick={() => void capture.process('authorize', grant => {
              if (submit(undefined, grant)) {
                capture.forget(); closeReview()
              }
            })}>随问题发送图片</Button>}
        </>}>
        <img className="capture-expanded" src={capture.picture.url} alt="待处理图片" />
        {recognized !== null && <OcrReview original={originalText} value={recognized} change={setRecognized} />}
        {recognized !== null && !inputFits(appendExtract(draft, recognized)) && <p role="status">请精简文字后再填入。</p>}
        <p className="muted">{aiStatus?.images ? attachments.items.length ? '请先移除普通附件，再发送图片。' : '图片提问将使用当前输入框的问题，可能产生费用。' : '当前模型未确认支持图片输入，可提取文字后编辑发送。'}</p>
      </Dialog>}
      {attachmentDetail && <Dialog open title="附件详情" description={attachmentDetail.name}
        onOpenChange={open => { if (!open) attachments.setDetailId(null) }}
        actions={canRetryAttachment(attachmentDetail) ? <>
          <Button onClick={() => attachments.setDetailId(null)}>关闭</Button>
          <Button variant="primary" onClick={() => void attachments.retry(attachmentDetail.id)}>重试解析</Button>
        </> : undefined}>
        <p>{describeAttachment(attachmentDetail)} · {attachmentDetail.size_bytes?.toLocaleString() ?? '—'} 字节</p>
        {attachmentDetail.kind === 'image' && <p>普通附件只发送文件名、格式和大小。要提取文字或识别图片，请使用截图菜单中的「从本地选择图片」。</p>}
        {attachmentDetail.estimated_tokens !== null && <p>预计附件内容约 {attachmentDetail.estimated_tokens.toLocaleString()} tokens</p>}
        {attachmentDetail.preview && <pre className="attachment-excerpt">{attachmentDetail.preview}</pre>}
      </Dialog>}
      {attachments.confirmation && <Dialog open title="确认发送附件内容"
        description={`将提取内容发送至 ${aiStatus?.compatible_origin ?? "DeepSeek"}。普通附件中的图片仅发送元数据。如需识别，请改用截图菜单的本地图片入口。预览为开头片段，费用是估算。`}
        onOpenChange={open => attachments.setConfirmation(open)}
        actions={<><Button onClick={() => attachments.setConfirmation(false)}>取消</Button>
          <Button variant="primary" onClick={() => { void attachments.approve(ids => submit(ids)) }}>确认发送</Button></>}>
        <ul className="attachment-confirm-list">{attachments.items.map(item => <li key={item.id}>
          <strong>{item.name}</strong> {describeAttachment(item)}
          {item.estimated_tokens !== null && ` · 约 ${item.estimated_tokens.toLocaleString()} tokens`}
          {item.estimated_cny !== null && ` · 约 ¥${item.estimated_cny.toFixed(4)}`}
        </li>)}</ul>
        <p>每条消息总附件预算为 48,000 tokens。原文件保持只读，解析内容不写入历史。</p>
      </Dialog>}
      {chatAction && actionTitle && <Dialog open title={actionTitle}
        onOpenChange={visible => { if (!visible) { setChatAction(null); setActionText(null) } }}
        description={chatAction.kind === 'rename' ? '输入这个会话的新标题。' : chatAction.kind === 'delete' ? '此会话及其消息将被删除。'
          : chatAction.kind === 'clear_history' ? '所有会话与消息将从当前历史中删除。'
          : chatAction.kind === 'clear_messages' ? '会话会保留，该会话的所有消息将被删除。'
          : '此轮及其后的消息将被替换或删除，后续请求只使用此前的完整对话。'}
        actions={<><Button onClick={() => { setChatAction(null); setActionText(null) }}>取消</Button>
          <Button variant="primary" onClick={() => { void confirmChatAction() }}
            disabled={chat.mutating || ((chatAction.kind === 'edit' || chatAction.kind === 'rename') && (!actionValue.trim() || !inputFits(actionValue)))}>
            {chatAction.kind === 'edit' ? '发送修改' : chatAction.kind === 'rename' ? '保存标题' : '确认'}
          </Button></>}>
        {chatAction.kind === 'rename' && <Input aria-label="会话标题" maxLength={64} value={actionValue} onChange={event => setActionText(event.target.value)} />}
        {chatAction.kind === 'edit' && <Textarea aria-label="修改问题" maxLength={2000} value={actionValue} onChange={event => setActionText(event.target.value)} />}
      </Dialog>}
    </motion.div>
  </MotionConfig>
}

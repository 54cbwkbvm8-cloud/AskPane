import { Wallpaper, readStyle, type Personal } from '../components/personal'
import { OcrReview, appendExtract } from '../components/ocr-review'
import { VoiceDialog } from '../components/voice'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { listen } from '@tauri-apps/api/event'
import { AnimatePresence, motion, MotionConfig, useAnimationControls, useReducedMotion } from 'motion/react'
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { AttachmentChip, ChatMessage, Composer, ScreenshotPreview, ScrollToBottom, type ComposerMode } from '../components/chat'
import { Icon } from '../components/icons'
import { Button, Input, Textarea } from '../components/ui/controls'
import { Dialog, Select, SegmentedControl } from '../components/ui/surfaces'
import { AppSidebar, MobileSidebar, WindowTitleBar } from '../components/layout'
import { EmptyState, ErrorState } from '../components/ui/status'
import { syntheticConversation } from './sample'
import {
  performPet, appearancePreferences, configureAi, getAiStatus, getWindowOptions, inputFits, native, safeMessage,
  setWindowThemeIcon, updateWindow, type AiProvider, type AiStatus, type ShortcutAction, type ThinkingEffort,
} from '../desktop/api'
import { providerLabel, providerSupportsThinking } from '../design/providers'
import { restorePet } from '../desktop/edition'
import { I18nProvider, useI18n } from '../design/i18n'
import { initialAppearance, parseLanguage, resolveTheme, saveAppearance, setDesignTokens, type Appearance, type LanguagePreference } from '../design/theme'
import { useChat } from '../state/use-chat'
import { useCapture } from '../state/use-capture'
import { useAttachments, describeAttachment, canRetryAttachment } from '../state/use-attachments'
import {
  detectExplicitMemory, isSensitiveMemory, manageMemory, MAX_MEMORY_CHARS, normalizeMemoryText,
  type MemoryAction, type MemoryCategory, type MemorySnapshot,
} from '../state/memory'
import { loadProfileAvatar } from '../components/profile-avatar'
import { Settings } from './settings'
import { PluginToolDialog, WorkspaceModule, type ActivePluginContext, type WorkspaceModulePage } from './workspace-modules'
import { CloudAgentPanel, LocalAgentPanel } from '../components/agent-cards'
import {
  cancelCloudWorkspace,
  cancelLocalComputer,
  decideLocalApproval,
  emptyCloudSnapshot,
  manageCloudWorkspace,
  readSavedAgentPermissions,
  runCloudWorkspace,
  runLocalComputer,
  saveAgentPermissions,
  type AgentPermission,
  type AgentStepItem,
  type CloudArtifactInfo,
  type CloudSnapshot,
  type PendingApproval,
} from '../state/agent'
import { defaultExtensionsSnapshot, manageExtensions, type ExtensionsSnapshot } from '../state/extensions'
import { contextFor } from '../state/conversation'
import {
  defaultPluginSnapshot,
  emptyProjectSnapshot,
  emptyScheduleSnapshot,
  managePlugins,
  manageProjects,
  manageSchedules,
  MAX_PROJECT_INSTRUCTION_BYTES,
  type CustomPlugin,
  type PluginSnapshot,
  type Project,
  type ProjectFileEntry,
  type ProjectSnapshot,
  type RunRecord,
  type ScheduleSnapshot,
} from '../state/workspace'
import { buildWelcomeGreeting, pickWelcomePrompts, rememberPromptIds } from '../state/welcome'
import {
  buildMentionCandidates,
  composeMentionContext,
  emptySkillsSnapshot,
  manageSkills,
  type AttachedMention,
  type MentionCandidate,
  type SkillsFullSnapshot,
} from '../state/skills'
import { emptyAuthSnapshot, manageAuth, type AuthSnapshot } from '../state/auth'
import { SplashScreen } from '../components/splash'
import { LoginScreen, OnboardingScreen } from '../components/auth-onboarding'

const nativeWindow = native ? getCurrentWindow() : null
const galleryEnabled = import.meta.env.DEV || import.meta.env.VITE_M3_PREVIEW === '1'
const Gallery = galleryEnabled ? lazy(() => import('./gallery')) : null
const compactQuery = '(max-width: 660px)'

function demoConversation() {
  if (!galleryEnabled) return []
  const count = Number(new URLSearchParams(location.search).get('messages') ?? (!native ? 2 : 0))
  return syntheticConversation(Number.isInteger(count) && count >= 0 ? Math.min(count, 300) : 0)
}

type ResizeDirection = Parameters<ReturnType<typeof getCurrentWindow>['startResizeDragging']>[0]
const resizeDirections: ResizeDirection[] = ['North', 'East', 'South', 'West', 'NorthEast', 'NorthWest', 'SouthEast', 'SouthWest']
type Page = 'chat' | 'settings' | 'gallery' | WorkspaceModulePage
type ChatAction = { kind: 'rename' | 'delete'; id: number; title: string }
  | { kind: 'edit' | 'regenerate' | 'remove'; id: number }
  | { kind: 'clear_history' | 'clear_messages' }

export function App() {
  const [appearance, setAppearance] = useState<Appearance>(() => ({
    schema_version: 1,
    ...initialAppearance(),
    font_scale: 100,
  }))
  const appearanceRevision = useRef(0)
  const appearancePending = useRef(false)
  const [appearanceNotice, setAppearanceNotice] = useState('')

  useEffect(() => {
    if (!native) return
    let present = true
    const revision = appearanceRevision.current
    const cached: Appearance = { schema_version: 1, ...initialAppearance(), font_scale: 100 }
    void appearancePreferences().then(async value => {
      if (!present || revision !== appearanceRevision.current) return
      const saved = value ?? await appearancePreferences(cached)
      if (saved && present && revision === appearanceRevision.current) {
        setAppearance({ schema_version: 1, theme: saved.theme, reduced: saved.reduced, font_scale: saved.font_scale, language: parseLanguage(saved.language) })
      }
    }).catch(error => { if (present) setAppearanceNotice(safeMessage(error)) })
    return () => { present = false }
  }, [])

  const applyAppearance = useCallback((patch: Partial<Appearance>) => {
    if (appearancePending.current) return
    appearanceRevision.current++
    const value: Appearance = { schema_version: 1, theme: appearance.theme, reduced: appearance.reduced, font_scale: appearance.font_scale, language: appearance.language, ...patch }
    if (!native) { setAppearance(value); return }
    appearancePending.current = true
    void appearancePreferences(value).then(saved => {
      if (saved) setAppearance({ schema_version: 1, theme: saved.theme, reduced: saved.reduced, font_scale: saved.font_scale, language: parseLanguage(saved.language) })
    }).catch(error => setAppearanceNotice(safeMessage(error))).finally(() => { appearancePending.current = false })
  }, [appearance])

  return <I18nProvider language={appearance.language ?? 'system'}>
    <AppShell appearance={appearance} applyAppearance={applyAppearance} initialNotice={appearanceNotice} />
  </I18nProvider>
}

function AppShell({ appearance, applyAppearance, initialNotice }: {
  appearance: Appearance
  applyAppearance: (patch: Partial<Appearance>) => void
  initialNotice: string
}) {
  const { t, locale, isEn } = useI18n()
  const { theme, reduced: lessMotion, font_scale: fontScale, language = 'system' } = appearance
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
  const [settingsAiProvider, setSettingsAiProvider] = useState<AiProvider | undefined>(undefined)
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [notice, setNotice] = useState('')
  const [providerPrompt, setProviderPrompt] = useState<{ provider: AiProvider; model: string } | null>(null)
  const [memoryToast, setMemoryToast] = useState<{ text: string; action?: boolean } | null>(null)
  const [scheduleToast, setScheduleToast] = useState<RunRecord | null>(null)
  const [projectSnapshot, setProjectSnapshot] = useState<ProjectSnapshot>(emptyProjectSnapshot)
  const [pluginSnapshot, setPluginSnapshot] = useState<PluginSnapshot>(defaultPluginSnapshot)
  const [skillsSnapshot, setSkillsSnapshot] = useState<SkillsFullSnapshot>(emptySkillsSnapshot)
  const [attachedMentions, setAttachedMentions] = useState<AttachedMention[]>([])
  const [scheduleSnapshot, setScheduleSnapshot] = useState<ScheduleSnapshot>(emptyScheduleSnapshot)
  const [pendingProjectId, setPendingProjectId] = useState<string | null>(null)
  const [sidebarEditProject, setSidebarEditProject] = useState<{ id: string; name: string; summary: string; directory: string | null; instruction: string } | null>(null)
  const [welcomeNonce, setWelcomeNonce] = useState(0)
  const [splashActive, setSplashActive] = useState(() => native)
  const [authReady, setAuthReady] = useState(() => !native)
  const [authSnapshot, setAuthSnapshot] = useState<AuthSnapshot>(() => emptyAuthSnapshot(!native))
  const [replayingOnboarding, setReplayingOnboarding] = useState(false)
  const [projectFilePicker, setProjectFilePicker] = useState<ProjectFileEntry[] | null>(null)
  const [activePluginContext, setActivePluginContext] = useState<ActivePluginContext | null>(null)
  const [chatPluginTool, setChatPluginTool] = useState<{ id: string; custom?: CustomPlugin } | null>(null)
  const [extSnapshot, setExtSnapshot] = useState<ExtensionsSnapshot>(defaultExtensionsSnapshot)
  const [cloudSnapshot, setCloudSnapshot] = useState<CloudSnapshot>(emptyCloudSnapshot)
  const [localRunning, setLocalRunning] = useState(false)
  const [localSteps, setLocalSteps] = useState<AgentStepItem[]>([])
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | null>(null)
  const [cloudRunning, setCloudRunning] = useState(false)
  const [cloudLogs, setCloudLogs] = useState<string[]>([])
  const [cloudSessionId, setCloudSessionId] = useState<string | null>(null)
  const [cloudArtifacts, setCloudArtifacts] = useState<CloudArtifactInfo[]>([])
  const [memorySnapshot, setMemorySnapshot] = useState<MemorySnapshot>({ schema_version: 1, enabled: true, items: [] })
  const [memoryDraft, setMemoryDraft] = useState<{ content: string; category: MemoryCategory } | null>(null)
  const [memorySaving, setMemorySaving] = useState(false)
  const statusRevision = useRef<symbol | null>(null)
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null)
  const [composerMode, setComposerMode] = useState<ComposerMode>('chat')
  const [agentPerms, setAgentPerms] = useState(readSavedAgentPermissions)
  const [pendingFullAllow, setPendingFullAllow] = useState<'local_computer' | 'cloud_computer' | null>(null)
  const [localProvider, setLocalProvider] = useState<AiProvider>('deepseek')
  const [localModel, setLocalModel] = useState('deepseek-flash')
  const [modelPending, setModelPending] = useState(false)
  const [localThinking, setLocalThinking] = useState<ThinkingEffort>('off')
  const [thinkingPending, setThinkingPending] = useState(false)
  const chat = useChat(demoConversation, aiStatus)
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
  const openSaveMemory = useCallback((body: string) => {
    setMemoryDraft({ content: normalizeMemoryText(body).slice(0, MAX_MEMORY_CHARS), category: 'other' })
  }, [])
  const list = useRef<HTMLDivElement>(null)
  const followBottom = useRef(true)
  const sidebarToggle = useRef<HTMLButtonElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const reduced = lessMotion || Boolean(systemReduce)
  const mode = resolveTheme(theme, systemDark)
  const invalid = !inputFits(draft)

  const effectiveNotice = notice || initialNotice

  useEffect(() => {
    let active = true
    void manageMemory({ kind: 'read' }).then(snap => {
      if (active) setMemorySnapshot(snap)
    }).catch(() => undefined)
    void manageProjects({ kind: 'read' }).then(reply => {
      if (active && reply.kind === 'snapshot') setProjectSnapshot(reply.snapshot)
    }).catch(() => undefined)
    void managePlugins({ kind: 'read' }).then(reply => {
      if (active && reply.kind === 'snapshot') setPluginSnapshot(reply.snapshot)
    }).catch(() => undefined)
    void manageSkills({ kind: 'read' }).then(reply => {
      if (active && reply.kind === 'snapshot') setSkillsSnapshot(reply.snapshot)
    }).catch(() => undefined)
    void manageSchedules({ kind: 'read' }).then(reply => {
      if (active && reply.kind === 'snapshot') setScheduleSnapshot(reply.snapshot)
    }).catch(() => undefined)
    void manageExtensions({ kind: 'read' }).then(reply => {
      if (active && reply.kind === 'snapshot') setExtSnapshot(reply.snapshot)
    }).catch(() => undefined)
    void manageCloudWorkspace({ kind: 'read' }).then(reply => {
      if (active && reply.kind === 'snapshot') setCloudSnapshot(reply.snapshot)
    }).catch(() => undefined)
    void manageAuth({ kind: 'read' }).then(reply => {
      if (active && reply.kind === 'snapshot') setAuthSnapshot(reply.snapshot)
    }).catch(() => undefined).finally(() => {
      if (active) setAuthReady(true)
    })
    return () => { active = false }
  }, [])

  const handleMemoryAction = useCallback(async (action: MemoryAction) => {
    const next = await manageMemory(action)
    setMemorySnapshot(next)
    return next
  }, [])

  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    function sync() { setSystemDark(media.matches) }
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  useLayoutEffect(() => {
    setDesignTokens(mode, reduced)
    delete document.documentElement.dataset.emphasis
    document.documentElement.style.setProperty('--ui-scale', String(fontScale / 100))
  }, [mode, reduced, fontScale])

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
  useEffect(() => { saveAppearance(globalThis.localStorage, theme, lessMotion, language) }, [theme, lessMotion, language])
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
    const opacityListener = listen<number>('naiwa-window-opacity', event => {
      if (alive && typeof event.payload === 'number' && event.payload >= 20 && event.payload <= 100) {
        document.body.style.setProperty('--window-opacity', String(event.payload / 100))
      }
    })
    return () => {
      alive = false
      globalThis.removeEventListener('resize', sync)
      void opacityListener.then(unlisten => unlisten(), () => undefined)
    }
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
      setLocalModel(status.model)
      setLocalProvider(status.compatible_origin ? 'compatible' : (status.provider ?? 'deepseek'))
      if (status.thinking_effort) setLocalThinking(status.thinking_effort)
    }).catch(() => {
      if (revision !== statusRevision.current) return
      setAiStatus(null)
    })
  }, [])
  useEffect(() => {
    if (!native) return
    refreshService()
    return () => { statusRevision.current = null }
  }, [refreshService])

  const restoreCompanion = useEffectEvent(() => {
    if (native && restorePet()) {
      void performPet('start', mode === 'dark').catch(() => setNotice('桌宠启动失败，可在设置中重试。'))
    }
  })
  useEffect(() => { restoreCompanion() }, [])

  const petEvent = useEffectEvent((action: string) => {
    if (action === 'stop') { chat.stop(); return }
    if (action === 'close') return
    if (action === 'settings' || action === 'about') {
      setSettingsAiProvider(undefined)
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
    if (!native) return
    void performPet('theme', mode === 'dark').catch(() => undefined)
    void setWindowThemeIcon(mode === 'dark').catch(() => undefined)
  }, [mode])

  const selectComposerModel = useCallback((nextModel: string, nextProvider: AiProvider) => {
    if (busy || modelPending) return
    setNotice('')
    if (!native) {
      setProviderPrompt(null)
      setLocalProvider(nextProvider)
      setLocalModel(nextModel)
      return
    }
    const currentProvider: AiProvider = aiStatus?.compatible_origin ? 'compatible' : (aiStatus?.provider ?? localProvider)
    const creds = aiStatus?.credentials
    const configured = creds ? creds[nextProvider] === 'configured' : (nextProvider === currentProvider && aiStatus?.credential === 'configured')
    if (!configured) {
      setProviderPrompt({ provider: nextProvider, model: nextModel })
      return
    }
    setProviderPrompt(null)
    if (nextProvider === currentProvider && nextModel === aiStatus?.model) return
    const previousModel = aiStatus?.model ?? localModel
    const previousProvider = currentProvider
    setLocalProvider(nextProvider)
    setLocalModel(nextModel)
    setModelPending(true)
    void (async () => {
      try {
        const current = await configureAi({ kind: 'get' })
        if (!current || current.source === 'legacy_invalid') return
        const { schema_version, timeout_seconds, system_prompt, persona, thinking, thinking_effort, compatible_origin } = current
        const effort: ThinkingEffort = thinking_effort ?? (thinking ? 'medium' : 'off')
        const keepThinking = effort !== 'off' && nextProvider !== 'compatible' && providerSupportsThinking(nextProvider, nextModel)
        await configureAi({
          kind: 'update',
          settings: {
            schema_version,
            ...(nextProvider === 'compatible' && compatible_origin ? { compatible_origin } : nextProvider !== 'deepseek' && nextProvider !== 'compatible' ? { provider: nextProvider } : {}),
            model: nextModel,
            mode: 'global_assistant',
            timeout_seconds,
            system_prompt,
            ...(persona ? { persona } : {}),
            ...(keepThinking ? { thinking: true, thinking_effort: effort } : {}),
          },
        })
        setAiStatus(previous => previous && {
          ...previous,
          provider: nextProvider,
          model: nextModel,
          compatible_origin: nextProvider === 'compatible' ? compatible_origin : undefined,
        })
        refreshService()
      } catch (error) {
        setLocalModel(previousModel)
        setLocalProvider(previousProvider)
        setNotice(safeMessage(error))
      } finally {
        setModelPending(false)
      }
    })()
  }, [busy, modelPending, aiStatus, localModel, localProvider, refreshService])

  const changeThinkingEffort = useCallback((nextEffort: ThinkingEffort) => {
    if (busy || thinkingPending) return
    const previousEffort = aiStatus?.thinking_effort ?? localThinking
    const currentProvider: AiProvider = aiStatus?.compatible_origin ? 'compatible' : (aiStatus?.provider ?? localProvider)
    const currentModel = aiStatus?.model ?? localModel
    setLocalThinking(nextEffort)
    setNotice('')
    if (!native) return
    if (currentProvider === 'compatible' || !providerSupportsThinking(currentProvider, currentModel)) {
      setLocalThinking('off')
      return
    }
    setThinkingPending(true)
    void (async () => {
      try {
        const current = await configureAi({ kind: 'get' })
        if (!current || current.compatible_origin || current.source === 'legacy_invalid') {
          setLocalThinking('off')
          return
        }
        const savedProvider: AiProvider = current.provider ?? 'deepseek'
        if (!providerSupportsThinking(savedProvider, current.model)) {
          setLocalThinking('off')
          return
        }
        const { schema_version, model, timeout_seconds, system_prompt, persona } = current
        await configureAi({
          kind: 'update',
          settings: {
            schema_version,
            ...(savedProvider !== 'deepseek' ? { provider: savedProvider } : {}),
            model,
            mode: 'global_assistant',
            timeout_seconds,
            system_prompt,
            ...(persona ? { persona } : {}),
            ...(nextEffort !== 'off' ? { thinking: true, thinking_effort: nextEffort } : {}),
          },
        })
        setAiStatus(previous => previous && { ...previous, thinking_effort: nextEffort })
        refreshService()
      } catch (error) {
        setLocalThinking(previousEffort)
        setNotice(safeMessage(error))
      } finally {
        setThinkingPending(false)
      }
    })()
  }, [busy, thinkingPending, aiStatus, localModel, localProvider, localThinking, refreshService])

  const selectMode = useEffectEvent(async (action: ShortcutAction | 'settings') => {
    if (action === 'settings') { setSettingsStart('appearance'); navigate('settings'); return }
    if (action === 'region' || action === 'screen') {
      navigate('chat')
      setCaptureDisplay(null)
      void capture.open(action)
      return
    }
    if (action === 'quiz' || action === 'assistant') {
      navigate('chat')
      setComposerMode('chat')
      requestAnimationFrame(() => editor.current?.focus())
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
    const schedEvents = listen<RunRecord>('naiwa-schedule-event', event => {
      if (!live) return
      setScheduleToast(event.payload)
      void manageSchedules({ kind: 'read' }).then(reply => {
        if (live && reply.kind === 'snapshot') setScheduleSnapshot(reply.snapshot)
      }).catch(() => undefined)
    })
    void schedEvents.catch(() => undefined)
    return () => {
      live = false
      for (const subscription of [subscribed, opacity, alerts, petEvents, schedEvents]) void subscription.then(stop => stop(), () => undefined)
    }
  }, [])

  function discardDraft() {
    setDraft('')
    setAttachedMentions([])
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

  async function processExplicitMemory(rawDraft: string) {
    const command = detectExplicitMemory(rawDraft)
    if (!command) return
    if (command.kind === 'remember') {
      if (isSensitiveMemory(command.content)) {
        setMemoryToast({ text: t('chat.memorySensitiveBlocked') })
        return
      }
      try {
        await handleMemoryAction({ kind: 'add', content: command.content, category: 'preference' })
        setMemoryToast({ text: t('chat.memoryUpdated'), action: true })
      } catch (error) {
        if (error === 'memory_sensitive') setMemoryToast({ text: t('chat.memorySensitiveBlocked') })
        else if (error === 'memory_full') setMemoryToast({ text: t('chat.memoryFullNotice'), action: true })
      }
    } else {
      try {
        await handleMemoryAction({ kind: 'forget_query', query: command.query })
        setMemoryToast({ text: t('chat.memoryForgotten'), action: true })
      } catch { /* ignore empty forget */ }
    }
  }

  const activeId = chat.activeSession?.id
  const activeProjectId = (activeId !== undefined ? projectSnapshot.session_projects[String(activeId)] : undefined) ?? pendingProjectId
  const activeProject = activeProjectId ? projectSnapshot.projects.find(item => item.id === activeProjectId) ?? null : null

  useEffect(() => {
    if (activeId !== undefined && pendingProjectId && !projectSnapshot.session_projects[String(activeId)]) {
      const bindTarget = pendingProjectId
      void manageProjects({ kind: 'bind_session', session_id: activeId, project_id: bindTarget }).then(reply => {
        if (reply.kind === 'snapshot') setProjectSnapshot(reply.snapshot)
        setPendingProjectId(current => current === bindTarget ? null : current)
      }).catch(() => undefined)
    }
  }, [activeId, pendingProjectId, projectSnapshot.session_projects])

  async function enterProjectChat(project: Project, startNew: boolean) {
    if (startNew) {
      if (await chat.newChat()) {
        chat.setQuery('')
        setPendingProjectId(project.id)
        prepareChatView()
      }
      return
    }
    if (activeId !== undefined) {
      const reply = await manageProjects({ kind: 'bind_session', session_id: activeId, project_id: project.id })
      if (reply.kind === 'snapshot') setProjectSnapshot(reply.snapshot)
    } else {
      setPendingProjectId(project.id)
    }
    setPage('chat')
  }

  async function leaveProjectContext() {
    setPendingProjectId(null)
    if (activeId !== undefined && projectSnapshot.session_projects[String(activeId)]) {
      const reply = await manageProjects({ kind: 'bind_session', session_id: activeId, project_id: null })
      if (reply.kind === 'snapshot') setProjectSnapshot(reply.snapshot)
    }
  }

  async function openProjectFilePicker() {
    if (!activeProject?.directory) return
    try {
      const reply = await manageProjects({ kind: 'list_files', id: activeProject.id })
      if (reply.kind === 'files') setProjectFilePicker(reply.files)
    } catch (error) {
      setNotice(safeMessage(error))
    }
  }

  function activatePluginContext(ctx: ActivePluginContext) {
    setActivePluginContext(ctx)
    if (ctx.draftPrefix && !draft.trim()) setDraft(ctx.draftPrefix)
    setPage('chat')
    requestAnimationFrame(() => editor.current?.focus())
  }

  const mentionCandidates = useMemo(
    () => buildMentionCandidates(pluginSnapshot, skillsSnapshot.skills, isEn),
    [pluginSnapshot, skillsSnapshot.skills, isEn],
  )

  function handleSelectMention(candidate: MentionCandidate) {
    if (candidate.interactive) {
      setChatPluginTool({ id: candidate.id, custom: candidate.customPlugin })
      return
    }
    setAttachedMentions(prev => {
      const nextItem: AttachedMention = {
        id: candidate.id,
        kind: candidate.kind === 'skill' ? 'skill' : 'plugin',
        name: candidate.name,
        instruction: candidate.instruction,
      }
      return [...prev.filter(x => x.id !== candidate.id), nextItem].slice(-3)
    })
    requestAnimationFrame(() => editor.current?.focus())
  }

  const selectAgentPermission = useCallback((targetMode: 'local_computer' | 'cloud_computer', nextPerm: AgentPermission) => {
    const current = targetMode === 'local_computer' ? agentPerms.local : agentPerms.cloud
    if (nextPerm === 'full_allow' && current !== 'full_allow') {
      setPendingFullAllow(targetMode)
      return
    }
    const nextLocal = targetMode === 'local_computer' ? nextPerm : agentPerms.local
    const nextCloud = targetMode === 'cloud_computer' ? nextPerm : agentPerms.cloud
    setAgentPerms({ local: nextLocal, cloud: nextCloud })
    saveAgentPermissions(nextLocal, nextCloud)
    setComposerMode(targetMode)
  }, [agentPerms])

  function submitLocalAgent(prompt: string) {
    setLocalRunning(true)
    setLocalSteps([])
    setPendingApproval(null)
    setNotice('')
    setDraft('')
    let streamed = ''
    void runLocalComputer(
      {
        prompt,
        history: contextFor(messages),
        project_id: activeProject?.id ?? null,
        root_dir: activeProject?.directory ?? extSnapshot.config.allowed_roots[0] ?? null,
        permission: agentPerms.local,
      },
      ev => {
        switch (ev.kind) {
          case 'step_started':
            setLocalSteps(prev => [...prev, {
              key: `${ev.step}-${ev.tool}-${prev.length}`,
              step: ev.step,
              tool: ev.tool,
              read_only: ev.read_only,
              target: ev.target,
              summary: ev.summary,
              status: 'running',
            }])
            break
          case 'approval_required':
            setPendingApproval({
              approval_id: ev.approval_id,
              step: ev.step,
              action_kind: ev.action_kind,
              tool: ev.tool,
              target: ev.target,
              detail: ev.detail,
            })
            setLocalSteps(prev => prev.map((item, idx) => idx === prev.length - 1 ? { ...item, status: 'waiting_approval' } : item))
            break
          case 'step_finished':
            setPendingApproval(null)
            setLocalSteps(prev => prev.map((item, idx) => idx === prev.length - 1 ? {
              ...item,
              status: ev.status === 'ok' ? 'ok' : ev.status === 'rejected' ? 'rejected' : 'error',
              duration_ms: ev.duration_ms,
              output_preview: ev.output_preview,
            } : item))
            break
          case 'text_delta':
            streamed += ev.text
            break
          case 'completed':
            setPendingApproval(null)
            void chat.recordExternalTurn(prompt, ev.final_text || streamed || '已完成本地电脑任务。')
            break
          case 'failed':
            setPendingApproval(null)
            setNotice(ev.message || safeMessage(ev.code))
            break
          case 'cancelled':
            setPendingApproval(null)
            setNotice(t('chat.stopped'))
            break
        }
      },
    ).catch(error => setNotice(safeMessage(error))).finally(() => {
      setLocalRunning(false)
      setPendingApproval(null)
    })
  }

  function submitCloudCommand(command: string, args: string[]) {
    setCloudRunning(true)
    setCloudLogs([])
    setNotice('')
    void runCloudWorkspace(
      { kind: 'command', session_id: cloudSessionId, command, args },
      ev => {
        if (ev.kind === 'log') setCloudLogs(prev => [...prev, ev.text])
        else if (ev.kind === 'task_finished') {
          setCloudSessionId(ev.result.session_id)
          setCloudArtifacts(ev.result.artifacts)
        } else if (ev.kind === 'completed') {
          if (ev.session_id) setCloudSessionId(ev.session_id)
          if (ev.artifacts.length) setCloudArtifacts(ev.artifacts)
          void chat.recordExternalTurn(`$ ${command} ${args.join(' ')}`.trim(), ev.final_text)
        } else if (ev.kind === 'failed') {
          setNotice(ev.message || safeMessage(ev.code))
        } else if (ev.kind === 'cancelled') {
          setNotice(t('chat.stopped'))
        }
      },
    ).catch(error => setNotice(safeMessage(error))).finally(() => setCloudRunning(false))
  }

  function submitCloudAgent(prompt: string) {
    setCloudRunning(true)
    setCloudLogs([])
    setNotice('')
    setDraft('')
    let streamed = ''
    void runCloudWorkspace(
      { kind: 'agent', prompt, session_id: cloudSessionId, history: contextFor(messages), project_id: activeProject?.id ?? null, permission: agentPerms.cloud },
      ev => {
        if (ev.kind === 'log') setCloudLogs(prev => [...prev, ev.text])
        else if (ev.kind === 'task_finished') {
          setCloudSessionId(ev.result.session_id)
          setCloudArtifacts(ev.result.artifacts)
        } else if (ev.kind === 'text_delta') streamed += ev.text
        else if (ev.kind === 'completed') {
          if (ev.session_id) setCloudSessionId(ev.session_id)
          if (ev.artifacts.length) setCloudArtifacts(ev.artifacts)
          void chat.recordExternalTurn(prompt, ev.final_text || streamed || '已完成云端沙箱任务。')
        } else if (ev.kind === 'failed') {
          setNotice(ev.message || safeMessage(ev.code))
        } else if (ev.kind === 'cancelled') {
          setNotice(t('chat.stopped'))
        }
      },
    ).catch(error => setNotice(safeMessage(error))).finally(() => setCloudRunning(false))
  }

  function submit(ids?: number[], imageGrant?: string) {
    const cleanDraft = draft.trim()
    const payloadText = cleanDraft || (imageGrant ? '请分析这张图片。' : ids?.length ? '请分析这些附件。' : '')
    if (!payloadText) return false
    if (composerMode === 'local_computer' && !ids?.length && !imageGrant) {
      submitLocalAgent(payloadText)
      return true
    }
    if (composerMode === 'cloud_computer' && !ids?.length && !imageGrant) {
      submitCloudAgent(payloadText)
      return true
    }
    const composedPluginContext = composeMentionContext(attachedMentions, activePluginContext?.context)
    const extra = (activeProject || composedPluginContext)
      ? { projectId: activeProject?.id, pluginContext: composedPluginContext }
      : undefined
    const hasExplicitMemory = !ids?.length && !imageGrant && Boolean(detectExplicitMemory(cleanDraft))
    if (hasExplicitMemory) {
      setDraft('')
      setNotice('')
      setActivePluginContext(null)
      setAttachedMentions([])
      followBottom.current = true
      setAwayFromBottom(false)
      void processExplicitMemory(cleanDraft).finally(() => {
        chat.send(payloadText, undefined, ids, imageGrant, undefined, extra)
      })
      return true
    }
    if (!chat.send(payloadText, undefined, ids, imageGrant, undefined, extra)) return false
    setDraft('')
    setNotice('')
    setActivePluginContext(null)
    setAttachedMentions([])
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
    setPendingProjectId(null)
    setActivePluginContext(null)
    if (await chat.newChat()) {
      chat.setQuery('')
      setWelcomeNonce(n => n + 1)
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

  async function saveDraftMemory() {
    if (!memoryDraft || memorySaving) return
    const clean = normalizeMemoryText(memoryDraft.content)
    if (!clean || Array.from(clean).length > MAX_MEMORY_CHARS) return
    if (isSensitiveMemory(clean)) {
      setNotice(safeMessage('memory_sensitive'))
      return
    }
    setMemorySaving(true)
    try {
      await handleMemoryAction({ kind: 'add', content: clean, category: memoryDraft.category })
      setMemoryDraft(null)
      setMemoryToast({ text: t('chat.memoryUpdated'), action: true })
    } catch (error) {
      setNotice(safeMessage(error))
    } finally {
      setMemorySaving(false)
    }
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
    ? t('title.currentChat') : chat.activeSession.title
  const activeModeLabel = composerMode === 'local_computer'
    ? `${t('mode.localComputer')} · ${t(`perm.${agentPerms.local}.short` as const)}`
    : composerMode === 'cloud_computer'
      ? `${t('mode.cloudComputer')} · ${t(`perm.${agentPerms.cloud}.short` as const)}`
      : t('mode.chat')
  const anyBusy = busy || localRunning || cloudRunning
  const authorizedRoot = activeProject?.directory ?? extSnapshot.config.allowed_roots[0] ?? null
  const activeProvider: AiProvider = native
    ? (aiStatus?.compatible_origin ? 'compatible' : (aiStatus?.provider ?? localProvider))
    : localProvider
  const activeModel = aiStatus?.model ?? localModel
  const displayedModel = native ? (aiStatus?.model ?? t('model.selectFallback')) : localModel
  const thinkingSupported = !native || (activeProvider !== 'compatible' && providerSupportsThinking(activeProvider, activeModel))
  const effectiveThinking: ThinkingEffort = thinkingSupported ? (aiStatus?.thinking_effort ?? localThinking) : 'off'
  const dark = mode === 'dark'
  const window = nativeWindow
  const userName = authSnapshot.profile.nickname.trim() || null
  const welcomeGreeting = buildWelcomeGreeting(locale, userName)
  const welcomePrompts = useMemo(() => pickWelcomePrompts({
    locale,
    role: authSnapshot.profile.role || null,
    memoryItems: memorySnapshot.items,
    projects: projectSnapshot.projects,
    sessions: chat.sessions,
    count: 4,
    nonce: welcomeNonce,
    remember: false,
  }), [locale, authSnapshot.profile.role, memorySnapshot.items, projectSnapshot.projects, chat.sessions, welcomeNonce])
  useEffect(() => {
    if (page === 'chat' && messages.length === 0 && welcomePrompts.length > 0) {
      rememberPromptIds(welcomePrompts.map(item => item.id))
    }
  }, [page, messages.length, welcomePrompts])
  const isModulePage = page === 'projects' || page === 'plugins' || page === 'schedules' || page === 'extensions'

  const navigation = <AppSidebar page={page} gallery={galleryEnabled} mode={activeModeLabel} userName={userName} query={chat.query} onQuery={chat.setQuery}
    activeId={activeId} userAvatar={userAvatar} sessions={chat.sessions} waiting={chat.loading || chat.mutating}
    projects={projectSnapshot.projects} sessionProjects={projectSnapshot.session_projects}
    onChat={() => navigate('chat')}
    onModule={module => navigate(module)}
    onSelect={id => { void selectChat(id) }}
    onNewChat={() => { void newChat() }}
    onNewProjectChat={project => { void enterProjectChat(project, true) }}
    onEditProject={project => setSidebarEditProject({
      id: project.id, name: project.name, summary: project.summary,
      directory: project.directory, instruction: project.instruction,
    })}
    onArchiveProject={project => {
      void manageProjects({ kind: 'set_status', id: project.id, status: 'archived' }).then(reply => {
        if (reply.kind === 'snapshot') setProjectSnapshot(reply.snapshot)
      }).catch(error => setNotice(safeMessage(error)))
    }}
    onDeleteProject={project => {
      void manageProjects({ kind: 'delete', id: project.id }).then(reply => {
        if (reply.kind === 'snapshot') setProjectSnapshot(reply.snapshot)
      }).catch(error => setNotice(safeMessage(error)))
    }}
    onUnbindSession={sessionId => {
      void manageProjects({ kind: 'bind_session', session_id: sessionId, project_id: null }).then(reply => {
        if (reply.kind === 'snapshot') setProjectSnapshot(reply.snapshot)
      }).catch(error => setNotice(safeMessage(error)))
    }}
    onSettings={() => { setSettingsAiProvider(undefined); setSettingsStart('appearance'); navigate('settings') }}
    onGallery={() => navigate('gallery')}
    onRename={item => { setActionText(null); setChatAction({ kind: 'rename', id: item.id, title: item.title }) }}
    onRemove={item => setChatAction({ kind: 'delete', id: item.id, title: item.title })}
    onClear={() => setChatAction({ kind: 'clear_history' })} />

  const actionTitle = chatAction && {
    rename: t('dialog.renameTitle'), delete: t('dialog.deleteTitle'), clear_history: t('dialog.clearHistoryTitle'),
    clear_messages: t('dialog.clearMessagesTitle'), remove: t('dialog.removeTitle'), edit: t('dialog.editTitle'),
    regenerate: t('dialog.regenerateTitle'),
  }[chatAction.kind]
  const attachmentDetail = attachments.detail
  const memoryDraftLen = memoryDraft ? Array.from(normalizeMemoryText(memoryDraft.content)).length : 0

  return <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
    <motion.div initial={window && !reduced ? { opacity: 0, scale: 0.98 } : false} animate={shellMotion} className="shell" data-native={window ? 'yes' : undefined}>
      {window && resizeDirections.map(direction => <div aria-hidden="true" key={direction} className={`resize resize-${direction.toLowerCase()}`}
        onPointerDown={event => { if (event.button === 0) runWindowAction(() => window.startResizeDragging(direction)) }} />)}
      <WindowTitleBar title={personal?.style.title} dark={dark}
        conversationTitle={page === 'chat' && authSnapshot.profile.logged_in && authSnapshot.profile.onboarding_completed && !replayingOnboarding ? topic : undefined}
        onClearConversation={page === 'chat' && authSnapshot.profile.logged_in && authSnapshot.profile.onboarding_completed && !replayingOnboarding && messages.length > 0 ? () => setChatAction({ kind: 'clear_messages' }) : undefined}
        sidebar={narrow ? drawer : sidebar} onSidebar={() => narrow ? setDrawer(value => !value) : setSidebar(value => !value)}
        toggleRef={sidebarToggle} actions={window ? {
          maximize: () => runWindowAction(() => window.toggleMaximize()), minimize: () => runWindowAction(() => window.minimize()),
          close: () => runWindowAction(closeWindow),
          compact: () => runWindowAction(async () => {
            const options = await getWindowOptions()
            await updateWindow('compact', !options.compact)
          }),
          maximized, compacted,
        } : undefined} />
      {splashActive && <SplashScreen dark={dark} reduced={reduced} onDone={() => setSplashActive(false)} />}
      {!splashActive && authReady && !authSnapshot.profile.logged_in ? (
        <LoginScreen
          dark={dark}
          snapshot={authSnapshot}
          onSnapshot={setAuthSnapshot}
          onSignedIn={snap => {
            setAuthSnapshot(snap)
            setReplayingOnboarding(false)
            refreshService()
          }}
          onKeySaved={refreshService}
        />
      ) : !splashActive && authReady && (!authSnapshot.profile.onboarding_completed || replayingOnboarding) ? (
        <OnboardingScreen
          snapshot={authSnapshot}
          onFinished={snap => {
            setAuthSnapshot(snap)
            setReplayingOnboarding(false)
            setWelcomeNonce(n => n + 1)
            setPage('chat')
          }}
        />
      ) : <div className="workspace">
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
                {activeProject && <div className="project-context-bar" role="status">
                  <Icon name="projects" />
                  <strong>{activeProject.name}</strong>
                  {activeProject.directory && <small className="muted" title={activeProject.directory}>{activeProject.directory}</small>}
                  <div className="project-bar-actions">
                    {activeProject.directory && native && <Button variant="soft" onClick={() => void openProjectFilePicker()}><Icon name="folder" />{t('projects.pickFile')}</Button>}
                    <Button variant="ghost" onClick={() => void leaveProjectContext()}>{t('projects.leaveContext')}</Button>
                  </div>
                </div>}
                <div className="chat-body">
                  <Wallpaper saved={personal} />
                  <div className="conversation" ref={list} aria-label={t('chat.regionLabel')} role="region" tabIndex={0}
                    onScroll={event => {
                      const node = event.currentTarget
                      const atEnd = node.scrollHeight - node.scrollTop - node.clientHeight < 56
                      followBottom.current = atEnd
                      setAwayFromBottom(!atEnd)
                    }}>
                    <div className="column message-list" data-empty={!messages.length}>
                      {messages.length > 0 ? messages.map(message => <ChatMessage assistantAvatar={assistantAvatar} dark={dark} key={message.id} message={message} streaming={message.id === chat.activeReply} userAvatar={userAvatar}
                          onEdit={busy ? undefined : editMessage} onRegenerate={busy ? undefined : regenerate} onRemove={busy ? undefined : removeMessage}
                          onSaveMemory={busy ? undefined : openSaveMemory} />)
                        : native && aiStatus?.credential === 'missing'
                          ? <EmptyState title={t('welcome.title')}>
                            <div className="welcome-setup">
                              <p>{t('welcome.setupDesc')}</p>
                              <Button variant="primary" onClick={() => { setSettingsStart('models'); navigate('settings') }}>
                                {t('welcome.setupAction')}<Icon name="chevron" />
                              </Button>
                              <div className="welcome-prompts">
                                <Button disabled={capture.pending} onClick={() => { setCaptureDisplay(null); void capture.open('region') }}><Icon name="capture" />{t('welcome.ocrAction')}</Button>
                                <Button onClick={() => { setSettingsStart('voice'); navigate('settings') }}><Icon name="mic" />{t('welcome.voiceAction')}</Button>
                              </div>
                              <small>{t('welcome.localNote')}</small>
                            </div>
                          </EmptyState>
                          : <EmptyState title={welcomeGreeting.heading}><p className="welcome-tagline">{welcomeGreeting.subline}</p><div className="welcome-prompts">
                          {welcomePrompts.map(prompt => <Button key={prompt.id} onClick={() => { rememberPromptIds([prompt.id]); setDraft(prompt.text); editor.current?.focus() }}>{prompt.text}<Icon name="chevron" /></Button>)}
                        </div><div className="welcome-refresh-row">
                          <Button type="button" variant="ghost" className="welcome-refresh-btn" onClick={() => setWelcomeNonce(n => n + 1)}>
                            <Icon name="retry" />{t('welcome.refreshPrompts')}
                          </Button>
                        </div></EmptyState>}
                    </div>
                  </div>
                  {awayFromBottom && <ScrollToBottom onClick={scrollToLatest} />}
                </div>
                <div className="composer-region">
                  {scheduleToast && <div className="column"><div className="chat-banner" role="status">
                    <Icon name="schedules" />
                    <span>{`【${scheduleToast.task_name}】${scheduleToast.summary}`}</span>
                    {scheduleToast.session_id !== null && <Button type="button" variant="soft" className="chat-banner-btn" onClick={() => {
                      const sid = scheduleToast.session_id!
                      setScheduleToast(null)
                      void selectChat(sid)
                    }}>{t('schedules.openSession')}</Button>}
                    <Button type="button" variant="ghost" className="chat-banner-btn" aria-label={t('common.close')} onClick={() => setScheduleToast(null)}><Icon name="close" /></Button>
                  </div></div>}
                  {activePluginContext && <div className="column"><div className="chat-banner" role="status">
                    <Icon name="plugins" />
                    <span>{t('plugins.activeContext', { name: activePluginContext.name })}</span>
                    <Button type="button" variant="ghost" className="chat-banner-btn" aria-label={t('common.close')} onClick={() => setActivePluginContext(null)}><Icon name="close" /></Button>
                  </div></div>}
                  {providerPrompt && <div className="column"><div className="chat-banner" role="status">
                    <Icon name="model" />
                    <span>{t('model.needKeyBanner', { provider: providerLabel(providerPrompt.provider, isEn), model: providerPrompt.model })}</span>
                    <Button type="button" variant="primary" className="chat-banner-btn" onClick={() => {
                      setSettingsAiProvider(providerPrompt.provider)
                      setSettingsStart('models')
                      setProviderPrompt(null)
                      navigate('settings')
                    }}>{t('model.configureKeyNow')}</Button>
                    <Button type="button" variant="ghost" className="chat-banner-btn" aria-label={t('common.close')} onClick={() => setProviderPrompt(null)}><Icon name="close" /></Button>
                  </div></div>}
                  {composerMode === 'local_computer' && <LocalAgentPanel
                    authorizedRoot={authorizedRoot}
                    permission={agentPerms.local}
                    steps={localSteps}
                    pendingApproval={pendingApproval}
                    running={localRunning}
                    onApprove={(id, allow) => {
                      setPendingApproval(null)
                      void decideLocalApproval(id, allow).catch(error => setNotice(safeMessage(error)))
                    }}
                    onPickRoot={native ? () => {
                      void manageExtensions({ kind: 'pick_allowed_root' }).then(reply => {
                        if (reply.kind === 'snapshot') setExtSnapshot(reply.snapshot)
                      }).catch(error => setNotice(safeMessage(error)))
                    } : undefined}
                    onOpenExtensions={() => navigate('extensions')} />}
                  {composerMode === 'cloud_computer' && <CloudAgentPanel
                    snapshot={cloudSnapshot}
                    permission={agentPerms.cloud}
                    running={cloudRunning}
                    logs={cloudLogs}
                    sessionId={cloudSessionId}
                    artifacts={cloudArtifacts}
                    onOpenSettings={() => { setSettingsAiProvider(undefined); setSettingsStart('cloud'); navigate('settings') }}
                    onRunCommand={submitCloudCommand}
                    onCancel={() => { void cancelCloudWorkspace().catch(() => undefined) }}
                    onDownloadArtifact={(sid, name) => {
                      void manageCloudWorkspace({ kind: 'download_artifact', session_id: sid, artifact_name: name }).then(reply => {
                        if (reply.kind === 'downloaded') setNotice(isEn ? `Saved artifact to ${reply.path}` : `已下载产物至：${reply.path}`)
                      }).catch(error => { if (error !== 'cancelled') setNotice(safeMessage(error)) })
                    }} />}
                  {memoryToast && <div className="column"><div className="chat-banner memory-banner" role="status">
                    <Icon name="memory" />
                    <span>{memoryToast.text}</span>
                    {memoryToast.action && <Button type="button" variant="ghost" className="chat-banner-btn" onClick={() => {
                      setMemoryToast(null)
                      setSettingsAiProvider(undefined)
                      setSettingsStart('memory')
                      navigate('settings')
                    }}>{t('chat.memoryManage')}</Button>}
                    <Button type="button" variant="ghost" className="chat-banner-btn" aria-label={t('common.close')} onClick={() => setMemoryToast(null)}><Icon name="close" /></Button>
                  </div></div>}
                  {(effectiveNotice || chat.notice || invalid) && <div className="column"><ErrorState>{effectiveNotice || chat.notice || '问题超过 2,000 字节，请缩短后发送。'}</ErrorState></div>}
                  <Composer draft={draft} busy={anyBusy} stopping={chat.stopping} invalid={invalid || chat.loading || chat.mutating || attachments.parsing} onDraft={setDraft} onSend={send} onStop={() => {
                    if (localRunning) void cancelLocalComputer()
                    if (cloudRunning) void cancelCloudWorkspace()
                    chat.stop()
                  }} editor={editor}
                    composerMode={composerMode} onComposerModeChange={setComposerMode}
                    localPermission={agentPerms.local} cloudPermission={agentPerms.cloud} onPermissionSelect={selectAgentPermission}
                    selectedModel={displayedModel} activeModel={activeModel} activeProvider={activeProvider}
                    credentials={aiStatus?.credentials} compatibleOrigin={aiStatus?.compatible_origin}
                    modelPending={modelPending} onModelSelect={selectComposerModel}
                    onManageModels={() => { setSettingsAiProvider(activeProvider); setSettingsStart('models'); navigate('settings') }}
                    thinkingEffort={effectiveThinking} thinkingPending={thinkingPending} thinkingSupported={thinkingSupported} onThinkingChange={changeThinkingEffort}
                    mentionCandidates={mentionCandidates}
                    attachedMentions={attachedMentions}
                    onSelectMention={handleSelectMention}
                    onRemoveMention={id => setAttachedMentions(prev => prev.filter(item => item.id !== id))}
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
              {isModulePage && <WorkspaceModule page={page}
                projectSnapshot={projectSnapshot} onProjectSnapshot={setProjectSnapshot} onEnterProject={(proj, fresh) => void enterProjectChat(proj, fresh)}
                pluginSnapshot={pluginSnapshot} onPluginSnapshot={setPluginSnapshot}
                skillsSnapshot={skillsSnapshot} onSkillsSnapshot={setSkillsSnapshot}
                onExtensionsRefresh={() => {
                  void manageExtensions({ kind: 'read' }).then(reply => {
                    if (reply.kind === 'snapshot') setExtSnapshot(reply.snapshot)
                  }).catch(() => undefined)
                }}
                onActivatePluginContext={activatePluginContext} activeProject={activeProject}
                scheduleSnapshot={scheduleSnapshot} onScheduleSnapshot={setScheduleSnapshot} onOpenSession={sid => void selectChat(sid)}
                onOpenOcr={() => { navigate('chat'); setCaptureDisplay(null); void capture.open('region') }}
                onOpenVoiceSettings={() => { setSettingsAiProvider(undefined); setSettingsStart('voice'); navigate('settings') }}
                onOpenPetSettings={() => { setSettingsAiProvider(undefined); setSettingsStart('pet'); navigate('settings') }}
                onPetToggle={async start => { await performPet(start ? 'start' : 'stop', dark) }} />}
              {page === 'settings' && <Settings personal={personal} onPersonal={setPersonal} key={`${settingsStart}:${settingsAiProvider ?? ''}`} startCategory={settingsStart} initialAiProvider={settingsAiProvider}
                theme={theme} setTheme={choice => applyAppearance({ theme: choice })}
                language={language} setLanguage={choice => applyAppearance({ language: choice as LanguagePreference })}
                reduced={lessMotion} setReduced={choice => applyAppearance({ reduced: choice })} dark={dark} aiStatus={aiStatus}
                fontScale={fontScale} setFontScale={choice => applyAppearance({ font_scale: choice })}
                userAvatar={userAvatar} onAvatarChange={setUserAvatar} assistantAvatar={assistantAvatar} onAssistantChange={setAssistantAvatar} historyEnabled={chat.historyEnabled} restoreLast={chat.restoreLast}
                memorySnapshot={memorySnapshot} onMemoryAction={handleMemoryAction}
                onCloudChanged={setCloudSnapshot}
                authSnapshot={authSnapshot}
                onAuthChanged={snap => { setAuthSnapshot(snap); if (!snap.profile.logged_in) setPage('chat') }}
                onReplaySplash={() => setSplashActive(true)}
                onReplayOnboarding={() => setReplayingOnboarding(true)}
                thinkingEffort={effectiveThinking} onThinkingEffortSync={effort => { setLocalThinking(effort); if (native) refreshService() }}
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
                  refreshService()
                }} />}
              {page === 'gallery' && Gallery && <Suspense fallback={<div className="gallery" />}><Gallery dark={dark} /></Suspense>}
            </motion.section>
          </AnimatePresence>
        </main>
      </div>}
      {pendingFullAllow && <Dialog open title={t('perm.fullAllowTitle')} description={t('perm.fullAllowDesc')}
        onOpenChange={open => { if (!open) setPendingFullAllow(null) }}
        actions={<>
          <Button onClick={() => setPendingFullAllow(null)}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={() => {
            const target = pendingFullAllow
            const nextLocal: AgentPermission = target === 'local_computer' ? 'full_allow' : agentPerms.local
            const nextCloud: AgentPermission = target === 'cloud_computer' ? 'full_allow' : agentPerms.cloud
            setAgentPerms({ local: nextLocal, cloud: nextCloud })
            saveAgentPermissions(nextLocal, nextCloud)
            setComposerMode(target)
            setPendingFullAllow(null)
          }}>{t('perm.fullAllowConfirm')}</Button>
        </>}>
      </Dialog>}
      {sidebarEditProject && <Dialog open title={t('projects.editTitle')} description={t('projects.modalDesc')}
        onOpenChange={open => { if (!open) setSidebarEditProject(null) }}
        actions={<><Button onClick={() => setSidebarEditProject(null)}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={!sidebarEditProject.name.trim() || new TextEncoder().encode(sidebarEditProject.instruction).length > MAX_PROJECT_INSTRUCTION_BYTES}
            onClick={() => {
              const target = sidebarEditProject
              void manageProjects({
                kind: 'update',
                id: target.id,
                name: target.name.trim(),
                summary: target.summary.trim(),
                directory: target.directory,
                instruction: target.instruction.trim(),
              }).then(reply => {
                if (reply.kind === 'snapshot') setProjectSnapshot(reply.snapshot)
                setSidebarEditProject(null)
              }).catch(error => setNotice(safeMessage(error)))
            }}>{t('common.save')}</Button></>}>
        <div className="memory-editor-form">
          <label className="memory-field"><span>{t('projects.nameLabel')}</span>
            <Input value={sidebarEditProject.name} maxLength={80} onChange={event => setSidebarEditProject(prev => prev && { ...prev, name: event.target.value })} />
          </label>
          <label className="memory-field"><span>{t('projects.summaryLabel')}</span>
            <Input value={sidebarEditProject.summary} maxLength={240} onChange={event => setSidebarEditProject(prev => prev && { ...prev, summary: event.target.value })} />
          </label>
          <div className="memory-field">
            <span>{t('projects.dirLabel')}</span>
            <div className="module-row-inline">
              <Button type="button" disabled={!native} onClick={() => {
                void manageProjects({ kind: 'pick_directory' }).then(reply => {
                  if (reply.kind === 'picked' && reply.directory) setSidebarEditProject(prev => prev && { ...prev, directory: reply.directory })
                }).catch(error => setNotice(safeMessage(error)))
              }}><Icon name="folder" />{t('projects.dirPick')}</Button>
              {sidebarEditProject.directory && <Button type="button" variant="ghost" onClick={() => setSidebarEditProject(prev => prev && { ...prev, directory: null })}>{t('projects.dirClear')}</Button>}
            </div>
            <small className="muted">{sidebarEditProject.directory ?? t('projects.dirUnbound')}</small>
          </div>
          <label className="memory-field">
            <span>{`${t('projects.promptLabel')} (${new TextEncoder().encode(sidebarEditProject.instruction).length} / ${MAX_PROJECT_INSTRUCTION_BYTES} B)`}</span>
            <Textarea rows={4} maxLength={1500} value={sidebarEditProject.instruction} onChange={event => setSidebarEditProject(prev => prev && { ...prev, instruction: event.target.value })} />
          </label>
        </div>
      </Dialog>}
      {projectFilePicker && activeProject && <Dialog open title={t('projects.pickFile')} description={activeProject.directory ?? ''}
        onOpenChange={open => { if (!open) setProjectFilePicker(null) }}
        actions={<Button onClick={() => setProjectFilePicker(null)}>{t('common.close')}</Button>}>
        {projectFilePicker.length === 0 ? <p className="muted">{isEn ? 'No supported files found in bound folder.' : '绑定目录中未找到可选安全文件（已自动跳过敏感密钥文件与隐藏目录）。'}</p>
          : <div className="file-picker-list">
            {projectFilePicker.map(file => <button key={file.relative_path} type="button" className="file-picker-row" onClick={() => {
              void attachments.addProjectFile(activeProject.id, file.relative_path)
              setProjectFilePicker(null)
            }}><span>{file.relative_path}</span><small className="muted">{`${Math.max(1, Math.round(file.size_bytes / 1024))} KB`}</small></button>)}
          </div>}
      </Dialog>}
      <PluginToolDialog key={chatPluginTool?.id ?? 'closed'} toolId={chatPluginTool?.id ?? null} customPlugin={chatPluginTool?.custom ?? null} activeProject={activeProject}
        onClose={() => setChatPluginTool(null)} onSendToChat={activatePluginContext} />
      {quick !== null && <Dialog open title="快捷提问" description="发送后会在桌宠气泡和主窗口中同步显示回答。"
        onOpenChange={open => { if (!open) setQuick(null) }}
        actions={<><Button onClick={() => setQuick(null)}>{t('common.cancel')}</Button><Button variant="primary"
          disabled={!quick.trim() || !inputFits(quick) || busy || chat.loading || chat.mutating}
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
        actions={<><Button onClick={capture.close} disabled={capture.pending}>{t('common.cancel')}</Button>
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
          <Button onClick={() => attachments.setDetailId(null)}>{t('common.close')}</Button>
          <Button variant="primary" onClick={() => void attachments.retry(attachmentDetail.id)}>重试解析</Button>
        </> : undefined}>
        <p>{describeAttachment(attachmentDetail)} · {attachmentDetail.size_bytes?.toLocaleString() ?? '—'} 字节</p>
        {attachmentDetail.kind === 'image' && <p>普通附件只发送文件名、格式和大小。要提取文字或识别图片，请使用截图菜单中的「从本地选择图片」。</p>}
        {attachmentDetail.estimated_tokens !== null && <p>预计附件内容约 {attachmentDetail.estimated_tokens.toLocaleString()} tokens</p>}
        {attachmentDetail.preview && <pre className="attachment-excerpt">{attachmentDetail.preview}</pre>}
      </Dialog>}
      {attachments.confirmation && <Dialog open title="确认发送附件内容"
        description={`将提取内容发送至 ${aiStatus?.compatible_origin ?? 'DeepSeek'}。普通附件中的图片仅发送元数据。如需识别，请改用截图菜单的本地图片入口。预览为开头片段，费用是估算。`}
        onOpenChange={open => attachments.setConfirmation(open)}
        actions={<><Button onClick={() => attachments.setConfirmation(false)}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={() => { void attachments.approve(ids => submit(ids)) }}>确认发送</Button></>}>
        <ul className="attachment-confirm-list">{attachments.items.map(item => <li key={item.id}>
          <strong>{item.name}</strong> {describeAttachment(item)}
          {item.estimated_tokens !== null && ` · 约 ${item.estimated_tokens.toLocaleString()} tokens`}
          {item.estimated_cny !== null && ` · 约 ¥${item.estimated_cny.toFixed(4)}`}
        </li>)}</ul>
        <p>每条消息总附件预算为 48,000 tokens。原文件保持只读，解析内容不写入历史。</p>
      </Dialog>}
      {memoryDraft && <Dialog open title={t('dialog.saveMemoryTitle')} description={t('dialog.saveMemoryDesc')}
        onOpenChange={open => { if (!open) setMemoryDraft(null) }}
        actions={<>
          <Button onClick={() => setMemoryDraft(null)}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={memorySaving || memoryDraftLen === 0 || memoryDraftLen > MAX_MEMORY_CHARS}
            onClick={() => void saveDraftMemory()}>{t('dialog.saveMemoryConfirm')}</Button>
        </>}>
        <div className="memory-editor-form">
          <label className="memory-field">
            <span>{t('memory.contentLabel')}</span>
            <Textarea aria-label={t('memory.contentLabel')} rows={3} maxLength={MAX_MEMORY_CHARS} value={memoryDraft.content}
              onChange={event => setMemoryDraft(current => current && { ...current, content: event.target.value })} />
            <small className="muted">{t('memory.charCount', { count: memoryDraftLen })}</small>
          </label>
          <label className="memory-field">
            <span>{t('memory.categoryLabel')}</span>
            <select className="ui-field" aria-label={t('memory.categoryLabel')} value={memoryDraft.category}
              onChange={event => setMemoryDraft(current => current && { ...current, category: event.target.value as MemoryCategory })}>
              <option value="preference">{t('memory.cat.preference')}</option>
              <option value="background">{t('memory.cat.background')}</option>
              <option value="project">{t('memory.cat.project')}</option>
              <option value="other">{t('memory.cat.other')}</option>
            </select>
          </label>
        </div>
      </Dialog>}
      {chatAction && actionTitle && <Dialog open title={actionTitle}
        onOpenChange={visible => { if (!visible) { setChatAction(null); setActionText(null) } }}
        description={chatAction.kind === 'rename' ? t('dialog.renameDesc') : chatAction.kind === 'delete' ? t('dialog.deleteDesc')
          : chatAction.kind === 'clear_history' ? t('dialog.clearHistoryDesc')
          : chatAction.kind === 'clear_messages' ? t('dialog.clearMessagesDesc')
          : t('dialog.turnDesc')}
        actions={<><Button onClick={() => { setChatAction(null); setActionText(null) }}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={() => { void confirmChatAction() }}
            disabled={chat.mutating || ((chatAction.kind === 'edit' || chatAction.kind === 'rename') && (!actionValue.trim() || !inputFits(actionValue)))}>
            {chatAction.kind === 'edit' ? t('dialog.sendEdit') : chatAction.kind === 'rename' ? t('dialog.saveTitle') : t('common.confirm')}
          </Button></>}>
        {chatAction.kind === 'rename' && <Input aria-label={t('dialog.renameTitle')} maxLength={64} value={actionValue} onChange={event => setActionText(event.target.value)} />}
        {chatAction.kind === 'edit' && <Textarea aria-label={t('dialog.editTitle')} maxLength={2000} value={actionValue} onChange={event => setActionText(event.target.value)} />}
      </Dialog>}
    </motion.div>
  </MotionConfig>
}

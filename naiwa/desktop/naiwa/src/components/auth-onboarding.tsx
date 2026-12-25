import { useState, type FormEvent } from 'react'
import { brandAppIcon } from '../design/brand'
import { useI18n } from '../design/i18n'
import { allProviderTabs } from '../design/providers'
import { native, saveAiKey, type AiProvider } from '../desktop/api'
import {
  manageAuth,
  type AuthSnapshot,
  type UserDepth,
  type UserTone,
} from '../state/auth'
import { Icon } from './icons'
import { Badge, Button, Input } from './ui/controls'
import { SegmentedControl } from './ui/surfaces'

type AccountSubView = 'signin' | 'register' | 'forgot'

export function LoginScreen({
  dark,
  snapshot,
  onSignedIn,
  onSnapshot,
  onKeySaved,
}: {
  dark: boolean
  snapshot: AuthSnapshot
  onSignedIn: (snap: AuthSnapshot) => void
  onSnapshot: (snap: AuthSnapshot) => void
  onKeySaved?: () => void
}) {
  const { isEn } = useI18n()
  const [tab, setTab] = useState<'account' | 'api'>('account')
  const [subView, setSubView] = useState<AccountSubView>('signin')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  // Account login / register / forgot state
  const [account, setAccount] = useState(snapshot.profile.account ?? '')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [regNickname, setRegNickname] = useState('')
  const [recoveryPhrase, setRecoveryPhrase] = useState('')
  const [resetCode, setResetCode] = useState('')
  const [issuedCodeHint, setIssuedCodeHint] = useState<string | null>(null)
  const [newPassword, setNewPassword] = useState('')
  const [serverEditorOpen, setServerEditorOpen] = useState(false)
  const [serverUrlDraft, setServerUrlDraft] = useState(snapshot.profile.server_url)

  // API login state
  const [apiNickname, setApiNickname] = useState(snapshot.profile.nickname || '')
  const [apiProvider, setApiProvider] = useState<AiProvider>('deepseek')
  const [apiKeyDraft, setApiKeyDraft] = useState('')
  const [showQuickKey, setShowQuickKey] = useState(false)

  async function saveServerUrl() {
    setBusy(true); setError(''); setNotice('')
    try {
      const reply = await manageAuth({ kind: 'set_server_url', server_url: serverUrlDraft })
      if (reply.kind === 'snapshot') {
        onSnapshot(reply.snapshot)
        setServerUrlDraft(reply.snapshot.profile.server_url)
        setServerEditorOpen(false)
        setNotice(isEn ? 'Auth server URL updated.' : '认证服务地址已更新。')
      }
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  async function toggleLocalServer() {
    setBusy(true); setError(''); setNotice('')
    try {
      const reply = await manageAuth({ kind: snapshot.local_server_running ? 'stop_local_server' : 'start_local_server' })
      if (reply.kind === 'snapshot') {
        onSnapshot(reply.snapshot)
        setNotice(reply.snapshot.local_server_running
          ? (isEn ? 'Local auth server started.' : '本地认证服务已启动。')
          : (isEn ? 'Local auth server stopped.' : '本地认证服务已停止。'))
      }
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  async function submitSignIn(event: FormEvent) {
    event.preventDefault()
    if (!account.trim() || !password) return
    setBusy(true); setError(''); setNotice('')
    try {
      const reply = await manageAuth({ kind: 'login', account: account.trim(), password })
      if (reply.kind === 'snapshot') {
        setPassword('')
        onSignedIn(reply.snapshot)
      }
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  async function submitRegister(event: FormEvent) {
    event.preventDefault()
    if (!account.trim() || !regNickname.trim() || !password || !recoveryPhrase.trim()) return
    if (password !== confirmPassword) {
      setError(isEn ? 'Passwords do not match.' : '两次输入的密码不一致。')
      return
    }
    setBusy(true); setError(''); setNotice('')
    try {
      const reply = await manageAuth({
        kind: 'register',
        account: account.trim(),
        nickname: regNickname.trim(),
        password,
        recovery_phrase: recoveryPhrase.trim(),
      })
      if (reply.kind === 'snapshot') {
        setPassword(''); setConfirmPassword(''); setRecoveryPhrase('')
        onSignedIn(reply.snapshot)
      }
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  async function requestResetCode() {
    if (!account.trim()) {
      setError(isEn ? 'Enter your account first.' : '请先输入需要找回的账号。')
      return
    }
    setBusy(true); setError(''); setNotice('')
    try {
      const reply = await manageAuth({ kind: 'forgot_password', account: account.trim() })
      if (reply.kind === 'reset_requested') {
        setIssuedCodeHint(reply.reset_code)
        setNotice(reply.reset_code
          ? (isEn ? `Local verification code issued: ${reply.reset_code} (valid 10 min)` : `本地认证服务已签发一次性重置校验码：${reply.reset_code}（10 分钟内有效）`)
          : (isEn ? 'Reset code sent. Check your configured channel.' : '重置校验码已发送，请查收。'))
      }
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  async function submitResetPassword(event: FormEvent) {
    event.preventDefault()
    if (!account.trim() || !resetCode.trim() || !recoveryPhrase.trim() || !newPassword) return
    setBusy(true); setError(''); setNotice('')
    try {
      const reply = await manageAuth({
        kind: 'reset_password',
        account: account.trim(),
        reset_code: resetCode.trim(),
        recovery_phrase: recoveryPhrase.trim(),
        new_password: newPassword,
      })
      if (reply.kind === 'password_reset') {
        setPassword(''); setNewPassword(''); setResetCode(''); setRecoveryPhrase(''); setIssuedCodeHint(null)
        setSubView('signin')
        setNotice(isEn ? 'Password reset succeeded. Sign in with your new password.' : '密码已重置，请使用新密码登录。')
      }
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  async function submitApiLogin(event: FormEvent, saveOptionalKey: boolean) {
    event.preventDefault()
    const cleanName = apiNickname.trim()
    if (!cleanName) {
      setError(isEn ? 'Please enter a display name.' : '请填写用户名称。')
      return
    }
    setBusy(true); setError(''); setNotice('')
    try {
      if (saveOptionalKey && apiKeyDraft.trim() && native && apiProvider !== 'compatible') {
        if (apiProvider === 'deepseek') await saveAiKey(apiKeyDraft.trim())
        else await saveAiKey(apiKeyDraft.trim(), undefined, apiProvider)
        setApiKeyDraft('')
        onKeySaved?.()
      }
      const reply = await manageAuth({ kind: 'api_login', nickname: cleanName })
      if (reply.kind === 'snapshot') {
        onSignedIn(reply.snapshot)
      }
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  return <div className="auth-shell">
    <div className="auth-card">
      <div className="auth-brand">
        <img src={brandAppIcon(dark)} alt="" className="auth-logo" />
        <div>
          <h1>AskPane</h1>
          <p className="muted">{isEn ? 'Ask anytime, stay in flow.' : '随时提问，专注不断。'}</p>
        </div>
      </div>

      <div className="auth-mode-tabs">
        <SegmentedControl
          label={isEn ? 'Sign-in method' : '登录方式'}
          value={tab}
          onValueChange={v => {
            if (v === 'account' || v === 'api') {
              setTab(v); setError(''); setNotice('')
            }
          }}
          options={[
            { value: 'account', label: isEn ? 'Account Login' : '账号登录' },
            { value: 'api', label: isEn ? 'API Login' : 'API 登录' },
          ]}
        />
      </div>

      {tab === 'account' ? <div className="auth-body">
        <div className="auth-server-bar">
          <div className="auth-server-meta">
            <span className={`provider-dot${snapshot.local_server_running ? ' is-ready' : ''}`} aria-hidden="true" />
            <code title={snapshot.profile.server_url}>{snapshot.profile.server_url}</code>
            <Badge>{snapshot.local_server_running ? (isEn ? 'Local Ready' : '本地服务运行中') : (isEn ? 'Auto-Start' : '自动托管')}</Badge>
          </div>
          <div className="auth-server-actions">
            <Button type="button" variant="ghost" className="chat-banner-btn" disabled={busy} onClick={() => void toggleLocalServer()}>
              {snapshot.local_server_running ? (isEn ? 'Stop' : '停止') : (isEn ? 'Start Local' : '启动本地服务')}
            </Button>
            <Button type="button" variant="ghost" className="chat-banner-btn" disabled={busy} onClick={() => setServerEditorOpen(v => !v)}>
              {isEn ? 'Server' : '切换地址'}
            </Button>
          </div>
        </div>

        {serverEditorOpen && <div className="auth-server-editor">
          <Input aria-label={isEn ? 'Auth Server URL' : '认证服务地址'} value={serverUrlDraft}
            placeholder="http://127.0.0.1:18420 或 https://auth.example.org"
            onChange={e => setServerUrlDraft(e.target.value)} disabled={busy} />
          <Button type="button" variant="soft" disabled={busy} onClick={() => void saveServerUrl()}>
            {isEn ? 'Save' : '保存地址'}
          </Button>
        </div>}

        {subView === 'signin' && <form className="auth-form" onSubmit={e => void submitSignIn(e)} noValidate>
          <label className="memory-field">
            <span>{isEn ? 'Account (Username or Email)' : '账号（用户名或邮箱）'}</span>
            <Input aria-label={isEn ? 'Account' : '账号'} autoComplete="username" value={account}
              placeholder={isEn ? 'e.g. alex@example.org' : '例如：xiaoming 或 xiaoming@example.org'}
              onChange={e => setAccount(e.target.value)} disabled={busy} required />
          </label>
          <div className="memory-field">
            <span>{isEn ? 'Password' : '密码'}</span>
            <div className="auth-password-row">
              <Input aria-label={isEn ? 'Password' : '密码'} type={showPassword ? 'text' : 'password'}
                autoComplete="current-password" value={password}
                placeholder={isEn ? 'Enter your password' : '请输入密码'}
                onChange={e => setPassword(e.target.value)} disabled={busy} required />
              <Button type="button" variant="ghost" className="auth-eye-btn" onClick={() => setShowPassword(v => !v)}>
                {showPassword ? (isEn ? 'Hide' : '隐藏') : (isEn ? 'Show' : '显示')}
              </Button>
            </div>
            <div className="auth-password-links">
              <button type="button" className="auth-link-btn" onClick={() => { setSubView('forgot'); setError(''); setNotice('') }}>
                {isEn ? 'Forgot password' : '忘记密码'}
              </button>
              <button type="button" className="auth-link-btn" onClick={() => { setSubView('register'); setError(''); setNotice('') }}>
                {isEn ? 'Sign up' : '注册'}
              </button>
            </div>
          </div>
          <Button type="submit" variant="primary" className="auth-submit" disabled={busy || !account.trim() || !password}>
            {isEn ? 'Sign In' : '登录'}
          </Button>
        </form>}

        {subView === 'register' && <form className="auth-form" onSubmit={e => void submitRegister(e)} noValidate>
          <label className="memory-field">
            <span>{isEn ? 'Account (3–80 chars, no spaces)' : '账号（用户名或邮箱）'}</span>
            <Input aria-label={isEn ? 'Register Account' : '注册账号'} value={account}
              placeholder={isEn ? 'alex@example.org' : '例如：xiaoming@example.org'}
              onChange={e => setAccount(e.target.value)} disabled={busy} required />
          </label>
          <label className="memory-field">
            <span>{isEn ? 'Display Name' : '用户昵称'}</span>
            <Input aria-label={isEn ? 'Display Name' : '用户昵称'} value={regNickname} maxLength={40}
              placeholder={isEn ? 'How AskPane greets you' : '用于在侧栏和欢迎页称呼你'}
              onChange={e => setRegNickname(e.target.value)} disabled={busy} required />
          </label>
          <label className="memory-field">
            <span>{isEn ? 'Password (min 8 chars)' : '设置密码（至少 8 位）'}</span>
            <Input aria-label={isEn ? 'New Password' : '设置密码'} type="password" value={password}
              onChange={e => setPassword(e.target.value)} disabled={busy} required />
          </label>
          <label className="memory-field">
            <span>{isEn ? 'Confirm Password' : '确认密码'}</span>
            <Input aria-label={isEn ? 'Confirm Password' : '确认密码'} type="password" value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)} disabled={busy} required />
          </label>
          <label className="memory-field">
            <span>{isEn ? 'Security Recovery Phrase (for password reset)' : '安全恢复口令（用于忘记密码重置）'}</span>
            <Input aria-label={isEn ? 'Security Recovery Phrase' : '安全恢复口令'} value={recoveryPhrase}
              placeholder={isEn ? 'At least 4 characters, hashed on server' : '至少 4 位，服务端加盐哈希保存'}
              onChange={e => setRecoveryPhrase(e.target.value)} disabled={busy} required />
          </label>
          <div className="auth-form-footer">
            <Button type="button" variant="ghost" disabled={busy} onClick={() => { setSubView('signin'); setError(''); setNotice('') }}>
              {isEn ? 'Back to Sign In' : '返回登录'}
            </Button>
            <Button type="submit" variant="primary" disabled={busy || !account.trim() || !regNickname.trim() || password.length < 8 || !recoveryPhrase.trim()}>
              {isEn ? 'Create Account & Sign In' : '注册并登录'}
            </Button>
          </div>
        </form>}

        {subView === 'forgot' && <form className="auth-form" onSubmit={e => void submitResetPassword(e)} noValidate>
          <label className="memory-field">
            <span>{isEn ? 'Account to Recover' : '要找回的账号'}</span>
            <div className="auth-password-row">
              <Input aria-label={isEn ? 'Account to Recover' : '要找回的账号'} value={account}
                onChange={e => setAccount(e.target.value)} disabled={busy} required />
              <Button type="button" variant="soft" disabled={busy || !account.trim()} onClick={() => void requestResetCode()}>
                {isEn ? 'Get Code' : '获取校验码'}
              </Button>
            </div>
          </label>
          {issuedCodeHint && <div className="auth-code-banner" role="status">
            <span>{isEn ? 'Local Prototype Code:' : '本地服务签发校验码：'}</span>
            <strong>{issuedCodeHint}</strong>
          </div>}
          <label className="memory-field">
            <span>{isEn ? 'One-Time Reset Code' : '一次性重置校验码'}</span>
            <Input aria-label={isEn ? 'One-Time Reset Code' : '一次性重置校验码'} value={resetCode}
              onChange={e => setResetCode(e.target.value)} disabled={busy} required />
          </label>
          <label className="memory-field">
            <span>{isEn ? 'Security Recovery Phrase' : '注册时的安全恢复口令'}</span>
            <Input aria-label={isEn ? 'Recovery Phrase' : '注册时的安全恢复口令'} value={recoveryPhrase}
              onChange={e => setRecoveryPhrase(e.target.value)} disabled={busy} required />
          </label>
          <label className="memory-field">
            <span>{isEn ? 'New Password (min 8 chars)' : '新密码（至少 8 位）'}</span>
            <Input aria-label={isEn ? 'Reset New Password' : '新密码'} type="password" value={newPassword}
              onChange={e => setNewPassword(e.target.value)} disabled={busy} required />
          </label>
          <div className="auth-form-footer">
            <Button type="button" variant="ghost" disabled={busy} onClick={() => { setSubView('signin'); setError(''); setNotice('') }}>
              {isEn ? 'Back to Sign In' : '返回登录'}
            </Button>
            <Button type="submit" variant="primary" disabled={busy || !account.trim() || !resetCode.trim() || !recoveryPhrase.trim() || newPassword.length < 8}>
              {isEn ? 'Reset Password' : '重置密码'}
            </Button>
          </div>
        </form>}
      </div> : <form className="auth-body auth-form" onSubmit={e => void submitApiLogin(e, Boolean(apiKeyDraft.trim()))} noValidate>
        <p className="muted auth-api-intro">
          {isEn
            ? 'Use AskPane directly with your own API keys (encrypted locally via Windows DPAPI). You can also enter first and configure keys later in Settings.'
            : '无需注册账号，直接使用你的 API Key（本机通过 Windows DPAPI 加密保存）。也可以先进入软件，稍后在设置中配置 Key。'}
        </p>
        <label className="memory-field">
          <span>{isEn ? 'Your Name (required)' : '用户名称（必填）'}</span>
          <Input aria-label={isEn ? 'User Name' : '用户名称'} value={apiNickname} maxLength={40}
            placeholder={isEn ? 'e.g. Alex' : '例如：小明'}
            onChange={e => setApiNickname(e.target.value)} disabled={busy} required />
        </label>
        <div className="auth-optional-key">
          <button type="button" className="auth-optional-toggle" onClick={() => setShowQuickKey(v => !v)}>
            <span>{isEn ? 'Optional: configure an API key right now' : '可选：现在顺便配置一个 API Key'}</span>
            <Icon name="chevron" />
          </button>
          {showQuickKey && <div className="auth-optional-fields">
            <label className="memory-field">
              <span>{isEn ? 'Provider' : 'AI 服务商'}</span>
              <select className="ui-field" aria-label={isEn ? 'Provider' : 'AI 服务商'} value={apiProvider}
                onChange={e => setApiProvider(e.target.value as AiProvider)} disabled={busy}>
                {allProviderTabs.filter(p => p.id !== 'compatible').map(p => (
                  <option key={p.id} value={p.id}>{isEn ? p.nameEn : p.nameZh}</option>
                ))}
              </select>
            </label>
            <label className="memory-field">
              <span>{isEn ? 'API Key (encrypted via DPAPI)' : 'API Key（Windows DPAPI 加密保存）'}</span>
              <Input aria-label="Quick API Key" type="password" value={apiKeyDraft}
                placeholder="sk-..." onChange={e => setApiKeyDraft(e.target.value)} disabled={busy} />
            </label>
          </div>}
        </div>
        <div className="auth-api-actions">
          <Button type="submit" variant="primary" disabled={busy || !apiNickname.trim()}>
            {apiKeyDraft.trim() ? (isEn ? 'Save Key & Enter AskPane' : '保存 Key 并进入软件') : (isEn ? 'Enter AskPane' : '进入软件')}
          </Button>
          <Button type="button" variant="soft" disabled={busy || !apiNickname.trim()} onClick={e => void submitApiLogin(e, false)}>
            {isEn ? 'Enter now, configure API key later' : '先进入软件，稍后在设置中配置 API Key'}
          </Button>
        </div>
      </form>}

      {error && <p className="auth-error" role="alert">{error}</p>}
      {notice && <p className="setting-notice" role="status">{notice}</p>}
    </div>
  </div>
}

type TableRow = { task: string; owner: string; progress: string; status: string; priority?: string }

const INITIAL_ROWS: TableRow[] = [
  { task: '设计系统令牌整理', owner: '产品设计', progress: '100%', status: '已完成' },
  { task: '多厂商流式接口联调', owner: '核心研发', progress: '85%', status: '进行中' },
  { task: '200% DPI 视觉验收', owner: '质量保障', progress: '40%', status: '进行中' },
  { task: '更新双语发布文档', owner: '技术文档', progress: '20%', status: '待开始' },
]

const INITIAL_ROWS_EN: TableRow[] = [
  { task: 'Design token cleanup', owner: 'Product Design', progress: '100%', status: 'Done' },
  { task: 'Multi-provider streaming', owner: 'Core Eng', progress: '85%', status: 'In Progress' },
  { task: '200% DPI visual QA', owner: 'QA', progress: '40%', status: 'In Progress' },
  { task: 'Bilingual release notes', owner: 'Docs', progress: '20%', status: 'Queued' },
]

export function OnboardingScreen({
  snapshot,
  onFinished,
}: {
  snapshot: AuthSnapshot
  onFinished: (snap: AuthSnapshot) => void
}) {
  const { isEn } = useI18n()
  const [step, setStep] = useState<1 | 2>(1)
  const [rolePreset, setRolePreset] = useState<string>(snapshot.profile.role || 'engineer')
  const [customRole, setCustomRole] = useState('')
  const [tone, setTone] = useState<UserTone>(snapshot.profile.tone || 'warm')
  const [depth, setDepth] = useState<UserDepth>(snapshot.profile.depth || 'balanced')
  const [busy, setBusy] = useState(false)

  // Step 2 interactive spreadsheet tutorial state
  const [tableStage, setTableStage] = useState<'idle' | 'created' | 'edited'>('idle')
  const [rows, setRows] = useState<TableRow[]>(() => (isEn ? INITIAL_ROWS_EN : INITIAL_ROWS))
  const [highlightRow, setHighlightRow] = useState<number | null>(null)
  const [highlightCol, setHighlightCol] = useState(false)

  const roles = [
    { id: 'engineer', zh: '开发工程师', en: 'Software Engineer' },
    { id: 'product', zh: '产品 / 设计', en: 'Product & Design' },
    { id: 'student', zh: '学生 / 科研', en: 'Student & Research' },
    { id: 'creator', zh: '内容创作', en: 'Content Creator' },
    { id: 'analyst', zh: '数据分析', en: 'Data Analyst' },
    { id: 'manager', zh: '运营 / 管理', en: 'Ops & Management' },
    { id: 'other', zh: '其他', en: 'Other' },
  ]
  const tones: { id: UserTone; zh: string; en: string }[] = [
    { id: 'concise', zh: '简洁直接', en: 'Concise & Direct' },
    { id: 'warm', zh: '温和亲切', en: 'Warm & Friendly' },
    { id: 'professional', zh: '专业严谨', en: 'Professional' },
    { id: 'witty', zh: '轻松幽默', en: 'Light & Witty' },
    { id: 'socratic', zh: '启发引导', en: 'Guided & Socratic' },
  ]
  const depths: { id: UserDepth; zh: string; en: string }[] = [
    { id: 'brief', zh: '精炼要点', en: 'Key Points' },
    { id: 'balanced', zh: '均衡适中', en: 'Balanced' },
    { id: 'deep', zh: '深度详尽', en: 'Deep Dive' },
  ]

  const resolvedRole = rolePreset === 'other'
    ? (customRole.trim() || (isEn ? 'Other' : '其他'))
    : rolePreset

  async function savePreferencesAndContinue() {
    setBusy(true)
    try {
      await manageAuth({
        kind: 'update_profile',
        role: resolvedRole,
        tone,
        depth,
      })
      setStep(2)
    } finally {
      setBusy(false)
    }
  }

  async function completeOnboarding() {
    setBusy(true)
    try {
      const reply = await manageAuth({
        kind: 'update_profile',
        role: resolvedRole,
        tone,
        depth,
        onboarding_completed: true,
      })
      if (reply.kind === 'snapshot') onFinished(reply.snapshot)
    } finally {
      setBusy(false)
    }
  }

  function triggerCreateTable() {
    setRows(isEn ? INITIAL_ROWS_EN : INITIAL_ROWS)
    setHighlightRow(null)
    setHighlightCol(false)
    setTableStage('created')
  }

  function triggerEditTable() {
    const priorities = isEn ? ['P1', 'P0', 'P1', 'P2'] : ['高', '最高', '高', '中']
    const doneLabel = isEn ? 'Done' : '已完成'
    setRows(prev => prev.map((r, i) => ({
      ...r,
      priority: priorities[i] ?? 'P1',
      ...(i === 1 ? { progress: '100%', status: doneLabel } : {}),
    })))
    setTableStage('edited')
    setHighlightCol(true)
    setHighlightRow(1)
  }

  function toggleRowStatus(idx: number) {
    const done = isEn ? 'Done' : '已完成'
    const wip = isEn ? 'In Progress' : '进行中'
    setRows(prev => prev.map((r, i) => i === idx
      ? { ...r, status: r.status === done ? wip : done, progress: r.status === done ? '60%' : '100%' }
      : r))
    setHighlightRow(idx)
  }

  return <div className="auth-shell">
    <div className="onboarding-card">
      <div className="onboarding-head">
        <Badge>{isEn ? `Step ${step} of 2` : `第 ${step} / 2 步`}</Badge>
        <h1>
          {step === 1
            ? (isEn ? `Welcome, ${snapshot.profile.nickname || 'friend'} — personalize AskPane` : `欢迎你，${snapshot.profile.nickname || '新朋友'}，花 10 秒定制你的助手`)
            : (isEn ? 'Quick Tour: Create & Edit Tables with AI' : '快速体验：用对话创建与编辑表格')}
        </h1>
        <p className="muted">
          {step === 1
            ? (isEn ? 'Your preferences tailor welcome suggestions and default reply style. Change them anytime in Settings.' : '你的选择将立即用于首页个性推荐与默认回答风格，后续可随时在设置修改。')
            : (isEn ? 'Try two quick interactions below (no API key required) to see how AskPane creates and refines structured tables.' : '无需配置 API Key，点两下即可直观感受 AskPane 生成与实时更新表格的节奏。')}
        </p>
      </div>

      {step === 1 ? <div className="onboarding-step">
        <section className="onboarding-group">
          <h2>{isEn ? '1. Your role / background' : '1. 你的职位 / 身份'}</h2>
          <div className="onboarding-pills">
            {roles.map(r => (
              <button key={r.id} type="button" className={`onboarding-pill${rolePreset === r.id ? ' is-selected' : ''}`}
                aria-pressed={rolePreset === r.id} onClick={() => setRolePreset(r.id)}>
                {isEn ? r.en : r.zh}
              </button>
            ))}
          </div>
          {rolePreset === 'other' && <Input aria-label={isEn ? 'Custom role' : '自定义职位'} maxLength={40}
            placeholder={isEn ? 'Enter your role or focus area…' : '填写你的职业或关注领域…'}
            value={customRole} onChange={e => setCustomRole(e.target.value)} />}
        </section>

        <section className="onboarding-group">
          <h2>{isEn ? '2. Preferred AI tone' : '2. 喜欢的 AI 回答语气'}</h2>
          <div className="onboarding-pills">
            {tones.map(item => (
              <button key={item.id} type="button" className={`onboarding-pill${tone === item.id ? ' is-selected' : ''}`}
                aria-pressed={tone === item.id} onClick={() => setTone(item.id)}>
                {isEn ? item.en : item.zh}
              </button>
            ))}
          </div>
        </section>

        <section className="onboarding-group">
          <h2>{isEn ? '3. Answer depth & detail' : '3. 回答深度与详细程度'}</h2>
          <div className="onboarding-pills">
            {depths.map(item => (
              <button key={item.id} type="button" className={`onboarding-pill${depth === item.id ? ' is-selected' : ''}`}
                aria-pressed={depth === item.id} onClick={() => setDepth(item.id)}>
                {isEn ? item.en : item.zh}
              </button>
            ))}
          </div>
        </section>

        <div className="onboarding-footer">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void completeOnboarding()}>
            {isEn ? 'Skip onboarding' : '跳过引导'}
          </Button>
          <Button type="button" variant="primary" disabled={busy} onClick={() => void savePreferencesAndContinue()}>
            {isEn ? 'Next: Table Tutorial' : '下一步：体验表格教学'}
          </Button>
        </div>
      </div> : <div className="onboarding-step">
        <div className="tutorial-actions">
          <Button type="button" variant={tableStage === 'idle' ? 'primary' : 'soft'} onClick={triggerCreateTable}>
            {isEn ? '1. "Create a weekly project progress table"' : '1. 点击体验：「帮我创建一个本周项目进度表」'}
          </Button>
          <Button type="button" variant={tableStage === 'created' ? 'primary' : 'soft'} disabled={tableStage === 'idle'} onClick={triggerEditTable}>
            {isEn ? '2. "Add Priority column & mark row 2 Done"' : '2. 点击体验：「新增优先级列，并将第 2 行改为已完成」'}
          </Button>
        </div>

        <div className="tutorial-stage" role="region" aria-label={isEn ? 'Interactive table demo' : '交互式表格演示'}>
          {tableStage === 'idle' ? <div className="tutorial-placeholder">
            <p className="muted">{isEn ? 'Click step 1 above to watch AskPane generate a structured table.' : '点击上方第 1 步按钮，观看 AskPane 流式生成结构化进度表。'}</p>
          </div> : <div className="table-scroll tutorial-table-wrap">
            <table className="tutorial-table">
              <thead>
                <tr>
                  <th>{isEn ? 'Task' : '任务'}</th>
                  <th>{isEn ? 'Owner' : '负责人'}</th>
                  {tableStage === 'edited' && <th className={highlightCol ? 'is-flash' : ''}>{isEn ? 'Priority' : '优先级'}</th>}
                  <th>{isEn ? 'Progress' : '进度'}</th>
                  <th>{isEn ? 'Status (click to toggle)' : '状态（点单元格可编辑）'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <tr key={row.task} className={`tutorial-row${highlightRow === idx ? ' is-flash' : ''}`} style={{ animationDelay: `${idx * 90}ms` }}>
                    <td>{row.task}</td>
                    <td>{row.owner}</td>
                    {tableStage === 'edited' && <td className={highlightCol ? 'is-flash' : ''}><Badge>{row.priority}</Badge></td>}
                    <td>{row.progress}</td>
                    <td>
                      <button type="button" className="tutorial-cell-btn" onClick={() => toggleRowStatus(idx)}>
                        {row.status}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
        </div>

        <div className="onboarding-footer">
          <div className="module-row-inline">
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setStep(1)}>
              {isEn ? 'Back' : '上一步'}
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => void completeOnboarding()}>
              {isEn ? 'Skip onboarding' : '跳过引导'}
            </Button>
          </div>
          <Button type="button" variant="primary" disabled={busy} onClick={() => void completeOnboarding()}>
            {isEn ? 'Start Using AskPane' : '开始使用 AskPane'}
          </Button>
        </div>
      </div>}
    </div>
  </div>
}

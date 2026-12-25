// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../src/design/i18n'
import { SplashScreen } from '../src/components/splash'
import { LoginScreen, OnboardingScreen } from '../src/components/auth-onboarding'
import { emptyAuthSnapshot } from '../src/state/auth'

afterEach(() => {
  cleanup()
  globalThis.localStorage?.clear()
  vi.clearAllMocks()
})

describe('1.2.0-rc.2 Batch 2 Splash, Dual-Mode Login & Onboarding', () => {
  it('renders cold-start Splash logo + cursive AskPane SVG wordmark and allows skipping', () => {
    const onDone = vi.fn()
    render(<I18nProvider language="zh-CN">
      <SplashScreen dark={false} reduced={false} onDone={onDone} />
    </I18nProvider>)
    expect(screen.getByRole('img', { name: 'AskPane' })).toBeTruthy()
    expect(document.querySelectorAll('.splash-stroke').length).toBeGreaterThanOrEqual(4)
    fireEvent.click(screen.getByRole('button', { name: '跳过' }))
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('places Forgot Password bottom-left and Sign Up bottom-right under password, and supports Register + Forgot + API Login', async () => {
    const onSignedIn = vi.fn()
    const onSnapshot = vi.fn()
    render(<I18nProvider language="zh-CN">
      <LoginScreen dark={false} snapshot={emptyAuthSnapshot(false)} onSignedIn={onSignedIn} onSnapshot={onSnapshot} />
    </I18nProvider>)

    // Verify exact bottom-left / bottom-right link order beneath password field
    const linksRow = document.querySelector('.auth-password-links')!
    const buttons = Array.from(linksRow.querySelectorAll('button')).map(b => b.textContent)
    expect(buttons).toEqual(['忘记密码', '注册'])

    // Open Forgot Password -> Get Code -> Reset Password
    fireEvent.click(screen.getByRole('button', { name: '忘记密码' }))
    fireEvent.change(screen.getByLabelText('要找回的账号'), { target: { value: 'alice@example.org' } })
    fireEvent.click(screen.getByRole('button', { name: '获取校验码' }))
    await screen.findByText('628491')
    fireEvent.change(screen.getByLabelText('一次性重置校验码'), { target: { value: '628491' } })
    fireEvent.change(screen.getByLabelText('注册时的安全恢复口令'), { target: { value: 'my-phrase' } })
    fireEvent.change(screen.getByLabelText('新密码'), { target: { value: 'NewSecret123!' } })
    fireEvent.click(screen.getByRole('button', { name: '重置密码' }))
    await screen.findByText('密码已重置，请使用新密码登录。')

    // Switch to API Login and enter without an API key
    fireEvent.click(screen.getByRole('radio', { name: 'API 登录' }))
    fireEvent.change(screen.getByLabelText('用户名称'), { target: { value: '小明' } })
    fireEvent.click(screen.getByRole('button', { name: '先进入软件，稍后在设置中配置 API Key' }))
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledOnce())
    expect(onSignedIn.mock.calls[0][0].profile.nickname).toBe('小明')
    expect(onSignedIn.mock.calls[0][0].profile.mode).toBe('api')
  })

  it('runs unified 2-step onboarding: preferences + interactive spreadsheet create & edit tutorial', async () => {
    const snap = emptyAuthSnapshot(false)
    snap.profile.logged_in = true
    snap.profile.nickname = '小明'
    const onFinished = vi.fn()
    render(<I18nProvider language="zh-CN">
      <OnboardingScreen snapshot={snap} onFinished={onFinished} />
    </I18nProvider>)

    // Step 1: pick role, tone, depth
    fireEvent.click(screen.getByRole('button', { name: '数据分析' }))
    fireEvent.click(screen.getByRole('button', { name: '简洁直接' }))
    fireEvent.click(screen.getByRole('button', { name: '深度详尽' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步：体验表格教学' }))

    // Step 2: create table -> edit table -> toggle cell -> finish
    const createBtn = await screen.findByRole('button', { name: /帮我创建一个本周项目进度表/ })
    fireEvent.click(createBtn)
    expect(screen.getByText('多厂商流式接口联调')).toBeTruthy()
    expect(screen.queryByText('优先级')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /新增优先级列/ }))
    expect(screen.getByText('优先级')).toBeTruthy()
    expect(screen.getByText('最高')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '开始使用 AskPane' }))
    await waitFor(() => expect(onFinished).toHaveBeenCalledOnce())
    expect(onFinished.mock.calls[0][0].profile.onboarding_completed).toBe(true)
    expect(onFinished.mock.calls[0][0].profile.role).toBe('analyst')
    expect(onFinished.mock.calls[0][0].profile.tone).toBe('concise')
    expect(onFinished.mock.calls[0][0].profile.depth).toBe('deep')
  })
})

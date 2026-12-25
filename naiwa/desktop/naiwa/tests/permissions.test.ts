import { expect, it } from 'vitest'
import capabilities from '../src-tauri/capabilities/main-window.json'
import capture from '../src-tauri/capabilities/capture-overlay.json'
import config from '../src-tauri/tauri.conf.json'

it('authorizes only the app window and its explicitly listed operations', () => {
  expect(config.app.security.capabilities).toEqual(['main-window', 'capture-overlay'])
  expect(capabilities.windows).toEqual(['main'])
  expect([...capabilities.permissions].sort()).toEqual([
    'allow-appearance-preferences', 'allow-auth-manage', 'allow-profile-avatar', 'allow-chat-personalization', 'allow-voice', 'allow-official-browser', 'allow-attachment-manage', 'allow-chat-history', 'allow-memory-manage', 'allow-projects-manage', 'allow-plugins-manage', 'allow-skills-manage', 'allow-schedules-manage', 'allow-extensions-manage', 'allow-local-computer-run', 'allow-local-computer-decide', 'allow-local-computer-cancel', 'allow-cloud-workspace-manage', 'allow-cloud-workspace-run', 'allow-cloud-workspace-cancel', 'allow-ai-settings', 'allow-ai-cancel', 'allow-ai-save-key', 'allow-ai-start', 'allow-ai-status', 'allow-pet-demo', 'allow-window-options',
    'allow-login-start', 'allow-window-policy', 'allow-window-opacity', 'allow-window-theme-icon', 'allow-shortcut-bindings',
    'allow-screenshot-control', 'allow-screenshot-pixels', 'core:event:allow-listen', 'core:event:allow-unlisten', 'core:window:allow-close', 'core:window:allow-is-maximized',
    'core:window:allow-minimize', 'core:window:allow-start-dragging',
    'core:window:allow-start-resize-dragging', 'core:window:allow-toggle-maximize',
  ].sort())
  expect(capabilities).not.toHaveProperty('remote')
  expect(capture.windows).toEqual(['capture'])
  expect(capture.permissions).toEqual(['allow-screenshot-control', 'allow-screenshot-pixels'])
  expect(capture).not.toHaveProperty('remote')
})

it('uses local production assets with no devtools or external connection directive', () => {
  const directives = new Map(config.app.security.csp.split(';').map(entry => {
    const [name, ...values] = entry.trim().split(' ')
    return [name, values]
  }))
  expect(directives.get('default-src')).toEqual(["'none'"])
  expect(directives.get('script-src')).toEqual(["'self'"])
  expect(directives.get('connect-src')).toEqual(['ipc:', 'http://ipc.localhost'])
  expect(directives.get('img-src')).toEqual(["'self'", 'data:', 'blob:'])
  expect(directives.get('frame-src')).toEqual(["'none'"])
  expect(config.build.frontendDist).toBe('../dist')
  expect(config.app.windows.every(window => !window.devtools)).toBe(true)
})

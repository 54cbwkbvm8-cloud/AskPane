// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../src/design/i18n'
import { WorkspaceModule } from '../src/pages/workspace-modules'
import { manageExtensions } from '../src/state/extensions'

vi.mock('@tauri-apps/api/core', async original => ({
  ...await original<typeof import('@tauri-apps/api/core')>(),
  invoke: vi.fn(),
  isTauri: () => false,
}))

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  vi.clearAllMocks()
})

describe('Stage 3 live Extensions, built-in scoped tools, and MCP servers', () => {
  it('persists built-in tool switches, MCP server configuration, and renders live Extensions view', async () => {
    const added = await manageExtensions({
      kind: 'add_mcp_server',
      name: 'Docs MCP',
      executable: '/usr/local/bin/docs-mcp',
      args: ['--stdio'],
      allow_write_tools: false,
    })
    expect(added.kind === 'snapshot' && added.snapshot.mcp.servers.length).toBe(1)

    render(
      <I18nProvider language="zh-CN">
        <WorkspaceModule page="extensions" />
      </I18nProvider>
    )
    expect(await screen.findByText('Docs MCP')).toBeTruthy()
    expect(screen.getByText('受控文件系统工具')).toBeTruthy()
    expect(screen.getByText('Git 仓库上下文工具（只读）')).toBeTruthy()
    expect(screen.getByText('Windows 本机 OCR')).toBeTruthy()
    expect(screen.getByText('工具调用审计记录')).toBeTruthy()

    const fsSwitch = screen.getByRole('switch', { name: '受控文件系统工具' })
    expect(fsSwitch.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(fsSwitch)
    await waitFor(() => expect(fsSwitch.getAttribute('aria-checked')).toBe('false'))
  })
})

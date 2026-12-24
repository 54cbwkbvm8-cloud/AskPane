// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CloudAgentPanel, LocalAgentPanel } from '../src/components/agent-cards'
import { I18nProvider } from '../src/design/i18n'
import { emptyCloudSnapshot, manageCloudWorkspace } from '../src/state/agent'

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

describe('Stage 4 Local Computer approval cards & Cloud Computer streaming UI', () => {
  it('renders Local Computer step cards and enforces explicit Approve/Reject actions on writes', () => {
    const onApprove = vi.fn()
    render(
      <I18nProvider language="zh-CN">
        <LocalAgentPanel
          authorizedRoot="C:\Work\demo"
          running
          steps={[
            { key: 's1', step: 1, tool: 'fs_list_dir', read_only: true, target: '.', summary: 'list', status: 'ok', duration_ms: 9, output_preview: '["main.rs"]' },
          ]}
          pendingApproval={{
            approval_id: 'appr-1',
            step: 2,
            action_kind: 'file_write',
            tool: 'fs_write_file',
            target: 'C:\\Work\\demo\\notes.txt',
            detail: '--- a/notes.txt\n+++ b/notes.txt\n+verified\n',
          }}
          onApprove={onApprove}
        />
      </I18nProvider>
    )
    expect(screen.getByText(/操作确认/)).toBeTruthy()
    expect(screen.getByText(/\+verified/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '批准执行' }))
    expect(onApprove).toHaveBeenCalledWith('appr-1', true)
    fireEvent.click(screen.getByRole('button', { name: '拒绝' }))
    expect(onApprove).toHaveBeenCalledWith('appr-1', false)

    // Expanding read-only step reveals bounded output preview
    fireEvent.click(screen.getByRole('button', { name: /fs_list_dir/ }))
    expect(screen.getByText('["main.rs"]')).toBeTruthy()
  })

  it('shows Cloud Computer setup card when unconfigured, then streams logs and artifacts when configured', async () => {
    const onOpenSettings = vi.fn()
    const onRunCommand = vi.fn()
    const onDownloadArtifact = vi.fn()

    const { rerender } = render(
      <I18nProvider language="zh-CN">
        <CloudAgentPanel
          snapshot={emptyCloudSnapshot()}
          running={false}
          logs={[]}
          sessionId={null}
          artifacts={[]}
          onOpenSettings={onOpenSettings}
          onRunCommand={onRunCommand}
          onCancel={vi.fn()}
          onDownloadArtifact={onDownloadArtifact}
        />
      </I18nProvider>
    )
    expect(screen.getByText('尚未配置自托管云端沙箱')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '配置云端沙箱' }))
    expect(onOpenSettings).toHaveBeenCalledOnce()

    await expect(manageCloudWorkspace({ kind: 'save_config', endpoint: 'http://insecure.org', timeout_seconds: 30 })).rejects.toBe('bad_input')
    await manageCloudWorkspace({ kind: 'save_config', endpoint: 'https://sandbox.python.org', timeout_seconds: 30 })
    const saved = await manageCloudWorkspace({ kind: 'save_token', token: 'synthetic-token' })
    expect(saved.kind).toBe('snapshot')
    if (saved.kind !== 'snapshot') return

    rerender(
      <I18nProvider language="zh-CN">
        <CloudAgentPanel
          snapshot={saved.snapshot}
          running={false}
          logs={['CLOUD_STEP_1\n', 'CLOUD_STEP_2\n']}
          sessionId="sess-abc"
          artifacts={[{ name: 'report.txt', size_bytes: 20 }]}
          onOpenSettings={onOpenSettings}
          onRunCommand={onRunCommand}
          onCancel={vi.fn()}
          onDownloadArtifact={onDownloadArtifact}
        />
      </I18nProvider>
    )
    expect(screen.getByText(/CLOUD_STEP_1/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /report\.txt/ }))
    expect(onDownloadArtifact).toHaveBeenCalledWith('sess-abc', 'report.txt')
  })
})

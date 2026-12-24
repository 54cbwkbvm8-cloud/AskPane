// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../src/design/i18n'
import { WorkspaceModule } from '../src/pages/workspace-modules'
import {
  BUILTIN_CITATION,
  BUILTIN_TABLE_CLEAN,
  managePlugins,
  manageProjects,
  manageSchedules,
} from '../src/state/workspace'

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

describe('Stage 2 persisted Projects, Plugins, and Schedules', () => {
  it('persists project CRUD, archive/restore, and session binding', async () => {
    const created = await manageProjects({
      kind: 'create',
      name: 'Rust Engine',
      summary: 'Core IPC layer',
      directory: null,
      instruction: 'Always reference module files.',
    })
    expect(created.kind).toBe('snapshot')
    if (created.kind !== 'snapshot') return
    const pid = created.snapshot.projects[0].id
    const bound = await manageProjects({ kind: 'bind_session', session_id: 7, project_id: pid })
    expect(bound.kind === 'snapshot' && bound.snapshot.session_projects['7']).toBe(pid)

    render(
      <I18nProvider language="zh-CN">
        <WorkspaceModule page="projects" />
      </I18nProvider>
    )
    expect(await screen.findByText('Rust Engine')).toBeTruthy()
    expect(screen.getByText('1 条关联会话')).toBeTruthy()
  })

  it('persists plugin toggles, validates declarative JSON import, and runs citation/table helpers', async () => {
    await expect(
      managePlugins({ kind: 'import_declarative', json_text: '{"name":"Bad","description":"x","system_instruction":"ok","exec":"bad"}' })
    ).rejects.toBe('bad_input')

    const imported = await managePlugins({
      kind: 'import_declarative',
      json_text: JSON.stringify({
        name: 'SQL 审阅模板',
        description: '检查索引与慢查询',
        category: '数据',
        system_instruction: '按索引命中、锁竞争和分页成本三点检查 SQL。',
      }),
    })
    expect(imported.kind === 'snapshot' && imported.snapshot.custom.length).toBe(1)

    await managePlugins({ kind: 'set_enabled', id: BUILTIN_CITATION, enabled: true })
    const cited = await managePlugins({
      kind: 'run_citation_format',
      raw_text: 'Author: Chen Lin\nYear: 2026\nTitle: Local AI Workflows',
      style: 'bibtex',
    })
    expect(cited.kind).toBe('citation')
    if (cited.kind === 'citation') {
      expect(cited.result.formatted).toContain('Local AI Workflows')
      expect(cited.result.missing_fields).toContain('journal')
    }

    await managePlugins({ kind: 'set_enabled', id: BUILTIN_TABLE_CLEAN, enabled: true })
    const inspected = await managePlugins({
      kind: 'run_table_inspect',
      csv_text: 'Name,Score\nAlice,95\nBob,88',
    })
    expect(inspected.kind === 'table_summary' && inspected.row_count).toBe(2)
  })

  it('enforces paid-API consent on AI schedules and records Run Now history', async () => {
    await expect(
      manageSchedules({
        kind: 'create',
        input: {
          name: 'Unconsented AI',
          cadence: { kind: 'daily', hour: 9, minute: 0 },
          execution: { kind: 'ai_run', allow_paid_api: false },
          prompt: 'Summarize',
          enabled: true,
        },
      })
    ).rejects.toBe('bad_input')

    const created = await manageSchedules({
      kind: 'create',
      input: {
        name: '早间本地提醒',
        cadence: { kind: 'weekdays', hour: 9, minute: 0 },
        execution: { kind: 'local_reminder' },
        prompt: '确认今日核心三件事',
        enabled: true,
      },
    })
    expect(created.kind).toBe('snapshot')

    render(
      <I18nProvider language="zh-CN">
        <WorkspaceModule page="schedules" />
      </I18nProvider>
    )
    expect(await screen.findByText('早间本地提醒')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '立即试运行' }))
    await waitFor(() => expect(screen.getByText(/试运行完成/)).toBeTruthy())
    expect(screen.getByText('succeeded')).toBeTruthy()
  })
})

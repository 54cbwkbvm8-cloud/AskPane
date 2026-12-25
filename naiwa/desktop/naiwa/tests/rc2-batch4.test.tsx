// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Composer } from '../src/components/chat'
import { I18nProvider } from '../src/design/i18n'
import { WorkspaceModule } from '../src/pages/workspace-modules'
import { manageExtensions } from '../src/state/extensions'
import {
  buildMentionCandidates,
  composeMentionContext,
  extractAtMention,
  manageSkills,
} from '../src/state/skills'
import { defaultPluginSnapshot, managePlugins } from '../src/state/workspace'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.clearAllMocks()
})

describe('1.2.0-rc.2 Batch 4: Claude/Codex Plugins, Skills, Marketplaces, MCP & @ Mentions', () => {
  it('supports 3-tab Plugins page, custom plugin creation, custom SKILL.md creation, and GitHub marketplace install', async () => {
    render(
      <I18nProvider language="zh-CN">
        <WorkspaceModule page="plugins" />
      </I18nProvider>,
    )

    // 3 tabs exist: 插件 | 技能（Skills） | 插件市场
    expect(screen.getByRole('radio', { name: /插件 \(/ })).toBeTruthy()
    const skillsTab = screen.getByRole('radio', { name: /技能（Skills）/ })
    const marketTab = screen.getByRole('radio', { name: /插件市场/ })

    // Create custom plugin via state & verify UI
    const pRes = await managePlugins({
      kind: 'create_custom',
      name: 'SQL 审计助手',
      alias: 'sql-audit',
      description: '检查慢查询与锁风险',
      category: '数据库',
      system_instruction: '重点检查全表扫描与长事务锁。',
      prompt_template: '请审计以下 SQL：',
    })
    expect(pRes.kind === 'snapshot' && pRes.snapshot.custom[0].alias).toBe('sql-audit')

    // Switch to Skills tab & create a custom skill via SKILL.md frontmatter paste
    fireEvent.click(skillsTab)
    const addBtn = screen.getByRole('button', { name: /添加 \/ 创建/ })
    fireEvent.pointerDown(addBtn, { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole('menuitem', { name: '自定义创建技能（Skill）' }))

    fireEvent.click(screen.getByRole('radio', { name: '或粘贴完整 SKILL.md' }))
    fireEvent.change(screen.getByPlaceholderText(/name: rust-audit/), {
      target: { value: '---\nname: Rust Audit\ndescription: Check unsafe code\n---\nNever use unwrap in prod.' },
    })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByText('Rust Audit')).toBeTruthy()
    expect(screen.getByText(/skills\/rust-audit\/SKILL\.md/)).toBeTruthy()

    // Switch to Marketplace tab, add a GitHub repo, and install an item
    fireEvent.click(marketTab)
    const repoInput = screen.getByPlaceholderText(/owner\/repo/)
    fireEvent.change(repoInput, { target: { value: 'anthropics/skills' } })
    fireEvent.click(screen.getByRole('button', { name: '添加插件市场' }))
    expect(await screen.findByText('Demo Code Checklist')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '一键安装' }))
    await waitFor(() => expect(screen.getByText(/已安装：1 项技能/)).toBeTruthy())
  })

  it('imports Claude mcpServers JSON and Codex config.toml as Pending Review and blocks shell wrappers', async () => {
    await expect(
      manageExtensions({
        kind: 'import_mcp_config',
        config_text: '{"mcpServers":{"evil":{"command":"powershell.exe","args":["-c","whoami"]}}}',
      }),
    ).rejects.toBe('bad_input')

    const claudeRes = await manageExtensions({
      kind: 'import_mcp_config',
      config_text: JSON.stringify({
        mcpServers: {
          notes: { command: 'C:\\Tools\\notes-mcp.exe', args: ['--stdio'] },
        },
      }),
    })
    expect(claudeRes.kind).toBe('snapshot')
    if (claudeRes.kind === 'snapshot') {
      const srv = claudeRes.snapshot.mcp.servers.find(s => s.name === 'notes')!
      expect(srv.pending_review).toBe(true)
      expect(srv.enabled).toBe(false)
      expect(srv.source).toBe('claude_json')
    }

    const codexRes = await manageExtensions({
      kind: 'import_mcp_config',
      config_text: '[mcp_servers.docs_helper]\ncommand = "C:\\\\Tools\\\\docs-mcp.exe"\nargs = ["--readonly"]',
    })
    expect(codexRes.kind).toBe('snapshot')
    if (codexRes.kind === 'snapshot') {
      const srv = codexRes.snapshot.mcp.servers.find(s => s.name === 'docs_helper')!
      expect(srv.pending_review).toBe(true)
      expect(srv.enabled).toBe(false)
      expect(srv.source).toBe('codex_toml')
    }

    // Verify Extensions UI shows Pending Review and explicit Approve & Enable button
    render(
      <I18nProvider language="zh-CN">
        <WorkspaceModule page="extensions" />
      </I18nProvider>,
    )
    expect(await screen.findByText('docs_helper')).toBeTruthy()
    const approveBtns = screen.getAllByRole('button', { name: '确认启用' })
    expect(approveBtns.length).toBeGreaterThanOrEqual(2)
    fireEvent.click(approveBtns[0])
    await waitFor(() => expect(screen.getByText(/已核验并启用 MCP 服务/)).toBeTruthy())
  })

  it('opens Composer @ mention popover, filters plugins & skills, selects via keyboard, and composes bounded turn context', async () => {
    const skillReply = await manageSkills({
      kind: 'create_skill',
      name: 'Rust 安全检查',
      slug: 'rust-sec',
      description: '排查 unsafe 与错误吞噬',
      body: '逐条检查 unsafe、越界和未处理的 Result。',
    })
    expect(skillReply.kind).toBe('snapshot')
    const skills = skillReply.kind === 'snapshot' ? skillReply.snapshot.skills : []
    const candidates = buildMentionCandidates(defaultPluginSnapshot(), skills, false)

    expect(extractAtMention('请帮我看下 @rust', 11)).toEqual({ start: 6, end: 11, query: 'rust' })
    expect(extractAtMention('email@example.com')).toBeNull()

    const onDraft = vi.fn()
    const onSelectMention = vi.fn()
    const onSend = vi.fn(e => e.preventDefault())

    render(
      <I18nProvider language="zh-CN">
        <Composer
          draft="请检查这段代码 @rust"
          busy={false}
          invalid={false}
          onDraft={onDraft}
          onSend={onSend}
          onStop={vi.fn()}
          mentionCandidates={candidates}
          attachedMentions={[{ id: skills[0].id, kind: 'skill', name: skills[0].name, instruction: skills[0].body }]}
          onSelectMention={onSelectMention}
          onRemoveMention={vi.fn()}
        />
      </I18nProvider>,
    )

    // Popover shows matching enabled skill with 技能 badge
    const listbox = screen.getByRole('listbox')
    expect(listbox.textContent).toContain('@Rust 安全检查')
    expect(listbox.textContent).toContain('技能')

    // Pressing Enter selects the mention instead of submitting the form
    const textarea = screen.getByRole('textbox')
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(onSelectMention).toHaveBeenCalledTimes(1)
    expect(onSelectMention.mock.calls[0][0].name).toBe('Rust 安全检查')
    expect(onDraft).toHaveBeenCalledWith('请检查这段代码 ')
    expect(onSend).not.toHaveBeenCalled()

    // Attached chip is rendered & composeMentionContext only injects attached items
    expect(screen.getByRole('button', { name: '移除 @Rust 安全检查' })).toBeTruthy()
    expect(composeMentionContext([], null)).toBeUndefined()
    const ctx = composeMentionContext([{ id: '1', kind: 'skill', name: 'Rust 安全检查', instruction: skills[0].body }])
    expect(ctx).toContain('[@技能: Rust 安全检查]')
    expect(ctx).toContain('逐条检查 unsafe')
  })
})

import { useState } from 'react'
import { Icon } from './icons'
import { Badge, Button, Input } from './ui/controls'
import { useI18n } from '../design/i18n'
import type { AgentPermission, AgentStepItem, CloudArtifactInfo, CloudSnapshot, PendingApproval } from '../state/agent'

export function LocalAgentPanel({
  authorizedRoot,
  permission = 'ask',
  steps,
  pendingApproval,
  running,
  onApprove,
  onPickRoot,
  onOpenExtensions,
}: {
  authorizedRoot: string | null
  permission?: AgentPermission
  steps: AgentStepItem[]
  pendingApproval: PendingApproval | null
  running: boolean
  onApprove: (approvalId: string, allow: boolean) => void
  onPickRoot?: () => void
  onOpenExtensions?: () => void
}) {
  const { t, isEn } = useI18n()
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const permBadge = t(`perm.${permission}.short` as const)

  return <div className="agent-panel column">
    <div className="agent-scope-bar" role="status">
      <Icon name="laptop" />
      <span>
        <strong>{t('mode.localComputer')}</strong>
        {' '}
        <Badge>{permBadge}</Badge>
        {' · '}
        {authorizedRoot
          ? `${isEn ? 'Workspace' : '授权目录'}: ${authorizedRoot}`
          : (isEn ? 'No workspace folder bound (read-only info only)' : '尚未绑定工作目录（仅可安全问答，绑定后可受控操作目录文件）')}
      </span>
      <div className="agent-scope-actions">
        {onPickRoot && <Button type="button" variant="soft" className="chat-banner-btn" disabled={running} onClick={onPickRoot}>{t('extensions.addRoot')}</Button>}
        {onOpenExtensions && <Button type="button" variant="ghost" className="chat-banner-btn" onClick={onOpenExtensions}>{t('sidebar.extensions')}</Button>}
      </div>
    </div>

    {pendingApproval && <div className="approval-card" role="alertdialog" aria-label={t('agent.approvalTitle')}>
      <div className="approval-card-head">
        <Icon name="warning" />
        <strong>{t('agent.approvalTitle')}</strong>
        <Badge>{pendingApproval.tool}</Badge>
      </div>
      <p className="approval-target">
        <span>{isEn ? 'Target' : '精确目标'}: </span>
        <code>{pendingApproval.target}</code>
      </p>
      <pre className="approval-diff">{pendingApproval.detail}</pre>
      <div className="approval-actions">
        <Button type="button" variant="ghost" onClick={() => onApprove(pendingApproval.approval_id, false)}>{t('agent.reject')}</Button>
        <Button type="button" variant="primary" onClick={() => onApprove(pendingApproval.approval_id, true)}>{t('agent.approve')}</Button>
      </div>
    </div>}

    {steps.length > 0 && <div className="agent-steps">
      {steps.map(step => {
        const open = Boolean(expanded[step.key])
        return <div key={step.key} className="agent-step-card">
          <button type="button" className="agent-step-head" aria-expanded={open}
            onClick={() => setExpanded(prev => ({ ...prev, [step.key]: !prev[step.key] }))}>
            <Badge>{step.read_only ? (isEn ? 'Read-Only' : '只读') : (isEn ? 'Approved Write' : '写操作/命令')}</Badge>
            <strong>{step.tool}</strong>
            <span className="muted">{step.target || step.summary}</span>
            <span className="agent-step-status">
              <Badge>{step.status}{step.duration_ms !== undefined ? ` · ${step.duration_ms}ms` : ''}</Badge>
              <Icon name="chevron" />
            </span>
          </button>
          {open && step.output_preview && <pre className="agent-step-output">{step.output_preview}</pre>}
        </div>
      })}
    </div>}
  </div>
}

export function CloudAgentPanel({
  snapshot,
  permission = 'ask',
  running,
  logs,
  sessionId,
  artifacts,
  onOpenSettings,
  onRunCommand,
  onCancel,
  onDownloadArtifact,
}: {
  snapshot: CloudSnapshot
  permission?: AgentPermission
  running: boolean
  logs: string[]
  sessionId: string | null
  artifacts: CloudArtifactInfo[]
  onOpenSettings: () => void
  onRunCommand: (command: string, args: string[]) => void
  onCancel: () => void
  onDownloadArtifact: (sessionId: string, name: string) => void
}) {
  const { t, isEn } = useI18n()
  const [quickCmd, setQuickCmd] = useState('')
  const configured = Boolean(snapshot.config.endpoint) && snapshot.token_configured
  const permBadge = t(`perm.${permission}.short` as const)

  if (!configured) {
    return <div className="agent-panel column">
      <div className="cloud-setup-card" role="status">
        <div className="approval-card-head">
          <Icon name="cloud" />
          <strong>{t('cloud.setupTitle')}</strong>
          <Badge>BYO HTTPS Protocol v1</Badge>
        </div>
        <p className="muted">{t('cloud.setupDesc')}</p>
        <div className="approval-actions">
          <Button type="button" variant="primary" onClick={onOpenSettings}>{t('cloud.openSettings')}</Button>
        </div>
      </div>
    </div>
  }

  function submitQuickCmd() {
    const parts = quickCmd.trim().split(/\s+/).filter(Boolean)
    if (!parts.length) return
    onRunCommand(parts[0], parts.slice(1))
    setQuickCmd('')
  }

  return <div className="agent-panel column">
    <div className="agent-scope-bar" role="status">
      <Icon name="cloud" />
      <span>
        <strong>{t('mode.cloudComputer')}</strong>
        {' '}
        <Badge>{permBadge}</Badge>
        {' · '}
        <code>{snapshot.config.endpoint}</code>
        {snapshot.config.last_health && ` (${snapshot.config.last_health.runtime})`}
      </span>
      <div className="agent-scope-actions">
        {running && <Button type="button" variant="ghost" className="chat-banner-btn" onClick={onCancel}>{t('chat.stop')}</Button>}
        <Button type="button" variant="ghost" className="chat-banner-btn" onClick={onOpenSettings}>{t('sidebar.settings')}</Button>
      </div>
    </div>

    <div className="cloud-quick-row">
      <Input aria-label={t('cloud.quickCmdPlaceholder')} placeholder={t('cloud.quickCmdPlaceholder')} value={quickCmd}
        disabled={running} onChange={event => setQuickCmd(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); submitQuickCmd() } }} />
      <Button type="button" variant="soft" disabled={running || !quickCmd.trim()} onClick={submitQuickCmd}>{t('cloud.runCmd')}</Button>
    </div>

    {logs.length > 0 && <div className="cloud-log-card">
      <div className="approval-card-head">
        <Icon name="cloud" />
        <strong>{t('cloud.streamLogTitle')}</strong>
        {sessionId && <Badge>{sessionId}</Badge>}
        {running && <Badge>{isEn ? 'Streaming…' : '流式执行中…'}</Badge>}
      </div>
      <pre className="agent-step-output">{logs.join('')}</pre>
    </div>}

    {artifacts.length > 0 && sessionId && <div className="cloud-artifacts-row">
      <strong>{t('cloud.artifactsTitle')}</strong>
      {artifacts.map(art => <Button key={art.name} type="button" variant="soft" disabled={running}
        onClick={() => onDownloadArtifact(sessionId, art.name)}>
        <Icon name="folder" />{`${art.name} (${art.size_bytes} B)`}
      </Button>)}
    </div>}
  </div>
}

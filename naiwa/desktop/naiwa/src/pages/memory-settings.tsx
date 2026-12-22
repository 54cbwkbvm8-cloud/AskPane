import { useMemo, useState, type FormEvent } from 'react'
import { Icon } from '../components/icons'
import { SettingsRow, SettingsSection } from '../components/layout'
import { Badge, Button, IconButton, SearchInput, Switch, Textarea } from '../components/ui/controls'
import { AlertDialog, Dialog } from '../components/ui/surfaces'
import { useI18n } from '../design/i18n'
import { safeMessage } from '../desktop/api'
import {
  isSensitiveMemory,
  MAX_MEMORY_CHARS,
  MAX_MEMORY_ENTRIES,
  normalizeMemoryText,
  type MemoryAction,
  type MemoryCategory,
  type MemoryEntry,
  type MemorySnapshot,
} from '../state/memory'

const categories: MemoryCategory[] = ['preference', 'background', 'project', 'other']

type Props = {
  snapshot: MemorySnapshot
  onAction: (action: MemoryAction) => Promise<MemorySnapshot>
}

export function MemorySettings({ snapshot, onAction }: Props) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | MemoryCategory>('all')
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')
  const [editor, setEditor] = useState<{ mode: 'add' | 'edit'; id?: string; content: string; category: MemoryCategory; pinned: boolean } | null>(null)

  const categoryLabel = (cat: MemoryCategory) => t(`memory.cat.${cat}` as const)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return snapshot.items.filter(item => {
      if (filter !== 'all' && item.category !== filter) return false
      if (q && !item.content.toLowerCase().includes(q)) return false
      return true
    })
  }, [snapshot.items, query, filter])

  async function run(action: MemoryAction, successNotice = '') {
    setWorking(true)
    setNotice('')
    try {
      await onAction(action)
      if (successNotice) setNotice(successNotice)
      return true
    } catch (error) {
      setNotice(safeMessage(error))
      return false
    } finally {
      setWorking(false)
    }
  }

  async function submitEditor(event: FormEvent) {
    event.preventDefault()
    if (!editor) return
    const clean = normalizeMemoryText(editor.content)
    const charCount = Array.from(clean).length
    if (!clean || charCount > MAX_MEMORY_CHARS) return
    if (isSensitiveMemory(clean)) {
      setNotice(safeMessage('memory_sensitive'))
      return
    }
    const ok = editor.mode === 'add'
      ? await run({ kind: 'add', content: clean, category: editor.category, pinned: editor.pinned }, t('memory.savedNotice'))
      : await run({ kind: 'update', id: editor.id!, content: clean, category: editor.category, pinned: editor.pinned }, t('memory.savedNotice'))
    if (ok) setEditor(null)
  }

  const editorLen = editor ? Array.from(normalizeMemoryText(editor.content)).length : 0

  return <>
    <SettingsSection title={t('memory.sectionPolicy')}>
      <SettingsRow id="memory-enable-label" title={t('memory.enableTitle')} description={t('memory.enableDesc')}>
        <Switch aria-labelledby="memory-enable-label" checked={snapshot.enabled} disabled={working}
          onCheckedChange={enabled => void run({ kind: 'set_enabled', enabled })} />
      </SettingsRow>
      <SettingsRow title={t('memory.title')} description={t('memory.budgetLabel', { count: snapshot.items.length })}>
        <Badge>{`${snapshot.items.length} / ${MAX_MEMORY_ENTRIES}`}</Badge>
      </SettingsRow>
    </SettingsSection>

    <SettingsSection title={t('memory.sectionList')}>
      <div className="memory-toolbar">
        <SearchInput aria-label={t('memory.searchPlaceholder')} placeholder={t('memory.searchPlaceholder')}
          value={query} onChange={event => setQuery(event.target.value)} />
        <div className="memory-toolbar-actions">
          <Button variant="primary" disabled={working || snapshot.items.length >= MAX_MEMORY_ENTRIES}
            onClick={() => { setNotice(''); setEditor({ mode: 'add', content: '', category: 'preference', pinned: false }) }}>
            <Icon name="plus" />{t('memory.addButton')}
          </Button>
          <AlertDialog title={t('memory.clearConfirmTitle')} description={t('memory.clearConfirmDesc')}
            confirm={t('memory.clearConfirmOk')}
            trigger={<Button disabled={working || snapshot.items.length === 0}>{t('memory.clearAll')}</Button>}
            onConfirm={() => void run({ kind: 'clear' }, t('memory.clearedNotice'))} />
        </div>
      </div>

      <div className="memory-filters" role="group" aria-label={t('memory.categoryLabel')}>
        <Button variant={filter === 'all' ? 'soft' : 'ghost'} className="memory-filter-chip" onClick={() => setFilter('all')}>{t('memory.catAll')}</Button>
        {categories.map(cat => <Button key={cat} variant={filter === cat ? 'soft' : 'ghost'} className="memory-filter-chip"
          onClick={() => setFilter(cat)}>{categoryLabel(cat)}</Button>)}
      </div>

      {filtered.length === 0 ? <p className="muted memory-empty">{snapshot.items.length === 0 ? t('memory.empty') : t('memory.noMatch')}</p> : (
        <ul className="memory-list">
          {filtered.map((item: MemoryEntry) => <li key={item.id} className="memory-item" data-pinned={item.pinned || undefined}>
            <div className="memory-item-body">
              <div className="memory-item-meta">
                <Badge>{categoryLabel(item.category)}</Badge>
                {item.pinned && <Badge>{t('memory.pinned')}</Badge>}
              </div>
              <p className="memory-item-text">{item.content}</p>
            </div>
            <div className="memory-item-actions">
              <IconButton aria-label={item.pinned ? t('memory.unpin') : t('memory.pin')} title={item.pinned ? t('memory.unpin') : t('memory.pin')}
                disabled={working} onClick={() => void run({ kind: 'update', id: item.id, content: item.content, category: item.category, pinned: !item.pinned })}>
                <Icon name="pin" />
              </IconButton>
              <IconButton aria-label={t('common.edit')} title={t('common.edit')} disabled={working}
                onClick={() => { setNotice(''); setEditor({ mode: 'edit', id: item.id, content: item.content, category: item.category, pinned: item.pinned }) }}>
                <Icon name="edit" />
              </IconButton>
              <IconButton aria-label={t('common.delete')} title={t('common.delete')} disabled={working}
                onClick={() => void run({ kind: 'delete', id: item.id }, t('memory.deletedNotice'))}>
                <Icon name="trash" />
              </IconButton>
            </div>
          </li>)}
        </ul>
      )}
    </SettingsSection>

    {notice && <p className="setting-notice" role="status">{notice}</p>}

    {editor && <Dialog open title={editor.mode === 'add' ? t('memory.addButton') : t('common.edit')}
      description={t('dialog.saveMemoryDesc')}
      onOpenChange={open => { if (!open) setEditor(null) }}
      actions={<>
        <Button type="button" onClick={() => setEditor(null)}>{t('common.cancel')}</Button>
        <Button type="button" variant="primary" disabled={working || editorLen === 0 || editorLen > MAX_MEMORY_CHARS}
          onClick={event => void submitEditor(event)}>{t('dialog.saveMemoryConfirm')}</Button>
      </>}>
      <form className="memory-editor-form" onSubmit={event => void submitEditor(event)}>
        <label className="memory-field">
          <span>{t('memory.contentLabel')}</span>
          <Textarea aria-label={t('memory.contentLabel')} rows={3} maxLength={MAX_MEMORY_CHARS}
            placeholder={t('memory.contentPlaceholder')} value={editor.content}
            onChange={event => setEditor(current => current && { ...current, content: event.target.value })} />
          <small className="muted">{t('memory.charCount', { count: editorLen })}</small>
        </label>
        <div className="memory-editor-row">
          <label className="memory-field">
            <span>{t('memory.categoryLabel')}</span>
            <select className="ui-field" aria-label={t('memory.categoryLabel')} value={editor.category}
              onChange={event => setEditor(current => current && { ...current, category: event.target.value as MemoryCategory })}>
              {categories.map(cat => <option key={cat} value={cat}>{categoryLabel(cat)}</option>)}
            </select>
          </label>
          <label className="memory-pin-toggle">
            <Switch aria-label={t('memory.pin')} checked={editor.pinned}
              onCheckedChange={pinned => setEditor(current => current && { ...current, pinned })} />
            <span>{t('memory.pin')}</span>
          </label>
        </div>
      </form>
    </Dialog>}
  </>
}

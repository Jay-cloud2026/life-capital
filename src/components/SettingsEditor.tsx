import { useId, useState, type ReactNode } from 'react'

export function SettingsEditor({ title, summary, children, startOpen = false }: {
  title: string
  summary: ReactNode
  children: ReactNode
  startOpen?: boolean
}) {
  const [editing, setEditing] = useState(startOpen)
  const id = useId()
  return <section className="panel editor-panel settings-editor">
    <div className="inline-heading">
      <h2>{title}</h2>
      <button type="button" className="button secondary" aria-expanded={editing} aria-controls={id}
        onClick={() => setEditing(!editing)}>{editing ? '설정 완료' : '설정 수정'}</button>
    </div>
    <div className="settings-summary">{summary}</div>
    <div id={id} hidden={!editing}>
      {editing && <><h3 className="settings-basic-title">기본 설정</h3>{children}</>}
    </div>
  </section>
}

export function AdvancedSettings({ children, label, startOpen }: { children: ReactNode; label?: string; startOpen?: boolean }) {
  return <details className="advanced settings-advanced" open={startOpen}>
    <summary>{label ? `상세 설정 · ${label}` : '상세 설정'}</summary>
    <div className="settings-advanced-body">{children}</div>
  </details>
}

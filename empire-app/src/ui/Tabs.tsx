import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'

export interface Tab<T extends string> {
  id: T
  label: ReactNode
  /** The one number worth seeing without opening the tab. */
  value: string
  tone?: string
}

/** One hovering panel whose contents switch with the tabs along its top. Every area uses this. */
export function TabPanel<T extends string>({ name, tabs, at, go, children, style }: {
  name: string
  tabs: Tab<T>[]
  at: T
  go: (id: T) => void
  children: ReactNode
  style?: CSSProperties
}) {
  const i = tabs.findIndex((t) => t.id === at)
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const next = tabs[(i + step + tabs.length) % tabs.length]
    go(next.id)
    document.getElementById(`${name}-${next.id}`)?.focus()
  }
  return (
    <section className="panel rise" style={style}>
      <div className="tabs" role="tablist" onKeyDown={keys} style={{ '--n': tabs.length, '--at': i } as CSSProperties}>
        {tabs.map((t) => (
          <button key={t.id} id={`${name}-${t.id}`} role="tab" aria-selected={t.id === at} aria-controls={`${name}-panel`} tabIndex={t.id === at ? 0 : -1} onClick={() => go(t.id)}>
            <span>{t.label}</span>
            <b data-tone={t.tone}>{t.value}</b>
          </button>
        ))}
      </div>
      <div className="tabbody" id={`${name}-panel`} role="tabpanel" aria-labelledby={`${name}-${at}`} key={at}>{children}</div>
    </section>
  )
}

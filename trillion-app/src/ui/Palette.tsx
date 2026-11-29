import { useEffect, useMemo, useRef, useState } from 'react'
import type { TabId } from './assistant'
import { matchItems, type PaletteItem } from './palette'

export interface PaletteAction extends PaletteItem {
  run: () => void
}

/** Ctrl/Cmd+K command menu: jump to any screen, run an action, or ask Trillion anything. */
export function Palette({ open, onClose, actions, onAsk }: { open: boolean; onClose: () => void; actions: PaletteAction[]; onAsk: (q: string) => void }) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useMemo(() => {
    const m = matchItems(actions, q)
    return q.trim() ? [...m, { id: 'ask', label: `Ask Trillion: “${q.trim()}”`, hint: 'Voice assistant', run: () => onAsk(q.trim()) }] : m
  }, [actions, q, onAsk])

  useEffect(() => {
    if (open) {
      setQ('')
      setSel(0)
      setTimeout(() => input.current?.focus(), 10)
    }
  }, [open])
  useEffect(() => setSel(0), [q])

  if (!open) return null
  const pick = (a: PaletteAction | undefined) => {
    if (!a) return
    onClose()
    a.run()
  }
  return (
    <div className="palette-backdrop" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command menu" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Go to a screen, run an action, or ask Trillion…"
          aria-label="Command"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') (e.preventDefault(), setSel((s) => Math.min(list.length - 1, s + 1)))
            else if (e.key === 'ArrowUp') (e.preventDefault(), setSel((s) => Math.max(0, s - 1)))
            else if (e.key === 'Enter') (e.preventDefault(), pick(list[sel]))
            else if (e.key === 'Escape') (e.preventDefault(), onClose())
          }}
        />
        <ul role="listbox" aria-label="Results">
          {list.map((a, i) => (
            <li key={a.id} role="option" aria-selected={i === sel}>
              <button type="button" onMouseEnter={() => setSel(i)} onClick={() => pick(a)}>
                <span>{a.label}</span>
                {a.hint && <span className="tiny faint">{a.hint}</span>}
              </button>
            </li>
          ))}
          {!list.length && <li className="small muted" style={{ padding: '12px 14px' }}>Nothing matches.</li>}
        </ul>
        <p className="tiny faint palette-foot">↑↓ to choose · Enter to run · Esc to close · Number keys 1–8 switch screens</p>
      </div>
    </div>
  )
}

export type { TabId }

import { X } from '@phosphor-icons/react'
import { useEffect, useRef, type FormEvent, type ReactNode } from 'react'

/** A sheet over the page: centred on a laptop, from the bottom on a phone. */
export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const touched = useRef(false)
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    // On a phone the keyboard stays down until a field is tapped.
    d.querySelector<HTMLElement>(matchMedia('(pointer: fine)').matches ? '[data-first]' : 'h2')?.focus()
  }, [])
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onInput={() => (touched.current = true)}
      // A tap outside closes it, unless something was typed.
      onPointerDown={(e) => e.target === ref.current && !touched.current && close()}
    >
      <div>
        <header>
          <h2 tabIndex={-1}>{title}</h2>
          <button type="button" className="icon" aria-label="Close" onClick={close}><X size={20} weight="bold" /></button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

/** A number field that keeps what was typed, so "1." does not jump while typing 1.5. */
export function NumberField({ label, unit, value, set, first, placeholder }: { label: string; unit: string; value: string; set: (v: string) => void; first?: boolean; placeholder?: string }) {
  return (
    <label className="field number">
      <span>{label}</span>
      <div>
        <input inputMode="decimal" autoComplete="off" value={value} placeholder={placeholder} data-first={first} onFocus={(e) => e.target.select()} onChange={(e) => set(e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))} />
        <i>{unit}</i>
      </div>
    </label>
  )
}

export const submit = (f: () => void) => (e: FormEvent) => {
  e.preventDefault()
  f()
}

import { createContext, useCallback, useContext, useMemo, useReducer, useState, type ReactNode } from 'react'
import type { Draft } from './quickAdd'
import type { Data, ManualItem, Meal } from './types'

export type Action =
  | { type: 'water'; ml: number }
  | { type: 'eat'; id: string; meal: Meal; at: number }
  | { type: 'uneat'; id: string }
  | { type: 'tick'; item: ManualItem }
  | { type: 'addEvent'; id: string; draft: Draft }
  | { type: 'removeEvent'; id: string }

export function reduce(d: Data, a: Action): Data {
  const today = d.today
  switch (a.type) {
    case 'water': return { ...d, today: { ...today, waterMl: Math.max(0, today.waterMl + a.ml) } }
    case 'eat': return { ...d, today: { ...today, food: [...today.food, { ...a.meal, id: a.id, at: a.at }] } }
    case 'uneat': return { ...d, today: { ...today, food: today.food.filter((f) => f.id !== a.id) } }
    case 'tick': return { ...d, today: { ...today, ticks: { ...today.ticks, [a.item]: !today.ticks[a.item] } } }
    case 'addEvent': return { ...d, events: [...d.events, { ...a.draft, id: a.id }] }
    case 'removeEvent': return { ...d, events: d.events.filter((e) => e.id !== a.id) }
  }
}

export interface Note {
  id: number
  text: string
  undo?: Action
}

interface Store {
  data: Data
  act: (a: Action) => void
  note: Note | null
  /** A short message at the bottom, with Undo when there is something to take back. */
  say: (text: string, undo?: Action) => void
  hush: () => void
}

const Ctx = createContext<Store | null>(null)
export const newId = () => crypto.randomUUID()

export function StoreProvider({ initial, children }: { initial: Data; children: ReactNode }) {
  const [data, act] = useReducer(reduce, initial)
  const [note, setNote] = useState<Note | null>(null)
  const say = useCallback((text: string, undo?: Action) => setNote({ id: Date.now(), text, undo }), [])
  const hush = useCallback(() => setNote(null), [])
  const value = useMemo(() => ({ data, act, note, say, hush }), [data, note, say, hush])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore(): Store {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore needs a StoreProvider')
  return s
}

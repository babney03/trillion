import { useSyncExternalStore } from 'react'
import type { CalEvent, Day, FoodEntry, Meal } from '../data/types'

/** What lies over the page: one short message, and one sheet at a time. */
export type SheetAsk =
  | { kind: 'event'; event?: CalEvent; day: Day }
  | { kind: 'scan' | 'type'; day: Day }
  | { kind: 'food'; day: Day; food: FoodEntry }
  | { kind: 'meal'; meal?: Meal }
  | { kind: 'settings' }
interface Shell {
  note: { id: number; text: string; undo?: () => void } | null
  sheet: SheetAsk | null
}
let now: Shell = { note: null, sheet: null }
const hear = new Set<() => void>()
const set = (s: Partial<Shell>) => {
  now = { ...now, ...s }
  for (const f of hear) f()
}
let n = 0
export const say = (text: string, undo?: () => void) => set({ note: { id: ++n, text, undo } })
export const hush = () => now.note && set({ note: null })
export const ask = (sheet: SheetAsk | null) => set({ sheet })
export const useShell = () => useSyncExternalStore((f) => (hear.add(f), () => void hear.delete(f)), () => now)

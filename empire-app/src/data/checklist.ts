import type { AutoItem, DayLog, FoodEntry, Goals, Macros, ManualItem } from './types'

export const MACROS = ['kcal', 'protein', 'carbs', 'fat', 'sugar'] as const

export function totals(food: FoodEntry[]): Macros {
  const t: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0, sugar: 0 }
  for (const f of food) for (const k of MACROS) t[k] += f[k]
  return t
}

export interface CheckItem {
  id: ManualItem | AutoItem
  label: string
  done: boolean
  /** Ticks itself from what was logged. */
  auto: boolean
  /** How far along, 0 to 1, for the items that tick themselves. */
  part?: number
  detail?: string
}

const n = (x: number) => Math.round(x).toLocaleString('en-CA')
export const litres = (ml: number) => (ml / 1000).toFixed(2).replace(/0$/, '').replace(/\.0$/, '')

/** Within 5% of the calorie goal counts as reaching it. */
export const reachedKcal = (kcal: number, goal: number) => kcal >= goal * 0.95

export function checklist(log: DayLog, goals: Goals): CheckItem[] {
  const t = totals(log.food)
  const hand = (id: ManualItem, label: string): CheckItem => ({ id, label, auto: false, done: !!log.ticks[id] })
  return [
    { id: 'kcal', label: 'Calorie goal', auto: true, done: reachedKcal(t.kcal, goals.kcal), part: Math.min(1, t.kcal / goals.kcal), detail: `${n(t.kcal)} of ${n(goals.kcal)}` },
    { id: 'protein', label: 'Protein goal', auto: true, done: t.protein >= goals.protein, part: Math.min(1, t.protein / goals.protein), detail: `${n(t.protein)} of ${n(goals.protein)} g` },
    { id: 'water', label: 'Water goal', auto: true, done: log.waterMl >= goals.waterMl, part: Math.min(1, log.waterMl / goals.waterMl), detail: `${litres(log.waterMl)} of ${litres(goals.waterMl)} L` },
    hand('gym', 'Gym'),
    hand('study', 'Study trading'),
    hand('read', 'Read for 20 minutes'),
    hand('sleep', 'Sleep 8 hours'),
    hand('stretch', 'Stretch'),
    hand('meditate', 'Meditate'),
    hand('journal', 'Journal'),
  ]
}

/** Days in a row an item was done, counting back from today. Today only breaks the run once it is over. */
export function streak(done: (daysAgo: number) => boolean, max = 400): number {
  let n = done(0) ? 1 : 0
  for (let i = 1; i < max && done(i); i++) n++
  return n
}

/** Numbers for an amount of a packaged food. */
export function portion(per100: Macros, grams: number): Macros {
  const f = (x: number) => Math.round(x * grams) / 100
  return { kcal: Math.round(f(per100.kcal)), protein: Math.round(f(per100.protein) * 10) / 10, carbs: Math.round(f(per100.carbs) * 10) / 10, fat: Math.round(f(per100.fat) * 10) / 10, sugar: Math.round(f(per100.sugar) * 10) / 10 }
}

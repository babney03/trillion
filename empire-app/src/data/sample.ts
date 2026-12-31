import { addDays, dateOf } from './dates'
import type { Data, Day, DayResult } from './types'

/** Made-up data for the preview and the tests. Nothing here is real. */
export function sample(today: Day): Data {
  const ev = (id: string, n: number, title: string, start: number | undefined, mins: number, kind: Data['events'][number]['kind']) => ({
    id, day: addDays(today, n), title, kind, ...(start !== undefined ? { start, end: start + mins } : {}),
  })
  const pnl = [180, -95, 240, 0, 120, -60, 310]
  const results: DayResult[] = []
  for (let n = 0, i = 0; results.length < 5; n--) {
    const day = addDays(today, n)
    const wd = dateOf(day).getDay()
    if (wd === 0 || wd === 6) continue
    const v = pnl[(i++ + 2) % pnl.length]
    results.unshift({ day, pnl: v, trades: v ? 1 : 0 })
  }
  return {
    goals: { kcal: 2600, protein: 180, carbs: 280, fat: 80, sugar: 50, waterMl: 3000 },
    meals: [
      { id: 'm1', name: 'Chicken and rice', kcal: 620, protein: 52, carbs: 70, fat: 13, sugar: 3 },
      { id: 'm2', name: 'Protein shake', kcal: 280, protein: 40, carbs: 18, fat: 5, sugar: 7 },
      { id: 'm3', name: 'Eggs and toast', kcal: 430, protein: 27, carbs: 32, fat: 21, sugar: 4 },
      { id: 'm4', name: 'Yogurt bowl', kcal: 340, protein: 26, carbs: 42, fat: 7, sugar: 19 },
      { id: 'm5', name: 'Steak and potatoes', kcal: 710, protein: 55, carbs: 58, fat: 28, sugar: 4 },
    ],
    events: [
      ev('e1', 0, 'Market open', 390, 150, 'trading'),
      ev('e2', 0, 'Gym', 660, 75, 'health'),
      ev('e3', 0, 'Lumber Boys job', 810, 120, 'business'),
      ev('e4', 0, 'Study trading', 1080, 90, 'trading'),
      ev('e5', 0, 'Read and meditate', 1260, 40, 'health'),
      ev('e6', 1, 'Gym', 600, 75, 'health'),
      ev('e7', 1, 'Send Lumber Boys quote', 780, 30, 'business'),
      ev('e8', 2, 'Weekly trading review', 1020, 60, 'trading'),
      ev('e9', 4, 'Rent due', undefined, 0, 'personal'),
    ],
    today: {
      waterMl: 1750,
      food: [
        { id: 'f1', name: 'Eggs and toast', at: 560, kcal: 430, protein: 27, carbs: 32, fat: 21, sugar: 4 },
        { id: 'f2', name: 'Protein shake', at: 745, kcal: 280, protein: 40, carbs: 18, fat: 5, sugar: 7 },
        { id: 'f3', name: 'Chicken and rice', at: 790, kcal: 620, protein: 52, carbs: 70, fat: 13, sugar: 3 },
      ],
      ticks: { gym: true, sleep: true, stretch: true },
      journaled: false,
    },
    results,
  }
}

import { isDate } from './model'

/** Long term (months to years), short term (this week or month), daily (ticked off each day). */
export type Horizon = 'long' | 'short' | 'daily'

export interface Goal {
  id: string
  horizon: Horizon
  text: string
  /** Why it matters, in your own words. */
  why?: string
  /** Target date, YYYY-MM-DD (long and short term). */
  by?: string
  /** How far along, 0 to 100 (long and short term). */
  progress?: number
  /** When a long or short term goal was marked achieved. */
  doneAt?: number
  /** A daily goal for one day only; without it the goal repeats every day. */
  date?: string
  createdAt: number
  updatedAt: number
}

/** Ticks of daily goals, by day: date -> goal ids done that day. */
export type GoalTicks = Record<string, string[]>

export const HORIZONS: { id: Horizon; label: string; hint: string }[] = [
  { id: 'long', label: 'Long term', hint: 'Where you want your trading to be in months or years.' },
  { id: 'short', label: 'Short term', hint: 'What you are working on this week or this month.' },
  { id: 'daily', label: 'Daily', hint: 'What you do every trading day. Tick them off as you go.' },
]

const MAX_GOALS = 200

const text = (x: unknown, max: number): string | undefined => {
  if (typeof x !== 'string') return undefined
  const t = x.replace(/\s+/g, ' ').trim().slice(0, max)
  return t || undefined
}

/** Validate a goal from a form or the network. Returns an error message when unusable. */
export function cleanGoal(x: any, now: number): Goal | string {
  if (!x || typeof x !== 'object') return 'That goal is empty.'
  const horizon: Horizon | undefined = x.horizon === 'long' || x.horizon === 'short' || x.horizon === 'daily' ? x.horizon : undefined
  if (!horizon) return 'Pick long term, short term or daily.'
  const t = text(x.text, 200)
  if (!t) return 'Write the goal first.'
  const id = typeof x.id === 'string' && /^[\w-]{1,40}$/.test(x.id) ? x.id : `g${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const g: Goal = { id, horizon, text: t, createdAt: Number.isFinite(x.createdAt) ? x.createdAt : now, updatedAt: now }
  const why = text(x.why, 400)
  if (why) g.why = why
  if (horizon === 'daily') {
    if (isDate(x.date)) g.date = x.date
  } else {
    if (isDate(x.by)) g.by = x.by
    const p = Number(x.progress)
    if (Number.isFinite(p) && p > 0) g.progress = Math.min(100, Math.round(p))
    if (Number.isFinite(x.doneAt) && x.doneAt > 0) g.doneAt = x.doneAt
  }
  return g
}

/** Add or replace a goal; keeps the original creation time. */
export function upsertGoal(goals: Goal[], g: Goal): Goal[] | string {
  const i = goals.findIndex((x) => x.id === g.id)
  if (i < 0 && goals.length >= MAX_GOALS) return `Up to ${MAX_GOALS} goals.`
  const next = goals.slice()
  if (i >= 0) next[i] = { ...g, createdAt: goals[i].createdAt }
  else next.push(g)
  return next
}

/** Mark a daily goal done or not done on a day. */
export function tick(ticks: GoalTicks, date: string, id: string, done: boolean): GoalTicks {
  const day = new Set(ticks[date] ?? [])
  if (done) day.add(id)
  else day.delete(id)
  const next = { ...ticks }
  if (day.size) next[date] = [...day]
  else delete next[date]
  // Keep a year of history.
  const keys = Object.keys(next).sort()
  for (const k of keys.slice(0, Math.max(0, keys.length - 400))) delete next[k]
  return next
}

const endOfDay = (date: string) => Date.parse(`${date}T23:59:59`)

/** The daily goals that apply on a day: the repeating ones that existed by then, and that day's one-offs. */
export function dailyFor(goals: Goal[], date: string): Goal[] {
  return goals.filter((g) => g.horizon === 'daily' && (g.date ? g.date === date : g.createdAt <= endOfDay(date)))
}

export interface DayScore {
  done: number
  total: number
}

export function dayScore(goals: Goal[], ticks: GoalTicks, date: string): DayScore {
  const list = dailyFor(goals, date)
  const set = new Set(ticks[date] ?? [])
  return { done: list.filter((g) => set.has(g.id)).length, total: list.length }
}

const prevDay = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/**
 * Days in a row with every daily goal ticked, counting back from today.
 * Today still open doesn't break it: the streak then counts from yesterday.
 * Days with no daily goals (before you had any) end it.
 */
export function streak(goals: Goal[], ticks: GoalTicks, today: string): number {
  let d = today
  const t = dayScore(goals, ticks, d)
  if (!(t.total && t.done === t.total)) d = prevDay(d)
  let n = 0
  for (let i = 0; i < 400; i++) {
    const s = dayScore(goals, ticks, d)
    if (!s.total || s.done < s.total) break
    n++
    d = prevDay(d)
  }
  return n
}

/** Days until a target date (negative when past). */
export function daysLeft(by: string, today: string): number {
  return Math.round((Date.parse(`${by}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000)
}

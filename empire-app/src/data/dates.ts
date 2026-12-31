import type { Day } from './types'

const p2 = (n: number) => String(n).padStart(2, '0')

/** Local calendar day. Never toISOString, which would be the day in London. */
export const dayOf = (d: Date): Day => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`

export function dateOf(day: Day): Date {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(day: Day, n: number): Day {
  const d = dateOf(day)
  d.setDate(d.getDate() + n)
  return dayOf(d)
}

export const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes()

/** 1110 -> "6:30 pm" */
export function clock(min: number): string {
  const m = ((min % 1440) + 1440) % 1440
  const h = Math.floor(m / 60)
  return `${h % 12 || 12}:${p2(m % 60)} ${h < 12 ? 'am' : 'pm'}`
}

export function span(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ') || '0 min'
}

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-CA', o)
const WEEKDAY = fmt({ weekday: 'long' })
const SHORT = fmt({ weekday: 'short' })
const MONTH = fmt({ month: 'long' })
const MON = fmt({ month: 'short' })

export const weekday = (day: Day) => WEEKDAY.format(dateOf(day))
export const weekdayShort = (day: Day) => SHORT.format(dateOf(day)).replace('.', '')
export const longDate = (day: Day) => `${weekday(day)}, ${MONTH.format(dateOf(day))} ${dateOf(day).getDate()}`
export const shortDate = (day: Day) => `${weekdayShort(day)} ${MON.format(dateOf(day)).replace('.', '')} ${dateOf(day).getDate()}`

export function dayName(day: Day, today: Day): string {
  if (day === today) return 'Today'
  if (day === addDays(today, 1)) return 'Tomorrow'
  return shortDate(day)
}

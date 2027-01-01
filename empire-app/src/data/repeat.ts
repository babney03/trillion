import { addDays, dateOf } from './dates'
import type { CalEvent, Day } from './types'

/** Does an event, repeating or not, fall on this day? */
export function occursOn(e: CalEvent, day: Day): boolean {
  if (day === e.day) return !e.skip?.includes(day)
  if (!e.repeat || day < e.day || (e.until && day > e.until) || e.skip?.includes(day)) return false
  const d = dateOf(day), s = dateOf(e.day)
  switch (e.repeat) {
    case 'day': return true
    case 'weekday': return d.getDay() > 0 && d.getDay() < 6
    case 'week': return d.getDay() === s.getDay()
    // The 31st falls on the last day of a shorter month.
    case 'month': return d.getDate() === Math.min(s.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())
    case 'year': return d.getMonth() === s.getMonth() && d.getDate() === s.getDate()
  }
}

/** The day's events in order: all-day ones first, then by time. */
export const on = (events: CalEvent[], day: Day) =>
  events.filter((e) => occursOn(e, day)).sort((a, b) => (a.start ?? -1) - (b.start ?? -1) || a.title.localeCompare(b.title))

/** The day a repeating event is next due, for lists of what is coming up. */
export function upcoming(events: CalEvent[], from: Day, days: number): { day: Day; list: CalEvent[] }[] {
  return Array.from({ length: days }, (_, i) => addDays(from, i)).map((day) => ({ day, list: on(events, day) })).filter((x) => x.list.length)
}

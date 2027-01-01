import { addDays, clock, dateOf, span } from '../src/data/dates'
import { occursOn } from '../src/data/repeat'
import type { CalEvent, Day } from '../src/data/types'
import type { Message } from './push'

/** All-day events remind at 9 in the morning. */
const MORNING = 540
/** How late a reminder may still go out, in minutes: covers a missed run without bringing up old news. */
const LATE = 15

const zones = new Map<string, Intl.DateTimeFormat>()
/** The owner's own date and time, as their devices last reported their time zone. */
export function localNow(now: number, tz: string): { day: Day; min: number } {
  let f = zones.get(tz)
  if (!f) zones.set(tz, (f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })))
  const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) }
}

/**
 * Minutes to add when this server's idea of a zone differs from the owner's own device. Zone rules change
 * (British Columbia stopped changing its clocks in 2026) and a server can learn about it later than a phone.
 */
export function clockFix(now: number, tz: string, device: string): number {
  const a = localNow(now, tz)
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{1,4})$/.exec(device)
  if (!m) return 0
  const diff = Math.round((dateOf(m[1]).getTime() - dateOf(a.day).getTime()) / 86_400_000) * 1440 + Number(m[2]) - a.min
  const near = Math.round(diff / 30) * 30
  return Math.abs(near) <= 120 && Math.abs(diff - near) <= 2 ? near : 0
}

/** The reminders due at this moment. The key is the same for one reminder however often this runs. */
export function due(events: CalEvent[], at: { day: Day; min: number }): { key: string; message: Message }[] {
  const out: { key: string; message: Message }[] = []
  for (const e of events) {
    if (e.remind === null || e.remind === undefined) continue
    const start = e.start ?? MORNING
    for (let n = 0; n <= 1 + Math.floor((e.remind + LATE) / 1440); n++) {
      const day = addDays(at.day, n)
      if (!occursOn(e, day)) continue
      const left = n * 1440 + start - at.min
      if (left > e.remind || left < e.remind - LATE || left < -5) continue
      const when = e.start === undefined ? (n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : dateOf(day).toDateString().slice(0, 10)) : `${n === 1 ? 'Tomorrow at' : n > 1 ? `${dateOf(day).toDateString().slice(0, 10)} at` : 'At'} ${clock(start)}`
      const soon = e.start === undefined || left > 180 ? '' : left <= 0 ? ', now' : `, in ${span(left)}`
      out.push({ key: `remind:${e.id}:${day}:${start}:${e.remind}`, message: { title: e.title, body: when + soon, tag: `${e.id}:${day}`, url: `/#calendar-${day}` } })
    }
  }
  return out
}

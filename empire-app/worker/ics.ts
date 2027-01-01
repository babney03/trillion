import { addDays } from '../src/data/dates'
import type { CalEvent } from '../src/data/types'

const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n')
const at = (day: string, min: number) => {
  const d = addDays(day, Math.floor(min / 1440))
  const m = min % 1440
  return `${d.replace(/-/g, '')}T${String(Math.floor(m / 60)).padStart(2, '0')}${String(m % 60).padStart(2, '0')}00`
}
const RULE = { day: 'FREQ=DAILY', weekday: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', week: 'FREQ=WEEKLY', month: 'FREQ=MONTHLY', year: 'FREQ=YEARLY' }
/** Lines over 75 bytes are folded, never through the middle of a character. */
function fold(line: string): string {
  const out: string[] = []
  let cur = '', size = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (size + n > 73) {
      out.push(cur)
      cur = ' '
      size = 1
    }
    cur += ch
    size += n
  }
  return [...out, cur].join('\r\n')
}

/** The schedule as a calendar feed. Times have no zone on purpose: 6 pm shows as 6 pm wherever the phone is. */
export function toIcs(events: (CalEvent & { updatedAt: number })[]): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Empire//Schedule//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Empire', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H']
  for (const e of events) {
    const all = e.start === undefined
    const stamp = new Date(e.updatedAt).toISOString().replace(/[-:]|\.\d+/g, '')
    const ymd = (d: string) => d.replace(/-/g, '')
    // A rule for the 29th to 31st skips short months in calendars, so name the last day as well.
    const dom = Number(e.day.slice(8))
    const rule = e.repeat && (e.repeat === 'month' && dom > 28 ? `FREQ=MONTHLY;BYMONTHDAY=${Array.from({ length: dom - 27 }, (_, i) => 28 + i).join(',')};BYSETPOS=-1` : RULE[e.repeat])
    lines.push(
      'BEGIN:VEVENT', `UID:${e.id}@empire`, `DTSTAMP:${stamp}`, `SUMMARY:${esc(e.title)}`,
      ...(all ? [`DTSTART;VALUE=DATE:${ymd(e.day)}`, `DTEND;VALUE=DATE:${ymd(addDays(e.day, 1))}`] : [`DTSTART:${at(e.day, e.start!)}`, `DTEND:${at(e.day, e.end!)}`]),
      ...(rule ? [`RRULE:${rule}${e.until ? `;UNTIL=${ymd(e.until)}${all ? '' : 'T235959'}` : ''}`] : []),
      ...(e.skip ?? []).map((d) => (all ? `EXDATE;VALUE=DATE:${ymd(d)}` : `EXDATE:${at(d, e.start!)}`)),
      ...(e.note ? [`DESCRIPTION:${esc(e.note)}`] : []),
      'END:VEVENT',
    )
  }
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n')
}

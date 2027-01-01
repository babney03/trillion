import { addDays, dateOf, dayOf, minutesOf } from './dates'
import type { CalEvent, EventKind, Repeat } from './types'

/** Reads one line such as "gym tomorrow 6pm", "study every weekday 7pm" or "dentist jan 5 at 2:30pm for 45 min". */
export type Draft = Omit<CalEvent, 'id' | 'remind'> & { remind?: number }

const MIN_PER = (unit: string) => (/^h/i.test(unit) ? 60 : /^d/i.test(unit) ? 1440 : 1)

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAY_RE = '(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)'
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'

const KINDS: [EventKind, RegExp][] = [
  ['trading', /\b(trad(e|es|ing)|market|charts?|backtest)\b/i],
  ['health', /\b(gym|work ?out|run|stretch(ing)?|meditat(e|ion)|sleep|doctor|dentist|physio|swim|hike)\b/i],
  ['business', /\b(lumber|quote|client|customer|invoice|deliver(y)?|job|keelson|website|call with)\b/i],
]
export const kindOf = (title: string): EventKind => KINDS.find(([, re]) => re.test(title))?.[0] ?? 'personal'

/** Hour as written plus am/pm. Without either, 1 to 7 means the afternoon and 8 to 12 means as written. */
function toMinutes(h: number, m: number, ap: string | undefined, guess = true): number | null {
  if (m > 59 || h > 23 || (ap && (h < 1 || h > 12))) return null
  if (ap) return ((h % 12) + (ap.startsWith('p') ? 12 : 0)) * 60 + m
  return (guess && h >= 1 && h <= 7 ? h + 12 : h) * 60 + m
}

export function parseQuickAdd(input: string, now: Date): Draft | null {
  let s = ` ${input.replace(/\s+/g, ' ').trim()} `
  const today = dayOf(now)
  /** Takes the first match out of the line. */
  const take = (re: RegExp) => {
    const m = re.exec(s)
    if (m) s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`
    return m
  }
  let m: RegExpExecArray | null

  let remind: number | undefined
  if ((m = take(/\b(?:and )?remind(?:er)?(?: me)? (\d+) ?(mins?|minutes?|h|hrs?|hours?|days?)(?: before| early)?\b/i))) remind = Math.min(10_080, Number(m[1]) * MIN_PER(m[2]))

  let repeat: Repeat | undefined
  if (take(/\b(?:every ?day|daily|each day)\b/i)) repeat = 'day'
  else if (take(/\b(?:every |on )?weekdays?\b/i)) repeat = 'weekday'
  else if (take(/\b(?:every month|monthly)\b/i)) repeat = 'month'
  else if (take(/\b(?:every year|yearly)\b/i)) repeat = 'year'
  else if (take(/\b(?:every week|weekly)\b/i)) repeat = 'week'
  else if (take(new RegExp(`\\bevery (?=${DAY_RE}s?\\b)`, 'i'))) repeat = 'week'

  let length: number | undefined
  if ((m = take(/\b(?:for )?(\d+(?:\.\d+)?) ?(h|hrs?|hours?|m|mins?|minutes?)\b(?: long)?/i))) length = Math.round(Number(m[1]) * MIN_PER(m[2]))

  let day: string | undefined
  if ((m = take(/\b(?:on )?(\d{4})-(\d{2})-(\d{2})\b/i))) day = `${m[1]}-${m[2]}-${m[3]}`
  else if ((m = take(/\bday after tomorrow\b/i))) day = addDays(today, 2)
  else if ((m = take(/\b(?:tomorrow|tmrw|tmr)\b/i))) day = addDays(today, 1)
  else if ((m = take(/\bin (\d{1,3}) days?\b/i))) day = addDays(today, Number(m[1]))
  else if ((m = take(/\btoday\b/i))) day = today
  else {
    const a = take(new RegExp(`\\b(?:on )?${MONTH_RE}\\.? (\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i'))
    const b = a ? null : take(new RegExp(`\\b(?:on )?(\\d{1,2})(?:st|nd|rd|th)? (?:of )?${MONTH_RE}\\b`, 'i'))
    if (a || b) {
      const mon = MONTHS.indexOf((a ? a[1] : b![2]).slice(0, 3).toLowerCase())
      const dom = Number(a ? a[2] : b![1])
      let d = new Date(now.getFullYear(), mon, dom)
      if (d.getMonth() !== mon) return null
      if (dayOf(d) < today) d = new Date(now.getFullYear() + 1, mon, dom)
      day = dayOf(d)
    } else if ((m = take(new RegExp(`\\b(?:on )?(next |this )?${DAY_RE}s?\\b`, 'i')))) {
      const ahead = (DAYS.indexOf(m[2].slice(0, 3).toLowerCase()) - now.getDay() + 7) % 7
      day = addDays(today, ahead === 0 && /next/i.test(m[1] ?? '') ? 7 : ahead)
    }
  }
  const tonight = !!take(/\b(?:tonight|this evening)\b/i)
  if (tonight) day ??= today
  if (day && Number.isNaN(dateOf(day).getTime())) return null

  let start: number | null = null
  let end: number | null = null
  const range = take(/\b(?:at |from )?(\d{1,2})(?::(\d{2}))? ?(am|pm)? ?(?:-|–|to|until) ?(\d{1,2})(?::(\d{2}))? ?(am|pm)?\b/i)
  if (range) {
    const [, h1, m1, a1, h2, m2, a2] = range
    end = toMinutes(Number(h2), Number(m2 ?? 0), (a2 ?? undefined)?.toLowerCase())
    start = toMinutes(Number(h1), Number(m1 ?? 0), (a1 ?? a2)?.toLowerCase())
    if (start === null || end === null) return null
    // "11-1pm" starts in the morning; "9 to 11" with no am or pm stays in one half of the day.
    if (!a1 && a2 && start >= end) start -= 720
    if (!a2 && end <= start) end += 720
    if (end <= start) end += 1440
    if (start < 0) start += 1440
  } else if ((m = take(/\b(?:at )?(\d{1,2})(?::(\d{2}))? ?(am|pm)\b/i))) start = toMinutes(Number(m[1]), Number(m[2] ?? 0), m[3].toLowerCase())
  else if ((m = take(/\b(?:at )?(\d{1,2}):(\d{2})\b/i))) start = toMinutes(Number(m[1]), Number(m[2]), undefined, m[1].length === 1)
  else if ((m = take(/\bat (\d{1,2})\b/i))) start = toMinutes(Number(m[1]), 0, tonight && Number(m[1]) < 12 ? 'pm' : undefined)
  else if (take(/\b(?:at )?noon\b/i)) start = 720
  else if (take(/\b(?:at )?midnight\b/i)) start = 1440
  if (range === null && m && start === null) return null

  // A time that has already gone by today means tomorrow.
  if (!day) day = start !== null && start <= minutesOf(now) ? addDays(today, 1) : today
  if (repeat === 'weekday') while ([0, 6].includes(dateOf(day).getDay())) day = addDays(day, 1)
  const title = s.replace(/\s+/g, ' ').replace(/^[\s,.-]+|[\s,.-]+$/g, '').replace(/\s(?:at|on|from|for)$/i, '').trim()
  if (!title) return null
  return {
    day,
    title: title[0].toUpperCase() + title.slice(1),
    ...(start !== null ? { start, end: end ?? start + (length ?? 60) } : {}),
    kind: kindOf(title),
    ...(repeat ? { repeat } : {}),
    ...(remind !== undefined ? { remind } : {}),
  }
}

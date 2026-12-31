/**
 * US market holidays and early closes, from NYSE's published calendar for 2026 to 2028 (announced
 * December 2025). Add the next year when NYSE publishes it.
 *
 * CME futures don't close for most of these: they trade a shortened holiday session. They are shut
 * for the whole day only on Christmas and New Year's Day (CME_CLOSED), as CME does every year.
 */

/** Dates New York is closed, YYYY-MM-DD in New York, with the holiday's name. */
export const NYSE_CLOSED: Record<string, string> = {
  '2026-01-01': "New Year's Day",
  '2026-01-19': 'Martin Luther King Jr. Day',
  '2026-02-16': "Presidents' Day",
  '2026-04-03': 'Good Friday',
  '2026-05-25': 'Memorial Day',
  '2026-06-19': 'Juneteenth',
  '2026-07-03': 'Independence Day',
  '2026-09-07': 'Labor Day',
  '2026-11-26': 'Thanksgiving',
  '2026-12-25': 'Christmas',
  '2027-01-01': "New Year's Day",
  '2027-01-18': 'Martin Luther King Jr. Day',
  '2027-02-15': "Presidents' Day",
  '2027-03-26': 'Good Friday',
  '2027-05-31': 'Memorial Day',
  '2027-06-18': 'Juneteenth',
  '2027-07-05': 'Independence Day',
  '2027-09-06': 'Labor Day',
  '2027-11-25': 'Thanksgiving',
  '2027-12-24': 'Christmas',
}

/** Days New York closes early, at 1 pm New York time. */
export const NYSE_EARLY: Record<string, string> = {
  '2026-11-27': 'the day after Thanksgiving',
  '2026-12-24': 'Christmas Eve',
  '2027-11-26': 'the day after Thanksgiving',
}

/** Days CME futures don't trade at all (the trade date, in New York). */
export const CME_CLOSED = new Set(['2026-01-01', '2026-12-25', '2027-01-01', '2027-12-24'])

/** The date in New York, YYYY-MM-DD. */
export function nyDate(ms: number): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(ms).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}`
}

/** The calendar day after a YYYY-MM-DD date. */
export const nextDay = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

/** Weekday and minutes since midnight in New York. */
export function nyNow(now: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]))
  return { day: p.weekday as string, min: (Number(p.hour) % 24) * 60 + Number(p.minute) }
}

/**
 * CME futures are shut on Saturdays, Sunday until 6 pm New York, Friday from 5 pm, 5 to 6 pm daily,
 * and on Christmas and New Year's Day from the evening before.
 */
export function futuresClosed(now: number): boolean {
  const { day, min } = nyNow(now)
  const date = nyDate(now)
  if (CME_CLOSED.has(date) || (CME_CLOSED.has(nextDay(date)) && min >= 17 * 60)) return true
  return day === 'Sat' || (day === 'Sun' && min < 18 * 60) || (day === 'Fri' && min >= 17 * 60) || (min >= 17 * 60 && min < 18 * 60)
}

/**
 * The morning brief before the New York open and the reminder near the end of the session, as phone
 * alerts. Pure functions only; the server fetches the inputs (netlify/lib/day.ts).
 */
import { localClock } from '../bot/alerts'
import { NYSE_CLOSED, NYSE_EARLY, nyDate } from '../data/holidays'
import type { Candle } from '../engine/types'
import { evalStatus, isLive, localDate, sessionOf } from './eval'
import { zonedToUtc, zoneOffset } from './imports'
import type { JournalData } from './model'
import { planCheck, planNow, planOf } from './plan'

export interface NewsEvent {
  title: string
  currency: string
  impact: string
  t: number
}

/** An open ICC swing trade on gold (shadow), from the paper bot. */
export interface SwingTrade {
  side: 'long' | 'short'
  entry: number
  stop: number
  target: number
}

/** How long after its set time a brief or reminder may still go out (the schedule runs every 15 minutes). */
export const DUE_WINDOW_MIN = 30

/** Whether a weekday alert set for `at` (minutes after midnight in `tz`) is due now and not yet sent today. */
export function isDue(at: number | null, now: number, tz: string, sentOn?: string): boolean {
  if (at === null) return false
  const { min, day } = localClock(now, tz)
  if (day < 1 || day > 5) return false
  // Nothing to brief or wrap up on a day New York is shut.
  if (NYSE_CLOSED[nyDate(now)]) return false
  if (sentOn === localDate(now, tz)) return false
  return min >= at && min < at + DUE_WINDOW_MIN
}

const wall = (ms: number, zone: string) => new Date(ms + zoneOffset(zone, ms) * 60_000)
const at = (y: number, m: number, d: number, hh: number, mm: number, zone: string) => zonedToUtc(Date.UTC(y, m, d, hh, mm), zone)

/** The 5 pm Chicago open of the futures session running at `now` (Sunday to Thursday evenings). */
export function sessionOpen(now: number): number {
  const w = wall(now, 'America/Chicago')
  for (let back = 0; back < 8; back++) {
    const d = new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate() - back))
    if (d.getUTCDay() > 4) continue
    const t = at(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 17, 0, 'America/Chicago')
    if (t <= now) return t
  }
  return now
}

export interface Levels {
  /** The last completed New York cash session, 9:30 to 4 pm Eastern, and its weekday. */
  prev: { high: number; low: number; day: string } | null
  /** Since the futures session opened at 5 pm Chicago, up to the cash open. */
  overnight: { high: number; low: number } | null
  last: number | null
}

const range = (bars: Candle[]) => (bars.length ? { high: Math.max(...bars.map((b) => b.h)), low: Math.min(...bars.map((b) => b.l)) } : null)

/** Yesterday's cash-session range and the overnight range, from intraday candles (open times). */
export function levels(c: Candle[], now: number): Levels {
  const done = c.filter((b) => b.t < now)
  const et = wall(now, 'America/New_York')
  let prev: Levels['prev'] = null
  for (let back = 0; back < 7 && !prev; back++) {
    const d = new Date(Date.UTC(et.getUTCFullYear(), et.getUTCMonth(), et.getUTCDate() - back))
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue
    const open = at(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 9, 30, 'America/New_York')
    const close = at(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 16, 0, 'America/New_York')
    if (close > now) continue
    const bars = done.filter((b) => b.t >= open && b.t < close)
    const r = range(bars)
    if (bars.length >= 4 && r) prev = { ...r, day: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getUTCDay()] }
  }
  const from = sessionOpen(now)
  const cash = at(et.getUTCFullYear(), et.getUTCMonth(), et.getUTCDate(), 9, 30, 'America/New_York')
  const to = cash > from && cash <= now ? cash : now
  return { prev, overnight: range(done.filter((b) => b.t >= from && b.t < to)), last: done.length ? done[done.length - 1].c : null }
}

const clock = (ms: number, tz: string) => {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(ms).replace(' AM', ' am').replace(' PM', ' pm')
  } catch {
    return new Date(ms).toISOString().slice(11, 16)
  }
}
const usd = (x: number) => `${x < 0 ? '−' : ''}$${Math.abs(Math.round(x)).toLocaleString('en-US')}`
const price = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 2 })
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Today's high-impact US events in the device's day, grouped by time: "6:30 am CPI m/m, Core CPI m/m". */
export function newsLine(news: NewsEvent[] | null, now: number, tz: string): string {
  if (!news) return 'News: the calendar could not be reached; check it before you trade.'
  const today = localDate(now, tz)
  const big = news.filter((e) => e.currency === 'USD' && e.impact === 'High' && localDate(e.t, tz) === today).sort((a, b) => a.t - b.t)
  if (!big.length) return 'News: nothing high-impact from the US today.'
  const groups = new Map<number, string[]>()
  for (const e of big) groups.set(e.t, [...(groups.get(e.t) ?? []), e.title])
  const parts = [...groups].slice(0, 4).map(([t, titles]) => `${clock(t, tz)} ${titles.slice(0, 2).join(', ')}`)
  return `News: ${parts.join('; ')}. Stay out 10 minutes either side.`
}

export interface BriefInput {
  now: number
  tz: string
  news: NewsEvent[] | null
  data: JournalData | null
  /** Intraday candles from the Nasdaq 100 perp, oldest first. */
  nq: Candle[] | null
  gold: SwingTrade | null
}

/** The morning brief: news, how much the evaluation can lose today, the plan, Nasdaq levels. */
export function briefText(x: BriefInput): { title: string; body: string } {
  const { now, tz, data } = x
  const et = wall(now, 'America/New_York')
  const open = at(et.getUTCFullYear(), et.getUTCMonth(), et.getUTCDate(), 9, 30, 'America/New_York')
  const lines = [newsLine(x.news, now, tz)]
  const early = NYSE_EARLY[nyDate(now)]
  if (early) lines.unshift(`New York closes early today for ${early}, at ${clock(at(et.getUTCFullYear(), et.getUTCMonth(), et.getUTCDate(), 13, 0, 'America/New_York'), tz)} your time. Futures close early too.`)

  if (data) {
    const today = sessionOf(now)
    for (const r of data.evals ?? []) {
      const s = evalStatus(r, data.trades, today)
      if (!isLive(s)) continue
      const pp = s.main?.perPoint ?? 20
      const root = s.main?.root ?? 'NQ'
      const pts = s.budget / pp
      lines.push(`${r.name}: you can lose ${usd(s.budget)} today. Biggest stop on 1 ${root}: ${Math.floor(pts)} pts (${Math.floor(pts * 10)} on the micro).`)
    }
    const plan = planOf(data)
    const rules = `${plural(plan.maxTrades, 'trade', 'trades')}, done after ${plural(plan.maxLosses, 'loss', 'losses')}, ${plan.cooldownMin} min wait after a loss`
    const report = planCheck(data.trades, plan, data.checks ?? [], tz)
    const last = report.sessions.find((s) => s.session < sessionOf(now))?.session
    const lastSessions = report.sessions.filter((s) => s.session === last)
    let lastLine = ''
    if (last) {
      const kept = lastSessions.every((s) => s.kept)
      const n = lastSessions.reduce((a, s) => a + s.trades.length, 0)
      const extra = lastSessions.reduce((a, s) => a + s.extraPnl, 0)
      lastLine = kept ? ' Last session: on plan.' : ` Last session: plan broken, ${plural(n, 'trade', 'trades')}${extra ? `, extras ${usd(extra)}` : ''}.`
    }
    lines.push(`Plan: ${rules}.${lastLine}`)
  }

  if (x.nq) {
    const l = levels(x.nq, now)
    const parts = [
      l.prev && `${l.prev.day}'s cash session ${price(l.prev.high)} to ${price(l.prev.low)}`,
      l.overnight && `overnight ${price(l.overnight.high)} to ${price(l.overnight.low)}`,
      l.last !== null && `now ${price(l.last)}`,
    ].filter(Boolean)
    if (parts.length) lines.push(`Nasdaq perp (a few points off NQ): ${parts.join(', ')}.`)
  }

  if (x.gold) {
    const g = x.gold
    lines.push(`Gold ICC swing: ${g.side} open from ${price(g.entry)}, stop ${price(g.stop)}, target ${price(g.target)}.`)
  }

  return { title: `Morning brief: New York opens at ${clock(open, tz)}`, body: lines.join('\n') }
}

/** The reminder near the end of the session: mark the checklist, import the trades, two lines in the journal. */
export function wrapText(now: number, tz: string, data: JournalData | null): { title: string; body: string } {
  const lines: string[] = []
  if (data) {
    const plan = planOf(data)
    const pn = planNow(data.trades, data.checks ?? [], plan, tz, now)
    if (pn.open) lines.push(`Mark how your ${clock(pn.open.at, tz)} ${pn.open.market} ${pn.open.side} went.`)
    if (!pn.trades) lines.push('No trades this session. Sitting out keeps your plan.')
    else {
      lines.push(`This session: ${pn.trades} of ${plural(plan.maxTrades, 'trade', 'trades')}${pn.losses ? `, ${plural(pn.losses, 'loss', 'losses')}` : ''}.${pn.trades > plan.maxTrades ? ' Over your plan: write down why.' : ''}`)
    }
    const tradovate = data.trades.some((t) => t.source === 'tradovate') || (data.evals ?? []).some((r) => /tradovate/i.test(r.account))
    if (tradovate) lines.push('Import today’s Tradovate trades (My trading, Import) so the plan check and your evaluation stay right.')
  }
  lines.push('Then two lines in today’s journal: what you did well, and what you would change.')
  return { title: 'Session wrap', body: lines.join('\n') }
}

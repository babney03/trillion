/**
 * Patterns in your own trading, for the Stats view on My trading and for the weekly review.
 * Pure functions only, shared by the app and the review script.
 *
 * Sessions are futures sessions (5 pm to 4 pm Chicago, see sessionOf), the way prop firms count a day.
 * Times of day are the trades' own local times, as written in the journal.
 */
import { evalTrades, netPnl, type EvalRules, type EvalStatus } from './eval'
import { outcome, summarize, type JournalData, type JTrade } from './model'
import { eventKind, type Kind } from '../news/results'
import { entryMs, FLAG_TEXT, planCheck, planOf, tradeSession, type PlanReport } from './plan'

export type Period = 'week' | 'month' | 'all'

export interface StatsFilter {
  period: Period
  /** Only this account's trades; '' is the trades typed in by hand; null is every account. */
  account: string | null
}

const DAY = 86_400_000

/** First session of a period, counting from today's session (YYYY-MM-DD). Weeks start on Monday. */
export function periodStart(period: Period, today: string): string | null {
  if (period === 'all') return null
  if (period === 'month') return `${today.slice(0, 8)}01`
  const d = Date.parse(`${today}T00:00:00Z`)
  const back = (new Date(d).getUTCDay() + 6) % 7
  return new Date(d - back * DAY).toISOString().slice(0, 10)
}

/** The trades in a period and account. Whole sessions only, so the plan check sees each session complete. */
export function filterTrades(trades: JTrade[], f: StatsFilter, today: string, tz: string): JTrade[] {
  const from = periodStart(f.period, today)
  return trades.filter((t) => (f.account === null || (t.account ?? '') === f.account) && (!from || tradeSession(t, tz) >= from))
}

export interface Bucket {
  key: string
  label: string
  trades: number
  wins: number
  losses: number
  pnl: number
}

function bucket(key: string, label: string, ts: JTrade[]): Bucket {
  return {
    key,
    label,
    trades: ts.length,
    wins: ts.filter((t) => outcome(t) === 'win').length,
    losses: ts.filter((t) => outcome(t) === 'loss').length,
    pnl: ts.reduce((a, t) => a + (t.pnl ?? 0), 0),
  }
}

const closed = (t: JTrade) => outcome(t) !== 'open'

/** "7:30 am" from minutes after midnight. */
export function clock(min: number): string {
  const h = Math.floor(min / 60) % 24
  const m = min % 60
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

/** P&L by the time you entered, in steps of `stepMin` minutes, earliest first. Trades with no time are left out. */
export function byTimeOfDay(trades: JTrade[], stepMin = 30): Bucket[] {
  const m = new Map<number, JTrade[]>()
  for (const t of trades) {
    if (!t.time || !closed(t)) continue
    const [h, mm] = t.time.split(':').map(Number)
    const k = Math.floor((h * 60 + mm) / stepMin) * stepMin
    m.set(k, [...(m.get(k) ?? []), t])
  }
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([k, ts]) => bucket(String(k), clock(k), ts))
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** P&L by the weekday of the session, Monday first. Sunday evening trades count towards Monday, as prop firms count them. */
export function byWeekday(trades: JTrade[], tz: string): Bucket[] {
  const m = new Map<number, JTrade[]>()
  for (const t of trades) {
    if (!closed(t)) continue
    const k = new Date(`${tradeSession(t, tz)}T12:00:00Z`).getUTCDay()
    m.set(k, [...(m.get(k) ?? []), t])
  }
  return [...m.entries()].sort((a, b) => ((a[0] + 6) % 7) - ((b[0] + 6) % 7)).map(([k, ts]) => bucket(String(k), WEEKDAYS[k], ts))
}

/**
 * What the next trade in a session did, by what came just before it: the first trade of a session, after
 * a win (or a scratch), after a loss, and the part of those taken within the plan's wait after a loss.
 */
export function afterResult(report: PlanReport, cooldownMin: number): Bucket[] {
  const first: JTrade[] = []
  const afterWin: JTrade[] = []
  const afterLoss: JTrade[] = []
  const quick: JTrade[] = []
  for (const s of report.sessions) {
    s.trades.forEach((p, i) => {
      if (i === 0) return void first.push(p.trade)
      if (outcome(s.trades[i - 1].trade) !== 'loss') return void afterWin.push(p.trade)
      afterLoss.push(p.trade)
      if (p.sinceLossMin !== null && p.sinceLossMin < cooldownMin) quick.push(p.trade)
    })
  }
  return [
    bucket('first', 'First trade of the session', first),
    bucket('afterWin', 'After a win or break-even', afterWin),
    bucket('afterLoss', 'After a loss', afterLoss),
    bucket('quick', `Within ${cooldownMin} min of a loss`, quick),
  ]
}

export interface CurvePoint {
  session: string
  /** Running P&L of every trade taken. */
  all: number
  /** Running P&L of the trades the plan allowed. */
  plan: number
}

/** Running P&L by session, oldest first: everything you took, and the plan trades only. */
export function planCurve(report: PlanReport): CurvePoint[] {
  const by = new Map<string, { all: number; plan: number }>()
  for (const s of report.sessions) {
    const x = by.get(s.session) ?? { all: 0, plan: 0 }
    by.set(s.session, { all: x.all + s.pnl, plan: x.plan + s.planPnl })
  }
  let all = 0
  let plan = 0
  return [...by.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([session, x]) => ({ session, all: (all += x.all), plan: (plan += x.plan) }))
}

export interface Pace {
  sessions: number
  /** Average session after commission, every trade, and the plan trades only. */
  avg: number
  planAvg: number
  toTarget: number
  /** Sessions still needed at that average; null when the average does not move towards the target. */
  needed: number | null
  planNeeded: number | null
}

/** How far an evaluation is from its target at the pace so far, with every trade and with the plan trades only. */
export function evalPace(r: EvalRules, s: EvalStatus, trades: JTrade[], report: PlanReport): Pace | null {
  const mine = new Set(evalTrades(r, trades).map((t) => t.id))
  const sessions = report.sessions.filter((x) => x.trades.some((p) => mine.has(p.trade.id)))
  if (!sessions.length) return null
  let all = 0
  let plan = 0
  for (const x of sessions) {
    for (const p of x.trades) {
      if (!mine.has(p.trade.id)) continue
      const v = netPnl(p.trade, r.feePerContract)
      all += v
      if (!p.flags.includes('over') && !p.flags.includes('afterLoss')) plan += v
    }
  }
  const n = sessions.length
  const minLeft = r.minDays ? Math.max(0, r.minDays - s.tradingDays) : 0
  const need = (avg: number) => (s.toTarget <= 0 ? minLeft : avg > 0 ? Math.max(minLeft, Math.ceil(s.toTarget / avg)) : null)
  return { sessions: n, avg: all / n, planAvg: plan / n, toTarget: s.toTarget, needed: need(all / n), planNeeded: need(plan / n) }
}

const usd = (x: number) => `${x < 0 ? '-' : '+'}$${Math.abs(Math.round(x)).toLocaleString('en-US')}`
const rate = (b: Bucket) => (b.wins + b.losses ? `${Math.round((b.wins / (b.wins + b.losses)) * 100)}% won` : 'no result')
const line = (b: Bucket) => `${b.label}: ${b.trades} trade${b.trades === 1 ? '' : 's'}, ${rate(b)}, ${usd(b.pnl)}`

/**
 * The owner's own trading between two session dates (inclusive), as plain text for the weekly review agent:
 * the plan check, what the next trade did after a win or a loss, and the times and days that pay.
 */
export function reviewText(data: JournalData, from: string, to: string, tz: string): string {
  const trades = data.trades.filter((t) => {
    const s = tradeSession(t, tz)
    return s >= from && s <= to
  })
  const plan = planOf(data)
  const out: string[] = [`Sessions ${from} to ${to} (times in ${tz})`]
  if (!trades.length) return [...out, 'No trades.'].join('\n')
  const r = planCheck(trades, plan, data.checks ?? [], tz)
  const sum = summarize(trades)
  const saved = data.plan ? `${plan.maxTrades} trade${plan.maxTrades === 1 ? '' : 's'} a session, stop after ${plan.maxLosses} loss${plan.maxLosses === 1 ? '' : 'es'}, ${plan.cooldownMin} min wait after a loss` : 'none saved yet (the default: 1 trade, stop after 1 loss, 15 min wait)'
  out.push(
    `Trades: ${sum.trades}, ${sum.wins} won, ${sum.losses} lost, P&L ${usd(sum.pnl)} (as the broker reported it)`,
    `Plan: ${saved}`,
    `Plan kept in ${r.kept} of ${r.kept + r.broken} sessions; sessions in a row kept, most recent first: ${r.streak}`,
    `Plan trades: ${r.planTrades}, ${usd(r.planPnl)}. Extra trades (past the plan's limits): ${r.extraTrades}, ${usd(r.extraPnl)}`,
    `Trades straight after a loss (inside the wait): ${r.quick}. Trades with no checklist: ${r.unchecked}`,
    '',
    'Each session (oldest first):',
  )
  for (const s of [...r.sessions].reverse()) {
    const flags = [...new Set(s.trades.flatMap((p) => p.flags))].map((f) => FLAG_TEXT[f].toLowerCase())
    out.push(`- ${s.session}, ${s.account || 'typed in'}: ${s.trades.length} trade${s.trades.length === 1 ? '' : 's'}, ${usd(s.pnl)} (plan ${usd(s.planPnl)}, extra ${usd(s.extraPnl)}), ${s.kept ? 'plan kept' : `plan broken: ${flags.join(', ')}`}`)
  }
  out.push('', 'What the next trade did:', ...afterResult(r, plan.cooldownMin).filter((b) => b.trades).map(line))
  out.push('', 'By time of entry:', ...byTimeOfDay(trades).map(line))
  out.push('', 'By session weekday:', ...byWeekday(trades, tz).map(line))
  return out.join('\n')
}

/** A high-impact US release from the archived calendars. */
export interface PastRelease {
  title: string
  t: number
}

const KIND_LABEL: Record<Kind, string> = {
  inflation: 'Inflation (CPI, PPI, PCE)',
  jobs: 'Jobs report and job openings',
  claims: 'Jobless claims',
  fed: 'The Fed',
  growth: 'Growth (GDP, retail sales, surveys)',
  oil: 'Oil stocks',
  other: 'Other releases',
}

export interface NewsSplit {
  /** Near the news, split before and after, then the rest. */
  rows: Bucket[]
  /** The trades near the news, by kind of release. */
  byKind: Bucket[]
  /** Trades before the calendar history starts, or without a time: not counted. */
  uncounted: number
}

/**
 * Your trades within `windowMin` minutes either side of a high-impact US release against the rest.
 * Only trades after `from` (when the calendar archive starts) with an entry time count.
 */
export function newsSplit(trades: JTrade[], releases: PastRelease[], from: number, tz: string, windowMin = 30): NewsSplit {
  const w = windowMin * 60_000
  const sorted = [...releases].sort((a, b) => a.t - b.t)
  const before: JTrade[] = [], after: JTrade[] = [], away: JTrade[] = []
  const kinds = new Map<Kind, JTrade[]>()
  let uncounted = 0
  for (const t of trades) {
    if (!closed(t)) continue
    const at = entryMs(t, tz)
    if (at === null || at < from) {
      uncounted++
      continue
    }
    let near: PastRelease | null = null
    for (const r of sorted) if (Math.abs(r.t - at) <= w && (!near || Math.abs(r.t - at) < Math.abs(near.t - at))) near = r
    if (!near) {
      away.push(t)
      continue
    }
    ;(at < near.t ? before : after).push(t)
    const k = eventKind(near.title)
    kinds.set(k, [...(kinds.get(k) ?? []), t])
  }
  return {
    rows: [
      bucket('near', `Within ${windowMin} min of big US news`, [...before, ...after]),
      bucket('before', 'In the run-up', before),
      bucket('after', 'Right after the release', after),
      bucket('away', 'The rest of your trades', away),
    ],
    byKind: (Object.keys(KIND_LABEL) as Kind[]).filter((k) => kinds.has(k)).map((k) => bucket(k, KIND_LABEL[k], kinds.get(k)!)),
    uncounted,
  }
}

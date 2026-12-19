/**
 * Your trading plan, the checklist you go through before each trade, and how well the plan was kept.
 * Pure functions only, shared by the app and the server.
 *
 * Trades are grouped by account and by futures session (5 pm to 4 pm Chicago, see sessionOf), the way
 * prop firms count a day. A checklist is matched to the first trade entered within half an hour after it.
 */
import { CME_CLOSED, nextDay } from '../data/holidays'
import { sessionOf, tradeMs } from './eval'
import { futuresRoot, POINT_VALUE, zonedToUtc, zoneOffset } from './imports'
import { outcome, type JournalData, type JTrade } from './model'

export interface PlanRules {
  /** Trades allowed per session. */
  maxTrades: number
  /** Losing trades after which the session is over. */
  maxLosses: number
  /** Minutes to wait after a loss before another trade. */
  cooldownMin: number
  /** What has to be true before every trade. */
  checklist: string[]
  /** When the plan was first saved: trades from then on are expected to have a checklist. */
  since: number
  updatedAt: number
}

export const DEFAULT_CHECKLIST = [
  'This is a setup from my plan, not a feeling or a chase.',
  'I am inside my trading hours, not the evening or Sunday open.',
  'My stop and target go in the bracket before I enter.',
  'If this hits my stop, I am still inside my daily loss limit.',
  'If this loses, I am done for the session.',
  'I am calm, and not trying to win back a loss.',
]

export const DEFAULT_PLAN: Omit<PlanRules, 'since' | 'updatedAt'> = { maxTrades: 1, maxLosses: 1, cooldownMin: 15, checklist: DEFAULT_CHECKLIST }

/** The plan in force: the saved one, or the default with no checklist expected yet. */
export function planOf(data: Pick<JournalData, 'plan'>): PlanRules {
  return data.plan ?? { ...DEFAULT_PLAN, since: Infinity, updatedAt: 0 }
}

export type CheckResult = 'win' | 'loss' | 'even' | 'skipped'

/** One run through the checklist, saved when you tap Ready. */
export interface PreCheck {
  id: string
  /** When Ready was tapped. */
  at: number
  market: string
  side: 'long' | 'short'
  entry?: number
  stop?: number
  target?: number
  contracts: number
  /** One sentence: why this trade. */
  reason: string
  /** Filled in when the plan said stop and the trade was taken anyway: why. */
  override?: string
  /** How it went, marked afterwards. "skipped" means the trade was not taken. */
  result?: CheckResult
  closedAt?: number
}

const num = (x: unknown, min: number, max: number): number | undefined => {
  const n = typeof x === 'string' && x.trim() ? Number(x.replace(/[$,\s]/g, '')) : typeof x === 'number' ? x : NaN
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined
}
const text = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '')

/** Validate a plan from a form or the network. Keeps the date it was first saved. */
export function cleanPlan(x: any, now: number, prev?: PlanRules): PlanRules {
  const list = Array.isArray(x?.checklist) ? x.checklist.map((s: unknown) => text(s, 140)).filter(Boolean).slice(0, 12) : []
  return {
    maxTrades: Math.round(num(x?.maxTrades, 1, 50) ?? DEFAULT_PLAN.maxTrades),
    maxLosses: Math.round(num(x?.maxLosses, 1, 50) ?? DEFAULT_PLAN.maxLosses),
    cooldownMin: Math.round(num(x?.cooldownMin, 0, 240) ?? DEFAULT_PLAN.cooldownMin),
    checklist: list.length ? list : DEFAULT_CHECKLIST,
    since: prev?.since ?? now,
    updatedAt: now,
  }
}

const RESULTS: CheckResult[] = ['win', 'loss', 'even', 'skipped']

/** Validate a checklist entry. Returns a reason when it cannot be saved. */
export function cleanCheck(x: any, now: number): PreCheck | string {
  if (!x || typeof x !== 'object') return 'Nothing to save.'
  const market = text(x.market, 24).toUpperCase()
  if (!market || (x.side !== 'long' && x.side !== 'short')) return 'Pick the market and the side.'
  const reason = text(x.reason, 300)
  if (!reason) return 'Write one sentence on why you are taking it.'
  const result = RESULTS.includes(x.result) ? (x.result as CheckResult) : undefined
  const override = text(x.override, 300)
  return {
    id: typeof x.id === 'string' && /^[\w-]{4,40}$/.test(x.id) ? x.id : `pc${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    at: num(x.at, 1e12, 1e14) ?? now,
    market,
    side: x.side,
    entry: num(x.entry, 0, 1e9),
    stop: num(x.stop, 0, 1e9),
    target: num(x.target, 0, 1e9),
    contracts: num(x.contracts, 0.01, 10_000) ?? 1,
    reason,
    ...(override ? { override } : {}),
    ...(result ? { result, closedAt: num(x.closedAt, 1e12, 1e14) ?? now } : {}),
  }
}

/** Dollar risk to the stop, and the distance in points, when the contract is known. */
export function checkRisk(c: Pick<PreCheck, 'market' | 'entry' | 'stop' | 'contracts'>): { points: number; dollars: number; perPoint: number } | null {
  const perPoint = POINT_VALUE[futuresRoot(c.market)]
  if (!perPoint || c.entry === undefined || c.stop === undefined) return null
  const points = Math.abs(c.entry - c.stop)
  return points > 0 ? { points, dollars: points * perPoint * c.contracts, perPoint } : null
}

/** Entry moment of a trade; null when it has no time of day, so it cannot be placed within a session. */
export function entryMs(t: JTrade, tz: string): number | null {
  return t.time ? tradeMs(t, tz) : null
}

/** Exit moment of a trade, when the import knows it. An exit earlier in the day than the entry is the next day. */
export function exitMs(t: JTrade, tz: string): number | null {
  const start = entryMs(t, tz)
  if (start === null || !t.exitTime) return null
  const end = tradeMs({ date: t.date, time: t.exitTime }, tz)
  return end < start ? end + 86_400_000 : end
}

/** The session a trade counts towards. Trades typed in without a time count towards their own date. */
export function tradeSession(t: JTrade, tz: string): string {
  const ms = entryMs(t, tz)
  return ms === null ? t.date : sessionOf(ms)
}

export type PlanFlag = 'over' | 'afterLoss' | 'quick' | 'unchecked'

export const FLAG_TEXT: Record<PlanFlag, string> = {
  over: 'Over the trade limit',
  afterLoss: 'After the loss limit',
  quick: 'Straight after a loss',
  unchecked: 'No checklist',
}

export interface PlanTrade {
  trade: JTrade
  session: string
  /** Its place in the session, from 1. */
  n: number
  flags: PlanFlag[]
  /** Minutes from the last loss's exit (or entry, if the exit time is unknown) to this entry. */
  sinceLossMin: number | null
  check: PreCheck | null
}

export interface PlanSession {
  session: string
  account: string
  trades: PlanTrade[]
  pnl: number
  /** P&L of the trades the plan allowed, and of the ones taken past its limits. */
  planPnl: number
  extraPnl: number
  kept: boolean
}

export interface PlanReport {
  /** Newest first. */
  sessions: PlanSession[]
  byTrade: Record<string, PlanTrade>
  kept: number
  broken: number
  planPnl: number
  extraPnl: number
  planTrades: number
  extraTrades: number
  quick: number
  unchecked: number
  /** Sessions in a row, most recent first, with the plan kept. */
  streak: number
}

/** A checklist counts for a trade entered up to 30 minutes later (or a minute before: trade times have no seconds). */
const CHECK_WINDOW = 30 * 60_000
const CHECK_EARLY = 90_000

const isExtra = (p: PlanTrade) => p.flags.includes('over') || p.flags.includes('afterLoss')

/** How each session went against the plan. `tz` is the zone the trades' dates and times are written in. */
export function planCheck(trades: JTrade[], plan: Omit<PlanRules, 'checklist' | 'updatedAt'> & Partial<PlanRules>, checks: PreCheck[], tz: string): PlanReport {
  const timed = trades
    .filter((t) => t.pnl !== undefined || t.exit !== undefined)
    .map((t) => ({ t, ms: entryMs(t, tz) }))
    .sort((a, b) => (a.ms ?? Date.parse(`${a.t.date}T23:59:00Z`)) - (b.ms ?? Date.parse(`${b.t.date}T23:59:00Z`)) || a.t.createdAt - b.t.createdAt)

  // Each checklist goes to the first trade after it.
  const free = checks.filter((c) => c.result !== 'skipped').sort((a, b) => a.at - b.at)
  const used = new Set<string>()
  const checkOf = new Map<string, PreCheck>()
  for (const { t, ms } of timed) {
    if (ms === null) continue
    const c = free.find((x) => !used.has(x.id) && x.at <= ms + CHECK_EARLY && x.at >= ms - CHECK_WINDOW)
    if (c) {
      used.add(c.id)
      checkOf.set(t.id, c)
    }
  }

  const groups = new Map<string, { t: JTrade; ms: number | null }[]>()
  for (const x of timed) {
    const k = `${x.t.account ?? ''}\u0000${tradeSession(x.t, tz)}`
    groups.set(k, [...(groups.get(k) ?? []), x])
  }

  const sessions: PlanSession[] = []
  const byTrade: Record<string, PlanTrade> = {}
  for (const [k, list] of groups) {
    const [account, session] = k.split('\u0000')
    let losses = 0
    let lastLoss: number | null = null
    const rows: PlanTrade[] = list.map(({ t, ms }, i) => {
      const flags: PlanFlag[] = []
      if (i + 1 > plan.maxTrades) flags.push('over')
      if (losses >= plan.maxLosses) flags.push('afterLoss')
      const sinceLossMin = ms !== null && lastLoss !== null ? Math.max(0, (ms - lastLoss) / 60_000) : null
      if (sinceLossMin !== null && sinceLossMin < plan.cooldownMin) flags.push('quick')
      const check = checkOf.get(t.id) ?? null
      if (!check && ms !== null && ms >= plan.since) flags.push('unchecked')
      if (outcome(t) === 'loss') {
        losses++
        lastLoss = exitMs(t, tz) ?? ms
      }
      const row = { trade: t, session, n: i + 1, flags, sinceLossMin, check }
      byTrade[t.id] = row
      return row
    })
    const sum = (xs: PlanTrade[]) => xs.reduce((s, p) => s + (p.trade.pnl ?? 0), 0)
    sessions.push({
      session,
      account,
      trades: rows,
      pnl: sum(rows),
      planPnl: sum(rows.filter((p) => !isExtra(p))),
      extraPnl: sum(rows.filter(isExtra)),
      kept: rows.every((p) => !p.flags.length),
    })
  }
  sessions.sort((a, b) => b.session.localeCompare(a.session) || a.account.localeCompare(b.account))
  const all = sessions.flatMap((s) => s.trades)
  const streakEnd = sessions.findIndex((s) => !s.kept)
  return {
    sessions,
    byTrade,
    kept: sessions.filter((s) => s.kept).length,
    broken: sessions.filter((s) => !s.kept).length,
    planPnl: sessions.reduce((s, x) => s + x.planPnl, 0),
    extraPnl: sessions.reduce((s, x) => s + x.extraPnl, 0),
    planTrades: all.filter((p) => !isExtra(p)).length,
    extraTrades: all.filter(isExtra).length,
    quick: all.filter((p) => p.flags.includes('quick')).length,
    unchecked: all.filter((p) => p.flags.includes('unchecked')).length,
    streak: streakEnd < 0 ? sessions.length : streakEnd,
  }
}

export interface PlanNow {
  session: string
  /** Trades taken this session: imported ones, or checklists you marked as taken, whichever is more. */
  trades: number
  losses: number
  lastLossAt: number | null
  /** Milliseconds of the cooldown still to wait; 0 when clear. */
  waitMs: number
  /** Why the plan says to stop for this session, or null. */
  stop: string | null
  /** The newest checklist this session with no result yet. */
  open: PreCheck | null
}

/** Where you stand against the plan right now, from imported trades and today's checklists. */
export function planNow(trades: JTrade[], checks: PreCheck[], plan: Pick<PlanRules, 'maxTrades' | 'maxLosses' | 'cooldownMin'>, tz: string, now: number): PlanNow {
  const session = sessionOf(now)
  const mine = checks.filter((c) => sessionOf(c.at) === session && c.at <= now).sort((a, b) => a.at - b.at)
  const taken = mine.filter((c) => c.result !== 'skipped')
  const byAccount = new Map<string, JTrade[]>()
  for (const t of trades) if ((t.pnl !== undefined || t.exit !== undefined) && t.time && tradeSession(t, tz) === session) byAccount.set(t.account ?? '', [...(byAccount.get(t.account ?? '') ?? []), t])
  let imported: JTrade[] = []
  for (const list of byAccount.values()) if (list.length > imported.length) imported = list
  const lossTimes = [
    ...imported.filter((t) => outcome(t) === 'loss').map((t) => exitMs(t, tz) ?? entryMs(t, tz)!),
    ...taken.filter((c) => c.result === 'loss').map((c) => c.closedAt ?? c.at),
  ]
  const n = Math.max(imported.length, taken.length)
  const losses = Math.max(imported.filter((t) => outcome(t) === 'loss').length, taken.filter((c) => c.result === 'loss').length)
  const lastLossAt = lossTimes.length ? Math.max(...lossTimes) : null
  const waitMs = lastLossAt === null ? 0 : Math.max(0, lastLossAt + plan.cooldownMin * 60_000 - now)
  const s = (x: number, one: string, many: string) => `${x} ${x === 1 ? one : many}`
  const stop =
    losses >= plan.maxLosses
      ? `You have ${s(losses, 'loss', 'losses')} this session, and your plan stops at ${s(plan.maxLosses, 'loss', 'losses')}.`
      : n >= plan.maxTrades
        ? `You have taken ${s(n, 'trade', 'trades')} this session, and your plan is ${s(plan.maxTrades, 'trade', 'trades')}.`
        : null
  const open = [...mine].reverse().find((c) => !c.result) ?? null
  return { session, trades: n, losses, lastLossAt, waitMs, stop, open }
}

/** When the next futures session opens (5 pm Chicago, Sunday to Thursday, skipping CME holidays). */
export function nextSessionOpen(now: number): number {
  const local = new Date(now + zoneOffset('America/Chicago', now) * 60_000)
  for (let add = 0; add < 8; add++) {
    const d = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + add, 17))
    const day = d.getUTCDay()
    if (day === 5 || day === 6) continue
    // No evening session for a trade date CME is shut on (Christmas, New Year's Day).
    if (CME_CLOSED.has(nextDay(d.toISOString().slice(0, 10)))) continue
    const at = zonedToUtc(d.getTime(), 'America/Chicago')
    if (at > now) return at
  }
  return now
}

/** Minutes to stay out before and after a high-impact US release. */
export const NEWS_GAP_MIN = 10

/**
 * High-impact US news within the gap either side of now: what it is and when the checklist opens again.
 * Null when clear. `news` is the week's calendar (Forex Factory rows: title, currency, impact, time).
 */
export function newsHold(news: { title: string; currency: string; impact: string; t: number }[] | null | undefined, now: number): { until: number; titles: string[]; at: number } | null {
  const gap = NEWS_GAP_MIN * 60_000
  const near = (news ?? []).filter((e) => e.currency === 'USD' && e.impact === 'High' && Math.abs(e.t - now) < gap)
  if (!near.length) return null
  return { until: Math.max(...near.map((e) => e.t + gap)), titles: [...new Set(near.map((e) => e.title))], at: Math.min(...near.map((e) => e.t)) }
}

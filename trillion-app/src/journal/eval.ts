/**
 * Prop firm evaluation tracker: how far the account is from passing and from failing, worked out from
 * the trades imported into the journal. Pure functions only, shared by the app and the server.
 *
 * Firms trail the drawdown on the highest balance including open profit (intraday) or on the end-of-day
 * balance. Imported trades only show closed results, so for intraday trailing the threshold here is a
 * floor: if a trade went further in your favour before you closed it, the real threshold is higher.
 * A reading typed in from the firm's dashboard (the snapshot) re-anchors everything to the exact numbers.
 */
import { futuresRoot, POINT_VALUE } from './imports'
import { isDate, type JTrade } from './model'

export type Trailing = 'intraday' | 'eod' | 'static'

export interface EvalSnapshot {
  /** The balance and threshold were read at the end of this local day (its trades are included). */
  date: string
  balance: number
  /** Liquidation threshold shown by the firm, if known. */
  threshold: number | null
}

export interface EvalRules {
  id: string
  name: string
  /** The journal account its trades are imported under. */
  account: string
  /** First day of the evaluation, YYYY-MM-DD (local). */
  start: string
  size: number
  target: number
  drawdown: number
  trailing: Trailing
  /** Balance at which the threshold stops trailing; null if it never stops. */
  lockAt: number | null
  dailyLoss: number | null
  /** Most contracts allowed at once, in minis (10 micros count as one). */
  maxMinis: number | null
  /** Share of total profit the best day may be, in percent (a payout rule at some firms). */
  consistency: number | null
  /** Calendar days allowed, counting the start day. */
  days: number | null
  minDays: number | null
  /** Commission per contract, round trip, taken off imported P&L (0 if the broker's P&L is already net). */
  feePerContract: number
  snapshot: EvalSnapshot | null
  /** Device time zone when saved, so the server knows which day "today" is. */
  tz: string
  /** Server bookkeeping: the last warning level pushed to the phone. */
  alerted?: EvalLevel
  createdAt: number
  updatedAt: number
}

type Preset = Omit<EvalRules, 'id' | 'account' | 'start' | 'tz' | 'snapshot' | 'createdAt' | 'updatedAt'>

/**
 * The owner's Apex 25K evaluation on Tradovate, as they gave it (14 Dec 2026): $1,500 target, $1,000
 * drawdown trailing intraday (on the highest balance including open profit), up to 4 minis. Days
 * allowed and commission were not known, so they are left out (add them in the form if Apex shows them).
 */
export const APEX_25K_TRADOVATE: Preset = {
  name: 'Apex 25K evaluation',
  size: 25_000,
  target: 1_500,
  drawdown: 1_000,
  trailing: 'intraday',
  lockAt: null,
  dailyLoss: null,
  maxMinis: 4,
  consistency: null,
  days: null,
  minDays: null,
  feePerContract: 0,
}

/**
 * Apex Trader Funding 50K evaluation on Tradovate, as published by third-party guides in 2026:
 * $3,000 target, $2,000 trailing drawdown on the intraday high (it does not lock during the evaluation
 * on Tradovate), up to 6 minis, 30 calendar days, no daily loss limit and no minimum days.
 * Check against your own Apex dashboard; every number can be changed.
 */
export const APEX_50K_TRADOVATE: Preset = {
  name: 'Apex 50K evaluation',
  size: 50_000,
  target: 3_000,
  drawdown: 2_000,
  trailing: 'intraday',
  lockAt: null,
  dailyLoss: null,
  maxMinis: 6,
  consistency: null,
  days: 30,
  minDays: null,
  feePerContract: 0,
}

export const EVAL_PRESETS: [string, Preset][] = [
  ['Apex 25K on Tradovate', APEX_25K_TRADOVATE],
  ['Apex 50K on Tradovate', APEX_50K_TRADOVATE],
]

export type EvalLevel = 'ok' | 'warn' | 'danger' | 'failed' | 'passed' | 'expired'

export interface EvalStatus {
  trades: number
  balance: number
  profit: number
  peak: number
  threshold: number
  locked: boolean
  /** Balance minus threshold: how much can still be lost. */
  room: number
  toTarget: number
  /** Profit as a share of the target, 0 to 1. */
  progress: number
  today: { date: string; pnl: number; trades: number }
  /** Loss still allowed today under the daily limit, if there is one. */
  dailyLeft: number | null
  /** Most that can be lost right now before a rule breaks. */
  budget: number
  tradingDays: number
  endDate: string | null
  daysLeft: number | null
  maxMinisUsed: number
  bestDay: { date: string; pnl: number } | null
  /** Best day as a share of total profit, percent. */
  bestDayPct: number | null
  /** Typical dollar risk per trade (median of recent trades with a stop). */
  typicalRisk: number | null
  /** Full stops at the typical risk before failing. */
  lossesLeft: number | null
  /** The futures root traded most, with its dollars per point, for "max stop in points". */
  main: { root: string; perPoint: number } | null
  /** True when the threshold comes from closed trades only and may be higher in reality. */
  estimated: boolean
  level: EvalLevel
  notes: string[]
}

/** Micro contracts and the mini each one is a tenth of. */
const MINI_OF: Record<string, string> = { MNQ: 'NQ', MES: 'ES', MYM: 'YM', M2K: 'RTY', MGC: 'GC', MCL: 'CL', SIL: 'SI', MHG: 'HG', MBT: 'BTC', MET: 'ETH', M6E: '6E', M6B: '6B', M6A: '6A' }

/** Contracts in a trade, counted in minis. */
export function minis(t: Pick<JTrade, 'market' | 'size'>): number {
  const n = Math.abs(t.size ?? 1)
  return MINI_OF[futuresRoot(t.market)] ? n / 10 : n
}

/** Net P&L of a trade after the commission set on the evaluation. */
export function netPnl(t: JTrade, fee: number): number {
  return (t.pnl ?? 0) - fee * Math.abs(t.size ?? 1)
}

/** Dollar risk of a trade from its stop, when the contract is known. */
export function tradeRisk(t: JTrade): number | undefined {
  const pv = POINT_VALUE[futuresRoot(t.market)]
  if (!pv || t.entry === undefined || t.stop === undefined) return undefined
  const r = Math.abs(t.entry - t.stop) * pv * Math.abs(t.size ?? 1)
  return r > 0 ? r : undefined
}

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

/** The evaluation's closed trades, oldest first. */
export function evalTrades(r: EvalRules, trades: JTrade[]): JTrade[] {
  return trades
    .filter((t) => t.account === r.account && t.date >= r.start && t.pnl !== undefined)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || a.createdAt - b.createdAt || a.id.localeCompare(b.id))
}

export function evalStatus(r: EvalRules, all: JTrade[], today: string): EvalStatus {
  const trades = evalTrades(r, all)
  const notes: string[] = []
  const snap = r.snapshot
  const lock = r.lockAt ?? Infinity
  // Starting point: the account size, or the dashboard reading.
  let balance = snap ? snap.balance : r.size
  let peak = snap ? Math.max(snap.balance, snap.threshold !== null ? snap.threshold + r.drawdown : -Infinity) : r.size
  const fixed = r.trailing === 'static' ? (snap?.threshold ?? r.size - r.drawdown) : null
  const thr = () => fixed ?? Math.min(peak - r.drawdown, lock)
  let threshold = thr()
  let breached = false
  const after = trades.filter((t) => !snap || t.date > snap.date)
  const byDay = new Map<string, number>()
  for (const t of trades) byDay.set(t.date, (byDay.get(t.date) ?? 0) + netPnl(t, r.feePerContract))
  let day = ''
  for (const t of after) {
    if (t.date !== day) {
      // End-of-day trailing moves the threshold with the previous day's closing balance.
      if (r.trailing === 'eod' && day) {
        peak = Math.max(peak, balance)
        threshold = thr()
      }
      day = t.date
    }
    balance += netPnl(t, r.feePerContract)
    if (r.trailing === 'intraday') {
      peak = Math.max(peak, balance)
      threshold = thr()
    }
    if (balance <= threshold) breached = true
  }
  // A finished day counts for end-of-day trailing once it is over.
  if (r.trailing === 'eod' && day && day < today) {
    peak = Math.max(peak, balance)
    threshold = thr()
  }
  const locked = r.trailing !== 'static' && r.lockAt !== null && peak - r.drawdown >= r.lockAt
  const room = balance - threshold
  const profit = balance - r.size
  const toTarget = Math.max(0, r.target - profit)
  const todayTrades = trades.filter((t) => t.date === today)
  const todayPnl = todayTrades.reduce((a, t) => a + netPnl(t, r.feePerContract), 0)
  const dailyLeft = r.dailyLoss !== null ? r.dailyLoss + Math.min(0, todayPnl) : null
  const budget = Math.max(0, Math.min(room, dailyLeft ?? Infinity))
  const tradingDays = byDay.size
  const endDate = r.days ? addDays(r.start, r.days - 1) : null
  const daysLeft = endDate ? Math.max(0, daysBetween(today, endDate) + 1) : null
  const maxMinisUsed = trades.reduce((a, t) => Math.max(a, minis(t)), 0)
  let bestDay: EvalStatus['bestDay'] = null
  for (const [date, pnl] of byDay) if (!bestDay || pnl > bestDay.pnl) bestDay = { date, pnl }
  const totalPnl = [...byDay.values()].reduce((a, b) => a + b, 0)
  const bestDayPct = bestDay && bestDay.pnl > 0 && totalPnl > 0 ? (bestDay.pnl / totalPnl) * 100 : null
  const risks = trades.map(tradeRisk).filter((x): x is number => x !== undefined).slice(-20).sort((a, b) => a - b)
  const typicalRisk = risks.length ? risks[Math.floor(risks.length / 2)] : null
  const lossesLeft = typicalRisk ? Math.floor(budget / typicalRisk) : null
  const roots = new Map<string, number>()
  for (const t of trades) roots.set(futuresRoot(t.market), (roots.get(futuresRoot(t.market)) ?? 0) + 1)
  const top = [...roots.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  const mainRoot = top ? (MINI_OF[top] ?? top) : null
  const main = mainRoot && POINT_VALUE[mainRoot] ? { root: mainRoot, perPoint: POINT_VALUE[mainRoot] } : null
  const estimated = r.trailing === 'intraday' && (after.length > 0 || !snap || snap.threshold === null)

  let level: EvalLevel = 'ok'
  const passedDays = !r.minDays || tradingDays >= r.minDays
  if (breached || room <= 0) level = 'failed'
  else if (profit >= r.target && passedDays) level = 'passed'
  else if (endDate && today > endDate) level = 'expired'
  else if (room <= r.drawdown * 0.25 || (dailyLeft !== null && r.dailyLoss !== null && dailyLeft <= r.dailyLoss * 0.25)) level = 'danger'
  else if (room <= r.drawdown * 0.5 || (dailyLeft !== null && r.dailyLoss !== null && dailyLeft <= r.dailyLoss * 0.5) || (r.maxMinis !== null && maxMinisUsed > r.maxMinis) || (daysLeft !== null && daysLeft <= 5 && toTarget > 0)) level = 'warn'

  if (breached && room > 0) notes.push('The balance touched the threshold after a trade, which fails an evaluation even if it recovered. Check your dashboard.')
  if (profit >= r.target && !passedDays) notes.push(`Target reached; ${r.minDays! - tradingDays} more trading day${r.minDays! - tradingDays === 1 ? '' : 's'} needed.`)
  if (r.maxMinis !== null && maxMinisUsed > r.maxMinis) notes.push(`A trade used ${maxMinisUsed} contracts (in minis); the limit is ${r.maxMinis}.`)
  if (bestDayPct !== null && r.consistency !== null && bestDayPct > r.consistency) notes.push(`Best day is ${Math.round(bestDayPct)}% of total profit, above the ${r.consistency}% consistency rule.`)
  if (estimated) notes.push('The trailing threshold here uses closed trades only. Open profit you gave back also moves it, so the real one can be higher: type in your dashboard numbers to be exact.')
  if (!trades.length) notes.push(`No trades from ${r.account} since ${r.start} yet.`)

  return {
    trades: trades.length,
    balance,
    profit,
    peak,
    threshold,
    locked,
    room,
    toTarget,
    progress: Math.max(0, Math.min(1, profit / r.target)),
    today: { date: today, pnl: todayPnl, trades: todayTrades.length },
    dailyLeft,
    budget,
    tradingDays,
    endDate,
    daysLeft,
    maxMinisUsed,
    bestDay,
    bestDayPct,
    typicalRisk,
    lossesLeft,
    main,
    estimated,
    level,
    notes,
  }
}

const num = (x: unknown, min: number, max: number): number | null => {
  const n = typeof x === 'string' && x.trim() ? Number(x.replace(/[$,\s]/g, '')) : typeof x === 'number' ? x : NaN
  return Number.isFinite(n) && n >= min && n <= max ? n : null
}
const TRAILING: Trailing[] = ['intraday', 'eod', 'static']

/** Validate an evaluation from a form or the network. Returns a reason when it cannot be used. */
export function cleanEval(x: any, now: number): EvalRules | string {
  if (!x || typeof x !== 'object') return 'Nothing to save.'
  const account = typeof x.account === 'string' ? x.account.trim().slice(0, 60) : ''
  if (!account) return 'Pick the account its trades are imported under.'
  if (!isDate(x.start)) return 'Set the day the evaluation started.'
  const size = num(x.size, 1000, 10_000_000)
  const target = num(x.target, 1, 10_000_000)
  const drawdown = num(x.drawdown, 1, 10_000_000)
  if (size === null || target === null || drawdown === null) return 'Account size, profit target and drawdown are needed.'
  if (drawdown >= size) return 'The drawdown must be smaller than the account.'
  const s = x.snapshot
  const snapshot: EvalSnapshot | null =
    s && isDate(s.date) && num(s.balance, 0, 100_000_000) !== null
      ? { date: s.date, balance: num(s.balance, 0, 100_000_000)!, threshold: num(s.threshold, 0, 100_000_000) }
      : null
  if (snapshot && snapshot.threshold !== null && snapshot.threshold >= snapshot.balance) return 'The threshold must be below the balance.'
  return {
    id: typeof x.id === 'string' && /^[\w-]{4,40}$/.test(x.id) ? x.id : `ev${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: (typeof x.name === 'string' && x.name.trim().slice(0, 60)) || 'Evaluation',
    account,
    start: x.start,
    size,
    target,
    drawdown,
    trailing: TRAILING.includes(x.trailing) ? x.trailing : 'intraday',
    lockAt: num(x.lockAt, 1, 100_000_000),
    dailyLoss: num(x.dailyLoss, 1, 10_000_000),
    maxMinis: num(x.maxMinis, 0.1, 10_000),
    consistency: num(x.consistency, 1, 100),
    days: num(x.days, 1, 3650),
    minDays: num(x.minDays, 1, 3650),
    feePerContract: num(x.feePerContract, 0, 1000) ?? 0,
    snapshot,
    tz: typeof x.tz === 'string' && /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(x.tz) ? x.tz : 'UTC',
    alerted: (['ok', 'warn', 'danger', 'failed', 'passed', 'expired'] as const).includes(x.alerted) ? x.alerted : undefined,
    createdAt: num(x.createdAt, 0, 1e15) ?? now,
    updatedAt: now,
  }
}

/** Local calendar date in a time zone. */
export function localDate(now: number, tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  } catch {
    return new Date(now).toISOString().slice(0, 10)
  }
}

const usd = (x: number) => `${x < 0 ? '−' : ''}$${Math.abs(Math.round(x)).toLocaleString('en-US')}`

/** A phone alert when an evaluation moves into a worse (or finished) state, or null if nothing to say. */
export function evalAlert(r: EvalRules, s: EvalStatus): { title: string; body: string; tag: string } | null {
  const rank: Record<EvalLevel, number> = { ok: 0, warn: 1, danger: 2, failed: 3, passed: 3, expired: 3 }
  const prev = r.alerted ?? 'ok'
  if (s.level === 'ok' || rank[s.level] <= rank[prev]) return null
  const room = `${usd(s.room)} left before the ${usd(s.threshold)} threshold`
  const stop = s.main ? ` A full stop on 1 ${s.main.root} can be at most ${(s.budget / s.main.perPoint).toFixed(1)} points.` : ''
  const tag = `eval:${r.id}:${s.level}`
  switch (s.level) {
    case 'passed':
      return { title: `${r.name}: target reached`, body: `Profit ${usd(s.profit)} of ${usd(r.target)}. Check your dashboard, then stop trading this account until it is confirmed.`, tag }
    case 'failed':
      return { title: `${r.name}: threshold reached`, body: `Balance ${usd(s.balance)} against a ${usd(s.threshold)} threshold. Check your dashboard.`, tag }
    case 'expired':
      return { title: `${r.name}: time is up`, body: `The ${r.days}-day window ended on ${s.endDate}.`, tag }
    case 'danger':
      return { title: `${r.name}: close to failing`, body: `${room}.${stop} Consider stopping for the day.`, tag }
    default:
      return { title: `${r.name}: half the drawdown used`, body: `${room}, ${usd(s.toTarget)} to the target.${stop}`, tag }
  }
}

/** One line for a setup alert: how much of the evaluation's room this trade's stop would use, on a mini and a micro. */
export function evalRiskLine(r: EvalRules, s: EvalStatus, risk: number, mini: string, micro: string): string {
  const pct = (x: number) => (s.budget > 0 ? `${Math.round((x / s.budget) * 100)}%` : 'all')
  return `${r.name}: ${usd(s.budget)} room; 1 ${mini} at this stop uses ${pct(risk)} of it, 1 ${micro} ${pct(risk / 10)}.`
}

/** Evaluations still running: not passed, failed or out of time. */
export const isLive = (s: EvalStatus) => s.level !== 'passed' && s.level !== 'failed' && s.level !== 'expired'

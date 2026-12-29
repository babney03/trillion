import { MARKETS } from '../data/candles'
import { STRATEGIES, type IccStage, type StrategyId } from '../engine/strategies'
import type { Side } from '../engine/types'
import { BOT_MARKETS, type BotMarket } from './types'

/** Only bars this recent can raise an alert, so catching up after an outage never floods the phone. */
export const ALERT_FRESH_MS = 20 * 60_000

export interface AlertEvent {
  /** setup: an entry; closed: a paper trade finished; stage: an ICC heads-up while a setup forms. */
  kind: 'setup' | 'closed' | 'stage'
  t: number
  track: string
  market: BotMarket
  strategy: StrategyId
  side: Side
  /** Paper money (true) or shadow (false). */
  taken: boolean
  type?: 'limit' | 'market'
  /** For stage events: the latest close. */
  entry: number
  /** For stage events: the swing that must hold (the setup is off beyond it). */
  stop: number
  /** For stage events: the daily level that broke. */
  target: number
  exit?: number
  r?: number
  pnl?: number
  reason?: string
  /** ICC heads-up step. */
  stage?: IccStage['stage']
  /** ICC: the daily level that broke and the pullback's extreme. */
  ref?: { level: number; ext: number }
}

/** Only alert between these local times (minutes after midnight). `from` after `to` wraps past midnight. */
export interface AlertHours {
  from: number
  to: number
  /** The device's time zone, e.g. America/Vancouver. */
  tz: string
  weekdays: boolean
}

export interface AlertPrefs {
  /** Setups from the owner's strategy (paper money). */
  mine: boolean
  /** Setups from the shadow trials (other than SCI ICC, which has its own switches). */
  trials: boolean
  /** Paper trades closing, with the result. */
  closed: boolean
  /** SCI ICC entries (gold swing setups; see iccMarkets). */
  icc: boolean
  /** ICC heads-ups while a setup forms: the daily break, the 4-hour pullback, and a cancel if it fails. */
  iccEarly: boolean
  iccMarkets: BotMarket[]
  /** Prop firm evaluation warnings after trades are imported (close to failing, failed, passed). */
  evals: boolean
  /** Big US news results: the number against the forecast and which markets it's bullish or bearish for. */
  news: boolean
  /** When the plan says stop: done for the session, the wait after a loss, and when it's over. */
  tilt: boolean
  /** Quiet outside these hours. Null means any time. */
  hours: AlertHours | null
  /** Morning brief before the New York open, minutes after midnight in `tz`, weekdays. Null is off. */
  brief: number | null
  /** Reminder near the end of the session to mark the checklist and import trades. Null is off. */
  wrap: number | null
  /** The device's time zone, for the brief and the reminder. */
  tz: string
}

/** Markets SCI ICC runs on: gold only, as a high-timeframe swing setup. */
export const ICC_MARKETS = BOT_MARKETS.filter((m) => !STRATEGIES.icc.markets || STRATEGIES.icc.markets.includes(m))

export const DEFAULT_PREFS: AlertPrefs = { mine: true, trials: true, closed: true, icc: true, iccEarly: true, iccMarkets: ['GOLD'], evals: true, news: true, tilt: true, hours: null, brief: 360, wrap: 810, tz: 'UTC' }

const isZone = (z: unknown): z is string => typeof z === 'string' && /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(z) && z.length <= 40

/** Validate preferences coming from a device. Anything missing takes the default. */
export function cleanPrefs(p: any): AlertPrefs {
  const mins = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < 1440 ? x : null)
  const h = p?.hours
  const from = mins(h?.from), to = mins(h?.to)
  const tz = isZone(h?.tz) ? h.tz : 'UTC'
  const markets = Array.isArray(p?.iccMarkets) ? ICC_MARKETS.filter((m) => p.iccMarkets.includes(m)) : []
  return {
    mine: p?.mine !== false,
    trials: p?.trials !== false,
    closed: p?.closed !== false,
    icc: p?.icc !== false,
    iccEarly: p?.iccEarly !== false,
    // Older settings named markets ICC no longer runs on: back to gold.
    iccMarkets: markets.length ? markets : DEFAULT_PREFS.iccMarkets,
    evals: p?.evals !== false,
    news: p?.news !== false,
    tilt: p?.tilt !== false,
    hours: from !== null && to !== null ? { from, to, tz, weekdays: h.weekdays === true } : null,
    brief: p?.brief === null ? null : (mins(p?.brief) ?? DEFAULT_PREFS.brief),
    wrap: p?.wrap === null ? null : (mins(p?.wrap) ?? DEFAULT_PREFS.wrap),
    tz: isZone(p?.tz) ? p.tz : from !== null ? tz : 'UTC',
  }
}

/** Local minutes after midnight and weekday (0 Sunday) in a time zone. Unknown zones read as UTC. */
export function localClock(now: number, tz: string): { min: number; day: number } {
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', weekday: 'short', hour: '2-digit', minute: '2-digit' }).formatToParts(now)
  } catch {
    parts = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', hourCycle: 'h23', weekday: 'short', hour: '2-digit', minute: '2-digit' }).formatToParts(now)
  }
  const get = (type: string) => parts.find((x) => x.type === type)?.value ?? ''
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'))
  return { min: (Number(get('hour')) % 24) * 60 + Number(get('minute')), day }
}

export function inHours(h: AlertHours | null | undefined, now: number): boolean {
  if (!h) return true
  const { min, day } = localClock(now, h.tz)
  if (h.weekdays && (day === 0 || day === 6)) return false
  if (h.from === h.to) return true
  return h.from < h.to ? min >= h.from && min < h.to : min >= h.from || min < h.to
}

/** Benched non-trial strategies (ICT, scalper) only run in the background and never alert. */
export function wanted(e: AlertEvent, prefs: AlertPrefs, now = Date.now()): boolean {
  if (!inHours(prefs.hours, now)) return false
  const def = STRATEGIES[e.strategy]
  if (e.kind === 'closed') return prefs.closed && e.taken
  if (e.strategy === 'icc') return prefs.icc && (prefs.iccMarkets ?? []).includes(e.market) && (e.kind !== 'stage' || prefs.iccEarly)
  if (e.kind === 'stage') return false
  if (e.strategy === 'liquidity') return prefs.mine
  if (def?.trial) return prefs.trials
  return false
}

/** The futures contracts each market follows, for points and risk per contract in alerts. */
export const FUTURES: Partial<Record<BotMarket, { mini: string; micro: string; perPoint: number; tick: number; cfd?: string }>> = {
  NAS100: { mini: 'NQ', micro: 'MNQ', perPoint: 20, tick: 0.25 },
  SP500: { mini: 'ES', micro: 'MES', perPoint: 50, tick: 0.25 },
  // 1 GC is 100 ounces, the same as 1 lot of XAUUSD; 1 MGC is 10 ounces, 0.1 lot.
  GOLD: { mini: 'GC', micro: 'MGC', perPoint: 100, tick: 0.1, cfd: 'XAUUSD' },
  OIL: { mini: 'CL', micro: 'MCL', perPoint: 1000, tick: 0.01 },
}

const px = (m: BotMarket, x: number) => x.toLocaleString('en-US', { minimumFractionDigits: MARKETS[m].decimals, maximumFractionDigits: MARKETS[m].decimals })

const usd = (x: number) => `$${Math.round(x).toLocaleString('en-US')}`

/** An ICC entry or heads-up, written for someone placing the trade by hand on futures. */
function formatIcc(e: AlertEvent): { title: string; body: string; tag: string } {
  const name = MARKETS[e.market].name
  const fut = FUTURES[e.market]
  const long = e.side === 'long'
  const up = long ? 'up' : 'down'
  const p = (x: number) => px(e.market, x)
  const label = `${name}${fut ? ` (${fut.mini})` : ''}`
  if (e.kind === 'stage') {
    const off = `Off if price closes ${long ? 'below' : 'above'} ${p(e.stop)}.`
    if (e.stage === 'indication')
      return {
        title: `ICC heads-up: ${label} daily break ${up}`,
        body: `The daily closed ${long ? 'above' : 'below'} ${p(e.target)} (indication, ${long ? 'long' : 'short'} bias). Next: a 4-hour pullback against it, then a 4-hour break back ${up} is the entry. ${off}`,
        tag: `${e.track}:indication:${e.t}`,
      }
    if (e.stage === 'correction')
      return {
        title: `ICC heads-up: ${label} pulling back`,
        body: `${long ? 'Long' : 'Short'} bias since the daily broke ${p(e.target)}. The 4-hour has turned ${long ? 'down' : 'up'} against it (correction). The entry is a 4-hour break back ${up}; the stop would go beyond the pullback, now ${p(e.ref?.ext ?? e.entry)}. ${off}`,
        tag: `${e.track}:correction:${e.t}`,
      }
    return {
      title: `ICC off: ${label}`,
      body: `Price closed ${long ? 'below' : 'above'} ${p(e.stop)}, so the ${long ? 'long' : 'short'} setup from the daily break of ${p(e.target)} is cancelled.`,
      tag: `${e.track}:cancelled:${e.t}`,
    }
  }
  const risk = Math.abs(e.entry - e.stop)
  const reward = Math.abs(e.target - e.entry)
  const rr = risk > 0 ? reward / risk : 0
  const pts = (x: number) => (fut ? `${(Math.round(x / fut.tick) * fut.tick).toLocaleString('en-US', { maximumFractionDigits: 2 })} pts` : p(x))
  const why = e.ref ? ` Daily broke ${p(e.ref.level)} ${up}, the 4-hour pulled back and has broken ${up} again.` : ''
  const per = (one: string, lots: string) => (fut?.cfd ? `${one} or ${lots} lot ${fut.cfd}` : one)
  const money = fut
    ? ` Risk ${usd(risk * fut.perPoint)} per ${per(fut.mini, '1')}, ${usd(risk * fut.perPoint / 10)} per ${per(fut.micro, '0.1')}. Prices are from the ${name.toLowerCase()} perp and sit a little off your broker's; place by distance from your fill.`
    : ''
  return {
    title: `ICC: ${long ? 'Long' : 'Short'} ${label}`,
    body: `Entry about ${p(e.entry)}, stop ${p(e.stop)} (${pts(risk)}), target ${p(e.target)} (${pts(reward)}, ${rr.toFixed(1)}R).${why} A swing trade: it can take days.${money}`,
    tag: `${e.track}:setup:${e.t}`,
  }
}

export function formatAlert(e: AlertEvent): { title: string; body: string; tag: string } {
  if (e.strategy === 'icc' && e.kind !== 'closed') return formatIcc(e)
  const name = MARKETS[e.market].name
  const strat = STRATEGIES[e.strategy]?.name ?? e.strategy
  const dir = e.side === 'long' ? 'Long' : 'Short'
  if (e.kind === 'closed') {
    const r = e.r ?? 0
    const won = r > 0
    return {
      title: `${won ? 'Win' : 'Loss'}: ${name} ${dir.toLowerCase()} ${r >= 0 ? '+' : ''}${r.toFixed(2)}R`,
      body: `${strat}. Exit ${px(e.market, e.exit ?? 0)} (${e.reason === 'time' ? 'time stop' : e.reason}). Paper P&L ${(e.pnl ?? 0) >= 0 ? '+' : '−'}$${Math.abs(e.pnl ?? 0).toFixed(2)}.`,
      tag: `${e.track}:closed:${e.t}`,
    }
  }
  const risk = Math.abs(e.entry - e.stop)
  const rr = risk > 0 ? Math.abs(e.target - e.entry) / risk : 0
  const how = e.type === 'limit' ? `limit at ${px(e.market, e.entry)}` : `at market, about ${px(e.market, e.entry)}`
  return {
    title: `${e.taken ? 'Setup' : 'Shadow setup'}: ${dir} ${name}`,
    body: `${strat}. Entry ${how}, stop ${px(e.market, e.stop)}, target ${px(e.market, e.target)} (${rr.toFixed(1)}R).${e.taken ? '' : ' Trial only, no paper money.'}`,
    tag: `${e.track}:setup:${e.t}`,
  }
}

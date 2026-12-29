/**
 * Big US news results: the number against the forecast, which of the owner's markets that is bullish
 * or bearish for, and how those markets have actually moved since the release. Pure functions, shared
 * by the server (which fetches the numbers, netlify/lib/results.ts) and the app.
 *
 * Numbers come from the US Bureau of Labor Statistics' free public API (no key). It covers CPI, PPI,
 * the jobs report and job openings. Other releases (claims, retail sales, the Fed) get the measured
 * price reaction only.
 */
import { MARKETS, type MarketId } from '../data/candles'
import type { Candle } from '../engine/types'

export interface CalRow {
  title: string
  currency: string
  t: number
  impact: string
  forecast: string
  previous: string
}

export type Kind = 'fed' | 'inflation' | 'claims' | 'jobs' | 'growth' | 'oil' | 'other'

/** What kind of release a calendar title is, by how it usually moves markets. */
export function eventKind(title: string): Kind {
  const t = title.toLowerCase()
  // Regional Fed surveys (Philly Fed, Empire State, Richmond...) are about growth, not rates.
  if (/\b(philly|philadelphia|richmond|dallas|kansas city|chicago) fed\b|\bempire state\b|\bmanufacturing index\b/.test(t)) return 'growth'
  if (/\b(fomc|federal funds|fed chair|powell|monetary policy)\b|\bfed\b/.test(t)) return 'fed'
  if (/\b(cpi|ppi|pce|inflation|price index|hourly earnings)\b/.test(t)) return 'inflation'
  if (/\b(unemployment|jobless|claims)\b/.test(t)) return 'claims'
  if (/\b(non-farm|nonfarm|nfp|employment change|jolts|payrolls?|job openings)\b/.test(t)) return 'jobs'
  if (/\b(crude|oil|natural gas|inventories)\b/.test(t)) return 'oil'
  if (/\b(gdp|retail sales|ism|pmi|durable|consumer (sentiment|confidence)|industrial production|housing|home sales|building permits|philly fed|empire state)\b/.test(t)) return 'growth'
  return 'other'
}

/** How each kind usually moves the owner's markets. General tendencies, not promises. */
export const PLAYBOOK: Record<Kind, string> = {
  fed: 'A hawkish tone, meaning fewer or later rate cuts, usually lifts the dollar and weighs on the Nasdaq and gold. A dovish tone usually helps them. The first few minutes are often choppy and can reverse.',
  inflation: 'Hotter than forecast usually lifts yields and the dollar, which tends to push the Nasdaq and gold down. Cooler than forecast usually does the opposite.',
  claims: 'Higher than forecast means a softer job market, which usually eases yields and helps the Nasdaq and gold. Lower than forecast usually does the opposite.',
  jobs: 'Stronger than forecast usually lifts yields and the dollar, which tends to weigh on the Nasdaq and gold. Weaker usually helps them, unless it is weak enough to raise recession worries.',
  growth: 'Stronger than forecast points to a firm economy, usually good for stocks unless it pushes yields up. Weaker points to slowing growth.',
  oil: 'A bigger drop in stockpiles than forecast usually lifts oil, and a bigger build usually weighs on it. It matters most for oil, not the Nasdaq.',
  other: 'The bigger the surprise against the forecast, the bigger the move.',
}


const PRIORITY: Kind[] = ['fed', 'inflation', 'jobs', 'claims', 'growth', 'oil', 'other']

/** High-impact US releases, grouped when they come out at the same moment (CPI with core CPI). */
export function groups<E extends CalRow>(cal: E[] | null | undefined): { t: number; events: E[]; kind: Kind }[] {
  const by = new Map<number, E[]>()
  for (const e of cal ?? []) if (e.currency === 'USD' && e.impact === 'High') by.set(e.t, [...(by.get(e.t) ?? []), e])
  return [...by]
    .sort((a, b) => a[0] - b[0])
    .map(([t, events]) => ({ t, events, kind: PRIORITY.find((k) => events.some((e) => eventKind(e.title) === k)) ?? 'other' }))
}

/** "CPI m/m and Core CPI m/m", up to three titles. */
export function names(titles: string[]): string {
  const t = [...new Set(titles)].slice(0, 3)
  return t.length < 3 ? t.join(' and ') : `${t.slice(0, 2).join(', ')} and ${t[2]}`
}

// ---------------------------------------------------------------------------------------------------
// Numbers from BLS

type Calc = 'mm' | 'yy' | 'diff' | 'level'
type Unit = '%' | 'K' | 'M'
export interface BlsSpec {
  series: string
  calc: Calc
  unit: Unit
  /** What a number above the forecast means: hotter inflation or a stronger job market, or a softer one. */
  higher: 'hot' | 'soft'
  up: string
  down: string
  /** Months between the data month and the release (the jobs report for November comes out in December). */
  lag: number
}

/** Forex Factory titles the BLS API can answer, exactly as the calendar writes them. */
export const BLS: Record<string, BlsSpec> = {
  'CPI m/m': { series: 'CUSR0000SA0', calc: 'mm', unit: '%', higher: 'hot', up: 'hotter', down: 'cooler', lag: 1 },
  'Core CPI m/m': { series: 'CUSR0000SA0L1E', calc: 'mm', unit: '%', higher: 'hot', up: 'hotter', down: 'cooler', lag: 1 },
  'CPI y/y': { series: 'CUUR0000SA0', calc: 'yy', unit: '%', higher: 'hot', up: 'hotter', down: 'cooler', lag: 1 },
  'Core CPI y/y': { series: 'CUUR0000SA0L1E', calc: 'yy', unit: '%', higher: 'hot', up: 'hotter', down: 'cooler', lag: 1 },
  'PPI m/m': { series: 'WPSFD4', calc: 'mm', unit: '%', higher: 'hot', up: 'hotter', down: 'cooler', lag: 1 },
  'Core PPI m/m': { series: 'WPSFD49104', calc: 'mm', unit: '%', higher: 'hot', up: 'hotter', down: 'cooler', lag: 1 },
  'Non-Farm Employment Change': { series: 'CES0000000001', calc: 'diff', unit: 'K', higher: 'hot', up: 'stronger', down: 'weaker', lag: 1 },
  'Unemployment Rate': { series: 'LNS14000000', calc: 'level', unit: '%', higher: 'soft', up: 'higher', down: 'lower', lag: 1 },
  'Average Hourly Earnings m/m': { series: 'CES0500000003', calc: 'mm', unit: '%', higher: 'hot', up: 'hotter', down: 'cooler', lag: 1 },
  'JOLTS Job Openings': { series: 'JTS000000000000000JOL', calc: 'level', unit: 'M', higher: 'hot', up: 'stronger', down: 'weaker', lag: 2 },
}

/** One BLS observation, as the API returns it. */
export interface BlsObs {
  year: string
  period: string
  value: string
}

/** Precision a calendar shows for each unit: 0.1%, 1K, 0.01M. */
const STEP: Record<Unit, number> = { '%': 0.1, K: 1, M: 0.01 }

/** "0.3%", "-0.1%", "225K", "7.15M" as a number in its own unit. Null when it isn't one. */
export function parseNum(s: string | null | undefined): number | null {
  const m = String(s ?? '').trim().replace(/,/g, '').match(/^([+-]?\d+(?:\.\d+)?)\s*[%KMB]?$/i)
  return m ? Number(m[1]) : null
}

export function fmtNum(n: number, unit: Unit): string {
  return unit === '%' ? `${n.toFixed(1)}%` : unit === 'K' ? `${Math.round(n)}K` : `${n.toFixed(2)}M`
}

const roundTo = (n: number, step: number) => Math.round(n / step) * step

/** Monthly observations, newest first, without annual averages. */
function monthly(rows: BlsObs[]): { key: string; v: number }[] {
  return rows
    .filter((r) => /^M(0[1-9]|1[0-2])$/.test(r.period) && Number.isFinite(Number(r.value)))
    .map((r) => ({ key: `${r.year}-${r.period.slice(1)}`, v: Number(r.value) }))
    .sort((a, b) => (a.key < b.key ? 1 : -1))
}

const monthBack = (key: string, n: number) => {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 - n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/**
 * The headline number for a month, the way the calendar shows it, from the series. `back` = 0 is the
 * newest month, 1 the one before. Null when the series is too short.
 */
export function blsValue(spec: BlsSpec, rows: BlsObs[], back = 0): { month: string; value: number; text: string } | null {
  const ms = monthly(rows)
  const cur = ms[back]
  if (!cur) return null
  const at = (key: string) => ms.find((x) => x.key === key)?.v
  let v: number | undefined
  if (spec.calc === 'level') v = spec.unit === 'M' ? cur.v / 1000 : cur.v
  else {
    const prev = at(monthBack(cur.key, spec.calc === 'yy' ? 12 : 1))
    if (prev === undefined || !prev) return null
    v = spec.calc === 'diff' ? cur.v - prev : (cur.v / prev - 1) * 100
  }
  const value = roundTo(v, STEP[spec.unit])
  return { month: cur.key, value, text: fmtNum(value, spec.unit) }
}

/** Whether our number for a month matches what the calendar printed for it (half a step either way). */
export function matches(spec: BlsSpec, ours: number, printed: string, loose = false): boolean {
  const p = parseNum(printed)
  if (p === null) return false
  const tol = loose ? { '%': 0.15, K: 75, M: 0.15 }[spec.unit] : STEP[spec.unit] / 2 + 1e-9
  return Math.abs(ours - p) <= tol
}

/** The data month a release on this date is expected to report ("2026-11" for a December release). */
export function expectedMonth(spec: BlsSpec, releaseMs: number): string {
  const d = new Date(releaseMs)
  return monthBack(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`, spec.lag)
}

// ---------------------------------------------------------------------------------------------------
// Verdicts and what they mean for each market

export type Verdict = 'hot' | 'soft' | 'inline' | 'mixed'
export type Lean = 'bullish' | 'bearish'

/** The markets Trillion follows, in the order they're read out. */
export const RESULT_MARKETS: MarketId[] = ['NAS100', 'SP500', 'GOLD', 'OIL', 'BTC']
export const MARKET_WORD: Record<MarketId, string> = { NAS100: 'the Nasdaq', SP500: 'the S&P 500', GOLD: 'gold', OIL: 'oil', BTC: 'bitcoin' }
const SHORT_NAME: Record<MarketId, string> = { NAS100: 'Nasdaq', SP500: 'S&P 500', GOLD: 'Gold', OIL: 'Oil', BTC: 'Bitcoin' }

/** Hotter inflation or a stronger job market lifts yields and the dollar: bearish for these, softer is bullish. */
const HOT_LEAN: Partial<Record<MarketId, Lean>> = { NAS100: 'bearish', SP500: 'bearish', GOLD: 'bearish', BTC: 'bearish' }
const flip = (m: Partial<Record<MarketId, Lean>>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v === 'bullish' ? 'bearish' : 'bullish'])) as Partial<Record<MarketId, Lean>>

/** Before a release: what a surprise one way usually means for each market. */
export const OUTLOOK: Partial<Record<Kind, { up: string; down: string; lean: Partial<Record<MarketId, Lean>> }>> = {
  inflation: { up: 'hotter', down: 'cooler', lean: HOT_LEAN },
  jobs: { up: 'stronger', down: 'weaker', lean: HOT_LEAN },
  claims: { up: 'higher', down: 'lower', lean: flip(HOT_LEAN) },
  fed: { up: 'hawkish', down: 'dovish', lean: HOT_LEAN },
  growth: { up: 'stronger', down: 'weaker', lean: { NAS100: 'bullish', SP500: 'bullish', GOLD: 'bearish' } },
  oil: { up: 'a bigger stock draw', down: 'a bigger build', lean: { OIL: 'bullish' } },
}

/** Which markets a verdict is bullish or bearish for. Empty for in line or mixed numbers. */
export function leanOf(v: Verdict | null): Partial<Record<MarketId, Lean>> {
  return v === 'hot' ? HOT_LEAN : v === 'soft' ? flip(HOT_LEAN) : {}
}

/** "bearish for the Nasdaq, the S&P 500, gold and bitcoin", or both ways for mixed maps. */
export function leanWords(lean: Partial<Record<MarketId, Lean>>): string {
  const list = (l: Lean) => {
    const ms = RESULT_MARKETS.filter((m) => lean[m] === l).map((m) => MARKET_WORD[m])
    return ms.length ? `${l} for ${ms.length < 2 ? ms[0] : `${ms.slice(0, -1).join(', ')} and ${ms[ms.length - 1]}`}` : ''
  }
  return [list('bearish'), list('bullish')].filter(Boolean).join(' and ')
}

/** Before a release: "Hotter than the 0.3% forecast would be bearish for …; cooler, the opposite." */
export function outlookLine(kind: Kind, forecast?: string): string {
  const o = OUTLOOK[kind]
  if (!o) return ''
  const than = kind === 'fed' ? `A ${o.up} surprise` : `${o.up[0].toUpperCase()}${o.up.slice(1)} than ${forecast ? `the ${forecast} forecast` : 'forecast'}`
  return `${than} would be ${leanWords(o.lean)}; ${kind === 'fed' ? `a ${o.down} one` : o.down}, the opposite.`
}

/** How one number compares with its forecast. Null without a forecast. */
export function rowVerdict(spec: BlsSpec, actual: number, forecast: string): Verdict | null {
  const f = parseNum(forecast)
  if (f === null) return null
  const d = actual - f
  if (Math.abs(d) < STEP[spec.unit] / 2) return 'inline'
  return d > 0 ? spec.higher : spec.higher === 'hot' ? 'soft' : 'hot'
}

/** Several numbers at once: hot or soft if they agree, mixed if they point both ways. */
export function groupVerdict(vs: (Verdict | null)[]): Verdict | null {
  const known = vs.filter((v): v is Verdict => v !== null)
  if (!known.length) return null
  const hot = known.includes('hot'), soft = known.includes('soft')
  return hot && soft ? 'mixed' : hot ? 'hot' : soft ? 'soft' : 'inline'
}

// ---------------------------------------------------------------------------------------------------
// The measured reaction

export interface Move {
  /** Percent change from the price at the release to the latest price. */
  pct: number
  /** That change in units of the usual noise over the same time, from the six hours before. */
  z: number
}

/** Smallest move worth calling a reaction, in percent, so quiet tape doesn't count. */
const FLOOR: Record<MarketId, number> = { NAS100: 0.15, SP500: 0.1, GOLD: 0.15, OIL: 0.3, BTC: 0.4 }

/** The move since a release from 5-minute candles (open times), against the noise before it. */
export function moveSince(candles: Candle[], t: number): Move | null {
  const before = candles.filter((c) => c.t < t).slice(-73)
  const after = candles.filter((c) => c.t >= t)
  if (!after.length || before.length < 13) return null
  const p0 = after[0].o
  const p1 = after[after.length - 1].c
  if (!(p0 > 0 && p1 > 0)) return null
  const rets = before.slice(1).map((c, i) => Math.log(c.c / before[i].c)).filter(Number.isFinite)
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rets.length - 1))
  const z = sd > 0 ? Math.log(p1 / p0) / (sd * Math.sqrt(after.length)) : 0
  return { pct: (p1 / p0 - 1) * 100, z }
}

/** A move big enough to say the market is reacting. */
export const reacting = (m: MarketId, x: Move | undefined): x is Move => !!x && Math.abs(x.z) >= 2 && Math.abs(x.pct) >= FLOOR[m]

// ---------------------------------------------------------------------------------------------------
// What gets stored and said

export interface ResultRow {
  title: string
  forecast: string
  previous: string
  /** As the calendar would show it, once known. */
  actual: string | null
  verdict: Verdict | null
  /** Set when the number can't be read safely (our method didn't match the calendar last time). */
  skip?: boolean
}

export interface NewsResult {
  /** Release time. */
  t: number
  titles: string[]
  kind: Kind
  /** Releases BLS answers, with their numbers once in. */
  rows: ResultRow[]
  verdict: Verdict | null
  moves: Partial<Record<MarketId, Move>>
  movesAt: number
  pushed?: boolean
  /** Server bookkeeping: the month each series showed before the release, and whether it matched. */
  pre?: Record<string, { month: string; ok: boolean }>
  tries?: number
  lastTry?: number
}

/** Before a release: note the month each series shows now, and whether our number matches the calendar's "previous". */
export function checkBefore(r: NewsResult, data: Record<string, BlsObs[]>): void {
  r.pre = Object.fromEntries(
    r.rows.map((x) => {
      const spec = BLS[x.title]
      const v = blsValue(spec, data[spec.series] ?? [])
      return [x.title, { month: v?.month ?? '', ok: !!v && matches(spec, v.value, x.previous) }]
    }),
  )
}

/**
 * After a release: take each new number once BLS shows a newer month than before the release. A
 * series whose number didn't match the calendar beforehand is skipped, so a wrong number is never
 * reported; the reaction still is.
 */
export function readAfter(r: NewsResult, data: Record<string, BlsObs[]>, now: number): void {
  r.tries = (r.tries ?? 0) + 1
  r.lastTry = now
  for (const x of r.rows) {
    if (x.actual || x.skip) continue
    const spec = BLS[x.title]
    const rows = data[spec.series] ?? []
    const v = blsValue(spec, rows)
    if (!v) continue
    const pre = r.pre?.[x.title]
    if (pre) {
      if (!pre.ok) x.skip = true
      else if (v.month > pre.month) x.actual = v.text
    } else if (v.month >= expectedMonth(spec, r.t)) {
      // Not checked beforehand: take it only if last month's number is close to the calendar's.
      const prev = blsValue(spec, rows, 1)
      if (prev && matches(spec, prev.value, x.previous, true)) x.actual = v.text
      else x.skip = true
    }
    if (x.actual) x.verdict = rowVerdict(spec, Number.parseFloat(x.actual), x.forecast)
  }
  r.verdict = groupVerdict(r.rows.map((x) => x.verdict))
}

/** "a", "a and b", "a, b and c". */
const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
const cap = (x: string) => x.replace(/^./, (c) => c.toUpperCase())

const pctText = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}%`
const spokenPct = (x: number) => `${x >= 0 ? 'up' : 'down'} ${Math.abs(x).toFixed(2)} percent`

/** The numbers: "CPI m/m came in at 0.4% against a 0.3% forecast, hotter; Core CPI m/m at 0.3%, as forecast." */
export function numbersLine(r: NewsResult): string {
  const known = r.rows.filter((x) => x.actual)
  if (!known.length) return ''
  return `${known
    .map((x, i) => {
      const spec = BLS[x.title]
      const vs = x.verdict === 'inline' ? 'as forecast' : x.forecast ? `against a ${x.forecast} forecast, ${x.verdict === spec?.higher ? spec?.up : spec?.down}` : 'with no forecast'
      return `${x.title} ${i ? 'at' : 'came in at'} ${x.actual}, ${vs}`
    })
    .join('; ')}.`
}

/** What the numbers mean: "Overall hotter than expected, which is bearish for …". */
export function verdictLine(r: NewsResult): string {
  if (!r.verdict) return ''
  const o = OUTLOOK[r.kind === 'jobs' ? 'jobs' : 'inflation']!
  if (r.verdict === 'inline') return 'In line with forecasts, so the numbers alone shouldn\'t move much.'
  if (r.verdict === 'mixed') return 'The numbers point both ways, so go by the price reaction.'
  return `Overall ${r.verdict === 'hot' ? o.up : o.down} than expected, which is ${leanWords(leanOf(r.verdict))}.`
}

/** How the markets have moved since, and whether that agrees with the numbers. */
export function reactionLine(r: NewsResult, sinceWords: string): string {
  const moving = RESULT_MARKETS.filter((m) => reacting(m, r.moves[m]))
  const quiet = RESULT_MARKETS.filter((m) => r.moves[m] && !moving.includes(m))
  if (!moving.length && !quiet.length) return ''
  const parts = moving.map((m) => `${MARKET_WORD[m]} is ${spokenPct(r.moves[m]!.pct)}, ${r.moves[m]!.pct > 0 ? 'bullish' : 'bearish'}`)
  let out = moving.length ? `${sinceWords}: ${parts.join('; ')}.` : `${sinceWords}, no clear reaction in your markets yet.`
  if (moving.length && quiet.length) out += ` ${cap(list(quiet.map((m) => MARKET_WORD[m])))} ${quiet.length === 1 ? 'has' : 'have'} barely moved.`
  const lean = leanOf(r.verdict)
  const against = moving.filter((m) => lean[m] && (lean[m] === 'bullish') !== r.moves[m]!.pct > 0)
  const withIt = moving.filter((m) => lean[m] && !against.includes(m))
  if (against.length) out += ` ${cap(list(against.map((m) => MARKET_WORD[m])))} ${against.length === 1 ? 'is' : 'are'} moving against the usual reaction, so the market is reading it differently; be careful.`
  else if (withIt.length) out += ' That matches the usual reaction.'
  return out
}

/** A push alert for a release: the numbers and the lean, or the reaction alone. */
export function resultPush(r: NewsResult, clock: (t: number) => string): { title: string; body: string } {
  const head = r.rows.find((x) => x.actual)
  const moved = RESULT_MARKETS.filter((m) => r.moves[m])
  const moves = moved.length ? `Since ${clock(r.t)}: ${moved.map((m) => `${SHORT_NAME[m]} ${pctText(r.moves[m]!.pct)}${reacting(m, r.moves[m]) ? (r.moves[m]!.pct > 0 ? ' (bullish)' : ' (bearish)') : ''}`).join(', ')}.` : ''
  if (head) {
    const o = OUTLOOK[r.kind === 'jobs' ? 'jobs' : 'inflation']!
    const word = r.verdict === 'hot' ? `${o.up} than expected` : r.verdict === 'soft' ? `${o.down} than expected` : r.verdict === 'inline' ? 'in line' : 'mixed'
    const title = `${head.title} ${head.actual}${head.forecast ? ` vs ${head.forecast} forecast` : ''}: ${word}`
    const lean = leanWords(leanOf(r.verdict))
    const rest = r.rows.filter((x) => x.actual && x !== head).map((x) => `${x.title} ${x.actual}${x.forecast ? ` (f ${x.forecast})` : ''}`).join(', ')
    return { title, body: [lean && `${lean[0].toUpperCase()}${lean.slice(1)}.`, rest && `${rest}.`, moves].filter(Boolean).join(' ') }
  }
  const anyMove = RESULT_MARKETS.some((m) => reacting(m, r.moves[m]))
  return { title: `${names(r.titles)} ${new Set(r.titles).size > 1 ? 'are' : 'is'} out`, body: `${moves || 'No prices yet.'}${anyMove ? '' : ' No clear reaction yet.'}` }
}

export const displayName = (m: MarketId) => MARKETS[m].name

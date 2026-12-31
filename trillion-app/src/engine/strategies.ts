import type { Candle, OrderIntent, Params, SignalFn } from './types'
import { aggregate, atr, ema, rsi, vwapDaily } from './indicators'
import {
  buildStructure,
  dayLevels,
  findFVGs,
  findSwings,
  findSweeps,
  htfSwingLevels,
  latestIn,
  type FVG,
  type Level,
  type Structure,
  type Sweep,
} from './structure'
import { nyClock } from './time'

export type StrategyId = 'liquidity' | 'tap' | 'liqvol' | 'pb' | 'pbopen' | 'icc' | 'ict' | 'scalper'

export interface StrategyDef {
  id: StrategyId
  name: string
  blurb: string
  defaults: Params
  /** Values tried by the walk-forward check and the bot's weekly re-tune. */
  grid: Record<string, number[]>
  /** Bars of history the strategy needs before its signals are trustworthy. */
  warmup: number
  /** Trial strategies trade in shadow only: the bot never puts paper money on them automatically. */
  trial?: boolean
  /**
   * In research: the bot keeps scoring it in shadow for the research agents, but it is not shown in the app
   * and never returns to paper money by itself. Bringing one back is the owner's decision.
   */
  research?: boolean
  /** Keeps its tested settings: the bot's weekly re-tune leaves it alone. */
  fixed?: boolean
  /** Bar size the bot runs this strategy on, when not 5 minutes (it gets its own longer price feed). */
  tfMs?: number
  /** Longest a trade may stay open, when longer than the default hold limit. */
  holdMs?: number
  /** The only markets the bot runs it on; every market when unset. */
  markets?: string[]
  prepare(c: Candle[], p: Params, tfMs?: number): SignalFn
}

const M5 = 300_000

interface SweepCore {
  c: Candle[]
  atr: Float64Array
  st5: Structure
  bull: FVG[]
  bear: FVG[]
  lows: Sweep[]
  highs: Sweep[]
  /** Optional target override (next untouched liquidity); null means skip the trade. */
  target?: (i: number, dir: 1 | -1, entry: number, risk: number) => number | null
}

/**
 * Shared entry model: liquidity sweep -> break of structure -> fair value gap.
 * Evaluated on the bar where the 5m break happens (or the bar after, if that
 * bar completes the gap).
 */
function sweepBosFvg(k: SweepCore, i: number, dir: 1 | -1, p: Params, setup: string): OrderIntent | null {
  const { c, st5 } = k
  let bos = st5.eventAt.get(i)
  let fvgFrom = -1
  if (!bos || bos.dir !== dir) {
    bos = st5.eventAt.get(i - 1)
    if (!bos || bos.dir !== dir) return null
    fvgFrom = i // only a gap completed on this bar is new information
  }
  const sweeps = dir === 1 ? k.lows : k.highs
  const sw = latestIn(sweeps, bos.i - p.sweepLookback, bos.i)
  if (!sw) return null
  const gap = latestIn(dir === 1 ? k.bull : k.bear, Math.max(sw.i0, fvgFrom), i)
  if (!gap) return null

  // Extreme of the move that took the liquidity, up to now.
  let ext = sw.extreme
  for (let j = sw.i0; j <= i; j++) ext = dir === 1 ? Math.min(ext, c[j].l) : Math.max(ext, c[j].h)

  const a = k.atr[i]
  const size = gap.top - gap.bottom
  const entry = dir === 1 ? gap.top - p.fvgEntry * size : gap.bottom + p.fvgEntry * size
  const stop = dir === 1 ? ext - p.stopBufAtr * a : ext + p.stopBufAtr * a
  const risk = (entry - stop) * dir
  if (!(risk >= p.minStopAtr * a && risk <= p.maxStopAtr * a)) return null
  // Must be a resting order: price has to come back to the gap, and must not have been there already.
  if ((c[i].c - entry) * dir <= 0) return null
  for (let j = gap.i + 1; j <= i; j++) {
    if (dir === 1 ? c[j].l <= entry : c[j].h >= entry) return null
  }
  return {
    side: dir === 1 ? 'long' : 'short',
    type: 'limit',
    entry,
    stop,
    target: entry + dir * p.rr * risk,
    expiryBars: p.expiryBars,
    setup: `${setup}:${sw.src}`,
  }
}

function splitByDir(fvgs: FVG[]) {
  return { bull: fvgs.filter((f) => f.dir === 1), bear: fvgs.filter((f) => f.dir === -1) }
}

function splitSweeps(s: Sweep[]) {
  return { lows: s.filter((x) => x.kind === 'low'), highs: s.filter((x) => x.kind === 'high') }
}

/**
 * PB Trading model: after a liquidity sweep, an opposing fair value gap left by the move into
 * the sweep is closed straight through (an inversion). Enter at market on that close, stop past
 * the sweep extreme.
 */
function ifvgEntry(k: SweepCore, i: number, dir: 1 | -1, p: Params): OrderIntent | null {
  const { c } = k
  if (p.ifvgKz) {
    const m = nyClock(c[i].t).min
    const london = m >= 120 && m < 300
    // New York AM from the 9:30 open; Asia from the 8pm New York open. kzLen shortens both windows.
    const nyam = m >= 570 && m < (p.kzLen ? 570 + p.kzLen : 690)
    const asia = m >= 1200 && m < (p.kzLen ? 1200 + p.kzLen : 1320)
    if (!((p.ifvgKz & 1 && london) || (p.ifvgKz & 2 && nyam) || (p.ifvgKz & 4 && asia))) return null
  }
  const sw = latestIn(dir === 1 ? k.lows : k.highs, i - p.sweepLookback, i)
  if (!sw) return null
  let e = sw.i0
  for (let j = sw.i0; j < i; j++) if (dir === 1 ? c[j].l < c[e].l : c[j].h > c[e].h) e = j
  if (i <= e || i - e > (p.ifvgWithin ?? 12)) return null
  // opposing gaps created in the leg into the sweep (or just after it), still not inverted
  const opp = dir === 1 ? k.bear : k.bull
  let gap: FVG | null = null
  for (let q = opp.length - 1; q >= 0; q--) {
    const g = opp[q]
    if (g.i >= i) continue
    if (g.i < e - (p.ifvgLeg ?? 24)) break
    gap = g
    break
  }
  if (!gap) return null
  const edge = dir === 1 ? gap.top : gap.bottom
  const through = (q: number) => (dir === 1 ? c[q].c > edge : c[q].c < edge)
  if (!through(i)) return null
  for (let q = gap.i + 1; q < i; q++) if (through(q)) return null
  const a = k.atr[i]
  const ext = dir === 1 ? Math.min(c[e].l, c[i].l) : Math.max(c[e].h, c[i].h)
  const entry = c[i].c
  const stop = ext - dir * p.stopBufAtr * a
  const risk = (entry - stop) * dir
  if (!(risk >= 0.3 * a && risk <= p.maxStopAtr * a)) return null
  let target = entry + dir * p.rr * risk
  if (k.target) {
    const t = k.target(i, dir, entry, risk)
    if (t === null) return null
    target = t
  }
  return { side: dir === 1 ? 'long' : 'short', type: 'market', entry, stop, target, expiryBars: 1, setup: `ifvg:${sw.src}` }
}

/**
 * SCI ICC (indication, correction, continuation), as taught by the owner:
 *   indication   a break of structure on the high timeframe (daily by default)
 *   correction   the low timeframe (4h) turns against it
 *   continuation the low timeframe breaks back in the high-timeframe direction, past the indication level
 * Entry at the close of that break; stop beyond the correction's extreme; target the nearest untouched
 * high-timeframe swing at least minRR away (or rr × risk). Works on any base chart: the bot runs it on 1h bars.
 * Bar counts (iccMaxBars) are in 5-minute bars and ATR limits in 5-minute terms, so one set of settings
 * means the same thing whichever chart it runs on.
 */
/** A step of an ICC setup as it forms, for heads-up alerts before the entry. */
export interface IccStage {
  /** Bar where the step became known. */
  i: number
  t: number
  /** indication: the daily structure broke; correction: the 4-hour turned against it; cancelled: price closed beyond the protective swing. */
  stage: 'indication' | 'correction' | 'cancelled'
  dir: 1 | -1
  /** The high-timeframe level that broke. */
  level: number
  /** The swing that must hold (the setup is off if price closes beyond it). */
  protect: number
  /** The correction's extreme so far, where the stop would go. */
  ext: number
  close: number
}

function prepareICC(c: Candle[], p: Params, tfMs = M5): SignalFn {
  return runICC(c, p, tfMs)
}

/** Every ICC step (indication, correction, cancelled) on these bars, with the same settings the bot trades. */
export function iccStages(c: Candle[], p: Params, tfMs = M5): IccStage[] {
  const out: IccStage[] = []
  runICC(c, p, tfMs, (x) => out.push(x))
  return out
}

function runICC(c: Candle[], p: Params, tfMs: number, onStage?: (x: IccStage) => void): SignalFn {
  const hiMs = p.iccHi ?? 86_400_000
  const loMs = p.iccLo ?? 14_400_000
  const scale = Math.sqrt(M5 / tfMs)
  const a = Float64Array.from(atr(c), (x) => x * scale)
  const maxBars = Math.max(1, Math.round(((p.iccMaxBars ?? 2016) * M5) / tfMs))
  const H = aggregate(c, hiMs, tfMs)
  const L = aggregate(c, loMs, tfMs)
  const swH = findSwings(H.candles, p.iccPivotHi ?? 2)
  const stH = buildStructure(H.candles, swH)
  const stL = buildStructure(L.candles, findSwings(L.candles, p.iccPivotLo ?? 2))
  const n = c.length
  // Sparse tables for range max/min over base bars, for "untouched" checks.
  const LOG = Math.max(1, Math.ceil(Math.log2(n + 1)))
  const mx: Float64Array[] = [Float64Array.from(c, (b) => b.h)]
  const mn: Float64Array[] = [Float64Array.from(c, (b) => b.l)]
  for (let j = 1; j < LOG; j++) {
    const w = 1 << j, pm = mx[j - 1], pn = mn[j - 1]
    const am = new Float64Array(n), an = new Float64Array(n)
    for (let i = 0; i + w <= n; i++) { am[i] = Math.max(pm[i], pm[i + (w >> 1)]); an[i] = Math.min(pn[i], pn[i + (w >> 1)]) }
    mx.push(am); mn.push(an)
  }
  const rmax = (x: number, y: number) => { if (y < x) return -Infinity; const j = 31 - Math.clz32(y - x + 1); return Math.max(mx[j][x], mx[j][y - (1 << j) + 1]) }
  const rmin = (x: number, y: number) => { if (y < x) return Infinity; const j = 31 - Math.clz32(y - x + 1); return Math.min(mn[j][x], mn[j][y - (1 << j) + 1]) }
  const swAt = swH.map((sw) => ({ ...sw, from: sw.confirmedAt < H.closeIdx.length ? H.closeIdx[sw.confirmedAt] : -1, baseI: H.closeIdx[sw.i] ?? -1 }))
  const out: (OrderIntent | null)[] = new Array(n).fill(null)
  type Setup = { dir: 1 | -1; level: number; protect: number; ext: number; corrected: boolean; start: number }
  const stage = (i: number, kind: IccStage['stage'], x: Setup) =>
    onStage?.({ i, t: c[i].t, stage: kind, dir: x.dir, level: x.level, protect: x.protect, ext: x.ext, close: c[i].c })
  let setup: Setup | null = null
  let prevK = -1, prevKL = -1
  for (let i = 0; i < n; i++) {
    const k = H.lastComplete[i]
    const kl = L.lastComplete[i]
    if (k >= 0 && k !== prevK) {
      const ev = stH.eventAt.get(k)
      if (ev) {
        // Protective swing: the latest confirmed opposite swing before the break.
        let protect = NaN
        for (const sw of swH) {
          if (sw.confirmedAt > k) break
          if (sw.kind === (ev.dir === 1 ? 'low' : 'high')) protect = sw.price
        }
        setup = Number.isFinite(protect) ? { dir: ev.dir, level: ev.level, protect, ext: ev.dir === 1 ? c[i].l : c[i].h, corrected: false, start: i } : null
        if (setup) stage(i, 'indication', setup)
      }
    }
    if (setup) {
      const d = setup.dir
      setup.ext = d === 1 ? Math.min(setup.ext, c[i].l) : Math.max(setup.ext, c[i].h)
      if ((c[i].c - setup.protect) * d < 0) {
        stage(i, 'cancelled', setup)
        setup = null
      } else if (i - setup.start > maxBars) setup = null
    }
    if (setup && kl >= 0 && kl !== prevKL) {
      const d = setup.dir
      if (stL.trend[kl] === -d && !setup.corrected) {
        setup.corrected = true
        stage(i, 'correction', setup)
      }
      const ev = stL.eventAt.get(kl)
      const inSession = !p.iccNy || (() => { const m = nyClock(c[i].t).min; return m >= 570 && m < 960 })()
      if (setup.corrected && ev && ev.dir === d && (c[i].c - setup.level) * d > 0 && stH.trend[k] === d && inSession) {
        const entry = c[i].c
        const stop = setup.ext - d * (p.stopBufAtr ?? 0.1) * a[i]
        const risk = (entry - stop) * d
        if (risk > 0 && risk <= (p.iccMaxStopAtr ?? 30) * a[i]) {
          let target = entry + d * (p.rr ?? 2) * risk
          if (p.iccTarget) {
            // Nearest untouched high-timeframe swing beyond entry, at least minRR away.
            let best = NaN
            for (const sw of swAt) {
              if (sw.from < 0 || sw.from > i || sw.kind !== (d === 1 ? 'high' : 'low')) continue
              const dist = (sw.price - entry) * d
              if (dist < (p.minRR ?? 1) * risk) continue
              const touched = d === 1 ? rmax(sw.baseI + 1, i) >= sw.price : rmin(sw.baseI + 1, i) <= sw.price
              if (touched) continue
              if (!Number.isFinite(best) || (sw.price - best) * d < 0) best = sw.price
            }
            if (Number.isFinite(best)) target = best
            else if (p.iccTarget === 2) target = NaN
          }
          if (Number.isFinite(target)) out[i] = { side: d === 1 ? 'long' : 'short', type: 'market', entry, stop, target, expiryBars: 1, setup: 'icc', ref: { level: setup.level, ext: setup.ext } }
        }
        setup = null
      }
    }
    prevK = k
    prevKL = kl
  }
  return (i) => out[i] ?? null
}

/** Owner's strategy: 1h bias, 15m confirmation, 5m sweep -> BOS -> FVG, 2.5R. */
function prepareLiquidity(c: Candle[], p: Params, tfMs = M5): SignalFn {
  const a = atr(c)
  const h1 = aggregate(c, 3_600_000, tfMs)
  const m15 = aggregate(c, 900_000, tfMs)
  const s1h = buildStructure(h1.candles, findSwings(h1.candles, p.htfPivot))
  const s15 = buildStructure(m15.candles, findSwings(m15.candles, p.mtfPivot))
  const st5 = buildStructure(c, findSwings(c, p.ltfPivot))
  const levels: Level[] = [
    ...htfSwingLevels(m15, p.mtfPivot, '15m-swing'),
    ...htfSwingLevels(h1, p.htfPivot, '1h-swing'),
    ...dayLevels(c, (t) => Math.floor(t / 86_400_000), 'prev-day'),
  ]
  // Daily bias from the previous day's high and low (UTC days):
  // a close beyond yesterday's range sets the direction; a run on one side that closes back
  // inside points the other way; anything else is neutral (no trades).
  const d1 = aggregate(c, 86_400_000, tfMs)
  const dBias = new Int8Array(d1.candles.length)
  for (let k = 1; k < d1.candles.length; k++) {
    const y = d1.candles[k]
    const pv = d1.candles[k - 1]
    if (y.c > pv.h) dBias[k] = 1
    else if (y.c < pv.l) dBias[k] = -1
    else if (y.h > pv.h && y.c < pv.h && !(y.l < pv.l)) dBias[k] = -1
    else if (y.l < pv.l && y.c > pv.l && !(y.h > pv.h)) dBias[k] = 1
  }
  // Untouched liquidity: 1h swings and daily highs/lows not traded through since they formed.
  const n = c.length
  const LOG = Math.ceil(Math.log2(n + 1))
  const mx: Float64Array[] = [Float64Array.from(c, (b) => b.h)]
  const mn: Float64Array[] = [Float64Array.from(c, (b) => b.l)]
  for (let j = 1; j < LOG; j++) {
    const w = 1 << j, pm = mx[j - 1], pn = mn[j - 1]
    const am = new Float64Array(n), an = new Float64Array(n)
    for (let i = 0; i + w <= n; i++) {
      am[i] = Math.max(pm[i], pm[i + (w >> 1)])
      an[i] = Math.min(pn[i], pn[i + (w >> 1)])
    }
    mx.push(am); mn.push(an)
  }
  const rmax = (a0: number, b0: number) => { const j = 31 - Math.clz32(b0 - a0 + 1); return Math.max(mx[j][a0], mx[j][b0 - (1 << j) + 1]) }
  const rmin = (a0: number, b0: number) => { const j = 31 - Math.clz32(b0 - a0 + 1); return Math.min(mn[j][a0], mn[j][b0 - (1 << j) + 1]) }
  const tl: Level[] = [
    ...htfSwingLevels(h1, p.tgtPivot ?? 3, '1h'),
    ...dayLevels(c, (t) => Math.floor(t / 86_400_000), 'day'),
  ].sort((x, y) => x.from - y.from)
  const tHi = tl.filter((l) => l.kind === 'high'), tLo = tl.filter((l) => l.kind === 'low')
  const liqTarget = (i: number, dir: 1 | -1, entry: number, risk: number): number | null => {
    const pool = dir === 1 ? tHi : tLo
    let best: number | null = null
    for (const L of pool) {
      if (L.from >= i) break
      if (i - L.from > (p.tgtMaxAge ?? 2016)) continue
      const dist = (L.price - entry) * dir
      if (dist < (p.minRR ?? 2.5) * risk || dist > (p.maxRR ?? 8) * risk) continue
      const touched = dir === 1 ? rmax(L.from + 1, i) >= L.price : rmin(L.from + 1, i) <= L.price
      if (touched) continue
      const pr = L.price - dir * (p.tgtFront ?? 0) * risk // aim just in front of the level
      if (best === null || (pr - best) * dir < 0) best = pr
    }
    return best
  }
  const core: SweepCore = {
    c,
    atr: a,
    st5,
    ...splitByDir(findFVGs(c, a, p.minFvgAtr)),
    ...splitSweeps(findSweeps(c, levels)),
    target: p.liqTarget ? liqTarget : undefined,
  }
  return (i) => {
    const k1 = h1.lastComplete[i]
    const k15 = m15.lastComplete[i]
    if (k1 < 0 || k15 < 0) return null
    const bias = s1h.trend[k1]
    if (bias === 0 || s15.trend[k15] !== bias) return null
    if (p.dailyBias) {
      const kd = d1.lastComplete[i]
      if (kd < 0 || dBias[kd] !== bias) return null
    }
    if (p.ifvg) return ifvgEntry(core, i, bias as 1 | -1, p)
    return sweepBosFvg(core, i, bias as 1 | -1, p, 'liq')
  }
}

/**
 * Trial: the same setup as Trillion Liquidity, but instead of resting a limit order in the gap,
 * wait for price to tap the gap and then break a 1-bar swing in the trade direction, and enter
 * at market on that close. Stop and 2.5R target as in the base strategy.
 */
function prepareTap(c: Candle[], p: Params, tfMs = M5): SignalFn {
  const base = prepareLiquidity(c, p, tfMs)
  const a = atr(c)
  const micro = findSwings(c, 1)
  const highs = micro.filter((s) => s.kind === 'high')
  const lows = micro.filter((s) => s.kind === 'low')
  /** Newest 1-bar swing of a kind confirmed by bar k whose bar index is above `after`. */
  const newest = (list: typeof micro, k: number, after: number): number => {
    let lo = 0
    let hi = list.length - 1
    let at = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (list[mid].confirmedAt <= k) {
        at = mid
        lo = mid + 1
      } else hi = mid - 1
    }
    return at >= 0 && list[at].i > after ? list[at].price : NaN
  }
  return (i) => {
    for (let j = i - 1; j >= Math.max(0, i - p.expiryBars); j--) {
      const o = base(j)
      if (!o) continue
      const dir = o.side === 'long' ? 1 : -1
      let tapK = -1
      for (let k = j + 1; k <= i; k++) {
        if (dir === 1 ? c[k].l <= o.stop : c[k].h >= o.stop) return null
        if (tapK < 0 && (dir === 1 ? c[k].l <= o.entry : c[k].h >= o.entry)) tapK = k
        if (tapK < 0) continue
        const lvl = newest(dir === 1 ? highs : lows, k, Math.max(j, tapK - 6))
        if (!(Number.isFinite(lvl) && (dir === 1 ? c[k].c > lvl : c[k].c < lvl))) continue
        if (k < i) return null // confirmed on an earlier bar: that was the entry
        const px = c[i].c
        const risk = (px - o.stop) * dir
        if (!(risk > 0) || risk > p.maxStopAtr * a[i]) return null
        return { side: o.side, type: 'market', entry: px, stop: o.stop, target: px + dir * p.rr * risk, expiryBars: 1, setup: `${o.setup}:tap` }
      }
      return null
    }
    return null
  }
}

/**
 * Each bar's volume against the usual volume at that New York time of day: the median of the same
 * five minutes over the last `days` days, not counting the bar itself. 0 until there are five days.
 */
function relVolume(c: Candle[], days: number): Float64Array {
  const out = new Float64Array(c.length)
  const seen = new Map<number, number[]>()
  for (let i = 0; i < c.length; i++) {
    const min = nyClock(c[i].t).min
    let past = seen.get(min)
    if (!past) seen.set(min, (past = []))
    if (past.length >= 5) {
      const usual = [...past].sort((x, y) => x - y)[past.length >> 1]
      out[i] = usual > 0 ? c[i].v / usual : 0
    }
    past.push(c[i].v)
    if (past.length > days) past.shift()
  }
  return out
}

/**
 * Trial: Trillion Liquidity's own signals, kept only when the sweep happened on heavy volume: the
 * busiest bar at the extreme of the move (that bar or either neighbour, within the last 4 hours)
 * traded at least `volMult` times what is usual for that time of day.
 */
function prepareHeavyVolume(c: Candle[], p: Params, tfMs = M5): SignalFn {
  const base = prepareLiquidity(c, p, tfMs)
  const rel = relVolume(c, p.volDays)
  return (i) => {
    const o = base(i)
    if (!o) return null
    let e = i
    for (let j = Math.max(0, i - 48); j <= i; j++) if (o.side === 'long' ? c[j].l < c[e].l : c[j].h > c[e].h) e = j
    const busiest = Math.max(rel[Math.max(0, e - 1)], rel[e], rel[Math.min(i, e + 1)])
    return busiest >= p.volMult ? { ...o, setup: `${o.setup}:vol` } : null
  }
}

/** ICT session model: killzone only, session liquidity, MSS + FVG, 2R. */
function prepareICT(c: Candle[], p: Params): SignalFn {
  const a = atr(c)
  const n = c.length
  const nyMin = new Int16Array(n)
  const nyDay = new Int32Array(n)
  for (let i = 0; i < n; i++) {
    const k = nyClock(c[i].t)
    nyMin[i] = k.min
    nyDay[i] = k.day
  }
  const levels: Level[] = dayLevels(c, (t) => nyClock(t).day, 'prev-day')
  // Asian range (20:00-00:00 NY) and London range (02:00-05:00 NY), watched until 17:00 NY.
  const session = (startMin: number, endMin: number, src: string, watchBars: number) => {
    let hi = -Infinity
    let lo = Infinity
    let open = false
    for (let i = 0; i < n; i++) {
      const m = nyMin[i]
      const inside = startMin < endMin ? m >= startMin && m < endMin : m >= startMin || m < endMin
      if (inside) {
        open = true
        if (c[i].h > hi) hi = c[i].h
        if (c[i].l < lo) lo = c[i].l
      } else if (open) {
        levels.push({ price: hi, kind: 'high', from: i - 1, until: i - 1 + watchBars, src })
        levels.push({ price: lo, kind: 'low', from: i - 1, until: i - 1 + watchBars, src })
        open = false
        hi = -Infinity
        lo = Infinity
      }
    }
  }
  session(20 * 60, 24 * 60, 'asia-range', 204)
  session(2 * 60, 5 * 60, 'london-range', 144)

  const core: SweepCore = {
    c,
    atr: a,
    st5: buildStructure(c, findSwings(c, p.ltfPivot)),
    ...splitByDir(findFVGs(c, a, p.minFvgAtr)),
    ...splitSweeps(findSweeps(c, levels, 400)),
  }
  const inKillzone = (m: number) => (m >= 120 && m < 300) || (m >= 510 && m < 660)
  return (i) => {
    if (!inKillzone(nyMin[i])) return null
    return sweepBosFvg(core, i, 1, p, 'ict') ?? sweepBosFvg(core, i, -1, p, 'ict')
  }
}

/** Widely published scalper: 9/21 EMA cross, on the right side of VWAP and the 200 EMA, RSI agreeing. */
function prepareScalper(c: Candle[], p: Params): SignalFn {
  const closes = Float64Array.from(c, (x) => x.c)
  const fast = ema(closes, p.fast)
  const slow = ema(closes, p.slow)
  const trend = ema(closes, p.trend)
  const r = rsi(closes, 14)
  const vw = vwapDaily(c)
  const a = atr(c)
  return (i) => {
    if (i < 1) return null
    const up = fast[i] > slow[i] && fast[i - 1] <= slow[i - 1]
    const dn = fast[i] < slow[i] && fast[i - 1] >= slow[i - 1]
    const px = c[i].c
    const risk = p.stopAtr * a[i]
    if (!(risk > 0)) return null
    if (up && px > vw[i] && px > trend[i] && r[i] > 50) {
      return { side: 'long', type: 'market', entry: px, stop: px - risk, target: px + p.rr * risk, expiryBars: 1, setup: 'ema-cross' }
    }
    if (dn && px < vw[i] && px < trend[i] && r[i] < 50) {
      return { side: 'short', type: 'market', entry: px, stop: px + risk, target: px - p.rr * risk, expiryBars: 1, setup: 'ema-cross' }
    }
    return null
  }
}

export const STRATEGIES: Record<StrategyId, StrategyDef> = {
  liquidity: {
    id: 'liquidity',
    name: 'Trillion Liquidity',
    blurb: 'Daily bias from the previous day\'s high and low, agreeing 1h and 15m structure, then a 5m liquidity sweep, break of structure and fair value gap entry. Target 2.5R.',
    defaults: {
      htfPivot: 2,
      mtfPivot: 3,
      ltfPivot: 2,
      sweepLookback: 36,
      fvgEntry: 0.5,
      minFvgAtr: 0.1,
      stopBufAtr: 0.1,
      minStopAtr: 0.5,
      maxStopAtr: 4,
      rr: 2.5,
      expiryBars: 12,
      dailyBias: 1,
    },
    grid: { rr: [2, 2.5, 3], fvgEntry: [0, 0.5], sweepLookback: [24, 36] },
    warmup: 1500,
    prepare: prepareLiquidity,
  },
  tap: {
    id: 'tap',
    research: true,
    name: 'Liquidity, tap entry (trial)',
    blurb: 'Same setup as Trillion Liquidity, but enters only after price taps the fair value gap and breaks a small swing back in the trade direction. Target 2.5R. On trial: shadow only.',
    defaults: {
      htfPivot: 2,
      mtfPivot: 3,
      ltfPivot: 2,
      sweepLookback: 36,
      fvgEntry: 0.5,
      minFvgAtr: 0.1,
      stopBufAtr: 0.1,
      minStopAtr: 0.5,
      maxStopAtr: 4,
      rr: 2.5,
      expiryBars: 12,
      dailyBias: 1,
    },
    grid: { rr: [2, 2.5, 3], sweepLookback: [24, 36] },
    warmup: 1500,
    trial: true,
    prepare: prepareTap,
  },
  liqvol: {
    id: 'liqvol',
    research: true,
    name: 'Liquidity, heavy volume (trial)',
    blurb: 'Same setup as Trillion Liquidity, taken only when the liquidity sweep happened on heavy volume: at least 1.5 times what is normal for that time of day over the last 10 days. Target 2.5R. On trial: shadow only.',
    defaults: {
      htfPivot: 2,
      mtfPivot: 3,
      ltfPivot: 2,
      sweepLookback: 36,
      fvgEntry: 0.5,
      minFvgAtr: 0.1,
      stopBufAtr: 0.1,
      minStopAtr: 0.5,
      maxStopAtr: 4,
      rr: 2.5,
      expiryBars: 12,
      dailyBias: 1,
      volMult: 1.5,
      volDays: 10,
    },
    grid: { rr: [2, 2.5, 3], volMult: [1.25, 1.5, 2] },
    warmup: 1500,
    trial: true,
    fixed: true,
    prepare: prepareHeavyVolume,
  },
  pb: {
    id: 'pb',
    research: true,
    name: 'PB inversion (trial)',
    blurb: "PB Trading's entry with your daily bias: after a liquidity sweep, enter when price closes straight back through the opposing fair value gap (an inversion). Target just in front of the next untouched 1h or daily level, at least 1.5R. On trial: shadow only.",
    defaults: {
      htfPivot: 2,
      mtfPivot: 3,
      ltfPivot: 2,
      sweepLookback: 36,
      fvgEntry: 0.5,
      minFvgAtr: 0.1,
      stopBufAtr: 0.1,
      minStopAtr: 0.5,
      maxStopAtr: 4,
      rr: 2.5,
      expiryBars: 12,
      dailyBias: 1,
      ifvg: 1,
      ifvgWithin: 12,
      ifvgLeg: 24,
      liqTarget: 1,
      minRR: 1.5,
      maxRR: 8,
      tgtFront: 0.1,
      tgtPivot: 3,
      tgtMaxAge: 2016,
    },
    grid: { minRR: [1.5, 2], sweepLookback: [24, 36] },
    warmup: 1500,
    trial: true,
    prepare: prepareLiquidity,
  },
  pbopen: {
    id: 'pbopen',
    research: true,
    name: 'PB session opens (trial)',
    blurb: "PB Trading's inversion entry with your daily bias, taken only in the 90 minutes after the 9:30 New York open and the 8pm New York Asia open. Target 2R. On trial: shadow only.",
    defaults: {
      htfPivot: 2,
      mtfPivot: 3,
      ltfPivot: 2,
      sweepLookback: 36,
      fvgEntry: 0.5,
      minFvgAtr: 0.1,
      stopBufAtr: 0.1,
      minStopAtr: 0.5,
      maxStopAtr: 4,
      rr: 2,
      expiryBars: 12,
      dailyBias: 1,
      ifvg: 1,
      ifvgWithin: 12,
      ifvgLeg: 24,
      ifvgKz: 6,
      kzLen: 90,
    },
    grid: { rr: [1.5, 2, 2.5], sweepLookback: [24, 36] },
    warmup: 1500,
    trial: true,
    prepare: prepareLiquidity,
  },
  icc: {
    id: 'icc',
    research: true,
    name: 'SCI ICC (trial)',
    blurb: 'Indication, correction, continuation: a daily break of structure, a 4-hour pullback against it, then a 4-hour break back in the daily direction. Stop beyond the pullback, target the nearest untouched daily swing at least 1R away (2.5R if there is none). For gold only: a high-timeframe swing setup. Runs on 1-hour bars and can hold for days. On trial: shadow only.',
    defaults: {
      iccHi: 86_400_000,
      iccLo: 14_400_000,
      iccPivotHi: 2,
      iccPivotLo: 2,
      iccTarget: 1,
      minRR: 1,
      rr: 2.5,
      stopBufAtr: 0.1,
      iccMaxStopAtr: 30,
      iccMaxBars: 2016,
      iccNy: 0,
    },
    grid: { minRR: [1, 1.5, 2], iccPivotLo: [2, 3] },
    warmup: 2000,
    trial: true,
    tfMs: 3_600_000,
    holdMs: 30 * 86_400_000,
    markets: ['GOLD'],
    prepare: prepareICC,
  },
  ict: {
    id: 'ict',
    research: true,
    name: 'ICT session model',
    blurb: 'London and New York killzones only. Sweep of the Asian range or previous day, structure shift, fair value gap entry. Target 2R.',
    defaults: {
      ltfPivot: 2,
      sweepLookback: 24,
      fvgEntry: 0.5,
      minFvgAtr: 0.1,
      stopBufAtr: 0.1,
      minStopAtr: 0.5,
      maxStopAtr: 4,
      rr: 2,
      expiryBars: 12,
    },
    grid: { rr: [1.5, 2, 3], fvgEntry: [0, 0.5], sweepLookback: [12, 24] },
    warmup: 600,
    prepare: prepareICT,
  },
  scalper: {
    id: 'scalper',
    name: 'VWAP + EMA scalper',
    blurb: '9/21 EMA cross on the right side of VWAP and the 200 EMA, with RSI agreeing. ATR stop, target 2R.',
    defaults: { fast: 9, slow: 21, trend: 200, stopAtr: 1.5, rr: 2 },
    grid: { rr: [1.5, 2, 3], stopAtr: [1, 1.5, 2], slow: [21, 34] },
    warmup: 600,
    prepare: prepareScalper,
  },
}

export const STRATEGY_IDS = Object.keys(STRATEGIES) as StrategyId[]

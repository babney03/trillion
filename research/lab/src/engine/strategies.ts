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

export type StrategyId = 'liquidity' | 'ict' | 'scalper'

export interface StrategyDef {
  id: StrategyId
  name: string
  blurb: string
  defaults: Params
  /** Values tried by the walk-forward check and the bot's weekly re-tune. */
  grid: Record<string, number[]>
  /** Bars of history the strategy needs before its signals are trustworthy. */
  warmup: number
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
  if (p.needFlip && !bos.flip) return null
  const sweeps = dir === 1 ? k.lows : k.highs
  const sw = latestIn(sweeps, bos.i - p.sweepLookback, bos.i)
  if (!sw) return null
  const gap = latestIn(dir === 1 ? k.bull : k.bear, Math.max(sw.i0, fvgFrom), i)
  if (!gap) return null
  // fvgMode 1: the gap must be made by the candles that broke structure.
  if (p.fvgMode === 1 && !(gap.i >= bos.i - 1 && gap.i <= bos.i + 1)) return null
  // fvgMode 2: the gap must sit across the broken level (displacement straight through it).
  if (p.fvgMode === 2 && !(gap.bottom <= bos.level && gap.top >= bos.level)) return null
  // fvgMode 3: either of the above.
  if (p.fvgMode === 3 && !((gap.i >= bos.i - 1 && gap.i <= bos.i + 1) || (gap.bottom <= bos.level && gap.top >= bos.level))) return null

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
  let target = entry + dir * p.rr * risk
  if (k.target) {
    const t = k.target(i, dir, entry, risk)
    if (t === null) return null
    target = t
  }
  return {
    side: dir === 1 ? 'long' : 'short',
    type: 'limit',
    entry,
    stop,
    target,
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
 * Change in state of delivery (CSD), as on the owner's charts: after a liquidity sweep, the
 * run of candles that drove price into the sweep has an opening price where it started.
 * The first close back beyond that opening price is the entry, at market. Stop past the
 * sweep extreme.
 */
function csdEntry(k: SweepCore, i: number, dir: 1 | -1, p: Params): OrderIntent | null {
  const { c } = k
  const sw = latestIn(dir === 1 ? k.lows : k.highs, i - p.sweepLookback, i)
  if (!sw) return null
  // extreme of the move into the sweep, from the first piercing bar up to the bar before this one
  let e = sw.i0
  for (let j = sw.i0; j < i; j++) if (dir === 1 ? c[j].l < c[e].l : c[j].h > c[e].h) e = j
  if (i - e > (p.csdWithin ?? 12) || i <= e) return null
  // the run of opposing candles that delivered price into the extreme
  const opp = (j: number) => (dir === 1 ? c[j].c < c[j].o : c[j].c > c[j].o)
  let j = opp(e) ? e : e - 1
  if (j < 1 || !opp(j)) return null
  while (j - 1 >= 0 && opp(j - 1)) j--
  const lvl = c[j].o
  const beyond = (q: number) => (dir === 1 ? c[q].c > lvl : c[q].c < lvl)
  if (!beyond(i)) return null
  for (let q = e + 1; q < i; q++) if (beyond(q)) return null // only the first close beyond it
  const a = k.atr[i]
  const ext = dir === 1 ? Math.min(c[e].l, c[i].l) : Math.max(c[e].h, c[i].h)
  const entry = c[i].c
  const stop = ext - dir * p.stopBufAtr * a
  const risk = (entry - stop) * dir
  if (!(risk >= (p.csdMinStop ?? 0.3) * a && risk <= p.maxStopAtr * a)) return null
  let target = entry + dir * p.rr * risk
  if (k.target) {
    const t = k.target(i, dir, entry, risk)
    if (t === null) return null
    target = t
  }
  return { side: dir === 1 ? 'long' : 'short', type: 'market', entry, stop, target, expiryBars: 1, setup: `csd:${sw.src}` }
}

/**
 * PB Trading model: after a liquidity sweep, an opposing fair value gap left by the move into
 * the sweep is closed straight through (an inversion). Enter at market on that close, stop past
 * the sweep extreme.
 */
/**
 * SMT divergence (PB Trading): at the sweep, this market made a new low (high) over the lookback
 * while its correlated partner did not. Partner candles are aligned by timestamp.
 */
function smtOk(c: Candle[], e: number, dir: 1 | -1, p: Params): boolean {
  const partner: Candle[] | undefined = (globalThis as any).__partner
  if (!partner) return true
  let map: Map<number, number> = (globalThis as any).__partnerMap
  if (!map || (globalThis as any).__partnerFor !== partner) {
    map = new Map(partner.map((b, j) => [b.t, j]))
    ;(globalThis as any).__partnerMap = map
    ;(globalThis as any).__partnerFor = partner
  }
  const L = p.smtLook ?? 48
  const w = 2
  if (e - L < 0) return false
  const ext = (arr: Candle[], a: number, b: number) => {
    let v = dir === 1 ? Infinity : -Infinity
    for (let j = a; j <= b; j++) v = dir === 1 ? Math.min(v, arr[j].l) : Math.max(v, arr[j].h)
    return v
  }
  const pa = map.get(c[e - L].t), pb = map.get(c[e - w - 1].t), pc = map.get(c[Math.max(0, e - w)].t), pd = map.get(c[e].t)
  if (pa === undefined || pb === undefined || pc === undefined || pd === undefined) return false
  const meNew = dir === 1 ? ext(c, e - w, e) < ext(c, e - L, e - w - 1) : ext(c, e - w, e) > ext(c, e - L, e - w - 1)
  const pNew = dir === 1 ? ext(partner, pc, Math.min(partner.length - 1, pd + w)) < ext(partner, pa, pb) : ext(partner, pc, Math.min(partner.length - 1, pd + w)) > ext(partner, pa, pb)
  return meNew && !pNew
}

function ifvgEntry(k: SweepCore, i: number, dir: 1 | -1, p: Params): OrderIntent | null {
  const { c } = k
  if (p.ifvgKz) {
    const m = nyClock(c[i].t).min
    const london = m >= 120 && m < 300
    const nyam = m >= 570 && m < (p.kzLen ? 570 + p.kzLen : 690)
    const asia = m >= 1200 && m < (p.kzLen ? 1200 + p.kzLen : 1320)
    if (!((p.ifvgKz & 1 && london) || (p.ifvgKz & 2 && nyam) || (p.ifvgKz & 4 && asia))) return null
  }
  const sw = latestIn(dir === 1 ? k.lows : k.highs, i - p.sweepLookback, i)
  if (!sw) return null
  let e = sw.i0
  for (let j = sw.i0; j < i; j++) if (dir === 1 ? c[j].l < c[e].l : c[j].h > c[e].h) e = j
  if (i <= e || i - e > (p.ifvgWithin ?? 12)) return null
  if (p.smt && !smtOk(c, e, dir, p)) return null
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
 * SCI's ICC (indication, correction, continuation), as taught in his ICC update:
 * - Indication: the higher timeframe (4h) closes beyond its last swing; that swing is the level.
 * - Correction: the lower timeframe (1h) turns against it, while the higher-timeframe swing
 *   that protects the move (the higher low) holds.
 * - Continuation: the lower timeframe breaks structure back in the indication's direction while
 *   price is beyond the indication level. Enter at market. Stop past the correction extreme.
 *   Target the next untouched higher-timeframe swing ("next level of sellers/buyers").
 */
function prepareICCsci(c: Candle[], p: Params, tfMs = M5): SignalFn {
  const hiMs = p.iccHi ?? 14_400_000
  const loMs = p.iccLo ?? 3_600_000
  const a = atr(c)
  const H = aggregate(c, hiMs, tfMs)
  const L = aggregate(c, loMs, tfMs)
  const swH = findSwings(H.candles, p.iccPivotHi ?? 2)
  const stH = buildStructure(H.candles, swH)
  const stL = buildStructure(L.candles, findSwings(L.candles, p.iccPivotLo ?? 2))
  const n = c.length
  // range max/min over base bars for "untouched" checks
  const LOG = Math.ceil(Math.log2(n + 1))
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
  let setup: Setup | null = null
  let prevK = -1, prevKL = -1
  for (let i = 0; i < n; i++) {
    const k = H.lastComplete[i]
    const kl = L.lastComplete[i]
    if (k >= 0 && k !== prevK) {
      const ev = stH.eventAt.get(k)
      if (ev) {
        // protective swing: the latest confirmed opposite swing before the break
        let protect = NaN
        for (const sw of swH) {
          if (sw.confirmedAt > k) break
          if (sw.kind === (ev.dir === 1 ? 'low' : 'high')) protect = sw.price
        }
        setup = Number.isFinite(protect) ? { dir: ev.dir, level: ev.level, protect, ext: ev.dir === 1 ? c[i].l : c[i].h, corrected: false, start: i } : null
      }
    }
    if (setup) {
      const d = setup.dir
      setup.ext = d === 1 ? Math.min(setup.ext, c[i].l) : Math.max(setup.ext, c[i].h)
      if ((c[i].c - setup.protect) * d < 0 || i - setup.start > (p.iccMaxBars ?? 2016)) setup = null
    }
    if (setup && kl >= 0 && kl !== prevKL) {
      const d = setup.dir
      if (stL.trend[kl] === -d) setup.corrected = true
      const ev = stL.eventAt.get(kl)
      const inSession = !p.iccNy || (() => { const m = nyClock(c[i].t).min; return m >= 570 && m < 960 })()
      if (setup.corrected && ev && ev.dir === d && (c[i].c - setup.level) * d > 0 && stH.trend[k] === d && inSession) {
        const entry = c[i].c
        const stop = setup.ext - d * (p.stopBufAtr ?? 0.1) * a[i]
        const risk = (entry - stop) * d
        if (risk > 0 && risk <= (p.iccMaxStopAtr ?? 30) * a[i]) {
          let target = entry + d * (p.rr ?? 2) * risk
          if (p.iccTarget) {
            // nearest untouched higher-timeframe swing beyond entry, at least minRR away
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
          if (Number.isFinite(target)) out[i] = { side: d === 1 ? 'long' : 'short', type: 'market', entry, stop, target, expiryBars: 1, setup: 'icc' }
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
  if (p.icc) return prepareICCsci(c, p, tfMs)
  const a = atr(c)
  const h1 = aggregate(c, 3_600_000, tfMs)
  const m15 = aggregate(c, 900_000, tfMs)
  const s1h = buildStructure(h1.candles, findSwings(h1.candles, p.htfPivot))
  const h4 = aggregate(c, 14_400_000, tfMs)
  const s4h = buildStructure(h4.candles, findSwings(h4.candles, 2))
  const s15 = buildStructure(m15.candles, findSwings(m15.candles, p.mtfPivot))
  const st5 = buildStructure(c, findSwings(c, p.ltfPivot))
  const levels: Level[] = [
    ...((p.use15m ?? 1) ? htfSwingLevels(m15, p.lvl15Pivot ?? p.mtfPivot, '15m-swing') : []),
    ...((p.use1h ?? 1) ? htfSwingLevels(h1, p.htfPivot, '1h-swing') : []),
    ...((p.useDay ?? 1) ? dayLevels(c, (t) => Math.floor(t / 86_400_000), 'prev-day') : []),
  ]
  // Daily bias from the previous day's high and low (UTC days).
  const d1 = aggregate(c, 86_400_000, tfMs)
  const dBias = new Int8Array(d1.candles.length)
  for (let k = 1; k < d1.candles.length; k++) {
    const y = d1.candles[k], pv = d1.candles[k - 1]
    let b = 0
    if (y.c > pv.h) b = 1
    else if (y.c < pv.l) b = -1
    else if (y.h > pv.h && y.c < pv.h && !(y.l < pv.l)) b = -1 // took the high, closed back inside
    else if (y.l < pv.l && y.c > pv.l && !(y.h > pv.h)) b = 1 // took the low, closed back inside
    else if (p.dCarry) b = dBias[k - 1]
    dBias[k] = b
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
    ...(p.tgt15 ? htfSwingLevels(m15, 2, '15m') : []),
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
  // Best liquidity zone of the last day: cluster untouched swing points (equal highs/lows stack up)
  // and weight bigger timeframes more. Target the zone with the most weight, not the nearest one.
  type Pt = { i: number; from: number; price: number; w: number }
  const pts = (kind: 'high' | 'low'): Pt[] => {
    const out: Pt[] = []
    for (const sw of findSwings(c, p.zPivot ?? 2)) if (sw.kind === kind) out.push({ i: sw.i, from: sw.confirmedAt, price: sw.price, w: 1 })
    for (const L of htfSwingLevels(m15, 2, '15m')) if (L.kind === kind) out.push({ i: L.from, from: L.from, price: L.price, w: p.w15 ?? 2 })
    for (const L of htfSwingLevels(h1, 2, '1h')) if (L.kind === kind) out.push({ i: L.from, from: L.from, price: L.price, w: p.w1h ?? 3 })
    for (const L of dayLevels(c, (t) => Math.floor(t / 86_400_000), 'day')) if (L.kind === kind) out.push({ i: L.from, from: L.from, price: L.price, w: p.wDay ?? 4 })
    return out.sort((x, y) => x.from - y.from)
  }
  const zHi = pts('high'), zLo = pts('low')
  const zoneTarget = (i: number, dir: 1 | -1, entry: number, risk: number): number | null => {
    const pool = dir === 1 ? zHi : zLo
    const look = p.zLook ?? 288
    const tol = (p.zTol ?? 0.5) * a[i]
    const live: Pt[] = []
    for (const q of pool) {
      if (q.from >= i) break
      if (i - q.i > look && q.w < (p.wDay ?? 4)) continue
      if (i - q.i > 2016) continue
      const touched = dir === 1 ? rmax(Math.max(q.i + 1, 0), i) > q.price : rmin(Math.max(q.i + 1, 0), i) < q.price
      if (!touched && (q.price - entry) * dir >= (p.minRR ?? 2) * risk && (q.price - entry) * dir <= (p.maxRR ?? 10) * risk) live.push(q)
    }
    if (!live.length) return null
    let bestScore = -1, bestPx = 0
    for (const q of live) {
      let score = 0, edge = q.price
      for (const r of live) if (Math.abs(r.price - q.price) <= tol) { score += r.w; edge = dir === 1 ? Math.min(edge, r.price) : Math.max(edge, r.price) }
      const d = (q.price - entry) * dir
      if (score > bestScore || (score === bestScore && d < (bestPx - entry) * dir)) { bestScore = score; bestPx = edge }
    }
    if (bestScore < (p.zMin ?? 1)) return null
    return bestPx - dir * (p.tgtFront ?? 0) * risk // exit at the near edge of the zone
  }
  // PB Blake's liquidity bias: low-resistance liquidity (swings that did not sweep the previous
  // swing, stacked) on one side and high-resistance liquidity (a swing that swept the previous
  // one) as the nearest pool on the other side.
  type LS = { k: number; from: number; price: number; hrl: boolean }
  const lrlSw = findSwings(m15.candles, 2)
  const mk = (kind: 'high' | 'low'): LS[] => {
    const out: LS[] = []
    let prev: number | null = null
    for (const sw of lrlSw) {
      if (sw.kind !== kind) continue
      const from = sw.confirmedAt < m15.closeIdx.length ? m15.closeIdx[sw.confirmedAt] : -1
      const swept = prev !== null && (kind === 'high' ? sw.price > prev : sw.price < prev)
      prev = sw.price
      if (from >= 0) out.push({ k: m15.closeIdx[sw.i] ?? from, from, price: sw.price, hrl: swept })
    }
    return out
  }
  const lsHi = mk('high'), lsLo = mk('low')
  const lrlBias = (i: number): 0 | 1 | -1 => {
    const look = p.lrlLook ?? 576
    const live = (arr: LS[], hi: boolean) =>
      arr.filter((q) => q.from <= i && i - q.k <= look && !(hi ? rmax(q.k + 1, i) > q.price : rmin(q.k + 1, i) < q.price))
    const H = live(lsHi, true), L = live(lsLo, false)
    const need = p.lrlNeed ?? 2
    const hLRL = H.filter((q) => !q.hrl).length, lLRL = L.filter((q) => !q.hrl).length
    const nearestH = H.length ? H.reduce((a, b) => (b.price < a.price ? b : a)) : null
    const nearestL = L.length ? L.reduce((a, b) => (b.price > a.price ? b : a)) : null
    const bull = hLRL >= need && !!nearestL?.hrl
    const bear = lLRL >= need && !!nearestH?.hrl
    return bull && !bear ? 1 : bear && !bull ? -1 : 0
  }
  const core: SweepCore = {
    c,
    atr: a,
    st5,
    ...splitByDir(findFVGs(c, a, p.minFvgAtr)),
    ...splitSweeps(findSweeps(c, levels)),
    target: p.zone ? zoneTarget : p.liqTarget ? liqTarget : undefined,
  }
  const base = (i: number): OrderIntent | null => {
    const k1 = h1.lastComplete[i]
    const k15 = m15.lastComplete[i]
    if (k1 < 0 || k15 < 0) return null
    let bias = s1h.trend[k1]
    if (p.lrl) {
      const lb = lrlBias(i)
      if (p.lrl === 1) {
        if (lb === 0) return null
        if (p.ifvg) return ifvgEntry(core, i, lb, p)
        return sweepBosFvg(core, i, lb, p, 'liq')
      }
      if (lb !== bias) return null // lrl === 2: must agree with the usual bias
    }
    if (p.dBias) {
      const kd = d1.lastComplete[i]
      const db = kd >= 0 ? dBias[kd] : 0
      if (p.dBias === 1) bias = db as typeof bias // daily replaces the 1h bias
      else if (db !== bias) return null // daily and 1h must agree
    }
    if (bias === 0 || (!p.no15 && s15.trend[k15] !== bias)) return null
    if (p.skipSess) {
      const m = nyClock(c[i].t).min
      const bit = m >= 19 * 60 || m < 2 * 60 ? 1 : m < 8 * 60 ? 2 : m < 16 * 60 ? 4 : 8
      if (p.skipSess & bit) return null
    }
    if (p.use4h) {
      const k4 = h4.lastComplete[i]
      if (k4 < 0 || s4h.trend[k4] !== bias) return null
    }
    if (p.ifvg) return ifvgEntry(core, i, bias as 1 | -1, p)
    if (p.csd) return csdEntry(core, i, bias as 1 | -1, p)
    return sweepBosFvg(core, i, bias as 1 | -1, p, 'liq')
  }
  if (!p.confirm) return base
  const micro = findSwings(c, 1)
  // Confirmation entry: wait for price to trade into the gap and then close back out in the trade direction.
  return (i) => {
    for (let j = i - 1; j >= Math.max(0, i - p.expiryBars); j--) {
      const o = base(j)
      if (!o) continue
      const dir = o.side === 'long' ? 1 : -1
      let tapK = -1
      const microOk = (k: number) => {
        // newest 1-bar pivot against us formed between the setup and now, confirmed by now, then broken by this close
        let lvl = NaN
        for (const sw of micro) { if (sw.confirmedAt > k) break; if (sw.i > j && sw.i >= tapK - 6 && sw.kind === (dir === 1 ? 'high' : 'low')) lvl = sw.price }
        return Number.isFinite(lvl) && (dir === 1 ? c[k].c > lvl : c[k].c < lvl)
      }
      const ok = (k: number) => (p.confirm === 2 ? microOk(k) : dir === 1 ? c[k].c > c[k].o && c[k].c > o.entry : c[k].c < c[k].o && c[k].c < o.entry)
      let touched = false
      for (let k = j + 1; k <= i; k++) {
        if (dir === 1 ? c[k].l <= o.stop : c[k].h >= o.stop) return null
        if (!touched && (dir === 1 ? c[k].l <= o.entry : c[k].h >= o.entry)) { touched = true; tapK = k }
        if (touched && ok(k)) {
          if (k < i) return null // already confirmed on an earlier bar
          const px = c[i].c
          let stop = o.stop
          if (p.confirm === 2 && p.tightStop) {
            let ext = dir === 1 ? Infinity : -Infinity
            for (let q = tapK; q <= i; q++) ext = dir === 1 ? Math.min(ext, c[q].l) : Math.max(ext, c[q].h)
            stop = ext - dir * 0.1 * a[i]
          }
          const risk = (px - stop) * dir
          if (p.tightStop && risk < 0.3 * a[i]) return null
          if (!(risk > 0) || risk > p.maxStopAtr * a[i]) return null
          return { side: o.side, type: 'market', entry: px, stop, target: px + dir * p.rr * risk, expiryBars: 1, setup: o.setup + ':confirmed' }
        }
      }
      return null
    }
    return null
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
    blurb: '1h bias, 15m confirmation, 5m liquidity sweep, break of structure and fair value gap entry. Target 2.5R.',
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
    },
    grid: { rr: [2, 2.5, 3], fvgEntry: [0, 0.5], sweepLookback: [24, 36] },
    warmup: 1500,
    prepare: prepareLiquidity,
  },
  ict: {
    id: 'ict',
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

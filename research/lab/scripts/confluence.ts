/**
 * For every setup the live rules take: measure the confluences around it at the moment
 * of entry, then (1) test simple liquidity-draw rules and (2) a walk-forward model that
 * learns from past setups only and scores each new one before it is taken.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { aggregate, atr } from '../src/engine/indicators'
import { buildStructure, dayLevels, findSwings, htfSwingLevels } from '../src/engine/structure'
import { simulate } from '../src/engine/sim'
import { STRATEGIES } from '../src/engine/strategies'
import { contextFn } from '../src/engine/context'
import { nyClock } from '../src/engine/time'
import { withCosts, type Candle, type Trade } from '../src/engine/types'

const cache = process.argv[2]
const now = Math.floor(Date.now() / 86_400_000) * 86_400_000
const MK: [string, 'perp' | 'futures'][] = [['BTCUSDT', 'perp'], ['PAXGUSDT', 'futures'], ['ETHUSDT', 'perp'], ['SOLUSDT', 'perp'], ['BNBUSDT', 'perp'], ['XRPUSDT', 'perp']]
const def = STRATEGIES.liquidity
type Row = { mk: string; t: Trade; x: number[]; y: number; r: number; f: Record<string, number> }
const rows: Row[] = []
for (const [sym, preset] of MK) {
  const f = join(cache, `${sym}-730d-${now}.json`)
  const c: Candle[] = JSON.parse(readFileSync(existsSync(f) ? f : join(cache, `${sym}-730d-${now - 86_400_000}.json`), 'utf8'))
  const n = c.length
  const a = atr(c)
  const ctx = contextFn(c)
  const trades = simulate(c, def.prepare(c, { ...def.defaults, dBias: 2 }, 300_000), { ...withCosts(preset), riskPct: 0.01 }, { from: def.warmup, ctx }).trades.filter((t) => t.reason !== 'end')
  // range max/min
  const LOG = Math.ceil(Math.log2(n + 1)); const mx = [Float64Array.from(c, (b) => b.h)], mn = [Float64Array.from(c, (b) => b.l)]
  for (let j = 1; j < LOG; j++) { const w = 1 << j, am = new Float64Array(n), an = new Float64Array(n); for (let i = 0; i + w <= n; i++) { am[i] = Math.max(mx[j - 1][i], mx[j - 1][i + (w >> 1)]); an[i] = Math.min(mn[j - 1][i], mn[j - 1][i + (w >> 1)]) } mx.push(am); mn.push(an) }
  const rmax = (x: number, y: number) => { if (y < x) return -Infinity; const j = 31 - Math.clz32(y - x + 1); return Math.max(mx[j][x], mx[j][y - (1 << j) + 1]) }
  const rmin = (x: number, y: number) => { if (y < x) return Infinity; const j = 31 - Math.clz32(y - x + 1); return Math.min(mn[j][x], mn[j][y - (1 << j) + 1]) }
  const m15 = aggregate(c, 900_000, 300_000), h1 = aggregate(c, 3_600_000, 300_000), h4 = aggregate(c, 14_400_000, 300_000)
  const s4 = buildStructure(h4.candles, findSwings(h4.candles, 2))
  type P = { i: number; from: number; price: number; w: number; hi: boolean }
  const pts: P[] = []
  for (const s of findSwings(c, 2)) pts.push({ i: s.i, from: s.confirmedAt, price: s.price, w: 1, hi: s.kind === 'high' })
  for (const L of htfSwingLevels(m15, 2, '')) pts.push({ i: L.from, from: L.from, price: L.price, w: 2, hi: L.kind === 'high' })
  for (const L of htfSwingLevels(h1, 2, '')) pts.push({ i: L.from, from: L.from, price: L.price, w: 3, hi: L.kind === 'high' })
  for (const L of dayLevels(c, (t) => Math.floor(t / 86_400_000), '')) pts.push({ i: L.from, from: L.from, price: L.price, w: 4, hi: L.kind === 'high' })
  pts.sort((x, y) => x.from - y.from)
  const idx = new Map(c.map((b, i) => [b.t, i]))
  for (const t of trades) {
    const i = idx.get(t.entryT)! - 1 // last closed bar before the fill
    const d = t.side === 'long' ? 1 : -1
    const R = Math.abs(t.entry - t.stop)
    const live = pts.filter((p) => p.from < i && i - p.i <= (p.w >= 3 ? 2016 : 288) && !(p.hi ? rmax(p.i + 1, i) > p.price : rmin(p.i + 1, i) < p.price))
    // resting liquidity on each side, weighted, clustered into the single best zone per side
    const zone = (hi: boolean) => { let best = 0, dist = 99; const side = live.filter((p) => p.hi === hi); for (const p of side) { let s = 0; for (const q of side) if (Math.abs(q.price - p.price) <= 0.5 * a[i]) s += q.w; const dd = Math.abs(p.price - c[i].c) / R; if (s > best || (s === best && dd < dist)) { best = s; dist = dd } } return { best, dist } }
    const zAhead = zone(d === 1), zBehind = zone(d !== 1)
    const sumIn = (hi: boolean, lo: number, up: number) => live.filter((p) => p.hi === hi && p.price > lo && p.price <= up).reduce((s, p) => s + p.w, 0)
    const e = t.entry, T = t.target
    const pathLiq = d === 1 ? sumIn(true, e, T) : sumIn(false, T, e) // resting liquidity between entry and target (draws price to target)
    const beyond = d === 1 ? sumIn(true, T, e + 6 * R) : sumIn(false, e - 6 * R, T)
    const behind = d === 1 ? sumIn(false, t.stop - 3 * R, t.stop) : sumIn(true, t.stop, t.stop + 3 * R) // liquidity just past the stop (could pull price into it)
    const k4 = h4.lastComplete[i]
    const ny = nyClock(c[i].t).min
    const sess = t.ctx!.session, vol = t.ctx!.vol
    const fr: Record<string, number> = {
      drawAgree: zAhead.best > zBehind.best ? 1 : zAhead.best < zBehind.best ? -1 : 0,
      aheadScore: Math.log1p(zAhead.best), behindScore: Math.log1p(zBehind.best), aheadDist: Math.min(zAhead.dist, 12) / 12,
      pathLiq: Math.log1p(pathLiq), beyond: Math.log1p(beyond), behind: Math.log1p(behind),
      trend4h: k4 >= 0 ? s4.trend[k4] * d : 0, stopAtr: Math.min(R / a[i], 8) / 8, long: d === 1 ? 1 : 0,
      asia: +(sess === 'asia'), london: +(sess === 'london'), newyork: +(sess === 'newyork'),
      volHigh: +(vol === 'high'), volLow: +(vol === 'low'),
      hourSin: Math.sin((2 * Math.PI * ny) / 1440), hourCos: Math.cos((2 * Math.PI * ny) / 1440),
    }
    rows.push({ mk: sym.replace('USDT', ''), t, f: fr, x: Object.values(fr), y: t.r > 0 ? 1 : 0, r: t.r })
  }
}
rows.sort((p, q) => p.t.entryT - q.t.entryT)
const st = (rs: Row[]) => ({ n: rs.length, exp: rs.length ? rs.reduce((s, r) => s + r.r, 0) / rs.length : 0, win: rs.length ? rs.filter((r) => r.y).length / rs.length : 0 })
const show = (label: string, rs: Row[]) => { const s = st(rs); const per = ['BTC', 'PAXG', 'ETH', 'SOL', 'BNB', 'XRP'].map((m) => { const q = st(rs.filter((r) => r.mk === m)); return `${m} ${q.n} ${(q.exp >= 0 ? '+' : '') + q.exp.toFixed(2)}` }).join(' | '); console.log(`${label.padEnd(40)} n=${String(s.n).padStart(4)} win=${(s.win * 100).toFixed(0)}% exp=${(s.exp >= 0 ? '+' : '') + s.exp.toFixed(3)} || ${per}`) }
console.log('--- simple liquidity rules (all six markets, two years, live rules incl. daily bias) ---')
show('all setups', rows)
show('best resting liquidity is ahead (draw)', rows.filter((r) => r.f.drawAgree === 1))
show('best resting liquidity is behind', rows.filter((r) => r.f.drawAgree === -1))
show('resting liquidity between entry and target', rows.filter((r) => r.f.pathLiq > 0))
show('no liquidity between entry and target', rows.filter((r) => r.f.pathLiq === 0))
show('liquidity just past the stop', rows.filter((r) => r.f.behind > 0))
show('nothing just past the stop', rows.filter((r) => r.f.behind === 0))
show('draw ahead AND nothing past stop', rows.filter((r) => r.f.drawAgree === 1 && r.f.behind === 0))

// walk-forward logistic model: train on everything before each month, score that month
const sig = (z: number) => 1 / (1 + Math.exp(-z))
function fit(X: number[][], y: number[], l2 = 1, iters = 400, lr = 0.1) {
  const k = X[0].length; const w = new Array(k + 1).fill(0)
  for (let it = 0; it < iters; it++) {
    const g = new Array(k + 1).fill(0)
    for (let i = 0; i < X.length; i++) { const p = sig(w[k] + X[i].reduce((s, v, j) => s + v * w[j], 0)); const e = p - y[i]; for (let j = 0; j < k; j++) g[j] += e * X[i][j]; g[k] += e }
    for (let j = 0; j <= k; j++) w[j] -= lr * (g[j] / X.length + (j < k ? (l2 * w[j]) / X.length : 0))
  }
  return (x: number[]) => sig(w[k] + x.reduce((s, v, j) => s + v * w[j], 0))
}
const month = (t: number) => Math.floor(t / (30 * 86_400_000))
const months = [...new Set(rows.map((r) => month(r.t.entryT)))].sort((p, q) => p - q)
const scored: (Row & { p: number })[] = []
for (const m of months.slice(6)) { // need six months of history before the first prediction
  const train = rows.filter((r) => month(r.t.exitT) < m)
  const model = fit(train.map((r) => r.x), train.map((r) => r.y))
  for (const r of rows.filter((q) => month(q.t.entryT) === m)) scored.push({ ...r, p: model(r.x) })
}
console.log('--- walk-forward confluence model (each month scored by a model trained only on earlier months) ---')
show('all setups in the scored months', scored)
for (const th of [0.3, 0.33, 0.36, 0.4]) show(`model says P(win) >= ${th}`, scored.filter((r) => r.p >= th))
const half = Math.floor(scored.length / 2)
show('  first half, P>=0.36', scored.slice(0, half).filter((r) => r.p >= 0.36)); show('  second half, P>=0.36', scored.slice(half).filter((r) => r.p >= 0.36))
show('  first half, all', scored.slice(0, half)); show('  second half, all', scored.slice(half))

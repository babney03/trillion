/**
 * Winner study: what was different about a strategy's winning trades, using only what was known when it
 * entered. A pattern found in the live trades counts only if the same split also works on older trades the
 * live ones had no part in, in both halves of that history. Everything else is luck until proven otherwise.
 */
import { atr, ema, rsi, vwapDaily } from './indicators'
import { sessionOf } from './context'
import type { Candle, Side } from './types'

export interface StudyTrade { side: Side; entryT: number; exitT: number; entry: number; stop: number; r: number }

/** Facts at entry. Directional ones are positive when they agree with the trade. */
export const FACTS = {
  trend5d: 'move over the last 5 days, in the trade\'s direction (%)',
  trend24h: 'move over the last 24 hours, in the trade\'s direction (%)',
  move2h: 'move over the last 2 hours, in the trade\'s direction (in average candles)',
  vwapGap: 'distance past the day\'s average price (in average candles)',
  ema200Gap: 'distance past the 200 average (in average candles)',
  rsi: 'momentum (RSI), in the trade\'s direction',
  vol: 'candle size against the last 10 days (1 = normal)',
  volume: 'volume in the last 30 minutes against the last 10 days (1 = normal)',
  straight: 'how straight the last 4 hours were (0 = chop, 1 = one way)',
  stopPct: 'stop size (% of price)',
} as const
export type Fact = keyof typeof FACTS
export type Studied = StudyTrade & { facts: Record<Fact, number>; session: string; best: number }

const DAY = 288
/** Facts from bars that had closed before the trade was entered. Trades without 10 days of history are dropped. */
export function studyTrades(c: Candle[], trades: StudyTrade[]): Studied[] {
  const close = Float64Array.from(c, (b) => b.c)
  const a = atr(c), e = ema(close, 200), rs = rsi(close, 14), vw = vwapDaily(c)
  const sa = new Float64Array(c.length + 1), sv = new Float64Array(c.length + 1), sm = new Float64Array(c.length + 1)
  for (let i = 0; i < c.length; i++) {
    sa[i + 1] = sa[i] + a[i] / close[i]
    sv[i + 1] = sv[i] + c[i].v
    sm[i + 1] = sm[i] + (i ? Math.abs(close[i] - close[i - 1]) : 0)
  }
  const out: Studied[] = []
  for (const t of trades) {
    let lo = 0, hi = c.length
    while (lo < hi) { const m = (lo + hi) >> 1; if (c[m].t < t.entryT) lo = m + 1; else hi = m }
    const i = lo - 1
    if (i < 10 * DAY || lo >= c.length) continue
    const d = t.side === 'long' ? 1 : -1, px = close[i], risk = Math.abs(t.entry - t.stop)
    const mean = (s: Float64Array, n: number) => (s[i + 1] - s[i + 1 - n]) / n
    const path = sm[i + 1] - sm[i + 1 - 48]
    // Entry prices may come from another feed: measure the best point reached from this feed's own open.
    let best = 0
    for (let k = lo; k < c.length && c[k].t <= t.exitT; k++) best = Math.max(best, (d * ((d > 0 ? c[k].h : c[k].l) - c[lo].o)) / ((risk / t.entry) * c[lo].o))
    out.push({
      ...t, best, session: sessionOf(t.entryT),
      facts: {
        trend5d: d * (px / close[i - 5 * DAY] - 1) * 100,
        trend24h: d * (px / close[i - DAY] - 1) * 100,
        move2h: (d * (px - close[i - 24])) / a[i],
        vwapGap: (d * (px - vw[i])) / a[i],
        ema200Gap: (d * (px - e[i])) / a[i],
        rsi: d > 0 ? rs[i] : 100 - rs[i],
        vol: a[i] / px / (mean(sa, 10 * DAY) || 1),
        volume: mean(sv, 6) / (mean(sv, 10 * DAY) || 1),
        straight: path > 0 ? Math.abs(px - close[i - 48]) / path : 0,
        stopPct: (risk / t.entry) * 100,
      },
    })
  }
  return out
}

export interface Group { n: number; won: number; avg: number; se: number }
export function group(t: { r: number }[]): Group {
  const n = t.length
  if (!n) return { n: 0, won: 0, avg: 0, se: 0 }
  const avg = t.reduce((s, x) => s + x.r, 0) / n
  const sd = n > 1 ? Math.sqrt(t.reduce((s, x) => s + (x.r - avg) ** 2, 0) / (n - 1)) : 0
  return { n, won: t.filter((x) => x.r > 0).length / n, avg, se: sd / Math.sqrt(n) }
}

export interface Split { name: string; about: string; cut?: number; live: [Group, Group]; past: [Group, Group]; halves: [number, number]; holds: boolean }
/**
 * Split trades in two by each fact, at the past trades' middle value, and by side and session.
 * `holds`: the past agrees with the live trades about which side is better, in both of its halves, by more
 * than two standard errors overall. `live[1]` and `past[1]` are the "more of it" side.
 */
export function splits(live: Studied[], past: Studied[]): Split[] {
  const ordered = [...past].sort((x, y) => x.entryT - y.entryT), mid = ordered.length >> 1
  const make = (name: string, about: string, yes: (t: Studied) => boolean, cut?: number): Split => {
    const two = (t: Studied[]): [Group, Group] => [group(t.filter((x) => !yes(x))), group(t.filter(yes))]
    const gap = (g: [Group, Group]) => (g[0].n && g[1].n ? g[1].avg - g[0].avg : 0)
    const l = two(live), p = two(ordered), halves: [number, number] = [gap(two(ordered.slice(0, mid))), gap(two(ordered.slice(mid)))]
    const sign = Math.sign(gap(l)), g = gap(p)
    return { name, about, cut, live: l, past: p, halves, holds: sign !== 0 && halves.every((h) => Math.sign(h) === sign) && Math.sign(g) === sign && Math.abs(g) > 2 * Math.hypot(p[0].se, p[1].se) }
  }
  const out = (Object.keys(FACTS) as Fact[]).map((k) => {
    const v = ordered.map((t) => t.facts[k]).sort((x, y) => x - y), cut = v[v.length >> 1] ?? 0
    return make(k, FACTS[k], (t) => t.facts[k] >= cut, cut)
  })
  out.push(make('short', 'shorts against longs', (t) => t.side === 'short'))
  for (const s of ['asia', 'london', 'newyork', 'late']) out.push(make(s, `${s} session against the rest`, (t) => t.session === s))
  return out
}

/** An entry rule written as "volume>=1,vol>=1.25,late<1": every part must be true. */
export function parseIdea(text: string): (t: Studied) => boolean {
  const parts = text.split(',').map((raw) => {
    const m = raw.trim().match(/^(\w+)\s*(>=|<)\s*(-?\d+(?:\.\d+)?)$/)
    const known = m && (m[1] in FACTS || ['short', 'asia', 'london', 'newyork', 'late'].includes(m[1]))
    if (!m || !known) throw new Error(`cannot read "${raw.trim()}": write a known fact, >= or <, and a number`)
    return { k: m[1], min: m[2] === '>=', x: Number(m[3]) }
  })
  const value = (t: Studied, k: string) => (k in FACTS ? t.facts[k as Fact] : k === 'short' ? +(t.side === 'short') : +(t.session === k))
  return (t) => parts.every((p) => (p.min ? value(t, p.k) >= p.x : value(t, p.k) < p.x))
}

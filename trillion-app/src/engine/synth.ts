import { nyClock } from './time'
import type { Candle } from './types'

/**
 * Made-up price action that behaves like the market does now. Real 5-minute bars from the days most
 * like the last two weeks are cut into random pieces a few hours long and joined, each piece kept at
 * its own time of day, into charts that never happened. The coin-flip version of the same chart
 * mirrors bars at random, which keeps their size, timing and volume but removes any pattern in
 * direction: whatever a strategy earns there is luck and costs.
 */

const M5 = 300_000
const DAY = 86_400_000
const PER_DAY = DAY / M5
/** Days behind "now" and behind each day it is compared with. */
export const LOOK = 14

export interface DayInfo { day: number; /** Average daily range, % of price. */ range: number; /** Size of the net move over the summed daily moves, 0 to 1: how one-way it has been, up or down. */ trend: number }

/** The market's character over the `LOOK` days up to and including each day. */
export function dayInfo(c: Candle[]): DayInfo[] {
  const days = new Map<number, { o: number; h: number; l: number; c: number; n: number }>()
  for (const b of c) {
    const k = Math.floor(b.t / DAY), d = days.get(k)
    if (!d) days.set(k, { o: b.o, h: b.h, l: b.l, c: b.c, n: 1 })
    else {
      d.h = Math.max(d.h, b.h)
      d.l = Math.min(d.l, b.l)
      d.c = b.c
      d.n++
    }
  }
  const list = [...days].filter(([, d]) => d.n > PER_DAY * 0.8).sort((a, b) => a[0] - b[0])
  const out: DayInfo[] = []
  for (let i = LOOK; i < list.length; i++) {
    const w = list.slice(i - LOOK + 1, i + 1).map(([, d]) => d)
    const moves = w.reduce((s, d) => s + Math.abs(Math.log(d.c / d.o)), 0)
    out.push({
      day: list[i][0],
      range: (100 * w.reduce((s, d) => s + (d.h - d.l) / d.o, 0)) / LOOK,
      trend: moves > 0 ? Math.min(1, Math.abs(Math.log(w[LOOK - 1].c / w[0].o)) / moves) : 0,
    })
  }
  return out
}

/** The `take` days whose run-up looks most like the run-up to the last day. The last two weeks always count. */
export function similarDays(info: DayInfo[], take = 60): number[] {
  if (!info.length) throw new Error('not enough days of prices')
  const now = info[info.length - 1]
  const spread = (f: (d: DayInfo) => number) => {
    const m = info.reduce((s, d) => s + f(d), 0) / info.length
    return Math.sqrt(info.reduce((s, d) => s + (f(d) - m) ** 2, 0) / info.length) || 1
  }
  const sr = spread((d) => Math.log(d.range)), st = spread((d) => d.trend)
  const far = (d: DayInfo) => Math.hypot(Math.log(d.range / now.range) / sr, (d.trend - now.trend) / st)
  const recent = new Set(info.slice(-LOOK).map((d) => d.day))
  return [...info].sort((a, b) => Number(recent.has(b.day)) - Number(recent.has(a.day)) || far(a) - far(b)).slice(0, take).map((d) => d.day).sort((a, b) => a - b)
}

interface Piece { /** Open, high, low, close against the previous close, as logs. */ o: number; h: number; l: number; c: number; /** Volume against the usual for that time of day. */ v: number }

export interface Source { bars: Map<number, Piece>; days: { week: number[]; weekend: number[] }; usual: Float64Array; price: number; end: number; /** Added to every bar so the charts drift, on average, as the last 60 days did. */ drift: number }

const isWeekend = (day: number) => [0, 6].includes(new Date(day * DAY).getUTCDay())
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]

export function makeSource(c: Candle[], pool: number[]): Source {
  const bars = new Map<number, Piece>()
  const seen = new Map<number, number[]>()
  const all = new Map<number, number[]>()
  for (let i = 1; i < c.length; i++) {
    const b = c[i], p = c[i - 1]
    const min = nyClock(b.t).min
    const past = seen.get(min) ?? []
    const usual = past.length >= 5 ? median(past) : 0
    if (usual > 0 && b.t - p.t === M5) {
      const L = (x: number) => Math.log(x / p.c)
      bars.set(b.t, { o: L(b.o), h: L(b.h), l: L(b.l), c: L(b.c), v: b.v / usual })
    }
    past.push(b.v)
    if (past.length > 10) past.shift()
    seen.set(min, past)
    const slot = Math.floor((b.t % DAY) / M5)
    all.set(slot, [...(all.get(slot) ?? []), b.v])
  }
  const usual = Float64Array.from({ length: PER_DAY }, (_, k) => median(all.get(k) ?? [1]) || 1)
  const last = c[c.length - 1]
  // Chosen days can lean one way far more than the market does now, which would flatter anything that
  // follows a trend. Swap their lean for the drift of the last 60 days.
  const days = { week: pool.filter((d) => !isWeekend(d)), weekend: pool.filter(isWeekend) }
  const lean = (list: number[]) => {
    const set = new Set(list)
    let sum = 0, n = 0
    for (const [t, p] of bars) if (set.has(Math.floor(t / DAY))) (sum += p.c), n++
    return n ? sum / n : 0
  }
  const chosen = days.weekend.length ? (5 * lean(days.week) + 2 * lean(days.weekend)) / 7 : lean(days.week)
  const back = c[Math.max(0, c.length - 1 - 60 * PER_DAY)]
  const drift = Math.log(last.c / back.c) / ((last.t - back.t) / M5) - chosen
  return { bars, days, usual, price: last.c, end: last.t, drift }
}

export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface MakeOptions { /** Average length of a real piece, in hours. */ hours?: number; /** Coin-flip market: mirror bars at random. */ flip?: boolean }

/** One made-up chart of `days` days. The same seed always gives the same chart. */
export function makeMarket(src: Source, days: number, seed: number, { hours = 6, flip = false }: MakeOptions = {}): Candle[] {
  const r = rng(seed)
  // The coin has its own stream, so the plain and the coin-flip chart of a seed use the same pieces.
  const coin = rng(seed ^ 0x5bd1e995)
  const cut = M5 / (hours * 3_600_000)
  const start = (Math.floor(src.end / DAY) + 1) * DAY
  const out: Candle[] = []
  let px = src.price
  let day = -1
  let size = 1
  for (let i = 0; i < days * PER_DAY; i++) {
    const t = start + i * M5
    const slot = i % PER_DAY
    const list = isWeekend(Math.floor(t / DAY)) && src.days.weekend.length ? src.days.weekend : src.days.week
    if (slot === 0 && day >= 0) day = list.includes(day + 1) ? day + 1 : -1
    if (day < 0 || r() < cut || !src.bars.has(day * DAY + slot * M5)) {
      let tries = 0
      do day = list[Math.floor(r() * list.length)]
      while (!src.bars.has(day * DAY + slot * M5) && ++tries < 200)
      size = Math.exp((r() - 0.5) * 0.4) // each piece up to about 20% quieter or livelier
    }
    const p = src.bars.get(day * DAY + slot * M5) ?? { o: 0, h: 0, l: 0, c: 0, v: 1 }
    const s = flip && coin() < 0.5 ? -size : size
    const lean = flip ? 0 : src.drift
    const at = (x: number) => px * Math.exp(x * s + lean)
    const c = at(p.c)
    out.push({ t, o: at(p.o), h: at(s > 0 ? p.h : p.l), l: at(s > 0 ? p.l : p.h), c, v: p.v * src.usual[slot] })
    px = c
  }
  return out
}

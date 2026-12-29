import { describe, expect, it } from 'vitest'
import { dayInfo, LOOK, makeMarket, makeSource, similarDays } from '../src/engine/synth'
import { M5, randomWalk } from './helpers'

const DAY = 86_400_000
const real = randomWalk(60 * 288, 5, 20_000)
const info = dayInfo(real)
const src = makeSource(real, similarDays(info, 30))

describe('made-up markets', () => {
  it('compares days on what came before them and always keeps the last two weeks', () => {
    expect(info).toHaveLength(60 - LOOK)
    const days = similarDays(info, 30)
    expect(days).toHaveLength(30)
    for (const d of info.slice(-LOOK)) expect(days).toContain(d.day)
    // A day's description does not change when later days are added.
    expect(dayInfo(real.slice(0, 40 * 288))).toEqual(info.slice(0, 40 - LOOK))
  })
  it('makes clean, unbroken bars that start after the real ones', () => {
    const c = makeMarket(src, 10, 1)
    expect(c).toHaveLength(2880)
    expect(c[0].t).toBeGreaterThan(real[real.length - 1].t)
    c.forEach((b, i) => {
      if (i) expect(b.t - c[i - 1].t).toBe(M5)
      expect(b.h).toBeGreaterThanOrEqual(Math.max(b.o, b.c) - 1e-9)
      expect(b.l).toBeLessThanOrEqual(Math.min(b.o, b.c) + 1e-9)
      expect(b.l).toBeGreaterThan(0)
      expect(b.v).toBeGreaterThan(0)
    })
  })
  it('gives the same chart for the same seed and a new one for another', () => {
    expect(makeMarket(src, 3, 7)).toEqual(makeMarket(src, 3, 7))
    expect(makeMarket(src, 3, 8)[500].c).not.toBe(makeMarket(src, 3, 7)[500].c)
  })
  it('keeps the real bar sizes', () => {
    const size = (c: typeof real) => c.reduce((s, b) => s + (b.h - b.l) / b.o, 0) / c.length
    const pool = new Set([...src.days.week, ...src.days.weekend])
    const made = Array.from({ length: 10 }, (_, k) => makeMarket(src, 20, k)).flat()
    expect(size(made) / size(real.filter((b) => pool.has(Math.floor(b.t / DAY))))).toBeCloseTo(1, 1)
  })
  it('drifts like the last 60 days even when the chosen days all lean one way', () => {
    const days = info.map((d) => d.day)
    const net = (d: number) => { const b = real.filter((x) => Math.floor(x.t / DAY) === d); return b[b.length - 1].c / b[0].o }
    const rising = makeSource(real, [...days].sort((a, b) => net(b) - net(a)).slice(0, 15))
    const perDay = (n: number) => Array.from({ length: n }, (_, k) => { const c = makeMarket(rising, 30, k); return Math.log(c[c.length - 1].c / c[0].o) / 30 }).reduce((a, b) => a + b, 0) / n
    const lean = [...rising.days.week, ...rising.days.weekend].reduce((s, d) => s + Math.log(net(d)), 0) / 15
    const want = Math.log(real[real.length - 1].c / real[0].c) / 60
    expect(Math.abs(perDay(40) - want)).toBeLessThan(Math.abs(lean - want) / 4)
  })
  it('the coin-flip chart has the same candles with random direction', () => {
    const a = makeMarket(src, 20, 3), b = makeMarket(src, 20, 3, { flip: true })
    let same = 0
    a.forEach((x, i) => {
      const y = b[i]
      expect(y.v).toBe(x.v)
      expect(Math.log(y.h / y.l)).toBeCloseTo(Math.log(x.h / x.l), 9)
      if (Math.sign(x.c - x.o) === Math.sign(y.c - y.o)) same++
    })
    expect(same / a.length).toBeGreaterThan(0.45)
    expect(same / a.length).toBeLessThan(0.55)
  })
})

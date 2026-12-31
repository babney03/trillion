import { describe, expect, it } from 'vitest'
import { initState } from '../src/bot/core'
import { learn } from '../src/bot/learn'
import { onApp } from '../src/bot/shown'
import { STRATEGIES, STRATEGY_IDS } from '../src/engine/strategies'
import { group, parseIdea, splits, studyTrades, type Studied, type StudyTrade } from '../src/engine/study'
import type { Candle } from '../src/engine/types'

const M5 = 300_000, T0 = Date.UTC(2026, 0, 5)
const bars: Candle[] = Array.from({ length: 4000 }, (_, i) => {
  const o = 100 + i * 0.01, c = o + 0.01
  return { t: T0 + i * M5, o, h: c + 0.05, l: o - 0.05, c, v: 10 }
})
const trade = (i: number, over: Partial<StudyTrade> = {}): StudyTrade => ({ side: 'long', entryT: T0 + i * M5, exitT: T0 + (i + 5) * M5, entry: bars[i].o, stop: bars[i].o - 1, r: 1, ...over })

describe('winner study', () => {
  it('uses only bars that had closed before the entry', () => {
    const i = 3500, spoiled = bars.map((b, k) => (k >= i ? { ...b, h: b.h * 2, l: b.l / 2, c: b.c * 1.5, v: 9999 } : b))
    expect(studyTrades(spoiled, [trade(i)])[0].facts).toEqual(studyTrades(bars, [trade(i)])[0].facts)
  })
  it('reads direction from the trade\'s side and drops trades without enough history', () => {
    const [long, short] = studyTrades(bars, [trade(3500), trade(3500, { side: 'short', stop: bars[3500].o + 1 })])
    expect(long.facts.trend24h).toBeGreaterThan(0)
    expect(short.facts.trend24h).toBeCloseTo(-long.facts.trend24h, 10)
    expect(studyTrades(bars, [trade(100)])).toHaveLength(0)
  })
  const make = (n: number, r: (busy: boolean, k: number) => number): Studied[] =>
    studyTrades(bars, Array.from({ length: n }, (_, k) => trade(3000 + (k % 900)))).map((t, k) => ({ ...t, entryT: T0 + k * M5, r: r(k % 2 === 1, k), facts: { ...t.facts, volume: k % 2 ? 2 : 0.5 } }))
  const hold = (l: Studied[], p: Studied[]) => splits(l, p).find((s) => s.name === 'volume')!
  it('a pattern holds only when the older trades agree, in both halves', () => {
    const live = make(40, (b, k) => (b ? 1 : -1) + (k % 3) * 0.1)
    expect(hold(live, make(400, (b, k) => (b ? 0.5 : -0.5) + (k % 3) * 0.1)).holds).toBe(true)
    expect(hold(live, make(400, (b, k) => (b ? -0.5 : 0.5) + (k % 3) * 0.1)).holds).toBe(false) // opposite in the past
    expect(hold(live, make(400, (b, k) => (b === k < 200 ? 1 : -0.2) + (k % 3) * 0.1)).holds).toBe(false) // one half only
  })
  it('reads ideas and refuses ones it does not know', () => {
    const [t] = make(2, () => 1)
    expect(parseIdea('volume<1, late<1')(t)).toBe(true)
    expect(parseIdea('volume>=1')(t)).toBe(false)
    expect(() => parseIdea('moon>=1')).toThrow(/cannot read/)
    expect(group([]).n).toBe(0)
  })
})

describe('strategies in research', () => {
  it('only the live strategies show, on markets that trade or have traded paper money', () => {
    expect(STRATEGY_IDS.filter((id) => !STRATEGIES[id].research)).toEqual(['liquidity', 'scalper'])
    const s = initState(T0)
    expect(Object.values(s.tracks).filter(onApp).map((t) => t.id).sort()).toEqual(['BTC:liquidity', 'GOLD:liquidity', 'NAS100:liquidity', 'OIL:liquidity', 'SP500:liquidity'])
    expect(onApp({ ...s.tracks['GOLD:scalper'], takenN: 3 })).toBe(true) // resting, not gone
    expect(onApp({ ...s.tracks['BTC:ict'], status: 'active', takenN: 3 })).toBe(false)
  })
  it('a research strategy never goes back to paper money by itself; a live one does', () => {
    const s = initState(T0)
    const win = { side: 'long', setup: 't', entryT: T0, exitT: T0 + M5, entry: 100, exit: 102, stop: 99, target: 102, qty: 0, pnl: 0, fees: 0, r: 2, reason: 'target', bars: 1, taken: false } as const
    for (let k = 0; k < 40; k++) (learn(s.tracks['BTC:ict'], { ...win }, T0), learn(s.tracks['BTC:scalper'], { ...win }, T0))
    expect([s.tracks['BTC:ict'].status, s.tracks['BTC:scalper'].status]).toEqual(['benched', 'active'])
  })
})

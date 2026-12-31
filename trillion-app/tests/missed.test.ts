import { describe, expect, it } from 'vitest'
import { missedCycle } from '../netlify/lib/meme'
import { initState } from '../src/meme/core'
import { average, due, follow, initMissed, isMissedState, JUDGE, MISSED, record, retry, RUG, ruleCall, settle, stopCall, toFollow, type Follow, type Missed } from '../src/meme/missed'
import type { Candidate, Candle, Position, RugVerdict } from '../src/meme/types'

// Made-up tokens and prices only.
const T0 = Date.parse('2026-12-24T12:00:00Z')
const MIN = 60_000
const cand = (x: Partial<Candidate> = {}): Candidate => ({
  mint: 'A',
  pair: 'PA',
  symbol: 'TEST',
  name: 'Test token',
  dex: 'pumpswap',
  priceUsd: 1,
  liqUsd: 100_000,
  fdv: 1_000_000,
  ageMin: 3 * 1440,
  vol: { m5: 30_000, h1: 60_000, h24: 400_000 },
  txns: { m5: { buys: 60, sells: 20 }, h1: { buys: 400, sells: 300 } },
  chg: { m5: 4, h1: 6, h6: 10, h24: 30 },
  ...x,
})
const calm = { m5: 1_000, h1: 60_000, h24: 400_000 }
const ok = (mint: string): RugVerdict => ({ mint, at: T0, ok: true, score: 1, reasons: [] })
const bad = (mint: string): RugVerdict => ({ mint, at: T0, ok: false, score: 90, reasons: ['Mint authority still on'] })
const f = (x: Partial<Follow> = {}): Follow => ({ mint: 'A', pair: 'PA', symbol: 'TEST', at: T0, px: 1, liq: 100_000, miss: ['Volume surge'], safe: true, tries: 0, ...x })
const c = (i: number, o: number, h: number, l: number, cl: number): Candle => [T0 + i * MIN, o, h, l, cl]
const flat = () => Array.from({ length: 45 }, (_, i) => c(i, 1, 1.01, 0.99, 1))
const END = T0 + 47 * MIN
const out = (x: Partial<Missed> = {}): Missed => ({ mint: 'A', pair: 'PA', symbol: 'TEST', at: T0, px: 1, miss: ['Volume surge'], safe: true, out: 'quiet', peak: 0, low: 0, tight: -0.03, wide: -0.03, tightHow: 'time', wideHow: 'time', ...x })

describe('missed movers: who is followed', () => {
  it('takes near misses first, and leaves out what the bot holds or could not trade', () => {
    const bot = initState(T0)
    bot.accounts.early.positions = [{ mint: 'HELD' } as Position]
    const pools = [cand({ mint: 'FAR', vol: calm, ageMin: 20_000 }), cand({ mint: 'NEAR', vol: calm }), cand({ mint: 'HELD' }), cand({ mint: 'TINY', liqUsd: 5_000 })]
    expect(toFollow(initMissed(T0), bot, pools, T0).map((x) => x.mint)).toEqual(['NEAR', 'FAR'])
  })

  it('names every reason, including the rug check and passing every rule', () => {
    const bot = initState(T0)
    const m = initMissed(T0)
    expect(follow(m, bot, cand({ vol: calm, ageMin: 20_000 }), bad('A'), T0)).toMatchObject({ miss: ['Volume surge', 'Age', RUG], safe: false })
    expect(follow(m, bot, cand({ mint: 'B' }), ok('B'), T0)).toMatchObject({ miss: ['A stronger setup that scan'], safe: true })
    bot.cooldown['early:C'] = T0 + MIN
    expect(follow(m, bot, cand({ mint: 'C' }), ok('C'), T0).miss).toEqual(['Sold it recently'])
  })

  it('does not repeat a token for two hours, unless it comes within one rule of a buy', () => {
    const bot = initState(T0)
    const m = initMissed(T0)
    const far = cand({ vol: calm, ageMin: 20_000 })
    follow(m, bot, far, ok('A'), T0)
    expect(toFollow(m, bot, [far], T0 + 60 * MIN)).toEqual([])
    const near = cand({ vol: calm })
    expect(toFollow(m, bot, [near], T0 + 10 * MIN).length).toBe(1)
    follow(m, bot, near, ok('A'), T0 + 10 * MIN)
    expect(m.open.length).toBe(1)
    expect(m.open[0].at).toBe(T0 + 10 * MIN)
    expect(toFollow(m, bot, [near], T0 + 20 * MIN)).toEqual([])
    expect(toFollow(m, bot, [far], T0 + 131 * MIN).length).toBe(1)
  })

  it('drops a token the bot buys after all', () => {
    const bot = initState(T0)
    const m = initMissed(T0)
    follow(m, bot, cand({ vol: calm }), ok('A'), T0)
    bot.accounts.early.positions = [{ mint: 'A' } as Position]
    toFollow(m, bot, [], T0 + 5 * MIN)
    expect(m.open).toEqual([])
  })
})

describe('missed movers: what would have happened', () => {
  it('a clean run is a winner with either stop, after costs', () => {
    const r = settle(f(), [c(0, 1, 1.05, 0.98, 1.04), c(1, 1.04, 1.25, 1.03, 1.2)], 100_000, END)
    expect(r).toMatchObject({ out: 'ran', tightHow: 'target', wideHow: 'target' })
    expect(r.tight).toBeCloseTo(r.wide)
    expect(r.tight).toBeGreaterThan(0.12)
    expect(r.tight).toBeLessThan(0.18)
    expect(r.peak).toBeCloseTo(0.25)
  })

  it('tells the two stops apart: a 6% dip then a run is lost at 5% and won at 8%', () => {
    const r = settle(f(), [c(0, 1, 1.01, 0.94, 0.96), c(1, 0.96, 1.3, 0.96, 1.25)], 100_000, END)
    expect(r).toMatchObject({ out: 'ran', tightHow: 'stop', wideHow: 'target' })
    expect(r.tight).toBeLessThan(-0.05)
    expect(r.wide).toBeGreaterThan(0.1)
    const m = initMissed(T0)
    record(m, r)
    // It ran, but the bot's own stop would have been hit first, so it is not a real missed winner.
    expect(m.tally.all).toMatchObject({ n: 1, ran: 1, caught: 0 })
  })

  it('assumes the fall came first when one minute holds both, and ignores prices outside the hold', () => {
    expect(settle(f(), [c(0, 1, 1.3, 0.8, 1)], 100_000, END).out).toBe('crashed')
    const r = settle(f(), [c(-3, 1, 2, 0.5, 1), ...flat(), c(46, 1, 2, 0.5, 1)], 100_000, END)
    expect(r).toMatchObject({ out: 'quiet', tightHow: 'time' })
    expect(r.tight).toBeLessThan(0)
    // Quiet tokens skip minutes: no candle at the time limit still ends the trade.
    expect(settle(f(), [c(2, 1, 1.02, 0.99, 1.01)], 100_000, END).tightHow).toBe('time')
  })

  it('a pulled or vanished pool loses the money, unless the bot was already out', () => {
    expect(settle(f(), flat(), 500, END)).toMatchObject({ out: 'crashed', tightHow: 'liquidity' })
    expect(settle(f(), [], 0, END)).toMatchObject({ out: 'crashed', tight: -1, tightHow: 'gone' })
    const won = settle(f(), [c(0, 1, 1.2, 0.99, 1.2), c(5, 1, 1, 0.01, 0.01)], 0, END)
    expect(won).toMatchObject({ out: 'ran', tightHow: 'target' })
    expect(won.tight).toBeGreaterThan(0.1)
  })
})

describe('missed movers: fees', () => {
  it('replays a pump.fun coin at its real fee', () => {
    const run = [c(0, 1e-4, 1.25e-4, 0.99e-4, 1.2e-4)]
    const plain = settle(f({ mint: 'Xpump', px: 1e-4 }), run, 100_000, END, 100)
    const real = settle(f({ mint: 'Xpump', px: 1e-4, dex: 'pumpswap', quote: 'SOL' }), run, 100_000, END, 100)
    expect(plain.tight - real.tight).toBeCloseTo(0.02, 2)
  })
})

describe('missed movers: the record', () => {
  it('counts a rule on its own only when it was the one thing in the way', () => {
    const m = initMissed(T0)
    record(m, out({ out: 'ran', tight: 0.14 }))
    record(m, out({ miss: ['Volume surge', 'Age'], out: 'crashed', safe: false }))
    expect(m.tally['any:Volume surge']).toMatchObject({ n: 2, ran: 1, crashed: 1 })
    expect(m.tally['only:Volume surge'].n).toBe(1)
    expect(m.tally['only:Age']).toBeUndefined()
    expect(m.tally.safe.n).toBe(1)
    expect(m.tally.all).toMatchObject({ n: 2, caught: 1 })
  })

  it('judges nothing before 30 results, then only when the range is clear of zero', () => {
    const m = initMissed(T0)
    for (let i = 0; i < JUDGE - 1; i++) record(m, out({ tight: -0.08 + (i % 3) / 100, wide: -0.11 + (i % 2) / 100 }))
    expect(ruleCall(m.tally['only:Volume surge']).text).toMatch(/29 of 30/)
    expect(stopCall(m.tally.safe).tone).toBe('idle')
    record(m, out({ tight: -0.08, wide: -0.11 }))
    expect(ruleCall(m.tally['only:Volume surge']).text).toBe('Worth keeping')
    expect(stopCall(m.tally.safe).text).toMatch(/5% stop is doing better/)
    const a = average(m.tally.safe, 'diff')
    expect(a.lo).toBeLessThan(a.mean)
    expect(a.hi).toBeGreaterThan(a.mean)
    const mixed = initMissed(T0)
    for (let i = 0; i < 40; i++) record(mixed, out({ tight: i % 2 ? 0.14 : -0.12, wide: i % 2 ? 0.12 : -0.1 }))
    expect(stopCall(mixed.tally.safe).text).toMatch(/No clear difference/)
    expect(ruleCall(mixed.tally['only:Volume surge']).text).toBe('No clear effect')
  })

  it('keeps the list short while the totals keep counting, and gives up on a token without prices', () => {
    const m = initMissed(T0)
    for (let i = 0; i < MISSED.keep + 5; i++) record(m, out({ mint: `M${i}` }))
    expect(m.done.length).toBe(MISSED.keep)
    expect(m.tally.all.n).toBe(MISSED.keep + 5)
    m.open = [f()]
    expect(due(m, T0 + 45 * MIN)).toEqual([])
    expect(due(m, T0 + 46 * MIN).length).toBe(1)
    for (let i = 0; i < MISSED.tries; i++) retry(m, m.open[0])
    expect(m.open).toEqual([])
    expect(m.lost).toBe(1)
  })

  it('starts again when the rules it was measured under change', () => {
    const m = initMissed(T0)
    expect(isMissedState(m)).toBe(true)
    expect(isMissedState({ ...m, key: 'old rules' })).toBe(false)
    expect(isMissedState(null)).toBe(false)
  })
})

describe('missed movers: the server job', () => {
  it('writes only its own record, and never the trading state', async () => {
    const saved: string[] = []
    const store = { get: async () => null, setJSON: async (k: string) => void saved.push(k) } as any
    const bot = initState(T0)
    // The verdict is already known, so nothing is fetched.
    bot.board = [{ ...cand({ vol: calm }), stage: 'liquid' }]
    bot.rug.A = ok('A')
    const before = structuredClone(bot)
    const m = await missedCycle(bot, T0, store)
    expect(m.open.map((x) => x.mint)).toEqual(['A'])
    expect(saved).toEqual(['meme/missed'])
    expect(bot).toEqual(before)
  })

  it('keeps the old record when the rules change, and starts a new one', async () => {
    const old = { ...initMissed(T0), key: 'old rules', tally: { all: { n: 5 } } }
    const saved: Record<string, any> = {}
    const m = await missedCycle(initState(T0), T0, { get: async () => old, setJSON: async (k: string, v: unknown) => void (saved[k] = v) } as any)
    expect(saved['meme/missed-until-2026-12-24']).toEqual(old)
    expect(saved['meme/missed']).toEqual(m)
    expect(m.tally).toEqual({})
  })

  it('waits its turn when the price feed refuses, without using up a token or following more', async () => {
    const now = T0 + 50 * MIN
    const m0 = { ...initMissed(T0), open: Array.from({ length: MISSED.donePerTick + 1 }, (_, i) => `P${i + 1}`).map((pair, i) => f({ mint: pair, pair, at: T0 + i })) }
    let candles = 0
    const real = globalThis.fetch
    globalThis.fetch = (async (u: string) => {
      if (String(u).includes('dexscreener')) return new Response(JSON.stringify({ pairs: m0.open.map((x) => ({ pairAddress: x.pair, liquidity: { usd: 100_000 } })) }))
      if (++candles > 1) return new Response('', { status: 429 })
      return new Response(JSON.stringify({ data: { attributes: { ohlcv_list: [[(T0 + 5 * MIN) / 1000, 1, 1.01, 0.99, 1, 10]] } } }))
    }) as typeof fetch
    try {
      const bot = initState(T0)
      bot.board = [{ ...cand({ vol: calm }), stage: 'liquid' }]
      bot.rug.A = { ...ok('A'), at: now }
      const m = await missedCycle(bot, now, { get: async () => m0, setJSON: async () => {} } as any)
      expect(m.done.map((x) => x.mint)).toEqual(['P1'])
      expect(m.open.map((x) => x.mint)).toEqual(Array.from({ length: MISSED.donePerTick }, (_, i) => `P${i + 2}`))
      expect(m.open.every((x) => x.tries === 0)).toBe(true)
      expect(m.lost).toBe(0)
      expect(candles).toBe(2)
    } finally {
      globalThis.fetch = real
    }
  })
})

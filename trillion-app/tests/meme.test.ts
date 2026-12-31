import { describe, expect, it } from 'vitest'
import { initState, RULES, RULES_V, shortlist, step, underRules, type TickInput } from '../src/meme/core'
import { costsFor, swapFee } from '../src/meme/fees'
import { buyFill, COSTS, impact, sellFill, walkExits, type ExitRule } from '../src/meme/sim'
import { diffInterval, meanInterval, statsFor, verdictFor } from '../src/meme/stats'
import { earlyChecks, fromDex, MIN_AGE_MIN, rugVerdict, STRATEGIES, tradable } from '../src/meme/strategies'
import type { Candidate, Candle, MemeTrade, Position, RugVerdict } from '../src/meme/types'

// Made-up tokens and prices only.
const T0 = Date.parse('2026-12-24T12:00:00Z')
const MIN = 60_000

const cand = (x: Partial<Candidate> = {}): Candidate => ({
  mint: 'MintAAAA1111',
  pair: 'PoolAAAA1111',
  symbol: 'TEST',
  name: 'Test token',
  dex: 'pumpswap',
  priceUsd: 0.001,
  liqUsd: 100_000,
  fdv: 1_000_000,
  ageMin: 3 * 1440,
  vol: { m5: 30_000, h1: 60_000, h24: 400_000 },
  txns: { m5: { buys: 60, sells: 20 }, h1: { buys: 400, sells: 300 } },
  chg: { m5: 4, h1: 6, h6: 10, h24: 30 },
  ...x,
})

const pos = (x: Partial<Position> = {}): Position => ({
  id: 'p1',
  strategy: 'early',
  mint: 'MintAAAA1111',
  pair: 'PoolAAAA1111',
  symbol: 'TEST',
  openedAt: T0,
  signalPx: 1,
  entryPx: 1.02,
  qty: 98,
  costUsd: 100,
  stopPx: 0.95,
  targetPx: 1.18,
  peakPx: 1,
  liqAtEntry: 100_000,
  checkedTo: T0,
  missing: 0,
  lastPx: 1,
  lastLiq: 100_000,
  reason: 'test',
  ...x,
})

const c = (i: number, o: number, h: number, l: number, cl: number): Candle => [T0 + i * MIN, o, h, l, cl]
const QUICK: ExitRule = STRATEGIES.early.exits

describe('meme fills', () => {
  it('charges impact, delay and fees on the way in and out', () => {
    expect(impact(1000, 100_000)).toBeCloseTo(1000 / 51_000)
    const b = buyFill(1, 100, 100_000)
    expect(b.entryPx).toBeGreaterThan(1.01)
    // A round trip at an unchanged price loses roughly 2.5–3% on a small trade.
    const back = sellFill(1, b.qty, 100_000)
    expect(1 - back / 100).toBeGreaterThan(0.02)
    expect(1 - back / 100).toBeLessThan(0.035)
  })

  it('a drained pool pays out no more than the dollars left in it', () => {
    // $100 of tokens dumped into a pool with $25 on the dollar side.
    expect(sellFill(1, 100, 50)).toBeLessThan(25)
    expect(sellFill(1, 100, 50)).toBeLessThan(sellFill(1, 100, 100_000) / 4)
  })
})

describe('pump.fun fees', () => {
  const pump = { mint: 'Coin1pump', dex: 'pumpswap', quote: 'SOL' }
  // At $100 a SOL, a price of 0.001 is a $1M coin, or 10,000 SOL.
  it('charges a small coin about 1% and a big one 0.3%, by its value in SOL', () => {
    expect(swapFee(pump, 0.00003, 100)).toBe(0.0125)
    expect(swapFee(pump, 0.0001, 100)).toBe(0.012)
    expect(swapFee(pump, 0.001, 100)).toBe(0.0095)
    expect(swapFee(pump, 0.02, 100)).toBe(0.003)
    // The same dollar value is more SOL when SOL is cheap, so a lower fee.
    expect(swapFee(pump, 0.001, 20)).toBeLessThan(swapFee(pump, 0.001, 100))
    // On the edge of a row the next row applies.
    expect(swapFee(pump, 42 / 1e6, 100)).toBe(0.012)
  })
  it('uses the dollar table for dollar pools, and the ordinary fee everywhere else', () => {
    expect(swapFee({ ...pump, quote: 'USDC' }, 0.001, null)).toBe(0.01)
    expect(swapFee({ ...pump, dex: 'raydium' }, 0.001, 100)).toBe(COSTS.swapFee)
    expect(swapFee({ ...pump, mint: 'SomeOtherCoin' }, 0.001, 100)).toBe(COSTS.swapFee)
    expect(swapFee({ mint: 'Coin1pump' }, 0.001, 100)).toBe(COSTS.swapFee)
    expect(swapFee({ ...pump, dex: 'pumpfun' }, 0.001, 100)).toBe(0.0125)
  })
  it('never flatters a trade when the SOL price is missing', () => {
    for (const sol of [null, undefined, 0]) expect(swapFee(pump, 0.02, sol)).toBe(0.012)
  })
  it('costs a small pump.fun coin about two points more for the round trip', () => {
    const trip = (c: typeof COSTS) => 1 - sellFill(1, buyFill(1, 100, 100_000, c).qty, 100_000, c) / 100
    expect(trip(costsFor(pump, 0.0001, 100)) - trip(COSTS)).toBeCloseTo(0.018, 2)
  })
})

describe('meme exits on 1-minute candles', () => {
  it('assumes the stop is hit first when one candle touches both', () => {
    const w = walkExits(pos(), [c(0, 1, 1.25, 0.9, 1.2)], QUICK, T0 + 10 * MIN)
    expect(w.hit).toMatchObject({ kind: 'stop', px: 0.95, why: 'Stop: down 5%' })
    // A position bought under an older, wider stop keeps it, and says so.
    const old = walkExits(pos({ stopPx: 0.92 }), [c(0, 1, 1.01, 0.94, 0.95), c(1, 0.95, 0.96, 0.91, 0.92)], QUICK, T0 + 10 * MIN)
    expect(old.hit).toMatchObject({ kind: 'stop', px: 0.92, why: 'Stop: down 8%' })
  })

  it('fills a gap through the stop at the open, not the stop', () => {
    const w = walkExits(pos(), [c(0, 1, 1.01, 0.99, 1), c(1, 0.8, 0.82, 0.7, 0.75)], QUICK, T0 + 10 * MIN)
    expect(w.hit).toMatchObject({ kind: 'stop', px: 0.8 })
  })

  it('takes the target', () => {
    const w = walkExits(pos(), [c(0, 1, 1.05, 0.98, 1.04), c(1, 1.04, 1.2, 1.03, 1.15)], QUICK, T0 + 10 * MIN)
    expect(w.hit).toMatchObject({ kind: 'target', px: 1.18 })
  })

  it('arms the trailing stop after the candle that made the peak', () => {
    const cs = [c(0, 1, 1.1, 0.99, 1.09), c(1, 1.09, 1.1, 1.03, 1.04)]
    const w = walkExits(pos(), cs, QUICK, T0 + 10 * MIN)
    expect(w.hit?.kind).toBe('trail')
    expect(w.hit?.px).toBeCloseTo(1.1 * 0.95)
  })

  it('leaves after the time limit, and ignores old and unfinished candles', () => {
    const p = pos({ checkedTo: T0 + 2 * MIN })
    const flat = Array.from({ length: 50 }, (_, i) => c(i, 1, 1.01, 0.99, 1))
    const w = walkExits(p, flat, QUICK, T0 + 50 * MIN)
    expect(w.hit).toMatchObject({ kind: 'time' })
    expect(w.hit!.t).toBe(T0 + 44 * MIN)
    expect(w.hit!.why).toMatch(/^Time: 45 min without a result/)
    // The candle still forming is not used.
    const early = walkExits(pos(), [c(0, 1, 1.01, 0.5, 1)], QUICK, T0 + 30_000)
    expect(early.hit).toBeNull()
  })
})

describe('two-day minimum age', () => {
  const hot = { txns: { m5: { buys: 60, sells: 20 }, h1: { buys: 400, sells: 200 } }, chg: { m5: 4, h1: 12, h6: 10, h24: 30 } }
  it('holds for every strategy, including the random baseline', () => {
    for (const id of ['early', 'momentum', 'random'] as const) {
      expect(STRATEGIES[id].signal(cand({ ...hot, ageMin: MIN_AGE_MIN }))).not.toBeNull()
      expect(STRATEGIES[id].signal(cand({ ...hot, ageMin: MIN_AGE_MIN - 1 }))).toBeNull()
    }
    expect(tradable(cand({ ageMin: MIN_AGE_MIN - 1 }))).toBe(false)
  })
})

describe('meme rug check and signals', () => {
  const clean = { mintAuthority: null, freezeAuthority: null, transferFee: { pct: 0 }, risks: [], score_normalised: 1, totalMarketLiquidity: 95_000, rugged: false }

  it('passes a clean token and blocks the classic traps', () => {
    expect(rugVerdict(clean, 'm', 100_000, T0).ok).toBe(true)
    const v = rugVerdict({ ...clean, mintAuthority: 'abc', freezeAuthority: 'def' }, 'm', 100_000, T0)
    expect(v.ok).toBe(false)
    expect(v.reasons.join(' ')).toMatch(/Mint authority.*Freeze authority/)
    expect(rugVerdict({ ...clean, totalMarketLiquidity: 4.47 }, 'm', 2_500_000, T0).reasons[0]).toMatch(/Real liquidity \$4/)
    expect(rugVerdict({ ...clean, risks: [{ name: 'Large Amount of LP Unlocked', level: 'danger' }] }, 'm', 100_000, T0).ok).toBe(false)
    expect(rugVerdict(null, 'm', 100_000, T0).ok).toBe(false)
  })

  it('early breakout fires before the move, not after it', () => {
    expect(STRATEGIES.early.signal(cand())).toMatch(/Volume 6\.0× its hourly pace/)
    expect(STRATEGIES.early.signal(cand({ chg: { m5: 4, h1: 40, h6: 50, h24: 80 } }))).toBeNull()
    expect(STRATEGIES.early.signal(cand({ txns: { m5: { buys: 30, sells: 30 }, h1: { buys: 400, sells: 300 } } }))).toBeNull()
    expect(STRATEGIES.early.signal(cand({ liqUsd: 20_000 }))).toBeNull()
  })

  it('the checklist on screen is the rule the bot trades: each broken rule alone stops the buy', () => {
    expect(earlyChecks(cand()).every((x) => x.ok)).toBe(true)
    const breaks: [string, Partial<Candidate>][] = [
      ['Volume surge', { vol: { m5: 9_000, h1: 60_000, h24: 400_000 } }],
      ['Buys against sells, 5 min', { txns: { m5: { buys: 30, sells: 25 }, h1: { buys: 400, sells: 300 } } }],
      ['Number of buys, 5 min', { txns: { m5: { buys: 19, sells: 2 }, h1: { buys: 400, sells: 300 } } }],
      ['Price, last 5 min', { chg: { m5: 11, h1: 6, h6: 10, h24: 30 } }],
      ['Price, last hour', { chg: { m5: 4, h1: 16, h6: 10, h24: 30 } }],
      ['Liquidity', { liqUsd: 49_000 }],
      ['Volume, 24 hours', { vol: { m5: 30_000, h1: 60_000, h24: 49_000 } }],
      ['Market value', { fdv: 3e9 }],
      ['Age', { ageMin: 8 * 1440 }],
      ['Age', { ageMin: MIN_AGE_MIN - 1 }],
    ]
    for (const [label, x] of breaks) {
      expect(earlyChecks(cand(x)).filter((q) => !q.ok).map((q) => q.label)).toEqual([label])
      expect(STRATEGIES.early.signal(cand(x))).toBeNull()
    }
  })

  it('reads a DexScreener pair and refuses non-meme pools', () => {
    const p = { chainId: 'solana', dexId: 'raydium', pairAddress: 'P', baseToken: { address: 'M', symbol: 'FROG' }, quoteToken: { symbol: 'SOL' }, priceUsd: '0.002', liquidity: { usd: 80000 }, pairCreatedAt: T0 - 120 * MIN, volume: { h1: 10 }, priceChange: { h24: 12 } }
    expect(fromDex(p, T0)).toMatchObject({ symbol: 'FROG', ageMin: 120, liqUsd: 80000 })
    expect(fromDex({ ...p, quoteToken: { symbol: 'FAKE' } }, T0)).toBeNull()
    expect(fromDex({ ...p, chainId: 'base' }, T0)).toBeNull()
    expect(fromDex({ ...p, priceUsd: '1.001', priceChange: { h24: 0.1 } }, T0)).toBeNull()
  })
})

describe('meme bot cycle', () => {
  const ok = (mint: string): RugVerdict => ({ mint, at: T0, ok: true, score: 1, reasons: [] })
  const input = (x: Partial<TickInput>): TickInput => ({ now: T0, pools: [], held: {}, candles: {}, picks: [], verdicts: [], solPx: 100, errors: [], ms: 1, ...x })

  it('buys with 10% of available cash, capped at 1% of the pool, and only one early setup a cycle', () => {
    const s = initState(T0)
    const a = cand({ mint: 'A', pair: 'PA', symbol: 'AAA' })
    const b = cand({ mint: 'B', pair: 'PB', symbol: 'BBB', liqUsd: 60_000 })
    const picks = shortlist(s, [a, b], T0, () => 0.99).filter((p) => p.strategy === 'early')
    expect(picks.length).toBe(2)
    step(s, input({ pools: [a, b], picks, verdicts: [ok('A'), ok('B')] }))
    const early = s.accounts.early
    expect(early.positions.length).toBe(1)
    expect(early.positions[0].costUsd).toBeCloseTo(100)
    expect(early.cash).toBeCloseTo(900)
    // 5% stop, and the baseline trades with the same exits so the comparison is fair.
    expect(early.positions[0].stopPx / early.positions[0].signalPx).toBeCloseTo(0.95)
    expect(STRATEGIES.random.exits).toEqual(STRATEGIES.early.exits)
    // A big account in a thin pool is capped at 1% of the pool.
    const s2 = initState(T0)
    s2.accounts.early.cash = 10_000
    const thin = cand({ mint: 'C', pair: 'PC', liqUsd: 50_000 })
    step(s2, input({ pools: [thin], picks: shortlist(s2, [thin], T0, () => 0.99).filter((p) => p.strategy === 'early'), verdicts: [ok('C')] }))
    expect(s2.accounts.early.positions[0].costUsd).toBeCloseTo(50_000 * COSTS.maxPoolShare)
  })

  it('never buys a token the rug check blocked', () => {
    const s = initState(T0)
    const a = cand({ mint: 'A', pair: 'PA' })
    step(s, input({ pools: [a], picks: shortlist(s, [a], T0, () => 0.99), verdicts: [{ mint: 'A', at: T0, ok: false, score: 80, reasons: ['Mint authority still on'] }] }))
    expect(s.accounts.early.positions.length).toBe(0)
    expect(s.log.some((l) => l.agent === 'rug' && /blocked: Mint authority/.test(l.msg))).toBe(true)
  })

  it('puts every token on the board with how far it got, and keeps what a trade chart needs', () => {
    const s = initState(T0)
    const buy = cand({ mint: 'A', pair: 'PA' })
    const rug = cand({ mint: 'B', pair: 'PB' })
    const quiet = cand({ mint: 'C', pair: 'PC', vol: { m5: 1_000, h1: 60_000, h24: 400_000 } })
    const thin = cand({ mint: 'D', pair: 'PD', liqUsd: 5_000 })
    const pools = [buy, rug, quiet, thin]
    const picks = shortlist(s, pools, T0, () => 0.99).filter((p) => p.strategy === 'early')
    step(s, input({ pools, picks, verdicts: [ok('A'), { mint: 'B', at: T0, ok: false, score: 80, reasons: ['Mint authority still on'] }] }))
    expect(s.board!.map((b) => [b.mint, b.stage])).toEqual([['A', 'bought'], ['B', 'blocked'], ['C', 'liquid'], ['D', 'scanned']])
    expect(s.board![1].blocked).toEqual(['Mint authority still on'])
    const [t] = step(s, input({ now: T0 + 50 * MIN, held: { PA: { priceUsd: 0.0002, liqUsd: 9_000 } } }))
    expect(t).toMatchObject({ pair: 'PA', signalPx: 0.001 })
    // Next cycle's board is that cycle's, and A is no longer "bought".
    expect(s.board).toEqual([])
  })

  it('treats pulled liquidity and a vanished pool as the losses they are, then cools down', () => {
    const s = initState(T0)
    s.accounts.early.cash = 900
    s.accounts.early.positions = [pos({ pair: 'PA', mint: 'A', checkedTo: T0 }), pos({ id: 'p2', pair: 'PB', mint: 'B', checkedTo: T0 })]
    const t1 = step(s, input({ now: T0 + 5 * MIN, held: { PA: { priceUsd: 0.3, liqUsd: 9_000 }, PB: null } }))
    expect(t1.map((t) => t.exit)).toEqual(['liquidity'])
    expect(t1[0].pct).toBeLessThan(-0.7)
    step(s, input({ now: T0 + 10 * MIN, held: { PB: null } }))
    const t3 = step(s, input({ now: T0 + 15 * MIN, held: { PB: null } }))
    expect(t3[0]).toMatchObject({ exit: 'gone', proceedsUsd: 0, pnl: -100 })
    expect(s.accounts.early.positions.length).toBe(0)
    // No buying straight back in.
    const again = cand({ mint: 'A', pair: 'PA' })
    expect(shortlist(s, [again], T0 + 20 * MIN, () => 0.99).filter((p) => p.strategy === 'early')).toEqual([])
  })
})

describe('what the bot saw', () => {
  const ok: RugVerdict = { mint: 'Apump', at: T0, ok: true, score: 7, reasons: [] }
  const input = (x: Partial<TickInput>): TickInput => ({ now: T0, pools: [], held: {}, candles: {}, picks: [], verdicts: [], solPx: 100, errors: [], ms: 1, ...x })
  const coin = cand({ mint: 'Apump', pair: 'PA', quote: 'SOL', hype: { x: 'account', links: 2, boosts: 50 } })
  const buy = () => {
    const s = initState(T0)
    step(s, input({ pools: [coin], picks: shortlist(s, [coin], T0, () => 0.99).filter((p) => p.strategy === 'early'), verdicts: [ok] }))
    return s
  }

  it('is kept from the buy through to the closed trade', () => {
    const s = buy()
    const seen = { ageMin: 4320, liqUsd: 100_000, dex: 'pumpswap', quote: 'SOL', rug: 7, fee: 0.0095, sol: 100, hype: { x: 'account', links: 2, boosts: 50 }, chg: coin.chg, vol: coin.vol, txns: coin.txns }
    expect(s.accounts.early.positions[0].seen).toMatchObject(seen)
    const [t] = step(s, input({ now: T0 + 50 * MIN, held: { PA: { priceUsd: 0.001, liqUsd: 100_000 } }, candles: { PA: [[T0 + 44 * MIN, 0.001, 0.001, 0.001, 0.001]] } }))
    expect(t.seen).toMatchObject(seen)
  })

  it('charges the real fee both ways, and keeps the last SOL price when the feed fails', () => {
    const s = buy()
    const c = costsFor(coin, 0.001, 100)
    const { qty } = buyFill(0.001, 1000 * RULES.sizeFrac, 100_000, c)
    expect(s.accounts.early.positions[0].qty).toBeCloseTo(qty)
    const [t] = step(s, input({ now: T0 + 50 * MIN, solPx: null, held: { PA: { priceUsd: 0.001, liqUsd: 100_000 } }, candles: { PA: [[T0 + 44 * MIN, 0.001, 0.001, 0.001, 0.001]] } }))
    expect(t.proceedsUsd).toBeCloseTo(sellFill(0.001, qty, 100_000, c))
  })

  it('an older position without the record still closes, at the fee it was bought with', () => {
    const s = initState(T0)
    s.accounts.early.positions = [pos({ mint: 'Oldpump', pair: 'PO' })]
    const [t] = step(s, input({ now: T0 + 50 * MIN, held: { PO: { priceUsd: 1, liqUsd: 100_000 } }, candles: { PO: [[T0 + 44 * MIN, 1, 1, 1, 1]] } }))
    expect(t.proceedsUsd).toBeCloseTo(sellFill(1, 98, 100_000))
    expect('seen' in t).toBe(false)
  })

  it('reads the free hype signs from the feed', () => {
    const p = { chainId: 'solana', dexId: 'pumpswap', pairAddress: 'P', baseToken: { address: 'M', symbol: 'FROG' }, quoteToken: { symbol: 'SOL' }, priceUsd: '0.002', liquidity: { usd: 80000 }, pairCreatedAt: T0 }
    const hype = (url: string | null, more = {}) => fromDex({ ...p, info: { socials: url ? [{ type: 'twitter', url }] : [], websites: [{}] }, ...more }, T0)!.hype
    expect(hype('https://x.com/frog_coin?s=20')).toEqual({ x: 'account', links: 2, boosts: 0 })
    expect(hype('https://x.com/someone/status/123', { boosts: { active: 30 } })).toEqual({ x: 'post', links: 2, boosts: 30 })
    expect(hype('https://x.com/i/communities/99')!.x).toBe('other')
    expect(hype(null)).toEqual({ x: null, links: 1, boosts: 0 })
    expect(fromDex(p, T0)!.hype).toEqual({ x: null, links: 0, boosts: 0 })
  })

  it('stamps the rule change once on a running bot, and judges only trades opened since', () => {
    const s = initState(T0)
    delete s.rules
    step(s, input({ now: T0 + 5 * MIN }))
    step(s, input({ now: T0 + 10 * MIN }))
    expect(s.rules).toEqual({ v: RULES_V, at: T0 + 5 * MIN })
    expect(s.log.filter((l) => /New rules/.test(l.msg)).length).toBe(1)
    const at = (openedAt: number) => ({ openedAt }) as MemeTrade
    expect(underRules(s, [at(T0), at(T0 + 5 * MIN)])).toEqual([at(T0 + 5 * MIN)])
  })
})

describe('meme profitability verdict', () => {
  const trade = (pct: number, strategy: MemeTrade['strategy'] = 'early'): MemeTrade => ({ id: String(Math.random()), strategy, mint: 'm', symbol: 'X', openedAt: 0, closedAt: 1, entryPx: 1, exitPx: 1, costUsd: 100, proceedsUsd: 100 * (1 + pct), pnl: 100 * pct, pct, frictionUsd: 2.5, exit: 'target', reason: '', exitReason: '' })

  it('says too early under 30 trades', () => {
    const ts = [trade(0.18), trade(0.18), trade(-0.08)]
    expect(verdictFor('early', statsFor(ts), ts, null).head).toBe('Too early to tell')
  })

  it('calls a losing record losing, and a lucky market not proven', () => {
    const losing = Array.from({ length: 40 }, (_, i) => trade(i % 4 === 0 ? 0.1 : -0.08))
    expect(verdictFor('early', statsFor(losing), losing, null).tone).toBe('bad')
    const good = Array.from({ length: 60 }, (_, i) => trade(i % 3 === 0 ? -0.08 : 0.15))
    const randomToo = Array.from({ length: 60 }, (_, i) => trade(i % 3 === 0 ? -0.08 : 0.15, 'random'))
    expect(verdictFor('early', statsFor(good), good, randomToo).head).toBe('Profitable, but so is random')
    const weak = Array.from({ length: 60 }, (_, i) => trade(i % 2 === 0 ? -0.08 : 0.06, 'random'))
    expect(verdictFor('early', statsFor(good), good, weak).head).toBe('Promising so far')
  })

  it('bootstrap ranges contain the average', () => {
    const xs = [0.1, -0.05, 0.2, -0.08, 0.03, 0.12, -0.02]
    const [lo, hi] = meanInterval(xs)
    const m = xs.reduce((a, b) => a + b) / xs.length
    expect(lo).toBeLessThan(m)
    expect(hi).toBeGreaterThan(m)
    expect(diffInterval(xs, xs)[0]).toBeLessThan(0)
  })
})

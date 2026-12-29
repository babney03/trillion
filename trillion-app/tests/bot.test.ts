import { describe, expect, it } from 'vitest'
import { candidateProblem, cfgFor, ensureTracks, initState, isValidState, maybeRetune, runTick, syncCandidates, upgradePlan, type Deps } from '../src/bot/core'
import { evidence, learn, verdict } from '../src/bot/learn'
import { tune } from '../src/bot/tune'
import { BOT, BOT_MARKETS, FUTURES_SHUT, type BotMarket, type JournalEntry, type SourceId } from '../src/bot/types'
import { futuresClosed } from '../src/data/holidays'
import { simulate } from '../src/engine/sim'
import { iccStages, STRATEGIES, STRATEGY_IDS } from '../src/engine/strategies'
import type { Candle, Trade } from '../src/engine/types'
import { M5, randomWalk, T0 } from './helpers'

const N = 4200
const START = 1800
const series: Record<BotMarket, Candle[]> = { BTC: randomWalk(N, 11, 60_000), GOLD: randomWalk(N, 23, 3_900), OIL: randomWalk(N, 37, 80), SP500: randomWalk(N, 41, 6_000), NAS100: randomWalk(N, 43, 21_000) }

interface World {
  now: number
  down: Set<string>
  scale: Record<SourceId, number>
  advance(barsForward?: number): void
  deps: Deps
}

/** A fake exchange: serves every bar closed by `now`, with switches to break each source. */
function world(startBars = START): World {
  const w: World = {
    now: T0 + startBars * M5 + 1_000,
    down: new Set<string>(),
    scale: { hyperliquid: 1, binance: 1, mexc: 1 },
    advance(barsForward = 1) {
      w.now += barsForward * M5
    },
    deps: {
      now: () => w.now,
      candles: async (market, source) => {
        if (w.down.has(source) || w.down.has(`${market}:${source}`)) throw new Error('responded 503')
        const k = w.scale[source]
        return series[market].filter((b) => b.t + M5 <= w.now).map((b) => ({ ...b, o: b.o * k, h: b.h * k, l: b.l * k, c: b.c * k }))
      },
    },
  }
  return w
}

async function run(w: World, ticks: number, step = 1, state = initState(w.now), journal: JournalEntry[] = []) {
  for (let k = 0; k < ticks; k++) {
    await runTick(state, journal, w.deps)
    w.advance(step)
  }
  return { state, journal }
}

const key = (t: Trade) => `${t.side}@${t.entryT}>${t.exitT}:${t.r.toFixed(6)}:${t.reason}`

describe('bot cycle', () => {
  it('opens nothing on its very first cycle, then trades exactly what the backtest trades', async () => {
    const w = world()
    const { state, journal } = await run(w, 1)
    expect(journal).toHaveLength(0)
    expect(state.markets.GOLD.lastBarT).toBe(series.GOLD[START - 1].t)

    await run(w, N - START, 1, state, journal)
    for (const market of ['GOLD', 'BTC', 'OIL'] as const) {
      // Strategies on hourly bars have their own feed and their own test below.
      for (const id of STRATEGY_IDS.filter((x) => !STRATEGIES[x].tfMs)) {
        const def = STRATEGIES[id]
        const bt = simulate(series[market], def.prepare(series[market], def.defaults, M5), cfgFor(market, id), { from: START, to: N })
        const expected = bt.trades.filter((t) => t.reason !== 'end').map(key)
        const got = journal.filter((j) => j.track === `${market}:${id}`).map(key)
        expect(got).toEqual(expected)
      }
    }
    expect(journal.length).toBeGreaterThan(20)
    expect(state.ticks).toBe(N - START + 1)

    // Trillion Liquidity takes no paper money on gold, and learns nothing, while the futures are shut.
    const gold = journal.filter((j) => j.track === 'GOLD:liquidity')
    const shut = gold.filter((j) => j.note === FUTURES_SHUT)
    expect(shut.length).toBeGreaterThan(0)
    expect(gold.filter((j) => j.taken && futuresClosed(j.entryT))).toHaveLength(0)
    expect(state.tracks['GOLD:liquidity'].n).toBe(gold.length - shut.length)
    expect(journal.some((j) => j.note === FUTURES_SHUT && !['liquidity', 'liqvol'].includes(j.strategy))).toBe(false)
  })

  it('replays missed bars after an outage and ends in the same place', async () => {
    const a = world()
    const steady = await run(a, N - START + 1)
    const b = world()
    const gappy = await run(b, Math.ceil((N - START + 1) / 37) + 1, 37)
    expect(gappy.journal.map(key).sort()).toEqual(steady.journal.map(key).sort())
    expect(gappy.state.incidents.some((i) => /caught up \d+ bars/.test(i.msg) && i.healed)).toBe(true)
  })

  it('paper equity moves only on taken trades and every trade is journalled with its context', async () => {
    const w = world()
    const { state, journal } = await run(w, 1200)
    const taken = journal.filter((j) => j.taken)
    expect(taken.length).toBeGreaterThan(0)
    expect(journal.some((j) => !j.taken)).toBe(true)
    expect(state.equity).toBeCloseTo(state.startEquity + taken.reduce((s, j) => s + j.pnl, 0), 6)
    expect(journal.every((j) => j.ctx && j.id && (j.taken || j.note))).toBe(true)
    for (const j of journal.filter((x) => !x.taken)) expect(j.pnl).toBe(0)
  })

  it('one strategy never holds two paper positions in a market at once', async () => {
    const w = world()
    const { journal } = await run(w, 1200)
    for (const market of ['BTC', 'GOLD', 'OIL']) for (const id of ['liquidity', 'scalper']) {
      const t = journal.filter((j) => j.taken && j.market === market && j.strategy === id).sort((a, b) => a.entryT - b.entryT)
      for (let i = 1; i < t.length; i++) expect(t[i].entryT).toBeGreaterThanOrEqual(t[i - 1].exitT)
    }
  })
})

describe('upgrades', () => {
  it('adds a new market to a state saved before it existed', async () => {
    const w = world()
    const state = initState(w.now)
    for (const k of Object.keys(state.tracks)) if (k.startsWith('OIL:')) delete state.tracks[k]
    delete (state.markets as Partial<typeof state.markets>).OIL
    expect(isValidState(state)).toBe(true)
    await runTick(state, [], w.deps)
    expect(state.tracks['OIL:liquidity']).toBeTruthy()
    expect(state.markets.OIL.source).toBe('hyperliquid')
  })
  it('without backtest evidence only the owner strategy starts on paper money', () => {
    const t = initState(T0).tracks
    expect([t['OIL:liquidity'].status, t['OIL:ict'].status, t['OIL:scalper'].status, t['OIL:tap'].status]).toEqual(['active', 'benched', 'benched', 'benched'])
  })
  it('adds tracks for new strategies to an existing state without touching the others', () => {
    const state = initState(T0)
    delete state.tracks['GOLD:tap']
    const before = JSON.stringify(state.tracks['GOLD:liquidity'])
    expect(isValidState(state)).toBe(true)
    expect(ensureTracks(state, T0)).toEqual(['GOLD:tap'])
    expect(state.tracks['GOLD:tap']).toMatchObject({ status: 'benched', trial: true })
    expect(JSON.stringify(state.tracks['GOLD:liquidity'])).toBe(before)
  })
  it('the heavy volume strategy joins an existing bot on its own, in shadow, and is never re-tuned', async () => {
    const state = initState(T0)
    for (const m of BOT_MARKETS) delete state.tracks[`${m}:liqvol`]
    const before = JSON.stringify(state.tracks)
    expect(ensureTracks(state, T0)).toEqual(BOT_MARKETS.map((m) => `${m}:liqvol`))
    for (const m of BOT_MARKETS) {
      expect(state.tracks[`${m}:liqvol`]).toMatchObject({ status: 'benched', trial: true })
      delete state.tracks[`${m}:liqvol`]
    }
    expect(JSON.stringify(state.tracks)).toBe(before)

    ensureTracks(state, T0)
    for (const t of Object.values(state.tracks)) t.lastRetuneAt = t.strategy === 'liqvol' ? 0 : T0
    let asked = 0
    const deps: Deps = { now: () => T0 + M5, candles: async () => [], history: async () => (asked++, []) }
    expect(await maybeRetune(state, deps)).toBe(false)
    expect(asked).toBe(0)
  })
  it('index markets start in shadow, except the owner strategy', () => {
    const t = initState(T0).tracks
    expect(t['NAS100:scalper'].status).toBe('benched')
    expect(t['SP500:scalper'].statusWhy).toMatch(/new market/)
    expect(t['NAS100:liquidity'].status).toBe('active')
    expect(t['SP500:liquidity'].status).toBe('active')
    expect(t['GOLD:liquidity'].status).toBe('active')
  })
  it('lab candidates run in shadow beside the plain track, are validated, and retire when unlisted', async () => {
    const w = world()
    const state = initState(w.now)
    expect(candidateProblem({ key: 'nq-pb-v1', market: 'NAS100', strategy: 'pb', params: { minRR: 2 } })).toBeNull()
    expect(candidateProblem({ key: 'x', market: 'NAS100', strategy: 'pb', params: {} })).toMatch(/key/)
    expect(candidateProblem({ key: 'ok-key', market: 'NAS100', strategy: 'pb', params: { evil: 1 } })).toMatch(/unknown setting/)
    expect(candidateProblem({ key: 'ok-key', market: 'MOON', strategy: 'pb', params: {} })).toMatch(/market/)
    expect(candidateProblem({ key: 'nq-icc', market: 'NAS100', strategy: 'icc', params: {} })).toBe('icc runs on GOLD only')
    const list = [{ key: 'nq-pb-v1', market: 'NAS100', strategy: 'pb', params: { minRR: 2 }, label: 'PB tuned on war regimes', note: 'from lab' }, { key: 'bad', market: 'NAS100', strategy: 'pb', params: { minRR: 'x' } }]
    const added = syncCandidates(state, list, w.now)
    expect(added).toHaveLength(1)
    const c = state.tracks['NAS100:pb@nq-pb-v1']
    expect(c).toMatchObject({ status: 'benched', trial: true, market: 'NAS100', strategy: 'pb' })
    expect(c.params.minRR).toBe(2)
    expect(c.candidate?.base).toBe('NAS100:pb')
    expect(isValidState(state)).toBe(true)
    await runTick(state, [], w.deps) // candidates tick like any other track
    expect(syncCandidates(state, list, w.now)).toHaveLength(0) // idempotent
    const gone = syncCandidates(state, [], w.now)
    expect(gone[0].msg).toMatch(/retired/)
    expect(state.tracks['NAS100:pb@nq-pb-v1']).toBeUndefined()
  })
  it('a trial track is never restored to paper money, however well it does', () => {
    const track = initState(T0).tracks['BTC:tap']
    for (let k = 0; k < 40; k++) learn(track, { side: 'long', setup: 't', entryT: T0, exitT: T0 + M5, entry: 100, exit: 102.5, stop: 99, target: 102.5, qty: 0, pnl: 0, fees: 0, r: 2.5, reason: 'target', bars: 1, taken: false, ctx: { session: 'asia', vol: 'normal' } }, T0)
    expect(track.status).toBe('benched')
  })
  it('a track saved before a rule was added picks up its default', async () => {
    const w = world()
    const state = initState(w.now)
    delete (state.tracks['GOLD:liquidity'].params as Record<string, number>).dailyBias
    await runTick(state, [], w.deps)
    expect(state.tracks['GOLD:liquidity'].params.dailyBias).toBe(1)
  })
})

describe('hourly strategies (SCI ICC)', () => {
  const H = 3_600_000
  const NH = 3000
  // ICC runs on gold only; seed 107 gives gold ICC trades and heads-ups inside the windows below.
  const seed = (m: BotMarket, k: number) => (m === 'GOLD' ? 107 : 101 + k * 7)
  const hourly = Object.fromEntries(BOT_MARKETS.map((m, k) => [m, randomWalk(NH, seed(m, k), series[m][0].o).map((b, i) => ({ ...b, t: T0 + i * H }))])) as Record<BotMarket, Candle[]>
  /** 5-minute bars ending at `now` (the tail of the 5m fixture moved in time), plus a real hourly feed. */
  function hourlyWorld(startHour: number) {
    const calls: string[] = []
    const w: { now: number; calls: string[]; deps: Deps } = {
      now: T0 + startHour * H + 1_000,
      calls,
      deps: {
        now: () => w.now,
        candles: async (market: BotMarket) => {
          const end = Math.floor(w.now / M5) * M5 - M5
          const tail = series[market].slice(-2000)
          return tail.map((b, i) => ({ ...b, t: end - (tail.length - 1 - i) * M5 }))
        },
        hourly: async (market: BotMarket, source: SourceId) => {
          calls.push(`${market}:${source}`)
          return hourly[market].filter((b) => b.t + H <= w.now)
        },
      },
    }
    return w
  }

  it('gold gets a shadow-only ICC track on 1-hour bars with a 30-day hold, and no other market does', () => {
    const t = initState(T0).tracks
    expect(t['GOLD:icc']).toMatchObject({ status: 'benched', trial: true, strategy: 'icc' })
    for (const m of BOT_MARKETS.filter((x) => x !== 'GOLD')) expect(t[`${m}:icc`]).toBeUndefined()
    expect(cfgFor('GOLD', 'icc')).toMatchObject({ tfMs: H, maxHoldBars: 720 })
    expect(cfgFor('BTC')).toMatchObject({ tfMs: M5, maxHoldBars: 96 })
  })

  it('trades on its own hourly feed exactly what a backtest on hourly bars trades', async () => {
    const start = 1300
    const w = hourlyWorld(start)
    const state = initState(w.now)
    const journal: JournalEntry[] = []
    let hour = start
    for (; hour <= NH - 20; hour += 24) {
      w.now = T0 + hour * H + 1_000
      await runTick(state, journal, w.deps)
    }
    const last = hour - 24
    let total = 0
    expect(state.hourly?.BTC).toBeUndefined()
    for (const market of ['GOLD'] as const) {
      expect(state.hourly?.[market]?.lastBarT).toBe(hourly[market][last - 1].t)
      const def = STRATEGIES.icc
      const bt = simulate(hourly[market], def.prepare(hourly[market], def.defaults, H), cfgFor(market, 'icc'), { from: start, to: last })
      const expected = bt.trades.filter((t) => t.reason !== 'end').map(key)
      const got = journal.filter((j) => j.track === `${market}:icc`).map(key)
      expect(got).toEqual(expected)
      expect(journal.filter((j) => j.track === `${market}:icc`).every((j) => !j.taken)).toBe(true)
      total += got.length
    }
    expect(total).toBeGreaterThan(0)
  })

  it('sends ICC heads-ups for each step as its hour closes, once, with the settings it trades', async () => {
    const start = 1400
    const w = hourlyWorld(start)
    const state = initState(w.now)
    await runTick(state, [], w.deps)
    const got: string[] = []
    const end = start + 240
    for (let hour = start + 1; hour <= end; hour++) {
      w.now = T0 + hour * H + 1_000
      const r = await runTick(state, [], w.deps)
      for (const e of r.events) if (e.kind === 'stage') got.push(`${e.market}:${e.stage}:${e.t}:${e.side}:${e.target}:${e.stop}`)
    }
    const want: string[] = []
    for (const market of ['GOLD'] as const) {
      const c = hourly[market].slice(0, end)
      for (const x of iccStages(c, STRATEGIES.icc.defaults, H)) {
        if (x.i >= start) want.push(`${market}:${x.stage}:${x.t}:${x.dir === 1 ? 'long' : 'short'}:${x.level}:${x.protect}`)
      }
    }
    expect(got.sort()).toEqual(want.sort())
    expect(want.length).toBeGreaterThan(0)
  })

  it('fetches hourly prices once per closed hour, from the source the 5-minute feed used', async () => {
    const w = hourlyWorld(1300)
    const state = initState(w.now)
    for (let k = 0; k < 13; k++) {
      await runTick(state, [], w.deps)
      w.now += M5
    }
    expect(w.calls.filter((c) => c.startsWith('GOLD:'))).toEqual(['GOLD:hyperliquid', 'GOLD:hyperliquid'])
    expect(w.calls).toHaveLength(2) // only gold runs ICC
  })

  it('is left out of the weekly re-tune, which works on 5-minute history', async () => {
    const w = hourlyWorld(1300)
    const state = initState(w.now)
    for (const t of Object.values(state.tracks)) t.lastRetuneAt = t.strategy === 'icc' ? 0 : w.now
    const deps = { ...w.deps, history: async () => series.BTC }
    expect(await maybeRetune(state, deps)).toBe(false)
    expect(BOT.hourly.window).toBeGreaterThan(BOT.hourly.minBars)
  })
})

describe('self-healing', () => {
  it('falls back to the second source, records it, and returns to the first when it recovers', async () => {
    const w = world()
    const { state, journal } = await run(w, 3)
    w.down.add('hyperliquid')
    await run(w, 3, 1, state, journal)
    expect(state.markets.BTC.source).toBe('binance')
    expect(state.incidents.some((i) => /price source changed from hyperliquid to binance/.test(i.msg))).toBe(true)
    expect(state.markets.BTC.lastBarT).toBe(series.BTC[START + 4].t) // still advancing
    w.down.clear()
    await run(w, 1, 1, state, journal)
    expect(state.markets.BTC.source).toBe('hyperliquid')
  })

  it('moves open levels onto the new source when the two quote different prices', async () => {
    const w = world()
    const { state, journal } = await run(w, 1)
    // Run until some track holds a position.
    let held
    for (let k = 0; k < 2000 && !held; k++) {
      await run(w, 1, 1, state, journal)
      held = Object.values(state.tracks).find((t) => t.sim.position)
    }
    expect(held).toBeTruthy()
    const before = { ...held!.sim.position! }
    w.scale.binance = 1.001
    w.down.add('hyperliquid')
    // Rebase happens on the switch; stop the comparison there (the position may also close this bar).
    const s2 = structuredClone(state)
    await runTick(s2, [], w.deps)
    const after = s2.tracks[held!.id].sim.position
    if (after) {
      expect(after.stop).toBeCloseTo(before.stop * 1.001, 6)
      expect(after.target).toBeCloseTo(before.target * 1.001, 6)
      expect(after.qty * after.riskPerUnit).toBeCloseTo(before.qty * before.riskPerUnit, 6)
    }
    expect(s2.incidents.some((i) => /Open levels moved 0\.100%/.test(i.msg))).toBe(true)
  })

  it('holds still when no source works, then reports the recovery', async () => {
    const w = world()
    const { state, journal } = await run(w, 2)
    const lastBar = state.markets.GOLD.lastBarT
    w.down.add('hyperliquid').add('binance').add('mexc')
    await run(w, 4, 1, state, journal)
    expect(state.markets.GOLD.failures).toBe(4)
    expect(state.markets.GOLD.lastBarT).toBe(lastBar)
    expect(state.incidents.filter((i) => i.level === 'error' && !i.healed)).toHaveLength(BOT_MARKETS.length) // one per market, repeats collapsed
    w.down.clear()
    await run(w, 1, 1, state, journal)
    expect(state.markets.GOLD.failures).toBe(0)
    expect(state.incidents.some((i) => /GOLD: price data is back after 4 failed cycles/.test(i.msg))).toBe(true)
    expect(state.incidents.some((i) => /GOLD: caught up 5 bars/.test(i.msg))).toBe(true)
    // The outage's own entries are closed, and the same outage starting again reopens its entry.
    expect(state.incidents.filter((i) => !i.healed)).toHaveLength(0)
    w.down.add('hyperliquid').add('binance').add('mexc')
    await run(w, 1, 1, state, journal)
    expect(state.incidents.filter((i) => i.level === 'error' && !i.healed)).toHaveLength(BOT_MARKETS.length)
  })

  it('rejects stale data instead of trading on it', async () => {
    const w = world()
    const { state } = await run(w, 1)
    const frozen = w.deps.candles
    const cutoff = w.now
    w.deps.candles = async (m, src, n) => (await frozen(m, src, n)).filter((b) => b.t + M5 <= cutoff)
    w.advance(6)
    await runTick(state, [], w.deps)
    expect(state.incidents.some((i) => /stale by \d+ min/.test(i.msg) && i.level === 'error')).toBe(true)
  })

  it('recognises a corrupted state', () => {
    const good = initState(T0)
    expect(isValidState(good)).toBe(true)
    expect(isValidState(JSON.parse(JSON.stringify(good)))).toBe(true)
    expect(isValidState({ ...good, equity: NaN })).toBe(false)
    expect(isValidState({ ...good, tracks: {} })).toBe(false)
    expect(isValidState(null)).toBe(false)
  })
})

describe('Trillion Liquidity as micro futures', () => {
  it('pays micro costs on gold, S&P 500 and Nasdaq only, and other strategies are charged as before', () => {
    expect(cfgFor('GOLD', 'liquidity')).toMatchObject({ takerBps: 0.211, slipBps: 0.564 })
    expect(cfgFor('SP500', 'liqvol')).toMatchObject({ takerBps: 0.203, slipBps: 0.338 })
    expect(cfgFor('NAS100', 'liquidity')).toMatchObject({ takerBps: 0.135, slipBps: 0.18 })
    expect(cfgFor('BTC', 'liquidity')).toEqual(cfgFor('BTC'))
    expect(cfgFor('GOLD', 'scalper')).toEqual(cfgFor('GOLD'))
  })

  it('upgrades a running bot once: three markets on paper with fresh evidence, research out, nothing else touched', () => {
    const s = initState(T0)
    s.ticks = 9
    Object.assign(s.tracks['SP500:liquidity'], { status: 'benched', recent: [-1, -1], n: 2, sumR: -2 })
    s.tracks['GOLD:ict'].status = 'active'
    const btc = structuredClone(s.tracks['BTC:liquidity']), scalp = structuredClone(s.tracks['GOLD:scalper'])
    upgradePlan(s, T0)
    expect(s.tracks['SP500:liquidity']).toMatchObject({ status: 'active', recent: [], n: 2, sumR: -2 })
    expect(s.tracks['GOLD:ict'].status).toBe('benched')
    expect(s.tracks['BTC:liquidity']).toEqual(btc)
    expect(s.tracks['GOLD:scalper']).toEqual(scalp)
    s.tracks['SP500:liquidity'].status = 'benched' // the evidence rules may still rest it later
    expect(upgradePlan(s, T0)).toEqual([])
    expect(s.tracks['SP500:liquidity'].status).toBe('benched')
  })
})

describe('learning', () => {
  const trade = (r: number, over: Partial<Trade> = {}): Trade => ({
    side: 'long', setup: 't', entryT: T0, exitT: T0 + M5, entry: 100, exit: 100, stop: 99, target: 102, qty: 1,
    pnl: r * 50, fees: 0, r, reason: r > 0 ? 'target' : 'stop', bars: 1, taken: true, ctx: { session: 'asia', vol: 'normal' }, ...over,
  })

  it('needs enough evidence before deciding anything', () => {
    expect(verdict([-1, -1, -1, -1], 15)).toBe('unclear')
    expect(verdict(Array(15).fill(-1), 15)).toBe('negative')
    expect(verdict(Array(15).fill(0.4), 15)).toBe('positive')
    expect(verdict([2.5, -1, -1, 2.5, -1, -1, -1, 2.5, -1, -1, -1, 2.5, -1, -1, -1], 15)).toBe('unclear') // slightly negative, well within noise
    expect(evidence([1, -1]).mean).toBe(0)
  })

  it('benches a track that keeps losing, keeps scoring it in shadow, and restores it when it recovers', () => {
    const track = initState(T0).tracks['GOLD:liquidity']
    const log: string[] = []
    for (let k = 0; k < 15; k++) log.push(...learn(track, trade(-1, { ctx: { session: k % 2 ? 'london' : 'newyork', vol: 'normal' }, side: k % 2 ? 'long' : 'short' }), T0).map((l) => l.kind))
    expect(track.status).toBe('benched')
    expect(log).toContain('bench')
    for (let k = 0; k < 40; k++) learn(track, trade(k % 2 ? 2.5 : -1, { taken: false, pnl: 0 }), T0)
    expect(track.status).toBe('active')
    expect(track.takenN).toBe(15)
    expect(track.n).toBe(55)
  })

  it('switches off a losing context without benching the whole strategy', () => {
    const track = initState(T0).tracks['GOLD:liquidity']
    const kinds: string[] = []
    for (let k = 0; k < 12; k++) {
      kinds.push(...learn(track, trade(-1, { ctx: { session: 'asia', vol: 'normal' }, taken: false, pnl: 0 }), T0).map((l) => l.kind))
      kinds.push(...learn(track, trade(2.5, { ctx: { session: 'newyork', vol: 'high' }, side: 'short', taken: false, pnl: 0 }), T0).map((l) => l.kind))
    }
    expect(track.status).toBe('active')
    expect(Object.keys(track.benchedBuckets).sort()).toEqual(['session:asia', 'side:long', 'vol:normal'])
    expect(kinds).toContain('context-off')
  })

  it('cools off after three straight paper losses', () => {
    const track = initState(T0).tracks['BTC:liquidity']
    const out = [1, 2, 3].flatMap(() => learn(track, trade(-1), T0))
    expect(track.cooldownUntil).toBe(T0 + M5 + 2 * 3_600_000)
    expect(out.some((l) => l.kind === 'guard')).toBe(true)
  })

  it('a strategy that hits its own daily loss limit stops for the day, and the other keeps trading', async () => {
    const w = world()
    const state = initState(w.now)
    const journal: JournalEntry[] = []
    const tick = async () => {
      w.advance(12) // an hour at a time
      state.day.key = Math.floor(w.now / 86_400_000) // keep it one "day" for the test
      await runTick(state, journal, w.deps)
    }
    for (const t of Object.values(state.tracks)) if (t.strategy === 'scalper') t.status = 'active'
    await runTick(state, journal, w.deps)
    state.day.pnl = { scalper: -0.05 * state.equity }
    const over = () => state.day.stopped ?? []
    for (let k = 0; k < 80 && !over().includes('scalper'); k++) await tick()
    expect(over()).toEqual(['scalper'])
    expect(state.day.halted).toBe(false)
    expect(state.lessons.some((l) => l.kind === 'guard' && /scalper hit its daily loss limit/.test(l.msg))).toBe(true)
    const haltT = journal[journal.length - 1].exitT
    for (let j = 0; j < 75; j++) await tick()
    // Orders already resting when the limit hit may still fill; nothing new may be taken after that.
    const later = journal.filter((x) => x.entryT > haltT + 13 * M5)
    expect(later.filter((x) => x.taken && x.strategy === 'scalper')).toHaveLength(0)
    expect(later.some((x) => !x.taken && x.strategy === 'scalper' && x.note === 'daily loss limit reached')).toBe(true)
    // Trillion Liquidity traded on after the scalper stopped, and could only be stopped by its own losses.
    expect(later.some((x) => x.taken && x.strategy === 'liquidity')).toBe(true)
    const own = journal.filter((x) => x.taken && x.strategy === 'liquidity').reduce((p, x) => p + x.pnl, 0)
    expect(state.day.pnl!.liquidity).toBeCloseTo(own, 6)
    if (journal.some((x) => x.strategy === 'liquidity' && x.note === 'daily loss limit reached')) expect(over()).toContain('liquidity')
  })

  it('re-tune never adopts settings that fail on unseen bars', () => {
    const c = randomWalk(9000, 5, 3900)
    const def = STRATEGIES.scalper
    const res = tune(c, 'scalper', def.defaults, cfgFor('GOLD'))
    expect(res.msg.length).toBeGreaterThan(10)
    if (res.adopt) {
      const from = def.warmup + Math.floor((c.length - def.warmup) * 0.7)
      const val = (p: typeof def.defaults) => {
        const r = simulate(c, def.prepare(c, p, M5), cfgFor('GOLD'), { from })
        return r.trades.reduce((s, t) => s + t.r, 0) / Math.max(1, r.trades.length)
      }
      expect(val(res.params)).toBeGreaterThan(val(def.defaults))
    } else expect(res.params).toEqual(def.defaults)
  })
})

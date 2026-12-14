import { describe, expect, it } from 'vitest'
import { cleanPrefs, DEFAULT_PREFS, formatAlert, ICC_MARKETS, inHours, wanted, type AlertEvent } from '../src/bot/alerts'
import { iccStages, STRATEGIES } from '../src/engine/strategies'
import { initState, runTick, type Deps } from '../src/bot/core'
import type { BotMarket } from '../src/bot/types'
import type { Candle } from '../src/engine/types'
import { M5, randomWalk, T0 } from './helpers'

const setup: AlertEvent = { kind: 'setup', t: T0, track: 'GOLD:liquidity', market: 'GOLD', strategy: 'liquidity', side: 'long', taken: true, type: 'limit', entry: 3900.5, stop: 3895.5, target: 3913 }

describe('alerts', () => {
  it('formats a setup with entry, stop, target and reward-to-risk', () => {
    expect(formatAlert(setup)).toMatchObject({
      title: 'Setup: Long Gold',
      body: 'Trillion Liquidity. Entry limit at 3,900.5, stop 3,895.5, target 3,913.0 (2.5R).',
    })
    expect(formatAlert({ ...setup, strategy: 'pbopen', taken: false, type: 'market', track: 'GOLD:pbopen' }).body).toContain('Trial only, no paper money.')
  })
  it('formats a closed paper trade', () => {
    const f = formatAlert({ ...setup, kind: 'closed', exit: 3913, r: 2.43, pnl: 243.1, reason: 'target' })
    expect(f.title).toBe('Win: Gold long +2.43R')
    expect(f.body).toBe('Trillion Liquidity. Exit 3,913.0 (target). Paper P&L +$243.10.')
  })
  it('respects preferences and never alerts for background strategies', () => {
    expect(wanted(setup, DEFAULT_PREFS)).toBe(true)
    expect(wanted(setup, { ...DEFAULT_PREFS, mine: false })).toBe(false)
    expect(wanted({ ...setup, strategy: 'pb' }, { ...DEFAULT_PREFS, trials: false })).toBe(false)
    expect(wanted({ ...setup, strategy: 'ict' }, DEFAULT_PREFS)).toBe(false)
    expect(wanted({ ...setup, kind: 'closed', taken: false }, DEFAULT_PREFS)).toBe(false) // shadow results do not ping
  })
  it('the bot raises events only for fresh bars, so catching up never floods the phone', async () => {
    const N = 4200
    const series: Record<BotMarket, Candle[]> = { BTC: randomWalk(N, 11, 60_000), GOLD: randomWalk(N, 23, 3_900), OIL: randomWalk(N, 37, 80), SP500: randomWalk(N, 41, 6_000), NAS100: randomWalk(N, 43, 21_000) }
    let now = T0 + 1800 * M5 + 1000
    const deps: Deps = { now: () => now, candles: async (m) => series[m].filter((b) => b.t + M5 <= now) }
    const state = initState(now)
    await runTick(state, [], deps)
    now += 2000 * M5 // a long outage: every missed bar is replayed
    const caught = await runTick(state, [], deps)
    expect(caught.bars).toBeGreaterThan(1900)
    expect(caught.events.every((e) => e.t >= now - 20 * 60_000)).toBe(true)
    let fired = 0
    for (let k = 0; k < 400; k++) {
      now += M5
      fired += (await runTick(state, [], deps)).events.length
    }
    expect(fired).toBeGreaterThan(0) // steady running does raise events
  })
})

describe('SCI ICC alerts', () => {
  // Gold only, as a high-timeframe swing setup. Made-up prices.
  const entry: AlertEvent = { kind: 'setup', t: T0, track: 'GOLD:icc', market: 'GOLD', strategy: 'icc', side: 'long', taken: false, type: 'market', entry: 4_200, stop: 4_180, target: 4_260, ref: { level: 4_150, ext: 4_178 } }
  const stage = (s: 'indication' | 'correction' | 'cancelled'): AlertEvent => ({ ...entry, kind: 'stage', stage: s, entry: 4_190, stop: 4_120, target: 4_150, ref: { level: 4_150, ext: 4_170 } })

  it('writes an entry for placing it by hand: distance, R and dollars per contract or lot', () => {
    const f = formatAlert(entry)
    expect(f.title).toBe('ICC: Long Gold (GC)')
    expect(f.body).toBe(
      'Entry about 4,200.0, stop 4,180.0 (20 pts), target 4,260.0 (60 pts, 3.0R). Daily broke 4,150.0 up, the 4-hour pulled back and has broken up again. A swing trade: it can take days. ' +
        "Risk $2,000 per GC or 1 lot XAUUSD, $200 per MGC or 0.1 lot XAUUSD. Prices are from the gold perp and sit a little off your broker's; place by distance from your fill.",
    )
    expect(formatAlert({ ...entry, market: 'BTC', track: 'BTC:icc' }).body).not.toContain('per ')
  })

  it('writes heads-ups for each step and a cancel', () => {
    expect(formatAlert(stage('indication'))).toMatchObject({
      title: 'ICC heads-up: Gold (GC) daily break up',
      body: 'The daily closed above 4,150.0 (indication, long bias). Next: a 4-hour pullback against it, then a 4-hour break back up is the entry. Off if price closes below 4,120.0.',
    })
    expect(formatAlert(stage('correction')).title).toBe('ICC heads-up: Gold (GC) pulling back')
    expect(formatAlert(stage('correction')).body).toContain('The 4-hour has turned down against it (correction)')
    expect(formatAlert(stage('correction')).body).toContain('now 4,170.0')
    expect(formatAlert(stage('cancelled'))).toMatchObject({ title: 'ICC off: Gold (GC)', body: 'Price closed below 4,120.0, so the long setup from the daily break of 4,150.0 is cancelled.' })
    const tags = new Set([entry, stage('indication'), stage('correction'), stage('cancelled')].map((e) => formatAlert(e).tag))
    expect(tags.size).toBe(4)
  })

  it('has its own switches, apart from the other trials, and runs on gold only', () => {
    const p = cleanPrefs({})
    expect(p).toEqual(DEFAULT_PREFS)
    expect(ICC_MARKETS).toEqual(['GOLD'])
    expect(wanted(entry, p)).toBe(true)
    expect(wanted({ ...entry, market: 'NAS100', track: 'NAS100:icc' }, p)).toBe(false)
    expect(wanted(entry, { ...p, trials: false })).toBe(true)
    expect(wanted(entry, { ...p, icc: false })).toBe(false)
    expect(wanted(stage('correction'), p)).toBe(true)
    expect(wanted(stage('correction'), { ...p, iccEarly: false })).toBe(false)
    expect(wanted(entry, { ...p, iccEarly: false })).toBe(true)
    expect(wanted({ ...stage('correction'), strategy: 'pb' }, p)).toBe(false)
  })

  it('keeps quiet outside trading hours, in the device time zone', () => {
    const mon = Date.UTC(2026, 11, 14) // Monday
    const h = { from: 6 * 60, to: 13 * 60, tz: 'America/Phoenix', weekdays: true } // UTC-7 all year
    expect(inHours(h, mon + 14 * 3_600_000)).toBe(true) // 07:00 local
    expect(inHours(h, mon + 12 * 3_600_000)).toBe(false) // 05:00 local
    expect(inHours(h, mon + 20 * 3_600_000)).toBe(false) // 13:00 local
    expect(inHours(h, mon - 2 * 86_400_000 + 15 * 3_600_000)).toBe(false) // Saturday 08:00
    expect(inHours({ ...h, weekdays: false }, mon - 2 * 86_400_000 + 15 * 3_600_000)).toBe(true)
    expect(inHours({ from: 22 * 60, to: 2 * 60, tz: 'UTC', weekdays: false }, mon + 23 * 3_600_000)).toBe(true) // wraps midnight
    expect(inHours({ from: 22 * 60, to: 2 * 60, tz: 'UTC', weekdays: false }, mon + 3 * 3_600_000)).toBe(false)
    expect(inHours(null, mon)).toBe(true)
    expect(wanted(entry, { ...DEFAULT_PREFS, hours: h }, mon + 12 * 3_600_000)).toBe(false)
    expect(wanted(entry, { ...DEFAULT_PREFS, hours: h }, mon + 14 * 3_600_000)).toBe(true)
  })

  it('cleans preferences from a device', () => {
    expect(cleanPrefs({ mine: false, iccMarkets: ['NAS100', 'DOGE', 7], hours: { from: 360, to: 780, tz: 'America/Vancouver', weekdays: true } })).toEqual({
      ...DEFAULT_PREFS,
      mine: false,
      iccMarkets: ['GOLD'], // ICC no longer runs on Nasdaq: back to gold
      hours: { from: 360, to: 780, tz: 'America/Vancouver', weekdays: true },
      tz: 'America/Vancouver',
    })
    expect(cleanPrefs({ hours: { from: 360, to: 2000, tz: 'x' } }).hours).toBeNull()
    expect(cleanPrefs({ hours: { from: 0, to: 60, tz: '<script>' } }).hours).toEqual({ from: 0, to: 60, tz: 'UTC', weekdays: false })
    expect(cleanPrefs({ mine: true, trials: true, closed: false })).toMatchObject({ closed: false, icc: true, iccMarkets: ['GOLD'], brief: 360, wrap: 810 }) // devices from before these settings
    expect(cleanPrefs({ brief: null, wrap: 900, tz: 'America/Vancouver' })).toMatchObject({ brief: null, wrap: 900, tz: 'America/Vancouver' })
    expect(cleanPrefs({ brief: 5000, tz: '../etc' })).toMatchObject({ brief: 360, tz: 'UTC' })
  })

  it('every ICC entry follows its indication and correction, and a cancel means price closed beyond the swing', () => {
    const H = 3_600_000
    let entries = 0
    for (const seed of [101, 108, 115, 122, 129]) {
      const c = randomWalk(3000, seed, 20_000).map((b, i) => ({ ...b, t: T0 + i * H }))
      const def = STRATEGIES.icc
      const sig = def.prepare(c, def.defaults, H)
      const stages = iccStages(c, def.defaults, H)
      for (let i = 0; i < c.length; i++) {
        const o = sig(i)
        if (!o) continue
        entries++
        const dir = o.side === 'long' ? 1 : -1
        const before = stages.filter((x) => x.i <= i)
        const ind = [...before].reverse().find((x) => x.stage === 'indication')!
        expect(ind.dir).toBe(dir)
        expect(o.ref?.level).toBe(ind.level)
        const cor = before.find((x) => x.stage === 'correction' && x.i >= ind.i)!
        expect(cor).toBeTruthy()
        expect(cor.level).toBe(ind.level)
        expect(before.some((x) => x.stage === 'cancelled' && x.i >= ind.i)).toBe(false)
      }
      for (const x of stages.filter((y) => y.stage === 'cancelled')) expect((c[x.i].c - x.protect) * x.dir).toBeLessThan(0)
    }
    expect(entries).toBeGreaterThan(0)
  })
})

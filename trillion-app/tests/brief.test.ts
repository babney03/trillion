import { describe, expect, it } from 'vitest'
import type { Candle } from '../src/engine/types'
import { briefText, isDue, levels, newsLine, sessionOpen, wrapText, type NewsEvent } from '../src/journal/brief'
import { APEX_25K_TRADOVATE, type EvalRules } from '../src/journal/eval'
import type { JournalData, JTrade } from '../src/journal/model'
import { DEFAULT_PLAN } from '../src/journal/plan'

// Made-up data only. Vancouver is UTC-7 all year; New York is UTC-5 in December.
const TZ = 'America/Vancouver'
const Z = (s: string) => Date.parse(s)
const MON_6AM = Z('2026-12-14T13:00:00Z')

describe('when the brief and the reminder go out', () => {
  it('fires in the half hour after the set time, on weekdays, once a day', () => {
    expect(isDue(360, MON_6AM, TZ)).toBe(true)
    expect(isDue(360, MON_6AM + 29 * 60_000, TZ)).toBe(true)
    expect(isDue(360, MON_6AM + 30 * 60_000, TZ)).toBe(false)
    expect(isDue(360, MON_6AM - 60_000, TZ)).toBe(false)
    expect(isDue(360, MON_6AM, TZ, '2026-12-14')).toBe(false)
    expect(isDue(360, MON_6AM, TZ, '2026-12-11')).toBe(true)
    expect(isDue(360, MON_6AM - 2 * 86_400_000, TZ)).toBe(false) // Saturday
    expect(isDue(null, MON_6AM, TZ)).toBe(false)
  })
  it('knows when the futures session opened', () => {
    expect(new Date(sessionOpen(MON_6AM)).toISOString()).toBe('2026-12-13T23:00:00.000Z') // Sunday 5 pm Chicago
    expect(new Date(sessionOpen(MON_6AM + 86_400_000)).toISOString()).toBe('2026-12-14T23:00:00.000Z')
  })
})

/** 15-minute bars from Friday's cash open to Monday 6 am Vancouver, with the weekend left out of every range. */
function week(): Candle[] {
  const out: Candle[] = []
  for (let t = Z('2026-12-11T14:30:00Z'); t < MON_6AM; t += 900_000) {
    const fri = t < Z('2026-12-11T21:00:00Z')
    const night = t >= Z('2026-12-13T23:00:00Z')
    const p = night ? 21_440 : 21_400
    out.push({ t, o: p, h: p, l: p, c: p, v: 1 } as Candle)
    if (fri && t === Z('2026-12-11T16:00:00Z')) out[out.length - 1].h = 21_500
    if (fri && t === Z('2026-12-11T19:00:00Z')) out[out.length - 1].l = 21_300.25
    if (t === Z('2026-12-12T18:00:00Z')) Object.assign(out[out.length - 1], { h: 22_000, l: 20_000 }) // the perp trades on Saturday
    if (t === Z('2026-12-14T02:00:00Z')) out[out.length - 1].h = 21_480
    if (t === Z('2026-12-14T08:00:00Z')) out[out.length - 1].l = 21_410.5
  }
  out[out.length - 1].c = 21_455
  return out
}

describe('Nasdaq levels', () => {
  it('takes Friday’s cash session and the overnight since the Sunday open, not the weekend', () => {
    expect(levels(week(), MON_6AM)).toEqual({ prev: { high: 21_500, low: 21_300.25, day: 'Friday' }, overnight: { high: 21_480, low: 21_410.5 }, last: 21_455 })
  })
})

const news: NewsEvent[] = [
  { title: 'CPI m/m', currency: 'USD', impact: 'High', t: Z('2026-12-14T13:30:00Z') },
  { title: 'Core CPI m/m', currency: 'USD', impact: 'High', t: Z('2026-12-14T13:30:00Z') },
  { title: 'Empire State Manufacturing Index', currency: 'USD', impact: 'Medium', t: Z('2026-12-14T13:30:00Z') },
  { title: 'German ZEW', currency: 'EUR', impact: 'High', t: Z('2026-12-14T10:00:00Z') },
  { title: 'FOMC Statement', currency: 'USD', impact: 'High', t: Z('2026-12-14T19:00:00Z') },
  { title: 'Retail Sales m/m', currency: 'USD', impact: 'High', t: Z('2026-12-15T13:30:00Z') },
]

describe('news line', () => {
  it('lists today’s high-impact US events in local time', () => {
    expect(newsLine(news, MON_6AM, TZ)).toBe('News: 6:30 am CPI m/m, Core CPI m/m; 12:00 pm FOMC Statement. Stay out 10 minutes either side.')
    expect(newsLine([], MON_6AM, TZ)).toBe('News: nothing high-impact from the US today.')
    expect(newsLine(null, MON_6AM, TZ)).toMatch(/could not be reached/)
  })
})

let seq = 0
const tr = (date: string, time: string, exitTime: string, pnl: number, x: Partial<JTrade> = {}): JTrade => {
  seq++
  return { id: `t${seq}`, date, time, exitTime, market: 'NQ', side: 'long', pnl, size: 1, tags: [], account: 'Tradovate DEMO-1', source: 'tradovate', createdAt: seq, updatedAt: seq, ...x }
}
const ev: EvalRules = { ...APEX_25K_TRADOVATE, feePerContract: 0, id: 'ev-demo', account: 'Tradovate DEMO-1', start: '2026-12-08', tz: TZ, snapshot: null, createdAt: 1, updatedAt: 1 }

describe('morning brief', () => {
  const data: JournalData = {
    trades: [tr('2026-12-10', '07:40', '07:50', 300, { entry: 21_000, stop: 20_990 }), tr('2026-12-11', '07:35', '07:41', -120), tr('2026-12-11', '07:42', '07:50', -60)],
    days: {},
    evals: [ev],
  }
  it('puts news, the evaluation, the plan, Nasdaq levels and an open gold swing in one alert', () => {
    const b = briefText({ now: MON_6AM, tz: TZ, news, data, nq: week(), gold: { side: 'long', entry: 4_200, stop: 4_180, target: 4_260 } })
    expect(b.title).toBe('Morning brief: New York opens at 7:30 am')
    expect(b.body.split('\n')).toEqual([
      'News: 6:30 am CPI m/m, Core CPI m/m; 12:00 pm FOMC Statement. Stay out 10 minutes either side.',
      'Apex 25K evaluation: you can lose $500 today. Biggest stop on 1 NQ: 25 pts (250 on the micro).',
      'Plan: 1 trade, done after 1 loss, 15 min wait after a loss. Last session: plan broken, 2 trades, extras −$60.',
      "Nasdaq perp (a few points off NQ): Friday's cash session 21,500 to 21,300.25, overnight 21,480 to 21,410.5, now 21,455.",
      'Gold ICC swing: long open from 4,200, stop 4,180, target 4,260.',
    ])
  })
  it('still goes out with nothing to read', () => {
    const b = briefText({ now: MON_6AM, tz: TZ, news: null, data: null, nq: null, gold: null })
    expect(b.body).toMatch(/^News: the calendar could not be reached/)
  })
})

describe('session wrap', () => {
  const now = Z('2026-12-14T20:30:00Z') // 1:30 pm Vancouver
  it('asks for the result of an open checklist and the import', () => {
    const data: JournalData = {
      trades: [tr('2026-12-10', '07:40', '07:50', 300)],
      days: {},
      plan: { ...DEFAULT_PLAN, since: 0, updatedAt: 0 },
      checks: [{ id: 'pc-demo', at: Z('2026-12-14T14:42:00Z'), market: 'NQ', side: 'short', contracts: 1, reason: 'Made-up' }],
    }
    expect(wrapText(now, TZ, data).body.split('\n')).toEqual([
      'Mark how your 7:42 am NQ short went.',
      'This session: 1 of 1 trade.',
      'Import today’s Tradovate trades (My trading, Import) so the plan check and your evaluation stay right.',
      'Then two lines in today’s journal: what you did well, and what you would change.',
    ])
  })
  it('counts sitting out as keeping the plan', () => {
    expect(wrapText(now, TZ, { trades: [], days: {} }).body).toBe('No trades this session. Sitting out keeps your plan.\nThen two lines in today’s journal: what you did well, and what you would change.')
  })
})

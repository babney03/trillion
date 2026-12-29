import { describe, expect, it } from 'vitest'
import { APEX_25K_TRADOVATE, evalStatus, type EvalRules } from '../src/journal/eval'
import type { JournalData, JTrade } from '../src/journal/model'
import { DEFAULT_PLAN, planCheck } from '../src/journal/plan'
import { afterResult, byTimeOfDay, byWeekday, clock, evalPace, filterTrades, periodStart, planCurve, reviewText } from '../src/journal/stats'
import { barStart, chartMarket, chartWindow, fillOffset, heldMin, shifted, type ChartWindow } from '../src/journal/tradechart'

// Made-up trades only. Times are Vancouver wall clock (UTC-7 all year). 14 Dec 2026 is a Monday.
const TZ = 'America/Vancouver'
const ACC = 'Tradovate DEMO-1'
let seq = 0
function tr(date: string, time: string | undefined, exitTime: string | undefined, pnl: number | undefined, x: Partial<JTrade> = {}): JTrade {
  seq++
  return { id: `t${seq}`, date, time, exitTime, market: 'NQ', side: 'long', pnl, size: 1, tags: [], account: ACC, source: 'tradovate', createdAt: seq, updatedAt: seq, ...x }
}
// No plan saved yet: no checklist expected.
const plan = { ...DEFAULT_PLAN, since: Infinity }

describe('stats periods', () => {
  it('starts weeks on Monday and months on the 1st', () => {
    expect(periodStart('week', '2026-12-16')).toBe('2026-12-14')
    expect(periodStart('week', '2026-12-14')).toBe('2026-12-14')
    expect(periodStart('week', '2026-12-20')).toBe('2026-12-14')
    expect(periodStart('month', '2026-12-16')).toBe('2026-12-01')
    expect(periodStart('all', '2026-12-16')).toBeNull()
  })

  it('filters by account and by session, so Sunday evening counts towards Monday', () => {
    const sun = tr('2026-12-13', '16:10', '16:20', 50)
    const fri = tr('2026-12-11', '07:40', '07:45', 20)
    const typed = tr('2026-12-14', '08:00', undefined, 10, { account: undefined, source: undefined })
    const all = [sun, fri, typed]
    expect(filterTrades(all, { period: 'week', account: null }, '2026-12-15', TZ)).toEqual([sun, typed])
    expect(filterTrades(all, { period: 'all', account: '' }, '2026-12-15', TZ)).toEqual([typed])
    expect(filterTrades(all, { period: 'month', account: ACC }, '2026-12-15', TZ)).toEqual([sun, fri])
  })
})

describe('patterns', () => {
  const trades = [
    tr('2026-12-14', '07:35', '07:41', -120),
    tr('2026-12-14', '07:44', '07:50', -80), // 3 minutes after the loss
    tr('2026-12-14', '08:10', '08:20', 200), // 20 minutes after the last loss
    tr('2026-12-15', '07:31', '07:40', 300),
    tr('2026-12-15', '09:05', '09:15', -50), // after a win
    tr('2026-12-15', '10:00', undefined, undefined), // still open: left out
  ]

  it('buckets by the time of entry', () => {
    expect(byTimeOfDay(trades).map((b) => [b.label, b.trades, b.wins, b.losses, b.pnl])).toEqual([
      ['7:30 am', 3, 1, 2, 100],
      ['8:00 am', 1, 1, 0, 200],
      ['9:00 am', 1, 0, 1, -50],
    ])
  })

  it('buckets by session weekday, Monday first, with Sunday evening on Monday', () => {
    const b = byWeekday([...trades, tr('2026-12-13', '16:10', '16:20', 40)], TZ)
    expect(b.map((x) => [x.label, x.trades, x.pnl])).toEqual([['Monday', 4, 40], ['Tuesday', 2, 250]])
  })

  it('shows what the next trade did after a win or a loss', () => {
    const rows = afterResult(planCheck(trades, plan, [], TZ), 15)
    expect(rows.map((x) => [x.key, x.trades, x.pnl])).toEqual([['first', 2, 180], ['afterWin', 1, -50], ['afterLoss', 2, 120], ['quick', 1, -80]])
    expect(rows[3].label).toBe('Within 15 min of a loss')
  })

  it('runs P&L for every trade and for the plan trades only', () => {
    expect(planCurve(planCheck(trades, plan, [], TZ))).toEqual([
      { session: '2026-12-14', all: 0, plan: -120 },
      { session: '2026-12-15', all: 250, plan: 180 },
    ])
  })

  it('writes times on a 12-hour clock', () => {
    expect(clock(0)).toBe('12:00 am')
    expect(clock(450)).toBe('7:30 am')
    expect(clock(750)).toBe('12:30 pm')
  })

  it('writes the weekly review summary', () => {
    const data: JournalData = { trades, days: {} }
    const txt = reviewText(data, '2026-12-14', '2026-12-20', TZ)
    expect(txt).toContain('Plan kept in 0 of 2 sessions')
    expect(txt).toContain("Plan trades: 2, +$180. Extra trades (past the plan's limits): 3, +$70")
    expect(txt).toContain('Within 15 min of a loss: 1 trade, 0% won, -$80')
    expect(txt).toContain('7:30 am: 3 trades, 33% won, +$100')
    expect(txt).toContain('- 2026-12-14, Tradovate DEMO-1: 3 trades, +$0 (plan -$120, extra +$120), plan broken: over the trade limit, after the loss limit, straight after a loss')
    expect(reviewText(data, '2026-12-21', '2026-12-27', TZ)).toContain('No trades.')
  })
})

describe('evaluation pace', () => {
  const r: EvalRules = { ...APEX_25K_TRADOVATE, id: 'ev', account: ACC, start: '2026-12-14', tz: TZ, snapshot: null, createdAt: 0, updatedAt: 0 }

  it('counts sessions to the target, with every trade and with the plan trades only, after commission', () => {
    const ts = [tr('2026-12-14', '07:35', '07:41', 400), tr('2026-12-14', '07:50', '07:55', -300), tr('2026-12-15', '07:40', '07:50', 200)]
    const p = evalPace(r, evalStatus(r, ts, '2026-12-15'), ts, planCheck(ts, plan, [], TZ))!
    expect(p.sessions).toBe(2)
    expect(p.avg).toBeCloseTo((396.9 - 303.1 + 196.9) / 2)
    expect(p.planAvg).toBeCloseTo((396.9 + 196.9) / 2)
    expect(p.toTarget).toBeCloseTo(1_500 - 290.7)
    expect(p.needed).toBe(9)
    expect(p.planNeeded).toBe(5)
  })

  it('gives no count when the average session loses, and nothing before the first trade', () => {
    const ts = [tr('2026-12-14', '07:35', '07:41', -200)]
    expect(evalPace(r, evalStatus(r, ts, '2026-12-14'), ts, planCheck(ts, plan, [], TZ))).toMatchObject({ needed: null, planNeeded: null })
    expect(evalPace(r, evalStatus(r, [], '2026-12-14'), [], planCheck([], plan, [], TZ))).toBeNull()
  })
})

describe('trade charts', () => {
  const now = Date.parse('2026-12-15T20:00:00Z')

  it('draws futures and CFDs on the matching perp', () => {
    expect(chartMarket('NQZ6')).toBe('NAS100')
    expect(chartMarket('MNQH7')).toBe('NAS100')
    expect(chartMarket('MES')).toBe('SP500')
    expect(chartMarket('MGCG7')).toBe('GOLD')
    expect(chartMarket('XAUUSD')).toBe('GOLD')
    expect(chartMarket('US100.cash')).toBe('NAS100')
    expect(chartMarket('BTCUSD')).toBe('BTC')
    expect(chartMarket('EURUSD')).toBeNull()
    expect(chartMarket('US30')).toBeNull()
  })

  it('picks 1-minute bars for a recent short trade and coarser ones for long or older trades', () => {
    const w = chartWindow(tr('2026-12-15', '07:35', '07:41', 10), TZ, now) as ChartWindow
    expect(w).toMatchObject({
      interval: '1m',
      entry: Date.parse('2026-12-15T14:35:00Z'),
      exit: Date.parse('2026-12-15T14:41:00Z'),
      start: Date.parse('2026-12-15T13:35:00Z'),
      end: Date.parse('2026-12-15T15:11:00Z'),
    })
    // Ten days back the source no longer keeps 1-minute bars.
    expect((chartWindow(tr('2026-12-05', '07:35', '07:41', 10), TZ, now) as ChartWindow).interval).toBe('5m')
    // Six and a half hours is too long for 1-minute bars.
    expect((chartWindow(tr('2026-12-15', '06:30', '13:00', 10), TZ, now) as ChartWindow).interval).toBe('5m')
    expect(chartWindow(tr('2024-01-05', '07:35', '07:41', 10), TZ, now)).toEqual({ problem: 'old' })
    expect(chartWindow(tr('2026-12-15', '07:35', '07:41', 10, { market: 'EURUSD' }), TZ, now)).toEqual({ problem: 'market' })
  })

  it('shows the whole day for a trade with no time', () => {
    expect(chartWindow(tr('2026-12-14', undefined, undefined, 10), TZ, now)).toMatchObject({
      interval: '15m',
      entry: null,
      start: Date.parse('2026-12-14T07:00:00Z'),
      end: Date.parse('2026-12-15T07:00:00Z'),
    })
  })

  it('moves the feed onto the fills only when they sit outside their bars', () => {
    const tf = 60_000
    const t0 = Date.parse('2026-12-15T14:35:00Z')
    const bars = [
      { t: t0, o: 21_000, h: 21_010, l: 20_995, c: 21_005, v: 1 },
      { t: t0 + tf, o: 21_005, h: 21_012, l: 21_000, c: 21_008, v: 1 },
    ]
    expect(fillOffset(bars, tf, [{ t: t0 + 20_000, price: 21_002 }])).toBe(0)
    // Futures 30 points over the perp at both fills.
    expect(fillOffset(bars, tf, [{ t: t0, price: 21_032.5 }, { t: t0 + tf, price: 21_036 }])).toBe(30)
    expect(fillOffset(bars, tf, [{ t: null, price: 21_032.5 }])).toBe(0)
    expect(shifted(bars, 30)[0]).toMatchObject({ o: 21_030, h: 21_040, l: 21_025, c: 21_035 })
    expect(barStart(bars, tf, t0 + 61_000)).toBe(t0 + tf)
    expect(barStart(bars, tf, null)).toBeNull()
  })

  it('works out how long a trade was held', () => {
    expect(heldMin(tr('2026-12-15', '07:35', '07:41', 10), TZ)).toBe(6)
    expect(heldMin(tr('2026-12-15', '23:50', '00:10', 10), TZ)).toBe(20)
    expect(heldMin(tr('2026-12-15', '07:35', undefined, 10), TZ)).toBeNull()
  })
})

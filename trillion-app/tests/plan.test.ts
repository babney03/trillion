import { describe, expect, it } from 'vitest'
import type { JTrade } from '../src/journal/model'
import { checkRisk, cleanCheck, cleanPlan, DEFAULT_CHECKLIST, DEFAULT_PLAN, exitMs, newsHold, nextSessionOpen, planCheck, planNow, planOf, tradeSession, type PreCheck } from '../src/journal/plan'

// Made-up trades only. Times are Vancouver wall clock (UTC-7 all year).
const TZ = 'America/Vancouver'
const ACC = 'Tradovate DEMO-1'
const at = (date: string, time: string) => Date.parse(`${date}T${time}:00-07:00`)
let seq = 0
function tr(date: string, time: string, exitTime: string | undefined, pnl: number, x: Partial<JTrade> = {}): JTrade {
  seq++
  return { id: `t${seq}`, date, time, exitTime, market: 'NQ', side: 'long', pnl, size: 1, tags: [], account: ACC, source: 'tradovate', createdAt: seq, updatedAt: seq, ...x }
}
// No plan saved yet: no checklist expected.
const plan = { ...DEFAULT_PLAN, since: Infinity }
const chk = (date: string, time: string, x: Partial<PreCheck> = {}): PreCheck => ({ id: `c${++seq}`, at: at(date, time), market: 'NQ', side: 'long', contracts: 1, reason: 'Made-up reason', ...x })

describe('plan check', () => {
  const day1 = [
    tr('2026-12-08', '07:35', '07:41', -120),
    tr('2026-12-08', '07:42', '07:50', 60), // a minute after the loss
    tr('2026-12-08', '07:58', '08:05', -200), // 17 minutes after the last loss, but still over the limits
  ]
  const day2 = [tr('2026-12-09', '07:40', '07:52', 300)]
  const r = planCheck([...day1, ...day2], plan, [], TZ)

  it('groups by session and flags trades past the limits', () => {
    expect(r.sessions.map((s) => s.session)).toEqual(['2026-12-09', '2026-12-08'])
    const s = r.sessions[1]
    expect(s.trades.map((p) => p.flags)).toEqual([[], ['over', 'afterLoss', 'quick'], ['over', 'afterLoss']])
    expect(s.trades[1].sinceLossMin).toBe(1)
    expect(s.trades[2].sinceLossMin).toBe(17)
    expect(s.kept).toBe(false)
    expect(r.sessions[0].kept).toBe(true)
  })
  it('splits P&L into the trades the plan allowed and the extra ones', () => {
    expect(r.planPnl).toBe(180)
    expect(r.extraPnl).toBe(-140)
    expect(r.planTrades).toBe(2)
    expect(r.extraTrades).toBe(2)
    expect(r.quick).toBe(1)
    expect([r.kept, r.broken, r.streak]).toEqual([1, 1, 1])
  })
  it('lets a looser plan allow more', () => {
    const loose = planCheck(day1, { ...plan, maxTrades: 3, maxLosses: 2, cooldownMin: 0 }, [], TZ)
    expect(loose.sessions[0].kept).toBe(true)
  })
  it('measures the wait from the entry when the exit time is unknown', () => {
    const r2 = planCheck([tr('2026-12-08', '07:35', undefined, -50), tr('2026-12-08', '07:45', undefined, 20)], plan, [], TZ)
    expect(r2.sessions[0].trades[1].sinceLossMin).toBe(10)
  })
  it('counts the Sunday evening open towards Monday, like the firms', () => {
    expect(tradeSession(tr('2026-12-13', '16:44', '16:50', -5), TZ)).toBe('2026-12-14')
    expect(tradeSession(tr('2026-12-14', '07:31', '07:40', 5), TZ)).toBe('2026-12-14')
    // Typed in without a time: its own date.
    expect(tradeSession(tr('2026-12-13', '', undefined, 5, { time: undefined }), TZ)).toBe('2026-12-13')
  })
  it('puts an exit past midnight on the next day', () => {
    const t = tr('2026-12-08', '23:50', '00:10', 10)
    expect(exitMs(t, TZ)! - at('2026-12-08', '23:50')).toBe(20 * 60_000)
  })
})

describe('checklists against trades', () => {
  const since = at('2026-12-09', '00:00')
  it('matches each checklist to the next trade and flags trades without one after the plan was set', () => {
    const trades = [tr('2026-12-08', '07:40', '07:45', 50), tr('2026-12-09', '07:40', '07:52', 300), tr('2026-12-09', '09:00', '09:10', -40)]
    const checks = [chk('2026-12-09', '07:38'), chk('2026-12-09', '06:00')]
    const r = planCheck(trades, { ...plan, since }, checks, TZ)
    expect(r.byTrade[trades[0].id].flags).toEqual([]) // before the plan: no checklist expected
    expect(r.byTrade[trades[1].id].check?.id).toBe(checks[0].id)
    expect(r.byTrade[trades[1].id].flags).toEqual([])
    expect(r.byTrade[trades[2].id].flags).toEqual(['over', 'unchecked'])
    expect(r.unchecked).toBe(1)
  })
  it('accepts a checklist finished in the same minute as the entry, but not a skipped one', () => {
    const t = tr('2026-12-09', '07:40', '07:52', 30)
    expect(planCheck([t], { ...plan, since }, [chk('2026-12-09', '07:40', { at: at('2026-12-09', '07:40') + 50_000 })], TZ).byTrade[t.id].check).not.toBeNull()
    expect(planCheck([t], { ...plan, since }, [chk('2026-12-09', '07:39', { result: 'skipped' })], TZ).byTrade[t.id].flags).toEqual(['unchecked'])
  })
})

describe('where you stand right now', () => {
  it('stops after the loss and counts down the wait', () => {
    const n = planNow([tr('2026-12-08', '07:35', '07:41', -120)], [], plan, TZ, at('2026-12-08', '07:45'))
    expect(n).toMatchObject({ session: '2026-12-08', trades: 1, losses: 1, waitMs: 11 * 60_000 })
    expect(n.stop).toBe('You have 1 loss this session, and your plan stops at 1 loss.')
  })
  it('uses checklists marked as taken before the trades are imported', () => {
    const checks = [chk('2026-12-08', '07:30', { result: 'win', closedAt: at('2026-12-08', '07:40') }), chk('2026-12-08', '08:00')]
    const n = planNow([], checks, { ...plan, maxTrades: 2 }, TZ, at('2026-12-08', '08:05'))
    expect(n).toMatchObject({ trades: 2, losses: 0, waitMs: 0 })
    expect(n.stop).toBe('You have taken 2 trades this session, and your plan is 2 trades.')
    expect(n.open?.id).toBe(checks[1].id)
  })
  it('starts clean in a new session', () => {
    const n = planNow([tr('2026-12-08', '07:35', '07:41', -120)], [], plan, TZ, at('2026-12-08', '16:30'))
    expect(n).toMatchObject({ session: '2026-12-09', trades: 0, losses: 0, stop: null, open: null })
  })
  it('knows when the next session opens', () => {
    // Friday afternoon: Sunday 5 pm Chicago.
    expect(new Date(nextSessionOpen(Date.parse('2026-12-11T20:00:00Z'))).toISOString()).toBe('2026-12-13T23:00:00.000Z')
    // Monday morning: Monday 5 pm Chicago.
    expect(new Date(nextSessionOpen(Date.parse('2026-12-14T10:00:00Z'))).toISOString()).toBe('2026-12-14T23:00:00.000Z')
    // Monday just after the open: Tuesday's.
    expect(new Date(nextSessionOpen(Date.parse('2026-12-14T23:30:00Z'))).toISOString()).toBe('2026-12-15T23:00:00.000Z')
  })
})

describe('cleaning', () => {
  it('keeps a plan in range and its start date', () => {
    const p = cleanPlan({ maxTrades: '2', maxLosses: 0, cooldownMin: 999, checklist: ['  Only A+ setups  ', ''] }, 2000, { ...DEFAULT_PLAN, since: 1000, updatedAt: 1000 })
    expect(p).toEqual({ maxTrades: 2, maxLosses: 1, cooldownMin: 15, checklist: ['Only A+ setups'], since: 1000, updatedAt: 2000 })
    expect(cleanPlan({}, 5).checklist).toEqual(DEFAULT_CHECKLIST)
  })
  it('needs a market, side and reason for a checklist', () => {
    expect(cleanCheck({ market: 'nq', side: 'long' }, 1)).toBe('Write one sentence on why you are taking it.')
    expect(cleanCheck({ market: '', side: 'long', reason: 'x' }, 1)).toBe('Pick the market and the side.')
    const c = cleanCheck({ market: 'nq', side: 'short', reason: ' Made-up ', entry: '21,000', stop: '21010', contracts: '2', result: 'loss' }, 1.8e12)
    expect(c).toMatchObject({ market: 'NQ', side: 'short', reason: 'Made-up', entry: 21000, stop: 21010, contracts: 2, result: 'loss', closedAt: 1.8e12, at: 1.8e12 })
  })
  it('works out dollar risk on minis and micros', () => {
    expect(checkRisk({ market: 'NQ', entry: 21000, stop: 20990, contracts: 1 })).toEqual({ points: 10, dollars: 200, perPoint: 20 })
    expect(checkRisk({ market: 'MNQ', entry: 21000, stop: 20990, contracts: 2 })?.dollars).toBe(40)
    expect(checkRisk({ market: 'NAS100', entry: 21000, stop: 20990, contracts: 1 })).toBeNull()
  })
})

describe('news hold', () => {
  const t = Date.parse('2026-12-14T13:30:00Z')
  const news = [
    { title: 'CPI m/m', currency: 'USD', impact: 'High', t },
    { title: 'Core CPI m/m', currency: 'USD', impact: 'High', t },
    { title: 'German ZEW', currency: 'EUR', impact: 'High', t },
    { title: 'Empire State', currency: 'USD', impact: 'Medium', t },
  ]
  it('holds from 10 minutes before high-impact US news to 10 minutes after', () => {
    expect(newsHold(news, t - 11 * 60_000)).toBeNull()
    expect(newsHold(news, t - 9 * 60_000)).toEqual({ until: t + 10 * 60_000, titles: ['CPI m/m', 'Core CPI m/m'], at: t })
    expect(newsHold(news, t + 9 * 60_000)?.until).toBe(t + 10 * 60_000)
    expect(newsHold(news, t + 10 * 60_000)).toBeNull()
    expect(newsHold(null, t)).toBeNull()
  })
  it('uses the default plan until one is saved', () => {
    expect(planOf({})).toMatchObject({ maxTrades: 1, maxLosses: 1, cooldownMin: 15, since: Infinity })
  })
})

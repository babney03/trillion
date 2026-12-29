import { describe, expect, it } from 'vitest'
import { tiltCheck, tiltDue } from '../src/journal/tilt'
import { newsSplit } from '../src/journal/stats'
import { DEFAULT_CHECKLIST } from '../src/journal/plan'
import { APEX_25K_TRADOVATE, type EvalRules } from '../src/journal/eval'
import type { JournalData, JTrade } from '../src/journal/model'

// Made-up trades only. Tuesday 15 Dec 2026 in New York.
const NY = 'America/New_York'
const at = (hh: number, mm: number, day = 15) => Date.UTC(2026, 11, day, hh + 5, mm)
const trade = (time: string, exitTime: string, pnl: number, date = '2026-12-15'): JTrade => ({ id: `t${date}${time}`, date, time, exitTime, market: 'NQ', side: 'long', size: 1, pnl, tags: [], account: 'DEMO-1', createdAt: 0, updatedAt: 0 })
const plan = { maxTrades: 3, maxLosses: 2, cooldownMin: 15, checklist: DEFAULT_CHECKLIST, since: 0, updatedAt: 0 }
const demoEval: EvalRules = { ...APEX_25K_TRADOVATE, id: 'e1', account: 'DEMO-1', start: '2026-12-14', tz: NY, snapshot: null, createdAt: 0, updatedAt: 0 }

describe('tilt pushes', () => {
  it('says nothing without a saved plan', () => {
    expect(tiltCheck({ trades: [trade('10:00', '10:05', -200)], days: {} }, NY, at(10, 7), null).msgs).toEqual([])
  })

  it('starts the wait after a loss, once, and says when it is over', () => {
    const data: JournalData = { trades: [trade('10:00', '10:05', -200)], days: {}, plan }
    const a = tiltCheck(data, NY, at(10, 7), null)
    expect(a.msgs).toEqual([
      {
        kind: 'cooldown',
        title: 'Loss logged: wait until 10:20 am',
        body: "Your plan says 15 minutes after a loss. This is when revenge trades happen: step away from the screen. 2 trades and 1 loss left this session. I'll tell you when the wait is over.",
      },
    ])
    expect(tiltCheck(data, NY, at(10, 9), a.state).msgs).toEqual([])
    expect(tiltDue(a.state, 3, 2, at(10, 19)).msg).toBeNull()
    const due = tiltDue(a.state, 3, 2, at(10, 21))
    expect(due.msg).toEqual({
      kind: 'over',
      title: 'The wait is over',
      body: 'You can trade again if your plan allows it: 1 of 3 trades and 1 of 2 losses used this session. Run the checklist first, and take only a setup from your plan.',
    })
    expect(tiltDue(due.state, 3, 2, at(10, 26)).msg).toBeNull()
  })

  it("says you're done when the plan's losses are used, with the evaluation's room", () => {
    const data: JournalData = { trades: [trade('10:00', '10:05', -200), trade('10:40', '10:44', -150)], days: {}, plan, evals: [demoEval] }
    const first = tiltCheck({ ...data, trades: data.trades.slice(0, 1) }, NY, at(10, 7), null)
    const done = tiltCheck(data, NY, at(10, 45), first.state)
    expect(done.msgs).toHaveLength(1)
    expect(done.msgs[0].kind).toBe('done')
    expect(done.msgs[0].title).toBe('Done for this session')
    expect(done.msgs[0].body).toMatch(/^You have 2 losses this session, and your plan stops at 2 losses\. That's it until the next session opens at 6:00 pm\. Close the platform\. Apex 25K evaluation: \$[\d,]+ above the drawdown and \$[\d,]+ to the target\. Protect it\.$/)
    expect(tiltCheck(data, NY, at(11, 0), done.state).msgs).toEqual([])
    expect(tiltDue(done.state, 3, 2, at(11, 0)).msg).toBeNull()
  })

  it('starts fresh each session and drops a wait that ended long ago', () => {
    const data: JournalData = { trades: [trade('10:00', '10:05', -200)], days: {}, plan }
    const a = tiltCheck(data, NY, at(10, 7), null)
    expect(tiltDue(a.state, 3, 2, at(11, 30)).msg).toBeNull()
    const next = tiltCheck(data, NY, at(10, 7, 16), a.state)
    expect(next.state.session).toBe('2026-12-16')
    expect(next.msgs).toEqual([])
  })
})

describe('trades around big US news', () => {
  const R = Date.UTC(2026, 11, 10, 13, 30) // CPI, 8:30 am New York
  const releases = [{ title: 'CPI m/m', t: R }, { title: 'FOMC Statement', t: Date.UTC(2026, 11, 9, 19, 0) }]
  const from = Date.UTC(2026, 11, 6, 22)
  const trades = [
    trade('08:20', '08:25', -120, '2026-12-10'),
    trade('08:35', '08:50', -300, '2026-12-10'),
    trade('10:30', '10:45', 250, '2026-12-10'),
    trade('14:10', '14:20', 90, '2026-12-09'),
    trade('09:45', '10:00', 400, '2026-12-03'),
  ]
  it('splits entries near a release from the rest, before and after', () => {
    const s = newsSplit(trades, releases, from, NY)
    expect(s.rows.map((r) => [r.key, r.trades, r.wins, r.losses, r.pnl])).toEqual([
      ['near', 3, 1, 2, -330],
      ['before', 1, 0, 1, -120],
      ['after', 2, 1, 1, -210],
      ['away', 1, 1, 0, 250],
    ])
    expect(s.byKind.map((b) => [b.key, b.trades, b.pnl])).toEqual([['inflation', 2, -420], ['fed', 1, 90]])
    expect(s.uncounted).toBe(1)
  })
  it('honours the window', () => {
    expect(newsSplit(trades, releases, from, NY, 5).rows[0].trades).toBe(1)
  })
})

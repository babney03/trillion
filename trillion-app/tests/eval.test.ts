import { describe, expect, it, vi } from 'vitest'
import { APEX_25K_TRADOVATE, APEX_50K_TRADOVATE, cleanEval, evalAlert, evalRiskLine, evalStatus, localDate, minis, sessionOf, tradeMs, type EvalRules } from '../src/journal/eval'
import type { JournalData, JTrade } from '../src/journal/model'

// In-memory stand-in for Netlify Blobs.
const mem = vi.hoisted(() => new Map<string, string>())
vi.mock('@netlify/blobs', () => ({
  getStore: () => ({
    get: async (k: string, o?: { type?: string }) => {
      const x = mem.get(k)
      if (x === undefined) return null
      return o?.type === 'json' ? JSON.parse(x) : x
    },
    setJSON: async (k: string, v: unknown) => void mem.set(k, JSON.stringify(v)),
    set: async (k: string, v: string) => void mem.set(k, v),
    delete: async (k: string) => void mem.delete(k),
  }),
}))

const sent = vi.hoisted(() => [] as { endpoint: string; payload: any }[])
vi.mock('web-push', () => ({
  default: {
    setVapidDetails: () => {},
    sendNotification: async (sub: { endpoint: string }, body: string) => void sent.push({ endpoint: sub.endpoint, payload: JSON.parse(body) }),
  },
}))

// Made-up trades only: nothing here comes from a real account.
const ACC = 'APEX-TEST-1'
let seq = 0
function tr(date: string, pnl: number, x: Partial<JTrade> = {}): JTrade {
  seq++
  return { id: `t${String(seq).padStart(6, '0')}`, date, time: `09:${String(seq % 60).padStart(2, '0')}`, market: 'NQ', side: 'long', size: 1, pnl, tags: [], account: ACC, source: 'tradovate', createdAt: seq, updatedAt: seq, ...x }
}
const rules = (x: Partial<EvalRules> = {}): EvalRules => ({
  ...APEX_50K_TRADOVATE,
  id: 'ev-test',
  account: ACC,
  start: '2026-12-01',
  tz: 'UTC',
  snapshot: null,
  createdAt: 0,
  updatedAt: 0,
  ...x,
})

describe('evaluation tracker', () => {
  it('trails the drawdown on the highest balance and counts down to the target', () => {
    const s = evalStatus(rules(), [tr('2026-12-03', 640, { entry: 21_480.5, stop: 21_493, side: 'short' })], '2026-12-03')
    expect(s).toMatchObject({ trades: 1, balance: 50_640, profit: 640, peak: 50_640, threshold: 48_640, room: 2_000, toTarget: 2_360, level: 'ok', estimated: true, tradingDays: 1 })
    expect(s.progress).toBeCloseTo(0.2133, 3)
    expect(s.today).toEqual({ date: '2026-12-03', pnl: 640, trades: 1 })
    expect(s.typicalRisk).toBe(250) // 12.5 points on 1 NQ
    expect(s.lossesLeft).toBe(8)
    expect(s.main).toEqual({ root: 'NQ', perPoint: 20 })
    expect(s.notes.join(' ')).toContain('closed trades only')
  })

  it("the owner's 25K: end-of-day trail, $500 daily limit, 4 minis, no deadline", () => {
    expect(APEX_25K_TRADOVATE).toMatchObject({ size: 25_000, target: 1_500, drawdown: 1_000, trailing: 'eod', dailyLoss: 500, maxMinis: 4, days: null, feePerContract: 3.1 })
    const r = rules({ ...APEX_25K_TRADOVATE, feePerContract: 0 })
    const win = tr('2026-12-03', 640, { entry: 21_480.5, stop: 21_493, side: 'short' })
    // The session is still open: the threshold has not moved yet, and the daily limit caps the risk.
    expect(evalStatus(r, [win], '2026-12-03')).toMatchObject({ balance: 25_640, threshold: 24_000, room: 1_640, budget: 500, level: 'ok', estimated: false })
    const next = evalStatus(r, [win], '2026-12-04')
    expect(next).toMatchObject({ threshold: 24_640, room: 1_000, toTarget: 860, budget: 500, lossesLeft: 2, daysLeft: null, level: 'ok' })
    expect(evalRiskLine(r, next, 450, 'NQ', 'MNQ')).toBe('Apex 25K evaluation: $500 room; 1 NQ at this stop uses 90% of it, 1 MNQ 9%.')
    expect(evalStatus(r, [tr('2026-12-03', 100, { size: 5 })], '2026-12-04').level).toBe('warn') // over 4 minis
    // A losing session uses up the daily limit; the next session starts with it fresh and the threshold unchanged.
    const day = [win, tr('2026-12-04', -300), tr('2026-12-04', -230)]
    const hit = evalStatus(r, day, '2026-12-04')
    expect(hit).toMatchObject({ balance: 25_110, room: 470, dailyLeft: -30, budget: 0, level: 'danger' })
    expect(hit.notes.join(' ')).toContain('daily loss limit is used up')
    expect(evalStatus(r, day, '2026-12-05')).toMatchObject({ threshold: 24_640, room: 470, dailyLeft: 500, budget: 470, level: 'warn' })
  })

  it('counts days by futures session: Sunday evening belongs to Monday', () => {
    expect(sessionOf(Date.UTC(2026, 11, 13, 23, 44))).toBe('2026-12-14') // Sunday 5:44 pm Chicago
    expect(sessionOf(Date.UTC(2026, 11, 14, 14, 0))).toBe('2026-12-14') // Monday 8 am
    expect(sessionOf(Date.UTC(2026, 11, 14, 21, 59))).toBe('2026-12-14') // 3:59 pm
    expect(sessionOf(Date.UTC(2026, 11, 14, 22, 30))).toBe('2026-12-15') // after the 4 pm close
    expect(tradeMs({ date: '2026-12-13', time: '17:44' }, 'America/Chicago')).toBe(Date.UTC(2026, 11, 13, 23, 44))
    expect(tradeMs({ date: '2026-12-13' }, 'UTC')).toBe(Date.UTC(2026, 11, 13, 23, 59))
    const r = rules({ ...APEX_25K_TRADOVATE, feePerContract: 0, tz: 'America/Chicago' })
    const t = [tr('2026-12-11', 300, { time: '10:00' }), tr('2026-12-13', -200, { time: '17:30' }), tr('2026-12-14', -150, { time: '08:00' })]
    const s = evalStatus(r, t, '2026-12-14')
    expect(s.today).toEqual({ date: '2026-12-14', pnl: -350, trades: 2 })
    expect(s.tradingDays).toBe(2)
    expect(s.threshold).toBe(24_300) // Friday's close
  })

  it('warns at half the drawdown, is in danger at a quarter, and fails at the threshold', () => {
    const t = [tr('2026-12-03', 640), tr('2026-12-04', -600), tr('2026-12-04', -500)]
    expect(evalStatus(rules(), t, '2026-12-04')).toMatchObject({ balance: 49_540, threshold: 48_640, room: 900, level: 'warn' })
    t.push(tr('2026-12-04', -400))
    expect(evalStatus(rules(), t, '2026-12-04')).toMatchObject({ room: 500, level: 'danger', budget: 500 })
    t.push(tr('2026-12-05', -500))
    expect(evalStatus(rules(), t, '2026-12-05')).toMatchObject({ balance: 48_640, room: 0, level: 'failed' })
  })

  it('a touch of the threshold fails it even if the balance came back', () => {
    const s = evalStatus(rules(), [tr('2026-12-10', -2_000), tr('2026-12-10', 500)], '2026-12-10')
    expect(s.level).toBe('failed')
    expect(s.room).toBe(500)
    expect(s.notes[0]).toContain('touched the threshold')
  })

  it('passes at the target, after any minimum days', () => {
    const t = [tr('2026-12-02', 1_800), tr('2026-12-03', 1_300)]
    expect(evalStatus(rules(), t, '2026-12-03').level).toBe('passed')
    const s = evalStatus(rules({ minDays: 5 }), t, '2026-12-03')
    expect(s.level).toBe('ok')
    expect(s.notes[0]).toBe('Target reached; 3 more trading days needed.')
  })

  it('end-of-day trailing moves only once the session is over', () => {
    const r = rules({ trailing: 'eod' })
    const t = [tr('2026-12-02', 1_000), tr('2026-12-02', -300)]
    expect(evalStatus(r, t, '2026-12-02')).toMatchObject({ balance: 50_700, threshold: 48_000, room: 2_700 })
    expect(evalStatus(r, t, '2026-12-03')).toMatchObject({ threshold: 48_700, room: 2_000 })
    expect(evalStatus(rules(), t, '2026-12-02')).toMatchObject({ threshold: 49_000, room: 1_700 }) // intraday took the 51,000 high
  })

  it('a fixed drawdown never moves, and a locked one stops at the lock', () => {
    const t = [tr('2026-12-02', 2_500), tr('2026-12-03', -1_000)]
    expect(evalStatus(rules({ trailing: 'static' }), t, '2026-12-03')).toMatchObject({ threshold: 48_000, room: 3_500 })
    expect(evalStatus(rules({ lockAt: 50_100 }), t, '2026-12-03')).toMatchObject({ threshold: 50_100, locked: true, room: 1_400 })
    expect(evalStatus(rules(), t, '2026-12-03')).toMatchObject({ threshold: 50_500, locked: false, room: 1_000 })
  })

  it('a dashboard reading re-anchors the balance and threshold; later trades go on top', () => {
    const at = Date.UTC(2026, 11, 3, 23)
    const r = rules({ snapshot: { at, balance: 50_500, threshold: 48_900 } })
    const t = [tr('2026-12-03', 640), tr('2026-12-04', 200)]
    const s = evalStatus(r, t, '2026-12-04')
    expect(s).toMatchObject({ balance: 50_700, threshold: 48_900, room: 1_800 })
    expect(s.estimated).toBe(true) // a trade after the reading
    expect(evalStatus(r, t.slice(0, 1), '2026-12-03')).toMatchObject({ balance: 50_500, threshold: 48_900, estimated: false })
    expect(evalStatus(r, [...t, tr('2026-12-04', 600)], '2026-12-04')).toMatchObject({ balance: 51_300, threshold: 49_300 })
  })

  it('a reading without a threshold keeps the earlier high', () => {
    const at = Date.UTC(2026, 11, 3, 23)
    const t = [tr('2026-12-03', 640)]
    expect(evalStatus(rules({ snapshot: { at, balance: 50_400, threshold: null } }), t, '2026-12-04')).toMatchObject({ balance: 50_400, threshold: 48_640, room: 1_760 })
    expect(evalStatus(rules({ trailing: 'eod', snapshot: { at, balance: 50_400, threshold: null } }), t, '2026-12-04')).toMatchObject({ threshold: 48_640, room: 1_760 })
  })

  it('takes commission off, counts micros as a tenth, and flags too many contracts', () => {
    expect(evalStatus(rules({ feePerContract: 4 }), [tr('2026-12-02', 500, { size: 2 })], '2026-12-02').balance).toBe(50_492)
    expect(minis({ market: 'MNQ', size: 20 })).toBe(2)
    expect(minis({ market: 'MNQZ6', size: 5 })).toBe(0.5)
    const s = evalStatus(rules(), [tr('2026-12-02', 100, { size: 7 })], '2026-12-02')
    expect(s).toMatchObject({ maxMinisUsed: 7, level: 'warn' })
    expect(s.notes.join(' ')).toContain('limit is 6')
    expect(evalStatus(rules(), [tr('2026-12-02', 100, { market: 'MNQ', size: 30 })], '2026-12-02')).toMatchObject({ maxMinisUsed: 3, level: 'ok', main: { root: 'NQ', perPoint: 20 } })
  })

  it('counts calendar days and runs out of time', () => {
    const t = [tr('2026-12-02', 500)]
    expect(evalStatus(rules(), t, '2026-12-02')).toMatchObject({ endDate: '2026-12-30', daysLeft: 29, level: 'ok' })
    expect(evalStatus(rules(), t, '2026-12-27')).toMatchObject({ daysLeft: 4, level: 'warn' })
    expect(evalStatus(rules(), t, '2026-12-31')).toMatchObject({ daysLeft: 0, level: 'expired' })
  })

  it('uses only that account, from the start day, and a daily limit when there is one', () => {
    const t = [tr('2026-11-30', -1_000), tr('2026-12-02', 300, { account: 'Other' }), tr('2026-12-02', -700), tr('2026-12-02', 200, { pnl: undefined })]
    const s = evalStatus(rules({ dailyLoss: 1_000 }), t, '2026-12-02')
    expect(s).toMatchObject({ trades: 1, balance: 49_300, dailyLeft: 300, budget: 300, level: 'warn' })
    expect(evalStatus(rules({ dailyLoss: 1_000 }), [...t, tr('2026-12-02', -100)], '2026-12-02').level).toBe('danger')
  })

  it('reports the best day as a share of profit for consistency rules', () => {
    const s = evalStatus(rules({ consistency: 50 }), [tr('2026-12-02', 1_200), tr('2026-12-03', 300), tr('2026-12-04', 500)], '2026-12-04')
    expect(s.bestDay).toEqual({ date: '2026-12-02', pnl: 1_200 })
    expect(s.bestDayPct).toBe(60)
    expect(s.notes.join(' ')).toContain('above the 50% consistency rule')
  })

  it('cleans what the app sends', () => {
    expect(cleanEval({ start: '2026-12-01', size: 50_000, target: 3_000, drawdown: 2_000 }, 1)).toBe('Pick the account its trades are imported under.')
    expect(cleanEval({ account: ACC, start: '2026-12-01', size: 50_000, target: 3_000, drawdown: 60_000 }, 1)).toBe('The drawdown must be smaller than the account.')
    expect(cleanEval({ account: ACC, start: '2026-12-01', size: '50,000', target: '3000', drawdown: '$2,000', maxMinis: '', snapshot: { balance: '50,400', threshold: '' }, tz: 'America/Vancouver' }, 5)).toMatchObject({
      account: ACC,
      size: 50_000,
      drawdown: 2_000,
      trailing: 'intraday',
      maxMinis: null,
      lockAt: null,
      feePerContract: 0,
      snapshot: { at: 5, balance: 50_400, threshold: null },
      tz: 'America/Vancouver',
      updatedAt: 5,
    })
    expect((cleanEval({ account: ACC, start: '2026-12-01', size: 50_000, target: 3_000, drawdown: 2_000, snapshot: { at: 1_765_000_000_000, balance: 50_000, threshold: 48_000 } }, 1) as EvalRules).snapshot?.at).toBe(1_765_000_000_000)
    expect(cleanEval({ account: ACC, start: '2026-12-01', size: 50_000, target: 3_000, drawdown: 2_000, snapshot: { balance: 50_000, threshold: 51_000 } }, 1)).toBe('The threshold must be below the balance.')
  })

  it('alerts the phone only when things get worse or finish', () => {
    const t = [tr('2026-12-03', 640), tr('2026-12-04', -1_080)]
    const s = evalStatus(rules(), t, '2026-12-04') // room 920: careful
    expect(s.level).toBe('warn')
    expect(evalAlert(rules(), s)).toEqual({
      title: 'Apex 50K evaluation: half the drawdown used',
      body: '$920 left before the $48,640 threshold, $3,440 to the target. A full stop on 1 NQ can be at most 46.0 points.',
      tag: 'eval:ev-test:warn',
    })
    expect(evalAlert(rules({ alerted: 'warn' }), s)).toBeNull()
    const worse = evalStatus(rules(), [...t, tr('2026-12-04', -450)], '2026-12-04')
    expect(evalAlert(rules({ alerted: 'warn' }), worse)?.title).toBe('Apex 50K evaluation: close to failing')
    expect(evalAlert(rules({ alerted: 'danger' }), s)).toBeNull()
    expect(evalAlert(rules({ alerted: 'warn' }), evalStatus(rules(), [tr('2026-12-02', 3_100)], '2026-12-02'))?.title).toBe('Apex 50K evaluation: target reached')
  })

  it('writes the evaluation line for a setup alert', () => {
    const s = evalStatus(rules(), [tr('2026-12-10', -350)], '2026-12-10')
    expect(evalRiskLine(rules(), s, 450, 'NQ', 'MNQ')).toBe('Apex 50K evaluation: $1,650 room; 1 NQ at this stop uses 27% of it, 1 MNQ 3%.')
  })

  it('knows the local day in the saved time zone', () => {
    expect(localDate(Date.UTC(2026, 11, 14, 5), 'America/Phoenix')).toBe('2026-12-13')
    expect(localDate(Date.UTC(2026, 11, 14, 5), 'UTC')).toBe('2026-12-14')
    expect(localDate(Date.UTC(2026, 11, 14, 5), 'Not/AZone')).toBe('2026-12-14')
  })
})

describe('evaluation checks after an import', () => {
  it('a broker sync keeps the evaluations and records the level it reached', async () => {
    const { addToJournal } = await import('../netlify/lib/brokers')
    const start: JournalData = { trades: [tr('2026-12-03', 640)], days: {}, evals: [rules({ alerted: 'ok', tz: 'UTC' })] }
    mem.set('journal/v1', JSON.stringify(start))
    const r = await addToJournal([tr('2026-12-04', -1_100)], Date.UTC(2026, 11, 4, 20))
    expect(r.added).toBe(1)
    const saved = JSON.parse(mem.get('journal/v1')!) as JournalData
    expect(saved.trades).toHaveLength(2)
    expect(saved.evals).toHaveLength(1)
    expect(saved.evals![0].alerted).toBe('warn')
  })

  it('warns the phone when a sync takes an evaluation into danger, and adds the room to ICC entries', async () => {
    process.env.VAPID_PUBLIC_KEY = 'test-public'
    process.env.VAPID_PRIVATE_KEY = 'test-private'
    try {
      const { addToJournal } = await import('../netlify/lib/brokers')
      const { sendAlerts } = await import('../netlify/lib/push')
      sent.length = 0
      mem.set('alerts/subs', JSON.stringify([{ endpoint: 'https://push.example/a', keys: { p256dh: 'k', auth: 'a' }, prefs: { mine: true, trials: true, closed: true }, createdAt: 0 }]))
      mem.set('journal/v1', JSON.stringify({ trades: [tr('2026-12-03', 640)], days: {}, evals: [rules({ alerted: 'ok' })] }))
      const now = Date.UTC(2026, 11, 4, 17)
      await addToJournal([tr('2026-12-04', -1_640)], now)
      expect(sent.map((x) => x.payload.title)).toEqual(['Apex 50K evaluation: close to failing'])
      expect(sent[0].payload.url).toBe('/#trades')
      await addToJournal([tr('2026-12-04', 50)], now) // still in danger: no second ping
      expect(sent).toHaveLength(1)

      await sendAlerts([{ kind: 'setup', t: now, track: 'NAS100:icc', market: 'NAS100', strategy: 'icc', side: 'short', taken: false, type: 'market', entry: 25_940, stop: 25_952.5, target: 25_880 }], now)
      expect(sent).toHaveLength(2)
      expect(sent[1].payload.title).toBe('ICC: Short Nasdaq 100 (NQ)')
      expect(sent[1].payload.body).toContain('Apex 50K evaluation: $410 room; 1 NQ at this stop uses 61% of it, 1 MNQ 6%.')
    } finally {
      delete process.env.VAPID_PUBLIC_KEY
      delete process.env.VAPID_PRIVATE_KEY
    }
  })
})

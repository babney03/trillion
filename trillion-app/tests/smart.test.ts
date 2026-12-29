import { describe, expect, it } from 'vitest'
import { answer, needsJournal, type Snapshot } from '../src/ui/assistant'
import { clearToTrade, clockAt, dayClock, eventKind, futuresClosed, marketHours, newsImpact, spoken, whyMoving } from '../src/ui/smart'
import type { CalEvent, IntelPayload, NewsItem } from '../src/ui/data'
import type { JournalData, JTrade } from '../src/journal/model'
import { APEX_25K_TRADOVATE, type EvalRules } from '../src/journal/eval'
import { DEFAULT_CHECKLIST } from '../src/journal/plan'

// Made-up data only. Tuesday 15 Dec 2026, 12:12 pm in New York.
const NOW = Date.UTC(2026, 11, 15, 17, 12)
const NY = 'America/New_York'
const MIN = 60_000
const HOUR = 3_600_000

const ev = (title: string, t: number, o: Partial<CalEvent> = {}): CalEvent => ({ title, currency: 'USD', impact: 'High', t, forecast: '', previous: '', ...o })
const news = (title: string, t: number): NewsItem => ({ title, link: 'https://example.com', t, source: 'Example' })
const intelOf = (calendar: CalEvent[] | null, rest: Partial<Record<'markets' | 'energy' | 'crypto', NewsItem[]>> = {}): IntelPayload => ({
  now: NOW,
  sections: {
    ...(calendar ? { calendar: { t: NOW, data: calendar } } : {}),
    ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, { t: NOW, data: v }])),
  },
})

const CPI_AT = Date.UTC(2026, 11, 16, 13, 30) // Wednesday 8:30 am New York
const FOMC_AT = Date.UTC(2026, 11, 16, 19, 0) // Wednesday 2 pm New York
const WEEK: CalEvent[] = [
  ev('CPI m/m', CPI_AT, { forecast: '0.3%', previous: '0.2%' }),
  ev('Core CPI m/m', CPI_AT, { forecast: '0.3%', previous: '0.3%' }),
  ev('FOMC Statement', FOMC_AT),
  ev('ECB Press Conference', NOW + 30 * MIN, { currency: 'EUR' }),
  ev('Retail Sales m/m', NOW + 2 * HOUR, { impact: 'Medium' }),
]

describe('clock words', () => {
  it('speaks times and durations plainly', () => {
    expect(clockAt(NOW, NY)).toBe('12:12 pm')
    expect(clockAt(CPI_AT + 30 * MIN, NY)).toBe('9 am')
    expect(dayClock(NOW + HOUR, NOW, NY)).toBe('today at 1:12 pm')
    expect(dayClock(CPI_AT, NOW, NY)).toBe('tomorrow at 8:30 am')
    expect(dayClock(NOW + 3 * 24 * HOUR, NOW, NY)).toBe('on Friday at 12:12 pm')
    expect(spoken(45 * MIN)).toBe('45 minutes')
    expect(spoken(HOUR)).toBe('1 hour')
    expect(spoken(3 * HOUR + 10 * MIN)).toBe('3 hours 10 minutes')
    expect(spoken(50 * HOUR)).toBe('2 days')
  })
})

describe('eventKind', () => {
  it('sorts releases by how they move markets', () => {
    expect(eventKind('Core CPI m/m')).toBe('inflation')
    expect(eventKind('Core PCE Price Index m/m')).toBe('inflation')
    expect(eventKind('Average Hourly Earnings m/m')).toBe('inflation')
    expect(eventKind('FOMC Statement')).toBe('fed')
    expect(eventKind('Fed Chair Powell Speaks')).toBe('fed')
    expect(eventKind('Federal Funds Rate')).toBe('fed')
    expect(eventKind('Unemployment Claims')).toBe('claims')
    expect(eventKind('Non-Farm Employment Change')).toBe('jobs')
    expect(eventKind('JOLTS Job Openings')).toBe('jobs')
    expect(eventKind('Crude Oil Inventories')).toBe('oil')
    expect(eventKind('Retail Sales m/m')).toBe('growth')
    expect(eventKind('ISM Services PMI')).toBe('growth')
    expect(eventKind('Advance GDP q/q')).toBe('growth')
    expect(eventKind('Philly Fed Manufacturing Index')).toBe('growth')
    expect(eventKind('Empire State Manufacturing Index')).toBe('growth')
    expect(eventKind('Treasury Currency Report')).toBe('other')
  })
})

describe('newsImpact', () => {
  it('names the next release, its forecast, what it usually does and the checklist hold', () => {
    const text = newsImpact(intelOf(WEEK, { markets: [news('Stocks edge higher ahead of inflation data.', NOW - HOUR), news('Old story', NOW - 30 * HOUR)] }), NOW, NY)
    expect(text).toContain('Next is CPI m/m and Core CPI m/m, tomorrow at 8:30 am, in 20 hours 18 minutes. Forecast 0.3%, previous 0.2%.')
    expect(text).toContain('Hotter than forecast usually lifts yields and the dollar, which tends to push the Nasdaq and gold down.')
    expect(text).toContain('Then FOMC Statement, tomorrow at 2 pm. A hawkish tone, meaning fewer or later rate cuts, usually lifts the dollar and weighs on the Nasdaq and gold.')
    expect(text).toContain('Your checklist holds you out from 8:20 am to 8:40 am.')
    expect(text).toContain('Latest market headline: Stocks edge higher ahead of inflation data.')
    expect(text).not.toContain('ECB')
    expect(text).not.toContain('Retail Sales')
    expect(text).not.toContain('Old story')
  })
  it('gives the hold times in your own zone', () => {
    expect(newsImpact(intelOf(WEEK), NOW, 'Etc/GMT+7')).toContain('Your checklist holds you out from 6:20 am to 6:40 am.')
  })
  it('mentions a release that just came out and the news hold it puts you in', () => {
    const text = newsImpact(intelOf([ev('Unemployment Claims', NOW - 5 * MIN), ...WEEK]), NOW, NY)
    expect(text).toMatch(/^Unemployment Claims came out 5 minutes ago\. I don't have the number or the reaction yet, so check the Intel tab/)
    expect(text).toContain("You're inside the news hold now; the checklist opens again at 12:17 pm.")
    expect(text).not.toContain('Your checklist holds you out')
  })
  it('says when nothing big is left this week, or when the calendar is missing', () => {
    expect(newsImpact(intelOf([ev('Old CPI', NOW - 2 * 24 * HOUR)]), NOW, NY)).toMatch(/no more high-impact US releases this week/)
    expect(newsImpact(intelOf(null), NOW, NY)).toMatch(/can't load the economic calendar/)
    expect(newsImpact(null, NOW, NY)).toMatch(/can't load the economic calendar/)
  })
})

describe('marketHours', () => {
  it('counts down to the New York open', () => {
    expect(marketHours(Date.UTC(2026, 11, 15, 13, 0), NY)).toBe('New York opens at 9:30 am your time, in 1 hour 30 minutes. Futures are open.')
  })
  it('says how long New York has left, in your time', () => {
    expect(marketHours(NOW, NY)).toBe('New York is open until 4 pm your time, 3 hours 48 minutes from now. Futures are open.')
    expect(marketHours(NOW, 'Etc/GMT+7')).toContain('open until 2 pm your time')
  })
  it('knows the daily futures break, Friday close and the weekend', () => {
    expect(marketHours(Date.UTC(2026, 11, 15, 22, 30), NY)).toBe('New York has closed for the day. Futures are closed; they reopen today at 6 pm.')
    expect(marketHours(Date.UTC(2026, 11, 18, 23, 0), NY)).toBe('New York has closed for the day. Futures are closed; they reopen on Sunday at 6 pm.')
    expect(marketHours(Date.UTC(2026, 11, 19, 17, 0), NY)).toBe('New York is closed for the weekend. Futures are closed; they reopen tomorrow at 6 pm.')
    expect(marketHours(Date.UTC(2026, 11, 21, 0, 0), NY)).toBe('New York is closed for the weekend. Futures are open. Heads up: New York closes early on Thursday for Christmas Eve.')
  })
  it('matches the futures hours', () => {
    expect(futuresClosed(NOW)).toBe(false)
    expect(futuresClosed(Date.UTC(2026, 11, 15, 22, 30))).toBe(true)
    expect(futuresClosed(Date.UTC(2026, 11, 20, 22, 0))).toBe(true) // Sunday 5 pm New York
    expect(futuresClosed(Date.UTC(2026, 11, 20, 23, 30))).toBe(false) // Sunday 6:30 pm
  })
})

describe('whyMoving', () => {
  const intel = intelOf([ev('CPI m/m', NOW - 2 * HOUR)], {
    markets: [news('Gold slides as the dollar firms', NOW - HOUR), news('Nvidia leads a chip rally', NOW - 2 * HOUR), news('Gold hits a record', NOW - 30 * HOUR)],
    energy: [news('Oil jumps on an OPEC+ cut', NOW - HOUR)],
    crypto: [news('Bullion demand in India falls.', NOW - 3 * HOUR)],
  })
  const gold = { px: 3920.7, prev: 3984.4, chg: -1.6, volume: 1e8, funding: 0, t: NOW }

  it('gives the move with the newest headlines about that market and a release just out', () => {
    expect(whyMoving('GOLD', gold, intel, NOW)).toBe(
      'Gold is down 1.60 percent on the day. The latest gold headlines: Gold slides as the dollar firms. Bullion demand in India falls. CPI m/m came out 2 hours ago, which often moves it.',
    )
    expect(whyMoving('NAS100', undefined, intel, NOW)).toContain('The latest Nasdaq headlines: Nvidia leads a chip rally.')
  })
  it('says so when it has no headlines or price', () => {
    const text = whyMoving('BTC', undefined, intelOf([], { markets: [news('Gold slides', NOW - HOUR)] }), NOW)
    expect(text).toBe('I have no live price for Bitcoin right now. I have no headlines about bitcoin from the last day.')
  })
})

describe('clearToTrade', () => {
  const plan = (o: Partial<NonNullable<JournalData['plan']>> = {}): NonNullable<JournalData['plan']> => ({ maxTrades: 2, maxLosses: 1, cooldownMin: 15, checklist: DEFAULT_CHECKLIST, since: 0, updatedAt: 0, ...o })
  const trade = (time: string, exitTime: string, pnl: number): JTrade => ({ id: `t${time}`, date: '2026-12-15', time, exitTime, market: 'NQ', side: 'long', size: 1, pnl, tags: [], account: 'DEMO-1', createdAt: 0, updatedAt: 0 })
  const demoEval: EvalRules = { ...APEX_25K_TRADOVATE, id: 'e1', account: 'DEMO-1', start: '2026-12-14', tz: NY, snapshot: null, createdAt: 0, updatedAt: 0 }
  const data = (o: Partial<JournalData> = {}): JournalData => ({ trades: [], days: {}, plan: plan(), ...o })

  it('says when futures are closed', () => {
    expect(clearToTrade(data(), WEEK, Date.UTC(2026, 11, 19, 17), NY)).toBe('Futures are closed right now. They reopen tomorrow at 6 pm.')
  })
  it('holds you out around big US news', () => {
    expect(clearToTrade(data(), [ev('CPI m/m', NOW + 5 * MIN)], NOW, NY)).toBe('Not yet. CPI m/m is due at 12:17 pm, and your checklist opens again at 12:27 pm.')
    expect(clearToTrade(data(), [ev('CPI m/m', NOW - 4 * MIN)], NOW, NY)).toBe('Not yet. CPI m/m just came out, and your checklist opens again at 12:18 pm.')
  })
  it('needs a saved plan', () => {
    expect(clearToTrade(data({ plan: undefined }), WEEK, NOW, NY)).toMatch(/haven't saved a trading plan/)
  })
  it('stops you after the losses your plan allows', () => {
    expect(clearToTrade(data({ trades: [trade('10:00', '10:05', -200)] }), WEEK, NOW, NY)).toBe(
      "No. You have 1 loss this session, and your plan stops at 1 loss. You're done for this session; the next one opens today at 6 pm.",
    )
  })
  it('makes you wait out the cooldown after a loss', () => {
    const d = data({ plan: plan({ maxTrades: 3, maxLosses: 2, cooldownMin: 30 }), trades: [trade('11:55', '12:00', -150)] })
    expect(clearToTrade(d, WEEK, NOW, NY)).toBe('Not yet. Wait 18 minutes more after your last loss, then run the checklist.')
  })
  it('says yes with the trades used, each evaluation budget and news coming up', () => {
    const d = data({ trades: [trade('09:40', '09:50', 120)], evals: [demoEval] })
    const text = clearToTrade(d, [...WEEK, ev('Core PCE Price Index m/m', NOW + 40 * MIN)], NOW, NY)
    expect(text).toMatch(/^Yes, your plan allows it: 1 of 2 trades and 0 of 1 losses so far this session\. Run the checklist first\./)
    expect(text).toMatch(/Apex 25K evaluation can lose [\d,]+ dollars today before a rule breaks\./)
    expect(text).toContain('Heads up: Core PCE Price Index m/m is in 40 minutes.')
  })
})

describe('answer routes the thinking questions', () => {
  const snap: Snapshot = {
    now: NOW,
    tz: NY,
    quotes: { GOLD: { px: 3920.7, prev: 3984.4, chg: -1.6, volume: 1e8, funding: 0, t: NOW } },
    bot: null,
    intel: intelOf(WEEK, { markets: [news('Gold slides as the dollar firms', NOW - HOUR)] }),
    trends: null,
    movers: null,
  }

  it('answers news impact questions with the playbook, not prices', () => {
    for (const q of ['How will the news affect the market?', 'What matters today?', 'how will cpi move gold', "what's coming up"]) {
      expect(answer(q, snap).text, q).toContain('Next is CPI m/m and Core CPI m/m')
    }
  })
  it('asks you to unlock My trading for plan questions, and loads the journal for them', () => {
    expect(answer('Am I clear to trade?', snap).text).toBe('Unlock My trading once on this device so I can check your plan.')
    expect(needsJournal('Am I clear to trade?')).toBe(true)
    expect(needsJournal('can I take another trade')).toBe(true)
    expect(needsJournal("What's the price of gold?")).toBe(false)
    const journal: JournalData = { trades: [], days: {}, plan: { maxTrades: 1, maxLosses: 1, cooldownMin: 15, checklist: DEFAULT_CHECKLIST, since: 0, updatedAt: 0 } }
    expect(answer('Am I clear to trade?', { ...snap, journal }).text).toMatch(/^Yes, your plan allows it: 0 of 1 trades/)
  })
  it('explains why a market is moving and opens it', () => {
    const r = answer('why is gold down today', snap)
    expect(r.text).toContain('The latest gold headlines: Gold slides as the dollar firms.')
    expect(r.market).toBe('GOLD')
  })
  it('says whether the market is open', () => {
    expect(answer('is the market open', snap).text).toMatch(/^New York is open until 4 pm your time/)
    expect(answer('When does New York open?', snap).text).toMatch(/^New York is open until/)
  })
  it('leaves the quick answers alone', () => {
    expect(answer("What's the price of gold?", snap).text).toBe('Gold is at 3,920.7, down 1.60 percent on the day.')
    expect(answer('how is the bot doing', snap).text).toBe("I can't reach the bot right now.")
    expect(answer('open the backtest tab', snap).go).toBe('backtest')
    expect(answer('Next news event', snap).text).toMatch(/^Next high-impact US event: CPI m\/m/)
  })
})

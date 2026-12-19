import { describe, expect, it } from 'vitest'
import {
  BLS,
  blsValue,
  checkBefore,
  expectedMonth,
  fmtNum,
  groupVerdict,
  leanOf,
  leanWords,
  moveSince,
  numbersLine,
  outlookLine,
  parseNum,
  reacting,
  reactionLine,
  readAfter,
  resultPush,
  verdictLine,
  type BlsObs,
  type NewsResult,
} from '../src/news/results'
import type { Candle } from '../src/engine/types'
import { marketHours, newsImpact, whyMoving } from '../src/ui/smart'
import { nextSessionOpen } from '../src/journal/plan'
import { briefText, isDue } from '../src/journal/brief'
import type { IntelPayload } from '../src/ui/data'

// Made-up numbers only.
const obs = (pairs: [string, number][]): BlsObs[] => pairs.map(([k, v]) => ({ year: k.slice(0, 4), period: `M${k.slice(5)}`, value: String(v) })).reverse()
const CPI_OCT = obs([['2026-09', 300], ['2026-10', 300.6]])
const CPI_NOV = obs([['2026-09', 300], ['2026-10', 300.6], ['2026-11', 301.802]])
const RELEASE = Date.UTC(2026, 11, 10, 13, 30) // Thursday 10 Dec, 8:30 am New York
const NY = 'America/New_York'

const cpiResult = (): NewsResult => ({
  t: RELEASE,
  titles: ['CPI m/m'],
  kind: 'inflation',
  rows: [{ title: 'CPI m/m', forecast: '0.3%', previous: '0.2%', actual: null, verdict: null }],
  verdict: null,
  moves: {},
  movesAt: 0,
})

describe('numbers', () => {
  it('reads and writes calendar numbers', () => {
    expect(parseNum('0.3%')).toBe(0.3)
    expect(parseNum('-0.1%')).toBe(-0.1)
    expect(parseNum('225K')).toBe(225)
    expect(parseNum('7.15M')).toBe(7.15)
    expect(parseNum('')).toBeNull()
    expect(fmtNum(-0.1, '%')).toBe('-0.1%')
    expect(fmtNum(119.4, 'K')).toBe('119K')
    expect(fmtNum(7.739, 'M')).toBe('7.74M')
  })
  it('works out each headline number from a BLS series', () => {
    expect(blsValue(BLS['CPI m/m'], CPI_NOV)).toEqual({ month: '2026-11', value: 0.4, text: '0.4%' })
    expect(blsValue(BLS['CPI m/m'], CPI_NOV, 1)?.text).toBe('0.2%')
    expect(blsValue(BLS['Non-Farm Employment Change'], obs([['2026-10', 159050], ['2026-11', 159169]]))?.text).toBe('119K')
    expect(blsValue(BLS['Unemployment Rate'], obs([['2026-11', 4.2]]))?.text).toBe('4.2%')
    expect(blsValue(BLS['JOLTS Job Openings'], obs([['2026-10', 7739]]))?.text).toBe('7.74M')
    expect(blsValue(BLS['CPI y/y'], obs([['2025-11', 290], ['2026-10', 297], ['2026-11', 298.7]]))?.text).toBe('3.0%')
    expect(blsValue(BLS['CPI m/m'], obs([['2026-11', 301]]))).toBeNull()
  })
  it('knows which month a release reports', () => {
    expect(expectedMonth(BLS['CPI m/m'], RELEASE)).toBe('2026-11')
    expect(expectedMonth(BLS['JOLTS Job Openings'], RELEASE)).toBe('2026-10')
  })
})

describe('reading a release safely', () => {
  it('checks the method before, then takes the number only once a new month appears', () => {
    const r = cpiResult()
    checkBefore(r, { CUSR0000SA0: CPI_OCT })
    expect(r.pre).toEqual({ 'CPI m/m': { month: '2026-10', ok: true } })
    readAfter(r, { CUSR0000SA0: CPI_OCT }, RELEASE + 60_000)
    expect(r.rows[0].actual).toBeNull()
    readAfter(r, { CUSR0000SA0: CPI_NOV }, RELEASE + 5 * 60_000)
    expect(r.rows[0]).toMatchObject({ actual: '0.4%', verdict: 'hot' })
    expect(r.verdict).toBe('hot')
    expect(r.tries).toBe(2)
  })
  it('never reports a number when its method did not match the calendar', () => {
    const r = cpiResult()
    r.rows[0].previous = '0.5%'
    checkBefore(r, { CUSR0000SA0: CPI_OCT })
    expect(r.pre!['CPI m/m'].ok).toBe(false)
    readAfter(r, { CUSR0000SA0: CPI_NOV }, RELEASE + 5 * 60_000)
    expect(r.rows[0]).toMatchObject({ actual: null, skip: true })
    expect(r.verdict).toBeNull()
  })
  it('without a check beforehand, takes it only if last month is close to the calendar', () => {
    const ok = cpiResult()
    readAfter(ok, { CUSR0000SA0: CPI_NOV }, RELEASE + 5 * 60_000)
    expect(ok.rows[0].actual).toBe('0.4%')
    const off = cpiResult()
    off.rows[0].previous = '0.6%'
    readAfter(off, { CUSR0000SA0: CPI_NOV }, RELEASE + 5 * 60_000)
    expect(off.rows[0]).toMatchObject({ actual: null, skip: true })
    const old = cpiResult()
    readAfter(old, { CUSR0000SA0: CPI_OCT }, RELEASE + 5 * 60_000)
    expect(old.rows[0]).toMatchObject({ actual: null })
    expect(old.rows[0].skip).toBeUndefined()
  })
  it('calls a jobs report mixed when payrolls and unemployment disagree', () => {
    const r: NewsResult = {
      t: RELEASE, titles: ['Non-Farm Employment Change', 'Unemployment Rate'], kind: 'jobs', verdict: null, moves: {}, movesAt: 0,
      rows: [
        { title: 'Non-Farm Employment Change', forecast: '50K', previous: '50K', actual: null, verdict: null },
        { title: 'Unemployment Rate', forecast: '4.1%', previous: '4.1%', actual: null, verdict: null },
      ],
    }
    readAfter(r, { CES0000000001: obs([['2026-09', 159000], ['2026-10', 159050], ['2026-11', 159169]]), LNS14000000: obs([['2026-10', 4.1], ['2026-11', 4.2]]) }, RELEASE)
    expect(r.rows.map((x) => [x.actual, x.verdict])).toEqual([['119K', 'hot'], ['4.2%', 'soft']])
    expect(r.verdict).toBe('mixed')
    expect(verdictLine(r)).toBe('The numbers point both ways, so go by the price reaction.')
    expect(groupVerdict(['inline', null])).toBe('inline')
  })
})

describe('bullish or bearish, and for which market', () => {
  it('spells out the lean before a release', () => {
    expect(outlookLine('inflation', '0.3%')).toBe('Hotter than the 0.3% forecast would be bearish for the Nasdaq, the S&P 500, gold and bitcoin; cooler, the opposite.')
    expect(outlookLine('claims', '225K')).toBe('Higher than the 225K forecast would be bullish for the Nasdaq, the S&P 500, gold and bitcoin; lower, the opposite.')
    expect(outlookLine('fed')).toBe('A hawkish surprise would be bearish for the Nasdaq, the S&P 500, gold and bitcoin; a dovish one, the opposite.')
    expect(outlookLine('growth', '0.2%')).toBe('Stronger than the 0.2% forecast would be bearish for gold and bullish for the Nasdaq and the S&P 500; weaker, the opposite.')
    expect(outlookLine('other')).toBe('')
  })
  it('says what a result means', () => {
    expect(leanWords(leanOf('soft'))).toBe('bullish for the Nasdaq, the S&P 500, gold and bitcoin')
    expect(leanWords(leanOf('inline'))).toBe('')
  })
})

// Five-minute candles: quiet for six hours, then a sharp drop after the release.
function tape(t: number, dropPct: number, quiet = 0.0002): Candle[] {
  const out: Candle[] = []
  let p = 20_000
  for (let i = 80; i > 0; i--) {
    const c = p * (1 + (i % 2 ? quiet : -quiet))
    out.push({ t: t - i * 300_000, o: p, h: Math.max(p, c), l: Math.min(p, c), c, v: 1 })
    p = c
  }
  const start = p
  for (let i = 0; i < 6; i++) {
    const c = start * (1 + (dropPct / 100) * ((i + 1) / 6))
    out.push({ t: t + i * 300_000, o: p, h: Math.max(p, c), l: Math.min(p, c), c, v: 1 })
    p = c
  }
  return out
}

describe('the measured reaction', () => {
  it('measures the move since the release against the noise before it', () => {
    const m = moveSince(tape(RELEASE, -0.6), RELEASE)!
    expect(m.pct).toBeCloseTo(-0.6, 5)
    expect(m.z).toBeLessThan(-2)
    expect(reacting('NAS100', m)).toBe(true)
    const small = moveSince(tape(RELEASE, -0.05), RELEASE)!
    expect(reacting('NAS100', small)).toBe(false)
    expect(moveSince(tape(RELEASE, -0.6).slice(-6), RELEASE)).toBeNull()
  })

  const done = (): NewsResult => {
    const r = cpiResult()
    r.rows[0] = { ...r.rows[0], actual: '0.4%', verdict: 'hot' }
    r.verdict = 'hot'
    r.moves = { NAS100: { pct: -0.62, z: -4 }, SP500: { pct: -0.41, z: -3.5 }, GOLD: { pct: 0.05, z: 0.3 } }
    r.movesAt = RELEASE + 35 * 60_000
    return r
  }

  it('says the number, the lean and whether the market agrees', () => {
    const r = done()
    expect(numbersLine(r)).toBe('CPI m/m came in at 0.4%, against a 0.3% forecast, hotter.')
    expect(verdictLine(r)).toBe('Overall hotter than expected, which is bearish for the Nasdaq, the S&P 500, gold and bitcoin.')
    expect(reactionLine(r, 'Since then')).toBe('Since then: the Nasdaq is down 0.62 percent, bearish; the S&P 500 is down 0.41 percent, bearish. Gold has barely moved. That matches the usual reaction.')
    r.moves.NAS100 = { pct: 0.7, z: 4 }
    expect(reactionLine(r, 'Since then')).toContain('The Nasdaq is moving against the usual reaction, so the market is reading it differently; be careful.')
  })
  it('pushes the number with the lean, or the reaction alone', () => {
    const clock = (t: number) => new Intl.DateTimeFormat('en-US', { timeZone: NY, hour: 'numeric', minute: '2-digit' }).format(t).toLowerCase()
    expect(resultPush(done(), clock)).toEqual({
      title: 'CPI m/m 0.4% vs 0.3% forecast: hotter than expected',
      body: 'Bearish for the Nasdaq, the S&P 500, gold and bitcoin. Since 8:30 am: Nasdaq −0.62% (bearish), S&P 500 −0.41% (bearish), Gold +0.05%.',
    })
    const claims: NewsResult = { t: RELEASE, titles: ['Unemployment Claims'], kind: 'claims', rows: [], verdict: null, moves: { NAS100: { pct: 0.3, z: 3 } }, movesAt: RELEASE }
    expect(resultPush(claims, clock)).toEqual({ title: 'Unemployment Claims is out', body: 'Since 8:30 am: Nasdaq +0.30% (bullish).' })
    expect(resultPush({ ...claims, titles: ['Retail Sales m/m', 'Core Retail Sales m/m'], moves: {} }, clock).title).toBe('Retail Sales m/m and Core Retail Sales m/m are out')
    const r = done()
    r.moves = { NAS100: { pct: -0.62, z: -4 }, GOLD: { pct: 0.05, z: 0.3 }, OIL: { pct: 0.1, z: 0.2 }, BTC: { pct: 0.1, z: 0.2 } }
    expect(reactionLine(r, 'Since then')).toContain('Gold, oil and bitcoin have barely moved.')
  })

  it('reaches the talking bot', () => {
    const now = RELEASE + 40 * 60_000
    const intel: IntelPayload = {
      now,
      sections: {
        calendar: { t: now, data: [{ title: 'CPI m/m', currency: 'USD', impact: 'High', t: RELEASE, forecast: '0.3%', previous: '0.2%' }] },
        results: { t: now, data: [done()] },
        markets: { t: now, data: [] },
      },
    }
    const said = newsImpact(intel, now, NY)
    expect(said).toMatch(/^CPI m\/m came out 40 minutes ago\. CPI m\/m came in at 0\.4%, against a 0\.3% forecast, hotter\. Overall hotter than expected, which is bearish for the Nasdaq/)
    expect(said).toContain('Since then: the Nasdaq is down 0.62 percent, bearish')
    expect(whyMoving('GOLD', undefined, intel, now)).toContain('CPI m/m came out 40 minutes ago, hotter than expected, which is bearish for gold.')
  })
})

describe('holidays and early closes', () => {
  it('knows Christmas Eve closes early and Christmas is shut', () => {
    expect(marketHours(Date.UTC(2026, 11, 24, 15, 0), NY)).toBe(
      'New York is open until 1 pm your time, 3 hours from now, an early close for Christmas Eve. Futures are open and close early today too. Heads up: New York is shut tomorrow for Christmas.',
    )
    expect(marketHours(Date.UTC(2026, 11, 25, 17, 0), NY)).toBe('New York is closed today for Christmas. Futures are closed; they reopen on Sunday at 6 pm.')
    expect(marketHours(Date.UTC(2026, 11, 22, 15, 0), NY)).toContain('Heads up: New York closes early on Thursday for Christmas Eve and is shut on Friday for Christmas.')
    expect(marketHours(Date.UTC(2027, 0, 18, 15, 0), NY)).toBe('New York is closed today for Martin Luther King Jr. Day. Futures are trading a shortened holiday session.')
  })
  it('skips the futures sessions CME doesn’t run', () => {
    expect(nextSessionOpen(Date.UTC(2026, 11, 24, 20, 0))).toBe(Date.UTC(2026, 11, 27, 23, 0))
    expect(nextSessionOpen(Date.UTC(2026, 11, 31, 22, 30))).toBe(Date.UTC(2027, 0, 3, 23, 0))
    expect(nextSessionOpen(Date.UTC(2026, 11, 22, 20, 0))).toBe(Date.UTC(2026, 11, 22, 23, 0))
  })
  it('sends no brief on a holiday, and warns of an early close', () => {
    expect(isDue(360, Date.UTC(2026, 11, 25, 11, 5), NY)).toBe(false)
    expect(isDue(360, Date.UTC(2026, 11, 24, 11, 5), NY)).toBe(true)
    const b = briefText({ now: Date.UTC(2026, 11, 24, 11, 5), tz: NY, news: null, data: null, nq: null, gold: null })
    expect(b.body).toMatch(/^New York closes early today for Christmas Eve, at 1(:00)? pm your time\. Futures close early too\./)
  })
})

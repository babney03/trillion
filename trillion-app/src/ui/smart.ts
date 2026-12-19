import { MARKETS, type MarketId } from '../data/candles'
import { evalStatus, isLive, sessionOf } from '../journal/eval'
import type { JournalData } from '../journal/model'
import { NEWS_GAP_MIN, newsHold, nextSessionOpen, planNow, planOf } from '../journal/plan'
import type { CalEvent, IntelPayload, NewsItem, Quote } from './data'

/**
 * The talking bot's thinking answers, worked out on the phone from data the app already has. Free:
 * nothing here calls an outside service. Pure, so it can be tested.
 */

const fmt = (tz: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: tz, ...o })

/** "7:30 am", or "11 am" on the hour. */
export function clockAt(t: number, tz: string): string {
  const p = Object.fromEntries(fmt(tz, { hour: 'numeric', minute: '2-digit' }).formatToParts(t).map((x) => [x.type, x.value]))
  return `${p.hour}${p.minute === '00' ? '' : `:${p.minute}`} ${String(p.dayPeriod).toLowerCase()}`
}

/** "today at 7:30 am", "tomorrow at 5:30 am", "on Wednesday at 11 am". */
export function dayClock(t: number, now: number, tz: string): string {
  const day = (x: number) => fmt(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(x)
  const when = day(t) === day(now) ? 'today' : day(t) === day(now + 86_400_000) ? 'tomorrow' : `on ${fmt(tz, { weekday: 'long' }).format(t)}`
  return `${when} at ${clockAt(t, tz)}`
}

/** "45 minutes", "3 hours 10 minutes", "2 days", for speaking. */
export function spoken(ms: number): string {
  const m = Math.max(1, Math.round(Math.abs(ms) / 60_000))
  const unit = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
  if (m < 60) return unit(m, 'minute')
  if (m < 36 * 60) return `${unit(Math.floor(m / 60), 'hour')}${m % 60 ? ` ${unit(m % 60, 'minute')}` : ''}`
  return unit(Math.round(m / 1440), 'day')
}

function nyNow(now: number) {
  const p = Object.fromEntries(fmt('America/New_York', { weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]))
  return { day: p.weekday as string, min: (Number(p.hour) % 24) * 60 + Number(p.minute) }
}

/** CME futures are shut on Saturdays, Sunday until 6 pm New York, Friday from 5 pm, and 5 to 6 pm daily. */
export function futuresClosed(now: number): boolean {
  const { day, min } = nyNow(now)
  return day === 'Sat' || (day === 'Sun' && min < 18 * 60) || (day === 'Fri' && min >= 17 * 60) || (min >= 17 * 60 && min < 18 * 60)
}

/** Whether New York and the futures are open, in the owner's time. Regular hours; holidays aren't known here. */
export function marketHours(now: number, tz: string): string {
  const { day, min } = nyNow(now)
  const at = (nyMin: number) => clockAt(now + (nyMin - min) * 60_000, tz)
  const weekend = day === 'Sat' || day === 'Sun'
  const open = 9 * 60 + 30
  const close = 16 * 60
  const stocks = weekend
    ? 'New York is closed for the weekend.'
    : min < open
      ? `New York opens at ${at(open)} your time, in ${spoken((open - min) * 60_000)}.`
      : min < close
        ? `New York is open until ${at(close)} your time, ${spoken((close - min) * 60_000)} from now.`
        : 'New York has closed for the day.'
  const fut = futuresClosed(now) ? `Futures are closed; they reopen ${dayClock(nextSessionOpen(now), now, tz)}.` : 'Futures are open.'
  return `${stocks} ${fut}`
}

type Kind = 'fed' | 'inflation' | 'claims' | 'jobs' | 'growth' | 'oil' | 'other'

/** What kind of release a calendar title is, by how it usually moves markets. */
export function eventKind(title: string): Kind {
  const t = title.toLowerCase()
  // Regional Fed surveys (Philly Fed, Empire State, Richmond...) are about growth, not rates.
  if (/\b(philly|philadelphia|richmond|dallas|kansas city|chicago) fed\b|\bempire state\b|\bmanufacturing index\b/.test(t)) return 'growth'
  if (/\b(fomc|federal funds|fed chair|powell|monetary policy)\b|\bfed\b/.test(t)) return 'fed'
  if (/\b(cpi|ppi|pce|inflation|price index|hourly earnings)\b/.test(t)) return 'inflation'
  if (/\b(unemployment|jobless|claims)\b/.test(t)) return 'claims'
  if (/\b(non-farm|nonfarm|nfp|employment change|jolts|payrolls?|job openings)\b/.test(t)) return 'jobs'
  if (/\b(crude|oil|natural gas|inventories)\b/.test(t)) return 'oil'
  if (/\b(gdp|retail sales|ism|pmi|durable|consumer (sentiment|confidence)|industrial production|housing|home sales|building permits|philly fed|empire state)\b/.test(t)) return 'growth'
  return 'other'
}

/** How each kind usually moves the owner's markets. General tendencies, not promises. */
export const PLAYBOOK: Record<Kind, string> = {
  fed: 'A hawkish tone, meaning fewer or later rate cuts, usually lifts the dollar and weighs on the Nasdaq and gold. A dovish tone usually helps them. The first few minutes are often choppy and can reverse.',
  inflation: 'Hotter than forecast usually lifts yields and the dollar, which tends to push the Nasdaq and gold down. Cooler than forecast usually does the opposite.',
  claims: 'Higher than forecast means a softer job market, which usually eases yields and helps the Nasdaq and gold. Lower than forecast usually does the opposite.',
  jobs: 'Stronger than forecast usually lifts yields and the dollar, which tends to weigh on the Nasdaq and gold. Weaker usually helps them, unless it is weak enough to raise recession worries.',
  growth: 'Stronger than forecast points to a firm economy, usually good for stocks unless it pushes yields up. Weaker points to slowing growth.',
  oil: 'A bigger drop in stockpiles than forecast usually lifts oil, and a bigger build usually weighs on it. It matters most for oil, not the Nasdaq.',
  other: 'The bigger the surprise against the forecast, the bigger the move.',
}

const PRIORITY: Kind[] = ['fed', 'inflation', 'jobs', 'claims', 'growth', 'oil', 'other']

/** High-impact US releases, grouped when they come out at the same moment (CPI with core CPI). */
function groups(cal: CalEvent[] | null | undefined): { t: number; events: CalEvent[]; kind: Kind }[] {
  const by = new Map<number, CalEvent[]>()
  for (const e of cal ?? []) if (e.currency === 'USD' && e.impact === 'High') by.set(e.t, [...(by.get(e.t) ?? []), e])
  return [...by]
    .sort((a, b) => a[0] - b[0])
    .map(([t, events]) => ({ t, events, kind: PRIORITY.find((k) => events.some((e) => eventKind(e.title) === k)) ?? 'other' }))
}

const names = (events: CalEvent[]) => {
  const titles = [...new Set(events.map((e) => e.title))].slice(0, 3)
  return titles.length < 3 ? titles.join(' and ') : `${titles.slice(0, 2).join(', ')} and ${titles[2]}`
}

function newest(intel: IntelPayload | null, keys: (keyof IntelPayload['sections'])[], test: (n: NewsItem) => boolean, since: number, n: number): NewsItem[] {
  const seen = new Set<string>()
  return keys
    .flatMap((k) => ((intel?.sections[k]?.data ?? []) as NewsItem[]).filter((i) => i && typeof i.title === 'string'))
    .filter((i) => i.t >= since && test(i) && !seen.has(i.title) && seen.add(i.title))
    .sort((a, b) => b.t - a.t)
    .slice(0, n)
}

const NEWS_KEYS: (keyof IntelPayload['sections'])[] = ['markets', 'energy', 'crypto', 'ai', 'defense']
const tidy = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '')

/** How the coming news will likely move the markets: the next big US releases and what each usually does. */
export function newsImpact(intel: IntelPayload | null, now: number, tz: string): string {
  if (!intel?.sections.calendar?.data) return "I can't load the economic calendar right now, so I can't say what news is coming."
  const gap = NEWS_GAP_MIN * 60_000
  const all = groups(intel.sections.calendar.data)
  const just = [...all].reverse().find((g) => g.t <= now && now - g.t < 90 * 60_000)
  const ahead = all.filter((g) => g.t > now)
  const soon = ahead.filter((g) => g.t - now < 36 * 3_600_000)
  const out: string[] = []
  if (just) out.push(`${names(just.events)} came out ${spoken(now - just.t)} ago. I don't get the actual number, so check the Intel tab for how markets took it.`)
  const first = soon[0] ?? ahead[0]
  if (!first) out.push('There are no more high-impact US releases this week, so headlines and the trend matter more than the calendar.')
  else {
    const fc = first.events.find((e) => e.forecast)
    out.push(`Next is ${names(first.events)}, ${dayClock(first.t, now, tz)}, in ${spoken(first.t - now)}.${fc ? ` Forecast ${fc.forecast}${fc.previous ? `, previous ${fc.previous}` : ''}.` : ''}`)
    out.push(PLAYBOOK[first.kind])
    const second = soon[1]
    if (second) out.push(`Then ${names(second.events)}, ${dayClock(second.t, now, tz)}. ${PLAYBOOK[second.kind].split('. ')[0].replace(/\.$/, '')}.`)
  }
  const hold = newsHold(intel.sections.calendar.data, now)
  if (hold) out.push(`You're inside the news hold now; the checklist opens again at ${clockAt(hold.until, tz)}.`)
  else if (first && first.t - now < 24 * 3_600_000) out.push(`Your checklist holds you out from ${clockAt(first.t - gap, tz)} to ${clockAt(first.t + gap, tz)}.`)
  const head = newest(intel, ['markets'], () => true, now - 24 * 3_600_000, 1)[0]
  if (head) out.push(`Latest market headline: ${tidy(head.title)}.`)
  return out.join(' ')
}

const ABOUT: Record<MarketId, RegExp> = {
  GOLD: /\b(gold|bullion|xau|precious metals?)\b/i,
  OIL: /\b(oil|crude|opec\+?|brent|wti|barrels?)\b/i,
  NAS100: /\b(nasdaq|tech stocks?|nvidia|chips?|chipmakers?|semiconductors?|ai stocks?|megacaps?)\b/i,
  SP500: /(s&p|\bstocks\b|wall street|\bdow\b|equities)/i,
  BTC: /\b(bitcoin|btc|crypto)\b/i,
}

const SHORT: Record<MarketId, string> = { GOLD: 'gold', OIL: 'oil', NAS100: 'Nasdaq', SP500: 'S&P 500', BTC: 'bitcoin' }

/** A market's move today with the newest headlines about it, and any big US release just out. */
export function whyMoving(id: MarketId, q: Quote | undefined, intel: IntelPayload | null, now: number): string {
  const name = MARKETS[id].name
  const short = SHORT[id]
  const move = q ? `${name} is ${q.chg >= 0 ? 'up' : 'down'} ${Math.abs(q.chg).toFixed(Math.abs(q.chg) < 10 ? 2 : 1)} percent on the day.` : `I have no live price for ${name} right now.`
  const news = newest(intel, NEWS_KEYS, (i) => ABOUT[id].test(i.title), now - 24 * 3_600_000, 2)
  const out = [move]
  out.push(news.length ? `The latest ${short} headlines: ${news.map((n) => tidy(n.title)).join('. ')}.` : `I have no headlines about ${short} from the last day.`)
  const just = [...groups(intel?.sections.calendar?.data)].reverse().find((g) => g.t <= now && now - g.t < 6 * 3_600_000)
  if (just) out.push(`${names(just.events)} came out ${spoken(now - just.t)} ago, which often moves it.`)
  return out.join(' ')
}

/** Whether the plan allows a trade right now: futures hours, the news hold, the plan's limits, and each evaluation's room. */
export function clearToTrade(data: JournalData, cal: CalEvent[] | null | undefined, now: number, tz: string): string {
  if (futuresClosed(now)) return `Futures are closed right now. They reopen ${dayClock(nextSessionOpen(now), now, tz)}.`
  const hold = newsHold(cal, now)
  if (hold) return `Not yet. ${hold.titles.join(' and ')} ${hold.at > now ? `is due at ${clockAt(hold.at, tz)}` : 'just came out'}, and your checklist opens again at ${clockAt(hold.until, tz)}.`
  if (!data.plan) return "You haven't saved a trading plan yet, so I can't check it. Set one up at the top of My trades."
  const plan = planOf(data)
  const p = planNow(data.trades, data.checks ?? [], plan, tz, now)
  if (p.stop) return `No. ${p.stop} You're done for this session; the next one opens ${dayClock(nextSessionOpen(now), now, tz)}.`
  if (p.waitMs > 0) return `Not yet. Wait ${spoken(p.waitMs)} more after your last loss, then run the checklist.`
  const out = [`Yes, your plan allows it: ${p.trades} of ${plan.maxTrades} trades and ${p.losses} of ${plan.maxLosses} losses so far this session. Run the checklist first.`]
  for (const e of data.evals ?? []) {
    const s = evalStatus(e, data.trades, sessionOf(now))
    if (isLive(s)) out.push(`${e.name} can lose ${Math.max(0, Math.floor(s.budget)).toLocaleString('en-US')} dollars today before a rule breaks.`)
  }
  const next = groups(cal).find((g) => g.t > now && g.t - now < 60 * 60_000)
  if (next) out.push(`Heads up: ${names(next.events)} is in ${spoken(next.t - now)}.`)
  return out.join(' ')
}

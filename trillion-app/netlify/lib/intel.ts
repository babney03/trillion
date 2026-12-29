import { store } from './cycle'
import { fetchJson, fetchText, newsFrom, parseTable, refreshSections, type Section } from './feeds'

const gnews = (q: string) => `https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:2d')}&hl=en-US&gl=US&ceid=US:en`

const FEEDS: Record<string, [string, string][]> = {
  markets: [
    ['WSJ', 'https://feeds.content.dowjones.io/public/rss/RSSMarketsMain'],
    ['investingLive', 'https://investinglive.com/feed/news'],
    ['Google News', gnews('gold price OR "S&P 500" OR Nasdaq OR "Federal Reserve"')],
  ],
  crypto: [
    ['The Block', 'https://www.theblock.co/rss.xml'],
    ['Cointelegraph', 'https://cointelegraph.com/rss'],
    ['Decrypt', 'https://decrypt.co/feed'],
  ],
  ai: [
    ['TechCrunch', 'https://techcrunch.com/category/artificial-intelligence/feed/'],
    ['The Verge', 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml'],
    ['Ars Technica', 'https://feeds.arstechnica.com/arstechnica/technology-lab'],
    ['Google News', gnews('Nvidia OR OpenAI OR Anthropic OR "AI stocks" OR semiconductor')],
  ],
  energy: [
    ['OilPrice.com', 'https://oilprice.com/rss/main'],
    ['Rigzone', 'https://www.rigzone.com/news/rss/rigzone_latest.aspx'],
    ['EIA', 'https://www.eia.gov/rss/todayinenergy.xml'],
    ['Google News', gnews('"oil prices" OR "crude oil" OR OPEC OR "WTI crude" OR "Brent crude" OR "oil market" OR "Strait of Hormuz"')],
  ],
  defense: [
    ['Defense News', 'https://www.defensenews.com/arc/outboundfeeds/rss/?outputType=xml'],
    ['Breaking Defense', 'https://breakingdefense.com/feed/'],
    ['Defense One', 'https://www.defenseone.com/rss/all/'],
    ['The War Zone', 'https://www.twz.com/feed'],
    ['Google News', gnews('"defense stocks" OR Lockheed OR RTX OR Palantir OR Anduril contract')],
  ],
}

/** This week's economic calendar (Forex Factory), sorted by time. */
export async function calendar() {
  const rows = await fetchJson<any[]>('https://nfs.faireconomy.media/ff_calendar_thisweek.json')
  if (!Array.isArray(rows) || !rows.length) throw new Error('calendar was empty')
  return rows
    .map((r) => ({ title: String(r.title ?? ''), currency: String(r.country ?? ''), t: Date.parse(r.date), impact: String(r.impact ?? ''), forecast: String(r.forecast ?? ''), previous: String(r.previous ?? '') }))
    .filter((r) => r.title && Number.isFinite(r.t))
    .sort((a, b) => a.t - b.t)
}

const IPO = 'https://www.iposcoop.com'
const DAY = 86_400_000

/** "10.00" to "10.00" is one price; a range keeps both ends. */
const range = (lo = '', hi = '') => {
  const [a, b] = [lo, hi].map((x) => x.replace(/[$\s]/g, ''))
  return a && b && a !== b ? `${a} to ${b}` : a || b
}
const millions = (n: number) => (n >= 1000 ? `$${+(n / 1000).toFixed(1)}B` : n > 0 ? `$${+n.toFixed(1)}M` : '')
const num = (x = '') => Number(x.replace(/[^\d.]/g, ''))
const shares = (x = '') => (Number(x) > 0 ? `${Number(x)}M` : '')

/** Turns IPOScoop's three public lists into one: expected soon, priced in the last 45 days, filed in the last 30. */
export function ipoRows(upcoming: string, priced: string, filed: string, now = Date.now()) {
  const recent = (d: string, days: number) => now - Date.parse(d) < days * DAY
  const us = (d: string) => d.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$2/$3/$1')
  return [
    ...parseTable(upcoming, 'expectedtotrade')
      .filter((r) => !/priced|postponed|withdrawn/i.test(r.expectedtotrade))
      .map((r) => ({ symbol: r.symbolproposed ?? '', company: r.company, price: range(r.pricelow, r.pricehigh), shares: shares(r.sharesmillions), value: millions(num(r.estvolume)), date: r.expectedtotrade, status: 'upcoming' })),
    ...parseTable(priced, 'offerdate')
      .filter((r) => recent(r.offerdate, 45))
      .map((r) => ({ symbol: r.symbol ?? '', company: r.company, price: range(r.offerprice), shares: shares(r.sharesmillions), value: millions(num(r.sharesmillions) * num(r.offerprice)), date: r.offerdate, status: 'priced' })),
    ...parseTable(filed, 'filedate')
      .filter((r) => recent(r.filedate, 30))
      .map((r) => ({ symbol: r.symbol ?? '', company: r.company, price: range(r.pricelow, r.pricehigh), shares: shares(r.sharesmillions), value: millions(num(r.estvolmillions)), date: us(r.filedate), status: 'filed' })),
  ].filter((r) => r.company)
}

async function ipos() {
  const [upcoming, priced, filed] = await Promise.all(['ipo-calendar', 'last-100-ipos', 'ipos-recently-filed'].map((p) => fetchText(`${IPO}/${p}/`)))
  // The upcoming list can be empty over a holiday; the other two never are, so nothing there means the page changed.
  if (!parseTable(priced, 'offerdate').length || !parseTable(filed, 'filedate').length) throw new Error('IPO calendar could not be read')
  return ipoRows(upcoming, priced, filed)
}

const ENERGY = /\b(oil|crude oil|opec|barrels?|wti|brent crude|lng|natural gas|refin\w*|pipelines?|hormuz|tankers?|energy|gasoline|diesel|drill\w*|rigs?|shale|petro\w*|fuel)\b/i

const ENERGY_SITES = new Set(['OilPrice.com', 'Rigzone', 'EIA'])
const NOT_ENERGY = /\b(coconut|olive|palm|essential|cooking|cbd|hair|skin)\s+oils?\b/i

const TTL = 10 * 60_000
/** IPO dates move by the day, so that site is asked a few times a day, not every ten minutes. */
const SLOW: Record<string, number> = { ipos: 3 * 3_600_000 }

/** News, calendar and IPO sections, refreshing any that are due. */
export async function getIntel(): Promise<Record<string, Section<unknown>>> {
  const s = store()
  const cache = (await s.get('cache/intel', { type: 'json' }).catch(() => null)) as Record<string, Section<unknown>> | null
  const loaders: Record<string, () => Promise<unknown>> = {
    calendar,
    ipos,
    ...Object.fromEntries(Object.entries(FEEDS).map(([k, feeds]) => [k, async () => (await newsFrom(feeds, k === 'energy' ? 60 : 30)).items])),
    // Dedicated energy outlets are kept as they are. The general Google search also catches stray
    // uses of words like "crude" and "Brent", so its stories must be about energy.
    energy: async () =>
      (await newsFrom(FEEDS.energy, 80)).items
        .filter((i) => ENERGY_SITES.has(i.source) || (ENERGY.test(i.title) && !NOT_ENERGY.test(i.title)))
        .slice(0, 30),
  }
  const due = Object.keys(loaders).filter((k) => !cache?.[k] || cache[k].stale || Date.now() - cache[k].t > (SLOW[k] ?? TTL))
  let sections = cache ?? {}
  if (due.length) {
    sections = await refreshSections(cache, loaders, due)
    await s.setJSON('cache/intel', sections).catch(() => {})
  }
  return sections
}

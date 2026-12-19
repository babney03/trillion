import { cleanPrefs, inHours } from '../../src/bot/alerts'
import { hlCandles, MARKETS } from '../../src/data/candles'
import {
  BLS,
  checkBefore,
  groups,
  moveSince,
  readAfter,
  RESULT_MARKETS,
  resultPush,
  type BlsObs,
  type CalRow,
  type NewsResult,
} from '../../src/news/results'
import { store } from './cycle'
import { calendar } from './intel'
import { pushTo, readSubs, vapidReady, writeSubs } from './push'

/**
 * Big US news results, run from the bot's 5-minute tick. Before a release it checks that the BLS
 * numbers it would read match the calendar's "previous"; after it, it reads the new number, works out
 * hot or cold, measures how the five markets moved, and pushes one alert per release. Cheap when
 * nothing is due: two blob reads.
 */

const KEY = 'cache/results'
const H = 3_600_000
const BLS_URL = 'https://api.bls.gov/publicAPI/v1/timeseries/data/'
/** Keep measuring the reaction this long after a release. */
const WATCH = 3 * H
/** Read the numbers from BLS until this long after (the free API allows 25 requests a day). */
const READ_FOR = 3 * H

type Store = ReturnType<typeof store>

async function weekCalendar(s: Store): Promise<CalRow[] | null> {
  const cache = (await s.get('cache/intel', { type: 'json' }).catch(() => null)) as { calendar?: { t: number; data: CalRow[] | null } } | null
  const c = cache?.calendar
  if (c?.data && Date.now() - c.t < 6 * H) return c.data
  return calendar().catch(() => c?.data ?? null)
}

async function fetchBls(series: string[], now: number): Promise<Record<string, BlsObs[]>> {
  const year = new Date(now).getUTCFullYear()
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 10_000)
  try {
    const r = await fetch(BLS_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': 'TrillionDashboard/1.0' },
      body: JSON.stringify({ seriesid: [...new Set(series)], startyear: String(year - 1), endyear: String(year) }),
      signal: ctl.signal,
    })
    if (!r.ok) throw new Error(`BLS responded ${r.status}`)
    const j = (await r.json()) as any
    if (j?.status !== 'REQUEST_SUCCEEDED') throw new Error(`BLS: ${j?.status} ${(j?.message ?? []).join(' ')}`.slice(0, 200))
    return Object.fromEntries((j.Results?.series ?? []).map((x: any) => [x.seriesID, Array.isArray(x.data) ? x.data : []]))
  } finally {
    clearTimeout(timer)
  }
}

/** When to ask BLS again: every run for the first half hour, then every 15 minutes. */
const dueToTry = (r: NewsResult, now: number) => now - r.t < 30 * 60_000 || now - (r.lastTry ?? 0) >= 15 * 60_000 - 30_000

export async function updateResults(now = Date.now()): Promise<number> {
  const s = store()
  const cal = await weekCalendar(s)
  if (!cal) return 0
  const saved = ((await s.get(KEY, { type: 'json' }).catch(() => null)) as NewsResult[] | null) ?? []
  const byT = new Map(saved.map((r) => [r.t, r]))
  const relevant = groups(cal).filter((g) => (g.t <= now && now - g.t < WATCH) || (g.t > now && g.t - now < 3 * H && g.events.some((e) => BLS[e.title])))
  if (!relevant.length) return 0

  const fresh = (g: (typeof relevant)[number]): NewsResult => ({
    t: g.t,
    titles: [...new Set(g.events.map((e) => e.title))],
    kind: g.kind,
    rows: g.events.filter((e) => BLS[e.title]).map((e) => ({ title: e.title, forecast: e.forecast, previous: e.previous, actual: null, verdict: null })),
    verdict: null,
    moves: {},
    movesAt: 0,
  })
  const work = relevant.map((g) => {
    const r = byT.get(g.t) ?? fresh(g)
    // The calendar can update a forecast before the release.
    if (g.t > now) for (const row of r.rows) row.forecast = g.events.find((e) => e.title === row.title)?.forecast ?? row.forecast
    return r
  })

  // BLS: one request for every series due, before (to check our method) or after (the new number).
  const before = work.filter((r) => r.t > now && r.rows.length && !r.pre && now - (r.lastTry ?? 0) >= 15 * 60_000)
  const after = work.filter((r) => r.t <= now && now - r.t < READ_FOR && r.rows.some((x) => !x.actual && !x.skip) && dueToTry(r, now) && (r.tries ?? 0) < 16)
  const series = [...before, ...after].flatMap((r) => r.rows.map((x) => BLS[x.title].series))
  if (series.length) {
    try {
      const data = await fetchBls(series, now)
      for (const r of before) checkBefore(r, data)
      for (const r of after) readAfter(r, data, now)
    } catch (e) {
      console.error('news results: BLS', e instanceof Error ? e.message : e)
      for (const r of after) r.tries = (r.tries ?? 0) + 1
      for (const r of [...before, ...after]) r.lastTry = now
    }
  }

  // The reaction: five-minute candles from six hours before the release to now.
  const live = work.filter((r) => r.t <= now && now - r.t < WATCH)
  if (live.length) {
    const from = Math.min(...live.map((r) => r.t)) - 6.5 * H
    const candles = await Promise.all(RESULT_MARKETS.map((m) => (MARKETS[m].hl ? hlCandles(MARKETS[m].hl!, '5m', from, now).catch(() => null) : null)))
    for (const r of live) {
      RESULT_MARKETS.forEach((m, i) => {
        const c = candles[i]
        const mv = c ? moveSince(c, r.t) : null
        if (mv) r.moves[m] = mv
      })
      r.movesAt = now
    }
  }

  // One push per release: as soon as the numbers are in, or the reaction alone after 15 minutes
  // (45 when BLS numbers are expected but haven't come).
  let sent = 0
  const ready = live.filter((r) => {
    if (r.pushed || now - r.t > 90 * 60_000) return false
    const waiting = r.rows.some((x) => !x.actual && !x.skip)
    if (r.rows.some((x) => x.actual) && !waiting) return true
    return now - r.t >= (waiting ? 45 : 15) * 60_000
  })
  if (ready.length && vapidReady()) {
    const subs = await readSubs(s)
    const dead = new Set<string>()
    for (const r of ready) {
      for (const sub of subs) {
        if (dead.has(sub.endpoint)) continue
        const p = cleanPrefs(sub.prefs)
        if (!p.news || !inHours(p.hours, now)) continue
        const clock = (t: number) => new Intl.DateTimeFormat('en-US', { timeZone: p.tz, hour: 'numeric', minute: '2-digit' }).format(t).toLowerCase().replace(/\s/g, ' ')
        const msg = resultPush(r, clock)
        if (!(await pushTo(sub, { ...msg, tag: `news:${r.t}`, url: '/#intel' }))) dead.add(sub.endpoint)
        else sent++
      }
      r.pushed = true
    }
    if (dead.size) await writeSubs(s, (await readSubs(s)).filter((x) => !dead.has(x.endpoint)))
  } else for (const r of ready) r.pushed = true

  const merged = new Map(saved.map((r) => [r.t, r]))
  for (const r of work) merged.set(r.t, r)
  await s.setJSON(KEY, [...merged.values()].filter((r) => r.t > now - 8 * 24 * H).sort((a, b) => a.t - b.t))
  return sent
}

/** The stored results for the app: the last week's releases. */
export async function readResults(): Promise<NewsResult[]> {
  const v = (await store().get(KEY, { type: 'json' }).catch(() => null)) as NewsResult[] | null
  return Array.isArray(v) ? v : []
}

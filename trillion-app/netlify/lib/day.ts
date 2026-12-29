import { cleanPrefs } from '../../src/bot/alerts'
import type { BotState } from '../../src/bot/types'
import { hlCandles, MARKETS } from '../../src/data/candles'
import type { Candle } from '../../src/engine/types'
import { briefText, isDue, wrapText, type NewsEvent, type SwingTrade } from '../../src/journal/brief'
import { localDate } from '../../src/journal/eval'
import type { JournalData } from '../../src/journal/model'
import { store } from './cycle'
import { calendar } from './intel'
import { pushTo, readSubs, vapidReady, writeSubs } from './push'

/** Read here for the brief and the reminder only; never written. */
const JOURNAL = 'journal/v1'

type Kind = 'brief' | 'wrap'

/**
 * Every 15 minutes: the morning brief and the end-of-session reminder, to each device at the times set
 * on it, on weekdays in its own time zone, once a day each. Returns how many were sent.
 */
export async function sendDayAlerts(now = Date.now()): Promise<number> {
  if (!vapidReady()) return 0
  const s = store()
  const subs = await readSubs(s)
  const due = subs.flatMap((sub) => {
    const p = cleanPrefs(sub.prefs)
    return (['brief', 'wrap'] as Kind[]).filter((k) => isDue(p[k], now, p.tz, sub.sent?.[k])).map((kind) => ({ sub, kind, tz: p.tz }))
  })
  if (!due.length) return 0

  const data = (await s.get(JOURNAL, { type: 'json' }).catch(() => null)) as JournalData | null
  const needBrief = due.some((d) => d.kind === 'brief')
  const [news, nq, gold] = needBrief ? await Promise.all([weekNews(s), nasdaq(now), goldSwing(s)]) : [null, null, null]

  let sent = 0
  const dead = new Set<string>()
  for (const { sub, kind, tz } of due) {
    const msg = kind === 'brief' ? briefText({ now, tz, news, data, nq, gold }) : wrapText(now, tz, data)
    const ok = await pushTo(sub, { ...msg, tag: `${kind}:${localDate(now, tz)}`, url: kind === 'brief' ? '/#check' : '/#trades' })
    if (!ok) dead.add(sub.endpoint)
    else {
      sub.sent = { ...sub.sent, [kind]: localDate(now, tz) }
      sent++
    }
  }
  // Read again so a device that changed its settings meanwhile keeps them.
  const latest = await readSubs(s)
  const byEndpoint = new Map(subs.map((x) => [x.endpoint, x.sent]))
  await writeSubs(s, latest.filter((x) => !dead.has(x.endpoint)).map((x) => ({ ...x, sent: byEndpoint.get(x.endpoint) ?? x.sent })))
  return sent
}

/** The week's calendar: the cached copy from the Intel screen when fresh, otherwise fetched. */
async function weekNews(s: ReturnType<typeof store>): Promise<NewsEvent[] | null> {
  const cache = (await s.get('cache/intel', { type: 'json' }).catch(() => null)) as { calendar?: { t: number; data: NewsEvent[] | null } } | null
  const c = cache?.calendar
  if (c?.data && Date.now() - c.t < 6 * 3_600_000) return c.data
  return calendar().catch(() => c?.data ?? null)
}

/** Four days of 15-minute candles from the Nasdaq 100 perp: enough for Friday's range on a Monday. */
async function nasdaq(now: number): Promise<Candle[] | null> {
  const coin = MARKETS.NAS100.hl
  if (!coin) return null
  return hlCandles(coin, '15m', now - 4.5 * 86_400_000, now).catch(() => null)
}

/** The paper bot's open ICC swing trade on gold, if there is one. */
async function goldSwing(s: ReturnType<typeof store>): Promise<SwingTrade | null> {
  const st = (await s.get('bot/state', { type: 'json' }).catch(() => null)) as BotState | null
  const p = st?.tracks?.['GOLD:icc']?.sim?.position
  return p ? { side: p.side, entry: p.entry, stop: p.stop, target: p.target } : null
}

import webpush from 'web-push'
import { cleanPrefs, formatAlert, FUTURES, inHours, wanted, type AlertEvent, type AlertPrefs } from '../../src/bot/alerts'
import { evalAlert, evalRiskLine, evalStatus, isLive, localDate } from '../../src/journal/eval'
import type { JournalData } from '../../src/journal/model'
import { store } from './cycle'

/** Where the journal lives (see api-journal). Read here only, for the evaluation line on setup alerts. */
const JOURNAL = 'journal/v1'

export interface Sub {
  endpoint: string
  keys: { p256dh: string; auth: string }
  prefs: AlertPrefs
  createdAt: number
  label?: string
}

const KEY = 'alerts/subs'
type Store = ReturnType<typeof store>

export const vapidReady = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY)

function configure() {
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? 'https://trillion-hq.netlify.app', process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!)
}

export async function readSubs(s: Store): Promise<Sub[]> {
  const v = (await s.get(KEY, { type: 'json' }).catch(() => null)) as Sub[] | null
  return Array.isArray(v) ? v : []
}

export async function writeSubs(s: Store, subs: Sub[]) {
  await s.setJSON(KEY, subs.slice(-20))
}

/** Push one payload to one device. Returns false if the device has gone away for good. */
export async function pushTo(sub: Sub, payload: { title: string; body: string; tag: string; url?: string }): Promise<boolean> {
  configure()
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify({ url: '/#bot', ...payload }), { TTL: 1800, urgency: 'high' })
    return true
  } catch (e: any) {
    if (e?.statusCode === 404 || e?.statusCode === 410) return false
    console.error('push failed', e?.statusCode, String(e?.body ?? e).slice(0, 200))
    return true
  }
}

/** Lines about running evaluations for an ICC entry: how much of each one's room the stop would use. */
async function evalLinesFor(s: Store, events: AlertEvent[], now: number): Promise<Map<AlertEvent, string>> {
  const out = new Map<AlertEvent, string>()
  const icc = events.filter((e) => e.strategy === 'icc' && e.kind === 'setup' && FUTURES[e.market])
  if (!icc.length) return out
  const j = (await s.get(JOURNAL, { type: 'json' }).catch(() => null)) as JournalData | null
  const live = (j?.evals ?? []).map((r) => ({ r, st: evalStatus(r, j?.trades ?? [], localDate(now, r.tz)) })).filter((x) => isLive(x.st)).slice(0, 2)
  if (!live.length) return out
  for (const e of icc) {
    const f = FUTURES[e.market]!
    out.set(e, live.map(({ r, st }) => evalRiskLine(r, st, Math.abs(e.entry - e.stop) * f.perPoint, f.mini, f.micro)).join(' '))
  }
  return out
}

/** Send the cycle's alerts to every subscribed device, dropping devices that unsubscribed. */
export async function sendAlerts(events: AlertEvent[], now = Date.now()) {
  if (!events.length || !vapidReady()) return
  const s = store()
  const subs = await readSubs(s)
  if (!subs.length) return
  const extra = await evalLinesFor(s, events, now).catch(() => new Map<AlertEvent, string>())
  const dead = new Set<string>()
  for (const sub of subs) {
    const prefs = cleanPrefs(sub.prefs)
    for (const e of events.filter((x) => wanted(x, prefs, now)).slice(0, 6)) {
      const msg = formatAlert(e)
      if (extra.has(e)) msg.body += ` ${extra.get(e)}`
      if (!(await pushTo(sub, msg))) {
        dead.add(sub.endpoint)
        break
      }
    }
  }
  if (dead.size) await writeSubs(s, subs.filter((x) => !dead.has(x.endpoint)))
}

/**
 * After trades arrive (an import or a broker sync): warn the phone when an evaluation gets close to
 * failing, fails, passes or runs out of time. Updates each evaluation's `alerted` level; returns true
 * if the journal needs saving.
 */
export async function checkEvals(data: JournalData, now = Date.now(), push = true): Promise<boolean> {
  if (!data.evals?.length) return false
  let changed = false
  const msgs: { title: string; body: string; tag: string }[] = []
  for (const r of data.evals) {
    const st = evalStatus(r, data.trades, localDate(now, r.tz))
    const msg = evalAlert(r, st)
    if (msg) msgs.push(msg)
    if (r.alerted !== st.level) {
      r.alerted = st.level
      changed = true
    }
  }
  if (push && msgs.length && vapidReady()) {
    const s = store()
    for (const sub of await readSubs(s)) {
      const prefs = cleanPrefs(sub.prefs)
      if (!prefs.evals || !inHours(prefs.hours, now)) continue
      for (const m of msgs) await pushTo(sub, { ...m, url: '/#trades' })
    }
  }
  return changed
}

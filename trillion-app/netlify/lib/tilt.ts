import { cleanPrefs, inHours } from '../../src/bot/alerts'
import type { JournalData } from '../../src/journal/model'
import { planOf } from '../../src/journal/plan'
import { tiltCheck, tiltDue, type TiltMsg, type TiltState } from '../../src/journal/tilt'
import { store } from './cycle'
import { pushTo, readSubs, vapidReady, writeSubs } from './push'

/** Small and separate from the journal, so the 5-minute tick never has to read the journal. */
const KEY = 'cache/tilt'

const isZone = (z: unknown): z is string => {
  if (typeof z !== 'string' || z.length > 40) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: z })
    return true
  } catch {
    return false
  }
}

async function send(msgs: TiltMsg[], now: number) {
  if (!msgs.length || !vapidReady()) return
  const s = store()
  const subs = await readSubs(s)
  const dead = new Set<string>()
  for (const sub of subs) {
    const p = cleanPrefs(sub.prefs)
    if (!p.tilt || !inHours(p.hours, now)) continue
    for (const m of msgs) {
      if (!(await pushTo(sub, { title: m.title, body: m.body, tag: `tilt:${m.kind}`, url: '/#check' }))) {
        dead.add(sub.endpoint)
        break
      }
    }
  }
  if (dead.size) await writeSubs(s, (await readSubs(s)).filter((x) => !dead.has(x.endpoint)))
}

/** After a checklist result or new trades: push if the plan now says stop, or a new loss starts the wait. */
export async function checkTilt(data: JournalData, now = Date.now(), tzHint?: unknown): Promise<void> {
  const s = store()
  const prev = (await s.get(KEY, { type: 'json' }).catch(() => null)) as TiltState | null
  const tz = isZone(tzHint) ? tzHint : (prev?.tz ?? data.evals?.find((e) => isZone(e.tz))?.tz ?? 'UTC')
  const { state, msgs } = tiltCheck(data, tz, now, prev)
  await send(msgs, now)
  const plan = planOf(data)
  await s.setJSON(KEY, { ...state, maxTrades: plan.maxTrades, maxLosses: plan.maxLosses })
}

/** Every 5 minutes: "the wait is over" when it is. One small blob read when nothing is due. */
export async function tickTilt(now = Date.now()): Promise<void> {
  const s = store()
  const st = (await s.get(KEY, { type: 'json' }).catch(() => null)) as (TiltState & { maxTrades?: number; maxLosses?: number }) | null
  const { state, msg } = tiltDue(st, st?.maxTrades ?? 1, st?.maxLosses ?? 1, now)
  if (state === st) return
  if (msg) await send([msg], now)
  await s.setJSON(KEY, state)
}

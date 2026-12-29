/**
 * Tilt pushes: the phone speaks up the moment your plan says stop, so the next trade isn't a revenge
 * trade. Three messages per session at most: done for the session, the wait after a loss, and when
 * that wait is over. Pure functions; the server keeps the small state (netlify/lib/tilt.ts).
 */
import { evalStatus, isLive, sessionOf } from './eval'
import type { JournalData } from './model'
import { nextSessionOpen, planNow, planOf } from './plan'

export interface TiltState {
  /** The zone trade times are written in (the device's). */
  tz: string
  session: string
  doneSent: boolean
  /** The loss the current wait is for. */
  lossAt: number | null
  /** When the wait after that loss ends. */
  until: number | null
  overSent: boolean
  /** Trades and losses used when the wait started, for the "wait is over" message. */
  used: { trades: number; losses: number }
}

export interface TiltMsg {
  kind: 'done' | 'cooldown' | 'over'
  title: string
  body: string
}

const fresh = (session: string, tz: string): TiltState => ({ tz, session, doneSent: false, lossAt: null, until: null, overSent: false, used: { trades: 0, losses: 0 } })
const fmt = (t: number, tz: string, o: Intl.DateTimeFormatOptions) => {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz, ...o }).format(t)
  } catch {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...o }).format(t)
  }
}
/** "7:52 am" */
export const clockIn = (t: number, tz: string) => fmt(t, tz, { hour: 'numeric', minute: '2-digit' }).toLowerCase().replace(/\s+/g, ' ')
const dayIn = (t: number, tz: string) => fmt(t, tz, { year: 'numeric', month: '2-digit', day: '2-digit' })
/** "at 3:00 pm", or "Sunday at 3:00 pm" when it isn't today. */
const when = (t: number, now: number, tz: string) => `${dayIn(t, tz) === dayIn(now, tz) ? '' : `${fmt(t, tz, { weekday: 'long' })} `}at ${clockIn(t, tz)}`
const usd = (x: number) => `$${Math.max(0, Math.floor(x)).toLocaleString('en-US')}`
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * After trades or a checklist result come in: a message if the plan now says you're done for the
 * session, or if a new loss starts the wait. Nothing without a saved plan.
 */
export function tiltCheck(data: JournalData, tz: string, now: number, prev: TiltState | null): { state: TiltState; msgs: TiltMsg[] } {
  const session = sessionOf(now)
  let st: TiltState = prev && prev.session === session ? { ...prev, tz } : fresh(session, tz)
  if (!data.plan) return { state: st, msgs: [] }
  const plan = planOf(data)
  const p = planNow(data.trades, data.checks ?? [], plan, tz, now)
  const msgs: TiltMsg[] = []
  if (p.stop) {
    if (!st.doneSent) {
      const lines = [`${p.stop} That's it until the next session opens ${when(nextSessionOpen(now), now, tz)}. Close the platform.`]
      for (const e of data.evals ?? []) {
        const s = evalStatus(e, data.trades, session)
        if (isLive(s)) lines.push(`${e.name}: ${usd(s.room)} above the drawdown and ${usd(s.toTarget)} to the target. Protect it.`)
      }
      msgs.push({ kind: 'done', title: 'Done for this session', body: lines.join(' ') })
      st = { ...st, doneSent: true, until: null }
    }
  } else if (p.lastLossAt !== null && p.waitMs > 0 && st.lossAt !== p.lastLossAt) {
    const until = p.lastLossAt + plan.cooldownMin * 60_000
    const tradesLeft = Math.max(0, plan.maxTrades - p.trades)
    const lossesLeft = Math.max(0, plan.maxLosses - p.losses)
    msgs.push({
      kind: 'cooldown',
      title: `Loss logged: wait until ${clockIn(until, tz)}`,
      body: `Your plan says ${plan.cooldownMin} minutes after a loss. This is when revenge trades happen: step away from the screen. ${plural(tradesLeft, 'trade')} and ${plural(lossesLeft, 'loss', 'losses')} left this session. I'll tell you when the wait is over.`,
    })
    st = { ...st, lossAt: p.lastLossAt, until, overSent: false, used: { trades: p.trades, losses: p.losses } }
  }
  return { state: st, msgs }
}

/** On the 5-minute tick: the "wait is over" message once, if the session hasn't ended or been stopped since. */
export function tiltDue(st: TiltState | null, maxTrades: number, maxLosses: number, now: number): { state: TiltState | null; msg: TiltMsg | null } {
  if (!st || st.doneSent || st.overSent || st.until === null || now < st.until) return { state: st, msg: null }
  const over = { ...st, overSent: true }
  // A new session, or a wait that ended a while ago (the tick was down): nothing to say now.
  if (sessionOf(now) !== st.session || now - st.until > 30 * 60_000) return { state: over, msg: null }
  return {
    state: over,
    msg: {
      kind: 'over',
      title: 'The wait is over',
      body: `You can trade again if your plan allows it: ${st.used.trades} of ${maxTrades} trades and ${st.used.losses} of ${maxLosses} ${maxLosses === 1 ? 'loss' : 'losses'} used this session. Run the checklist first, and take only a setup from your plan.`,
    },
  }
}

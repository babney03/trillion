import { evalStatus, isLive, sessionOf } from './eval'
import type { JournalData } from './model'
import { planNow, planOf, tradeSession } from './plan'

const usd = (x: number) => `${x < 0 ? '−' : ''}$${Math.round(Math.abs(x)).toLocaleString('en-US')}`
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`

/**
 * Where the owner stands, for the talking bot: this session against their plan, the last few
 * sessions, and each live evaluation. No list of trades, notes or account names.
 */
export function standingBrief(data: JournalData, now: number, tz: string): string {
  const out: string[] = []
  const session = sessionOf(now)
  if (data.plan) {
    const plan = planOf(data)
    const p = planNow(data.trades, data.checks ?? [], plan, tz, now)
    out.push(`Their plan: at most ${many(plan.maxTrades, 'trade', 'trades')} and ${many(plan.maxLosses, 'loss', 'losses')} per futures session, and a ${plan.cooldownMin}-minute wait after a loss.`)
    const state = p.stop
      ? `The plan says stop for this session. ${p.stop}`
      : p.waitMs > 0
        ? `Cooling down after a loss: ${Math.ceil(p.waitMs / 60_000)} min left before the plan allows another trade.`
        : 'Under the plan they are clear to take a trade.'
    out.push(`This futures session (${session}): ${many(p.trades, 'trade', 'trades')}, ${many(p.losses, 'loss', 'losses')}. ${state}`)
  } else out.push('They have not saved a trading plan in the app yet.')

  const bySession = new Map<string, number>()
  for (const t of data.trades) {
    if (t.pnl === undefined) continue
    const d = tradeSession(t, tz)
    if (d <= session) bySession.set(d, (bySession.get(d) ?? 0) + t.pnl)
  }
  const recent = [...bySession].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 5)
  if (recent.length) out.push(`Recent sessions, P&L before fees: ${recent.map(([d, v]) => `${d} ${usd(v)}`).join(', ')}.`)

  for (const e of data.evals ?? []) {
    const s = evalStatus(e, data.trades, session)
    if (!isLive(s)) {
      out.push(`Evaluation "${e.name}": ${s.level}.`)
      continue
    }
    const parts = [
      `balance ${usd(s.balance)}`,
      `${usd(Math.max(0, s.toTarget))} to go to the ${usd(e.target)} target`,
      `${usd(s.room)} above the drawdown limit`,
      `today ${usd(s.today.pnl)}`,
      s.dailyLeft !== null ? `${usd(s.dailyLeft)} left under the daily loss limit` : '',
      `${many(s.tradingDays, 'trading day', 'trading days')} so far`,
    ].filter(Boolean)
    const level = s.level === 'ok' ? 'on track' : s.level === 'warn' ? 'getting close to a limit' : 'close to failing'
    out.push(`Evaluation "${e.name}" (${level}): ${parts.join(', ')}.`)
  }
  return out.join('\n')
}

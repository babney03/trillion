import { useEffect, useMemo, useState } from 'react'
import { evalStatus, sessionOf } from '../journal/eval'
import { summarize, type JournalData, type JTrade } from '../journal/model'
import { planCheck, planOf } from '../journal/plan'
import { afterResult, byTimeOfDay, byWeekday, evalPace, filterTrades, newsSplit, planCurve, type Bucket, type PastRelease, type Period } from '../journal/stats'
import { LineChart, type Line } from './Chart'
import { Seg } from './bits'
import { fmtR, fmtSigned, tone } from './format'
import { deviceZone } from './Plan'

const PERIOD_TEXT: Record<Period, string> = { week: 'this week', month: 'this month', all: 'so far' }
/** Past this many sessions a count means little: say so instead. */
const FAR = 60
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** A table with a bar for each row's P&L either side of zero, so wins and losses read by position as well as colour. */
function Bars({ title, note, rows, indent = [] }: { title: string; note?: string; rows: Bucket[]; indent?: string[] }) {
  const shown = rows.filter((r) => r.trades)
  if (!shown.length) return null
  const max = Math.max(...shown.map((r) => Math.abs(r.pnl)), 1)
  return (
    <section className="section">
      <h3>{title}</h3>
      {note && <p className="small muted">{note}</p>}
      <div className="table-wrap">
        <table className="bars">
          <thead>
            <tr>
              <th />
              <th className="r">Trades</th>
              <th className="r">Won</th>
              <th className="barcol" aria-hidden="true" />
              <th className="r">P&amp;L</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const w = `${(Math.abs(r.pnl) / max) * 50}%`
              const tip = `${r.label}: ${plural(r.trades, 'trade')}, ${r.wins} won, ${r.losses} lost, ${fmtSigned(r.pnl, 0)}`
              return (
                <tr key={r.key} title={tip}>
                  <td className={indent.includes(r.key) ? 'sub' : ''} style={{ fontWeight: 560 }}>{r.label}</td>
                  <td className="num r">{r.trades}</td>
                  <td className="num r">{r.wins + r.losses ? `${Math.round((r.wins / (r.wins + r.losses)) * 100)}%` : '—'}</td>
                  <td className="barcol" aria-hidden="true">
                    <span className="bartrack">
                      <i className="barzero" />
                      {r.pnl !== 0 && <i className={`bar ${r.pnl > 0 ? 'pos' : 'neg'}`} style={{ width: w }} />}
                    </span>
                  </td>
                  <td className={`num r ${tone(r.pnl)}`}>{fmtSigned(r.pnl, 0)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function Breakdown({ trades }: { trades: JTrade[] }) {
  const rows = (key: (t: JTrade) => string[]) => {
    const m = new Map<string, JTrade[]>()
    for (const t of trades) for (const k of key(t)) m.set(k, [...(m.get(k) ?? []), t])
    return [...m.entries()].map(([k, ts]) => ({ k, s: summarize(ts) })).sort((a, b) => b.s.trades - a.s.trades)
  }
  const table = (title: string, data: ReturnType<typeof rows>) => (
    <section className="section">
      <h3>{title}</h3>
      <div className="table-wrap">
        <table>
          <thead><tr><th /><th className="r">Trades</th><th className="r">Win rate</th><th className="r">Avg R</th><th className="r">P&amp;L</th></tr></thead>
          <tbody>
            {data.map(({ k, s }) => (
              <tr key={k}>
                <td style={{ fontWeight: 560 }}>{k}</td>
                <td className="num r">{s.trades}</td>
                <td className="num r">{s.wins + s.losses ? `${Math.round(s.winRate * 100)}%` : '—'}</td>
                <td className={`num r ${tone(s.avgR)}`}>{s.avgR === undefined ? '—' : fmtR(s.avgR)}</td>
                <td className={`num r ${tone(s.pnl)}`}>{fmtSigned(s.pnl, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
  if (!trades.length) return null
  const accounts = new Set(trades.map((t) => t.account ?? ''))
  return (
    <>
      <div className="cols">
        {table('By market', rows((t) => [t.market]))}
        {table('By setup', rows((t) => (t.tags.length ? t.tags : ['No setup tagged'])))}
      </div>
      {accounts.size > 1 && table('By account', rows((t) => [t.account ?? 'Typed in']))}
    </>
  )
}

/** Your trading, looked at from every side: the plan against the extras, times, days, and what follows a loss. */
/** Past big US releases, loaded once per visit. */
function useNewsHistory(): { from: number; releases: PastRelease[] } | null | 'error' {
  const [h, setH] = useState<{ from: number; releases: PastRelease[] } | null | 'error'>(null)
  useEffect(() => {
    let live = true
    fetch('/api/news-history')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => live && setH(j?.from && Array.isArray(j.releases) ? j : 'error'))
      .catch(() => live && setH('error'))
    return () => {
      live = false
    }
  }, [])
  return h
}

const rate = (b: Bucket) => (b.wins + b.losses ? `${Math.round((b.wins / (b.wins + b.losses)) * 100)}% won` : 'none closed')

/** Your trades near big US news against the rest, from the archived calendars. */
function NewsStats({ trades, tz }: { trades: JTrade[]; tz: string }) {
  const h = useNewsHistory()
  const split = useMemo(() => (h && h !== 'error' ? newsSplit(trades, h.releases, h.from, tz) : null), [h, trades, tz])
  if (h === 'error') return <p className="small muted">The calendar history couldn't be loaded, so trades near the news can't be shown right now.</p>
  if (!split) return null
  const [near, , , away] = split.rows
  const since = new Date(h!.from).toLocaleDateString([], { month: 'short', day: 'numeric' })
  const perNear = near.trades ? near.pnl / near.trades : 0
  const perAway = away.trades ? away.pnl / away.trades : 0
  return (
    <>
      <Bars
        title="Trading around big US news"
        note={`Entries within 30 minutes either side of a high-impact US release, since the calendar archive began on ${since}${split.uncounted ? `; ${plural(split.uncounted, 'earlier trade')} or trades without a time aren't counted` : ''}.`}
        rows={split.rows}
        indent={['before', 'after']}
      />
      {near.trades > 0 && (
        <p className="small">
          Near the news: <span className={tone(near.pnl)}>{fmtSigned(near.pnl, 0)}</span> on {plural(near.trades, 'trade')} ({rate(near)}), <span className={tone(perNear)}>{fmtSigned(perNear, 0)}</span> a trade. The rest: <span className={tone(away.pnl)}>{fmtSigned(away.pnl, 0)}</span> on {plural(away.trades, 'trade')} ({rate(away)}), <span className={tone(perAway)}>{fmtSigned(perAway, 0)}</span> a trade.
          {near.trades >= 3 && perNear < perAway ? ' Your news trades do worse than the rest: the checklist\'s news hold is worth keeping.' : near.trades >= 3 && perNear > perAway ? ' Your news trades have done better so far, but the spreads and slippage are bigger then.' : ''}
        </p>
      )}
      {split.byKind.length > 1 && <Bars title="Which news" note="The trades near the news, by the release they were near." rows={split.byKind} />}
    </>
  )
}

export function Stats({ data }: { data: JournalData }) {
  const tz = deviceZone()
  const today = sessionOf(Date.now())
  const [period, setPeriod] = useState<Period>('month')
  const [account, setAccount] = useState<string | null>(null)
  const accounts = useMemo(() => [...new Set(data.trades.map((t) => t.account ?? ''))].sort(), [data.trades])
  const plan = useMemo(() => planOf(data), [data])
  const trades = useMemo(() => filterTrades(data.trades, { period, account }, today, tz), [data.trades, period, account, today, tz])
  const report = useMemo(() => planCheck(trades, plan, data.checks ?? [], tz), [trades, plan, data.checks, tz])
  const curve = useMemo(() => planCurve(report), [report])
  // Each session is drawn at its 4 pm Chicago close (21:00 UTC in winter, near enough in summer).
  const curveLines = useMemo<Line[]>(
    () => [
      { name: 'Everything', kind: 'primary', points: curve.map((c) => ({ t: Date.parse(`${c.session}T21:00:00Z`), v: c.all })) },
      { name: 'Plan only', kind: 'baseline', points: curve.map((c) => ({ t: Date.parse(`${c.session}T21:00:00Z`), v: c.plan })) },
    ],
    [curve],
  )
  const s = summarize(trades)
  const perTrade = s.closed ? s.pnl / s.closed : 0
  const sessions = report.kept + report.broken
  const without = report.planPnl
  const paces = (data.evals ?? [])
    .filter((r) => account === null || account === r.account)
    .map((r) => {
      const st = evalStatus(r, data.trades, today)
      const all = planCheck(data.trades.filter((t) => t.account === r.account), plan, data.checks ?? [], tz)
      return { r, st, p: evalPace(r, st, data.trades, all) }
    })
    .filter((x) => x.p && x.st.level !== 'passed' && x.st.level !== 'failed' && x.st.level !== 'expired')

  return (
    <div className="statsview">
      <div className="toolbar">
        <Seg label="Period" value={period} onChange={setPeriod} options={[['week', 'This week'], ['month', 'This month'], ['all', 'All time']]} />
        {accounts.length > 1 && (
          <div className="chips" role="group" aria-label="Account">
            <button type="button" className="chip" aria-pressed={account === null} onClick={() => setAccount(null)}>All accounts</button>
            {accounts.map((a) => (
              <button key={a || 'typed'} type="button" className="chip" aria-pressed={account === a} onClick={() => setAccount(a)}>{a || 'Typed in'}</button>
            ))}
          </div>
        )}
      </div>

      {!trades.length ? (
        <div className="empty panel">
          <strong>No trades {PERIOD_TEXT[period] === 'so far' ? 'yet' : PERIOD_TEXT[period]}.</strong>
          Import your Tradovate trades or add them on the calendar. The patterns here get clearer after 20 or so.
        </div>
      ) : (
        <>
          <dl className="stats">
            <div className="stat"><dt>P&amp;L</dt><dd className={`num ${tone(s.pnl)}`}>{fmtSigned(s.pnl, 0)}</dd></div>
            <div className="stat"><dt>Trades</dt><dd className="num">{s.trades}</dd></div>
            <div className="stat"><dt>Win rate</dt><dd className="num">{s.wins + s.losses ? `${Math.round(s.winRate * 100)}%` : '—'}</dd></div>
            <div className="stat"><dt>Average win / loss</dt><dd className="num pair"><span className={s.wins ? 'up' : ''}>{s.wins ? fmtSigned(s.avgWin, 0) : '—'}</span><span className="faint">/</span><span className={s.losses ? 'down' : ''}>{s.losses ? fmtSigned(-s.avgLoss, 0) : '—'}</span></dd></div>
            <div className="stat"><dt>Per trade</dt><dd className={`num ${tone(perTrade)}`}>{fmtSigned(perTrade, 0)}</dd></div>
            <div className="stat"><dt>Profit factor</dt><dd className="num">{s.profitFactor === undefined ? '—' : s.profitFactor === Infinity ? 'No losses' : s.profitFactor.toFixed(2)}</dd></div>
            <div className="stat"><dt>Sessions on plan</dt><dd className="num">{sessions ? `${report.kept} of ${sessions}` : '—'}</dd></div>
          </dl>

          <section className="section panel panel-body planvs">
            <h3>Your plan against the extra trades</h3>
            <div className="planvs-tiles">
              <div>
                <span className="small muted">Inside the plan</span>
                <strong className={`num ${tone(report.planPnl)}`}>{fmtSigned(report.planPnl, 0)}</strong>
                <span className="tiny faint">{plural(report.planTrades, 'trade')}</span>
              </div>
              <div>
                <span className="small muted">Past its limits</span>
                <strong className={`num ${tone(report.extraPnl)}`}>{fmtSigned(report.extraPnl, 0)}</strong>
                <span className="tiny faint">{plural(report.extraTrades, 'trade')}{report.quick ? `, ${report.quick} straight after a loss` : ''}</span>
              </div>
            </div>
            <p className="small">
              {report.extraTrades === 0
                ? `Every trade ${PERIOD_TEXT[period]} was inside your plan.`
                : report.extraPnl < 0
                  ? `The extra trades cost you ${fmtSigned(-report.extraPnl, 0).replace('+', '')}. With your plan trades only you would be at ${fmtSigned(without, 0)} instead of ${fmtSigned(s.pnl, 0)}.`
                  : `The extra trades made ${fmtSigned(report.extraPnl, 0)} this time, but each one risked a session your plan had already closed.`}
            </p>
            {curve.length > 1 && (
              <>
                <LineChart height={220} lines={curveLines} />
                <p className="tiny faint legend"><span><i className="key primary" /> Everything you took</span><span><i className="key baseline" /> Your plan trades only</span><span>Running P&amp;L by session.</span></p>
              </>
            )}
          </section>

          <Bars
            title="What your next trade did"
            note="Each trade, by what came just before it in the same session."
            rows={afterResult(report, plan.cooldownMin)}
            indent={['quick']}
          />

          {paces.map(({ r, st, p }) => (
            <section key={r.id} className="section panel panel-body">
              <h3>{r.name}: your pace</h3>
              <p className="small">
                {fmtSigned(st.toTarget, 0).replace('+', '')} to the target. Your average session is <span className={tone(p!.avg)}>{fmtSigned(p!.avg, 0)}</span> after commission
                {p!.needed === null ? ', so at this pace the target moves away.' : p!.needed > FAR ? `: more than ${FAR} sessions at that pace.` : `: about ${plural(p!.needed, 'more session')} at that pace.`}{' '}
                With your plan trades only it is <span className={tone(p!.planAvg)}>{fmtSigned(p!.planAvg, 0)}</span>
                {p!.planNeeded === null ? '.' : p!.planNeeded > FAR ? `: more than ${FAR} sessions.` : `: about ${plural(p!.planNeeded, 'session')}.`}
              </p>
              <p className="tiny faint">From {plural(p!.sessions, 'session')} since {new Date(`${r.start}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })}. A small sample moves a lot with each day.</p>
            </section>
          ))}

          <div className="cols">
            <Bars title="Time of entry" note="Your time, in half hours." rows={byTimeOfDay(trades)} />
            <Bars title="Day of the week" note="By trading session: Sunday evening counts towards Monday." rows={byWeekday(trades, tz)} />
          </div>

          <NewsStats trades={trades} tz={tz} />

          <Breakdown trades={trades} />
        </>
      )}
    </div>
  )
}

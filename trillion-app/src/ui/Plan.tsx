import { useEffect, useState } from 'react'
import { evalStatus, isLive, sessionOf } from '../journal/eval'
import type { JournalData } from '../journal/model'
import {
  checkRisk,
  FLAG_TEXT,
  newsHold,
  NEWS_GAP_MIN,
  nextSessionOpen,
  planNow,
  planOf,
  type CheckResult,
  type PlanReport,
  type PlanRules,
  type PlanTrade,
  type PreCheck,
} from '../journal/plan'
import { Notice, Seg } from './bits'
import { useData } from './data'
import { fmtSigned, tone } from './format'

type Post = (body: unknown) => Promise<void>

const usd = (x: number) => `${x < 0 ? '−' : ''}$${Math.abs(Math.round(x)).toLocaleString('en-US')}`
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const when = (ms: number) => new Date(ms).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })
const mmss = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const MARKETS = ['NQ', 'MNQ', 'ES', 'MES'] as const
const MARKET_KEY = 'trillion.check.market'

export const activePlan = planOf

function useNow(everyMs: number) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(id)
  }, [everyMs])
  return now
}

const RESULT_TEXT: Record<CheckResult, string> = { win: 'Win', loss: 'Loss', even: 'Breakeven', skipped: 'Not taken' }

/** Mark how the last checked trade went, so a loss starts the wait even before the trades are imported. */
function HowDidItGo({ c, post }: { c: PreCheck; post: Post }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const mark = async (result: CheckResult) => {
    setBusy(true)
    setErr('')
    try {
      await post({ action: 'saveCheck', check: { ...c, result } })
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }
  return (
    <div className="panel panel-body checkopen">
      <div>
        <strong>How did it go?</strong>
        <p className="small muted" style={{ margin: '2px 0 0' }}>
          {clock(c.at)} · {c.market} {c.side} · {c.reason}
        </p>
      </div>
      <div className="cluster">
        {(['win', 'loss', 'even', 'skipped'] as CheckResult[]).map((r) => (
          <button key={r} type="button" className={`btn small ${r === 'loss' ? 'ghost danger' : 'ghost'}`} disabled={busy} onClick={() => mark(r)}>
            {RESULT_TEXT[r]}
          </button>
        ))}
      </div>
      {err && <Notice bad>{err}</Notice>}
    </div>
  )
}

/** The checklist to go through before every trade. Logged when you tap Ready. */
export function Checklist({ data, post, onClose }: { data: JournalData; post: Post; onClose: () => void }) {
  const plan = activePlan(data)
  const tz = deviceZone()
  const now = useNow(1000)
  const pn = planNow(data.trades, data.checks ?? [], plan, tz, now)
  const calendar = useData().intel.data?.sections.calendar?.data ?? null
  const news = newsHold(calendar, now)
  const nextNews = (calendar ?? []).find((e) => e.currency === 'USD' && e.impact === 'High' && e.t > now && e.t - now < 12 * 3_600_000)
  const [market, setMarket] = useState(() => localStorage.getItem(MARKET_KEY) ?? 'NQ')
  const [side, setSide] = useState<'long' | 'short'>('long')
  const [entry, setEntry] = useState('')
  const [stop, setStop] = useState('')
  const [target, setTarget] = useState('')
  const [contracts, setContracts] = useState('1')
  const [reason, setReason] = useState('')
  const [override, setOverride] = useState('')
  const [ticked, setTicked] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(false)

  const n = (s: string) => (s.trim() && Number.isFinite(Number(s.replace(/,/g, ''))) ? Number(s.replace(/,/g, '')) : undefined)
  const qty = n(contracts) ?? 1
  const risk = checkRisk({ market, entry: n(entry), stop: n(stop), contracts: qty })
  const wrongSide = n(entry) !== undefined && n(stop) !== undefined && (side === 'long' ? n(stop)! >= n(entry)! : n(stop)! <= n(entry)!)
  const rr = risk && n(target) !== undefined ? Math.abs(n(target)! - n(entry)!) / risk.points : undefined
  const evals = (data.evals ?? []).map((r) => ({ r, s: evalStatus(r, data.trades, sessionOf(now)) })).filter((x) => isLive(x.s))
  const allTicked = plan.checklist.every((_, i) => ticked.has(i))
  const waitMs = Math.max(pn.waitMs, news ? news.until - now : 0)
  const waiting = waitMs > 0
  const needsOverride = !!pn.stop
  const ready = allTicked && !!reason.trim() && !waiting && !wrongSide && (!needsOverride || !!override.trim())

  const submit = async () => {
    setBusy(true)
    setErr('')
    try {
      await post({ action: 'saveCheck', check: { at: Date.now(), market, side, entry: n(entry), stop: n(stop), target: n(target), contracts: qty, reason, override: needsOverride ? override : undefined } })
      localStorage.setItem(MARKET_KEY, market)
      setDone(true)
      setTicked(new Set())
      setReason('')
      setOverride('')
      setEntry('')
      setStop('')
      setTarget('')
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel panel-body checklist" aria-label="Before a trade">
      <div className="section-head">
        <h2>Before a trade</h2>
        <button className="btn ghost small" type="button" onClick={onClose}>Close</button>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        This session: {pn.trades} of {plural(plan.maxTrades, 'trade', 'trades')}, {pn.losses} of {plural(plan.maxLosses, 'loss', 'losses')}.
        {' '}Trades you import later are checked against this.
      </p>

      {pn.open && <HowDidItGo c={pn.open} post={post} />}

      {done && !pn.open && <Notice>Logged. Place the bracket exactly as you wrote it, then come back and mark how it went.</Notice>}

      {waiting ? (
        <div className="countdown" role="timer" aria-live="off">
          <span className="num">{mmss(waitMs)}</span>
          <span className="small muted">
            {pn.waitMs >= waitMs
              ? `Your last loss closed at ${clock(pn.lastLossAt!)}. Your plan is to wait ${plan.cooldownMin} minutes after a loss. Step away from the screen; this unlocks by itself.`
              : `${news!.titles.slice(0, 2).join(', ')} ${news!.at > now ? 'comes out' : 'came out'} at ${clock(news!.at)}. Stay out ${NEWS_GAP_MIN} minutes either side; this unlocks at ${clock(news!.until)}.`}
          </span>
        </div>
      ) : nextNews ? (
        <p className="tiny faint" style={{ margin: 0 }}>Next big US news: {nextNews.title} at {clock(nextNews.t)}.</p>
      ) : null}

      {pn.stop && (
        <Notice bad>
          {pn.stop} The next session opens {when(nextSessionOpen(now))}. Close the platform for today.
        </Notice>
      )}

      <div className="jform-grid">
        <div className="field">
          Market
          <div className="chips" style={{ justifyContent: 'flex-start' }}>
            {MARKETS.map((m) => (
              <button key={m} type="button" className="chip" aria-pressed={market === m} onClick={() => setMarket(m)}>{m}</button>
            ))}
          </div>
        </div>
        <div className="field">
          Side
          <Seg label="Side" value={side} onChange={setSide} options={[['long', 'Long'], ['short', 'Short']]} />
        </div>
        <label className="field">Entry<input inputMode="decimal" autoComplete="off" value={entry} onChange={(e) => setEntry(e.target.value)} /></label>
        <label className="field">Stop<input inputMode="decimal" autoComplete="off" value={stop} onChange={(e) => setStop(e.target.value)} /></label>
        <label className="field">Target<input inputMode="decimal" autoComplete="off" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
        <label className="field">Contracts<input inputMode="decimal" autoComplete="off" value={contracts} onChange={(e) => setContracts(e.target.value)} /></label>
      </div>

      {wrongSide ? (
        <Notice bad>The stop is on the wrong side of the entry for a {side}.</Notice>
      ) : risk ? (
        <div className="small">
          <strong className="num">{risk.points.toLocaleString('en-US', { maximumFractionDigits: 2 })} points</strong> to the stop: <strong className="num">{usd(risk.dollars)}</strong> on {qty} {market}
          {rr !== undefined && <> · target is {rr.toFixed(1)} to 1</>}
          {evals.map(({ r, s }) => (
            <span key={r.id} className={`tiny ${risk.dollars > s.budget ? 'down' : risk.dollars > s.budget / 2 ? 'warn-text' : 'faint'}`} style={{ display: 'block', marginTop: 4 }}>
              {r.name}: {risk.dollars > s.budget ? `more than the ${usd(s.budget)} it can lose. Make the stop smaller or use micros.` : `uses ${Math.round((risk.dollars / Math.max(1, s.budget)) * 100)}% of the ${usd(s.budget)} it can lose.`}
            </span>
          ))}
        </div>
      ) : (
        <p className="tiny faint" style={{ margin: 0 }}>Add entry and stop to see the dollar risk{evals.length ? ' and how much of your evaluation it uses' : ''}.</p>
      )}

      <label className="field">
        Why this trade, in one sentence
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. ICC: daily break up, pulled back into the level, entry on the 1-minute shift" />
      </label>

      <fieldset className="checkitems">
        <legend className="small">Answer yes to every one</legend>
        {plan.checklist.map((item, i) => (
          <label key={i} className="check">
            <input
              type="checkbox"
              checked={ticked.has(i)}
              onChange={(e) => setTicked((s) => {
                const x = new Set(s)
                if (e.target.checked) x.add(i)
                else x.delete(i)
                return x
              })}
            />
            <span>{item}</span>
          </label>
        ))}
      </fieldset>

      {needsOverride && (
        <label className="field">
          Your plan says stop. If you take it anyway, write down why
          <input value={override} onChange={(e) => setOverride(e.target.value)} />
        </label>
      )}

      {err && <Notice bad>{err}</Notice>}
      <div className="cluster">
        <button className={`btn ${needsOverride ? 'ghost danger' : 'primary'}`} type="button" disabled={!ready || busy} onClick={submit}>
          {busy ? 'Saving…' : waiting ? `Wait ${mmss(waitMs)}` : needsOverride ? 'Log it anyway' : 'Ready: log it'}
        </button>
        {!ready && !waiting && (
          <span className="tiny faint">
            {!allTicked ? `${plan.checklist.length - ticked.size} still to tick` : !reason.trim() ? 'Write why first' : needsOverride && !override.trim() ? 'Write why you are breaking your plan' : ''}
          </span>
        )}
      </div>
    </section>
  )
}

function PlanForm({ plan, post, onDone }: { plan: PlanRules; post: Post; onDone: () => void }) {
  const [maxTrades, setMaxTrades] = useState(String(plan.maxTrades))
  const [maxLosses, setMaxLosses] = useState(String(plan.maxLosses))
  const [cooldown, setCooldown] = useState(String(plan.cooldownMin))
  const [list, setList] = useState(plan.checklist.join('\n'))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  return (
    <form
      className="jform"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setErr('')
        try {
          await post({ action: 'savePlan', plan: { maxTrades, maxLosses, cooldownMin: cooldown, checklist: list.split('\n') } })
          onDone()
        } catch (x) {
          setErr(x instanceof Error ? x.message : String(x))
          setBusy(false)
        }
      }}
    >
      <div className="jform-grid">
        <label className="field">Trades per session<input inputMode="numeric" value={maxTrades} onChange={(e) => setMaxTrades(e.target.value)} /></label>
        <label className="field">Stop after this many losses<input inputMode="numeric" value={maxLosses} onChange={(e) => setMaxLosses(e.target.value)} /></label>
        <label className="field">Minutes to wait after a loss<input inputMode="numeric" value={cooldown} onChange={(e) => setCooldown(e.target.value)} /></label>
      </div>
      <label className="field">
        Checklist, one per line
        <textarea rows={7} value={list} onChange={(e) => setList(e.target.value)} />
      </label>
      {err && <Notice bad>{err}</Notice>}
      <div className="cluster">
        <button className="btn primary small" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save plan'}</button>
        <button className="btn ghost small" type="button" onClick={onDone} disabled={busy}>Cancel</button>
      </div>
    </form>
  )
}

/** Your plan, where you stand this session, and how well it has been kept. */
export function PlanCard({ data, post, report, onCheck }: { data: JournalData; post: Post; report: PlanReport; onCheck: () => void }) {
  const plan = activePlan(data)
  const now = useNow(15_000)
  const pn = planNow(data.trades, data.checks ?? [], plan, deviceZone(), now)
  const [editing, setEditing] = useState(false)
  const recent = report.sessions.slice(0, 12)
  const status = pn.stop ? ['Done for this session', 'bad'] : pn.waitMs > 0 ? [`Wait ${Math.ceil(pn.waitMs / 60_000)} min`, 'warn'] : [`${plan.maxTrades - pn.trades} of ${plan.maxTrades} left`, 'ok']
  return (
    <section className="panel panel-body plancard" aria-label="Your plan">
      <div className="section-head">
        <div>
          <h2>Your plan</h2>
          <p className="small muted" style={{ margin: '2px 0 0' }}>
            {plural(plan.maxTrades, 'trade', 'trades')} a session · stop after {plural(plan.maxLosses, 'loss', 'losses')} · wait {plan.cooldownMin} min after a loss · checklist first
          </p>
        </div>
        <span className={`tag ${status[1]}`}>{status[0]}</span>
      </div>
      {editing ? (
        <PlanForm plan={plan} post={post} onDone={() => setEditing(false)} />
      ) : (
        <>
          {report.sessions.length > 0 && (
            <div className="evalgrid">
              <div>
                <div className="evalrow">
                  <span>Sessions on plan</span>
                  <span className="num">{report.kept} of {report.sessions.length}</span>
                </div>
                <div className="plandots" aria-label="Recent sessions, newest first">
                  {recent.map((s) => (
                    <i key={`${s.account}${s.session}`} className={s.kept ? 'up' : 'down'} title={`${s.session}: ${s.kept ? 'on plan' : 'plan broken'}, ${plural(s.trades.length, 'trade', 'trades')}, ${usd(s.pnl)}`} />
                  ))}
                </div>
                <p className="tiny faint">Newest first.{report.streak > 0 ? ` ${plural(report.streak, 'session', 'sessions')} in a row on plan.` : ''}</p>
              </div>
              <div>
                <div className="evalrow">
                  <span>Trades the plan allowed</span>
                  <span className={`num ${tone(report.planPnl)}`}>{fmtSigned(report.planPnl, 0)}</span>
                </div>
                <div className="evalrow">
                  <span>Extra trades past the limits</span>
                  <span className={`num ${tone(report.extraPnl)}`}>{report.extraTrades ? fmtSigned(report.extraPnl, 0) : '—'}</span>
                </div>
                <p className="tiny faint">
                  {plural(report.planTrades, 'trade', 'trades')} on plan, {plural(report.extraTrades, 'extra', 'extras')}.
                  {report.quick ? ` ${plural(report.quick, 'trade', 'trades')} within ${plan.cooldownMin} min of a loss.` : ''}
                  {report.unchecked ? ` ${plural(report.unchecked, 'trade', 'trades')} without a checklist.` : ''}
                </p>
              </div>
            </div>
          )}
          <div className="cluster">
            <button className="btn primary small" type="button" onClick={onCheck}>Before a trade</button>
            <button className="btn ghost small" type="button" onClick={() => setEditing(true)}>Edit plan</button>
          </div>
        </>
      )}
    </section>
  )
}

/** Small tags on a trade row for what broke the plan. */
export function PlanTags({ p }: { p?: PlanTrade }) {
  if (!p || !p.flags.length) return null
  return (
    <span className="plantags">
      {p.flags.map((f) => (
        <span key={f} className={`tag ${f === 'unchecked' ? 'warn' : 'bad'}`}>
          {f === 'quick' && p.sinceLossMin !== null ? `${Math.round(p.sinceLossMin)} min after a loss` : f === 'over' ? `Trade ${p.n} of the session` : FLAG_TEXT[f]}
        </span>
      ))}
    </span>
  )
}

/** The checklists run on a day, with how they went. */
export function DayChecks({ checks, date }: { checks: PreCheck[]; date: string }) {
  const local = (ms: number) => {
    const d = new Date(ms)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const list = checks.filter((c) => local(c.at) === date)
  if (!list.length) return null
  return (
    <div className="field">
      <h3>Checklists</h3>
      <ul className="evalnotes small">
        {list.map((c) => (
          <li key={c.id}>
            {clock(c.at)} · {c.market} {c.side}: {c.reason}
            {c.result ? ` · ${RESULT_TEXT[c.result]}` : ''}
            {c.override ? <span className="down"> · Plan said stop: {c.override}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

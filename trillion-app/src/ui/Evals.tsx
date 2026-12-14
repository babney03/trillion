import { useState } from 'react'
import { APEX_25K_TRADOVATE, EVAL_PRESETS, evalStatus, type EvalLevel, type EvalRules, type EvalStatus, type Trailing } from '../journal/eval'
import { dateKey, type JournalData } from '../journal/model'
import { Notice, Seg } from './bits'
import { fmtSigned, tone } from './format'

const usd = (x: number) => `${x < 0 ? '−' : ''}$${Math.abs(Math.round(x)).toLocaleString('en-US')}`
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const shortDate = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })

const MICRO: Record<string, string> = { NQ: 'MNQ', ES: 'MES', YM: 'MYM', RTY: 'M2K', GC: 'MGC', CL: 'MCL', SI: 'SIL', HG: 'MHG', BTC: 'MBT', ETH: 'MET' }

const LEVEL: Record<EvalLevel, [string, string]> = {
  ok: ['On track', 'ok'],
  warn: ['Careful', 'warn'],
  danger: ['Close to failing', 'bad'],
  failed: ['Threshold reached', 'bad'],
  passed: ['Target reached', 'ok'],
  expired: ['Time is up', 'bad'],
}

type Post = (body: unknown) => Promise<void>

function Meter({ value, tone: t, label }: { value: number; tone: 'up' | 'warn' | 'down'; label: string }) {
  return (
    <div className={`meter ${t}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <i style={{ transform: `scaleX(${Math.max(0, Math.min(1, value))})` }} />
    </div>
  )
}

/** Update the balance and threshold from the firm's dashboard, which also corrects for open profit and fees. */
function Snapshot({ r, post }: { r: EvalRules; post: Post }) {
  const [open, setOpen] = useState(false)
  const [bal, setBal] = useState('')
  const [thr, setThr] = useState('')
  const [date, setDate] = useState(() => dateKey(new Date()))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  if (!open)
    return (
      <button className="btn ghost small" type="button" onClick={() => setOpen(true)}>
        Update from dashboard
      </button>
    )
  return (
    <form
      className="jform"
      style={{ width: '100%' }}
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setErr('')
        try {
          await post({ action: 'saveEval', eval: { ...r, snapshot: { date, balance: bal, threshold: thr || null } } })
          setOpen(false)
        } catch (x) {
          setErr(x instanceof Error ? x.message : String(x))
        } finally {
          setBusy(false)
        }
      }}
    >
      <div className="jform-grid">
        <label className="field">
          Balance
          <input inputMode="decimal" autoComplete="off" value={bal} onChange={(e) => setBal(e.target.value)} placeholder="50,640" required />
        </label>
        <label className="field">
          Liquidation threshold
          <input inputMode="decimal" autoComplete="off" value={thr} onChange={(e) => setThr(e.target.value)} placeholder="48,640" />
        </label>
        <label className="field">
          As of the end of
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
      </div>
      <p className="small muted">Copy these from your Apex dashboard after you finish trading. Trades after this day are added on top.</p>
      {err && <Notice bad>{err}</Notice>}
      <div className="cluster">
        <button className="btn primary small" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button className="btn ghost small" type="button" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
        {r.snapshot && (
          <button className="btn ghost small" type="button" disabled={busy} onClick={() => post({ action: 'saveEval', eval: { ...r, snapshot: null } }).then(() => setOpen(false))}>
            Clear the reading from {shortDate(r.snapshot.date)}
          </button>
        )}
      </div>
    </form>
  )
}

function EvalCard({ r, s, post, onEdit }: { r: EvalRules; s: EvalStatus; post: Post; onEdit: () => void }) {
  const [label, cls] = LEVEL[s.level]
  const roomShare = s.room / r.drawdown
  const roomTone = roomShare > 0.5 ? 'up' : roomShare > 0.25 ? 'warn' : 'down'
  const live = s.level !== 'passed' && s.level !== 'failed' && s.level !== 'expired'
  return (
    <section className="panel panel-body evalcard" aria-label={r.name}>
      <div className="section-head">
        <div>
          <h2 style={{ margin: 0 }}>{r.name}</h2>
          <p className="small muted" style={{ margin: 0 }}>
            {r.account} · since {shortDate(r.start)}
            {r.snapshot ? ` · dashboard reading ${shortDate(r.snapshot.date)}` : ''}
          </p>
        </div>
        <div className="cluster">
          <span className={`tag ${cls}`}>{label}</span>
          <button className="btn ghost small" type="button" onClick={onEdit}>Edit</button>
        </div>
      </div>
      <div className="evalgrid">
        <div>
          <div className="evalrow">
            <span className="small muted">Profit</span>
            <span className={`num ${tone(s.profit)}`}>{fmtSigned(s.profit, 0)} <span className="faint">of {usd(r.target)}</span></span>
          </div>
          <Meter value={s.progress} tone="up" label="Progress to the profit target" />
          <p className="tiny faint">{s.toTarget > 0 ? `${usd(s.toTarget)} to go` : 'Target reached'}</p>
        </div>
        <div>
          <div className="evalrow">
            <span className="small muted">Room before failing</span>
            <span className={`num ${s.room <= 0 ? 'down' : ''}`}>{usd(s.room)} <span className="faint">of {usd(r.drawdown)}</span></span>
          </div>
          <Meter value={roomShare} tone={roomTone} label="Drawdown room left" />
          <p className="tiny faint">
            Threshold {s.estimated ? 'at least ' : ''}{usd(s.threshold)}
            {r.trailing === 'static' ? ', fixed' : s.locked ? ', locked' : r.trailing === 'eod' ? ', trails the end-of-day high' : ', trails the highest balance'}
          </p>
        </div>
      </div>
      <dl className="stats">
        <div className="stat"><dt>Balance</dt><dd className="num">{usd(s.balance)}</dd></div>
        <div className="stat">
          <dt>Today</dt>
          <dd className={`num ${tone(s.today.pnl)}`}>{s.today.trades ? fmtSigned(s.today.pnl, 0) : '—'}</dd>
        </div>
        {s.dailyLeft !== null && <div className="stat"><dt>Daily loss left</dt><dd className="num">{usd(s.dailyLeft)}</dd></div>}
        <div className="stat"><dt>Trading days</dt><dd className="num">{s.tradingDays}{r.minDays ? ` / ${r.minDays}` : ''}</dd></div>
        {s.daysLeft !== null && <div className="stat"><dt>Days left</dt><dd className={`num ${s.daysLeft <= 5 ? 'down' : ''}`}>{s.daysLeft}</dd></div>}
        <div className="stat"><dt>Most contracts</dt><dd className={`num ${r.maxMinis !== null && s.maxMinisUsed > r.maxMinis ? 'down' : ''}`}>{s.maxMinisUsed || '—'}{r.maxMinis !== null ? ` / ${r.maxMinis}` : ''}</dd></div>
        {r.consistency !== null && s.bestDayPct !== null && <div className="stat"><dt>Best day</dt><dd className="num">{Math.round(s.bestDayPct)}%<span className="faint small"> of profit</span></dd></div>}
      </dl>
      {live && s.main && (
        <p className="small">
          Most you can lose right now: <strong className="num">{usd(s.budget)}</strong>. A full stop on 1 {s.main.root} can be at most <strong className="num">{(s.budget / s.main.perPoint).toFixed(1)} points</strong>
          {MICRO[s.main.root] ? ` (${(s.budget / (s.main.perPoint / 10)).toFixed(0)} on 1 ${MICRO[s.main.root]})` : ''}.
          {s.typicalRisk && s.lossesLeft !== null ? ` At your usual ${usd(s.typicalRisk)} risk that is ${s.lossesLeft} full stop${s.lossesLeft === 1 ? '' : 's'}.` : ''}
        </p>
      )}
      {s.notes.length > 0 && (
        <ul className="evalnotes small muted">
          {s.notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}
      <div className="cluster"><Snapshot r={r} post={post} /></div>
    </section>
  )
}

type Draft = Record<string, string>
const toDraft = (r: Partial<EvalRules>): Draft => {
  const d: Draft = {}
  for (const [k, v] of Object.entries(r)) if (typeof v === 'number' || typeof v === 'string') d[k] = String(v)
  return d
}

function EvalForm({ initial, accounts, firstDay, post, onDone }: { initial: EvalRules | null; accounts: string[]; firstDay: (account: string) => string | undefined; post: Post; onDone: () => void }) {
  const [d, setD] = useState<Draft>(() => {
    if (initial) return toDraft(initial)
    const account = accounts.find((a) => /apex/i.test(a)) ?? accounts[0] ?? ''
    // Starts on the account's first imported trade, so nothing already traded is left out.
    return toDraft({ ...APEX_25K_TRADOVATE, account, start: firstDay(account) ?? dateKey(new Date()) })
  })
  const [trailing, setTrailing] = useState<Trailing>(initial?.trailing ?? 'intraday')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k: string, v: string) => setD((x) => ({ ...x, [k]: v }))
  const field = (k: string, label: string, extra: Record<string, unknown> = {}) => (
    <label className="field">
      {label}
      <input value={d[k] ?? ''} onChange={(e) => set(k, e.target.value)} inputMode="decimal" autoComplete="off" {...extra} />
    </label>
  )
  const save = async () => {
    setBusy(true)
    setErr('')
    try {
      await post({ action: 'saveEval', eval: { ...(initial ?? {}), ...d, trailing, tz: deviceZone(), snapshot: initial?.snapshot ?? null, lockAt: d.lockAt || null, dailyLoss: d.dailyLoss || null, maxMinis: d.maxMinis || null, consistency: d.consistency || null, days: d.days || null, minDays: d.minDays || null } })
      onDone()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="panel panel-body jform" onSubmit={(e) => (e.preventDefault(), save())}>
      <div className="section-head">
        <h2 style={{ margin: 0 }}>{initial ? 'Edit evaluation' : 'Track an evaluation'}</h2>
        {!initial && (
          <div className="cluster">
            {EVAL_PRESETS.map(([label, p]) => (
              <button key={label} className="chip" type="button" onClick={() => (setD((x) => ({ ...x, ...toDraft(p), lockAt: '', dailyLoss: '', maxMinis: p.maxMinis === null ? '' : String(p.maxMinis), days: p.days === null ? '' : String(p.days), minDays: '', consistency: '' })), setTrailing(p.trailing))}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="jform-grid">
        {field('name', 'Name', { inputMode: 'text', placeholder: 'Apex 25K evaluation' })}
        <label className="field">
          Account
          <input list="eval-accounts" value={d.account ?? ''} onChange={(e) => (set('account', e.target.value), !initial && firstDay(e.target.value) && set('start', firstDay(e.target.value)!))} placeholder="As imported" required />
          <datalist id="eval-accounts">{accounts.map((a) => <option key={a} value={a} />)}</datalist>
        </label>
        {field('start', 'Started', { type: 'date', inputMode: undefined, required: true })}
        {field('size', 'Account size ($)', { required: true })}
        {field('target', 'Profit target ($)', { required: true })}
        {field('drawdown', 'Drawdown ($)', { required: true })}
      </div>
      <div className="field">
        Drawdown follows
        <Seg label="Drawdown type" value={trailing} onChange={setTrailing} options={[['intraday', 'Highest balance (intraday)'], ['eod', 'End-of-day balance'], ['static', 'Fixed']]} />
      </div>
      <div className="jform-grid">
        {trailing !== 'static' && field('lockAt', 'Stops trailing at ($)', { placeholder: 'Never' })}
        {field('dailyLoss', 'Daily loss limit ($)', { placeholder: 'None' })}
        {field('maxMinis', 'Max contracts (minis)', { placeholder: 'No limit' })}
        {field('days', 'Days allowed', { placeholder: 'No limit' })}
        {field('minDays', 'Min trading days', { placeholder: 'None' })}
        {field('consistency', 'Best day cap (%)', { placeholder: 'None' })}
        {field('feePerContract', 'Commission ($/contract)', { placeholder: '0' })}
      </div>
      <p className="small muted">
        Best day cap is a consistency rule: the most one day may be of your total profit. Commission is per contract, round trip. Apex 25K fills in your evaluation: $1,500 target, $1,000 drawdown that trails your highest balance including open profit, 4 contracts; add the days allowed if Apex shows one. Apex 50K fills in what third-party guides list for 2026: $3,000 target, $2,000 drawdown, 6 contracts, 30 days. Imported Tradovate P&amp;L is before commission: add yours above, or update from your dashboard after each session.
      </p>
      {err && <Notice bad>{err}</Notice>}
      <div className="cluster">
        <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Saving…' : initial ? 'Save changes' : 'Start tracking'}</button>
        <button className="btn ghost" type="button" onClick={onDone} disabled={busy}>Cancel</button>
        {initial && (
          <button
            className="btn ghost danger"
            type="button"
            disabled={busy}
            onClick={async () => {
              if (!confirm(`Stop tracking ${initial.name}? Your trades stay in the journal.`)) return
              setBusy(true)
              try {
                await post({ action: 'deleteEval', id: initial.id })
                onDone()
              } catch (e) {
                setErr(e instanceof Error ? e.message : String(e))
                setBusy(false)
              }
            }}
          >
            Stop tracking
          </button>
        )}
      </div>
    </form>
  )
}

/** Prop firm evaluations on the My trades page: distance to the target and to failing, from imported trades. */
export function Evals({ data, post, adding, onAdding }: { data: JournalData; post: Post; adding: boolean; onAdding: (v: boolean) => void }) {
  const [editing, setEditing] = useState<string | null>(null)
  const today = dateKey(new Date())
  const accounts = [...new Set(data.trades.map((t) => t.account).filter((a): a is string => !!a))]
  const firstDay = (account: string) => data.trades.filter((t) => t.account === account).map((t) => t.date).sort()[0]
  const evals = data.evals ?? []
  if (!evals.length && !adding) return null
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {adding && <EvalForm initial={null} accounts={accounts} firstDay={firstDay} post={post} onDone={() => onAdding(false)} />}
      {evals.map((r) =>
        editing === r.id ? (
          <EvalForm key={r.id} initial={r} accounts={accounts} firstDay={firstDay} post={post} onDone={() => setEditing(null)} />
        ) : (
          <EvalCard key={r.id} r={r} s={evalStatus(r, data.trades, today)} post={post} onEdit={() => setEditing(r.id)} />
        ),
      )}
    </div>
  )
}

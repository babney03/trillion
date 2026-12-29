import { useEffect, useMemo, useState } from 'react'
import { importCsv, type ImportKind } from '../journal/imports'
import { summarize, type JournalData } from '../journal/model'
import { Notice, Seg } from './bits'
import { fmtSigned, tone } from './format'

const PIN_KEY = 'trillion.pin'
const ACCOUNT_KEY = 'trillion.import.account'
/** Minutes ahead of UTC on this device right now (Vancouver: -420). */
export const tzOffsetMin = () => -new Date().getTimezoneOffset()

const KIND: Record<ImportKind, string> = {
  'tradovate-performance': "Tradovate's Performance report. P&L is Tradovate's own figure for each trade.",
  'tradovate-orders': "Tradovate's Orders report. Trillion pairs the fills into trades, takes the stop and target from your bracket orders, and works out P&L from the contract size, before commissions.",
  generic: 'A list of trades. Columns were matched by name; check a few trades after importing.',
}

/** Bring trades in from a CSV export (Tradovate prop eval, or any journal or broker that exports CSV). */
export function ImportPanel({ pin, data, onData, onClose }: { pin: string; data: JournalData; onData: (d: JournalData) => void; onClose: () => void }) {
  const [account, setAccount] = useState(() => localStorage.getItem(ACCOUNT_KEY) ?? 'Tradovate prop eval')
  const [file, setFile] = useState<{ name: string; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null)
  const res = useMemo(() => (file ? importCsv(file.text, { account: account.trim(), now: Date.now(), tzOffsetMin: (ms) => -new Date(ms).getTimezoneOffset() }) : null), [file, account])
  const s = res ? summarize(res.trades) : null
  const dates = res?.trades.map((t) => t.date).sort() ?? []
  const known = new Set(data.trades.map((t) => t.id))
  const fresh = res?.trades.filter((t) => !known.has(t.id)).length ?? 0
  const imported = useMemo(() => {
    const m = new Map<string, number>()
    for (const t of data.trades) if (t.source && t.account) m.set(t.account, (m.get(t.account) ?? 0) + 1)
    return [...m.entries()]
  }, [data])

  const send = async (body: object) => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await fetch('/api/journal', { method: 'POST', headers: { 'x-trillion-pin': pin, 'content-type': 'application/json' }, body: JSON.stringify({ ...body, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }) })
      const j = await r.json().catch(() => null)
      if (!r.ok || !j) throw new Error(j?.error ?? `The journal could not be reached (${r.status}).`)
      onData(j.data)
      return j
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : String(e), bad: true })
      return null
    } finally {
      setBusy(false)
    }
  }
  const run = async () => {
    if (!res?.trades.length) return
    localStorage.setItem(ACCOUNT_KEY, account.trim())
    const j = await send({ action: 'import', trades: res.trades })
    if (!j) return
    const i = j.imported ?? { added: 0, updated: 0, unchanged: 0, full: 0 }
    setMsg({ text: `Added ${i.added} trade${i.added === 1 ? '' : 's'}${i.updated ? `, updated ${i.updated}` : ''}${i.unchanged ? `, ${i.unchanged} already there` : ''}${i.full ? `. ${i.full} did not fit: the journal holds 5,000 trades` : ''}.` })
    setFile(null)
  }

  return (
    <div className="panel panel-body" style={{ display: 'grid', gap: 14 }}>
      <div className="section-head">
        <h2>Import trades</h2>
        <button className="btn ghost small" type="button" onClick={onClose}>Close</button>
      </div>
      <div className="prose small muted" style={{ display: 'grid', gap: 6 }}>
        <p><strong>Tradovate prop eval:</strong> in Tradovate open <strong>Reports</strong>, pick your evaluation account, choose the <strong>Orders</strong> tab, set the dates (<strong>This Week</strong> is safest) and press <strong>Go</strong>, then download it as CSV and choose the file here. Orders is best: it carries your bracket's stop and target, so trades get an R. The Performance tab works too. Prop and evaluation accounts can't use Tradovate's API, so a file is the way in.</p>
        <p>Importing the same file again is safe: trades already in your journal are matched, their numbers refreshed, and your setup tags and notes kept. Other journals' or brokers' CSV exports work too when they have date, symbol and side columns.</p>
      </div>
      <div className="cluster" style={{ alignItems: 'flex-end' }}>
        <label className="field" style={{ minWidth: 220 }}>
          Account name in your journal
          <input value={account} onChange={(e) => setAccount(e.target.value)} maxLength={60} placeholder="Tradovate prop eval" />
        </label>
        <label className="field" style={{ minWidth: 220 }}>
          CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              setMsg(null)
              if (!f) return setFile(null)
              if (f.size > 5_000_000) return setMsg({ text: 'That file is over 5 MB. Export a shorter date range.', bad: true })
              setFile({ name: f.name, text: await f.text() })
            }}
          />
        </label>
      </div>
      {res && (
        res.trades.length ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <p className="small">{res.kind ? KIND[res.kind] : ''}</p>
            <p className="small">
              <strong>{res.trades.length} trade{res.trades.length === 1 ? '' : 's'}</strong>
              {dates.length ? ` from ${dates[0]} to ${dates[dates.length - 1]}` : ''}
              {s && s.wins + s.losses ? <>, <span className={`num ${tone(s.pnl)}`}>{fmtSigned(s.pnl, 0)}</span>, {Math.round(s.winRate * 100)}% won</> : ''}
              {`. ${fresh} new, ${res.trades.length - fresh} already in your journal.`}
              {res.fileAccount && !account.trim() ? ` The file names the account ${res.fileAccount}.` : ''}
            </p>
            {res.skipped > 0 && <p className="small muted">{res.skipped} row{res.skipped === 1 ? '' : 's'} skipped. {res.problems[0]}</p>}
            <div className="cluster">
              <button className="btn primary small" type="button" disabled={busy} onClick={run}>{busy ? 'Importing…' : `Import ${res.trades.length} trade${res.trades.length === 1 ? '' : 's'}`}</button>
              <span className="tiny faint">{res.kind === 'generic' ? 'Times are read as shown in the file.' : 'Tradovate writes Chicago time; Trillion converts it to yours.'} Check one trade against Tradovate after importing.</span>
            </div>
          </div>
        ) : (
          <Notice bad>{res.problems.join(' ') || 'No trades found in that file.'}</Notice>
        )
      )}
      {msg && (msg.bad ? <Notice bad>{msg.text}</Notice> : <p className="small muted" role="status">{msg.text}</p>)}
      {imported.length > 0 && (
        <div style={{ display: 'grid', gap: 6 }}>
          <h3>Imported accounts</h3>
          {imported.map(([a, n]) => (
            <div key={a} className="cluster">
              <span className="small">{a}</span>
              <span className="small faint">{n} trade{n === 1 ? '' : 's'}</span>
              <button className="btn ghost small danger" type="button" disabled={busy} onClick={() => confirm(`Remove all ${n} imported trades from ${a}? Trades you typed in are kept.`) && send({ action: 'deleteImported', account: a }).then((j) => j && setMsg({ text: `Removed the trades imported from ${a}.` }))}>
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

interface TLStatus {
  connected: boolean
  env?: 'demo' | 'live'
  server?: string
  email?: string
  via?: 'app' | 'env'
  accounts: { id: string; label: string; currency: string }[]
  lastRun?: number
  lastOk?: number
  ok?: boolean
  needsLogin?: boolean
  msg?: string
}

async function brokerCall(body?: object): Promise<{ ok: boolean; data?: any; msg?: string }> {
  const pin = localStorage.getItem(PIN_KEY) ?? prompt('Your Trillion PIN') ?? ''
  if (!pin) return { ok: false, msg: 'Cancelled.' }
  try {
    const r = await fetch('/api/brokers', {
      method: body ? 'POST' : 'GET',
      headers: { 'x-trillion-pin': pin, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    const d = await r.json().catch(() => ({}))
    if (r.status === 401) {
      localStorage.removeItem(PIN_KEY)
      return { ok: false, msg: d.error ?? 'Wrong PIN.' }
    }
    localStorage.setItem(PIN_KEY, pin)
    if (r.status === 404) return { ok: false, msg: 'Broker connections arrive with the next Trillion update.' }
    if (d.error) return { ok: false, msg: d.error }
    return { ok: d.ok ?? true, data: d, msg: d.msg }
  } catch {
    return { ok: false, msg: 'Could not reach Trillion.' }
  }
}

/** Settings card: connect TradeLocker so paper trades land in the journal every hour. */
export function BrokerCard() {
  const [st, setSt] = useState<TLStatus | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null)
  const [f, setF] = useState({ email: '', password: '', server: '', env: 'demo' as 'demo' | 'live' })
  const [locked, setLocked] = useState(() => !localStorage.getItem(PIN_KEY))
  const load = async () => {
    const r = await brokerCall()
    setSt(r.ok ? r.data?.tradelocker ?? null : null)
    setLocked(!r.ok && !localStorage.getItem(PIN_KEY))
    if (!r.ok && r.msg) setMsg({ text: r.msg, bad: true })
  }
  useEffect(() => { if (!locked) load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (locked)
    return (
      <div className="cluster">
        <button className="btn ghost small" type="button" onClick={load}>Unlock with your PIN</button>
        <span className="small muted">Broker connections are private, like your journal.</span>
        {msg && <Notice bad>{msg.text}</Notice>}
      </div>
    )
  const run = async (body: object, ok?: () => void) => {
    setBusy(true)
    setMsg(null)
    const r = await brokerCall(body)
    const s: TLStatus | undefined = r.data?.tradelocker ?? r.data?.status
    if (s) setSt(s)
    setMsg({ text: r.msg ?? s?.msg ?? (r.ok ? 'Done.' : 'Something went wrong.'), bad: !r.ok || s?.ok === false })
    if (r.ok) ok?.()
    setBusy(false)
  }
  if (st === undefined) return <div className="skeleton" style={{ height: 60 }} />
  const connected = !!st?.connected
  const showForm = !connected || st?.needsLogin
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <h3>TradeLocker</h3>
      <div className="cluster">
        <span className={`tag ${connected && st?.ok ? 'ok' : connected ? 'bad' : ''}`}><i className="dot" />{!connected ? 'Not connected' : st?.needsLogin ? 'Sign in again' : st?.ok === false ? 'Needs attention' : `Connected${st?.email ? ` as ${st.email}` : ''}`}</span>
        {st?.lastOk && <span className="small muted">Last synced {new Date(st.lastOk).toLocaleString()}</span>}
        {connected && <button className="btn ghost small" type="button" disabled={busy} onClick={() => run({ action: 'sync', tzOffsetMin: tzOffsetMin() })}>{busy ? 'Working…' : 'Sync now'}</button>}
        {connected && st?.via !== 'env' && <button className="btn ghost small" type="button" disabled={busy} onClick={() => confirm('Stop syncing TradeLocker? Trades already in your journal stay there.') && run({ action: 'disconnect' })}>Disconnect</button>}
      </div>
      {connected && st?.accounts.length ? <p className="small muted">{st.accounts.map((a) => `${a.label} (${a.currency})`).join(' · ')}</p> : null}
      {connected && st?.msg && <p className="small muted">{st.msg}</p>}
      {showForm && (
        <form
          className="cluster"
          style={{ alignItems: 'flex-end' }}
          onSubmit={(e) => { e.preventDefault(); run({ action: 'connect', ...f, tzOffsetMin: tzOffsetMin() }, () => setF((x) => ({ ...x, password: '' }))) }}
        >
          <div className="field">
            Account type
            <Seg label="Account type" value={f.env} onChange={(env) => setF((x) => ({ ...x, env }))} options={[['demo', 'Demo (paper)'], ['live', 'Live']]} />
          </div>
          <label className="field" style={{ minWidth: 200 }}>
            Email
            <input type="email" value={f.email} onChange={(e) => setF((x) => ({ ...x, email: e.target.value }))} autoComplete="off" spellCheck={false} required />
          </label>
          <label className="field" style={{ minWidth: 180 }}>
            Password
            <input type="password" value={f.password} onChange={(e) => setF((x) => ({ ...x, password: e.target.value }))} autoComplete="off" required />
          </label>
          <label className="field" style={{ minWidth: 160 }}>
            Server
            <input value={f.server} onChange={(e) => setF((x) => ({ ...x, server: e.target.value }))} placeholder="as on the sign-in page" autoComplete="off" spellCheck={false} required />
          </label>
          <button className="btn primary small" type="submit" disabled={busy}>{busy ? 'Checking…' : 'Connect'}</button>
        </form>
      )}
      <p className="tiny faint prose">
        Trillion reads your TradeLocker accounts every hour and adds each closed position to My trading, tagged with its account. It only reads: it never places, changes or closes an order.
        Your password is used once to sign in and is not kept; Trillion stores only TradeLocker's session tokens, on your site. P&amp;L is worked out from the fills and lot size, before commission and swap.
        The server name is the one you pick on TradeLocker's sign-in page.
      </p>
      {msg && (msg.bad ? <Notice bad>{msg.text}</Notice> : <p className="small muted" role="status">{msg.text}</p>)}
      <h3 style={{ marginTop: 8 }}>Tradovate (prop evaluation)</h3>
      <p className="small muted prose">
        Tradovate does not give prop or evaluation accounts API access, so there is nothing to connect here. Download the Orders report from Tradovate as a CSV and use <strong>Import</strong> on the My trading page. Re-importing is safe and keeps your tags and notes.
      </p>
    </div>
  )
}

import { useCallback, useEffect, useMemo, useState } from 'react'
import { equityOf } from '../../meme/core'
import { COSTS, sellFill } from '../../meme/sim'
import { statsFor, verdictFor } from '../../meme/stats'
import { STRATEGIES, STRATEGY_IDS } from '../../meme/strategies'
import type { Agent, LogLine, MemeState, MemeStrategyId, MemeTrade } from '../../meme/types'
import { Notice, Skeleton } from '../bits'
import { LineChart, type Line } from '../Chart'
import { useNow } from '../data'
import { ago, fmtPct, fmtSigned, fmtUsd, stamp, tone } from '../format'

interface Payload {
  now: number
  state: MemeState
  trades: MemeTrade[]
}

function useMeme() {
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/meme', { cache: 'no-store' })
      const j = await r.json()
      if (!r.ok || j.error) throw new Error(j.error ?? `Server responded ${r.status}`)
      setData(j)
      setError('')
      // If the schedule has missed cycles, ask the server to run one.
      if (j.state.lastTickAt && j.now - j.state.lastTickAt > 11 * 60_000) fetch('/api/meme', { method: 'POST', body: JSON.stringify({ action: 'kick' }) }).catch(() => {})
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])
  useEffect(() => {
    load()
    const id = setInterval(load, 30_000)
    return () => clearInterval(id)
  }, [load])
  return { data, error, refresh: load }
}

const AGENTS: { id: Agent; name: string; job: string }[] = [
  { id: 'scanner', name: 'Scanner', job: 'Reads trending, busiest and newly boosted Solana pools' },
  { id: 'rug', name: 'Rug check', job: 'Mint and freeze authority, taxes, unlocked liquidity, fake depth' },
  { id: 'sizer', name: 'Sizer', job: '15% of available cash, never more than 1% of the pool' },
  { id: 'executor', name: 'Executor', job: 'Paper buys and sells with impact, delay and fees' },
  { id: 'logger', name: 'Logger', job: 'Records the reason for every decision' },
  { id: 'equity', name: 'Equity', job: 'Values each account at what it would really sell for' },
]

const FLOW = ['Scan', 'Rug check', 'Buy', 'Sell', 'Log'] as const

const priceFmt = (x: number) => (x >= 1 ? x.toFixed(4) : x.toPrecision(3))

export function Meme() {
  const { data, error, refresh } = useMeme()
  const now = useNow(15_000)
  const [pin, setPin] = useState('')
  const [msg, setMsg] = useState('')

  const byStrategy = useMemo(() => {
    const out = {} as Record<MemeStrategyId, MemeTrade[]>
    for (const id of STRATEGY_IDS) out[id] = (data?.trades ?? []).filter((t) => t.strategy === id)
    return out
  }, [data])
  const lines = useMemo<Line[]>(
    () => (data ? STRATEGY_IDS.map((id) => ({ name: STRATEGIES[id].name, kind: id === 'early' ? 'primary' : id === 'random' ? 'baseline' : 'secondary', points: data.state.accounts[id].curve })) : []),
    [data],
  )

  if (!data) {
    return (
      <div className="page">
        <div className="page-head"><div><h1>Meme bot</h1></div></div>
        {error ? <Notice bad>{error}. The meme bot runs on the server; this screen only reads it.</Notice> : <Skeleton rows={6} />}
      </div>
    )
  }

  const s = data.state
  const stalled = s.lastTickAt > 0 && data.now - s.lastTickAt > 11 * 60_000
  const status = s.lastTickAt === 0 ? { cls: 'warn', text: 'Starting' } : stalled ? { cls: 'bad', text: 'Stalled' } : { cls: 'ok', text: 'Running' }
  const open = STRATEGY_IDS.flatMap((id) => s.accounts[id].positions)
  const last = s.last
  const counts = [last?.scanned ?? 0, last?.checked ?? 0, last?.entered ?? 0, last?.exited ?? 0, s.totals.logged]
  const solPct = s.sol ? s.sol.now / s.sol.start - 1 : null
  const recent = [...s.log].reverse().slice(0, 40)

  const reset = async () => {
    setMsg('')
    try {
      const r = await fetch('/api/meme', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'reset', pin }) })
      const j = await r.json()
      setMsg(j.ok ? 'Started over with $1,000 in each account.' : `Not reset: ${j.reason}.`)
      refresh()
    } catch {
      setMsg('Could not reach the server.')
    }
  }

  return (
    <div className="page meme">
      <div className="page-head">
        <div>
          <h1>Meme bot</h1>
          <p>Paper-trades Solana meme coins through six agents, every 5 minutes, with $1,000 of simulated money per strategy. Nothing here is a real order.</p>
        </div>
        <span className="cluster">
          <span className="small faint">{s.lastTickAt ? `last cycle ${ago(s.lastTickAt, now)}` : 'first cycle pending'}</span>
          <span className={`tag ${status.cls}`}><i className={`dot${status.cls === 'ok' ? ' live' : ''}`} />{status.text}</span>
        </span>
      </div>

      {stalled && <Notice bad>No cycle for {Math.round((data.now - s.lastTickAt) / 60_000)} minutes. The app has asked the server to run one.</Notice>}

      <section className="plate reveal flowplate" aria-label="Last cycle">
        <ol className="flow">
          {FLOW.map((f, i) => (
            <li key={f}>
              <span className="flow-n num">{counts[i]}</span>
              <span className="flow-l">{f}</span>
            </li>
          ))}
        </ol>
        <p className="small muted">
          Last cycle: {last ? `${last.scanned} pools read, ${last.passed} liquid enough, ${last.checked} rug-checked (${last.blocked} blocked), ${last.entered} bought, ${last.exited} sold, in ${(last.ms / 1000).toFixed(1)}s` : 'waiting for the first one'}
          {last?.errors.length ? <span className="tiny faint" style={{ display: 'block' }}>Feed trouble: {last.errors.join('; ')}</span> : null}
        </p>
      </section>

      <section className="section reveal">
        <div className="section-head"><h2>Is it profitable?</h2><span className="small faint">running since {stamp(s.startedAt)}</span></div>
        <div className="verdicts">
          {STRATEGY_IDS.map((id) => {
            const a = s.accounts[id]
            const ts = byStrategy[id]
            const st = statsFor(ts, a.curve)
            const v = verdictFor(id, st, ts, id === 'random' ? null : byStrategy.random)
            const eq = equityOf(a)
            return (
              <article key={id} className={`plate verdict-card${id === 'early' ? ' lead' : ''}`}>
                <header>
                  <h3>{STRATEGIES[id].name}</h3>
                  <span className={`num ${tone(eq - a.start)}`}>{fmtUsd(eq)}</span>
                </header>
                <p className={`vhead v-${v.tone}`}>{v.head}</p>
                <p className="small muted">{v.line}</p>
                <dl className="mini">
                  <div><dt>Trades</dt><dd className="num">{st.n}</dd></div>
                  <div><dt>Won</dt><dd className="num">{st.n ? `${Math.round(st.winRate * 100)}%` : '—'}</dd></div>
                  <div><dt>Avg trade</dt><dd className={`num ${tone(st.avgPct)}`}>{st.n ? fmtPct(st.avgPct * 100, 1) : '—'}</dd></div>
                  <div><dt>Costs paid</dt><dd className="num">{fmtUsd(st.friction)}</dd></div>
                  <div><dt>Rugs hit</dt><dd className="num">{st.rugs}</dd></div>
                  <div><dt>Worst dip</dt><dd className="num">{st.maxDrawdown ? fmtPct(-st.maxDrawdown * 100, 1) : '—'}</dd></div>
                </dl>
                <p className="tiny faint">{STRATEGIES[id].about}</p>
              </article>
            )
          })}
        </div>
        <p className="small muted">
          {solPct === null ? 'Holding SOL instead will show here after the first cycle.' : <>Holding SOL instead over the same time: <span className={`num ${tone(solPct)}`}>{fmtPct(solPct * 100, 1)}</span>.</>} A strategy is only called profitable once the whole likely range of its average trade is above zero after costs, over at least 100 trades, and it beats the random baseline.
        </p>
        {lines.some((l) => l.points.length > 2) && <LineChart lines={lines} height={240} />}
      </section>

      <section className="section reveal">
        <div className="section-head"><h2>Agents</h2><span className="small faint">{s.totals.logged} decisions logged</span></div>
        <div className="agents">
          {AGENTS.map((g, i) => {
            // The logger's latest line is simply the newest decision it recorded.
            const line = g.id === 'logger' ? s.log[s.log.length - 1] : s.latest[g.id]
            const stat = { scanner: `${s.totals.scanned.toLocaleString()} pools read`, rug: `${s.totals.blocked} of ${s.totals.checked} blocked`, sizer: '15% of cash', executor: `${open.length} open`, logger: `#${s.totals.logged}`, equity: fmtUsd(STRATEGY_IDS.reduce((n, id) => n + equityOf(s.accounts[id]), 0)) }[g.id]
            return (
              <article key={g.id} className="plate agent" style={{ ['--i' as string]: i }}>
                <header>
                  <span className="agent-mark" aria-hidden="true" />
                  <h3>{g.name}</h3>
                  <span className="tag">{stat}</span>
                </header>
                <p className="tiny faint">{g.job}</p>
                <p className="small">{line ? line.msg : 'Waiting for the first cycle.'}</p>
                {line && <p className="tiny faint">{ago(line.t, now)}</p>}
              </article>
            )
          })}
        </div>
      </section>

      <section className="section reveal">
        <div className="section-head"><h2>Open now</h2></div>
        {open.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Token</th><th>Strategy</th><th className="r">Paid</th><th className="r">Now</th><th className="r">If sold now</th><th className="r">Stop</th><th>Held</th></tr></thead>
              <tbody>
                {open.map((p) => {
                  const pnl = sellFill(p.lastPx, p.qty, p.lastLiq) - p.costUsd
                  return (
                    <tr key={p.id}>
                      <td style={{ fontWeight: 560 }}>${p.symbol}<span className="tiny faint" style={{ display: 'block' }}>{p.reason}</span></td>
                      <td>{STRATEGIES[p.strategy].name}</td>
                      <td className="num r">{fmtUsd(p.costUsd)}</td>
                      <td className="num r">{priceFmt(p.lastPx)}</td>
                      <td className={`num r ${tone(pnl)}`}>{fmtSigned(pnl)}</td>
                      <td className="num r">{priceFmt(p.stopPx)}</td>
                      <td className="small">{ago(p.openedAt, now)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty panel"><strong>Flat.</strong>Early breakout waits for trading to surge before the price moves. Most cycles find nothing worth buying, and that is the filter working.</div>
        )}
      </section>

      <section className="section reveal">
        <div className="section-head"><h2>Trade log</h2><span className="small faint">latest {Math.min(20, data.trades.length)} of {data.trades.length} closed</span></div>
        {data.trades.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Closed</th><th>Token</th><th>Strategy</th><th>Why in, why out</th><th className="r">Result</th></tr></thead>
              <tbody>
                {[...data.trades].reverse().slice(0, 20).map((t) => (
                  <tr key={t.id}>
                    <td className="small">{stamp(t.closedAt)}</td>
                    <td style={{ fontWeight: 560 }}>${t.symbol}</td>
                    <td className="small">{STRATEGIES[t.strategy].name}</td>
                    <td className="small">{t.reason}<span className="tiny faint" style={{ display: 'block' }}>{t.exitReason} · costs {fmtUsd(t.frictionUsd)}</span></td>
                    <td className={`num r ${tone(t.pnl)}`}>{fmtSigned(t.pnl)}<span className="tiny" style={{ display: 'block' }}>{fmtPct(t.pct * 100, 1)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty panel"><strong>No closed trades yet.</strong>Every exit lands here with the reason it was bought and the reason it was sold.</div>
        )}
      </section>

      <section className="section reveal">
        <div className="section-head"><h2>Decisions</h2></div>
        {recent.length ? (
          <ul className="list decisions">
            {recent.map((l: LogLine, i) => (
              <li key={i} className="row">
                <span className="tag">{AGENTS.find((g) => g.id === l.agent)?.name}</span>
                <span className="grow small">{l.strategy ? <strong>{STRATEGIES[l.strategy].name}: </strong> : null}{l.msg}</span>
                <span className="tiny faint">{ago(l.t, now)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty panel"><strong>Nothing decided yet.</strong>Rug checks, sizing, buys and sells will appear here.</div>
        )}
      </section>

      <section className="section reveal">
        <details className="panel prose small">
          <summary>How the paper fills are worked out</summary>
          <p>Paper results flatter meme trading, so every fill is made worse the way a real one would be: the pool's {(COSTS.swapFee * 100).toFixed(2)}% swap fee each way, {(COSTS.delay * 100).toFixed(0)}% lost to the price moving and bots front-running each way, ${COSTS.networkUsd.toFixed(2)} network fee per swap, and price impact from the pool's actual depth. Stops and targets are checked on 1-minute candles assuming the worst inside each candle. If a pool's liquidity is pulled, the sale happens into what is left; if the pool vanishes, the position is written off at zero.</p>
          <p>What paper cannot show: tokens that let you buy but block selling after launch, being far slower than snipers, and how you would feel holding through a 40% candle. Treat a good paper record as permission to test with very small money, not as proof.</p>
        </details>
        <details className="panel small" style={{ marginTop: 12 }}>
          <summary>Start over</summary>
          <p className="muted">Clears all three accounts and the trade log, and starts again at $1,000 each.</p>
          <form className="ask" style={{ maxWidth: 420 }} onSubmit={(e) => (e.preventDefault(), reset())}>
            <input type="password" inputMode="numeric" autoComplete="off" placeholder="PIN" aria-label="PIN" value={pin} onChange={(e) => setPin(e.target.value)} />
            <button className="btn" type="submit" disabled={!pin}>Reset paper accounts</button>
          </form>
          {msg && <p className="small muted" role="status">{msg}</p>}
        </details>
      </section>
    </div>
  )
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { equityOf, RULES, underRules } from '../../meme/core'
import { COSTS } from '../../meme/sim'
import { ENOUGH, statsFor, verdictFor } from '../../meme/stats'
import { bestPools, STRATEGIES, STRATEGY_IDS } from '../../meme/strategies'
import type { Agent, BoardItem, MemeState, MemeStrategyId, MemeTrade } from '../../meme/types'
import { Notice, Skeleton } from '../bits'
import { LineChart, type Line } from '../Chart'
import { useNow } from '../data'
import { MemeMissed } from '../MemeMissed'
import { MemeRadar } from '../MemeRadar'
import { ClosedTrades, OpenNow } from '../MemeTrades'
import { haptic } from '../native'
import { Orb } from '../Orb'
import { ago, fmtPct, fmtUsd, stamp, tone } from '../format'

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

/**
 * Fresh prices for the radar and open positions, read by this browser straight from DexScreener every
 * 30 seconds while the screen is visible. It is only a view: the bot itself decides once per cycle.
 */
function useLive(state: MemeState | undefined) {
  const [live, setLive] = useState<{ at: number; pools: ReturnType<typeof bestPools>; quotes: Map<string, { px: number; liq: number }> }>({ at: 0, pools: new Map(), quotes: new Map() })
  const mints = useMemo(() => {
    const held = STRATEGY_IDS.flatMap((id) => state?.accounts[id].positions.map((p) => p.mint) ?? [])
    return [...new Set([...held, ...(state?.board ?? []).map((c) => c.mint)])].join(',')
  }, [state])
  useEffect(() => {
    if (!mints) return
    let on = true
    const load = async () => {
      if (document.hidden) return
      const all = mints.split(',')
      const groups = Array.from({ length: Math.ceil(all.length / 30) }, (_, i) => all.slice(i * 30, i * 30 + 30))
      try {
        const pairs: any[] = (await Promise.all(groups.map((g) => fetch(`https://api.dexscreener.com/tokens/v1/solana/${g.join(',')}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))))).flat()
        if (!on) return
        const quotes = new Map<string, { px: number; liq: number }>()
        for (const p of pairs) if (Number(p?.priceUsd) > 0) quotes.set(p.pairAddress, { px: Number(p.priceUsd), liq: Number(p.liquidity?.usd ?? 0) })
        setLive({ at: Date.now(), pools: bestPools(pairs, Date.now()), quotes })
      } catch {
        // Keep the last prices; the tag shows how old they are.
      }
    }
    load()
    const id = setInterval(load, 30_000)
    document.addEventListener('visibilitychange', load)
    return () => {
      on = false
      clearInterval(id)
      document.removeEventListener('visibilitychange', load)
    }
  }, [mints])
  return live
}

/** The schedule runs 2 minutes past every 5-minute mark. */
const nextCycle = (now: number) => Math.ceil((now - 2 * 60_000 + 1) / 300_000) * 300_000 + 2 * 60_000

/** The avatar counts down to the next cycle, and thinks while one is due. */
function Pulse({ last, refresh }: { last: number; refresh: () => void }) {
  const now = useNow(1000)
  const left = Math.max(0, nextCycle(now) - now)
  const due = nextCycle(now) - 300_000
  // A cycle was due and its result has not arrived yet: look for it instead of waiting for the usual refresh.
  const waiting = last > 0 && last < due && now - due < 90_000
  const tried = useRef(0)
  useEffect(() => {
    if (waiting && now - due > 8000 && now - tried.current > 10_000) {
      tried.current = now
      refresh()
    }
  }, [waiting, now, due, refresh])
  const m = Math.floor(left / 60_000)
  const sec = Math.floor((left % 60_000) / 1000)
  return (
    <div className="pulse">
      <span className="pulse-orb"><Orb state={waiting || left < 5000 ? 'thinking' : 'idle'} /></span>
      <div>
        <p className="tiny muted">{waiting ? 'Scanning now' : 'Next scan in'}</p>
        <p className="pulse-t num">{waiting ? '0:00' : `${m}:${String(sec).padStart(2, '0')}`}</p>
        <span className="pulse-bar" aria-hidden="true"><i style={{ transform: `scaleX(${waiting ? 1 : 1 - left / 300_000})` }} /></span>
      </div>
    </div>
  )
}

const SIZE = `${Math.round(RULES.sizeFrac * 100)}%`

const AGENTS: { id: Agent; name: string; job: string }[] = [
  { id: 'scanner', name: 'Scanner', job: 'Finds tokens worth a look' },
  { id: 'rug', name: 'Rug check', job: 'Blocks the traps' },
  { id: 'sizer', name: 'Sizer', job: `${SIZE} of available cash` },
  { id: 'executor', name: 'Executor', job: 'Buys and sells on paper' },
  { id: 'logger', name: 'Logger', job: 'Keeps every reason' },
  { id: 'equity', name: 'Equity', job: 'Values the accounts' },
]

export function Meme() {
  const { data, error, refresh } = useMeme()
  const now = useNow(15_000)
  const live = useLive(data?.state)
  const [pin, setPin] = useState('')
  const [msg, setMsg] = useState('')
  const [agent, setAgent] = useState<Agent>('logger')
  const [which, setWhich] = useState<'all' | MemeStrategyId>('all')

  const byStrategy = useMemo(() => {
    const out = {} as Record<MemeStrategyId, MemeTrade[]>
    for (const id of STRATEGY_IDS) out[id] = (data ? underRules(data.state, data.trades) : []).filter((t) => t.strategy === id)
    return out
  }, [data])
  const lines = useMemo<Line[]>(
    () => (data ? STRATEGY_IDS.map((id) => ({ name: STRATEGIES[id].name, kind: id === 'early' ? 'primary' : id === 'random' ? 'baseline' : 'secondary', points: data.state.accounts[id].curve })) : []),
    [data],
  )
  const lastTick = data?.state.lastTickAt ?? 0
  // Fresh prices over the last cycle's board; how far each token got stays as the bot decided it.
  const board = useMemo<BoardItem[]>(() => {
    const b = data?.state.board ?? []
    return live.at > lastTick ? b.map((c) => ({ ...c, ...live.pools.get(c.mint) })) : b
  }, [data, live, lastTick])
  const open = useMemo(() => (data ? STRATEGY_IDS.flatMap((id) => data.state.accounts[id].positions) : []), [data])
  const held = useMemo(() => new Set(open.map((p) => p.mint)), [open])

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
  const solPct = s.sol ? s.sol.now / s.sol.start - 1 : null
  const own = agent === 'rug' || agent === 'sizer' || agent === 'executor'
  const recent = s.log.filter((l) => !own || l.agent === agent).slice(-(own ? 30 : 40)).reverse()
  const agentNow = AGENTS.find((g) => g.id === agent)!
  const latest = agent === 'logger' ? s.log[s.log.length - 1] : s.latest[agent]
  const agentStat: Record<Agent, string> = {
    scanner: `${s.totals.scanned.toLocaleString()} read`,
    rug: `${s.totals.blocked} of ${s.totals.checked} blocked`,
    sizer: `${SIZE} of cash`,
    executor: `${open.length} open`,
    logger: `${s.totals.logged} logged`,
    equity: fmtUsd(STRATEGY_IDS.reduce((n, id) => n + equityOf(s.accounts[id], s.sol?.now), 0), 0),
  }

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
          <p>Paper-trades Solana meme coins every 5 minutes, with $1,000 of simulated money per strategy. Nothing here is a real order.</p>
        </div>
        <Pulse last={s.lastTickAt} refresh={refresh} />
      </div>

      {stalled && <Notice bad>No cycle for {Math.round((data.now - s.lastTickAt) / 60_000)} minutes. The app has asked the server to run one.</Notice>}
      {s.last?.errors.length ? <p className="tiny faint">Feed trouble last cycle: {s.last.errors.join('; ')}</p> : null}

      <MemeRadar board={board} at={s.lastTickAt} liveAt={live.at} held={held} now={now} />

      <section className="section reveal">
        <div className="section-head"><h2>Open now</h2></div>
        <OpenNow open={open} quotes={live.quotes} sol={s.sol?.now} now={now} />
      </section>

      <section className="section reveal">
        <div className="section-head"><h2>Is it profitable?</h2><span className="small faint">running since {stamp(s.startedAt)}</span></div>
        <div className="verdicts">
          {STRATEGY_IDS.map((id) => {
            const a = s.accounts[id]
            const ts = byStrategy[id]
            const st = statsFor(ts, a.curve)
            const v = verdictFor(id, st, ts, id === 'random' ? null : byStrategy.random)
            const eq = equityOf(a, s.sol?.now)
            return (
              <article key={id} className={`plate verdict-card${id === 'early' ? ' lead' : ''}`}>
                <header>
                  <h3>{STRATEGIES[id].name}</h3>
                  <span className={`num ${tone(eq - a.start)}`}>{fmtUsd(eq)}</span>
                </header>
                <p className={`vhead v-${v.tone}`}>{v.head}</p>
                <span className="proof" role="img" aria-label={`${st.n} of ${ENOUGH} trades`}><i style={{ transform: `scaleX(${Math.min(1, st.n / ENOUGH)})` }} /></span>
                <p className="small muted">{v.line}</p>
                <dl className="mini">
                  <div><dt>Won</dt><dd className="num">{st.n ? `${Math.round(st.winRate * 100)}%` : '—'}</dd></div>
                  <div><dt>Avg trade</dt><dd className={`num ${tone(st.avgPct)}`}>{st.n ? fmtPct(st.avgPct * 100, 1) : '—'}</dd></div>
                  <div><dt>Worst dip</dt><dd className="num">{st.maxDrawdown ? fmtPct(-st.maxDrawdown * 100, 1) : '—'}</dd></div>
                </dl>
                <details className="more small">
                  <summary>How it trades</summary>
                  <p className="muted">{STRATEGIES[id].about}</p>
                  <p className="muted">Costs paid so far <span className="num">{fmtUsd(st.friction)}</span>, rugs hit <span className="num">{st.rugs}</span>.</p>
                </details>
              </article>
            )
          })}
        </div>
        {s.rules && s.rules.at > s.startedAt && (
          <p className="small muted">The rules changed on {stamp(s.rules.at)}: tokens must be at least two days old, pump.fun coins pay their real fees, and each trade is {SIZE} of available cash. Trade counts and averages start from there. The balances and the worst dip carry on from before.</p>
        )}
        {lines.some((l) => l.points.length > 2) && <LineChart lines={lines} height={240} />}
        <p className="small muted">
          {solPct === null ? 'Holding SOL instead will show here after the first cycle.' : <>Holding SOL instead over the same time: <span className={`num ${tone(solPct)}`}>{fmtPct(solPct * 100, 1)}</span>.</>} A strategy is only called profitable once the whole likely range of its average trade is above zero after costs, over at least {ENOUGH} trades, and it beats the random baseline.
        </p>
      </section>

      <section className="section reveal">
        <MemeMissed tick={s.lastTickAt} />
      </section>

      <section className="section reveal">
        <ClosedTrades trades={data.trades} which={which} setWhich={setWhich} />
      </section>

      <section className="section reveal">
        <div className="section-head"><h2>The six agents</h2><span className="small faint">Tap one to see its work</span></div>
        <div className="crew" role="group" aria-label="Agents">
          {AGENTS.map((g, i) => (
            <button key={g.id} type="button" className="crew-b" aria-pressed={agent === g.id} style={{ ['--i' as string]: i }} onClick={() => (haptic(6), setAgent(g.id))}>
              <span className="agent-mark" aria-hidden="true" />
              <strong>{g.name}</strong>
              <span className="tiny muted num">{agentStat[g.id]}</span>
            </button>
          ))}
        </div>
        <div className="plate crew-out" key={agent}>
          <p className="small"><strong>{agentNow.job}.</strong> {latest ? <>{latest.msg} <span className="faint">{ago(latest.t, now)}</span></> : 'Waiting for the first cycle.'}</p>
          {agent !== 'scanner' && agent !== 'equity' && (recent.length ? (
            <ul className="list decisions">
              {recent.map((l, i) => (
                <li key={`${l.t}-${i}`} className="row">
                  {!own && <span className="tag">{AGENTS.find((g) => g.id === l.agent)?.name}</span>}
                  <span className="grow small">{l.strategy ? <strong>{STRATEGIES[l.strategy].name}: </strong> : null}{l.msg}</span>
                  <span className="tiny faint">{ago(l.t, now)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="small muted">Nothing decided yet.</p>)}
        </div>
      </section>

      <section className="section reveal">
        <details className="panel prose small">
          <summary>How the paper fills are worked out</summary>
          <p>Paper results flatter meme trading, so every fill is made worse the way a real one would be: the pool's own swap fee each way (about 1% on small pump.fun coins, falling to 0.3% as a coin grows, and {(COSTS.swapFee * 100).toFixed(1)}% elsewhere), {(COSTS.delay * 100).toFixed(0)}% lost to the price moving and bots front-running each way, ${COSTS.networkUsd.toFixed(2)} network fee per swap, and price impact from the pool's actual depth. Stops and targets are checked on 1-minute candles assuming the worst inside each candle. If a pool's liquidity is pulled, the sale happens into what is left; if the pool vanishes, the position is written off at zero.</p>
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

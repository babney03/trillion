import { useEffect, useMemo, useState } from 'react'
import type { Candle } from '../engine/types'
import { sellCosts } from '../meme/core'
import { sellFill } from '../meme/sim'
import { STRATEGIES, STRATEGY_IDS } from '../meme/strategies'
import type { MemeStrategyId, MemeTrade, Position, Seen } from '../meme/types'
import { Notice, Seg, Skeleton } from './bits'
import { CandleChart, type BarMark, type PriceLine } from './Chart'
import { ago, fmtPct, fmtSigned, fmtUsd, stamp, tone } from './format'
import { IconChevron } from './icons'

const MIN = 60_000
/** Enough decimals to show four figures of a price like 0.0009195. */
const decimalsFor = (x: number) => Math.min(12, Math.max(2, 3 - Math.floor(Math.log10(Math.max(x, 1e-11)))))
const price = (x: number) => (x >= 1 ? x.toFixed(3) : x.toPrecision(3))

/** What the bot could see when it bought, in one line. */
function saw(s: Seen): string {
  const x = s.hype?.x === 'account' ? 'has an X account' : s.hype?.x === 'post' ? 'its X link is a single post' : s.hype?.x === 'other' ? 'its X link is not an account' : 'no X link'
  return `${(s.ageMin / 1440).toFixed(1)} days old, ${fmtUsd(s.liqUsd, 0)} liquidity, rug risk ${s.rug} of 100, ${+(s.fee * 100).toFixed(3)}% pool fee, ${x}, ${s.hype?.boosts ? `${s.hype.boosts} paid boosts` : 'no paid promotion'}`
}

const cache = new Map<string, Promise<Candle[]>>()
/** 1-minute candles straight from GeckoTerminal, around the stretch that was held. */
function bars(pair: string, from: number, to: number): Promise<Candle[]> {
  // Asked once a minute at most for a position still open.
  const end = Math.ceil(to / MIN) * MIN
  const key = `${pair}|${from}|${end}`
  let p = cache.get(key)
  if (!p) {
    const n = Math.min(400, Math.ceil((end - from) / MIN) + 45)
    p = fetch(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${encodeURIComponent(pair)}/ohlcv/minute?aggregate=1&limit=${n}&currency=usd&before_timestamp=${Math.round(end / 1000)}`)
      .then((r) => {
        if (!r.ok) throw new Error(r.status === 429 ? 'The free chart feed is busy. Close this and try again in a minute.' : `The chart feed responded ${r.status}.`)
        return r.json()
      })
      .then((d) =>
        ((d?.data?.attributes?.ohlcv_list ?? []) as number[][])
          .map(([t, o, h, l, c, v]) => ({ t: t * 1000, o, h, l, c, v }))
          .filter((b) => [b.o, b.h, b.l, b.c].every((x) => Number.isFinite(x) && x > 0))
          .sort((a, b) => a.t - b.t),
      )
    p.catch(() => cache.delete(key))
    cache.set(key, p)
  }
  return p
}

export function HeldChart({ pair, symbol, from, to, entry, exit, stop, target, watched = false }: { pair: string; symbol: string; from: number; to: number; entry?: number; exit?: number; stop?: number; target?: number | null; /** Only followed, never bought. */ watched?: boolean }) {
  const [got, setGot] = useState<{ candles?: Candle[]; error?: string }>({})
  const end = Math.floor(to / MIN)
  useEffect(() => {
    let on = true
    bars(pair, from, end * MIN + (exit === undefined && !watched ? 0 : 15 * MIN)).then(
      (candles) => on && setGot({ candles }),
      (e) => on && setGot((g) => (g.candles ? g : { error: e instanceof Error ? e.message : String(e) })),
    )
    return () => {
      on = false
    }
  }, [pair, from, end, exit])
  const view = useMemo(() => {
    const cs = got.candles
    if (!cs?.length) return null
    // Quiet tokens skip minutes, so marks go on the last bar at or before the moment.
    const bar = (t: number) => ([...cs].reverse().find((b) => b.t <= t) ?? cs[0]).t
    const lines: PriceLine[] = []
    if (entry) lines.push({ price: entry, label: watched ? 'Seen' : 'Bought', kind: 'entry' })
    if (exit) lines.push({ price: exit, label: 'Sold', kind: 'exit' })
    if (stop) lines.push({ price: stop, label: 'Stop', kind: 'stop' })
    if (target) lines.push({ price: target, label: 'Target', kind: 'target' })
    const marks: BarMark[] = [{ t: bar(from), kind: 'buy', text: watched ? 'Seen' : 'Buy' }]
    if (exit !== undefined) marks.push({ t: bar(to), kind: 'exit', text: 'Out' })
    return { cs, lines, marks, d: decimalsFor(cs[cs.length - 1].c), focus: [bar(from), bar(to)] as [number, number] }
  }, [got.candles, entry, exit, stop, target, from, end]) // eslint-disable-line react-hooks/exhaustive-deps
  if (got.error) return <Notice bad>{got.error}</Notice>
  if (!got.candles) return <Skeleton rows={1} height={240} />
  if (!view) return <p className="small muted">The feed has no candles for this stretch.</p>
  return <CandleChart candles={view.cs} decimals={view.d} lines={view.lines} marks={view.marks} focus={view.focus} height={240} past={watched || exit !== undefined} label={`1-minute chart of ${symbol} ${watched ? 'after the bot passed on it' : 'while it was held'}`} />
}

/** An open position as a track from its stop to its target, with the price moving along it. */
function OpenCard({ p, px, liq, sol, now }: { p: Position; px: number; liq: number; sol?: number; now: number }) {
  const [open, setOpen] = useState(false)
  const rule = STRATEGIES[p.strategy].exits
  // Momentum has no target, so its track runs to a little past the best price so far.
  const top = p.targetPx ?? Math.max(p.peakPx * 1.05, p.signalPx * (1 + rule.trailArm + 0.05))
  const low = Math.min(p.stopPx, p.signalPx * (1 - rule.stop))
  const at = (x: number) => `${Math.min(100, Math.max(0, ((x - low) / (top - low)) * 100))}%`
  const pnl = sellFill(px, p.qty, liq, sellCosts(p, px, sol)) - p.costUsd
  const left = Math.max(0, Math.round(rule.maxHoldMin - (now - p.openedAt) / MIN))
  return (
    <article className="plate held-card">
      <button type="button" className="held-top" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>
          <strong>{p.symbol}</strong>
          <span className="tiny muted">{STRATEGIES[p.strategy].name}, bought {ago(p.openedAt, now)}</span>
        </span>
        <span className="r">
          <strong key={pnl.toFixed(2)} className={`num tick-in ${tone(pnl)}`}>{fmtSigned(pnl)}</strong>
          <span className="tiny muted">if sold now, after costs</span>
        </span>
        <IconChevron />
      </button>
      <div className="track" role="img" aria-label={`Price ${price(px)}, stop ${price(p.stopPx)}, ${p.targetPx ? `target ${price(p.targetPx)}` : 'no fixed target'}`}>
        <i className="danger" style={{ width: at(p.stopPx) }} />
        <i className={`span ${px >= p.signalPx ? 'gain' : 'loss'}`} style={{ left: at(Math.min(px, p.signalPx)), right: `calc(100% - ${at(Math.max(px, p.signalPx))})` }} />
        <i className="mark" style={{ left: at(p.signalPx) }} />
        <i className="now" style={{ left: at(px) }} />
      </div>
      <div className="track-l tiny muted">
        <span>{p.stopPx > p.signalPx * (1 - rule.stop) * 1.0001 ? 'Trailing stop' : 'Stop'} <span className="num">{fmtPct((p.stopPx / p.signalPx - 1) * 100, 1)}</span></span>
        <span>Price <span className={`num ${tone(px - p.signalPx)}`}>{fmtPct((px / p.signalPx - 1) * 100, 1)}</span></span>
        <span>{p.targetPx ? <>Target <span className="num">{fmtPct((p.targetPx / p.signalPx - 1) * 100, 0)}</span></> : 'No fixed target'}</span>
      </div>
      <p className="tiny muted">{left ? <>Out in <span className="num">{left}</span> min at the latest. </> : 'Time is up: it sells next cycle. '}{p.reason}.</p>
      {open && <HeldChart pair={p.pair} symbol={p.symbol} from={p.openedAt} to={now} entry={p.signalPx} stop={p.stopPx} target={p.targetPx} />}
    </article>
  )
}

export function OpenNow({ open, quotes, sol, now }: { open: Position[]; quotes: Map<string, { px: number; liq: number }>; /** SOL's price, which sets pump.fun's fee. */ sol?: number; now: number }) {
  if (!open.length) return <div className="empty panel"><strong>Flat.</strong>Nothing is held right now. The radar above shows what is closest.</div>
  return (
    <div className="held-grid">
      {open.map((p) => {
        const q = quotes.get(p.pair)
        return <OpenCard key={p.id} p={p} px={q?.px ?? p.lastPx} liq={q?.liq ?? p.lastLiq} sol={sol} now={now} />
      })}
    </div>
  )
}

type Which = 'all' | MemeStrategyId

export function ClosedTrades({ trades, which, setWhich }: { trades: MemeTrade[]; which: Which; setWhich: (w: Which) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const rows = useMemo(() => trades.filter((t) => which === 'all' || t.strategy === which).reverse(), [trades, which])
  const shown = rows.slice(0, more ? 100 : 12)
  const widest = Math.max(0.05, ...shown.map((t) => Math.abs(t.pct)))
  return (
    <>
      <div className="section-head">
        <h2>Closed trades</h2>
        <Seg value={which} onChange={setWhich} label="Strategy" options={[['all', 'All'], ...STRATEGY_IDS.map((id) => [id, { early: 'Early', momentum: 'Momentum', random: 'Random' }[id]] as [Which, string])]} />
      </div>
      {rows.length ? (
        <ul className="plate closed">
          {shown.map((t) => {
            const on = open === t.id
            return (
              <li key={t.id}>
                <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : t.id)}>
                  <span className="closed-n"><strong>{t.symbol}</strong><span className="tiny muted">{stamp(t.closedAt)}</span></span>
                  <span className="closed-w small muted">{t.exitReason}</span>
                  <span className="pbar" aria-hidden="true"><i className={t.pnl > 0 ? 'gain' : 'loss'} style={{ width: `${(Math.abs(t.pct) / widest) * 50}%` }} /></span>
                  <span className="r"><strong className={`num ${tone(t.pnl)}`}>{fmtSigned(t.pnl)}</strong><span className="tiny num muted">{fmtPct(t.pct * 100, 1)}</span></span>
                  <IconChevron />
                </button>
                {on && (
                  <div className="closed-more">
                    <dl>
                      <div><dt>Why it bought</dt><dd>{STRATEGIES[t.strategy].name}: {t.reason}.</dd></div>
                      {t.seen && <div><dt>What it saw</dt><dd>{saw(t.seen)}.</dd></div>}
                      <div><dt>Why it sold</dt><dd>{t.exitReason}.</dd></div>
                      <div><dt>Held</dt><dd><span className="num">{Math.round((t.closedAt - t.openedAt) / MIN)}</span> min</dd></div>
                      <div><dt>The money</dt><dd>Put in <span className="num">{fmtUsd(t.costUsd)}</span>, got back <span className="num">{fmtUsd(t.proceedsUsd)}</span>. Costs took <span className="num">{fmtUsd(t.frictionUsd)}</span>.</dd></div>
                    </dl>
                    {t.pair ? <HeldChart pair={t.pair} symbol={t.symbol} from={t.openedAt} to={t.closedAt} entry={t.signalPx} exit={t.exitPx || undefined} /> : <p className="small muted">No chart for this one: it closed before the bot kept what a chart needs.</p>}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="empty panel"><strong>{which === 'all' ? 'No closed trades yet.' : `${STRATEGIES[which].name} has not closed a trade yet.`}</strong>Every exit lands here with why it was bought and why it was sold.</div>
      )}
      {rows.length > 12 && <button type="button" className="chip more-btn" onClick={() => setMore(!more)}>{more ? 'Show fewer' : `Show ${Math.min(100, rows.length)} trades`}</button>}
    </>
  )
}

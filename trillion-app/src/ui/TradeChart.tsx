import { useEffect, useMemo, useState } from 'react'
import { hlCandles, MARKETS, type MarketId } from '../data/candles'
import type { Candle } from '../engine/types'
import { plannedRR, rMultiple, type JTrade } from '../journal/model'
import { FLAG_TEXT, type PlanTrade } from '../journal/plan'
import { barStart, chartMarket, chartWindow, fillOffset, heldMin, shifted, type ChartWindow } from '../journal/tradechart'
import { CandleChart, type BarMark, type PriceLine } from './Chart'
import { Notice, Skeleton } from './bits'
import { fmtR, fmtSigned, tone } from './format'
import { deviceZone } from './Plan'

/** Bars fetched this visit, so opening a trade again is instant. */
const cache = new Map<string, Promise<Candle[]>>()
function bars(coin: string, w: ChartWindow): Promise<Candle[]> {
  const k = `${coin}|${w.interval}|${w.start}|${w.end}`
  let p = cache.get(k)
  if (!p) {
    p = hlCandles(coin, w.interval, w.start, w.end).then((rows) =>
      rows.filter((b) => [b.o, b.h, b.l, b.c].every((x) => Number.isFinite(x) && x > 0)).sort((a, b) => a.t - b.t),
    )
    p.catch(() => cache.delete(k))
    cache.set(k, p)
  }
  return p
}

const BAR_NAME: Record<string, string> = { '1m': '1-minute', '5m': '5-minute', '15m': '15-minute', '1h': '1-hour', '4h': '4-hour' }
const px = (x: number, d: number) => x.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: d })
const hm = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

function Chart({ t, m, w }: { t: JTrade; m: MarketId; w: ChartWindow }) {
  const [got, setGot] = useState<{ candles?: Candle[]; error?: string }>({})
  useEffect(() => {
    let live = true
    setGot({})
    bars(MARKETS[m].hl, w).then(
      (candles) => live && setGot({ candles }),
      (e) => live && setGot({ error: e instanceof Error ? e.message : String(e) }),
    )
    return () => {
      live = false
    }
  }, [m, w])

  const d = m === 'BTC' ? 1 : 2
  const view = useMemo(() => {
    if (!got.candles?.length) return null
    const off = fillOffset(got.candles, w.tfMs, [{ t: w.entry, price: t.entry }, { t: w.exit, price: t.exit }])
    const candles = shifted(got.candles, off)
    const lines: PriceLine[] = []
    if (t.entry !== undefined) lines.push({ price: t.entry, label: 'Entry', kind: 'entry' })
    if (t.stop !== undefined) lines.push({ price: t.stop, label: 'Stop', kind: 'stop' })
    if (t.target !== undefined) lines.push({ price: t.target, label: 'Target', kind: 'target' })
    // The exit gets its own line only where it is not already drawn (a stop or target hit).
    if (t.exit !== undefined && ![t.entry, t.stop, t.target].includes(t.exit)) lines.push({ price: t.exit, label: 'Exit', kind: 'exit' })
    const marks: BarMark[] = []
    const eb = barStart(candles, w.tfMs, w.entry)
    if (eb !== null) marks.push({ t: eb, kind: t.side === 'long' ? 'buy' : 'sell', text: t.side === 'long' ? 'Buy' : 'Sell' })
    const xb = barStart(candles, w.tfMs, w.exit)
    if (xb !== null) marks.push({ t: xb, kind: 'exit', text: 'Exit' })
    return { candles, off, lines, marks }
  }, [got.candles, w, t])

  if (got.error) return <Notice bad>The chart could not load: {got.error}. Try again in a minute.</Notice>
  if (!got.candles) return <Skeleton rows={1} height={300} />
  if (!view) return <Notice>No prices came back for this time. The market may have been closed.</Notice>
  const name = MARKETS[m].name
  return (
    <figure className="tchart">
      <CandleChart
        candles={view.candles}
        decimals={d}
        lines={view.lines}
        marks={view.marks}
        focus={w.entry !== null ? [w.entry, w.exit ?? w.entry] : null}
        height={320}
        past
        label={`${t.market} ${t.side} on ${t.date}, ${BAR_NAME[w.interval]} bars`}
      />
      <figcaption className="tiny faint">
        {name} perp on Hyperliquid, {BAR_NAME[w.interval]} bars, your time.{' '}
        {view.off !== 0
          ? `Moved ${view.off > 0 ? 'up' : 'down'} ${px(Math.abs(view.off), d)} to line up with your fills: ${t.market} trades a little off the perp.`
          : 'Prices can sit a little off your broker’s.'}
        {w.entry === null && ' This trade has no entry time, so the chart shows its whole day.'}
      </figcaption>
    </figure>
  )
}

/** A trade opened from the journal: on a chart where Trillion has prices, with its numbers and the plan check. */
export function TradeDetail({ t, plan, onEdit, onClose }: { t: JTrade; plan?: PlanTrade; onEdit: () => void; onClose: () => void }) {
  const tz = deviceZone()
  const w = useMemo(() => chartWindow(t, tz, Date.now()), [t, tz])
  const m = chartMarket(t.market)
  const r = rMultiple(t)
  const rr = plannedRR(t)
  const held = heldMin(t, tz)
  const risk = t.entry !== undefined && t.stop !== undefined ? Math.abs(t.entry - t.stop) : null
  const facts: [string, string, string?][] = []
  if (t.entry !== undefined) facts.push(['Entry', `${px(t.entry, 2)}${t.time ? ` at ${hm(t.time)}` : ''}`])
  if (t.stop !== undefined) facts.push(['Stop', `${px(t.stop, 2)}${risk ? ` (${px(risk, 2)} away)` : ''}`])
  if (t.target !== undefined) facts.push(['Target', `${px(t.target, 2)}${rr !== undefined ? ` (${rr.toFixed(1)} to 1)` : ''}`])
  if (t.exit !== undefined) facts.push(['Exit', `${px(t.exit, 2)}${t.exitTime ? ` at ${hm(t.exitTime)}` : ''}`])
  if (held !== null) facts.push(['Held', held < 120 ? `${held} min` : `${(held / 60).toFixed(1)} hours`])
  if (t.size !== undefined) facts.push(['Size', `${t.size}`])
  if (r !== undefined) facts.push(['Result', fmtR(r), tone(r)])
  if (t.pnl !== undefined) facts.push(['P&L', fmtSigned(t.pnl, 0), tone(t.pnl)])

  return (
    <div className="tdetail" role="region" aria-label={`${t.market} ${t.side} on ${t.date}`}>
      {'problem' in w || !m ? (
        <p className="small muted">
          {'problem' in w && w.problem === 'old'
            ? 'This trade is older than the price history Trillion can fetch for a chart.'
            : 'problem' in w && w.problem === 'future'
              ? 'This trade is dated in the future, so there is no chart yet.'
              : `No chart for ${t.market}: Trillion has prices for the Nasdaq 100, S&P 500, gold, oil and bitcoin.`}
        </p>
      ) : (
        <Chart t={t} m={m} w={w} />
      )}
      <dl className="tfacts">
        {facts.map(([k, v, cls]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className={`num ${cls ?? ''}`}>{v}</dd>
          </div>
        ))}
      </dl>
      {plan && (
        <p className="small">
          <span className="muted">Trade {plan.n} of the session. </span>
          {plan.flags.length ? <span className="warn-text">{plan.flags.map((f) => FLAG_TEXT[f]).join(' · ')}.</span> : <span className="up">Inside your plan.</span>}
          {plan.sinceLossMin !== null && <span className="muted"> {Math.round(plan.sinceLossMin)} min after a loss.</span>}
        </p>
      )}
      {plan?.check && (
        <p className="small"><span className="muted">Your checklist: </span>“{plan.check.reason}”{plan.check.override ? <span className="muted"> Taken past the plan because: “{plan.check.override}”</span> : null}</p>
      )}
      {t.notes && <p className="small tnotes">{t.notes}</p>}
      <div className="cluster">
        <button className="btn ghost small" type="button" onClick={onEdit}>Edit trade</button>
        <button className="btn ghost small" type="button" onClick={onClose}>Close</button>
      </div>
    </div>
  )
}

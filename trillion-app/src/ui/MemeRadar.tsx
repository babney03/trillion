import { useEffect, useMemo, useRef, useState } from 'react'
import { earlyChecks, earlyScore, STRATEGIES, surge, ZONE } from '../meme/strategies'
import type { BoardItem, Stage } from '../meme/types'
import { ago, fmtPct, tone } from './format'
import { IconCheck, IconExternal, IconPlay } from './icons'
import { haptic } from './native'

const RANK: Record<Stage, number> = { scanned: 0, liquid: 1, shortlisted: 2, blocked: 2, passed: 3, bought: 4 }
const STEPS: { label: string; say: (n: number, all: number) => string }[] = [
  { label: 'Read', say: (n) => `${n} pools read: trending, busiest and newly promoted.` },
  { label: 'Liquid', say: (n, all) => `${n} of ${all} have enough liquidity, volume and age to get back out of.` },
  { label: 'Wanted', say: (n) => (n ? `${n} matched a strategy, or were the random baseline's pick.` : 'No strategy wanted any of them this cycle.') },
  { label: 'Rug check', say: (n) => (n ? `${n} came through the rug check clean.` : 'None left after the rug check.') },
  { label: 'Bought', say: (n) => (n ? `${n} bought with paper money.` : 'Nothing bought this cycle. Waiting is the right answer most of the time.') },
]

/** Early breakout's own order of preference: rules passed first, then the strength of the surge. */
const closeness = (c: BoardItem) => earlyChecks(c).filter((x) => x.ok).length * 100 + earlyScore(c)

/** Copycats share names, so the address says which one this is. */
const short = (mint: string) => `${mint.slice(0, 4)}…${mint.slice(-4)}`

const X0 = -10
const X1 = 15
const YMAX = 8
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

interface Dot {
  c: BoardItem
  x: number
  y: number
  r: number
}

export function MemeRadar({ board, at, liveAt, held, now }: { board: BoardItem[]; at: number; liveAt: number; held: Set<string>; now: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  const [picked, setPicked] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    if (!box.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!playing) return
    const id = setTimeout(() => (step >= STEPS.length - 1 ? (setPlaying(false), setStep(0)) : setStep(step + 1)), 1700)
    return () => clearTimeout(id)
  }, [playing, step])

  const h = w < 560 ? 320 : 440
  const pad = { l: 40, r: 14, t: 16, b: 44 }
  const px = (m5: number) => pad.l + ((clamp(m5, X0, X1) - X0) / (X1 - X0)) * (w - pad.l - pad.r)
  // Square-root scale: most tokens sit near their normal pace, so the quiet end needs the room.
  const py = (s: number) => h - pad.b - Math.sqrt(clamp(s, 0, YMAX) / YMAX) * (h - pad.t - pad.b)

  const dots = useMemo<Dot[]>(
    () => (w ? board.map((c) => ({ c, x: px(c.chg.m5), y: py(surge(c)), r: clamp(4 + Math.log10(Math.max(1, c.liqUsd / 10_000)) * 3, 4, 13) })).sort((a, b) => b.r - a.r) : []),
    [board, w, h], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const ranked = useMemo(() => [...board].sort((a, b) => closeness(b) - closeness(a)), [board])
  const counts = STEPS.map((_, i) => board.filter((c) => RANK[c.stage] >= i).length)
  const survives = (c: BoardItem) => RANK[c.stage] >= step
  const sel = board.find((c) => c.mint === picked) ?? ranked[0]

  // Name only what matters, and never over another name or, where there is a choice, over a dot.
  const named = useMemo(() => {
    const out = new Map<string, { x: number; y: number }>()
    const boxes: [number, number, number, number][] = []
    const inZone = dots.filter((d) => d.c.chg.m5 >= ZONE.m5Min && d.c.chg.m5 <= ZONE.m5Max && surge(d.c) >= ZONE.surge)
    const first = [sel?.mint, ...dots.filter((d) => held.has(d.c.mint)).map((d) => d.c.mint), ...inZone.map((d) => d.c.mint), ...ranked.slice(0, 4).map((c) => c.mint)]
    for (const m of new Set(first)) {
      const d = dots.find((q) => q.c.mint === m)
      if (!d) continue
      const len = d.c.symbol.length * 7.6 + 6
      const g = d.r + (m === sel?.mint || held.has(m!) ? 9 : 5)
      const spots = [[g, 0], [-g - len, 0], [-len / 2, -g - 9], [-len / 2, g + 9], [g * 0.7, -g - 4], [g * 0.7, g + 5], [-len - g * 0.7, -g - 4], [-len - g * 0.7, g + 5]]
      const free = spots.find(([sx, sy]) => {
        const q = [d.x + sx, d.y + sy - 8, d.x + sx + len, d.y + sy + 8]
        if (q[0] < pad.l - 8 || q[2] > w || q[1] < 0 || q[3] > h - pad.b + 6) return false
        if (boxes.some((o) => q[0] < o[2] && q[2] > o[0] && q[1] < o[3] && q[3] > o[1])) return false
        return !dots.some((o) => o !== d && Math.hypot(o.x - Math.min(q[2], Math.max(q[0], o.x)), o.y - Math.min(q[3], Math.max(q[1], o.y))) < o.r)
      })
      // The chosen token is always named, even in a crowd.
      const [sx, sy] = free ?? (m === sel?.mint ? spots[2] : [NaN, 0])
      if (Number.isNaN(sx)) continue
      boxes.push([d.x + sx, d.y + sy - 8, d.x + sx + len, d.y + sy + 8])
      out.set(d.c.mint, { x: sx, y: sy + 4 })
    }
    return out
  }, [dots, ranked, sel?.mint, held, w, h]) // eslint-disable-line react-hooks/exhaustive-deps

  const nearest = (e: React.PointerEvent | React.MouseEvent) => {
    const r = box.current!.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    let best: Dot | null = null
    let bd = 44
    for (const d of dots) {
      if (!survives(d.c)) continue
      const k = Math.max(0, Math.hypot(d.x - x, d.y - y) - d.r)
      if (k < bd) (bd = k), (best = d)
    }
    return best
  }
  // The chosen token and anything held are drawn last, so nothing covers them.
  const top = (d: Dot) => (d.c.mint === sel?.mint ? 2 : held.has(d.c.mint) ? 1 : 0)
  const layered = [...dots].sort((a, b) => top(a) - top(b))
  const tip = dots.find((d) => d.c.mint === hover)
  const pick = (m: string) => {
    haptic(6)
    setPicked(m)
  }

  const zone = { x: px(ZONE.m5Min), y: py(YMAX), w: px(ZONE.m5Max) - px(ZONE.m5Min), h: py(ZONE.surge) - py(YMAX) }
  const live = liveAt > at

  return (
    <section className="plate radar">
      <div className="radar-head">
        <div>
          <h2>Breakout radar</h2>
          <p className="small muted">Each dot is a token. Early breakout looks for one crossing into the violet zone: volume surging, price only just moving. Tap any dot.</p>
        </div>
        <span className={`tag ${live ? 'ok' : ''}`} title={live ? 'Prices refresh every 30 seconds while this screen is open. The bot decides once per cycle.' : undefined}>
          <i className={`dot${live ? ' live' : ''}`} />
          {live ? `Live, ${ago(liveAt, now)}` : 'Last cycle'}
        </span>
      </div>

      <div className="steps" role="group" aria-label="How far each token got in the last cycle">
        <button type="button" className="step-play" aria-label={playing ? 'Stop the replay' : 'Replay the last cycle'} onClick={() => (playing ? setPlaying(false) : (setStep(0), setPlaying(true)))}>
          {playing ? <span className="stop-mark" /> : <IconPlay />}
        </button>
        {STEPS.map((x, i) => (
          <button key={x.label} type="button" className="step" aria-pressed={step === i} onClick={() => (haptic(6), setPlaying(false), setStep(i))}>
            <span className="num">{counts[i]}</span>
            {x.label}
          </button>
        ))}
      </div>
      <p className="small step-say" role="status">{STEPS[step].say(counts[step], counts[0])}</p>

      <div className="radar-body">
        <div>
          <div
            className="radar-plot"
            ref={box}
            style={{ height: h }}
            onPointerMove={(e) => e.pointerType === 'mouse' && setHover(nearest(e)?.c.mint ?? null)}
            onPointerLeave={() => setHover(null)}
            onClick={(e) => {
              const d = nearest(e)
              if (d) pick(d.c.mint)
            }}
          >
            {w > 0 && (
              <svg width={w} height={h} role="img" aria-label={`Volume surge against 5-minute price change for ${board.length} tokens. The closest to a buy are listed beside the chart.`}>
                {[0, 1, 5].map((v) => (
                  <g key={v}>
                    <line className="grid" x1={pad.l} x2={w - pad.r} y1={py(v)} y2={py(v)} />
                    {v > 0 && <text className="tick" x={pad.l - 8} y={py(v) + 4} textAnchor="end">{v}×</text>}
                  </g>
                ))}
                {[-10, -5, 0, 5, 10, 15].map((v) => (
                  <text key={v} className="tick" x={px(v)} y={h - pad.b + 17} textAnchor={v === 15 ? 'end' : 'middle'}>{v > 0 ? `+${v}%` : `${v}%`}</text>
                ))}
                <line className="grid" x1={px(0)} x2={px(0)} y1={pad.t} y2={h - pad.b} />
                <text className="axis" x={w - pad.r} y={h - 8} textAnchor="end">Price change, last 5 minutes</text>
                <text className="axis" x={8} y={12}>Volume against its hourly pace</text>
                <rect className="zone" x={zone.x} y={zone.y} width={zone.w} height={zone.h} rx={10} />
                <text className="zone-t" x={zone.x + zone.w / 2} y={zone.y + 20} textAnchor="middle">Buy zone</text>
                <text className="tick" x={pad.l - 8} y={py(ZONE.surge) + 4} textAnchor="end">{ZONE.surge}×</text>
                {/* A light passes over the plot each time fresh prices land. */}
                <rect key={liveAt} className="sweep" x={0} y={pad.t} width={90} height={h - pad.t - pad.b} style={{ ['--w' as string]: `${w}px` }} />
                {layered.map((d) => {
                  const m = d.c.mint
                  const out = d.c.stage === 'blocked'
                  return (
                    <g key={m} className={`dotg${survives(d.c) ? '' : ' gone'}${sel?.mint === m ? ' sel' : ''}${held.has(m) ? ' held' : ''}${out ? ' out' : ''}${earlyChecks(d.c).every((x) => x.ok) ? ' ready' : ''}`} style={{ transform: `translate(${d.x}px, ${d.y}px)` }}>
                      {(sel?.mint === m || held.has(m)) && <circle className="ring" r={d.r + 5} />}
                      <circle className="body" r={d.r} />
                      {out && <path className="x" d={`M${-d.r * 0.45} ${-d.r * 0.45}L${d.r * 0.45} ${d.r * 0.45}M${d.r * 0.45} ${-d.r * 0.45}L${-d.r * 0.45} ${d.r * 0.45}`} />}
                    </g>
                  )
                })}
                {dots.map((d) => {
                  const n = named.get(d.c.mint)
                  return n ? <text key={d.c.mint} className={`dotg name${survives(d.c) ? '' : ' gone'}`} style={{ transform: `translate(${d.x + n.x}px, ${d.y + n.y}px)` }}>{d.c.symbol}</text> : null
                })}
              </svg>
            )}
            {tip && (
              <div className="radar-tip" style={{ transform: `translate(${clamp(tip.x - 80, 4, Math.max(4, w - 168))}px, ${tip.y > 90 ? tip.y - tip.r - 74 : tip.y + tip.r + 10}px)` }}>
                <strong>{tip.c.symbol} <span className="num tiny muted">{short(tip.c.mint)}</span></strong>
                <span><b className="num">{surge(tip.c).toFixed(1)}×</b> volume</span>
                <span><b className="num">{fmtPct(tip.c.chg.m5, 1)}</b> in 5 min</span>
              </div>
            )}
          </div>
          <ul className="radar-key small muted">
            <li><i className="k" />Bigger dot, deeper pool</li>
            <li><i className="k held" />Held now</li>
            <li><i className="k out" />Blocked by the rug check</li>
          </ul>
          {ranked.length > 0 && (
            <div className="closest">
              <h3>Closest to a buy</h3>
              <div className="closest-row">
                {ranked.slice(0, 6).map((c) => {
                  const cs = earlyChecks(c)
                  const n = cs.filter((x) => x.ok).length
                  return (
                    <button key={c.mint} type="button" aria-pressed={sel?.mint === c.mint} onClick={() => pick(c.mint)}>
                      <strong>{c.symbol}</strong>
                      <span className="pips" aria-hidden="true">{cs.map((_, i) => <i key={i} className={i < n ? 'on' : ''} />)}</span>
                      <span className="tiny muted"><span className="num">{n}</span> of <span className="num">{cs.length}</span> rules</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          {ranked.length > 6 && (
            <details className="more all-tokens">
              <summary>All {ranked.length} as a list</summary>
              <ul>
                {ranked.map((c) => (
                  <li key={c.mint}>
                    <button type="button" aria-pressed={sel?.mint === c.mint} onClick={() => pick(c.mint)}>
                      <strong>{c.symbol}</strong>
                      <span className="num">{surge(c).toFixed(1)}×</span>
                      <span className={`num ${tone(c.chg.m5)}`}>{fmtPct(c.chg.m5, 1)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>

        {sel ? <Inspect key={sel.mint} c={sel} auto={sel.mint !== picked} held={held.has(sel.mint)} /> : <div className="empty">The next cycle fills the radar.</div>}
      </div>
    </section>
  )
}

/** One token against every Early breakout rule. */
function Inspect({ c, auto, held }: { c: BoardItem; auto: boolean; held: boolean }) {
  const cs = earlyChecks(c)
  const miss = cs.filter((x) => !x.ok)
  const by = (c.by ?? []).map((id) => STRATEGIES[id].name).join(' and ')
  return (
    <aside className="inspect" aria-live="polite" aria-label={`${c.symbol} against the Early breakout rules`}>
      <header>
        <div>
          <h3>{c.symbol}</h3>
          <p className="tiny muted">{auto ? 'Closest to a buy right now' : c.name}, <span className="num">{short(c.mint)}</span></p>
        </div>
        <span className="r">
          <span className="num">${c.priceUsd >= 1 ? c.priceUsd.toFixed(3) : c.priceUsd.toPrecision(3)}</span>
          <span className={`num tiny ${tone(c.chg.h1)}`}>{fmtPct(c.chg.h1, 1)}</span> <span className="tiny muted">1h</span>
        </span>
      </header>
      <p className="small">
        {miss.length === 0 && c.blocked?.length ? <strong>Every rule passes, but the rug check blocked it.</strong> : miss.length === 0 ? <strong>Every rule passes. The bot rug-checks and may buy it next cycle, if it still holds.</strong> : miss.length === 1 ? <>One rule short: <strong>{miss[0].label.toLowerCase()}</strong>.</> : <>{miss.length} rules short of a buy.</>}
      </p>
      <ul className="rules">
        {cs.map((x, i) => (
          <li key={x.label} className={x.ok ? 'ok' : 'no'} style={{ ['--i' as string]: i }}>
            <i aria-label={x.ok ? 'Passes' : 'Fails'}>{x.ok ? <IconCheck size={13} /> : null}</i>
            <span>{x.label}<span className="tiny faint">{x.need}</span></span>
            <span className="num">{x.value}</span>
          </li>
        ))}
      </ul>
      {held && <p className="small">The bot holds this one now.</p>}
      {c.blocked?.length ? <p className="small down">Rug check said no: {c.blocked.join('; ')}.</p> : by ? <p className="small muted">Wanted last cycle by {by}.</p> : null}
      <a className="small" href={`https://dexscreener.com/solana/${c.pair}`} target="_blank" rel="noreferrer">
        Chart on DexScreener <IconExternal size={14} />
      </a>
    </aside>
  )
}

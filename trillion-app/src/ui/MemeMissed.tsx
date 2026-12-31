import { useEffect, useRef, useState } from 'react'
import { average, MISSED, missedWin, RUG, ruleCall, stopCall, type Missed, type Outcome, type Tally } from '../meme/missed'
import { STRATEGIES } from '../meme/strategies'
import type { ExitKind } from '../meme/types'
import { fmtPct, stamp, tone } from './format'
import { IconChevron } from './icons'
import { HeldChart } from './MemeTrades'
import { haptic } from './native'

const HOLD = STRATEGIES.early.exits.maxHoldMin
const HOW: Record<ExitKind, string> = { stop: 'hit the stop', target: 'hit the target', trail: 'left on the trailing stop', time: 'ran out of time', liquidity: 'lost its liquidity', gone: 'pool vanished' }
const p1 = (x: number) => fmtPct(x * 100, 1)
/** Rule names that read well in a list, where the checklist's own commas would run together. */
const SHORT: Record<string, string> = { 'Buys against sells, 5 min': 'too few buyers', 'Number of buys, 5 min': 'too few buys', 'Price, last 5 min': '5-minute price', 'Price, last hour': '1-hour price', 'Volume, 24 hours': '24-hour volume' }
const list = (xs: string[]) => xs.map((x) => SHORT[x] ?? x.toLowerCase()).join(', ')

interface Payload {
  startedAt: number
  following: number
  done: Missed[]
  tally: Record<string, Tally>
  lost: number
}

/** What happened to the tokens the bot passed on. */
export function MemeMissed({ tick }: { tick: number }) {
  const [d, setD] = useState<Payload | null>(null)
  const [failed, setFailed] = useState(false)
  const [show, setShow] = useState<Outcome>('ran')
  const [open, setOpen] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const first = useRef(true)
  useEffect(() => {
    let on = true
    // The tracker saves a few seconds after each trading cycle.
    const id = setTimeout(
      () =>
        fetch('/api/meme?view=missed', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
          .then((j) => on && Array.isArray(j.done) && (setD(j), setFailed(false)))
          .catch(() => on && setFailed(true)),
      first.current ? 0 : 8000,
    )
    first.current = false
    return () => {
      on = false
      clearTimeout(id)
    }
  }, [tick])

  const head = (
    <div className="section-head">
      <h2>Missed movers</h2>
      {d && <span className="small faint">following <span className="num">{d.following}</span> now</span>}
    </div>
  )
  if (!d) return <>{head}<div className="empty panel">{failed ? 'Could not load this part. It tries again after the next scan.' : 'Loading what happened to the tokens it passed on.'}</div></>
  const all = d.tally.all
  if (!all) {
    return (
      <>
        {head}
        <div className="empty panel">
          <strong>Watching {d.following} {d.following === 1 ? 'token' : 'tokens'} it passed on.</strong>Each one is followed for {HOLD} minutes, the longest the bot would have held it. The first results land about {HOLD + 5} minutes after it starts.
        </div>
      </>
    )
  }

  const quiet = all.n - all.ran - all.crashed
  const kinds: [Outcome, string, number, string][] = [
    ['ran', 'Ran 18% or more', all.ran, 'gain'],
    ['quiet', 'Went nowhere', quiet, ''],
    ['crashed', 'Fell 18% or more', all.crashed, 'loss'],
  ]
  const found = d.done.filter((o) => o.out === show).reverse()
  const rows = found.slice(0, more ? 50 : 6)
  const safe = d.tally.safe
  const call = stopCall(safe)
  const rules = Object.keys(d.tally)
    .filter((k) => k.startsWith('any:'))
    .map((k) => ({ name: k.slice(4), any: d.tally[k], only: d.tally[`only:${k.slice(4)}`] }))
    .sort((a, b) => b.any.ran - a.any.ran || b.any.n - a.any.n)

  return (
    <>
      {head}
      <div className="plate missed">
        <p className="missed-lead">
          The bot passed on <span className="num">{all.n}</span> {all.n === 1 ? 'token' : 'tokens'}. {all.ran === 0 ? 'None ran 18% or more.' : <><strong><span className="num">{all.caught}</span> {all.caught === 1 ? 'was a real missed winner' : 'were real missed winners'}</strong>: {all.caught === 1 ? 'it' : 'they'} ran, passed the rug check, and would have made money with the bot’s exits.</>}
        </p>
        <div className="outcomes" role="group" aria-label="What happened within 45 minutes">
          {kinds.map(([id, label, n, cls]) => (
            <button key={id} type="button" aria-pressed={show === id} onClick={() => (haptic(6), setShow(id), setOpen(null), setMore(false))}>
              <span><span className="num">{n}</span>{label}</span>
              <span className="meter" aria-hidden="true"><i className={cls} style={{ transform: `scaleX(${n / all.n})` }} /></span>
            </button>
          ))}
        </div>
        {rows.length ? (
          <ul className="closed">
            {rows.map((o) => {
              const key = `${o.mint}-${o.at}`
              const on = open === key
              return (
                <li key={key}>
                  <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : key)}>
                    <span className="closed-n"><strong>{o.symbol}</strong><span className="tiny muted">{stamp(o.at)}</span></span>
                    <span className="closed-w small muted">Kept out by {list(o.miss)}{missedWin(o) ? <strong className="up">Real missed winner</strong> : null}</span>
                    <span className="r peak-c">
                      <span className="num">{p1(o.out === 'crashed' ? o.low : o.peak)}</span>
                      <span className="tiny muted">{o.out === 'crashed' ? 'lowest' : 'best'}</span>
                    </span>
                    <span className="r"><strong className={`num ${tone(o.tight)}`}>{p1(o.tight)}</strong><span className="tiny muted">if bought</span></span>
                    <IconChevron />
                  </button>
                  {on && (
                    <div className="closed-more">
                      <dl>
                        <div><dt>Best and worst</dt><dd><span className="num">{p1(o.peak)}</span> and <span className="num">{p1(o.low)}</span> within {HOLD} min</dd></div>
                        <div><dt>With a 5% stop</dt><dd><span className={`num ${tone(o.tight)}`}>{p1(o.tight)}</span> after costs, {HOW[o.tightHow]}</dd></div>
                        <div><dt>With an 8% stop</dt><dd><span className={`num ${tone(o.wide)}`}>{p1(o.wide)}</span> after costs, {HOW[o.wideHow]}</dd></div>
                        <div><dt>Safe to trade?</dt><dd>{o.safe ? 'Yes: liquid enough and clean on the rug check.' : o.miss.includes(RUG) ? 'No: the rug check blocked it, so this was never a real chance.' : 'No: too thin, too new or too big for the bot to trade.'}</dd></div>
                      </dl>
                      <HeldChart pair={o.pair} symbol={o.symbol} from={o.at} to={o.at + HOLD * 60_000} entry={o.px} stop={o.px * (1 - MISSED.tight)} target={o.px * (1 + MISSED.move)} watched />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="small muted">None of the last {d.done.length}.</p>
        )}
        {found.length > 6 && <button type="button" className="chip more-btn" onClick={() => setMore(!more)}>{more ? 'Show fewer' : `Show ${Math.min(50, found.length)}`}</button>}
      </div>

      <div className="missed-more">
        <div className="plate">
          <h3>5% stop against 8%</h3>
          <dl className="stops">
            {(['tight', 'wide'] as const).map((k) => {
              const a = average(safe, k)
              return <div key={k}><dt>{k === 'tight' ? '5% (yours)' : '8% (before)'}</dt><dd className={`num ${safe ? tone(a.mean) : ''}`}>{safe ? p1(a.mean) : '—'}</dd></div>
            })}
          </dl>
          <p className="small"><strong>{call.text}</strong></p>
          <p className="small muted">Average per trade after costs, had it bought every safe token it passed on (<span className="num">{safe?.n ?? 0}</span> so far). The same tokens are used for both.</p>
        </div>
        <div className="plate">
          <h3>What kept it out</h3>
          <ul className="why-out">
            <li className="head"><span>Reason</span><span>Passed on</span><span>Ran</span><span>Judged on its own</span></li>
            {rules.map((r) => (
              <li key={r.name}>
                <span>{r.name}</span>
                <span className="num">{r.any.n}</span>
                <span className="num">{r.any.ran}</span>
                <span className={`small ${ruleCall(r.only).tone === 'ok' ? 'up' : ruleCall(r.only).tone === 'warn' ? '' : 'muted'}`}>{ruleCall(r.only).text}</span>
              </li>
            ))}
          </ul>
          <p className="small muted">A token can fail several rules, so it can count in several rows. A rule is only judged on tokens where it was the one thing in the way.</p>
        </div>
      </div>
      <details className="panel prose small">
        <summary>How missed movers are measured</summary>
        <p>Each scan, up to {MISSED.newPerTick} tokens the bot passed on are picked, nearest to a buy first, and given the same rug check. Each is followed for {HOLD} minutes, then replayed on its 1-minute prices as a ${MISSED.sizeUsd} buy with the bot’s real exits, fees, slippage and delay. A token is not picked again for two hours unless it comes within one rule of a buy. Pools under $10K are left out because the bot could not trade them.</p>
        <p>It measures buying at the moment it was picked, so a run that starts later can be missed. None of this changes what the bot buys. If a rule or exit is changed, the record starts again, because the old results no longer describe the bot. {d.lost > 0 && <>So far <span className="num">{d.lost}</span> had no usable prices and were left out.</>}</p>
      </details>
    </>
  )
}

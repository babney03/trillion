import { useCallback, useEffect, useRef, useState } from 'react'
import { MARKET_IDS, MARKETS, type MarketId } from '../../data/candles'
import { evalStatus, isLive, sessionOf } from '../../journal/eval'
import { newsHold, nextSessionOpen, planNow, planOf } from '../../journal/plan'
import type { View } from '../../App'
import { answer, needsJournal } from '../assistant'
import { DailyGoals } from '../Goals'
import { futuresClosed } from '../smart'
import { Notice } from '../bits'
import { ResultLine } from '../NewsResult'
import { resultPush } from '../../news/results'
import type { JournalData } from '../../journal/model'
import { useData, useNow } from '../data'
import { ago, fmtPct, fmtPx, fmtSigned, fmtUsd, tone, until, clock } from '../format'
import { IconMic, IconSend } from '../icons'
import type { CalEvent } from '../data'
import { Orb, type OrbState } from '../Orb'
import { canListen, canSpeak, listen, speak } from '../voice'

const PROMPTS = ['How will the news affect the market?', 'Market brief', 'What matters today?', 'Am I clear to trade?', 'How is the bot doing?', 'Next news event', 'Trending coins']

/** Your journal for plan questions, read with the PIN saved on this device; null without one. */
async function loadJournal(): Promise<JournalData | null> {
  const pin = localStorage.getItem('trillion.pin')
  if (!pin) return null
  const r = await fetch('/api/journal', { headers: { 'x-trillion-pin': pin } }).catch(() => null)
  if (!r?.ok) return null
  return ((await r.json().catch(() => null)) as JournalData | null) ?? null
}

/** The journal on Home: read with the saved PIN, refreshed every minute, and written back for goal ticks. */
function useJournal() {
  const [data, setData] = useState<JournalData | null>(() => {
    try {
      return JSON.parse(localStorage.getItem('trillion.journal.cache') ?? 'null')
    } catch {
      return null
    }
  })
  const hasPin = !!localStorage.getItem('trillion.pin')
  useEffect(() => {
    if (!hasPin) return
    let live = true
    const load = () => loadJournal().then((d) => live && d && Array.isArray(d.trades) && (setData(d), localStorage.setItem('trillion.journal.cache', JSON.stringify(d))))
    load()
    const id = setInterval(load, 60_000)
    return () => ((live = false), clearInterval(id))
  }, [hasPin])
  const post = useCallback(async (body: unknown) => {
    const pin = localStorage.getItem('trillion.pin') ?? ''
    const r = await fetch('/api/journal', { method: 'POST', headers: { 'x-trillion-pin': pin, 'content-type': 'application/json' }, body: JSON.stringify({ ...(body as object), tz: Intl.DateTimeFormat().resolvedOptions().timeZone }) })
    const j = await r.json().catch(() => null)
    if (!r.ok || !j?.data) throw new Error(j?.error ?? `The journal could not be reached (${r.status}).`)
    setData(j.data)
    localStorage.setItem('trillion.journal.cache', JSON.stringify(j.data))
  }, [])
  return { data: hasPin ? data : null, hasPin, post }
}

type Verdict = { tone: 'ok' | 'warn' | 'bad' | 'idle'; head: string; line: string }

/** Whether you can trade right now, in one line, from the plan, the news and the clock. */
function verdictOf(j: JournalData | null, hasPin: boolean, cal: CalEvent[] | null | undefined, now: number): Verdict {
  if (futuresClosed(now)) return { tone: 'idle', head: 'Markets closed', line: `Futures reopen ${new Date(nextSessionOpen(now)).toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.` }
  const hold = newsHold(cal, now)
  if (hold) return { tone: 'warn', head: `Hold until ${clock(hold.until)}`, line: `${hold.titles.join(' and ')} ${hold.at > now ? `at ${clock(hold.at)}` : 'just came out'}. Your checklist opens again at ${clock(hold.until)}.` }
  if (!hasPin) return { tone: 'idle', head: 'Ready when you are', line: 'Unlock My trading with your PIN to see your plan here.' }
  if (!j?.plan) return { tone: 'idle', head: 'No plan yet', line: 'Save your trading plan under My trading, Plan, and Trillion keeps you to it.' }
  const p = planNow(j.trades, j.checks ?? [], planOf(j), Intl.DateTimeFormat().resolvedOptions().timeZone, now)
  if (p.stop) return { tone: 'bad', head: 'Done for this session', line: `${p.stop} Next session opens ${new Date(nextSessionOpen(now)).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.` }
  if (p.waitMs > 0) return { tone: 'warn', head: `Wait until ${clock(now + p.waitMs)}`, line: 'Step away after a loss. This is when revenge trades happen.' }
  return { tone: 'ok', head: 'Clear to trade', line: 'Your plan allows it. Run the checklist first, and only take a setup from your plan.' }
}

/** A plan limit as an engraved scale: one notch per trade or loss, filled as they're used. */
function Gauge({ label, used, max, unit, danger }: { label: string; used: number; max: number; unit: string; danger?: boolean }) {
  const n = Math.max(1, Math.min(12, max))
  return (
    <div className={`gauge${used >= max ? ' full' : ''}${danger ? ' danger' : ''}`}>
      <div className="gauge-head">
        <span className="small muted">{label}</span>
        <span><strong className="num">{Math.max(0, max - used)}</strong><span className="faint small"> {unit} left</span></span>
      </div>
      <div className="notches" role="img" aria-label={`${used} of ${max} used`}>
        {Array.from({ length: n }, (_, i) => <i key={i} className={i < used ? 'on' : undefined} />)}
      </div>
    </div>
  )
}

export function Command({ go }: { go: (tab: View, market?: MarketId) => void }) {
  const journal = useJournal()
  const d = useData()
  const now = useNow(15_000)
  const [orb, setOrb] = useState<OrbState>('idle')
  const [heard, setHeard] = useState('')
  const [reply, setReply] = useState('')
  const [typed, setTyped] = useState('')
  const [micError, setMicError] = useState('')
  const stop = useRef<() => void>(() => {})
  const snap = useRef(d)
  snap.current = d

  const respond = useCallback(
    async (text: string) => {
      stop.current()
      setHeard(text)
      let cancelled = false
      stop.current = () => {
        cancelled = true
        setOrb('idle')
      }
      let journal: JournalData | null | undefined
      if (needsJournal(text)) {
        setReply('')
        setOrb('thinking')
        journal = await loadJournal()
        if (cancelled) return
      }
      const s = snap.current
      const r = answer(text, { quotes: s.quotes, bot: s.bot.data, intel: s.intel.data, trends: s.trends.data, movers: s.movers.data, now: Date.now(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone, journal })
      setReply(r.text)
      setOrb('speaking')
      stop.current = speak(r.text, () => {
        setOrb('idle')
        if (r.go && r.go !== 'command') go(r.go)
        else if (r.market) go('markets', r.market)
      })
      if (!canSpeak) setOrb('idle')
    },
    [go],
  )

  const talk = () => {
    stop.current()
    if (orb === 'listening' || orb === 'speaking' || orb === 'thinking') {
      setOrb('idle')
      return
    }
    if (!canListen) {
      setMicError('This browser has no speech recognition. Type your question below instead; Chrome and Safari support voice.')
      return
    }
    setMicError('')
    setHeard('')
    setReply('')
    setOrb('listening')
    let got = false
    stop.current = listen({
      interim: setHeard,
      final: (text) => {
        if (!text) return
        got = true
        respond(text)
      },
      error: (why) => {
        if (why === 'not-allowed' || why === 'service-not-allowed') setMicError('Microphone access is blocked. Allow it in your browser settings, or type your question.')
        else if (why !== 'no-speech' && why !== 'aborted') setMicError(`Speech recognition stopped (${why}). Try again or type your question.`)
      },
      end: () => !got && setOrb('idle'),
    })
  }

  useEffect(() => () => stop.current(), [])

  // Questions typed into the command menu (Ctrl/Cmd+K) arrive here.
  useEffect(() => {
    const onAsk = (e: Event) => {
      const q = (e as CustomEvent<string>).detail
      if (q) (stop.current(), respond(q))
    }
    window.addEventListener('trillion:ask', onAsk)
    const pending = sessionStorage.getItem('trillion.ask')
    if (pending) (sessionStorage.removeItem('trillion.ask'), respond(pending))
    return () => window.removeEventListener('trillion:ask', onAsk)
  }, [respond])

  const bot = d.bot.data?.state
  const latest = [...(d.intel.data?.sections.results?.data ?? [])].reverse().find((r) => r.t <= now && now - r.t < 6 * 3_600_000 && (r.rows.some((x) => x.actual) || Object.keys(r.moves).length))
  const events = (d.intel.data?.sections.calendar?.data ?? []).filter((e) => e.t > now && e.currency === 'USD' && e.impact === 'High').slice(0, 3)
  const headlines = (['markets', 'energy', 'crypto', 'ai', 'defense'] as const)
    .flatMap((k) => (d.intel.data?.sections[k]?.data ?? []).slice(0, 2))
    .sort((a, b) => b.t - a.t)
    .slice(0, 5)
  const openPos = bot ? Object.values(bot.tracks).filter((t) => t.sim.position?.taken) : []
  const status = orb === 'listening' ? 'Listening…' : orb === 'thinking' ? 'Thinking…' : orb === 'speaking' ? 'Tap to stop' : 'Tap the orb and ask'

  const verdict = verdictOf(journal.data, journal.hasPin, d.intel.data?.sections.calendar?.data, now)
  const pj = journal.data?.plan ? planOf(journal.data) : null
  const pn = journal.data && pj ? planNow(journal.data.trades, journal.data.checks ?? [], pj, Intl.DateTimeFormat().resolvedOptions().timeZone, now) : null
  const liveEval = (journal.data?.evals ?? []).map((e) => ({ e, st: evalStatus(e, journal.data!.trades, sessionOf(now)) })).find((x) => isLive(x.st))

  return (
    <div className="page home">
      <section className={`hero v-${verdict.tone}`} aria-label="Trillion">
        <div className="hero-orb">
          <button type="button" className="orb-btn" onClick={talk} aria-label={orb === 'listening' ? 'Stop listening' : 'Talk to Trillion'}>
            <Orb state={orb} />
          </button>
          <span className="orb-hint small muted" aria-hidden="true">{status}</span>
        </div>
        <div className="hero-read">
          <p className="hero-date small muted">{new Date(now).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })} · {clock(now)}</p>
          <h1 className="verdict">{verdict.head}</h1>
          <p className="verdict-line">{verdict.line}</p>
          {pn && pj && (
            <div className="gauges">
              <Gauge label="Trades this session" used={pn.trades} max={pj.maxTrades} unit={pj.maxTrades - pn.trades === 1 ? 'trade' : 'trades'} />
              <Gauge label="Losses" used={pn.losses} max={pj.maxLosses} unit={pj.maxLosses - pn.losses === 1 ? 'loss' : 'losses'} danger />
              {liveEval && (
                <div className="gauge wide">
                  <div className="gauge-head">
                    <span className="small muted clip">{liveEval.e.name}</span>
                    <span><strong className="num">${Math.max(0, Math.floor(liveEval.st.budget)).toLocaleString('en-US')}</strong><span className="faint small"> can be lost today</span></span>
                  </div>
                  <div className="meter-line"><i style={{ transform: `scaleX(${Math.max(0, Math.min(1, liveEval.st.progress))})` }} /></div>
                  <span className="tiny faint">${Math.max(0, Math.round(liveEval.st.toTarget)).toLocaleString('en-US')} to the target</span>
                </div>
              )}
            </div>
          )}
          <div className="cluster hero-actions">
            <button className="btn primary" type="button" onClick={() => { location.hash = 'check' }}>Before a trade</button>
            <button className="btn ghost" type="button" onClick={() => go('trades')}>{journal.hasPin ? 'Journal' : 'Unlock My trading'}</button>
          </div>
        </div>
      </section>

      <section className="voice reveal" aria-label="Ask Trillion">
        <div className={`say${reply.length > 160 ? ' long' : ''}`} aria-live="polite">
          {heard && <span className="heard">“{heard}”</span>}
          {reply || <span className="muted">Ask about the news, your plan, a market or the bot. Tap the avatar to talk.</span>}
        </div>
        {micError && <Notice>{micError}</Notice>}
        <form
          className="ask"
          onSubmit={(e) => {
            e.preventDefault()
            if (!typed.trim()) return
            stop.current()
            respond(typed.trim())
            setTyped('')
          }}
        >
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Ask Trillion" aria-label="Ask Trillion" enterKeyHint="send" />
          <button className="btn" type="button" onClick={talk} aria-label="Speak">
            <IconMic size={18} />
          </button>
          <button className="btn primary" type="submit" aria-label="Send">
            <IconSend size={18} />
          </button>
        </form>
        <div className="chips">
          {PROMPTS.map((p) => (
            <button key={p} type="button" className="chip" onClick={() => (stop.current(), respond(p))}>
              {p}
            </button>
          ))}
        </div>
      </section>

      <div className="home-grid">
        <div className="home-col">
          {journal.data && <div className="plate reveal"><DailyGoals data={journal.data} post={journal.post} compact /></div>}
          {latest && (
            <section className="section plate reveal">
              <div className="section-head">
                <h2>News result</h2>
                <button className="chip" type="button" onClick={() => go('intel')}>Calendar</button>
              </div>
              <div className="result-body">
                <strong className="small">{resultPush(latest, (t) => clock(t)).title}</strong>
                <span className="tiny muted" style={{ display: 'block' }}>Out {ago(latest.t, now)}, at {clock(latest.t)}</span>
                <ResultLine r={latest} />
              </div>
            </section>
          )}

          <section className="section plate reveal">
            <div className="section-head">
              <h2>Next high-impact US events</h2>
            </div>
            {events.length ? (
              <div className="list">
                {events.map((e) => (
                  <div className="row" key={e.title + e.t}>
                    <span className="grow clip">{e.title}</span>
                    <span className="small muted num">{clock(e.t)}</span>
                    <span className="tag warn">{until(e.t, now)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="small muted">{d.intel.data ? 'Nothing high-impact left on the US calendar this week.' : d.intel.error ?? 'Loading the calendar…'}</p>
            )}
          </section>

          {headlines.length > 0 && (
            <section className="section plate reveal">
              <div className="section-head">
                <h2>Latest headlines</h2>
                <button className="chip" type="button" onClick={() => go('intel')}>All news</button>
              </div>
              <div className="list">
                {headlines.map((h) => (
                  <a className="row" key={h.link} href={h.link} target="_blank" rel="noreferrer noopener">
                    <span className="grow">
                      {h.title}
                      <span className="tiny faint" style={{ display: 'block' }}>{h.source} · {ago(h.t, now)}</span>
                    </span>
                  </a>
                ))}
              </div>
            </section>
          )}
        </div>
        <div className="home-col">
          <section className="section plate reveal">
            <div className="section-head">
              <h2>Markets</h2>
              <span className={`tag ${d.live === 'live' ? 'ok' : 'warn'}`}>
                <i className={`dot${d.live === 'live' ? ' live' : ''}`} />
                {d.live === 'live' ? 'Live' : 'Reconnecting'}
              </span>
            </div>
            <div className="list">
              {MARKET_IDS.map((id) => {
                const q = d.quotes[id]
                return (
                  <button key={id} type="button" className="quote" onClick={() => go('markets', id)}>
                    <span>{MARKETS[id].name}</span>
                    <span className="num px">{q ? fmtPx(q.px, MARKETS[id].decimals) : '—'}</span>
                    <span className="tiny faint">{id === 'BTC' ? 'Perpetual' : 'Tracks the underlying, 24/7'}</span>
                    <span className={`num small ${tone(q?.chg)}`}>{q ? fmtPct(q.chg) : ''}</span>
                  </button>
                )
              })}
            </div>
          </section>

          <section className="section plate reveal">
            <div className="section-head">
              <h2>Paper bot</h2>
              {bot && <span className="small faint">{bot.lastTickAt ? `cycle ${ago(bot.lastTickAt, now)}` : 'waiting for first cycle'}</span>}
            </div>
            {d.bot.error && !bot ? (
              <Notice bad>{d.bot.error}</Notice>
            ) : !bot ? (
              <div className="skeleton" style={{ height: 76 }} />
            ) : (
              <button type="button" className="list" style={{ padding: 0, textAlign: 'left', cursor: 'pointer' }} onClick={() => go('bot')}>
                <span className="row">
                  <span className="grow">
                    <span className="num" style={{ fontSize: '1.25rem', fontWeight: 560 }}>{fmtUsd(bot.equity)}</span>
                    <span className={`num small ${tone(bot.equity - bot.startEquity)}`} style={{ marginLeft: 10 }}>{fmtPct((bot.equity / bot.startEquity - 1) * 100)}</span>
                  </span>
                  <span className="small muted">
                    today <span className={`num ${tone(bot.equity - bot.day.startEquity)}`}>{fmtSigned(bot.equity - bot.day.startEquity)}</span>
                  </span>
                </span>
                <span className="row small muted">
                  {openPos.length ? openPos.map((t) => `${t.sim.position!.side} ${t.market}`).join(', ') : 'No open positions'}
                  {bot.paused ? ' · paused' : bot.day.halted ? ' · daily loss limit reached' : ''}
                </span>
              </button>
            )}
          </section>

        </div>
      </div>
    </div>
  )
}

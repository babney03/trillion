import { ArrowElbowDownLeft, Barcode, CaretRight, Check, Minus, NotePencil, Plus } from '@phosphor-icons/react'
import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { checklist, litres, MACROS, totals } from '../data/checklist'
import { addDays, clock, dateOf, dayName, dayOf, longDate, minutesOf, shortDate, span, weekdayShort } from '../data/dates'
import { parseQuickAdd } from '../data/quickAdd'
import { newId, useStore } from '../data/store'
import type { CalEvent, Day, ManualItem } from '../data/types'

function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(t)
  }, [])
  return now
}

/** Order in which the bars rise when the app opens. */
const rise = (i: number) => ({ '--i': i }) as CSSProperties
const fill = (part: number, i: number) => ({ '--part': Math.max(0, Math.min(1, part)), '--i': i }) as CSSProperties
const int = (x: number) => Math.round(x).toLocaleString('en-CA')

export function Today() {
  const now = useNow()
  const today = dayOf(now)
  const [day, setDay] = useState<Day>(today)
  return (
    <>
      <Head now={now} show={setDay} />
      <div className="cols">
        <Schedule now={now} day={day} pick={setDay} />
        <Checklist />
        <div className="stack">
          <Fuel now={now} />
          <Trading />
        </div>
      </div>
    </>
  )
}

function Head({ now, show }: { now: Date; show: (d: Day) => void }) {
  const { data, act, say } = useStore()
  const today = dayOf(now)
  const left = checklist(data.today, data.goals).filter((i) => !i.done).length
  const next = data.events.filter((e) => e.day === today && e.start !== undefined && e.start > minutesOf(now)).sort((a, b) => a.start! - b.start!)[0]
  const [text, setText] = useState('')
  const draft = useMemo(() => (text.trim() ? parseQuickAdd(text, now) : null), [text, now])
  const when = draft && `${dayName(draft.day, today)}${draft.start !== undefined ? `, ${clock(draft.start)} to ${clock(draft.end!)}` : ', all day'}`

  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!draft) return
    const id = newId()
    act({ type: 'addEvent', id, draft })
    say(`${draft.title} added. ${when}`, { type: 'removeEvent', id })
    show(draft.day)
    setText('')
  }
  return (
    <header className="head bar rise" style={rise(0)}>
      <div>
        <h1>{longDate(today)}</h1>
        <p>
          {left ? `${left} left on your checklist` : 'Checklist done'}
          {next ? `. Next: ${next.title} at ${clock(next.start!)}` : '. Nothing else booked today'}
        </p>
      </div>
      <form onSubmit={add} className="quick">
        <input id="quick-add" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add: gym tomorrow 6pm" aria-label="Add to your schedule" autoComplete="off" enterKeyHint="done" />
        <button aria-label="Add" disabled={!draft}><ArrowElbowDownLeft size={20} weight="bold" /></button>
        {text.trim() && <output>{draft ? <><b>{draft.title}</b> {when}</> : 'Type what it is, then when'}</output>}
      </form>
    </header>
  )
}

function Schedule({ now, day, pick }: { now: Date; day: Day; pick: (d: Day) => void }) {
  const { data } = useStore()
  const today = dayOf(now)
  const min = minutesOf(now)
  const days = useMemo(() => Array.from({ length: 21 }, (_, i) => addDays(today, i)), [today])
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (el && strip.current) strip.current.scrollTo({ left: el.offsetLeft - strip.current.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' })
  }, [day])

  const list = data.events.filter((e) => e.day === day).sort((a, b) => (a.start ?? -1) - (b.start ?? -1))
  const nowAt = day === today ? list.findIndex((e) => e.start !== undefined && e.end! > min) : -1
  const allPast = day === today && nowAt === -1 && list.length > 0

  return (
    <section className="stack" aria-label="Schedule">
      <div className="bar group rise" style={rise(1)}>
        <h2>Schedule</h2>
        <div className="days" ref={strip}>
          {days.map((d) => (
            <button key={d} aria-pressed={d === day} onClick={() => pick(d)} aria-label={longDate(d)}>
              <span>{d === today ? 'Today' : weekdayShort(d)}</span>
              <b>{dateOf(d).getDate()}</b>
              <i data-on={data.events.some((e) => e.day === d)} />
            </button>
          ))}
        </div>
      </div>
      {list.map((e, i) => (
        <div className="slot" key={e.id}>
          {i === nowAt && min < e.start! && <NowLine min={min} i={i + 2} />}
          <EventBar e={e} i={i + 2} state={day !== today || e.start === undefined ? 'ahead' : e.end! <= min ? 'past' : e.start <= min ? 'now' : 'ahead'} min={min} />
        </div>
      ))}
      {allPast && <NowLine min={min} i={list.length + 2} />}
      {!list.length && <div className="bar empty rise" style={rise(2)}>Nothing booked {day === today ? 'today' : `for ${shortDate(day)}`}. Add something above, like “gym 6pm”.</div>}
    </section>
  )
}

const NowLine = ({ min, i }: { min: number; i: number }) => <div className="now rise" style={rise(i)}><span>{clock(min)}</span></div>

function EventBar({ e, i, state, min }: { e: CalEvent; i: number; state: 'past' | 'now' | 'ahead'; min: number }) {
  const mins = e.start === undefined ? 0 : e.end! - e.start
  return (
    <div className="bar event rise" data-state={state} data-kind={e.kind} style={{ ...rise(i), minHeight: 58 + Math.min(150, mins) * 0.2, '--part': state === 'now' ? (min - e.start!) / mins : 0 } as CSSProperties}>
      <time>{e.start === undefined ? 'All day' : clock(e.start)}</time>
      <strong>{e.title}</strong>
      <small>{state === 'now' ? `${span(e.end! - min)} left` : mins ? span(mins) : ''}</small>
    </div>
  )
}

function Checklist() {
  const { data, act } = useStore()
  const items = checklist(data.today, data.goals)
  const done = items.filter((i) => i.done).length
  return (
    <section className="stack" aria-label="Daily checklist">
      <div className="bar group count rise" style={fill(done / items.length, 1)}>
        <h2>Checklist</h2>
        <b>{done} of {items.length}</b>
      </div>
      {items.map((it, i) =>
        it.auto ? (
          <div key={it.id} className="bar check rise" data-done={it.done} style={fill(it.part ?? 0, i + 2)}>
            <span className="seal ring">{it.done && <Check size={15} weight="bold" />}</span>
            <span>{it.label}</span>
            <small>{it.detail}</small>
          </div>
        ) : (
          <button key={it.id} className="bar check rise" role="checkbox" aria-checked={it.done} data-done={it.done} style={rise(i + 2)} onClick={() => act({ type: 'tick', item: it.id as ManualItem })}>
            <span className="seal"><Check size={15} weight="bold" /></span>
            <span>{it.label}</span>
          </button>
        ),
      )}
    </section>
  )
}

const NAMES = { kcal: 'Calories', protein: 'Protein', carbs: 'Carbs', fat: 'Fat', sugar: 'Sugar' }

function Fuel({ now }: { now: Date }) {
  const { data, act, say } = useStore()
  const { today: log, goals } = data
  const t = totals(log.food)
  const water = (ml: number) => {
    act({ type: 'water', ml })
    if (ml > 0) say(`${ml} ml of water added`, { type: 'water', ml: -ml })
  }
  return (
    <section className="stack" aria-label="Water and food">
      <div className="bar meter water rise" style={fill(log.waterMl / goals.waterMl, 1)}>
        <h2>Water</h2>
        <b>{litres(log.waterMl)} <small>of {litres(goals.waterMl)} L</small></b>
        <div className="btns">
          <button className="btn" onClick={() => water(-250)} disabled={!log.waterMl} aria-label="Take away 250 ml"><Minus size={16} weight="bold" /></button>
          <button className="btn" onClick={() => water(250)}><Plus size={14} weight="bold" />250 ml</button>
          <button className="btn" onClick={() => water(500)}><Plus size={14} weight="bold" />500 ml</button>
        </div>
      </div>
      {MACROS.map((k, i) => {
        const over = t[k] > goals[k] * (k === 'sugar' ? 1 : 1.1)
        return (
          <div key={k} className="bar meter rise" data-k={k} data-over={over} style={fill(t[k] / goals[k], i + 2)}>
            <span>{NAMES[k]}</span>
            <b>{int(t[k])} <small>{k === 'sugar' ? 'of max' : 'of'} {int(goals[k])}{k === 'kcal' ? '' : ' g'}</small></b>
          </div>
        )
      })}
      <div className="bar meals rise" style={rise(8)}>
        <button className="btn gold" onClick={() => say('The barcode scanner is built in the next step')}><Barcode size={20} />Scan</button>
        <div className="scroller">
          {data.meals.map((m) => (
            <button key={m.id} className="btn" onClick={() => {
              const id = newId()
              act({ type: 'eat', id, meal: m, at: minutesOf(now) })
              say(`${m.name} added, ${int(m.kcal)} calories`, { type: 'uneat', id })
            }}>{m.name}</button>
          ))}
        </div>
      </div>
    </section>
  )
}

const money = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-CA')}`
const tone = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : 'flat')

function Trading() {
  const { data, say } = useStore()
  const last = data.results[data.results.length - 1]
  const week = data.results.reduce((s, r) => s + r.pnl, 0)
  return (
    <section className="bar trading rise" style={rise(9)} aria-label="Trading">
      <header>
        <h2>Trading</h2>
        <b data-tone={tone(last.pnl)}>{money(last.pnl)}</b>
        <small>{last.trades} {last.trades === 1 ? 'trade' : 'trades'}</small>
      </header>
      <div className="pnl">
        {data.results.map((r) => (
          <div key={r.day} data-tone={tone(r.pnl)}><span>{weekdayShort(r.day)}</span><b>{r.pnl ? money(r.pnl) : 'No trade'}</b></div>
        ))}
      </div>
      <footer>
        <span>Last 5 days <b data-tone={tone(week)}>{money(week)}</b></span>
        <button className="btn" onClick={() => say('The trading journal is built after Health and Calendar')}><NotePencil size={18} />Journal today<CaretRight size={14} weight="bold" /></button>
      </footer>
    </section>
  )
}

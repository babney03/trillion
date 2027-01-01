import { Plus } from '@phosphor-icons/react'
import { useEffect, useMemo, useRef } from 'react'
import { addDays, clock, dateOf, dayOf, longDate, minutesOf, shortDate, span, weekdayShort } from '../data/dates'
import { on } from '../data/repeat'
import { useStore } from '../data/store'
import type { CalEvent, Day } from '../data/types'
import { ask } from './shell'
import { part } from './util'

/** A strip of days to scroll through, and the chosen day as a timeline. */
export function Schedule({ now, day, pick }: { now: Date; day: Day; pick: (d: Day) => void }) {
  const { events } = useStore()
  const today = dayOf(now)
  const days = useMemo(() => Array.from({ length: 21 }, (_, i) => addDays(today, i)), [today])
  const busy = useMemo(() => new Set(days.filter((d) => on(events, d).length)), [days, events])
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = strip.current
    const el = box?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (box && el) box.scrollTo({ left: el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' })
  }, [day])
  return (
    <>
      <div className="days" ref={strip}>
        {days.map((d) => (
          <button key={d} aria-pressed={d === day} onClick={() => pick(d)} aria-label={longDate(d)}>
            <span>{d === today ? 'Today' : weekdayShort(d)}</span>
            <b>{dateOf(d).getDate()}</b>
            <i data-on={busy.has(d)} />
          </button>
        ))}
      </div>
      <Timeline now={now} day={day} />
    </>
  )
}

/** One day in order, with a line at the time it is now. */
export function Timeline({ now, day }: { now: Date; day: Day }) {
  const { events } = useStore()
  const today = dayOf(now)
  const min = minutesOf(now)
  const list = on(events, day)
  const next = day === today ? list.findIndex((e) => e.start !== undefined && e.end! > min) : -1
  const line = <li className="now" key="now"><span>{clock(min)}</span></li>
  return (
    <>
      <ol className="events">
        {list.flatMap((e, i) => [
          i === next && min < e.start! ? line : null,
          <Event key={e.id} e={e} day={day} min={min} state={day < today ? 'past' : day > today || e.start === undefined ? 'ahead' : e.end! <= min ? 'past' : e.start <= min ? 'now' : 'ahead'} />,
        ])}
        {day === today && next === -1 && list.length > 0 && line}
      </ol>
      {list.length === 0 && <p className="empty">Nothing on {day === today ? 'today' : shortDate(day)}.</p>}
      <button className="btn add" onClick={() => ask({ kind: 'event', day })}><Plus size={16} weight="bold" />Add to this day</button>
    </>
  )
}

export function Event({ e, day, state = 'ahead', min = 0 }: { e: CalEvent; day: Day; state?: 'past' | 'now' | 'ahead'; min?: number }) {
  const mins = e.start === undefined ? 0 : e.end! - e.start
  return (
    <li className="event" data-state={state} style={part(state === 'now' ? (min - e.start!) / mins : 0)}>
      <time>{e.start === undefined ? 'All day' : clock(e.start)}</time>
      <button onClick={() => ask({ kind: 'event', event: e, day })}>{e.title}</button>
      <small>{state === 'now' ? `${span(e.end! - min)} left` : mins ? span(mins) : ''}</small>
    </li>
  )
}

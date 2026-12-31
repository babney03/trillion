import { useEffect, useMemo, useRef } from 'react'
import { addDays, clock, dateOf, dayOf, longDate, minutesOf, shortDate, span, weekdayShort } from '../data/dates'
import { useStore } from '../data/store'
import type { CalEvent, Day } from '../data/types'
import { part } from './util'

/** A strip of days to scroll through, and the chosen day as a timeline. */
export function Schedule({ now, day, pick }: { now: Date; day: Day; pick: (d: Day) => void }) {
  const { data } = useStore()
  const today = dayOf(now)
  const min = minutesOf(now)
  const days = useMemo(() => Array.from({ length: 21 }, (_, i) => addDays(today, i)), [today])
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = strip.current
    const el = box?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (box && el) box.scrollTo({ left: el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' })
  }, [day])

  const list = data.events.filter((e) => e.day === day).sort((a, b) => (a.start ?? -1) - (b.start ?? -1))
  const next = day === today ? list.findIndex((e) => e.start !== undefined && e.end! > min) : -1
  const line = <li className="now" key="now"><span>{clock(min)}</span></li>
  return (
    <>
      <div className="days" ref={strip}>
        {days.map((d) => (
          <button key={d} aria-pressed={d === day} onClick={() => pick(d)} aria-label={longDate(d)}>
            <span>{d === today ? 'Today' : weekdayShort(d)}</span>
            <b>{dateOf(d).getDate()}</b>
            <i data-on={data.events.some((e) => e.day === d)} />
          </button>
        ))}
      </div>
      <ol className="events">
        {list.flatMap((e, i) => [
          i === next && min < e.start! ? line : null,
          <Event key={e.id} e={e} min={min} state={day !== today || e.start === undefined ? 'ahead' : e.end! <= min ? 'past' : e.start <= min ? 'now' : 'ahead'} />,
        ])}
        {day === today && next === -1 && list.length > 0 && line}
      </ol>
      {!list.length && <p className="empty">Nothing booked {day === today ? 'today' : `for ${shortDate(day)}`}. Add something at the top, like “gym 6pm”.</p>}
    </>
  )
}

function Event({ e, state, min }: { e: CalEvent; state: 'past' | 'now' | 'ahead'; min: number }) {
  const mins = e.start === undefined ? 0 : e.end! - e.start
  return (
    <li className="event" data-state={state} style={part(state === 'now' ? (min - e.start!) / mins : 0)}>
      <time>{e.start === undefined ? 'All day' : clock(e.start)}</time>
      <strong>{e.title}</strong>
      <small>{state === 'now' ? `${span(e.end! - min)} left` : mins ? span(mins) : ''}</small>
    </li>
  )
}

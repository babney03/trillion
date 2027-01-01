import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { addDays, dateOf, dayName, dayOf, longDate } from '../data/dates'
import { on, upcoming } from '../data/repeat'
import { useStore } from '../data/store'
import type { Day } from '../data/types'
import { Head } from './Head'
import { Event, Timeline } from './Schedule'
import { TabPanel, type Tab } from './Tabs'
import { rise } from './util'

type Part = 'day' | 'next'
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const firstOf = (day: Day) => `${day.slice(0, 7)}-01`
const title = (day: Day) => dateOf(day).toLocaleDateString('en-CA', { month: 'long', year: 'numeric' })

/** The month, and the day picked from it. */
export function Calendar({ now, start }: { now: Date; start?: Day }) {
  const today = dayOf(now)
  const { events } = useStore()
  const [day, setDay] = useState<Day>(start ?? today)
  const [month, setMonth] = useState(firstOf(start ?? today))
  const [at, setAt] = useState<Part>('day')
  const go = (d: Day) => {
    setDay(d)
    setMonth(firstOf(d))
    setAt('day')
  }
  const step = (n: number) => {
    const d = dateOf(month)
    setMonth(dayOf(new Date(d.getFullYear(), d.getMonth() + n, 1)))
  }
  const cells = useMemo(() => {
    const lead = dateOf(month).getDay()
    const size = new Date(dateOf(month).getFullYear(), dateOf(month).getMonth() + 1, 0).getDate()
    return Array.from({ length: Math.ceil((lead + size) / 7) * 7 }, (_, i) => addDays(month, i - lead)).map((d) => ({ d, list: on(events, d) }))
  }, [month, events])
  const ahead = useMemo(() => upcoming(events, today, 45), [events, today])
  const week = ahead.filter((x) => x.day < addDays(today, 7)).reduce((n, x) => n + x.list.length, 0)
  const booked = on(events, day).length
  const tabs: Tab<Part>[] = [
    { id: 'day', label: dayName(day, today), value: booked ? `${booked} booked` : 'Clear' },
    { id: 'next', label: 'Coming up', value: week ? `${week} in 7 days` : 'Clear' },
  ]
  return (
    <>
      <Head now={now} show={go} />
      <div className="cols cal">
        <section className="panel rise month" style={rise(2)} aria-label="Month">
          <header>
            <h2 aria-live="polite">{title(month)}</h2>
            <button className="btn" disabled={day === today && month === firstOf(today)} onClick={() => go(today)}>Today</button>
            <button className="icon" aria-label="Earlier month" onClick={() => step(-1)}><CaretLeft size={20} weight="bold" /></button>
            <button className="icon" aria-label="Later month" onClick={() => step(1)}><CaretRight size={20} weight="bold" /></button>
          </header>
          <div className="grid">
            {WEEK.map((w) => <abbr key={w} title={w}>{w.slice(0, 3)}</abbr>)}
            {cells.map(({ d, list }) => (
              <button key={d} aria-pressed={d === day} data-today={d === today} data-out={d.slice(0, 7) !== month.slice(0, 7)} aria-label={`${longDate(d)}, ${list.length ? `${list.length} booked` : 'clear'}`} onClick={() => go(d)}>
                <b>{dateOf(d).getDate()}</b>
                {list.slice(0, list.length > 3 ? 2 : 3).map((e) => <span key={e.id}>{e.title}</span>)}
                {list.length > 3 && <span className="more">{list.length - 2} more</span>}
              </button>
            ))}
          </div>
        </section>
        <TabPanel name="calendar" tabs={tabs} at={at} go={setAt} style={rise(4)}>
          {at === 'day' && <Timeline now={now} day={day} />}
          {at === 'next' && (ahead.length === 0
            ? <p className="empty">Nothing in the next 45 days. Type something in the box at the top, such as “dentist Tuesday 2pm”.</p>
            : <div className="ahead">{ahead.map((x) => <div key={x.day}><h3>{dayName(x.day, today)}</h3><ol className="events">{x.list.map((e) => <Event key={e.id} e={e} day={x.day} />)}</ol></div>)}</div>)}
        </TabPanel>
      </div>
    </>
  )
}

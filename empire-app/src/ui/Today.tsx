import { useState } from 'react'
import { checklist, totals } from '../data/checklist'
import { dayOf, minutesOf } from '../data/dates'
import { on } from '../data/repeat'
import { useStore } from '../data/store'
import type { Day } from '../data/types'
import { Checklist } from './Checklist'
import { Food } from './Food'
import { Head } from './Head'
import { Schedule } from './Schedule'
import { TabPanel, type Tab } from './Tabs'
import { int, rise, useMedia } from './util'

type Part = 'schedule' | 'checklist' | 'food' | 'trading'

/** Laptop: the schedule beside one tabbed panel. Phone: everything in the one tabbed panel. */
export function Today({ now }: { now: Date }) {
  const today = dayOf(now)
  const { events, goals, log } = useStore()
  const [chosen, setDay] = useState<Day>(today)
  const day = chosen < today ? today : chosen
  const wide = useMedia('(min-width: 1000px)')
  const [picked, setPicked] = useState<Part | null>(null)
  const at: Part = wide ? (picked && picked !== 'schedule' ? picked : 'checklist') : (picked ?? 'schedule')

  const items = checklist(log(today), goals!)
  const ahead = on(events, today).filter((e) => e.start === undefined || e.end! > minutesOf(now)).length
  const tabs: Tab<Part>[] = [
    { id: 'checklist', label: 'Checklist', value: `${items.filter((i) => i.done).length} of ${items.length}` },
    { id: 'food', label: <>Food<em> and water</em></>, value: `${int(totals(log(today).food).kcal)} cal` },
    { id: 'trading', label: 'Trading', value: 'Not linked' },
  ]
  if (!wide) tabs.unshift({ id: 'schedule', label: 'Schedule', value: ahead ? `${ahead} to go` : 'Clear' })
  const show = (d: Day) => {
    setDay(d)
    setPicked((p) => (wide ? p : 'schedule'))
  }
  const schedule = <Schedule now={now} day={day} pick={setDay} />
  return (
    <>
      <Head now={now} show={show} />
      <div className="cols">
        {wide && <section className="panel rise schedule" style={rise(2)} aria-label="Schedule"><h2>Schedule</h2>{schedule}</section>}
        <TabPanel name="today" tabs={tabs} at={at} go={setPicked} style={rise(wide ? 4 : 2)}>
          {at === 'schedule' && schedule}
          {at === 'checklist' && <Checklist day={today} />}
          {at === 'food' && <Food now={now} day={today} />}
          {at === 'trading' && <p className="empty">Your results and trading journal show here once Empire is linked to Trillion. That is the next part to be built.</p>}
        </TabPanel>
      </div>
    </>
  )
}

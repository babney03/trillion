import { ArrowElbowDownLeft } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { checklist } from '../data/checklist'
import { clock, dayName, dayOf, longDate, minutesOf, span } from '../data/dates'
import { parseQuickAdd } from '../data/quickAdd'
import { on } from '../data/repeat'
import { act, newId, useStore } from '../data/store'
import type { Day, Repeat } from '../data/types'
import { Gear } from './Nav'
import { submit } from './Sheet'
import { say } from './shell'
import { rise } from './util'

export const REPEATS: Record<Repeat, string> = { day: 'every day', weekday: 'every weekday', week: 'every week', month: 'every month', year: 'every year' }
export const leadText = (m: number) => (m === 0 ? 'when it starts' : m % 1440 === 0 ? `${m / 1440} ${m === 1440 ? 'day' : 'days'} before` : `${span(m)} before`)

/** The date, what is left today, and one box that books anything typed in plain words. */
export function Head({ now, show }: { now: Date; show: (d: Day) => void }) {
  const { events, goals, log, prefs } = useStore()
  const today = dayOf(now)
  const left = checklist(log(today), goals!).filter((i) => !i.done).length
  const next = on(events, today).find((e) => e.start !== undefined && e.start > minutesOf(now))
  const [text, setText] = useState('')
  const draft = useMemo(() => (text.trim() ? parseQuickAdd(text, now) : null), [text, now])
  const when = draft && [
    `${draft.repeat ? `${REPEATS[draft.repeat]}${draft.repeat === 'day' || draft.repeat === 'weekday' ? '' : ` from ${dayName(draft.day, today)}`}` : dayName(draft.day, today)}`.replace(/^./, (c) => c.toUpperCase()),
    draft.start !== undefined ? `${clock(draft.start)} to ${clock(draft.end!)}` : 'all day',
  ].join(', ')

  const add = () => {
    if (!draft) return
    say(`${draft.title} added. ${when}`, act.event({ ...draft, id: newId(), remind: draft.remind ?? prefs.remind }))
    show(draft.day)
    setText('')
  }
  return (
    <header className="head panel rise" style={rise(0)}>
      <div>
        <h1>{longDate(today)}</h1>
        <p>
          {left ? `${left} left on your checklist` : 'Checklist done'}
          {next ? `. Next: ${next.title} at ${clock(next.start!)}` : '. Nothing else booked today'}
        </p>
      </div>
      <Gear />
      <form onSubmit={submit(add)} className="quick">
        <input id="quick-add" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add: gym tomorrow 6pm" aria-label="Add to your schedule" autoComplete="off" enterKeyHint="done" />
        <button aria-label="Add" disabled={!draft}><ArrowElbowDownLeft size={20} weight="bold" /></button>
        {text.trim() && <output>{draft ? <><b>{draft.title}</b> {when}{draft.remind !== undefined && `, reminder ${leadText(draft.remind)}`}</> : 'Type what it is, then when'}</output>}
      </form>
    </header>
  )
}

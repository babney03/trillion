import { ArrowElbowDownLeft } from '@phosphor-icons/react'
import { useMemo, useState, type FormEvent } from 'react'
import { checklist } from '../data/checklist'
import { clock, dayName, dayOf, longDate, minutesOf } from '../data/dates'
import { parseQuickAdd } from '../data/quickAdd'
import { newId, useStore } from '../data/store'
import type { Day } from '../data/types'
import { rise } from './util'

/** The date, what is left today, and one box that books anything typed in plain words. */
export function Head({ now, show }: { now: Date; show: (d: Day) => void }) {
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
    <header className="head panel rise" style={rise(0)}>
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

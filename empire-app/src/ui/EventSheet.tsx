import { Trash } from '@phosphor-icons/react'
import { useState } from 'react'
import { clock, dayName, dayOf } from '../data/dates'
import { kindOf } from '../data/quickAdd'
import { act, drop, newId, useStore } from '../data/store'
import type { CalEvent, Day, Repeat } from '../data/types'
import { leadText } from './Head'
import { Pick } from './Pick'
import { Field, Sheet, submit } from './Sheet'
import { say } from './shell'

const hhmm = (min: number) => `${String(Math.floor((min % 1440) / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const LEADS = [0, 5, 10, 15, 30, 60, 120, 1440, 10_080]
const REPEAT: [Repeat | '', string][] = [['', 'Never'], ['day', 'Every day'], ['weekday', 'Every weekday'], ['week', 'Every week'], ['month', 'Every month'], ['year', 'Every year']]

/** Adds or changes something on the schedule. A repeating one can be changed for one day or every time. */
export function EventSheet({ event, day, close }: { event?: CalEvent; day: Day; close: () => void }) {
  const { prefs } = useStore()
  const series = !!event?.repeat
  const [scope, setScope] = useState<'one' | 'all'>('one')
  const nextHour = Math.min(1380, (new Date().getHours() + 1) * 60)
  const [f, setF] = useState({
    title: event?.title ?? '',
    day,
    all: event ? event.start === undefined : false,
    start: hhmm(event?.start ?? (day === dayOf(new Date()) ? nextHour : 540)),
    end: hhmm(event?.end ?? (event?.start ?? (day === dayOf(new Date()) ? nextHour : 540)) + 60),
    repeat: (event?.repeat ?? '') as Repeat | '',
    until: event?.until ?? '',
    remind: event ? event.remind : prefs.remind,
    note: event?.note ?? '',
  })
  const [error, setError] = useState('')
  const up = (x: Partial<typeof f>) => setF((was) => ({ ...was, ...x }))
  const one = series && scope === 'one'
  const today = dayOf(new Date())

  const save = () => {
    const title = f.title.trim()
    if (!title) return setError('Give it a name.')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.day)) return setError('Pick a day.')
    if (!f.all && (!f.start || !f.end)) return setError('Pick a start and an end, or make it all day.')
    if (f.repeat && f.until && f.until < f.day) return setError('The last day is before the first.')
    const start = mins(f.start), end = mins(f.end)
    const next: CalEvent = {
      id: event && !one ? event.id : newId(),
      day: f.day,
      title,
      // An end before the start means it runs past midnight.
      ...(f.all ? {} : { start, end: end > start ? end : end + 1440 }),
      kind: kindOf(title),
      ...(f.repeat && !one ? { repeat: f.repeat, ...(f.until ? { until: f.until } : {}), ...(event?.skip && event.repeat ? { skip: event.skip } : {}) } : {}),
      remind: f.remind,
      ...(f.note.trim() ? { note: f.note.trim().slice(0, 2000) } : {}),
    }
    const undo = act.event(next)
    const unskip = one ? skip() : null
    say(`${title} ${event ? 'changed' : 'added'}. ${dayName(f.day, today)}${f.all ? '' : ` at ${clock(start)}`}`, () => {
      undo()
      unskip?.()
    })
    close()
  }
  const skip = () => act.event({ ...event!, skip: [...(event!.skip ?? []), day] })
  const remove = () => {
    say(`${event!.title} removed${one ? ` from ${dayName(day, today)}` : ''}`, one ? skip() : drop(event!.id))
    close()
  }

  return (
    <Sheet title={event ? 'Change' : 'Add to your schedule'} close={close}>
      <form onSubmit={submit(save)}>
        {series && (
          <Pick label="What to change" value={scope} options={[['one', `Only ${dayName(day, today)}`], ['all', 'Every time']]} set={(s) => {
            setScope(s)
            up({ day: s === 'all' ? event!.day : day })
          }} />
        )}
        <Field label="What"><input value={f.title} data-first onChange={(e) => up({ title: e.target.value.slice(0, 120) })} autoComplete="off" enterKeyHint="done" /></Field>
        <div className="fields">
          <Field label={f.repeat && !one ? 'First day' : 'Day'}><input type="date" required value={f.day} onChange={(e) => up({ day: e.target.value })} /></Field>
          <label className="switch"><input type="checkbox" role="switch" checked={f.all} onChange={(e) => up({ all: e.target.checked })} /><span>All day</span></label>
          {!f.all && <>
            <Field label="Starts"><input type="time" required value={f.start} onChange={(e) => {
              // Moving the start keeps the length.
              const v = e.target.value
              up(v && f.start && f.end ? { start: v, end: hhmm((mins(f.end) - mins(f.start) + mins(v) + 2880) % 1440) } : { start: v })
            }} /></Field>
            <Field label="Ends"><input type="time" required value={f.end} onChange={(e) => up({ end: e.target.value })} /></Field>
          </>}
          <Field label="Reminder">
            <select value={f.remind ?? 'none'} onChange={(e) => up({ remind: e.target.value === 'none' ? null : Number(e.target.value) })}>
              <option value="none">None</option>
              {[...new Set([...LEADS, ...(f.remind === null ? [] : [f.remind])])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{leadText(m).replace(/^./, (c) => c.toUpperCase())}</option>)}
            </select>
          </Field>
          {!one && <Field label="Repeats"><select value={f.repeat} onChange={(e) => up({ repeat: e.target.value as Repeat | '' })}>{REPEAT.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>}
          {!one && f.repeat && <Field label="Last day, if it ends"><input type="date" value={f.until} min={f.day || undefined} onChange={(e) => up({ until: e.target.value })} /></Field>}
        </div>
        {f.all && f.remind !== null && <small>All-day reminders count back from 9:00 am.</small>}
        <Field label="Note"><textarea rows={2} value={f.note} onChange={(e) => up({ note: e.target.value })} /></Field>
        <p role="alert">{error}</p>
        <footer>
          {event && <button type="button" className="btn" onClick={remove}><Trash size={18} />Delete</button>}
          <button className="btn gold">{event ? 'Save' : 'Add'}</button>
        </footer>
      </form>
    </Sheet>
  )
}

import { CaretLeft, CaretRight, Check, PencilSimple, Plus, X } from '@phosphor-icons/react'
import { useState, type CSSProperties } from 'react'
import { checklist, litres, reachedKcal, streak, totals } from '../data/checklist'
import { addDays, clock, dateOf, dayOf, longDate, shortDate, weekdayShort } from '../data/dates'
import { act, drop, isManual, useStore } from '../data/store'
import type { Day } from '../data/types'
import { drink, Food, LastDrink } from './Food'
import { GoalsForm } from './Goals'
import { ask, say } from './shell'
import { TabPanel, type Tab } from './Tabs'
import { int, part, rise, useMedia } from './util'

type Part = 'week' | 'food' | 'water' | 'habits' | 'goals'

/** A week to look back over, and the chosen day to fill in or put right. */
export function Health({ now }: { now: Date }) {
  const today = dayOf(now)
  const { goals, log } = useStore()
  const [chosen, pick] = useState<Day | null>(null)
  const day = chosen ?? today
  const wide = useMedia('(min-width: 1000px)')
  const [picked, setPicked] = useState<Part>('food')
  const at = wide && picked === 'week' ? 'food' : picked
  const l = log(day)
  const items = checklist(l, goals!)
  const hand = items.filter((i) => !i.auto)
  const tabs: Tab<Part>[] = [
    { id: 'food', label: 'Food', value: `${int(totals(l.food).kcal)}${wide ? ' cal' : ''}` },
    { id: 'water', label: 'Water', value: `${litres(l.waterMl)} L` },
    { id: 'habits', label: 'Habits', value: `${hand.filter((i) => i.done).length} of ${hand.length}` },
    { id: 'goals', label: 'Goals', value: int(goals!.kcal) },
  ]
  if (!wide) tabs.unshift({ id: 'week', label: 'Week', value: day === today ? 'Today' : weekdayShort(day) })
  const choose = (d: Day) => pick(d === today ? null : d)
  const week = <Week today={today} day={day} pick={choose} />
  return (
    <div className="cols top">
      {wide && <section className="panel rise week" style={rise(0)} aria-label="Your week">{week}</section>}
      <TabPanel name="health" tabs={tabs} at={at} go={setPicked} style={rise(wide ? 2 : 0)}>
        {day !== today && at !== 'week' && at !== 'goals' && (
          <p className="past">You’re looking at <b>{longDate(day)}</b><button className="link" onClick={() => pick(null)}>Back to today</button></p>
        )}
        {at === 'week' && week}
        {at === 'food' && <Food now={now} day={day} tank={false} />}
        {at === 'water' && <Water now={now} day={day} />}
        {at === 'habits' && <Habits today={today} />}
        {at === 'goals' && <Aims />}
      </TabPanel>
    </div>
  )
}

const METRICS = [['kcal', 'Calories', 'cal'], ['protein', 'Protein', 'g'], ['water', 'Water', 'L']] as const
type Metric = (typeof METRICS)[number][0]

function Week({ today, day, pick }: { today: Day; day: Day; pick: (d: Day) => void }) {
  const { goals, log } = useStore()
  const [metric, setMetric] = useState<Metric>('kcal')
  const [back, setBack] = useState(0)
  const end = addDays(today, -7 * back)
  const days = Array.from({ length: 7 }, (_, i) => addDays(end, i - 6))
  const of = (m: Metric, d: Day) => (m === 'water' ? log(d).waterMl : totals(log(d).food)[m])
  const goal = { kcal: goals!.kcal, protein: goals!.protein, water: goals!.waterMl }
  const text = (m: Metric, v: number) => (m === 'water' ? litres(v) : int(v))
  const met = (v: number) => (metric === 'kcal' ? reachedKcal(v, goal.kcal) : v >= goal[metric])
  const top = Math.max(goal[metric] * 1.12, ...days.map((d) => of(metric, d)))
  /** Days with nothing logged say nothing about what was eaten, and today is not over, so neither counts. */
  const average = (m: Metric) => {
    const v = days.filter((d) => d !== today).map((d) => of(m, d)).filter(Boolean)
    return v.length ? text(m, v.reduce((a, b) => a + b, 0) / v.length) : 'None yet'
  }
  const unit = METRICS.find((m) => m[0] === metric)![2]
  return (
    <div className="weekly">
      <header>
        <h1>{back ? `${shortDate(days[0]).slice(4)} to ${shortDate(end).slice(4)}` : 'Last 7 days'}</h1>
        <button className="icon" aria-label="Earlier" onClick={() => setBack(back + 1)}><CaretLeft size={20} weight="bold" /></button>
        <button className="icon" aria-label="Later" disabled={!back} onClick={() => setBack(back - 1)}><CaretRight size={20} weight="bold" /></button>
      </header>
      <div className="bars" style={{ '--goal': goal[metric] / top } as CSSProperties}>
        <p><span>Goal {text(metric, goal[metric])} {unit}</span></p>
        {days.map((d) => {
          const v = of(metric, d)
          return (
            <button key={d} aria-pressed={d === day} data-met={met(v)} onClick={() => pick(d)} aria-label={`${longDate(d)}: ${text(metric, v)} ${unit}`} style={{ '--h': v / top } as CSSProperties}>
              <span><b>{v ? text(metric, v) : ''}</b><i /></span>
              {d === today ? 'Today' : weekdayShort(d)}
              <small>{dateOf(d).getDate()}</small>
            </button>
          )
        })}
      </div>
      <div className="averages" role="radiogroup" aria-label="Show">
        {METRICS.map(([m, label, u]) => (
          <button key={m} role="radio" aria-checked={m === metric} onClick={() => setMetric(m)}>
            <span>{label}</span><b>{average(m)}{average(m) !== 'None yet' && <small> {u}</small>}</b>
          </button>
        ))}
      </div>
      <small className="foot">Averages leave out today and days with nothing logged.</small>
    </div>
  )
}

function Water({ now, day }: { now: Date; day: Day }) {
  const s = useStore()
  const ml = s.log(day).waterMl
  const goal = s.goals!.waterMl
  return (
    <div className="drinks">
      <div className="water" style={part(ml / goal)}>
        <p>{ml >= goal ? 'Goal reached' : `${litres(goal - ml)} L to go`}<b>{litres(ml)}<small> of {litres(goal)} L</small></b></p>
        <div>
          {[250, 500, 750, 1000].map((n) => <button key={n} className="btn" onClick={() => drink(day, n, now)}><Plus size={14} weight="bold" />{n === 1000 ? '1 L' : `${n} ml`}</button>)}
          <LastDrink day={day} />
        </div>
      </div>
      <div className="eaten">
        <h3>{day === dayOf(now) ? 'Drunk today' : `Drunk ${shortDate(day)}`}</h3>
        {s.water(day).length === 0 && <p className="empty">No water logged yet.</p>}
        {s.water(day).map((w) => (
          <div key={w.id} className="row">
            <time>{clock(w.at)}</time>
            <span>{w.ml < 1000 ? `${w.ml} ml` : `${litres(w.ml)} L`}</span>
            <button className="icon" aria-label={`Remove ${w.ml} ml`} onClick={() => say(`${w.ml} ml removed`, drop(w.id))}><X size={16} /></button>
          </div>
        ))}
      </div>
    </div>
  )
}

const SHORT: Record<string, string> = { kcal: 'Calories', protein: 'Protein', water: 'Water', study: 'Study trading', read: 'Read 20 min', sleep: 'Sleep 8 h' }

/** The checklist over a week. Tapping fills in a day that was missed. */
function Habits({ today }: { today: Day }) {
  const { goals, log } = useStore()
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))
  const week = days.map((d) => checklist(log(d), goals!))
  return (
    <table className="habits">
      <thead>
        <tr><th scope="col">Last 7 days</th>{days.map((d) => <th key={d} scope="col" data-today={d === today}>{weekdayShort(d).slice(0, 2)}<b>{dateOf(d).getDate()}</b></th>)}<th scope="col">In a row</th></tr>
      </thead>
      <tbody>
        {week[6].map((item, row) => {
          const run = streak((n) => checklist(log(addDays(today, -n)), goals!)[row].done)
          return (
            <tr key={item.id}>
              <th scope="row">{SHORT[item.id] ?? item.label}</th>
              {days.map((d, i) => {
                const it = week[i][row]
                const mark = <i data-done={it.done} style={part(it.part ?? 0)} data-auto={it.auto}>{it.done && <Check size={14} weight="bold" />}</i>
                return (
                  <td key={d}>
                    {isManual(it.id)
                      ? <button role="checkbox" aria-checked={it.done} aria-label={`${item.label}, ${shortDate(d)}`} onClick={() => isManual(it.id) && act.tick(d, it.id, !it.done)}>{mark}</button>
                      : <span role="img" aria-label={`${item.label}, ${shortDate(d)}: ${it.detail}`}>{mark}</span>}
                  </td>
                )
              })}
              <td data-run={run > 1}>{run || ''}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function Aims() {
  const { goals, meals } = useStore()
  return (
    <div className="aims">
      <div>
        <h3>Each day</h3>
        <GoalsForm key={JSON.stringify(goals)} goals={goals} button="Save goals" save={(g) => say('Goals saved', act.setting('goals', g))} />
      </div>
      <div className="eaten">
        <h3>Saved meals</h3>
        {meals.length === 0 && <p className="empty">None yet. Save what you eat often and it becomes one tap.</p>}
        {meals.map((m) => (
          <div key={m.id} className="row">
            <button className="name" onClick={() => ask({ kind: 'meal', meal: m })}>{m.name}</button>
            <small>{int(m.kcal)} cal, {int(m.protein)} g protein</small>
            <button className="icon" aria-label={`Change ${m.name}`} onClick={() => ask({ kind: 'meal', meal: m })}><PencilSimple size={17} /></button>
          </div>
        ))}
        <button className="btn add" onClick={() => ask({ kind: 'meal' })}><Plus size={16} weight="bold" />New saved meal</button>
      </div>
    </div>
  )
}

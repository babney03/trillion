import { ArrowUUpLeft, Barcode, PencilSimpleLine, Plus, X } from '@phosphor-icons/react'
import { litres, totals } from '../data/checklist'
import { clock, dayOf, minutesOf, shortDate } from '../data/dates'
import { act, drop, useStore } from '../data/store'
import type { Day } from '../data/types'
import { ask, say } from './shell'
import { int, part } from './util'

const REST = [['protein', 'Protein'], ['carbs', 'Carbs'], ['fat', 'Fat'], ['sugar', 'Sugar']] as const

/** Something logged for an earlier day is filed at noon, since nobody remembers the minute. */
export const timeFor = (day: Day, now: Date) => (day === dayOf(now) ? minutesOf(now) : 720)

export const drink = (day: Day, ml: number, now: Date) => say(`${litres(ml)} L of water added`, act.water(day, ml, timeFor(day, now)))

export function Food({ now, day, tank = true }: { now: Date; day: Day; tank?: boolean }) {
  const s = useStore()
  const log = s.log(day)
  const goals = s.goals!
  const t = totals(log.food)
  const left = goals.kcal - t.kcal
  const today = day === dayOf(now)
  return (
    <div className="food" data-tank={tank}>
      <div className="macros">
        <div className="kcal" data-over={left < -goals.kcal * 0.1}>
          <p><b>{int(t.kcal)}</b> of {int(goals.kcal)} calories</p>
          <span>{left >= 0 ? `${int(left)} left` : `${int(-left)} over`}</span>
          <i className="track" style={part(t.kcal / goals.kcal)} />
        </div>
        {REST.map(([k, label]) => (
          <div key={k} data-k={k} data-over={k === 'sugar' && t.sugar > goals.sugar}>
            <span>{label}</span>
            <b>{int(t[k])}<small> of {k === 'sugar' ? 'max ' : ''}{int(goals[k])} g</small></b>
            <i className="track" style={part(goals[k] ? t[k] / goals[k] : 0)} />
          </div>
        ))}
      </div>
      {tank && (
        <div className="water" style={part(log.waterMl / goals.waterMl)}>
          <p>Water<b>{litres(log.waterMl)}<small> of {litres(goals.waterMl)} L</small></b></p>
          <div>
            <button className="btn" onClick={() => drink(day, 250, now)}><Plus size={14} weight="bold" />250 ml</button>
            <button className="btn" onClick={() => drink(day, 500, now)}><Plus size={14} weight="bold" />500 ml</button>
            <LastDrink day={day} />
          </div>
        </div>
      )}
      <div className="meals">
        <button className="btn gold" onClick={() => ask({ kind: 'scan', day })}><Barcode size={20} />Scan</button>
        <div className="scroller">
          {s.meals.map((m) => <button key={m.id} className="btn" onClick={() => say(`${m.name} added, ${int(m.kcal)} calories`, act.eat(day, m, timeFor(day, now)))}>{m.name}</button>)}
          <button className="btn" onClick={() => ask({ kind: 'type', day })}><PencilSimpleLine size={17} />Type it in</button>
        </div>
      </div>
      <div className="eaten">
        <h3>{today ? 'Eaten today' : `Eaten ${shortDate(day)}`}</h3>
        {log.food.length === 0 && <p className="empty">Nothing yet. {s.meals.length ? 'Scan something or tap a saved meal.' : 'Scan a package, or type a meal in once and save it for one tap next time.'}</p>}
        {[...log.food].reverse().map((f) => (
          <div key={f.id} className="row">
            <time>{clock(f.at)}</time>
            <button className="name" onClick={() => ask({ kind: 'food', day, food: f })}>{f.name}</button>
            <small>{int(f.kcal)} cal, {int(f.protein)} g protein</small>
            <button className="icon" aria-label={`Remove ${f.name}`} onClick={() => say(`${f.name} removed`, drop(f.id))}><X size={16} /></button>
          </div>
        ))}
      </div>
    </div>
  )
}

export function LastDrink({ day }: { day: Day }) {
  const last = useStore().water(day)[0]
  return (
    <button className="btn" disabled={!last} onClick={() => last && say(`${litres(last.ml)} L taken back`, drop(last.id))} aria-label="Take back the last drink">
      <ArrowUUpLeft size={15} weight="bold" />Undo
    </button>
  )
}

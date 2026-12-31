import { Barcode, Minus, Plus, X } from '@phosphor-icons/react'
import { litres, totals } from '../data/checklist'
import { clock, minutesOf } from '../data/dates'
import { newId, useStore } from '../data/store'
import { int, part } from './util'

const REST = [['protein', 'Protein'], ['carbs', 'Carbs'], ['fat', 'Fat'], ['sugar', 'Sugar']] as const

export function Food({ now }: { now: Date }) {
  const { data, act, say } = useStore()
  const { today: log, goals } = data
  const t = totals(log.food)
  const left = goals.kcal - t.kcal
  const water = (ml: number) => {
    act({ type: 'water', ml })
    if (ml > 0) say(`${ml} ml of water added`, { type: 'water', ml: -ml })
  }
  return (
    <div className="food">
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
            <i className="track" style={part(t[k] / goals[k])} />
          </div>
        ))}
      </div>
      <div className="water" style={part(log.waterMl / goals.waterMl)}>
        <p>Water<b>{litres(log.waterMl)}<small> of {litres(goals.waterMl)} L</small></b></p>
        <div>
          <button className="btn" onClick={() => water(250)}><Plus size={14} weight="bold" />250 ml</button>
          <button className="btn" onClick={() => water(500)}><Plus size={14} weight="bold" />500 ml</button>
          <button className="btn" onClick={() => water(-250)} disabled={!log.waterMl} aria-label="Take away 250 ml"><Minus size={14} weight="bold" />250 ml</button>
        </div>
      </div>
      <div className="meals">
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
      <div className="eaten">
        <h3>Eaten today</h3>
        {log.food.length === 0 && <p className="empty">Nothing yet. Scan something or tap a saved meal.</p>}
        {[...log.food].reverse().map((f) => (
          <div key={f.id} className="row">
            <time>{clock(f.at)}</time>
            <span>{f.name}</span>
            <small>{int(f.kcal)} cal, {int(f.protein)} g protein</small>
            <button aria-label={`Remove ${f.name}`} onClick={() => {
              act({ type: 'uneat', id: f.id })
              say(`${f.name} removed`, { type: 'eat', id: f.id, meal: f, at: f.at })
            }}><X size={16} /></button>
          </div>
        ))}
      </div>
    </div>
  )
}

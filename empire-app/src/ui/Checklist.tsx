import { Check } from '@phosphor-icons/react'
import { checklist } from '../data/checklist'
import { act, useStore } from '../data/store'
import type { Day, ManualItem } from '../data/types'
import { part } from './util'

export function Checklist({ day }: { day: Day }) {
  const s = useStore()
  const items = checklist(s.log(day), s.goals!)
  return (
    <div className="two">
      <div>
        <h3>Tap when it’s done</h3>
        {items.filter((i) => !i.auto).map((it) => (
          <button key={it.id} className="row check" role="checkbox" aria-checked={it.done} data-done={it.done} onClick={() => act.tick(day, it.id as ManualItem, !it.done)}>
            <span className="seal"><Check size={15} weight="bold" /></span>
            {it.label}
          </button>
        ))}
      </div>
      <div>
        <h3>Ticks itself</h3>
        {items.filter((i) => i.auto).map((it) => (
          <div key={it.id} className="row check" data-done={it.done} style={part(it.part ?? 0)}>
            <span className="seal ring">{it.done && <Check size={15} weight="bold" />}</span>
            <span>{it.label}<small>{it.detail}</small></span>
          </div>
        ))}
      </div>
    </div>
  )
}

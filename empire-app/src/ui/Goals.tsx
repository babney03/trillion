import { useMemo, useState } from 'react'
import { litres } from '../data/checklist'
import type { Goals as G } from '../data/types'
import { NumberField, submit } from './Sheet'

type Text = Record<keyof G, string>
const FIELDS: [keyof G, string, string, number, number][] = [
  ['kcal', 'Calories', 'cal', 800, 10_000],
  ['protein', 'Protein', 'g', 10, 600],
  ['waterMl', 'Water', 'L', 0.5, 15],
  ['carbs', 'Carbs', 'g', 0, 1500],
  ['fat', 'Fat', 'g', 0, 500],
  ['sugar', 'Sugar, at most', 'g', 0, 500],
]

/** Carbs, fat and a sugar limit that add up to the calories, so only the first two have to be typed. */
const rest = (kcal: number, protein: number) => {
  const fat = Math.round((kcal * 0.3) / 9)
  return { fat, carbs: Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4)), sugar: Math.round((kcal * 0.1) / 4) }
}

export function GoalsForm({ goals, save, button }: { goals?: G; save: (g: G) => void; button: string }) {
  const start = useMemo<Text>(() => (goals
    ? { kcal: `${goals.kcal}`, protein: `${goals.protein}`, waterMl: litres(goals.waterMl), carbs: `${goals.carbs}`, fat: `${goals.fat}`, sugar: `${goals.sugar}` }
    : { kcal: '', protein: '', waterMl: '3', carbs: '', fat: '', sugar: '' }), [goals])
  const [t, setT] = useState(start)
  const [error, setError] = useState('')
  const fill = Number(t.kcal) >= 800 && Number(t.protein) >= 10 ? rest(Number(t.kcal), Number(t.protein)) : null
  const value = (k: keyof G) => (t[k] === '' && fill && k in fill ? fill[k as keyof typeof fill] : t[k] === '' ? NaN : Number(t[k]))
  const go = () => {
    for (const [k, label, unit, min, max] of FIELDS) if (!(value(k) >= min && value(k) <= max)) return setError(`${label.split(',')[0]} should be between ${min} and ${max} ${unit}.`)
    setError('')
    save({ kcal: value('kcal'), protein: value('protein'), carbs: value('carbs'), fat: value('fat'), sugar: value('sugar'), waterMl: Math.round(value('waterMl') * 1000) })
  }
  return (
    <form className="goals" onSubmit={submit(go)}>
      <div className="fields">
        {FIELDS.map(([k, label, unit], i) => (
          <NumberField key={k} label={label} unit={unit} value={t[k]} first={i === 0} placeholder={fill && k in fill ? `${fill[k as keyof typeof fill]}` : ''} set={(v) => setT({ ...t, [k]: v })} />
        ))}
      </div>
      {!goals && <small>Leave carbs, fat and sugar empty to use the numbers worked out from your calories.</small>}
      <p role="alert">{error}</p>
      <button className="btn gold">{button}</button>
    </form>
  )
}

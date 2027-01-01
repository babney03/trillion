import { Trash } from '@phosphor-icons/react'
import { useState } from 'react'
import { api, Offline } from '../data/api'
import { barcode } from '../data/barcode'
import { portion } from '../data/checklist'
import { act, drop, getView } from '../data/store'
import type { Day, FoodEntry, Macros, Meal, Product } from '../data/types'
import { timeFor } from './Food'
import { Scanner } from './Scanner'
import { Field, NumberField, Sheet, submit } from './Sheet'
import { say } from './shell'
import { int } from './util'

const NUMBERS: [keyof Macros, string, string][] = [['kcal', 'Calories', 'cal'], ['protein', 'Protein', 'g'], ['carbs', 'Carbs', 'g'], ['fat', 'Fat', 'g'], ['sugar', 'Sugar', 'g']]
type Text = Record<keyof Macros, string>
const asText = (m?: Macros): Text => Object.fromEntries(NUMBERS.map(([k]) => [k, m ? `${m[k]}` : ''])) as Text
/** Empty means none, except for calories, which have to be there. */
const asNumbers = (t: Text): Macros | null => (t.kcal === '' || NUMBERS.some(([k]) => !(Number(t[k]) >= 0 && Number(t[k]) < 20_000)) ? null : (Object.fromEntries(NUMBERS.map(([k]) => [k, Number(t[k])])) as unknown as Macros))
const trim = (x: number) => `${Math.round(x * 10) / 10}`

/** Typing a food or a saved meal, or putting one right. */
export function FoodForm({ day, food, meal, mode, close }: { day: Day; food?: FoodEntry; meal?: Meal; mode: 'type' | 'food' | 'meal'; close: () => void }) {
  const was = food ?? meal
  const [name, setName] = useState(was?.name ?? '')
  const [t, setT] = useState(asText(was))
  const [keep, setKeep] = useState(mode === 'type')
  const [error, setError] = useState('')
  const save = () => {
    const m = asNumbers(t)
    if (!name.trim()) return setError('Give it a name.')
    if (!m) return setError('Fill in the calories. Leave anything else empty if you don’t know it.')
    const f = { name: name.trim().slice(0, 80), ...m }
    if (mode === 'meal') say(`${f.name} saved`, act.meal(f, meal?.id))
    else if (food) say(`${f.name} changed`, act.editFood(day, { ...f, id: food.id, at: food.at }))
    else {
      const a = act.eat(day, f, timeFor(day, new Date()))
      const b = keep ? act.meal(f) : null
      say(`${f.name} added, ${int(f.kcal)} calories`, () => {
        a()
        b?.()
      })
    }
    close()
  }
  const remove = () => {
    say(`${was!.name} removed`, drop(was!.id))
    close()
  }
  return (
    <Sheet title={mode === 'meal' ? (meal ? 'Change saved meal' : 'New saved meal') : food ? 'Change' : 'Type it in'} close={close}>
      <form onSubmit={submit(save)}>
        <Field label="Name"><input value={name} data-first onChange={(e) => setName(e.target.value)} autoComplete="off" autoCapitalize="sentences" /></Field>
        <div className="fields">{NUMBERS.map(([k, label, unit]) => <NumberField key={k} label={label} unit={unit} value={t[k]} set={(v) => setT({ ...t, [k]: v })} />)}</div>
        {mode === 'type' && <label className="switch"><input type="checkbox" role="switch" checked={keep} onChange={(e) => setKeep(e.target.checked)} /><span>Keep as a saved meal, one tap next time</span></label>}
        <p role="alert">{error}</p>
        <footer>
          {was && <button type="button" className="btn" onClick={remove}><Trash size={18} />Delete</button>}
          <button className="btn gold">{was || mode === 'meal' ? 'Save' : 'Add'}</button>
        </footer>
      </form>
    </Sheet>
  )
}

type Step = { at: 'scan'; error?: string } | { at: 'looking'; code: string } | { at: 'amount'; product: Product } | { at: 'label'; code: string; why: string; product?: Product }

/** Barcode, then how much. An unknown one is typed in from its label once and remembered. */
export function ScanSheet({ day, close }: { day: Day; close: () => void }) {
  const [step, setStep] = useState<Step>({ at: 'scan' })
  const [typed, setTyped] = useState('')
  const find = (code: string) => {
    const known = getView().product(code)
    if (known) return setStep({ at: 'amount', product: known })
    setStep({ at: 'looking', code })
    api<{ product: Product | null }>(`food?code=${code}`).then(
      ({ product }) => {
        if (!product) return setStep({ at: 'label', code, why: 'This one isn’t in the food list yet. Copy the label once and Empire remembers it.' })
        act.product(product)
        setStep({ at: 'amount', product })
      },
      (e) => setStep({ at: 'label', code, why: e instanceof Offline ? 'You’re offline, so it can’t be looked up. Copy the label, or try again later.' : e.message }),
    )
  }
  const title = step.at === 'amount' ? step.product.name : step.at === 'label' ? 'From the label' : 'Scan a barcode'
  return (
    <Sheet title={title} close={close} key={step.at}>
      {step.at === 'scan' && (
        <form onSubmit={submit(() => {
          const code = barcode(typed) ?? barcode(typed, true)
          if (code) find(code)
          else setStep({ at: 'scan', error: 'That number isn’t right. Check every digit under the bars.' })
        })}>
          <Scanner found={find} />
          <Field label="Or type the number under the bars">
            <div className="inline"><input inputMode="numeric" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /><button className="btn" disabled={typed.replace(/\D/g, '').length < 6}>Find</button></div>
          </Field>
          <p role="alert">{step.error}</p>
        </form>
      )}
      {step.at === 'looking' && <p className="empty">Looking up {step.code}</p>}
      {step.at === 'amount' && <Amount product={step.product} day={day} close={close} fix={() => setStep({ at: 'label', code: step.product.code, why: 'Correct the numbers and Empire uses yours from now on.', product: step.product })} />}
      {step.at === 'label' && <Label code={step.code} why={step.why} product={step.product} done={(product) => {
        act.product(product)
        setStep({ at: 'amount', product })
      }} />}
    </Sheet>
  )
}

function Amount({ product: p, day, close, fix }: { product: Product; day: Day; close: () => void; fix: () => void }) {
  const [grams, setGrams] = useState(trim(p.serving ?? 100))
  const [count, setCount] = useState('1')
  const [keep, setKeep] = useState(false)
  const g = Number(grams)
  const m = portion(p.per100, g || 0)
  const add = () => {
    if (!(g > 0 && g < 5000)) return
    const f = { name: p.name, ...m }
    const a = act.eat(day, f, timeFor(day, new Date()))
    const b = keep ? act.meal(f) : null
    say(`${p.name} added, ${int(m.kcal)} calories`, () => {
      a()
      b?.()
    })
    close()
  }
  return (
    <form onSubmit={submit(add)}>
      <p className="of">{[p.brand, p.servingText && `1 serving is ${p.servingText}`].filter(Boolean).join('. ') || 'How much did you have?'}</p>
      <div className="fields">
        {p.serving && <NumberField label="Servings" unit="" first value={count} set={(v) => {
          setCount(v)
          setGrams(trim(Number(v) * p.serving!))
        }} />}
        <NumberField label="Amount" unit="g or ml" first={!p.serving} value={grams} set={(v) => {
          setGrams(v)
          if (p.serving) setCount(`${Math.round((Number(v) / p.serving) * 100) / 100}`)
        }} />
      </div>
      <dl className="result">{NUMBERS.map(([k, label, unit]) => <div key={k}><dt>{label}</dt><dd>{k === 'kcal' ? int(m.kcal) : trim(m[k])}<small> {unit}</small></dd></div>)}</dl>
      <label className="switch"><input type="checkbox" role="switch" checked={keep} onChange={(e) => setKeep(e.target.checked)} /><span>Keep this amount as a saved meal</span></label>
      <footer>
        <button type="button" className="btn" onClick={fix}>Numbers wrong?</button>
        <button className="btn gold" disabled={!(g > 0 && g < 5000)}>Add</button>
      </footer>
    </form>
  )
}

function Label({ code, why, product, done }: { code: string; why: string; product?: Product; done: (p: Product) => void }) {
  const base = product?.serving ?? 100
  const [name, setName] = useState(product?.name ?? '')
  const [grams, setGrams] = useState(product ? trim(base) : '')
  const [t, setT] = useState(asText(product && portion(product.per100, base)))
  const [error, setError] = useState('')
  const save = () => {
    const m = asNumbers(t)
    const g = Number(grams)
    if (!name.trim()) return setError('Give it a name.')
    if (!(g > 0 && g < 5000)) return setError('Type the serving size in grams or ml, as printed on the label.')
    if (!m) return setError('Fill in the calories.')
    if (m.kcal / g > 9.5) return setError('That is more calories than the serving could hold. Check the serving size.')
    const per = Object.fromEntries(NUMBERS.map(([k]) => [k, Math.round((m[k] / g) * 10_000) / 100])) as unknown as Macros
    done({ code, name: name.trim().slice(0, 80), ...(product?.brand ? { brand: product.brand } : {}), per100: per, serving: g, servingText: `${trim(g)} g or ml` })
  }
  return (
    <form onSubmit={submit(save)}>
      <p className="of">{why}</p>
      <Field label="Name"><input value={name} data-first onChange={(e) => setName(e.target.value)} autoComplete="off" autoCapitalize="sentences" /></Field>
      <div className="fields">
        <NumberField label="Serving size" unit="g or ml" value={grams} set={setGrams} />
        {NUMBERS.map(([k, label, unit]) => <NumberField key={k} label={label} unit={unit} value={t[k]} set={(v) => setT({ ...t, [k]: v })} />)}
      </div>
      <p role="alert">{error}</p>
      <footer><button className="btn gold">Save label</button></footer>
    </form>
  )
}

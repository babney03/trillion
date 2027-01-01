import { useCallback, useEffect, useRef, useState } from 'react'
import { addDays, dayOf } from './data/dates'
import { firstLook, keepPush, own, seenNow, stale, type Gate } from './data/device'
import { keepInStep, sync, useStore } from './data/store'
import { Backdrop, useSky, type SkyChoice } from './ui/Backdrop'
import { Calendar } from './ui/Calendar'
import { EventSheet } from './ui/EventSheet'
import { DeviceSetup, FirstRun } from './ui/FirstRun'
import { FoodForm, ScanSheet } from './ui/FoodSheet'
import { Health } from './ui/Health'
import { Lock, Setup } from './ui/Lock'
import { AREAS, Nav, type Area } from './ui/Nav'
import { Settings } from './ui/Settings'
import { ask, hush, useShell } from './ui/shell'
import { Today } from './ui/Today'
import { useNow } from './ui/util'
import { Welcome } from './ui/Welcome'

const CODE = new URLSearchParams(location.hash.slice(1)).get('setup') ?? ''

/** The area in the address, so the back button and a tapped reminder both work: #calendar-2027-01-05. */
function useArea(): { area: Area; day?: string; go: (a: Area) => void } {
  const read = () => {
    const m = /^#([a-z]+)(?:-(\d{4}-\d{2}-\d{2}))?$/.exec(location.hash)
    return { area: (AREAS.find((a) => a.id === m?.[1])?.id ?? 'today') as Area, day: m?.[2] }
  }
  const [at, setAt] = useState(read)
  useEffect(() => {
    const f = () => setAt(read())
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  return { ...at, go: (a) => { location.hash = a === 'today' ? '' : a } }
}

export function App() {
  const [gate, setGate] = useState<Gate>('loading')
  const [choice, setChoice] = useState<SkyChoice>(() => (own.get('sky') as SkyChoice) ?? 'auto')
  const [entered, setEntered] = useState(false)
  const [asked, setAsked] = useState(() => !!own.get('asked'))
  const sky = useSky(choice)
  const s = useStore()
  const look = useCallback(() => void firstLook().then(setGate), [])
  useEffect(look, [look])

  const lock = useCallback(() => {
    ask(null)
    hush()
    setEntered(false)
    setGate('locked')
  }, [])
  const open = () => {
    own.set('in', '1')
    seenNow()
    if (CODE) history.replaceState(null, '', '/')
    setGate('open')
  }
  useEffect(() => {
    if (gate !== 'open') return
    seenNow()
    const stop = keepInStep()
    keepPush().catch(() => {})
    const mark = setInterval(() => document.visibilityState === 'visible' && seenNow(), 60_000)
    const back = () => {
      if (document.visibilityState === 'hidden') seenNow()
      else if (stale()) lock()
    }
    document.addEventListener('visibilitychange', back)
    return () => {
      stop()
      clearInterval(mark)
      document.removeEventListener('visibilitychange', back)
    }
  }, [gate, lock])
  useEffect(() => {
    if (gate === 'open' && s.status === 'signed-out') lock()
  }, [gate, s.status, lock])

  const ready = gate === 'open' && !!s.goals && asked
  return (
    <div className="app" data-sky={sky} data-open={ready ? entered : gate !== 'loading'}>
      <Backdrop sky={sky} />
      {gate === 'setup' && <Setup code={CODE} open={open} have={look} />}
      {gate === 'locked' && <Lock open={open} />}
      {gate === 'offline' && <Wait text="Empire needs the internet the first time it opens on a device." again={look} />}
      {gate === 'open' && !s.goals && (s.synced ? <FirstRun /> : <Wait text={s.status === 'offline' || s.status === 'error' ? 'Can’t reach your saved things. Check the internet.' : ''} again={() => void sync()} />)}
      {gate === 'open' && s.goals && !asked && <DeviceSetup done={() => setAsked(true)} />}
      {ready && <Inside lock={lock} sky={choice} setSky={(c) => {
        own.set('sky', c)
        setChoice(c)
      }} entered={() => setEntered(true)} name={s.name} />}
    </div>
  )
}

function Wait({ text, again }: { text: string; again: () => void }) {
  if (!text) return <section className="gate"><p className="wait">Getting your things</p></section>
  return <section className="gate"><div className="panel"><h1>Empire</h1><p>{text}</p><button className="btn" onClick={again}>Try again</button></div></section>
}

function Inside({ lock, sky, setSky, entered, name }: { lock: () => void; sky: SkyChoice; setSky: (s: SkyChoice) => void; entered: () => void; name: string }) {
  const now = useNow()
  const { area, day, go } = useArea()
  const { sheet } = useShell()
  const close = useCallback(() => ask(null), [])
  const done = useRef(entered)
  const later = AREAS.find((a) => a.id === area)!
  // Yesterday is still "today" until the page notices midnight, so everything below takes its day from one clock.
  const today = dayOf(now)
  // Braces on purpose: newer browsers return a promise from scrollTo, which React would take for a clean-up.
  useEffect(() => {
    scrollTo(0, 0)
  }, [area])
  return (
    <>
      <Nav area={area} go={go} />
      <main>
        {area === 'today' && <Today now={now} />}
        {area === 'health' && <Health now={now} />}
        {area === 'calendar' && <Calendar key={day} now={now} start={day && day > addDays(today, -4000) ? day : undefined} />}
        {later.soon && (
          <section className="later">
            <div className="panel"><h1>{later.label}</h1><p>{later.soon}</p><button className="btn" onClick={() => go('today')}>Back to Today</button></div>
          </section>
        )}
      </main>
      {sheet?.kind === 'event' && <EventSheet event={sheet.event} day={sheet.day} close={close} />}
      {sheet?.kind === 'scan' && <ScanSheet day={sheet.day} close={close} />}
      {sheet?.kind === 'type' && <FoodForm mode="type" day={sheet.day} close={close} />}
      {sheet?.kind === 'food' && <FoodForm mode="food" day={sheet.day} food={sheet.food} close={close} />}
      {sheet?.kind === 'meal' && <FoodForm mode="meal" day={today} meal={sheet.meal} close={close} />}
      {sheet?.kind === 'settings' && <Settings close={close} sky={sky} setSky={setSky} lock={lock} />}
      <Notice />
      <Welcome name={name} done={done.current} />
    </>
  )
}

function Notice() {
  const { note } = useShell()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Shown above an open sheet as well, which only the browser's top layer can do.
    const el = box.current
    if (el?.showPopover) {
      if (el.matches(':popover-open')) el.hidePopover()
      if (note) el.showPopover()
    }
    if (!note) return
    const t = setTimeout(hush, 5000)
    return () => clearTimeout(t)
  }, [note])
  return (
    <div className="notice" role="status" ref={box} {...{ popover: 'manual' }}>
      {note && (
        <div className="panel" key={note.id}>
          <span>{note.text}</span>
          {note.undo && <button className="link" onClick={() => { note.undo!(); hush() }}>Undo</button>}
        </div>
      )}
    </div>
  )
}

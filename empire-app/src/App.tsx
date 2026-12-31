import { useCallback, useEffect, useState } from 'react'
import { useStore } from './data/store'
import { Backdrop, useSky, type SkyChoice } from './ui/Backdrop'
import { AREAS, Nav, type Area } from './ui/Nav'
import { Today } from './ui/Today'
import { Welcome } from './ui/Welcome'

const NEXT: SkyChoice[] = ['auto', 'day', 'night']

export function App() {
  const [area, setArea] = useState<Area>('today')
  const [choice, setChoice] = useState<SkyChoice>('auto')
  const [open, setOpen] = useState(false)
  const sky = useSky(choice)
  const entered = useCallback(() => setOpen(true), [])

  return (
    <div className="app" data-sky={sky} data-open={open}>
      <Backdrop sky={sky} />
      <Nav area={area} go={setArea} choice={choice} cycle={() => setChoice(NEXT[(NEXT.indexOf(choice) + 1) % 3])} />
      <main>{area === 'today' ? <Today /> : <Later area={area} back={() => setArea('today')} />}</main>
      <Notice />
      <Welcome done={entered} />
    </div>
  )
}

function Later({ area, back }: { area: Area; back: () => void }) {
  const a = AREAS.find((x) => x.id === area)!
  return (
    <section className="later">
      <div className="panel">
        <h1>{a.label}</h1>
        <p>{a.soon}</p>
        <button className="btn" onClick={back}>Back to Today</button>
      </div>
    </section>
  )
}

function Notice() {
  const { note, act, hush } = useStore()
  useEffect(() => {
    if (!note) return
    const t = setTimeout(hush, 5000)
    return () => clearTimeout(t)
  }, [note, hush])
  return (
    <div className="notice" role="status">
      {note && (
        <div className="panel" key={note.id}>
          <span>{note.text}</span>
          {note.undo && <button className="link" onClick={() => { act(note.undo!); hush() }}>Undo</button>}
        </div>
      )}
    </div>
  )
}

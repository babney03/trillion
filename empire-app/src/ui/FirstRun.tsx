import { BellRinging, Check, Export, FingerprintSimple, PlusSquare } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { addFace, canFace, deviceName, faceName, hasFace, own, pushState, turnOnPush, type Push } from '../data/device'
import { act, useStore } from '../data/store'
import { GoalsForm } from './Goals'

/** Shown once: a name for the welcome, and the numbers to aim for. */
export function FirstRun() {
  const { name } = useStore()
  const [who, setWho] = useState(name)
  return (
    <section className="gate">
      <div className="panel wide">
        <h1>Your goals</h1>
        <p>What you want to reach each day. You can change these any time in Health.</p>
        <label className="field"><span>Name for the welcome</span><input value={who} onChange={(e) => setWho(e.target.value.slice(0, 30))} autoComplete="given-name" autoCapitalize="words" /></label>
        <GoalsForm button="Save and continue" save={(g) => {
          if (who.trim()) act.setting('profile', { name: who.trim() })
          act.setting('goals', g)
        }} />
      </div>
    </section>
  )
}

/** Once on every device: reminders and opening with a face. */
export function DeviceSetup({ done }: { done: () => void }) {
  const end = () => {
    own.set('asked', '1')
    done()
  }
  return (
    <section className="gate">
      <div className="panel wide">
        <h1>This {deviceName}</h1>
        <DeviceOptions />
        <button className="btn gold" onClick={end}>Open Empire</button>
      </div>
    </section>
  )
}

/** Notifications and Face ID for this device. Also used in Settings. */
export function DeviceOptions() {
  const [push, setPush] = useState<Push | null>(null)
  const [face, setFace] = useState<'on' | 'off' | 'none' | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const look = () => void Promise.all([pushState().catch((): Push => 'off'), canFace()]).then(([p, f]) => {
    setPush(p)
    setFace(hasFace() ? 'on' : f ? 'off' : 'none')
  })
  useEffect(look, [])
  const run = (f: () => Promise<void>, no: string) => {
    setBusy(true)
    setError('')
    f().catch((e) => {
      console.error(e)
      setError(e instanceof DOMException ? no : e.message)
    }).finally(() => {
      setBusy(false)
      look()
    })
  }
  if (!push) return <div className="options" />
  return (
    <div className="options">
      {push === 'home-screen' ? (
        <div>
          <PlusSquare size={26} />
          <p><b>Put Empire on your Home Screen first</b><small>Tap the Share button <Export size={15} aria-label="(square with an arrow)" />, then Add to Home Screen. Open it from there and sign in once. iPhone only allows notifications for apps on the Home Screen.</small></p>
        </div>
      ) : (
        <div>
          <BellRinging size={26} />
          <p><b>Reminders on this {deviceName}</b><small>{
            push === 'on' ? 'On. You’ll hear about what’s coming up, even with the app closed.'
              : push === 'blocked' ? 'Blocked. Allow notifications for Empire in your browser or phone settings, then come back.'
                : push === 'none' ? 'This browser can’t get notifications.'
                  : 'Get a notification before things on your schedule.'
          }</small></p>
          {push === 'on' ? <Check size={24} weight="bold" aria-label="On" /> : push === 'off' && <button className="btn" disabled={busy} onClick={() => run(turnOnPush, 'Notifications could not be turned on here.')}>Turn on</button>}
        </div>
      )}
      {face !== 'none' && push !== 'home-screen' && (
        <div>
          <FingerprintSimple size={26} />
          <p><b>Open with {faceName}</b><small>{face === 'on' ? 'On. Your passcode still works too.' : 'Instead of typing your passcode.'}</small></p>
          {face === 'on' ? <Check size={24} weight="bold" aria-label="On" /> : <button className="btn" disabled={busy} onClick={() => run(addFace, `${faceName} was cancelled or isn’t set up on this ${deviceName}.`)}>Turn on</button>}
        </div>
      )}
      <p role="alert">{error}</p>
    </div>
  )
}

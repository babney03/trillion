import { CalendarPlus, Copy, DownloadSimple, SignOut } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { api } from '../data/api'
import { deviceName, iphone, lockAfter, own } from '../data/device'
import { dayOf } from '../data/dates'
import { act, everything, forget, sync, unsynced, useStore } from '../data/store'
import type { SkyChoice } from './Backdrop'
import { DeviceOptions } from './FirstRun'
import { leadText } from './Head'
import { Pick } from './Pick'
import { Field, Sheet, submit } from './Sheet'
import { say } from './shell'

const STATUS = { saved: 'Everything is saved and in step on your devices.', saving: 'Saving.', offline: 'Offline. What you add is saved here and goes to your other devices once you’re back online.', error: 'The server had a problem. What you add is saved here, and it keeps trying.', 'signed-out': 'Signed out.' }

export function Settings({ close, sky, setSky, lock }: { close: () => void; sky: SkyChoice; setSky: (s: SkyChoice) => void; lock: () => void }) {
  const { name, prefs, status } = useStore()
  const [who, setWho] = useState(name)
  const [after, setAfter] = useState(lockAfter())
  const saveName = () => who.trim() !== name && act.setting('profile', { name: who.trim() })
  const end = () => {
    saveName()
    close()
  }
  const out = async () => {
    await sync()
    const n = unsynced()
    if (n && !confirm(`${n} ${n === 1 ? 'change has' : 'changes have'} not reached the server and would be lost. Sign out anyway?`)) return
    await api('logout', {}).catch(() => {})
    await forget()
    for (const k of ['in', 'seen', 'keys', 'asked'] as const) own.set(k, null)
    location.replace('/')
  }
  const exportAll = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(everything(), null, 1)], { type: 'application/json' }))
    a.download = `empire-${dayOf(new Date())}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  }
  return (
    <Sheet title="Settings" close={end}>
      <div className="settings">
        <p className="of">{STATUS[status]}</p>
        <section>
          <h3>This {deviceName}</h3>
          <DeviceOptions />
          <p className="ask">Painting</p>
          <Pick label="Painting" value={sky} set={setSky} options={[['auto', 'By the clock'], ['day', 'Day'], ['night', 'Night']]} />
          <p className="ask">Lock after you’ve been away</p>
          <Pick label="Lock after" value={after} options={[[0, 'Always'], [60, '1 hour'], [1440, '1 day'], [-1, 'Never']]} set={(v) => {
            own.set('lock', String(v))
            setAfter(v)
          }} />
        </section>
        <section>
          <h3>Everywhere</h3>
          <div className="fields">
            <Field label="Name for the welcome"><input value={who} onChange={(e) => setWho(e.target.value.slice(0, 30))} onBlur={saveName} /></Field>
            <Field label="Usual reminder">
              <select value={prefs.remind ?? 'none'} onChange={(e) => act.setting('prefs', { ...prefs, remind: e.target.value === 'none' ? null : Number(e.target.value) })}>
                <option value="none">None</option>
                {[0, 5, 10, 15, 30, 60, 1440].map((m) => <option key={m} value={m}>{leadText(m).replace(/^./, (c) => c.toUpperCase())}</option>)}
              </select>
            </Field>
          </div>
        </section>
        <PhoneCalendar />
        <Passcode />
        <section className="ends">
          <button className="btn" onClick={exportAll}><DownloadSimple size={18} />Download a copy</button>
          <button className="btn" onClick={() => { close(); lock() }}>Lock now</button>
          <button className="btn" onClick={() => void out()}><SignOut size={18} />Sign out here</button>
        </section>
      </div>
    </Sheet>
  )
}

function PhoneCalendar() {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const get = (fresh: boolean) => api<{ url: string }>('calendar-link', { fresh }).then((d) => setUrl(d.url), (e) => setError(e.message))
  return (
    <section>
      <h3>In your iPhone calendar</h3>
      <p>Your Empire schedule can show inside the iPhone Calendar app. It refreshes by itself, and changes are made here.</p>
      {!url && <button className="btn" onClick={() => void get(false)}><CalendarPlus size={18} />Get the private link</button>}
      {url && (
        <>
          <div className="ends">
            {iphone && <a className="btn gold" href={url.replace(/^https?/, 'webcal')}><CalendarPlus size={18} />Add to Calendar</a>}
            <button className="btn" onClick={() => void navigator.clipboard.writeText(url).then(() => say('Link copied'), () => setError('Could not copy. Select the link and copy it.'))}><Copy size={18} />Copy link</button>
          </div>
          <input readOnly value={url} aria-label="Private calendar link" onFocus={(e) => e.target.select()} />
          <small>{iphone ? '' : 'Easiest is to open Settings on your iPhone and tap it there. '}Anyone with this link can read your schedule. <button className="link" onClick={() => void get(true).then(() => say('New link made. The old one stopped working.'))}>Make a new one</button></small>
        </>
      )}
      <p role="alert">{error}</p>
    </section>
  )
}

function Passcode() {
  const [open, setOpen] = useState(false)
  const [old, setOld] = useState('')
  const [pass, setPass] = useState('')
  const [error, setError] = useState('')
  useEffect(() => setError(''), [old, pass])
  if (!open) return <section><h3>Passcode</h3><button className="btn" onClick={() => setOpen(true)}>Change passcode</button></section>
  const go = () => {
    if (pass.length < 6) return setError('Use at least 6 characters.')
    api('passcode', { old, passcode: pass }).then(() => {
      own.set('keys', null)
      own.set('push', 'off')
      setOpen(false)
      setOld('')
      setPass('')
      say('Passcode changed. Your other devices are signed out.')
    }, (e) => setError(e.message))
  }
  return (
    <section>
      <h3>Passcode</h3>
      <p>Changing it signs out every other device, and turns off Face ID and reminders until you turn them on again. Do this if you lose your phone.</p>
      <form onSubmit={submit(go)}>
        <input type="text" autoComplete="username" value="Empire" readOnly hidden />
        <div className="fields">
          <Field label="Passcode now"><input type="password" autoComplete="current-password" value={old} onChange={(e) => setOld(e.target.value)} /></Field>
          <Field label="New passcode"><input type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} /></Field>
        </div>
        <p role="alert">{error}</p>
        <button className="btn gold" disabled={!old || !pass}>Change it</button>
      </form>
    </section>
  )
}

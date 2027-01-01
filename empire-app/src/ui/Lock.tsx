import { FingerprintSimple, LockKey } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { api, Offline } from '../data/api'
import { canFace, faceName, hasFace, openWithFace, type Me } from '../data/device'
import { submit } from './Sheet'

const said = (e: unknown) => (e instanceof Offline ? 'That needs the internet. Connect and try again.' : e instanceof DOMException ? 'That was cancelled. Try again, or type your passcode.' : e instanceof Error ? e.message : 'That didn’t work.')

/** The passcode or a face, before anything private shows. */
export function Lock({ open }: { open: () => void }) {
  const [pass, setPass] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [face, setFace] = useState(hasFace)
  useEffect(() => {
    if (!face) void Promise.all([canFace(), api<Me>('me')]).then(([can, me]) => setFace(can && me.passkeys > 0)).catch(() => {})
  }, [face])
  const run = (f: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    f().then(open, (e) => {
      setError(said(e))
      setPass('')
    }).finally(() => setBusy(false))
  }
  return (
    <section className="gate">
      <form className="panel" onSubmit={submit(() => run(() => api('login', { passcode: pass })))}>
        <h1>Empire</h1>
        {face && <button type="button" className="btn gold" disabled={busy} onClick={() => run(openWithFace)}><FingerprintSimple size={22} />Open with {faceName}</button>}
        <input type="text" autoComplete="username" value="Empire" readOnly hidden />
        <label className="field">
          <span>Passcode</span>
          <input type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} enterKeyHint="go" autoFocus={!face && matchMedia('(pointer: fine)').matches} />
        </label>
        <p role="alert">{error}</p>
        <button className={face ? 'btn' : 'btn gold'} disabled={busy || !pass}><LockKey size={20} />{busy ? 'Opening' : 'Open'}</button>
      </form>
    </section>
  )
}

/** The very first visit: the private link lets the owner choose the passcode. */
export function Setup({ code, open, have }: { code: string; open: () => void; have: () => void }) {
  const [pass, setPass] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (!code)
    return (
      <section className="gate">
        <div className="panel">
          <h1>Empire</h1>
          <p>No passcode is set yet. Open the private setup link you were given to choose one.</p>
          <button className="btn" onClick={have}>I already chose one</button>
        </div>
      </section>
    )
  const go = () => {
    if (pass.length < 6) return setError('Use at least 6 characters.')
    if (pass !== again) return setError('The two don’t match.')
    setBusy(true)
    setError('')
    api('setup', { code, passcode: pass }).then(open, (e) => setError(said(e))).finally(() => setBusy(false))
  }
  return (
    <section className="gate">
      <form className="panel" onSubmit={submit(go)}>
        <h1>Choose your passcode</h1>
        <p>It opens Empire on your laptop and your phone. Longer is safer. Don’t use one you use elsewhere.</p>
        <input type="text" autoComplete="username" value="Empire" readOnly hidden />
        <label className="field"><span>Passcode</span><input type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} autoFocus /></label>
        <label className="field"><span>Type it again</span><input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} enterKeyHint="go" /></label>
        <p role="alert">{error}</p>
        <button className="btn gold" disabled={busy}>{busy ? 'Setting it' : 'Set passcode'}</button>
      </form>
    </section>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { biometricName, checkPin, readLock, unlockWithBiometrics } from './native'
import { Mark } from './icons'

/** Locks on open and after the configured time away; unlocks with the device's biometrics or the PIN. */
export function useAppLock() {
  const [locked, setLocked] = useState(() => !!readLock())
  const hiddenAt = useRef<number | null>(null)
  useEffect(() => {
    const vis = () => {
      const c = readLock()
      if (!c) return
      if (document.visibilityState === 'hidden') hiddenAt.current = Date.now()
      else if (hiddenAt.current && Date.now() - hiddenAt.current > c.afterMinutes * 60_000) setLocked(true)
    }
    document.addEventListener('visibilitychange', vis)
    return () => document.removeEventListener('visibilitychange', vis)
  }, [])
  return { locked, lock: useCallback(() => readLock() && setLocked(true), []), unlock: useCallback(() => setLocked(false), []) }
}

export function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const [pinMode, setPinMode] = useState(false)
  const [pin, setPin] = useState('')
  const [msg, setMsg] = useState('')
  const [bioBusy, setBioBusy] = useState(false)
  const [pinBusy, setPinBusy] = useState(false)
  const tried = useRef(false)

  const bio = useCallback(async () => {
    const c = readLock()
    if (!c) return onUnlock()
    setBioBusy(true)
    setMsg('')
    try {
      if (await unlockWithBiometrics(c)) onUnlock()
    } catch {
      setMsg(`${biometricName()} did not unlock. Try again or use your PIN.`)
    } finally {
      setBioBusy(false)
    }
  }, [onUnlock])

  useEffect(() => {
    if (tried.current) return
    tried.current = true
    // iPhones only allow the Face ID prompt after a tap, so only auto-prompt elsewhere.
    if (!/iPhone|iPad/.test(navigator.userAgent)) bio()
  }, [bio])

  return (
    <div className="lockscreen" role="dialog" aria-modal="true" aria-label="Trillion is locked">
      <div className="lock-card">
        <span className="lock-mark"><Mark size={44} /></span>
        <h1>Trillion is locked</h1>
        {!pinMode ? (
          <>
            <button className="btn primary" type="button" onClick={bio} disabled={bioBusy}>
              {bioBusy ? 'Waiting…' : `Unlock with ${biometricName()}`}
            </button>
            <button className="btn ghost small" type="button" onClick={() => setPinMode(true)}>Use PIN instead</button>
          </>
        ) : (
          <form
            className="ask"
            onSubmit={async (e) => {
              e.preventDefault()
              setPinBusy(true)
              const ok = await checkPin(pin)
              setPinBusy(false)
              if (ok) onUnlock()
              else setMsg('That PIN did not work.')
            }}
          >
            <input type="password" inputMode="numeric" autoComplete="current-password" autoFocus placeholder="PIN" aria-label="PIN" value={pin} onChange={(e) => setPin(e.target.value)} />
            <button className="btn primary" type="submit" disabled={!pin || pinBusy}>{pinBusy ? 'Checking…' : 'Unlock'}</button>
          </form>
        )}
        {msg && <p className="small down" role="alert">{msg}</p>}
      </div>
    </div>
  )
}

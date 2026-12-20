import { useEffect, useState } from 'react'
import { cleanPrefs, type AlertPrefs } from '../bot/alerts'
import { Notice } from './bits'

const PIN_KEY = 'trillion.pin'
const PREFS_KEY = 'trillion.alertPrefs'

function b64ToBytes(b64: string): Uint8Array {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (ch) => ch.charCodeAt(0))
}

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true

async function post(body: unknown) {
  const r = await fetch('/api/alerts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (r.status === 401) localStorage.removeItem(PIN_KEY)
  if (!r.ok || j.ok === false) throw new Error(j.reason ?? `Server responded ${r.status}`)
  return j
}

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const mins = (v: string) => {
  const [h, m] = v.split(':').map(Number)
  return (h % 24) * 60 + (m % 60)
}

export function AlertsPanel() {
  const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  const [server, setServer] = useState<{ enabled: boolean; publicKey?: string; reason?: string } | null>(null)
  const [sub, setSub] = useState<PushSubscription | null>(null)
  const [prefs, setPrefs] = useState<AlertPrefs>(() => {
    try {
      return cleanPrefs(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}'))
    } catch {
      return cleanPrefs({})
    }
  })
  const [pin, setPin] = useState(() => localStorage.getItem(PIN_KEY) ?? '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null)

  useEffect(() => {
    fetch('/api/alerts')
      .then((r) => r.json())
      .then(setServer)
      .catch(() => setServer({ enabled: false, reason: 'The alerts service could not be reached.' }))
    if (supported) navigator.serviceWorker.getRegistration().then((reg) => reg?.pushManager.getSubscription().then(setSub)).catch(() => {})
  }, [supported])

  const run = async (fn: () => Promise<string>) => {
    setBusy(true)
    setMsg(null)
    try {
      setMsg({ text: await fn() })
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : String(e), bad: true })
    } finally {
      setBusy(false)
    }
  }

  const turnOn = () =>
    run(async () => {
      if (!pin) throw new Error('Enter your PIN first.')
      const perm = await Notification.requestPermission()
      if (perm !== 'granted') throw new Error('Notifications are blocked for Trillion. Allow them in your phone settings, then try again.')
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register('/sw.js'))
      await navigator.serviceWorker.ready
      const s = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(server!.publicKey!) as BufferSource }))
      await post({ action: 'subscribe', subscription: s.toJSON(), prefs: { ...prefs, tz: deviceZone() }, pin, label: isIOS() ? 'iPhone' : navigator.platform })
      localStorage.setItem(PIN_KEY, pin)
      setSub(s)
      return 'Alerts are on for this device. A welcome notification is on its way.'
    })

  const turnOff = () =>
    run(async () => {
      if (sub) {
        await post({ action: 'unsubscribe', endpoint: sub.endpoint, pin }).catch(() => {})
        await sub.unsubscribe()
      }
      setSub(null)
      return 'Alerts are off for this device.'
    })

  const save = (p: AlertPrefs) => {
    // The brief and the reminder follow this device's clock.
    const next = { ...p, tz: deviceZone() }
    setPrefs(next)
    localStorage.setItem(PREFS_KEY, JSON.stringify(next))
    if (sub) run(async () => (await post({ action: 'prefs', endpoint: sub.endpoint, prefs: next, pin }), 'Saved.'))
  }

  if (!server) return <div className="skeleton" style={{ height: 90 }} />
  return (
    <div className="panel panel-body" style={{ display: 'grid', gap: 14, maxWidth: 640 }}>
      <p className="small muted">
        A notification when your strategy or a trial finds a setup (market, entry, stop, target), when an SCI ICC gold swing setup forms, and when a paper trade closes. On weekdays, a brief before the New York open and a reminder near the end of the session. Setups are only sent for the latest bars, never in a flood after an outage.
      </p>
      {!server.enabled ? (
        <Notice>{server.reason ?? 'Alerts are not available.'}</Notice>
      ) : !supported ? (
        <Notice>This browser cannot receive alerts. {isIOS() ? 'On iPhone, add Trillion to your Home Screen (Share, then Add to Home Screen) and open it from there.' : 'Try Chrome, Edge, Firefox or Safari.'}</Notice>
      ) : isIOS() && !standalone() ? (
        <Notice>On iPhone, alerts only work from the Home Screen app. In Safari tap Share, then Add to Home Screen, open Trillion from the new icon, and come back to this tab.</Notice>
      ) : (
        <>
          <div className="cluster">
            <span className={`tag ${sub ? 'ok' : ''}`}>
              <i className={`dot${sub ? ' live' : ''}`} />
              {sub ? 'On for this device' : 'Off for this device'}
            </span>
            {!sub && (
              <input
                className="pin-input"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                placeholder="PIN"
                aria-label="PIN"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
              />
            )}
            {sub ? (
              <>
                <button className="btn small" type="button" disabled={busy} onClick={() => run(async () => (await post({ action: 'test', endpoint: sub.endpoint, pin }), 'Test alert sent.'))}>
                  Send a test
                </button>
                <button className="btn ghost small" type="button" disabled={busy} onClick={turnOff}>Turn off</button>
              </>
            ) : (
              <button className="btn primary small" type="button" disabled={busy || !pin} onClick={turnOn}>{busy ? 'Turning on…' : 'Turn on alerts'}</button>
            )}
          </div>
          <fieldset className="alert-prefs">
            <legend className="small muted">Send me</legend>
            {(
              [
                ['mine', 'Setups from your strategy (paper money)'],
                ['trials', 'Setups from the other shadow trials'],
                ['closed', 'Paper trades closing, with the result'],
                ['evals', 'Prop firm evaluation warnings when trades come in (close to failing, passed)'],
                ['news', 'Big US news results: the number against the forecast, and which of your markets it is bullish or bearish for'],
                ['tilt', 'When your plan says stop: done for the session, the wait after a loss, and when the wait is over'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="check">
                <input type="checkbox" checked={prefs[k]} onChange={(e) => save({ ...prefs, [k]: e.target.checked })} />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="alert-prefs">
            <legend className="small muted">SCI ICC on gold, for swing trades</legend>
            <label className="check">
              <input type="checkbox" checked={prefs.icc} onChange={(e) => save({ ...prefs, icc: e.target.checked })} />
              <span>ICC entries: entry, stop and target, the distance, and risk per GC contract or XAUUSD lot</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={prefs.iccEarly} disabled={!prefs.icc} onChange={(e) => save({ ...prefs, iccEarly: e.target.checked })} />
              <span>Heads-ups while one forms: the daily break, the 4-hour pullback, and if it is cancelled</span>
            </label>
            <p className="small muted">ICC runs on gold only, on the daily and 4-hour chart, as SCI trades it: setups are rare, stay valid for hours, and can be held for days. Prices come from the gold perp, a little off your broker's: place your order by the distances.</p>
          </fieldset>
          <fieldset className="alert-prefs">
            <legend className="small muted">Every weekday</legend>
            {(
              [
                ['brief', 'Morning brief before the New York open', 'US news times, what your evaluation can lose today, your plan, Nasdaq levels. Opens the checklist.', 360],
                ['wrap', 'Session wrap', 'Mark how your trade went, import the day’s trades, two lines in the journal.', 810],
              ] as const
            ).map(([k, label, hint, dflt]) => (
              <div key={k} className="cluster" style={{ alignItems: 'flex-start' }}>
                <label className="check grow">
                  <input type="checkbox" checked={prefs[k] !== null} onChange={(e) => save({ ...prefs, [k]: e.target.checked ? dflt : null })} />
                  <span>{label}<span className="tiny faint" style={{ display: 'block' }}>{hint}</span></span>
                </label>
                {prefs[k] !== null && (
                  <input type="time" aria-label={`${label} time`} style={{ width: 120 }} value={hhmm(prefs[k]!)} onChange={(e) => e.target.value && save({ ...prefs, [k]: mins(e.target.value) })} />
                )}
              </div>
            ))}
            <p className="small muted">Your time ({deviceZone().replace(/_/g, ' ')}). New York opens at 9:30 am Eastern.</p>
          </fieldset>
          <fieldset className="alert-prefs">
            <legend className="small muted">When</legend>
            <label className="check">
              <input type="checkbox" checked={!!prefs.hours} onChange={(e) => save({ ...prefs, hours: e.target.checked ? { from: 360, to: 780, tz: deviceZone(), weekdays: true } : null })} />
              <span>Only during my trading hours</span>
            </label>
            {prefs.hours && (
              <>
                <div className="cluster">
                  <label className="field" style={{ width: 130 }}>
                    From
                    <input type="time" value={hhmm(prefs.hours.from)} onChange={(e) => e.target.value && save({ ...prefs, hours: { ...prefs.hours!, from: mins(e.target.value), tz: deviceZone() } })} />
                  </label>
                  <label className="field" style={{ width: 130 }}>
                    To
                    <input type="time" value={hhmm(prefs.hours.to)} onChange={(e) => e.target.value && save({ ...prefs, hours: { ...prefs.hours!, to: mins(e.target.value), tz: deviceZone() } })} />
                  </label>
                </div>
                <label className="check">
                  <input type="checkbox" checked={prefs.hours.weekdays} onChange={(e) => save({ ...prefs, hours: { ...prefs.hours!, weekdays: e.target.checked } })} />
                  <span>Weekdays only</span>
                </label>
                <p className="small muted">Your time ({prefs.hours.tz.replace(/_/g, ' ')}). Outside these hours nothing is sent; setups still show on the Bot tab.</p>
              </>
            )}
          </fieldset>
        </>
      )}
      {msg && (msg.bad ? <Notice bad>{msg.text}</Notice> : <p className="small muted" role="status">{msg.text}</p>)}
    </div>
  )
}

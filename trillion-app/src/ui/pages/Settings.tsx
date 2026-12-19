import { useEffect, useState } from 'react'
import { AlertsPanel } from '../Alerts'
import { BrokerCard } from '../Brokers'
import { Notice } from '../bits'
import type { VaultStatus } from '../../vault/notes'
import {
  biometricAvailable,
  biometricName,
  canPromptInstall,
  disableLock,
  enableLock,
  isIOS,
  isStandalone,
  onInstallAvailable,
  promptInstall,
  readLock,
  setLockDelay,
} from '../native'

const DELAYS: [number, string][] = [
  [0, 'Immediately'],
  [1, 'After 1 minute'],
  [5, 'After 5 minutes'],
  [15, 'After 15 minutes'],
  [60, 'After 1 hour'],
]

function InstallCard() {
  const [can, setCan] = useState(canPromptInstall())
  useEffect(() => onInstallAvailable(setCan), [])
  if (isStandalone()) return <p className="small muted">Trillion is installed and running as an app on this device.</p>
  if (can)
    return (
      <div className="cluster">
        <button className="btn primary" type="button" onClick={() => promptInstall()}>Install Trillion</button>
        <span className="small muted">Adds Trillion as its own app with an icon, its own window and notifications.</span>
      </div>
    )
  if (isIOS())
    return <p className="small muted prose">On iPhone: open this page in Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. Open Trillion from the new icon.</p>
  return (
    <div className="prose small muted" style={{ display: 'grid', gap: 8 }}>
      <p><strong>Chrome:</strong> click the three dots at the top right, then <strong>Cast, save and share → Install page as app…</strong> (on older Chrome: <strong>Save and share → Create shortcut</strong>, tick <strong>Open as window</strong>).</p>
      <p><strong>Edge:</strong> click the three dots, then <strong>Apps → Install this site as an app</strong>.</p>
      <p><strong>Mac, Safari:</strong> in the menu bar choose <strong>File → Add to Dock</strong>.</p>
      <p>Trillion then opens in its own window with a dock or taskbar icon. If the site is private behind the Netlify login, the install button in the address bar may not appear, but these menu options still work.</p>
    </div>
  )
}

function LockCard() {
  const [available, setAvailable] = useState<boolean | null>(null)
  const [cfg, setCfg] = useState(readLock())
  const [delay, setDelay] = useState(cfg?.afterMinutes ?? 5)
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null)
  useEffect(() => {
    biometricAvailable().then(setAvailable)
  }, [])
  const name = biometricName()
  if (available === null) return <div className="skeleton" style={{ height: 60 }} />
  if (!available)
    return <Notice>This device has no {name === 'your fingerprint or face' ? 'fingerprint or face unlock' : name} that browsers can use, so the app lock is not available here.</Notice>
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="cluster">
        <span className={`tag ${cfg ? 'ok' : ''}`}><i className="dot" />{cfg ? `On, using ${name}` : 'Off'}</span>
        {cfg ? (
          <button className="btn ghost small" type="button" onClick={() => (disableLock(), setCfg(null), setMsg({ text: 'App lock is off.' }))}>Turn off</button>
        ) : (
          <button
            className="btn primary small"
            type="button"
            onClick={async () => {
              try {
                await enableLock(delay)
                setCfg(readLock())
                setMsg({ text: `App lock is on. Trillion will ask for ${name} when it opens.` })
              } catch (e) {
                setMsg({ text: e instanceof Error && e.name === 'NotAllowedError' ? 'Cancelled.' : `Could not turn on the lock: ${e instanceof Error ? e.message : String(e)}`, bad: true })
              }
            }}
          >
            Turn on {name} lock
          </button>
        )}
      </div>
      <label className="field" style={{ maxWidth: 260 }}>
        Lock when I have been away
        <select value={delay} onChange={(e) => { const v = Number(e.target.value); setDelay(v); setLockDelay(v); setCfg(readLock()) }}>
          {DELAYS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <p className="tiny faint prose">The lock keeps the app closed on this device. Your journal, alerts and bot controls are separately protected on the server by your PIN, which also unlocks the app if {name} fails.</p>
      {msg && (msg.bad ? <Notice bad>{msg.text}</Notice> : <p className="small muted" role="status">{msg.text}</p>)}
    </div>
  )
}

function DataCard() {
  const [done, setDone] = useState('')
  const used = Object.keys(localStorage).filter((k) => k.startsWith('trillion.cache.')).reduce((a, k) => a + (localStorage.getItem(k)?.length ?? 0), 0)
  return (
    <div className="cluster">
      <span className="small muted">Offline copy on this device: {(used / 1024).toFixed(0)} KB</span>
      <button
        className="btn ghost small"
        type="button"
        onClick={async () => {
          Object.keys(localStorage).filter((k) => k.startsWith('trillion.cache.')).forEach((k) => localStorage.removeItem(k))
          const keys = await caches?.keys?.().catch(() => [] as string[])
          await Promise.all((keys ?? []).map((k) => caches.delete(k)))
          setDone('Cleared. Fresh data loads on the next refresh.')
        }}
      >
        Clear offline copy
      </button>
      {done && <span className="small muted" role="status">{done}</span>}
    </div>
  )
}

const VAULT_STEPS = [
  'On GitHub, create a new repository named trillion-brain and set it to Private.',
  'Create a fine-grained token (GitHub → Settings → Developer settings → Fine-grained tokens): repository access "Only select repositories" → trillion-brain; permission Contents → Read and write.',
  'Paste the repository name and the token below and press Connect. Trillion checks them with GitHub and sends everything it has kept so far.',
  'In Obsidian, install the Obsidian Git community plugin, clone the repository as a vault, and turn on auto pull every 10 minutes.',
]

async function vaultPost(body: object): Promise<{ ok: boolean; msg: string }> {
  const pin = localStorage.getItem('trillion.pin') ?? prompt('Your Trillion PIN') ?? ''
  if (!pin) return { ok: false, msg: 'Cancelled.' }
  try {
    const r = await fetch('/api/vault', { method: 'POST', headers: { 'x-trillion-pin': pin, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const d = await r.json().catch(() => ({}))
    if (r.status === 401) {
      localStorage.removeItem('trillion.pin')
      return { ok: false, msg: d.error ?? 'Wrong PIN.' }
    }
    localStorage.setItem('trillion.pin', pin)
    if (d.error) return { ok: false, msg: d.error }
    if (d.status) return { ok: !!d.status.ok, msg: d.status.msg }
    return { ok: !!d.ok, msg: d.msg ?? 'Done.' }
  } catch {
    return { ok: false, msg: 'Could not reach Trillion.' }
  }
}

function VaultCard() {
  const [info, setInfo] = useState<{ connected: boolean; via?: 'env' | 'app' | 'none'; repo?: string | null; status: VaultStatus | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null)
  const [repo, setRepo] = useState('')
  const [token, setToken] = useState('')
  const load = () => fetch('/api/vault').then((r) => r.json()).then(setInfo).catch(() => setInfo({ connected: false, status: null }))
  useEffect(() => { load() }, [])
  if (!info) return <div className="skeleton" style={{ height: 60 }} />
  const st = info.status
  const run = async (body: object, after?: () => void) => {
    setBusy(true)
    setMsg(null)
    const r = await vaultPost(body)
    setMsg({ text: r.msg, bad: !r.ok })
    if (r.ok) after?.()
    await load()
    setBusy(false)
  }
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="cluster">
        <span className={`tag ${info.connected && st?.ok ? 'ok' : ''}`}><i className="dot" />{!info.connected ? 'Not connected' : st?.ok ? `Syncing to ${info.repo}` : 'Needs attention'}</span>
        {st?.lastPushAt && <span className="small muted">Last update sent {new Date(st.lastPushAt).toLocaleString()}</span>}
        {info.connected && <button className="btn ghost small" type="button" disabled={busy} onClick={() => run({})}>{busy ? 'Working…' : 'Sync now'}</button>}
        {info.connected && info.via === 'app' && <button className="btn ghost small" type="button" disabled={busy} onClick={() => confirm('Stop sending notes to Obsidian? Nothing already in the vault is deleted.') && run({ action: 'disconnect' })}>Disconnect</button>}
      </div>
      {st?.msg && info.connected && <p className="small muted">{st.msg}</p>}
      {!info.connected && (
        <>
          <ol className="prose small muted" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>{VAULT_STEPS.map((x) => <li key={x}>{x}</li>)}</ol>
          <form
            className="cluster"
            style={{ alignItems: 'flex-end' }}
            onSubmit={(e) => { e.preventDefault(); run({ action: 'connect', repo, token }, () => setToken('')) }}
          >
            <label className="field" style={{ minWidth: 220 }}>
              Repository
              <input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="yourname/trillion-brain" autoComplete="off" spellCheck={false} required />
            </label>
            <label className="field" style={{ minWidth: 260 }}>
              GitHub token
              <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" autoComplete="off" required />
            </label>
            <button className="btn primary small" type="submit" disabled={busy}>{busy ? 'Checking…' : 'Connect'}</button>
          </form>
        </>
      )}
      <p className="tiny faint prose">Every hour Trillion writes the bot's results, markets, news, trends, your journal and the research agents' findings into your Obsidian vault, through a private GitHub repository. Notes you put in the vault's Inbox folder reach the research agent. Trillion refuses public repositories, and the token is kept on your Trillion site, never shown again.</p>
      {msg && (msg.bad ? <Notice bad>{msg.text}</Notice> : <p className="small muted" role="status">{msg.text}</p>)}
    </div>
  )
}

export function Settings() {
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Install Trillion as an app, lock it, choose your alerts, and connect Obsidian and your brokers.</p>
        </div>
      </div>
      <section className="section"><h2>Install the app</h2><div className="panel panel-body"><InstallCard /></div></section>
      <section className="section"><h2>App lock</h2><div className="panel panel-body"><LockCard /></div></section>
      <section className="section"><h2>Phone and desktop alerts</h2><AlertsPanel /></section>
      <section className="section"><h2>Broker connections</h2><div className="panel panel-body"><BrokerCard /></div></section>
      <section className="section"><h2>Obsidian brain</h2><div className="panel panel-body"><VaultCard /></div></section>
      <section className="section"><h2>Offline data</h2><div className="panel panel-body"><DataCard /><p className="tiny faint" style={{ marginTop: 10 }}>Trillion keeps the last prices, news and bot state it loaded so it opens instantly and still shows something with no connection.</p></div></section>
      <section className="section">
        <h2>Shortcuts</h2>
        <div className="panel panel-body small muted prose" style={{ display: 'grid', gap: 6 }}>
          <p><span className="kbd">Ctrl</span>/<span className="kbd">⌘</span> + <span className="kbd">K</span> opens the command menu: jump anywhere, refresh, lock, or ask Trillion.</p>
          <p>Number keys <span className="kbd">1</span>–<span className="kbd">8</span> switch screens. On a phone, swipe left or right to switch screens and pull down to refresh.</p>
        </div>
      </section>
    </div>
  )
}

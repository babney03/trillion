import { api, Offline } from './api'
import { b64u, unb64u } from './b64'
import { start } from './store'

/** Choices that belong to this device alone, such as when it locks. */
type Key = 'in' | 'seen' | 'lock' | 'keys' | 'sky' | 'asked' | 'push'
export const own = {
  get: (k: Key) => {
    try { return localStorage.getItem(`empire.${k}`) } catch { return null }
  },
  set: (k: Key, v: string | null) => {
    try { v === null ? localStorage.removeItem(`empire.${k}`) : localStorage.setItem(`empire.${k}`, v) } catch { /* a private window */ }
  },
}

const ua = navigator.userAgent
export const iphone = /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1)
/** Opened from the Home Screen or as its own window, not in a browser tab. */
export const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true
/** What this device calls its own lock. */
export const faceName = iphone ? 'Face ID' : /Macintosh/.test(ua) ? 'Touch ID' : /Windows/.test(ua) ? 'Windows Hello' : 'this device’s lock'
export const deviceName = /iPad/.test(ua) ? 'iPad' : iphone ? 'iPhone' : /Android/.test(ua) ? 'phone' : 'laptop'

// --- When the app locks
/** Minutes away before the passcode is asked for. -1 is never. */
export const lockAfter = () => Number(own.get('lock') ?? 60)
export const seenNow = () => own.set('seen', String(Date.now()))
export function stale(): boolean {
  const after = lockAfter()
  return after >= 0 && Date.now() - Number(own.get('seen') ?? 0) > after * 60_000
}

export type Gate = 'loading' | 'setup' | 'locked' | 'open' | 'offline'
export interface Me {
  ready: boolean
  signedIn: boolean
  passkeys: number
}

/** Where to start. A device that has been used before opens without waiting for the internet. */
export async function firstLook(): Promise<Gate> {
  const has = await start()
  if (has && own.get('in')) return stale() ? 'locked' : 'open'
  try {
    const me = await api<Me>('me')
    if (!me.ready) return 'setup'
    if (!me.signedIn) return 'locked'
    own.set('in', '1')
    return own.get('seen') && stale() ? 'locked' : 'open'
  } catch (e) {
    console.error('first look', e)
    return 'offline'
  }
}

// --- Face ID, Touch ID or Windows Hello
export const canFace = async () => {
  try { return !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()) } catch { return false }
}
const keys = () => (own.get('keys') ?? '').split(',').filter(Boolean)
export const hasFace = () => keys().length > 0
const list = (ids: string[]) => ids.map((id) => ({ id: unb64u(id), type: 'public-key' as const, transports: ['internal' as const] }))

export async function addFace(): Promise<void> {
  const { challenge, ids } = await api<{ challenge: string; ids: string[] }>('passkey/challenge', {})
  try {
    const c = (await navigator.credentials.create({
      publicKey: {
        challenge: unb64u(challenge),
        rp: { name: 'Empire', id: location.hostname },
        user: { id: new TextEncoder().encode('owner'), name: 'Empire', displayName: 'Empire' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
        excludeCredentials: list(ids),
        timeout: 120_000,
      },
    })) as PublicKeyCredential
    const r = c.response as AuthenticatorAttestationResponse
    await api('passkey/add', { id: c.id, spki: b64u(r.getPublicKey()!), alg: r.getPublicKeyAlgorithm(), challenge })
    own.set('keys', [...ids, c.id].join(','))
  } catch (e) {
    // Another device on the same account already shares its key with this one.
    if (!(e instanceof DOMException && e.name === 'InvalidStateError')) throw e
    own.set('keys', ids.join(','))
  }
}

/** Opens the app with a face or finger. Without internet the device's own check is enough to show what is on it. */
export async function openWithFace(): Promise<void> {
  let challenge: Uint8Array<ArrayBuffer> = crypto.getRandomValues(new Uint8Array(32))
  let ids = keys()
  let online = true
  try {
    const d = await api<{ challenge: string; ids: string[] }>('passkey/challenge', {})
    challenge = unb64u(d.challenge)
    ids = d.ids
  } catch (e) {
    if (!(e instanceof Offline) || !ids.length) throw e
    online = false
  }
  const c = (await navigator.credentials.get({ publicKey: { challenge, rpId: location.hostname, allowCredentials: list(ids), userVerification: 'required', timeout: 120_000 } })) as PublicKeyCredential
  if (!online) return
  const r = c.response as AuthenticatorAssertionResponse
  await api('passkey/login', { id: c.id, clientData: b64u(r.clientDataJSON), authData: b64u(r.authenticatorData), signature: b64u(r.signature) })
  own.set('keys', ids.join(','))
}

// --- Notifications
export type Push = 'on' | 'off' | 'blocked' | 'home-screen' | 'none'
/** Waiting for it has no end in a browser that refused it, so this does. */
const worker = () => Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, no) => setTimeout(() => no(new Error('This browser isn’t ready for notifications yet. Close Empire, open it again and try once more.')), 8000))])
export async function pushState(): Promise<Push> {
  if (iphone && !installed()) return 'home-screen'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'none'
  if (Notification.permission === 'denied') return 'blocked'
  if (Notification.permission !== 'granted' || own.get('push') === 'off') return 'off'
  return (await (await worker()).pushManager.getSubscription().catch(() => null)) ? 'on' : 'off'
}

export async function turnOnPush(): Promise<void> {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications weren’t allowed.')
  const { key } = await api<{ key: string }>('push/key', {})
  const reg = await worker()
  const old = await reg.pushManager.getSubscription()
  if (old && b64u(old.options.applicationServerKey ?? new ArrayBuffer(0)) !== key) await old.unsubscribe()
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(key) })
  await api('push/add', { sub: sub.toJSON() })
  own.set('push', String(Date.now()))
  await api('push/test', {})
}
export async function turnOffPush(): Promise<void> {
  const sub = await (await worker()).pushManager.getSubscription()
  own.set('push', 'off')
  if (!sub) return
  await api('push/remove', { endpoint: sub.endpoint })
  await sub.unsubscribe()
}
/** Once a day the device says it is still here, in case the server lost track of it. */
export async function keepPush(): Promise<void> {
  const last = own.get('push')
  if (!last || last === 'off' || Date.now() - Number(last) < 86_400_000 || (await pushState()) !== 'on') return
  const sub = await (await worker()).pushManager.getSubscription()
  await api('push/add', { sub: sub!.toJSON() })
  own.set('push', String(Date.now()))
}

// --- Offline copy and updates
export function installWorker(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return
  let swap = false
  const first = !navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => swap && location.reload())
  navigator.serviceWorker.register('/sw.js').then((reg) => {
    // A new version is put in place only while nobody is looking, and never over something half typed.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') return void reg.update().catch(() => {})
      const busy = document.querySelector('dialog[open], form :focus') !== null
      if (!reg.waiting || first || busy) return
      swap = true
      reg.waiting.postMessage('go')
    })
  }).catch((e) => console.error('no offline copy', e))
}

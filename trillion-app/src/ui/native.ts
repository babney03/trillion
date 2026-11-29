/** Small helpers that make the web app behave like an installed app on phones and laptops. */

export const isStandalone = () =>
  typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true)

export const isIOS = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent)

export const isTouch = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

/** A short buzz where the device supports it (Android). iPhones ignore this. */
export function haptic(ms = 10) {
  try {
    navigator.vibrate?.(ms)
  } catch {
    /* unsupported */
  }
}

export function clearBadge() {
  try {
    ;(navigator as any).clearAppBadge?.()
    navigator.serviceWorker?.getRegistration().then((reg) => reg?.getNotifications().then((list) => list.forEach((n) => n.close())))
  } catch {
    /* unsupported */
  }
}

// ---- Install prompt (Chrome / Edge on laptops and Android) ----
let deferredInstall: any = null
const installListeners = new Set<(available: boolean) => void>()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferredInstall = e
    installListeners.forEach((f) => f(true))
  })
  window.addEventListener('appinstalled', () => {
    deferredInstall = null
    installListeners.forEach((f) => f(false))
  })
}
export const canPromptInstall = () => !!deferredInstall
export function onInstallAvailable(f: (available: boolean) => void): () => void {
  installListeners.add(f)
  return () => installListeners.delete(f)
}
export async function promptInstall(): Promise<boolean> {
  if (!deferredInstall) return false
  deferredInstall.prompt()
  const choice = await deferredInstall.userChoice.catch(() => null)
  deferredInstall = null
  return choice?.outcome === 'accepted'
}

// ---- Device lock with Face ID / Touch ID / Windows Hello (passkey) ----
// This is a privacy screen for this device. Your journal, alerts and bot controls are still
// protected on the server by the PIN; the lock just keeps the app closed to anyone holding it.
const LOCK_KEY = 'trillion.lock'

export interface LockConfig {
  credentialId: string
  afterMinutes: number
}

const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64 = (s: string) => {
  const pad = '='.repeat((4 - (s.length % 4)) % 4)
  return Uint8Array.from(atob((s + pad).replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0))
}
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))

export function readLock(): LockConfig | null {
  try {
    const v = JSON.parse(localStorage.getItem(LOCK_KEY) ?? 'null')
    return v && typeof v.credentialId === 'string' ? v : null
  } catch {
    return null
  }
}

export async function biometricAvailable(): Promise<boolean> {
  try {
    return !!(window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()))
  } catch {
    return false
  }
}

export async function enableLock(afterMinutes: number): Promise<void> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { name: 'Trillion', id: location.hostname },
      user: { id: random(16), name: 'Trillion', displayName: 'Trillion' },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null
  if (!cred) throw new Error('No passkey was created.')
  localStorage.setItem(LOCK_KEY, JSON.stringify({ credentialId: b64(cred.rawId), afterMinutes } satisfies LockConfig))
}

export function setLockDelay(afterMinutes: number) {
  const c = readLock()
  if (c) localStorage.setItem(LOCK_KEY, JSON.stringify({ ...c, afterMinutes }))
}

export function disableLock() {
  localStorage.removeItem(LOCK_KEY)
}

export async function unlockWithBiometrics(c: LockConfig): Promise<boolean> {
  const got = await navigator.credentials.get({
    publicKey: {
      challenge: random(32),
      allowCredentials: [{ type: 'public-key', id: unb64(c.credentialId) }],
      userVerification: 'required',
      timeout: 60_000,
    },
  })
  return !!got
}

/** Check a PIN against the server (used as the lock's fallback). */
export async function checkPin(pin: string): Promise<boolean> {
  const r = await fetch('/api/journal', { headers: { 'x-trillion-pin': pin } }).catch(() => null)
  return !!r && r.ok
}

export function biometricName(): string {
  const ua = navigator.userAgent
  if (/iPhone|iPad/.test(ua)) return 'Face ID'
  if (/Mac/.test(ua)) return 'Touch ID'
  if (/Windows/.test(ua)) return 'Windows Hello'
  return 'your fingerprint or face'
}

import { b64u } from '../src/data/b64'

export { b64u, unb64u } from '../src/data/b64'

export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  /** Mixed into the passcode's fingerprint and the sign-in challenges. A copy of the database alone is no help to anyone. */
  PEPPER: string
  /** Lets the owner choose the first passcode, once. */
  SETUP_CODE: string
  /** Signs the notifications: a P-256 private key as JWK. */
  VAPID_KEY: string
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } })
export const fail = (error: string, status = 400) => json({ error }, status)

const enc = new TextEncoder()
export const utf8 = (s: string) => enc.encode(s)
export const random = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)))
export const sha256 = async (s: string | Uint8Array<ArrayBuffer>) => new Uint8Array(await crypto.subtle.digest('SHA-256', typeof s === 'string' ? utf8(s) : s))

export async function hmac(key: string, text: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', utf8(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return b64u(await crypto.subtle.sign('HMAC', k, utf8(text)))
}
/** Compares without giving away how much matched. */
export function same(a: string, b: string): boolean {
  const x = utf8(a), y = utf8(b)
  let d = x.length ^ y.length
  for (let i = 0; i < x.length; i++) d |= x[i] ^ (y[i] ?? 0)
  return d === 0
}

export const getMeta = async (env: Env, key: string) => (await env.DB.prepare('SELECT value FROM meta WHERE key = ?').bind(key).first<{ value: string }>())?.value ?? null
export const setMeta = (env: Env, key: string, value: string) =>
  env.DB.prepare('INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2 WHERE value <> ?2').bind(key, value).run()
/** True the first time a key is seen, false ever after. */
export const first = async (env: Env, key: string, now: number) =>
  (await env.DB.prepare('INSERT OR IGNORE INTO once (key, at) VALUES (?, ?)').bind(key, now).run()).meta.changes === 1

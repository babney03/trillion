import { b64u, unb64u, utf8, type Env } from './env'

/** Web push: RFC 8291 encryption and VAPID signing, with the browser crypto that Workers have built in. */
export interface Sub {
  endpoint: string
  p256dh: string
  auth: string
}
export interface Message {
  title: string
  body: string
  /** A later message with the same tag replaces the earlier one. */
  tag: string
  url: string
}

type Bytes = Uint8Array<ArrayBuffer>
const join = (...parts: Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
const EC = { name: 'ECDH', namedCurve: 'P-256' }
async function hkdf(salt: Bytes, ikm: Bytes, info: Uint8Array, len: number): Promise<Bytes> {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: join(info) }, k, len * 8))
}

export async function encrypt(sub: Sub, text: string): Promise<Bytes> {
  const theirs = unb64u(sub.p256dh)
  const mine = (await crypto.subtle.generateKey(EC, true, ['deriveBits'])) as CryptoKeyPair
  const pub = new Uint8Array((await crypto.subtle.exportKey('raw', mine.publicKey)) as ArrayBuffer)
  const peer = await crypto.subtle.importKey('raw', theirs, EC, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: peer } as any, mine.privateKey, 256))
  const ikm = await hkdf(unb64u(sub.auth), shared, join(utf8('WebPush: info\0'), theirs, pub), 32)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, utf8('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt'])
  const iv = await hkdf(salt, ikm, utf8('Content-Encoding: nonce\0'), 12)
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(utf8(text), new Uint8Array([2]))))
  return join(salt, new Uint8Array([0, 0, 16, 0, pub.length]), pub, body)
}

/** The public half of the signing key, in the form browsers ask for. */
export function publicKey(jwk: JsonWebKey): string {
  return b64u(join(new Uint8Array([4]), unb64u(jwk.x!), unb64u(jwk.y!)))
}

export async function vapid(jwk: JsonWebKey, endpoint: string, site: string, now: number): Promise<string> {
  const k = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const part = (o: unknown) => b64u(utf8(JSON.stringify(o)))
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: site })}`
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, utf8(head))
  return `vapid t=${head}.${b64u(sig)}, k=${publicKey(jwk)}`
}

/** Sends to every device. A device that is gone is forgotten. Returns how many accepted it. */
export async function pushAll(env: Env, site: string, m: Message, now: number): Promise<number> {
  const subs = (await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subs LIMIT 20').all<Sub>()).results
  const jwk = JSON.parse(env.VAPID_KEY) as JsonWebKey
  const sent = await Promise.all(subs.map(async (s) => {
    try {
      const r = await fetch(s.endpoint, {
        method: 'POST',
        headers: { authorization: await vapid(jwk, s.endpoint, site, now), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '3600', urgency: 'high' },
        body: await encrypt(s, JSON.stringify(m)),
      })
      if (r.status === 404 || r.status === 410) await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(s.endpoint).run()
      else if (!r.ok) console.error('push refused', r.status, (await r.text()).slice(0, 200))
      return r.ok
    } catch (e) {
      console.error('push failed', String(e))
      return false
    }
  }))
  return sent.filter(Boolean).length
}

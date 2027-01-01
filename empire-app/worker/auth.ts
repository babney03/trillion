import { b64u, fail, first, getMeta, hmac, json, random, same, sha256, unb64u, type Env } from './env'

/**
 * One owner. A passcode signs a device in, Face ID or Touch ID (a passkey) does the same without typing.
 * A device stays signed in for 60 days after it was last used. Only fingerprints of secrets are stored.
 */
const COOKIE = '__Host-empire'
const KEEP = 60 * 86_400_000
const MIN = 60_000
/** Wrong passcodes allowed per address, and in total, before a wait. */
const PER_PLACE = { max: 6, wait: 15 * MIN }
const IN_ALL = { max: 30, wait: 60 * MIN }

const cookie = (value: string, age: number) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`
const tokenOf = (req: Request) => new RegExp(`(?:^|; )${COOKIE}=([\\w-]{20,})`).exec(req.headers.get('cookie') ?? '')?.[1]

export async function signedIn(req: Request, env: Env, now: number): Promise<boolean> {
  const t = tokenOf(req)
  if (!t) return false
  const hash = b64u(await sha256(t))
  const s = await env.DB.prepare('SELECT seen_at FROM sessions WHERE hash = ?').bind(hash).first<{ seen_at: number }>()
  if (!s || now - s.seen_at > KEEP) return false
  if (now - s.seen_at > 3_600_000) await env.DB.prepare('UPDATE sessions SET seen_at = ? WHERE hash = ?').bind(now, hash).run()
  return true
}

async function open(env: Env, now: number): Promise<Response> {
  const t = random()
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sessions (hash, created_at, seen_at) VALUES (?, ?, ?)').bind(b64u(await sha256(t)), now, now),
    env.DB.prepare('DELETE FROM sessions WHERE seen_at < ?').bind(now - KEEP),
  ])
  return json({ ok: true }, 200, { 'set-cookie': cookie(t, KEEP / 1000) })
}

const print = (env: Env, passcode: string, salt: string) => hmac(env.PEPPER, `passcode:${salt}:${passcode}`)
async function sealed(env: Env, passcode: string) {
  const salt = random(16)
  return `${salt}.${await print(env, passcode, salt)}`
}
const goodPasscode = (p: unknown): p is string => typeof p === 'string' && p.length >= 6 && p.length <= 200

/** Counts a try before looking at it, so many at once cannot slip through. Returns the minutes to wait, or 0. */
async function tooMany(env: Env, who: string, rule: { max: number; wait: number }, now: number): Promise<number> {
  const r = await env.DB.prepare(
    `INSERT INTO attempts (who, n, until) VALUES (?1, 1, ?2)
     ON CONFLICT(who) DO UPDATE SET n = CASE WHEN until < ?3 THEN 1 ELSE n + 1 END, until = CASE WHEN until < ?3 OR n + 1 = ?4 THEN ?2 ELSE until END
     RETURNING n, until`,
  ).bind(who, now + rule.wait, now, rule.max).first<{ n: number; until: number }>()
  return r && r.n > rule.max ? Math.max(1, Math.ceil((r.until - now) / MIN)) : 0
}

async function checkPasscode(req: Request, env: Env, passcode: unknown, now: number): Promise<Response | null> {
  const place = `ip:${b64u(await sha256(req.headers.get('cf-connecting-ip') ?? 'local')).slice(0, 16)}`
  const wait = (await tooMany(env, place, PER_PLACE, now)) || (await tooMany(env, 'all', IN_ALL, now))
  if (wait) return fail(`Too many wrong tries. Wait ${wait} ${wait === 1 ? 'minute' : 'minutes'}, or use Face ID.`, 429)
  const saved = await getMeta(env, 'passcode')
  const [salt, want] = (saved ?? '.').split('.')
  if (!saved || typeof passcode !== 'string' || !same(await print(env, passcode, salt), want)) return fail('That’s not the passcode.', 401)
  await env.DB.prepare('DELETE FROM attempts WHERE who IN (?, ?)').bind(place, 'all').run()
  return null
}

/** A challenge carries its own expiry and signature, so nothing is stored until it is used. */
async function challenge(env: Env, now: number) {
  const body = `${random(16)}.${now + 3 * MIN}`
  return b64u(new TextEncoder().encode(`${body}.${await hmac(env.PEPPER, `challenge:${body}`)}`))
}
async function goodChallenge(env: Env, c: string, now: number) {
  const [r, until, sig] = new TextDecoder().decode(unb64u(c)).split('.')
  return !!sig && Number(until) > now && same(sig, await hmac(env.PEPPER, `challenge:${r}.${until}`)) && (await first(env, `challenge:${r}`, now))
}

/** WebCrypto wants r and s side by side; authenticators send them as DER. */
export function derToRaw(der: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(64)
  let p = 2
  for (const end of [32, 64]) {
    const len = der[p + 1]
    let v = der.subarray(p + 2, p + 2 + len)
    while (v.length > 32) v = v.subarray(1)
    out.set(v, end - v.length)
    p += 2 + len
  }
  return out
}

async function checkPasskey(env: Env, b: any, origin: string, now: number): Promise<boolean> {
  const key = await env.DB.prepare('SELECT spki, alg FROM passkeys WHERE id = ?').bind(String(b.id)).first<{ spki: string; alg: number }>()
  if (!key) return false
  const client = unb64u(b.clientData), auth = unb64u(b.authData), sig = unb64u(b.signature)
  const c = JSON.parse(new TextDecoder().decode(client))
  if (c.type !== 'webauthn.get' || c.origin !== origin || !(await goodChallenge(env, c.challenge, now))) return false
  const site = await sha256(new URL(origin).hostname)
  // Bits 1 and 4: someone was there, and it was the owner (face, finger or device PIN).
  if (auth.length < 37 || site.some((x, i) => auth[i] !== x) || (auth[32] & 5) !== 5) return false
  const signed = new Uint8Array([...auth, ...(await sha256(client))])
  const ec = key.alg === -7
  const k = await crypto.subtle.importKey('spki', unb64u(key.spki), ec ? { name: 'ECDSA', namedCurve: 'P-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
  return crypto.subtle.verify(ec ? { name: 'ECDSA', hash: 'SHA-256' } : 'RSASSA-PKCS1-v1_5', k, ec ? derToRaw(sig) : sig, signed)
}

/** Requests that work without being signed in. Null when the path is not one of them. */
export async function openDoor(path: string, req: Request, env: Env, now: number): Promise<Response | null> {
  if (path === '/api/me') {
    const [passcode, keys, ok] = await Promise.all([getMeta(env, 'passcode'), env.DB.prepare('SELECT COUNT(*) n FROM passkeys').first<{ n: number }>(), signedIn(req, env, now)])
    return json({ ready: !!passcode, signedIn: ok, passkeys: keys?.n ?? 0 })
  }
  if (!['/api/setup', '/api/login', '/api/passkey/challenge', '/api/passkey/login'].includes(path)) return null
  const b = (await req.json().catch(() => ({}))) as any
  if (path === '/api/passkey/challenge') {
    const keys = await env.DB.prepare('SELECT id FROM passkeys').all<{ id: string }>()
    return json({ challenge: await challenge(env, now), ids: keys.results.map((k) => k.id) })
  }
  if (path === '/api/passkey/login') {
    const ok = await checkPasskey(env, b, new URL(req.url).origin, now).catch(() => false)
    return ok ? open(env, now) : fail('That didn’t work. Use your passcode.', 401)
  }
  if (path === '/api/setup') {
    if (await getMeta(env, 'passcode')) return fail('A passcode is already set. Sign in with it.', 409)
    const wait = await tooMany(env, 'setup', PER_PLACE, now)
    if (wait) return fail(`Too many tries. Wait ${wait} minutes.`, 429)
    if (typeof b.code !== 'string' || !env.SETUP_CODE || !same(b.code, env.SETUP_CODE)) return fail('This setup link isn’t right. Open the exact link you were given.', 401)
    if (!goodPasscode(b.passcode)) return fail('Use at least 6 characters.')
    const r = await env.DB.prepare('INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)').bind('passcode', await sealed(env, b.passcode)).run()
    return r.meta.changes ? open(env, now) : fail('A passcode is already set. Sign in with it.', 409)
  }
  return (await checkPasscode(req, env, b.passcode, now)) ?? open(env, now)
}

/** The lock's own settings, for a signed-in device. */
export async function lockSettings(path: string, req: Request, env: Env, b: any, now: number): Promise<Response | null> {
  if (path === '/api/logout') {
    await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(b64u(await sha256(tokenOf(req)!))).run()
    return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) })
  }
  if (path === '/api/passkey/add') {
    if (typeof b.id !== 'string' || typeof b.spki !== 'string' || ![-7, -257].includes(b.alg) || b.id.length > 400 || b.spki.length > 1200) return fail('This device’s key can’t be used.')
    if (!(await goodChallenge(env, String(b.challenge), now).catch(() => false))) return fail('That took too long. Try again.')
    await env.DB.prepare('INSERT OR REPLACE INTO passkeys (id, spki, alg, created_at) VALUES (?, ?, ?, ?)').bind(b.id, b.spki, b.alg, now).run()
    return json({ ok: true })
  }
  if (path === '/api/passcode') {
    const no = await checkPasscode(req, env, b.old, now)
    if (no) return no
    if (!goodPasscode(b.passcode)) return fail('Use at least 6 characters.')
    // For a lost phone: a new passcode signs out every device but this one, with its Face ID key and its notifications.
    await env.DB.batch([env.DB.prepare('UPDATE meta SET value = ? WHERE key = ?').bind(await sealed(env, b.passcode), 'passcode'), ...['sessions', 'passkeys', 'push_subs'].map((t) => env.DB.prepare(`DELETE FROM ${t}`))])
    return open(env, now)
  }
  return null
}

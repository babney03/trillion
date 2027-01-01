import type { CalEvent } from '../src/data/types'
import { KINDS } from '../src/data/types'
import { addDays } from '../src/data/dates'
import { lockSettings, openDoor, signedIn } from './auth'
import { fail, first, getMeta, json, random, same, setMeta, type Env } from './env'
import { lookUp } from './food'
import { toIcs } from './ics'
import { publicKey, pushAll } from './push'
import { clockFix, due, localNow } from './remind'

const PAGE = 1000
const DAY_RE = /^(?:\d{4}-\d{2}-\d{2}|\*|)$/

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url)
    try {
      if (url.pathname.startsWith('/cal/')) return await calendar(url, env)
      if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req)
      return await api(url, req, env)
    } catch (e) {
      console.error(url.pathname.startsWith('/cal/') ? '/cal' : url.pathname, e instanceof Error ? e.stack : String(e))
      return fail('Something went wrong on the server. Nothing you typed is lost.', 500)
    }
  },

  async scheduled(_, env) {
    const now = Date.now()
    const tz = await getMeta(env, 'tz')
    const site = await getMeta(env, 'site')
    if (!tz || !site) return
    const [zone, fix] = tz.split('|')
    const at = localNow(now + Number(fix ?? 0) * 60_000, zone)
    if (at.min === 240) await env.DB.prepare('DELETE FROM once WHERE at < ?').bind(now - 7 * 86_400_000).run()
    // Repeating events are filed under "*", the others under their day. The longest lead is a week.
    const rows = await env.DB.prepare("SELECT id, data FROM records WHERE kind = 'event' AND deleted = 0 AND (day = '*' OR day BETWEEN ? AND ?)").bind(at.day, addDays(at.day, 8)).all<{ id: string; data: string }>()
    for (const r of due(rows.results.map((x) => ({ ...JSON.parse(x.data), id: x.id }) as CalEvent), at).slice(0, 12)) {
      if (!(await first(env, r.key, now))) continue
      // Nothing got through: forget it was tried, so the next minute tries again while it is still useful.
      if (!(await pushAll(env, site, r.message, now))) await env.DB.prepare('DELETE FROM once WHERE key = ?').bind(r.key).run()
    }
  },
} satisfies ExportedHandler<Env>

async function api(url: URL, req: Request, env: Env): Promise<Response> {
  const now = Date.now()
  const path = url.pathname
  if (req.method !== 'GET' && (req.headers.get('origin') !== url.origin || !req.headers.get('content-type')?.startsWith('application/json'))) return fail('Open the app itself to do that.', 403)
  if (req.method === 'GET' && !['/api/me', '/api/food'].includes(path)) return fail('Not found.', 404)
  const open = await openDoor(path, req, env, now)
  if (open) return open
  if (!(await signedIn(req, env, now))) return fail('Sign in first.', 401)

  if (path === '/api/food') {
    const code = url.searchParams.get('code') ?? ''
    if (!/^\d{8,14}$/.test(code)) return fail('That isn’t a food barcode.')
    const p = await lookUp(code)
    return p === 'down' ? fail('The food list isn’t answering. Try again, or type the label.', 502) : json({ product: p })
  }
  const text = await req.text()
  if (text.length > 1_500_000) return fail('That is too much at once.', 413)
  const b = JSON.parse(text || '{}')
  if (path === '/api/sync') return sync(b, url, env, now)
  const lock = await lockSettings(path, req, env, b, now)
  if (lock) return lock

  switch (path) {
    case '/api/push/key': return json({ key: publicKey(JSON.parse(env.VAPID_KEY)) })
    case '/api/push/add': {
      const s = b.sub ?? {}
      if (!/^https:\/\//.test(s.endpoint ?? '') || s.endpoint.length > 1000 || typeof s.keys?.p256dh !== 'string' || typeof s.keys?.auth !== 'string') return fail('This browser can’t get notifications.')
      await env.DB.prepare('INSERT OR REPLACE INTO push_subs (endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?)').bind(s.endpoint, s.keys.p256dh, s.keys.auth, now).run()
      return json({ ok: true })
    }
    case '/api/push/remove':
      await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(String(b.endpoint)).run()
      return json({ ok: true })
    case '/api/push/test':
      return json({ sent: await pushAll(env, url.origin, { title: 'Notifications are on', body: 'Your reminders will look like this.', tag: 'test', url: '/' }, now) })
    case '/api/calendar-link': {
      let key = await getMeta(env, 'calendar')
      if (!key || b.fresh) await setMeta(env, 'calendar', (key = random(24)))
      return json({ url: `${url.origin}/cal/${key}.ics` })
    }
  }
  return fail('Not found.', 404)
}

/** Takes what the device changed, gives back what it has not seen. */
async function sync(b: any, url: URL, env: Env, now: number): Promise<Response> {
  const since = Number.isSafeInteger(b.since) && b.since >= 0 ? b.since : 0
  const changes = Array.isArray(b.changes) ? b.changes : []
  if (changes.length > 400) return fail('That is too much at once.', 413)
  const clean = []
  for (const c of changes) {
    if (typeof c?.id !== 'string' || !/^[\w:.-]{1,80}$/.test(c.id) || !KINDS.includes(c.kind) || !DAY_RE.test(c.day) || !Number.isFinite(c.updatedAt) || typeof c.data !== 'object' || c.data === null) return fail('One of the changes could not be read.')
    // A device whose clock runs ahead must not win over every later edit.
    clean.push({ id: c.id, kind: c.kind, day: c.day, data: c.data, at: Math.min(Math.floor(c.updatedAt), now + 60_000), del: c.deleted ? 1 : 0 })
  }
  if (clean.length)
    await env.DB.prepare(
      `INSERT INTO records (id, kind, day, data, updated_at, deleted, seq)
       SELECT j.value ->> 'id', j.value ->> 'kind', j.value ->> 'day', j.value -> 'data', j.value ->> 'at', j.value ->> 'del', top.m + j.key + 1
       FROM json_each(?1) j, (SELECT COALESCE(MAX(seq), 0) m FROM records) top WHERE true
       ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, day = excluded.day, data = excluded.data, updated_at = excluded.updated_at, deleted = excluded.deleted, seq = excluded.seq
       WHERE excluded.updated_at > records.updated_at`,
    ).bind(JSON.stringify(clean)).run()
  if (typeof b.tz === 'string' && b.tz.length < 60) {
    try {
      await setMeta(env, 'tz', `${b.tz}|${clockFix(now, b.tz, String(b.clock))}`)
      await setMeta(env, 'site', url.origin)
    } catch { /* a zone this server does not know: keep the last good one */ }
  }
  const rows = (await env.DB.prepare('SELECT * FROM records WHERE seq > ? ORDER BY seq LIMIT ?').bind(since, PAGE).all<{ id: string; kind: string; day: string; data: string; updated_at: number; deleted: number; seq: number }>()).results
  // Put together as text: the data is JSON already, and taking it apart only costs time.
  const list = rows.map((r) => `{"id":${JSON.stringify(r.id)},"kind":"${r.kind}","day":"${r.day}","updatedAt":${r.updated_at},"deleted":${r.deleted ? 'true' : 'false'},"data":${r.data}}`)
  return json(`{"seq":${rows.length ? rows[rows.length - 1].seq : since},"more":${rows.length === PAGE},"records":[${list.join(',')}]}`)
}

async function calendar(url: URL, env: Env): Promise<Response> {
  const key = await getMeta(env, 'calendar')
  const given = /^\/cal\/([\w-]{20,60})\.ics$/.exec(url.pathname)?.[1]
  if (!key || !given || !same(given, key)) return new Response('Not found', { status: 404 })
  const from = addDays(new Date().toISOString().slice(0, 10), -60)
  const rows = await env.DB.prepare("SELECT id, data, updated_at FROM records WHERE kind = 'event' AND deleted = 0 AND (day = '*' OR day >= ?) LIMIT 1500").bind(from).all<{ id: string; data: string; updated_at: number }>()
  return new Response(toIcs(rows.results.map((r) => ({ ...JSON.parse(r.data), id: r.id, updatedAt: r.updated_at }))), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, max-age=900', 'x-robots-tag': 'noindex' } })
}

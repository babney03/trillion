import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fileStore } from '../netlify/lib/store'
import { hostAllowed, makeListener } from '../server/app'
import { cronMatches } from '../server/cron'
import { importAll, skip } from '../server/import'

const root = mkdtempSync(join(tmpdir(), 'trillion-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('private server: storage', () => {
  it('keeps, lists, replaces and deletes files by key', async () => {
    const s = fileStore(join(root, 'a'))
    expect(await s.get('bot/state', { type: 'json' })).toBeNull()
    await s.setJSON('bot/state', { n: 1 })
    await s.setJSON('bot/state.bak', { n: 0 })
    await s.set('vault/notes/Research/Agenda été.md', '# Agenda')
    expect(await s.get('bot/state', { type: 'json' })).toEqual({ n: 1 })
    expect(await s.get('vault/notes/Research/Agenda été.md', { type: 'text' })).toBe('# Agenda')
    const before = (await s.list({ prefix: 'bot/' })).blobs
    expect(before.map((b) => b.key)).toEqual(['bot/state', 'bot/state.bak'])
    // The mark the Obsidian sync compares: the same text keeps it, new text changes it.
    await s.setJSON('bot/state', { n: 1 })
    expect((await s.list({ prefix: 'bot/' })).blobs[0].etag).toBe(before[0].etag)
    await s.setJSON('bot/state', { n: 2 })
    expect((await s.list({ prefix: 'bot/' })).blobs[0].etag).not.toBe(before[0].etag)
    await s.delete('bot/state')
    await s.delete('bot/state')
    expect((await s.list()).blobs.map((b) => b.key)).toEqual(['bot/state.bak', 'vault/notes/Research/Agenda été.md'])
  })

  it('never writes outside its folder, and only the owner can read it', async () => {
    const dir = join(root, 'b')
    const s = fileStore(dir)
    await s.set('../../escape', 'x')
    await s.set('/etc/passwd', 'x')
    expect(readdirSync(join(dir, 'blobs')).sort()).toEqual(['%2Fetc%2Fpasswd', '..%2F..%2Fescape'])
    for (const bad of ['', '.', '..', 'x'.repeat(300)]) await expect(s.set(bad, 'x')).rejects.toThrow(/Bad storage key/)
    expect(statSync(dir).mode & 0o077).toBe(0)
    expect(statSync(join(dir, 'blobs', '%2Fetc%2Fpasswd')).mode & 0o077).toBe(0)
  })

  it('survives many writes at once, whole every time, leaving nothing behind', async () => {
    const dir = join(root, 'c')
    const s = fileStore(dir)
    await Promise.all(Array.from({ length: 40 }, (_, i) => s.setJSON('k', { i, pad: 'x'.repeat(50_000) })))
    expect((await s.get('k', { type: 'json' })).pad.length).toBe(50_000)
    expect(readdirSync(join(dir, 'tmp'))).toEqual([])
  })
})

describe('private server: schedule', () => {
  const at = (h: number, m: number) => new Date(Date.UTC(2026, 11, 27, h, m, 1))
  const minutes = (e: string) => Array.from({ length: 60 }, (_, m) => m).filter((m) => cronMatches(e, at(3, m)))
  it('runs each job at the minutes Netlify did', () => {
    expect(minutes('*/5 * * * *')).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55])
    expect(minutes('2-59/5 * * * *')).toEqual([2, 7, 12, 17, 22, 27, 32, 37, 42, 47, 52, 57])
    expect(minutes('*/15 * * * *')).toEqual([0, 15, 30, 45])
    expect(minutes('22 * * * *')).toEqual([22])
  })
  it('handles hours and weekdays, and refuses nonsense', () => {
    // 27 December 2026 is a Sunday.
    expect(cronMatches('0 13 * * 0', at(13, 0))).toBe(true)
    expect(cronMatches('0 13 * * 7', at(13, 0))).toBe(true)
    expect(cronMatches('0 13 * * 1-5', at(13, 0))).toBe(false)
    expect(cronMatches('0 13 1 * 0', at(13, 0))).toBe(true)
    for (const bad of ['* * * *', '61 * * * *', '*/0 * * * *', 'x * * * *']) expect(() => cronMatches(bad, at(0, 0))).toThrow()
  })
})

describe('private server: website', () => {
  let server: Server
  let port = 0
  const seen: { method: string; pin: string | null; body: string }[] = []
  beforeAll(async () => {
    const dist = join(root, 'dist')
    mkdirSync(join(dist, 'assets'), { recursive: true })
    writeFileSync(join(dist, 'index.html'), '<title>Trillion</title>')
    writeFileSync(join(dist, 'assets', 'app.js'), 'x'.repeat(5000))
    writeFileSync(join(root, 'dist-private.txt'), 'secret')
    server = createServer(makeListener(dist, {
      '/api/echo': async (r) => { seen.push({ method: r.method, pin: r.headers.get('x-trillion-pin'), body: await r.text() }); return Response.json({ ok: true }, { status: 201 }) },
      '/api/broken': () => { throw new Error('private detail') },
    }))
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
    port = (server.address() as AddressInfo).port
  })
  afterAll(() => void server.close())
  const call = (path: string, o: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
    new Promise<{ status: number; headers: Record<string, any>; text: string }>((ok, no) => {
      const q = request({ port, path, method: o.method ?? 'GET', headers: { host: 'trillion.tail1234.ts.net', ...o.headers } }, (r) => {
        const parts: Buffer[] = []
        r.on('data', (c) => parts.push(c)).on('end', () => ok({ status: r.statusCode!, headers: r.headers, text: Buffer.concat(parts).toString() }))
      })
      q.on('error', no)
      q.end(o.body)
    })

  it('serves the app: the page always fresh, its files kept for good', async () => {
    const page = await call('/')
    expect([page.status, page.text, page.headers['cache-control']]).toEqual([200, '<title>Trillion</title>', 'no-cache'])
    const js = await call('/assets/app.js', { headers: { 'accept-encoding': 'gzip' } })
    expect(js.headers['content-encoding']).toBe('gzip')
    expect(js.headers['cache-control']).toMatch(/immutable/)
    expect((await call('/missing.js')).status).toBe(404)
  })
  it('never serves a file outside the app', async () => {
    for (const p of ['/../dist-private.txt', '/..%2fdist-private.txt', '/%2e%2e/dist-private.txt', '/assets/..%2f..%2fdist-private.txt', '/%00', '/%']) {
      const r = await call(p)
      expect(r.status).toBeGreaterThanOrEqual(400)
      expect(r.text).not.toContain('secret')
    }
  })
  it('answers only at the private address', async () => {
    expect((await call('/', { headers: { host: 'evil.example' } })).status).toBe(403)
    expect((await call('/api/echo', { headers: { host: 'trillion.ts.net.evil.example' } })).status).toBe(403)
    expect(['a.ts.net', 'localhost:4173', '127.0.0.1:4173', 'ats.net', 'x.com', undefined].map(hostAllowed)).toEqual([true, true, true, false, false, false])
  })
  it('passes changes through with the PIN, but not from another website', async () => {
    const post = (headers: Record<string, string>) => call('/api/echo', { method: 'POST', body: '{"a":1}', headers })
    seen.length = 0
    expect((await post({ origin: 'https://trillion.tail1234.ts.net', 'sec-fetch-site': 'same-origin', 'x-trillion-pin': '000000' })).status).toBe(201)
    expect(seen).toEqual([{ method: 'POST', pin: '000000', body: '{"a":1}' }])
    expect((await post({ origin: 'https://evil.example' })).status).toBe(403)
    expect((await post({ 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect((await post({ origin: 'null' })).status).toBe(403)
    expect(seen.length).toBe(1)
  })
  it('refuses oversized bodies and hides error details', async () => {
    expect((await call('/api/echo', { method: 'POST', body: 'x'.repeat(6 * 1024 * 1024 + 1) })).status).toBe(413)
    const r = await call('/api/broken')
    expect(r.status).toBe(500)
    expect(r.text).not.toContain('private detail')
    expect((await call('/api/constructor')).status).toBe(404)
  })
})

describe('private server: copying from the old site', () => {
  const old: Record<string, string> = { 'bot/state': '{"n":1}', 'journal/v1': '{"trades":[]}', 'secrets/vault': 'token', 'alerts/subs': '[]', 'vault/state': '{}', 'vault/notes/A.md': '# A' }
  const from = (o: Record<string, string | null>) => ({ list: async () => ({ blobs: Object.keys(o).map((key) => ({ key })) }), get: async (k: string) => o[k] })

  it('brings everything except logins, phones and the sync position', async () => {
    const dir = join(root, 'imp')
    expect(await importAll(from(old), dir)).toEqual({ copied: 3, skipped: 3, previous: null })
    expect((await fileStore(dir).list()).blobs.map((b) => b.key)).toEqual(['bot/state', 'journal/v1', 'vault/notes/A.md'])
    expect(['secrets/tradelocker', 'vault/status', 'journal/v1.bak'].map(skip)).toEqual([true, true, false])
  })
  it('keeps this server’s own logins on a second copy, and saves what was there before', async () => {
    const dir = join(root, 'imp')
    const s = fileStore(dir)
    await s.set('secrets/vault', 'new token')
    await s.set('bot/state', '{"n":5}')
    const r = await importAll(from({ ...old, 'bot/state': '{"n":2}' }), dir)
    expect(await s.get('bot/state', { type: 'json' })).toEqual({ n: 2 })
    expect(await s.get('secrets/vault', { type: 'text' })).toBe('new token')
    expect(readFileSync(join(r.previous!, 'bot%2Fstate'), 'utf8')).toBe('{"n":5}')
  })
  it('changes nothing if any file fails to copy, or the old site is empty', async () => {
    const dir = join(root, 'imp')
    await expect(importAll(from({ ...old, 'vault/notes/A.md': null }), dir)).rejects.toThrow(/nothing was changed/)
    await expect(importAll(from({ 'cache/x': '1' }), dir)).rejects.toThrow(/no bot data/)
    expect(await fileStore(dir).get('bot/state', { type: 'json' })).toEqual({ n: 2 })
  })
})

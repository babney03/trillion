import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initState } from '../src/bot/core'
import type { JournalEntry } from '../src/bot/types'
import { cleanTrade } from '../src/journal/model'
import { buildNotes, dailyBias, marketNotes, mergeBy, newsNote, safeNotePath, trendsNote } from '../src/vault/notes'

// In-memory stand-in for Netlify Blobs.
const mem = new Map<string, { v: string; etag: number }>()
let etag = 0
vi.mock('@netlify/blobs', () => ({
  getStore: () => ({
    get: async (k: string, o?: { type?: string }) => {
      const x = mem.get(k)
      if (!x) return null
      return o?.type === 'json' ? JSON.parse(x.v) : x.v
    },
    set: async (k: string, v: string) => void mem.set(k, { v, etag: ++etag }),
    setJSON: async (k: string, v: unknown) => void mem.set(k, { v: JSON.stringify(v), etag: ++etag }),
    delete: async (k: string) => void mem.delete(k),
    list: async ({ prefix }: { prefix: string }) => ({ blobs: [...mem.entries()].filter(([k]) => k.startsWith(prefix)).map(([key, x]) => ({ key, etag: String(x.etag) })) }),
  }),
}))

const T = Date.UTC(2026, 11, 7, 15, 0)
const day = (d: number, o: number, h: number, l: number, c: number) => ({ t: Date.UTC(2026, 10, d), o, h, l, c })

describe('vault notes', () => {
  it('applies the daily bias rule exactly as the bot does', () => {
    const prev = day(1, 100, 110, 90, 105)
    expect(dailyBias(day(2, 105, 115, 100, 112), prev)).toBe('bullish') // close above prior high
    expect(dailyBias(day(2, 100, 105, 85, 88), prev)).toBe('bearish') // close below prior low
    expect(dailyBias(day(2, 105, 112, 100, 108), prev)).toBe('bearish') // swept high, closed inside
    expect(dailyBias(day(2, 100, 105, 88, 95), prev)).toBe('bullish') // swept low, closed inside
    expect(dailyBias(day(2, 100, 108, 92, 101), prev)).toBe('neutral')
  })

  it('only accepts safe relative markdown paths from agents', () => {
    expect(safeNotePath('Research/2026-12-08 Idea.md')).toBe('Research/2026-12-08 Idea.md')
    expect(safeNotePath('/Strategies/PB.md')).toBe('Strategies/PB.md')
    expect(safeNotePath('../secrets.md')).toBeNull()
    expect(safeNotePath('.obsidian/app.md')).toBeNull()
    expect(safeNotePath('Research/note.txt')).toBeNull()
  })

  it('merges sightings and keeps the first one', () => {
    expect(mergeBy([{ k: 'a', t: 1 }], [{ k: 'a', t: 2 }, { k: 'b', t: 3 }], (x) => x.k)).toEqual([{ k: 'a', t: 1 }, { k: 'b', t: 3 }])
  })

  it('builds bot, track and journal notes with each kind of data in its own folder', () => {
    const state = initState(T)
    const journal: JournalEntry[] = [
      { id: '1', track: 'GOLD:liquidity', market: 'GOLD', strategy: 'liquidity', side: 'long', setup: 'x', entryT: T - 7200_000, exitT: T - 3600_000, entry: 4200, exit: 4250, stop: 4180, target: 4250, qty: 1, pnl: 250, fees: 2, r: 2.4, reason: 'target', bars: 12, taken: true, equityAfter: 10250, ctx: { session: 'newyork', vol: 'normal' } },
    ]
    const t = cleanTrade({ date: '2026-12-05', time: '09:41', market: 'xauusd', side: 'short', entry: 4300, stop: 4310, exit: 4280, pnl: 600, tags: ['ICC', 'Daily bias'], notes: 'Waited | for the retest' }, T)!
    const notes = buildNotes({ state, journal, personal: { trades: [t], days: { '2026-12-05': { notes: 'Patient day.', updatedAt: T } } }, extra: { 'Research/Log.md': '# Log' }, inbox: ['Test ICC on oil.md'] })
    expect(Object.keys(notes)).toEqual(expect.arrayContaining(['Home.md', 'Bot/Overview.md', 'Bot/Lessons.md', 'Bot/Trades/2026-12.md', 'Bot/Tracks/Gold - Trillion Liquidity.md', 'Journal/Days/2026-12-05.md', 'Journal/2026-12.md', 'Journal/Summary.md', 'Research/Log.md']))
    expect(notes['Bot/Trades/2026-12.md']).toContain('+2.40')
    expect(notes['Journal/Days/2026-12-05.md']).toContain('#ICC #Daily-bias')
    expect(notes['Journal/Days/2026-12-05.md']).toContain('Patient day.')
    expect(notes['Journal/Summary.md']).toContain('| ICC | 1 | 100% | $600.00 | +2.00 |')
    expect(notes['Home.md']).toContain('[[Inbox/Test ICC on oil]]')
    // Generated notes are stable: same data, same text, so nothing is pushed twice.
    expect(buildNotes({ state, journal, personal: null, extra: {} })['Bot/Overview.md']).toBe(notes['Bot/Overview.md'])
  })

  it('renders market months, news and trends', () => {
    const bars = Array.from({ length: 40 }, (_, i) => ({ t: Date.UTC(2026, 9, 25) + i * 86_400_000, o: 100 + i, h: 104 + i, l: 99 + i, c: 103.5 + i }))
    const m = marketNotes('Gold', bars, 1, Date.UTC(2026, 11, 7))
    expect(Object.keys(m)).toEqual(expect.arrayContaining(['Markets/Gold.md', 'Markets/Gold/2026-10.md', 'Markets/Gold/2026-11.md']))
    expect(m['Markets/Gold.md']).toContain('Bias for today by your rule: **bullish**')
    const n = newsNote('2026-12-07', { sections: { energy: [{ title: 'OPEC [cuts] output', link: 'https://x.test/a', t: T, source: 'Rigzone' }] }, calendar: [{ title: 'CPI', currency: 'USD', t: T, impact: 'High', forecast: '0.3%', previous: '0.2%' }], ipos: [] })
    expect(n).toContain('## Oil and energy')
    expect(n).toContain('[OPEC cuts output](https://x.test/a)')
    expect(n).toContain('| 10:00 | USD | CPI | High | 0.3% | 0.2% |')
    expect(trendsNote('2026-12-07', { coins: [{ name: 'Pepe', symbol: 'PEPE', rank: 30, price: 0.00001, change24h: 12.3, seen: T }], pools: [] })).toContain('Pepe (PEPE)')
  })
})

describe('vault sync', () => {
  const calls: { method: string; url: string; body?: any }[] = []
  let repoPrivate = true
  let empty = true
  beforeEach(() => {
    mem.clear()
    calls.length = 0
    repoPrivate = true
    empty = true
    process.env.GITHUB_VAULT_TOKEN = 'test-token'
    process.env.VAULT_REPO = 'me/brain'
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ method, url, body })
      const path = url.replace('https://api.github.com/repos/me/brain', '')
      const res = (status: number, data: unknown) => new Response(JSON.stringify(data), { status })
      if (path === '') return res(200, { private: repoPrivate, default_branch: 'main' })
      if (path.startsWith('/git/ref/heads/main')) return empty ? res(409, { message: 'Git Repository is empty.' }) : res(200, { object: { sha: 'c1' } })
      if (path === '/contents/README.md' && method === 'PUT') return (empty = false), res(201, {})
      if (path.startsWith('/contents/Inbox?')) return res(200, [{ type: 'file', name: 'Idea.md', path: 'Inbox/Idea.md', sha: 's1', size: 20 }])
      if (path.startsWith('/contents/Inbox/Idea.md')) return res(200, { content: Buffer.from('Test ICC on oil').toString('base64') })
      if (path === '/git/commits/c1') return res(200, { tree: { sha: 't1' } })
      if (path === '/git/trees') return res(201, { sha: 't2' })
      if (path === '/git/commits') return res(201, { sha: 'c2' })
      if (path === '/git/refs/heads/main') return res(200, {})
      return res(404, { message: 'unexpected ' + path })
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('waits quietly until it is connected', async () => {
    delete process.env.GITHUB_VAULT_TOKEN
    const { syncVault } = await import('../netlify/lib/vault')
    const st = await syncVault()
    expect(st.ok).toBe(false)
    expect(st.msg).toMatch(/Not connected yet/)
    expect(calls).toHaveLength(0)
  })

  it('never pushes to a public repository', async () => {
    repoPrivate = false
    const { syncVault } = await import('../netlify/lib/vault')
    const st = await syncVault()
    expect(st.ok).toBe(false)
    expect(st.msg).toMatch(/public/)
    expect(calls.some((c) => c.method !== 'GET')).toBe(false)
  })

  it('starts an empty repository, pulls the inbox, pushes once, then only changes', async () => {
    mem.set('vault/notes/Research/Log.md', { v: '# Research log', etag: ++etag })
    const { syncVault } = await import('../netlify/lib/vault')
    const st = await syncVault()
    expect(st.ok).toBe(true)
    expect(calls.find((c) => c.url.endsWith('/contents/README.md'))?.method).toBe('PUT')
    const tree = calls.find((c) => c.url.endsWith('/git/trees'))!.body
    expect(tree.base_tree).toBe('t1')
    expect(tree.tree.map((x: any) => x.path)).toEqual(expect.arrayContaining(['Home.md', 'Research/Log.md']))
    expect(mem.get('vault/inbox/Idea.md')?.v).toBe('Test ICC on oil')

    calls.length = 0
    const again = await syncVault()
    expect(again.msg).toBe('Up to date.')
    expect(calls.some((c) => c.url.endsWith('/git/trees'))).toBe(false)

    mem.set('vault/notes/Research/Log.md', { v: '# Research log\n- test 61', etag: ++etag })
    calls.length = 0
    await syncVault()
    expect(calls.find((c) => c.url.endsWith('/git/trees'))!.body.tree.map((x: any) => x.path)).toEqual(['Research/Log.md'])
  })

  it('can be connected from the app: checks the token with GitHub, refuses public repositories, then syncs', async () => {
    delete process.env.GITHUB_VAULT_TOKEN
    delete process.env.VAULT_REPO
    const { connectVault, vaultConfig } = await import('../netlify/lib/vault')
    repoPrivate = false
    expect((await connectVault('github_pat_' + 'x'.repeat(30), 'me/brain')).msg).toMatch(/public/)
    expect((await vaultConfig()).from).toBe('none')
    repoPrivate = true
    expect((await connectVault('short', 'me/brain')).ok).toBe(false)
    const r = await connectVault('github_pat_' + 'x'.repeat(30), 'https://github.com/me/brain.git')
    expect(r.ok).toBe(true)
    expect(await vaultConfig()).toMatchObject({ from: 'app', repo: 'me/brain' })
    expect(calls.some((c) => c.url.endsWith('/git/trees'))).toBe(true)
  })
})

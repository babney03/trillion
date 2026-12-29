import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { JournalData } from '../src/journal/model'
import { buildTrades, fillsFromOrders, grossPnl, rowsToObjects } from '../src/journal/tradelocker'

// In-memory stand-in for Netlify Blobs.
const mem = new Map<string, string>()
vi.mock('@netlify/blobs', () => ({
  getStore: () => ({
    get: async (k: string, o?: { type?: string }) => {
      const x = mem.get(k)
      if (x === undefined) return null
      return o?.type === 'json' ? JSON.parse(x) : x
    },
    setJSON: async (k: string, v: unknown) => void mem.set(k, JSON.stringify(v)),
    set: async (k: string, v: string) => void mem.set(k, v),
    delete: async (k: string) => void mem.delete(k),
  }),
}))
const { connectTradeLocker, disconnectTradeLocker, syncTradeLocker, maskEmail } = await import('../netlify/lib/brokers')

const H = 3600_000
const T0 = Date.UTC(2026, 11, 10, 15)
const ORDER_COLS = ['id', 'tradableInstrumentId', 'routeId', 'qty', 'side', 'type', 'status', 'filledQty', 'avgPrice', 'price', 'stopPrice', 'validity', 'expireDate', 'createdDate', 'lastModified', 'isOpen', 'positionId', 'stopLoss', 'stopLossType', 'takeProfit', 'takeProfitType', 'strategyId']
const POS_COLS = ['id', 'tradableInstrumentId', 'routeId', 'side', 'qty', 'avgPrice', 'stopLossId', 'takeProfitId', 'openDate', 'unrealizedPl', 'strategyId']

type O = { id: string; tid: number; side: 'buy' | 'sell'; qty: number; px: number; t: number; pos: string; status?: string; sl?: number; tp?: number }
const order = (o: O) => {
  const v: Record<string, unknown> = {
    id: o.id, tradableInstrumentId: String(o.tid), routeId: '1', qty: String(o.qty), side: o.side, type: 'market', status: o.status ?? 'Filled',
    filledQty: o.status === 'Cancelled' ? '0' : String(o.qty), avgPrice: o.status === 'Cancelled' ? '0' : String(o.px), price: '0', stopPrice: '0',
    validity: 'IOC', expireDate: null, createdDate: String(o.t - 1000), lastModified: String(o.t), isOpen: 'false', positionId: o.pos,
    stopLoss: o.sl ? String(o.sl) : null, stopLossType: o.sl ? 'absolute' : null, takeProfit: o.tp ? String(o.tp) : null, takeProfitType: o.tp ? 'absolute' : null, strategyId: null,
  }
  return ORDER_COLS.map((c) => v[c] ?? null)
}

const ORDERS: O[] = [
  // Gold long, 0.5 lots, +$10 a ounce on 50 ounces.
  { id: 'o1', tid: 9001, side: 'buy', qty: 0.5, px: 2000, t: T0, pos: 'P1', sl: 1990, tp: 2030 },
  { id: 'o2', tid: 9001, side: 'sell', qty: 0.5, px: 2010, t: T0 + H, pos: 'P1' },
  // USDJPY short: profit in yen, converted at the exit price.
  { id: 'o3', tid: 9002, side: 'sell', qty: 1, px: 150, t: T0 + 2 * H, pos: 'P2' },
  { id: 'o4', tid: 9002, side: 'buy', qty: 1, px: 149, t: T0 + 3 * H, pos: 'P2' },
  // Still open.
  { id: 'o5', tid: 9003, side: 'buy', qty: 2, px: 20000, t: T0 + 4 * H, pos: 'P3' },
  // Cancelled: nothing filled.
  { id: 'o6', tid: 9003, side: 'buy', qty: 1, px: 0, t: T0 + 4 * H, pos: 'P9', status: 'Cancelled' },
  // Only the closing fill is in the history.
  { id: 'o7', tid: 9001, side: 'sell', qty: 1, px: 2005, t: T0 + 5 * H, pos: 'P4' },
  // Scaled out in two parts.
  { id: 'o8', tid: 9003, side: 'buy', qty: 2, px: 100, t: T0 + 6 * H, pos: 'P5' },
  { id: 'o9', tid: 9003, side: 'sell', qty: 1, px: 110, t: T0 + 7 * H, pos: 'P5' },
  { id: 'o10', tid: 9003, side: 'sell', qty: 1, px: 120, t: T0 + 8 * H, pos: 'P5' },
]
const INSTRUMENTS: Record<number, { name: string; lotSize: number; quote: string; base: string }> = {
  9001: { name: 'XAUUSD', lotSize: 100, quote: 'USD', base: 'XAU' },
  9002: { name: 'USDJPY', lotSize: 100000, quote: 'JPY', base: 'USD' },
  9003: { name: 'NAS100', lotSize: 1, quote: 'USD', base: 'NAS100' },
}

/** A pretend TradeLocker with just enough of the API. */
function fakeTL() {
  const s = {
    now: T0 + 10 * H,
    access: new Set<string>(),
    n: 0,
    refreshFails: false,
    calls: [] as string[],
    historyFrom: [] as number[],
    orders: ORDERS,
    open: [['P3', '9003', '1', 'buy', '2', '20000', null, null, String(T0 + 4 * H), '5', null]] as unknown[][],
  }
  const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const session = () => {
    const a = `A${++s.n}`
    s.access.add(a)
    return { accessToken: a, refreshToken: `R${s.n}`, expireDate: new Date(s.now + H).toISOString() }
  }
  const fetch = async (url: string, init: RequestInit = {}) => {
    const u = new URL(url)
    const path = u.pathname.replace('/backend-api', '')
    s.calls.push(`${init.method ?? 'GET'} ${path}`)
    if (!u.host.startsWith('demo.')) return res(404, {})
    if (path === '/auth/jwt/token') {
      const b = JSON.parse(String(init.body))
      if (b.email !== 'me@example.com' || b.password !== 'pw' || b.server !== 'OSP-DEMO') return res(401, { message: 'Invalid credentials' })
      return res(201, session())
    }
    if (path === '/auth/jwt/refresh') return s.refreshFails ? res(401, { message: 'Refresh token expired' }) : res(201, session())
    const h = new Headers(init.headers)
    if (!s.access.has((h.get('authorization') ?? '').replace('Bearer ', ''))) return res(401, { message: 'Unauthorized' })
    if (path === '/auth/jwt/all-accounts') return res(200, { accounts: [{ id: '701', name: 'Paper 1', currency: 'USD', accNum: '1', accountBalance: '10000.00', status: 'ACTIVE' }] })
    if (path.startsWith('/trade/') && h.get('accNum') !== '1') return res(400, { message: 'accNum header missing' })
    if (path === '/trade/config') return res(200, { s: 'ok', d: { ordersHistoryConfig: { columns: ORDER_COLS.map((id) => ({ id })) }, positionsConfig: { columns: POS_COLS.map((id) => ({ id })) } } })
    if (path === '/trade/accounts/701/positions') return res(200, { s: 'ok', d: { positions: s.open } })
    if (path === '/trade/accounts/701/ordersHistory') {
      const from = Number(u.searchParams.get('from')), to = Number(u.searchParams.get('to'))
      s.historyFrom.push(from)
      return res(200, { s: 'ok', d: { ordersHistory: s.orders.filter((o) => o.t >= from && o.t <= to).map(order), hasMore: false } })
    }
    if (path === '/trade/accounts/701/instruments')
      return res(200, { s: 'ok', d: { instruments: Object.entries(INSTRUMENTS).map(([tid, x]) => ({ tradableInstrumentId: Number(tid), id: Number(tid) + 1, name: x.name, routes: [{ id: 11, type: 'TRADE' }, { id: 22, type: 'INFO' }] })) } })
    const m = path.match(/^\/trade\/instruments\/(\d+)$/)
    if (m && u.searchParams.get('routeId') === '22') {
      const x = INSTRUMENTS[Number(m[1])]
      return res(200, { s: 'ok', d: { name: x.name, lotSize: x.lotSize, quotingCurrency: x.quote, baseCurrency: x.base } })
    }
    return res(404, { message: `no route ${path}` })
  }
  return { s, env: { fetch, now: () => s.now, sleep: async () => {} } }
}

const journal = () => JSON.parse(mem.get('journal/v1') ?? '{"trades":[],"days":{}}') as JournalData
const LOGIN = { email: 'me@example.com', password: 'pw', server: 'OSP-DEMO', env: 'demo' as const, tzOffsetMin: -420 }

describe('TradeLocker trades', () => {
  it('turns filled orders into one trade per closed position', () => {
    const rows = rowsToObjects(ORDER_COLS, ORDERS.map(order))
    const fills = fillsFromOrders(rows)
    expect(fills).toHaveLength(9) // the cancelled order drops out
    const ins = new Map(Object.entries(INSTRUMENTS).map(([tid, x]) => [tid, { tid, name: x.name, lotSize: x.lotSize, quote: x.quote, base: x.base }]))
    const acct = { id: '701', accNum: '1', name: 'Paper 1', currency: 'USD' }
    const r = buildTrades(fills, { account: acct, label: 'TradeLocker demo Paper 1', instruments: ins, openIds: new Set(['P3']), tzOffsetMin: -420, now: T0 })
    expect(r.open).toBe(1)
    expect(r.partial).toBe(1)
    const byId = Object.fromEntries(r.trades.map((t) => [t.id, t]))
    expect(Object.keys(byId).sort()).toEqual(['tl-701-P1', 'tl-701-P2', 'tl-701-P5'])
    expect(byId['tl-701-P1']).toMatchObject({ market: 'XAUUSD', side: 'long', size: 0.5, entry: 2000, exit: 2010, stop: 1990, target: 2030, pnl: 500, date: '2026-12-10', time: '08:00', source: 'tradelocker' })
    expect(byId['tl-701-P2']).toMatchObject({ market: 'USDJPY', side: 'short', pnl: 671.14 })
    expect(byId['tl-701-P5']).toMatchObject({ market: 'NAS100', size: 2, entry: 100, exit: 115, pnl: 30 })
  })

  it('leaves P&L out when the currencies do not allow it', () => {
    expect(grossPnl(1, 1, 1.1, 1.2, { tid: '1', name: 'EURGBP', lotSize: 100000, quote: 'GBP', base: 'EUR' }, 'USD')).toBeUndefined()
    expect(grossPnl(1, 1, 1.1, 1.2, { tid: '1', name: 'EURUSD' }, 'USD')).toBeUndefined()
  })
})

describe('TradeLocker sync', () => {
  beforeEach(() => mem.clear())

  it('connects, keeps only tokens, and adds closed trades to the journal', async () => {
    const { s, env } = fakeTL()
    mem.set('journal/v1', JSON.stringify({ trades: [{ id: 'typed-1', date: '2026-12-09', market: 'XAUUSD', side: 'long', tags: [], createdAt: 1, updatedAt: 1 }], days: {} }))
    const r = await connectTradeLocker(LOGIN, env)
    expect(r.ok).toBe(true)
    expect(r.msg).toMatch(/added 3 trades/i)
    expect(r.msg).toMatch(/1 position still open/)
    expect(r.status?.accounts).toEqual([{ id: '701', label: 'TradeLocker demo Paper 1', currency: 'USD' }])
    expect(r.status?.email).toBe('me•••@example.com')
    expect([...mem.values()].some((v) => v.includes('"pw"'))).toBe(false)
    const j = journal()
    expect(j.trades.map((t) => t.id).sort()).toEqual(['tl-701-P1', 'tl-701-P2', 'tl-701-P5', 'typed-1'])
    expect(mem.has('journal/v1.bak')).toBe(true)
    // The first sync reaches 90 days back.
    expect(s.historyFrom[0]).toBe(s.now - 90 * 24 * H)
  })

  it('refuses a wrong password plainly', async () => {
    const { env } = fakeTL()
    const r = await connectTradeLocker({ ...LOGIN, password: 'nope' }, env)
    expect(r.ok).toBe(false)
    expect(r.msg).toMatch(/did not accept/)
    expect(mem.has('secrets/tradelocker')).toBe(false)
  })

  it('later syncs keep your tags, pick up positions as they close, and reach back to open ones', async () => {
    const { s, env } = fakeTL()
    await connectTradeLocker(LOGIN, env)
    const j = journal()
    j.trades = j.trades.map((t) => (t.id === 'tl-701-P1' ? { ...t, tags: ['ICC'], notes: 'Clean sweep' } : t))
    mem.set('journal/v1', JSON.stringify(j))

    // Three days later it is still open; two days after that it closes.
    s.now += 3 * 24 * H
    expect((await syncTradeLocker({}, env)).msg).toMatch(/no new trades/i)
    s.now += 2 * 24 * H
    s.orders = [...ORDERS, { id: 'o11', tid: 9003, side: 'sell', qty: 2, px: 20050, t: s.now - H, pos: 'P3' }]
    s.open = []
    const st = await syncTradeLocker({}, env)
    expect(st.ok).toBe(true)
    expect(st.msg).toMatch(/added 1 trade/i)
    // It looked back to when the open position started, not just the last sync.
    expect(s.historyFrom.at(-1)).toBe(T0 + 4 * H - 60_000)
    const after = journal()
    expect(after.trades.find((t) => t.id === 'tl-701-P3')).toMatchObject({ side: 'long', size: 2, entry: 20000, exit: 20050, pnl: 100 })
    expect(after.trades.find((t) => t.id === 'tl-701-P1')).toMatchObject({ tags: ['ICC'], notes: 'Clean sweep', pnl: 500 })
    // Instruments were looked up once and remembered.
    expect(s.calls.filter((c) => c.includes('/trade/instruments/')).length).toBe(3)
  })

  it('refreshes an expired session, and asks you to sign in again when that fails', async () => {
    const { s, env } = fakeTL()
    await connectTradeLocker(LOGIN, env)
    s.now += 2 * H // access token expired
    expect((await syncTradeLocker({}, env)).ok).toBe(true)
    expect(s.calls).toContain('POST /auth/jwt/refresh')
    s.now += 2 * H
    s.refreshFails = true
    const st = await syncTradeLocker({}, env)
    expect(st.ok).toBe(false)
    expect(st.needsLogin).toBe(true)
    expect(st.msg).toMatch(/Sign in again/)
  })

  it('does nothing until connected, and disconnecting keeps the trades', async () => {
    const { s, env } = fakeTL()
    expect(await syncTradeLocker({}, env)).toMatchObject({ connected: false })
    expect(s.calls).toHaveLength(0)
    await connectTradeLocker(LOGIN, env)
    const st = await disconnectTradeLocker()
    expect(st.connected).toBe(false)
    expect(mem.has('secrets/tradelocker')).toBe(false)
    expect(journal().trades).toHaveLength(3)
  })

  it('masks the email it shows back', () => {
    expect(maskEmail('someone@example.com')).toBe('so•••@example.com')
  })
})

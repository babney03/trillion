/**
 * TradeLocker's public REST API (https://public-api.tradelocker.com): signing in, reading accounts, order
 * history, open positions and instrument details, and turning filled orders into journal trades.
 * Network calls go through an injected fetch so tests can run without TradeLocker.
 */
import { cleanTrade, type JTrade } from './model'

export type TLEnv = 'demo' | 'live'
export const TL_BASE: Record<TLEnv, string> = {
  demo: 'https://demo.tradelocker.com/backend-api',
  live: 'https://live.tradelocker.com/backend-api',
}

export interface TLSession {
  env: TLEnv
  accessToken: string
  refreshToken: string
  /** When the access token stops working, ms. */
  accessExp: number
  /** A cautious guess at when the refresh token stops working, ms (TradeLocker does not say). */
  refreshExp: number
}
export interface TLAccount {
  id: string
  accNum: string
  name: string
  currency: string
  status?: string
}
export interface TLInstrument {
  tid: string
  name: string
  infoRoute?: string
  lotSize?: number
  quote?: string
  base?: string
}

export class TLError extends Error {
  constructor(message: string, public status = 0, public auth = false) {
    super(message)
  }
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>
const REFRESH_LIFE = 6 * 24 * 3600_000
const ACCESS_FALLBACK = 50 * 60_000
const TIMEOUT = 8000

function sessionFrom(env: TLEnv, d: any, now: number): TLSession {
  if (!d?.accessToken || !d?.refreshToken) throw new TLError('TradeLocker did not return a session.', 0, true)
  const exp = Date.parse(d.expireDate)
  return {
    env,
    accessToken: String(d.accessToken),
    refreshToken: String(d.refreshToken),
    accessExp: Number.isFinite(exp) && exp > now ? Math.min(exp, now + 24 * 3600_000) : now + ACCESS_FALLBACK,
    refreshExp: now + REFRESH_LIFE,
  }
}

async function send(f: Fetch, url: string, init: RequestInit): Promise<any> {
  let r: Response
  try {
    r = await f(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) })
  } catch (e: any) {
    throw new TLError(`TradeLocker did not answer (${e?.name === 'TimeoutError' ? 'timed out' : e?.message ?? 'network error'}).`)
  }
  const txt = await r.text().catch(() => '')
  let body: any = {}
  try {
    body = txt ? JSON.parse(txt) : {}
  } catch {
    body = {}
  }
  if (!r.ok) {
    const why = typeof body?.message === 'string' ? body.message : typeof body?.error === 'string' ? body.error : `HTTP ${r.status}`
    throw new TLError(`TradeLocker said: ${why.slice(0, 160)}`, r.status, r.status === 401 || r.status === 403)
  }
  return body
}

/** Sign in with the TradeLocker email, password and server name. The password is used once and not kept. */
export async function tlLogin(f: Fetch, env: TLEnv, email: string, password: string, server: string, now: number): Promise<TLSession> {
  const d = await send(f, `${TL_BASE[env]}/auth/jwt/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, server }),
  })
  return sessionFrom(env, d, now)
}

export async function tlRefresh(f: Fetch, s: TLSession, now: number): Promise<TLSession> {
  const d = await send(f, `${TL_BASE[s.env]}/auth/jwt/refresh`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ refreshToken: s.refreshToken }),
  })
  return sessionFrom(s.env, d, now)
}

/** Columns come back as arrays; TradeLocker's /trade/config says which position holds which field. */
export function rowsToObjects(columns: string[], rows: unknown): Record<string, string>[] {
  if (!Array.isArray(rows)) return []
  return rows
    .filter(Array.isArray)
    .map((r: unknown[]) => Object.fromEntries(columns.map((c, i) => [c, r[i] === null || r[i] === undefined ? '' : String(r[i])])))
}

const colIds = (cfg: any): string[] => (Array.isArray(cfg?.columns) ? cfg.columns.map((c: any) => String(c?.id ?? c)) : [])

export interface TLColumns {
  orders: string[]
  positions: string[]
}

export interface TLClientOpts {
  now: () => number
  /** Called whenever the session changes, so the caller can save the new tokens. */
  onSession?: (s: TLSession) => void
  /** A way to sign in again when the refresh token has run out (for example from saved environment variables). */
  relogin?: () => Promise<TLSession | null>
  sleep?: (ms: number) => Promise<void>
}

export class TLClient {
  constructor(public session: TLSession, private f: Fetch, private o: TLClientOpts) {}

  private setSession(s: TLSession) {
    this.session = s
    this.o.onSession?.(s)
  }

  /** A fresh access token, refreshing or signing in again when needed. */
  private async renew(force = false) {
    const now = this.o.now()
    if (!force && this.session.accessExp - 60_000 > now) return
    try {
      this.setSession(await tlRefresh(this.f, this.session, now))
    } catch (e) {
      const again = this.o.relogin ? await this.o.relogin() : null
      if (!again) throw e instanceof TLError && e.auth ? new TLError('TradeLocker signed Trillion out. Sign in again in Settings.', e.status, true) : e
      this.setSession(again)
    }
  }

  private async get(path: string, accNum?: string): Promise<any> {
    await this.renew()
    const go = () =>
      send(this.f, `${TL_BASE[this.session.env]}${path}`, {
        headers: { authorization: `Bearer ${this.session.accessToken}`, accept: 'application/json', ...(accNum ? { accNum } : {}) },
      })
    try {
      return await go()
    } catch (e) {
      if (!(e instanceof TLError) || e.status !== 401) throw e
      await this.renew(true)
      return go()
    }
  }

  async accounts(): Promise<TLAccount[]> {
    const d = await this.get('/auth/jwt/all-accounts')
    const list = Array.isArray(d?.accounts) ? d.accounts : []
    return list
      .map((a: any) => ({ id: String(a.id ?? ''), accNum: String(a.accNum ?? ''), name: String(a.name ?? a.id ?? ''), currency: String(a.currency ?? '').toUpperCase(), status: a.status ? String(a.status) : undefined }))
      .filter((a: TLAccount) => a.id && a.accNum)
  }

  async columns(accNum: string): Promise<TLColumns> {
    const d = (await this.get('/trade/config', accNum))?.d ?? {}
    return { orders: colIds(d.ordersHistoryConfig), positions: colIds(d.positionsConfig) }
  }

  async positions(a: TLAccount, cols: string[]): Promise<Record<string, string>[]> {
    const d = await this.get(`/trade/accounts/${encodeURIComponent(a.id)}/positions`, a.accNum)
    return rowsToObjects(cols, d?.d?.positions)
  }

  /** Orders from `from` to `to` (ms). If TradeLocker has more than one answer holds, narrows to the most recent part. */
  async ordersHistory(a: TLAccount, cols: string[], from: number, to: number): Promise<{ rows: Record<string, string>[]; from: number; complete: boolean }> {
    let f = from
    for (let tries = 0; ; tries++) {
      const d = await this.get(`/trade/accounts/${encodeURIComponent(a.id)}/ordersHistory?from=${Math.floor(f)}&to=${Math.ceil(to)}`, a.accNum)
      const more = !!d?.d?.hasMore
      if (!more || tries >= 3 || to - f < 24 * 3600_000) return { rows: rowsToObjects(cols, d?.d?.ordersHistory), from: f, complete: !more }
      await (this.o.sleep ?? defaultSleep)(1100)
      f = to - (to - f) / 2
    }
  }

  async instruments(a: TLAccount): Promise<TLInstrument[]> {
    const d = await this.get(`/trade/accounts/${encodeURIComponent(a.id)}/instruments`, a.accNum)
    const list = Array.isArray(d?.d?.instruments) ? d.d.instruments : []
    return list.map((x: any) => ({
      tid: String(x.tradableInstrumentId ?? ''),
      name: String(x.name ?? ''),
      infoRoute: Array.isArray(x.routes) ? x.routes.find((r: any) => String(r?.type).toUpperCase() === 'INFO')?.id?.toString() : undefined,
    })).filter((x: TLInstrument) => x.tid && x.name)
  }

  async instrument(a: TLAccount, ins: TLInstrument): Promise<TLInstrument> {
    const q = ins.infoRoute ? `?routeId=${encodeURIComponent(ins.infoRoute)}` : ''
    const d = (await this.get(`/trade/instruments/${encodeURIComponent(ins.tid)}${q}`, a.accNum))?.d ?? {}
    const lot = Number(d.lotSize)
    return {
      ...ins,
      lotSize: Number.isFinite(lot) && lot > 0 ? lot : undefined,
      quote: typeof d.quotingCurrency === 'string' ? d.quotingCurrency.toUpperCase() : undefined,
      base: typeof d.baseCurrency === 'string' ? d.baseCurrency.toUpperCase() : undefined,
    }
  }
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export interface TLFill {
  orderId: string
  positionId: string
  tid: string
  side: 1 | -1
  qty: number
  px: number
  t: number
  stop?: number
  target?: number
}

const n = (x: string | undefined) => {
  const v = Number(x)
  return x !== undefined && x !== '' && Number.isFinite(v) ? v : undefined
}

/** Filled orders from the order history. Cancelled and rejected orders have nothing filled and drop out. */
export function fillsFromOrders(rows: Record<string, string>[]): TLFill[] {
  const out: TLFill[] = []
  for (const r of rows) {
    const qty = n(r.filledQty) ?? (String(r.status).toLowerCase() === 'filled' ? n(r.qty) : undefined)
    const px = n(r.avgPrice)
    const t = n(r.lastModified) ?? n(r.createdDate)
    const side = String(r.side).toLowerCase()
    if (!qty || !(qty > 0) || !px || !(px > 0) || !t || !r.positionId || !r.tradableInstrumentId || (side !== 'buy' && side !== 'sell')) continue
    const absolute = (type: string | undefined) => !type || /abs/i.test(type)
    out.push({
      orderId: String(r.id),
      positionId: String(r.positionId),
      tid: String(r.tradableInstrumentId),
      side: side === 'buy' ? 1 : -1,
      qty,
      px,
      t,
      stop: absolute(r.stopLossType) ? n(r.stopLoss) || undefined : undefined,
      target: absolute(r.takeProfitType) ? n(r.takeProfit) || undefined : undefined,
    })
  }
  return out
}

/** Gross profit in the account's currency, when it can be worked out from the instrument's currencies. */
export function grossPnl(dir: 1 | -1, qty: number, entry: number, exit: number, ins: TLInstrument | undefined, currency: string): number | undefined {
  if (!ins?.lotSize || !ins.quote || !currency) return undefined
  const inQuote = (exit - entry) * dir * qty * ins.lotSize
  if (ins.quote === currency) return Math.round(inQuote * 100) / 100
  if (ins.base === currency && exit > 0) return Math.round((inQuote / exit) * 100) / 100
  return undefined
}

const pad = (x: number) => String(x).padStart(2, '0')
function local(ms: number, tzOffsetMin: number) {
  const d = new Date(ms + tzOffsetMin * 60_000)
  return { date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` }
}

export interface BuildOpts {
  account: TLAccount
  /** How the account is labelled in the journal, e.g. "TradeLocker demo 12345". */
  label: string
  instruments: Map<string, TLInstrument>
  /** Positions still open now: their trades wait until they close. */
  openIds: Set<string>
  tzOffsetMin: number
  now: number
}

/**
 * One journal trade per closed position. The position's first fill sets the direction; fills the same way
 * are the entry, fills the other way the exit. P&L is gross: TradeLocker's history has no commission or swap.
 */
export function buildTrades(fills: TLFill[], o: BuildOpts): { trades: JTrade[]; open: number; partial: number } {
  const byPos = new Map<string, TLFill[]>()
  for (const f of fills) byPos.set(f.positionId, [...(byPos.get(f.positionId) ?? []), f])
  const trades: JTrade[] = []
  let open = 0, partial = 0
  for (const [pid, fs] of byPos) {
    if (o.openIds.has(pid)) {
      open++
      continue
    }
    fs.sort((a, b) => a.t - b.t)
    const net = fs.reduce((s, f) => s + f.side * f.qty, 0)
    const dir = fs[0].side
    const ins = fs.filter((f) => f.side === dir)
    const outs = fs.filter((f) => f.side !== dir)
    const inQty = ins.reduce((s, f) => s + f.qty, 0)
    const outQty = outs.reduce((s, f) => s + f.qty, 0)
    // Not flat: the opening fills fall before the window fetched (or the history is cut short). Skip it.
    if (Math.abs(net) > 1e-9 * Math.max(1, inQty) || !outQty) {
      partial++
      continue
    }
    const entry = ins.reduce((s, f) => s + f.px * f.qty, 0) / inQty
    const exit = outs.reduce((s, f) => s + f.px * f.qty, 0) / outQty
    const meta = o.instruments.get(fs[0].tid)
    const at = local(fs[0].t, o.tzOffsetMin)
    const t = cleanTrade(
      {
        id: `tl-${o.account.id}-${pid}`.slice(0, 40).replace(/[^\w-]/g, ''),
        date: at.date,
        time: at.time,
        exitTime: local(Math.max(...outs.map((f) => f.t)), o.tzOffsetMin).time,
        market: meta?.name ?? `#${fs[0].tid}`,
        side: dir === 1 ? 'long' : 'short',
        entry: Number(entry.toPrecision(10)),
        exit: Number(exit.toPrecision(10)),
        stop: ins.find((f) => f.stop)?.stop,
        target: ins.find((f) => f.target)?.target,
        size: Number(inQty.toPrecision(10)),
        pnl: grossPnl(dir, inQty, entry, exit, meta, o.account.currency),
        tags: [],
        account: o.label,
        source: 'tradelocker',
        createdAt: o.now,
      },
      o.now,
    )
    if (t) trades.push(t)
  }
  return { trades, open, partial }
}

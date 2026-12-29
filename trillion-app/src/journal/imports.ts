/**
 * Bringing trades into the journal from other platforms: CSV files (Tradovate's Performance and Orders
 * reports, or any CSV with recognisable columns) and the merge rule every import uses.
 * Pure functions only: the same code runs in the browser (file import) and on the server (broker sync).
 */
import { cleanTrade, type JournalData, type JTrade, type TradeSource } from './model'

export const MAX_TRADES = 5000

/** RFC 4180-style CSV: quoted fields, doubled quotes, commas and newlines inside quotes, CRLF, a BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const s = text.replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += ch
    } else if (ch === '"' && field === '') quoted = true
    else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++
      row.push(field)
      if (row.some((x) => x.trim() !== '')) rows.push(row)
      row = []
      field = ''
    } else field += ch
  }
  row.push(field)
  if (row.some((x) => x.trim() !== '')) rows.push(row)
  return rows
}

/** Header names compared without case, spaces or punctuation: "Fill Time" = "fillTime" = "fill_time". */
export const normHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Money and numbers as brokers print them: "$1,234.50", "$(37.50)", "(37.50)", "-$37.50", "37.5". */
export function parseMoney(x: string | undefined): number | undefined {
  if (x === undefined) return undefined
  let s = x.trim()
  if (!s) return undefined
  let neg = /\(.*\)/.test(s)
  s = s.replace(/[()]/g, '')
  if (/^[^\d]*-/.test(s)) {
    neg = !neg
    s = s.replace('-', '')
  }
  s = s.replace(/[$€£,\s]/g, '')
  if (!/^\d*\.?\d+(e[+-]?\d+)?$/i.test(s)) return undefined
  const n = Number(s)
  return neg ? -n : n
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Your time zone: minutes ahead of UTC (Vancouver -420), or a function giving that for a moment. */
export type TzSpec = number | ((utcMs: number) => number)
const offsetAt = (tz: TzSpec, ms: number) => (typeof tz === 'function' ? tz(ms) : tz)

/** Minutes ahead of UTC in an IANA time zone at a moment, e.g. America/Chicago is -360 in winter. */
export function zoneOffset(zone: string, utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(utcMs))
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  const wall = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'))
  return Math.round((wall - Math.floor(utcMs / 1000) * 1000) / 60_000)
}

/** A wall-clock time in `zone` (given as if it were UTC) to the real moment, ms. */
export function zonedToUtc(wallMs: number, zone: string): number {
  const first = wallMs - zoneOffset(zone, wallMs) * 60_000
  return wallMs - zoneOffset(zone, first) * 60_000
}

/**
 * A timestamp as a date and time in your zone. Plain stamps ("12/10/2026 09:31:05", "2026-12-10 09:31")
 * are taken as already yours, unless `fromZone` says which zone they were written in (Tradovate writes
 * Chicago time). Stamps with a zone ("...Z", "+00:00") and epoch milliseconds are always converted.
 */
export function parseStamp(x: string | number | undefined, tz: TzSpec = 0, fromZone?: string): { date: string; time?: string; ms: number } | null {
  if (x === undefined || x === '') return null
  const fromUtc = (ms: number) => {
    const d = new Date(ms + offsetAt(tz, ms) * 60_000)
    return { date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`, ms }
  }
  if (typeof x === 'number' || /^\d{12,14}$/.test(String(x).trim())) {
    const ms = Number(x)
    return Number.isFinite(ms) ? fromUtc(ms) : null
  }
  const s = String(x).trim()
  if (/[T ]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const ms = Date.parse(s.replace(' ', 'T'))
    return Number.isFinite(ms) ? fromUtc(ms) : null
  }
  let y: number, mo: number, d: number
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]]
  else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/))) [mo, d, y] = [+m[1], +m[2], +m[3] < 100 ? 2000 + +m[3] : +m[3]]
  else return null
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null
  const t = s.slice(m[0].length).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i)
  let hh = t ? +t[1] : 0
  const mm = t ? +t[2] : 0
  const ss = t?.[3] ? +t[3] : 0
  if (t?.[4]) hh = (hh % 12) + (t[4].toUpperCase() === 'PM' ? 12 : 0)
  if (fromZone && t) return fromUtc(zonedToUtc(Date.UTC(y, mo - 1, d, hh, mm, ss), fromZone))
  return { date: `${y}-${pad(mo)}-${pad(d)}`, time: t ? `${pad(hh)}:${pad(mm)}` : undefined, ms: Date.UTC(y, mo - 1, d, hh, mm, ss) }
}

/** Futures contract to its product: "MNQZ6" -> "MNQ", "ESH27" -> "ES". Anything else is returned upper-cased. */
export function futuresRoot(sym: string): string {
  const s = sym.trim().toUpperCase()
  const m = s.match(/^([A-Z0-9]{1,4}?)([FGHJKMNQUVXZ])(\d{1,2})$/)
  return m && /[A-Z]/.test(m[1]) ? m[1] : s
}

/** Dollars per one point of price, per contract, for common CME futures. Unknown products get no P&L. */
export const POINT_VALUE: Record<string, number> = {
  ES: 50, MES: 5, NQ: 20, MNQ: 2, YM: 5, MYM: 0.5, RTY: 50, M2K: 5, EMD: 100,
  CL: 1000, MCL: 100, QM: 500, NG: 10000, QG: 2500, RB: 42000, HO: 42000,
  GC: 100, MGC: 10, SI: 5000, SIL: 1000, HG: 25000, MHG: 2500, PL: 50, PA: 100,
  ZB: 1000, ZN: 1000, ZF: 1000, ZT: 2000, UB: 1000,
  '6E': 125000, M6E: 12500, '6B': 62500, M6B: 6250, '6J': 12500000, '6A': 100000, M6A: 10000, '6C': 100000, '6S': 125000,
  BTC: 5, MBT: 0.1, ETH: 50, MET: 0.1,
  ZC: 50, ZS: 50, ZW: 50, LE: 400, HE: 400,
}

/** Short stable id from text (two FNV-1a passes), so importing the same file twice finds the same trades. */
export function stableId(prefix: string, text: string): string {
  const h = (seed: number) => {
    let x = seed >>> 0
    for (let i = 0; i < text.length; i++) x = Math.imul(x ^ text.charCodeAt(i), 16777619) >>> 0
    return x.toString(36)
  }
  return `${prefix}-${h(2166136261)}${h(5381)}`.slice(0, 40)
}

const safeId = (prefix: string, raw: string) => {
  const s = raw.replace(/[^\w-]/g, '')
  return s && `${prefix}-${s}`.length <= 40 ? `${prefix}-${s}` : stableId(prefix, raw)
}
const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d
const tidy = (x: number) => Number(x.toPrecision(10))

export type ImportKind = 'tradovate-performance' | 'tradovate-orders' | 'generic'
export interface ImportResult {
  kind: ImportKind | null
  trades: JTrade[]
  /** Rows that could not be used, with the reason for the first few. */
  skipped: number
  problems: string[]
  /** The account name the file itself carries, if any (Tradovate Orders has an Account column). */
  fileAccount?: string
}
export interface ImportOpts {
  /** Label for the account the trades belong to; falls back to the file's own account column. */
  account?: string
  now: number
  /** Your time zone, for converting the file's times. */
  tzOffsetMin?: TzSpec
  /** The zone Tradovate writes its times in. Checked against market prices: Chicago (exchange) time. */
  tradovateZone?: string
}
const TRADOVATE_ZONE = 'America/Chicago'

type Row = Record<string, string>
function table(rows: string[][]): { head: string[]; rows: Row[] } {
  const head = (rows[0] ?? []).map(normHeader)
  return { head, rows: rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()]))) }
}
const pick = (r: Row, ...keys: string[]) => {
  for (const k of keys) if (r[k] !== undefined && r[k] !== '') return r[k]
  return undefined
}

function make(fields: Partial<JTrade> & Pick<JTrade, 'id' | 'date' | 'market' | 'side'>, source: TradeSource, now: number): JTrade | null {
  return cleanTrade({ tags: [], ...fields, source, createdAt: now }, now)
}

/**
 * Tradovate Performance report: one row per matched pair of buy and sell fills, with gross P&L.
 * Rows that share a fill on the same side of the trade (scaling in or out) are one trade.
 */
function tradovatePerformance(rows: Row[], o: ImportOpts, out: ImportResult) {
  type Pair = { sym: string; long: boolean; qty: number; entry: number; exit: number; pnl?: number; start: NonNullable<ReturnType<typeof parseStamp>>; end: NonNullable<ReturnType<typeof parseStamp>>; entryId: string; exitId: string }
  const pairs: Pair[] = []
  for (const r of rows) {
    const sym = pick(r, 'symbol', 'contract')
    const qty = parseMoney(pick(r, 'qty', 'quantity'))
    const buy = parseMoney(pick(r, 'buyprice'))
    const sell = parseMoney(pick(r, 'sellprice'))
    const zone = o.tradovateZone ?? TRADOVATE_ZONE
    const bought = parseStamp(pick(r, 'boughttimestamp', 'buytimestamp', 'boughttime'), o.tzOffsetMin, zone)
    const sold = parseStamp(pick(r, 'soldtimestamp', 'selltimestamp', 'soldtime'), o.tzOffsetMin, zone)
    if (!sym || !qty || buy === undefined || sell === undefined || !bought || !sold) {
      out.skipped++
      if (out.problems.length < 3) out.problems.push(`A row is missing its symbol, quantity, prices or times (${Object.values(r).slice(0, 4).join(', ')}).`)
      continue
    }
    const long = bought.ms <= sold.ms
    const buyId = pick(r, 'buyfillid') ?? `b${bought.ms}|${buy}`
    const sellId = pick(r, 'sellfillid') ?? `s${sold.ms}|${sell}`
    pairs.push({
      sym, long, qty,
      entry: long ? buy : sell,
      exit: long ? sell : buy,
      pnl: parseMoney(pick(r, 'pnl', 'pl', 'profitloss')),
      start: long ? bought : sold,
      end: long ? sold : bought,
      entryId: long ? buyId : sellId,
      exitId: long ? sellId : buyId,
    })
  }
  // Join pairs that share a fill, keeping longs and shorts apart so a reversal stays two trades.
  const parent = pairs.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const seen = new Map<string, number>()
  pairs.forEach((p, i) => {
    for (const f of [p.entryId, p.exitId]) {
      const k = `${p.sym}|${p.long}|${f}`
      const j = seen.get(k)
      if (j === undefined) seen.set(k, i)
      else parent[find(i)] = find(j)
    }
  })
  const groups = new Map<number, Pair[]>()
  pairs.forEach((p, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), p]))
  for (const g of groups.values()) {
    const first = g.reduce((a, b) => (b.start.ms < a.start.ms ? b : a))
    const last = g.reduce((a, b) => (b.end.ms > a.end.ms ? b : a))
    const qty = g.reduce((s, p) => s + p.qty, 0)
    const pnls = g.filter((p) => p.pnl !== undefined)
    const t = make(
      {
        id: safeId('tv', first.entryId),
        date: first.start.date,
        time: first.start.time,
        exitTime: last.end.time,
        market: futuresRoot(first.sym),
        side: first.long ? 'long' : 'short',
        entry: tidy(g.reduce((s, p) => s + p.entry * p.qty, 0) / qty),
        exit: tidy(g.reduce((s, p) => s + p.exit * p.qty, 0) / qty),
        size: qty,
        pnl: pnls.length === g.length ? round(pnls.reduce((s, p) => s + p.pnl!, 0)) : undefined,
        account: o.account || 'Tradovate',
      },
      'tradovate',
      o.now,
    )
    if (t) out.trades.push(t)
  }
}

/** Fills to round trips, first in first out, per account and contract. Works for any list of fills. */
export function roundTrips<F extends { key: string; t: number; side: 1 | -1; qty: number; px: number; ref: string }>(fills: F[]): { key: string; side: 1 | -1; qty: number; entry: number; exit: number; start: F; end: F }[] {
  const out: { key: string; side: 1 | -1; qty: number; entry: number; exit: number; start: F; end: F }[] = []
  const open = new Map<string, { side: 1 | -1; pos: number; opened: number; inPx: number; closed: number; outPx: number; start: F }>()
  for (const f of [...fills].sort((a, b) => a.t - b.t)) {
    let q = f.qty
    while (q > 1e-12) {
      const cur = open.get(f.key)
      if (!cur) {
        open.set(f.key, { side: f.side, pos: q, opened: q, inPx: q * f.px, closed: 0, outPx: 0, start: f })
        q = 0
      } else if (cur.side === f.side) {
        cur.pos += q
        cur.opened += q
        cur.inPx += q * f.px
        q = 0
      } else {
        const c = Math.min(q, cur.pos)
        cur.pos -= c
        cur.closed += c
        cur.outPx += c * f.px
        q -= c
        if (cur.pos <= 1e-12) {
          out.push({ key: f.key, side: cur.side, qty: cur.opened, entry: cur.inPx / cur.opened, exit: cur.outPx / cur.closed, start: cur.start, end: f })
          open.delete(f.key)
        }
      }
    }
  }
  return out
}

/**
 * Tradovate Orders report: one row per order; filled ones become round trips. The bracket orders sent
 * with an entry (cancelled or not) give the trade its stop and target.
 */
function tradovateOrders(rows: Row[], o: ImportOpts, out: ImportResult) {
  const zone = o.tradovateZone ?? TRADOVATE_ZONE
  type Fill = { key: string; t: number; created: number; side: 1 | -1; qty: number; px: number; ref: string; sym: string; acct: string; stamp: NonNullable<ReturnType<typeof parseStamp>> }
  type Order = { key: string; side: 1 | -1; created: number; type: string; stop?: number; limit?: number }
  const fills: Fill[] = []
  const orders: Order[] = []
  for (const r of rows) {
    const sym = pick(r, 'contract', 'symbol')
    const bs = (pick(r, 'bs', 'side', 'buysell', 'action') ?? '').toLowerCase()
    const created = parseStamp(pick(r, 'timestamp'), 0, zone)?.ms
    if (sym && bs && created !== undefined)
      orders.push({
        key: `${pick(r, 'account') ?? ''}|${sym}`,
        side: bs.startsWith('b') ? 1 : -1,
        created,
        type: (pick(r, 'type', 'ordertype') ?? '').toLowerCase(),
        stop: parseMoney(pick(r, 'stopprice', 'decimalstop')),
        limit: parseMoney(pick(r, 'limitprice', 'decimallimit')),
      })
    const status = (pick(r, 'status') ?? '').toLowerCase()
    if (status && !status.includes('fill')) continue
    const qty = parseMoney(pick(r, 'filledqty', 'filledquantity', 'quantity', 'qty'))
    const px = parseMoney(pick(r, 'avgfillprice', 'avgprice', 'fillprice', 'price'))
    const stamp = parseStamp(pick(r, 'filltime', 'timestamp', 'date'), o.tzOffsetMin, zone)
    if (!sym || !bs || !qty || !px || !stamp) {
      out.skipped++
      if (out.problems.length < 3) out.problems.push(`A filled order is missing its contract, side, quantity, price or time.`)
      continue
    }
    const acct = pick(r, 'account') ?? ''
    if (acct && !out.fileAccount) out.fileAccount = acct
    fills.push({ key: `${acct}|${sym}`, t: stamp.ms, created: created ?? stamp.ms, side: bs.startsWith('b') ? 1 : -1, qty, px, ref: pick(r, 'orderid', 'id') ?? `${sym}|${stamp.ms}`, sym, acct, stamp })
  }
  for (const rt of roundTrips(fills)) {
    const pv = POINT_VALUE[futuresRoot(rt.start.sym)]
    // Exit orders placed with the entry: from when the entry was sent until a few seconds after it filled.
    const bracket = orders.filter((x) => x.key === rt.key && x.side === -rt.side && x.created >= Math.min(rt.start.created, rt.start.t) - 2000 && x.created <= Math.min(rt.start.t + 5000, rt.end.t))
    const stop = bracket.find((x) => x.type.includes('stop') && x.stop !== undefined && (x.stop - rt.entry) * rt.side < 0)?.stop
    const target = bracket.find((x) => x.type.includes('limit') && !x.type.includes('stop') && x.limit !== undefined && (x.limit - rt.entry) * rt.side > 0)?.limit
    const t = make(
      {
        id: safeId('tvo', rt.start.ref),
        date: rt.start.stamp.date,
        time: rt.start.stamp.time,
        exitTime: rt.end.stamp.time,
        market: futuresRoot(rt.start.sym),
        side: rt.side === 1 ? 'long' : 'short',
        entry: tidy(rt.entry),
        exit: tidy(rt.exit),
        stop,
        target,
        size: rt.qty,
        pnl: pv ? round((rt.exit - rt.entry) * rt.side * rt.qty * pv) : undefined,
        account: o.account || (rt.start.acct ? `Tradovate ${rt.start.acct}` : 'Tradovate'),
      },
      'tradovate',
      o.now,
    )
    if (t) out.trades.push(t)
  }
}

/** Any CSV with recognisable columns, one closed trade per row (for example another journal's export). */
const ALIASES = {
  date: ['date', 'entrydate', 'opendate', 'opentime', 'entrytime', 'opened', 'tradedate', 'datetime', 'time'],
  time: ['time', 'entrytime', 'opentime'],
  market: ['symbol', 'market', 'instrument', 'ticker', 'contract', 'asset', 'pair'],
  side: ['side', 'direction', 'type', 'buysell', 'bs', 'position', 'action'],
  entry: ['entry', 'entryprice', 'openprice', 'avgentry', 'averageentry', 'avgentryprice', 'buyprice'],
  exit: ['exit', 'exitprice', 'closeprice', 'avgexit', 'averageexit', 'avgexitprice', 'sellprice'],
  stop: ['stop', 'stoploss', 'sl', 'stopprice'],
  target: ['target', 'takeprofit', 'tp', 'targetprice', 'profittarget'],
  size: ['size', 'qty', 'quantity', 'lots', 'contracts', 'volume', 'shares'],
  pnl: ['netpnl', 'netpl', 'pnl', 'pl', 'profit', 'profitloss', 'realizedpnl', 'realizedpl', 'netprofit', 'grosspnl'],
  notes: ['notes', 'note', 'comment', 'comments', 'journal'],
  tags: ['tags', 'tag', 'setup', 'setups', 'strategy', 'playbook'],
  account: ['account', 'accountname'],
}
function generic(head: string[], rows: Row[], o: ImportOpts, out: ImportResult) {
  const col = (k: keyof typeof ALIASES) => ALIASES[k].find((a) => head.includes(a))
  const c = Object.fromEntries((Object.keys(ALIASES) as (keyof typeof ALIASES)[]).map((k) => [k, col(k)])) as Record<keyof typeof ALIASES, string | undefined>
  if (c.time === c.date) c.time = undefined
  rows.forEach((r) => {
    const get = (k: keyof typeof ALIASES) => (c[k] ? r[c[k]!] || undefined : undefined)
    const stamp = parseStamp(get('date'), o.tzOffsetMin)
    const sideTxt = (get('side') ?? '').toLowerCase()
    const side = /^(long|buy|b)\b/.test(sideTxt) ? 'long' : /^(short|sell|s)\b/.test(sideTxt) ? 'short' : undefined
    const market = get('market')
    if (!stamp || !side || !market) {
      out.skipped++
      if (out.problems.length < 3) out.problems.push('A row has no usable date, symbol, or side (long/short, buy/sell).')
      return
    }
    const timeCol = get('time')
    const time = timeCol ? parseStamp(`2000-01-01 ${timeCol}`)?.time : stamp.time
    const fields = {
      date: stamp.date,
      time,
      market: futuresRoot(market),
      side: side as JTrade['side'],
      entry: parseMoney(get('entry')),
      exit: parseMoney(get('exit')),
      stop: parseMoney(get('stop')),
      target: parseMoney(get('target')),
      size: parseMoney(get('size')),
      pnl: parseMoney(get('pnl')),
      notes: get('notes'),
      tags: (get('tags') ?? '').split(/[;,|]/).map((x) => x.trim()).filter(Boolean),
      account: o.account || get('account') || 'Imported',
    }
    const t = make({ id: stableId('csv', JSON.stringify([fields.date, fields.time, fields.market, fields.side, fields.entry, fields.exit, fields.size, fields.pnl, fields.account])), ...fields }, 'csv', o.now)
    if (t) out.trades.push(t)
  })
}

/** Read a CSV export into journal trades. Recognises the file by its headers. */
export function importCsv(text: string, o: ImportOpts): ImportResult {
  const out: ImportResult = { kind: null, trades: [], skipped: 0, problems: [] }
  const parsed = parseCsv(text)
  if (parsed.length < 2) {
    out.problems.push('The file has no rows under its header.')
    return out
  }
  const { head, rows } = table(parsed)
  const has = (...ks: string[]) => ks.every((k) => head.includes(k))
  if (has('buyprice', 'sellprice') && (head.includes('boughttimestamp') || head.includes('soldtimestamp'))) {
    out.kind = 'tradovate-performance'
    tradovatePerformance(rows, o, out)
  } else if ((head.includes('bs') || head.includes('buysell')) && head.includes('contract') && (head.includes('avgfillprice') || head.includes('avgprice')) && (head.includes('filledqty') || head.includes('quantity'))) {
    out.kind = 'tradovate-orders'
    tradovateOrders(rows, o, out)
  } else {
    out.kind = 'generic'
    generic(head, rows, o, out)
    if (!out.trades.length) {
      out.kind = null
      out.problems.unshift(`Trillion did not recognise this file's columns (${parsed[0].slice(0, 8).join(', ')}${parsed[0].length > 8 ? ', …' : ''}).`)
    }
  }
  return out
}

/** Fields an import owns. Everything else (setup tags, notes, swept level, draw) belongs to you and is never overwritten. */
const BROKER_FIELDS = ['date', 'time', 'exitTime', 'market', 'side', 'entry', 'exit', 'size', 'pnl', 'account', 'source'] as const

/**
 * Add imported trades to the journal, matching by id. A trade already there gets the broker's latest
 * numbers but keeps your tags, notes and anything else you added; a stop or target you typed is kept,
 * and the broker's is used only when you left it empty.
 */
export function mergeImported(data: JournalData, incoming: JTrade[], now: number): { data: JournalData; added: number; updated: number; unchanged: number; full: number } {
  const trades = [...data.trades]
  const at = new Map(trades.map((t, i) => [t.id, i]))
  let added = 0, updated = 0, unchanged = 0, full = 0
  for (const inc of incoming) {
    const i = at.get(inc.id)
    if (i === undefined) {
      if (trades.length >= MAX_TRADES) {
        full++
        continue
      }
      at.set(inc.id, trades.length)
      trades.push({ ...inc, createdAt: now, updatedAt: now })
      added++
      continue
    }
    const cur = trades[i]
    const next: JTrade = { ...cur }
    for (const f of BROKER_FIELDS) if (inc[f] !== undefined) (next as any)[f] = inc[f]
    if (next.stop === undefined && inc.stop !== undefined) next.stop = inc.stop
    if (next.target === undefined && inc.target !== undefined) next.target = inc.target
    const changed = [...BROKER_FIELDS, 'stop', 'target'].some((f) => (next as any)[f] !== (cur as any)[f])
    if (changed) {
      next.updatedAt = now
      trades[i] = next
      updated++
    } else unchanged++
  }
  return { data: { ...data, trades }, added, updated, unchanged, full }
}

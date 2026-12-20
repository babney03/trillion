/**
 * Broker connections. TradeLocker is read on a schedule and its closed trades are added to your journal.
 * Only the session tokens are kept (in a blob nobody outside the site can read); the password is used
 * once to sign in and then dropped. Tradovate prop and evaluation accounts cannot use Tradovate's API,
 * so those come in as CSV files from the Journal page instead.
 *
 * Optional site environment variables let Trillion sign in again by itself when TradeLocker's refresh
 * token runs out: TRADELOCKER_EMAIL, TRADELOCKER_PASSWORD, TRADELOCKER_SERVER and TRADELOCKER_ENV.
 */
import { mergeImported } from '../../src/journal/imports'
import type { JournalData, JTrade } from '../../src/journal/model'
import {
  buildTrades,
  fillsFromOrders,
  TLClient,
  TLError,
  tlLogin,
  type TLAccount,
  type TLColumns,
  type TLEnv,
  type TLInstrument,
  type TLSession,
} from '../../src/journal/tradelocker'
import { store } from './cycle'
import { checkEvals } from './push'
import { checkTilt } from './tilt'

const CONFIG_KEY = 'secrets/tradelocker'
const STATUS_KEY = 'brokers/status'
const JOURNAL = 'journal/v1'
const JOURNAL_BACKUP = 'journal/v1.bak'
const DAY = 24 * 3600_000
/** How far back the first sync reaches. */
const FIRST_LOOKBACK = 90 * DAY
/** Each sync looks this far before the last one, in case TradeLocker records a fill late. */
const OVERLAP = 2 * DAY
const MAX_LOOKBACK = 365 * DAY
const MAX_ACCOUNTS = 5
/** At most this many new instruments are looked up per sync (TradeLocker allows two lookups a second). */
const MAX_LOOKUPS = 8

interface TLConfig {
  session: TLSession
  email: string
  server: string
  tzOffsetMin: number
  columns?: TLColumns
  instruments: Record<string, TLInstrument>
  sync: Record<string, { syncedTo?: number; openFrom?: number }>
  connectedAt: number
}

export interface TLStatus {
  connected: boolean
  env?: TLEnv
  server?: string
  email?: string
  via?: 'app' | 'env'
  accounts: { id: string; label: string; currency: string }[]
  lastRun?: number
  lastOk?: number
  ok?: boolean
  needsLogin?: boolean
  msg?: string
  running?: number
}
export interface BrokerStatus {
  tradelocker?: TLStatus
}

async function readJson<T>(key: string): Promise<T | null> {
  try {
    return (await store().get(key, { type: 'json' })) as T | null
  } catch {
    return null
  }
}

/** The email as shown back in Settings: enough to recognise it, not to copy it. */
export const maskEmail = (e: string) => e.replace(/^(.{1,2})[^@]*(@.*)$/, (_, a, b) => `${a}•••${b}`)
const label = (env: TLEnv, a: TLAccount) => `TradeLocker ${env} ${a.name || a.accNum}`.slice(0, 60)
const envLogin = () => {
  const e = process.env
  if (!e.TRADELOCKER_EMAIL || !e.TRADELOCKER_PASSWORD || !e.TRADELOCKER_SERVER) return null
  return { email: e.TRADELOCKER_EMAIL.trim(), password: e.TRADELOCKER_PASSWORD, server: e.TRADELOCKER_SERVER.trim(), env: (e.TRADELOCKER_ENV === 'live' ? 'live' : 'demo') as TLEnv }
}

export async function brokerStatus(): Promise<BrokerStatus> {
  return (await readJson<BrokerStatus>(STATUS_KEY)) ?? {}
}
async function setTLStatus(st: TLStatus): Promise<TLStatus> {
  const all = await brokerStatus()
  await store().setJSON(STATUS_KEY, { ...all, tradelocker: st })
  return st
}

/** Add trades to the journal. Reads the journal right before writing so a trade you just saved is not lost. */
export async function addToJournal(trades: JTrade[], now = Date.now()) {
  if (!trades.length) return { added: 0, updated: 0, unchanged: 0, full: 0 }
  const s = store()
  const raw = (await s.get(JOURNAL, { type: 'json' }).catch(() => null)) as JournalData | null
  const data: JournalData = raw && Array.isArray(raw.trades) && raw.days ? raw : { trades: [], days: {} }
  const r = mergeImported(data, trades, now)
  if (r.added || r.updated) {
    await checkEvals(r.data, now).catch((e) => console.error('eval check failed', e))
    await checkTilt(r.data, now).catch((e) => console.error('tilt check failed', e))
    if (raw) await s.setJSON(JOURNAL_BACKUP, raw)
    await s.setJSON(JOURNAL, r.data)
  }
  return { added: r.added, updated: r.updated, unchanged: r.unchanged, full: r.full }
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>
interface Env {
  fetch: Fetch
  now: () => number
  sleep: (ms: number) => Promise<void>
}
const realEnv = (): Env => ({ fetch: (u, i) => fetch(u, i), now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) })

/** Sign in, check the accounts can be read, keep the tokens and run the first sync. */
export async function connectTradeLocker(
  input: { email: string; password: string; server: string; env: TLEnv; tzOffsetMin: number },
  e: Env = realEnv(),
): Promise<{ ok: boolean; msg: string; status?: TLStatus }> {
  const email = input.email.trim()
  const server = input.server.trim()
  if (!/^\S+@\S+\.\S+$/.test(email)) return { ok: false, msg: 'Enter the email you sign in to TradeLocker with.' }
  if (!input.password) return { ok: false, msg: 'Enter your TradeLocker password.' }
  if (!server || server.length > 80) return { ok: false, msg: 'Enter the server name shown on the TradeLocker sign-in page (for example OSP-DEMO).' }
  let session: TLSession
  try {
    session = await tlLogin(e.fetch, input.env, email, input.password, server, e.now())
  } catch (err) {
    const m = err instanceof TLError && err.auth ? 'TradeLocker did not accept that email, password and server. Check the server name matches the one on its sign-in page, and that Demo or Live is right.' : err instanceof Error ? err.message : String(err)
    return { ok: false, msg: m }
  }
  const cfg: TLConfig = { session, email, server, tzOffsetMin: clampTz(input.tzOffsetMin), instruments: {}, sync: {}, connectedAt: e.now() }
  await store().setJSON(CONFIG_KEY, cfg)
  const status = await syncTradeLocker({ deadline: e.now() + 7000 }, e)
  return { ok: !!status.ok, msg: status.ok ? `Connected. ${status.msg}` : status.msg ?? 'Connected, but the first sync failed.', status }
}

export async function disconnectTradeLocker() {
  await store().delete(CONFIG_KEY).catch(() => {})
  return setTLStatus({ connected: false, accounts: [], msg: 'Disconnected. Trades already in your journal stay there.' })
}

const clampTz = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= 14 * 60 ? Math.round(x) : 0)

async function loadConfig(e: Env): Promise<{ cfg: TLConfig; via: 'app' | 'env' } | null> {
  const cfg = await readJson<TLConfig>(CONFIG_KEY)
  if (cfg?.session?.refreshToken) return { cfg: { ...cfg, instruments: cfg.instruments ?? {}, sync: cfg.sync ?? {} }, via: envLogin() ? 'env' : 'app' }
  const env = envLogin()
  if (!env) return null
  const session = await tlLogin(e.fetch, env.env, env.email, env.password, env.server, e.now())
  return { cfg: { session, email: env.email, server: env.server, tzOffsetMin: 0, instruments: {}, sync: {}, connectedAt: e.now() }, via: 'env' }
}

/**
 * Read every account's recent order history and add closed positions to the journal.
 * Stops starting new work at `deadline` (ms) so it fits in a function's time limit; the rest waits for the next run.
 */
export async function syncTradeLocker(opts: { deadline?: number; tzOffsetMin?: number } = {}, e: Env = realEnv()): Promise<TLStatus> {
  const prev = (await brokerStatus()).tradelocker
  const started = e.now()
  if (prev?.running && started - prev.running < 60_000) return prev
  let loaded: Awaited<ReturnType<typeof loadConfig>>
  try {
    loaded = await loadConfig(e)
  } catch (err) {
    return setTLStatus({ ...(prev ?? { accounts: [] }), connected: false, ok: false, lastRun: started, needsLogin: true, msg: `Could not sign in with the saved TradeLocker details: ${err instanceof Error ? err.message : err}`, running: undefined })
  }
  if (!loaded) return prev ?? { connected: false, accounts: [] }
  const { cfg, via } = loaded
  if (opts.tzOffsetMin !== undefined) cfg.tzOffsetMin = clampTz(opts.tzOffsetMin)
  const deadline = opts.deadline ?? started + 20_000
  const base: TLStatus = { ...(prev ?? { accounts: [] }), connected: true, env: cfg.session.env, server: cfg.server, email: maskEmail(cfg.email), via }
  await setTLStatus({ ...base, running: started })

  const save = () => store().setJSON(CONFIG_KEY, cfg)
  const env = envLogin()
  const client = new TLClient(cfg.session, e.fetch, {
    now: e.now,
    sleep: e.sleep,
    onSession: (s) => (cfg.session = s),
    relogin: env && env.env === cfg.session.env ? async () => tlLogin(e.fetch, env.env, env.email, env.password, env.server, e.now()).catch(() => null) : undefined,
  })
  try {
    const accounts = (await client.accounts()).slice(0, MAX_ACCOUNTS)
    if (!accounts.length) {
      await save()
      return setTLStatus({ ...base, accounts: [], ok: true, needsLogin: false, lastRun: started, lastOk: started, msg: 'Signed in, but TradeLocker lists no accounts for this login.', running: undefined })
    }
    if (!cfg.columns?.orders.includes('positionId')) cfg.columns = await client.columns(accounts[0].accNum)
    const cols = cfg.columns
    const trades: JTrade[] = []
    let open = 0, partial = 0, cut = 0, lookups = 0, skipped = 0
    for (const [i, a] of accounts.entries()) {
      if (e.now() > deadline) {
        skipped++
        continue
      }
      if (i > 0) await e.sleep(1100)
      const now = e.now()
      const st = cfg.sync[a.id] ?? {}
      const positions = await client.positions(a, cols.positions)
      const openIds = new Set(positions.map((p) => p.id).filter(Boolean))
      const openDates = positions.map((p) => Number(p.openDate)).filter((x) => Number.isFinite(x) && x > 0)
      let from = st.syncedTo ? Math.min(st.syncedTo - OVERLAP, st.openFrom ?? Infinity) : now - FIRST_LOOKBACK
      from = Math.max(from, now - MAX_LOOKBACK)
      const hist = await client.ordersHistory(a, cols.orders, from, now)
      if (!hist.complete) cut++
      const fills = fillsFromOrders(hist.rows)
      // Names, lot sizes and currencies for instruments not seen before.
      const missing = [...new Set(fills.map((f) => f.tid))].filter((t) => !cfg.instruments[t]?.lotSize)
      if (missing.length && e.now() < deadline) {
        const list = new Map((await client.instruments(a)).map((x) => [x.tid, x]))
        for (const tid of missing) {
          const ins = list.get(tid)
          if (!ins) continue
          cfg.instruments[tid] = { ...cfg.instruments[tid], ...ins }
          if (lookups >= MAX_LOOKUPS || e.now() > deadline) continue
          if (lookups++) await e.sleep(600)
          cfg.instruments[tid] = await client.instrument(a, ins).catch(() => cfg.instruments[tid])
        }
      }
      const built = buildTrades(fills, {
        account: a,
        label: label(cfg.session.env, a),
        instruments: new Map(Object.entries(cfg.instruments)),
        openIds,
        tzOffsetMin: cfg.tzOffsetMin,
        now,
      })
      trades.push(...built.trades)
      open += built.open
      partial += built.partial
      cfg.sync[a.id] = { syncedTo: now, openFrom: openDates.length ? Math.min(...openDates) - 60_000 : undefined }
    }
    const merged = await addToJournal(trades, e.now())
    await save()
    const bits = [
      merged.added ? `added ${merged.added} trade${merged.added === 1 ? '' : 's'}` : 'no new trades',
      merged.updated ? `updated ${merged.updated}` : '',
      open ? `${open} position${open === 1 ? '' : 's'} still open (added when ${open === 1 ? 'it closes' : 'they close'})` : '',
      merged.full ? `${merged.full} not added because the journal is full` : '',
      cut ? 'TradeLocker returned only the most recent part of the history' : '',
      skipped ? `${skipped} account${skipped === 1 ? '' : 's'} left for the next sync` : '',
    ].filter(Boolean)
    const msg = `${bits.join(', ').replace(/^./, (c) => c.toUpperCase())}.` + (partial ? ` ${partial} position${partial === 1 ? '' : 's'} opened before the period read and ${partial === 1 ? 'was' : 'were'} left out.` : '')
    return setTLStatus({
      ...base,
      accounts: accounts.map((a) => ({ id: a.id, label: label(cfg.session.env, a), currency: a.currency })),
      ok: true,
      needsLogin: false,
      lastRun: started,
      lastOk: started,
      msg,
      running: undefined,
    })
  } catch (err) {
    await save().catch(() => {})
    const auth = err instanceof TLError && err.auth
    return setTLStatus({ ...base, ok: false, needsLogin: auth || base.needsLogin, lastRun: started, msg: err instanceof Error ? err.message : String(err), running: undefined })
  }
}

import { initState, isMemeState, needsRugCheck, seeded, shortlist, step } from '../../src/meme/core'
import { due, follow, initMissed, isMissedState, knownRug, MISSED, record, retry, settle, toFollow, type MissedState } from '../../src/meme/missed'
import { bestPools, rugVerdict } from '../../src/meme/strategies'
import type { Candle, MemeState, MemeTrade, RugVerdict } from '../../src/meme/types'
import { store } from './cycle'
import { fetchJson } from './feeds'

type Store = ReturnType<typeof store>
export const MEME_STATE = 'meme/state'
export const MEME_TRADES = 'meme/trades'
export const MEME_MISSED = 'meme/missed'
const TRADES_MAX = 5000
const SOL_MINT = 'So11111111111111111111111111111111111111112'
const GT = 'https://api.geckoterminal.com/api/v2/networks/solana'
const DS = 'https://api.dexscreener.com'
/** Rug reports fetched per cycle, so a cycle fits inside the 30 seconds a scheduled function gets. */
const RUG_PER_TICK = 6

async function readJson<T>(s: Store, key: string): Promise<T | null> {
  try {
    return (await s.get(key, { type: 'json' })) as T | null
  } catch {
    return null
  }
}

export async function loadMeme(s: Store, now = Date.now()): Promise<{ state: MemeState; trades: MemeTrade[] }> {
  const [raw, trades] = await Promise.all([readJson<MemeState>(s, MEME_STATE), readJson<MemeTrade[]>(s, MEME_TRADES)])
  return { state: isMemeState(raw) ? raw : initState(now), trades: Array.isArray(trades) ? trades : [] }
}

const chunks = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n))
const mintOf = (id: unknown) => String(id ?? '').replace(/^solana_/, '')

/** Tokens worth a look: trending pools, the day's busiest pools and the latest boosted tokens. */
async function discover(errors: string[]): Promise<string[]> {
  // Heating up in the last 5 minutes first: that is where an early breakout shows.
  const gecko = await Promise.allSettled([
    fetchJson<any>(`${GT}/trending_pools?page=1&duration=5m`, {}, 6000),
    fetchJson<any>(`${GT}/trending_pools?page=1&duration=1h`, {}, 6000),
    fetchJson<any>(`${GT}/pools?page=1&sort=h24_volume_usd_desc`, {}, 6000),
  ])
  const dex = await Promise.allSettled([fetchJson<any[]>(`${DS}/token-boosts/latest/v1`, {}, 6000), fetchJson<any[]>(`${DS}/token-profiles/latest/v1`, {}, 6000)])
  const mints = new Set<string>()
  let geckoFailed = 0
  for (const r of gecko) {
    if (r.status === 'fulfilled') for (const p of r.value?.data ?? []) mints.add(mintOf(p?.relationships?.base_token?.data?.id))
    else geckoFailed++
  }
  if (geckoFailed) errors.push(`GeckoTerminal: ${geckoFailed} of 3 lists unavailable`)
  for (const r of dex) {
    if (r.status === 'fulfilled') {
      for (const b of r.value ?? []) if (b?.chainId === 'solana' && b.tokenAddress) mints.add(String(b.tokenAddress))
    } else errors.push(`DexScreener: ${String(r.reason?.message ?? r.reason)}`)
  }
  mints.delete('')
  mints.delete(SOL_MINT)
  return [...mints].slice(0, 90)
}

async function candlesFor(pair: string, since: number, now: number): Promise<Candle[]> {
  const limit = Math.max(5, Math.min(1000, Math.ceil((now - since) / 60_000) + 2))
  const d = await fetchJson<any>(`${GT}/pools/${pair}/ohlcv/minute?aggregate=1&limit=${limit}&currency=usd`, {}, 6000)
  const list: number[][] = d?.data?.attributes?.ohlcv_list ?? []
  return list.map((c) => [c[0] * 1000, c[1], c[2], c[3], c[4]] as Candle).sort((a, b) => a[0] - b[0])
}

/** Price histories one at a time. Stops at the first "too many requests", so the result can be shorter than the list. */
async function inTurn(list: { pair: string; at: number }[], now: number): Promise<(Candle[] | null)[]> {
  const out: (Candle[] | null)[] = []
  for (const f of list) {
    try {
      out.push(await candlesFor(f.pair, f.at, now))
    } catch (e) {
      if (/responded 429/.test(String(e))) break
      out.push(null)
    }
  }
  return out
}

/** One cycle of the meme bot. Nothing is saved if it throws, so the next cycle starts from the last good state. */
export async function memeCycle(now = Date.now(), s: Store = store()): Promise<{ state: MemeState; closed: MemeTrade[] }> {
  const t0 = Date.now()
  const { state, trades } = await loadMeme(s, now)
  const errors: string[] = []
  const heldPairs = [...new Set(Object.values(state.accounts).flatMap((a) => a.positions.map((p) => p.pair)))]

  const [mints, sol] = await Promise.all([discover(errors), fetchJson<any>(`https://lite-api.jup.ag/price/v3?ids=${SOL_MINT}`, {}, 5000).catch(() => null)])
  const [poolPairs, heldList] = await Promise.all([
    Promise.all(chunks(mints, 30).map((c) => fetchJson<any[]>(`${DS}/tokens/v1/solana/${c.join(',')}`, {}, 6000).catch((e) => (errors.push(`DexScreener tokens: ${e.message}`), [])))),
    Promise.all(chunks(heldPairs, 30).map((c) => fetchJson<any>(`${DS}/latest/dex/pairs/solana/${c.join(',')}`, {}, 6000).catch((e) => (errors.push(`DexScreener pairs: ${e.message}`), null)))),
  ])
  const pools = [...bestPools(poolPairs.flat(), now).values()]
  const held: Record<string, { priceUsd: number; liqUsd: number } | null> = Object.fromEntries(heldPairs.map((p) => [p, null]))
  const heldFeedOk = heldList.every((x) => x !== null)
  for (const r of heldList) for (const p of r?.pairs ?? []) if (p?.pairAddress && Number(p.priceUsd) > 0) held[p.pairAddress] = { priceUsd: Number(p.priceUsd), liqUsd: Number(p.liquidity?.usd ?? 0) }
  // A failed request is not a vanished pool: keep the last price rather than counting it as missing.
  if (!heldFeedOk) for (const a of Object.values(state.accounts)) for (const p of a.positions) if (!held[p.pair]) held[p.pair] = { priceUsd: p.lastPx, liqUsd: p.lastLiq }

  const picks = shortlist(state, pools, now, seeded(Math.floor(now / 60_000)))
  const toCheck = needsRugCheck(state, picks, now).slice(0, RUG_PER_TICK)
  const oldest = (pair: string) => Math.min(...Object.values(state.accounts).flatMap((a) => a.positions.filter((p) => p.pair === pair).map((p) => p.checkedTo)))
  const [verdicts, candleList] = await Promise.all([
    Promise.all(
      toCheck.map((c) =>
        fetchJson<any>(`https://api.rugcheck.xyz/v1/tokens/${c.mint}/report`, {}, 8000)
          .then((r) => rugVerdict(r, c.mint, c.liqUsd, now))
          .catch((e) => (errors.push(`RugCheck ${c.symbol}: ${e.message}`), null)),
      ),
    ),
    Promise.all(heldPairs.map((p) => candlesFor(p, oldest(p), now).catch(() => [] as Candle[]))),
  ])
  const candles = Object.fromEntries(heldPairs.map((p, i) => [p, candleList[i]]))

  const closed = step(state, {
    now,
    pools,
    held,
    candles,
    picks,
    verdicts: verdicts.filter((v): v is RugVerdict => !!v),
    solPx: Number(sol?.[SOL_MINT]?.usdPrice) || null,
    errors,
    ms: Date.now() - t0,
  })
  const saves: Promise<unknown>[] = [s.setJSON(MEME_STATE, state)]
  if (closed.length) saves.push(s.setJSON(MEME_TRADES, [...trades, ...closed].slice(-TRADES_MAX)))
  await Promise.all(saves)
  return { state, closed }
}

export async function loadMissed(s: Store, now = Date.now()): Promise<MissedState> {
  const raw = await readJson<unknown>(s, MEME_MISSED)
  return isMissedState(raw) ? raw : initMissed(now)
}

/**
 * Missed movers, run after the trading cycle has saved. It reads the bot's state and never writes it, and it keeps
 * the candle requests under the feed's free limit by giving way to the open positions.
 */
export async function missedCycle(state: MemeState, now = Date.now(), s: Store = store()): Promise<MissedState> {
  const raw = await readJson<Partial<MissedState>>(s, MEME_MISSED)
  const m = isMissedState(raw) ? raw : initMissed(now)
  // The rules changed, so the record starts again. The old one is kept for the research, not thrown away.
  if (raw?.tally?.all && raw !== m) await s.setJSON(`${MEME_MISSED}-until-${new Date(now).toISOString().slice(0, 10)}`, raw)
  const waiting = due(m, now)
  const end = waiting.slice(0, MISSED.donePerTick)
  // Nothing new is followed while finished tokens are still queueing for their prices.
  const start = waiting.length > end.length ? [] : toFollow(m, state, state.board ?? [], now)
  const [verdicts, candles, now_] = await Promise.all([
    Promise.all(
      start.map(
        (c) =>
          knownRug(m, state, c.mint, now) ??
          fetchJson<any>(`https://api.rugcheck.xyz/v1/tokens/${c.mint}/report`, {}, 5000)
            .then((r) => rugVerdict(r, c.mint, c.liqUsd, now))
            .catch(() => null),
      ),
    ),
    inTurn(end, now),
    end.length ? fetchJson<any>(`${DS}/latest/dex/pairs/solana/${end.map((f) => f.pair).join(',')}`, {}, 5000).catch(() => null) : null,
  ])
  const liq = new Map<string, number>()
  for (const p of now_?.pairs ?? []) if (p?.pairAddress) liq.set(p.pairAddress, Number(p.liquidity?.usd ?? 0))
  end.forEach((f, i) => {
    // Refused for asking too often says nothing about the token, so it keeps its place and its tries.
    if (i >= candles.length) return
    const cs = candles[i]
    // A pool missing from a feed that did answer is only called gone on the last try.
    const gone = !!now_ && !liq.has(f.pair) && f.tries === MISSED.tries - 1
    if (!now_ || (!liq.has(f.pair) && !gone) || (!cs?.length && !gone)) return retry(m, f)
    record(m, settle(f, cs ?? [], liq.get(f.pair) ?? 0, now, state.sol?.now))
  })
  // Without a rug report there is no telling whether it was safe, so it waits for the next cycle.
  start.forEach((c, i) => verdicts[i] && follow(m, state, c, verdicts[i]!, now))
  await s.setJSON(MEME_MISSED, m)
  return m
}

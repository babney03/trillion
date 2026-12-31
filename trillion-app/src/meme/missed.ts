import { RULES } from './core'
import { costsFor, PUMP_SOL, PUMP_USDC } from './fees'
import { buyFill, COSTS, sellFill, walkExits } from './sim'
import { earlyChecks, STRATEGIES, tradable } from './strategies'
import type { Candidate, Candle, ExitKind, MemeState, Position, RugVerdict } from './types'

/**
 * Missed movers: what happened next to the tokens Early breakout passed on. Each one is followed for as long as the
 * bot would have held it, then replayed on its 1-minute candles with the bot's own exits, fills and costs.
 * It only watches. Nothing here feeds back into what the bot buys.
 */
export const MISSED = {
  /** The two stops compared on every token: the one in use, and the wider one it replaced. */
  tight: 0.05,
  wide: 0.08,
  /** A move of this much, up or down, counts as running or crashing. It is the bot's target. */
  move: 0.18,
  /** Paper size, about 10% of a $1,000 account; never above the bot's share of the pool. */
  sizeUsd: 100,
  /** Pools smaller than this could not take the trade at all. */
  minLiq: 10_000,
  /** The same token is not followed again for this long, so one busy coin cannot fill the record. */
  againMin: 120,
  /** At most this many per scan. The price-history feed often refuses sooner; the rest wait for the next scan. */
  newPerTick: 8,
  donePerTick: 8,
  /** Cycles to keep trying for a token's candles before giving up on it. */
  tries: 4,
  keep: 300,
}
const HOLD = STRATEGIES.early.exits.maxHoldMin
const MIN = 60_000

export const RUG = 'Rug check'

export interface Follow {
  mint: string
  pair: string
  symbol: string
  at: number
  px: number
  liq: number
  /** For the pool's fee. */
  dex?: string
  quote?: string
  /** What kept the bot out: rule names, the rug check, or why a passing token was still not bought. */
  miss: string[]
  /** Liquid enough to trade and clean on the rug check, whatever the entry rules said. */
  safe: boolean
  tries: number
}

export type Outcome = 'ran' | 'crashed' | 'quiet'

export interface Missed {
  mint: string
  pair: string
  symbol: string
  at: number
  px: number
  miss: string[]
  safe: boolean
  /** Which came first: up 18%, down 18%, or neither within the hold. */
  out: Outcome
  peak: number
  low: number
  /** Return after costs had the bot bought it, with each stop. */
  tight: number
  wide: number
  tightHow: ExitKind
  wideHow: ExitKind
}

/** Running totals, so weeks of tokens stay small. Sums and squares give the average and its range. */
export interface Tally {
  n: number
  ran: number
  crashed: number
  /** Ran, was safe to trade, and the bot's own exits would have made money on it. */
  caught: number
  tight: number
  tight2: number
  wide: number
  wide2: number
  diff: number
  diff2: number
}

export interface MissedState {
  v: 1
  /** The rules and exits these results were measured under. A rule change starts the record again. */
  key: string
  startedAt: number
  open: Follow[]
  /** Newest last. */
  done: Missed[]
  /** all, safe, any:<rule> (one of the reasons), only:<rule> (the only reason). */
  tally: Record<string, Tally>
  /** When each token was last followed, and last followed as a near miss. */
  seen: Record<string, [number, number]>
  rug: Record<string, RugVerdict>
  /** Followed, but the feeds never gave the candles needed. */
  lost: number
}

/** Changes whenever a rule, an exit or a cost does. */
export const missedKey = () => {
  const blank: Candidate = { mint: '', pair: '', symbol: '', name: '', dex: '', priceUsd: 1, liqUsd: 1, fdv: 1, ageMin: 1, vol: { m5: 0, h1: 0, h24: 0 }, txns: { m5: { buys: 0, sells: 0 }, h1: { buys: 0, sells: 0 } }, chg: { m5: 0, h1: 0, h6: 0, h24: 0 } }
  return JSON.stringify([earlyChecks(blank).map((c) => [c.label, c.need]), STRATEGIES.early.exits, COSTS, PUMP_SOL, PUMP_USDC, MISSED.tight, MISSED.wide, MISSED.move, MISSED.sizeUsd])
}

export const initMissed = (now: number): MissedState => ({ v: 1, key: missedKey(), startedAt: now, open: [], done: [], tally: {}, seen: {}, rug: {}, lost: 0 })

export function isMissedState(x: unknown): x is MissedState {
  const s = x as MissedState
  return !!s && s.v === 1 && s.key === missedKey() && Array.isArray(s.open) && Array.isArray(s.done) && !!s.tally
}

/** Tokens to start following now, nearest to a buy first. Call after the trading cycle, so its buys are left out. */
export function toFollow(m: MissedState, bot: MemeState, pools: Candidate[], now: number): Candidate[] {
  for (const [k, [a, b]] of Object.entries(m.seen)) if (now - Math.max(a, b) > MISSED.againMin * MIN) delete m.seen[k]
  for (const [k, v] of Object.entries(m.rug)) if (now - v.at > (v.ok ? RULES.rugOkMin : RULES.rugBadMin) * MIN) delete m.rug[k]
  // Bought after all: not missed.
  const held = new Set(bot.accounts.early.positions.map((p) => p.mint))
  m.open = m.open.filter((f) => !held.has(f.mint))
  const gap = MISSED.againMin * MIN
  return pools
    .filter((c) => c.liqUsd >= MISSED.minLiq && !held.has(c.mint))
    .map((c) => ({ c, fails: earlyChecks(c).filter((x) => !x.ok).length }))
    .filter(({ c, fails }) => {
      const [any, near] = m.seen[c.mint] ?? [0, 0]
      // Coming within one rule is the moment worth knowing about, so it counts even if the token was already followed.
      return fails <= 1 ? now - near >= gap : now - any >= gap
    })
    .sort((a, b) => a.fails - b.fails || b.c.liqUsd - a.c.liqUsd)
    .slice(0, MISSED.newPerTick)
    .map((x) => x.c)
}

/** A verdict still fresh enough to reuse, from the bot's own cache or this one. */
export function knownRug(m: MissedState, bot: MemeState, mint: string, now: number): RugVerdict | undefined {
  return [bot.rug[mint], m.rug[mint]].find((v) => v && now - v.at < (v.ok ? RULES.rugOkMin : RULES.rugBadMin) * MIN)
}

/** Start following a token, with everything that kept the bot out of it. */
export function follow(m: MissedState, bot: MemeState, c: Candidate, v: RugVerdict, now: number): Follow {
  if (bot.rug[c.mint] !== v) m.rug[c.mint] = v
  const rules = earlyChecks(c).filter((x) => !x.ok).map((x) => x.label)
  const miss = [...rules, ...(v.ok ? [] : [RUG])]
  if (!miss.length) {
    const early = bot.accounts.early
    miss.push((bot.cooldown[`early:${c.mint}`] ?? 0) > now ? 'Sold it recently' : early.positions.length >= RULES.maxOpen ? 'Already holding five' : 'A stronger setup that scan')
  }
  const f: Follow = { mint: c.mint, pair: c.pair, symbol: c.symbol, at: now, px: c.priceUsd, liq: c.liqUsd, dex: c.dex, quote: c.quote, miss, safe: v.ok && tradable(c), tries: 0 }
  const near = rules.length <= 1
  // One window per token at a time: a near miss replaces the ordinary one it grew out of.
  m.open = [...m.open.filter((x) => x.mint !== c.mint), f]
  m.seen[c.mint] = [now, near ? now : (m.seen[c.mint]?.[1] ?? 0)]
  return f
}

/** Followed for the full hold, oldest first. */
export const due = (m: MissedState, now: number): Follow[] => m.open.filter((f) => now - f.at >= (HOLD + 1) * MIN).sort((a, b) => a.at - b.at)

/** What buying it would have returned. endLiq is the pool's liquidity now, 0 if the pool is gone. */
export function settle(f: Follow, candles: Candle[], endLiq: number, now: number, solUsd: number | null = null): Missed {
  const from = Math.ceil(f.at / MIN) * MIN
  const cs = candles.filter(([t]) => t >= from && t < f.at + HOLD * MIN)
  const usd = Math.min(MISSED.sizeUsd, f.liq * COSTS.maxPoolShare)
  const { qty, entryPx } = buyFill(f.px, usd, f.liq, costsFor(f, f.px, solUsd))
  const drained = endLiq < f.liq * (1 - RULES.liqDrop)
  const run = (stop: number): { pct: number; how: ExitKind } => {
    const rule = { ...STRATEGIES.early.exits, stop }
    const p: Position = { id: '', strategy: 'early', mint: f.mint, pair: f.pair, symbol: f.symbol, openedAt: f.at, signalPx: f.px, entryPx, qty, costUsd: usd, stopPx: f.px * (1 - stop), targetPx: f.px * (1 + rule.target!), peakPx: f.px, liqAtEntry: f.liq, checkedTo: from, missing: 0, lastPx: f.px, lastLiq: f.liq, reason: '' }
    // Quiet tokens skip minutes, so there may be no candle at the time limit: sell at the last price traded.
    const hit = walkExits(p, cs, rule, now).hit ?? { kind: 'time' as ExitKind, px: cs.length ? cs[cs.length - 1][4] : f.px }
    // A pulled pool pays out only what is left in it, unless the bot was already out before the pull.
    const caught = drained && (hit.kind === 'time' || hit.px < f.px * 0.7)
    const back = sellFill(hit.px, qty, caught ? endLiq : f.liq, costsFor(f, hit.px, solUsd))
    return { pct: back / usd - 1, how: caught ? (endLiq > 0 ? 'liquidity' : 'gone') : hit.kind }
  }
  let out: Outcome = 'quiet'
  for (const [, , h, l] of cs) {
    // Both inside one minute: assume the fall came first, as the bot's own fills do.
    if (l <= f.px * (1 - MISSED.move)) out = 'crashed'
    else if (h >= f.px * (1 + MISSED.move)) out = 'ran'
    if (out !== 'quiet') break
  }
  if (out === 'quiet' && drained) out = 'crashed'
  const tight = run(MISSED.tight)
  const wide = run(MISSED.wide)
  return {
    mint: f.mint,
    pair: f.pair,
    symbol: f.symbol,
    at: f.at,
    px: f.px,
    miss: f.miss,
    safe: f.safe,
    out,
    peak: Math.max(0, ...cs.map((c) => c[2] / f.px - 1)),
    low: Math.min(0, ...cs.map((c) => c[3] / f.px - 1)),
    tight: tight.pct,
    wide: wide.pct,
    tightHow: tight.how,
    wideHow: wide.how,
  }
}

/** A winner the bot really could have had. */
export const missedWin = (o: Missed) => o.out === 'ran' && o.safe && o.tight > 0

const blank = (): Tally => ({ n: 0, ran: 0, crashed: 0, caught: 0, tight: 0, tight2: 0, wide: 0, wide2: 0, diff: 0, diff2: 0 })

export function record(m: MissedState, o: Missed): void {
  m.open = m.open.filter((f) => f.mint !== o.mint)
  m.done.push(o)
  if (m.done.length > MISSED.keep) m.done = m.done.slice(-MISSED.keep)
  const keys = ['all', ...(o.safe ? ['safe'] : []), ...o.miss.map((r) => `any:${r}`), ...(o.miss.length === 1 ? [`only:${o.miss[0]}`] : [])]
  const d = o.tight - o.wide
  for (const k of keys) {
    const t = (m.tally[k] ??= blank())
    t.n++
    if (o.out === 'ran') t.ran++
    if (o.out === 'crashed') t.crashed++
    if (missedWin(o)) t.caught++
    t.tight += o.tight
    t.tight2 += o.tight ** 2
    t.wide += o.wide
    t.wide2 += o.wide ** 2
    t.diff += d
    t.diff2 += d ** 2
  }
}

/** No candles this time. After a few tries the token is dropped and counted, never guessed at. */
export function retry(m: MissedState, f: Follow): void {
  f.tries++
  if (f.tries < MISSED.tries) return
  m.open = m.open.filter((x) => x !== f)
  m.lost++
}

/** Average and its 90% range. */
export function average(t: Tally | undefined, of: 'tight' | 'wide' | 'diff'): { mean: number; lo: number; hi: number } {
  if (!t || t.n < 2) return { mean: t?.n ? t[of] : 0, lo: Number.NEGATIVE_INFINITY, hi: Number.POSITIVE_INFINITY }
  const mean = t[of] / t.n
  const sd = Math.sqrt(Math.max(0, (t[`${of}2`] - t.n * mean ** 2) / (t.n - 1)))
  const half = (1.645 * sd) / Math.sqrt(t.n)
  return { mean, lo: mean - half, hi: mean + half }
}

/** Results needed before a rule or a stop is judged. */
export const JUDGE = 30

export interface Call {
  tone: 'idle' | 'ok' | 'warn' | 'bad'
  text: string
}

/** Is a rule earning its place? Judged only on tokens where it alone kept the bot out. */
export function ruleCall(only: Tally | undefined): Call {
  const n = only?.n ?? 0
  if (n < JUDGE) return { tone: 'idle', text: `${n} of ${JUDGE} needed` }
  const a = average(only, 'tight')
  if (a.hi < 0) return { tone: 'ok', text: 'Worth keeping' }
  if (a.lo > 0) return { tone: 'warn', text: 'May be too strict' }
  return { tone: 'idle', text: 'No clear effect' }
}

/** Which stop did better on the same tokens. */
export function stopCall(t: Tally | undefined): Call {
  const n = t?.n ?? 0
  if (n < JUDGE) return { tone: 'idle', text: `Too early to say: ${n} of ${JUDGE} tokens needed.` }
  const d = average(t, 'diff')
  const p = (x: number) => `${(Math.abs(x) * 100).toFixed(1)} points a trade`
  if (d.lo > 0) return { tone: 'ok', text: `The 5% stop is doing better, by about ${p(d.mean)}.` }
  if (d.hi < 0) return { tone: 'warn', text: `The 8% stop would be doing better, by about ${p(d.mean)}.` }
  return { tone: 'idle', text: `No clear difference yet over ${n} tokens.` }
}

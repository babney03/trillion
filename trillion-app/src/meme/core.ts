import { costsFor } from './fees'
import { buyFill, COSTS, impact, sellFill, walkExits } from './sim'
import { earlyScore, STRATEGIES, STRATEGY_IDS, tradable } from './strategies'
import type { Account, Agent, BoardItem, Candidate, Candle, LogLine, MemeState, MemeStrategyId, MemeTrade, Position, RugVerdict, Seen } from './types'

export const START_USD = 1000
export const RULES = {
  /** Each trade spends this share of the account's available cash. The owner's choice: 15% until January 2027, cut so one dumped coin costs less. */
  sizeFrac: 0.1,
  maxOpen: 5,
  maxNewPerTick: 2,
  minUsd: 10,
  /** Chance per cycle that the random baseline buys something. */
  randomRate: 0.2,
  cooldownMin: 360,
  rugOkMin: 360,
  rugBadMin: 1440,
  /** Out if the pool loses this much of its liquidity: someone is pulling it. */
  liqDrop: 0.65,
  /** Write the position off after the pool is missing this many cycles in a row. */
  missingTicks: 3,
  boardMax: 90,
  logMax: 400,
  curveMax: 2000,
}

/** Raise when a change makes older trades a poor guide to the bot. 2: two-day minimum age, real pool fees and 10% a trade. */
export const RULES_V = 2

const blankAccount = (strategy: MemeStrategyId): Account => ({ strategy, start: START_USD, cash: START_USD, positions: [], curve: [] })

export function initState(now: number): MemeState {
  return {
    v: 1,
    startedAt: now,
    rules: { v: RULES_V, at: now },
    lastTickAt: 0,
    ticks: 0,
    accounts: Object.fromEntries(STRATEGY_IDS.map((id) => [id, blankAccount(id)])) as Record<MemeStrategyId, Account>,
    rug: {},
    cooldown: {},
    totals: { scanned: 0, checked: 0, blocked: 0, entered: 0, exited: 0, logged: 0 },
    last: null,
    sol: null,
    log: [],
    latest: {},
  }
}

export function isMemeState(x: unknown): x is MemeState {
  const s = x as MemeState
  return !!s && s.v === 1 && !!s.accounts && STRATEGY_IDS.every((id) => Array.isArray(s.accounts[id]?.positions)) && Array.isArray(s.log)
}

/** Small seeded generator so the random baseline is reproducible in tests. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface Pick {
  strategy: MemeStrategyId
  c: Candidate
  why: string
}

const holds = (a: Account, mint: string) => a.positions.some((p) => p.mint === mint)

/** What each strategy would buy now, before the rug check. */
export function shortlist(s: MemeState, pools: Candidate[], now: number, rand: () => number): Pick[] {
  const out: Pick[] = []
  const byVolume = [...pools].sort((a, b) => b.vol.h1 - a.vol.h1)
  for (const id of STRATEGY_IDS) {
    const a = s.accounts[id]
    const room = Math.min(RULES.maxNewPerTick, RULES.maxOpen - a.positions.length)
    if (room <= 0) continue
    const free = byVolume.filter((c) => !holds(a, c.mint) && (s.cooldown[`${id}:${c.mint}`] ?? 0) <= now)
    if (id === 'random') {
      const list = free.filter(tradable)
      if (list.length && rand() < RULES.randomRate) {
        const c = list[Math.floor(rand() * list.length)]
        out.push({ strategy: id, c, why: STRATEGIES.random.signal(c)! })
      }
      continue
    }
    // Early breakout takes only the strongest setup each cycle.
    const ranked = id === 'early' ? [...free].sort((a, b) => earlyScore(b) - earlyScore(a)) : free
    const want = id === 'early' ? 1 : room
    let n = 0
    for (const c of ranked) {
      const why = STRATEGIES[id].signal(c)
      if (!why) continue
      out.push({ strategy: id, c, why })
      // Pick extra in case the rug check blocks some.
      if (++n >= want * 2) break
    }
  }
  return out
}

/** Tokens on the shortlist without a recent rug check. */
export function needsRugCheck(s: MemeState, picks: Pick[], now: number): Candidate[] {
  const seen = new Map<string, Candidate>()
  for (const p of picks) {
    const v = s.rug[p.c.mint]
    const fresh = v && now - v.at < (v.ok ? RULES.rugOkMin : RULES.rugBadMin) * 60_000
    if (!fresh) seen.set(p.c.mint, p.c)
  }
  return [...seen.values()]
}

/** What an account would really get selling everything now. */
export function equityOf(a: Account, solUsd: number | null | undefined): number {
  return a.cash + a.positions.reduce((sum, p) => sum + sellFill(p.lastPx, p.qty, p.lastLiq, sellCosts(p, p.lastPx, solUsd)), 0)
}

/** What selling a position costs at this price. */
export const sellCosts = (p: Position, px: number, solUsd: number | null | undefined) => costsFor({ mint: p.mint, dex: p.seen?.dex, quote: p.seen?.quote }, px, solUsd)

/** Trades opened under the rules running now: the ones that say how the bot does today. */
export const underRules = (s: MemeState, trades: MemeTrade[]) => trades.filter((t) => t.openedAt >= (s.rules?.at ?? 0))

export interface TickInput {
  now: number
  /** Every pool the scanner read this cycle, by token. */
  pools: Candidate[]
  /** The pools of open positions, by pool address; null when the feed did not return it. */
  held: Record<string, { priceUsd: number; liqUsd: number } | null>
  candles: Record<string, Candle[]>
  picks: Pick[]
  verdicts: RugVerdict[]
  solPx: number | null
  errors: string[]
  ms: number
}

const money = (x: number) => `$${x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const signed = (x: number) => `${x >= 0 ? '+' : '−'}${money(Math.abs(x))}`
const pct = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`
const px = (x: number) => (x >= 1 ? x.toFixed(4) : x.toPrecision(4))

/** One cycle: exits first, then new entries, then the books. Returns the trades closed this cycle. */
export function step(s: MemeState, inp: TickInput): MemeTrade[] {
  const { now } = inp
  const closed: MemeTrade[] = []
  const say = (agent: Agent, msg: string, extra: Partial<LogLine> = {}, keep = true) => {
    const line: LogLine = { t: now, agent, msg, ...extra }
    s.latest[agent] = line
    if (keep) {
      s.log.push(line)
      s.totals.logged++
    }
  }

  // A failed price request keeps the last known one, so fees are still sized properly.
  const sol = inp.solPx && inp.solPx > 0 ? inp.solPx : (s.sol?.now ?? null)
  if (s.rules?.v !== RULES_V) {
    s.rules = { v: RULES_V, at: now }
    say('logger', 'New rules from here: tokens must be at least two days old, pump.fun coins pay their real fees, and each trade is 10% of available cash')
  }

  // Rug verdicts, kept for a while; old ones dropped.
  for (const v of inp.verdicts) {
    s.rug[v.mint] = v
    s.totals.checked++
    if (!v.ok) s.totals.blocked++
  }
  for (const [m, v] of Object.entries(s.rug)) if (now - v.at > RULES.rugBadMin * 60_000) delete s.rug[m]
  for (const [key, t] of Object.entries(s.cooldown)) if (t <= now) delete s.cooldown[key]

  // Exits.
  let exited = 0
  for (const id of STRATEGY_IDS) {
    const a = s.accounts[id]
    const rule = STRATEGIES[id].exits
    const keep: Position[] = []
    for (const p of a.positions) {
      const h = inp.held[p.pair]
      let exit: { kind: MemeTrade['exit']; px: number; why: string; proceeds: number } | null = null
      if (!h) {
        p.missing++
        if (p.missing >= RULES.missingTicks) exit = { kind: 'gone', px: 0, why: 'Pool vanished from the feeds: written off as a rug', proceeds: 0 }
      } else {
        p.missing = 0
        p.lastPx = h.priceUsd
        p.lastLiq = h.liqUsd
        if (h.liqUsd < p.liqAtEntry * (1 - RULES.liqDrop)) {
          exit = { kind: 'liquidity', px: h.priceUsd, why: `Liquidity pulled: ${money(p.liqAtEntry)} down to ${money(h.liqUsd)}`, proceeds: sellFill(h.priceUsd, p.qty, h.liqUsd, sellCosts(p, h.priceUsd, sol)) }
        } else {
          let cs = inp.candles[p.pair] ?? []
          // Without candles, check the latest price as one candle so the stop still works.
          if (!cs.length && p.checkedTo + 60_000 <= now) cs = [[p.checkedTo, h.priceUsd, h.priceUsd, h.priceUsd, h.priceUsd]]
          const w = walkExits(p, cs, rule, now)
          p.peakPx = w.peakPx
          p.stopPx = w.stopPx
          p.checkedTo = w.checkedTo
          if (w.hit) exit = { kind: w.hit.kind, px: w.hit.px, why: w.hit.why, proceeds: sellFill(w.hit.px, p.qty, h.liqUsd, sellCosts(p, w.hit.px, sol)) }
        }
      }
      if (!exit) {
        keep.push(p)
        continue
      }
      const pnl = exit.proceeds - p.costUsd
      const friction = p.costUsd - p.qty * p.signalPx + (p.qty * exit.px - exit.proceeds)
      const t: MemeTrade = {
        id: p.id,
        strategy: id,
        mint: p.mint,
        symbol: p.symbol,
        openedAt: p.openedAt,
        closedAt: now,
        entryPx: p.entryPx,
        exitPx: exit.px,
        costUsd: p.costUsd,
        proceedsUsd: exit.proceeds,
        pnl,
        pct: pnl / p.costUsd,
        frictionUsd: Math.max(0, friction),
        exit: exit.kind,
        reason: p.reason,
        exitReason: exit.why,
        pair: p.pair,
        signalPx: p.signalPx,
        ...(p.seen ? { seen: p.seen } : {}),
      }
      closed.push(t)
      a.cash += exit.proceeds
      s.cooldown[`${id}:${p.mint}`] = now + RULES.cooldownMin * 60_000
      exited++
      say('executor', `Sold $${p.symbol}. ${exit.why}. ${signed(pnl)} (${pct(t.pct)})`, { strategy: id, symbol: p.symbol })
    }
    a.positions = keep
  }

  // Entries.
  let entered = 0
  const blockedNow = new Set<string>()
  const newPer: Partial<Record<MemeStrategyId, number>> = {}
  for (const v of inp.verdicts) {
    const sym = inp.pools.find((c) => c.mint === v.mint)?.symbol ?? inp.picks.find((p) => p.c.mint === v.mint)?.c.symbol ?? `${v.mint.slice(0, 4)}…${v.mint.slice(-4)}`
    if (v.ok) say('rug', `$${sym} passed: no mint or freeze authority, no tax, risk score ${v.score}`, { symbol: sym })
    else {
      blockedNow.add(v.mint)
      say('rug', `$${sym} blocked: ${v.reasons.join('; ')}`, { symbol: sym })
    }
  }
  for (const pick of inp.picks) {
    const a = s.accounts[pick.strategy]
    const { c } = pick
    if ((newPer[pick.strategy] ?? 0) >= (pick.strategy === 'early' ? 1 : RULES.maxNewPerTick) || a.positions.length >= RULES.maxOpen || holds(a, c.mint)) continue
    const v = s.rug[c.mint]
    if (!v || !v.ok) continue
    const size = Math.min(a.cash * RULES.sizeFrac, c.liqUsd * COSTS.maxPoolShare)
    if (size < RULES.minUsd) {
      say('sizer', `$${c.symbol}: skipped, only ${money(Math.max(0, size))} to spend`, { strategy: pick.strategy, symbol: c.symbol })
      continue
    }
    const costs = costsFor(c, c.priceUsd, sol)
    const fill = buyFill(c.priceUsd, size, c.liqUsd, costs)
    const { mint: _m, pair: _p, symbol: _s, name: _n, priceUsd: _px, ...facts } = c
    const seen: Seen = { ...facts, ageMin: Math.round(c.ageMin), rug: v.score, fee: costs.swapFee, sol }
    const rule = STRATEGIES[pick.strategy].exits
    a.cash -= size
    a.positions.push({
      id: `${pick.strategy}-${c.mint.slice(0, 6)}-${now}`,
      strategy: pick.strategy,
      mint: c.mint,
      pair: c.pair,
      symbol: c.symbol,
      openedAt: now,
      signalPx: c.priceUsd,
      entryPx: fill.entryPx,
      qty: fill.qty,
      costUsd: size,
      stopPx: c.priceUsd * (1 - rule.stop),
      targetPx: rule.target === null ? null : c.priceUsd * (1 + rule.target),
      peakPx: c.priceUsd,
      liqAtEntry: c.liqUsd,
      checkedTo: Math.ceil(now / 60_000) * 60_000,
      missing: 0,
      lastPx: c.priceUsd,
      lastLiq: c.liqUsd,
      reason: pick.why,
      seen,
    })
    newPer[pick.strategy] = (newPer[pick.strategy] ?? 0) + 1
    entered++
    say('sizer', `$${c.symbol}: ${money(size)}, ${((size / (a.cash + size)) * 100).toFixed(0)}% of available cash${size < (a.cash + size) * RULES.sizeFrac - 0.01 ? ' (capped at 1% of the pool)' : ''}, ${(impact(size, c.liqUsd) * 100).toFixed(2)}% price impact, ${+(costs.swapFee * 100).toFixed(3)}% pool fee`, { strategy: pick.strategy, symbol: c.symbol })
    say('executor', `Bought $${c.symbol} at ${px(fill.entryPx)} after costs (market ${px(c.priceUsd)}). ${pick.why}`, { strategy: pick.strategy, symbol: c.symbol })
  }

  // The board: every token read this cycle and how far it got.
  s.board = inp.pools.slice(0, RULES.boardMax).map((c): BoardItem => {
    const by = inp.picks.filter((p) => p.c.mint === c.mint).map((p) => p.strategy)
    const v = s.rug[c.mint]
    const bought = STRATEGY_IDS.some((id) => s.accounts[id].positions.some((p) => p.mint === c.mint && p.openedAt === now))
    const stage = bought ? 'bought' : by.length ? (!v ? 'shortlisted' : v.ok ? 'passed' : 'blocked') : tradable(c) ? 'liquid' : 'scanned'
    return { ...c, stage, ...(by.length ? { by } : {}), ...(v && !v.ok ? { blocked: v.reasons } : {}) }
  })

  // The books.
  let total = 0
  for (const id of STRATEGY_IDS) {
    const a = s.accounts[id]
    const v = equityOf(a, sol)
    total += v
    a.curve.push({ t: now, v })
    if (a.curve.length > RULES.curveMax) {
      const half = Math.floor(a.curve.length / 2)
      a.curve = [...a.curve.slice(0, half).filter((_, i) => i % 2 === 0), ...a.curve.slice(half)]
    }
  }
  if (inp.solPx && inp.solPx > 0) s.sol = s.sol ? { ...s.sol, now: inp.solPx } : { start: inp.solPx, now: inp.solPx }
  const passed = inp.pools.filter(tradable).length
  s.totals.scanned += inp.pools.length
  s.totals.entered += entered
  s.totals.exited += exited
  say('scanner', `Read ${inp.pools.length} pools, ${passed} liquid enough to trade, ${inp.picks.length} on the shortlist`, {}, false)
  say('equity', `${money(total)} across ${STRATEGY_IDS.length} paper accounts, ${STRATEGY_IDS.reduce((n, id) => n + s.accounts[id].positions.length, 0)} open`, {}, false)
  s.last = { at: now, ms: inp.ms, scanned: inp.pools.length, passed, checked: inp.verdicts.length, blocked: blockedNow.size, entered, exited, errors: inp.errors.slice(0, 5) }
  s.lastTickAt = now
  s.ticks++
  if (s.log.length > RULES.logMax) s.log = s.log.slice(-RULES.logMax)
  return closed
}

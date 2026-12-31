import { MARKETS, sanitize } from '../data/candles'
import { futuresClosed } from '../data/holidays'
import { contextFn } from '../engine/context'
import { emptyTrack, stepBar, type StepHooks } from '../engine/sim'
import { iccStages, STRATEGIES, STRATEGY_IDS, type StrategyId } from '../engine/strategies'
import { DEFAULT_CFG, withCosts, type Candle, type SimCfg } from '../engine/types'
import { ALERT_FRESH_MS, type AlertEvent } from './alerts'
import { learn } from './learn'
import { tune } from './tune'
import {
  BOT,
  BOT_COSTS,
  BOT_MARKETS,
  FUTURES_SHUT,
  MAX_CANDIDATES,
  MICROS,
  microOf,
  SHADOW_START,
  SOURCES,
  type Candidate,
  type BotMarket,
  type BotState,
  type Incident,
  type JournalEntry,
  type Lesson,
  type SourceId,
  type Track,
} from './types'

export interface Deps {
  now(): number
  /** Most recent `bars` 5-minute candles for a market from one source. May throw. */
  candles(market: BotMarket, source: SourceId, bars: number): Promise<Candle[]>
  /** Most recent `bars` 1-hour candles, for strategies that run on hourly bars. Optional; without it they wait. */
  hourly?(market: BotMarket, source: SourceId, bars: number): Promise<Candle[]>
  /** Longer history for the weekly re-tune. Optional; without it the re-tune is skipped. */
  history?(market: BotMarket, days: number): Promise<Candle[]>
}

export type Seed = Record<string, { expR: number; n: number }>

const DAY = 86_400_000

/** Bar size a strategy runs on in the bot. */
export const tfOf = (strategy: StrategyId): number => STRATEGIES[strategy].tfMs ?? BOT.tfMs

/** Simulator settings for a market, and for a strategy's own bar size and hold limit when it has them. */
export function cfgFor(market: BotMarket, strategy?: StrategyId, tfMs?: number): SimCfg {
  const def = strategy ? STRATEGIES[strategy] : undefined
  const tf = tfMs ?? def?.tfMs ?? BOT.tfMs
  const cfg: SimCfg = { ...withCosts(microOf(market, strategy) ?? BOT_COSTS[market], DEFAULT_CFG), riskPct: BOT.riskPct, tfMs: tf }
  if (def?.holdMs) cfg.maxHoldBars = Math.round(def.holdMs / tf)
  return cfg
}

export function makeTrack(market: BotMarket, strategy: StrategyId, now: number, seed: Seed = {}): Track {
  const id = `${market}:${strategy}`
  const def = STRATEGIES[strategy]
  const s = seed[id] ?? { expR: 0, n: 0 }
  // The owner's strategy starts on paper money on every market they asked for; the evidence
  // decides only for the others, which otherwise earn their place in shadow.
  const owner = strategy === 'liquidity'
  const fresh = !owner && SHADOW_START.includes(market)
  const active = !def.trial && !fresh && (owner || (s.n > 0 && s.expR > 0))
  const evidence = s.n
    ? `one-year backtest: ${s.expR >= 0 ? '+' : ''}${s.expR.toFixed(2)}R per trade over ${s.n} trades after costs`
    : 'no backtest evidence yet'
  return {
    id,
    market,
    strategy,
    status: active ? 'active' : 'benched',
    trial: def.trial || undefined,
    statusSince: now,
    statusWhy: def.trial
      ? `on trial, shadow only; ${evidence}`
      : fresh
        ? 'new market, learning in shadow; moves onto paper money when its live results earn it'
        : owner && s.n > 0 && s.expR <= 0 ? `on paper at your request; ${evidence}` : evidence,
    seed: s,
    params: { ...def.defaults },
    sim: emptyTrack(),
    recent: [],
    buckets: {},
    benchedBuckets: {},
    lossStreak: 0,
    cooldownUntil: 0,
    n: 0,
    wins: 0,
    sumR: 0,
    takenN: 0,
    takenPnl: 0,
    lastRetuneAt: now,
  }
}

/** Whether the bot runs a strategy on a market (SCI ICC is for gold only). */
export const runsOn = (strategy: StrategyId, market: BotMarket): boolean => !STRATEGIES[strategy].markets || STRATEGIES[strategy].markets!.includes(market)

/** Add tracks for strategies introduced after this state was created. Returns the ids added. */
export function ensureTracks(state: BotState, now: number, seed: Seed = {}): string[] {
  const added: string[] = []
  for (const market of BOT_MARKETS) {
    state.markets[market] ??= { source: null, lastBarT: 0, lastClose: 0, lastOkAt: 0, failures: 0 }
    for (const strategy of STRATEGY_IDS) {
      const id = `${market}:${strategy}`
      if (state.tracks[id] || !runsOn(strategy, market)) continue
      state.tracks[id] = makeTrack(market, strategy, now, seed)
      added.push(id)
    }
  }
  return added
}

/**
 * One-time changes the owner asked for, applied to a bot that is already running. Plan 1 (Jan 2027):
 * Trillion Liquidity trades gold, S&P 500 and Nasdaq on paper money at micro futures costs. Its earlier
 * results there were at other fees, so the evidence rules start again from its next trade.
 */
export function upgradePlan(state: BotState, now: number): Lesson[] {
  const out: Lesson[] = []
  if ((state.plan ?? 0) < 1) {
    state.plan = 1
    for (const market of Object.keys(MICROS) as BotMarket[]) {
      const t = state.tracks[`${market}:liquidity`]
      if (!t) continue
      Object.assign(t, { status: 'active', statusSince: now, statusWhy: 'on paper at your request, at micro futures costs', recent: [], buckets: {}, benchedBuckets: {} })
      if (state.ticks) out.push({ t: now, track: t.id, kind: 'guard', msg: `Trillion Liquidity on ${market} now trades paper money at micro futures costs, while the futures are open.` })
    }
  }
  // Research strategies stay in shadow, even one that was on paper money before it moved to research.
  for (const t of Object.values(state.tracks)) {
    if (t.status !== 'active' || !STRATEGIES[t.strategy].research) continue
    Object.assign(t, { status: 'benched', statusSince: now, statusWhy: 'in research, shadow only' })
    if (state.ticks) out.push({ t: now, track: t.id, kind: 'bench', msg: `${STRATEGIES[t.strategy].name} on ${t.market} moved to research. It keeps trading in shadow.` })
  }
  return out
}

/** Every numeric setting any strategy knows about; a candidate may only use these. */
const KNOWN_PARAMS = new Set(Object.values(STRATEGIES).flatMap((d) => Object.keys(d.defaults)))

/** Check a candidate from the lab. Returns a reason it was refused, or null if it is usable. */
export function candidateProblem(c: any): string | null {
  if (!c || typeof c !== 'object') return 'not an object'
  if (typeof c.key !== 'string' || !/^[a-z0-9][a-z0-9-]{1,30}$/.test(c.key)) return 'key must be 2-31 lower-case letters, digits or dashes'
  if (!BOT_MARKETS.includes(c.market)) return `unknown market ${c.market}`
  if (!STRATEGY_IDS.includes(c.strategy)) return `unknown strategy ${c.strategy}`
  if (!runsOn(c.strategy, c.market)) return `${c.strategy} runs on ${STRATEGIES[c.strategy as StrategyId].markets!.join(', ')} only`
  if (!c.params || typeof c.params !== 'object') return 'params missing'
  for (const [k, v] of Object.entries(c.params)) {
    if (!KNOWN_PARAMS.has(k)) return `unknown setting ${k}`
    if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1e6) return `setting ${k} is not a sensible number`
  }
  return null
}

/**
 * Keep the lab's candidate tracks in step with the list the research agent saved: add new ones, retire
 * ones no longer listed (unless a position is open). Candidates are always shadow only. Returns lessons.
 */
export function syncCandidates(state: BotState, list: unknown, now: number): Lesson[] {
  const out: Lesson[] = []
  const items = Array.isArray(list) ? list.slice(0, MAX_CANDIDATES) : []
  const wanted = new Map<string, Candidate>()
  for (const c of items) {
    const bad = candidateProblem(c)
    if (bad) continue
    const cand = c as Candidate
    wanted.set(`${cand.market}:${cand.strategy}@${cand.key}`, cand)
  }
  for (const [id, c] of wanted) {
    if (state.tracks[id]) continue
    const def = STRATEGIES[c.strategy]
    const t = makeTrack(c.market, c.strategy, now)
    t.id = id
    t.status = 'benched'
    t.trial = true
    t.params = { ...def.defaults, ...c.params }
    t.statusWhy = `lab-improved version of ${c.market} ${def.name}, shadow only, compared against the plain track`
    t.candidate = { key: c.key, label: String(c.label ?? c.key).slice(0, 80), note: String(c.note ?? '').slice(0, 500), base: `${c.market}:${c.strategy}`, addedAt: now }
    state.tracks[id] = t
    out.push({ t: now, track: id, kind: 'guard', msg: `Lab candidate "${t.candidate.label}" started in shadow next to ${c.market} ${def.name}.` })
  }
  for (const t of Object.values(state.tracks)) {
    if (!t.candidate || wanted.has(t.id) || t.sim.position) continue
    delete state.tracks[t.id]
    out.push({ t: now, track: t.id, kind: 'guard', msg: `Lab candidate "${t.candidate.label}" retired after ${t.n} trades at ${t.n ? (t.sumR / t.n).toFixed(2) : '0.00'}R average.` })
  }
  return out
}

export function initState(now: number, seed: Seed = {}): BotState {
  const tracks: Record<string, Track> = {}
  for (const market of BOT_MARKETS) for (const strategy of STRATEGY_IDS) if (runsOn(strategy, market)) tracks[`${market}:${strategy}`] = makeTrack(market, strategy, now, seed)
  const feed = () => ({ source: null, lastBarT: 0, lastClose: 0, lastOkAt: 0, failures: 0 })
  return {
    v: 1,
    createdAt: now,
    startEquity: BOT.startEquity,
    equity: BOT.startEquity,
    paused: false,
    day: { key: Math.floor(now / DAY), startEquity: BOT.startEquity, halted: false },
    tracks,
    markets: Object.fromEntries(BOT_MARKETS.map((m) => [m, feed()])) as BotState['markets'],
    lastTickAt: 0,
    lastTickMs: 0,
    ticks: 0,
    incidents: [],
    lessons: [],
    curve: [{ t: now, v: BOT.startEquity }],
  }
}

/** True if a stored value looks like a usable bot state. */
export function isValidState(s: any): s is BotState {
  return (
    !!s &&
    s.v === 1 &&
    Number.isFinite(s.equity) &&
    s.equity > 0 &&
    typeof s.tracks === 'object' &&
    typeof s.markets === 'object' &&
    !!s.markets &&
    !!s.tracks['BTC:liquidity']?.sim &&
    Object.values(s.tracks).every((t: any) => t?.sim && STRATEGIES[t.strategy as StrategyId])
  )
}

function incident(state: BotState, now: number, level: Incident['level'], msg: string, healed: boolean) {
  // Collapse repeats of an ongoing problem instead of filling the log with it.
  const again = state.incidents.slice(-8).find((x) => x.msg === msg && now - x.t < 3_600_000)
  if (again) Object.assign(again, { t: now, healed })
  else state.incidents.push({ t: now, level, msg, healed })
  if (state.incidents.length > 60) state.incidents.splice(0, state.incidents.length - 60)
}

/** Closes a problem's own entry once it is over, so the health list never calls a finished outage unresolved. */
function resolve(state: BotState, start: string) {
  for (const i of state.incidents) if (!i.healed && i.msg.startsWith(start)) i.healed = true
}

function lessons(state: BotState, items: Lesson[]) {
  state.lessons.push(...items)
  if (state.lessons.length > 60) state.lessons.splice(0, state.lessons.length - 60)
}

async function loadMarket(state: BotState, market: BotMarket, deps: Deps): Promise<{ candles: Candle[]; source: SourceId } | null> {
  const now = deps.now()
  const newest = Math.floor(now / BOT.tfMs) * BOT.tfMs - BOT.tfMs
  const errors: string[] = []
  for (const source of SOURCES[market]) {
    try {
      const s = sanitize(await deps.candles(market, source, BOT.window), BOT.tfMs, now)
      const c = s.candles
      if (c.length < BOT.minBars) throw new Error(`only ${c.length} bars`)
      if (c[c.length - 1].t < newest - BOT.tfMs) throw new Error(`stale by ${Math.round((newest - c[c.length - 1].t) / 60_000)} min`)
      if (s.filled) incident(state, now, 'info', `${market}: filled ${s.filled} missing bar${s.filled > 1 ? 's' : ''} from ${source}.`, true)
      if (errors.length) incident(state, now, 'warn', `${market}: ${errors.join('; ')}. Using ${source} instead.`, true)
      return { candles: c, source }
    } catch (e) {
      errors.push(`${source} ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  incident(state, now, 'error', `${market}: no usable price data (${errors.join('; ')}). Holding open positions, opening nothing new.`, false)
  return null
}

/**
 * The 1-hour feed, from the same source the 5-minute feed used this cycle so prices always match.
 * Fetched only when a new hourly bar has closed. Returns null when there is nothing new or it failed.
 */
async function loadHourly(state: BotState, market: BotMarket, source: SourceId, deps: Deps): Promise<Candle[] | null> {
  const H = BOT.hourly
  if (!deps.hourly || !Object.values(state.tracks).some((t) => t.market === market && tfOf(t.strategy) === H.tfMs)) return null
  const now = deps.now()
  const newest = Math.floor(now / H.tfMs) * H.tfMs - H.tfMs
  const feed = ((state.hourly ??= {})[market] ??= { source: null, lastBarT: 0, lastClose: 0, lastOkAt: 0, failures: 0 })
  if (feed.lastBarT >= newest) return null
  try {
    const c = sanitize(await deps.hourly(market, source, H.window), H.tfMs, now).candles
    if (c.length < H.minBars) throw new Error(`only ${c.length} hourly bars`)
    if (c[c.length - 1].t < newest - H.tfMs) throw new Error(`stale by ${Math.round((newest - c[c.length - 1].t) / 3_600_000)} h`)
    resolve(state, `${market}: no hourly prices`)
    if (feed.failures >= 12) incident(state, now, 'info', `${market}: hourly prices are back; SCI ICC is up to date again.`, true)
    return c
  } catch (e) {
    feed.failures++
    const why = e instanceof Error ? e.message : String(e)
    if (feed.failures === 12) incident(state, now, 'error', `${market}: no hourly prices for SCI ICC for an hour (${source}: ${why}). Its open positions are held; it keeps retrying.`, false)
    else if (feed.failures < 12) incident(state, now, 'warn', `${market}: hourly prices for SCI ICC unavailable from ${source}. Retrying next cycle.`, true)
    return null
  }
}

/** Move open levels onto a new price source by the ratio between the two at the last shared bar. */
function rebase(state: BotState, market: BotMarket, c: Candle[], from: SourceId, to: SourceId, now: number) {
  const feed = state.markets[market]
  const shared = c.find((b) => b.t === feed.lastBarT)
  const ratio = shared && feed.lastClose > 0 ? shared.c / feed.lastClose : NaN
  const usable = Number.isFinite(ratio) && ratio > 0.98 && ratio < 1.02
  let touched = 0
  for (const t of Object.values(state.tracks)) {
    if (t.market !== market) continue
    if (t.sim.pending) {
      if (usable) for (const k of ['entry', 'stop', 'target'] as const) t.sim.pending[k] *= ratio
      else t.sim.pending = null
      touched++
    }
    if (t.sim.position && usable) {
      for (const k of ['entry', 'stop', 'target', 'riskPerUnit'] as const) t.sim.position[k] *= ratio
      t.sim.position.qty /= ratio
      touched++
    }
  }
  const detail = !touched
    ? ''
    : usable
      ? ` Open levels moved ${((ratio - 1) * 100).toFixed(3)}% to match.`
      : ' Prices could not be matched, so resting orders were cancelled.'
  incident(state, now, 'warn', `${market}: price source changed from ${from} to ${to}.${detail}`, true)
}

/** Paper positions and resting orders of one strategy. Strategies never use up each other's slots. */
function openTaken(state: BotState, strategy: StrategyId, market?: BotMarket, except?: string): number {
  let n = 0
  for (const t of Object.values(state.tracks)) {
    if (t.id === except || t.strategy !== strategy || (market && t.market !== market)) continue
    if (t.sim.position?.taken || t.sim.pending?.taken) n++
  }
  return n
}

/**
 * One bot cycle: load candles, replay every bar closed since the last cycle
 * through each strategy track, book results, and apply what was learned.
 * Safe to call at any time and any number of times.
 */
export async function runTick(state: BotState, journal: JournalEntry[], deps: Deps): Promise<{ bars: number; trades: number; events: AlertEvent[] }> {
  const events: AlertEvent[] = []
  const started = deps.now()
  const dayKey = Math.floor(started / DAY)
  if (state.day.key !== dayKey) state.day = { key: dayKey, startEquity: state.equity, halted: false }
  let bars = 0
  let trades = 0

  ensureTracks(state, started)
  lessons(state, upgradePlan(state, started))
  // Keys added to a strategy after a track was created take the strategy's current default.
  for (const t of Object.values(state.tracks)) t.params = { ...STRATEGIES[t.strategy].defaults, ...t.params }
  const loaded = await Promise.all(
    BOT_MARKETS.map(async (m) => {
      const five = await loadMarket(state, m, deps)
      const hour = five ? await loadHourly(state, m, five.source, deps) : null
      return { five, hour }
    }),
  )

  /** Replay bars [from, end) of one feed through the given tracks, booking results and lessons. */
  const step = (market: BotMarket, c: Candle[], from: number, tracks: Track[], tf: number) => {
    if (!tracks.length || from >= c.length) return
    bars += c.length - from
    const ctx = contextFn(c)
    const cfgs = tracks.map((t) => cfgFor(market, t.strategy, tf))
    const signals = tracks.map((t) => STRATEGIES[t.strategy].prepare(c, t.params, tf))
    for (let i = from; i < c.length; i++) {
      tracks.forEach((track, k) => {
        const hooks: StepHooks = {
          equity: () => state.equity,
          ctx,
          gate: (intent, cx) => {
            if (state.paused) return { take: false, note: 'bot paused' }
            // The order can rest for an hour, so the futures must stay open that long.
            if (microOf(market, track.strategy) && [tf, tf + 3_600_000].some((ms) => futuresClosed(c[i].t + ms))) return { take: false, note: FUTURES_SHUT }
            if (track.status === 'benched') return { take: false, note: 'strategy benched' }
            if (state.day.stopped?.includes(track.strategy)) return { take: false, note: 'daily loss limit reached' }
            if (c[i].t < track.cooldownUntil) return { take: false, note: 'cooling off after losses' }
            const keys = [`side:${intent.side}`, ...(cx ? [`session:${cx.session}`, `vol:${cx.vol}`] : [])]
            const off = keys.find((key) => track.benchedBuckets[key])
            if (off) return { take: false, note: `context benched (${off})` }
            if (openTaken(state, track.strategy, market, track.id) > 0) return { take: false, note: 'market already has a position' }
            if (openTaken(state, track.strategy, undefined, track.id) >= BOT.maxOpen) return { take: false, note: 'position limit reached' }
            return { take: true }
          },
        }
        const r = stepBar(track.sim, c, i, signals[k], cfgs[k], hooks)
        // Judged by when the bar closed, so an hourly bar counts as fresh just like a 5-minute one.
        const fresh = c[i].t + tf - BOT.tfMs >= started - ALERT_FRESH_MS
        if (fresh && r.placed) {
          const o = r.placed
          events.push({ kind: 'setup', t: c[i].t, track: track.id, market, strategy: track.strategy, side: o.side, taken: o.taken, type: o.type, entry: o.entry, stop: o.stop, target: o.target, ...(o.ref ? { ref: o.ref } : {}) })
        }
        if (!r.closed) return
        const t = r.closed
        if (fresh) {
          events.push({ kind: 'closed', t: t.exitT, track: track.id, market, strategy: track.strategy, side: t.side, taken: t.taken, entry: t.entry, stop: t.stop, target: t.target, exit: t.exit, r: t.r, pnl: t.pnl, reason: t.reason })
        }
        trades++
        if (t.taken) {
          state.equity += t.pnl
          state.curve.push({ t: t.exitT, v: state.equity })
        }
        journal.push({ ...t, id: `${track.id}:${t.entryT}`, track: track.id, market, strategy: track.strategy, equityAfter: state.equity })
        if (t.note !== FUTURES_SHUT) lessons(state, learn(track, t, started))
        if (!t.taken) return
        const day = state.day
        const pnl = ((day.pnl ??= {})[track.strategy] = (day.pnl[track.strategy] ?? 0) + t.pnl)
        if (!day.stopped?.includes(track.strategy) && pnl <= -day.startEquity * BOT.dailyLossPct) {
          ;(day.stopped ??= []).push(track.strategy)
          day.halted = Object.values(state.tracks).every((x) => x.status !== 'active' || day.stopped!.includes(x.strategy))
          lessons(state, [{ t: started, kind: 'guard', msg: `${STRATEGIES[track.strategy].name} hit its daily loss limit (${(BOT.dailyLossPct * 100).toFixed(0)}%). No new paper trades for it until tomorrow (UTC); signals continue in shadow.` }])
        }
      })
    }
  }

  BOT_MARKETS.forEach((market, mi) => {
    const feed = state.markets[market]
    const data = loaded[mi].five
    if (!data) {
      feed.failures++
      return
    }
    const { candles: c, source } = data
    resolve(state, `${market}: no usable price data`)
    if (feed.failures > 0 && feed.lastOkAt > 0) {
      incident(state, started, 'info', `${market}: price data is back after ${feed.failures} failed cycle${feed.failures > 1 ? 's' : ''}.`, true)
    }
    // Moves every open level on this market, hourly tracks included, so they stay on one price source.
    if (feed.source && feed.source !== source) rebase(state, market, c, feed.source, source, started)

    let from = c.length
    if (feed.lastBarT > 0) {
      from = c.findIndex((b) => b.t > feed.lastBarT)
      if (from < 0) from = c.length
      if (c[0].t > feed.lastBarT) {
        incident(state, started, 'warn', `${market}: offline longer than the loaded history. Resuming from the oldest bar available.`, true)
      } else if (c.length - from > 1) {
        incident(state, started, 'info', `${market}: caught up ${c.length - from} bars missed while offline.`, true)
      }
      from = Math.max(from, Math.min(1500, c.length - 1))
    }
    const mine = Object.values(state.tracks).filter((t) => t.market === market)
    step(market, c, from, mine.filter((t) => tfOf(t.strategy) === BOT.tfMs), BOT.tfMs)
    const last = c[c.length - 1]
    state.markets[market] = { source, lastBarT: last.t, lastClose: last.c, lastOkAt: started, failures: 0 }

    // Strategies on hourly bars (SCI ICC) step once per closed hour on their own feed.
    const hc = loaded[mi].hour
    if (hc) {
      const H = BOT.hourly
      const hf = state.hourly![market]!
      let hfrom = hc.length
      if (hf.lastBarT > 0) {
        hfrom = hc.findIndex((b) => b.t > hf.lastBarT)
        if (hfrom < 0) hfrom = hc.length
        hfrom = Math.max(hfrom, Math.min(H.minBars, hc.length - 1))
      }
      step(market, hc, hfrom, mine.filter((t) => tfOf(t.strategy) === H.tfMs), H.tfMs)
      // Heads-ups while an ICC setup forms (daily break, 4-hour pullback, cancel), on the new hourly bars only.
      const icc = state.tracks[`${market}:icc`]
      if (icc && hfrom < hc.length) {
        for (const x of iccStages(hc, icc.params, H.tfMs)) {
          if (x.i < hfrom || hc[x.i].t + H.tfMs - BOT.tfMs < started - ALERT_FRESH_MS) continue
          events.push({ kind: 'stage', stage: x.stage, t: x.t, track: icc.id, market, strategy: 'icc', side: x.dir === 1 ? 'long' : 'short', taken: false, entry: x.close, stop: x.protect, target: x.level, ref: { level: x.level, ext: x.ext } })
        }
      }
      const hl = hc[hc.length - 1]
      state.hourly![market] = { source, lastBarT: hl.t, lastClose: hl.c, lastOkAt: started, failures: 0 }
    }
  })

  const lastPt = state.curve[state.curve.length - 1]
  if (!lastPt || started - lastPt.t >= 3_600_000) state.curve.push({ t: started, v: state.equity })
  if (state.curve.length > 3000) state.curve.splice(0, state.curve.length - 3000)
  if (journal.length > 1500) journal.splice(0, journal.length - 1500)
  state.lastTickAt = started
  state.lastTickMs = deps.now() - started
  state.ticks++
  return { bars, trades, events }
}

/**
 * Weekly re-tune of one track, the one that has waited longest. Kept separate
 * from the trading cycle so slow history downloads can never delay a trade.
 */
export async function maybeRetune(state: BotState, deps: Deps): Promise<boolean> {
  if (!deps.history) return false
  const now = deps.now()
  // Lab candidates keep the settings the lab gave them, and fixed strategies the ones they were tested
  // with; markets with no deep history, and strategies on
  // hourly bars (the re-tune history is 5-minute), are not re-tuned.
  const due = Object.values(state.tracks)
    .filter((t) => !t.candidate && !STRATEGIES[t.strategy].fixed && tfOf(t.strategy) === BOT.tfMs && (MARKETS[t.market].binance || MARKETS[t.market].mexc) && now - t.lastRetuneAt >= BOT.retuneEveryMs)
    .sort((a, b) => a.lastRetuneAt - b.lastRetuneAt)[0]
  if (!due) return false
  due.lastRetuneAt = now
  try {
    const hist = sanitize(await deps.history(due.market, BOT.retuneDays), BOT.tfMs, now).candles
    const res = tune(hist, due.strategy, due.params, cfgFor(due.market, due.strategy))
    if (res.adopt) due.params = res.params
    lessons(state, [{ t: now, track: due.id, kind: 'retune', msg: `Weekly re-tune, ${STRATEGIES[due.strategy].name} on ${due.market}: ${res.msg}.` }])
  } catch (e) {
    incident(state, now, 'warn', `Re-tune of ${due.id} skipped: ${e instanceof Error ? e.message : String(e)}. Will retry next week.`, true)
  }
  return true
}

export { incident as logIncident }

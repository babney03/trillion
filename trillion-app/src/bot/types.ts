import type { Params, Trade } from '../engine/types'
import type { TrackState } from '../engine/sim'
import type { StrategyId } from '../engine/strategies'
import type { CostPresetId } from '../engine/types'

export type BotMarket = 'BTC' | 'GOLD' | 'OIL' | 'SP500' | 'NAS100'
export const BOT_MARKETS: BotMarket[] = ['BTC', 'GOLD', 'OIL', 'SP500', 'NAS100']
/** Markets where every strategy but the owner's starts in shadow and move onto paper money only when their live results earn it. */
export const SHADOW_START: BotMarket[] = ['SP500', 'NAS100']
export type SourceId = 'hyperliquid' | 'binance' | 'mexc'
/** Preferred source first. */
export const SOURCES: Record<BotMarket, SourceId[]> = { BTC: ['hyperliquid', 'binance'], GOLD: ['hyperliquid', 'binance'], OIL: ['hyperliquid', 'mexc'], SP500: ['hyperliquid'], NAS100: ['hyperliquid'] }

/** Cost model each market is paper-traded under. */
export const BOT_COSTS: Record<BotMarket, CostPresetId> = { BTC: 'perp', GOLD: 'futures', OIL: 'perp', SP500: 'perp', NAS100: 'perp' }
/**
 * Trillion Liquidity and its heavy volume version are traded as micro futures where a contract exists, the
 * way the owner trades: real micro costs, and no paper money while the futures are shut.
 */
export const MICROS: Partial<Record<BotMarket, CostPresetId>> = { GOLD: 'mgc', SP500: 'mes', NAS100: 'mnq' }
export const microOf = (market: BotMarket, strategy?: StrategyId): CostPresetId | undefined => (strategy === 'liquidity' || strategy === 'liqvol' ? MICROS[market] : undefined)
/** Note on a shadow trade the owner could not have taken. It is kept in the log but is not evidence. */
export const FUTURES_SHUT = 'futures market closed'

export const BOT = {
  tfMs: 300_000,
  startEquity: 10_000,
  riskPct: 0.01,
  /** Bars loaded each tick. Must comfortably exceed the longest strategy warm-up. */
  window: 3000,
  minBars: 1800,
  /** Per strategy. */
  dailyLossPct: 0.02,
  lossStreak: 3,
  cooldownMs: 2 * 3_600_000,
  /** Per strategy. */
  maxOpen: 3,
  recentN: 40,
  bucketN: 30,
  trackMinN: 15,
  bucketMinN: 12,
  retuneEveryMs: 7 * 86_400_000,
  retuneDays: 60,
  /** Feed for strategies that read the daily and 4-hour chart (SCI ICC): 1-hour bars, about 200 days. */
  hourly: { tfMs: 3_600_000, window: 4800, minBars: 1200 },
} as const

export interface Incident {
  t: number
  level: 'info' | 'warn' | 'error'
  msg: string
  /** True when the bot dealt with it on its own. */
  healed: boolean
}

export interface Lesson {
  t: number
  track?: string
  kind: 'bench' | 'restore' | 'context-off' | 'context-on' | 'retune' | 'guard'
  msg: string
}

export interface Track {
  id: string
  market: BotMarket
  strategy: StrategyId
  status: 'active' | 'benched'
  /** Trial track: shadow only, never restored to paper money automatically. */
  trial?: boolean
  /** A version improved in the research lab, run in shadow next to the plain track it came from. */
  candidate?: { key: string; label: string; note: string; base: string; addedAt: number }
  statusSince: number
  statusWhy: string
  /** One-year backtest at this market's costs: the evidence the track started with. */
  seed: { expR: number; n: number }
  params: Params
  sim: TrackState
  /** Last results in R, live and shadow alike, newest last. */
  recent: number[]
  /** Results by context, e.g. "session:asia", "vol:high", "side:long". */
  buckets: Record<string, number[]>
  benchedBuckets: Record<string, { since: number; why: string }>
  lossStreak: number
  cooldownUntil: number
  n: number
  wins: number
  sumR: number
  takenN: number
  takenPnl: number
  lastRetuneAt: number
}

export interface MarketFeed {
  source: SourceId | null
  lastBarT: number
  lastClose: number
  lastOkAt: number
  failures: number
}

export interface BotState {
  v: 1
  createdAt: number
  startEquity: number
  equity: number
  paused: boolean
  /** Each strategy has its own daily loss limit. `halted` is true once every strategy on paper money has hit its own. */
  day: { key: number; startEquity: number; halted: boolean; pnl?: Partial<Record<StrategyId, number>>; stopped?: StrategyId[] }
  /** Which one-time changes this state has had (see upgradePlan). */
  plan?: number
  tracks: Record<string, Track>
  markets: Record<BotMarket, MarketFeed>
  /** The 1-hour feed per market, fetched once an hour for strategies that run on hourly bars. */
  hourly?: Partial<Record<BotMarket, MarketFeed>>
  lastTickAt: number
  lastTickMs: number
  ticks: number
  incidents: Incident[]
  lessons: Lesson[]
  curve: { t: number; v: number }[]
}

export interface JournalEntry extends Trade {
  id: string
  track: string
  market: BotMarket
  strategy: StrategyId
  equityAfter: number
}

/** A lab-improved strategy version the research agent asks the bot to shadow. Stored at bot/candidates. */
export interface Candidate {
  /** Short unique name, letters, digits and dashes, e.g. "nq-pb-v1". A new version needs a new key. */
  key: string
  market: BotMarket
  strategy: StrategyId
  params: Params
  label: string
  note: string
}
export const MAX_CANDIDATES = 6

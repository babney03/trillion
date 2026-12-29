// The meme-coin paper bot: Solana tokens, simulated money, realistic fills.

export type MemeStrategyId = 'early' | 'momentum' | 'random'

/** A token as the scanner sees it: its most liquid pool against SOL or a dollar coin. */
export interface Candidate {
  mint: string
  pair: string
  symbol: string
  name: string
  dex: string
  priceUsd: number
  liqUsd: number
  fdv: number
  /** Minutes since the pool was created. */
  ageMin: number
  vol: { m5: number; h1: number; h24: number }
  txns: { m5: { buys: number; sells: number }; h1: { buys: number; sells: number } }
  chg: { m5: number; h1: number; h6: number; h24: number }
}

/** How far a token got in one cycle. */
export type Stage = 'scanned' | 'liquid' | 'shortlisted' | 'blocked' | 'passed' | 'bought'

/** One token on the radar: what the scanner saw, and how far it got. */
export interface BoardItem extends Candidate {
  stage: Stage
  /** Strategies that wanted it this cycle. */
  by?: MemeStrategyId[]
  /** Why the rug check said no. */
  blocked?: string[]
}

export interface RugVerdict {
  mint: string
  at: number
  ok: boolean
  score: number
  /** Why it was blocked, in plain words; empty when clean. */
  reasons: string[]
}

/** One 1-minute candle: start time in ms, open, high, low, close (USD). */
export type Candle = [t: number, o: number, h: number, l: number, c: number]

export interface Position {
  id: string
  strategy: MemeStrategyId
  mint: string
  pair: string
  symbol: string
  openedAt: number
  /** Market price when the order was sent. */
  signalPx: number
  /** What each token really cost, after impact, delay and fees. */
  entryPx: number
  qty: number
  /** Cash spent, fees included. */
  costUsd: number
  stopPx: number
  targetPx: number | null
  peakPx: number
  liqAtEntry: number
  /** Candles up to here (ms) have been checked against the exits. */
  checkedTo: number
  /** Ticks in a row the pool was missing from the feed. */
  missing: number
  lastPx: number
  lastLiq: number
  reason: string
}

export type ExitKind = 'stop' | 'target' | 'trail' | 'time' | 'liquidity' | 'gone'

export interface MemeTrade {
  id: string
  strategy: MemeStrategyId
  mint: string
  symbol: string
  openedAt: number
  closedAt: number
  entryPx: number
  exitPx: number
  costUsd: number
  proceedsUsd: number
  pnl: number
  /** Return on the cash put in, as a fraction. */
  pct: number
  /** Everything paid to get in and out: swap fees, network fees, price impact and delay. */
  frictionUsd: number
  exit: ExitKind
  reason: string
  exitReason: string
  /** For the trade's chart; missing on the first few trades, closed before these were kept. */
  pair?: string
  signalPx?: number
}

export interface Account {
  strategy: MemeStrategyId
  start: number
  cash: number
  positions: Position[]
  /** Equity over time, valued at what the positions would really sell for. */
  curve: { t: number; v: number }[]
}

export type Agent = 'scanner' | 'rug' | 'sizer' | 'executor' | 'logger' | 'equity'

export interface LogLine {
  t: number
  agent: Agent
  strategy?: MemeStrategyId
  symbol?: string
  msg: string
}

export interface TickSummary {
  at: number
  ms: number
  scanned: number
  passed: number
  checked: number
  blocked: number
  entered: number
  exited: number
  errors: string[]
}

export interface MemeState {
  v: 1
  startedAt: number
  lastTickAt: number
  ticks: number
  accounts: Record<MemeStrategyId, Account>
  /** Rug-check results by mint, reused for a few hours. */
  rug: Record<string, RugVerdict>
  /** No re-entry into a token for a while after leaving it: key strategy:mint. */
  cooldown: Record<string, number>
  totals: { scanned: number; checked: number; blocked: number; entered: number; exited: number; logged: number }
  last: TickSummary | null
  /** Every token read in the last cycle. */
  board?: BoardItem[]
  /** Holding SOL instead, for comparison. */
  sol: { start: number; now: number } | null
  /** Decisions: rug checks, sizing, buys and sells. Newest last. */
  log: LogLine[]
  /** The most recent line from each agent, including the routine ones kept out of the log. */
  latest: Partial<Record<Agent, LogLine>>
}

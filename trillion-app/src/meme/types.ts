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
  /** What the pool is priced in: SOL or a dollar coin. Missing on records from before 2027. */
  quote?: string
  hype?: Hype
}

/** Free signs of hype, from the same feed as the prices. Only recorded: no rule uses them. */
export interface Hype {
  /** What its X link points at: an account, a single post, something else, or nothing. */
  x: 'account' | 'post' | 'other' | null
  /** Website, X, Telegram and other links it lists. */
  links: number
  /** Paid promotion running on DexScreener now. */
  boosts: number
}

/** Everything the bot could see when it bought, kept with the trade so winners and losers can be compared later. */
export interface Seen extends Omit<Candidate, 'mint' | 'pair' | 'symbol' | 'name' | 'priceUsd'> {
  /** The rug check's risk score, 0 to 100. */
  rug: number
  /** The pool's fee when it bought, as a fraction. */
  fee: number
  sol: number | null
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
  seen?: Seen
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
  /** Missing on trades opened before 2027. */
  seen?: Seen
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
  /** Which rules are running and since when, so results under older ones are not mixed in. */
  rules?: { v: number; at: number }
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

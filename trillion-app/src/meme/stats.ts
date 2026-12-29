import { seeded } from './core'
import type { MemeStrategyId, MemeTrade } from './types'

export interface StrategyStats {
  n: number
  wins: number
  winRate: number
  /** Average return per trade on the cash put in, after every cost. */
  avgPct: number
  avgWin: number
  avgLoss: number
  /** Gross wins over gross losses, in dollars. */
  profitFactor: number
  pnl: number
  friction: number
  rugs: number
  /** 90% range for the true average return per trade, from resampling the trades. */
  ci: [number, number]
  maxDrawdown: number
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

/** Bootstrap the mean: 90% interval, deterministic so the screen does not flicker. */
export function meanInterval(xs: number[], draws = 2000, seed = 7): [number, number] {
  if (xs.length < 2) return [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY]
  const r = seeded(seed)
  const ms: number[] = []
  for (let d = 0; d < draws; d++) {
    let sum = 0
    for (let i = 0; i < xs.length; i++) sum += xs[Math.floor(r() * xs.length)]
    ms.push(sum / xs.length)
  }
  ms.sort((a, b) => a - b)
  return [ms[Math.floor(draws * 0.05)], ms[Math.floor(draws * 0.95)]]
}

export function maxDrawdown(curve: { v: number }[]): number {
  let peak = 0
  let dd = 0
  for (const { v } of curve) {
    peak = Math.max(peak, v)
    if (peak > 0) dd = Math.max(dd, 1 - v / peak)
  }
  return dd
}

export function statsFor(trades: MemeTrade[], curve: { v: number }[] = []): StrategyStats {
  const pcts = trades.map((t) => t.pct)
  const wins = trades.filter((t) => t.pnl > 0)
  const losses = trades.filter((t) => t.pnl <= 0)
  const gw = wins.reduce((a, t) => a + t.pnl, 0)
  const gl = -losses.reduce((a, t) => a + t.pnl, 0)
  return {
    n: trades.length,
    wins: wins.length,
    winRate: trades.length ? wins.length / trades.length : 0,
    avgPct: mean(pcts),
    avgWin: mean(wins.map((t) => t.pct)),
    avgLoss: mean(losses.map((t) => t.pct)),
    profitFactor: gl > 0 ? gw / gl : gw > 0 ? Number.POSITIVE_INFINITY : 0,
    pnl: trades.reduce((a, t) => a + t.pnl, 0),
    friction: trades.reduce((a, t) => a + t.frictionUsd, 0),
    rugs: trades.filter((t) => t.exit === 'gone' || t.exit === 'liquidity').length,
    ci: meanInterval(pcts),
    maxDrawdown: maxDrawdown(curve),
  }
}

/** Trades needed before the answer means anything; meme returns are wild, so it is a lot. */
export const ENOUGH = 100

export type Verdict = { tone: 'idle' | 'bad' | 'warn' | 'ok'; head: string; line: string }

/**
 * The honest answer to "is it profitable?". Profitable means the whole 90% range of the average trade is above
 * zero after costs, over enough trades, and it beats buying at random with the same exits.
 */
export function verdictFor(id: MemeStrategyId, st: StrategyStats, own: MemeTrade[], baseline: MemeTrade[] | null): Verdict {
  if (st.n < 30) return { tone: 'idle', head: 'Too early to tell', line: `${st.n} of ${ENOUGH} trades. Any result before about 30 is noise.` }
  const [lo, hi] = st.ci
  if (hi < 0) return { tone: 'bad', head: 'Losing money', line: `Even the best case for the average trade is ${(hi * 100).toFixed(1)}% after costs.` }
  if (lo <= 0) return { tone: 'warn', head: 'No proven edge yet', line: `The average trade is somewhere between ${(lo * 100).toFixed(1)}% and +${(hi * 100).toFixed(1)}%: it could still be zero or worse.` }
  if (id !== 'random' && baseline && baseline.length >= 30) {
    const diff = diffInterval(own.map((t) => t.pct), baseline.map((t) => t.pct))
    if (diff[0] <= 0) return { tone: 'warn', head: 'Profitable, but so is random', line: 'The market was rising: random buys with the same exits did about as well, so the signal is not proven.' }
  }
  if (st.n < ENOUGH) return { tone: 'ok', head: 'Promising so far', line: `Positive after costs over ${st.n} trades. Wait for ${ENOUGH} before trusting it.` }
  return { tone: 'ok', head: 'Profitable on paper', line: `Positive after costs over ${st.n} trades and better than random. Live fills will still be worse than paper.` }
}

/** 90% range for (average of a) minus (average of b), resampling both sides. */
export function diffInterval(a: number[], b: number[], draws = 2000, seed = 11): [number, number] {
  if (a.length < 2 || b.length < 2) return [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY]
  const r = seeded(seed)
  const pick = (xs: number[]) => {
    let sum = 0
    for (let i = 0; i < xs.length; i++) sum += xs[Math.floor(r() * xs.length)]
    return sum / xs.length
  }
  const ds: number[] = []
  for (let d = 0; d < draws; d++) ds.push(pick(a) - pick(b))
  ds.sort((x, y) => x - y)
  return [ds[Math.floor(draws * 0.05)], ds[Math.floor(draws * 0.95)]]
}

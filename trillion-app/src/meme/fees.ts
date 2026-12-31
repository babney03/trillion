import { COSTS } from './sim'

/**
 * What each pool really charges per swap. pump.fun coins pay on a scale that falls as the coin grows, so the small
 * coins this bot trades pay about 1% a side, not the 0.3% of an ordinary pool.
 * Tables: https://pump.fun/docs/fees, read 2026-12-31. Each row is [market value below, fee].
 */
export const PUMP_SOL: [number, number][] = [
  [420, 0.0125], [1470, 0.012], [2460, 0.0115], [3440, 0.011], [4420, 0.0105], [9820, 0.01], [14740, 0.0095], [19650, 0.009], [24560, 0.0085],
  [29470, 0.008], [34380, 0.0075], [39300, 0.007], [44210, 0.0065], [49120, 0.006], [54030, 0.0055], [58940, 0.00525], [63860, 0.005],
  [68770, 0.00475], [73681, 0.0045], [78590, 0.00425], [83500, 0.004], [88400, 0.00375], [93330, 0.0035], [98240, 0.00325], [Infinity, 0.003],
]
export const PUMP_USDC: [number, number][] = [
  [59e3, 0.0125], [300e3, 0.012], [500e3, 0.0115], [700e3, 0.011], [900e3, 0.0105], [2e6, 0.01], [3e6, 0.0095], [4e6, 0.009], [5e6, 0.0085],
  [6e6, 0.008], [7e6, 0.0075], [8e6, 0.007], [9e6, 0.0065], [10e6, 0.006], [11e6, 0.0055], [12e6, 0.0053], [13e6, 0.005], [14e6, 0.0048],
  [15e6, 0.0045], [16e6, 0.0043], [17e6, 0.004], [18e6, 0.0038], [19e6, 0.0035], [20e6, 0.0033], [Infinity, 0.003],
]
/** Before a coin leaves pump.fun's launch curve. */
const CURVE = 0.0125
/** pump.fun works out market value as the price times this many tokens. */
const SUPPLY = 1e9

export interface Pool {
  mint: string
  /** Missing on positions opened before fees were tracked: they keep the flat fee they were bought with. */
  dex?: string
  quote?: string
}

/** The pool's fee for one swap at this price, as a fraction. */
export function swapFee(p: Pool, px: number, solUsd: number | null | undefined): number {
  if (p.dex === 'pumpfun') return CURVE
  // Only pump.fun's own coins pay the scale; any other coin in a PumpSwap pool pays the ordinary fee.
  if (p.dex !== 'pumpswap' || !p.mint.endsWith('pump')) return COSTS.swapFee
  const usd = px * SUPPLY
  const inSol = !p.quote || p.quote === 'SOL' || p.quote === 'WSOL'
  // No SOL price to size the coin with: charge what a small coin pays rather than flatter the result.
  if (inSol && !(solUsd && solUsd > 0)) return PUMP_SOL[1][1]
  const [table, value] = inSol ? [PUMP_SOL, usd / solUsd!] : [PUMP_USDC, usd]
  return table.find(([below]) => value < below)![1]
}

/** Every cost of a swap in this pool, ready for buyFill and sellFill. */
export const costsFor = (p: Pool, px: number, solUsd: number | null | undefined) => ({ ...COSTS, swapFee: swapFee(p, px, solUsd) })

import type { Candle, ExitKind, Position } from './types'

/**
 * What a real swap on a Solana meme pool costs. Paper results without these look far better than live trading.
 * - swapFee: the pool's fee on each side (Raydium and PumpSwap charge 0.25%, Meteora often more).
 * - delay: the price moves against you between the signal and the swap landing, and bots sandwich market orders.
 * - networkUsd: base plus priority fee for each swap.
 * - maxPoolShare: never trade more than this share of the pool, or impact alone eats the trade.
 */
export const COSTS = { swapFee: 0.003, delay: 0.01, networkUsd: 0.25, maxPoolShare: 0.01 }

/** Constant-product price impact of trading `usd` into a pool holding `liqUsd` in total (half each side). */
export const impact = (usd: number, liqUsd: number) => (liqUsd > 0 ? usd / (liqUsd / 2 + usd) : 1)

/** Buy with `usd` cash: how many tokens arrive and the real price paid per token. */
export function buyFill(px: number, usd: number, liqUsd: number, c = COSTS): { qty: number; entryPx: number } {
  const spend = Math.max(0, usd - c.networkUsd) * (1 - c.swapFee)
  const qty = (spend / (px * (1 + c.delay))) * (1 - impact(spend, liqUsd))
  return { qty, entryPx: qty > 0 ? usd / qty : Infinity }
}

/** Sell `qty` tokens: the cash that arrives. A drained pool returns almost nothing, as it would live. */
export function sellFill(px: number, qty: number, liqUsd: number, c = COSTS): number {
  const gross = qty * px * (1 - c.delay)
  return Math.max(0, gross * (1 - impact(gross, liqUsd)) * (1 - c.swapFee) - c.networkUsd)
}

export interface ExitRule {
  stop: number
  target: number | null
  /** Trailing stop distance from the peak, armed once the price is `trailArm` above entry. */
  trail: number | null
  trailArm: number
  maxHoldMin: number
}

export interface ExitHit {
  kind: ExitKind
  px: number
  t: number
  why: string
}

const pct = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`

/**
 * Walk 1-minute candles since the last check and find the first exit, assuming the worst inside each candle:
 * the low is reached before the high, a gap through the stop fills at the open, and the peak only moves the
 * trailing stop after that candle has been checked.
 */
export function walkExits(p: Position, candles: Candle[], rule: ExitRule, now: number): { hit: ExitHit | null; peakPx: number; stopPx: number; checkedTo: number } {
  let peak = p.peakPx
  let stop = p.stopPx
  let checkedTo = p.checkedTo
  const ref = p.signalPx
  for (const [t, o, h, l, c] of candles) {
    if (t < checkedTo || t + 60_000 > now) continue
    const trailing = stop > ref * (1 - rule.stop) + 1e-12
    if (o <= stop) return { hit: { kind: trailing ? 'trail' : 'stop', px: o, t, why: `${trailing ? 'Trailing stop' : 'Stop'}: gapped through to ${pct(o / ref - 1)}` }, peakPx: peak, stopPx: stop, checkedTo: t + 60_000 }
    if (l <= stop) return { hit: { kind: trailing ? 'trail' : 'stop', px: stop, t, why: trailing ? `Trailing stop: gave back ${(rule.trail! * 100).toFixed(0)}% from the ${pct(peak / ref - 1)} peak` : `Stop: down ${((1 - stop / ref) * 100).toFixed(0)}%` }, peakPx: peak, stopPx: stop, checkedTo: t + 60_000 }
    if (rule.target !== null) {
      const tgt = ref * (1 + rule.target)
      if (h >= tgt) return { hit: { kind: 'target', px: Math.max(tgt, o), t, why: `Target: up ${(rule.target * 100).toFixed(0)}%` }, peakPx: Math.max(peak, h), stopPx: stop, checkedTo: t + 60_000 }
    }
    if (t + 60_000 - p.openedAt >= rule.maxHoldMin * 60_000) return { hit: { kind: 'time', px: c, t, why: `Time: ${rule.maxHoldMin < 90 ? `${rule.maxHoldMin} min` : `${Math.round(rule.maxHoldMin / 60)}h`} without a result, out at ${pct(c / ref - 1)}` }, peakPx: peak, stopPx: stop, checkedTo: t + 60_000 }
    peak = Math.max(peak, h)
    if (rule.trail !== null && peak >= ref * (1 + rule.trailArm)) stop = Math.max(stop, peak * (1 - rule.trail))
    checkedTo = t + 60_000
  }
  return { hit: null, peakPx: peak, stopPx: stop, checkedTo }
}

/**
 * Charts for journal trades: which price feed to draw a trade on, which bar size and time window to
 * fetch, and how far to move the feed's prices so they line up with the fills. Pure functions only.
 *
 * Prices come from Hyperliquid's perpetuals (Nasdaq 100, S&P 500, gold, oil, bitcoin). They follow the
 * same market as the futures and CFDs but sit a little off them (futures carry a premium, a broker's CFD
 * its own spread), so the chart is moved by the gap measured at the fills.
 */
import type { MarketId } from '../data/candles'
import type { Candle } from '../engine/types'
import { tradeMs } from './eval'
import { futuresRoot } from './imports'
import type { JTrade } from './model'
import { entryMs, exitMs } from './plan'

/** Futures roots (minis and micros) and their perp. */
const FUTURES: Record<string, MarketId> = { NQ: 'NAS100', MNQ: 'NAS100', ES: 'SP500', MES: 'SP500', GC: 'GOLD', MGC: 'GOLD', CL: 'OIL', MCL: 'OIL', QM: 'OIL', BTC: 'BTC', MBT: 'BTC' }
/** Broker CFD and spot names, as TradeLocker and others write them. */
const CFDS: Record<string, MarketId> = {
  XAUUSD: 'GOLD', GOLD: 'GOLD',
  NAS100: 'NAS100', US100: 'NAS100', USTEC: 'NAS100', NDX: 'NAS100', NQ100: 'NAS100',
  SPX500: 'SP500', US500: 'SP500', SPX: 'SP500', SP500: 'SP500',
  USOIL: 'OIL', WTI: 'OIL', XTIUSD: 'OIL', OIL: 'OIL',
  BTCUSD: 'BTC', BTCUSDT: 'BTC', BTC: 'BTC',
}

/** The perp a journal market is drawn on, or null when Trillion has no prices for it. */
export function chartMarket(market: string): MarketId | null {
  const base = market.trim().toUpperCase().split(/[.\s:]/)[0].replace(/[^A-Z0-9]/g, '')
  return CFDS[base] ?? FUTURES[futuresRoot(base)] ?? null
}

/** Bar sizes to try, finest first. */
export const CHART_TFS: [string, number][] = [
  ['1m', 60_000],
  ['5m', 300_000],
  ['15m', 900_000],
  ['1h', 3_600_000],
  ['4h', 14_400_000],
]
/** Hyperliquid serves about the latest 5,000 bars of each size. */
const SOURCE_BARS = 5000
/** The most bars the trade itself may span: finer than this is too many to fetch and see. */
const MAX_TRADE_BARS = 150
const BARS_BEFORE = 60
const BARS_AFTER = 30

export interface ChartWindow {
  interval: string
  tfMs: number
  start: number
  end: number
  /** Entry and exit moments, when the trade has times. */
  entry: number | null
  exit: number | null
}

export type ChartPlan = ChartWindow | { problem: 'market' | 'old' | 'future' }

/**
 * The bars to fetch for a trade: the finest size that shows the whole trade with some room either side
 * and that the source still keeps. A trade with no time of day shows its whole day.
 */
export function chartWindow(t: JTrade, tz: string, now: number): ChartPlan {
  if (!chartMarket(t.market)) return { problem: 'market' }
  const entry = entryMs(t, tz)
  const exit = exitMs(t, tz)
  const from = entry ?? tradeMs({ date: t.date, time: '00:00' }, tz)
  const to = entry === null ? from + 86_400_000 : (exit ?? entry)
  if (from > now) return { problem: 'future' }
  for (const [interval, tf] of CHART_TFS) {
    if ((to - from) / tf > MAX_TRADE_BARS) continue
    const pad = entry === null ? 0 : 1
    const start = Math.floor(from / tf) * tf - pad * BARS_BEFORE * tf
    const end = Math.min(now, Math.ceil(to / tf) * tf + pad * BARS_AFTER * tf)
    if (now - start > (SOURCE_BARS - 20) * tf) continue
    return { interval, tfMs: tf, start, end, entry, exit }
  }
  return { problem: 'old' }
}

const barAt = (candles: Candle[], tfMs: number, t: number) => candles.find((b) => b.t <= t && t < b.t + tfMs)

/**
 * How far to move the feed's prices so they line up with your fills. Nothing when every fill already lies
 * inside its bar; otherwise the average gap between each fill and its bar's middle, to the cent.
 */
export function fillOffset(candles: Candle[], tfMs: number, fills: { t: number | null; price: number | undefined }[]): number {
  const pairs = fills.flatMap((f) => {
    if (f.t === null || f.price === undefined) return []
    const b = barAt(candles, tfMs, f.t)
    return b ? [{ b, price: f.price }] : []
  })
  if (!pairs.length || pairs.every(({ b, price }) => price >= b.l && price <= b.h)) return 0
  const gap = pairs.reduce((a, { b, price }) => a + (price - (b.h + b.l) / 2), 0) / pairs.length
  return Math.round(gap * 100) / 100
}

/** The feed's bars moved by an offset. */
export const shifted = (candles: Candle[], by: number): Candle[] => (by ? candles.map((b) => ({ ...b, o: b.o + by, h: b.h + by, l: b.l + by, c: b.c + by })) : candles)

/** Start of the bar a moment falls in, for placing the entry and exit marks. */
export function barStart(candles: Candle[], tfMs: number, t: number | null): number | null {
  if (t === null) return null
  return barAt(candles, tfMs, t)?.t ?? null
}

/** Minutes held, when both times are known. */
export function heldMin(t: JTrade, tz: string): number | null {
  const a = entryMs(t, tz)
  const b = exitMs(t, tz)
  return a !== null && b !== null ? Math.round((b - a) / 60_000) : null
}

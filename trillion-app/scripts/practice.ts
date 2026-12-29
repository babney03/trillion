/**
 * Play strategies on made-up markets that behave like the market does now (see src/engine/synth.ts).
 * Prints JSON: every trade, with the chart it came from.
 *   npx tsx scripts/practice.ts <candles.json> <GOLD|SP500|NAS100|BTC|OIL> [charts=100] [firstSeed=1] [hours=6] [flip=0] [futures=0]
 * <candles.json>: real 5-minute bars, [{t,o,h,l,c,v}], ideally six months or more.
 * futures=1 charges every strategy real micro futures costs (Trillion Liquidity always pays those).
 */
import { readFileSync } from 'node:fs'
import { cfgFor } from '../src/bot/core'
import { MICROS, type BotMarket } from '../src/bot/types'
import { simulate } from '../src/engine/sim'
import { STRATEGIES, type StrategyId } from '../src/engine/strategies'
import { dayInfo, makeMarket, makeSource, similarDays } from '../src/engine/synth'
import { withCosts, type Candle } from '../src/engine/types'

const [file, market, charts = '100', first = '1', hours = '6', flip = '0', futures = '0'] = process.argv.slice(2)
const WARM = 11, DAYS = 60
const real: Candle[] = JSON.parse(readFileSync(file, 'utf8'))
const pool = similarDays(dayInfo(real))
const src = makeSource(real, pool)
const trades: { chart: number; s: StrategyId; r: number; day: number; reason: string }[] = []
for (let k = Number(first); k < Number(first) + Number(charts); k++) {
  const c = makeMarket(src, WARM + DAYS, k, { hours: Number(hours), flip: flip === '1' })
  for (const s of ['liquidity', 'liqvol', 'pb'] as const) {
    const def = STRATEGIES[s]
    const res = simulate(c, def.prepare(c, def.defaults, 300_000), { ...cfgFor(market as BotMarket, s), ...(futures === '1' && MICROS[market as BotMarket] ? withCosts(MICROS[market as BotMarket]!) : {}) }, { from: WARM * 288 })
    for (const t of res.trades) if (t.reason !== 'end') trades.push({ chart: k, s, r: Math.round(t.r * 1e4) / 1e4, day: Math.floor((t.entryT - c[0].t) / 86_400_000) - WARM, reason: t.reason })
  }
}
console.log(JSON.stringify({ market, charts: Number(charts), first: Number(first), hours: Number(hours), flip: flip === '1', futures: futures === '1', days: DAYS, pool, trades }))

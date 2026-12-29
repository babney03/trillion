/**
 * What each strategy's study bot runs: its live winners against its live losers, checked on older trades.
 *   npx tsx scripts/study.ts <liquidity|scalper> <dir> [--idea "volume>=1,vol>=1.25"] [--since 2026-12-30]
 * <dir> holds state.json and journal.json (the bot/state and bot/journal blobs); price history is kept there.
 * Facts an idea may use: see FACTS in src/engine/study.ts, plus short, asia, london, newyork, late (>=1 is yes, <1 is no).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cfgFor } from '../src/bot/core'
import { FUTURES_SHUT, microOf, type BotMarket, type BotState, type JournalEntry } from '../src/bot/types'
import { binanceCandles, MARKETS, mexcCandles, sanitize } from '../src/data/candles'
import { futuresClosed } from '../src/data/holidays'
import { simulate } from '../src/engine/sim'
import { STRATEGIES, type StrategyId } from '../src/engine/strategies'
import { group, parseIdea, splits, studyTrades, type Studied } from '../src/engine/study'
import type { Candle } from '../src/engine/types'

const [strategy, dir, ...rest] = process.argv.slice(2) as [StrategyId, string, ...string[]]
const opt = (k: string) => (rest.includes(k) ? rest[rest.indexOf(k) + 1] : undefined)
const def = STRATEGIES[strategy]
if (!def || !dir) throw new Error('usage: study.ts <strategy> <dir> [--idea "..."] [--since YYYY-MM-DD]')
const M5 = 300_000, DAY = 86_400_000
const state: BotState = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'))
const journal: JournalEntry[] = JSON.parse(readFileSync(join(dir, 'journal.json'), 'utf8'))
const now = Math.floor(Date.now() / DAY) * DAY
/** The bot's first trading day: older trades had no part in the live results. */
const launch = Math.floor(state.createdAt / DAY) * DAY
mkdirSync(join(dir, 'prices'), { recursive: true })

async function load(name: string, get: () => Promise<Candle[]>): Promise<Candle[]> {
  const f = join(dir, 'prices', `${name}-${new Date(now).toISOString().slice(0, 10)}.json`)
  if (!existsSync(f)) writeFileSync(f, JSON.stringify(sanitize(await get(), M5).candles))
  return JSON.parse(readFileSync(f, 'utf8'))
}
const r2 = (x: number) => (x >= 0 ? '+' : '') + x.toFixed(2)
const line = (t: { r: number }[]) => { const g = group(t); return g.n ? `${g.n} trades, ${Math.round(g.won * 100)}% won, ${r2(g.avg)}R average (±${g.se.toFixed(2)}), ${r2(g.avg * g.n)}R total` : 'no trades' }

// Live trades, with facts from a feed close to the bot's own.
const every = journal.filter((j) => j.strategy === strategy && !j.track.includes('@'))
const mine = every.filter((j) => j.note !== FUTURES_SHUT)
const live: (Studied & { market: BotMarket })[] = []
for (const market of [...new Set(mine.map((j) => j.market))]) {
  const from = launch - 15 * DAY, mexc = { GOLD: 'XAU_USDT', SP500: 'SPX500_USDT', NAS100: 'NAS100_USDT', OIL: MARKETS.OIL.mexc!, BTC: '' }[market]
  const c = await load(`live-${market}`, () => (market === 'BTC' ? binanceCandles('BTCUSDT', '5m', from) : mexcCandles(mexc, '5m', from)))
  const src = mine.filter((j) => j.market === market)
  for (const t of studyTrades(c, src)) live.push({ ...t, market })
}
console.log(`# ${def.name}: ${live.length} live trades studied of ${mine.length}`)
console.log(`All: ${line(mine)}\nPaper money: ${line(mine.filter((j) => j.taken))}\nSkipped by a safety rule: ${line(mine.filter((j) => !j.taken && j.note !== 'strategy benched'))}`)
for (const market of new Set(mine.map((j) => j.market))) console.log(`${market}: ${line(mine.filter((j) => j.market === market))}`)
if (every.length > mine.length) console.log(`Left out everywhere, taken in shadow while the futures were shut: ${line(every.filter((j) => j.note === FUTURES_SHUT))}`)
console.log(`Last 7 days: ${line(mine.filter((j) => j.exitT > Date.now() - 7 * DAY))}`)

// Two years of the same rules, with the settings the bot uses now, ending the day before it started.
const past: (Studied & { market: string })[] = []
const SIX = ['PAXGUSDT', 'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT'], old = (sym: string) => load(sym, () => binanceCandles(sym, '5m', launch - 730 * DAY, launch))
await Promise.all(SIX.map(old)) // download together; later reads come from disk
for (const sym of SIX) {
  const market: BotMarket = sym === 'PAXGUSDT' ? 'GOLD' : 'BTC'
  const c = await old(sym)
  const p = { ...def.defaults, ...state.tracks[`${market}:${strategy}`]?.params }
  const t = simulate(c, def.prepare(c, p, M5), cfgFor(market, strategy), { from: Math.max(def.warmup, 10 * 288 + 1) }).trades
  for (const x of studyTrades(c, t.filter((x) => x.reason !== 'end' && x.entryT < launch && !(microOf(market, strategy) && futuresClosed(x.entryT))))) past.push({ ...x, market: sym.slice(0, -4) })
}
console.log(`\n## Same rules in the two years before the bot started\nSix markets: ${line(past)}`)
for (const m of new Set(past.map((t) => t.market))) console.log(`${m}: ${line(past.filter((t) => t.market === m))}`)

const show = (title: string, l: Studied[], p: Studied[]) => {
  console.log(`\n## ${title}\n| | Fact | Cut | Live, less | Live, more | Past, less | Past, more |\n|---|---|---|---|---|---|---|`)
  const cell = (g: { n: number; avg: number }) => `${r2(g.avg)}R (${g.n})`
  for (const s of splits(l, p)) console.log(`| ${s.holds ? 'HOLDS' : 'luck?'} | ${s.name}: ${s.about} | ${s.cut?.toFixed(2) ?? ''} | ${s.live.map(cell).join(' | ')} | ${s.past.map(cell).join(' | ')} |`)
}
show('Winners against losers, all markets', live, past)
show('Winners against losers, gold only', live.filter((t) => t.market === 'GOLD'), past.filter((t) => t.market === 'PAXG'))
for (const [name, all] of [['Live', live], ['Past', past]] as const) {
  const lost = all.filter((t) => t.r < -0.5)
  if (lost.length) console.log(`\n${name} losers that were first ahead by: ${[0.5, 1, 1.5, 2].map((b) => `${b}R ${Math.round((100 * lost.filter((t) => t.best >= b).length) / lost.length)}%`).join(', ')}`)
}

const text = opt('--idea')
if (text) {
  const ok = parseIdea(text), since = opt('--since') ? Date.parse(opt('--since')!) : now
  const kept = past.filter(ok).sort((a, b) => a.entryT - b.entryT), h = kept.length >> 1, fresh = live.filter((t) => t.entryT >= since)
  console.log(`\n## Idea: ${text}\nPast, kept: ${line(kept)}\nPast, dropped: ${line(past.filter((t) => !ok(t)))}\nPast halves: ${line(kept.slice(0, h))} / ${line(kept.slice(h))}`)
  for (const m of new Set(past.map((t) => t.market))) console.log(`${m} kept: ${line(kept.filter((t) => t.market === m))}`)
  console.log(`Live since ${new Date(since).toISOString().slice(0, 10)} (the only fair live score), kept: ${line(fresh.filter(ok))}; dropped: ${line(fresh.filter((t) => !ok(t)))}`)
}

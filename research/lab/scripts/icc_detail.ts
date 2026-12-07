import { readFileSync, readdirSync } from 'node:fs'
import { simulate } from '../src/engine/sim'
import { STRATEGIES } from '../src/engine/strategies'
import { withCosts } from '../src/engine/types'
const cache = process.argv[2]
const RATE = Number(process.argv[3]) / 100 / 365 / 24 // annual % -> per hour
const def = STRATEGIES.liquidity
const P = { ...def.defaults, icc: 1, iccTarget: 1, minRR: 1, iccHi: 86_400_000, iccLo: 14_400_000 }
let all: { r: number; adj: number; h: number; stop: number; win: boolean; mk: string; t: number }[] = []
for (const [sym, preset] of [['BTCUSDT', 'perp'], ['PAXGUSDT', 'futures'], ['ETHUSDT', 'perp'], ['SOLUSDT', 'perp'], ['BNBUSDT', 'perp'], ['XRPUSDT', 'perp']] as const) {
  const f = readdirSync(cache).filter((x) => x.startsWith(`${sym}-730d-`)).sort().pop()!
  const c = JSON.parse(readFileSync(`${cache}/${f}`, 'utf8'))
  const tr = simulate(c, def.prepare(c, P, 300_000), { ...withCosts(preset), riskPct: 0.01, maxHoldBars: 8640, maxCostR: 0.25 }, { from: def.warmup }).trades.filter((t) => t.reason !== 'end')
  for (const t of tr) {
    const hours = (t.exitT - t.entryT) / 3_600_000
    const stopPct = Math.abs(t.entry - t.stop) / t.entry
    // financing: annual rate (argv[3], e.g. 11 or 22) charged per hour on position value, expressed in R
    const fin = (hours * RATE) / stopPct
    all.push({ r: t.r, adj: t.r - fin, h: hours, stop: stopPct * 100, win: t.r > 0, mk: sym.replace('USDT', ''), t: t.entryT })
  }
}
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] }
console.log('trades', all.length, '| win rate', (100 * all.filter((x) => x.win).length / all.length).toFixed(0) + '%', '| avg R', avg(all.map((x) => x.r)).toFixed(3), '| after financing', avg(all.map((x) => x.adj)).toFixed(3))
console.log('hold hours: median', med(all.map((x) => x.h)).toFixed(0), 'avg', avg(all.map((x) => x.h)).toFixed(0), '| stop distance %: median', med(all.map((x) => x.stop)).toFixed(2), 'avg', avg(all.map((x) => x.stop)).toFixed(2))
console.log('avg win R', avg(all.filter((x) => x.win).map((x) => x.r)).toFixed(2), '| avg loss R', avg(all.filter((x) => !x.win).map((x) => x.r)).toFixed(2))
for (const mk of ['BTC', 'PAXG', 'ETH', 'SOL', 'BNB', 'XRP']) { const xs = all.filter((x) => x.mk === mk); console.log(mk.padEnd(5), xs.length, 'avgR', avg(xs.map((x) => x.r)).toFixed(2), 'after financing', avg(xs.map((x) => x.adj)).toFixed(2)) }
// stability: by quarter
const q = new Map<string, number[]>()
for (const x of all) { const d = new Date(x.t); const k = `${d.getUTCFullYear()}Q${Math.floor(d.getUTCMonth() / 3) + 1}`; q.set(k, [...(q.get(k) ?? []), x.adj]) }
console.log('by quarter (after financing):', [...q.entries()].sort().map(([k, v]) => `${k} ${v.length}:${avg(v) >= 0 ? '+' : ''}${avg(v).toFixed(2)}`).join('  '))
// dependence on biggest winners
const sorted = [...all].sort((a, b) => b.adj - a.adj)
console.log('without the 5 best trades: avg', avg(sorted.slice(5).map((x) => x.adj)).toFixed(3))

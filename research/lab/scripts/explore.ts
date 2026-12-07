import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { binanceCandles, sanitize } from '../src/data/candles'
import { atr } from '../src/engine/indicators'
import { simulate } from '../src/engine/sim'
import { STRATEGIES } from '../src/engine/strategies'
import { contextFn } from '../src/engine/context'
import { withCosts, type Candle, type Params, type SimCfg, type Trade } from '../src/engine/types'

const cache = process.argv[2]
const mode = process.argv[3] ?? 'features'
const DAYS = 730
const now = Math.floor(Date.now() / 86_400_000) * 86_400_000
const def = STRATEGIES.liquidity
async function load(sym: string): Promise<Candle[]> {
  const f = join(cache, `${sym}-${DAYS}d-${now}.json`)
  if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8'))
  const c = sanitize(await binanceCandles(sym, '5m', now - DAYS * 86_400_000, now), 300_000).candles
  writeFileSync(f, JSON.stringify(c))
  return c
}
const MARKETS: [string, string, 'perp' | 'futures'][] = (process.argv[4] ?? 'BTCUSDT:perp,PAXGUSDT:futures').split(',').map((x) => { const [s, c] = x.split(':'); return [s.replace('USDT', ''), s, c as 'perp' | 'futures'] })
const data: Record<string, Candle[]> = {}
for (const [name, sym] of MARKETS) data[name] = await load(sym)
const cfgOf = (preset: 'perp' | 'futures', extra: Partial<SimCfg> = {}): SimCfg => ({ ...withCosts(preset), riskPct: 0.01, ...extra })
const PARTNER: Record<string, string> = { BTC: 'ETH', ETH: 'BTC', SOL: 'ETH', BNB: 'BTC', XRP: 'BTC' }
const run = (name: string, preset: 'perp' | 'futures', p: Params = {}, extra: Partial<SimCfg> = {}) => {
  const c = data[name]
  ;(globalThis as any).__partner = p.smt ? data[PARTNER[name]] : undefined
  return simulate(c, def.prepare(c, { ...def.defaults, ...p }, 300_000), cfgOf(preset, extra), { from: def.warmup, ctx: contextFn(c) }).trades.filter((t) => t.reason !== 'end')
}
const mid = (name: string) => data[name][Math.floor((data[name].length + def.warmup) / 2)].t
const st = (ts: Trade[]) => { const n = ts.length; const sum = ts.reduce((a, t) => a + t.r, 0); return { n, exp: n ? sum / n : 0, sum } }
const cell = (ts: Trade[]) => { const s = st(ts); return `${String(s.n).padStart(3)} ${(s.exp >= 0 ? '+' : '') + s.exp.toFixed(2)}`.padEnd(10) }
const cells = (name: string, ts: Trade[]) => { const m = mid(name); return [ts.filter((t) => t.entryT < m), ts.filter((t) => t.entryT >= m)] }
/** Max drawdown in R of the trade sequence. */
const ddR = (ts: Trade[]) => { let eq = 0, pk = 0, dd = 0; for (const t of ts) { eq += t.r; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq) } return dd }

if (mode === 'features') {
  const all: Record<string, { t: Trade; f: Record<string, string> }[]> = {}
  for (const [name, , preset] of MARKETS) {
    const c = data[name]
    const a = atr(c)
    const idx = new Map(c.map((b, i) => [b.t, i]))
    all[name] = run(name, preset).map((t) => {
      const i0 = idx.get(t.entryT)!, i1 = idx.get(t.exitT)!
      const d = t.side === 'long' ? 1 : -1
      const risk = Math.abs(t.entry - t.stop)
      let mfe = 0
      for (let i = i0; i <= i1; i++) mfe = Math.max(mfe, d === 1 ? (c[i].h - t.entry) / risk : (t.entry - c[i].l) / risk)
      const stopAtr = risk / a[i0]
      return { t, f: {
        source: t.setup.split(':')[1], session: t.ctx!.session, side: t.side, vol: t.ctx!.vol,
        stopAtr: stopAtr < 1 ? '<1 ATR' : stopAtr < 2 ? '1-2 ATR' : '>2 ATR',
        exit: t.reason,
        reached: t.reason === 'target' ? 'won' : mfe >= 1.5 ? 'lost after +1.5R' : mfe >= 1 ? 'lost after +1R' : mfe >= 0.5 ? 'lost after +0.5R' : 'lost, never +0.5R',
        hold: t.bars <= 6 ? '<=30m' : t.bars <= 24 ? '30m-2h' : t.bars <= 60 ? '2-5h' : '>5h',
      } }
    })
  }
  const names = MARKETS.map((m) => m[0])
  console.log('bucket'.padEnd(34) + names.flatMap((n) => [`${n} y1`, `${n} y2`]).map((x) => x.padEnd(10)).join(' ') + ' | ALL')
  for (const key of ['source', 'session', 'side', 'vol', 'stopAtr', 'exit', 'reached', 'hold']) {
    const vals = [...new Set(names.flatMap((n) => all[n].map((x) => x.f[key])))].sort()
    for (const v of vals) {
      const parts = names.flatMap((n) => cells(n, all[n].filter((x) => x.f[key] === v).map((x) => x.t)))
      console.log(`${key}=${v}`.padEnd(34) + parts.map(cell).join(' ') + ' | ' + cell(names.flatMap((n) => all[n].filter((x) => x.f[key] === v).map((x) => x.t))))
    }
  }
  console.log('TOTAL'.padEnd(34) + names.flatMap((n) => cells(n, all[n].map((x) => x.t))).map(cell).join(' ') + ' | ' + cell(names.flatMap((n) => all[n].map((x) => x.t))))
} else {
  const variants: [string, Params, Partial<SimCfg>][] = JSON.parse(process.argv[5] ?? '[]')
  const names = MARKETS.map((m) => m[0])
  console.log('variant'.padEnd(30) + names.flatMap((n) => [`${n} y1`, `${n} y2`]).map((x) => x.padEnd(10)).join(' ') + ' | ALL n exp   sumR  ddR  better-cells')
  let base: number[] = []
  for (const [label, p, extra] of variants) {
    const per = MARKETS.map(([name, , preset]) => ({ name, ts: run(name, preset, p, extra) }))
    const parts = per.flatMap((x) => cells(x.name, x.ts))
    const exps = parts.map((x) => st(x).exp)
    if (!base.length) base = exps
    const allT = per.flatMap((x) => x.ts)
    const s = st(allT)
    const worstDD = Math.max(...per.map((x) => ddR(x.ts)))
    console.log(label.padEnd(30) + parts.map(cell).join(' ') + ` | ${String(s.n).padStart(3)} ${(s.exp >= 0 ? '+' : '') + s.exp.toFixed(3)} ${s.sum.toFixed(0).padStart(4)} ${worstDD.toFixed(0).padStart(4)}  ${exps.filter((e, i) => e > base[i]).length}/${exps.length}`)
  }
}

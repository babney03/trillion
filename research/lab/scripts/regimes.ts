/**
 * Run strategy variants on S&P 500 / Nasdaq history, broken down by market regime.
 *
 *   npx tsx ../research/lab/scripts/regimes.ts <cacheDir> "<files>" '<variants JSON>' [tags]
 *
 * <files>:    cache files without .json, comma separated, e.g. "ES-1h-yahoo,NQ-1h-yahoo".
 * <variants>: [label, params, simOverrides][] as in explore.ts; the first row is the baseline.
 * [tags]:     optional comma list; only regime windows with one of these tags are shown
 *             (e.g. "war,shock"). "recent" is always shown: the last 90 days, the closest thing to now.
 *
 * Costs: the futures preset (ES/NQ futures are cheap to trade). Hold limit defaults to 30 days for
 * hourly bars and 8 hours for 5-minute bars unless a variant overrides maxHoldBars.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { contextFn } from '../src/engine/context'
import { simulate } from '../src/engine/sim'
import { STRATEGIES } from '../src/engine/strategies'
import { withCosts, type Candle, type Params, type SimCfg, type Trade } from '../src/engine/types'

const [cache, filesArg, variantsArg, tagsArg] = process.argv.slice(2)
const files = (filesArg ?? '').split(',').filter(Boolean)
const variants: [string, Params, Partial<SimCfg>?][] = JSON.parse(variantsArg ?? '[["base",{}]]')
const want = tagsArg ? new Set(tagsArg.split(',')) : null
const regimes: { id: string; from: string; to: string; tags: string[] }[] = JSON.parse(readFileSync(new URL('../regimes.json', import.meta.url), 'utf8')).windows
const def = STRATEGIES.liquidity
const DAY = 86_400_000

const data = files.map((f) => {
  const c: Candle[] = JSON.parse(readFileSync(join(cache, `${f}.json`), 'utf8'))
  const gaps = c.slice(1, 200).map((b, i) => b.t - c[i].t).sort((a, b) => a - b)
  return { name: f, c, tf: gaps[Math.floor(gaps.length / 2)] }
})

const st = (ts: Trade[]) => {
  const n = ts.length
  const sum = ts.reduce((a, t) => a + t.r, 0)
  let eq = 0, pk = 0, dd = 0
  for (const t of ts) (eq += t.r), (pk = Math.max(pk, eq)), (dd = Math.max(dd, pk - eq))
  return { n, exp: n ? sum / n : 0, sum, dd }
}
const cell = (ts: Trade[]) => { const s = st(ts); return s.n ? `${String(s.n).padStart(3)} ${(s.exp >= 0 ? '+' : '') + s.exp.toFixed(2)}` : '  -      ' }

for (const d of data) {
  const end = d.c[d.c.length - 1].t
  const wins = [
    ...regimes.filter((w) => (!want || w.tags.some((t) => want.has(t))) && Date.parse(w.to) + DAY > d.c[0].t + def.warmup * d.tf && Date.parse(w.from) < end),
    { id: 'recent-90d', from: new Date(end - 90 * DAY).toISOString().slice(0, 10), to: new Date(end).toISOString().slice(0, 10), tags: ['recent'] },
  ]
  console.log(`\n${d.name}: ${d.c.length} bars of ${d.tf / 60_000} min, ${new Date(d.c[0].t).toISOString().slice(0, 10)} to ${new Date(end).toISOString().slice(0, 10)}`)
  console.log('variant'.padEnd(26) + ['ALL', ...wins.map((w) => w.id)].map((x) => x.slice(0, 16).padEnd(17)).join('') + 'sumR  ddR')
  for (const [label, p, extra = {}] of variants) {
    const cfg: SimCfg = { ...withCosts('futures'), riskPct: 0.01, tfMs: d.tf, maxHoldBars: d.tf >= 3_600_000 ? 720 : 96, ...extra }
    const ts = simulate(d.c, def.prepare(d.c, { ...def.defaults, ...p }, d.tf), cfg, { from: Math.min(def.warmup, Math.floor(d.c.length / 3)), ctx: contextFn(d.c) }).trades.filter((t) => t.reason !== 'end')
    const parts = wins.map((w) => ts.filter((t) => t.entryT >= Date.parse(w.from) && t.entryT < Date.parse(w.to) + DAY))
    const s = st(ts)
    console.log(label.slice(0, 25).padEnd(26) + [ts, ...parts].map((x) => cell(x).padEnd(17)).join('') + `${s.sum.toFixed(0).padStart(4)} ${s.dd.toFixed(0).padStart(4)}`)
  }
}

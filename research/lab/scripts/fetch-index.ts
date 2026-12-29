/**
 * S&P 500 (ES) and Nasdaq-100 (NQ) history for the lab.
 *
 *   npx tsx ../research/lab/scripts/fetch-index.ts <cacheDir> <ES|NQ> duka <fromYYYY-MM-DD> <toYYYY-MM-DD>
 *   npx tsx ../research/lab/scripts/fetch-index.ts <cacheDir> <ES|NQ> yahoo
 *
 * duka:  Dukascopy CFD minute candles (USA500IDXUSD, USATECHIDXUSD), aggregated to 5 minutes. Years of
 *        history, but the server throttles: requests are paced and retried, and days already fetched
 *        are kept, so an interrupted run resumes where it stopped.
 * yahoo: Yahoo Finance futures (ES=F, NQ=F): about two years of 1-hour bars and 60 days of 5-minute bars.
 *
 * Output files in <cacheDir>: <M>-5m-duka.json, <M>-1h-yahoo.json, <M>-5m-yahoo.json (Candle[]).
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Candle } from '../src/engine/types'

const [cache, market, source = 'yahoo', fromS, toS] = process.argv.slice(2)
const DUKA: Record<string, string> = { ES: 'USA500IDXUSD', NQ: 'USATECHIDXUSD' }
const YAHOO: Record<string, string> = { ES: 'ES=F', NQ: 'NQ=F' }
if (!cache || !DUKA[market]) {
  console.error('usage: fetch-index.ts <cacheDir> <ES|NQ> <duka|yahoo> [from] [to]')
  process.exit(1)
}
mkdirSync(cache, { recursive: true })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const UA = { 'user-agent': 'Mozilla/5.0 (research script)' }

async function get(url: string, tries = 6): Promise<ArrayBuffer | null> {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: UA })
      if (r.status === 404) return null
      if (r.ok) return await r.arrayBuffer()
    } catch {
      /* dropped connection: retry */
    }
    await sleep(Math.min(60_000, 2000 * 2 ** i))
  }
  throw new Error(`gave up on ${url}`)
}

/** Aggregate 1-minute bars to 5-minute bars aligned to the clock. */
function to5m(m: Candle[]): Candle[] {
  const out: Candle[] = []
  for (const b of m) {
    const t = b.t - (b.t % 300_000)
    const last = out[out.length - 1]
    if (last && last.t === t) {
      last.h = Math.max(last.h, b.h)
      last.l = Math.min(last.l, b.l)
      last.c = b.c
      last.v += b.v
    } else out.push({ ...b, t })
  }
  return out
}

async function duka() {
  const from = Date.parse(fromS ?? '2020-01-01'), to = Date.parse(toS ?? new Date().toISOString().slice(0, 10))
  const dayDir = join(cache, `duka-${market}`)
  mkdirSync(dayDir, { recursive: true })
  let fetched = 0
  for (let t = from; t <= to; t += 86_400_000) {
    const d = new Date(t)
    const dow = d.getUTCDay()
    if (dow === 6) continue // no index trading on Saturdays
    const key = d.toISOString().slice(0, 10)
    const f = join(dayDir, `${key}.json`)
    if (existsSync(f)) continue
    const url = `https://datafeed.dukascopy.com/datafeed/${DUKA[market]}/${d.getUTCFullYear()}/${String(d.getUTCMonth()).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}/BID_candles_min_1.bi5`
    const buf = await get(url)
    let bars: Candle[] = []
    if (buf && buf.byteLength) {
      const raw = spawnSync('xz', ['--format=lzma', '-dc'], { input: Buffer.from(buf), maxBuffer: 1 << 24 }).stdout
      for (let i = 0; i + 24 <= raw.length; i += 24) {
        const v = raw.readFloatBE(i + 20)
        if (!(v > 0)) continue // no trades in that minute
        bars.push({ t: t + raw.readUInt32BE(i) * 1000, o: raw.readUInt32BE(i + 4) / 1000, c: raw.readUInt32BE(i + 8) / 1000, l: raw.readUInt32BE(i + 12) / 1000, h: raw.readUInt32BE(i + 16) / 1000, v })
      }
      bars = to5m(bars)
    }
    writeFileSync(f, JSON.stringify(bars))
    fetched++
    if (fetched % 20 === 0) console.log(`${market}: through ${key}`)
    await sleep(1200) // be polite; the server throttles bursts
  }
  // Join every day into one file.
  const all: Candle[] = []
  for (let t = from; t <= to; t += 86_400_000) {
    const f = join(dayDir, `${new Date(t).toISOString().slice(0, 10)}.json`)
    if (existsSync(f)) all.push(...JSON.parse(readFileSync(f, 'utf8')))
  }
  all.sort((a, b) => a.t - b.t)
  writeFileSync(join(cache, `${market}-5m-duka.json`), JSON.stringify(all))
  console.log(`${market}: ${all.length} five-minute bars, ${new Date(all[0]?.t ?? 0).toISOString().slice(0, 10)} to ${new Date(all.at(-1)?.t ?? 0).toISOString().slice(0, 10)}`)
}

async function yahoo() {
  for (const [interval, range, name] of [['60m', '730d', '1h'], ['5m', '60d', '5m']] as const) {
    const buf = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(YAHOO[market])}?interval=${interval}&range=${range}`)
    const j = JSON.parse(Buffer.from(buf!).toString('utf8'))
    const r = j.chart?.result?.[0]
    const q = r?.indicators?.quote?.[0]
    if (!r?.timestamp || !q) throw new Error(`Yahoo returned no ${name} data for ${market}`)
    const out: Candle[] = []
    r.timestamp.forEach((ts: number, i: number) => {
      const [o, h, l, c] = [q.open[i], q.high[i], q.low[i], q.close[i]]
      if ([o, h, l, c].every((x) => typeof x === 'number' && x > 0)) out.push({ t: ts * 1000, o, h, l, c, v: q.volume[i] ?? 0 })
    })
    writeFileSync(join(cache, `${market}-${name}-yahoo.json`), JSON.stringify(out))
    console.log(`${market} ${name}: ${out.length} bars, ${new Date(out[0].t).toISOString().slice(0, 10)} to ${new Date(out.at(-1)!.t).toISOString().slice(0, 10)}`)
  }
}

await (source === 'duka' ? duka() : yahoo())

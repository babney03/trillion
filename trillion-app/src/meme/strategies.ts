import type { ExitRule } from './sim'
import type { Candidate, Hype, MemeStrategyId, RugVerdict } from './types'

const QUOTES = new Set(['SOL', 'WSOL', 'USDC', 'USDT'])
const NOT_MEMES = new Set(['SOL', 'WSOL', 'USDC', 'USDT', 'JUP', 'JTO', 'BONK', 'WIF', 'RAY', 'PYTH', 'MSOL', 'JITOSOL', 'BSOL', 'WBTC', 'WETH', 'CBBTC', 'USDG', 'PYUSD', 'USDS', 'ZEC', 'EURC'])

const num = (x: unknown) => (typeof x === 'number' ? x : typeof x === 'string' ? Number(x) : NaN)
const n0 = (x: unknown) => (Number.isFinite(num(x)) ? num(x) : 0)

/** The free hype signs in a DexScreener pair. */
function hypeOf(p: any): Hype {
  const socials: any[] = Array.isArray(p.info?.socials) ? p.info.socials : []
  const url = String(socials.find((s) => s?.type === 'twitter')?.url ?? '')
  const path = url.replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, '').replace(/[?#].*$/, '').replace(/\/$/, '')
  const x = !url ? null : /\/status\//.test(path) ? 'post' : /^@?\w+$/.test(path) ? 'account' : 'other'
  return { x, links: socials.length + (Array.isArray(p.info?.websites) ? p.info.websites.length : 0), boosts: n0(p.boosts?.active) }
}

/** Read a DexScreener pair into a candidate, or null if it is not a tradable meme pool against SOL or a dollar coin. */
export function fromDex(p: any, now: number): Candidate | null {
  if (!p || p.chainId !== 'solana') return null
  const base = p.baseToken ?? {}
  const quote = String(p.quoteToken?.symbol ?? '').toUpperCase()
  const symbol = String(base.symbol ?? '').slice(0, 16)
  if (!QUOTES.has(quote) || !base.address || NOT_MEMES.has(symbol.toUpperCase())) return null
  const priceUsd = num(p.priceUsd)
  const liqUsd = n0(p.liquidity?.usd)
  if (!(priceUsd > 0) || !(liqUsd > 0) || !p.pairCreatedAt) return null
  // Dollar coins that slip through under another name: pinned near $1 and not moving.
  if (priceUsd > 0.97 && priceUsd < 1.03 && Math.abs(n0(p.priceChange?.h24)) < 1) return null
  const tx = (k: string) => ({ buys: n0(p.txns?.[k]?.buys), sells: n0(p.txns?.[k]?.sells) })
  return {
    mint: String(base.address),
    pair: String(p.pairAddress),
    symbol,
    name: String(base.name ?? symbol).slice(0, 40),
    dex: String(p.dexId ?? ''),
    priceUsd,
    liqUsd,
    fdv: n0(p.fdv ?? p.marketCap),
    ageMin: Math.max(0, (now - n0(p.pairCreatedAt)) / 60_000),
    vol: { m5: n0(p.volume?.m5), h1: n0(p.volume?.h1), h24: n0(p.volume?.h24) },
    txns: { m5: tx('m5'), h1: tx('h1') },
    chg: { m5: n0(p.priceChange?.m5), h1: n0(p.priceChange?.h1), h6: n0(p.priceChange?.h6), h24: n0(p.priceChange?.h24) },
    quote,
    hype: hypeOf(p),
  }
}

/** The most liquid qualifying pool for each token. */
export function bestPools(pairs: any[], now: number): Map<string, Candidate> {
  const out = new Map<string, Candidate>()
  for (const p of pairs) {
    const c = fromDex(p, now)
    if (c && (out.get(c.mint)?.liqUsd ?? 0) < c.liqUsd) out.set(c.mint, c)
  }
  return out
}

/** Turn a RugCheck report into a yes or no, with the reasons in plain words. */
export function rugVerdict(r: any, mint: string, dexLiq: number, now: number): RugVerdict {
  const reasons: string[] = []
  if (!r || typeof r !== 'object') return { mint, at: now, ok: false, score: 100, reasons: ['No rug report available'] }
  if (r.rugged) reasons.push('Already marked as rugged')
  if (r.mintAuthority) reasons.push('Mint authority still on: more tokens can be printed')
  if (r.freezeAuthority) reasons.push('Freeze authority on: wallets can be frozen so you cannot sell')
  const fee = n0(r.transferFee?.pct)
  if (fee > 0) reasons.push(`Transfer tax of ${fee}%`)
  for (const k of r.risks ?? []) if (k?.level === 'danger') reasons.push(String(k.name))
  const score = n0(r.score_normalised)
  if (score > 40) reasons.push(`Risk score ${score} out of 100`)
  const real = n0(r.totalMarketLiquidity)
  if (dexLiq > 0 && real > 0 && real < dexLiq * 0.4) reasons.push(`Real liquidity $${Math.round(real).toLocaleString('en-US')}, not the $${Math.round(dexLiq).toLocaleString('en-US')} shown`)
  return { mint, at: now, ok: reasons.length === 0, score, reasons: [...new Set(reasons)].slice(0, 4) }
}

export interface StrategyDef {
  id: MemeStrategyId
  name: string
  short: string
  about: string
  exits: ExitRule
  /** Why this candidate is a buy now, or null. */
  signal: (c: Candidate) => string | null
}

const k = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : `$${Math.round(x / 1e3)}K`)

/**
 * No strategy buys a token younger than this. In the 30 December study 32% of tokens under two days old crashed
 * 80% or more within four hours, against 4% of older ones, and neither the rug check nor a stop can prevent it.
 */
export const MIN_AGE_MIN = 2 * 1440

/** The floor every trade must clear, whatever the strategy: enough liquidity, volume and age to get out again. */
export function tradable(c: Candidate): boolean {
  return c.liqUsd >= 40_000 && c.vol.h24 >= 50_000 && c.ageMin >= MIN_AGE_MIN && c.fdv < 2e9
}

/** Quick exits for the early strategy and its baseline: bank the pop, cut a dud fast. */
const QUICK: ExitRule = { stop: 0.05, target: 0.18, trail: 0.05, trailArm: 0.08, maxHoldMin: 45 }

/** How strongly trading is surging in the last 5 minutes against the hour's pace: 1 is normal. */
export const surge = (c: Candidate) => (c.vol.h1 > 0 ? c.vol.m5 / (c.vol.h1 / 12) : 0)
const buyRatio = (b: { buys: number; sells: number }) => (b.sells > 0 ? b.buys / b.sells : b.buys)

/** Ranks early setups so only the strongest is taken: surge, buyer dominance and depth. */
export function earlyScore(c: Candidate): number {
  return Math.min(surge(c), 8) * Math.min(buyRatio(c.txns.m5), 4) * Math.log10(Math.max(10, c.liqUsd))
}

export interface Check {
  label: string
  /** What the token shows now, and what the rule needs. */
  value: string
  need: string
  ok: boolean
}

/** The early-breakout trigger, drawn on the radar as the buy zone. */
export const ZONE = { m5Min: 1, m5Max: 10, surge: 2.5 }

const signed = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(2)}%`
/** Rounded down, so a rule that just misses never reads as if it had passed. */
const times = (x: number) => `${(Math.floor(x * 10) / 10).toFixed(1)}×`

/** Every rule of Early breakout, one by one. The bot buys only when all pass, and the screen shows the same list. */
export function earlyChecks(c: Candidate): Check[] {
  const m5 = c.txns.m5
  const r = buyRatio(m5)
  const sg = surge(c)
  const h = c.ageMin / 60
  return [
    { label: 'Volume surge', value: times(sg), need: `${ZONE.surge}× or more`, ok: sg >= ZONE.surge },
    { label: 'Buys against sells, 5 min', value: times(r), need: '1.5× or more', ok: r >= 1.5 },
    { label: 'Number of buys, 5 min', value: `${m5.buys}`, need: '20 or more', ok: m5.buys >= 20 },
    { label: 'Price, last 5 min', value: signed(c.chg.m5), need: `+${ZONE.m5Min}% to +${ZONE.m5Max}%`, ok: c.chg.m5 >= ZONE.m5Min && c.chg.m5 <= ZONE.m5Max },
    { label: 'Price, last hour', value: signed(c.chg.h1), need: '−5% to +15%', ok: c.chg.h1 >= -5 && c.chg.h1 <= 15 },
    { label: 'Liquidity', value: k(c.liqUsd), need: '$50K or more', ok: c.liqUsd >= 50_000 },
    { label: 'Volume, 24 hours', value: k(c.vol.h24), need: '$50K or more', ok: c.vol.h24 >= 50_000 },
    { label: 'Market value', value: c.fdv >= 1e9 ? `$${(c.fdv / 1e9).toFixed(1)}B` : k(c.fdv), need: 'under $2B', ok: c.fdv < 2e9 },
    { label: 'Age', value: h < 48 ? `${Math.floor(h)}h` : `${(h / 24).toFixed(1)}d`, need: '2 to 7 days', ok: c.ageMin >= MIN_AGE_MIN && c.ageMin <= 7 * 1440 },
  ]
}

export const STRATEGIES: Record<MemeStrategyId, StrategyDef> = {
  early: {
    id: 'early',
    name: 'Early breakout',
    short: 'EARLY',
    about: 'Tries to get in before the big move: trading suddenly surges in the last 5 minutes with buyers in control, while the price has barely moved yet. Only tokens two to seven days old, and only the strongest setup each cycle. Out fast: +18% target, 5% stop, a 5% trailing stop once up 8%, 45 minutes at most.',
    exits: QUICK,
    signal: (c) => {
      const m5 = c.txns.m5
      const r = buyRatio(m5)
      const sg = surge(c)
      // Before the move: the hour is still quiet and the last 5 minutes have only just started to lift.
      if (!earlyChecks(c).every((x) => x.ok)) return null
      return `Volume ${sg.toFixed(1)}× its hourly pace in the last 5 min, buys ${r.toFixed(1)}× sells, price only +${c.chg.m5.toFixed(1)}% so far, ${k(c.liqUsd)} liquidity`
    },
  },
  momentum: {
    id: 'momentum',
    name: 'Momentum',
    short: 'MOM',
    about: 'For comparison: buys after the move has started, up 8 to 60% in the hour with buyers well ahead, and rides it with a trailing stop for up to 4 hours. It only looks at tokens two to three days old, so it rarely trades.',
    exits: { stop: 0.15, target: null, trail: 0.12, trailArm: 0.15, maxHoldMin: 240 },
    signal: (c) => {
      const { h1 } = c.txns
      const ratio = buyRatio(h1)
      if (!tradable(c) || c.ageMin > 3 * 1440 || c.vol.h1 < 30_000 || h1.buys < 150 || ratio < 1.25) return null
      if (c.chg.h1 < 8 || c.chg.h1 > 60 || c.chg.m5 <= 0 || c.chg.m5 > 15) return null
      return `+${c.chg.h1.toFixed(0)}% in the hour, buys ${ratio.toFixed(1)}× sells, ${k(c.vol.h1)} volume, ${k(c.liqUsd)} liquidity`
    },
  },
  random: {
    id: 'random',
    name: 'Random baseline',
    short: 'RND',
    about: 'Buys random tokens from the same safe list with the same quick exits as Early breakout. If Early cannot beat this, its signal adds nothing.',
    exits: QUICK,
    signal: (c) => (tradable(c) ? `Picked at random from the tradable list, ${k(c.liqUsd)} liquidity` : null),
  },
}

export const STRATEGY_IDS = Object.keys(STRATEGIES) as MemeStrategyId[]

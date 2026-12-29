import type { BotState, JournalEntry, Track } from '../bot/types'
import type { StrategyId } from '../engine/strategies'
import { nyOffsetMs } from '../engine/time'
import { plannedRR, rMultiple, summarize, type JournalData, type JTrade } from '../journal/model'

/**
 * Turns Trillion's data into Obsidian notes (markdown, path -> content).
 * Notes only change when the underlying data changes, so a sync with nothing new pushes nothing.
 */
export interface VaultInput {
  state: BotState | null
  journal: JournalEntry[]
  personal: JournalData | null
  /** Notes written by the agents, already keyed by vault path. */
  extra: Record<string, string>
  /** Notes you dropped in the vault's Inbox folder, waiting for the research agent. */
  inbox?: string[]
}

/** Last Obsidian sync, as shown in Settings. */
export interface VaultStatus {
  at: number
  ok: boolean
  msg: string
  pushed: number
  total: number
  lastPushAt?: number
  repo?: string
}

const STRAT: Record<StrategyId, string> = {
  liquidity: 'Trillion Liquidity',
  tap: 'Liquidity tap entry',
  liqvol: 'Liquidity heavy volume',
  pb: 'PB inversion',
  pbopen: 'PB session opens',
  icc: 'SCI ICC',
  ict: 'ICT session model',
  scalper: 'VWAP + EMA scalper',
}
const MKT: Record<string, string> = { BTC: 'Bitcoin', GOLD: 'Gold', OIL: 'Oil', SP500: 'S&P 500', NAS100: 'Nasdaq 100' }
/** Note file name for a track. */
export const trackFile = (t: Track) => `Bot/Tracks/${MKT[t.market] ?? t.market} - ${STRAT[t.strategy] ?? t.strategy}${t.candidate ? ` (lab ${t.candidate.key})` : ''}.md`

const pad = (n: number) => String(n).padStart(2, '0')
/** New York local date and time, e.g. 2026-12-07 09:35. */
export function nyStamp(t: number): string {
  const d = new Date(t + nyOffsetMs(t))
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}
const nyDate = (t: number) => nyStamp(t).slice(0, 10)
const signed = (x: number, dp = 2) => (x >= 0 ? '+' : '') + x.toFixed(dp)
const money = (x: number) => (x < 0 ? '-$' : '$') + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const cellText = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n+/g, ' ').trim()
const table = (head: string[], rows: (string | number)[][]) =>
  [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map((c) => cellText(String(c))).join(' | ')} |`)].join('\n')
const fm = (fields: Record<string, string | number>) => `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n`

function trackRow(t: Track): (string | number)[] {
  const wr = t.n ? `${Math.round((100 * t.wins) / t.n)}%` : '-'
  const avg = t.n ? signed(t.sumR / t.n) : '-'
  const mode = t.status === 'active' ? 'paper money' : t.trial ? 'shadow trial' : 'benched (shadow)'
  return [MKT[t.market] ?? t.market, t.candidate ? `[[${trackFile(t).slice(0, -3)}|${STRAT[t.strategy] ?? t.strategy}, lab ${t.candidate.key}]]` : `[[${trackFile(t).slice(0, -3)}|${STRAT[t.strategy] ?? t.strategy}]]`, mode, t.n, wr, avg, signed(t.sumR, 1), t.takenN, money(t.takenPnl), t.statusWhy]
}

function botOverview(s: BotState, journal: JournalEntry[]): string {
  const ret = (s.equity / s.startEquity - 1) * 100
  const taken = journal.filter((j) => j.taken)
  const wins = taken.filter((j) => j.r > 0).length
  const tracks = Object.values(s.tracks).sort((a, b) => a.market.localeCompare(b.market) || a.strategy.localeCompare(b.strategy))
  const open = tracks.filter((t) => t.sim?.position).map((t) => {
    const p = t.sim.position!
    return [MKT[t.market], `${STRAT[t.strategy] ?? t.strategy}${t.candidate ? ' (lab)' : ''}`, p.side, p.entry, p.stop, p.target, p.taken ? 'paper money' : 'shadow']
  })
  const unresolved = s.incidents.filter((i) => !i.healed).slice(-10)
  const lines = [
    fm({ type: 'bot-overview', tags: '[trillion, bot]' }),
    '# Bot overview',
    '',
    `Paper account: **${money(s.equity)}** from ${money(s.startEquity)} (${signed(ret)}%). ${taken.length} paper-money trades closed, ${wins} winners${taken.length ? ` (${Math.round((100 * wins) / taken.length)}%)` : ''}.`,
    s.paused ? '\n**Paused by you.** Signals continue in shadow.\n' : '',
    '## Strategy tracks',
    '',
    'Average R is per trade after costs, live and shadow together. "Paper" columns count only trades taken with paper money.',
    '',
    table(['Market', 'Strategy', 'Mode', 'Trades', 'Win rate', 'Avg R', 'Sum R', 'Paper trades', 'Paper P&L', 'Why'], tracks.map(trackRow)),
    '',
    '## Lab versions against the plain versions',
    '',
    'The backtest lab improves a strategy on past data, then the bot runs that version in shadow next to the plain one on live prices. A lab version has to beat its plain twin here, over enough trades, before anyone trusts it.',
    '',
    (() => {
      const cands = tracks.filter((t) => t.candidate)
      if (!cands.length) return 'None running yet.'
      return table(['Lab version', 'Since', 'Lab trades', 'Lab avg R', 'Plain trades (same period)', 'Plain avg R (same period)'], cands.map((c) => {
        const since = c.candidate!.addedAt
        const mine = journal.filter((j) => j.track === c.id)
        const twin = journal.filter((j) => j.track === c.candidate!.base && j.entryT >= since)
        const avg = (xs: JournalEntry[]) => (xs.length ? signed(xs.reduce((a, j) => a + j.r, 0) / xs.length) : '-')
        return [`[[${trackFile(c).slice(0, -3)}|${c.candidate!.label}]]`, nyStamp(since).slice(0, 10), mine.length, avg(mine), twin.length, avg(twin)]
      }))
    })(),
    '',
    '## Open positions',
    '',
    open.length ? table(['Market', 'Strategy', 'Side', 'Entry', 'Stop', 'Target', 'Mode'], open) : 'None at the last change.',
    '',
    '## Unresolved problems',
    '',
    unresolved.length ? unresolved.map((i) => `- ${nyStamp(i.t)}: ${i.msg}`).join('\n') : 'None. Everything the bot ran into, it handled.',
    '',
    'Each track has its own note in `Bot/Tracks`. See also [[Bot/Lessons]] and the monthly trade logs in `Bot/Trades`.',
    '',
  ]
  return lines.join('\n')
}

function botLessons(s: BotState): string {
  const rows = [...s.lessons].reverse().map((l) => `- **${nyStamp(l.t)}** ${l.track ? `(${l.track.replace(':', ' ')}) ` : ''}${l.msg}`)
  return `${fm({ type: 'bot-lessons', tags: '[trillion, bot]' })}# What the bot has learned\n\nNewest first. Benching, restoring, context switches and weekly re-tunes.\n\n${rows.join('\n') || 'Nothing yet.'}\n`
}

function botMonth(month: string, entries: JournalEntry[]): string {
  const rows = [...entries].sort((a, b) => a.exitT - b.exitT).map((j) => [
    nyStamp(j.entryT), MKT[j.market] ?? j.market, STRAT[j.strategy] ?? j.strategy, j.side, j.entry, j.exit, signed(j.r), j.taken ? money(j.pnl) : 'shadow', j.reason, j.ctx ? `${j.ctx.session}, ${j.ctx.vol} vol` : '',
  ])
  const taken = entries.filter((j) => j.taken)
  const sumR = entries.reduce((a, j) => a + j.r, 0)
  return `${fm({ type: 'bot-trades', month, tags: '[trillion, bot]' })}# Bot trades ${month}\n\nTimes are New York. ${entries.length} trades (${taken.length} with paper money, ${money(taken.reduce((a, j) => a + j.pnl, 0))}); all trades ${signed(sumR, 1)}R.\n\n${table(['Entry', 'Market', 'Strategy', 'Side', 'Entry px', 'Exit px', 'R', 'P&L', 'Exit', 'Context'], rows)}\n`
}

function tradeLine(t: JTrade): string {
  const r = rMultiple(t)
  const rr = plannedRR(t)
  const bits = [
    `**${t.market} ${t.side}**${t.time ? ` at ${t.time}` : ''}`,
    t.pnl !== undefined ? money(t.pnl) : null,
    r !== undefined ? `${signed(r)}R` : null,
    rr !== undefined ? `planned ${rr.toFixed(1)}R` : null,
    t.account ? `(${cellText(t.account)})` : null,
    t.tags.length ? t.tags.map((x) => `#${x.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}`).join(' ') : null,
  ].filter(Boolean)
  const detail = [t.levelSwept ? `Swept: ${t.levelSwept}` : '', t.drawTo ? `Drawing to: ${t.drawTo}` : '', t.notes ?? ''].filter(Boolean).join('. ')
  return `- ${bits.join(' · ')}${detail ? `\n  ${cellText(detail)}` : ''}`
}

function journalDay(date: string, trades: JTrade[], notes: string | undefined): string {
  const s = summarize(trades)
  return [
    fm({ type: 'journal-day', date, tags: '[journal]' }),
    `# ${date}`,
    '',
    trades.length ? `${trades.length} trade${trades.length === 1 ? '' : 's'}, ${money(s.pnl)}.` : 'No trades logged.',
    '',
    ...(trades.length ? ['## Trades', '', ...trades.sort((a, b) => (a.time ?? '').localeCompare(b.time ?? '')).map(tradeLine), ''] : []),
    ...(notes?.trim() ? ['## Notes', '', notes.trim(), ''] : []),
    `Month: [[Journal/${date.slice(0, 7)}]]`,
    '',
  ].join('\n')
}

function journalMonth(month: string, trades: JTrade[], days: string[]): string {
  const s = summarize(trades)
  return [
    fm({ type: 'journal-month', month, tags: '[journal]' }),
    `# Journal ${month}`,
    '',
    `${s.trades} trades, ${s.wins} wins, ${s.losses} losses${s.closed ? ` (${Math.round(s.winRate * 100)}% win rate)` : ''}, ${money(s.pnl)}${s.avgR !== undefined ? `, average ${signed(s.avgR)}R` : ''}.`,
    '',
    '## Days',
    '',
    ...days.sort().map((d) => `- [[Journal/Days/${d}|${d}]]`),
    '',
  ].join('\n')
}

function journalSummary(p: JournalData): string {
  const s = summarize(p.trades)
  const group = (key: (t: JTrade) => string[]) => {
    const m = new Map<string, JTrade[]>()
    for (const t of p.trades) for (const k of key(t)) m.set(k, [...(m.get(k) ?? []), t])
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, ts]) => {
      const x = summarize(ts)
      return [k, x.trades, x.closed ? `${Math.round(x.winRate * 100)}%` : '-', money(x.pnl), x.avgR !== undefined ? signed(x.avgR) : '-']
    })
  }
  const head = ['', 'Trades', 'Win rate', 'P&L', 'Avg R']
  return [
    fm({ type: 'journal-summary', tags: '[journal]' }),
    '# My trading, all time',
    '',
    `${s.trades} trades, ${money(s.pnl)}${s.closed ? `, ${Math.round(s.winRate * 100)}% win rate` : ''}${s.avgR !== undefined ? `, average ${signed(s.avgR)}R` : ''}. Average win ${money(s.avgWin)}, average loss ${money(s.avgLoss)}.`,
    '',
    '## By setup tag',
    '',
    table(['Tag', ...head.slice(1)], group((t) => (t.tags.length ? t.tags : ['(no tag)']))),
    '',
    '## By market',
    '',
    table(['Market', ...head.slice(1)], group((t) => [t.market])),
    '',
    '## By side',
    '',
    table(['Side', ...head.slice(1)], group((t) => [t.side])),
    '',
  ].join('\n')
}

function home(i: VaultInput): string {
  const s = i.state
  const inbox = i.inbox ?? []
  return [
    fm({ type: 'home', tags: '[trillion]' }),
    '# Trillion brain',
    '',
    'Everything Trillion does lands here by itself, every few hours: the bot, markets, news, trends, your journal and the research agents. Nothing is deleted; GitHub keeps every past version.',
    '',
    s ? `Bot paper account: **${money(s.equity)}** (${signed((s.equity / s.startEquity - 1) * 100)}%). See [[Bot/Overview]].` : 'The bot has not saved any state yet.',
    i.personal ? `Your journal: ${i.personal.trades.length} trades. See [[Journal/Summary]].` : '',
    'Research: [[Research/Agenda]] (what the agent is working on), [[Research/Log]] (every test so far), [[Research/Ideas]] (backlog).',
    '',
    '## Where everything lives',
    '',
    '| Folder | What is in it | Written by |',
    '| --- | --- | --- |',
    '| `Bot` | Overview, one note per strategy track, lessons, monthly trade logs | Trillion, every few hours |',
    '| `Markets` | S&P 500, Nasdaq, gold, oil, bitcoin: daily candles by month and your daily bias | Trillion |',
    '| `Intel` | Daily news by topic, economic calendar, IPOs | Trillion |',
    '| `Trends` | Trending coins and pools, by day | Trillion |',
    '| `Journal` | Your trades and daily notes, by month and day | Trillion, from the My trading page |',
    '| `Strategies` | Exact rules and test results of every strategy | Research agent |',
    '| `Research` | Agenda, session reports, experiments, ideas, the running log | Research agent, twice a day |',
    '| `Reviews` | Weekly bot and journal reviews | Sunday review |',
    '| `System` | What has been built and how the pieces fit | Claude |',
    '| `Inbox` | Your ideas and questions for the research agent | You |',
    '',
    '## Talk to the research agent',
    '',
    'Make a note in the `Inbox` folder with an idea to test or a question. The agent reads the inbox at the start of every session and answers in `Research/Inbox replies`.',
    inbox.length ? `\nWaiting in the inbox: ${inbox.map((n) => `[[Inbox/${n.replace(/\.md$/, '')}]]`).join(', ')}` : '',
    '',
    '## Your own notes',
    '',
    'Trillion rewrites its own notes when their data changes, so edits inside them are overwritten. Write in `Inbox` or in a folder of your own such as `My notes`, and link to anything with [[double brackets]].',
    '',
  ].join('\n')
}

/** Every generated note plus the agents' notes. Generated paths win over agent notes with the same path. */
export function buildNotes(i: VaultInput): Record<string, string> {
  const out: Record<string, string> = { ...i.extra }
  out['Home.md'] = home(i)
  if (i.state) {
    out['Bot/Overview.md'] = botOverview(i.state, i.journal)
    out['Bot/Lessons.md'] = botLessons(i.state)
    for (const t of Object.values(i.state.tracks)) out[trackFile(t)] = trackNote(t, i.state.lessons)
  }
  const byMonth = new Map<string, JournalEntry[]>()
  for (const j of i.journal) {
    const m = nyDate(j.entryT).slice(0, 7)
    byMonth.set(m, [...(byMonth.get(m) ?? []), j])
  }
  for (const [m, es] of byMonth) out[`Bot/Trades/${m}.md`] = botMonth(m, es)

  const p = i.personal
  if (p && (p.trades.length || Object.keys(p.days).length)) {
    const days = new Set<string>([...p.trades.map((t) => t.date), ...Object.entries(p.days).filter(([, d]) => d.notes?.trim()).map(([k]) => k)])
    const months = new Map<string, string[]>()
    for (const d of days) {
      out[`Journal/Days/${d}.md`] = journalDay(d, p.trades.filter((t) => t.date === d), p.days[d]?.notes)
      months.set(d.slice(0, 7), [...(months.get(d.slice(0, 7)) ?? []), d])
    }
    for (const [m, ds] of months) out[`Journal/${m}.md`] = journalMonth(m, p.trades.filter((t) => t.date.startsWith(m)), ds)
    out['Journal/Summary.md'] = journalSummary(p)
  }
  return out
}

/** A vault path an agent may write: relative, markdown, no traversal, sane length. */
export function safeNotePath(p: string): string | null {
  const clean = p.replace(/\\/g, '/').replace(/^\/+/, '')
  if (!clean.endsWith('.md') || clean.length > 200) return null
  if (clean.split('/').some((seg) => !seg || seg === '.' || seg === '..' || seg.startsWith('.'))) return null
  return clean
}

// ---------- Archives: one note per day or month, each kind of data in its own folder ----------

export interface NewsItemLite { title: string; link: string; t: number; source: string }
export interface CalEvent { title: string; currency: string; t: number; impact: string; forecast: string; previous: string }
export interface IpoRow { symbol: string; company: string; exchange?: string; price: string; shares?: string; value?: string; date: string; status: string }
export interface NewsDay { sections: Record<string, NewsItemLite[]>; calendar: CalEvent[]; ipos: IpoRow[] }
export interface TrendCoin { name: string; symbol: string; rank: number | null; change24h: number | null; price: number | null; seen: number }
export interface TrendPool { name: string; symbol: string; network: string; fdv: number | null; liquidity: number | null; h24: number | null; seen: number }
export interface TrendsDay { coins: TrendCoin[]; pools: TrendPool[] }
export interface DayBar { t: number; o: number; h: number; l: number; c: number }

const SECTION_NAMES: Record<string, string> = { markets: 'Markets and macro', ai: 'AI and tech', defense: 'Defense', energy: 'Oil and energy', crypto: 'Crypto' }
const compact = (x: number | null) => (x === null || !Number.isFinite(x) ? '-' : x >= 1e9 ? `$${(x / 1e9).toFixed(1)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(0)}K` : `$${x.toFixed(2)}`)

/** Merge newly seen items into a day's list, keeping the first sighting. */
export function mergeBy<T>(prev: T[], next: T[], key: (x: T) => string, max = 200): T[] {
  const seen = new Set(prev.map(key))
  return [...prev, ...next.filter((x) => !seen.has(key(x)) && seen.add(key(x)))].slice(0, max)
}

export function newsNote(date: string, d: NewsDay): string {
  const parts = [fm({ type: 'news-day', date, tags: '[intel, news]' }), `# News ${date}`, '', 'Headlines Trillion saw this day (New York date), grouped by topic.', '']
  const cal = d.calendar.filter((e) => nyDate(e.t) === date && /high|medium/i.test(e.impact))
  if (cal.length) parts.push('## Economic calendar (high and medium impact)', '', table(['Time (NY)', 'Currency', 'Event', 'Impact', 'Forecast', 'Previous'], cal.map((e) => [nyStamp(e.t).slice(11), e.currency, e.title, e.impact, e.forecast || '-', e.previous || '-'])), '')
  for (const [k, items] of Object.entries(d.sections)) {
    if (!items.length) continue
    parts.push(`## ${SECTION_NAMES[k] ?? k}`, '', ...[...items].sort((a, b) => b.t - a.t).map((i) => `- [${cellText(i.title).replace(/[[\]]/g, '')}](${i.link}) · ${i.source}`), '')
  }
  if (d.ipos.length) parts.push('## IPO calendar as seen this day', '', table(['Company', 'Ticker', 'Exchange', 'Price', 'Date', 'Status'], d.ipos.slice(0, 40).map((r) => [r.company, r.symbol, r.exchange || '-', r.price || '-', r.date || '-', r.status])), '')
  return parts.join('\n')
}

export function trendsNote(date: string, d: TrendsDay): string {
  return [
    fm({ type: 'trends-day', date, tags: '[trends]' }),
    `# Trends ${date}`,
    '',
    'Coins and on-chain pools that were trending at some point this day (New York date). First sighting time shown.',
    '',
    '## Trending coins (CoinGecko)',
    '',
    d.coins.length ? table(['First seen', 'Coin', 'Rank', 'Price', '24h'], d.coins.map((c) => [nyStamp(c.seen).slice(11), `${c.name} (${c.symbol})`, c.rank ?? '-', c.price === null ? '-' : compact(c.price), c.change24h === null ? '-' : `${signed(c.change24h, 1)}%`])) : 'None recorded.',
    '',
    '## Trending pools (GeckoTerminal)',
    '',
    d.pools.length ? table(['First seen', 'Token', 'Chain', 'FDV', 'Liquidity', '24h'], d.pools.map((p) => [nyStamp(p.seen).slice(11), `${p.name} (${p.symbol})`, p.network, compact(p.fdv), compact(p.liquidity), p.h24 === null ? '-' : `${signed(p.h24, 1)}%`])) : 'None recorded.',
    '',
  ].join('\n')
}

/** The owner's daily bias rule applied to a completed day against the day before it. */
export function dailyBias(day: DayBar, prev: DayBar): 'bullish' | 'bearish' | 'neutral' {
  if (day.c > prev.h) return 'bullish'
  if (day.c < prev.l) return 'bearish'
  if (day.h > prev.h && day.c <= prev.h) return 'bearish'
  if (day.l < prev.l && day.c >= prev.l) return 'bullish'
  return 'neutral'
}

const utcDate = (t: number) => new Date(t).toISOString().slice(0, 10)

/** Monthly notes per market from daily candles (UTC days, as the bot uses), plus an overview. Last bar may be today's unfinished day. */
export function marketNotes(name: string, bars: DayBar[], decimals: number, now: number): Record<string, string> {
  const out: Record<string, string> = {}
  if (bars.length < 2) return out
  const done = bars.filter((b) => b.t + 86_400_000 <= now)
  const f = (x: number) => x.toFixed(decimals)
  const months = new Map<string, number[]>()
  done.forEach((b, i) => { const m = utcDate(b.t).slice(0, 7); months.set(m, [...(months.get(m) ?? []), i]) })
  for (const [m, idx] of months) {
    const rows = idx.map((i) => {
      const b = done[i], p = done[i - 1]
      return [utcDate(b.t), f(b.o), f(b.h), f(b.l), f(b.c), p ? `${signed((b.c / p.c - 1) * 100)}%` : '-', `${(((b.h - b.l) / b.o) * 100).toFixed(2)}%`, p ? dailyBias(b, p) : '-']
    })
    out[`Markets/${name}/${m}.md`] = `${fm({ type: 'market-month', market: name, month: m, tags: '[markets]' })}# ${name} ${m}\n\nDaily candles, UTC days. "Bias next day" is your daily-bias rule: what this day's close says for the next day.\n\n${table(['Date', 'Open', 'High', 'Low', 'Close', 'Change', 'Range', 'Bias next day'], rows)}\n`
  }
  const last = done[done.length - 1], prev = done[done.length - 2]
  const back = (days: number) => { const b = done[Math.max(0, done.length - 1 - days)]; return `${signed((last.c / b.c - 1) * 100)}%` }
  out[`Markets/${name}.md`] = [
    fm({ type: 'market', market: name, tags: '[markets]' }),
    `# ${name}`,
    '',
    `Last completed day ${utcDate(last.t)}: close **${f(last.c)}**. Bias for today by your rule: **${dailyBias(last, prev)}**.`,
    '',
    table(['1 day', '1 week', '1 month', '3 months', '1 year (or since data starts)'], [[back(1), back(7), back(30), back(90), back(365)]]),
    '',
    `Monthly tables: ${[...months.keys()].sort().reverse().map((m) => `[[Markets/${name}/${m}|${m}]]`).join(' · ')}`,
    '',
  ].join('\n')
  return out
}

export function trackNote(t: Track, lessons: { t: number; track?: string; msg: string }[]): string {
  const recent = t.recent.slice(-20)
  const buckets = Object.entries(t.buckets).filter(([, xs]) => xs.length).sort().map(([k, xs]) => {
    const avg = xs.reduce((a, b) => a + b, 0) / xs.length
    const off = t.benchedBuckets[k]
    return [k.replace(':', ': '), xs.length, signed(avg), off ? `off since ${nyStamp(off.since).slice(0, 10)}: ${off.why}` : 'on']
  })
  const mine = lessons.filter((l) => l.track === t.id).slice(-15).reverse()
  return [
    fm({ type: 'bot-track', market: t.market, strategy: t.strategy, status: t.status, tags: '[trillion, bot]' }),
    `# ${MKT[t.market] ?? t.market}: ${STRAT[t.strategy] ?? t.strategy}${t.candidate ? ` (lab version ${t.candidate.key})` : ''}`,
    '',
    ...(t.candidate ? [`Lab version: **${t.candidate.label}**. ${t.candidate.note} Compared against [[${trackFile({ ...t, candidate: undefined }).slice(0, -3)}|the plain version]].`, ''] : []),
    `**${t.status === 'active' ? 'Trading paper money' : t.trial ? 'Shadow trial (no money at risk, never promoted automatically)' : 'Benched, trading in shadow'}** since ${nyStamp(t.statusSince).slice(0, 10)}. ${t.statusWhy}`,
    '',
    `Results since launch: ${t.n} trades, ${t.n ? Math.round((100 * t.wins) / t.n) : 0}% winners, ${t.n ? signed(t.sumR / t.n) : '-'}R average, ${signed(t.sumR, 1)}R total. Paper money: ${t.takenN} trades, ${money(t.takenPnl)}. Starting evidence (one-year backtest): ${t.seed.n} trades at ${signed(t.seed.expR)}R.`,
    '',
    ...(t.strategy === 'icc' ? ['Runs on 1-hour bars with about 200 days of history, so it sees the daily and 4-hour structure. Trades can stay open for days (up to 30); perpetual funding is not counted in its results. See [[Strategies/SCI ICC]].', ''] : []),
    `Last ${recent.length} results (R): ${recent.map((r) => signed(r, 1)).join(', ') || 'none yet'}`,
    '',
    '## By context',
    '',
    buckets.length ? table(['Context', 'Trades', 'Avg R', 'Status'], buckets) : 'Not enough trades yet.',
    '',
    '## Settings in use',
    '',
    '```json',
    JSON.stringify(t.params, null, 1),
    '```',
    '',
    '## Lessons for this track',
    '',
    mine.map((l) => `- ${nyStamp(l.t)}: ${l.msg}`).join('\n') || 'None yet.',
    '',
  ].join('\n')
}

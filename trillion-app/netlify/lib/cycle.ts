import { getStore } from '@netlify/blobs'
import { ensureTracks, initState, isValidState, logIncident, maybeRetune, runTick, syncCandidates, type Deps, type Seed } from '../../src/bot/core'
import seed from '../../src/bot/seed.json'
import { BOT, type BotMarket, type BotState, type JournalEntry, type SourceId } from '../../src/bot/types'
import { binanceCandles, deepHistory, hlCandles, MARKETS, mexcCandles } from '../../src/data/candles'
import { STRATEGIES } from '../../src/engine/strategies'

export const store = () => getStore({ name: 'trillion', consistency: 'strong' })
type Store = ReturnType<typeof store>

const STATE = 'bot/state'
const BACKUP = 'bot/state.bak'
const JOURNAL = 'bot/journal'
/** Lab-improved strategy versions to shadow, written by the research agent. */
const CANDIDATES = 'bot/candidates'

async function readJson<T>(s: Store, key: string): Promise<T | null> {
  try {
    return (await s.get(key, { type: 'json' })) as T | null
  } catch {
    return null
  }
}

export interface Loaded {
  state: BotState
  journal: JournalEntry[]
  /** The state as it was read, kept as the backup once this cycle saves. */
  good: BotState | null
}

/** Load the bot, repairing itself from the backup or the journal if the state is unreadable. */
export async function loadBot(s: Store, now = Date.now()): Promise<Loaded> {
  const [raw, journalRaw, candidates] = await Promise.all([readJson<BotState>(s, STATE), readJson<JournalEntry[]>(s, JOURNAL), readJson<unknown>(s, CANDIDATES)])
  const journal = Array.isArray(journalRaw) ? journalRaw : []
  if (isValidState(raw)) {
    const good = structuredClone(raw)
    for (const id of ensureTracks(raw, now, (seed as { tracks: Seed }).tracks)) {
      const t = raw.tracks[id]
      raw.lessons.push({ t: now, track: id, kind: 'guard', msg: `Added ${STRATEGIES[t.strategy].name} on ${t.market} as a new strategy track${t.trial ? ', in shadow' : ''}.` })
    }
    // Lab candidates (written by the research agent) run in shadow only.
    raw.lessons.push(...syncCandidates(raw, candidates, now))
    return { state: raw, journal, good }
  }

  const backup = await readJson<BotState>(s, BACKUP)
  if (isValidState(backup)) {
    logIncident(backup, now, 'error', 'Saved state was unreadable. Restored the last good copy; any bars since then are replayed.', true)
    return { state: backup, journal, good: null }
  }
  const fresh = initState(now, (seed as { tracks: Seed }).tracks)
  if (raw !== null || journal.length) {
    // No usable state at all: rebuild the account from the trade journal.
    fresh.equity = fresh.startEquity + journal.filter((j) => j.taken).reduce((a, j) => a + j.pnl, 0)
    fresh.day.startEquity = fresh.equity
    fresh.curve = [{ t: now, v: fresh.equity }]
    logIncident(fresh, now, 'error', 'Saved state and its backup were unreadable. Rebuilt paper equity from the trade journal; open positions were dropped.', true)
  }
  return { state: fresh, journal, good: null }
}

export async function saveBot(s: Store, l: Loaded): Promise<void> {
  if (l.good) await s.setJSON(BACKUP, l.good)
  await Promise.all([s.setJSON(STATE, l.state), s.setJSON(JOURNAL, l.journal)])
  l.good = structuredClone(l.state)
}

const liveDeps = (): Deps => {
  const tf = BOT.tfMs
  const from = (bars: number) => Math.floor(Date.now() / tf) * tf - (bars + 1) * tf
  return {
    now: Date.now,
    candles: (market: BotMarket, source: SourceId, bars: number) =>
      source === 'hyperliquid'
        ? hlCandles(MARKETS[market].hl, '5m', from(bars))
        : source === 'mexc'
          ? mexcCandles(MARKETS[market].mexc!, '5m', from(bars))
          : binanceCandles(MARKETS[market].binance!, '5m', from(bars)),
    hourly: (market: BotMarket, source: SourceId, bars: number) => {
      const h = BOT.hourly.tfMs
      const start = Math.floor(Date.now() / h) * h - (bars + 1) * h
      return source === 'hyperliquid'
        ? hlCandles(MARKETS[market].hl, '1h', start)
        : source === 'mexc'
          ? mexcCandles(MARKETS[market].mexc!, '1h', start)
          : binanceCandles(MARKETS[market].binance!, '1h', start)
    },
    history: (market: BotMarket, days: number) => deepHistory(MARKETS[market], Date.now() - days * 86_400_000),
  }
}

/** One full bot cycle against live data and the blob store. */
export async function cycle(opts: { retune?: boolean } = {}) {
  const s = store()
  const started = Date.now()
  const loaded = await loadBot(s, started)
  const deps = liveDeps()
  const res = await runTick(loaded.state, loaded.journal, deps)
  await saveBot(s, loaded)
  // Alerts go out after the state is safely saved; a push failure can never cost a trade.
  await import('./push').then((m) => m.sendAlerts(res.events)).catch((e) => console.error('alerts failed', e))
  // Trading is saved first. The re-tune downloads weeks of history and must never put a cycle at risk.
  if (opts.retune && Date.now() - started < 9_000 && (await maybeRetune(loaded.state, deps))) await saveBot(s, loaded)
  return { ...res, ms: Date.now() - started, equity: loaded.state.equity, loaded }
}

import { createHash } from 'node:crypto'
import type { BotState, JournalEntry } from '../../src/bot/types'
import { hlCandles, MARKETS } from '../../src/data/candles'
import type { JournalData } from '../../src/journal/model'
import {
  buildNotes,
  marketNotes,
  mergeBy,
  newsNote,
  nyStamp,
  safeNotePath,
  trendsNote,
  type DayBar,
  type NewsDay,
  type TrendsDay,
  type VaultStatus,
} from '../../src/vault/notes'
import { store } from './cycle'
import { getIntel } from './intel'

/**
 * Obsidian sync. Trillion's storage is turned into markdown notes, and the notes that changed are
 * pushed to a private GitHub repository as one commit. Obsidian (with the Obsidian Git plugin) pulls
 * from there. Notes in the vault's Inbox folder travel the other way, for the research agent.
 *
 * Needs GITHUB_VAULT_TOKEN (a fine-grained token for that one repository, Contents read and write)
 * and VAULT_REPO ("owner/name"). Refuses to push to a public repository, because the vault holds the
 * owner's journal.
 */
export const NOTES_PREFIX = 'vault/notes/'
const NEWS_PREFIX = 'vault/archive/news/'
const TRENDS_PREFIX = 'vault/archive/trends/'
const MARKETS_KEY = 'vault/archive/markets'
/** The bot keeps its last 1,500 trades and 60 lessons; these archives keep everything. */
const TRADES_PREFIX = 'vault/archive/bot-trades/'
const LESSONS_KEY = 'vault/archive/bot-lessons'
const INBOX_PREFIX = 'vault/inbox/'
const STATE_KEY = 'vault/state'
const STATUS_KEY = 'vault/status'
const MAX_NOTE = 200_000
const MAX_NOTES = 3000
/** Bump when a renderer changes so archived days are written again. */
const RENDER_V = '1'

interface SyncState {
  /** Vault path -> fingerprint of what was last pushed. */
  pushed: Record<string, string>
  /** Inbox file name -> GitHub blob sha last copied. */
  inbox: Record<string, string>
}

const sha = (s: string) => createHash('sha1').update(s).digest('hex')
const nyDate = (t: number) => nyStamp(t).slice(0, 10)

async function readJson<T>(key: string): Promise<T | null> {
  try {
    return (await store().get(key, { type: 'json' })) as T | null
  } catch {
    return null
  }
}

// ---------- Archiving (hourly): news, calendar, IPOs, trends and daily candles ----------

export async function archiveNow(now = Date.now()): Promise<string[]> {
  const s = store()
  const done: string[] = []
  const date = nyDate(now)

  // Bot trades by month and every lesson, so nothing the bot did ever drops out of the vault.
  const [journal, state] = await Promise.all([readJson<JournalEntry[]>('bot/journal'), readJson<BotState>('bot/state')])
  if (Array.isArray(journal) && journal.length) {
    const byMonth = new Map<string, JournalEntry[]>()
    for (const j of journal) {
      const m = nyDate(j.entryT).slice(0, 7)
      byMonth.set(m, [...(byMonth.get(m) ?? []), j])
    }
    for (const [m, es] of byMonth) {
      const prev = (await readJson<JournalEntry[]>(TRADES_PREFIX + m)) ?? []
      const merged = mergeBy(prev, es, (j) => j.id, 20_000)
      if (merged.length !== prev.length) await s.setJSON(TRADES_PREFIX + m, merged)
    }
    done.push('bot trades')
  }
  if (state?.lessons?.length) {
    const prev = (await readJson<BotState['lessons']>(LESSONS_KEY)) ?? []
    const merged = mergeBy(prev, state.lessons, (l) => `${l.t}|${l.msg}`, 20_000)
    if (merged.length !== prev.length) await s.setJSON(LESSONS_KEY, merged)
    done.push('lessons')
  }

  const [intel, trends] = await Promise.all([
    getIntel().catch(() => null),
    readJson<Record<string, { t: number; data: any }>>('cache/trends'),
  ])
  if (intel) {
    const key = NEWS_PREFIX + date
    const prev = (await readJson<NewsDay>(key)) ?? { sections: {}, calendar: [], ipos: [] }
    const day: NewsDay = { sections: { ...prev.sections }, calendar: prev.calendar, ipos: prev.ipos }
    for (const [k, sec] of Object.entries(intel)) {
      if (k === 'calendar') day.calendar = mergeBy(prev.calendar, (sec.data as NewsDay['calendar']) ?? [], (e) => e.title + e.t, 400)
      else if (k === 'ipos') day.ipos = mergeBy(prev.ipos, (sec.data as NewsDay['ipos']) ?? [], (r) => r.status + r.company, 200)
      else if (Array.isArray(sec.data)) {
        const fresh = (sec.data as NewsDay['sections'][string]).filter((i) => i?.link && i?.title && nyDate(i.t) === date)
        day.sections[k] = mergeBy(prev.sections[k] ?? [], fresh.map(({ title, link, t, source }) => ({ title, link, t, source })), (i) => i.link, 150)
      }
    }
    await s.setJSON(key, day)
    done.push('news')
  }

  // Trends: use the app's cache when fresh, else ask CoinGecko directly.
  let coins: any[] = trends?.coins && now - trends.coins.t < 3 * 3_600_000 ? trends.coins.data : []
  if (!coins.length) {
    const r = await fetch('https://api.coingecko.com/api/v3/search/trending').then((x) => x.json()).catch(() => null)
    coins = (r?.coins ?? []).map(({ item: i }: any) => ({ name: i.name, symbol: i.symbol, rank: i.market_cap_rank ?? null, price: Number(i.data?.price) || null, change24h: Number(i.data?.price_change_percentage_24h?.usd) || null }))
  }
  const pools: any[] = trends?.trending && now - trends.trending.t < 3 * 3_600_000 ? trends.trending.data : []
  if (coins.length || pools.length) {
    const key = TRENDS_PREFIX + date
    const prev = (await readJson<TrendsDay>(key)) ?? { coins: [], pools: [] }
    await s.setJSON(key, {
      coins: mergeBy(prev.coins, coins.map((c) => ({ name: c.name, symbol: c.symbol, rank: c.rank ?? null, price: c.price ?? null, change24h: c.change24h ?? null, seen: now })), (c) => c.symbol + c.name, 60),
      pools: mergeBy(prev.pools, pools.slice(0, 15).map((p) => ({ name: p.name, symbol: p.symbol, network: p.network, fdv: p.fdv ?? null, liquidity: p.liquidity ?? null, h24: p.chg?.h24 ?? null, seen: now })), (p) => p.network + p.symbol, 80),
    } satisfies TrendsDay)
    done.push('trends')
  }

  // Daily candles for every market, about 400 days, refreshed every run.
  const from = now - 400 * 86_400_000
  const mk = await Promise.all(Object.values(MARKETS).map(async (m) => [m.name, (await hlCandles(m.hl, '1d', from, now).catch(() => [])).map(({ t, o, h, l, c }) => ({ t, o, h, l, c }))] as const))
  const prevMk = (await readJson<Record<string, DayBar[]>>(MARKETS_KEY)) ?? {}
  const merged: Record<string, DayBar[]> = { ...prevMk }
  for (const [name, bars] of mk) {
    if (!bars.length) continue
    const byT = new Map((prevMk[name] ?? []).map((b) => [b.t, b]))
    for (const b of bars) byT.set(b.t, b)
    merged[name] = [...byT.values()].sort((a, b) => a.t - b.t)
  }
  await s.setJSON(MARKETS_KEY, merged)
  done.push('markets')
  return done
}

// ---------- Building notes ----------

/** Read blobs under a prefix whose etag differs from what was pushed. */
async function changedBlobs(prefix: string, pathOf: (rest: string) => string | null, pushed: Record<string, string>) {
  const s = store()
  const { blobs } = await s.list({ prefix })
  const out: { path: string; key: string; mark: string }[] = []
  for (const b of blobs.slice(0, MAX_NOTES)) {
    const path = pathOf(b.key.slice(prefix.length))
    if (!path) continue
    const mark = `e:${RENDER_V}:${b.etag}`
    if (pushed[path] !== mark) out.push({ path, key: b.key, mark })
  }
  return out
}

export interface Collected {
  /** Path -> content, only notes that need pushing. */
  notes: Record<string, string>
  /** Path -> fingerprint to record once pushed. */
  marks: Record<string, string>
  total: number
}

export async function collectNotes(pushed: Record<string, string>, now = Date.now()): Promise<Collected> {
  const s = store()
  const [state, journalNow, personal, markets, inboxList, lessonArchive, tradeKeys] = await Promise.all([
    readJson<BotState>('bot/state'),
    readJson<JournalEntry[]>('bot/journal'),
    readJson<JournalData>('journal/v1'),
    readJson<Record<string, DayBar[]>>(MARKETS_KEY),
    s.list({ prefix: INBOX_PREFIX }).then((r) => r.blobs.map((b) => b.key.slice(INBOX_PREFIX.length))).catch(() => [] as string[]),
    readJson<BotState['lessons']>(LESSONS_KEY),
    s.list({ prefix: TRADES_PREFIX }).then((r) => r.blobs.map((b) => b.key)).catch(() => [] as string[]),
  ])
  // Full history: archived months plus anything newer than the last archive run.
  const archived = (await Promise.all(tradeKeys.map((k) => readJson<JournalEntry[]>(k)))).flatMap((x) => x ?? [])
  const journal = mergeBy(archived, Array.isArray(journalNow) ? journalNow : [], (j) => j.id, 1_000_000)
  if (state && Array.isArray(state.lessons)) state.lessons = mergeBy(lessonArchive ?? [], state.lessons, (l) => `${l.t}|${l.msg}`, 1_000_000).sort((a, b) => a.t - b.t)
  const notes: Record<string, string> = {}
  const marks: Record<string, string> = {}

  // Generated from current data: compared by content.
  const gen = buildNotes({
    state: state && state.tracks ? state : null,
    journal,
    personal: personal && Array.isArray(personal.trades) && personal.days ? personal : null,
    extra: {},
    inbox: inboxList,
  })
  for (const m of Object.values(MARKETS)) {
    const bars = markets?.[m.name]
    if (bars?.length) Object.assign(gen, marketNotes(m.name, bars, m.decimals, now))
  }
  for (const [p, c] of Object.entries(gen)) {
    const mark = sha(c)
    if (pushed[p] !== mark) (notes[p] = c), (marks[p] = mark)
  }

  // From stored blobs: compared by etag, read only when changed.
  const agent = await changedBlobs(NOTES_PREFIX, safeNotePath, pushed)
  const news = await changedBlobs(NEWS_PREFIX, (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `Intel/News/${d}.md` : null), pushed)
  const trends = await changedBlobs(TRENDS_PREFIX, (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `Trends/${d}.md` : null), pushed)
  for (const x of agent) {
    if (gen[x.path]) continue // generated notes win
    const text = await s.get(x.key, { type: 'text' }).catch(() => null)
    if (typeof text === 'string' && text.length <= MAX_NOTE) (notes[x.path] = text), (marks[x.path] = x.mark)
  }
  for (const x of news) {
    const d = await readJson<NewsDay>(x.key)
    if (d) (notes[x.path] = newsNote(x.path.slice(11, 21), d)), (marks[x.path] = x.mark)
  }
  for (const x of trends) {
    const d = await readJson<TrendsDay>(x.key)
    if (d) (notes[x.path] = trendsNote(x.path.slice(7, 17), d)), (marks[x.path] = x.mark)
  }
  const total = new Set([...Object.keys(pushed), ...Object.keys(gen), ...Object.keys(notes)]).size
  return { notes, marks, total }
}

// ---------- GitHub ----------

class GitHub {
  constructor(private token: string, private repo: string) {}
  async call<T = any>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
    const r = await fetch(`https://api.github.com/repos/${this.repo}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'trillion-vault-sync',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const data = (await r.json().catch(() => null)) as T
    return { status: r.status, data }
  }
  async ok<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await this.call<T>(method, path, body)
    if (r.status >= 300) throw new Error(`GitHub ${method} ${path.split('?')[0]} failed (${r.status}): ${(r.data as any)?.message ?? 'no message'}`)
    return r.data
  }
}

/** Copy notes from the vault's Inbox folder into storage so the research agent can read them. */
async function pullInbox(gh: GitHub, st: SyncState, branch: string): Promise<number> {
  const r = await gh.call<any[]>('GET', `/contents/Inbox?ref=${encodeURIComponent(branch)}`)
  if (r.status === 404 || !Array.isArray(r.data)) return 0
  const s = store()
  let n = 0
  const present = new Set<string>()
  for (const f of r.data.filter((x) => x.type === 'file' && /\.md$/i.test(x.name) && x.size <= MAX_NOTE).slice(0, 50)) {
    present.add(f.name)
    if (st.inbox[f.name] === f.sha) continue
    const file = await gh.call<any>('GET', `/contents/${f.path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`)
    if (file.status >= 300 || typeof file.data?.content !== 'string') continue
    await s.set(INBOX_PREFIX + f.name, Buffer.from(file.data.content, 'base64').toString('utf8'))
    st.inbox[f.name] = f.sha
    n++
  }
  // Notes you removed from the Inbox leave storage too.
  for (const name of Object.keys(st.inbox)) if (!present.has(name)) (await s.delete(INBOX_PREFIX + name).catch(() => {}), delete st.inbox[name])
  return n
}

async function setStatus(st: VaultStatus) {
  await store().setJSON(STATUS_KEY, st)
  return st
}

/** Push changed notes. `force` pushes every note even if it looks unchanged. */
export async function syncVault(opts: { force?: boolean } = {}): Promise<VaultStatus> {
  const { token, repo } = await vaultConfig()
  const prev = await readJson<VaultStatus>(STATUS_KEY)
  const base = { at: Date.now(), pushed: 0, total: prev?.total ?? 0, lastPushAt: prev?.lastPushAt, repo }
  if (!token || !repo) return setStatus({ ...base, ok: false, msg: 'Not connected yet: add GITHUB_VAULT_TOKEN and VAULT_REPO to the site settings. Everything is being kept until then.' })
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return setStatus({ ...base, ok: false, msg: 'VAULT_REPO should look like owner/name.' })

  try {
    const gh = new GitHub(token, repo)
    const info = await gh.call('GET', '')
    if (info.status === 404) return setStatus({ ...base, ok: false, msg: `Repository ${repo} was not found, or the token cannot see it.` })
    if (info.status >= 300) return setStatus({ ...base, ok: false, msg: `GitHub refused the token (${info.status}). It may have expired.` })
    if (!info.data.private) return setStatus({ ...base, ok: false, msg: `${repo} is public. The vault holds your journal, so Trillion only syncs to a private repository.` })
    const branch: string = info.data.default_branch || 'main'

    const saved = await readJson<SyncState>(STATE_KEY)
    const st: SyncState = { pushed: opts.force ? {} : saved?.pushed ?? {}, inbox: saved?.inbox ?? {} }

    let ref = await gh.call('GET', `/git/ref/heads/${encodeURIComponent(branch)}`)
    if (ref.status === 404 || ref.status === 409) {
      // Empty repository: the Git Data API needs one commit to exist first.
      await gh.ok('PUT', '/contents/README.md', {
        message: 'Start the Trillion vault',
        content: Buffer.from('# Trillion brain\n\nOpen this folder as an Obsidian vault and start at Home. Trillion keeps it up to date.\n').toString('base64'),
        branch,
      })
      ref = await gh.call('GET', `/git/ref/heads/${encodeURIComponent(branch)}`)
    }
    if (ref.status >= 300) throw new Error(`could not read branch ${branch} (${ref.status})`)

    const pulled = await pullInbox(gh, st, branch)
    const { notes, marks, total } = await collectNotes(st.pushed)
    base.total = total
    // Large first syncs go in batches so one run stays well inside the time limit.
    const changed = Object.entries(notes).slice(0, 400)
    if (!changed.length) {
      await store().setJSON(STATE_KEY, st)
      return setStatus({ ...base, ok: true, msg: pulled ? `Up to date. Picked up ${pulled} inbox note${pulled === 1 ? '' : 's'}.` : 'Up to date.' })
    }

    const headSha: string = ref.data.object.sha
    const head = await gh.ok('GET', `/git/commits/${headSha}`)
    const tree = await gh.ok('POST', '/git/trees', {
      base_tree: head.tree.sha,
      tree: changed.map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })),
    })
    const n = changed.length
    const commit = await gh.ok('POST', '/git/commits', { message: `Trillion update: ${n} note${n === 1 ? '' : 's'}`, tree: tree.sha, parents: [headSha] })
    await gh.ok('PATCH', `/git/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.sha })

    for (const [p] of changed) st.pushed[p] = marks[p]
    await store().setJSON(STATE_KEY, st)
    const more = Object.keys(notes).length - n
    return setStatus({ ...base, ok: true, pushed: n, lastPushAt: Date.now(), msg: `Sent ${n} note${n === 1 ? '' : 's'} to Obsidian${more > 0 ? `; ${more} more go in the next run` : ''}${pulled ? `. Picked up ${pulled} inbox note${pulled === 1 ? '' : 's'}` : ''}.` })
  } catch (e) {
    return setStatus({ ...base, ok: false, msg: e instanceof Error ? e.message : String(e) })
  }
}

export const vaultStatus = () => readJson<VaultStatus>(STATUS_KEY)

/** Where the vault connection was set up from the app (Settings). Never sent back to the browser. */
const CONFIG_KEY = 'secrets/vault'

/** Connection settings: the site's environment variables win; otherwise what was entered in Settings. */
export async function vaultConfig(): Promise<{ token?: string; repo?: string; from: 'env' | 'app' | 'none' }> {
  if (process.env.GITHUB_VAULT_TOKEN && process.env.VAULT_REPO) return { token: process.env.GITHUB_VAULT_TOKEN, repo: process.env.VAULT_REPO.trim(), from: 'env' }
  const c = await readJson<{ token?: string; repo?: string }>(CONFIG_KEY)
  return c?.token && c?.repo ? { token: c.token, repo: c.repo, from: 'app' } : { from: 'none' }
}

/** Check a token and repository with GitHub, then keep them and sync. Returns a plain message on failure. */
export async function connectVault(token: string, repo: string): Promise<{ ok: boolean; msg: string; status?: VaultStatus }> {
  token = token.trim()
  repo = repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '')
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return { ok: false, msg: 'The repository should look like yourname/trillion-brain.' }
  if (token.length < 20 || /\s/.test(token)) return { ok: false, msg: 'That does not look like a GitHub token.' }
  const gh = new GitHub(token, repo)
  const info = await gh.call('GET', '')
  if (info.status === 401) return { ok: false, msg: 'GitHub did not accept that token. Check it was copied in full and has not expired.' }
  if (info.status === 404) return { ok: false, msg: `GitHub says ${repo} does not exist, or the token was not given access to it.` }
  if (info.status >= 300) return { ok: false, msg: `GitHub answered ${info.status}. Try again in a minute.` }
  if (!info.data.private) return { ok: false, msg: `${repo} is public. Make it private first: the vault holds your journal.` }
  if (info.data.permissions && !info.data.permissions.push) return { ok: false, msg: 'The token can read the repository but not write to it. Give it Contents: Read and write.' }
  await store().setJSON(CONFIG_KEY, { token, repo, at: Date.now() })
  await store().delete(STATE_KEY).catch(() => {}) // a new vault gets everything
  const status = await syncVault()
  return { ok: status.ok, msg: status.ok ? `Connected to ${repo}. ${status.msg}` : status.msg, status }
}

export async function disconnectVault() {
  await store().delete(CONFIG_KEY).catch(() => {})
}

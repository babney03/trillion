import { store } from './cycle'

/**
 * Every high-impact US release since the calendar archive began (the hourly vault archive keeps each
 * day's copy of the week's calendar). Built once and topped up, so a request reads one blob most times.
 */
const ARCHIVE = 'vault/archive/news/'
const KEY = 'cache/news-history'
const H = 3_600_000

interface Release { title: string; t: number }
export interface NewsHistory { t: number; days: string[]; from: number | null; releases: Release[] }

export async function newsHistory(now = Date.now()): Promise<NewsHistory> {
  const s = store()
  const cached = (await s.get(KEY, { type: 'json' }).catch(() => null)) as NewsHistory | null
  if (cached && now - cached.t < 6 * H) return cached
  const { blobs } = await s.list({ prefix: ARCHIVE })
  const keys = blobs.map((b) => b.key).filter((k) => /\d{4}-\d{2}-\d{2}$/.test(k)).sort()
  const have = new Set(cached?.days ?? [])
  // Days already read never change, except the last week, which the archive is still filling.
  const recent = new Set(keys.slice(-8))
  const todo = keys.filter((k) => !have.has(k) || recent.has(k))
  const byKey = new Map((cached?.releases ?? []).map((r) => [r.title + r.t, r]))
  for (let i = 0; i < todo.length; i += 10) {
    const days = await Promise.all(todo.slice(i, i + 10).map((k) => s.get(k, { type: 'json' }).catch(() => null) as Promise<{ calendar?: any[] } | null>))
    for (const d of days)
      for (const e of d?.calendar ?? [])
        if (e?.currency === 'USD' && e?.impact === 'High' && typeof e.title === 'string' && Number.isFinite(e.t)) byKey.set(e.title + e.t, { title: e.title, t: e.t })
  }
  // The archive's first day holds that whole week's calendar, so history starts that Sunday evening.
  let from: number | null = null
  if (keys.length) {
    const first = keys[0].slice(-10)
    const d = new Date(`${first}T12:00:00Z`)
    from = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - d.getUTCDay(), 22)
  }
  const out: NewsHistory = { t: now, days: keys, from, releases: [...byKey.values()].sort((a, b) => a.t - b.t) }
  await s.setJSON(KEY, out).catch(() => {})
  return out
}

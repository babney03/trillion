import { useMemo, useState } from 'react'
import { Notice, Seg, Skeleton, Stale } from '../bits'
import { useData, useNow, type CalEvent, type Ipo, type NewsItem, type Section } from '../data'
import { ago, clock, dayLabel, until } from '../format'
import { ResultLine } from '../NewsResult'
import type { NewsResult, Verdict } from '../../news/results'

type View = 'calendar' | 'ipos' | 'markets' | 'energy' | 'crypto' | 'ai' | 'defense'
const VIEWS: [View, string][] = [['calendar', 'Calendar'], ['ipos', 'IPOs'], ['markets', 'Markets'], ['energy', 'Oil & energy'], ['crypto', 'Crypto'], ['ai', 'AI & tech'], ['defense', 'Defense']]

const VERDICT_WORD: Record<Verdict, string> = { hot: 'hotter', soft: 'softer', inline: 'in line', mixed: 'mixed' }

function Calendar({ sec, now, results }: { sec: Section<CalEvent[]>; now: number; results: NewsResult[] }) {
  const [filter, setFilter] = useState<'high' | 'usd' | 'oil' | 'all'>('high')
  const isOil = (e: CalEvent) => /crude|oil|opec|natural gas|gasoline|rig count|petroleum/i.test(e.title)
  const events = (sec.data ?? []).filter((e) =>
    filter === 'all' ? true : filter === 'oil' ? isOil(e) : e.currency === 'USD' && (filter === 'usd' || e.impact === 'High'),
  )
  const days = useMemo(() => {
    const m = new Map<string, CalEvent[]>()
    for (const e of events) {
      const k = dayLabel(e.t)
      m.set(k, [...(m.get(k) ?? []), e])
    }
    return [...m.entries()]
  }, [events])
  const next = events.find((e) => e.t > now)
  const resultOf = (t: number) => results.find((r) => r.t === t)
  const firstAt = new Set(events.filter((e, i) => events.findIndex((x) => x.t === e.t && x.currency === 'USD') === i && e.currency === 'USD').map((e) => e.title + e.t))
  return (
    <section className="section">
      <div className="section-head">
        <Seg label="Filter" value={filter} onChange={setFilter} options={[['high', 'US high impact'], ['usd', 'All US'], ['oil', 'Oil'], ['all', 'All currencies']]} />
        <span className="small muted">Times are in your local time zone.</span>
      </div>
      {!days.length && <div className="empty panel"><strong>Nothing matches this filter this week.</strong>Switch to “All US” or “All currencies” to see lower-impact releases.</div>}
      {days.map(([day, list]) => (
        <div className="section" key={day} style={{ gap: 8 }}>
          <h3>{day}</h3>
          <div className="list">
            {list.map((e) => {
              const r = e.currency === 'USD' && e.t <= now ? resultOf(e.t) : undefined
              const row = r?.rows.find((x) => x.title === e.title)
              return (
              <div className="row" key={e.title + e.t + e.currency} style={{ opacity: e.t < now && !r ? 0.55 : 1 }}>
                <span className="num small muted" style={{ width: 62, flex: 'none' }}>{clock(e.t)}</span>
                <span className="tag" style={{ flex: 'none' }}>{e.currency}</span>
                <span className="grow">
                  {e.title}
                  {(e.forecast || e.previous) && (
                    <span className="tiny faint" style={{ display: 'block' }}>
                      {row?.actual && <strong style={{ color: 'var(--text)', fontWeight: 600 }}>actual {row.actual}{(e.forecast || e.previous) && ' · '}</strong>}
                      {e.forecast && `forecast ${e.forecast}`}{e.forecast && e.previous && ' · '}{e.previous && `previous ${e.previous}`}
                    </span>
                  )}
                  {r && firstAt.has(e.title + e.t) && <ResultLine r={r} />}
                </span>
                {e === next ? (
                  <span className="tag warn">{until(e.t, now)}</span>
                ) : row?.verdict ? (
                  <span className={`tag ${row.verdict === 'inline' ? '' : 'warn'}`}>{VERDICT_WORD[row.verdict]}</span>
                ) : (
                  <span className={`tag ${e.impact === 'High' ? 'bad' : ''}`}>{e.impact}</span>
                )}
              </div>
              )
            })}
          </div>
        </div>
      ))}
    </section>
  )
}

function Ipos({ sec }: { sec: Section<Ipo[]> }) {
  const [status, setStatus] = useState<'upcoming' | 'priced' | 'filed'>('upcoming')
  const rows = (sec.data ?? []).filter((r) => r.status === status)
  return (
    <section className="section">
      <Seg label="IPO status" value={status} onChange={setStatus} options={[['upcoming', 'Upcoming'], ['priced', 'Recently priced'], ['filed', 'Filed']]} />
      {rows.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Company</th><th>Symbol</th><th className="r">Price</th><th className="r">Shares</th><th className="r">Offer size</th><th className="r">Date</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.company + r.date}>
                  <td className="wrap" style={{ fontWeight: 540 }}>{r.company}</td>
                  <td className="num">{r.symbol || '—'}</td>
                  <td className="num r">{r.price ? `$${r.price.replace(' to ', ' to $')}` : '—'}</td>
                  <td className="num r">{r.shares || '—'}</td>
                  <td className="num r">{r.value || '—'}</td>
                  <td className="num r">{r.date || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty panel"><strong>No {status === 'priced' ? 'recently priced' : status} IPOs listed.</strong>{status === 'upcoming' ? 'New listings usually pause around holidays and pick up again after.' : 'Nothing in this group lately.'}</div>
      )}
    </section>
  )
}

function News({ sec, now }: { sec: Section<NewsItem[]>; now: number }) {
  const items = sec.data ?? []
  if (!items.length) return <div className="empty panel"><strong>No headlines right now.</strong>The feeds for this section returned nothing; they are retried every few minutes.</div>
  return (
    <div className="list">
      {items.map((n) => (
        <a className="row" key={n.link} href={n.link} target="_blank" rel="noreferrer noopener">
          <span className="grow">
            {n.title}
            <span className="tiny faint" style={{ display: 'block', marginTop: 2 }}>{n.source} · {ago(n.t, now)}</span>
          </span>
        </a>
      ))}
    </div>
  )
}

export function Intel() {
  const { intel } = useData()
  const now = useNow(30_000)
  const [view, setView] = useState<View>('calendar')
  const sec = intel.data?.sections[view] as Section<any> | undefined
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>News</h1>
          <p>What moves the markets you trade: scheduled data, new listings and the news.</p>
        </div>
        {sec && <Stale t={sec.t} why={sec.stale} />}
      </div>
      <Seg label="Section" value={view} onChange={setView} options={VIEWS} />
      {!intel.data ? (
        intel.error ? <Notice bad>{intel.error}</Notice> : <Skeleton rows={7} />
      ) : !sec || sec.data === null ? (
        <Notice bad>This section could not be loaded{sec?.stale ? ` (${sec.stale})` : ''}. It is retried automatically.</Notice>
      ) : view === 'calendar' ? (
        <Calendar sec={sec} now={now} results={intel.data.sections.results?.data ?? []} />
      ) : view === 'ipos' ? (
        <Ipos sec={sec} />
      ) : (
        <News sec={sec} now={now} />
      )}
    </div>
  )
}

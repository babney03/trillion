import { useState } from 'react'
import { Notice, Seg, Skeleton, Stale } from '../bits'
import { useData, useNow, type Pool } from '../data'
import { fmtAuto, fmtCompact, fmtPct, tone } from '../format'
import { ageLabel, readTrend } from '../trend'

type PoolView = 'trending' | 'solana' | 'fresh'

const poolLink = (p: Pool) => `https://www.geckoterminal.com/${p.network}/pools/${p.pool}`
const fomoLink = (mint: string) => `https://fomo.family/tokens/solana/${mint}`

function Pools({ pools, now }: { pools: Pool[]; now: number }) {
  const rows = pools.map((p) => ({ p, r: readTrend(p, now) })).sort((a, b) => b.r.score - a.r.score)
  if (!rows.length) return <div className="empty panel"><strong>Nothing clears the bar right now.</strong>New pools are only listed once they are trending and hold at least $20k of liquidity.</div>
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Token</th><th className="r">Score</th><th className="r">Price</th><th className="r">1h</th><th className="r">24h</th>
            <th className="r">Buyers / sellers, 1h</th><th className="r">Volume, 1h</th><th className="r">Liquidity</th><th className="r">Age</th><th>Watch for</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ p, r }) => (
            <tr key={p.network + p.pool}>
              <td>
                <a href={poolLink(p)} target="_blank" rel="noreferrer noopener" style={{ fontWeight: 580 }}>{p.symbol}</a>
                <span className="tiny faint" style={{ display: 'block' }}>
                  {p.name.slice(0, 28)} · {p.network}
                  {p.network === 'solana' && p.token && <> · <a href={fomoLink(p.token)} target="_blank" rel="noreferrer noopener">open on fomo</a></>}
                </span>
              </td>
              <td className="num r" style={{ fontWeight: 600, color: r.score >= 60 ? 'var(--accent-strong)' : undefined }}>{r.score}</td>
              <td className="num r">${fmtAuto(p.price)}</td>
              <td className={`num r ${tone(p.chg.h1)}`}>{fmtPct(p.chg.h1, 1)}</td>
              <td className={`num r ${tone(p.chg.h24)}`}>{fmtPct(p.chg.h24, 1)}</td>
              <td className="num r">{p.tx.h1 ? `${p.tx.h1.buyers} / ${p.tx.h1.sellers}` : '—'}</td>
              <td className="num r">{fmtCompact(p.vol.h1)}</td>
              <td className="num r">{fmtCompact(p.liquidity)}</td>
              <td className="num r">{ageLabel(r.ageH)}</td>
              <td className="small" style={{ whiteSpace: 'normal', minWidth: 110 }}>{r.flags.length ? <span className="down">{r.flags.join(', ')}</span> : <span className="faint">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Trends() {
  const { trends } = useData()
  const now = useNow(30_000)
  const [view, setView] = useState<PoolView>('solana')
  const t = trends.data
  const sec = t?.sections[view]

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Trends</h1>
          <p>What is getting attention on-chain right now, with the risks stated next to it.</p>
        </div>
      </div>
      {!t ? (
        trends.error ? <Notice bad>{trends.error}</Notice> : <Skeleton rows={8} />
      ) : (
        <>
          <section className="section">
            <div className="section-head">
              <h2>On-chain pools</h2>
              <span className="cluster">
                {sec && <Stale t={sec.t} why={sec.stale} />}
                <Seg label="Pools" value={view} onChange={setView} options={[['solana', 'Trending on Solana'], ['trending', 'All chains'], ['fresh', 'Under 3 days old']]} />
              </span>
            </div>
            {sec?.data ? <Pools pools={sec.data} now={now} /> : <Notice bad>Pool data is unavailable{sec?.stale ? ` (${sec.stale})` : ''}.</Notice>}
            <p className="small faint prose">
              Score is a 0–100 read of activity: how many distinct buyers, buy pressure, turnover against liquidity, measured momentum and how new the pool is. It describes attention, not value. Most new tokens go to zero.
            </p>
          </section>

          <section className="section">
            <div className="section-head">
              <h2>Most searched coins</h2>
              {t.sections.coins && <Stale t={t.sections.coins.t} why={t.sections.coins.stale} />}
            </div>
            {t.sections.coins?.data ? (
              <div className="list">
                {t.sections.coins.data.map((c) => (
                  <a className="row" key={c.id} href={`https://www.coingecko.com/en/coins/${c.id}`} target="_blank" rel="noreferrer noopener">
                    {c.thumb && <img src={c.thumb} alt="" width={26} height={26} style={{ borderRadius: '50%', flex: 'none' }} loading="lazy" />}
                    <span className="grow clip"><span style={{ fontWeight: 580 }}>{c.name}</span> <span className="small faint">{c.symbol}{c.rank ? ` · rank ${c.rank}` : ''}</span></span>
                    <span className="num small muted">${fmtAuto(c.price)}</span>
                    <span className={`num ${tone(c.change24h)}`} style={{ minWidth: 72, textAlign: 'right' }}>{fmtPct(c.change24h, 1)}</span>
                  </a>
                ))}
              </div>
            ) : <Notice bad>CoinGecko trending is unavailable right now.</Notice>}
          </section>
        </>
      )}
    </div>
  )
}

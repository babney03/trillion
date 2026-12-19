import { MARKETS } from '../data/candles'
import { leanOf, leanWords, reacting, RESULT_MARKETS, type NewsResult } from '../news/results'
import { fmtPct, tone } from './format'

/** Under a release that's out: what the numbers mean for each market and how they've moved since. */
export function ResultLine({ r }: { r: NewsResult }) {
  const lean = leanWords(leanOf(r.verdict))
  const moved = RESULT_MARKETS.filter((m) => r.moves[m])
  if (!lean && !moved.length) return null
  return (
    <span className="tiny" style={{ display: 'block', marginTop: 4 }}>
      {lean && <span style={{ display: 'block' }}>{lean[0].toUpperCase() + lean.slice(1)}.</span>}
      {moved.length > 0 && (
        <span className="muted">
          Since release:{' '}
          {moved.map((m, i) => (
            <span key={m}>
              {i > 0 && ' · '}
              {MARKETS[m].short} <span className={`num ${reacting(m, r.moves[m]) ? tone(r.moves[m]!.pct) : ''}`}>{fmtPct(r.moves[m]!.pct)}</span>
            </span>
          ))}
        </span>
      )}
    </span>
  )
}


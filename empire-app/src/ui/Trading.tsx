import { CaretRight, NotePencil } from '@phosphor-icons/react'
import type { CSSProperties } from 'react'
import { weekdayShort } from '../data/dates'
import { useStore } from '../data/store'
import { money, tone } from './util'

export function Trading() {
  const { data, say } = useStore()
  const last = data.results[data.results.length - 1]
  const sum = data.results.reduce((s, r) => s + r.pnl, 0)
  const all = data.results.map((r) => r.pnl)
  const most = Math.max(1, ...all.map(Math.abs))
  const scale = { '--up': Math.max(0, ...all) / most, '--down': Math.max(0, ...all.map((v) => -v)) / most } as CSSProperties
  return (
    <div className="trading">
      <header>
        <p>Today<b data-tone={tone(last.pnl)}>{money(last.pnl)}</b><small>{last.trades} {last.trades === 1 ? 'trade' : 'trades'}</small></p>
        <p>Last 5 days<b data-tone={tone(sum)}>{money(sum)}</b></p>
        <button className="btn gold" onClick={() => say('The trading journal is built after Health and Calendar')}><NotePencil size={18} />Journal today<CaretRight size={14} weight="bold" /></button>
      </header>
      <div className="pnl" style={scale}>
        {data.results.map((r) => (
          <div key={r.day} data-tone={tone(r.pnl)} style={{ '--h': Math.abs(r.pnl) / most } as CSSProperties}>
            <div><b>{r.pnl ? money(r.pnl) : 'No trade'}</b><i /></div>
            <span>{weekdayShort(r.day)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

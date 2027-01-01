import { Barbell, Bank, CalendarDots, ChartLineUp, CloudSlash, GearSix, Handshake, SunHorizon, type Icon } from '@phosphor-icons/react'
import { useStore } from '../data/store'
import { ask } from './shell'

export type Area = 'today' | 'health' | 'calendar' | 'trading' | 'wealth' | 'business'

export const AREAS: { id: Area; label: string; icon: Icon; soon?: string }[] = [
  { id: 'today', label: 'Today', icon: SunHorizon },
  { id: 'health', label: 'Health', icon: Barbell },
  { id: 'calendar', label: 'Calendar', icon: CalendarDots },
  { id: 'trading', label: 'Trading', icon: ChartLineUp, soon: 'Built next: every day’s result and your journal, linked to Trillion.' },
  { id: 'wealth', label: 'Wealth', icon: Bank, soon: 'Built after Trading: net worth, money in and out, and prop firm accounts.' },
  { id: 'business', label: 'Business', icon: Handshake, soon: 'Built after Trading, starting with Lumber Boys jobs, quotes and money.' },
]

export function Nav({ area, go }: { area: Area; go: (a: Area) => void }) {
  return (
    <nav className="nav panel" aria-label="Areas">
      {AREAS.map(({ id, label, icon: I }) => (
        <button key={id} aria-current={id === area ? 'page' : undefined} onClick={() => go(id)}>
          <I size={24} weight={id === area ? 'fill' : 'regular'} />
          <span>{label}</span>
        </button>
      ))}
      <Gear />
    </nav>
  )
}

/** Settings, and the one place that says when this device is not in step with the others. */
export function Gear() {
  const { status } = useStore()
  const off = status === 'offline' || status === 'error'
  return (
    <button type="button" className="gear" onClick={() => ask({ kind: 'settings' })} aria-label={off ? 'Settings. Not synced yet, saved on this device' : 'Settings'}>
      {off ? <CloudSlash size={22} /> : <GearSix size={22} />}
      <span>{off ? 'Offline' : 'Settings'}</span>
    </button>
  )
}

import { Barbell, Bank, CalendarDots, ChartLineUp, CircleHalf, Handshake, Moon, Sun, SunHorizon, type Icon } from '@phosphor-icons/react'
import type { SkyChoice } from './Backdrop'

export type Area = 'today' | 'health' | 'calendar' | 'trading' | 'wealth' | 'business'

export const AREAS: { id: Area; label: string; icon: Icon; soon: string }[] = [
  { id: 'today', label: 'Today', icon: SunHorizon, soon: '' },
  { id: 'health', label: 'Health', icon: Barbell, soon: 'Built next, with the barcode scanner and your saved meals.' },
  { id: 'calendar', label: 'Calendar', icon: CalendarDots, soon: 'Built next, with reminders on your laptop and phone.' },
  { id: 'trading', label: 'Trading', icon: ChartLineUp, soon: 'Built after that, on the same journal as Trillion.' },
  { id: 'wealth', label: 'Wealth', icon: Bank, soon: 'Built last, with net worth, money in and out, and prop firm costs.' },
  { id: 'business', label: 'Business', icon: Handshake, soon: 'Built last, starting with Lumber Boys jobs and money.' },
]

const SKY: Record<SkyChoice, { icon: Icon; label: string }> = {
  auto: { icon: CircleHalf, label: 'Auto' },
  day: { icon: Sun, label: 'Day' },
  night: { icon: Moon, label: 'Night' },
}

export function Nav({ area, go, choice, cycle }: { area: Area; go: (a: Area) => void; choice: SkyChoice; cycle: () => void }) {
  const S = SKY[choice]
  return (
    <nav className="nav panel" aria-label="Areas">
      {AREAS.map(({ id, label, icon: I }) => (
        <button key={id} aria-current={id === area ? 'page' : undefined} onClick={() => go(id)}>
          <I size={24} weight={id === area ? 'fill' : 'regular'} />
          <span>{label}</span>
        </button>
      ))}
      <button className="sky" onClick={cycle} aria-label={`Painting: ${S.label}. Change`}>
        <S.icon size={22} />
        <span>{S.label}</span>
      </button>
    </nav>
  )
}

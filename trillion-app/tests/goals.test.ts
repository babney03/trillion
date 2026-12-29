import { describe, expect, it } from 'vitest'
import { cleanGoal, dailyFor, dayScore, daysLeft, streak, tick, upsertGoal, type Goal } from '../src/journal/goals'

// Made-up goals only.
const at = (d: string) => Date.parse(`${d}T08:00:00`)
const daily = (id: string, created: string, x: Partial<Goal> = {}): Goal => ({ id, horizon: 'daily', text: `Daily ${id}`, createdAt: at(created), updatedAt: 0, ...x })

describe('goals', () => {
  it('cleans a goal and refuses empty ones', () => {
    expect(cleanGoal({ horizon: 'long', text: '  ' }, 1)).toBe('Write the goal first.')
    expect(cleanGoal({ horizon: 'weekly', text: 'x' }, 1)).toBe('Pick long term, short term or daily.')
    const g = cleanGoal({ id: 'g1', horizon: 'short', text: ' Ten  sessions in my plan ', by: '2026-12-31', progress: 140, date: '2026-12-10' }, 5) as Goal
    expect(g).toEqual({ id: 'g1', horizon: 'short', text: 'Ten sessions in my plan', by: '2026-12-31', progress: 100, createdAt: 5, updatedAt: 5 })
    const d = cleanGoal({ id: 'd1', horizon: 'daily', text: 'Checklist first', date: '2026-12-10', by: '2027-01-01', progress: 50 }, 5) as Goal
    expect(d).toEqual({ id: 'd1', horizon: 'daily', text: 'Checklist first', date: '2026-12-10', createdAt: 5, updatedAt: 5 })
  })

  it('keeps the creation time when a goal is edited', () => {
    const first = cleanGoal({ id: 'g1', horizon: 'long', text: 'Get funded' }, 10) as Goal
    const edited = cleanGoal({ id: 'g1', horizon: 'long', text: 'Get funded on a 50K', createdAt: 99 }, 20) as Goal
    expect(upsertGoal(upsertGoal([], first) as Goal[], edited)).toEqual([{ ...edited, createdAt: 10 }])
  })

  it('applies repeating daily goals from the day they were made, and one-offs on their day', () => {
    const goals = [daily('a', '2026-12-01'), daily('b', '2026-12-09'), daily('c', '2026-12-01', { date: '2026-12-08' })]
    expect(dailyFor(goals, '2026-12-08').map((g) => g.id)).toEqual(['a', 'c'])
    expect(dailyFor(goals, '2026-12-09').map((g) => g.id)).toEqual(['a', 'b'])
  })

  it('ticks and unticks, and counts the streak back from today', () => {
    const goals = [daily('a', '2026-12-01'), daily('b', '2026-12-01')]
    let ticks = {}
    for (const d of ['2026-12-07', '2026-12-08', '2026-12-09']) ticks = tick(tick(ticks, d, 'a', true), d, 'b', true)
    ticks = tick(ticks, '2026-12-05', 'a', true)
    // Today still open: the streak counts from yesterday.
    expect(streak(goals, ticks, '2026-12-10')).toBe(3)
    ticks = tick(tick(ticks, '2026-12-10', 'a', true), '2026-12-10', 'b', true)
    expect(dayScore(goals, ticks, '2026-12-10')).toEqual({ done: 2, total: 2 })
    expect(streak(goals, ticks, '2026-12-10')).toBe(4)
    ticks = tick(ticks, '2026-12-10', 'b', false)
    expect(dayScore(goals, ticks, '2026-12-10')).toEqual({ done: 1, total: 2 })
    expect(streak(goals, ticks, '2026-12-10')).toBe(3)
    // A missed day breaks it.
    expect(streak(goals, tick(ticks, '2026-12-08', 'a', false), '2026-12-10')).toBe(1)
  })

  it('counts days to a target date', () => {
    expect(daysLeft('2026-12-31', '2026-12-10')).toBe(21)
    expect(daysLeft('2026-12-01', '2026-12-10')).toBe(-9)
  })
})

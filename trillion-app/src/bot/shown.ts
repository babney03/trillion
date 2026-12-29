import { STRATEGIES } from '../engine/strategies'
import type { BotState, Track } from './types'

/**
 * Tracks the app shows: the live strategies, on markets where they trade paper money now or have before
 * (so a strategy that is resting does not vanish). Research strategies, lab versions and markets still
 * learning in shadow stay in the background, where the research agents and the Obsidian notes follow them.
 */
export const onApp = (t: Pick<Track, 'strategy' | 'candidate' | 'status' | 'takenN'>): boolean =>
  !STRATEGIES[t.strategy].research && !t.candidate && (t.status === 'active' || t.takenN > 0)

/** "VWAP + EMA scalper hit its daily loss limit", or null while every strategy may still trade today. */
export function limitHit(s: Pick<BotState, 'day'>): string | null {
  if (s.day.halted) return 'daily loss limit reached'
  const names = (s.day.stopped ?? []).map((id) => STRATEGIES[id].name)
  return names.length ? `${names.join(' and ')} hit ${names.length > 1 ? 'their' : 'its'} daily loss limit` : null
}

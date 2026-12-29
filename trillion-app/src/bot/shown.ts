import { STRATEGIES } from '../engine/strategies'
import type { Track } from './types'

/**
 * Tracks the app shows: the live strategies, on markets where they trade paper money now or have before
 * (so a strategy that is resting does not vanish). Research strategies, lab versions and markets still
 * learning in shadow stay in the background, where the research agents and the Obsidian notes follow them.
 */
export const onApp = (t: Pick<Track, 'strategy' | 'candidate' | 'status' | 'takenN'>): boolean =>
  !STRATEGIES[t.strategy].research && !t.candidate && (t.status === 'active' || t.takenN > 0)

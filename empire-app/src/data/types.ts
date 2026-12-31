/** A calendar day in local time, YYYY-MM-DD. */
export type Day = string

export type EventKind = 'health' | 'trading' | 'business' | 'personal'

export interface CalEvent {
  id: string
  day: Day
  title: string
  /** Minutes after midnight. Without a start it is an all-day entry. An end past 1440 runs into the next day. */
  start?: number
  end?: number
  kind: EventKind
}

export interface Macros {
  kcal: number
  protein: number
  carbs: number
  fat: number
  sugar: number
}

export interface Meal extends Macros {
  id: string
  name: string
}

export interface FoodEntry extends Macros {
  id: string
  name: string
  /** Minutes after midnight. */
  at: number
}

/** Daily targets. Sugar is a ceiling, the rest are aims. */
export interface Goals extends Macros {
  waterMl: number
}

/** The checklist items ticked by hand. The others tick themselves. */
export type ManualItem = 'gym' | 'study' | 'read' | 'sleep' | 'stretch' | 'meditate'
export type AutoItem = 'kcal' | 'protein' | 'water' | 'journal'

export interface DayLog {
  waterMl: number
  food: FoodEntry[]
  ticks: Partial<Record<ManualItem, boolean>>
  journaled: boolean
}

export interface DayResult {
  day: Day
  pnl: number
  trades: number
}

export interface Data {
  goals: Goals
  meals: Meal[]
  events: CalEvent[]
  today: DayLog
  /** Trading result per day, from the journal shared with Trillion. */
  results: DayResult[]
}

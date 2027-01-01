/** A calendar day in local time, YYYY-MM-DD. */
export type Day = string

/** Every kind of entry. One table, one way to sync. */
export const KINDS = ['water', 'food', 'tick', 'event', 'meal', 'product', 'setting'] as const
export type Kind = (typeof KINDS)[number]

/** One saved entry. The newest edit wins; a deleted one is kept as a marker so other devices hear about it. */
export interface Rec<T = any> {
  id: string
  kind: Kind
  /** The day it belongs to, "*" for something that repeats, "" for no day. */
  day: string
  data: T
  updatedAt: number
  deleted?: boolean
}

export type EventKind = 'health' | 'trading' | 'business' | 'personal'
export type Repeat = 'day' | 'weekday' | 'week' | 'month' | 'year'

export interface CalEvent {
  id: string
  /** The day it is on, or the first day when it repeats. */
  day: Day
  title: string
  /** Minutes after midnight. Without a start it is an all-day entry. An end past 1440 runs into the next day. */
  start?: number
  end?: number
  kind: EventKind
  repeat?: Repeat
  /** Last day of a repeating event. */
  until?: Day
  /** Days a repeating event is left out. */
  skip?: Day[]
  /** Minutes of warning. Null for none. */
  remind: number | null
  note?: string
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

/** A packaged food, by barcode. Numbers are per 100 g or ml. */
export interface Product {
  code: string
  name: string
  brand?: string
  per100: Macros
  /** Grams or ml in one serving. */
  serving?: number
  servingText?: string
}

/** Daily targets. Sugar is a ceiling, the rest are aims. */
export interface Goals extends Macros {
  waterMl: number
}

/** The checklist items ticked by hand. The others tick themselves. */
export const MANUAL = ['gym', 'study', 'read', 'sleep', 'stretch', 'meditate', 'journal'] as const
export type ManualItem = (typeof MANUAL)[number]
export type AutoItem = 'kcal' | 'protein' | 'water'

export interface DayLog {
  waterMl: number
  food: FoodEntry[]
  ticks: Partial<Record<ManualItem, boolean>>
}

export interface Profile {
  name: string
}
export interface Prefs {
  /** Minutes of warning given to a new event. */
  remind: number | null
}

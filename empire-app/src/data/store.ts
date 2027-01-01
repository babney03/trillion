import { useSyncExternalStore } from 'react'
import { api, Offline, Refused } from './api'
import { dayOf, minutesOf } from './dates'
import * as db from './db'
import { merge, stamp, type Local } from './merge'
import { MANUAL, type CalEvent, type Day, type DayLog, type FoodEntry, type Goals, type Kind, type Macros, type ManualItem, type Meal, type Prefs, type Product, type Profile, type Rec } from './types'

/**
 * Everything the owner entered, in memory. A change shows at once, is saved on this device, then goes to the
 * server; what other devices changed comes back the same way.
 */
const recs = new Map<string, Local>()
let since = 0
export type Status = 'saved' | 'saving' | 'offline' | 'signed-out' | 'error'
let status: Status = 'saved'
/** True once the server has answered, so an empty app can be told from one still loading. */
let synced = false
let view = makeView()
const hear = new Set<() => void>()
const tell = () => {
  view = makeView()
  for (const f of hear) f()
}
const subscribe = (f: () => void) => (hear.add(f), () => void hear.delete(f))

export const newId = (): string => crypto.randomUUID()

export async function start(): Promise<boolean> {
  try {
    const d = await db.load()
    for (const r of d.recs) recs.set(r.id, r)
    since = d.since
  } catch (e) {
    // A private window can refuse storage. The app still works from the server.
    console.error('This device can’t keep its own copy', e)
  }
  tell()
  return recs.size > 0
}

function write(kind: Kind, id: string, day: string, data: unknown, deleted = false): void {
  const r: Local = { id, kind, day, data, updatedAt: stamp(recs.get(id), Date.now()), dirty: true, ...(deleted ? { deleted } : {}) }
  recs.set(id, r)
  db.save([r]).catch((e) => console.error('not saved on this device', e))
  tell()
  queue()
}

/** Saves an entry. Returns what takes it back. */
export function put(kind: Kind, id: string, day: string, data: unknown): () => void {
  const was = recs.get(id)
  write(kind, id, day, data)
  return () => write(kind, id, was?.day ?? day, was?.data ?? data, was ? was.deleted : true)
}
export function drop(id: string): () => void {
  const was = recs.get(id)
  if (!was || was.deleted) return () => {}
  write(was.kind, id, was.day, was.data, true)
  return () => write(was.kind, id, was.day, was.data)
}

// --- Syncing
let timer: ReturnType<typeof setTimeout> | undefined
let running: Promise<void> | null = null
let again = false
const queue = (ms = 500) => {
  clearTimeout(timer)
  timer = setTimeout(() => void sync(), ms)
}
export const unsynced = () => [...recs.values()].filter((r) => r.dirty).length

export function sync(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  return (running = run().finally(() => {
    running = null
    if (again) {
      again = false
      queue(50)
    }
  }))
}

async function run() {
  const set = (s: Status) => {
    if (s === status) return
    status = s
    tell()
  }
  try {
    for (;;) {
      const mine = [...recs.values()].filter((r) => r.dirty).slice(0, 200)
      if (mine.length) set('saving')
      const now = new Date()
      const d = await api<{ seq: number; more: boolean; records: Rec[] }>('sync', {
        since,
        changes: mine.map(({ dirty: _, ...r }) => r),
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        clock: `${dayOf(now)} ${minutesOf(now)}`,
      })
      const touched: Local[] = []
      const keep = (r: Local) => {
        recs.set(r.id, r)
        touched.push(r)
      }
      for (const sent of mine) {
        const r = recs.get(sent.id)
        if (r?.dirty && r.updatedAt === sent.updatedAt) {
          const { dirty: _, ...clean } = r
          keep(clean)
        }
      }
      for (const r of d.records) {
        const { deleted, ...rest } = r
        const next = merge(recs.get(r.id), deleted ? r : rest)
        if (next !== recs.get(r.id)) keep(next)
      }
      since = d.seq
      await db.save(touched, since).catch(() => {})
      if (touched.length) tell()
      if (!d.more && !unsynced()) break
    }
    if (!synced) {
      synced = true
      tell()
    }
    set('saved')
  } catch (e) {
    set(e instanceof Refused && e.status === 401 ? 'signed-out' : e instanceof Offline ? 'offline' : 'error')
    if (status === 'error') console.error('sync', e)
    if (status !== 'signed-out') queue(30_000)
  }
}

/** Keeps in step while the app is on screen. */
export function keepInStep(): () => void {
  const now = () => document.visibilityState === 'visible' && void sync()
  const t = setInterval(now, 60_000)
  document.addEventListener('visibilitychange', now)
  addEventListener('online', now)
  void sync()
  return () => {
    clearInterval(t)
    document.removeEventListener('visibilitychange', now)
    removeEventListener('online', now)
  }
}

/** Forgets everything on this device. The server keeps its copy. */
export async function forget() {
  clearTimeout(timer)
  await db.wipe().catch(() => {})
  recs.clear()
  since = 0
  tell()
}
export const everything = () => [...recs.values()].filter((r) => !r.deleted).map(({ dirty: _, ...r }) => r)

// --- Reading
function makeView() {
  const by: Partial<Record<Kind, Rec[]>> = {}
  const days = new Map<string, Rec[]>()
  for (const r of recs.values()) {
    if (r.deleted) continue
    ;(by[r.kind] ??= []).push(r)
    if (r.kind === 'water' || r.kind === 'food' || r.kind === 'tick') days.get(r.day)?.push(r) ?? days.set(r.day, [r])
  }
  const setting = <T>(id: string) => recs.get(`setting:${id}`)?.data as T | undefined
  const logs = new Map<string, DayLog>()
  return {
    status,
    synced,
    goals: setting<Goals>('goals'),
    name: setting<Profile>('profile')?.name ?? '',
    prefs: setting<Prefs>('prefs') ?? { remind: 15 },
    meals: (by.meal ?? []).map((r) => ({ ...r.data, id: r.id }) as Meal).sort((a, b) => a.name.localeCompare(b.name)),
    events: (by.event ?? []).map((r) => ({ ...r.data, id: r.id }) as CalEvent),
    product: (code: string) => {
      const r = recs.get(`product:${code}`)
      return r && !r.deleted ? (r.data as Product) : undefined
    },
    water: (day: Day) => (days.get(day) ?? []).filter((r) => r.kind === 'water').map((r) => ({ id: r.id, ...(r.data as { ml: number; at: number }) })).sort((a, b) => b.at - a.at),
    log(day: Day): DayLog {
      let l = logs.get(day)
      if (!l) {
        l = { waterMl: 0, food: [], ticks: {} }
        for (const r of days.get(day) ?? []) {
          if (r.kind === 'water') l.waterMl += r.data.ml
          else if (r.kind === 'food') l.food.push({ ...r.data, id: r.id })
          else l.ticks[r.data.item as ManualItem] = r.data.done
        }
        l.food.sort((a, b) => a.at - b.at)
        logs.set(day, l)
      }
      return l
    },
  }
}
export type View = ReturnType<typeof makeView>
export const useStore = (): View => useSyncExternalStore(subscribe, () => view)
export const getView = () => view

// --- Changing. Each returns what takes it back.
const macros = (m: Macros): Macros => ({ kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat, sugar: m.sugar })
export const act = {
  water: (day: Day, ml: number, at: number) => put('water', newId(), day, { ml, at }),
  eat: (day: Day, f: Macros & { name: string }, at: number) => put('food', newId(), day, { name: f.name, ...macros(f), at }),
  editFood: (day: Day, f: FoodEntry) => put('food', f.id, day, { name: f.name, ...macros(f), at: f.at }),
  tick: (day: Day, item: ManualItem, done: boolean) => put('tick', `tick:${day}:${item}`, day, { item, done }),
  meal: (m: Macros & { name: string }, id = newId()) => put('meal', id, '', { name: m.name, ...macros(m) }),
  product: (p: Product) => put('product', `product:${p.code}`, '', p),
  event: ({ id, ...e }: CalEvent) => put('event', id, e.repeat ? '*' : e.day, e),
  setting: (id: 'goals' | 'profile' | 'prefs', data: Goals | Profile | Prefs) => put('setting', `setting:${id}`, '', data),
}
export const isManual = (id: string): id is ManualItem => (MANUAL as readonly string[]).includes(id)

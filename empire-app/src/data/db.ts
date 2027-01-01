import type { Local } from './merge'

/** This device's own copy, in the browser's database, so the app opens and saves without a connection. */
let open: Promise<IDBDatabase> | null = null
const db = () =>
  (open ??= new Promise((ok, no) => {
    const r = indexedDB.open('empire', 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('recs', { keyPath: 'id' })
      r.result.createObjectStore('kv')
    }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  }))

const done = (t: IDBTransaction) =>
  new Promise<void>((ok, no) => {
    t.oncomplete = () => ok()
    t.onerror = t.onabort = () => no(t.error)
  })
const ask = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, no) => {
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })

export async function load(): Promise<{ recs: Local[]; since: number }> {
  const t = (await db()).transaction(['recs', 'kv'])
  const [recs, since] = await Promise.all([ask(t.objectStore('recs').getAll() as IDBRequest<Local[]>), ask(t.objectStore('kv').get('since') as IDBRequest<number | undefined>)])
  return { recs, since: since ?? 0 }
}

export async function save(recs: Local[], since?: number): Promise<void> {
  const t = (await db()).transaction(['recs', 'kv'], 'readwrite')
  for (const r of recs) t.objectStore('recs').put(r)
  if (since !== undefined) t.objectStore('kv').put(since, 'since')
  return done(t)
}

export async function wipe(): Promise<void> {
  const t = (await db()).transaction(['recs', 'kv'], 'readwrite')
  t.objectStore('recs').clear()
  t.objectStore('kv').clear()
  return done(t)
}

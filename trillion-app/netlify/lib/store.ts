import { getStore } from '@netlify/blobs'
import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, mkdirSync } from 'node:fs'
import { open, readdir, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'

/** The storage Trillion needs. Netlify Blobs and the private server's disk both provide it. */
export interface BlobStore {
  get(key: string, o: { type: 'json' }): Promise<any>
  get(key: string, o: { type: 'text' }): Promise<string | null>
  set(key: string, value: string): Promise<unknown>
  setJSON(key: string, value: unknown): Promise<unknown>
  delete(key: string): Promise<void>
  list(o?: { prefix?: string }): Promise<{ blobs: { key: string; etag: string }[] }>
}

const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT'

/**
 * One file per key, all in one private folder. The key is escaped into the file name, so a key can
 * never point outside it. A write lands whole or not at all: it goes to a temporary file first and is
 * renamed into place, so a power cut leaves the previous version.
 */
export function fileStore(dir: string): BlobStore {
  const blobs = join(dir, 'blobs')
  const tmp = join(dir, 'tmp')
  for (const d of [dir, blobs, tmp]) mkdirSync(d, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  const file = (key: string) => {
    const name = encodeURIComponent(key)
    if (!key || key === '.' || key === '..' || name.length > 240) throw new Error(`Bad storage key: ${key.slice(0, 80)}`)
    return join(blobs, name)
  }
  const read = (key: string) => readFile(file(key), 'utf8').catch((e) => (missing(e) ? null : Promise.reject(e)))
  const set = async (key: string, value: string) => {
    const to = file(key)
    const from = join(tmp, randomUUID())
    try {
      const f = await open(from, 'w', 0o600)
      try {
        await f.writeFile(value)
        await f.sync()
      } finally {
        await f.close()
      }
      await rename(from, to)
    } catch (e) {
      await rm(from, { force: true })
      throw e
    }
  }
  return {
    async get(key: string, o: { type: 'json' | 'text' }): Promise<any> {
      const text = await read(key)
      return text === null || o.type === 'text' ? text : JSON.parse(text)
    },
    set,
    setJSON: (key, value) => set(key, JSON.stringify(value)),
    delete: (key) => rm(file(key), { force: true }),
    async list({ prefix = '' } = {}) {
      const keys = (await readdir(blobs)).map(decodeURIComponent).filter((k) => k.startsWith(prefix)).sort()
      const out: { key: string; etag: string }[] = []
      for (const key of keys) {
        const text = await read(key)
        if (text !== null) out.push({ key, etag: `"${createHash('sha256').update(text).digest('hex').slice(0, 32)}"` })
      }
      return { blobs: out }
    },
  }
}

let local: { dir: string; store: BlobStore } | null = null

/** On the private server TRILLION_DATA names the data folder; without it, Netlify Blobs. */
export function store(): BlobStore {
  const dir = process.env.TRILLION_DATA
  if (!dir) return getStore({ name: 'trillion', consistency: 'strong' }) as unknown as BlobStore
  if (local?.dir !== dir) local = { dir, store: fileStore(dir) }
  return local.store
}

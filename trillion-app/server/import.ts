import { getStore } from '@netlify/blobs'
import { cp, mkdir, rename, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileStore } from '../netlify/lib/store'

/**
 * Copies Trillion's data from the old Netlify site to this server. The old site is only read.
 * Left behind on purpose: saved logins (reconnect them in Settings), phone registrations (they only
 * work from the old address) and the Obsidian sync position (the new connection starts its own).
 */
export const skip = (key: string) => key.startsWith('secrets/') || ['alerts/subs', 'vault/state', 'vault/status'].includes(key)

interface Source {
  list(): Promise<{ blobs: { key: string }[] }>
  get(key: string, o: { type: 'text' }): Promise<string | null>
}

export async function importAll(from: Source, dir: string, now = new Date()): Promise<{ copied: number; skipped: number; previous: string | null }> {
  const { blobs } = await from.list()
  const keys = blobs.map((b) => b.key).filter((k) => !skip(k))
  if (!keys.includes('bot/state')) throw new Error('The old site has no bot data, so nothing was copied.')
  const staging = join(dir, 'import')
  await rm(staging, { recursive: true, force: true })
  const to = fileStore(staging)
  for (let i = 0; i < keys.length; i += 8) {
    await Promise.all(
      keys.slice(i, i + 8).map(async (k) => {
        const text = await from.get(k, { type: 'text' })
        if (text === null) throw new Error(`${k} could not be read, so nothing was changed.`)
        await to.set(k, text)
        if ((await to.get(k, { type: 'text' })) !== text) throw new Error(`${k} did not copy correctly, so nothing was changed.`)
      }),
    )
  }
  // This server's own logins and phones survive a second import.
  const mine = fileStore(dir)
  for (const { key } of (await mine.list()).blobs) if (skip(key)) await to.set(key, (await mine.get(key, { type: 'text' }))!)
  const blobsDir = join(dir, 'blobs')
  let previous: string | null = null
  if ((await mine.list()).blobs.length) {
    previous = join(dir, 'before-import', now.toISOString().replace(/[:.]/g, '-'))
    await mkdir(join(dir, 'before-import'), { recursive: true, mode: 0o700 })
    await cp(blobsDir, previous, { recursive: true })
  }
  const old = join(dir, 'blobs.old')
  await rm(old, { recursive: true, force: true })
  if (existsSync(blobsDir)) await rename(blobsDir, old)
  await rename(join(staging, 'blobs'), blobsDir)
  await rm(old, { recursive: true, force: true })
  await rm(staging, { recursive: true, force: true })
  return { copied: keys.length, skipped: blobs.length - keys.length, previous }
}

async function main() {
  const dir = process.env.TRILLION_DATA
  const token = process.env.NETLIFY_AUTH_TOKEN
  const name = process.env.NETLIFY_SITE ?? 'trillion-hq'
  if (!dir || !token) throw new Error('Both the data folder and the Netlify token are needed.')
  const r = await fetch(`https://api.netlify.com/api/v1/sites?filter=all&name=${encodeURIComponent(name)}`, { headers: { authorization: `Bearer ${token}` } })
  if (r.status === 401) throw new Error('Netlify did not accept that token.')
  if (!r.ok) throw new Error(`Netlify answered ${r.status}. Try again in a few minutes.`)
  const site = ((await r.json()) as { id: string; name: string }[]).find((x) => x.name === name)
  if (!site) throw new Error(`No site called ${name} in that Netlify account.`)
  const from = getStore({ name: 'trillion', siteID: site.id, token, consistency: 'strong' })
  const out = await importAll(from as unknown as Source, dir)
  console.log(`Copied ${out.copied} files from the old site. Left behind: ${out.skipped} (logins, phones and sync position).`)
  if (out.previous) console.log(`What was here before is kept in ${out.previous}`)
}

if (process.argv[2] === 'run')
  main().catch((e) => {
    console.error(`Import stopped: ${e instanceof Error ? e.message : e}`)
    process.exit(1)
  })

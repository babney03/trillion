import type { Config } from '@netlify/functions'
import { syncVault } from '../lib/vault'

/** Sends Trillion's notes to the Obsidian vault (a private GitHub repository) every hour. */
export default async () => {
  const st = await syncVault()
  console.log(`vault sync: ${st.ok ? 'ok' : 'not synced'}: ${st.msg}`)
  return new Response('ok')
}

export const config: Config = { schedule: '37 * * * *' }

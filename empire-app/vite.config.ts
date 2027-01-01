import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/** Writes the service worker with the list of files the app needs to open offline. */
const offline = (): Plugin => ({
  name: 'offline',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    // The barcode reader and rarer letters are fetched when they are needed.
    const files = Object.keys(bundle).filter((f) => /\.(js|css|woff2)$/.test(f) && !/(reader|latin-ext)/i.test(f)).map((f) => `/${f}`)
    const shell = ['/', '/manifest.webmanifest', '/icons/192.png', ...files]
    const sw = readFileSync('src/sw.js', 'utf8')
    const version = createHash('sha256').update(shell.join() + sw + readFileSync('index.html', 'utf8')).digest('hex').slice(0, 12)
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw.replace('__VERSION__', `empire-${version}`).replace('__FILES__', JSON.stringify(shell)) })
  },
})

export default defineConfig({
  plugins: [react(), offline()],
  build: { target: 'es2022', sourcemap: false, assetsInlineLimit: 0 },
  server: { proxy: { '/api': 'http://localhost:8787' } },
  test: { include: ['tests/**/*.test.ts'] },
})

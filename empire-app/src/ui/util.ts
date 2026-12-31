import { useEffect, useState, type CSSProperties } from 'react'

export const int = (x: number) => Math.round(x).toLocaleString('en-CA')
export const money = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-CA')}`
export const tone = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : 'flat')

/** How full a track is, 0 to 1, for the stylesheet. */
export const part = (x: number) => ({ '--part': Math.max(0, Math.min(1, x || 0)) }) as CSSProperties
/** Order in which the panels rise when the app opens. */
export const rise = (i: number) => ({ '--i': i }) as CSSProperties

export function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(t)
  }, [])
  return now
}

export function useMedia(query: string) {
  const [on, setOn] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query)
    const f = () => setOn(m.matches)
    f()
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [query])
  return on
}

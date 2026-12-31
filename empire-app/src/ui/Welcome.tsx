import { useEffect, useState } from 'react'

/** Set when the app is built or signed in to, never written in this public code. */
const NAME = (import.meta.env.VITE_OWNER_NAME as string | undefined)?.trim()

/** "Welcome back" for about a second and a half, then the bars rise. Any tap or key skips it. */
export function Welcome({ done }: { done: () => void }) {
  const [state, setState] = useState<'in' | 'out' | 'gone'>('in')
  useEffect(() => {
    if (state === 'gone') return
    if (state === 'out') {
      done()
      const t = setTimeout(() => setState('gone'), 600)
      return () => clearTimeout(t)
    }
    const leave = () => setState('out')
    const t = setTimeout(leave, matchMedia('(prefers-reduced-motion: reduce)').matches ? 900 : 1700)
    addEventListener('pointerdown', leave)
    addEventListener('keydown', leave)
    return () => {
      clearTimeout(t)
      removeEventListener('pointerdown', leave)
      removeEventListener('keydown', leave)
    }
  }, [state, done])
  if (state === 'gone') return null
  return (
    <div className="welcome" data-state={state}>
      <p>
        <span>Welcome back{NAME ? ',' : ''}</span>
        {NAME && <span>{NAME}</span>}
      </p>
    </div>
  )
}

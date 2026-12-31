import { useEffect, useRef, useState } from 'react'

export type Sky = 'day' | 'night'
export type SkyChoice = 'auto' | Sky

const byClock = (): Sky => {
  const h = new Date().getHours()
  return h >= 7 && h < 18 ? 'day' : 'night'
}

/** Day from 7 am to 6 pm, night otherwise, unless one was picked. */
export function useSky(choice: SkyChoice): Sky {
  const [auto, setAuto] = useState(byClock)
  useEffect(() => {
    const t = setInterval(() => setAuto(byClock()), 60_000)
    return () => clearInterval(t)
  }, [])
  return choice === 'auto' ? auto : choice
}

/** Thomas Cole, The Course of Empire (1836): The Consummation by day, Desolation by night. */
export function Backdrop({ sky }: { sky: Sky }) {
  const ref = useRef<HTMLDivElement>(null)
  // The painting moves slower than the page, which is what makes the bars look like they hover.
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let frame = 0
    const move = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0
        if (ref.current) ref.current.style.transform = `translate3d(0, ${-Math.min(scrollY * 0.06, innerHeight * 0.07)}px, 0)`
      })
    }
    addEventListener('scroll', move, { passive: true })
    return () => {
      removeEventListener('scroll', move)
      cancelAnimationFrame(frame)
    }
  }, [])
  // Only the painting in use loads at first; the other one loads when it is needed.
  const [seen, setSeen] = useState<Sky[]>([sky])
  if (!seen.includes(sky)) setSeen([...seen, sky])
  return (
    <div className="backdrop" ref={ref} aria-hidden="true">
      {seen.map((s) => (
        <picture key={s} data-on={s === sky}>
          <source media="(max-aspect-ratio: 4/5)" srcSet={`./paintings/${s}-tall.webp`} />
          <img src={`./paintings/${s}-wide.webp`} alt="" />
        </picture>
      ))}
    </div>
  )
}

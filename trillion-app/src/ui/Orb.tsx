import { useEffect, useRef } from 'react'

export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking'

/**
 * The Trillion avatar: a violet light that breathes. Its core swells and settles on a slow
 * breath, the aperture rings open on the in-breath and close on the out-breath, and its
 * highlight turns toward the pointer. Listening quickens the breath, thinking sweeps an arc
 * round the bezel, speaking ripples the rings with the voice.
 */
export function Orb({ state, size: fixed }: { state: OrbState; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef(state)
  stateRef.current = state

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    let energy = 0.15
    let size = 0
    let phase = 0
    let last = performance.now()
    const gaze = { x: 0, y: 0, tx: 0, ty: 0 }
    const fit = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      size = canvas.clientWidth
      canvas.width = canvas.height = Math.round(size * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      // Resizing wipes the canvas. With reduced motion there is no next frame, so draw the still one again.
      if (reduce) {
        cancelAnimationFrame(raf)
        raf = requestAnimationFrame(draw)
      }
    }
    const ro = new ResizeObserver(fit)
    const look = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect()
      const dx = e.clientX - (r.left + r.width / 2)
      const dy = e.clientY - (r.top + r.height / 2)
      const d = Math.hypot(dx, dy) || 1
      const k = Math.min(1, d / 600)
      gaze.tx = (dx / d) * k
      gaze.ty = (dy / d) * k
    }
    window.addEventListener('pointermove', look, { passive: true })

    const draw = (ms: number) => {
      const dt = Math.min(0.1, (ms - last) / 1000)
      last = ms
      const t = ms / 1000
      const s = stateRef.current
      const target = s === 'speaking' ? 1 : s === 'listening' ? 0.75 : s === 'thinking' ? 0.5 : 0.15
      energy += (target - energy) * Math.min(1, dt * 3.2)
      // Breathing: about 13 breaths a minute at rest, quicker when listening or speaking.
      const rate = s === 'listening' ? 0.42 : s === 'speaking' ? 0.34 : s === 'thinking' ? 0.3 : 0.22
      phase += dt * rate * Math.PI * 2
      // Shaped so the lungs linger a moment full and a moment empty, like a real breath.
      const raw = 0.5 - 0.5 * Math.cos(phase)
      const breath = raw * raw * (3 - 2 * raw)
      gaze.x += (gaze.tx - gaze.x) * Math.min(1, dt * 2.5)
      gaze.y += (gaze.ty - gaze.y) * Math.min(1, dt * 2.5)
      const voice = s === 'speaking' ? 0.5 + 0.5 * Math.abs(Math.sin(t * 7.3) * Math.sin(t * 3.1)) : 0
      const c = size / 2
      ctx.clearRect(0, 0, size, size)

      // Halo: violet light falling off onto the white page, wider on the in-breath.
      const haloR = size * (0.42 + 0.06 * breath + 0.04 * energy)
      const halo = ctx.createRadialGradient(c, c, size * 0.1, c, c, haloR)
      halo.addColorStop(0, `oklch(0.62 0.2 295 / ${0.3 + 0.16 * breath + 0.2 * energy})`)
      halo.addColorStop(0.45, `oklch(0.7 0.16 295 / ${0.12 + 0.08 * breath})`)
      halo.addColorStop(1, 'oklch(0.8 0.1 295 / 0)')
      ctx.fillStyle = halo
      ctx.beginPath()
      ctx.arc(c, c, haloR, 0, Math.PI * 2)
      ctx.fill()

      // Core: a sphere of deep ultraviolet with a lit lavender highlight that turns toward you.
      const coreR = size * (0.165 + 0.04 * breath + 0.03 * energy * (0.5 + voice))
      const hx = c + gaze.x * coreR * 0.38 - coreR * 0.22
      const hy = c + gaze.y * coreR * 0.38 - coreR * 0.28
      const core = ctx.createRadialGradient(hx, hy, coreR * 0.05, c, c, coreR)
      core.addColorStop(0, `oklch(0.93 0.06 300 / 1)`)
      core.addColorStop(0.35, `oklch(${0.66 + 0.06 * breath} 0.2 296)`)
      core.addColorStop(0.8, 'oklch(0.42 0.21 292)')
      core.addColorStop(1, 'oklch(0.32 0.17 290)')
      ctx.shadowColor = `oklch(0.55 0.24 295 / ${0.45 + 0.25 * breath})`
      ctx.shadowBlur = size * (0.06 + 0.05 * breath)
      ctx.fillStyle = core
      ctx.beginPath()
      ctx.arc(c, c, coreR, 0, Math.PI * 2)
      ctx.fill()
      ctx.shadowBlur = 0

      // Aperture rings: they open (gaps widen, radius grows) on the in-breath and close on the out-breath.
      const rings = [
        { r: 0.245, w: 2.4, speed: 0.22, gaps: 3, a: 0.9 },
        { r: 0.305, w: 1.2, speed: -0.15, gaps: 6, a: 0.55 },
        { r: 0.37, w: 3, speed: 0.09, gaps: 2, a: 0.75 },
        { r: 0.43, w: 1, speed: -0.05, gaps: 12, a: 0.35 },
      ]
      ctx.lineCap = 'round'
      rings.forEach((ring, k) => {
        const rot = t * ring.speed * (0.7 + energy * 1.8) + k * 0.6
        const open = 0.06 + 0.16 * breath + 0.05 * energy
        const rad = size * ring.r * (1 + (0.05 + 0.012 * k) * breath)
        const seg = (Math.PI * 2) / ring.gaps
        ctx.strokeStyle = `oklch(${0.4 + k * 0.05} 0.2 ${292 + k * 2} / ${ring.a * (0.55 + 0.45 * Math.max(breath, energy))})`
        ctx.lineWidth = ring.w
        for (let g = 0; g < ring.gaps; g++) {
          const a0 = rot + g * seg + seg * open
          const a1 = rot + (g + 1) * seg - seg * open
          ctx.beginPath()
          if (k === 2 && s === 'speaking') {
            for (let a = a0; a <= a1; a += 0.03) {
              const wob = 1 + 0.035 * energy * Math.sin(a * 14 + t * 11) * Math.sin(a * 3 - t * 5)
              const x = c + Math.cos(a) * rad * wob
              const y = c + Math.sin(a) * rad * wob
              if (a === a0) ctx.moveTo(x, y)
              else ctx.lineTo(x, y)
            }
          } else ctx.arc(c, c, rad, a0, a1)
          ctx.stroke()
        }
      })

      // Bezel ticks, engraved; a lit arc sweeps them while thinking.
      ctx.lineWidth = 1
      for (let i = 0; i < 72; i++) {
        const a = (i / 72) * Math.PI * 2 - Math.PI / 2
        const major = i % 6 === 0
        let lit = 0
        if (s === 'thinking') {
          const head = (t * 2.4) % (Math.PI * 2)
          const d = (head - ((i / 72) * Math.PI * 2) + Math.PI * 4) % (Math.PI * 2)
          lit = Math.max(0, 1 - d / 1.4)
        }
        ctx.strokeStyle = `oklch(${0.45 - 0.05 * lit} ${0.12 + 0.12 * lit} 292 / ${0.22 + (major ? 0.18 : 0) + 0.6 * lit})`
        const r0 = size * (major ? 0.468 : 0.478)
        ctx.beginPath()
        ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0)
        ctx.lineTo(c + Math.cos(a) * size * 0.492, c + Math.sin(a) * size * 0.492)
        ctx.stroke()
      }
      if (!reduce) raf = requestAnimationFrame(draw)
    }
    fit()
    ro.observe(canvas)
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      window.removeEventListener('pointermove', look)
    }
  }, [])

  return <canvas ref={ref} aria-hidden="true" style={fixed ? { width: fixed, height: fixed } : undefined} />
}

import { Flashlight } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { barcode } from '../data/barcode'

type Read = (c: HTMLCanvasElement) => Promise<string | null>
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e']

/** The browser's own reader where there is one. iPhones have none, so a small one is loaded for them. */
async function reader(): Promise<Read> {
  const Own = (window as any).BarcodeDetector
  if (Own && (await Own.getSupportedFormats().catch(() => [])).includes('ean_13')) {
    const d = new Own({ formats: FORMATS })
    return async (c) => {
      const [r] = await d.detect(c)
      return r ? barcode(r.rawValue, r.format === 'upc_e') : null
    }
  }
  const [{ prepareZXingModule, readBarcodes }, { default: url }] = await Promise.all([import('zxing-wasm/reader'), import('zxing-wasm/reader/zxing_reader.wasm?url')])
  await prepareZXingModule({ overrides: { locateFile: () => url }, fireImmediately: true })
  return async (c) => {
    const [r] = await readBarcodes(c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height), { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder: true, maxNumberOfSymbols: 1 })
    return r?.isValid ? barcode(r.text, r.format === 'UPCE') : null
  }
}

/** The camera with a frame to hold the barcode in. Two equal readings in a row count as read. */
export function Scanner({ found }: { found: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [state, setState] = useState<'starting' | 'on' | string>('starting')
  const [light, setLight] = useState<boolean | null>(null)
  const track = useRef<MediaStreamTrack | null>(null)
  useEffect(() => {
    let live = true
    let stream: MediaStream | null = null
    const run = async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotFoundError')
      const ready = reader()
      ready.catch(() => {})
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      if (!live) return stop()
      const v = video.current!
      v.srcObject = stream
      await v.play()
      track.current = stream.getVideoTracks()[0]
      if ((track.current.getCapabilities?.() as any)?.torch) setLight(false)
      const read = await ready
      if (!live) return
      setState('on')
      const c = document.createElement('canvas')
      const g = c.getContext('2d', { willReadFrequently: true })!
      let last = ''
      while (live) {
        // Only the part inside the frame is read: quicker, and never the product next to it.
        const w = v.videoWidth * 0.84, h = Math.min(v.videoHeight * 0.6, w * 0.6)
        if (w > 0) {
          c.width = Math.round(w)
          c.height = Math.round(h)
          g.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, c.width, c.height)
          const code = await read(c)
          if (code && code === last && live) {
            navigator.vibrate?.(40)
            return found(code)
          }
          if (code) last = code
        }
        await new Promise((r) => setTimeout(r, 90))
      }
    }
    const stop = () => stream?.getTracks().forEach((t) => t.stop())
    run().catch((e) => {
      console.error('scanner', e)
      if (live) setState(e?.name === 'NotAllowedError' ? 'The camera is blocked. Allow it for Empire in your settings, or type the number below.' : e?.name === 'NotFoundError' ? 'There is no camera here. Type the number below.' : 'The camera didn’t start. Type the number below.')
    })
    return () => {
      live = false
      stop()
    }
  }, [])
  const message = state === 'on' || state === 'starting' ? '' : state
  return (
    <div className="scan" data-state={message ? 'off' : state}>
      <video ref={video} muted playsInline />
      {message ? <p role="alert">{message}</p> : <p>{state === 'on' ? 'Hold the barcode inside the frame' : 'Starting the camera'}</p>}
      {light !== null && !message && (
        <button type="button" className="icon" aria-pressed={light} aria-label="Light" onClick={() => void track.current?.applyConstraints({ advanced: [{ torch: !light } as any] }).then(() => setLight(!light)).catch(() => setLight(null))}>
          <Flashlight size={22} weight={light ? 'fill' : 'regular'} />
        </button>
      )}
    </div>
  )
}

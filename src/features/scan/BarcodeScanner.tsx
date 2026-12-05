import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { normalizeBarcode } from '../../../supabase/functions/_shared/barcode.ts'
import { createDecoder, pickDecoderKind } from './decoder'
import type { BarcodeDecoder, DetectorGlobal } from './decoder'

type Status = 'starting' | 'scanning' | 'unavailable'

type Props = { onDetected: (code: string) => void }

function stopStream(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop()
}

function firstValid(codes: string[]): string | null {
  for (const raw of codes) {
    const hit = normalizeBarcode(raw)
    if (hit) return hit.code
  }
  return null
}

async function decodeImageFile(file: File, decoder: BarcodeDecoder): Promise<string | null> {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(bitmap, 0, 0)
  return firstValid(await decoder.decode(ctx.getImageData(0, 0, canvas.width, canvas.height)))
}

export function BarcodeScanner({ onDetected }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [status, setStatus] = useState<Status>('starting')
  const [manual, setManual] = useState('')
  const [error, setError] = useState<string | null>(null)
  const handleDetected = useEffectEvent((code: string) => onDetected(code))

  useEffect(() => {
    let cancelled = false
    let stream: MediaStream | undefined
    let timer: number | undefined

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('unavailable')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        if (cancelled) {
          stopStream(stream)
          return
        }
        const video = videoRef.current
        if (!video) return
        video.srcObject = stream
        await video.play()
        const decoder = await createDecoder(await pickDecoderKind(globalThis as DetectorGlobal))
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) throw new Error('No 2D canvas')
        setStatus('scanning')

        const tick = async () => {
          if (cancelled) return
          if (video.videoWidth > 0) {
            canvas.width = video.videoWidth
            canvas.height = video.videoHeight
            ctx.drawImage(video, 0, 0)
            const code = firstValid(await decoder.decode(ctx.getImageData(0, 0, canvas.width, canvas.height)))
            if (code) {
              cancelled = true
              if (stream) stopStream(stream)
              handleDetected(code)
              return
            }
          }
          timer = window.setTimeout(tick, 250)
        }
        void tick()
      } catch {
        if (!cancelled) setStatus('unavailable')
      }
    }

    void start()
    return () => {
      cancelled = true
      if (timer !== undefined) clearTimeout(timer)
      if (stream) stopStream(stream)
    }
  }, [])

  function submitManual(e: FormEvent) {
    e.preventDefault()
    const hit = normalizeBarcode(manual)
    if (!hit) {
      setError("That doesn't look like a valid barcode. Check the digits, or search by artist and title instead.")
      return
    }
    setError(null)
    onDetected(hit.code)
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return
    setError(null)
    try {
      const decoder = await createDecoder(await pickDecoderKind(globalThis as DetectorGlobal))
      const code = await decodeImageFile(file, decoder)
      if (code) onDetected(code)
      else setError("Couldn't read a barcode in that photo. Try a closer, sharper shot, or type the digits.")
    } catch {
      setError("Couldn't read that photo. Try another one, or type the digits.")
    }
  }

  return (
    <div className="space-y-4">
      {status !== 'unavailable' && (
        <div className="overflow-hidden rounded border-4 border-ink bg-ink">
          <video ref={videoRef} className="aspect-video w-full object-cover" muted playsInline />
          <p className="bg-ink px-3 py-2 text-paper" aria-live="polite">
            {status === 'starting' ? 'Starting camera…' : 'Point the camera at the barcode'}
          </p>
        </div>
      )}
      {status === 'unavailable' && (
        <p className="rounded border-2 border-ink bg-paper-dark p-3">
          The camera isn't available (permission denied, or no camera). Take a photo of the barcode or type the digits.
        </p>
      )}

      <label className="block">
        <span className="font-display">Photo of the barcode</span>
        <input
          className="mt-1 block"
          type="file"
          accept="image/*"
          aria-label="Photo of the barcode"
          onChange={(e) => void onPhoto(e.target.files?.[0])}
        />
      </label>

      <form onSubmit={submitManual} className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="font-display">Barcode digits</span>
          <input
            className="mt-1 block rounded border-2 border-ink bg-paper px-2 py-1"
            inputMode="numeric"
            autoComplete="off"
            aria-label="Barcode digits"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
          />
        </label>
        <button type="submit" className="rounded border-2 border-ink bg-teal px-3 py-1 font-display text-paper">
          Use barcode
        </button>
      </form>

      {error && (
        <p role="alert" className="rounded border-2 border-maroon bg-paper p-2 text-maroon">
          {error}
        </p>
      )}
    </div>
  )
}

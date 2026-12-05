import { useEffect, useState } from 'react'
import { hasExif, prepareCoverImage } from '../../features/photos/prepareImage'

type Report = {
  inName: string
  inType: string
  inKb: number
  inExif: boolean
  outKb: number
  outExif: boolean
  outWidth: number
  outHeight: number
  ms: number
  url: string
}

async function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer())
}

export function PhotoSpikePage() {
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(
    () => () => {
      if (report) URL.revokeObjectURL(report.url)
    },
    [report],
  )

  async function onFile(file: File | undefined) {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      const started = performance.now()
      const out = await prepareCoverImage(file)
      const ms = Math.round(performance.now() - started)
      const bitmap = await createImageBitmap(out)
      setReport({
        inName: file.name,
        inType: file.type || '(empty)',
        inKb: Math.round(file.size / 1024),
        inExif: hasExif(await bytesOf(file)),
        outKb: Math.round(out.size / 1024),
        outExif: hasExif(await bytesOf(out)),
        outWidth: bitmap.width,
        outHeight: bitmap.height,
        ms,
        url: URL.createObjectURL(out),
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-4">
      <h1 className="font-display text-3xl">Spike: cover photo preparation</h1>
      <label className="block">
        <span className="font-display">Choose or take a photo</span>
        <input
          className="mt-1 block"
          type="file"
          accept="image/*,.heic,.heif"
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
      </label>
      {busy && <p aria-live="polite">Preparing…</p>}
      {error && (
        <p role="alert" className="text-maroon">
          {error}
        </p>
      )}
      {report && (
        <div className="grid gap-4 md:grid-cols-2">
          <dl className="grid grid-cols-2 gap-x-3 rounded border-2 border-ink bg-paper-dark p-3">
            <dt>Input</dt>
            <dd>
              {report.inName} ({report.inType}), {report.inKb} KB
            </dd>
            <dt>Input had EXIF</dt>
            <dd>{report.inExif ? 'yes' : 'no / not JPEG'}</dd>
            <dt>Output</dt>
            <dd>
              {report.outWidth}×{report.outHeight}, {report.outKb} KB
            </dd>
            <dt>Output has EXIF</dt>
            <dd>{report.outExif ? 'YES (bug!)' : 'no'}</dd>
            <dt>Time</dt>
            <dd>{report.ms} ms</dd>
          </dl>
          <img src={report.url} alt="Prepared cover preview" className="max-h-96 rounded border-2 border-ink" />
        </div>
      )}
    </section>
  )
}

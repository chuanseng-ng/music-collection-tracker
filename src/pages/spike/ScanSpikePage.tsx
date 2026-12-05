import { useState } from 'react'
import { barcodeSearchVariants } from '../../../supabase/functions/_shared/barcode.ts'
import { BarcodeScanner } from '../../features/scan/BarcodeScanner'

export function ScanSpikePage() {
  const [code, setCode] = useState<string | null>(null)
  const [scanKey, setScanKey] = useState(0)
  return (
    <section className="space-y-4">
      <h1 className="font-display text-3xl">Spike: barcode scanning</h1>
      {code ? (
        <div className="space-y-2 rounded border-2 border-ink bg-paper-dark p-3">
          <p>
            Detected: <strong>{code}</strong>
          </p>
          <p>Search variants: {barcodeSearchVariants(code).join(', ')}</p>
          <button
            className="rounded border-2 border-ink bg-teal px-3 py-1 font-display text-paper"
            onClick={() => {
              setCode(null)
              setScanKey((k) => k + 1)
            }}
          >
            Scan again
          </button>
        </div>
      ) : (
        <BarcodeScanner key={scanKey} onDetected={setCode} />
      )}
    </section>
  )
}

import { useState } from 'react'
import type { FormEvent } from 'react'
import type { ReleaseCandidate } from '../../../supabase/functions/_shared/musicbrainz.ts'
import { lookupReleases } from '../../features/lookup/lookup'
import type { LookupInput } from '../../features/lookup/lookup'

const inputClass = 'mt-1 block rounded border-2 border-ink bg-paper px-2 py-1'
const buttonClass = 'rounded border-2 border-ink bg-teal px-3 py-1 font-display text-paper'

export function LookupSpikePage() {
  const [barcode, setBarcode] = useState('')
  const [artist, setArtist] = useState('')
  const [title, setTitle] = useState('')
  const [results, setResults] = useState<ReleaseCandidate[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(input: LookupInput) {
    setBusy(true)
    setError(null)
    try {
      setResults(await lookupReleases(input))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  function byBarcode(e: FormEvent) {
    e.preventDefault()
    void run({ barcode })
  }

  function byText(e: FormEvent) {
    e.preventDefault()
    void run({ artist, title })
  }

  return (
    <section className="space-y-4">
      <h1 className="font-display text-3xl">Spike: MusicBrainz lookup</h1>
      <form onSubmit={byBarcode} className="flex flex-wrap items-end gap-2">
        <label>
          Barcode
          <input className={inputClass} value={barcode} onChange={(e) => setBarcode(e.target.value)} />
        </label>
        <button className={buttonClass}>Look up barcode</button>
      </form>
      <form onSubmit={byText} className="flex flex-wrap items-end gap-2">
        <label>
          Artist
          <input className={inputClass} value={artist} onChange={(e) => setArtist(e.target.value)} />
        </label>
        <label>
          Title
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <button className={buttonClass}>Search</button>
      </form>
      {busy && <p aria-live="polite">Searching MusicBrainz…</p>}
      {error && (
        <p role="alert" className="text-maroon">
          {error}
        </p>
      )}
      {results && results.length === 0 && <p>No matches.</p>}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {results?.map((r) => (
          <li key={r.mbid} className="flex gap-3 rounded border-2 border-ink bg-paper-dark p-2">
            <img
              src={r.coverUrl}
              alt={`${r.title} by ${r.artistCredit}, front cover`}
              width={80}
              height={80}
              loading="lazy"
              className="h-20 w-20 bg-ink object-cover"
              onError={(e) => {
                e.currentTarget.style.visibility = 'hidden'
              }}
            />
            <div className="text-sm">
              <p className="font-display text-base">{r.title}</p>
              <p>{r.artistCredit}</p>
              <p>{[r.year, r.country, r.formatSummary].filter(Boolean).join(' · ')}</p>
              <p>{[r.label, r.catalogNumber].filter(Boolean).join(' · ')}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

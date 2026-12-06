import { useEffect, useState } from 'react'
import { ApiError, coverUrl, createSpikeItem, getMe, SessionExpiredError, uploadCover } from '../../features/cloudflare/api'
import { prepareCoverImage } from '../../features/photos/prepareImage'

const ITEM_KEY = 'cf-spike-item-id'
const VERSION_KEY = 'cf-spike-photo-version'

function displayMode(): string {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  const standalone = typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches
  return iosStandalone || standalone ? 'standalone (installed app)' : 'browser tab'
}

export function CloudflareSpikePage() {
  const [email, setEmail] = useState<string | null>(null)
  const [expired, setExpired] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [itemId, setItemId] = useState<string | null>(() => localStorage.getItem(ITEM_KEY))
  const [version, setVersion] = useState<string | null>(() => localStorage.getItem(VERSION_KEY))
  const [busy, setBusy] = useState<string | null>(null)
  const [timings, setTimings] = useState<string | null>(null)

  function fail(e: unknown) {
    if (e instanceof SessionExpiredError) setExpired(true)
    else if (e instanceof ApiError && e.status === 401 && e.code === 'unauthenticated')
      setError('The server rejected your sign-in (check Access settings). See Workers Logs: access_auth_failed')
    else setError(e instanceof Error ? e.message : String(e))
  }

  useEffect(() => {
    getMe().then((me) => setEmail(me.email), fail)
  }, [])

  async function onCreateItem() {
    setError(null)
    setBusy('Creating test item…')
    try {
      const id = await createSpikeItem()
      localStorage.setItem(ITEM_KEY, id)
      localStorage.removeItem(VERSION_KEY)
      setItemId(id)
      setVersion(null)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  async function onFile(file: File | undefined) {
    if (!file || !itemId) return
    setError(null)
    setBusy('Preparing and uploading…')
    try {
      const started = performance.now()
      const cover = await prepareCoverImage(file)
      const prepared = performance.now()
      const { etag } = await uploadCover(itemId, cover)
      const uploaded = performance.now()
      localStorage.setItem(VERSION_KEY, etag)
      setVersion(etag)
      setTimings(
        `Prepared ${Math.round(cover.size / 1024)} KB in ${Math.round(prepared - started)} ms, ` +
          `uploaded in ${Math.round(uploaded - prepared)} ms`,
      )
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="space-y-4">
      <h1 className="font-display text-3xl">Spike: Cloudflare</h1>
      <p>Display mode: {displayMode()}</p>
      {email && <p>Signed in as {email}</p>}
      {expired && (
        <div role="alert" className="space-y-2 rounded border-2 border-ink bg-paper-dark p-3">
          <p>Your sign-in has expired.</p>
          <button
            type="button"
            className="rounded border-2 border-ink bg-mustard px-3 py-1 font-display"
            onClick={() => window.location.reload()}
          >
            Sign in again
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-maroon">
          {error}
        </p>
      )}
      <div className="space-y-2">
        <button
          type="button"
          className="rounded border-2 border-ink bg-mustard px-3 py-1 font-display"
          disabled={busy !== null}
          onClick={() => void onCreateItem()}
        >
          Create test item
        </button>
        {itemId && <p>Test item: {itemId}</p>}
      </div>
      <label className="block">
        <span className="font-display">Cover photo</span>
        <input
          className="mt-1 block"
          type="file"
          accept="image/*,.heic,.heif"
          disabled={!itemId || busy !== null}
          onChange={(e) => {
            const file = e.target.files?.[0]
            // Reset so the same file can be picked again (e.g. retry after a failed upload).
            e.target.value = ''
            void onFile(file)
          }}
        />
      </label>
      {busy && <p aria-live="polite">{busy}</p>}
      {timings && <p>{timings}</p>}
      {itemId && version && (
        <img
          src={coverUrl(itemId, version)}
          alt="Uploaded cover, loaded back through the Worker"
          className="max-h-96 rounded border-2 border-ink"
        />
      )}
    </section>
  )
}

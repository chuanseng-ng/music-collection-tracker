import { barcodeSearchVariants, normalizeBarcode } from './barcode.ts'

export const MB_BASE = 'https://musicbrainz.org/ws/2'
export const MB_USER_AGENT =
  'MusicCollectionTracker/0.1 ( https://github.com/chuanseng-ng/music-collection-tracker )'
const MAX_TEXT = 200

export type ItemFormat =
  | 'vinyl_12'
  | 'vinyl_10'
  | 'vinyl_7'
  | 'vinyl'
  | 'cd'
  | 'sacd'
  | 'cassette'
  | 'minidisc'
  | 'eight_track'
  | 'bluray_audio'
  | 'other'

export type LookupRequest =
  | { kind: 'barcode'; barcode: string }
  | { kind: 'text'; artist: string; title: string }

export interface ReleaseCandidate {
  mbid: string
  title: string
  artistCredit: string
  artists: Array<{ mbid: string; name: string; sortName: string }>
  year: number | null
  country: string | null
  label: string | null
  catalogNumber: string | null
  barcode: string | null
  format: ItemFormat
  formatQty: number
  formatSummary: string
  releaseType: string | null
  coverUrl: string
  score: number
}

interface MbArtistCredit {
  name: string
  joinphrase?: string
  artist: { id: string; name: string; 'sort-name'?: string }
}
interface MbRelease {
  id: string
  title: string
  score?: number
  date?: string
  country?: string | null
  barcode?: string | null
  'artist-credit'?: MbArtistCredit[]
  'label-info'?: Array<{ 'catalog-number'?: string | null; label?: { name: string } | null }>
  media?: Array<{ format?: string | null }>
  'release-group'?: { 'primary-type'?: string | null }
}

export function parseLookupRequest(
  body: unknown,
): { ok: true; value: LookupRequest } | { ok: false; error: string } {
  if (typeof body !== 'object' || body === null) return { ok: false, error: 'Expected a JSON object' }
  const b = body as Record<string, unknown>
  if (typeof b.barcode === 'string') {
    const hit = normalizeBarcode(b.barcode)
    return hit ? { ok: true, value: { kind: 'barcode', barcode: hit.code } } : { ok: false, error: 'Invalid barcode' }
  }
  const artist = typeof b.artist === 'string' ? b.artist.trim() : ''
  const title = typeof b.title === 'string' ? b.title.trim() : ''
  if (!artist && !title) return { ok: false, error: 'Provide a barcode, or an artist and/or title' }
  if (artist.length > MAX_TEXT || title.length > MAX_TEXT) return { ok: false, error: 'Search text is too long' }
  return { ok: true, value: { kind: 'text', artist, title } }
}

function quote(text: string): string {
  return `"${text.replace(/[\\"]/g, '\\$&')}"`
}

export function buildSearchUrl(req: LookupRequest): string {
  const query =
    req.kind === 'barcode'
      ? `barcode:(${barcodeSearchVariants(req.barcode).join(' OR ')})`
      : [req.artist && `artist:${quote(req.artist)}`, req.title && `release:${quote(req.title)}`]
          .filter(Boolean)
          .join(' AND ')
  const params = new URLSearchParams({ query, fmt: 'json', limit: '15' })
  return `${MB_BASE}/release?${params.toString()}`
}

export function mapFormat(mbFormat: string | null | undefined): ItemFormat {
  if (!mbFormat) return 'other'
  const f = mbFormat.toLowerCase()
  if (f.includes('12"')) return 'vinyl_12'
  if (f.includes('10"')) return 'vinyl_10'
  if (f.includes('7"')) return 'vinyl_7'
  if (f.includes('vinyl')) return 'vinyl'
  if (f.includes('sacd')) return 'sacd'
  if (/\bcd\b/.test(f)) return 'cd'
  if (f.includes('cassette')) return 'cassette'
  if (f.includes('minidisc')) return 'minidisc'
  if (f.includes('8-track')) return 'eight_track'
  if (f.includes('blu-ray')) return 'bluray_audio'
  return 'other'
}

export function summarizeMedia(media: Array<{ format?: string | null }>): string {
  if (media.length === 0) return 'Unknown format'
  const counts = new Map<string, number>()
  for (const m of media) {
    const name = m.format ?? 'Unknown format'
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return [...counts].map(([name, n]) => (n > 1 ? `${n}×${name}` : name)).join(' + ')
}

function parseYear(date: string | undefined): number | null {
  const year = date ? Number.parseInt(date.slice(0, 4), 10) : Number.NaN
  return Number.isFinite(year) ? year : null
}

function mapRelease(r: MbRelease): ReleaseCandidate {
  const credits = r['artist-credit'] ?? []
  const media = r.media ?? []
  const labelInfo = r['label-info']?.[0]
  return {
    mbid: r.id,
    title: r.title,
    artistCredit: credits.map((c) => c.name + (c.joinphrase ?? '')).join(''),
    artists: credits.map((c) => ({
      mbid: c.artist.id,
      name: c.artist.name,
      sortName: c.artist['sort-name'] ?? c.artist.name,
    })),
    year: parseYear(r.date),
    country: r.country ?? null,
    label: labelInfo?.label?.name ?? null,
    catalogNumber: labelInfo?.['catalog-number'] ?? null,
    barcode: r.barcode ? r.barcode : null,
    format: mapFormat(media[0]?.format),
    formatQty: Math.max(media.length, 1),
    formatSummary: summarizeMedia(media),
    releaseType: r['release-group']?.['primary-type'] ?? null,
    coverUrl: `https://coverartarchive.org/release/${r.id}/front-250`,
    score: r.score ?? 0,
  }
}

export function mapSearchResponse(json: unknown): ReleaseCandidate[] {
  if (typeof json !== 'object' || json === null) return []
  const releases = (json as { releases?: unknown }).releases
  if (!Array.isArray(releases)) return []
  return (releases as MbRelease[]).map(mapRelease)
}

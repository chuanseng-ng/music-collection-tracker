// Self-hosted copy of the library's UMD build. With useWebWorker the library importScripts()
// this inside its blob: worker; without libURL it would fetch it from cdn.jsdelivr.net.
import compressionLibAsset from 'browser-image-compression/dist/browser-image-compression.js?url'

/**
 * Absolute URL of the bundled worker script. Absolute because a blob: worker cannot resolve a
 * root-relative URL; computed on use so importing this module never touches the DOM.
 */
export function compressionLibUrl(): string {
  return new URL(compressionLibAsset, document.baseURI).href
}

export const COVER_MAX_PX = 1600
export const MAX_INPUT_BYTES = 25 * 1024 * 1024

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
const ALLOWED_EXTENSIONS = /\.(jpe?g|png|webp|heic|heif)$/i
const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'])

export type CompressOptions = {
  maxWidthOrHeight: number
  maxSizeMB: number
  initialQuality: number
  fileType: 'image/jpeg'
  useWebWorker: boolean
  preserveExif: false
  libURL: string
}

export type PrepareDeps = {
  heicToJpeg(file: Blob): Promise<Blob>
  compress(file: File, options: CompressOptions): Promise<Blob>
}

export function validateImageInput(file: File): { ok: true } | { ok: false; reason: string } {
  const typeOk = file.type ? ALLOWED_TYPES.has(file.type) : ALLOWED_EXTENSIONS.test(file.name)
  if (!typeOk) return { ok: false, reason: 'Please choose a JPEG, PNG, WebP or HEIC photo.' }
  if (file.size > MAX_INPUT_BYTES) return { ok: false, reason: 'That photo is over 25 MB. Choose a smaller one.' }
  return { ok: true }
}

function asciiAt(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.slice(start, end))
}

/** ISO-BMFF: bytes 4–8 are "ftyp", bytes 8–12 the major brand. */
export function isHeicHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false
  return asciiAt(bytes, 4, 8) === 'ftyp' && HEIC_BRANDS.has(asciiAt(bytes, 8, 12))
}

/** Walks JPEG segments until Start-of-Scan, looking for an APP1 "Exif" segment. */
export function hasExif(bytes: Uint8Array): boolean {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false
  let i = 2
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) return false
    const marker = bytes[i + 1]
    if (marker === 0xda) return false
    const length = (bytes[i + 2] << 8) | bytes[i + 3]
    if (marker === 0xe1 && asciiAt(bytes, i + 4, i + 8) === 'Exif') return true
    i += 2 + length
  }
  return false
}

const defaultDeps: PrepareDeps = {
  async heicToJpeg(file) {
    const { default: heic2any } = await import('heic2any')
    const result = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9 })
    return Array.isArray(result) ? result[0] : result
  },
  async compress(file, options) {
    const { default: imageCompression } = await import('browser-image-compression')
    return imageCompression(file, options)
  },
}

/**
 * HEIC→JPEG if needed, then resize to ≤1600 px and re-encode as JPEG (fixes rotation,
 * drops EXIF/GPS). Always returns a File named cover.jpg.
 */
export async function prepareCoverImage(file: File, deps: PrepareDeps = defaultDeps): Promise<File> {
  const check = validateImageInput(file)
  if (!check.ok) throw new Error(check.reason)

  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const heic = file.type === 'image/heic' || file.type === 'image/heif' || isHeicHeader(head)
  const source: Blob = heic ? await deps.heicToJpeg(file) : file

  const compressed = await deps.compress(new File([source], 'cover.jpg', { type: source.type || 'image/jpeg' }), {
    maxWidthOrHeight: COVER_MAX_PX,
    maxSizeMB: 0.4,
    initialQuality: 0.82,
    fileType: 'image/jpeg',
    useWebWorker: true,
    preserveExif: false,
    libURL: compressionLibUrl(),
  })
  return new File([compressed], 'cover.jpg', { type: 'image/jpeg' })
}

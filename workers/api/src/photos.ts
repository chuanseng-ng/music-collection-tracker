import type { RouteContext } from './app'
import { errorJson, json } from './http'
import { findAccessibleItem } from './items'

/** PRD edge cases: type allow-list and 10 MB limit, checked on the device and again here. */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024
export const PHOTO_CACHE_CONTROL = 'private, max-age=86400'

type PhotoType = 'image/jpeg' | 'image/png' | 'image/webp'
const EXTENSIONS: Record<PhotoType, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

function isPhotoType(value: string): value is PhotoType {
  return Object.hasOwn(EXTENSIONS, value)
}

/** Checks the file's first bytes, so a mislabelled upload can't be stored and served as an image. */
export function sniffPhotoType(bytes: Uint8Array): PhotoType | null {
  const at = (i: number) => bytes[i]
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg'
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return 'image/png'
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end))
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  return null
}

/** New, unguessable key per upload. Never returned to the browser. */
export function newPhotoKey(itemId: string, type: PhotoType): string {
  return `covers/${itemId}/${crypto.randomUUID()}.${EXTENSIONS[type]}`
}

/** Reads the body up to MAX_PHOTO_BYTES, cancelling as soon as it is exceeded. Null means too large. */
async function readLimited(body: ReadableStream<Uint8Array> | null): Promise<Uint8Array | null> {
  if (!body) return new Uint8Array(0)
  const reader = body.getReader()
  const parts: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_PHOTO_BYTES) {
      await reader.cancel()
      return null
    }
    parts.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    bytes.set(part, offset)
    offset += part.byteLength
  }
  return bytes
}

/** PUT /api/items/:id/photo — raw image bytes in the body, Content-Type set to the image type. */
export async function putPhoto({ request, env, ctx, caller, params }: RouteContext): Promise<Response> {
  const item = await findAccessibleItem(env.DB, params.id, caller.userId)
  if (!item) return errorJson(404, 'not_found')

  const declared = (request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase()
  if (!isPhotoType(declared)) return errorJson(415, 'unsupported_type')
  // A missing or invalid Content-Length is unknown; the streaming read below enforces the limit.
  const length = Number(request.headers.get('Content-Length'))
  if (Number.isFinite(length) && length > MAX_PHOTO_BYTES) return errorJson(413, 'too_large')

  const bytes = await readLimited(request.body)
  if (bytes === null) return errorJson(413, 'too_large')
  if (bytes.byteLength === 0 || sniffPhotoType(bytes) !== declared) return errorJson(415, 'unsupported_type')

  const key = newPhotoKey(item.id, declared)
  const stored = await env.COVERS.put(key, bytes, { httpMetadata: { contentType: declared } })

  // Only switch if nobody replaced the photo since we read it, so the old key is safe to delete.
  let updated: D1Result
  try {
    updated = await env.DB.prepare(
      'UPDATE items SET photo_key = ?1 WHERE id = ?2 AND photo_key IS ?3 AND deleted_at IS NULL',
    )
      .bind(key, item.id, item.photoKey)
      .run()
  } catch (error) {
    await env.COVERS.delete(key)
    throw error
  }
  if (updated.meta.changes !== 1) {
    await env.COVERS.delete(key)
    return errorJson(409, 'conflict')
  }
  if (item.photoKey) ctx.waitUntil(env.COVERS.delete(item.photoKey))
  return json({ etag: stored.httpEtag }, 201)
}

/** GET /api/items/:id/photo — streams the cover from R2 after the same permission check. */
export async function getPhoto({ env, caller, params }: RouteContext): Promise<Response> {
  const item = await findAccessibleItem(env.DB, params.id, caller.userId)
  if (!item?.photoKey) return errorJson(404, 'not_found')
  const object = await env.COVERS.get(item.photoKey)
  if (!object) return errorJson(404, 'not_found')
  return new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'Cache-Control': PHOTO_CACHE_CONTROL,
      ETag: object.httpEtag,
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  })
}

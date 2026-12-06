/** Thin client for the app's Worker API (same origin, behind Cloudflare Access). */

export class SessionExpiredError extends Error {
  constructor() {
    super('Your sign-in has expired. Sign in again to continue.')
    this.name = 'SessionExpiredError'
  }
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  /** The Worker's `message`, when it sends one meant for the person (e.g. from /api/lookup). */
  readonly userMessage: string | null
  constructor(status: number, code: string, userMessage: string | null = null) {
    super(`Request failed (${status}: ${code})`)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.userMessage = userMessage
  }
}

export type Me = { email: string; userId: string }

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  // redirect: 'manual' — when the Access session has expired, Access answers with a redirect to its
  // sign-in page. Following it from fetch() would fail on CORS; 'manual' turns it into an
  // 'opaqueredirect' response we can recognise. A 401 from the Worker itself is different: Access let
  // the request through but the token was rejected (wrong AUD, team domain or keys), so it is an ApiError.
  const res = await fetch(path, { ...init, credentials: 'same-origin', redirect: 'manual' })
  if (res.type === 'opaqueredirect') throw new SessionExpiredError()
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: unknown; message?: unknown }
    const code = typeof body.error === 'string' ? body.error : 'http_error'
    const message = typeof body.message === 'string' && body.message ? body.message : null
    throw new ApiError(res.status, code, message)
  }
  return res
}

export async function getMe(): Promise<Me> {
  return (await (await apiFetch('/api/me')).json()) as Me
}

/** SPIKE ONLY: creates a personal test item and returns its id. */
export async function createSpikeItem(): Promise<string> {
  const res = await apiFetch('/api/spike/items', { method: 'POST' })
  return ((await res.json()) as { id: string }).id
}

/** Uploads a prepared cover. Returns the stored object's ETag, used to bust the browser cache. */
export async function uploadCover(itemId: string, cover: Blob): Promise<{ etag: string }> {
  const res = await apiFetch(`/api/items/${encodeURIComponent(itemId)}/photo`, {
    method: 'PUT',
    headers: { 'Content-Type': cover.type },
    body: cover,
  })
  return (await res.json()) as { etag: string }
}

/** Image URL for an item's cover. `version` (the ETag) changes on every upload. */
export function coverUrl(itemId: string, version: string): string {
  return `/api/items/${encodeURIComponent(itemId)}/photo?v=${encodeURIComponent(version)}`
}

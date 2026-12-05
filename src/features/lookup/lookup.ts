import type { ReleaseCandidate } from '../../../supabase/functions/_shared/musicbrainz.ts'
import { supabase } from '../../lib/supabase'

export type LookupInput = { barcode: string } | { artist?: string; title?: string }

// The Edge Function's `{ error }` is user-facing for client errors (4xx) and "busy" (503).
// Other failures (500, 502…) fall back to the generic message.
function hasUserFacingMessage(status: number): boolean {
  return (status >= 400 && status < 500) || status === 503
}

// supabase-js puts the failed Response on `error.context` for non-2xx replies.
async function serverMessage(error: unknown): Promise<string | null> {
  const context = (error as { context?: unknown } | null)?.context
  if (!(context instanceof Response) || !hasUserFacingMessage(context.status)) return null
  try {
    const body: unknown = await context.json()
    const message = (body as { error?: unknown } | null)?.error
    return typeof message === 'string' && message ? message : null
  } catch {
    return null
  }
}

export async function lookupReleases(input: LookupInput): Promise<ReleaseCandidate[]> {
  const { data, error } = await supabase.functions.invoke<{ candidates?: ReleaseCandidate[] }>(
    'musicbrainz-lookup',
    { body: input },
  )
  if (error) {
    throw new Error(
      (await serverMessage(error)) ?? 'Lookup failed. Check your connection, or enter the details manually.',
    )
  }
  return data?.candidates ?? []
}

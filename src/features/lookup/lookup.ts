import type { ReleaseCandidate } from '../../../supabase/functions/_shared/musicbrainz.ts'
import { supabase } from '../../lib/supabase'

export type LookupInput = { barcode: string } | { artist?: string; title?: string }

// supabase-js puts the failed Response on `error.context` for non-2xx replies.
async function serverMessage(error: unknown): Promise<string | null> {
  const context = (error as { context?: unknown } | null)?.context
  if (!(context instanceof Response) || context.status !== 400) return null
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

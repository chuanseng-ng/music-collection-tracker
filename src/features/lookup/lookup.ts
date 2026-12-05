import type { ReleaseCandidate } from '../../../supabase/functions/_shared/musicbrainz.ts'
import { supabase } from '../../lib/supabase'

export type LookupInput = { barcode: string } | { artist?: string; title?: string }

export async function lookupReleases(input: LookupInput): Promise<ReleaseCandidate[]> {
  const { data, error } = await supabase.functions.invoke<{ candidates?: ReleaseCandidate[] }>(
    'musicbrainz-lookup',
    { body: input },
  )
  if (error) throw new Error('Lookup failed. Check your connection, or enter the details manually.')
  return data?.candidates ?? []
}

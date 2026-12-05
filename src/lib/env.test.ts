import { describe, expect, it } from 'vitest'
import { readEnv } from './env'

describe('readEnv', () => {
  it('returns typed values when env is valid', () => {
    expect(
      readEnv({
        VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
        VITE_SUPABASE_ANON_KEY: 'a-valid-looking-anon-key-123',
      }),
    ).toEqual({ supabaseUrl: 'http://127.0.0.1:54321', supabaseAnonKey: 'a-valid-looking-anon-key-123' })
  })

  it('names every missing variable in the error', () => {
    expect(() => readEnv({})).toThrow(/VITE_SUPABASE_URL.*VITE_SUPABASE_ANON_KEY/)
  })

  it('rejects a URL that is not a URL', () => {
    expect(() =>
      readEnv({ VITE_SUPABASE_URL: 'not a url', VITE_SUPABASE_ANON_KEY: 'a-valid-looking-anon-key-123' }),
    ).toThrow(/VITE_SUPABASE_URL/)
  })
})

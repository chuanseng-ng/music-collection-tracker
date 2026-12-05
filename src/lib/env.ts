import { z } from 'zod'

const EnvSchema = z.object({
  VITE_SUPABASE_URL: z.url(),
  VITE_SUPABASE_ANON_KEY: z.string().min(20),
})

export type AppEnv = { supabaseUrl: string; supabaseAnonKey: string }

export function readEnv(source: Record<string, unknown>): AppEnv {
  const parsed = EnvSchema.safeParse(source)
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))].join(', ')
    throw new Error(
      `Missing or invalid environment variables: ${names}. Copy .env.example to .env.local and fill it in.`,
    )
  }
  return {
    supabaseUrl: parsed.data.VITE_SUPABASE_URL,
    supabaseAnonKey: parsed.data.VITE_SUPABASE_ANON_KEY,
  }
}

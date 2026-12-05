import { createClient } from '@supabase/supabase-js'
import { readEnv } from './env'

const env = readEnv(import.meta.env)

export const supabase = createClient(env.supabaseUrl, env.supabaseAnonKey)

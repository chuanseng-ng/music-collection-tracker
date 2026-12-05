export interface MaintenanceEnv {
  SUPABASE_URL: string
  SUPABASE_ANON_KEY: string
}

// Minimal shape of the Workers runtime type we use (avoids a types dependency).
type ExecutionContextLike = { waitUntil(promise: Promise<unknown>): void }

export function buildPingRequest(env: MaintenanceEnv): Request {
  return new Request(`${env.SUPABASE_URL}/rest/v1/rpc/ping`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: '{}',
  })
}

export async function runMaintenance(
  env: MaintenanceEnv,
  fetcher: typeof fetch = fetch,
): Promise<{ ping: 'ok' | 'failed' }> {
  try {
    const res = await fetcher(buildPingRequest(env))
    return { ping: res.ok ? 'ok' : 'failed' }
  } catch {
    return { ping: 'failed' }
  }
}

export default {
  async scheduled(_controller: unknown, env: MaintenanceEnv, ctx: ExecutionContextLike): Promise<void> {
    ctx.waitUntil(
      runMaintenance(env).then((result) => {
        console.log(JSON.stringify({ job: 'maintenance', ...result }))
      }),
    )
  },
}

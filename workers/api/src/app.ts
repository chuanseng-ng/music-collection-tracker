import type { Env } from './env'
import { errorJson, json } from './http'

export type Worker = {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response>
}

export function createWorker(): Worker {
  return {
    async fetch(request) {
      const { pathname } = new URL(request.url)
      if (pathname === '/api/health') {
        if (request.method !== 'GET') return errorJson(405, 'method_not_allowed')
        return json({ ok: true })
      }
      return errorJson(404, 'not_found')
    },
  }
}

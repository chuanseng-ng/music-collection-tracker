import type { JWTVerifyGetKey } from 'jose'
import { isAccessConfigured, verifyAccessRequest } from './auth'
import type { Env } from './env'
import { errorJson, json } from './http'
import { lookupReleases, type LookupDeps } from './lookup/handler'
import { getPhoto, putPhoto } from './photos'
import { createSpikeItem } from './spike/items'
import { ensureUser } from './users'

export type Worker = {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response>
}

export type WorkerDeps = {
  /** Where the Access signing keys come from: the team's JWKS in production, a local set in tests. */
  accessKeys(env: Env): JWTVerifyGetKey
  /** MusicBrainz access for /api/lookup: the real fetch and throttle in production, fakes in tests. */
  lookup: LookupDeps
}

export type Caller = { userId: string; email: string }

export type RouteContext = {
  request: Request
  env: Env
  ctx: ExecutionContext
  caller: Caller
  params: Record<string, string>
}

type Route = {
  method: 'GET' | 'POST' | 'PUT'
  /** Named groups become `params`. */
  path: RegExp
  handle(rc: RouteContext): Promise<Response>
}

function routes(deps: WorkerDeps): Route[] {
  return [
    {
      method: 'GET',
      path: /^\/api\/me$/,
      handle: async ({ caller }) => json({ email: caller.email, userId: caller.userId }),
    },
    {
      // SPIKE ONLY: lets the signed-in owner create a personal test item to attach a photo to.
      method: 'POST',
      path: /^\/api\/spike\/items$/,
      handle: async ({ env, caller }) => json({ id: await createSpikeItem(env.DB, caller.userId) }, 201),
    },
    { method: 'PUT', path: /^\/api\/items\/(?<id>[^/]+)\/photo$/, handle: putPhoto },
    { method: 'GET', path: /^\/api\/items\/(?<id>[^/]+)\/photo$/, handle: getPhoto },
    {
      method: 'GET',
      path: /^\/api\/lookup$/,
      handle: ({ request }) => lookupReleases(new URL(request.url).searchParams, deps.lookup),
    },
  ]
}

async function authenticate(request: Request, env: Env, deps: WorkerDeps): Promise<Caller | Response> {
  const config = { teamDomain: env.ACCESS_TEAM_DOMAIN, aud: env.ACCESS_AUD }
  // Check first: the remote key set can only be built from a valid team domain.
  if (!isAccessConfigured(config)) return errorJson(500, 'access_not_configured')
  const result = await verifyAccessRequest(request, config, deps.accessKeys(env))
  if (!result.ok) return errorJson(401, 'unauthenticated')
  return { userId: await ensureUser(env.DB, result.email), email: result.email }
}

/**
 * Blocks cross-site requests that change data. Browsers send Sec-Fetch-Site on every request;
 * without it (old clients, curl) fall back to comparing Origin, and allow when neither is present.
 */
function isAllowedWrite(request: Request): boolean {
  if (request.method === 'GET' || request.method === 'HEAD') return true
  const site = request.headers.get('Sec-Fetch-Site')
  if (site !== null) return site === 'same-origin' || site === 'none'
  const origin = request.headers.get('Origin')
  return origin === null || origin === new URL(request.url).origin
}

export function createWorker(deps: WorkerDeps): Worker {
  const table = routes(deps)
  return {
    async fetch(request, env, ctx) {
      const { pathname } = new URL(request.url)
      if (pathname === '/api/health') {
        return request.method === 'GET' ? json({ ok: true }) : errorJson(405, 'method_not_allowed')
      }

      const matches = table.map((route) => ({ route, match: route.path.exec(pathname) })).filter((m) => m.match)
      if (matches.length === 0) return errorJson(404, 'not_found')
      const hit = matches.find((m) => m.route.method === request.method)
      if (!hit?.match) return errorJson(405, 'method_not_allowed')

      if (!isAllowedWrite(request)) return errorJson(403, 'forbidden_origin')

      try {
        const caller = await authenticate(request, env, deps)
        if (caller instanceof Response) return caller
        return await hit.route.handle({ request, env, ctx, caller, params: { ...hit.match.groups } })
      } catch (error) {
        // Only the path and message are logged: never tokens or emails.
        console.error('unhandled', { path: pathname, message: error instanceof Error ? error.message : String(error) })
        return errorJson(500, 'internal')
      }
    },
  }
}

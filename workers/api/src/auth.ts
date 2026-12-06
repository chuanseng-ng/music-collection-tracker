import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'

export type AccessConfig = {
  /** Full origin, e.g. https://example.cloudflareaccess.com — also the token's `iss`. */
  teamDomain: string
  /** Application Audience (AUD) tag. */
  aud: string
}

export type AuthResult =
  | { ok: true; email: string }
  | { ok: false; reason: 'not_configured' | 'missing_token' | 'invalid_token' }

export const ACCESS_JWT_HEADER = 'Cf-Access-Jwt-Assertion'

const TEAM_DOMAIN_PATTERN = /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/

/** Both vars set, and the team domain is a full https://<team>.cloudflareaccess.com origin. */
export function isAccessConfigured(config: AccessConfig): boolean {
  return TEAM_DOMAIN_PATTERN.test(config.teamDomain) && config.aud.length > 0
}

/**
 * Verifies the Cloudflare Access token on a request: RS256 signature against the team's keys,
 * `aud`, `iss` and expiry. Returns the lower-cased email, or why it failed. Never throws.
 */
export async function verifyAccessRequest(
  request: Request,
  config: AccessConfig,
  getKey: JWTVerifyGetKey,
): Promise<AuthResult> {
  if (!isAccessConfigured(config)) return { ok: false, reason: 'not_configured' }
  const token = request.headers.get(ACCESS_JWT_HEADER)
  if (!token) {
    console.warn('access_auth_failed', { reason: 'missing_token' })
    return { ok: false, reason: 'missing_token' }
  }
  try {
    const { payload } = await jwtVerify(token, getKey, {
      issuer: config.teamDomain,
      audience: config.aud,
      algorithms: ['RS256'],
    })
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : ''
    if (!email) {
      console.warn('access_auth_failed', { reason: 'invalid_token', code: 'no_email_claim' })
      return { ok: false, reason: 'invalid_token' }
    }
    return { ok: true, email }
  } catch (error) {
    // Only jose's error code and failing claim name are logged, never the token, its payload or the email.
    const { code, claim } = error as { code?: unknown; claim?: unknown }
    console.warn('access_auth_failed', {
      reason: 'invalid_token',
      code: typeof code === 'string' ? code : undefined,
      claim: typeof claim === 'string' ? claim : undefined,
    })
    return { ok: false, reason: 'invalid_token' }
  }
}

const remoteKeySets = new Map<string, JWTVerifyGetKey>()

/** The team's public keys, fetched once per isolate and cached by jose. */
export function remoteAccessKeys(teamDomain: string): JWTVerifyGetKey {
  let keys = remoteKeySets.get(teamDomain)
  if (!keys) {
    keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', teamDomain))
    remoteKeySets.set(teamDomain, keys)
  }
  return keys
}

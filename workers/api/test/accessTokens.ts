import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from 'jose'

export const TEAM_DOMAIN = 'https://spike-test.cloudflareaccess.com'
export const AUD = 'test-aud-0123456789abcdef'

export type TokenFactory = {
  /** Local JWKS holding only the trusted key. */
  keys: JWTVerifyGetKey
  sign(claims?: { email?: string; aud?: string; iss?: string; expiresIn?: string | number }): Promise<string>
  /** Signed with a different key that is not in `keys`. */
  signWithUntrustedKey(email: string): Promise<string>
}

async function signWith(
  privateKey: CryptoKey,
  kid: string,
  claims: { email?: string; aud?: string; iss?: string; expiresIn?: string | number },
): Promise<string> {
  const jwt = new SignJWT({ email: claims.email ?? 'owner@example.com', type: 'app' })
    .setProtectedHeader({ alg: 'RS256', kid })
    .setIssuer(claims.iss ?? TEAM_DOMAIN)
    .setAudience(claims.aud ?? AUD)
    .setSubject('access-user-id')
    .setIssuedAt()
  if (typeof claims.expiresIn === 'number') jwt.setExpirationTime(claims.expiresIn)
  else jwt.setExpirationTime(claims.expiresIn ?? '15m')
  return jwt.sign(privateKey)
}

export async function createTokenFactory(): Promise<TokenFactory> {
  const trusted = await generateKeyPair('RS256')
  const untrusted = await generateKeyPair('RS256')
  const jwk = { ...(await exportJWK(trusted.publicKey)), kid: 'trusted', alg: 'RS256', use: 'sig' }
  return {
    keys: createLocalJWKSet({ keys: [jwk] }),
    sign: (claims = {}) => signWith(trusted.privateKey, 'trusted', claims),
    signWithUntrustedKey: (email) => signWith(untrusted.privateKey, 'trusted', { email }),
  }
}

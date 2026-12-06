import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { verifyAccessRequest } from '../src/auth'
import { AUD, createTokenFactory, TEAM_DOMAIN, type TokenFactory } from './accessTokens'

let tokens: TokenFactory
const config = { teamDomain: TEAM_DOMAIN, aud: AUD }

function requestWith(token?: string): Request {
  const headers = token ? { 'Cf-Access-Jwt-Assertion': token } : undefined
  return new Request('https://spike.test/api/me', { headers })
}

beforeAll(async () => {
  tokens = await createTokenFactory()
})

describe('verifyAccessRequest', () => {
  it('accepts a valid token and returns the lower-cased email', async () => {
    const token = await tokens.sign({ email: 'Owner@Example.com' })
    expect(await verifyAccessRequest(requestWith(token), config, tokens.keys)).toEqual({
      ok: true,
      email: 'owner@example.com',
    })
  })

  it('rejects a request with no Access header', async () => {
    expect(await verifyAccessRequest(requestWith(), config, tokens.keys)).toEqual({
      ok: false,
      reason: 'missing_token',
    })
  })

  it('rejects a token for another Access application (wrong aud)', async () => {
    const token = await tokens.sign({ aud: 'some-other-app' })
    expect(await verifyAccessRequest(requestWith(token), config, tokens.keys)).toEqual({
      ok: false,
      reason: 'invalid_token',
    })
  })

  it('rejects a token from another team (wrong iss)', async () => {
    const token = await tokens.sign({ iss: 'https://evil.cloudflareaccess.com' })
    expect(await verifyAccessRequest(requestWith(token), config, tokens.keys)).toEqual({
      ok: false,
      reason: 'invalid_token',
    })
  })

  it('rejects an expired token', async () => {
    const token = await tokens.sign({ expiresIn: Math.floor(Date.now() / 1000) - 60 })
    expect(await verifyAccessRequest(requestWith(token), config, tokens.keys)).toEqual({
      ok: false,
      reason: 'invalid_token',
    })
  })

  it('rejects a token signed by a key that is not in the team JWKS (bad signature)', async () => {
    const token = await tokens.signWithUntrustedKey('owner@example.com')
    expect(await verifyAccessRequest(requestWith(token), config, tokens.keys)).toEqual({
      ok: false,
      reason: 'invalid_token',
    })
  })

  it('rejects a token with no email claim', async () => {
    const token = await tokens.sign({ email: '' })
    expect(await verifyAccessRequest(requestWith(token), config, tokens.keys)).toEqual({
      ok: false,
      reason: 'invalid_token',
    })
  })

  it('reports not_configured when the team domain or AUD var is empty', async () => {
    const token = await tokens.sign()
    expect(await verifyAccessRequest(requestWith(token), { teamDomain: '', aud: AUD }, tokens.keys)).toEqual({
      ok: false,
      reason: 'not_configured',
    })
    expect(await verifyAccessRequest(requestWith(token), { teamDomain: TEAM_DOMAIN, aud: '' }, tokens.keys)).toEqual({
      ok: false,
      reason: 'not_configured',
    })
    // The team domain must be the full https origin (it is also the token's iss).
    const bare = { teamDomain: 'spike-test.cloudflareaccess.com', aud: AUD }
    expect(await verifyAccessRequest(requestWith(token), bare, tokens.keys)).toEqual({
      ok: false,
      reason: 'not_configured',
    })
  })
})

describe('verifyAccessRequest logging', () => {
  afterEach(() => vi.restoreAllMocks())

  it('logs the jose code and claim for a wrong aud, without the token or email', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const token = await tokens.sign({ aud: 'some-other-app', email: 'secret.person@example.com' })
    await verifyAccessRequest(requestWith(token), config, tokens.keys)
    expect(warn).toHaveBeenCalledTimes(1)
    const [label, detail] = warn.mock.calls[0] as [string, Record<string, unknown>]
    expect(label).toBe('access_auth_failed')
    expect(detail).toMatchObject({ reason: 'invalid_token', code: 'ERR_JWT_CLAIM_VALIDATION_FAILED', claim: 'aud' })
    const logged = JSON.stringify(warn.mock.calls)
    expect(logged).not.toContain(token)
    expect(logged).not.toContain('secret.person')
  })

  it('logs a bad signature with its code', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await verifyAccessRequest(requestWith(await tokens.signWithUntrustedKey('a@example.com')), config, tokens.keys)
    expect(warn.mock.calls[0]?.[1]).toMatchObject({ reason: 'invalid_token', code: expect.stringMatching(/^ERR_/) })
  })

  it('logs a missing token', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await verifyAccessRequest(requestWith(), config, tokens.keys)
    expect(warn.mock.calls[0]).toEqual(['access_auth_failed', { reason: 'missing_token' }])
  })
})

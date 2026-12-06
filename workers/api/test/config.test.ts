import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { experimental_readRawConfig } from 'wrangler'
import { describe, expect, it } from 'vitest'

const CONFIG_PATH = resolve(import.meta.dirname, '../wrangler.jsonc')

type D1Binding = { binding: string; database_name: string; database_id?: string; migrations_dir?: string }
type R2Binding = { binding: string; bucket_name: string }
type RawConfig = {
  name: string
  preview_urls: boolean
  workers_dev: boolean
  d1_databases: D1Binding[]
  r2_buckets: R2Binding[]
  vars: Record<string, string>
  triggers?: unknown
}

const config = experimental_readRawConfig({ config: CONFIG_PATH }).rawConfig as unknown as RawConfig

describe('production wrangler.jsonc', () => {
  it('names the production Worker, with preview URLs off', () => {
    expect(config.name).toBe('music-collection-tracker')
    expect(config.workers_dev).toBe(true)
    expect(config.preview_urls).toBe(false)
  })

  it('binds DB to the production D1 database; its id, once set, is a UUID', () => {
    expect(config.d1_databases).toHaveLength(1)
    const [db] = config.d1_databases
    expect(db).toMatchObject({ binding: 'DB', database_name: 'music-collection-tracker', migrations_dir: 'migrations' })
    if (db.database_id !== undefined) expect(db.database_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
  })

  it('binds only COVERS, to mct-covers (mct-backups arrives with the export feature)', () => {
    expect(config.r2_buckets).toEqual([{ binding: 'COVERS', bucket_name: 'mct-covers' }])
  })

  it('has no cron triggers in Phase 0', () => {
    expect(config.triggers).toBeUndefined()
  })

  it('keeps the Access vars empty until the owner sets them, and well-formed once set', () => {
    expect(Object.keys(config.vars).sort()).toEqual(['ACCESS_AUD', 'ACCESS_TEAM_DOMAIN'])
    const { ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: aud } = config.vars
    if (team !== '') expect(team).toMatch(/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/)
    if (aud !== '') expect(aud).toMatch(/^[0-9a-f]{64}$/)
  })

  it('has no spike resources left (Worker, D1, bucket or Access app)', () => {
    const text = JSON.stringify(config)
    expect(text).not.toContain('-spike')
    expect(text).not.toContain('"covers"')
    // The spike Access app's AUD tag. Production has its own Access app.
    expect(text).not.toContain('3bf4915947a8b7f467d1253e3df859f21a1c52500d751d7a25570f155aa643eb')
  })
})

describe('migrations', () => {
  it('start from a neutral 0001_initial_schema.sql, with no spike names', () => {
    const files = readdirSync(resolve(import.meta.dirname, '../migrations')).sort()
    expect(files[0]).toBe('0001_initial_schema.sql')
    expect(files.filter((name) => name.includes('spike'))).toEqual([])
  })
})

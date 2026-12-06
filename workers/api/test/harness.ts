import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getPlatformProxy } from 'wrangler'
import type { Env } from '../src/env'

const CONFIG_PATH = resolve(import.meta.dirname, '../wrangler.jsonc')
const MIGRATIONS_DIR = resolve(import.meta.dirname, '../migrations')
/** Child tables first, so foreign keys never block the reset. */
const TABLES = ['items', 'household_members', 'households', 'users', 'batch_guard']

export type Harness = {
  env: Env
  /** Collects ctx.waitUntil() promises; await settle() to let them finish. */
  ctx: ExecutionContext
  settle(): Promise<void>
  reset(): Promise<void>
  dispose(): Promise<void>
}

/**
 * Starts local D1 + R2 (workerd via wrangler's getPlatformProxy, in memory) and applies the
 * migrations in name order. Takes a few seconds: call once per test file in beforeAll, dispose in afterAll.
 */
export async function startHarness(): Promise<Harness> {
  const proxy = await getPlatformProxy<Env>({ configPath: CONFIG_PATH, persist: false })
  const env = proxy.env
  const statements = readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .flatMap((name) => readFileSync(resolve(MIGRATIONS_DIR, name), 'utf8').split(';'))
    .map((s) => s.replace(/--.*$/gm, '').trim())
    .filter(Boolean)
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)))
  const pending: Promise<unknown>[] = []
  const ctx = {
    waitUntil: (promise: Promise<unknown>) => void pending.push(promise),
    passThroughOnException: () => {},
  } as unknown as ExecutionContext
  return {
    env,
    ctx,
    async settle() {
      await Promise.all(pending.splice(0))
    },
    async reset() {
      await env.DB.batch(TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t}`)))
      const listed = await env.COVERS.list()
      if (listed.objects.length > 0) await env.COVERS.delete(listed.objects.map((o) => o.key))
    },
    dispose: () => proxy.dispose(),
  }
}

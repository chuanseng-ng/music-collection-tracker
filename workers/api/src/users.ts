/**
 * Returns the users.id for this email, creating the row on first sign-in. Reads first so that
 * a returning user costs no D1 write (the free plan allows 100k rows written a day).
 */
export async function ensureUser(db: D1Database, email: string): Promise<string> {
  const select = db.prepare('SELECT id FROM users WHERE email = ?1').bind(email)
  const existing = await select.first<{ id: string }>()
  if (existing) return existing.id
  await db
    .prepare('INSERT INTO users (id, email) VALUES (?1, ?2) ON CONFLICT (email) DO NOTHING')
    .bind(crypto.randomUUID(), email)
    .run()
  const created = await select.first<{ id: string }>()
  if (!created) throw new Error('ensureUser: row missing after insert')
  return created.id
}

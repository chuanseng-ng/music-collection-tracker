/** Small D1 seeding helpers for the worker tests. Ids are readable strings, not UUIDs. */

export async function addUser(db: D1Database, id: string, displayName: string | null = null): Promise<void> {
  await db
    .prepare('INSERT INTO users (id, email, display_name) VALUES (?1, ?2, ?3)')
    .bind(id, `${id}@example.com`, displayName)
    .run()
}

/** Creates the household with `ownerId` as its owner member, joined at `joinedAt`. */
export async function addHousehold(
  db: D1Database,
  id: string,
  ownerId: string,
  joinedAt = '2026-01-01T00:00:00.000Z',
): Promise<void> {
  await db.batch([
    db.prepare("INSERT INTO households (id, name, owner_id) VALUES (?1, 'Family', ?2)").bind(id, ownerId),
    db
      .prepare("INSERT INTO household_members (household_id, user_id, role, joined_at) VALUES (?1, ?2, 'owner', ?3)")
      .bind(id, ownerId, joinedAt),
  ])
}

export async function addMember(db: D1Database, householdId: string, userId: string, joinedAt: string): Promise<void> {
  await db
    .prepare("INSERT INTO household_members (household_id, user_id, role, joined_at) VALUES (?1, ?2, 'member', ?3)")
    .bind(householdId, userId, joinedAt)
    .run()
}

export type ItemSeed = {
  id: string
  ownerUserId: string
  householdId?: string | null
  status?: 'owned' | 'wishlist'
  deletedAt?: string | null
  photoKey?: string | null
}

export async function addItem(db: D1Database, seed: ItemSeed): Promise<void> {
  await db
    .prepare(
      `INSERT INTO items (id, owner_user_id, household_id, title, status, deleted_at, photo_key)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    )
    .bind(
      seed.id,
      seed.ownerUserId,
      seed.householdId ?? null,
      `Title ${seed.id}`,
      seed.status ?? 'owned',
      seed.deletedAt ?? null,
      seed.photoKey ?? null,
    )
    .run()
}

/** Every row the household functions can touch, in a stable order, for before/after comparison. */
export async function snapshot(db: D1Database): Promise<Record<string, unknown[]>> {
  const rows = async (sql: string) => (await db.prepare(sql).all()).results
  return {
    households: await rows('SELECT * FROM households ORDER BY id'),
    members: await rows('SELECT * FROM household_members ORDER BY household_id, user_id'),
    items: await rows('SELECT * FROM items ORDER BY id'),
    guard: await rows('SELECT * FROM batch_guard'),
  }
}

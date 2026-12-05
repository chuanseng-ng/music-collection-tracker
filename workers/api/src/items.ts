export type AccessibleItem = { id: string; photoKey: string | null }

/**
 * The item if `userId` may see and change its photo: they own it, or they are a member of the
 * household whose collection holds it. Trashed items count as missing. Null otherwise, so callers
 * answer 404 and never reveal that an item exists.
 */
export async function findAccessibleItem(db: D1Database, itemId: string, userId: string): Promise<AccessibleItem | null> {
  const row = await db
    .prepare(
      `SELECT i.id, i.photo_key FROM items i
       WHERE i.id = ?1 AND i.deleted_at IS NULL AND (
         i.owner_user_id = ?2
         OR EXISTS (SELECT 1 FROM household_members m WHERE m.household_id = i.household_id AND m.user_id = ?2)
       )`,
    )
    .bind(itemId, userId)
    .first<{ id: string; photo_key: string | null }>()
  return row ? { id: row.id, photoKey: row.photo_key } : null
}

/** SPIKE ONLY: creates a personal test item so the owner has something to attach a photo to. */
export async function createSpikeItem(db: D1Database, ownerUserId: string): Promise<string> {
  const id = crypto.randomUUID()
  await db
    .prepare("INSERT INTO items (id, owner_user_id, title) VALUES (?1, ?2, 'Cloudflare spike test item')")
    .bind(id, ownerUserId)
    .run()
  return id
}

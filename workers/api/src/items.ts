export type AccessibleItem = { id: string; photoKey: string | null }

/**
 * The item if `userId` may see and change its photo: a personal item (no household) is owner-only;
 * once an item is in a household's collection, only CURRENT members of that household may, so a
 * member who left loses access even though they still own the row. Trashed items count as missing. Null otherwise, so callers
 * answer 404 and never reveal that an item exists.
 */
export async function findAccessibleItem(db: D1Database, itemId: string, userId: string): Promise<AccessibleItem | null> {
  const row = await db
    .prepare(
      `SELECT i.id, i.photo_key FROM items i
       WHERE i.id = ?1 AND i.deleted_at IS NULL AND (
         (i.household_id IS NULL AND i.owner_user_id = ?2)
         OR (i.household_id IS NOT NULL AND EXISTS (
           SELECT 1 FROM household_members m WHERE m.household_id = i.household_id AND m.user_id = ?2
         ))
       )`,
    )
    .bind(itemId, userId)
    .first<{ id: string; photo_key: string | null }>()
  return row ? { id: row.id, photoKey: row.photo_key } : null
}

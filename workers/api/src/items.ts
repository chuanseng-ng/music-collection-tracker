export type AccessibleItem = { id: string; photoKey: string | null }

/**
 * The item if `userId` may see and change its photo. Trashed items count as missing. Null otherwise,
 * so callers answer 404 and never reveal that an item exists.
 *
 * PRD v0.3: a photo follows its item's visibility. Until Phase 2 adds the per-person collection
 * visibility setting, every personal collection is private, so the rule is:
 * - a personal item (no household): its owner only;
 * - a household item: CURRENT members of that household only, so a member who left loses access
 *   even though they still own the row.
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

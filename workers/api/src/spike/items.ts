/** SPIKE ONLY: creates a personal test item so the owner has something to attach a photo to. */
export async function createSpikeItem(db: D1Database, ownerUserId: string): Promise<string> {
  const id = crypto.randomUUID()
  await db
    .prepare("INSERT INTO items (id, owner_user_id, title) VALUES (?1, ?2, 'Cloudflare spike test item')")
    .bind(id, ownerUserId)
    .run()
  return id
}

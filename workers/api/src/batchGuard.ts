/**
 * D1 has no interactive transactions, but a db.batch() is atomic. To make a batch conditional,
 * add guard(...): it inserts 1 into batch_guard when `condition` holds and 0 when it doesn't.
 * The table's CHECK (ok = 1) then aborts the statement, and D1 rolls back the WHOLE batch.
 * The second statement empties the table again, so it never holds rows between batches.
 *
 * `condition` is trusted SQL written in this codebase. Values go in `binds` (?1, ?2, ...).
 */
export function guard(db: D1Database, condition: string, ...binds: unknown[]): D1PreparedStatement[] {
  return [
    db.prepare(`INSERT INTO batch_guard (ok) SELECT CASE WHEN ${condition} THEN 1 ELSE 0 END`).bind(...binds),
    db.prepare('DELETE FROM batch_guard'),
  ]
}

/** True when a batch failed because one of its guards did not hold. */
export function isGuardFailure(error: unknown): boolean {
  return error instanceof Error && error.message.includes('CHECK constraint failed: ok = 1')
}

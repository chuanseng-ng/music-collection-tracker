import { guard, isGuardFailure } from './batchGuard'

export type HouseholdErrorCode = 'not_member' | 'not_owner' | 'target_not_member' | 'conflict'

export class HouseholdError extends Error {
  readonly code: HouseholdErrorCode
  constructor(code: HouseholdErrorCode) {
    super(`household: ${code}`)
    this.name = 'HouseholdError'
    this.code = code
  }
}

export type LeavePlan = {
  householdId: string
  userId: string
  role: 'owner' | 'member'
  memberCount: number
  /** Longest-standing other member (joined_at, then user id). Null when the leaver is the last member. */
  successorId: string | null
}

export type LeaveOutcome =
  | { kind: 'left' }
  | { kind: 'left_and_transferred'; newOwnerId: string }
  | { kind: 'household_deleted' }

/**
 * Invariant every household change keeps: exactly one owner row, and households.owner_id points at
 * it; or the household and all its members are gone. ?1 = household id.
 */
const ONE_OWNER_OR_GONE = `(
  (SELECT COUNT(*) FROM household_members WHERE household_id = ?1 AND role = 'owner') = 1
  AND EXISTS (
    SELECT 1 FROM households h
    JOIN household_members m ON m.household_id = h.id AND m.user_id = h.owner_id AND m.role = 'owner'
    WHERE h.id = ?1
  )
) OR (
  NOT EXISTS (SELECT 1 FROM households WHERE id = ?1)
  AND NOT EXISTS (SELECT 1 FROM household_members WHERE household_id = ?1)
)`

/** Guard statements that abort the batch unless ONE_OWNER_OR_GONE holds for the household. */
export function ownerInvariant(db: D1Database, householdId: string): D1PreparedStatement[] {
  return guard(db, ONE_OWNER_OR_GONE, householdId)
}

/** Reads what leaving would do. Throws HouseholdError('not_member') if the user isn't in the household. */
export async function planLeave(db: D1Database, householdId: string, userId: string): Promise<LeavePlan> {
  const me = await db
    .prepare('SELECT role FROM household_members WHERE household_id = ?1 AND user_id = ?2')
    .bind(householdId, userId)
    .first<{ role: 'owner' | 'member' }>()
  if (!me) throw new HouseholdError('not_member')
  const counted = await db
    .prepare('SELECT COUNT(*) AS n FROM household_members WHERE household_id = ?1')
    .bind(householdId)
    .first<{ n: number }>()
  const successor = await db
    .prepare(
      'SELECT user_id FROM household_members WHERE household_id = ?1 AND user_id <> ?2 ORDER BY joined_at, user_id LIMIT 1',
    )
    .bind(householdId, userId)
    .first<{ user_id: string }>()
  return {
    householdId,
    userId,
    role: me.role,
    memberCount: counted?.n ?? 0,
    successorId: successor?.user_id ?? null,
  }
}

/**
 * The whole leave as ONE batch. The first guard re-checks the plan (nobody joined or left since
 * planLeave read it). The last guard checks the one-owner invariant. Either failing rolls back everything.
 */
export function leaveStatements(db: D1Database, plan: LeavePlan): D1PreparedStatement[] {
  const { householdId, userId, role, memberCount, successorId } = plan
  const stillAsPlanned = guard(
    db,
    `(SELECT COUNT(*) FROM household_members WHERE household_id = ?1) = ?2
     AND EXISTS (SELECT 1 FROM household_members WHERE household_id = ?1 AND user_id = ?3 AND role = ?4)
     AND COALESCE((SELECT user_id FROM household_members WHERE household_id = ?1 AND user_id <> ?3
                   ORDER BY joined_at, user_id LIMIT 1), '') = ?5`,
    householdId,
    memberCount,
    userId,
    role,
    successorId ?? '',
  )
  const invariant = ownerInvariant(db, householdId)

  if (successorId === null) {
    // Last member (PRD F2): owned items go back to their owners' personal collections,
    // wishlist and trashed items are discarded, then the household goes (members by ON DELETE CASCADE).
    return [
      ...stillAsPlanned,
      db
        .prepare("DELETE FROM items WHERE household_id = ?1 AND (status = 'wishlist' OR deleted_at IS NOT NULL)")
        .bind(householdId),
      db
        .prepare('UPDATE items SET household_id = NULL, former_member_name = NULL WHERE household_id = ?1')
        .bind(householdId),
      db.prepare('DELETE FROM households WHERE id = ?1').bind(householdId),
      ...invariant,
    ]
  }

  const statements = [
    ...stillAsPlanned,
    // The leaver's items stay in the household, labelled with their name (PRD F2 / edge cases).
    db
      .prepare(
        `UPDATE items SET former_member_name = (SELECT COALESCE(display_name, email) FROM users WHERE id = ?2)
         WHERE household_id = ?1 AND owner_user_id = ?2`,
      )
      .bind(householdId, userId),
  ]
  if (role === 'owner') {
    // PRD F2: ownership passes automatically to the longest-standing member.
    statements.push(
      db
        .prepare("UPDATE household_members SET role = 'owner' WHERE household_id = ?1 AND user_id = ?2")
        .bind(householdId, successorId),
      db.prepare('UPDATE households SET owner_id = ?2 WHERE id = ?1').bind(householdId, successorId),
    )
  }
  statements.push(
    db.prepare('DELETE FROM household_members WHERE household_id = ?1 AND user_id = ?2').bind(householdId, userId),
    ...invariant,
  )
  return statements
}

async function runBatch(db: D1Database, statements: D1PreparedStatement[]): Promise<void> {
  try {
    await db.batch(statements)
  } catch (error) {
    if (isGuardFailure(error)) throw new HouseholdError('conflict')
    throw error
  }
}

/** Leave a household as one atomic D1 batch (PRD F2 rules). */
export async function leaveHousehold(db: D1Database, householdId: string, userId: string): Promise<LeaveOutcome> {
  const plan = await planLeave(db, householdId, userId)
  await runBatch(db, leaveStatements(db, plan))
  if (plan.successorId === null) return { kind: 'household_deleted' }
  if (plan.role === 'owner') return { kind: 'left_and_transferred', newOwnerId: plan.successorId }
  return { kind: 'left' }
}

/** The whole transfer as ONE batch: precondition guard, three updates, invariant guard. */
export function transferStatements(
  db: D1Database,
  householdId: string,
  fromUserId: string,
  toUserId: string,
): D1PreparedStatement[] {
  return [
    ...guard(
      db,
      `EXISTS (SELECT 1 FROM households WHERE id = ?1 AND owner_id = ?2)
       AND EXISTS (SELECT 1 FROM household_members WHERE household_id = ?1 AND user_id = ?2 AND role = 'owner')
       AND EXISTS (SELECT 1 FROM household_members WHERE household_id = ?1 AND user_id = ?3 AND role = 'member')`,
      householdId,
      fromUserId,
      toUserId,
    ),
    db
      .prepare("UPDATE household_members SET role = 'member' WHERE household_id = ?1 AND user_id = ?2")
      .bind(householdId, fromUserId),
    db
      .prepare("UPDATE household_members SET role = 'owner' WHERE household_id = ?1 AND user_id = ?2")
      .bind(householdId, toUserId),
    db.prepare('UPDATE households SET owner_id = ?2 WHERE id = ?1').bind(householdId, toUserId),
    ...ownerInvariant(db, householdId),
  ]
}

/** The owner hands ownership to another member, as one atomic D1 batch. */
export async function transferOwnership(
  db: D1Database,
  householdId: string,
  fromUserId: string,
  toUserId: string,
): Promise<void> {
  const { results } = await db
    .prepare('SELECT user_id, role FROM household_members WHERE household_id = ?1 AND user_id IN (?2, ?3)')
    .bind(householdId, fromUserId, toUserId)
    .all<{ user_id: string; role: 'owner' | 'member' }>()
  if (results.find((r) => r.user_id === fromUserId)?.role !== 'owner') throw new HouseholdError('not_owner')
  if (fromUserId === toUserId || !results.some((r) => r.user_id === toUserId)) {
    throw new HouseholdError('target_not_member')
  }
  await runBatch(db, transferStatements(db, householdId, fromUserId, toUserId))
}

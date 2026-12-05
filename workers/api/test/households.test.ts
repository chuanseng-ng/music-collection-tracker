import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { isGuardFailure } from '../src/batchGuard'
import {
  HouseholdError,
  leaveHousehold,
  leaveStatements,
  ownerInvariant,
  planLeave,
  transferOwnership,
  transferStatements,
} from '../src/households'
import { addHousehold, addItem, addMember, addUser, snapshot } from './fixtures'
import { startHarness, type Harness } from './harness'

let h: Harness
let db: D1Database

beforeAll(async () => {
  h = await startHarness()
  db = h.env.DB
})
afterAll(async () => {
  await h?.dispose()
})
beforeEach(async () => {
  await h.settle()
  await h.reset()
})

/** Household h1: owner "olivia" (joined first), members "mia" and "max" (later, same second). */
async function seedFamily(): Promise<void> {
  await addUser(db, 'olivia', 'Olivia')
  await addUser(db, 'mia', 'Mia')
  await addUser(db, 'max', null)
  await addHousehold(db, 'h1', 'olivia', '2026-01-01T00:00:00.000Z')
  await addMember(db, 'h1', 'mia', '2026-02-01T00:00:00.000Z')
  await addMember(db, 'h1', 'max', '2026-02-01T00:00:00.000Z')
  await addItem(db, { id: 'i-olivia', ownerUserId: 'olivia', householdId: 'h1' })
  await addItem(db, { id: 'i-mia', ownerUserId: 'mia', householdId: 'h1' })
  await addItem(db, { id: 'i-mia-personal', ownerUserId: 'mia' })
}

async function member(householdId: string, userId: string) {
  return db
    .prepare('SELECT role FROM household_members WHERE household_id = ?1 AND user_id = ?2')
    .bind(householdId, userId)
    .first<{ role: string }>()
}

async function item(id: string) {
  return db
    .prepare('SELECT household_id, former_member_name FROM items WHERE id = ?1')
    .bind(id)
    .first<{ household_id: string | null; former_member_name: string | null }>()
}

async function ownerOf(householdId: string) {
  return (await db.prepare('SELECT owner_id FROM households WHERE id = ?1').bind(householdId).first<{ owner_id: string }>())
    ?.owner_id
}

/** Runs `statements` with a failing statement inserted at `position`; returns the error. */
async function batchWithFailureAt(statements: D1PreparedStatement[], position: number): Promise<unknown> {
  const broken = [...statements]
  broken.splice(position, 0, db.prepare('INSERT INTO no_such_table (x) VALUES (1)'))
  return db.batch(broken).then(
    () => null,
    (error: unknown) => error,
  )
}

describe('leaveHousehold', () => {
  it('a member leaves: their household items stay, labelled with their name, and the owner is unchanged', async () => {
    await seedFamily()
    expect(await leaveHousehold(db, 'h1', 'mia')).toEqual({ kind: 'left' })
    expect(await member('h1', 'mia')).toBeNull()
    expect(await item('i-mia')).toEqual({ household_id: 'h1', former_member_name: 'Mia' })
    expect(await item('i-olivia')).toEqual({ household_id: 'h1', former_member_name: null })
    expect(await item('i-mia-personal')).toEqual({ household_id: null, former_member_name: null })
    expect(await ownerOf('h1')).toBe('olivia')
  })

  it('labels with the email when the leaver has no display name', async () => {
    await seedFamily()
    await addItem(db, { id: 'i-max', ownerUserId: 'max', householdId: 'h1' })
    await leaveHousehold(db, 'h1', 'max')
    expect(await item('i-max')).toEqual({ household_id: 'h1', former_member_name: 'max@example.com' })
  })

  it('the owner leaves: ownership passes to the longest-standing member, ties broken by user id', async () => {
    await seedFamily()
    // mia and max joined at the same instant, so the lower user id ("max") wins.
    expect(await leaveHousehold(db, 'h1', 'olivia')).toEqual({ kind: 'left_and_transferred', newOwnerId: 'max' })
    expect(await ownerOf('h1')).toBe('max')
    expect(await member('h1', 'max')).toEqual({ role: 'owner' })
    expect(await member('h1', 'mia')).toEqual({ role: 'member' })
    expect(await member('h1', 'olivia')).toBeNull()
    expect(await item('i-olivia')).toEqual({ household_id: 'h1', former_member_name: 'Olivia' })
  })

  it('the last member leaves: owned items go home, wishlist and trash are discarded, the household is deleted', async () => {
    await addUser(db, 'solo', 'Solo')
    await addUser(db, 'gone', 'Gone')
    await addHousehold(db, 'h2', 'solo')
    await addItem(db, { id: 'kept', ownerUserId: 'solo', householdId: 'h2' })
    await addItem(db, { id: 'from-former', ownerUserId: 'gone', householdId: 'h2' })
    await db.prepare("UPDATE items SET former_member_name = 'Gone' WHERE id = 'from-former'").run()
    await addItem(db, { id: 'wish', ownerUserId: 'solo', householdId: 'h2', status: 'wishlist' })
    await addItem(db, { id: 'trashed', ownerUserId: 'solo', householdId: 'h2', deletedAt: '2026-03-01T00:00:00.000Z' })

    expect(await leaveHousehold(db, 'h2', 'solo')).toEqual({ kind: 'household_deleted' })

    const after = await snapshot(db)
    expect(after.households).toEqual([])
    expect(after.members).toEqual([])
    expect(after.items.map((row) => (row as { id: string }).id)).toEqual(['from-former', 'kept'])
    expect(await item('kept')).toEqual({ household_id: null, former_member_name: null })
    expect(await item('from-former')).toEqual({ household_id: null, former_member_name: null })
  })

  it('rejects a user who is not a member, changing nothing', async () => {
    await seedFamily()
    await addUser(db, 'stranger')
    const before = await snapshot(db)
    await expect(leaveHousehold(db, 'h1', 'stranger')).rejects.toMatchObject({ code: 'not_member' })
    expect(await snapshot(db)).toEqual(before)
  })
})

describe('leaveHousehold is all-or-nothing', () => {
  const cases = [
    { name: 'member leaves', leaver: 'mia' },
    { name: 'owner leaves (with transfer)', leaver: 'olivia' },
  ]
  for (const { name, leaver } of cases) {
    it(`${name}: a failure at ANY point in the batch leaves every row unchanged`, async () => {
      await seedFamily()
      const plan = await planLeave(db, 'h1', leaver)
      const statements = leaveStatements(db, plan)
      const before = await snapshot(db)
      for (let position = 0; position <= statements.length; position++) {
        const error = await batchWithFailureAt(statements, position)
        expect(error, `failure inserted at ${position}`).toBeInstanceOf(Error)
        expect(await snapshot(db), `failure inserted at ${position}`).toEqual(before)
      }
    })
  }

  it('last member leaves: a failure at ANY point leaves the household, members and items unchanged', async () => {
    await addUser(db, 'solo', 'Solo')
    await addHousehold(db, 'h2', 'solo')
    await addItem(db, { id: 'kept', ownerUserId: 'solo', householdId: 'h2' })
    await addItem(db, { id: 'wish', ownerUserId: 'solo', householdId: 'h2', status: 'wishlist' })
    const statements = leaveStatements(db, await planLeave(db, 'h2', 'solo'))
    const before = await snapshot(db)
    for (let position = 0; position <= statements.length; position++) {
      expect(await batchWithFailureAt(statements, position)).toBeInstanceOf(Error)
      expect(await snapshot(db)).toEqual(before)
    }
  })

  it('a stale plan (someone joined after planning) is refused by the guard and changes nothing', async () => {
    await seedFamily()
    const plan = await planLeave(db, 'h1', 'olivia')
    await addUser(db, 'newbie')
    await addMember(db, 'h1', 'newbie', '2025-12-01T00:00:00.000Z') // would now be the longest-standing
    const before = await snapshot(db)
    const error = await db.batch(leaveStatements(db, plan)).then(
      () => null,
      (e: unknown) => e,
    )
    expect(isGuardFailure(error)).toBe(true)
    expect(await snapshot(db)).toEqual(before)
  })

  it('the invariant guard rolls back an owner deleting themselves without a transfer', async () => {
    await seedFamily()
    const before = await snapshot(db)
    const error = await db
      .batch([
        db.prepare("DELETE FROM household_members WHERE household_id = 'h1' AND user_id = 'olivia'"),
        ...ownerInvariant(db, 'h1'),
      ])
      .then(
        () => null,
        (e: unknown) => e,
      )
    expect(isGuardFailure(error)).toBe(true)
    expect(await snapshot(db)).toEqual(before)
  })
})

describe('transferOwnership', () => {
  it('moves ownership to another member in one batch', async () => {
    await seedFamily()
    await transferOwnership(db, 'h1', 'olivia', 'mia')
    expect(await ownerOf('h1')).toBe('mia')
    expect(await member('h1', 'mia')).toEqual({ role: 'owner' })
    expect(await member('h1', 'olivia')).toEqual({ role: 'member' })
  })

  it('refuses when the caller is not the owner', async () => {
    await seedFamily()
    const before = await snapshot(db)
    await expect(transferOwnership(db, 'h1', 'mia', 'max')).rejects.toMatchObject({ code: 'not_owner' })
    expect(await snapshot(db)).toEqual(before)
  })

  it('refuses a target who is not a member, or is the owner themselves', async () => {
    await seedFamily()
    await addUser(db, 'stranger')
    const before = await snapshot(db)
    await expect(transferOwnership(db, 'h1', 'olivia', 'stranger')).rejects.toMatchObject({
      code: 'target_not_member',
    })
    await expect(transferOwnership(db, 'h1', 'olivia', 'olivia')).rejects.toBeInstanceOf(HouseholdError)
    expect(await snapshot(db)).toEqual(before)
  })

  it('a failure at ANY point in the batch leaves every row unchanged', async () => {
    await seedFamily()
    const statements = transferStatements(db, 'h1', 'olivia', 'mia')
    const before = await snapshot(db)
    for (let position = 0; position <= statements.length; position++) {
      expect(await batchWithFailureAt(statements, position)).toBeInstanceOf(Error)
      expect(await snapshot(db)).toEqual(before)
    }
  })

  it('the precondition guard refuses a transfer to a non-member even if called directly, changing nothing', async () => {
    await seedFamily()
    await addUser(db, 'stranger')
    const before = await snapshot(db)
    const error = await db.batch(transferStatements(db, 'h1', 'olivia', 'stranger')).then(
      () => null,
      (e: unknown) => e,
    )
    expect(isGuardFailure(error)).toBe(true)
    expect(await snapshot(db)).toEqual(before)
  })
})

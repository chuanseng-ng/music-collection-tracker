-- Initial schema (D1 / SQLite), as built and tested in the Cloudflare spike. Minimal subset of PRD
-- section 4.1: Phase 1 adds the rest in new migration files, never by editing this one once applied.
-- Statements are split on semicolons by the test harness, so never put a semicolon in a comment.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE households (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE household_members (
  household_id TEXT NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id),
  role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (household_id, user_id)
);

-- household_id NULL means the item is in its owner's personal collection.
CREATE TABLE items (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users (id),
  household_id TEXT REFERENCES households (id),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'owned' CHECK (status IN ('owned', 'wishlist')),
  former_member_name TEXT,
  photo_key TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX items_household_id ON items (household_id);

-- Always empty. A batch inserts 1 (invariant holds) or 0 (CHECK fails, whole batch rolls back),
-- then deletes the row again. See workers/api/src/batchGuard.ts.
CREATE TABLE batch_guard (ok INTEGER NOT NULL CHECK (ok = 1));

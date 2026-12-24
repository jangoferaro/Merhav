/**
 * 7D.13-B: the professional booking system's tables (staff, services, rooms, time off, lodging units and
 * stays). Additive: a business that sets none of this keeps the one shared calendar it had (bookings with
 * resource '' and staff_id ''), and its bookings work exactly as before.
 */
import type { DatabaseSync } from "node:sqlite";

function addColumn(d: DatabaseSync, table: string, column: string, ddl: string) {
  const cols = d.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}

export function migrateSchedule(d: DatabaseSync) {
  d.exec(`
  -- A person who takes appointments. weekly: '' = the business's opening hours, else JSON [7][{start,end}].
  -- breaks: JSON [{day,start,end}] taken out of the day every week. owner_calendar: the owner's Google
  -- Calendar (when connected) blocks this person too.
  CREATE TABLE IF NOT EXISTS booking_staff (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    weekly TEXT NOT NULL DEFAULT '',
    breaks TEXT NOT NULL DEFAULT '[]',
    owner_calendar INTEGER NOT NULL DEFAULT 1,
    active INTEGER NOT NULL DEFAULT 1,
    sort INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS booking_staff_ws ON booking_staff(workspace_id);
  -- A room, chair, court or machine a service needs (one booking at a time).
  CREATE TABLE IF NOT EXISTS booking_rooms (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  );
  -- A bookable service. staff_ids / room_ids: JSON arrays; [] staff = anyone, [] rooms = needs no room.
  -- capacity > 1: a group session (class) with that many seats; waitlist: a full session offers the list.
  CREATE TABLE IF NOT EXISTS booking_services (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    minutes INTEGER NOT NULL,
    buffer_minutes INTEGER NOT NULL DEFAULT 0,
    price TEXT NOT NULL DEFAULT '',
    staff_ids TEXT NOT NULL DEFAULT '[]',
    room_ids TEXT NOT NULL DEFAULT '[]',
    capacity INTEGER NOT NULL DEFAULT 1,
    waitlist INTEGER NOT NULL DEFAULT 1,
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS booking_services_ws ON booking_services(workspace_id);
  -- Time off: a vacation, a sick day, a one-off break. staff_id '' and room_id '' = the whole business.
  CREATE TABLE IF NOT EXISTS booking_timeoff (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    staff_id TEXT NOT NULL DEFAULT '',
    room_id TEXT NOT NULL DEFAULT '',
    starts_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS booking_timeoff_ws ON booking_timeoff(workspace_id, starts_at);
  -- Lodging: a room, cabin or apartment let by the night.
  CREATE TABLE IF NOT EXISTS lodging_units (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    max_adults INTEGER NOT NULL DEFAULT 2,
    max_children INTEGER NOT NULL DEFAULT 0,
    max_guests INTEGER NOT NULL DEFAULT 2,
    pets INTEGER NOT NULL DEFAULT 0,
    price_night TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    sort INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  -- A stay: nights from check_in (inclusive) to check_out (exclusive), local dates of the business.
  CREATE TABLE IF NOT EXISTS stays (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    unit_id TEXT NOT NULL,
    guest_name TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    adults INTEGER NOT NULL DEFAULT 1,
    children INTEGER NOT NULL DEFAULT 0,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'confirmed',
    source TEXT NOT NULL DEFAULT 'manual',
    conversation_id TEXT,
    notes TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS stays_ws ON stays(workspace_id, check_in);
  -- One row per night an active stay holds a unit: the primary key is the database's own guard that a
  -- unit is never sold twice for the same night, whatever process writes.
  CREATE TABLE IF NOT EXISTS stay_nights (
    workspace_id TEXT NOT NULL,
    unit_id TEXT NOT NULL,
    night TEXT NOT NULL,
    stay_id TEXT NOT NULL,
    PRIMARY KEY (workspace_id, unit_id, night)
  );
  CREATE INDEX IF NOT EXISTS stay_nights_stay ON stay_nights(stay_id);
  `);
  // Who and what a booking takes. '' = the business's one shared calendar (every booking before 7D.13).
  addColumn(d, "bookings", "staff_id", "TEXT NOT NULL DEFAULT ''");
  addColumn(d, "bookings", "room_id", "TEXT NOT NULL DEFAULT ''");
  addColumn(d, "bookings", "service_id", "TEXT NOT NULL DEFAULT ''");
  addColumn(d, "bookings", "seats", "INTEGER NOT NULL DEFAULT 1");
  // A class's fixed session times, JSON [{day,time}] ([] = any start within the hours).
  addColumn(d, "booking_services", "session_times", "TEXT NOT NULL DEFAULT '[]'");
}

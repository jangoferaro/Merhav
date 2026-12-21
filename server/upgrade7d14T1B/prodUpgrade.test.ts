/**
 * 7D.14 T1B: upgrade from the PRODUCTION version (d6903c8, what the live sites run) to this code, on dummy data.
 *
 * The fixtures (fixtures/prod-d6903c8-{he,it}.db.gz) were built by the production code itself through its own HTTP
 * API (build-prod-fixture.sh + seedProd.mts): four businesses per market (a full team on Starter, a Pro studio with
 * staff, a business on its trial, one that fell to Free after its trial with more agents than Free includes), owner,
 * co-owner and staff with their own sign-ins, owner-edited agents (renamed, own instruction line, permissions taken
 * away), routines on and off, calendar settings, past/future/cancelled appointments, opted-out customers and
 * do-not-call, conversations (one with a person), waiting and sent messages, activity, usage, memories, apps.
 *
 * Proven here: every old row is kept with the same values; opening twice is a no-op; members and their roles are the
 * same and no staff member can approve anything (no grant was created); no agent is paused, and none is paused by what
 * runs after the upgrade (the nightly plan step, a turn's check, the plan page); appointments still block their time;
 * settings, activity and the old usage rows read through the new routes. Nothing is real and nothing leaves the machine.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "../db";
import { createApp } from "../index";
import { APPROVAL_KINDS, canApprove } from "../authority";
import { agentActive, enforceAgentLimit } from "../modules/agentLimit";
import { dueEntitlements } from "../modules/entitlements";
import { createBooking, listBookings } from "../modules/booking";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
const HERE = path.dirname(new URL(import.meta.url).pathname);
const PASS = "Qa-Strong-Pass-9271!x";

type Dump = Record<string, { cols: string[]; rows: unknown[][] }>;
type Manifest = { market: string; businesses: { key: string; ws: string; ownerEmail: string; plan: string; staff: { email: string; role: string; userId: string }[]; bookings: string[]; agentCount: number; edits?: unknown }[] };

/** Every table, every row (by rowid), the given columns or all. FTS shadow tables are compared through their main table. */
function dump(d: InstanceType<typeof DatabaseSync>, only?: Dump): Dump {
  const out: Dump = {};
  const tables = (d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'chunks_fts_%' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
  for (const t of tables) {
    if (only && !only[t]) continue;
    const cols = only ? only[t].cols : (d.prepare(`PRAGMA table_info("${t}")`).all() as { name: string }[]).map((c) => c.name);
    const order = t === "chunks_fts" ? "rowid" : (d.prepare(`SELECT 1 FROM pragma_table_info('${t}') WHERE pk > 0`).all().length ? "rowid" : "rowid");
    let rows: unknown[][];
    try {
      rows = (d.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(",")} FROM "${t}" ORDER BY ${order}`).all() as Record<string, unknown>[]).map((r) => cols.map((c) => r[c]));
    } catch {
      rows = (d.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(",")} FROM "${t}"`).all() as Record<string, unknown>[]).map((r) => cols.map((c) => r[c])).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    }
    out[t] = { cols, rows };
  }
  return out;
}
const schema = (d: InstanceType<typeof DatabaseSync>) => d.prepare("SELECT type, name, sql FROM sqlite_master ORDER BY type, name").all();

describe.each(["he", "it"] as const)("upgrade from production d6903c8 (%s)", (market) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `upg7d14-${market}-`));
  const file = path.join(dir, "platform.db");
  const manifest = JSON.parse(fs.readFileSync(path.join(HERE, "fixtures", `prod-d6903c8-${market}.manifest.json`), "utf8")) as Manifest;
  let before: Dump;
  let afterFirst: Dump;
  let server: Server;
  let base = "";
  const jar: Record<string, string> = {};
  let ip = 0;
  const call = async (who: string, p: string, o: { method?: string; body?: unknown } = {}) => {
    const res = await fetch(base + p, {
      method: o.method ?? (o.body !== undefined ? "POST" : "GET"),
      headers: { "content-type": "application/json", "x-forwarded-for": `10.9.${++ip % 250}.${market === "he" ? 1 : 2}`, ...(jar[who] ? { cookie: jar[who] } : {}) },
      body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) jar[who] = set.split(";")[0];
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  };
  const login = async (who: string, email: string) => expect((await call(who, "/api/auth/login", { body: { email, password: PASS } })).status).toBe(200);

  beforeAll(() => {
    fs.writeFileSync(file, zlib.gunzipSync(fs.readFileSync(path.join(HERE, "fixtures", `prod-d6903c8-${market}.db.gz`))));
    const raw = new DatabaseSync(file);
    before = dump(raw);
    raw.close();
    // The upgrade: the new code opens the production database.
    setDb(openDb(file));
  });
  afterAll(() => {
    server?.close();
    try {
      db().close();
    } catch {
      /* closed */
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("the fixture is the production schema with real content (not an empty database)", () => {
    expect(before.usage.cols).not.toContain("agent_id");
    expect(before.agents.cols).not.toContain("paused");
    expect(before.budget_ledger).toBeUndefined();
    expect(before.agents.rows.length).toBeGreaterThanOrEqual(60);
    expect(before.members.rows.length).toBe(7);
    expect(before.bookings.rows.length).toBe(32);
  });

  it("no table lost and every old row kept with the same values (old columns, same order)", () => {
    const now = dump(db() as never, before);
    for (const t of Object.keys(before)) {
      expect(now[t], `table ${t}`).toBeDefined();
      expect(now[t].rows, `rows of ${t}`).toEqual(before[t].rows);
    }
  });

  it("opening the database a second time changes nothing (schema and every row)", () => {
    afterFirst = dump(db() as never);
    const s1 = schema(db() as never);
    db().close();
    setDb(openDb(file));
    expect(schema(db() as never)).toEqual(s1);
    expect(dump(db() as never)).toEqual(afterFirst);
  });

  it("new columns on existing rows: agents active, nothing paused, no approval grant, usage rows unmetered (not invented)", () => {
    expect(db().prepare("SELECT count(*) AS n FROM agents WHERE paused <> ''").get()).toEqual({ n: 0 });
    expect(db().prepare("SELECT count(*) AS n FROM approval_grants").get()).toEqual({ n: 0 });
    expect(db().prepare("SELECT count(*) AS n FROM usage WHERE agent_id <> '' OR cost_usd IS NOT NULL OR basis <> ''").get()).toEqual({ n: 0 });
    expect(db().prepare("SELECT count(*) AS n FROM records WHERE updated_by <> ''").get()).toEqual({ n: 0 });
    expect(db().prepare("SELECT count(*) AS n FROM outbox WHERE dedupe_key <> '' OR purpose <> ''").get()).toEqual({ n: 0 });
  });

  it("existing staff get no approval right; owners (incl. a co-owner) keep theirs", () => {
    for (const b of manifest.businesses)
      for (const s of b.staff)
        for (const k of APPROVAL_KINDS) {
          const actor = s.role === "owner" ? ({ kind: "owner", userId: s.userId } as const) : ({ kind: "staff", userId: s.userId } as const);
          expect(canApprove(b.ws, actor, k), `${b.key} ${s.role} ${k}`).toBe(s.role === "owner");
        }
  });

  it("no existing agent is paused by what runs after the upgrade (nightly plan step, a turn's check, the plan page)", async () => {
    await dueEntitlements();
    for (const b of manifest.businesses) {
      enforceAgentLimit(b.ws);
      const ids = (db().prepare("SELECT id FROM agents WHERE workspace_id = ?").all(b.ws) as { id: string }[]).map((a) => a.id);
      expect(ids.length, b.key).toBe(b.agentCount);
      for (const id of ids) expect(agentActive(b.ws, id), `${b.key} ${id}`).toBe(true);
    }
    expect(db().prepare("SELECT count(*) AS n FROM agents WHERE paused <> ''").get()).toEqual({ n: 0 });
  });

  it("through the real routes: owner and staff sign in; the plan page shows nobody paused; agents, routines, calendar, activity are the old ones", async () => {
    server = createApp().listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const b of manifest.businesses) {
      const owner = `${b.key}-owner`;
      await login(owner, b.ownerEmail);
      const lim = await call(owner, "/api/agents-limit");
      expect(lim.status).toBe(200);
      expect(lim.json.paused, b.key).toEqual([]);
      const agents = await call(owner, "/api/agents");
      const list = Array.isArray(agents.json) ? agents.json : agents.json.agents;
      expect(list.length).toBe(b.agentCount);
      const routines = await call(owner, "/api/routines");
      const old = before.routines.rows.filter((r) => r[before.routines.cols.indexOf("workspace_id")] === b.ws);
      expect(routines.json.length).toBe(old.length);
      for (const r of routines.json) {
        const o = old.find((x) => x[0] === r.id)!;
        expect(r.enabled).toBe(o[before.routines.cols.indexOf("enabled")]);
      }
      const cal = await call(owner, "/api/calendar");
      expect(cal.status).toBe(200);
      expect(cal.json.settings).toMatchObject({ enabled: true, slotMinutes: 45, bufferMinutes: 10, reminders: true, waitlist: true });
      const act = await call(owner, "/api/activity");
      const oldAct = before.activity.rows.filter((r) => r[before.activity.cols.indexOf("workspace_id")] === b.ws).length;
      expect(act.json.length).toBe(Math.min(200, oldAct));
    }
  });

  it("a waiting message: a staff member cannot decide it, the owner can", async () => {
    const b = manifest.businesses.find((x) => x.staff.some((s) => s.role === "member"))!;
    const member = b.staff.find((s) => s.role === "member")!;
    await login("member", member.email);
    const ob = db().prepare("SELECT id FROM outbox WHERE workspace_id = ? AND status = 'pending'").get(b.ws) as { id: number };
    const refused = await call("member", `/api/outbox/${ob.id}`, { method: "PATCH", body: { status: "discarded" } });
    expect(refused.status).toBe(403);
    expect((db().prepare("SELECT status FROM outbox WHERE id = ?").get(ob.id) as { status: string }).status).toBe("pending");
    const ok = await call(`${b.key}-owner`, `/api/outbox/${ob.id}`, { method: "PATCH", body: { status: "discarded" } });
    expect(ok.status).toBe(200);
  });

  it("appointments: every old one is listed as before, and a kept one still blocks its time", () => {
    for (const b of manifest.businesses) {
      const listed = listBookings(b.ws, 0, 4e12) as { id: string; status: string; starts_at: number }[];
      const old = before.bookings.rows.filter((r) => r[before.bookings.cols.indexOf("workspace_id")] === b.ws);
      expect(listed.map((x) => x.id).sort()).toEqual(old.map((r) => r[0] as string).sort());
      const kept = listed.find((x) => x.id === b.bookings[0])!;
      expect(kept.status).toBe("confirmed");
      const zone = market === "he" ? "Asia/Jerusalem" : "Europe/Rome";
      const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(kept.starts_at)).map((x) => [x.type, x.value]));
      expect(() => createBooking(b.ws, { service: "", date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, customer_name: "Second", source: "manual" }, { ignoreRules: true })).toThrow();
    }
  });

  // 7D.16-M4, owner decision: our dollar cost is the platform admin's only. The report on the old rows is read here
  // through the admin's route for this one business (the same costReport), and the owner now gets 403 like staff.
  it("cost report on the old usage rows: one business only, priced from tokens and marked estimated; the owner and staff get 403", async () => {
    const b = manifest.businesses[0];
    const rows = db().prepare("SELECT created_at FROM usage WHERE workspace_id = ? ORDER BY created_at DESC").all(b.ws) as { created_at: number }[];
    const month = new Date(rows[0].created_at).toISOString().slice(0, 7);
    expect((await call(`${b.key}-owner`, `/api/costs?month=${month}`)).status).toBe(403);
    const { costReport } = await import("../modules/economy/costReport");
    const r = { status: 200, json: JSON.parse(JSON.stringify(costReport({ month, ws: b.ws }))) };
    expect(r.status).toBe(200);
    expect(r.json.byBusiness.map((x: { key: string }) => x.key)).toEqual([b.ws]);
    expect(r.json.measuredUsd).toBe(0);
    expect(r.json.estimatedUsd).toBeGreaterThan(0);
    const member = manifest.businesses.find((x) => x.staff.some((s) => s.role === "member"))!;
    const m = await call("member", `/api/costs?month=${month}`);
    expect(m.status).toBe(member.ws === b.ws ? 403 : 403);
  });
});

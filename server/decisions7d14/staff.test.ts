/**
 * 7D.14-T6, the owner's decision (verbatim): "לעובדים קיימים לא תינתן הרשאת אישור אוטומטית. רק הבעלים רשאי
 * להעניק הרשאה מפורשת, מוגדרת וניתנת לביטול."
 *
 * What is new here (not repeated from approvals7d13/authority.test.ts A2-A6, which already prove that only the
 * owner grants, per kind, revocably and audited):
 *   - upgrading a database from before 7D.13 (no approval tables) with existing staff, of every role, gives
 *     nobody a grant, and nobody but the owner may approve anything; a second start changes nothing;
 *   - a staff member invited after the upgrade starts with nothing too;
 *   - the signed-in staff member's own view (/team/my-approvals) is empty until the owner grants.
 * Dummy businesses he1 / it1, temp database file, no network.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { sha256, createUserWithMembership } = await import("../auth");
const { createApp } = await import("../index");
const { APPROVAL_KINDS, canApprove, grantApproval } = await import("../authority");

let server: Server;
let base = "";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "t6-staff-"));
const file = path.join(dir, "platform.db");

beforeAll(async () => {
  Object.assign(ENV, { publicUrl: "https://app.example", adminEmails: [] });
  // A business database as it was before 7D.13: owner and staff, no approval tables.
  const old = openDb(file);
  setDb(old);
  old.prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','מספרת הדגמה','he','pro',0), ('it1','Salone Demo','it','pro',0)").run();
  for (const [id, email] of [["own", "o@x.test"], ["mem", "m@x.test"], ["adm", "a@x.test"]]) old.prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES (?,?,?,'x',0,1)").run(id, email, id);
  for (const ws of ["he1", "it1"]) old.prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,?,?), (?,?,?), (?,?,?)").run(ws, "own", "owner", ws, "mem", "member", ws, "adm", "admin");
  old.exec("DROP TABLE approval_audit; DROP TABLE approval_grants;");
  old.close();
  // The new version starts on it (twice: a restart must not change anything either).
  openDb(file).close();
  setDb(openDb(file));
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
  db().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function session(user: string, ws: string) {
  const token = `tok-${user}-${Math.random().toString(36).slice(2)}`;
  db().prepare("INSERT INTO sessions (token_hash, user_id, workspace_id, expires_at, created_at) VALUES (?,?,?,?,?)").run(sha256(token), user, ws, Date.now() + 864e5, Date.now());
  return { cookie: `sid=${token}` };
}
const myApprovals = async (user: string, ws: string) => (await (await fetch(`${base}/api/team/my-approvals`, { headers: session(user, ws) })).json()).kinds as string[];

describe.each(["he1", "it1"])("existing staff after the upgrade (%s)", (ws) => {
  it("no grant was created for anyone, and only the owner may approve, of every kind", () => {
    expect(db().prepare("SELECT count(*) AS n FROM approval_grants WHERE workspace_id = ?").get(ws)).toEqual({ n: 0 });
    expect(db().prepare("SELECT count(*) AS n FROM approval_audit WHERE workspace_id = ? AND action = 'grant'").get(ws)).toEqual({ n: 0 });
    for (const k of APPROVAL_KINDS) {
      expect(canApprove(ws, { kind: "owner", userId: "own", via: "session" }, k)).toBe(true);
      expect(canApprove(ws, { kind: "staff", userId: "mem" }, k)).toBe(false);
      expect(canApprove(ws, { kind: "staff", userId: "adm" }, k)).toBe(false);
    }
  });

  it("the staff members' own screen shows nothing to approve; the owner's shows everything", async () => {
    expect(await myApprovals("mem", ws)).toEqual([]);
    expect(await myApprovals("adm", ws)).toEqual([]);
    expect((await myApprovals("own", ws)).sort()).toEqual([...APPROVAL_KINDS].sort());
  });

  it("someone invited after the upgrade starts with nothing", () => {
    const id = createUserWithMembership(`new-${ws}@x.test`, "new", "Passw0rd!long", ws, "member");
    for (const k of APPROVAL_KINDS) expect(canApprove(ws, { kind: "staff", userId: id }, k)).toBe(false);
  });

  it("an explicit grant by the owner is scoped to the kinds chosen (one business, one person)", () => {
    grantApproval(ws, "mem", ["bookings"], "own");
    expect(canApprove(ws, { kind: "staff", userId: "mem" }, "bookings")).toBe(true);
    expect(canApprove(ws, { kind: "staff", userId: "mem" }, "messages")).toBe(false);
    expect(canApprove(ws, { kind: "staff", userId: "adm" }, "bookings")).toBe(false);
    expect(db().prepare("SELECT action, kind, by_user FROM approval_audit WHERE workspace_id = ? AND action = 'grant'").all(ws)).toEqual([{ action: "grant", kind: "bookings", by_user: "own" }]);
  });
});

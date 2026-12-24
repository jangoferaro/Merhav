import { describe, expect, it } from "vitest";
import { db, openDb, setDb } from "./db";

setDb(openDb(":memory:"));
const { mediaThisMonth } = await import("./plans");
const { deleteMedia } = await import("./modules/studio");
const { knownContact } = await import("./channels");
const { dueEntitlements } = await import("./modules/entitlements");
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','עסק','he','free',1)").run();

describe("round 4: money", () => {
  it("deleting a picture doesn't give the month's allowance back", () => {
    db().prepare("INSERT INTO media (id, workspace_id, kind, mime, file, size, meta, created_at) VALUES ('m1','w','image','image/png','x.png',1,'{}',?)").run(Date.now());
    expect(mediaThisMonth("w")).toBe(1);
    deleteMedia("w", "m1");
    expect(mediaThisMonth("w")).toBe(1);
  });

  it("WhatsApp only to the business's own contacts", () => {
    expect(knownContact("w", "+972501234567")).toBe(false);
    db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, created_at, updated_at) VALUES ('c','w','whatsapp','whatsapp:+972501234567',0,0)").run();
    expect(knownContact("w", "+972501234567")).toBe(true);
  });

  it("a domain outside the plan is released after a week's grace", async () => {
    db().prepare("INSERT INTO site_domains (workspace_id, host, base, mode, provider, rid, rid2, bare_ok, records, status, started_at, checked_at, reminded, live_at, error) VALUES ('w','www.x.co.il','x.co.il','www','{}','','',0,'[]','live',0,0,0,0,'')").run();
    await dueEntitlements();
    expect(db().prepare("SELECT 1 FROM site_domains WHERE workspace_id = 'w'").get()).toBeTruthy();
    db().prepare("UPDATE entitlement_lapses SET since = ?").run(Date.now() - 8 * 864e5);
    await dueEntitlements();
    expect(db().prepare("SELECT 1 FROM site_domains WHERE workspace_id = 'w'").get()).toBeFalsy();
  });
});

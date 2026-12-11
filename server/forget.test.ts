import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { db, openDb, setDb } from "./db";

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "fg-")), "app.db");
setDb(openDb(file));
const { forgetCustomer } = await import("./modules/forget");

describe("forget a customer", () => {
  it("removes what the business holds about them, keeps an opt-out, and touches no one else", async () => {
    const d = db();
    for (const w of ["a", "b"]) d.prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,'he','free',1)").run(w, w);
    const conv = d.prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, created_at, updated_at, contact) VALUES (?,?,?,?,1,1,?)");
    conv.run("c1", "a", "whatsapp", "whatsapp:+972501234567", "");
    conv.run("c2", "a", "phone", "CAx", "+972501234567");
    conv.run("c3", "a", "whatsapp", "whatsapp:+972509999999", "");
    conv.run("c4", "b", "whatsapp", "whatsapp:+972501234567", "");
    for (const c of ["c1", "c2", "c3", "c4"]) d.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?,'user','hi',1)").run(c);
    d.exec("PRAGMA foreign_keys = OFF");
    const rec = d.prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_at, updated_at) VALUES (?,?,?,?,?,1,1)");
    rec.run("r1", "app", "a", "lead", JSON.stringify({ phone: "0501234567" }));
    rec.run("r2", "app", "a", "lead", JSON.stringify({ phone: "0509999999" }));
    rec.run("r3", "app", "b", "lead", JSON.stringify({ phone: "0501234567" }));
    d.prepare("INSERT INTO bookings (id, workspace_id, customer_name, phone, starts_at, ends_at, created_at) VALUES ('bk','a','דנה','+972501234567',1,2,1)").run();
    d.prepare("INSERT INTO broadcast_contacts (workspace_id, phone, name, source, consent_at, opted_out_at) VALUES ('a','+972501234567','דנה','x',1,5)").run();
    d.prepare("INSERT INTO outbox (workspace_id, channel, recipient, body, status, created_at) VALUES ('a','whatsapp','whatsapp:+972501234567','x','pending',1)").run();

    d.exec("PRAGMA foreign_keys = ON");
    await forgetCustomer("a", { conversationId: "c1" });

    const ids = (sql: string) => (d.prepare(sql).all() as { id: string }[]).map((r) => r.id).sort();
    expect(ids("SELECT id FROM conversations")).toEqual(["c3", "c4"]);
    expect((d.prepare("SELECT conversation_id FROM messages ORDER BY 1").all() as { conversation_id: string }[]).map((r) => r.conversation_id)).toEqual(["c3", "c4"]);
    expect(ids("SELECT id FROM records")).toEqual(["r2", "r3"]);
    expect(ids("SELECT id FROM bookings")).toEqual([]);
    expect(d.prepare("SELECT 1 FROM outbox").get()).toBeFalsy();
    // They opted out, so the number stays (nameless) and they are never messaged again.
    expect(d.prepare("SELECT name, opted_out_at FROM broadcast_contacts WHERE workspace_id = 'a'").get()).toEqual({ name: "", opted_out_at: 5 });
  });

  it("a conversation of another business can't be named", async () => {
    await forgetCustomer("a", { conversationId: "c4" });
    expect(db().prepare("SELECT 1 FROM conversations WHERE id = 'c4'").get()).toBeTruthy();
  });
});

describe("primary owner", () => {
  it("an existing business gets its first owner as primary", () => {
    const d = db();
    d.prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('p','p','he','free',1)").run();
    for (const u of ["u1", "u2"]) d.prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,'h',1)").run(u, `${u}@x.co`, u);
    d.prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('p','u1','owner')").run();
    d.prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('p','u2','owner')").run();
    d.prepare("UPDATE workspaces SET primary_owner = '' WHERE id = 'p'").run();
    setDb(openDb(file));
    expect((db().prepare("SELECT primary_owner FROM workspaces WHERE id = 'p'").get() as { primary_owner: string }).primary_owner).toBe("u1");
  });
});

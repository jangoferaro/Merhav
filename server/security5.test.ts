import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { db, openDb, setDb } from "./db";
import { noLinks } from "../shared/noLinks";

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "r5-")), "app.db");
setDb(openDb(file));
const { disown, takeBack, useVerification } = await import("./modules/emailVerify");
const { sha256 } = await import("./auth");

describe("round 5", () => {
  it("owners who set their number before the code keep it, unless two businesses claim it", () => {
    const d = db();
    d.prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, owner_whatsapp) VALUES ('a','א','he','free',1,'+972501111111,+972502222222')").run();
    d.prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, owner_whatsapp) VALUES ('b','ב','he','free',2,'+972502222222')").run();
    d.exec("DROP TABLE owner_phone_kept");
    setDb(openDb(file));
    const rows = db().prepare("SELECT phone, workspace_id FROM owner_phone_verified ORDER BY phone").all();
    expect(rows).toEqual([{ phone: "+972501111111", workspace_id: "a" }]);
  });

  it("when the real owner of the e-mail takes the account back, the old ways in are gone", () => {
    const d = db();
    d.prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u','x@y.co','x','h',1)").run();
    d.prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('a','u','owner')").run();
    takeBack("u");
    expect(d.prepare("SELECT 1 FROM owner_phone_verified WHERE workspace_id = 'a'").get()).toBeFalsy();
    expect((d.prepare("SELECT owner_whatsapp FROM workspaces WHERE id = 'a'").get() as { owner_whatsapp: string }).owner_whatsapp).toBe("");
    // Another business is untouched.
    expect((d.prepare("SELECT owner_whatsapp FROM workspaces WHERE id = 'b'").get() as { owner_whatsapp: string }).owner_whatsapp).toBe("+972502222222");
  });

  it("names lose their links", () => {
    expect(noLinks("דנה https://evil.co/x", 60)).not.toMatch(/evil|http/);
    expect(noLinks("דנה כהן", 60)).toBe("דנה כהן");
  });

  it("'it wasn't me' takes the account back; confirming the address takes nothing away", () => {
    const d = db();
    d.prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('v','v@y.co','v','scrypt$aa$bb',1,0)").run();
    d.prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('vw','ו','he','free',3)").run();
    d.prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('vw','v','owner')").run();
    d.prepare("INSERT INTO api_keys (id, workspace_id, name, prefix, key_hash, created_at) VALUES ('k','vw','k','p','h',1)").run();
    d.prepare("INSERT INTO email_verify (token_hash, user_id, expires_at) VALUES (?,?,?)").run(sha256("t1"), "v", Date.now() + 1e6);
    expect(disown("t1")).toBe(true);
    expect(d.prepare("SELECT 1 FROM api_keys WHERE workspace_id = 'vw'").get()).toBeFalsy();
    expect((d.prepare("SELECT password_hash FROM users WHERE id = 'v'").get() as { password_hash: string }).password_hash).not.toBe("scrypt$aa$bb");
    // Confirmed by whoever registered: the address is proven, and the password is the one they chose.
    d.prepare("INSERT INTO email_verify (token_hash, user_id, expires_at) VALUES (?,?,?)").run(sha256("t2"), "u", Date.now() + 1e6);
    d.prepare("UPDATE users SET email_verified = 0 WHERE id = 'u'").run();
    const chosen = () => (d.prepare("SELECT password_hash, email_verified FROM users WHERE id = 'u'").get() as { password_hash: string; email_verified: number });
    const before = chosen().password_hash;
    expect(useVerification("t2")).toBe("u");
    expect(chosen()).toEqual({ password_hash: before, email_verified: 1 });
    expect(useVerification("t2")).toBe(false); // once
  });
});

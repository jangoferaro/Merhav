import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { db, openDb, setDb } from "./db";
import { noLinks } from "../shared/noLinks";

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "r5-")), "app.db");
setDb(openDb(file));
const { takeBack } = await import("./modules/emailVerify");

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
});

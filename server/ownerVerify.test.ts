import { describe, expect, it } from "vitest";
import { db, openDb, setDb } from "./db";

setDb(openDb(":memory:"));
const o = await import("./modules/ownerline");
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, owner_whatsapp) VALUES ('real','אמיתי','he','pro',1,'+972501234567'), ('evil','תוקף','he','pro',2,'')").run();
const P = "whatsapp:+972501234567";

describe("owner number belongs to whoever proves it", () => {
  it("a number typed in the settings is only a claim: nothing in or out until the code", () => {
    expect(o.ownerFromMessage(P, "מה קורה?")).toBeNull();
    expect(o.ownerUnverified(P)).toBe(true);
    expect(o.ownerFromMessage(P, o.ownerCode("real"))).toBeNull(); // the code alone, without 🔑, is not a link
    expect(o.ownerFromMessage(P, `מה קורה היום? 🔑${o.ownerCode("real")}`)).toBe("real");
    expect(o.ownerVerified("real", "+972501234567")).toBe(true);
    expect(o.ownerFromMessage(P, "היי")).toBe("real");
  });

  it("a code is used once, then a fresh one is issued", () => {
    const before = o.ownerCode("real");
    db().prepare("DELETE FROM owner_phone_verified").run();
    expect(o.ownerFromMessage(P, `🔑${before}`)).toBe("real");
    expect(o.ownerCode("real")).not.toBe(before);
  });

  it("a code expires after a day", () => {
    db().prepare("DELETE FROM owner_phone_verified").run();
    const code = o.ownerCode("real");
    db().prepare("UPDATE owner_line_codes SET created_at = ? WHERE workspace_id = 'real'").run(Date.now() - 25 * 3600e3);
    expect(o.ownerFromMessage(P, `🔑${code}`)).toBeNull();
  });

  it("another business typing the same number gets nothing, even with its own code", () => {
    o.ownerFromMessage(P, `🔑${o.ownerCode("real")}`);
    o.setOwnerPhones("evil", ["+972501234567"]);
    expect(o.ownerOf("+972501234567")).toBe("real");
    expect(o.isOwner("evil", P)).toBe(false);
  });

  it("on a business's own line only that business's code counts", () => {
    db().prepare("DELETE FROM owner_phone_verified").run();
    expect(o.ownerFromMessage(P, `🔑${o.ownerCode("evil")}`, "real")).toBeNull();
    expect(o.ownerOf("+972501234567")).toBeNull();
  });

  it("the real owner's code wins over an earlier verification", () => {
    db().prepare("INSERT OR REPLACE INTO owner_phone_verified (phone, workspace_id, at) VALUES ('+972501234567','evil',1)").run();
    expect(o.ownerOf("+972501234567")).toBe("evil");
    expect(o.ownerFromMessage(P, `🔑${o.ownerCode("real")}`)).toBe("real");
    expect(o.ownerFromMessage(P, "123")).toBe("real");
  });
});

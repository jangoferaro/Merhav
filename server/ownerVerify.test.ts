import { describe, expect, it } from "vitest";
import { db, openDb, setDb } from "./db";

setDb(openDb(":memory:"));
const o = await import("./modules/ownerline");
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, owner_whatsapp) VALUES ('real','אמיתי','he','pro',1,'+972501234567'), ('evil','תוקף','he','pro',2,'')").run();

describe("owner number belongs to whoever proves it", () => {
  it("a sole claimant gets the number, and is verified by use", () => {
    expect(o.ownerFromMessage("whatsapp:+972501234567", "מה קורה?")).toBe("real");
    expect(o.ownerVerified("real", "+972501234567")).toBe(true);
  });

  it("another business typing the same number gets nothing", () => {
    o.setOwnerPhones("evil", ["+972501234567"]);
    expect(o.ownerOf("+972501234567")).toBe("real");
    expect(o.workspaceByOwnerPhone("whatsapp:+972501234567", "שלום")).toBe("real");
    expect(o.isOwner("evil", "whatsapp:+972501234567")).toBe(false);
  });

  it("with two claims and none verified, nobody gets it until a code arrives", () => {
    db().prepare("DELETE FROM owner_phone_verified").run();
    expect(o.ownerOf("+972501234567")).toBeNull();
    expect(o.ownerFromMessage("whatsapp:+972501234567", "היי")).toBeNull();
    const code = o.ownerCode("real");
    expect(o.ownerFromMessage("whatsapp:+972501234567", `מה קורה היום? 🔑${code}`)).toBe("real");
    expect(o.ownerOf("+972501234567")).toBe("real");
  });

  it("the code wins over an earlier verification", () => {
    db().prepare("UPDATE owner_phone_verified SET workspace_id = 'evil'").run();
    expect(o.ownerOf("+972501234567")).toBe("evil");
    expect(o.ownerFromMessage("whatsapp:+972501234567", o.ownerCode("real"))).toBe("real");
    expect(o.ownerFromMessage("whatsapp:+972501234567", "123")).toBe("real");
  });
});

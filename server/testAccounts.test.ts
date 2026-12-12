import { describe, expect, it } from "vitest";
import { db, openDb, setDb } from "./db";

setDb(openDb(":memory:"));
const { createUserWithWorkspace } = await import("./auth");
const { deleteTestAccounts, testBusinesses } = await import("./modules/deleteAccount");

describe("deleting our own test accounts", () => {
  it("removes only businesses whose every member has an @example.com address", async () => {
    const test1 = createUserWithWorkspace("e2e-pilot-1@example.com", "בדיקה", "tramonto-verde-42", "TEST סטודיו");
    const test2 = createUserWithWorkspace("XT-Attacker@Example.com", "בדיקה", "tramonto-verde-42", "TEST attacker");
    const real = createUserWithWorkspace("dana@studio.co.il", "דנה", "tramonto-verde-42", "סטודיו דנה");
    // A real business with a test person invited stays (a real owner is in it).
    const tester = createUserWithWorkspace("helper@example.com", "בודק", "tramonto-verde-42", "עסק של הבודק");
    db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,?, 'member')").run(real.workspaceId, tester.userId);
    // Lookalikes are not test addresses.
    const look = createUserWithWorkspace("owner@example.com.il", "בעלים", "tramonto-verde-42", "עסק אמיתי");

    expect(testBusinesses().map((b) => b.name).sort()).toEqual(["TEST attacker", "TEST סטודיו", "עסק של הבודק"].sort());
    const r = await deleteTestAccounts();
    expect(r.deleted.sort()).toEqual(["TEST attacker", "TEST סטודיו", "עסק של הבודק"].sort());
    expect(r.failed).toEqual([]);

    const ws = (id: string) => db().prepare("SELECT 1 FROM workspaces WHERE id = ?").get(id);
    expect(ws(test1.workspaceId)).toBeUndefined();
    expect(ws(test2.workspaceId)).toBeUndefined();
    expect(ws(real.workspaceId)).toBeTruthy();
    expect(ws(look.workspaceId)).toBeTruthy();
    expect(db().prepare("SELECT 1 FROM users WHERE email = 'dana@studio.co.il'").get()).toBeTruthy();
    // The tester still belongs to the real business, so their account stays.
    expect(db().prepare("SELECT 1 FROM members WHERE workspace_id = ? AND user_id = ?").get(real.workspaceId, tester.userId)).toBeTruthy();
    expect(db().prepare("SELECT 1 FROM users WHERE id = ?").get(test1.userId)).toBeUndefined();
    expect(testBusinesses()).toEqual([]);
  });
});

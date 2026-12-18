/**
 * 7D.14-T1A: approval grants end with the membership on every path. The team screen's "remove member"
 * revokes a member's grants ("someone who comes back later starts with none"), but the account take-back
 * (emailVerify.takeBack: the real owner of an address proves it, and everyone the earlier registrant let in
 * leaves) removed members and left their grants active. When the real owner invited the same person again,
 * the grant given by the earlier registrant was live again: an approval right the owner never gave.
 * Owner's rule: "רק הבעלים רשאי להעניק הרשאה מפורשת, מוגדרת וניתנת לביטול." he1 + it1. Level: code-proof.
 */
import { beforeEach, describe, expect, it } from "vitest";
const { db, openDb, setDb } = await import("../db");
const { grantApproval, canApprove } = await import("../authority");
const { takeBack } = await import("../modules/emailVerify");

const user = (id: string) => db().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,0)").run(id, `${id}@example.test`, id, "x");
const member = (ws: string, u: string, role: string) => db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,?,?)").run(ws, u, role);

beforeEach(() => {
  setDb(openDb(":memory:"));
  for (const [ws, locale] of [["he1", "he"], ["it1", "it"]]) {
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, primary_owner) VALUES (?,?,?,'pro',0,?)").run(ws, ws, locale, `${ws}-owner`);
    user(`${ws}-owner`);
    user(`${ws}-staff`);
    member(ws, `${ws}-owner`, "owner");
    member(ws, `${ws}-staff`, "member");
  }
});

describe.each(["he1", "it1"])("grants after the account take-back (%s)", (ws) => {
  it("a member let in (and granted) by the earlier registrant starts with no grant when invited again", () => {
    grantApproval(ws, `${ws}-staff`, ["messages", "bookings"], `${ws}-owner`);
    expect(canApprove(ws, { kind: "staff", userId: `${ws}-staff` }, "messages")).toBe(true);
    takeBack(`${ws}-owner`);
    expect(db().prepare("SELECT 1 FROM members WHERE workspace_id = ? AND user_id = ?").get(ws, `${ws}-staff`)).toBeUndefined();
    // The real owner invites the same person again (team.ts invite accept).
    member(ws, `${ws}-staff`, "member");
    for (const k of ["messages", "bookings"] as const) expect(canApprove(ws, { kind: "staff", userId: `${ws}-staff` }, k)).toBe(false);
  });

  it("an account that leaves a business it was let into before its address was proven loses its grants there", () => {
    // The staff member's address is taken back by its real owner: they leave he1/it1 (not their own business).
    grantApproval(ws, `${ws}-staff`, ["messages"], `${ws}-owner`);
    takeBack(`${ws}-staff`);
    expect(db().prepare("SELECT 1 FROM members WHERE workspace_id = ? AND user_id = ?").get(ws, `${ws}-staff`)).toBeUndefined();
    member(ws, `${ws}-staff`, "member");
    expect(canApprove(ws, { kind: "staff", userId: `${ws}-staff` }, "messages")).toBe(false);
  });
});

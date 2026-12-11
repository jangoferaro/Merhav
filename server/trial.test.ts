import { describe, expect, it } from "vitest";
import { db, openDb, setDb } from "./db";

setDb(openDb(":memory:"));
const { createUserWithWorkspace } = await import("./auth");
const t = await import("./modules/trial");
const { deleteWorkspace } = await import("./modules/deleteAccount");
const trialEnd = (ws: string) => (db().prepare("SELECT trial_ends_at FROM workspaces WHERE id = ?").get(ws) as { trial_ends_at: number }).trial_ends_at;
const DAY = 864e5;

describe("one trial per business", () => {
  it("e-mail spellings are one person", () => {
    expect(t.emailKey("Dana.Levi+test@GMAIL.com")).toBe(t.emailKey("danalevi@googlemail.com"));
    expect(t.emailKey("dana+x@biz.co.il")).toBe(t.emailKey("dana@biz.co.il"));
    expect(t.siteKey("https://www.Studio.co.il/about")).toBe("site:studio.co.il");
  });

  it("sign-up gives a short trial; verifying the e-mail makes it the full 30 days", () => {
    const a = createUserWithWorkspace("dana@biz.co.il", "דנה", "tramonto-verde-42", "סטודיו");
    expect(trialEnd(a.workspaceId)).toBeLessThan(Date.now() + 4 * DAY);
    db().prepare("UPDATE users SET email_verified = 1 WHERE id = ?").run(a.userId);
    t.onEmailVerified(a.userId);
    expect(trialEnd(a.workspaceId)).toBeGreaterThan(Date.now() + 29 * DAY);
  });

  it("deleting and signing up again, or another spelling of the e-mail, brings no new trial", () => {
    const first = db().prepare("SELECT m.workspace_id, m.user_id FROM members m JOIN users u ON u.id = m.user_id WHERE u.email = 'dana@biz.co.il'").get() as { workspace_id: string; user_id: string };
    deleteWorkspace(first.workspace_id, first.user_id);
    const b = createUserWithWorkspace("Dana+again@biz.co.il", "דנה", "tramonto-verde-42", "סטודיו 2");
    expect(trialEnd(b.workspaceId)).toBeLessThanOrEqual(Date.now());
  });

  it("the same owner phone or website on a new account ends its trial", () => {
    const x = createUserWithWorkspace("x@one.com", "X", "tramonto-verde-42", "One", "he", { verified: true });
    t.noteIdentity(x.workspaceId, "phone", "+972501234567");
    t.noteIdentity(x.workspaceId, "site", "one.co.il");
    const y = createUserWithWorkspace("y@two.com", "Y", "tramonto-verde-42", "Two", "he", { verified: true });
    expect(trialEnd(y.workspaceId)).toBeGreaterThan(Date.now() + 29 * DAY);
    t.noteIdentity(y.workspaceId, "phone", "+972501234567");
    expect(trialEnd(y.workspaceId)).toBeLessThanOrEqual(Date.now());
    const z = createUserWithWorkspace("z@three.com", "Z", "tramonto-verde-42", "Three", "he", { verified: true });
    t.noteIdentity(z.workspaceId, "site", "https://www.one.co.il");
    expect(trialEnd(z.workspaceId)).toBeLessThanOrEqual(Date.now());
  });
});

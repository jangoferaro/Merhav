import { afterAll, describe, expect, it, vi } from "vitest";
import { db, openDb, setDb } from "./db";

setDb(openDb(":memory:"));
const { createUserWithWorkspace } = await import("./auth");
const t = await import("./modules/trial");
const { deleteWorkspace } = await import("./modules/deleteAccount");
const trialEnd = (ws: string) => (db().prepare("SELECT trial_ends_at FROM workspaces WHERE id = ?").get(ws) as { trial_ends_at: number }).trial_ends_at;
const DAY = 864e5;
// After the change of 26 December 2026: new businesses get fourteen days.
vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2027, 0, 5, 10) });
afterAll(() => void vi.useRealTimers());

describe("one trial per business", () => {
  it("e-mail spellings are one person", () => {
    expect(t.emailKey("Dana.Levi+test@GMAIL.com")).toBe(t.emailKey("danalevi@googlemail.com"));
    expect(t.emailKey("dana+x@biz.co.il")).toBe(t.emailKey("dana@biz.co.il"));
    expect(t.siteKey("https://www.Studio.co.il/about")).toBe("site:studio.co.il");
  });

  it("sign-up gives a short trial; verifying the e-mail makes it the full fourteen days", () => {
    const a = createUserWithWorkspace("dana@biz.co.il", "דנה", "tramonto-verde-42", "סטודיו");
    expect(trialEnd(a.workspaceId)).toBeLessThan(Date.now() + 4 * DAY);
    db().prepare("UPDATE users SET email_verified = 1 WHERE id = ?").run(a.userId);
    t.onEmailVerified(a.userId);
    expect(trialEnd(a.workspaceId)).toBeGreaterThan(Date.now() + 13 * DAY);
    expect(trialEnd(a.workspaceId)).toBeLessThanOrEqual(Date.now() + 14 * DAY);
  });

  it("whoever signed up before the change keeps the thirty days they were promised, also when they verify after it", () => {
    const at = Date.now(), signed = Date.UTC(2026, 11, 26, 9);
    try {
      vi.setSystemTime(signed);
      const google = createUserWithWorkspace("before@g.co.il", "לפני", "tramonto-verde-42", "ותיקים", "he", { verified: true });
      const late = createUserWithWorkspace("late@g.co.il", "לפני", "tramonto-verde-42", "מאחרים");
      vi.setSystemTime(Date.UTC(2027, 0, 12, 9)); // seventeen days on
      t.onEmailVerified(late.userId);
      for (const x of [google, late]) expect(trialEnd(x.workspaceId)).toBe(signed + 30 * DAY);
    } finally {
      vi.setSystemTime(at);
    }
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
    expect(trialEnd(y.workspaceId)).toBeGreaterThan(Date.now() + 13 * DAY);
    t.noteIdentity(y.workspaceId, "phone", "+972501234567");
    expect(trialEnd(y.workspaceId)).toBeLessThanOrEqual(Date.now());
    const z = createUserWithWorkspace("z@three.com", "Z", "tramonto-verde-42", "Three", "he", { verified: true });
    t.noteIdentity(z.workspaceId, "site", "https://www.one.co.il");
    expect(trialEnd(z.workspaceId)).toBeLessThanOrEqual(Date.now());
  });
});

describe("abusing the free trial", () => {
  it("refuses throwaway inboxes, subdomains included, and lets real ones through", async () => {
    const { isDisposableEmail } = await import("../shared/disposableEmail");
    expect(isDisposableEmail("x@mailinator.com")).toBe(true);
    expect(isDisposableEmail("x@abc.mailinator.com")).toBe(true);
    expect(isDisposableEmail("X@YOPMAIL.COM")).toBe(true);
    expect(isDisposableEmail("dana@gmail.com")).toBe(false);
    expect(isDisposableEmail("dana@studio.co.il")).toBe(false);
  });

  it("after a few full trials from one network, a new sign-up there stays the short trial", () => {
    const net = "203.0.113.9";
    const full: string[] = [];
    for (let i = 0; i < t.FULL_TRIALS_PER_NETWORK + 1; i++) {
      const u = createUserWithWorkspace(`owner${i}@net-test.co.il`, "בעלים", "tramonto-verde-42", `עסק ${i}`);
      t.noteSignupNetwork(u.workspaceId, net);
      db().prepare("UPDATE users SET email_verified = 1 WHERE id = ?").run(u.userId);
      t.onEmailVerified(u.userId);
      full.push(u.workspaceId);
    }
    // The first ones got the full trial; the one past the bar keeps the short trial.
    for (const ws of full.slice(0, t.FULL_TRIALS_PER_NETWORK)) expect(trialEnd(ws)).toBeGreaterThan(Date.now() + 13 * DAY);
    expect(trialEnd(full.at(-1)!)).toBeLessThan(Date.now() + 4 * DAY);

    // Another network is not affected.
    const other = createUserWithWorkspace("owner@elsewhere.co.il", "בעלים", "tramonto-verde-42", "עסק אחר");
    t.noteSignupNetwork(other.workspaceId, "198.51.100.7");
    db().prepare("UPDATE users SET email_verified = 1 WHERE id = ?").run(other.userId);
    t.onEmailVerified(other.userId);
    expect(trialEnd(other.workspaceId)).toBeGreaterThan(Date.now() + 13 * DAY);

    // A Google sign-up (already verified) from the crowded network is shortened too.
    const g = createUserWithWorkspace("google@net-test.co.il", "בעלים", "x".repeat(24), "עסק גוגל", "he", { verified: true });
    t.noteSignupNetwork(g.workspaceId, net);
    t.shortenIfCrowded(g.workspaceId);
    expect(trialEnd(g.workspaceId)).toBeLessThan(Date.now() + 4 * DAY);
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { db, openDb, setDb } from "./db";

setDb(openDb(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "as-")), "app.db")));
const { adminStats } = await import("./modules/adminStats");

describe("admin numbers", () => {
  it("counts businesses, trials, paying customers and monthly revenue", () => {
    const at = Date.UTC(2026, 11, 12, 12);
    const d = db();
    const w = d.prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, trial_ends_at) VALUES (?,?,'he',?,?,?)");
    w.run("t1", "בניסיון", "free", at - 3600e3, at + 3 * 864e5);
    w.run("t2", "בניסיון ארוך", "free", at - 40 * 864e5, at + 20 * 864e5);
    w.run("x", "נגמר", "free", at - 60 * 864e5, at - 864e5);
    w.run("s", "סטודיו", "starter", at - 10 * 864e5, null);
    w.run("p", "קליניקה", "pro", at - 20 * 864e5, null);
    d.prepare("INSERT INTO addon_subscriptions (workspace_id, product, status, amount, period_end, created_at) VALUES ('s','reviews','active',69,?,?)").run(at + 864e5, at - 864e5);
    d.prepare("INSERT INTO addon_subscriptions (workspace_id, product, status, amount, period_end, created_at) VALUES ('p','broadcast','ended',79,?,?)").run(at - 864e5, at - 30 * 864e5);
    d.prepare("INSERT INTO billing_checkouts (lp_id, workspace_id, plan, amount, status, created_at) VALUES ('lp1','s','starter',169,'paid',?)").run(at - 2 * 864e5);
    d.prepare("INSERT INTO billing_checkouts (lp_id, workspace_id, plan, amount, status, created_at) VALUES ('lp2','p','pro',399,'pending',?)").run(at - 2 * 864e5);

    const s = adminStats(at);
    expect(s.businesses).toBe(5);
    expect(s.newBusinesses).toEqual({ day: 1, week: 1, month: 3 });
    expect(s.trials).toBe(2);
    expect(s.trialsEndingWeek).toBe(1);
    expect(s.lapsed).toBe(1);
    expect(s.paying).toBe(2);
    expect(s.plans).toMatchObject({ starter: 1, pro: 1, business: 0 });
    expect(s.revenue).toEqual({ plans: 169 + 399, addons: 69, total: 169 + 399 + 69 });
    expect(s.addonsActive).toBe(1);
    expect(s.days).toHaveLength(14);
    expect(s.days.reduce((a, x) => a + x.count, 0)).toBe(2);
    // Paid checkouts and add-ons appear; a pending checkout doesn't.
    const kinds = s.recent.map((r) => `${r.kind}:${r.what}`);
    expect(kinds).toContain("plan:starter");
    expect(kinds).not.toContain("plan:pro");
    expect(kinds).toContain("addon:reviews");
  });
});

describe("the other market's numbers", () => {
  it("are served only with the shared secret, without e-mails", async () => {
    const { createApp } = await import("./index");
    const server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}`;
    try {
      // No token configured on this server: closed to everyone.
      delete process.env.ADMIN_PEER_TOKEN;
      expect((await fetch(`${base}/api/peer/stats`, { headers: { authorization: "Bearer x" } })).status).toBe(401);
      process.env.ADMIN_PEER_TOKEN = "k".repeat(40);
      expect((await fetch(`${base}/api/peer/stats`)).status).toBe(401);
      expect((await fetch(`${base}/api/peer/stats`, { headers: { authorization: `Bearer ${"k".repeat(39)}x` } })).status).toBe(401);
      const ok = await fetch(`${base}/api/peer/stats`, { headers: { authorization: `Bearer ${"k".repeat(40)}` } });
      expect(ok.status).toBe(200);
      const body = await ok.json();
      expect(body.businesses).toBe(5);
      // No e-mails anywhere in the answer.
      expect(JSON.stringify(body)).not.toMatch(/@/);
      // A short token is never accepted, even if it matches.
      process.env.ADMIN_PEER_TOKEN = "short";
      expect((await fetch(`${base}/api/peer/stats`, { headers: { authorization: "Bearer short" } })).status).toBe(401);
      // The admin route itself needs a platform admin.
      expect((await fetch(`${base}/api/admin/stats/peer`)).status).toBe(403);
    } finally {
      delete process.env.ADMIN_PEER_TOKEN;
      server.close();
    }
  });
});

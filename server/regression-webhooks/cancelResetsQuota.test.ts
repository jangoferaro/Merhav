/**
 * WH-3: cancelling a paid subscription resets this month's usage counters while the paid plan stays on.
 * usageCycle() (server/plans.ts:53) anchors the allowance month on the subscription's period_end only
 * while status IN ('active','past_due'); cancel (cardcom.ts:141 / grow.ts:202) sets 'canceled', so the
 * anchor jumps back to the workspace's created_at and the cycle start moves later: everything used since
 * the real cycle start is forgotten (AI replies, phone minutes, media, broadcasts, errands...).
 * Secure behaviour asserted: usage shown/enforced is the same right before and right after cancelling.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import crypto from "node:crypto";
import { db, openDb, setDb } from "../../server/db";

setDb(openDb(":memory:"));
const { createApp } = await import("../../server/index");
const { sha256 } = await import("../../server/auth");

let server: Server;
let base = "";
const token = crypto.randomBytes(24).toString("hex");

beforeAll(async () => {
  const t = Date.now();
  // Signed up a month and an hour ago; paid (Cardcom) 10 days ago, so the paid month ends in ~20 days.
  const created = new Date(t - 3600e3);
  created.setUTCMonth(created.getUTCMonth() - 1);
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('pw','Paid','he','pro',?)").run(created.getTime());
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('pu','o@example.com','O','x',?)").run(t);
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('pw','pu','owner')").run();
  db().prepare("INSERT INTO sessions (token_hash, user_id, workspace_id, expires_at, created_at) VALUES (?,?,?,?,?)").run(sha256(token), "pu", "pw", t + 864e5, t);
  db()
    .prepare("INSERT INTO subscriptions (workspace_id, plan, token, card_month, card_year, last4, amount, status, period_end, failures, next_try, created_at) VALUES ('pw','pro','tok',1,2030,'4242',399,'active',?,0,0,?)")
    .run(t + 20 * 864e5, t - 10 * 864e5);
  // 1,900 of the 2,000 AI replies used two days ago (inside the paid month).
  const ins = db().prepare("INSERT INTO ai_replies (workspace_id, kind, created_at) VALUES ('pw','agent:whatsapp',?)");
  for (let i = 0; i < 1900; i++) ins.run(t - 2 * 864e5);
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => server.close());

const call = (method: string, path: string) => fetch(base + path, { method, headers: { cookie: `sid=${token}`, "content-type": "application/json" }, body: method === "POST" ? "{}" : undefined });

describe("WH-3 cancel = fresh allowances", () => {
  it("cancelling does not reset what was used this month", async () => {
    const before = (await (await call("GET", "/api/plan")).json()) as { plan: string; usage: { aiReplies: number } };
    expect(before.usage.aiReplies).toBe(1900);
    expect((await call("POST", "/api/billing/cancel")).status).toBe(200);
    const after = (await (await call("GET", "/api/plan")).json()) as { plan: string; usage: { aiReplies: number } };
    expect(after.plan).toBe("pro"); // the paid plan stays until period_end
    // Today: 0 -> another full 2,000 replies (and 60 phone minutes, 150 media...) for the same payment.
    expect(after.usage.aiReplies).toBe(1900);
  });
});

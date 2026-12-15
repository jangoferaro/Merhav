/**
 * 7D.12 flow 3: a request for 500, a payment of 200 (same currency) whose event arrives twice, the
 * balance, the reminder after full payment, and a failed document. What the code has today:
 *  - payments are free-form records of the business's apps (amount + a status select); there is no
 *    paid amount, no balance, no payment event from a customer-payment provider, and no link between a
 *    reminder in the outbox and the payment record it is about;
 *  - tax documents (Israel) never get issued twice after a cut (F21, server/silent7b/F21.test.ts).
 * The desired behaviours that the code cannot meet are written as `it.fails` (known gaps: they pass
 * while the gap is there and turn red the day it is closed, so the test is then switched to `it`).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { evidence } from "./evidence";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const { installTemplate } = await import("../modules/templates");
const { buildTools } = await import("../modules/tools");
const { getTemplate } = await import("../../shared/templates");

type Tool = { name: string; run: (x: object) => Promise<string> };
const tool = (ws: string, name: string) => (buildTools(ws, ["read_data", "write_data", "messaging"], "Agent Collections") as unknown as Tool[]).find((t) => t.name === name)!;

beforeEach(() => {
  freshDb();
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('u','o@x.co','o','h',0,1)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','u','owner'), ('it1','u','owner')").run();
});

describe("flow 3 partial payment", () => {
  it("3a what the payment records hold today (he-freelancer, it-professional): amount and status, no paid amount or balance", () => {
    const fields = (key: string) => getTemplate(key)!.apps.flatMap((a) => a.entities).find((e) => e.key === "payments")!.fields.map((f) => f.key);
    const he = fields("he-freelancer");
    const it_ = fields("it-professional");
    evidence("f3-3a-payment-fields", { "he-freelancer": he, "it-professional": it_ });
    for (const f of [he, it_]) {
      expect(f).toContain("amount");
      expect(f.some((k) => /paid|balance|residu|saldo|יתרה/.test(k))).toBe(false);
    }
  });

  it.fails("3b GAP: a payment of 200 against 500, its event sent twice, leaves a balance of 300 (no payment ledger or event ingestion)", async () => {
    const mod = "../modules/payments";
    const payments = await import(/* @vite-ignore */ mod).catch(() => null);
    expect(payments, "no payments module: requests, payments, idempotent events and balances are not modelled").not.toBeNull();
  });

  it.fails("3c GAP: a reminder prepared before the debt was paid is withdrawn when the payment record is marked paid (he)", async () => {
    installTemplate("he1", "he-freelancer");
    const app = db().prepare("SELECT id FROM apps WHERE workspace_id = 'he1' ORDER BY created_at LIMIT 1").get() as { id: string };
    const rec = JSON.parse(await tool("he1", "create_record").run({ app: app.id, entity: "payments", data: { client: "Demo", amount: 500, status: "חשבונית נשלחה" } })).created as string;
    await tool("he1", "send_message").run({ channel: "whatsapp", to: "+972521239999", body: "Demo reminder: 500 open" });
    await tool("he1", "update_record").run({ record_id: rec, data: { status: "שולם" } });
    const waiting = db().prepare("SELECT status FROM outbox WHERE workspace_id = 'he1'").all() as { status: string }[];
    evidence("f3-3c-reminder-after-paid", { outbox: waiting });
    expect(waiting.filter((o) => o.status === "pending")).toEqual([]);
  });
});

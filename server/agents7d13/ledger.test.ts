/**
 * 7D.13-C2: the agents that promise money work, wired to the payments ledger (payments.ts), on a NEW
 * business (newest catalog version) in both markets:
 *   coo          "takes care of the money": a period summary and open balances from the ledger, read only;
 *   collections  "follows open accounts, prepares polite reminders": balances from the ledger, the reminder
 *                with send_payment_reminder (the system writes the CURRENT balance), waiting for the owner;
 *   6 industry roles that promise payment/renewal reminders (he-freelancer, he-lessons, he-fitness,
 *                it-lessons, it-fitness, it-professional): the same, from the ledger.
 * Recording money (payment, refund, credit, write-off) stays the owner's own conversation: none of these
 * agents gets those tools. On c2 base the agents' instructions never named the ledger, so a model that
 * follows its instructions (the scripted brain below) never reached it: no summary, no reminder.
 * Level: code-proof + simulation (real tools, guard and outbox; the model is scripted and only uses the
 * ledger tools its instructions name).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../regression-agents/fakeSdk");
const { db } = await import("../db");
const { installTeam } = await import("../modules/team");
const { installTemplate } = await import("../modules/templates");
const { runAgentTurn, getAgent } = await import("../modules/agents");
const { templateKeys } = await import("../upgrades/catalog");
const { getTemplate } = await import("../../shared/templates");
const { fresh, agentByKey } = await import("../upgrades/tests/setup");
const P = await import("../modules/payments");

const WRITE_MONEY = ["record_payment", "refund_payment", "credit_payment", "write_off_payment", "cancel_payment_request", "set_payment_dispute", "dismiss_payment_claim"];
const PAY_TEMPLATES = ["he-freelancer", "he-lessons", "he-fitness", "it-lessons", "it-fitness", "it-professional"] as const;
const wsOf = (tpl: string) => (tpl.startsWith("it") ? "it1" : "he1");
const payKey = (tpl: string) => templateKeys(getTemplate(tpl)!)[1];

type Block = { type: string; content?: string };
const results = (req: { messages: { content: unknown }[] }) => req.messages.flatMap((m) => (Array.isArray(m.content) ? (m.content as Block[]) : [])).filter((b) => b.type === "tool_result");
const use = (name: string, input: object) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: `t${Math.random()}`, name, input }] });
const done = (text: string) => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });

/** A model that follows its instructions: it reaches the ledger only through tools its instructions name. */
const named = (req: { system?: string }, tool: string) => (req.system ?? "").includes(tool);
const remindBrain = () =>
  setBrain((req) => {
    const r = results(req);
    if (!named(req, "list_open_balances") || !named(req, "send_payment_reminder")) return done("No open accounts found.");
    if (r.length === 0) return use("list_open_balances", {});
    if (r.length === 1) {
      const id = /bpr_[\w-]+/.exec(String(r[0].content))?.[0];
      return id ? use("send_payment_reminder", { request_id: id }) : done("nothing open");
    }
    return done(`report: ${String(r[r.length - 1].content).slice(0, 200)}`);
  });

async function tools(ws: string, agentId: string, channel = "web") {
  setBrain(() => done("ok"));
  await runAgentTurn({ agent: getAgent(ws, agentId)!, channel, history: [], userText: "task", depth: 1 } as never);
  return { names: calls[0].tools?.map((t) => t.name) ?? [], system: calls[0].system ?? "" };
}
const outbox = (ws: string) => db().prepare("SELECT status, body, ref FROM outbox WHERE workspace_id = ? ORDER BY id").all(ws) as { status: string; body: string; ref: string }[];

beforeEach(() => {
  fresh();
  P.setBizPayProvider(new P.MockPayProvider());
});

describe("7D.13-C2 coo: money from the ledger, read only", () => {
  it.each([
    ["he1", 900, 300, "600"],
    ["it1", 480, 130, "350"],
  ] as const)("its instructions name the ledger summary; it can read, never record (%s)", async (ws, amount, paid, owed) => {
    installTeam(ws);
    const coo = agentByKey(ws, "coo")!;
    const t = await tools(ws, coo.id);
    for (const n of ["payments_summary", "list_open_balances", "get_payment_balance"]) expect(t.names).toContain(n);
    for (const n of [...WRITE_MONEY, "create_payment_request", "send_payment_reminder", "create_payment_link"]) expect(t.names).not.toContain(n);
    expect(t.system).toContain("payments_summary");
    expect(t.system).toContain("list_open_balances");

    // The period figure the coo reports is the ledger's, not a sum of its own.
    const id = P.createRequest(ws, { customer_name: "Demo", customer_contact: ws === "he1" ? "+972521230011" : "+393331230011", amount, actor: "owner" }).request.id;
    P.recordOwnerPayment(ws, id, { amount: paid, actor: "owner" });
    setBrain((req) => {
      const r = results(req);
      if (!named(req, "payments_summary")) return done("I don't have the figures.");
      return r.length === 0 ? use("payments_summary", {}) : done(String(r[0].content));
    });
    const out = await runAgentTurn({ agent: getAgent(ws, coo.id)!, channel: "web", history: [], userText: "how much is still owed this month?", depth: 1 } as never);
    const text = JSON.stringify(out);
    expect(text).toContain("STILL OWED");
    expect(text).toContain(owed);
    expect(P.view(ws, id).paid).toBe(P.toMinor(paid));
  });
});

describe("7D.13-C2 collections: balances and reminders from the ledger", () => {
  it.each([
    ["he1", "+972521230021", 900, 300, "600", "900"],
    ["it1", "+393331230021", 350, 100, "250", "350"],
  ] as const)("routine: finds the open balance, prepares ONE reminder for what is still due, waiting for the owner (%s)", async (ws, phone, amount, paid, due, full) => {
    installTeam(ws);
    const col = agentByKey(ws, "collections")!;
    const t = await tools(ws, col.id, "routine");
    for (const n of ["list_open_balances", "get_payment_balance", "send_payment_reminder", "note_payment_claim"]) expect(t.names).toContain(n);
    for (const n of WRITE_MONEY) expect(t.names).not.toContain(n);
    expect(t.system).toContain("send_payment_reminder");

    const id = P.createRequest(ws, { customer_name: "Demo", customer_contact: phone, amount, actor: "owner" }).request.id;
    P.recordOwnerPayment(ws, id, { amount: paid, actor: "owner" });
    remindBrain();
    await runAgentTurn({ agent: getAgent(ws, col.id)!, channel: "routine", history: [], userText: "weekly routine" } as never);
    const ob = outbox(ws);
    expect(ob).toHaveLength(1);
    expect(ob[0].status).toBe("pending");
    expect(ob[0].body).toContain(due);
    expect(ob[0].body).not.toContain(full);
    expect(P.view(ws, id).paid).toBe(P.toMinor(paid));
  });

  it.each([
    ["he1", "+972521230031", "שילמתי אתמול"],
    ["it1", "+393331230031", "Ho pagato ieri"],
  ] as const)("other data: the customer says they paid (not checked yet): no reminder; nothing marked paid (%s)", async (ws, phone, said) => {
    installTeam(ws);
    const col = agentByKey(ws, "collections")!;
    const id = P.createRequest(ws, { customer_name: "Demo", customer_contact: phone, amount: 420, actor: "owner" }).request.id;
    P.noteClaim(ws, id, said, "customer");
    remindBrain();
    await runAgentTurn({ agent: getAgent(ws, col.id)!, channel: "routine", history: [], userText: "weekly routine" } as never);
    expect(outbox(ws)).toHaveLength(0);
    expect(P.view(ws, id).paid).toBe(0);
    expect(getAgent(ws, col.id)!.instructions).toContain("note_payment_claim");
  });
});

describe("7D.13-C2 industry roles that promise payment or renewal reminders", () => {
  it.each(PAY_TEMPLATES)("%s: instructions name the ledger; reading and reminder tools present; recording money absent", async (tpl) => {
    const ws = wsOf(tpl);
    installTemplate(ws, tpl);
    const a = agentByKey(ws, payKey(tpl))!;
    const t = await tools(ws, a.id, "routine");
    for (const n of ["get_payment_balance", "list_open_balances", "send_payment_reminder"]) {
      expect(t.names).toContain(n);
      expect(t.system).toContain(n);
    }
    for (const n of WRITE_MONEY) expect(t.names).not.toContain(n);
  });

  it.each([
    ["he-freelancer", "+972521230041", 700, 200, "500", "700"],
    ["it-professional", "+393331230041", 780, 280, "500", "780"],
    ["he-lessons", "+972521230042", 150, 0, "150", "___"],
    ["it-fitness", "+393331230042", 60, 20, "40", "60,"],
  ] as const)("%s routine: a reminder for the current balance only, waiting for the owner", async (tpl, phone, amount, paid, due, full) => {
    const ws = wsOf(tpl);
    installTemplate(ws, tpl);
    const a = agentByKey(ws, payKey(tpl))!;
    const id = P.createRequest(ws, { customer_name: "Demo", customer_contact: phone, amount, actor: "owner" }).request.id;
    if (paid) P.recordOwnerPayment(ws, id, { amount: paid, actor: "owner" });
    remindBrain();
    await runAgentTurn({ agent: getAgent(ws, a.id)!, channel: "routine", history: [], userText: "weekly routine" } as never);
    const ob = outbox(ws);
    expect(ob).toHaveLength(1);
    expect(ob[0].status).toBe("pending");
    expect(ob[0].body).toContain(due);
    expect(ob[0].body).not.toContain(full);
  });
});

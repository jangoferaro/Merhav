import { beforeAll, afterAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { effectivePlan } from "../shared/plans";
import { canUseAi, canUseTeam, countAiReply, usageCounts, workspacePlan } from "./plans";
import { findOrCreateConversation, runAgentTurn, saveAgent } from "./modules/agents";
import { setBillingFetch, validStripeSignature } from "./routes/billing";
import { createApp } from "./index";

setDb(openDb(":memory:"));

describe("plans", () => {
  it("a trial counts as Pro until it ends", () => {
    expect(effectivePlan("free", Date.now() + 1000, Date.now())).toEqual({ plan: "pro", trial: true });
    expect(effectivePlan("free", Date.now() - 1000, Date.now())).toEqual({ plan: "free", trial: false });
    expect(effectivePlan("starter", Date.now() + 1000, Date.now())).toEqual({ plan: "starter", trial: false });
    expect(effectivePlan("weird", null, Date.now()).plan).toBe("free");
  });

  it("when the AI allowance is used up, a customer's message goes to the team instead of being lost", async () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('f','עסק','he','free',0)").run();
    for (let i = 0; i < 50; i++) countAiReply("f", "agent:widget");
    expect(canUseAi("f")).toBe(false);
    const agent = saveAgent("f", { name: "נוי", role: "manager", tools: [], description: "", instructions: "", rules: "", widget_enabled: true, greeting: "" });
    const conv = findOrCreateConversation("f", agent.id, "agent", "widget", "visitor-123456789", "x");
    const r = await runAgentTurn({ agent, channel: "widget", history: [], userText: "אפשר לקבוע תור?", conversationId: conv });
    expect(r.text).toContain("נציג");
    expect((db().prepare("SELECT mode FROM conversations WHERE id = ?").get(conv) as { mode: string }).mode).toBe("human");
    // Requests to the team have their own allowance: customer replies running out doesn't block them…
    expect(canUseTeam("f")).toBe(true);
    // …and when the team allowance runs out, the owner gets a clear error.
    for (let i = 0; i < 5; i++) countAiReply("f", "agent:web");
    countAiReply("f", "agent:team"); // internal hand-offs are free
    expect(usageCounts("f")).toMatchObject({ aiReplies: 50, teamTasks: 5 });
    await expect(runAgentTurn({ agent, channel: "web", history: [], userText: "היי" })).rejects.toMatchObject({ key: "err.planTeamLimit" });
  });
});

describe("limits and billing over HTTP", () => {
  let server: Server;
  let base: string;
  let cookie = "";
  const call = async (path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string>; raw?: string } = {}) => {
    const res = await fetch(base + path, {
      method: opts.method ?? (opts.body || opts.raw ? "POST" : "GET"),
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...(opts.headers ?? {}) },
      body: opts.raw ?? (opts.body ? JSON.stringify(opts.body) : undefined),
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  it("new businesses start on a trial; the free plan's limits are enforced", async () => {
    await call("/api/auth/register", { body: { name: "א", email: "a@t.com", password: "tramonto-verde-42", workspaceName: "עסק", locale: "he" } });
    const plan = (await call("/api/plan")).json;
    expect(plan).toMatchObject({ plan: "pro", trial: true, onlinePayment: false });
    expect(plan.plans.map((p: { key: string; price: string }) => `${p.key}:${p.price}`)).toEqual(["free:₪0", "starter:₪169", "pro:₪399", "business:₪949"]);

    const w = (await call("/api/me")).json.workspace.id;
    db().prepare("UPDATE workspaces SET trial_ends_at = 0 WHERE id = ?").run(w); // trial over → free
    expect((await call("/api/agents", { body: { name: "1", role: "manager" } })).status).toBe(200);
    expect((await call("/api/agents", { body: { name: "2", role: "manager" } })).status).toBe(200);
    const second = await call("/api/agents", { body: { name: "3", role: "manager" } });
    expect(second.status).toBe(402);
    expect(second.json.error).toContain("מסלול");
    expect((await call("/api/templates/he-beauty/install", { body: {} })).status).toBe(402);
    expect((await call("/api/site/domain", { body: { domain: "mine.co.il" } })).status).toBe(402);
    expect((await call("/api/billing/checkout", { body: { plan: "pro" } })).status).toBe(400); // Stripe not configured
  });

  it("upgrades through Stripe Checkout and a signed webhook", async () => {
    Object.assign(ENV, { stripeKey: "sk_test_x", stripeWebhookSecret: "whsec_x" });
    Object.assign(process.env, { STRIPE_PRICE_STARTER: "price_s", STRIPE_PRICE_PRO: "price_p", STRIPE_PRICE_BUSINESS: "price_b" });
    let sent: URLSearchParams | null = null;
    setBillingFetch((async (_u: string, init: RequestInit) => {
      sent = new URLSearchParams(String(init.body));
      return new Response(JSON.stringify({ url: "https://checkout.stripe.test/s1" }), { status: 200 });
    }) as typeof fetch);
    const w = (await call("/api/me")).json.workspace.id;
    expect((await call("/api/billing/checkout", { body: { plan: "pro" } })).json.url).toBe("https://checkout.stripe.test/s1");
    expect(sent!.get("line_items[0][price]")).toBe("price_p");
    expect(sent!.get("client_reference_id")).toBe(w);

    const t = Math.floor(Date.now() / 1000);
    // Finished but not paid yet (a bank debit): no plan until the money comes.
    const unpaid = JSON.stringify({ id: "evt_0", type: "checkout.session.completed", data: { object: { client_reference_id: w, customer: "cus_1", subscription: "sub_1", payment_status: "unpaid", metadata: { workspace_id: w, plan: "pro" } } } });
    await call("/hooks/stripe", { raw: unpaid, headers: { "Stripe-Signature": `t=${t},v1=${crypto.createHmac("sha256", "whsec_x").update(`${t}.${unpaid}`).digest("hex")}` } });
    expect(workspacePlan(w).plan).not.toBe("pro");
    const event = JSON.stringify({ id: "evt_1", type: "checkout.session.completed", data: { object: { client_reference_id: w, customer: "cus_1", subscription: "sub_1", payment_status: "paid", metadata: { workspace_id: w, plan: "pro" } } } });
    const sig = crypto.createHmac("sha256", "whsec_x").update(`${t}.${event}`).digest("hex");
    expect((await call("/hooks/stripe", { raw: event, headers: { "Stripe-Signature": `t=${t},v1=bad` } })).status).toBe(400);
    expect((await call("/hooks/stripe", { raw: event, headers: { "Stripe-Signature": `t=${t},v1=${sig}` } })).status).toBe(200);
    expect(workspacePlan(w)).toMatchObject({ plan: "pro", trial: false });

    const signed = (body: string) => ({ raw: body, headers: { "Stripe-Signature": `t=${t},v1=${crypto.createHmac("sha256", "whsec_x").update(`${t}.${body}`).digest("hex")}` } });
    // An event about another (older) subscription changes nothing.
    await call("/hooks/stripe", signed(JSON.stringify({ id: "evt_2", type: "customer.subscription.deleted", data: { object: { id: "sub_old", metadata: { workspace_id: w } } } })));
    expect(workspacePlan(w).plan).toBe("pro");
    const cancel = JSON.stringify({ id: "evt_3", type: "customer.subscription.deleted", data: { object: { id: "sub_1", metadata: { workspace_id: w } } } });
    await call("/hooks/stripe", signed(cancel));
    expect(workspacePlan(w).plan).toBe("free");
    // A late "active" for the ended subscription doesn't bring the plan back.
    await call("/hooks/stripe", signed(JSON.stringify({ id: "evt_4", type: "customer.subscription.updated", data: { object: { id: "sub_1", status: "active", metadata: { workspace_id: w, plan: "pro" } } } })));
    expect(workspacePlan(w).plan).toBe("free");
    expect(validStripeSignature(event, `t=${t - 1000},v1=${sig}`, "whsec_x")).toBe(false); // too old
  });
});

describe("AI cost report", () => {
  it("adds up tokens, cache, web searches and generated images into dollars", async () => {
    const { recordUsage, usageReport } = await import("./llm");
    db().prepare("INSERT OR IGNORE INTO workspaces (id, name, created_at) VALUES ('cost','Cost',0)").run();
    recordUsage("cost", "agent:web", { input_tokens: 1_000_000, output_tokens: 100_000, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 0, server_tool_use: { web_search_requests: 3 } });
    const r = usageReport("cost");
    // 4 + 2 + 0.2 + 0.03
    expect(r.totalUsd).toBeCloseTo(6.23, 2);
    expect(r.byFeature[0]).toMatchObject({ feature: "agent:web", calls: 1, searches: 3 });
  });
});

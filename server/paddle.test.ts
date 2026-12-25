import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, openDb, setDb } from "./db";
import { ENV } from "./env";
import { createUserWithWorkspace } from "./auth";
import { workspacePlan } from "./plans";
import { subscription } from "./modules/cardcom";
import { activateProduct, addonRow } from "./modules/addons";
import { duePaddle, paddleCancel, paddleCancelAddon, paddleChange, paddleCheckout, paddleConfirm, paddleFor, paddleSync, setPaddleFetch, validPaddleSignature } from "./modules/paddle";
import { createApp } from "./index";

/** Paddle as its documentation describes it: sales, subscriptions, a refusal of what is already over. */
const DAY = 864e5, iso = (t: number) => new Date(t).toISOString();
type Any = Record<string, any>;
let sales: Record<string, Any>, subs: Record<string, Any>, asked: { m: string; path: string; body: Any; auth: string }[], down = false, refuse = "";
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(status < 400 ? { data } : { error: { code: data } }), { status });
setPaddleFetch((async (url: string, init: RequestInit) => {
  const u = new URL(url), m = init.method!, body = init.body ? JSON.parse(String(init.body)) : null, [, kind, id, act] = u.pathname.split("/");
  asked.push({ m, path: u.origin + u.pathname, body, auth: (init.headers as Record<string, string>).Authorization });
  if (down) return reply("internal_error", 500);
  if (kind === "transactions" && m === "POST") {
    const n = `txn_${Object.keys(sales).length + 1}`, net = Number(body.items[0].price.unit_price.amount);
    sales[n] = { id: n, status: "ready", currency_code: "EUR", subscription_id: null, custom_data: body.custom_data, items: body.items, details: { totals: { subtotal: String(net), total: String(Math.round(net * 1.22)) } }, payments: [], checkout: { url: `${body.checkout.url}?_ptxn=${n}` } };
    return reply(sales[n], 201);
  }
  if (kind === "transactions") return sales[id] ? reply(sales[id]) : reply("not_found", 404);
  const s = subs[id];
  if (!s) return reply("not_found", 404);
  if (act === "cancel") {
    if (s.status === "canceled") return reply("subscription_update_when_canceled", 400);
    if (body.effective_from === "immediately") s.status = "canceled";
    else s.scheduled_change = { action: "cancel" };
  } else if (act === "update-payment-method-transaction") return reply({ id: "txn_card", checkout: { url: "https://it.example/paga?_ptxn=txn_card" } });
  else if (m === "PATCH") {
    if (refuse) return reply(refuse, 400);
    if (s.status === "canceled") return reply("subscription_update_when_canceled", 400);
    if (body.scheduled_change === null) {
      s.scheduled_change = null;
      return reply(s);
    }
    if (s.scheduled_change) return reply("subscription_locked_pending_changes", 400);
    s.recurring_transaction_details = { totals: { subtotal: "0", total: String(Math.round(Number(body.items[0].price.unit_price.amount) * 1.22)) } };
  }
  return reply(s);
}) as typeof fetch);
/** The owner pays at Paddle. */
const pay = (id: string, start = Date.now()) => {
  const t = sales[id];
  Object.assign(t, { status: "completed", payments: [{ status: "error", method_details: null }, { status: "captured", method_details: { card: { last4: "4242" } } }] });
  if (!t.items[0].price.billing_cycle) return;
  t.subscription_id = `sub_${id.slice(4)}`;
  subs[t.subscription_id] = { id: t.subscription_id, status: "active", scheduled_change: null, current_billing_period: { starts_at: iso(start), ends_at: iso(start + 30 * DAY) }, recurring_transaction_details: { totals: t.details.totals } };
};
const last = () => Object.keys(sales).at(-1)!;

setDb(openDb(":memory:"));
Object.assign(ENV, { publicUrl: "https://it.example" });
Object.assign(process.env, { PADDLE_API_KEY: "pdl_sdbx_apikey_1", PADDLE_CLIENT_TOKEN: "test_token", PADDLE_WEBHOOK_SECRET: "whs" });
let ws: string, n = 0;
const fresh = (locale: "it" | "he" = "it") => createUserWithWorkspace(`o${++n}@pad.test`, "Anna", "sunset-garden-42", "Bottega", locale, { verified: true });
const buy = async (item: Parameters<typeof paddleCheckout>[1]) => {
  await paddleCheckout(ws, item);
  const id = last();
  pay(id);
  expect(await paddleConfirm(id)).toBe(true);
  return id;
};
beforeEach(() => {
  [sales, subs, asked, down, refuse] = [{}, {}, [], false, ""];
  db().exec("DELETE FROM billing_checkouts; DELETE FROM subscriptions; DELETE FROM addon_subscriptions");
  ws = fresh().workspaceId;
  // The free month is over: what is left is what is paid for.
  db().prepare("UPDATE workspaces SET trial_ends_at = 0 WHERE id = ?").run(ws);
});

describe("Paddle (Italy)", () => {
  it("sells at our price before VAT, and turns the plan on only when Paddle says it is paid in full", async () => {
    expect(await paddleCheckout(ws, "pro")).toBe("https://it.example/paga?_ptxn=txn_1");
    expect(asked[0]).toMatchObject({ m: "POST", path: "https://sandbox-api.paddle.com/transactions", auth: "Bearer pdl_sdbx_apikey_1" });
    expect(asked[0].body).toMatchObject({ currency_code: "EUR", custom_data: { workspace_id: ws, item: "pro" }, checkout: { url: "https://it.example/paga" } });
    expect(asked[0].body.items[0].price).toMatchObject({ unit_price: { amount: "8900", currency_code: "EUR" }, billing_cycle: { interval: "month", frequency: 1 }, tax_mode: "external" });
    expect(await paddleConfirm("txn_1")).toBe(false);
    sales.txn_1.status = "paid";
    expect(await paddleConfirm("txn_1")).toBe(false);
    expect(subscription(ws)).toBeNull();
    pay("txn_1");
    expect(await paddleConfirm("txn_1")).toBe(true);
    expect(workspacePlan(ws)).toMatchObject({ plan: "pro", trial: false });
    expect(subscription(ws)).toMatchObject({ provider: "paddle", ext_id: "sub_1", last4: "4242", amount: 108.58, status: "active", period_end: Date.parse(subs.sub_1.current_billing_period.ends_at) });
    const before = asked.length;
    expect(await paddleConfirm("txn_1")).toBe(true);
    expect(asked.length).toBe(before);
  });

  it("does not switch on what was paid differently from what was sold", async () => {
    await paddleCheckout(ws, "business");
    pay("txn_1");
    sales.txn_1.details.totals.subtotal = "100";
    expect(await paddleConfirm("txn_1")).toBe(false);
    expect(subscription(ws)).toBeNull();
    expect(db().prepare("SELECT status FROM billing_checkouts").get()).toMatchObject({ status: "check" });
  });

  it("only a business of the Italian market pays here", async () => {
    const he = fresh("he").workspaceId;
    expect([paddleFor(ws), paddleFor(he)]).toEqual([true, false]);
    await expect(paddleCheckout(he, "pro")).rejects.toMatchObject({ key: "err.billingNotConfigured" });
  });

  it("renews, reports a failed charge once, and ends a week later", async () => {
    await buy("starter");
    const start = Date.now(), end = start + 60 * DAY;
    Object.assign(subs.sub_1, { current_billing_period: { starts_at: iso(start + 30 * DAY), ends_at: iso(end) } });
    expect(await paddleSync("sub_1")).toBe("ok");
    expect(subscription(ws)).toMatchObject({ status: "active", period_end: end });
    Object.assign(subs.sub_1, { status: "past_due", current_billing_period: { starts_at: iso(end), ends_at: iso(end + 30 * DAY) } });
    await paddleSync("sub_1", end + 3600e3);
    await paddleSync("sub_1", end + 2 * DAY);
    expect(subscription(ws)).toMatchObject({ status: "past_due", failures: 1 });
    expect(workspacePlan(ws).plan).toBe("starter");
    expect(await duePaddle(end + 8 * DAY)).toBe(1);
    expect(subs.sub_1.status).toBe("canceled");
    expect([subscription(ws), workspacePlan(ws).plan]).toEqual([null, "free"]);
  });

  it("a card that was put right brings the plan back to normal", async () => {
    await buy("starter");
    subs.sub_1.status = "past_due";
    await paddleSync("sub_1");
    subs.sub_1.status = "active";
    await paddleSync("sub_1");
    expect(subscription(ws)).toMatchObject({ status: "active", failures: 0 });
  });

  it("cancelling keeps the paid month, then the plan ends", async () => {
    await buy("pro");
    await paddleCancel(ws);
    expect(asked.at(-1)!.body).toEqual({ effective_from: "next_billing_period" });
    expect([subscription(ws)!.status, workspacePlan(ws).plan]).toEqual(["canceled", "pro"]);
    await paddleSync("sub_1");
    expect(subscription(ws)!.status).toBe("canceled");
    subs.sub_1.status = "canceled";
    expect(await paddleSync("sub_1")).toBe("ended");
    expect([subscription(ws), workspacePlan(ws).plan]).toEqual([null, "free"]);
  });

  it("another plan moves the same subscription; when the card refuses, nothing changes", async () => {
    await buy("pro");
    refuse = "subscription_payment_declined";
    await expect(paddleChange(ws, "business")).rejects.toMatchObject({ key: "billing.changeFailed" });
    expect(workspacePlan(ws).plan).toBe("pro");
    refuse = "";
    await paddleChange(ws, "business");
    const patch = asked.find((c) => c.m === "PATCH" && c.body)!;
    expect(patch.body).toMatchObject({ proration_billing_mode: "prorated_immediately", on_payment_failure: "prevent_change" });
    expect(subscription(ws)).toMatchObject({ plan: "business", ext_id: "sub_1", amount: 242.78 });
    expect(workspacePlan(ws).plan).toBe("business");
    await expect(paddleChange(ws, "business")).rejects.toMatchObject({ key: "err.forbidden" });
  });

  it("cancelled and thought better of it: the same subscription goes on and nothing is paid twice", async () => {
    await buy("pro");
    await buy("addon:voiceClone" as never);
    await paddleCancel(ws);
    await paddleChange(ws, "pro");
    expect([subs.sub_1.scheduled_change, subscription(ws)!.status, Object.keys(sales).length]).toEqual([null, "active", 2]);
    await paddleCancel(ws);
    await paddleChange(ws, "starter");
    expect(subscription(ws)).toMatchObject({ plan: "starter", status: "active", ext_id: "sub_1" });
    await paddleCancelAddon(ws, "voiceClone");
    expect(await paddleCheckout(ws, "addon:voiceClone")).toBe("https://it.example/plan");
    expect([addonRow(ws, "voiceClone")!.status, Object.keys(sales).length]).toEqual(["active", 2]);
    // Over at Paddle meanwhile: said plainly, and ours follows.
    await paddleCancel(ws);
    subs.sub_1.status = "canceled";
    await expect(paddleChange(ws, "starter")).rejects.toMatchObject({ key: "billing.changeFailed" });
    expect([subscription(ws), workspacePlan(ws).plan]).toEqual([null, "free"]);
  });

  it("taken again after cancelling: the old subscription stops at once, and its last message changes nothing", async () => {
    await buy("pro");
    await paddleCancel(ws);
    await buy("pro");
    expect(subs.sub_1.status).toBe("canceled");
    expect(await paddleSync("sub_1")).toBe("unknown");
    expect([subscription(ws)!.status, workspacePlan(ws).plan]).toEqual(["active", "pro"]);
  });

  it("an add-on has a subscription of its own, and stops being charged once Business includes it", async () => {
    await buy("pro");
    await buy("addon:voiceClone" as never);
    expect(addonRow(ws, "voiceClone")).toMatchObject({ provider: "paddle", ext_id: "sub_2", status: "active" });
    activateProduct(ws, "reviews" as never, 0, { provider: "manual" }, Date.now() + 9 * DAY);
    await paddleChange(ws, "business");
    expect(subs.sub_2.scheduled_change).toEqual({ action: "cancel" });
    expect([addonRow(ws, "voiceClone")!.status, addonRow(ws, "reviews")!.status]).toEqual(["canceled", "active"]);
  });

  it("the files of the site are paid once, and open at once", async () => {
    await buy("site");
    expect(asked[0].body.items[0].price).toMatchObject({ unit_price: { amount: "39000" }, billing_cycle: null });
    expect((db().prepare("SELECT site_owned AS o FROM workspaces WHERE id = ?").get(ws) as { o: number }).o).toBeGreaterThan(0);
    expect(subscription(ws)).toBeNull();
  });

  it("checks the signature: the text, the secret, the time, two secrets while one is changed", () => {
    const at = 1_800_000_000, h = (raw: string, secret = "whs", ts = at) => crypto.createHmac("sha256", secret).update(`${ts}:${raw}`).digest("hex");
    expect(validPaddleSignature("{}", `ts=${at};h1=${h("{}")}`, "whs", at)).toBe(true);
    expect(validPaddleSignature("{}", `ts=${at};h1=${h("{}", "new")};h1=${h("{}")}`, "whs", at)).toBe(true);
    expect(validPaddleSignature("{ }", `ts=${at};h1=${h("{}")}`, "whs", at)).toBe(false);
    expect(validPaddleSignature("{}", `ts=${at};h1=${h("{}", "x")}`, "whs", at)).toBe(false);
    expect(validPaddleSignature("{}", `ts=${at};h1=${h("{}")}`, "whs", at + 900)).toBe(false);
    expect(validPaddleSignature("{}", `ts=${at};h1=${h("{}", "")}`, "", at)).toBe(false);
  });
});

describe("Paddle over the web", () => {
  let server: ReturnType<ReturnType<typeof createApp>["listen"]>, base: string, cookie: string;
  const call = async (path: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? "GET" : "POST") => {
    const r = await fetch(base + path, { method, headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), cookie, ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, text, headers: r.headers, json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
  };
  const hook = (event: object, secret = "whs") => {
    const raw = JSON.stringify(event), ts = Math.floor(Date.now() / 1000);
    return call("/hooks/paddle", raw, { "Paddle-Signature": `ts=${ts};h1=${crypto.createHmac("sha256", secret).update(`${ts}:${raw}`).digest("hex")}` });
  };
  beforeAll(() => {
    server = createApp().listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => void server.close());
  beforeEach(async () => {
    cookie = "";
    const r = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: `o${n}@pad.test`, password: "sunset-garden-42" }) });
    cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  });

  it("from the button to the plan, through a signed message; what is not signed is refused, what failed is asked for again", async () => {
    expect((await call("/api/plan")).json).toMatchObject({ onlinePayment: true, payer: null, filesPay: true });
    expect((await call("/api/billing/checkout", { plan: "business" })).json.url).toBe("https://it.example/paga?_ptxn=txn_1");
    expect((await call("/api/billing/sync", {})).json.waiting).toBe(true);
    pay("txn_1");
    const event = { event_type: "transaction.completed", data: { id: "txn_1" } };
    expect((await hook(event, "other")).status).toBe(400);
    down = true;
    expect((await hook(event)).status).toBe(500);
    down = false;
    expect(workspacePlan(ws).plan).toBe("free");
    expect((await hook(event)).status).toBe(200);
    expect((await call("/api/billing/sync", {})).json).toMatchObject({ plan: "business", waiting: false, subscription: { own: true, last4: "4242", amount: 242.78 } });
    expect((await hook({ event_type: "subscription.updated", data: { id: "sub_nobody" } })).status).toBe(200);
    expect((await call("/api/billing/card", {})).json.url).toContain("_ptxn=txn_card");
    expect((await call("/api/billing/change", { plan: "pro" })).json.subscription.plan).toBe("pro");
    expect((await call("/api/billing/cancel", {})).json.subscription.status).toBe("canceled");
  });

  it("whoever is not the owner neither pays nor changes", async () => {
    db().prepare("UPDATE members SET role = 'member' WHERE workspace_id = ?").run(ws);
    for (const [path, body] of [["checkout", { plan: "pro" }], ["change", { plan: "pro" }], ["card", {}]] as const) expect((await call(`/api/billing/${path}`, body)).status).toBe(403);
    expect((await call("/api/plan/site-files/checkout", {})).status).toBe(403);
    expect(asked).toEqual([]);
  });

  it("the payment page carries the public token only, and is not there without the keys", async () => {
    const page = await call("/paga?_ptxn=txn_1");
    expect(page.text).toContain('data-token="test_token"');
    expect(page.text).toContain('data-sandbox="1"');
    expect(page.text).not.toMatch(/pdl_sdbx|whs/);
    expect((await call("/paga.js")).headers.get("content-type")).toContain("javascript");
    const key = process.env.PADDLE_API_KEY;
    delete process.env.PADDLE_API_KEY;
    expect((await call("/paga.js")).text).not.toContain("Paddle.Initialize");
    expect((await call("/api/plan")).json).toMatchObject({ onlinePayment: false, filesPay: false });
    process.env.PADDLE_API_KEY = key;
  });
});

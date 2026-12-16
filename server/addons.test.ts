import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { dueGrowAddons, growAddonCheckout, growCancelAddon, growConfirm, growWebhook, setGrowFetch } from "./modules/grow";
import { activateProduct, addonCatalog, assertAddon, hasAddon } from "./modules/addons";
import { assertRecording, workspacePlan } from "./plans";
import { ADDONS, ADDON_KEYS, BUNDLES, productReady } from "../shared/addons";
import { he } from "../shared/i18n/he";
import { it as itText } from "../shared/i18n/it";

setDb(openDb(":memory:"));
const mk = (id: string, plan: string) => db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?, 'he', ?, 0)").run(id, `עסק ${id}`, plan);
mk("s", "starter");
mk("p", "pro");
mk("b", "business");
mk("f", "free");
Object.assign(ENV, { publicUrl: "https://beesness.ai" });
Object.assign(process.env, { GROW_USER_ID: "user1", GROW_PAGE_CODE: "page1", GROW_WEBHOOK_KEY: "hook-key-1" });

type Call = { method: string; form: Record<string, string> };
let calls: Call[] = [];
let reply: (c: Call) => unknown = () => ({ status: 1, err: "", data: "" });
setGrowFetch((async (url: string, init: RequestInit) => {
  const form: Record<string, string> = {};
  (init.body as FormData).forEach((v, k) => (form[k] = String(v)));
  const c = { method: url.split("/").pop()!, form };
  calls.push(c);
  return new Response(JSON.stringify(reply(c)));
}) as typeof fetch);

describe("add-ons", () => {
  it("every add-on and bundle has a name and a description in both languages", () => {
    for (const k of [...ADDON_KEYS, ...Object.keys(BUNDLES)]) {
      for (const dict of [he, itText] as Record<string, string>[]) {
        expect(dict[`addons.${k}.name`], k).toBeTruthy();
        expect(dict[`addons.${k}.desc`], k).toBeTruthy();
      }
    }
  });

  it("Business has every add-on included, with its quota; Starter has none until it buys; \"coming soon\" is on for no one", () => {
    const b = workspacePlan("b");
    expect(ADDON_KEYS.filter((k) => ADDONS[k].ready).every((k) => b.addons[k].active && b.addons[k].included)).toBe(true);
    expect(ADDON_KEYS.filter((k) => !ADDONS[k].ready).some((k) => b.addons[k].active)).toBe(false);
    expect(b.addons.phone.quota).toBe(ADDONS.phone.quota.business);
    expect(b.limits.media).toBe(400 + 100);
    expect(hasAddon("s", "studioPlus")).toBe(false);
    expect(() => assertAddon("s", "studioPlus")).toThrow();
  });

  it("a bought add-on raises the limit it is about", () => {
    expect(workspacePlan("s").limits.phoneMinutes).toBe(0);
    activateProduct("s", "phone", 199, { provider: "manual" }, Date.now() + 30 * 864e5);
    expect(workspacePlan("s").limits.phoneMinutes).toBe(100);
    activateProduct("p", "bundleVoice", 319, { provider: "manual" }, Date.now() + 30 * 864e5);
    expect(workspacePlan("p").limits.phoneMinutes).toBe(60 + 150);
    expect(workspacePlan("p").addons.leadCallback).toMatchObject({ active: true, via: "bundleVoice" });
    // Expired: gone.
    activateProduct("s", "studioPlus", 89, { provider: "manual" }, Date.now() - 1);
    expect(hasAddon("s", "studioPlus")).toBe(false);
  });

  it("meeting summaries: a few each month, more with the add-on", () => {
    for (let i = 0; i < 3; i++) db().prepare("INSERT INTO activity (workspace_id, kind, summary, created_at) VALUES ('s','recording','x',?)").run(Date.now());
    expect(() => assertRecording("s")).toThrow();
    activateProduct("s", "meetings", 39, { provider: "manual" }, Date.now() + 30 * 864e5);
    expect(() => assertRecording("s")).not.toThrow();
  });

  it("sells only to Starter and Pro, only what works, and not twice", async () => {
    const pay = { fullName: "רון כהן", phone: "0501234567", email: "" };
    await expect(growAddonCheckout("b", "reviews", pay)).rejects.toMatchObject({ key: "addons.err.included" });
    await expect(growAddonCheckout("f", "studioPlus", pay)).rejects.toMatchObject({ key: "addons.err.needPlan" });
    const notReady = ADDON_KEYS.find((k) => !productReady(k))!;
    await expect(growAddonCheckout("s", notReady, pay)).rejects.toMatchObject({ key: "addons.err.soon" });
    // Phone add-ons need a Twilio account on this server: without one they show as "soon" and can't be bought.
    expect(addonCatalog("s").addons.find((a) => a.key === "phone")!.ready).toBe(false);
    process.env.TWILIO_ACCOUNT_SID = "ACtest";
    process.env.TWILIO_AUTH_TOKEN = "tok";
    try {
      expect(addonCatalog("s").addons.find((a) => a.key === "phone")!.ready).toBe(true);
      await expect(growAddonCheckout("s", "phone", pay)).rejects.toMatchObject({ key: "addons.err.already" });
    } finally {
      delete process.env.TWILIO_ACCOUNT_SID;
      delete process.env.TWILIO_AUTH_TOKEN;
    }
    expect(addonCatalog("s").canBuy).toBe(true);
    expect(addonCatalog("b").canBuy).toBe(false);
  });

  it("Grow: its own direct debit; on after Grow confirms; renews; cancel runs to the period end", async () => {
    reply = () => ({ status: 1, err: "", data: { processId: "8001", processToken: "ptok", url: "https://pay/x" } });
    expect(await growAddonCheckout("p", "studioPlus", { fullName: "רון כהן", phone: "0501234567", email: "" })).toBe("https://pay/x");
    expect(calls[0].form).toMatchObject({ sum: "89", cField2: "addon:studioPlus" });
    const paid = { statusCode: "2", sum: "89", transactionId: "71", transactionToken: "tt", asmachta: "1", cardSuffix: "4580" };
    reply = (c) => (c.method === "getPaymentProcessInfo" ? { status: 1, err: "", data: { transactions: [paid] } } : { status: 1, err: "", data: "" });
    const planBefore = workspacePlan("p").plan;
    expect(await growConfirm("8001", { directDebitId: "9100", processToken: "ptok" })).toBe(true);
    expect(workspacePlan("p").plan).toBe(planBefore);
    expect(workspacePlan("p").limits.media).toBe(150 + 100);
    expect(await growWebhook({ webhookKey: "hook-key-1", directDebitId: "9100", paymentSum: 89 })).toBe("ignored");
    db().prepare("UPDATE addon_subscriptions SET period_end = ? WHERE workspace_id = 'p'").run(Date.now() + 864e5);
    expect(await growWebhook({ webhookKey: "hook-key-1", directDebitId: "9100", paymentSum: 89 })).toBe("renewed");
    calls = [];
    await growCancelAddon("p", "studioPlus");
    expect(calls.map((c) => c.method)).toContain("updateDirectDebit");
    expect(hasAddon("p", "studioPlus")).toBe(true);
    await dueGrowAddons(Date.now() + 70 * 864e5);
    expect(hasAddon("p", "studioPlus")).toBe(false);
  });
});

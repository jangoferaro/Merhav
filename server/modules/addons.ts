import { db, now } from "../db";
import { UserError } from "../errors";
import { workspaceLocale } from "../locale";
import { ADDONS, ADDON_KEYS, BUNDLE_KEYS, isProductKey, productItems, productPrice, productReady, soldIn, isBundleKey, type AddonKey, type ProductKey } from "../../shared/addons";
import { PERSONAL_CALLS, type PlanKey } from "../../shared/plans";
// A cycle with plans.ts (it applies the add-ons to the limits): fine, both sides only use functions.
import { workspacePlan } from "../plans";

/**
 * Who has which add-on. Business has all of them, included, each with its Business quota. Starter
 * and Pro have what they bought (alone or in a bundle) until the end of the paid month; a cancelled
 * one runs to the end of its month too. A free trial has none (it can buy them after it upgrades).
 */

export type AddonRow = { workspace_id: string; product: string; status: string; amount: number; period_end: number; failures: number; provider: string; ext_id: string; tx_id: string; tx_token: string; asmachta: string; created_at: number };

/** Bought products still in force. */
export function boughtProducts(ws: string, at = now()): AddonRow[] {
  return (db().prepare("SELECT * FROM addon_subscriptions WHERE workspace_id = ?").all(ws) as AddonRow[]).filter((r) => r.period_end > at && r.status !== "ended");
}

/** Add-ons that need a phone/WhatsApp line: not sold on a server where Twilio isn't set up. */
const NEEDS_TWILIO = new Set<AddonKey>(["phone", "broadcast", "ownNumber", "leadCallback", "assistantCalls"]);
/** On sale here and now: ready, and what it needs (Twilio) is set up. The plan page shows "coming soon" otherwise. */
export const sellable = (k: ProductKey) =>
  productReady(k) && productItems(k).every((i) => !NEEDS_TWILIO.has(i) || Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN));

/** Ready in the catalog, or switched on early on this server (ADDONS_ON=videoAgent,twin) to try it before it is sold. */
export const addonLive = (k: AddonKey) => ADDONS[k].ready || (process.env.ADDONS_ON ?? "").split(",").map((x) => x.trim()).includes(k);

/** Each add-on this business has, and how it came (included in Business, or bought). */
export function addonState(ws: string, plan: PlanKey, trial: boolean, at = now()) {
  const bought = boughtProducts(ws, at);
  const out = {} as Record<AddonKey, { active: boolean; included: boolean; quota: number; via: ProductKey | null }>;
  for (const k of ADDON_KEYS) {
    const via = bought.find((r) => isProductKey(r.product) && productItems(r.product).includes(k))?.product as ProductKey | undefined;
    // The personal plan is the assistant's calls and nothing else.
    if (plan === "personal") {
      const on = k === "assistantCalls" && addonLive(k);
      out[k] = { active: on, included: on, quota: on ? PERSONAL_CALLS[trial ? "trial" : "paid"] : 0, via: null };
      continue;
    }
    const included = plan === "business" && !trial;
    const tier = plan === "business" ? "business" : plan === "pro" ? "pro" : "starter";
    // An add-on marked "coming soon" isn't on for anyone, even in Business, until it works end to end.
    const on = addonLive(k) && (included || !!via);
    out[k] = { active: on, included, quota: on ? ADDONS[k].quota[tier] : 0, via: via ?? null };
  }
  return out;
}

export function hasAddon(ws: string, key: AddonKey) {
  return workspacePlan(ws).addons[key].active;
}

/** Throws a clear 402 when the business doesn't have the add-on. */
export function assertAddon(ws: string, key: AddonKey) {
  if (!hasAddon(ws, key)) throw new UserError("addons.err.needed", undefined, 402);
}

/** What the plan page shows: every add-on and bundle, with its price and the business's state. */
export function addonCatalog(ws: string) {
  const p = workspacePlan(ws);
  const loc = workspaceLocale(ws);
  const bought = boughtProducts(ws);
  const rowOf = (k: ProductKey) => bought.find((r) => r.product === k);
  return {
    canBuy: (p.plan === "starter" || p.plan === "pro") && !p.trial,
    addons: ADDON_KEYS.filter((k) => soldIn(k, loc)).map((k) => ({
      key: k,
      price: productPrice(k, loc),
      ready: sellable(k),
      unit: ADDONS[k].unit,
      quotas: ADDONS[k].quota,
      ...p.addons[k],
      bought: rowOf(k) ? { status: rowOf(k)!.status, periodEnd: rowOf(k)!.period_end } : null,
    })),
    bundles: BUNDLE_KEYS.map((k) => ({
      key: k,
      price: productPrice(k, loc),
      full: productItems(k).reduce((s, i) => s + productPrice(i, loc), 0),
      items: productItems(k),
      ready: sellable(k),
      bought: rowOf(k) ? { status: rowOf(k)!.status, periodEnd: rowOf(k)!.period_end } : null,
    })),
  };
}

/** Before a checkout: may this business buy this product now? */
export function assertCanBuy(ws: string, product: ProductKey) {
  const p = workspacePlan(ws);
  if (p.plan === "business" && !p.trial) throw new UserError("addons.err.included", undefined, 400);
  if ((p.plan !== "starter" && p.plan !== "pro") || p.trial) throw new UserError("addons.err.needPlan", undefined, 402);
  if (!sellable(product) || (!isBundleKey(product) && !soldIn(product, workspaceLocale(ws)))) throw new UserError("addons.err.soon", undefined, 400);
  const active = boughtProducts(ws).find((r) => r.product === product && r.status !== "canceled");
  if (active) throw new UserError("addons.err.already", undefined, 400);
}

/** The paid product is on, for one month from now (or from the end of a cancelled month still running). */
export function activateProduct(ws: string, product: ProductKey, amount: number, ids: { provider: string; ext_id?: string; tx_id?: string; tx_token?: string; asmachta?: string }, periodEnd: number) {
  db()
    .prepare(
      `INSERT INTO addon_subscriptions (workspace_id, product, status, amount, period_end, failures, provider, ext_id, tx_id, tx_token, asmachta, created_at)
       VALUES (?,?, 'active', ?, ?, 0, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id, product) DO UPDATE SET status = 'active', amount = excluded.amount, period_end = max(addon_subscriptions.period_end, excluded.period_end), failures = 0,
         provider = excluded.provider, ext_id = excluded.ext_id, tx_id = excluded.tx_id, tx_token = excluded.tx_token, asmachta = excluded.asmachta`
    )
    .run(ws, product, amount, periodEnd, ids.provider, ids.ext_id ?? "", ids.tx_id ?? "", ids.tx_token ?? "", ids.asmachta ?? "", now());
}

export const addonRow = (ws: string, product: string) => db().prepare("SELECT * FROM addon_subscriptions WHERE workspace_id = ? AND product = ?").get(ws, product) as AddonRow | undefined;

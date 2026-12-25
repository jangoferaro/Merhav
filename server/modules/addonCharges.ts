import { db } from "../db";
import type { ProductKey } from "../../shared/addons";
import { addonRow, type AddonRow } from "./addons";
import { growCancelAddon } from "./grow";
import { paddleCancelAddon } from "./paddle";

const charging = (ws: string) => db().prepare("SELECT * FROM addon_subscriptions WHERE workspace_id = ? AND provider IN ('grow', 'paddle') AND status IN ('active', 'past_due')").all(ws) as AddonRow[];

/** The owner cancels an add-on, wherever it is charged. */
export const cancelAddon = (ws: string, product: ProductKey) => (addonRow(ws, product)?.provider === "paddle" ? paddleCancelAddon(ws, product) : growCancelAddon(ws, product));

/** On Business every add-on is included: what was bought one by one stops being charged. */
export async function includedNow(ws: string) {
  for (const r of charging(ws)) await cancelAddon(ws, r.product as ProductKey).catch((e) => console.error(`add-on ${r.product} still charged beside Business (${ws}):`, (e as Error).message));
}

/** The business is being deleted: no add-on may charge after it. A failure is thrown, and nothing is deleted. */
export async function stopAddons(ws: string) {
  for (const r of db().prepare("SELECT * FROM addon_subscriptions WHERE workspace_id = ? AND provider IN ('grow', 'paddle') AND status != 'ended'").all(ws) as AddonRow[])
    await (r.provider === "paddle" ? paddleCancelAddon(ws, r.product as ProductKey, "now") : growCancelAddon(ws, r.product as ProductKey));
}

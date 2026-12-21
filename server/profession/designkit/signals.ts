/**
 * The toolkit's signals, computed in code from the business's own structured records (core.ts SIGNALS names each
 * source). Never from the business name, the owner's words or a model. Unknown = the signal does not hold.
 */
import { db } from "../../db";
import { parseProfile } from "../../../shared/profile";
import type { KitStage } from "./core";

export type BusinessSignals = { booking_on: boolean; visit_info: boolean; contact_only: boolean; owner_photos: boolean; prices: boolean };

export async function businessSignals(ws: string): Promise<BusinessSignals> {
  let p = parseProfile("{}");
  try {
    p = parseProfile((db().prepare("SELECT profile FROM workspaces WHERE id = ?").get(ws) as { profile: string } | undefined)?.profile ?? "{}");
  } catch {
    /* no profile: defaults */
  }
  let booking = !!p.bookingLink.trim();
  try {
    const { getBookingSettings } = await import("../../modules/booking");
    booking = booking || !!getBookingSettings(ws).settings.enabled;
  } catch {
    /* no booking settings: unknown = false */
  }
  let photos = false;
  try {
    photos = !!(db().prepare("SELECT 1 FROM media WHERE workspace_id = ? AND kind = 'upload' AND mime LIKE 'image/%' LIMIT 1").get(ws) as unknown);
    if (!photos) {
      const { getSiteContent } = await import("../../modules/site");
      const c = getSiteContent(ws);
      photos = !!c.heroId || c.gallery.length > 0;
    }
  } catch {
    /* unknown: no photos */
  }
  const visit = !booking && !!p.address.trim() && !!p.hours.trim();
  return { booking_on: booking, visit_info: visit, contact_only: !booking && !visit, owner_photos: photos, prices: p.services.some((s) => s.name.trim() && s.price.trim()) };
}

/** The signal names that hold for one stage (the stage's own task signal, the business's, the market's). */
export function signalsFor(stage: KitStage, b: BusinessSignals, market: "he" | "it"): string[] {
  const out: string[] = [stage, `${market}_market`];
  if (b.booking_on) out.push("booking_on");
  if (b.visit_info) out.push("visit_info");
  if (b.contact_only) out.push("contact_only");
  out.push(b.owner_photos ? "owner_photos" : "no_photos");
  if (b.prices) out.push("prices");
  return out;
}

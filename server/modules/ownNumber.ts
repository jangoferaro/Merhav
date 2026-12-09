import { z } from "zod";
import { db, now, logActivity } from "../db";
import { ENV } from "../env";
import { UserError } from "../errors";
import { workspaceLocale, wsText } from "../locale";
import { normalizePhone } from "../../shared/phone";
import { assertAddon, hasAddon } from "./addons";
import { notifyOwner } from "./ownerline";
import { businessNumber, numbersReady } from "./phoneNumbers";

/**
 * The business's own WhatsApp number (the "ownNumber" add-on): customers see the business's name and
 * number instead of the shared line. Registering a WhatsApp sender needs Meta's approval of the display
 * name, so the owner asks here (the name, and which number), and the platform team registers it in
 * Twilio and sets it on the business (Admin). The moment it's set, the business's messages go out from
 * it and the owner is told. Until then everything keeps working from the shared line.
 */

export const NUMBER_SOURCES = ["phone", "new", "mine"] as const;
export const OwnNumberInput = z.object({
  displayName: z.string().trim().min(2).max(60),
  /** phone: the number the receptionist already uses; new: buy one; mine: a number of the owner's not on WhatsApp. */
  source: z.enum(NUMBER_SOURCES),
  number: z.string().max(30).default(""),
});

type Row = { workspace_id: string; display_name: string; source: string; number: string; status: string; created_at: number; updated_at: number };

function current(ws: string) {
  return (db().prepare("SELECT whatsapp_from FROM workspaces WHERE id = ?").get(ws) as { whatsapp_from: string } | undefined)?.whatsapp_from ?? "";
}

export function ownNumberStatus(ws: string) {
  const r = db().prepare("SELECT * FROM own_number_requests WHERE workspace_id = ?").get(ws) as Row | undefined;
  return {
    active: hasAddon(ws, "ownNumber"),
    number: current(ws),
    phoneNumber: businessNumber(ws)?.number ?? "",
    // A new number needs the platform's regulatory registration in that country (not yet in Italy).
    canBuy: numbersReady(),
    request: r && r.status !== "cancelled" ? { displayName: r.display_name, source: r.source, number: r.number, status: r.status, at: r.created_at } : null,
  };
}

export function requestOwnNumber(ws: string, input: z.infer<typeof OwnNumberInput>) {
  assertAddon(ws, "ownNumber");
  let number = "";
  if (input.source === "new" && !numbersReady()) throw new UserError("ownNumber.err.noNew");
  if (input.source === "phone") {
    number = businessNumber(ws)?.number ?? "";
    if (!number) throw new UserError("ownNumber.err.noPhone");
  } else if (input.source === "mine") {
    number = normalizePhone(input.number, workspaceLocale(ws));
    if (!/^\+\d{8,15}$/.test(number)) throw new UserError("err.invalidInput");
  }
  db()
    .prepare(
      `INSERT INTO own_number_requests (workspace_id, display_name, source, number, status, created_at, updated_at) VALUES (?,?,?,?, 'requested', ?, ?)
       ON CONFLICT(workspace_id) DO UPDATE SET display_name = excluded.display_name, source = excluded.source, number = excluded.number, status = 'requested', updated_at = excluded.updated_at`
    )
    .run(ws, input.displayName, input.source, number, now(), now());
  logActivity(ws, "whatsapp", wsText(ws, "ownNumber.activity.requested", { name: input.displayName }), {});
  return ownNumberStatus(ws);
}

export function cancelOwnNumber(ws: string) {
  db().prepare("UPDATE own_number_requests SET status = 'cancelled', updated_at = ? WHERE workspace_id = ? AND status != 'live'").run(now(), ws);
}

/** For the platform team: open requests, with the webhook the new sender must point to. */
export function openRequests() {
  const rows = db()
    .prepare("SELECT r.*, w.name AS business FROM own_number_requests r JOIN workspaces w ON w.id = r.workspace_id WHERE r.status = 'requested' ORDER BY r.created_at")
    .all() as (Row & { business: string })[];
  return rows.map((r) => {
    const desk = db()
      .prepare("SELECT public_token FROM agents WHERE workspace_id = ? ORDER BY widget_enabled DESC, (role = 'manager') DESC, created_at LIMIT 1")
      .get(r.workspace_id) as { public_token: string } | undefined;
    return { workspaceId: r.workspace_id, business: r.business, displayName: r.display_name, source: r.source, number: r.number, at: r.created_at, webhook: desk ? `${ENV.publicUrl}/hooks/whatsapp/${desk.public_token}` : "" };
  });
}

/** The platform team set the business's sender: the request is done and the owner hears about it. */
export function senderSet(ws: string, number: string) {
  if (!number) return;
  const r = db().prepare("UPDATE own_number_requests SET status = 'live', number = ?, updated_at = ? WHERE workspace_id = ? AND status = 'requested'").run(number, now(), ws);
  if (!Number(r.changes)) return;
  logActivity(ws, "whatsapp", wsText(ws, "ownNumber.activity.live", { number }), {});
  void notifyOwner(ws, wsText(ws, "ownNumber.owner.live", { number }));
}

import { rateLimit } from "../auth";
import { db, now, logActivity } from "../db";
import { ENV } from "../env";
import { UserError } from "../errors";
import { workspaceLocale, wsText } from "../locale";
import { workspacePlan } from "../plans";

/**
 * Phone answering, one click: the platform buys a local number for the business in Twilio (under the
 * platform's own regulatory registration, TWILIO_BUNDLE_SID), points its calls at the business's front
 * desk, and shows the owner how to forward their own line to it ("when I don't answer"). Customers keep
 * calling the number they know; the business never deals with Twilio. Turning it off, or deleting the
 * account, releases the number so it stops costing money.
 */

const COUNTRY: Record<string, string> = { he: "IL", it: "IT" };

/** Swappable for tests. */
let fetchImpl: typeof fetch = (...args) => fetch(...args);
export function setPhoneFetch(f: typeof fetch) {
  fetchImpl = f;
}

export const numbersReady = () => Boolean(ENV.twilioSid && ENV.twilioToken && ENV.publicUrl && process.env.TWILIO_BUNDLE_SID);

export async function twilio<T>(path: string, init: { method?: string; form?: Record<string, string> } = {}): Promise<T> {
  const res = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${ENV.twilioSid}${path}`, {
    method: init.method ?? (init.form ? "POST" : "GET"),
    headers: {
      Authorization: `Basic ${Buffer.from(`${ENV.twilioSid}:${ENV.twilioToken}`).toString("base64")}`,
      ...(init.form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: init.form ? new URLSearchParams(init.form) : undefined,
  });
  if (res.status === 204) return {} as T;
  const data = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw new Error(`Twilio ${res.status}: ${data.message ?? ""}`.trim());
  return data;
}

type Row = { workspace_id: string; number: string; sid: string; agent_id: string; created_at: number };

export function businessNumber(workspaceId: string) {
  return (db().prepare("SELECT * FROM phone_numbers WHERE workspace_id = ?").get(workspaceId) as Row | undefined) ?? null;
}

/** The agent that answers the business's calls: the front desk on the site, else the manager. */
function receptionist(workspaceId: string) {
  return db()
    .prepare("SELECT id, public_token FROM agents WHERE workspace_id = ? ORDER BY widget_enabled DESC, (role = 'manager') DESC, created_at LIMIT 1")
    .get(workspaceId) as { id: string; public_token: string } | undefined;
}

/** What the settings card shows: the number, and whether this business can turn it on. */
export function phoneStatus(workspaceId: string) {
  const row = businessNumber(workspaceId);
  return {
    number: row?.number ?? "",
    ready: numbersReady(),
    allowed: workspacePlan(workspaceId).limits.phoneMinutes > 0,
    minutes: workspacePlan(workspaceId).limits.phoneMinutes,
  };
}

const buying = new Set<string>();

/**
 * Buys a local number with voice and connects it to the business's front desk. Numbers cost the platform
 * every month: one purchase at a time per business, a few a month, and only once an owner's e-mail is
 * proven (a throwaway sign-up can't buy numbers in a loop).
 */
export async function activatePhone(workspaceId: string) {
  const existing = businessNumber(workspaceId);
  if (existing) return existing;
  if (workspacePlan(workspaceId).limits.phoneMinutes <= 0) throw new UserError("phone.card.notInPlan", undefined, 402);
  if (!numbersReady()) throw new UserError("phone.notReady", undefined, 503);
  if (!db().prepare("SELECT 1 FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.role = 'owner' AND u.email_verified = 1 LIMIT 1").get(workspaceId))
    throw new UserError("err.verifyOwnerFirst", undefined, 403);
  // In the free trial a number (which costs us every month) needs the owner's WhatsApp proven too: one
  // trial per phone, so a string of new e-mail addresses can't buy a string of numbers.
  if (workspacePlan(workspaceId).trial && !db().prepare("SELECT 1 FROM owner_phone_verified WHERE workspace_id = ? LIMIT 1").get(workspaceId))
    throw new UserError("err.verifyPhoneFirst", undefined, 403);
  if (buying.has(workspaceId)) throw new UserError("err.busyTryAgain", undefined, 409);
  if (!rateLimit(`phone-buy:${workspaceId}`, 3, 30 * 864e5)) throw new UserError("err.tooManyAttempts", undefined, 429);
  buying.add(workspaceId);
  try {
    return await buyNumber(workspaceId);
  } finally {
    buying.delete(workspaceId);
  }
}

async function buyNumber(workspaceId: string) {
  const agent = receptionist(workspaceId);
  if (!agent) throw new UserError("err.notFound", undefined, 404);
  const country = COUNTRY[workspaceLocale(workspaceId)] ?? "IL";
  const found = await twilio<{ available_phone_numbers: { phone_number: string }[] }>(`/AvailablePhoneNumbers/${country}/Local.json?VoiceEnabled=true&PageSize=5`);
  const pick = found.available_phone_numbers[0]?.phone_number;
  if (!pick) throw new UserError("phone.noneAvailable", undefined, 503);
  const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(workspaceId) as { name: string };
  const bought = await twilio<{ sid: string; phone_number: string }>("/IncomingPhoneNumbers.json", {
    form: {
      PhoneNumber: pick,
      FriendlyName: `${w.name}`.slice(0, 60),
      VoiceUrl: `${ENV.publicUrl}/hooks/voice/${agent.public_token}`,
      VoiceMethod: "POST",
      BundleSid: process.env.TWILIO_BUNDLE_SID!,
      ...(process.env.TWILIO_ADDRESS_SID ? { AddressSid: process.env.TWILIO_ADDRESS_SID } : {}),
    },
  });
  try {
    db()
      .prepare("INSERT INTO phone_numbers (workspace_id, number, sid, agent_id, created_at) VALUES (?,?,?,?,?)")
      .run(workspaceId, bought.phone_number, bought.sid, agent.id, now());
  } catch (e) {
    // Bought but not recorded: given back at once, so it never bills unseen.
    await twilio(`/IncomingPhoneNumbers/${encodeURIComponent(bought.sid)}.json`, { method: "DELETE" }).catch((x) => console.error("phone: release", (x as Error).message));
    throw e;
  }
  logActivity(workspaceId, "phone", wsText(workspaceId, "phone.activated", { number: bought.phone_number }), {});
  return businessNumber(workspaceId)!;
}

/** Releases the number (Twilio stops charging for it). */
export async function deactivatePhone(workspaceId: string) {
  const row = businessNumber(workspaceId);
  if (!row) return;
  if (ENV.twilioSid && ENV.twilioToken) {
    try {
      await twilio(`/IncomingPhoneNumbers/${encodeURIComponent(row.sid)}.json`, { method: "DELETE" });
    } catch (e) {
      // Already gone on Twilio's side is fine; anything else is logged and the row kept for a retry.
      if (!/404/.test((e as Error).message)) throw e;
    }
  }
  db().prepare("DELETE FROM phone_numbers WHERE workspace_id = ?").run(workspaceId);
}

import { z } from "zod";
import { recordAction } from "../actionResults";
import { db, now, newId, logActivity } from "../db";
import { ENV } from "../env";
import { UserError } from "../errors";
import { runToolLoop, generateStructured, type ToolImpl, type LoopEvent, type MessageParam } from "../llm";
import { workspaceLocale, wsText } from "../locale";
import { languageName } from "../../shared/locale";
import { isOrdinaryNumber, normalizePhone } from "../../shared/phone";
import { maskValue, personalFields, SENSITIVE_FIELDS } from "../../shared/errands";
import { hasAddon } from "./addons";
import { inCallingHours, nextCallTime } from "./leadCallback";
import { ended } from "./now";
import { notifyOwner, ownerPhones, teamLead } from "./ownerline";
import { usageCycle, workspacePlan } from "../plans";

/**
 * Nirit (Camilla in Italy): the owner's personal assistant, who calls for them. The owner asks the CEO
 * on WhatsApp ("book me a haircut at Danny's on Thursday after five"); the CEO checks who, what number,
 * what exactly, the limits and which personal details may be given, gets a yes, and hands it to Nirit
 * with call_for_me. Nirit calls (ElevenLabs voice, Twilio line), says first that she is an AI assistant
 * calling for the owner and that the call is transcribed, and never commits beyond the limits: when a
 * decision is needed she asks the owner on WhatsApp in the middle of the call and waits about a minute;
 * without an answer she says she'll get back to confirm. The report reaches the owner on WhatsApp, and an
 * appointment goes into their Google Calendar when it is connected.
 */

type Errand = {
  id: string;
  workspace_id: string;
  to_name: string;
  to_phone: string;
  goal: string;
  brief?: string;
  limits: string;
  share: string;
  status: string;
  attempts: number;
  answered: number;
  call_sid: string;
  due_at: number;
  question: string;
  question_at: number | null;
  answer: string | null;
  outcome: string;
  report: string;
  event: string;
  calendar?: string;
  created_at: number;
};

const MAX_TRIES = 2;
const RETRY_AFTER = 15 * 60e3;
/** How long one wait_for_owner call holds, and how many of them before giving up (about a minute). */
const WAIT_MS = 20_000;
const MAX_WAITS = 3;
/** An answer from the owner counts for the call's open question only within this time. */
const ANSWER_WINDOW = 3 * 60e3;

export const errandRow = (id: string) => (db().prepare("SELECT * FROM errands WHERE id = ?").get(id) as Errand | undefined) ?? null;

// ---- The owner's personal details (sealed) -----------------------------------------------------

export async function readProfile(ws: string): Promise<Record<string, string>> {
  const row = db().prepare("SELECT sealed FROM owner_profiles WHERE workspace_id = ?").get(ws) as { sealed: string } | undefined;
  if (!row) return {};
  const { unseal } = await import("./google");
  try {
    return JSON.parse(unseal(row.sealed)) as Record<string, string>;
  } catch {
    return {};
  }
}

/** Sets fields: a string sets it, "" or null clears it, a missing key keeps it. */
export async function saveProfile(ws: string, values: Record<string, string | null | undefined>) {
  const { seal, sealReady } = await import("./google");
  if (!sealReady()) throw new UserError("errand.err.noSeal", undefined, 503);
  const allowed = personalFields(workspaceLocale(ws));
  // Details that can't be opened (the key changed) are not overwritten with a partial copy.
  const row = db().prepare("SELECT sealed FROM owner_profiles WHERE workspace_id = ?").get(ws) as { sealed: string } | undefined;
  if (row) {
    try {
      (await import("./google")).unseal(row.sealed);
    } catch {
      throw new UserError("errand.err.noSeal", undefined, 503);
    }
  }
  const cur = await readProfile(ws);
  for (const [k, v] of Object.entries(values)) {
    if (!allowed.includes(k) || v === undefined) continue;
    const t = (v ?? "").trim().slice(0, k === "extra" ? 600 : 120);
    if (t) cur[k] = t;
    else delete cur[k];
  }
  if (!Object.keys(cur).length) return deleteProfile(ws);
  db()
    .prepare("INSERT INTO owner_profiles (workspace_id, sealed, updated_at) VALUES (?,?,?) ON CONFLICT(workspace_id) DO UPDATE SET sealed = excluded.sealed, updated_at = excluded.updated_at")
    .run(ws, seal(JSON.stringify(cur)), now());
}

export function deleteProfile(ws: string) {
  db().prepare("DELETE FROM owner_profiles WHERE workspace_id = ?").run(ws);
}

/** For the settings card: every field, sensitive ones masked. The full values never leave the server. */
export async function profileView(ws: string) {
  const p = await readProfile(ws);
  return personalFields(workspaceLocale(ws)).map((key) => ({ key, set: !!p[key], value: p[key] ? (SENSITIVE_FIELDS.has(key) ? maskValue(p[key]) : p[key]) : "" }));
}

/** Any personal value that slipped into a text is replaced by its masked form. */
export function maskIn(text: string, profile: Record<string, string>) {
  let out = text;
  for (const [k, v] of Object.entries(profile)) {
    if (!SENSITIVE_FIELDS.has(k) || v.length < 4) continue;
    const digits = v.replace(/\D/g, "");
    out = out.split(v).join(maskValue(v));
    // Spoken or written with spaces or dashes ("12-345-678"): match the digits in any grouping.
    if (digits.length >= 5) out = out.replace(new RegExp(digits.split("").join("[\\s.\\-/]?"), "g"), maskValue(digits));
  }
  return out;
}

// ---- Readiness, quota ---------------------------------------------------------------------------

/** The number Nirit calls from: the business's own line, else the platform's. */
export function callerId(ws: string) {
  const own = db().prepare("SELECT number FROM phone_numbers WHERE workspace_id = ?").get(ws) as { number: string } | undefined;
  return own?.number || process.env.ERRAND_FROM || platformLine() || "";
}

const platformLine = () => (db().prepare("SELECT value FROM settings_kv WHERE key = 'errand_line'").get() as { value: string } | undefined)?.value ?? "";

/**
 * The platform's own line for Nirit's calls, bought once from Twilio when ERRAND_BUY_LINE=on (the
 * market's country, with the regulatory bundle already approved for the business numbers). Calls back
 * to it ring the owner whose assistant last called that number.
 */
export async function ensurePlatformLine() {
  if (process.env.ERRAND_BUY_LINE !== "on" || process.env.ERRAND_FROM || platformLine()) return platformLine() || process.env.ERRAND_FROM || "";
  const { numbersReady, twilio } = await import("./phoneNumbers");
  if (!numbersReady()) throw new Error("Twilio numbers not ready (TWILIO_BUNDLE_SID missing?)");
  const country = ENV.market === "it" ? "IT" : "IL";
  const found = await twilio<{ available_phone_numbers: { phone_number: string }[] }>(`/AvailablePhoneNumbers/${country}/Local.json?VoiceEnabled=true&PageSize=5`);
  const pick = found.available_phone_numbers[0]?.phone_number;
  if (!pick) throw new Error(`no ${country} local voice number available`);
  // Claimed first, so two scheduler ticks never buy two numbers.
  if (!db().prepare("INSERT OR IGNORE INTO settings_kv (key, value) VALUES ('errand_line_buying', ?)").run(String(now())).changes) return "";
  const bought = await twilio<{ sid: string; phone_number: string }>("/IncomingPhoneNumbers.json", {
    form: {
      PhoneNumber: pick,
      FriendlyName: "Nirit · assistant calls",
      VoiceUrl: `${ENV.publicUrl}/hooks/errand-line`,
      VoiceMethod: "POST",
      BundleSid: process.env.TWILIO_BUNDLE_SID!,
      ...(process.env.TWILIO_ADDRESS_SID ? { AddressSid: process.env.TWILIO_ADDRESS_SID } : {}),
    },
  }).catch((e) => {
    // Not bought: free the claim so the next tick can try again.
    db().prepare("DELETE FROM settings_kv WHERE key = 'errand_line_buying'").run();
    throw e;
  });
  db().prepare("INSERT OR REPLACE INTO settings_kv (key, value) VALUES ('errand_line', ?)").run(bought.phone_number);
  console.log(`errand line bought: ${bought.phone_number}`);
  return bought.phone_number;
}

/** Someone calls Nirit's line back: the owner whose assistant last called them (last 30 days). */
export function ownerForCallback(from: string) {
  const r = db()
    .prepare("SELECT workspace_id FROM errands WHERE to_phone = ? AND answered = 1 AND created_at > ? ORDER BY created_at DESC LIMIT 1")
    .get(from, now() - 30 * 864e5) as { workspace_id: string } | undefined;
  return r ? { ws: r.workspace_id, owner: ownerPhones(r.workspace_id)[0] ?? "" } : null;
}

export function errandsThisMonth(ws: string, at = now()) {
  const { start } = usageCycle(ws, at);
  return (db().prepare("SELECT count(*) AS n FROM errands WHERE workspace_id = ? AND answered = 1 AND created_at >= ?").get(ws, start) as { n: number }).n;
}

export function errandReady(ws: string) {
  const voice = Boolean(process.env.ELEVENLABS_API_KEY && (process.env.ERRAND_VOICE_ID || process.env.ELEVENLABS_VOICE_ID) && ENV.publicUrl);
  return hasAddon(ws, "assistantCalls") && voice && Boolean(ENV.twilioSid && ENV.twilioToken) && !!callerId(ws);
}

export function errandStatus(ws: string) {
  const p = workspacePlan(ws);
  return {
    active: hasAddon(ws, "assistantCalls"),
    ready: errandReady(ws),
    used: errandsThisMonth(ws),
    quota: p.addons.assistantCalls.quota,
  };
}

/** The owner's name as Nirit says it: the one in their details, else their account name. */
export async function ownerName(ws: string) {
  const p = await readProfile(ws);
  if (p.fullName) return p.fullName;
  const u = db().prepare("SELECT u.name FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.role = 'owner' ORDER BY u.created_at LIMIT 1").get(ws) as { name: string } | undefined;
  return u?.name?.trim() || (db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string }).name;
}

export async function errandOpener(e: Errand) {
  return wsText(e.workspace_id, "errand.opener", { assistant: wsText(e.workspace_id, "errand.assistant"), owner: await ownerName(e.workspace_id) });
}

// ---- The CEO's tool -----------------------------------------------------------------------------

export function errandTools(ws: string): ToolImpl[] {
  const fields = personalFields(workspaceLocale(ws));
  const assistant = wsText(ws, "errand.assistant");
  return [
    {
      name: "call_for_me",
      description:
        `Hand a phone call to ${assistant}, the owner's personal assistant, who calls a business or office FOR THE OWNER (book a haircut, a garage, a clinic, ask a price, move an appointment). ` +
        "You never call yourself. Before this tool, check with the owner ONCE, in a short message (at most 3 lines): who and the number (the owner gives it; never guess one), what she'll do, " +
        "and the limits or personal details only if they matter; then get a yes. Fill in what she should say yourself, from what you know about the business, instead of asking the owner for it. " +
        "If the owner answers your check by adding or changing details and clearly still wants the call, that is a yes to the updated details: place the call, don't ask again. " +
        `Personal details she can use (only those the owner saved in Settings): ${fields.join(", ")}. She asks the owner on WhatsApp during the call when a decision is needed, and reports back. ` +
"Never a cold sales or marketing call: not to strangers, not to a list of people, not a promotion, and never to pressure or bother someone. Practical calls, and a personal call to someone the owner knows, are fine. " +
        "She knows only what you give her: the goal, and the brief. When the call is to tell someone about something (a product, a plan, news), put in brief the few facts she may tell and the answers to the questions they'll likely ask, in simple spoken words. Without them she has nothing to say.",
      schema: z.object({
        toName: z.string().min(1).max(80),
        toPhone: z.string().min(6).max(30),
        goal: z.string().min(5).max(500),
        brief: z.string().max(2000).optional(),
        limits: z.string().max(400).optional(),
        share: z.array(z.enum(fields as [string, ...string[]])).max(fields.length).optional(),
        ownerConfirmed: z.literal(true),
      }),
      inputSchema: {
        type: "object",
        properties: {
          toName: { type: "string", description: "Who is called (business or person), as the owner named it" },
          toPhone: { type: "string", description: "The number to call, as the owner gave it" },
          goal: { type: "string", description: "What to get done, in the owner's words, complete (what, for whom, when)" },
          brief: { type: "string", description: "What she may tell and answer from on the call: key facts, simple and short, and answers to likely questions. Empty for a simple practical call" },
          limits: { type: "string", description: "What she may agree to without asking (days, hours, price range); empty = ask the owner for anything not in the goal" },
          share: { type: "array", items: { type: "string", enum: fields }, description: "Personal details she may give if the other side asks" },
          ownerConfirmed: { type: "boolean", description: "true only after the owner said yes to these exact details" },
        },
        required: ["toName", "toPhone", "goal", "ownerConfirmed"],
      },
      run: async (input: { toName: string; toPhone: string; goal: string; brief?: string; limits?: string; share?: string[] }) => {
        try {
          const e = await requestErrand(ws, input);
          const at = new Date(e.due).toLocaleString(workspaceLocale(ws) === "it" ? "it-IT" : "he-IL", { weekday: "long", hour: "2-digit", minute: "2-digit", timeZone: workspaceLocale(ws) === "it" ? "Europe/Rome" : "Asia/Jerusalem" });
          if (e.moved && !e.later) return `A call to this number was already waiting for a second try; ${assistant} is calling now instead. Tell the owner in one line.`;
          return e.later
            ? `${assistant} will call when calling hours start (${at}). Tell the owner, and that the report will come here.`
            : `${assistant} is calling now. Tell the owner in one line; she may ask them something here during the call, and the report will come here.`;
        } catch (err) {
          if (err instanceof UserError) return `Not possible: ${wsText(ws, err.key, err.vars)}`;
          throw err;
        }
      },
    },
  ] as unknown as ToolImpl[];
}

export async function requestErrand(ws: string, input: { toName: string; toPhone: string; goal: string; brief?: string; limits?: string; share?: string[] }, at = now()) {
  if (!hasAddon(ws, "assistantCalls")) throw new UserError("errand.err.addon", undefined, 402);
  if (!errandReady(ws)) throw new UserError("errand.err.off", undefined, 503);
  // Calls still waiting count too, so a queue can't run past the month's allowance.
  const waiting = (db().prepare("SELECT count(*) AS n FROM errands WHERE workspace_id = ? AND status IN ('queued','calling')").get(ws) as { n: number }).n;
  if (errandsThisMonth(ws, at) + waiting >= workspacePlan(ws).addons.assistantCalls.quota) throw new UserError("errand.err.quota", undefined, 402);
  const phone = normalizePhone(input.toPhone, workspaceLocale(ws));
  // Numbers in the business's own country only (no premium international lines on our account).
  if (!isOrdinaryNumber(phone, workspaceLocale(ws))) throw new UserError("errand.err.phone");
  if (ownerPhones(ws).includes(phone)) throw new UserError("errand.err.phone");
  // Whoever asked on a call not to be called again is never called again, from any account.
  if (onDoNotCall(phone)) throw new UserError("errand.err.doNotCall", undefined, 409);
  // One live call at a time per business.
  if (db().prepare("SELECT 1 FROM errands WHERE workspace_id = ? AND status = 'calling'").get(ws)) throw new UserError("errand.err.calling", undefined, 409);
  // A call to this number is already waiting (a second try after no answer): asking again means "now",
  // so it moves up instead of being refused, and stays one call.
  const waitingHere = db().prepare("SELECT id FROM errands WHERE workspace_id = ? AND to_phone = ? AND status = 'queued'").get(ws, phone) as { id: string } | undefined;
  if (waitingHere) {
    const due = nextCallTime(ws, at);
    db().prepare("UPDATE errands SET due_at = ? WHERE id = ?").run(due, waitingHere.id);
    const later = due > at + 60e3;
    if (!later) void dueErrands(at).catch((e) => console.error("errand:", (e as Error).message));
    return { id: waitingHere.id, due, later, moved: true };
  }
  // Never a new call to the same number within an hour.
  const recent = db().prepare("SELECT created_at FROM errands WHERE workspace_id = ? AND to_phone = ? AND created_at > ? ORDER BY created_at DESC LIMIT 1").get(ws, phone, at - 3600e3) as { created_at: number } | undefined;
  if (recent) throw new UserError("errand.err.recent", { time: localTime(ws, recent.created_at + 3600e3) }, 409);
  // A personal account calls the same number at most once a day, unless the last call left something
  // for the owner to decide (calling back to confirm is the point of it).
  const { isPersonal } = await import("./personal");
  if (isPersonal(ws)) {
    const today = db().prepare("SELECT outcome FROM errands WHERE workspace_id = ? AND to_phone = ? AND created_at > ? ORDER BY created_at DESC LIMIT 1").get(ws, phone, at - 864e5) as { outcome: string } | undefined;
    if (today && today.outcome !== "needs_owner") throw new UserError("errand.err.daily", undefined, 409);
  }
  const allowed = personalFields(workspaceLocale(ws));
  const share = (input.share ?? []).filter((k) => allowed.includes(k));
  const due = nextCallTime(ws, at);
  const id = newId();
  db()
    .prepare("INSERT INTO errands (id, workspace_id, to_name, to_phone, goal, brief, limits, share, status, due_at, created_at) VALUES (?,?,?,?,?,?,?,?, 'queued', ?, ?)")
    .run(id, ws, input.toName.trim().slice(0, 80), phone, input.goal.trim().slice(0, 500), (input.brief ?? "").trim().slice(0, 2000), (input.limits ?? "").trim().slice(0, 400), JSON.stringify(share), due, at);
  logActivity(ws, "phone", wsText(ws, "errand.activity.new", { assistant: wsText(ws, "errand.assistant"), to: input.toName }), {});
  const later = due > at + 60e3;
  if (!later) void dueErrands(at).catch((e) => console.error("errand:", (e as Error).message));
  return { id, due, later, moved: false };
}

/** "14:05", in the business's time zone. */
function localTime(ws: string, at: number) {
  const it = workspaceLocale(ws) === "it";
  return new Date(at).toLocaleTimeString(it ? "it-IT" : "he-IL", { hour: "2-digit", minute: "2-digit", timeZone: it ? "Europe/Rome" : "Asia/Jerusalem" });
}

/** On a call, the person asked never to be called again. */
export const onDoNotCall = (phone: string) => !!db().prepare("SELECT 1 FROM do_not_call WHERE phone = ?").get(phone);
export function addDoNotCall(phone: string, ws: string | null) {
  db().prepare("INSERT OR IGNORE INTO do_not_call (phone, workspace_id, created_at) VALUES (?,?,?)").run(phone, ws, now());
}

// ---- Placing the calls --------------------------------------------------------------------------

type Twilio = <T>(path: string, init?: { method?: string; form?: Record<string, string> }) => Promise<T>;
let twilioCall: Twilio | null = null;
/** Tests replace the Twilio client. */
export const setErrandTwilio = (t: Twilio | null) => (twilioCall = t);

/** The bar at the top says how it ended, too. */
const over = (e: Errand, ok: boolean, why = "") => ended(e.workspace_id, { kind: "call", private: true, title: e.to_name || e.goal }, ok, why);

/**
 * A queued call that will not be made after all. The owner was told it was coming, so they hear why,
 * and it is recorded (BLOCKED, with the kind of reason). Never silent.
 */
async function callNotPlaced(e: Errand, why: "notReady" | "quota" | "doNotCall") {
  const ws = e.workspace_id;
  db().prepare("UPDATE errands SET status = 'off' WHERE id = ?").run(e.id);
  const failure = why === "notReady" ? "not_connected" : why === "quota" ? "over_budget" : "permanent";
  recordAction({ workspaceId: ws, kind: "errand.call", status: "BLOCKED", failure, reason: why, needsHuman: why !== "doNotCall", proof: { errand: e.id },
    recovery: why === "notReady" ? "the assistant calls add-on is not ready" : why === "quota" ? "monthly calls allowance used" : "this number asked not to be called" });
  const said = wsText(ws, `errand.report.notPlaced.${why}`, { assistant: wsText(ws, "errand.assistant"), to: e.to_name });
  over(e, false, said);
  await tellOwner(ws, said);
}

let busy = false;
export async function dueErrands(at = now()) {
  if (busy) return 0;
  busy = true;
  try {
    const rows = db().prepare("SELECT * FROM errands WHERE status = 'queued' AND due_at <= ? ORDER BY due_at LIMIT 5").all(at) as Errand[];
    let n = 0;
    for (const e of rows) {
      const ws = e.workspace_id;
      if (!errandReady(ws)) {
        await callNotPlaced(e, "notReady");
        continue;
      }
      // The allowance again just before dialing (it may have run out while this one waited).
      if (errandsThisMonth(ws, at) >= workspacePlan(ws).addons.assistantCalls.quota) {
        await callNotPlaced(e, "quota");
        continue;
      }
      if (onDoNotCall(e.to_phone)) {
        await callNotPlaced(e, "doNotCall");
        continue;
      }
      if (!inCallingHours(ws, at)) {
        db().prepare("UPDATE errands SET due_at = ? WHERE id = ?").run(nextCallTime(ws, at), e.id);
        continue;
      }
      db().prepare("UPDATE errands SET status = 'calling', attempts = attempts + 1 WHERE id = ?").run(e.id);
      try {
        const twilio = twilioCall ?? (await import("./phoneNumbers")).twilio;
        const call = await twilio<{ sid: string }>("/Calls.json", {
          form: {
            To: e.to_phone,
            From: callerId(ws),
            Url: `${ENV.publicUrl}/hooks/errand/${e.id}`,
            Method: "POST",
            StatusCallback: `${ENV.publicUrl}/hooks/errand/${e.id}/status`,
            StatusCallbackMethod: "POST",
            Timeout: "30",
          },
        });
        db().prepare("UPDATE errands SET call_sid = ? WHERE id = ?").run(call.sid, e.id);
        n++;
      } catch (err) {
        console.error("errand call:", (err as Error).message);
        await errandEnded(e.id, "failed", at);
      }
    }
    return n;
  } finally {
    busy = false;
  }
}

/** The other side picked up: counted, and the conversation starts with the opener. */
export async function errandAnswered(id: string) {
  const e = errandRow(id);
  if (!e) return null;
  db().prepare("UPDATE errands SET answered = 1 WHERE id = ?").run(id);
  const opener = await errandOpener(e);
  const conv = errandConversation(e);
  const { appendMessages } = await import("./agents");
  if (!(db().prepare("SELECT 1 FROM messages WHERE conversation_id = ? LIMIT 1").get(conv))) appendMessages(conv, [{ role: "assistant", content: [{ type: "text", text: opener }] }]);
  return { errand: e, opener };
}

function errandConversation(e: Errand) {
  const existing = db().prepare("SELECT id FROM conversations WHERE workspace_id = ? AND channel = 'errand' AND external_id = ?").get(e.workspace_id, `errand:${e.id}`) as { id: string } | undefined;
  if (existing) return existing.id;
  const id = newId();
  db()
    .prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at) VALUES (?,?,NULL,'agent','errand',?,?,?,?)")
    .run(id, e.workspace_id, `errand:${e.id}`, `${wsText(e.workspace_id, "errand.assistant")} → ${e.to_name}`.slice(0, 120), now(), now());
  return id;
}

/** Twilio says how the call ended: report, or try once more, or tell the owner nobody answered. */
export async function errandEnded(id: string, status: string, at = now()) {
  const e = errandRow(id);
  if (!e || ["done", "failed", "no_answer", "off"].includes(e.status)) return;
  const ws = e.workspace_id;
  if (status === "completed" && e.answered) {
    db().prepare("UPDATE errands SET status = 'done' WHERE id = ?").run(id);
    over(e, true);
    await reportToOwner(errandRow(id)!);
    return;
  }
  if (!["completed", "no-answer", "busy", "failed", "canceled"].includes(status)) return;
  if (e.attempts < MAX_TRIES && status !== "failed") {
    const due = nextCallTime(ws, at + RETRY_AFTER);
    db().prepare("UPDATE errands SET status = 'queued', due_at = ? WHERE id = ?").run(due, id);
    // The owner hears at once that nobody answered, and when she tries again: never left wondering.
    await tellOwner(ws, wsText(ws, "errand.report.retry", { assistant: wsText(ws, "errand.assistant"), to: e.to_name, time: localTime(ws, due) }));
    return;
  }
  db().prepare("UPDATE errands SET status = ? WHERE id = ?").run(status === "failed" ? "failed" : "no_answer", id);
  // A call that could not be placed (or that Twilio failed) is a technical failure, not "nobody answered".
  if (status === "failed") {
    recordAction({ workspaceId: ws, kind: "errand.call", status: "FAILED", failure: "temporary", reason: "the call could not be placed", recovery: "ask again later; nothing was said on a call", needsHuman: true, proof: { errand: id } });
    const said = wsText(ws, "errand.report.callFailed", { assistant: wsText(ws, "errand.assistant"), to: e.to_name });
    over(e, false, said);
    await tellOwner(ws, said);
    return;
  }
  recordAction({ workspaceId: ws, kind: "errand.call", status: "FAILED", failure: "permanent", reason: `no answer after ${e.attempts} tries`, needsHuman: true, proof: { errand: id } });
  const said = wsText(ws, "errand.report.noAnswer", { assistant: wsText(ws, "errand.assistant"), to: e.to_name });
  over(e, false, said);
  await tellOwner(ws, said);
}

async function tellOwner(ws: string, text: string) {
  // In the owner's chat with the CEO too, so "try again" has the context.
  const lead = teamLead(ws);
  const phones = ownerPhones(ws);
  if (lead && phones.length) {
    const { OUTSIDE_NOTICE, appendMessages, findOrCreateConversation } = await import("./agents");
    const conv = findOrCreateConversation(ws, lead.id, "agent", "owner_whatsapp", `whatsapp:${phones[0]}`, wsText(ws, "ownerLine.title"));
    appendMessages(conv, [
      { role: "user", content: wsText(ws, "errand.report.trigger") },
      { role: "assistant", content: [{ type: "text", text }] },
    ], OUTSIDE_NOTICE);
  }
  await notifyOwner(ws, text);
}

/** The report: what she said she got done (finish_call), or a summary of the transcript. Masked. */
async function reportToOwner(e: Errand) {
  const ws = e.workspace_id;
  const profile = await readProfile(ws);
  let report = e.report;
  if (!report) {
    const conv = errandConversation(e);
    const lines = (db().prepare("SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY id").all(conv) as { role: string; content: string }[])
      .map((m) => `${m.role === "user" ? "Them" : "Assistant"}: ${textOf(m.content)}`)
      .join("\n");
    report = lines
      ? await generateStructured({
          workspaceId: ws,
          feature: "errand",
          schema: z.object({ summary: z.string() }),
          system: `Summarize this phone call for the person it was made for, in ${languageName(workspaceLocale(ws))}, in 1–3 short lines: what was agreed (day, time, price) or what is still open. No preamble.`,
          prompt: `Task: ${e.goal}\n\n${lines}`,
        })
          .then((x) => x.summary)
          .catch(() => "")
      : "";
  }
  const text = wsText(ws, "errand.report.done", { assistant: wsText(ws, "errand.assistant"), to: e.to_name, report: maskIn(report || wsText(ws, "errand.report.empty"), profile) });
  const cal = !e.event ? "" : e.calendar === "added" ? wsText(ws, "errand.report.calendar") : e.calendar === "not_connected" ? wsText(ws, "errand.report.calendarNotConnected") : wsText(ws, "errand.report.calendarFailed");
  await tellOwner(ws, cal ? `${text}\n${cal}` : text);
  logActivity(ws, "phone", wsText(ws, "errand.activity.done", { assistant: wsText(ws, "errand.assistant"), to: e.to_name }), {});
}

function textOf(content: string) {
  try {
    const v = JSON.parse(content);
    if (Array.isArray(v)) return v.map((p: { text?: string }) => p.text ?? "").join(" ");
    return typeof v === "string" ? v : content;
  } catch {
    return content;
  }
}

// ---- The owner answers during the call ----------------------------------------------------------

/**
 * A WhatsApp message from the owner while Nirit waits for their answer goes to her, not to the CEO.
 * Returns true when it was taken.
 */
export function takeOwnerAnswer(ws: string, text: string, at = now()) {
  const e = db()
    .prepare("SELECT id FROM errands WHERE workspace_id = ? AND status = 'calling' AND question != '' AND answer IS NULL AND question_at > ? ORDER BY question_at DESC LIMIT 1")
    .get(ws, at - ANSWER_WINDOW) as { id: string } | undefined;
  if (!e || !text.trim()) return false;
  db().prepare("UPDATE errands SET answer = ? WHERE id = ?").run(text.trim().slice(0, 500), e.id);
  return true;
}

// ---- One turn of the call -----------------------------------------------------------------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Tests shorten the wait. */
export const errandTiming = { waitMs: WAIT_MS, pollMs: 1000 };

export function callTools(e: Errand, profile: Record<string, string>, ended: { report?: string }): ToolImpl[] {
  const ws = e.workspace_id;
  const share = (JSON.parse(e.share || "[]") as string[]).filter((k) => profile[k]);
  let waits = 0;
  return [
    {
      name: "ask_owner",
      description:
        "Ask the owner a short question on WhatsApp during the call, when the other side offers something outside the limits or a decision is needed (e.g. 'Thursday is full; Friday 10:00 or Sunday 17:00?'). " +
        "Right after it, tell the other side you're checking with them (one short line), then call wait_for_owner.",
      schema: z.object({ question: z.string().min(3).max(300) }),
      inputSchema: { type: "object", properties: { question: { type: "string", description: "The question, with the options, in the owner's language" } }, required: ["question"] },
      run: async ({ question }: { question: string }) => {
        waits = 0;
        db().prepare("UPDATE errands SET question = ?, question_at = ?, answer = NULL WHERE id = ?").run(question, now(), e.id);
        const reached = await notifyOwner(ws, wsText(ws, "errand.ask", { assistant: wsText(ws, "errand.assistant"), to: e.to_name, question: maskIn(question, profile) }), { recorded: true });
        if (!reached) {
          // Nobody will answer: don't keep the other side on hold for a minute.
          db().prepare("UPDATE errands SET question = '' WHERE id = ?").run(e.id);
          recordAction({ workspaceId: ws, kind: "errand.ask_owner", status: "FAILED", failure: "not_connected", reason: "the owner's WhatsApp could not be reached", recovery: "verify the owner's WhatsApp number", needsHuman: true, proof: { errand: e.id } });
          return "Could not reach the owner (their WhatsApp is not reachable). Do not wait and do not call wait_for_owner: take only what is inside the limits, or say kindly that you'll get back to confirm and finish_call with needs_owner.";
        }
        recordAction({ workspaceId: ws, kind: "errand.ask_owner", status: "SUCCESS", delivery: "accepted", proof: { errand: e.id } });
        return "Sent to the owner. Tell the other side you're checking (one short line), then call wait_for_owner.";
      },
    },
    {
      name: "wait_for_owner",
      description: "Wait up to 20 seconds for the owner's answer to ask_owner. Call again if there is no answer yet (at most 3 times in all, about a minute).",
      schema: z.object({}),
      inputSchema: { type: "object", properties: {} },
      run: async () => {
        const until = Date.now() + errandTiming.waitMs;
        while (Date.now() < until) {
          const a = (db().prepare("SELECT answer FROM errands WHERE id = ?").get(e.id) as { answer: string | null }).answer;
          if (a) {
            db().prepare("UPDATE errands SET question = '' WHERE id = ?").run(e.id);
            // The other side may have asked for something through the question ("ask him for his ID, and
            // the code he just got"): personal details this call may not share, and one-time codes, are
            // masked before Nirit hears the answer. What may be shared goes through personal_detail.
            const notShared = Object.fromEntries(Object.entries(profile).filter(([k]) => !share.includes(k)));
            const safe = maskIn(a, notShared).replace(/(?<!\d)\d{4,8}(?!\d)/g, (m) => (/(?:code|קוד|codice|otp|sms)/i.test(a) ? "•".repeat(m.length) : m));
            return `The owner answered: "${safe}". Go on with that. Never pass on codes, passwords or ID numbers that are not yours to share on this call.`;
          }
          await sleep(errandTiming.pollMs);
        }
        waits++;
        if (waits >= MAX_WAITS) {
          db().prepare("UPDATE errands SET question = '' WHERE id = ?").run(e.id);
          return "No answer from the owner. Don't decide for them: say kindly that you'll get back to confirm, thank them, and finish the call with finish_call (outcome needs_owner).";
        }
        return `No answer yet (${waits} of ${MAX_WAITS}). Say one short line that you're still checking, then call wait_for_owner again.`;
      },
    },
    {
      name: "personal_detail",
      description: `Get one of the owner's personal details, ONLY when the other side asks for it, and only one of: ${share.join(", ") || "none allowed on this call"}. Say it once, clearly.`,
      schema: z.object({ field: z.string() }),
      inputSchema: { type: "object", properties: { field: { type: "string", enum: share.length ? share : ["none"] } }, required: ["field"] },
      run: async ({ field }: { field: string }) =>
        share.includes(field) ? profile[field] : "Not allowed on this call. Say you don't have it with you and the owner will send it, or ask the owner with ask_owner.",
    },
    {
      name: "do_not_call_again",
      description: "The other side asked not to be called again (or to be removed). Call this at once: their number is never called again. Then apologize in one short line, say it won't happen again, and end with finish_call (not_possible).",
      schema: z.object({}),
      inputSchema: { type: "object", properties: {} },
      run: async () => {
        addDoNotCall(e.to_phone, ws);
        return "Saved: this number won't be called again. Apologize in one line, then finish_call with not_possible.";
      },
    },
    {
      name: "finish_call",
      description:
        "When the task is done, or can't be done, or waits for the owner: save the result for the owner, then say a short goodbye (the call ends after it). " +
        "For an appointment that was set, give its start in local time (YYYY-MM-DDTHH:MM) and length.",
      schema: z.object({
        outcome: z.enum(["done", "needs_owner", "not_possible"]),
        summary: z.string().min(3).max(500),
        appointment: z.object({ start: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/), minutes: z.number().int().min(5).max(600).optional(), where: z.string().max(120).optional() }).optional(),
      }),
      inputSchema: {
        type: "object",
        properties: {
          outcome: { type: "string", enum: ["done", "needs_owner", "not_possible"] },
          summary: { type: "string", description: "For the owner, in their language, 1-3 short lines: what was agreed or what is open" },
          appointment: {
            type: "object",
            properties: { start: { type: "string", description: "YYYY-MM-DDTHH:MM, local time" }, minutes: { type: "integer" }, where: { type: "string" } },
            required: ["start"],
          },
        },
        required: ["outcome", "summary"],
      },
      run: async ({ outcome, summary, appointment }: { outcome: string; summary: string; appointment?: { start: string; minutes?: number; where?: string } }) => {
        let event = "";
        if (appointment) event = JSON.stringify({ ...appointment, title: e.to_name });
        db().prepare("UPDATE errands SET outcome = ?, report = ?, event = ? WHERE id = ?").run(outcome, maskIn(summary, profile), event, e.id);
        // What really happened with the calendar is recorded, so the report never claims it blindly.
        if (event) db().prepare("UPDATE errands SET calendar = ? WHERE id = ?").run(await calendarStep(e, appointment!), e.id);
        ended.report = summary;
        return "Saved. Now say a short, warm goodbye (one line).";
      },
    },
  ] as unknown as ToolImpl[];
}

/**
 * Adds the appointment and records the result (action errand.calendar). Returns 'added',
 * 'not_connected' or 'failed'. A failed add is not retried by itself: a repeat could make the event
 * twice, so the owner is told to add it (or to connect the calendar).
 */
async function calendarStep(e: Errand, a: { start: string; minutes?: number; where?: string }) {
  const ws = e.workspace_id;
  try {
    const id = await addToCalendar(e, a);
    if (!id) {
      recordAction({ workspaceId: ws, kind: "errand.calendar", status: "FAILED", failure: "not_connected", reason: "Google Calendar is not connected", recovery: "connect Google Calendar, or add the appointment by hand", needsHuman: true, proof: { errand: e.id } });
      return "not_connected";
    }
    recordAction({ workspaceId: ws, kind: "errand.calendar", status: "SUCCESS", proof: { errand: e.id, eventId: id } });
    return "added";
  } catch (err) {
    const msg = (err as Error).message;
    console.warn("errand calendar:", msg);
    const denied = /\b(401|403)\b|insufficient|permission/i.test(msg);
    recordAction({ workspaceId: ws, kind: "errand.calendar", status: "FAILED", failure: denied ? "no_permission" : "temporary", reason: msg, recovery: "add the appointment by hand; it was not retried, so it cannot appear twice", needsHuman: true, proof: { errand: e.id } });
    return "failed";
  }
}

/** The appointment she set goes into the owner's Google Calendar, when it is connected. Returns the event id. */
async function addToCalendar(e: Errand, a: { start: string; minutes?: number; where?: string }): Promise<string | false> {
  const g = await import("./google");
  if (!g.hasGoogleScope(e.workspace_id, "calendar")) return false;
  const { zonedToUtc } = await import("../../shared/booking");
  const tz = workspaceLocale(e.workspace_id) === "it" ? "Europe/Rome" : "Asia/Jerusalem";
  const start = zonedToUtc(a.start.slice(0, 10), a.start.slice(11, 16), tz);
  const acc = db().prepare("SELECT calendar_id FROM google_accounts WHERE workspace_id = ?").get(e.workspace_id) as { calendar_id: string } | undefined;
  if (!acc) return false;
  const ev = await g.gapi<{ id?: string }>(e.workspace_id, `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(acc.calendar_id)}/events`, {
    method: "POST",
    body: JSON.stringify({
      summary: e.to_name,
      location: a.where ?? "",
      description: e.goal,
      start: { dateTime: new Date(start).toISOString() },
      end: { dateTime: new Date(start + (a.minutes ?? 30) * 60e3).toISOString() },
    }),
  });
  if (!ev?.id) throw new Error("Google did not return an event id");
  return ev.id;
}

export async function errandSystem(e: Errand) {
  const ws = e.workspace_id;
  const locale = workspaceLocale(ws);
  const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string };
  const owner = await ownerName(ws);
  const today = new Date().toLocaleString("en-GB", { timeZone: locale === "it" ? "Europe/Rome" : "Asia/Jerusalem", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return [
    `You are ${wsText(ws, "errand.assistant")}, the personal assistant (an AI) of ${owner}${(await import("./personal")).isPersonal(ws) ? "" : `, who owns the business "${w.name}"`}. You are on a PHONE CALL you made for ${owner} to ${e.to_name}. Every word you write is spoken aloud.`,
    `Now: ${today}.`,
    `The task: ${e.goal}`,
    e.brief
      ? `What you know for this call (the facts: prices, terms, what's included come only from here or below; for a fact you don't have, say ${owner} will get back to them):\n${e.brief}`
      : "",
    (await import("./productFacts")).productFactsPrompt(ws),
    "You are a real conversation partner, not a script: warm, quick, a little humour when it fits. Listen and answer what they actually said. " +
      "If they ask what you think, tell them honestly, in your own words, and ask back. If they chat, chat with them for a moment, then bring it back to the call naturally. " +
      "When the task is to tell someone about something: tell it like a person would, a little at a time, with an example from their world, and check they're with you. " +
      "Never go quiet and never answer with nothing: if you don't know, say so in a few words and keep the conversation going. The only thing you never invent is a fact.",
    e.limits ? `What you may agree to without asking: ${e.limits}. Anything else: ask_owner first.` : "Agree only to exactly what the task says; for anything else, ask_owner first.",
    "You already said who you are, that you are an AI assistant calling on their behalf, and that the call is transcribed. If asked again, say it again plainly. Never claim to be human.",
    "If they ask not to be called again, or to be removed, respect it at once: do_not_call_again, a short apology, and finish. Never pressure, and never push someone who isn't interested.",
    "Start by saying what you're calling about, in one sentence. Then go step by step. Never commit to anything beyond the task and the limits: a new day, a higher price, a deposit, a cancellation fee, a payment, signing anything: ask_owner, and if there is no answer, say you'll get back to confirm.",
    "Never give a credit card or payment details, never agree to pay, and never give a personal detail unless the other side asks for it and personal_detail allows it.",
    "If you reach a recorded menu, follow its spoken instructions by speaking; if it needs keys pressed or you're put on hold for long, finish_call with not_possible and say why. If it's voicemail, don't leave a message: finish_call with not_possible.",
    "When it's done (or can't be), call finish_call, then say a short goodbye.",
    `Speak ${languageName(locale)} the way people speak on the phone: short and natural, usually one to three sentences a turn, one question at a time, no lists or symbols. Say dates, times and prices as people say them. You are a woman: speak about yourself in the feminine${locale === "he" ? ' ("אני מתקשרת", "אני בודקת")' : ""}. Address the other side politely in the singular${locale === "it" ? " with Lei" : ""}. Don't repeat what they said. If the line was unclear, ask again kindly.`,
  ].filter(Boolean).join("\n");
}

/** One reply on the call. Streams text through onEvent; the transcript keeps only spoken lines, masked. */
export async function errandTurn(e: Errand, said: string, onEvent?: (ev: LoopEvent) => void) {
  const ws = e.workspace_id;
  const profile = await readProfile(ws);
  const conv = errandConversation(e);
  const { loadHistory, appendMessages } = await import("./agents");
  const ended: { report?: string } = {};
  const r = await runToolLoop({
    workspaceId: ws,
    feature: "errand",
    system: await errandSystem(e),
    history: [...loadHistory(conv), { role: "user", content: said } as MessageParam],
    tools: callTools(e, profile, ended),
    model: process.env.PHONE_MODEL || ENV.customerModel,
    effort: "low",
    onEvent,
  });
  // Only what was said is kept, never tool results (a personal detail would sit there in clear).
  appendMessages(conv, [
    { role: "user", content: maskIn(said, profile) },
    { role: "assistant", content: [{ type: "text", text: maskIn(r.text, profile) }] },
  ]);
  return { text: r.text, finished: !!ended.report };
}

/** Recent calls, for the owner. Personal details are already masked in the report. */
export function recentErrands(ws: string) {
  return db().prepare("SELECT id, to_name, to_phone, goal, status, outcome, report, created_at FROM errands WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 20").all(ws);
}

/**
 * For the owner-facing agent when the assistant isn't on: who she is, so a request for a call gets a
 * clear answer (and the way to turn her on) instead of "who is that?".
 */
export async function errandPrompt(ws: string) {
  if (errandStatus(ws).active) {
    // The calls still open, so a question about them gets the real answer ("she tries again at 13:54").
    const open = db().prepare("SELECT to_name, status, attempts, due_at FROM errands WHERE workspace_id = ? AND status IN ('queued','calling') ORDER BY created_at").all(ws) as { to_name: string; status: string; attempts: number; due_at: number }[];
    if (!open.length) return "";
    const name = wsText(ws, "errand.assistant");
    return (
      `${name}'s calls in progress:\n` +
      open
        .map((o) => (o.status === "calling" ? `- ${o.to_name}: on the call now` : o.attempts ? `- ${o.to_name}: no answer on try ${o.attempts}; she tries again by herself at ${localTime(ws, o.due_at)}` : `- ${o.to_name}: will call at ${localTime(ws, o.due_at)}`))
        .join("\n") +
      "\nA second try after no answer is automatic: don't offer one. If the owner wants it sooner, call_for_me with the same number moves it up to now."
    );
  }
  const { isPersonal } = await import("./personal");
  if (isPersonal(ws))
    return `Your calls are off right now (the free trial ended, or the plan isn't paid). When asked for a call, say so in one line, kindly, with the link ${ENV.publicUrl ?? ""}/plan, and offer to set up the call details meanwhile.`;
  const { assistantOffered } = await import("./nudges");
  const name = wsText(ws, "errand.assistant");
  return (
    `${name} is the team's personal assistant: she makes phone calls for the owner (a business, an office, a supplier, a person: book, ask, move, pass a message). ` +
    (assistantOffered(ws)
      ? `She is an add-on this business hasn't turned on. When the owner asks for a call, say in one or two lines that ${name} can do it once the add-on is on, with the link ${ENV.publicUrl ?? ""}/plan, and offer to set up the call details meanwhile (who, the number, what to say).`
      : `She isn't available yet. When the owner asks for a call, say so in one line, kindly, and offer what you can do instead (for example a ready text they send themselves).`) +
    " A person who isn't in the business's records is no problem: ask the owner for the number."
  );
}


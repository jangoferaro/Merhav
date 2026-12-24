import { z } from "zod";
import type { ToolImpl } from "../llm";
import { db, now, logActivity } from "../db";
import { ENV } from "../env";
import { workspaceLocale, wsText } from "../locale";
import { localeInfo } from "../../shared/locale";
import { soldIn } from "../../shared/addons";
import { sellable } from "./addons";
import { getSiteContent } from "./site";
import { givenLine } from "./given";

/**
 * The CEO moves a new business forward without nagging. First she asks what the owner needs (more
 * customers, answers to customers, appointments, a personal assistant on the phone, content), then,
 * a few days apart, she offers one step at a time that serves those needs, each once. She stops
 * when customers come in (the morning brief takes over), when the owner doesn't answer twice in a
 * row, or when there is nothing left worth offering.
 */

export const NEEDS = ["customers", "answering", "booking", "assistant", "content"] as const;
export type Need = (typeof NEEDS)[number];

const DAY = 864e5;
/** Days to wait before each nudge: the first the day after sign-up, then wider apart. */
const GAPS = [1, 2, 3, 4, 7];

/** The personal assistant (calls for the owner) can actually be bought here: on sale in this market, and the phone voice set up. */
export function assistantOffered(ws: string) {
  const voice = Boolean(process.env.ELEVENLABS_API_KEY && (process.env.ERRAND_VOICE_ID || process.env.ELEVENLABS_VOICE_ID) && ENV.publicUrl);
  return sellable("assistantCalls") && soldIn("assistantCalls", workspaceLocale(ws)) && voice && Boolean(ENV.twilioSid && ENV.twilioToken);
}

/** The numbered list of needs in the question, without an assistant that can't be bought yet. */
export function needsOptions(ws: string) {
  return wsText(ws, assistantOffered(ws) ? "nudge.options" : "nudge.optionsNoAssistant");
}

export function ownerNeeds(ws: string): { needs: Need[]; note: string } {
  const r = db().prepare("SELECT owner_needs, owner_needs_note FROM workspaces WHERE id = ?").get(ws) as { owner_needs: string; owner_needs_note: string } | undefined;
  return { needs: (r?.owner_needs ?? "").split(",").filter((n): n is Need => (NEEDS as readonly string[]).includes(n)), note: r?.owner_needs_note ?? "" };
}

export function setOwnerNeeds(ws: string, needs: Need[], note = "") {
  db().prepare("UPDATE workspaces SET owner_needs = ?, owner_needs_note = ? WHERE id = ?").run([...new Set(needs)].join(","), note.slice(0, 500), ws);
}

/** For the owner-facing agent: what to focus on, or (once) to ask. */
export function needsPrompt(ws: string) {
  const { needs, note } = ownerNeeds(ws);
  if (needs.length || note)
    return (
      `What the owner needs from the team: ${needs.join(", ") || "see note"}${note ? ` (in their words: "${note}")` : ""}. ` +
      "Focus your help and suggestions on these; don't push what they don't need (for example appointments to a business that has none)."
    );
  return (
    "You don't know yet what the owner needs from the team. When it fits naturally (not in the middle of a task), ask once, briefly: " +
    `what matters most now — more customers and marketing, answering customers fast, appointments, ${assistantOffered(ws) ? "a personal assistant who makes phone calls for them, " : ""}or content. ` +
    "Save the answer with save_owner_needs."
  );
}

export function nudgeTools(ws: string): ToolImpl[] {
  const designed = !!getSiteContent(ws).design;
  return [
    {
      name: "save_owner_needs",
      description:
        "Save what the owner said they need from the team: customers (more customers, marketing, ads), answering (answering customers fast), booking (appointments), " +
        "assistant (a personal assistant who makes calls and errands for them), content (posts, page, blog). Keep their own words in note.",
      schema: z.object({ needs: z.array(z.enum(NEEDS)).max(5), note: z.string().max(500).optional() }),
      inputSchema: {
        type: "object",
        properties: { needs: { type: "array", items: { type: "string", enum: [...NEEDS] } }, note: { type: "string" } },
        required: ["needs"],
      },
      run: async ({ needs, note }: { needs: Need[]; note?: string }) => {
        setOwnerNeeds(ws, needs, note ?? "");
        return `Saved. Next, offer the one step that serves ${needs[0] ?? "them"} best, in one line.`;
      },
    },
    {
      name: "save_owner_channels",
      description:
        "Save where the business advertises and talks to customers today, in the owner's words (Instagram, Facebook, TikTok, Google, WhatsApp Status, flyers, word of mouth, nothing yet), and what they want to open.",
      schema: z.object({ note: z.string().min(2).max(500) }),
      inputSchema: { type: "object", properties: { note: { type: "string", description: "what they have and what they want, as they said it" } }, required: ["note"] },
      run: async ({ note }: { note: string }) => {
        db().prepare("UPDATE workspaces SET owner_channels = ? WHERE id = ?").run(note.trim().slice(0, 500), ws);
        return "Saved. If they want to open a channel, offer to start now, one small step at a time.";
      },
    },
    {
      name: "update_business_info",
      description: "Put what the owner tells you about the business (services, prices, that nobody pays or that it lives on donations, hours or that there are none fixed, area, contact, how to pay, policies) into the business profile the team answers customers from.",
      schema: z.object({ text: z.string().min(2).max(2000) }),
      inputSchema: { type: "object", properties: { text: { type: "string", description: "what the owner said, as they said it" } }, required: ["text"] },
      run: async ({ text }: { text: string }) => {
        const { tellBusiness } = await import("./profileTalk");
        const r = await tellBusiness(ws, text);
        // What it reads now goes back with the answer: the owner hears it, and can put it right.
        return r.now.length
          ? `Updated. The profile reads now: ${r.now.join(" | ")}. Say it back to them in a few words, so that they can put it right.`
          : "Nothing was changed: the profile says this already, or has no place for it. Do not tell them that it was updated.";
      },
    },
    {
      name: "publish_business_page",
      description: "Put the business's web page live (or take it down). Only after the owner said yes.",
      schema: z.object({ live: z.boolean(), ...(designed ? { anyway: z.boolean().optional(), phone: z.string().max(30).optional() } : {}) }),
      inputSchema: { type: "object", properties: { live: { type: "boolean" }, ...(designed ? { anyway: { type: "boolean", description: "only when the check found things worth correcting, the owner heard them, and still wants the page online now" }, phone: { type: "string", description: "only when the page has no number: the WhatsApp number the owner just gave for customers to write to. It is published on the page" } } : {}) }, required: ["live"] },
      run: async ({ live, anyway, phone }: { live: boolean; anyway?: boolean; phone?: string }) => {
        const { getSiteSettings, saveSiteSettings } = await import("./site");
        const { isDesigned, publishSite, reportText, setContact } = await import("./siteInspect");
        // Their own site, built from an empty file, is ready: going online is their own press, after they have seen it.
        const { nextPage, workshopOn } = await import("./atelier/store");
        if (live && workshopOn(ws) && nextPage(ws)?.status === "ready")
          return `Nothing was changed. The website our designer built for them is ready and waits for their own look: they put it online themselves, with one press, on the screen "${wsText(ws, "nav.site")}" (${ENV.publicUrl ?? ""}/site). The standard page is switched on there too, if that is what they want meanwhile.`;
        // A page our designer laid out (maybe a minute ago, in this same talk) is opened and tried first.
        if (live && isDesigned(ws)) {
          if (phone?.trim()) setContact(ws, phone);
          await publishSite(ws, { anyway }).done;
          if (!getSiteSettings(ws).enabled) return `The page is NOT online. It was opened and tried, and this was found. Tell the owner in plain words what is needed from them:\n${reportText(ws)}`;
        }
        const s = saveSiteSettings(ws, { enabled: live });
        return live ? `The page is live: ${ENV.publicUrl ?? ""}/p/${s.slug}` : "The page is off.";
      },
    },
  ] as unknown as ToolImpl[];
}

export function localHour(ws: string) {
  const tz = localeInfo(workspaceLocale(ws)).timeZone;
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }).format(new Date(now()))) % 24;
}

function sentNudges(ws: string) {
  return db().prepare("SELECT key, sent_at FROM owner_nudges WHERE workspace_id = ? ORDER BY sent_at").all(ws) as { key: string; sent_at: number }[];
}

/** Did the owner write to the team since this time? (Their own messages, not the team's triggers.) */
export function ownerWroteSince(ws: string, t: number) {
  return !!db()
    .prepare(
      "SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.workspace_id = ? AND c.channel IN ('owner_whatsapp','web') AND m.role = 'user' AND m.created_at > ? AND m.content NOT LIKE '\"(%' LIMIT 1"
    )
    .get(ws, t);
}

/** Records that the needs question went out (the welcome message asks it). */
export function markNudge(ws: string, key: string) {
  db().prepare("INSERT OR IGNORE INTO owner_nudges (workspace_id, key, sent_at) VALUES (?,?,?)").run(ws, key, now());
}

/** The next step worth offering, by what the owner needs; null when there is nothing left. */
export async function nextNudge(ws: string): Promise<{ key: string; vars: Record<string, string>; /** In other words than those of its key. */ says?: string } | null> {
  const done = new Set(sentNudges(ws).map((n) => n.key));
  const { needs, note } = ownerNeeds(ws);
  const known = needs.length > 0 || note !== "";
  if (!known) return done.has("needs2") ? null : { key: done.has("needs") ? "needs2" : "needs", vars: { options: needsOptions(ws) } };
  const unpaid = givenLine(ws) !== "";
  const want = (n: Need) => needs.includes(n) || !needs.length;
  const steps: { key: string; says?: string; when: () => Promise<boolean> | boolean; vars?: () => Promise<Record<string, string>> | Record<string, string> }[] = [
    {
      key: "profile",
      says: unpaid ? "profileFree" : undefined,
      when: async () => !!(await import("./profileTalk")).nextQuestion(ws, needs.includes("booking") ? [] : ["booking", "cancel"]),
      vars: async () => {
        const q = (await import("./profileTalk")).nextQuestion(ws, needs.includes("booking") ? [] : ["booking", "cancel"])!;
        return { question: q.token ? wsText(ws, "profile.ask.blank", { what: q.token }) : wsText(ws, `profile.ask.${q.key}` as never) };
      },
    },
    {
      key: "customers",
      // Where nobody pays, the next step is not money: it is that people hear of it.
      says: unpaid ? "reach" : undefined,
      when: async () => want("customers") && !(await import("./launch")).getLaunch(ws),
    },
    {
      key: "assistant",
      when: async () => needs.includes("assistant") && assistantOffered(ws) && !(await import("./errands")).errandStatus(ws).active,
      vars: () => ({ link: `${ENV.publicUrl ?? ""}/plan` }),
    },
    {
      // The site our designer can build for this business alone, once, and only when it could begin today.
      key: "siteNew",
      // In a free month it costs nothing and stays online with a plan: both in the same breath.
      says: (await import("./atelier/store")).freeUntil(ws) ? "siteMonth" : undefined,
      when: async () => (want("customers") || want("content")) && (await import("./atelier/team")).mayBegin(ws),
      vars: () => ({ link: `${ENV.publicUrl ?? ""}/site` }),
    },
    {
      key: "site",
      // Not while their new site is being made or waits for them.
      when: async () => (want("customers") || want("content")) && !(await import("./site")).getSiteSettings(ws).enabled && !(await import("./atelier/store")).nextPage(ws),
      vars: () => ({ link: `${ENV.publicUrl ?? ""}/site` }),
    },
  ];
  for (const s of steps) if (!done.has(s.key) && (await s.when())) return { key: s.key, says: s.says, vars: s.vars ? await s.vars() : {} };
  return null;
}

/** Called by the scheduler: at most one such message a day, a few days apart, only before customers come in. */
export async function dueNudges() {
  const { whatsappConfigured } = await import("../channels");
  if (!whatsappConfigured()) return 0;
  const { ownerOf, ownerPhones, teamLead, writeToOwner } = await import("./ownerline");
  const { hasCustomers } = await import("./launch");
  const { isPaused } = await import("./pause");
  const rows = db()
    .prepare("SELECT id, created_at FROM workspaces WHERE owner_whatsapp != '' AND morning_brief = 1 AND created_at > ?")
    .all(now() - 30 * DAY) as { id: string; created_at: number }[];
  let sent = 0;
  for (const { id, created_at } of rows) {
    const h = localHour(id);
    if (h < 10 || h >= 19) continue;
    if (!ownerPhones(id).some((p) => ownerOf(p) === id) || !teamLead(id) || hasCustomers(id) || isPaused(id)) continue;
    const past = sentNudges(id);
    const last = past.at(-1)?.sent_at ?? created_at;
    if (now() - last < (GAPS[Math.min(past.length, GAPS.length - 1)] ?? 7) * DAY - 2 * 3600e3) continue;
    if (past.length >= 6) continue;
    // Two messages in a row without an answer: she stops, until the owner writes again.
    if (past.length >= 2 && !ownerWroteSince(id, past[past.length - 2].sent_at)) continue;
    // Never on a day the owner already got the morning brief.
    if (db().prepare("SELECT 1 FROM briefs WHERE workspace_id = ? AND created_at > ?").get(id, now() - 20 * 3600e3)) continue;
    const next = await nextNudge(id).catch(() => null);
    if (!next) continue;
    const owner = db()
      .prepare("SELECT u.name FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.role = 'owner' ORDER BY u.created_at LIMIT 1")
      .get(id) as { name: string } | undefined;
    const text = wsText(id, `nudge.${next.says ?? next.key}` as never, { name: (owner?.name ?? "").split(" ")[0], ...next.vars }).replace("  ", " ");
    markNudge(id, next.key);
    // Our own words, kept in the owner's conversation: their short "yes" is an answer to them, and is acted on.
    if (await writeToOwner(id, next.key, text)) {
      logActivity(id, "nudge", text, { key: next.key });
      sent++;
    }
  }
  return sent;
}

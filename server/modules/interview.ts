import { z } from "zod";
import type { ToolImpl } from "../llm";
import { db, now, logActivity } from "../db";
import { workspaceLocale, wsText } from "../locale";
import { localeInfo } from "../../shared/locale";
import { UserError } from "../errors";
import { pageOnline, pagesOf, workshopOn } from "./atelier/store";
import { getSiteContent, saveSiteContent } from "./site";

/**
 * The page interview: four short questions the team asks the owner, in conversation (WhatsApp or the
 * dashboard chat), so the business page is written from the owner's own words. The answers are the
 * page's "brief"; once all four are in, the team offers to rewrite the page from them.
 */
export const QUESTIONS = ["story", "praise", "different", "detail"] as const;
export type Question = (typeof QUESTIONS)[number];

const ABOUT: Record<Question, string> = {
  story: "how it started and who is behind the business",
  praise: "what customers keep saying about them",
  different: "what they do differently from others in their field",
  detail: "a small detail only they have (a habit, an object, a corner, a name)",
};

export function missingAnswers(workspaceId: string): Question[] {
  const b = getSiteContent(workspaceId).brief;
  return QUESTIONS.filter((q) => !b[q].trim());
}

/** Added to the owner-facing agent's instructions while answers are missing. */
export function interviewPrompt(workspaceId: string) {
  const missing = missingAnswers(workspaceId);
  if (!missing.length) return "";
  return [
    "The business page is written from the owner's own words, and some answers are still missing:",
    ...missing.map((q) => `- ${q}: ${ABOUT[q]}`),
    "Only when your reply doesn't already ask the owner to do or answer something (one ask per message), add at the end ONE missing question, warmly and briefly, in your own words; a voice message is fine as an answer. Save every answer the owner gives with save_page_answer, keeping their words, and in the same reply ask the next missing question (one at a time, never all at once). Accept short answers; if an answer is vague, ask once for one concrete example. If the owner says not now, drop it until they bring it up. When all four are in, offer to rewrite the page from them and only after a yes call rewrite_site_page.",
  ].join("\n");
}

export function interviewTools(workspaceId: string): ToolImpl[] {
  return [
    {
      name: "save_page_answer",
      description: "Save the owner's answer to one of the page questions, in their own words (light cleanup only).",
      schema: z.object({ question: z.enum(QUESTIONS), answer: z.string().min(1).max(1000) }),
      inputSchema: {
        type: "object",
        properties: { question: { type: "string", enum: [...QUESTIONS] }, answer: { type: "string" } },
        required: ["question", "answer"],
      },
      run: async ({ question, answer }: { question: Question; answer: string }) => {
        const c = getSiteContent(workspaceId);
        saveSiteContent(workspaceId, { ...c, brief: { ...c.brief, [question]: answer.trim().slice(0, question === "story" ? 1000 : 600) } });
        const left = missingAnswers(workspaceId);
        return left.length ? `Saved. Still missing: ${left.join(", ")}.` : "Saved. All four answers are in: offer to rewrite the page from them.";
      },
    },
    {
      name: "rewrite_site_page",
      description: "Rewrite the texts of the business page from the owner's answers and profile (photos stay). Only after the owner said yes.",
      schema: z.object({}),
      inputSchema: { type: "object", properties: {} },
      run: async () => {
        if (pageOnline(workspaceId)) return "Nothing was changed: the page that is online was built for this business from an empty file, and this tool writes only the standard page, which nobody sees now. For a change on it use change_site_page.";
        const { getSiteSettings } = await import("./site");
        const c = await (await import("./siteDesign")).writeSite(workspaceId, { images: false });
        const s = getSiteSettings(workspaceId);
        return `Page rewritten. New headline: "${c.headline}". ${s.enabled ? `It is live at /p/${s.slug}.` : `The page is not switched on yet: the owner switches it on in the menu, under "${wsText(workspaceId, "nav.site")}".`}`;
      },
    },
    ...(workshopOn(workspaceId) && pagesOf(workspaceId).some((p) => p.status === "live" || p.status === "ready")
      ? [
          {
            name: "change_site_page",
            description: "Has the designer change something on the business's own page (its words, pictures, sizes, a part of it). Only what the owner asked for, in their words. The designer works in the background; the new version waits for the owner in the dashboard (My Site), and nothing online changes until they put it there. broken: true when something on the page does not work or cannot be seen: putting that right is not counted among their changes.",
            schema: z.object({ ask: z.string().min(3).max(2000), broken: z.boolean().optional() }),
            inputSchema: { type: "object", properties: { ask: { type: "string", description: "what the owner wants changed, as they said it" }, broken: { type: "boolean", description: "something on the page does not work, is hidden or is cut off (not a wish)" } }, required: ["ask"] },
            run: async ({ ask, broken }: { ask: string; broken?: boolean }) => {
              const pages = pagesOf(workspaceId), from = pages.find((p) => p.status === "ready" || p.status === "live");
              if (!from) return "There is no page to change yet.";
              try {
                const job = await import("./atelier/job");
                if (!broken) job.buildPage(workspaceId, { from: from.id, ask });
                else if (await job.putRight(workspaceId, { from: from.id, ask })) return "Passed on to the people of the platform, who look at it themselves. Nothing was changed yet, and no time can be promised.";
              } catch (e) {
                if (e instanceof UserError) return `Not started: ${wsText(workspaceId, e.key, e.vars)}`;
                throw e;
              }
              return "The designer started. It takes a while; the new version will wait for the owner in My Site, where they look at it and put it online themselves. Nothing online has changed yet.";
            },
          },
        ]
      : []),
  ] as unknown as ToolImpl[];
}

function localHour(workspaceId: string) {
  const tz = localeInfo(workspaceLocale(workspaceId)).timeZone;
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }).format(new Date())) % 24;
}

/**
 * Called by the scheduler: once per business, an hour or more after sign-up, at a decent hour, the
 * team opens the interview on the owner's WhatsApp with the first question.
 */
export async function dueInterviews() {
  const { whatsappConfigured } = await import("../channels");
  if (!whatsappConfigured()) return 0;
  const { notifyOwner, ownerPhones, teamLead } = await import("./ownerline");
  const { appendMessages, findOrCreateConversation } = await import("./agents");
  const rows = db()
    .prepare(
      "SELECT w.id FROM workspaces w WHERE w.owner_whatsapp != '' AND w.morning_brief = 0 AND w.kind != 'personal' AND w.created_at < ? AND w.created_at > ? AND NOT EXISTS (SELECT 1 FROM site_interviews i WHERE i.workspace_id = w.id)"
    )
    .all(now() - 3600e3, now() - 30 * 864e5) as { id: string }[];
  let sent = 0;
  for (const { id } of rows) {
    const h = localHour(id);
    if (h < 10 || h >= 20 || missingAnswers(id).length < QUESTIONS.length || !ownerPhones(id).length) continue;
    const lead = teamLead(id);
    if (!lead) continue;
    const owner = db()
      .prepare("SELECT u.name FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.role = 'owner' ORDER BY u.created_at LIMIT 1")
      .get(id) as { name: string } | undefined;
    const text = wsText(id, "interview.start", { name: (owner?.name ?? "").split(" ")[0], agent: lead.name.split(" · ")[0] }).replace(/ ,/, ",");
    db().prepare("INSERT INTO site_interviews (workspace_id, invited_at) VALUES (?,?)").run(id, now());
    // In the owner's conversation with the team, so the reply lands in context.
    const conv = findOrCreateConversation(id, lead.id, "agent", "owner_whatsapp", `whatsapp:${ownerPhones(id)[0]}`, wsText(id, "ownerLine.title"));
    appendMessages(conv, [
      { role: "user", content: wsText(id, "interview.trigger") },
      { role: "assistant", content: [{ type: "text", text }] },
    ]);
    if (await notifyOwner(id, text)) {
      logActivity(id, "interview", text, {});
      sent++;
    }
  }
  return sent;
}

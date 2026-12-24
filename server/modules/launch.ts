import { z } from "zod";
import { at, fell, part } from "../atWork";
import { db, now, logActivity } from "../db";
import { workspaceLocale } from "../locale";
import { languageName } from "../../shared/locale";
import { parseProfile, profilePrompt } from "../../shared/profile";
import { writeContent } from "../writing";
import { getSiteContent } from "./site";
import { keepToTold, slots } from "./facts";

/**
 * "First customers": a business that has no customers yet gets a concrete plan for its first month,
 * written from its own profile: who to reach, an opening offer, a day-by-day first week (each day one
 * small task with a ready post or message), messages to send to friends, family and local partners, and
 * a Google Business Profile checklist. The owner ticks tasks off; posts for the week can be made in the
 * studio in one click.
 */
export const LaunchPlanSchema = z.object({
  audience: z.string().describe("Who the first customers are likely to be, concretely (area, situation, need), 2-3 sentences"),
  offer: z.object({ title: z.string(), details: z.string(), why: z.string() }).describe("One opening offer that is easy to say yes to and does not hurt the business; only with prices or services from the business information, otherwise suggest one without inventing a price"),
  week: z
    .array(
      z.object({
        day: z.number().int().min(1).max(7),
        task: z.string().describe("One concrete task that takes under 30 minutes"),
        why: z.string(),
        post: z.string().describe("A ready-to-publish social post for this task, or an empty string"),
        message: z.string().describe("A ready-to-send personal message for this task, or an empty string"),
      })
    )
    .length(7),
  messages: z.object({
    friends: z.string().describe("A short personal WhatsApp message to friends and family announcing the business and asking them to share"),
    status: z.string().describe("A short WhatsApp status / Instagram story text"),
    partner: z.string().describe("A short message to a nearby complementary business proposing to recommend each other"),
  }),
  googleProfile: z.array(z.string()).min(4).max(8).describe("Steps to open and fill a Google Business Profile, in order"),
  month: z.array(z.string()).min(3).max(6).describe("What to keep doing in weeks 2-4, one line each"),
});
export type LaunchPlan = z.infer<typeof LaunchPlanSchema>;

type Row = { plan: string; done: string; created_at: number };

export function getLaunch(workspaceId: string) {
  const r = db().prepare("SELECT plan, done, created_at FROM launch_plans WHERE workspace_id = ?").get(workspaceId) as Row | undefined;
  return r ? { plan: JSON.parse(r.plan) as LaunchPlan, done: JSON.parse(r.done) as string[], createdAt: r.created_at } : null;
}

export async function generateLaunch(workspaceId: string, goal = "") {
  const locale = workspaceLocale(workspaceId);
  const w = db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(workspaceId) as { name: string; business_description: string; profile: string };
  const story = getSiteContent(workspaceId).brief.story.trim();
  at("launch", "launch:facts");
  const plan = await writeContent({
    workspaceId,
    feature: "launch",
    schema: LaunchPlanSchema,
    maxEmoji: 3,
    textOf: (p) => [p.offer.title, p.offer.details, p.messages.friends, p.messages.status, p.messages.partner, ...p.week.flatMap((d) => [d.post, d.message])].join("\n"),
    system: [
      `You are a practical small-business marketing coach. The business has just started and has no customers yet. Write a plan for getting the first customers within a month, in ${languageName(locale)}.`,
      "Everything must be doable by one busy owner with no budget for ads: their own network, WhatsApp, Instagram/Facebook, the local area, Google Business Profile, partnerships, word of mouth.",
      "Concrete and local to this business: no generic advice. Never invent prices, services, addresses or results that are not in the business information. Ready-made posts and messages must sound like the owner, warm and natural, not like an ad.",
      "The business is new and everything in the ready texts must be true today: never write or hint that customers already ask, say, recommend or come back, and never claim experience, demand or popularity that was not given. One person working alone writes as \"I\", not \"we\". About the owner themselves write only what they said: never where they live, their family, their training or their years at it.",
      "Ready texts go out as they are: no blanks or placeholders like [name] or [שם]. Greet without a name (\"Hi!\"), so one text fits everyone.",
    ].join("\n"),
    prompt: `Business: ${w.name}\n${w.business_description}\n${profilePrompt(parseProfile(w.profile))}${story ? `\nHow it started, in the owner's words: ${story}` : ""}${goal ? `\nThe owner adds: ${goal}` : ""}`,
  });
  // The texts that go out to people, held against what the owner told us (the tasks and the reasons are for the owner).
  await keepToTold(workspaceId, "launch", [...slots(plan.offer, "title", "details"), ...slots(plan.messages, "friends", "status", "partner"), ...plan.week.flatMap((d) => slots(d, "post", "message"))], goal);
  db()
    .prepare("INSERT INTO launch_plans (workspace_id, plan, done, created_at) VALUES (?,?,'[]',?) ON CONFLICT(workspace_id) DO UPDATE SET plan = excluded.plan, done = '[]', created_at = excluded.created_at")
    .run(workspaceId, JSON.stringify(plan), now());
  logActivity(workspaceId, "launch", plan.offer.title, {});
  return getLaunch(workspaceId)!;
}

export function setLaunchDone(workspaceId: string, done: string[]) {
  db().prepare("UPDATE launch_plans SET done = ? WHERE workspace_id = ?").run(JSON.stringify(done.slice(0, 50)), workspaceId);
  return getLaunch(workspaceId);
}

/** The first week's posts, made in the studio (as images with captions). At most three, to spare the quota. */
export async function launchPosts(workspaceId: string) {
  const l = getLaunch(workspaceId);
  if (!l) return [];
  const topics = l.plan.week.filter((d) => d.post.trim()).slice(0, 3);
  const studio = await import("./studio");
  const { imageGenReady } = await import("./studio/imagegen");
  const { assertMedia } = await import("../plans");
  const made = [];
  for (const [i, d] of topics.entries()) {
    assertMedia(workspaceId);
    part(i + 1, topics.length);
    at("studio", ...(imageGenReady() ? ["picture"] : []), "page");
    const copy = await studio.writeCopy(workspaceId, `${d.task}\n${d.post}`, "post");
    let photoIds: string[] = [];
    let photoError: string | null = null;
    if (imageGenReady() && copy.imagePrompt) {
      try {
        photoIds = [(await studio.createImageFromScratch(workspaceId, copy.imagePrompt, "square")).id];
      } catch (e) {
        // F10: the post is kept as a marked text-only alternative, and the failure recorded.
        photoError = (e as Error).message.slice(0, 160);
        console.warn("launch post photo:", photoError);
        fell();
      }
    }
    const m = await studio.createContent(workspaceId, { format: "post", layout: photoIds.length ? "photo" : "bold", photoIds, copy, title: copy.headline, ...(photoError ? { notes: { alternative: true, photoError } } : {}) });
    if (photoError) {
      const { recordAction } = await import("../actionResults");
      recordAction({ workspaceId, kind: "studio.image", status: "PARTIAL_SUCCESS", failure: "partial", reason: `launch post photo could not be made: ${photoError}`, recovery: "a text-only design was kept as a marked alternative", proof: { media: m.id }, needsHuman: false });
    }
    made.push(m);
  }
  return made;
}

// ---- The CEO runs the first month from WhatsApp ------------------------------------------------

const DAY_MS = 864e5;

/**
 * A business with no customers yet: new (under 45 days) and no customer has written, called or booked.
 * For these the CEO runs the "first customers" plan herself.
 */
/** Customers have started to come in: some conversation on a customer channel, or a booking they made. */
export function hasCustomers(ws: string) {
  return !!(
    db().prepare("SELECT 1 FROM conversations WHERE workspace_id = ? AND channel IN ('widget','whatsapp','email','phone') LIMIT 1").get(ws) ||
    db().prepare("SELECT 1 FROM bookings WHERE workspace_id = ? AND source != 'manual' LIMIT 1").get(ws)
  );
}

export function needsFirstCustomers(ws: string, at = now()) {
  const w = db().prepare("SELECT created_at FROM workspaces WHERE id = ?").get(ws) as { created_at: number } | undefined;
  if (!w || at - w.created_at > 45 * DAY_MS) return false;
  const customers =
    (db().prepare("SELECT count(*) AS n FROM conversations WHERE workspace_id = ? AND channel IN ('widget','whatsapp','email','phone')").get(ws) as { n: number }).n +
    (db().prepare("SELECT count(*) AS n FROM bookings WHERE workspace_id = ? AND source != 'manual'").get(ws) as { n: number }).n;
  return customers < 3;
}

/** Today's step of the first week: the first one not done yet, with its ready text. Null when the week is done. */
/** A ready text goes out as it is: blanks like "[שם]" (from older plans) are dropped, "היי [שם]," becomes "היי,". */
export function noBlanks(text: string) {
  return text.replace(/\s*\[[^\]\n]{1,24}\]/g, "").replace(/ +([,.!?])/g, "$1");
}

export function nextLaunchStep(ws: string) {
  const l = getLaunch(ws);
  if (!l) return null;
  const d = [...l.plan.week].sort((a, b) => a.day - b.day).find((x) => !l.done.includes(`d${x.day}`));
  if (!d) return null;
  // The first day's task is usually telling friends and family: the ready message is the plan's own.
  const text = noBlanks(d.message.trim() || d.post.trim() || (d.day === 1 ? l.plan.messages.friends : ""));
  return { day: d.day, task: d.task, why: d.why, text, isPost: !d.message.trim() && !!d.post.trim() };
}

/**
 * For the brief: today's step, making the plan first if this new business has none. Returns the lines
 * to add, or null (no plan needed, or the week is done).
 */
export async function launchBriefStep(ws: string) {
  // Only a plan the owner asked for: a daily step nobody chose is just noise.
  const l = getLaunch(ws);
  if (!l) return null;
  if (now() - l.createdAt > 30 * DAY_MS) return null;
  return nextLaunchStep(ws);
}

export function launchTools(ws: string) {
  return [
    {
      name: "first_customers_plan",
      description:
        "The business's plan for its first customers (an opening offer, a first week of one small task a day with ready texts, messages for friends, family and nearby businesses, the month ahead), and which days are done. " +
        "Make one if there is none. Use it when the owner asks how to get customers, or replies about today's task from the brief.",
      schema: z.object({ remake: z.boolean().optional() }),
      inputSchema: { type: "object", properties: { remake: { type: "boolean", description: "true only when the owner asks for a new plan" } } },
      run: async ({ remake }: { remake?: boolean }) => {
        const l = remake || !getLaunch(ws) ? await generateLaunch(ws) : getLaunch(ws)!;
        return JSON.stringify({
          howToTell:
            "Do NOT send the week or the month to the owner. Say in at most 5 short lines: the plan is ready (one line), today's step (next.task, in bold) with its ready text to copy (next.text), and that they reply 'done' when it's done. The next steps come one a day.",
          next: nextLaunchStep(ws),
          offer: l.plan.offer,
          week: l.plan.week,
          messages: l.plan.messages,
          month: l.plan.month,
          done: l.done,
        });
      },
    },
    {
      name: "first_customers_done",
      description: "Mark a day of the first week as done when the owner says they did it (\"done\", \"sent it\"). Then say what comes next, in one line.",
      schema: z.object({ day: z.number().int().min(1).max(7) }),
      inputSchema: { type: "object", properties: { day: { type: "integer", minimum: 1, maximum: 7 } }, required: ["day"] },
      run: async ({ day }: { day: number }) => {
        const l = getLaunch(ws);
        if (!l) return "No plan yet.";
        setLaunchDone(ws, [...new Set([...l.done, `d${day}`])]);
        const next = nextLaunchStep(ws);
        return next ? `Day ${day} done. Tomorrow: day ${next.day}, ${next.task}.` : `Day ${day} done. The first week is complete: credit the owner, and point to the month plan.`;
      },
    },
  ] as unknown as import("../llm").ToolImpl[];
}

import { z } from "zod";
import { db, now, logActivity } from "../db";
import { workspaceLocale } from "../locale";
import { languageName } from "../../shared/locale";
import { parseProfile, profilePrompt } from "../../shared/profile";
import { writeContent } from "../writing";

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
    ].join("\n"),
    prompt: `Business: ${w.name}\n${w.business_description}\n${profilePrompt(parseProfile(w.profile))}${goal ? `\nThe owner adds: ${goal}` : ""}`,
  });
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
  for (const d of topics) {
    assertMedia(workspaceId);
    const copy = await studio.writeCopy(workspaceId, `${d.task}\n${d.post}`, "post");
    let photoIds: string[] = [];
    if (imageGenReady() && copy.imagePrompt) {
      try {
        photoIds = [(await studio.createImageFromScratch(workspaceId, copy.imagePrompt, "square")).id];
      } catch {
        photoIds = [];
      }
    }
    made.push(await studio.createContent(workspaceId, { format: "post", layout: photoIds.length ? "photo" : "bold", photoIds, copy, title: copy.headline }));
  }
  return made;
}

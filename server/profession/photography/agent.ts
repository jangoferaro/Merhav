/**
 * Photography profession in the product's real paths, behind SHOTS_KNOWLEDGE (default off: every function returns
 * null / "" before reading anything, so requests are byte-identical to before).
 *  - agent turns (agents.ts runTurn): a short role note at the end of the stable system prompt, and the
 *    shot_knowledge tool, which retrieves a focused slice DURING the work (a tool result). Team roles only: never on a
 *    customer channel, never for a personal account, never for a role without a slice (retrieve.ts ROLES);
 *  - the art critic's judge (design/blindCritic.ts): the check of the techniques the maker chose with shot_knowledge
 *    (the blind viewer never gets anything);
 *  - the page writer (site.ts generateSiteContent): the site slice, from the page's real photos and the existing
 *    image permission.
 * Knowledge only: the tool changes no product state, spends nothing, sends nothing and grants no permission.
 */
import { z } from "zod";
import type { ToolImpl } from "../../llm";
import { db } from "../../db";
import { shotsMarket } from "./mode";
import { GOALS, HINTS, LOCALES, SHOT_IDS } from "./core";
import { CHANGES, PURPOSES, retrieveShots, roleSlice, type Change, type Purpose, type Result, type Task } from "./retrieve";
import { FREEDOM, TRUTH, VIDEO, renderResult } from "./render";
import { roleToolAllowed } from "../../precedence";

/** Catalog roles with a slice (the rest of the team gets nothing). */
export const AGENT_ROLES: readonly string[] = Object.freeze(["designer", "creative", "social", "cmo", "ads", "quality", "ceo"]);

// ---------------------------------------------------------------------------------------------- record (ids only)
export type ShotTrace = { ws: string; role: string; via: "prompt" | "tool" | "critic" | "site"; task: string; cards: string[]; reason: string; chars: number };
const TRACE: ShotTrace[] = [];
export const shotsTrace = () => TRACE.slice();
export const clearShotsTrace = () => void TRACE.splice(0);
function trace(t: ShotTrace) {
  TRACE.push(t);
  if (TRACE.length > 500) TRACE.splice(0, TRACE.length - 500);
}

/** The techniques the maker chose, per business, for the critic (in memory; 6 hours). */
const CHOSEN = new Map<string, { ids: string[]; goals: string[]; at: number }>();
const CHOSEN_TTL = 6 * 3600e3;
export function chosenShots(ws: string) {
  const c = CHOSEN.get(ws);
  return c && Date.now() - c.at < CHOSEN_TTL ? c : null;
}
export const forgetChosenShots = (ws?: string) => (ws ? CHOSEN.delete(ws) : CHOSEN.clear());

// ---------------------------------------------------------------------------------------------- the role note
const ROLE_NOTE: Record<string, string> = {
  designer:
    "Photography craft: when a piece uses or needs a photo, look first at what the business's real material already shows. With shot_knowledge you can spot the visual opportunity in it, choose a technique by the commercial goal, plan composition, light, angle and frame, build a shot list (campaign, page, product page, video), write ONE plain phone request to the owner, decide whether the existing photo is already enough, and check your render against its intent (record the techniques you chose: the critic judges against them).",
  creative:
    "Photography craft for ideas and productions: with shot_knowledge you can spot the visual opportunity in the business's real material, choose a technique by the commercial goal, plan composition, light, angle and frame, and build a shot list for a campaign, a page or a video. " +
    VIDEO,
  social:
    "Photography for content: with shot_knowledge you can find what the business's existing photos already offer, build a shot list for posts, stories and reels, and give the owner ONE plain phone tip when a photo is missing. " + VIDEO,
  cmo: "Photography in campaign plans: with shot_knowledge you can choose the shots a campaign needs by its commercial goal and see whether the existing material already covers them.",
  ads: "Photography in ads: with shot_knowledge you can choose the picture technique by the campaign's goal, check whether the existing photo is enough, and check an ad's picture against the intent it was made for.",
  quality: "Photography checks: when a draft's picture was made with a named technique, shot_knowledge gives that technique's check; judge the picture against the piece's original intent.",
  ceo: "Photos from the owner: when the owner asks how to photograph something, or a piece needs a photo, shot_knowledge gives ONE plain phone tip (one photo, practical steps). When the existing photo is enough, or only a price or a text changes, say so and do not ask for new material.",
};

/** The role's note for the system prompt (market usage notes in the market's words; no cards: they come by the tool). */
export function shotsPrompt(ws: string, role: string): string {
  const market = shotsMarket(ws);
  if (!market || !AGENT_ROLES.includes(role)) return "";
  const usage = LOCALES[market].usage;
  const text = [`Photography knowledge (optional toolbox). ${ROLE_NOTE[role]}`, FREEDOM, `${usage[0]} ${usage[1]}`, TRUTH].join("\n");
  trace({ ws, role, via: "prompt", task: "", cards: [], reason: "role_note", chars: text.length });
  return text;
}

// ---------------------------------------------------------------------------------------------- the tool
const Input = z.object({
  task: z.enum(["choose", "shot_list", "owner_guide", "reuse_check", "critique", "ai_brief"]),
  purpose: z.enum(PURPOSES).optional(),
  goals: z.array(z.string().max(40)).max(4).optional(),
  seen: z.array(z.string().max(60)).max(12).optional(),
  change: z.enum(CHANGES).optional(),
  chosen: z.array(z.string().max(40)).max(4).optional(),
});

/** Code's own evidence: the owner's uploaded photos, and a verified price-only adaptation of an approved ad. */
async function serverEvidence(ws: string): Promise<{ uploads: number; priceOnlyVerified: boolean }> {
  let uploads = 0;
  let priceOnlyVerified = false;
  try {
    uploads = (db().prepare("SELECT COUNT(*) n FROM media WHERE workspace_id = ? AND kind = 'upload'").get(ws) as { n: number }).n;
  } catch {
    /* unknown: zero */
  }
  try {
    const { openJob } = await import("../../modules/design/adJob");
    const { priceOnly } = await import("../design/signals");
    const job = openJob(ws);
    priceOnlyVerified = !!job && priceOnly(ws, job);
  } catch {
    /* no job state: not verified */
  }
  return { uploads, priceOnlyVerified };
}

export function shotsTool(ws: string, role: string, agentId?: string): ToolImpl | null {
  const market = shotsMarket(ws);
  const slice = roleSlice(role);
  if (!market || !slice || !AGENT_ROLES.includes(role)) return null;
  const tasks = slice.tasks as readonly Task[];
  return {
    name: "shot_knowledge",
    description:
      "Commercial photography knowledge (optional toolbox, a few focused techniques at a time, never the whole library). Tasks: " +
      tasks.join(", ") +
      ". Pass the commercial goal(s), the purpose, and what you ACTUALLY see in the business's real photos (seen). Knowledge only: it changes nothing, spends nothing and grants no permission.",
    schema: Input,
    inputSchema: {
      type: "object",
      properties: {
        task: { type: "string", enum: [...tasks], description: "choose = pick and plan a technique; shot_list = shots for a campaign/page/product page/video; owner_guide = one plain phone request to the owner; reuse_check = is the existing photo enough; critique = the checks of the techniques chosen; ai_brief = techniques for an AI picture brief (only where permission and budget already exist)" },
        purpose: { type: "string", enum: [...PURPOSES] },
        goals: { type: "array", items: { type: "string", enum: [...GOALS] }, description: "what the customer must understand or feel to decide (1-3)" },
        seen: { type: "array", items: { type: "string", enum: [...HINTS] }, description: "only what you actually see in the business's real material (leave out what you are not sure of)" },
        change: { type: "string", enum: [...CHANGES], description: "what the owner asked to change in an existing piece" },
        chosen: { type: "array", items: { type: "string", enum: [...SHOT_IDS] }, description: "the technique ids you went with (for critique, and so the critic judges against them)" },
      },
      required: ["task"],
    },
    run: async (raw: unknown) => {
      const p = Input.safeParse(raw);
      if (!p.success) return `Not understood: ${p.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}.`;
      const i = p.data;
      const m = shotsMarket(ws);
      if (!m) return "Photography knowledge is not available now.";
      // Checked again when it runs: a design permission the owner took away in this conversation stops it at once.
      if (!roleToolAllowed(agentId, role, "shot_knowledge")) return "Not available: the owner took the design permission away from you, and this knowledge goes with it.";
      if (!tasks.includes(i.task)) return `Not part of your work: ${i.task}. Your tasks: ${tasks.join(", ")}.`;
      const ev = await serverEvidence(ws);
      if (i.chosen?.length) {
        const ids = i.chosen.filter((x) => SHOT_IDS.includes(x)).slice(0, 4);
        if (ids.length) CHOSEN.set(ws, { ids, goals: (i.goals ?? []).filter((g) => GOALS.includes(g)), at: Date.now() });
      }
      const r: Result = retrieveShots({ market: m, role, task: i.task, purpose: i.purpose as Purpose | undefined, goals: i.goals, evidence: { seen: i.seen, uploads: ev.uploads, priceOnlyVerified: ev.priceOnlyVerified }, change: i.change as Change | undefined, shots: i.chosen ?? chosenShots(ws)?.ids });
      const text = renderResult(m, i.task, r, { purpose: i.purpose as Purpose | undefined });
      trace({ ws, role, via: "tool", task: i.task, cards: r.cards.map((c) => c.id), reason: r.reason, chars: text.length });
      return text;
    },
  } as ToolImpl;
}

/** Both, for one agent turn: null when off, on a customer channel, for a personal account or a role without a slice. */
export function shotsForTurn(o: { ws: string; role: string; customer: boolean; personal: boolean; /** the agent of the turn: a role-bound permission is checked on it */ agentId?: string }): { prompt: string; tool: ToolImpl } | null {
  if (o.customer || o.personal || !AGENT_ROLES.includes(o.role) || !shotsMarket(o.ws)) return null;
  // For the designer this knowledge is design work: without the design permission neither the note nor the tool comes.
  if (!roleToolAllowed(o.agentId, o.role, "shot_knowledge")) return null;
  const tool = shotsTool(o.ws, o.role, o.agentId);
  const prompt = shotsPrompt(o.ws, o.role);
  return tool && prompt ? { prompt, tool } : null;
}

// ---------------------------------------------------------------------------------------------- the critic
/** For the judge only: the checks of the techniques the maker chose, against the job's intent. "" when none. */
export function shotsCriticNote(ws: string, intent?: { shots?: string[]; goals?: string[] }): string {
  const market = shotsMarket(ws);
  if (!market) return "";
  const chosen = intent?.shots?.length ? { ids: intent.shots, goals: intent.goals ?? [] } : chosenShots(ws);
  if (!chosen?.ids.length) return "";
  const r = retrieveShots({ market, role: "critic", task: "critique", shots: chosen.ids });
  if (!r.cards.length) return "";
  const lines = [
    `Photography techniques the maker chose on purpose${chosen.goals.length ? ` for the goal ${chosen.goals.join(", ")}` : ""}: judge whether the picture delivers each one's check and the original intent (a technique is a choice, not a rule; judge what is visible):`,
    ...r.cards.map((c) => `- ${c.fields.name} [${c.id}] | Check: ${c.fields.check}`),
    TRUTH,
  ];
  const text = lines.join("\n");
  trace({ ws, role: "critic", via: "critic", task: "critique", cards: r.cards.map((c) => c.id), reason: r.reason, chars: text.length });
  return text;
}

// ---------------------------------------------------------------------------------------------- the page writer
/**
 * The site slice for the page writer's request. Real photos the owner chose -> how to use them (from existing, the
 * mobile check). No photos and the existing image permission (images on and an image model connected) -> techniques
 * for the hero and gallery briefs. Neither -> nothing.
 */
export function siteShotsNote(ws: string, state: () => { hero: boolean; gallery: number; images: boolean }): string {
  const market = shotsMarket(ws);
  if (!market) return "";
  const s = state();
  const has = s.hero || s.gallery > 0;
  if (!has && !s.images) return "";
  const task: Task = has ? "choose" : "ai_brief";
  const r = retrieveShots({ market, role: "site", task, purpose: "site", goals: ["recognition", "experience", "conversion"], evidence: { seen: has ? ["clear_subject"] : [] } });
  if (!r.cards.length) return "";
  const head = has
    ? "The page already has the owner's real photos: keep them; use the techniques below to choose the crop and order, never to replace them."
    : "The hero and gallery briefs (heroPrompt, galleryPrompts) can use these techniques.";
  const mobile = "Check every crop in the mobile preview, in this page's own reading direction: the product and any mark are never mirrored; the text, the focal point and the action button stay visible.";
  const text = [head, renderResult(market, task, r, { purpose: "site" }), mobile].join("\n");
  trace({ ws, role: "site", via: "site", task, cards: r.cards.map((c) => c.id), reason: r.reason, chars: text.length });
  return text;
}

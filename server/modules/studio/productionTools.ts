/**
 * 7D.1-D: the creative agent's production tools (the "studio" permission) and the owner's tools to approve,
 * send and publish a piece. The maker never sends: approve, send and publish exist only among the owner's
 * own tools (byOwner, the agent the owner talks to), and they act only on an approved piece.
 */
import { z } from "zod";
import type { ToolImpl } from "../../llm";
import { creativeCards, creativeFreedom } from "../../profession/creative/switches";
import { approve, buildBrief, engines as currentEngines, exportProduction, FORMATS, getProduction, KeepRefused, listProductions, produce, ProBrief, review, revise, sendable, setStatus, type Engines, type Format } from "./production";

const BriefInput = ProBrief.omit({ verifiedOffer: true, budget: true, method: true }).partial().extend({ request: z.string().min(3).max(2000), format: z.enum(FORMATS) });
const briefProps = {
  request: { type: "string", description: "What the owner asked, in their words" },
  format: { type: "string", enum: [...FORMATS] },
  goal: { type: "string" },
  audience: { type: "string" },
  insight: { type: "string", description: "A true observation the audience would nod at" },
  promise: { type: "string", description: "The one thing promised, at most 8 words" },
  message: { type: "string" },
  concept: { type: "string", description: "The creative idea in one line" },
  artDirection: { type: "string" },
  visualLanguage: { type: "string" },
  emotion: { type: "string" },
  script: { type: "string" },
  storyboard: { type: "array", items: { type: "string" } },
  existingAssets: { type: "array", items: { type: "string" }, description: "Ids of the business's own pictures to use" },
  assetsToCreate: { type: "array", items: { type: "string" } },
  typography: { type: "string" },
  motion: { type: "string" },
  sound: { type: "string" },
  cta: { type: "string" },
  length: { type: "string" },
  constraints: { type: "array", items: { type: "string" } },
};

/**
 * CREATIVE_FREEDOM (after R3): the same fields, with the idea's presentation said plainly (the line it stands on and
 * what tells a stranger the offer). Descriptions only: no field becomes required, nothing about the idea is prescribed.
 */
const briefPropsFree = {
  ...briefProps,
  concept: { type: "string", description: "The idea in one line, as a viewer meets it: what they see, and the words it stands on if it stands on words. An idea that needs no words is fine." },
  message: { type: "string", description: "What the viewer should understand: what is offered, by whom, and what to do now" },
};

const line = (r: { id: string; format: string; status: string; media: string; review: string }) => {
  const rv = JSON.parse(r.review || "{}") as { problems?: string[]; offer?: { unverified: number[]; unverifiedDiscounts: number[] } };
  const probs = rv.problems?.length ? ` Problems: ${rv.problems.join(", ")}${rv.offer && !rv.offer.unverified ? "" : rv.offer?.unverified.length ? ` (prices not in the business's list: ${rv.offer.unverified.join(", ")})` : ""}${rv.offer?.unverifiedDiscounts.length ? ` (discounts the business does not offer: ${rv.offer.unverifiedDiscounts.join("%, ")}%)` : ""}.` : "";
  return `${r.format} ${r.id}: ${r.status}, ${JSON.parse(r.media).length} file(s).${probs}`;
};

/**
 * Team 7 E5: what the engine said about the piece (the idea it chose, a missing cover) reaches the maker, who reports
 * to the owner. Facts reaching the work: on for everyone since the switch separation (it was behind CREATIVE_FREEDOM).
 */
function engineNotes(r: { notes?: string }): string {
  const n = (r.notes ?? "").trim();
  return n ? ` Engine notes: ${n}` : "";
}

export function productionTools(ws: string, maker: string, given?: Engines, who: { agentKey?: string | null } = {}): ToolImpl[] {
  let made = 0;
  const engines = () => given ?? currentEngines();
  const free = creativeFreedom();
  // Round 2, task D: one id per task (this tool set), so a plan and the piece produced after it can be paired.
  const task = free ? `t_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}` : "";
  const notePlan = async (stage: "plan" | "produce", input: z.infer<typeof BriefInput>, cards: string) => {
    try {
      const K = await import("../../profession/creative/cards");
      const sent = cards ? (K.creativeCardsTrace().filter((r) => r.ws === ws && r.reason === "sent").at(-1)?.ids ?? []) : [];
      (await import("../../profession/creative/planLog")).recordPlan(ws, { agentId: maker, agentKey: who.agentKey ?? null, task, stage, brief: input, cardsWith: [...sent] });
    } catch (e) {
      console.warn("plan log:", (e as Error).message);
    }
  };
  return [
    {
      name: "plan_production",
      description:
        "Build the professional brief for a piece (post, story, carousel, reel, chat film, word film, video ad) from the owner's simple request, before anything is made. " +
        "Fill what you can as a creative director (goal, audience, insight, promise, concept, art direction, CTA...); the platform adds the business's verified prices, its brand, the constraints and the cost. Free: nothing is made.",
      schema: BriefInput,
      inputSchema: { type: "object", properties: free ? briefPropsFree : briefProps, required: ["request", "format"] },
      run: async (input: z.infer<typeof BriefInput>) => {
        const b = await buildBrief(ws, input);
        const ready = `Brief ready (nothing made yet):\n${JSON.stringify(b)}\nEstimated cost: about $${b.budget?.estimateUsd} (cap $${b.budget?.capUsd} a piece).`;
        // CREATIVE_CARDS (default off: ""): the creative lead's own knowledge, at the plan of a new piece only.
        const cards = creativeCards() ? await (await import("../../profession/creative/cards")).creativeCardsFor(ws, { stage: "plan_production", agentKey: who.agentKey ?? null }) : "";
        // CREATIVE_FREEDOM (round 2, task D; measurement only): the plan as written, before the cards in this result.
        if (free) await notePlan("plan", input, cards);
        return cards ? `${ready}\n\n${cards}` : ready;
      },
    },
    {
      name: "produce_piece",
      description:
        "Make one piece from its brief and save it as a DRAFT for the owner, then check it (prices against the business's list, files). Nothing is sent or published: the owner approves first. " +
        "The same piece asked twice (by you or another agent) is made once: you get the existing draft back.",
      schema: BriefInput,
      inputSchema: { type: "object", properties: free ? briefPropsFree : briefProps, required: ["request", "format"] },
      run: async (input: z.infer<typeof BriefInput>) => {
        if (++made > 3) return "Not made: three pieces were already made in this task. Report what was made.";
        if (free) await notePlan("produce", input, "");
        const b = await buildBrief(ws, input);
        if (b.budget && b.budget.estimateUsd > b.budget.capUsd) return `Not made: it would cost about $${b.budget.estimateUsd}, over the $${b.budget.capUsd} a piece. Ask the owner.`;
        const made1 = await produce(ws, maker, b, engines());
        const { row, reused } = made1;
        if (reused) return `Already made (not made again): ${line(row)}`;
        const checked = review(ws, row.id);
        return `Made a draft: ${line(checked)}${engineNotes(made1)} It waits for the owner's approval; you cannot send or publish it.`;
      },
    },
    {
      ...(free
        ? {
            // CREATIVE_FREEDOM (round 2, gap 1): a revision keeps the piece's idea unless the maker asks for a new one.
            name: "revise_piece",
            description:
              "Make a new version of a piece from notes (fix a price, a word, the look). The old version stays. The piece keeps its idea: only the words, the prices and the render are made again. " +
              "Set idea to new only when the owner asked for a different idea; then the studio may look for a new one. " +
              // Round 3 (owner decision 2): a price-only change keeps the approved words and design.
              "When the owner changes only a price in a post or story, set price: the approved headline, words and design are kept exactly and only the price changes (no new copy is written); if the new price does not fit or changes what a sentence says, the result says so: tell the owner, do not rewrite other words. " +
              "For the same post or story in another format (a story of an approved post), set format: the same words and photo in the new format.",
            schema: z.object({ id: z.string().max(80), notes: z.string().min(3).max(600), idea: z.enum(["keep", "new"]).optional(), price: z.object({ new: z.string().min(1).max(60), old: z.string().max(60).optional() }).optional(), format: z.enum(["post", "story"]).optional() }),
            inputSchema: {
              type: "object",
              properties: {
                id: { type: "string" },
                notes: { type: "string" },
                idea: { type: "string", enum: ["keep", "new"], description: "keep (default): the same idea; new: only when the owner asked for a different idea" },
                price: { type: "object", properties: { new: { type: "string", description: "the new price, as the owner gave it (e.g. 9 €, ₪40)" }, old: { type: "string", description: "the price the piece shows now; needed only when it shows more than one" } }, required: ["new"], description: "only when the price is the whole change" },
                format: { type: "string", enum: ["post", "story"], description: "the same piece, with the same words, in another format" },
              },
              required: ["id", "notes"],
            },
          }
        : {
            name: "revise_piece",
            description: "Make a new version of a piece from notes (fix a price, a word, the look). The old version stays.",
            schema: z.object({ id: z.string().max(80), notes: z.string().min(3).max(600) }),
            inputSchema: { type: "object", properties: { id: { type: "string" }, notes: { type: "string" } }, required: ["id", "notes"] },
          }),
      run: async ({ id, notes, idea, price, format }: { id: string; notes: string; idea?: "keep" | "new"; price?: { new: string; old?: string }; format?: "post" | "story" }) => {
        if (!getProduction(ws, id)) return "No such piece.";
        if (++made > 3) return "Not made: three pieces were already made in this task.";
        let made1: Awaited<ReturnType<typeof revise>>;
        try {
          made1 = free ? await revise(ws, maker, id, notes, engines(), { idea, ...(price ? { price } : {}), ...(format ? { format } : {}) }) : await revise(ws, maker, id, notes, engines());
        } catch (e) {
          if (!(e instanceof KeepRefused)) throw e;
          made--;
          return `Not made: ${e.message}.`;
        }
        const { row, reused } = made1;
        if (reused) return `Already revised: ${line(row)}`;
        return `New version: ${line(review(ws, row.id))}${engineNotes(made1)}`;
      },
    },
    {
      name: "list_pieces",
      description: "The business's latest pieces and where each stands (draft, in review, needs changes, approved, sent...).",
      schema: z.object({}),
      inputSchema: { type: "object", properties: {} },
      run: async () => listProductions(ws, 10).map(line).join("\n") || "No pieces yet.",
    },
  ] as unknown as ToolImpl[];
}

/** The owner's side: approve, send to their WhatsApp, publish. Only approved pieces leave the business. */
/**
 * T5 (owner decision, section 5): how a decision reaches the agent who must act on it. The owner-facing agent (the
 * CEO) has delegate_task to its department heads, not ask_teammate, so the hand-off names the real route: the head
 * of the maker's department, then the maker (the designer unless the piece was made by someone else). Read from
 * the business's own team (structured: agent ids, catalog keys, managers), never from free text.
 */
export async function handoffRoute(ws: string, makerId?: string): Promise<string> {
  const { listAgents } = await import("../agents");
  const team = listAgents(ws).filter((a) => !a.paused);
  const maker = (makerId && team.find((a) => a.id === makerId)) || team.find((a) => a.catalog_key === "designer");
  if (!maker) return "with delegate_task to the department head who manages the designer";
  const head = maker.parent_id ? team.find((a) => a.id === maker.parent_id) : undefined;
  return head && head.parent_id ? `with delegate_task to ${head.name}, asking that ${maker.name} does it` : `with delegate_task to ${maker.name}`;
}

export function ownerProductionTools(ws: string): ToolImpl[] {
  return [
    {
      name: "approve_piece",
      description: "Approve a piece exactly as it is, when the owner says so in this conversation (e.g. 'approve', 'looks good, go'). When the owner gave a reason, use decide_piece instead so the reason is kept.",
      schema: z.object({ id: z.string().max(80) }),
      inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
      run: async ({ id }: { id: string }) => {
        try {
          return `Approved: ${line(approve(ws, id, "owner"))}`;
        } catch (e) {
          return `Not approved: ${(e as Error).message}.`;
        }
      },
    },
    {
      name: "decide_piece",
      description:
        "The owner's decision on a piece, with the reason in their words: approve, reject, or fix (ask for a change). Ask why in one short question if they did not say. kind says what the reason is about: taste (what this owner likes), brand (how this brand looks), quality (a professional fault: a typo, unreadable text, a bad cut-out), unsure. The reason is kept and the designer works from it next time. For a fix, then hand the change to whoever made the piece with delegate_task, as the result says.",
      schema: z.object({ id: z.string().max(80), decision: z.enum(["approve", "reject", "fix"]), reason: z.string().max(500), kind: z.enum(["taste", "brand", "quality", "unsure"]) }),
      inputSchema: {
        type: "object",
        properties: { id: { type: "string" }, decision: { type: "string", enum: ["approve", "reject", "fix"] }, reason: { type: "string", description: "The owner's reason, in their words" }, kind: { type: "string", enum: ["taste", "brand", "quality", "unsure"] } },
        required: ["id", "decision", "reason", "kind"],
      },
      run: async (i: { id: string; decision: "approve" | "reject" | "fix"; reason: string; kind: "taste" | "brand" | "quality" | "unsure" }) => {
        const row = getProduction(ws, i.id);
        if (!row) return "Not found: check the piece id with list_pieces.";
        let state = "";
        try {
          if (i.decision === "approve") state = `Approved: ${line(approve(ws, i.id, "owner"))}`;
          else if (i.decision === "reject") state = `Rejected: ${line(setStatus(ws, i.id, "rejected"))}`;
          else state = `Change asked: ${line(row.status === "in_review" ? setStatus(ws, i.id, "needs_changes") : row)}`;
        } catch (e) {
          return `Not recorded: ${(e as Error).message}.`;
        }
        const { recordDecision } = await import("../design/adJob");
        const r = recordDecision(ws, { productionId: i.id, decision: i.decision, reason: i.reason, kind: i.kind });
        const kept = r.learned ? ` The reason is kept for this business (${{ owner_pref: "the owner's taste", brand_pref: "the brand", hypothesis: "to verify, not a rule yet" }[r.learned as "owner_pref"]}).` : " No reason given: ask the owner why, so the next piece can use it.";
        return `${state}${kept}${i.decision === "fix" ? ` Now hand the change on ${await handoffRoute(ws, row.agent_id)}: piece ${i.id}, the owner's reason in their words, and that it is a fix of that piece (a new round, not a new piece).` : ""}`;
      },
    },
    {
      name: "picture_spend",
      description:
        "The designer's requests for paid pictures (an AI picture or an AI edit): list them, or approve / decline one when the owner says so in this conversation, in their own words. Never approve on your own. Say what it is for and what it may cost before asking. After a decision, hand it to the designer with delegate_task, as the result says.",
      schema: z.object({ action: z.enum(["list", "approve", "decline"]), id: z.string().regex(/^[a-f0-9]{16}$/).optional() }),
      inputSchema: { type: "object", properties: { action: { type: "string", enum: ["list", "approve", "decline"] }, id: { type: "string" } }, required: ["action"] },
      run: async (i: { action: "list" | "approve" | "decline"; id?: string }) => {
        const $ = await import("../visual/spend");
        if (i.action === "list") {
          const open = $.requests(ws).filter((r) => r.status === "awaiting_approval");
          return open.length ? open.map((r) => `${r.id}: ${r.action === "edit" ? "AI edit" : "AI picture"}, up to $${r.estimateUsd}, for: ${r.summary}`).join("\n") : "No picture is waiting for approval.";
        }
        if (!i.id) return "Say which request (its id from list).";
        try {
          $.decideSpend(ws, i.id, i.action === "approve", "owner");
          const route = await handoffRoute(ws);
          return i.action === "approve" ? `Approved ${i.id}. Hand it on ${route}: request ${i.id} is approved and may be made now (make_ai_image or edit_ai_image with this id).` : `Declined ${i.id}. Hand it on ${route}: request ${i.id} is declined; keep to the free tools.`;
        } catch (e) {
          return `Not changed: ${(e as Error).message}.`;
        }
      },
    },
    {
      name: "send_piece_to_my_whatsapp",
      description: "Send an APPROVED piece to the owner's own WhatsApp (to post or forward). A piece that is not approved is not sent.",
      schema: z.object({ id: z.string().max(80) }),
      inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
      run: async ({ id }: { id: string }) => {
        if (!sendable(ws, id)) return "Not sent: only an approved piece can be sent. Ask the owner to approve it first.";
        const row = getProduction(ws, id)!;
        const { sendMediaToOwner, filmLimits } = await import("../ownerTools");
        const gaps = (JSON.parse(row.review || "{}") as { gaps?: string[] }).gaps ?? [];
        const outs: string[] = [];
        const media = JSON.parse(row.media) as string[];
        for (const [i, m] of media.entries()) outs.push(await sendMediaToOwner(ws, m, i === 0 ? filmLimits(ws, { gaps }) : ""));
        if (outs.every((o) => o.startsWith("Sent"))) setStatus(ws, id, "sent");
        return outs.join("\n");
      },
    },
    {
      name: "export_piece",
      description: "Mark an approved piece as exported (its files ready to download from the content studio).",
      schema: z.object({ id: z.string().max(80) }),
      inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
      run: async ({ id }: { id: string }) => {
        try {
          return `Exported: ${line(exportProduction(ws, id))}`;
        } catch (e) {
          return `Not exported: ${(e as Error).message}.`;
        }
      },
    },
  ] as unknown as ToolImpl[];
}

/**
 * 7D.2: the owner's make_* tools. The piece is produced once (the same request is not made again), saved
 * as a draft and checked; nothing is sent. The tool's text tells the agent the next step.
 */
export async function makeDraftPiece(ws: string, format: Format, topic: string, what: string, actor = "owner-chat") {
  const brief = await buildBrief(ws, { request: topic, format });
  const r = await produce(ws, actor, brief, currentEngines());
  if (r.reused) return `Already made (not made again): ${line(r.row)} Tell the owner it is in the content studio.`;
  const row = review(ws, r.row.id);
  const notes = "notes" in r ? r.notes : "";
  const next =
    row.status === "in_review"
      ? `It is a draft waiting for the owner's approval; nothing was sent. Tell them in one or two lines (the idea first) that it is ready to see in the content studio, and ask whether to send it to their WhatsApp. Only after their yes to this piece: approve_piece with id ${row.id}, then send_piece_to_my_whatsapp.`
      : `The check found problems, so it must not be sent as it is. Tell the owner plainly what the check found.`;
  return `Made the ${what} (piece ${row.id}).${notes} ${line(row)} ${next}`;
}

export type { Format };

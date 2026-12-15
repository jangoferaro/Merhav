/**
 * 7D.4 part 6: the designer's photo-to-ad tools. They wrap the existing method (directions, compose, critic)
 * into one job she runs herself: understand the task, read the photo she has seen, choose a direction
 * before anything is made, choose how to make it, produce, have it critiqued, fix once, hand it to the owner.
 */
import { z } from "zod";
import type { ToolImpl } from "../../llm";
import { chooseMethod, contextForJob, finishJob, getJob, jobCost, METHODS, openJob, PAID_METHODS, setPhoto, startJob, type Method } from "./adJob";
import { seeAsset } from "../visual/see";

const BRIEF_KEYS = ["sells", "audience", "goal", "stopper", "desire", "unique"] as const;

export function adTools(ws: string): ToolImpl[] {
  return [
    {
      name: "start_ad_job",
      description:
        "Start an ad from the owner's photo. Write down what you understood: what the business sells here (sells), for whom (audience), the business goal (goal), what will make a viewer stop scrolling (stopper), what will make them want it (desire), what is unique to this business (unique). Write \"unknown\" for anything the owner did not say and you cannot find in the business's profile: never invent it; ask the owner if it matters. Returns this owner's earlier decisions and this business's learnings to work from. Free.",
      schema: z.object({ request: z.string().min(3).max(2000), media_id: z.string().min(4).max(64), ...Object.fromEntries(BRIEF_KEYS.map((k) => [k, z.string().min(1).max(400)])) }),
      inputSchema: {
        type: "object",
        properties: { request: { type: "string", description: "What the owner asked, in their words" }, media_id: { type: "string", description: "The owner's photo" }, ...Object.fromEntries(BRIEF_KEYS.map((k) => [k, { type: "string" }])) },
        required: ["request", "media_id", ...BRIEF_KEYS],
      },
      run: async (i: Record<string, string>) => {
        const { getMedia } = await import("../studio");
        const m = getMedia(ws, i.media_id);
        if (!m || !/^image\//.test(m.mime)) return "Not started: that photo is not among this business's photos. Ask the owner to send it.";
        const j = startJob(ws, { request: i.request, mediaId: i.media_id, brief: Object.fromEntries(BRIEF_KEYS.map((k) => [k, i[k]])) as never });
        const ask = j.brief.unknowns.length ? `\nNot known: ${j.brief.unknowns.join(", ")}. If any of these changes the idea, ask the owner one short question; otherwise go on and say what you assumed.` : "";
        return `Job ${j.id} started.${ask}\n\n${contextForJob(ws)}\n\nNext: use_photo on ${i.media_id}, look at it, then assess_photo.`;
      },
    },
    {
      name: "assess_photo",
      description:
        "Write your own reading of the photo you have looked at (after use_photo): composition and angle, light and shadow, colours and textures, how good the product looks, distractions, commercial potential, what can be improved and how, fit to the brand's visual language. The free measurement (size, sharpness, exposure, colour cast, noise) is added next to it. Be specific to what is in this photo.",
      schema: z.object({
        asset_id: z.string().min(4).max(64),
        composition: z.string().min(10).max(600),
        light: z.string().min(10).max(600),
        color_texture: z.string().min(10).max(600),
        product_quality: z.string().min(10).max(600),
        distractions: z.string().min(2).max(600),
        commercial_potential: z.string().min(10).max(600),
        improvements: z.string().min(10).max(800),
        brand_fit: z.string().min(5).max(600),
      }),
      inputSchema: {
        type: "object",
        properties: Object.fromEntries(["asset_id", "composition", "light", "color_texture", "product_quality", "distractions", "commercial_potential", "improvements", "brand_fit"].map((k) => [k, { type: "string" }])),
        required: ["asset_id", "composition", "light", "color_texture", "product_quality", "distractions", "commercial_potential", "improvements", "brand_fit"],
      },
      run: async (i: Record<string, string>) => {
        const j = openJob(ws);
        if (!j) return "No open job: start_ad_job first.";
        const { inspectPhoto } = await import("../visual/inspect");
        const measured = await inspectPhoto(ws, i.asset_id, { w: 1080, h: 1350 });
        if (!measured) return "Not found: bring the photo in with use_photo first, and look at it.";
        setPhoto(ws, j.id, {
          assetId: i.asset_id,
          composition: i.composition,
          light: i.light,
          colorTexture: i.color_texture,
          productQuality: i.product_quality,
          distractions: i.distractions,
          commercialPotential: i.commercial_potential,
          improvements: i.improvements,
          brandFit: i.brand_fit,
          measured,
        });
        const word = { yes: "usable as it is", with_fixes: "usable with fixes", no: "not good enough" }[measured.usable];
        return `Reading saved. Measured: ${measured.width}x${measured.height}, ${word}.\n${measured.findings.map((f) => `- ${f.check}: ${f.verdict}, ${f.detail}`).join("\n")}\nNext: three directions that differ in substance (propose_directions), then choose one before anything is made. The photo again:${seeAsset(i.asset_id)}`;
      },
    },
    {
      name: "choose_method",
      description:
        `How this ad will be made, chosen for this photo and this idea (not by the kind of business). Methods (one or a combination): ${METHODS.join(", ")}. ` +
        "Prefer what we have and free tools: the photo itself, local processing, cut-out, a set built in code, type. ai_environment and ai_still_edit cost money: choose them only when they add real artistic value, with paid_reason and why_not_free; then plan_ai_image (the owner approves the cost). After choose_direction.",
      schema: z.object({ methods: z.array(z.enum(METHODS)).min(1).max(6), reason: z.string().min(20).max(800), paid_reason: z.string().max(600).optional(), why_not_free: z.string().max(600).optional() }),
      inputSchema: {
        type: "object",
        properties: { methods: { type: "array", items: { type: "string", enum: [...METHODS] } }, reason: { type: "string" }, paid_reason: { type: "string" }, why_not_free: { type: "string" } },
        required: ["methods", "reason"],
      },
      run: async (i: { methods: Method[]; reason: string; paid_reason?: string; why_not_free?: string }) => {
        const j = openJob(ws);
        if (!j) return "No open job: start_ad_job first.";
        const r = chooseMethod(ws, j.id, { methods: i.methods, reason: i.reason, paidReason: i.paid_reason, whyNotFree: i.why_not_free });
        if (!r.ok) return `Not recorded: ${r.problem}.`;
        const paid = r.job.method!.methods.filter((m) => PAID_METHODS.has(m));
        return `Method recorded: ${r.job.method!.methods.join(" + ")}.${paid.length ? ` ${paid.join(", ")} costs money: plan_ai_image (or an edit plan) gives the estimate and asks the owner; until approved, build what the free tools can.` : " All free."} Now build it with compose_layers, look at your render, then critique_design.`;
      },
    },
    {
      name: "finish_ad_job",
      description: "The ad is ready for the owner: name the piece to show and say in two lines what the idea is. Returns what the job cost, by phase. Nothing is sent: the owner approves, rejects or asks for a fix.",
      schema: z.object({ piece_id: z.string().min(4).max(80), summary: z.string().min(10).max(600) }),
      inputSchema: { type: "object", properties: { piece_id: { type: "string" }, summary: { type: "string" } }, required: ["piece_id", "summary"] },
      run: async (i: { piece_id: string; summary: string }) => {
        const j = openJob(ws);
        if (!j) return "No open job.";
        if (!j.pieces.includes(i.piece_id)) return `Not finished: piece ${i.piece_id} was not made in this job (made: ${j.pieces.join(", ") || "none"}).`;
        finishJob(ws, j.id);
        const c = jobCost(ws, j.id)!;
        const done = getJob(ws, j.id)!;
        return `Job ${j.id} is ready for the owner (piece ${i.piece_id}). Cost so far: $${c.total.toFixed(4)} (planning $${c.by.planning.toFixed(4)}, creative $${c.by.creative.toFixed(4)}, images $${c.by.images.toFixed(4)}, critique $${c.by.critique.toFixed(4)}, fixes $${c.by.fixes.toFixed(4)}). Method: ${done.method?.methods.join(" + ") ?? "not recorded"}. Tell the owner what you made and why, in two lines.`;
      },
    },
  ] as unknown as ToolImpl[];
}

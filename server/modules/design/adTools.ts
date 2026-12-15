/**
 * 7D.4 part 6: the designer's photo-to-ad tools. They wrap the existing method (directions, compose, critic)
 * into one job she runs herself: understand the task, read the photo she has seen, choose a direction
 * before anything is made, choose how to make it, produce, have it critiqued, fix once, hand it to the owner.
 */
import { z } from "zod";
import type { ToolImpl } from "../../llm";
import { chooseMethod, contextForJob, finishJob, getJob, jobCost, METHODS, openJob, PAID_METHODS, setPhoto, startJob, type Method } from "./adJob";
import { seeAsset } from "../visual/see";
import { deliveryText, PLATFORMS, type Platform } from "./delivery";

const BRIEF_KEYS = ["sells", "audience", "goal", "stopper", "desire", "unique"] as const;

export function adTools(ws: string): ToolImpl[] {
  return [
    {
      name: "start_ad_job",
      description:
        "Start an ad from the owner's photo. Write down what you understood: what the business sells here (sells), for whom (audience), the business goal (goal), what will make a viewer stop scrolling (stopper), what will make them want it (desire), what is unique to this business (unique). Write \"unknown\" for anything the owner did not say and you cannot find in the business's profile: never invent it; ask the owner if it matters. Returns this owner's earlier decisions and this business's learnings to work from. Free.",
      schema: z.object({ request: z.string().min(3).max(2000), media_id: z.string().min(4).max(64), platform: z.enum(Object.keys(PLATFORMS) as [Platform, ...Platform[]]).optional(), ...Object.fromEntries(BRIEF_KEYS.map((k) => [k, z.string().min(1).max(400)])) }),
      inputSchema: {
        type: "object",
        properties: { request: { type: "string", description: "What the owner asked, in their words" }, media_id: { type: "string", description: "The owner's photo" }, platform: { type: "string", enum: Object.keys(PLATFORMS), description: "Where it will be published, when the owner said so (else read from their words; Instagram feed by default)" }, ...Object.fromEntries(BRIEF_KEYS.map((k) => [k, { type: "string" }])) },
        required: ["request", "media_id", ...BRIEF_KEYS],
      },
      run: async (i: Record<string, string>) => {
        const { getMedia } = await import("../studio");
        const m = getMedia(ws, i.media_id);
        if (!m || !/^image\//.test(m.mime)) return "Not started: that photo is not among this business's photos. Ask the owner to send it.";
        const j = startJob(ws, { request: i.request, mediaId: i.media_id, platform: i.platform as Platform | undefined, brief: Object.fromEntries(BRIEF_KEYS.map((k) => [k, i[k]])) as never });
        const ask = j.brief.unknowns.length ? `\nNot known: ${j.brief.unknowns.join(", ")}. If any of these changes the idea, ask the owner one short question; otherwise go on and say what you assumed.` : "";
        const { studioStatus } = await import("./studioStatus");
        return `Job ${j.id} started.${ask}\n\n${deliveryText(j.delivery!)}\nEvery piece of this job is made in ${j.delivery!.format} (${j.delivery!.width}x${j.delivery!.height}); the delivered file is checked.\n\n${await studioStatus(ws)}\n\n${contextForJob(ws)}\n\nNext: use_photo on ${i.media_id}, look at it, then assess_photo.`;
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
        return `Reading saved. Measured: ${measured.width}x${measured.height}, ${word}.\n${measured.findings.map((f) => `- ${f.check}: ${f.verdict}, ${f.detail}`).join("\n")}\nNext: three CONCEPTS that differ in substance, before anything is made. Two ways, choose by need: write them yourself with propose_directions (free; each with its concept: insight, need, promise, seen, copyRole, execution, costEstimate), or, when the idea is not clear to you, ask_concept_team once (Alon finds the insight and the idea, Adi the copy's role, in ONE call, ~$0.05-0.15). Then choose one. The photo again:${seeAsset(i.asset_id)}`;
      },
    },
    {
      name: "ask_concept_team",
      description:
        "Ask Alon (creative lead) and Adi (copywriter) for three advertising concepts for this job, in ONE combined call (not three agent turns): Alon finds the human insight and the idea, Adi says what the words do. Each concept comes with the craft fields, so you can weigh and choose it like your own directions. Use it once, when the idea is not clear to you; when it is, write the concepts yourself with propose_directions (free). Costs one model call; reads your brief, your photo reading and the business's verified facts.",
      schema: z.object({ question: z.string().min(10).max(800), principle: z.string().max(200).optional(), emotion: z.string().max(200).optional(), composition: z.string().max(200).optional(), execution: z.string().max(200).optional() }),
      inputSchema: {
        type: "object",
        properties: {
          question: { type: "string", description: "What you need from them: where the idea is stuck, what the owner cares about" },
          principle: { type: "string", description: "References by principle (short words, English reaches most of the library)" },
          emotion: { type: "string", description: "References by the feeling wanted" },
          composition: { type: "string", description: "References by composition" },
          execution: { type: "string", description: "References by execution style" },
        },
        required: ["question"],
      },
      run: async (i: { question: string; principle?: string; emotion?: string; composition?: string; execution?: string }) => {
        const j = openJob(ws);
        if (!j) return "No open job: start_ad_job first.";
        if (!j.photo) return "Read the photo first (assess_photo): the concepts start from what is in it.";
        if (j.directionsId) return "Not asked: this job already has its concepts. Choose among them, or write new ones yourself with propose_directions.";
        const C = await import("./concepts");
        const r = await C.conceptTeam(ws, j, i.question, { principle: i.principle, emotion: i.emotion, composition: i.composition, execution: i.execution });
        if (!r.ok) return `The team's concepts were not accepted:\n- ${r.problems.join("\n- ")}\nWrite the concepts yourself with propose_directions (they are not asked twice).`;
        const { linkDirections } = await import("./adJob");
        linkDirections(ws, j.id, r.id);
        return `Concepts from Alon and Adi saved (${r.id}), in a shuffled order:\n${r.shown.map((d, k) => `${k}. ${d.name}\n   insight: ${d.concept!.insight}\n   need: ${d.concept!.need}\n   promise: ${d.concept!.promise}\n   idea: ${d.idea}\n   seen: ${d.concept!.seen}\n   copy's role: ${d.concept!.copyRole}\n   feeling: ${d.emotion}\n   execution: ${d.concept!.execution}\n   cost: ${d.concept!.costEstimate}`).join("\n")}\nWeigh them yourself (you are the designer: you may reject all and write your own), then choose_direction with the index and the name.`;
      },
    },
    {
      name: "choose_method",
      description:
        `How this ad will be made, chosen for this photo and this idea (not by the kind of business). Methods (one or a combination): ${METHODS.join(", ")}. ` +
        "Prefer what we have and free tools: the photo itself, local processing, cut-out, a set built in code, type. ai_environment and ai_still_edit cost money: choose them only when they add real artistic value, with paid_reason and why_not_free; then plan_ai_image (the owner approves the cost). After choose_direction.",
      schema: z.object({
        methods: z.array(z.enum(METHODS)).min(1).max(6),
        reason: z.string().min(20).max(800),
        paid_reason: z.string().max(600).optional(),
        why_not_free: z.string().max(600).optional(),
        alternatives: z.array(z.object({ option: z.string().min(2).max(120), verdict: z.string().min(8).max(300) })).max(8).optional(),
      }),
      inputSchema: {
        type: "object",
        properties: {
          methods: { type: "array", items: { type: "string", enum: [...METHODS] } },
          reason: { type: "string" },
          paid_reason: { type: "string" },
          why_not_free: { type: "string" },
          alternatives: {
            type: "array",
            description: "The professional alternatives you weighed (needed when a method's tool is not fully usable here): option and your verdict on it",
            items: { type: "object", properties: { option: { type: "string" }, verdict: { type: "string" } }, required: ["option", "verdict"] },
          },
        },
        required: ["methods", "reason"],
      },
      run: async (i: { methods: Method[]; reason: string; paid_reason?: string; why_not_free?: string; alternatives?: { option: string; verdict: string }[] }) => {
        const j = openJob(ws);
        if (!j) return "No open job: start_ad_job first.";
        // 7D.5: what the chosen methods need, checked in this environment now (not assumed).
        const { toolStates } = await import("./studioStatus");
        const states = await toolStates(ws);
        const NEEDS: Partial<Record<Method, string>> = { background_removal: "cut_out", ai_environment: "make_ai_image", ai_still_edit: "edit_ai_image" };
        const unavailable = i.methods
          .map((m) => ({ m, s: states.find((x) => x.tool === NEEDS[m]) }))
          .filter((x) => x.s && x.s.installed !== true)
          .map((x) => `${x.m}: ${x.s!.tool} ${x.s!.installed === "partly" ? "works only in part here" : "is not usable here"} (${x.s!.note || "not installed"})`);
        const r = chooseMethod(ws, j.id, { methods: i.methods, reason: i.reason, paidReason: i.paid_reason, whyNotFree: i.why_not_free, alternatives: i.alternatives, unavailable });
        if (!r.ok) return `Not recorded: ${r.problem}.`;
        const paid = r.job.method!.methods.filter((m) => PAID_METHODS.has(m));
        return `Method recorded: ${r.job.method!.methods.join(" + ")}.${paid.length ? ` ${paid.join(", ")} costs money: plan_ai_image (or an edit plan) gives the estimate and asks the owner; until approved, build what the free tools can.` : " All free."} Now build it with compose_layers, look at your render, then critique_design.`;
      },
    },
    {
      name: "finish_ad_job",
      description:
        "Deliver the job: name the piece (production id) you choose to show the owner and say in two lines what the idea is. The choice is checked: the file's real size must be the job's format; a piece that failed (blocked, or sent back by the critic) cannot replace an earlier one that passed; a piece the critic sent back (fix_first) is delivered as NOT READY (a draft with what is left), never as ready. Returns the cost by phase. Nothing is sent: the owner approves, rejects or asks for a fix.",
      schema: z.object({ piece_id: z.string().min(4).max(80), summary: z.string().min(10).max(600), left: z.string().max(600).optional() }),
      inputSchema: { type: "object", properties: { piece_id: { type: "string" }, summary: { type: "string" }, left: { type: "string", description: "If the piece still needs work: exactly what is left" } }, required: ["piece_id", "summary"] },
      run: async (i: { piece_id: string; summary: string; left?: string }) => {
        const j = openJob(ws);
        if (!j) return "No open job.";
        if (!j.pieces.includes(i.piece_id)) return `Not finished: piece ${i.piece_id} was not made in this job (made: ${j.pieces.join(", ") || "none"}).`;
        const D = await import("./delivery");
        const file = j.delivery ? await D.checkFile(ws, i.piece_id, j.delivery) : null;
        if (file && !file.ok) return `Not finished: ${file.problem}. A piece in another format is not this job's delivery: make it in ${j.delivery!.format}.`;
        const vs = await D.versionsOf(ws, j.pieces);
        const judged = D.judgeSelection(vs, i.piece_id);
        if (!judged.ok) return `Not finished: ${judged.why}.`;
        if (!judged.ready && (i.left ?? "").trim().length < 10) return `Not finished as ready: ${judged.why}. Fix it if you still can, or deliver it as a draft that is not ready: call finish_ad_job again with left = exactly what is left.`;
        finishJob(ws, j.id, { pieceId: i.piece_id, ready: judged.ready, why: judged.ready ? judged.why : `${judged.why}; left: ${(i.left ?? "").trim()}`, file: file ? { width: file.width, height: file.height, mediaId: file.mediaId } : undefined });
        const c = jobCost(ws, j.id)!;
        const done = getJob(ws, j.id)!;
        const state = judged.ready ? "ready for the owner" : `delivered as NOT READY (${judged.why})`;
        return `Job ${j.id}: piece ${i.piece_id} ${state}${file ? `, file ${file.width}x${file.height} checked` : ""}. Cost so far: $${c.total.toFixed(4)} (planning $${c.by.planning.toFixed(4)}, creative $${c.by.creative.toFixed(4)}, images $${c.by.images.toFixed(4)}, critique $${c.by.critique.toFixed(4)}, fixes $${c.by.fixes.toFixed(4)}). Method: ${done.method?.methods.join(" + ") ?? "not recorded"}. Tell the owner what you made and why, in two lines${judged.ready ? "" : ", and say plainly that it is not ready yet and what is left"}.`;
      },
    },
  ] as unknown as ToolImpl[];
}

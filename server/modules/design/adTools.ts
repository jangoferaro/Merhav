/**
 * 7D.4 part 6: the designer's photo-to-ad tools. They wrap the existing method (directions, compose, critic)
 * into one job she runs herself: understand the task, read the photo she has seen, choose a direction
 * before anything is made, choose how to make it, produce, have it critiqued, fix once, hand it to the owner.
 */
import { presentedLines } from "../../profession/creative/presentation";
import { creativeFreedom } from "../../profession/creative/switches";
import { z } from "zod";
import type { ToolImpl } from "../../llm";
import { carryDirection, conceptStep, logConcept, TEAM_ROUNDS, chooseMethod, contextForJob, finishJob, getJob, jobCost, METHODS, openJob, PAID_METHODS, setPhoto, startJob, type Method } from "./adJob";
import { seeAsset } from "../visual/see";
import { deliveryText, PLATFORMS, type Platform } from "./delivery";
import { peerNames } from "./peers";
import { workspaceLocale } from "../../locale";
import { takesOutputLanguage } from "../../upgrades/coreTexts";
import { GRAMMAR_CLAUSES, isLocale, languageName } from "../../../shared/locale";

const BRIEF_KEYS = ["sells", "audience", "goal", "stopper", "desire", "unique"] as const;

/** T19: the explicit output language argument of start_ad_job, offered only on the Hebrew language rule v3. */
const LANGUAGE_ARG = {
  type: "string",
  enum: ["he", "it", "en"],
  description: "Only if the owner explicitly asked for the ad in another language: that language.",
} as const;

export function adTools(ws: string): ToolImpl[] {
  // T9: the concept team as this business has it (never a fixed "Alon and Adi").
  const peers = peerNames(ws);
  const market = workspaceLocale(ws);
  // T19: unreleased by default; with it off the tool is byte-identical to before.
  const withLanguage = takesOutputLanguage(ws, market);
  return [
    {
      name: "start_ad_job",
      description:
        "Start an ad from the owner's photo. Write down what you understood: what the business sells here (sells), for whom (audience), the business goal (goal), what will make a viewer stop scrolling (stopper), what will make them want it (desire), what is unique to this business (unique). Write \"unknown\" for anything the owner did not say and you cannot find in the business's profile: never invent it; ask the owner if it matters. Returns this owner's earlier decisions and this business's learnings to work from. Free.",
      schema: z.object({ kind: z.enum(["new", "adapt"]).optional(), request: z.string().min(3).max(2000), media_id: z.string().min(4).max(64).optional(), platform: z.enum(Object.keys(PLATFORMS) as [Platform, ...Platform[]]).optional(), ...(withLanguage ? { language: z.enum(["he", "it", "en"]).optional() } : {}), ...Object.fromEntries(BRIEF_KEYS.map((k) => [k, z.string().min(1).max(400)])) }),
      inputSchema: {
        type: "object",
        properties: { kind: { type: "string", enum: ["new", "adapt"], description: `new: a new campaign or a new original ad (it starts with the concept step: ${peers.creative} and ${peers.copywriter}). adapt: a price change, another size, a text fix, or an existing campaign adapted (no new concept). Default new.` }, request: { type: "string", description: "What the owner asked, in their words" }, media_id: { type: "string", description: "The owner's photo (leave it out when the owner gave no photo: never use another picture as theirs)" }, platform: { type: "string", enum: Object.keys(PLATFORMS), description: "Where it will be published, when the owner said so (else read from their words; Instagram feed by default)" }, ...(withLanguage ? { language: LANGUAGE_ARG } : {}), ...Object.fromEntries(BRIEF_KEYS.map((k) => [k, { type: "string" }])) },
        required: ["request", ...BRIEF_KEYS],
      },
      run: async (i: Record<string, string>) => {
        const { getMedia } = await import("../studio");
        // 7D.12: a job may start without a photo (the owner gave none); a photo named must be one of theirs.
        if (i.media_id) {
          const m = getMedia(ws, i.media_id);
          if (!m || !/^image\//.test(m.mime)) return "Not started: that photo is not among this business's photos. Ask the owner to send it.";
        }
        const language = withLanguage && (i.language === "he" || i.language === "it" || i.language === "en") && i.language !== market ? i.language : undefined;
        const j = startJob(ws, { kind: i.kind === "adapt" ? "adapt" : "new", request: i.request, mediaId: i.media_id ?? "", platform: i.platform as Platform | undefined, brief: Object.fromEntries(BRIEF_KEYS.map((k) => [k, i[k]])) as never, ...(language ? { language } : {}) });
        // T19: an output language the owner asked for: its writing rule, in this turn already (later requests carry it in the system prompt).
        const name = language === "en" ? "English" : languageName(language);
        const target = language ? `\nThe owner asked for this ad in ${name}: write its words in ${name}.${isLocale(language) ? GRAMMAR_CLAUSES[language] : ""}` : "";
        const ask = j.brief.unknowns.length ? `\nNot known: ${j.brief.unknowns.join(", ")}. If any of these changes the idea, ask the owner one short question; otherwise go on and say what you assumed.` : "";
        // Studio close-out: an adaptation of a delivered piece keeps what that piece was made from (adapt.ts) and starts in
        // production; its answer is the adaptation card, not the planning of a new ad.
        const A = await import("./adapt");
        // Spot2-1: the request's money and what is kept first for the formats still missing ("" outside a plan).
        const planText = (await import("./requestPlan")).planLine(ws);
        const plan = planText ? `\n\n${planText}` : "";
        if (j.kind === "adapt" && A.inheritForAdapt(ws, j.id)) {
          const kept = getJob(ws, j.id)!;
          return `Job ${j.id} started.${ask}${target}\n\n${deliveryText(kept.delivery!)}\nEvery piece of this job is made in ${kept.delivery!.format} (${kept.delivery!.width}x${kept.delivery!.height}); the delivered file is checked.\n\n${contextForJob(ws)}\n\n${await A.adaptCard(ws, kept)}${plan}`;
        }
        const { studioStatus } = await import("./studioStatus");
        return `Job ${j.id} started.${ask}${target}\n\n${deliveryText(j.delivery!)}\nEvery piece of this job is made in ${j.delivery!.format} (${j.delivery!.width}x${j.delivery!.height}); the delivered file is checked.\n\n${await studioStatus(ws)}\n\n${contextForJob(ws)}${plan}\n\n${i.media_id ? `Next: use_photo on ${i.media_id}, look at it, then assess_photo.` : "There is no owner photo for this job: nothing may be presented as the owner's photo or their real product. Next: ask_concept_team."}`;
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
        return `Reading saved. Measured: ${measured.width}x${measured.height}, ${word}.\n${measured.findings.map((f) => `- ${f.check}: ${f.verdict}, ${f.detail}`).join("\n")}\nNext: ${j.kind === "adapt" ? "an adaptation needs no new concept: write the direction with propose_directions (it keeps the campaign's idea), choose it, then choose_method." : `the concept step: ask_concept_team (${peers.creative} finds the insight and the idea, ${peers.copywriter} the copy's role, in ONE call). Then weigh their concepts and choose one with your reason, or reject them in writing.`} The photo again:${seeAsset(i.asset_id)}`;
      },
    },
    {
      name: "ask_concept_team",
      description:
        `Ask ${peers.creative} (creative lead) and ${peers.copywriter} (copywriter) for ${creativeFreedom() ? "one to three advertising concepts (one is enough when it is the right one)" : "three advertising concepts"} for this job, in ONE combined call (not three agent turns): ${peers.creative} finds the human insight and the idea, ${peers.copywriter} says what the words do. Each concept comes with the craft fields, so you can weigh and choose it like your own directions. In a new ad (a new campaign or a new original ad) this is the concept step, before anything else: you then weigh their concepts as the art director and choose one with your reason, or reject them in writing (reject_concepts) and ask again or write your own. Not for an adaptation (price, size, text, an existing campaign). Costs one model call; reads your brief, your photo reading, the business's verified facts and the references retrieved for this brief.`,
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
        if (!j.photo && j.mediaId) return "Read the photo first (assess_photo): the concepts start from what is in it.";
        const step = conceptStep(j);
        if (!step.askTeam) {
          // T21 (G083): a price-only change keeps the previous ad's direction (no model call); she chooses it.
          const kept = carryDirection(ws, j);
          if (kept) return `Not asked: ${step.why}. The previous ad's direction is on the table (${kept.directionsId}): 0. ${kept.direction.name}: ${kept.direction.idea}\nChoose it with choose_direction (index 0, its name, why it still fits), then change only the price.`;
          return `Not asked: ${step.why}.`;
        }
        // 7D.5-D: a second round carries the designer's written rejection of the first.
        const rejected = j.concepts.filter((c) => c.outcome === "rejected").at(-1);
        const question = rejected ? `${i.question}\n${peers.designer} rejected your previous concepts: ${rejected.reason}` : i.question;
        const C = await import("./concepts");
        const facets = { principle: i.principle, emotion: i.emotion, composition: i.composition, execution: i.execution };
        // CREATIVE_FREEDOM (round 2, gap 2): the team's own rejected concepts go back with the rejection (no new call).
        const earlier = creativeFreedom() && rejected?.source === "team" ? ((await import("./directions")).getDirections(ws, rejected.directionsId)?.directions ?? []) : [];
        const r = earlier.length ? await C.conceptTeam(ws, j, question, facets, { earlier }) : await C.conceptTeam(ws, j, question, facets);
        if (!r.ok) {
          logConcept(ws, j.id, { source: "team", outcome: "failed", directionsId: "", reason: r.problems.join("; ").slice(0, 600) });
          return `The team's concepts were not accepted:\n- ${r.problems.join("\n- ")}\nWrite the concepts yourself with propose_directions.`;
        }
        const { linkDirections } = await import("./adJob");
        linkDirections(ws, j.id, r.id);
        logConcept(ws, j.id, { source: "team", outcome: "offered", directionsId: r.id });
        // Gap 4 (permissions; on for everyone since the switch separation): a paused or unpermitted member is not
        // credited; a neutral voice wrote in their place. With every member available the line is as it always was.
        const who = C.conceptMembers(ws).map((m) => (m.neutral ? `${m.name.toLowerCase()} (${m.role === "creative" ? peers.creative : peers.copywriter} is ${m.neutral === "paused" ? "paused" : "without permission"})` : m.role === "creative" ? peers.creative : peers.copywriter)).join(" and ");
        return `Concepts from ${who} saved (${r.id}), in a shuffled order:\n${r.shown.map((d, k) => `${k}. ${d.name}\n   insight: ${d.concept!.insight}\n   need: ${d.concept!.need}\n   promise: ${d.concept!.promise}\n   idea: ${d.idea}\n   seen: ${d.concept!.seen}${presentedLines(d.concept).map((l) => `\n   ${l}`).join("")}\n   copy's role: ${d.concept!.copyRole}\n   feeling: ${d.emotion}\n   execution: ${d.concept!.execution}\n   cost: ${d.concept!.costEstimate}`).join("\n")}\nWeigh them yourself as the art director: choose one with choose_direction (index, name and why), or reject them all with reject_concepts (why, and whether the team tries again or you write your own).`;
      },
    },
    {
      // 7D.5-D: the designer's critique of the team's concepts is a real step, written down.
      name: "reject_concepts",
      description: `Reject all the concepts on the table (the team's or yours), in writing: what is wrong with them for this brief (the insight, the promise, the idea, the fit), not only taste. next: ask_team_again (${peers.creative} and ${peers.copywriter} get your reason; at most ${TEAM_ROUNDS} team rounds in a job) or write_own (then propose_directions).`,
      schema: z.object({ directions_id: z.string().min(2).max(80), reason: z.string().min(30).max(800), next: z.enum(["ask_team_again", "write_own"]) }),
      inputSchema: { type: "object", properties: { directions_id: { type: "string" }, reason: { type: "string", description: "Why none of them works for this brief" }, next: { type: "string", enum: ["ask_team_again", "write_own"] } }, required: ["directions_id", "reason", "next"] },
      run: async (i: { directions_id: string; reason: string; next: "ask_team_again" | "write_own" }) => {
        const j = openJob(ws);
        if (!j) return "No open job: start_ad_job first.";
        if (j.directionsId !== i.directions_id) return `Not rejected: the concepts on the table are ${j.directionsId || "none"}.`;
        const teamRounds = j.concepts.filter((c) => c.source === "team" && (c.outcome === "offered" || c.outcome === "failed")).length;
        if (i.next === "ask_team_again" && teamRounds >= TEAM_ROUNDS) return `Not rejected that way: the team already gave ${teamRounds} rounds. Reject with next write_own, or choose one.`;
        const { linkDirections } = await import("./adJob");
        const from = j.concepts.filter((c) => c.directionsId === i.directions_id).at(-1)?.source ?? "designer";
        logConcept(ws, j.id, { source: from, outcome: "rejected", directionsId: i.directions_id, reason: i.reason.trim(), next: i.next });
        linkDirections(ws, j.id, "");
        return i.next === "ask_team_again" ? `Rejected and recorded. ask_concept_team: your reason goes to ${peers.creative} and ${peers.copywriter}.` : "Rejected and recorded. Write your own concepts with propose_directions.";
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
        return `Job ${j.id}: piece ${i.piece_id} ${state}${file ? `, file ${file.width}x${file.height} checked` : ""}. Cost so far: $${c.total.toFixed(4)} (planning $${c.by.planning.toFixed(4)}, creative $${c.by.creative.toFixed(4)}, images $${c.by.images.toFixed(4)}, critique $${c.by.critique.toFixed(4)}, fixes $${c.by.fixes.toFixed(4)}). Method: ${done.method?.methods.join(" + ") ?? "not recorded"}. Tell the owner what you made and why, in two lines${judged.ready ? "" : ", and say plainly that it is not ready yet and what is left"}. If the owner's message asked for more (another format, an update of an earlier piece), start the next job now with start_ad_job kind adapt: one format per job, and only delivered pieces count as done.`;
      },
    },
  ] as unknown as ToolImpl[];
}

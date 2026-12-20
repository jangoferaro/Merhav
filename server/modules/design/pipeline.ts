/**
 * 7D.8 part 2: the reduced production path, local and not wired to customers.
 *
 * The agent loop (Tamar with tools) re-reads the whole conversation on every step: run 02 made 10 model calls of
 * the main model for one ad ($0.59). Here code runs the order of the work and the designer is asked only where
 * judgement is needed, in one structured call each:
 *
 *   1. plan     Tamar (main model, with the photo): the brief, her reading of the photo, the question to the team.
 *               Code: start_ad_job, use_photo, assess_photo (the free measurement), exactly as the tools do.
 *   2. concepts Alon and Adi (conceptTeam, one call), unchanged.
 *   3. produce  Tamar: weighs the concepts and chooses one (or rejects them in writing), chooses the method, writes
 *               the processing recipes and the layer document. Code: choose_direction, choose_method, process_image
 *               and cut_out, compose_layers (render, measured check, local autofix).
 *   4-5. critique  the blind viewer and the judge, run by code on the render (autoCritique), unchanged.
 *   6. fix      only when the critic sent it back: Tamar gets the critique and the layer list and sends the changes;
 *               code applies them with revise_layers, renders, checks, and the critic looks again if the job's money
 *               allows it (otherwise the render is kept as an uncritiqued draft).
 *
 * So a critiqued first version takes five calls of the main model; a fix is the sixth (and its re-critique two
 * more). Every mechanism of the tools stays: the same tools run (render limits, the measured check, the critic's
 * policy and limits, the paid-method permission, delivery checks, the budget reservation of every call). The end
 * is written by code from the records (ownerMessage.ts), so a job whose money ran out still ends with its pieces
 * saved and a true status.
 */
import { z } from "zod";
import { generateStructured, isBudgetStop, type ToolImpl } from "../../llm";
import { db, now } from "../../db";
import { workspaceLocale } from "../../locale";
import { memoriesPrompt } from "../memory";
import { listAgents } from "../agents";
import { creativeFreedom } from "../../profession/creative/switches";
import { freeDesignerInstructions } from "../../profession/creative/freeText";
import { buildDelivery, deliveryText, type Platform } from "./delivery";
import { METHODS, PAID_METHODS, carryDirection, codeClosedJobs, getJob, openJob, type AdJob } from "./adJob";
import { allowance, spentThisMonth } from "../visual/spend";
import { learningsFor, learningsText } from "./learnings";
import { visualLanguageText } from "./visualLanguage";
import { photoForTeam } from "./concepts";
import { designTools, MAX_ROUNDS_PER_PIECE } from "./tools";
import { LAYER_HELP, layerHelp } from "./visualTools";
import { jobStatusMessage } from "./ownerMessage";
import { FIX_TYPES } from "./blindCritic";
import { FIX_TYPE_INFO, fixTypesOpen, fixTypesText } from "./fixTypes";
import { headroom } from "../economy/budget";
// 7D.15 K2: professional guidance, behind PROFESSIONAL_GUIDANCE (default off; off = every prompt byte-identical).
import { studioAdvice } from "../../studio7d15/studioGuidance";
import * as T from "../../profession/design/pipelineHooks";
import { structuredSystem, designerPhoto } from "../../profession/design/advise";
import { tamarMode } from "../../profession/design/mode";
import { inPipeline } from "../../profession/design/chat";
import { catalogPerson, peerNames } from "./peers";

const BRIEF = z.object({ sells: z.string(), audience: z.string(), goal: z.string(), stopper: z.string(), desire: z.string(), unique: z.string() });
export const PlanOut = z.object({
  kind: z.enum(["new", "adapt"]),
  brief: BRIEF,
  photo: z.object({ composition: z.string(), light: z.string(), color_texture: z.string(), product_quality: z.string(), distractions: z.string(), commercial_potential: z.string(), improvements: z.string(), brand_fit: z.string() }),
  team_question: z.string(),
  refs: z.object({ principle: z.string(), emotion: z.string(), composition: z.string(), execution: z.string() }),
  // 7D.12: the owner's words that ask for an AI-made picture, if any (code checks they are really the owner's words).
  ai_picture: z.object({ required: z.boolean(), owner_words: z.string() }).default({ required: false, owner_words: "" }),
  // 7D.12: the owner's words that ask to be asked before any spend, if any.
  ask_before_spend: z.object({ required: z.boolean(), owner_words: z.string() }).default({ required: false, owner_words: "" }),
});
/** 7D.12: the planner's quote is the owner's only if it is in the request (spacing and case aside). */
export function ownerAskedForAi(request: string, a: { required: boolean; owner_words: string }): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/["'`“”«»״׳]/g, "").replace(/\s+/g, " ").trim();
  const w = norm(a.owner_words);
  return a.required && w.length >= 3 && norm(request).includes(w);
}
export const ProduceOut = z.object({
  decision: z.enum(["choose", "reject"]),
  index: z.number().int(),
  name: z.string(),
  reason: z.string(),
  methods: z.array(z.enum(METHODS)),
  method_reason: z.string(),
  // 7D.11: a paid method needs these (choose_method refuses it without them: the reduced path ended with no ad).
  paid_reason: z.string().default(""),
  why_not_free: z.string().default(""),
  alternatives: z.array(z.object({ option: z.string(), verdict: z.string() })).max(8).default([]),
  prep: z.array(z.object({ id: z.string(), tool: z.enum(["process_image", "cut_out", "ai_image", "ai_edit"]), from: z.string(), args_json: z.string() })),
  subject: z.string(),
  rationale: z.string(),
  doc_json: z.string(),
});
export const FixOut = z.object({ fix_type: z.enum(FIX_TYPES), rationale: z.string(), changes_json: z.string(), doc_json: z.string() });

export type PipelineStep = { step: string; at: number; out: string };
export type PipelineResult = {
  jobId: string | null;
  status: "ready" | "not_ready" | "no_piece" | "stopped";
  stoppedBy: "budget" | "error" | null;
  message: string;
  pieceId: string | null;
  mediaId: string | null;
  steps: PipelineStep[];
  calls: { what: string; usd: number }[];
  costUsd: number;
};

const cap = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** The designer's standing context: who she is in this business, what the owner set, the brand. */
export function designerSystem(ws: string): string {
  const a = listAgents(ws).find((x) => x.catalog_key === "designer");
  const he = workspaceLocale(ws) !== "it";
  const name = a?.name ?? catalogPerson(workspaceLocale(ws), "designer");
  const learned = learningsFor(ws, ["owner_pref", "brand_pref", "craft"] as never);
  const lang = visualLanguageText(ws);
  return [
    `You are ${name}, this business's designer and art director. You make ads from the owner's photo: you read the photo, weigh the team's concepts as the art director, choose how to make the piece and build it as a layer document that our engine renders and measures. Code runs the tools in order; you answer each step in one structured answer.`,
    a?.instructions ? `The owner's standing instructions to you:\n${cap(creativeFreedom() ? freeDesignerInstructions(a.instructions) : a.instructions, 3000)}` : "",
    a?.rules ? `Your rules: ${cap(a.rules, 800)}` : "",
    memoriesPrompt(ws),
    learned.length ? `What this business has learned (keep to it unless the brief says otherwise):\n${learningsText(learned)}` : "",
    lang ? `The brand's visual language:\n${cap(lang, 1500)}` : "",
    "Never invent a fact, a price, a date or a contact: state only the verified facts. Write the ad's words in the business's language.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

const json = (s: string): unknown => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};

/** Replaces $photo and $<prep id> with the real asset ids, everywhere in a JSON text. */
export function fillAssets(text: string, ids: Record<string, string>): string {
  return text.replace(/\$([A-Za-z0-9_-]+)/g, (m, k: string) => ids[k] ?? m);
}

let pipelineRuns = 0;
export async function runPipeline(ws: string, input: { request: string; mediaId?: string | null; askOwner?: (r: { requestId: string; summary: string; estimateUsd: number }) => Promise<boolean>; platform?: Platform; maker?: string; fixes?: number; log?: (s: PipelineStep) => void }): Promise<PipelineResult> {
  const t0 = now();
  const steps: PipelineStep[] = [];
  const tools = designTools(ws, input.maker ?? "designer");
  const byName = new Map(tools.map((t) => [t.name, t] as [string, ToolImpl]));
  const call = async (name: string, args: unknown) => {
    const t = byName.get(name);
    if (!t) throw new Error(`no tool ${name}`);
    const parsed = t.schema.safeParse(args);
    let out = parsed.success ? String(await t.run(parsed.data as never)) : `Not run: the input does not fit ${name}: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ").slice(0, 400)}`;
    // The render engine failing (not the document) is retried once: no round was used and nothing was paid.
    if (parsed.success && /the engine failed/.test(out)) out = String(await t.run(parsed.data as never));
    const s = { step: name, at: now(), out };
    steps.push(s);
    input.log?.(s);
    return out;
  };
  const note = (step: string, out: string) => {
    const s = { step, at: now(), out };
    steps.push(s);
    input.log?.(s);
  };
  const system = structuredSystem(ws, designerSystem(ws));
  const delivery = buildDelivery(ws, { request: input.request, platform: input.platform });
  const mediaId = input.mediaId || "";
  const photo = mediaId ? await designerPhoto(ws, mediaId) : null;
  // The design profession (TAMAR_GUIDANCE, default off): one key for this run's hooks.
  const runKey = `${ws}:${t0}:${++pipelineRuns}`;
  const tOn = tamarMode(ws) !== "off";
  if (tOn) inPipeline.add(ws);
  const aiMade: string[] = [];
  let aiAsked = false;
  let askFirst = false;
  let composedDocs = "";
  let stoppedBy: "budget" | "error" | null = null;
  let job: AdJob | null = null;
  const maxFixes = input.fixes ?? Number(process.env.PIPELINE_FIXES ?? 1);
  let subject = "ad";
  let lastMade = "";

  try {
    // 1. plan
    const planT = await T.planHook(ws, !!mediaId);
    const peers = peerNames(ws); // T9: the concept team as this business has it
    const plan = await generateStructured({
      workspaceId: ws,
      feature: "design_plan",
      schema: PlanOut,
      system,
      images: photo ? [photo] : undefined,
      effort: "medium",
      task: "planning",
      maxTokens: 6000,
      minTokens: 3500,
      prompt: [
        `The owner asked: ${input.request}`,
        deliveryText(delivery),
        photo ? "Picture 1 is the owner's photo." : mediaId ? "The owner's photo could not be shown to you: read it from the measurement that follows the plan, and say so." : "The owner gave no photo for this ad. Do not invent one and do not present any picture as the owner's photo or their real product. In every photo field write \"no photo\".",
        `Write the brief (what is sold here, for whom, the goal, what will stop a viewer scrolling, what will make them want it, what is unique to this business; write \"unknown\" for what nobody said and the details do not show), your reading of the photo (be specific to what is in it), and the question you put to ${peers.creative} (the idea) and ${peers.copywriter} (the words). refs: short English words to find references by (may be empty). kind: new for a new ad, adapt for a size, price or text change of an existing one. ai_picture: required true only when the owner's words ask for a picture made by AI; owner_words: those exact words, copied. ask_before_spend: required true only when the owner's words ask to be asked before spending money; owner_words: those exact words, copied.`,
        ...[studioAdvice(ws, "plan", { hasPhoto: !!mediaId }, tOn ? { maxRules: planT.pbMax } : undefined), planT.text].filter(Boolean),
      ].join("\n\n"),
    });
    note("plan", JSON.stringify(plan));
    const aiPic = plan.ai_picture ?? { required: false, owner_words: "" };
    askFirst = ownerAskedForAi(input.request, plan.ask_before_spend ?? { required: false, owner_words: "" });
    aiAsked = ownerAskedForAi(input.request, aiPic);
    if (aiPic.required && !aiAsked) note("ai_picture_unverified", `the plan says the owner asked for an AI picture, but "${aiPic.owner_words.slice(0, 200)}" is not in the owner's words: not counted as a requirement`);
    const started = await call("start_ad_job", { kind: plan.kind, request: input.request, ...(mediaId ? { media_id: mediaId } : {}), platform: delivery.platform, ...plan.brief });
    job = openJob(ws);
    if (!job) return await end("no_piece", started);
    codeClosedJobs.add(job.id);
    let assetId: string | null = null;
    let assessed = "There is no owner photo for this ad (the owner gave none). Nothing may be presented as the owner's photo or their real product.";
    if (mediaId) {
      const used = await call("use_photo", { media_id: mediaId });
      assetId = /Asset (\S+):/.exec(used)?.[1] ?? null;
      if (!assetId) return await end("no_piece", used);
      assessed = await call("assess_photo", { asset_id: assetId, ...plan.photo });
    }

    // 2. concepts. T21 (G083): a price-only change (job kind adapt and only a price differs from the previous job's
    // verified facts: structured state, signals.priceOnly) does not call the concept team; the previous job's chosen
    // direction is carried as the one direction, with no model call. Without one to carry, the team is asked as before.
    const ask = async (question: string) => call("ask_concept_team", { question, ...Object.fromEntries(Object.entries(plan.refs).filter(([, v]) => v.trim())) });
    const kept = carryDirection(ws, job);
    if (kept) note("concepts_carried", `price-only change: the concept team was not called; direction "${kept.direction.name}" carried from job ${kept.fromJob} (${kept.directionsId})`);
    let concepts = kept ? `0. ${kept.direction.name}\n   idea: ${kept.direction.idea}\n   composition: ${kept.direction.composition}\n   typography: ${kept.direction.typography}\n   colour: ${kept.direction.color}\n   imagery: ${kept.direction.imagery}` : await ask(plan.team_question);

    // 3. produce (one written rejection may send the team back once)
    let made = "";
    for (let round = 0; round < 2 && !made; round++) {
      job = getJob(ws, job!.id)!;
      if (!job.directionsId) return await end("no_piece", concepts);
      const produceT = await T.produceHook(ws, { job, assetId });
      const p = await generateStructured({
        workspaceId: ws,
        feature: "design_produce",
        schema: (produceT.text ? T.extendProduce(ProduceOut) : ProduceOut) as typeof ProduceOut,
        system: `${system}\n\n${layerHelp(workspaceLocale(ws))}`,
        images: photo ? [photo] : undefined,
        effort: "high",
        task: "creative",
        maxTokens: 12000,
        minTokens: 8000,
        prompt: [produceprompt(job, assetId, assessed, concepts, byName, round > 0, aiAsked, !!kept), studioAdvice(ws, "produce", { hasPhoto: !!assetId, kind: job.kind }, tOn ? { maxRules: produceT.pbMax } : undefined), produceT.text].filter(Boolean).join("\n\n"),
      });
      // 7D.10: the whole answer, the layer document included, is evidence (shortened only where it is displayed).
      note("produce", JSON.stringify(p));
      if (produceT.text) note("judgement_produce", T.afterProduce(ws, runKey, p as never));
      if (p.decision === "reject" && round === 0 && !kept) {
        const r = await call("reject_concepts", { directions_id: job.directionsId, reason: p.reason, next: "ask_team_again" });
        if (/^Rejected/.test(r)) {
          concepts = await ask(`${plan.team_question}\n${p.reason}`);
          continue;
        }
      }
      // A carried direction is the only one on the table: it is chosen by its own index and name (no team to reject to).
      let chosen = await call("choose_direction", kept ? { directions_id: job.directionsId, index: 0, name: kept.direction.name, reason: p.reason } : { directions_id: job.directionsId, index: p.index, name: p.name, reason: p.reason });
      // The index and the name disagree: the name is what she weighed, so the choice follows the name (the check
      // itself stays; it says which index that name has).
      const byNameIdx = /that one is index (\d+)/.exec(chosen)?.[1];
      if (byNameIdx) chosen = await call("choose_direction", { directions_id: job.directionsId, index: Number(byNameIdx), name: p.name, reason: p.reason });
      if (!/^Chosen/.test(chosen)) return await end("no_piece", chosen);
      let paidAllowed = true;
      const m = await call("choose_method", { methods: p.methods, reason: p.method_reason, paid_reason: p.paid_reason, why_not_free: p.why_not_free, alternatives: p.alternatives });
      if (!/^Method recorded/.test(m)) {
        // 7D.11: a method that cannot be recorded (a paid one without its reasons, a tool not usable here without
        // alternatives weighed) no longer ends the job with nothing: the free part of her choice is made, and why is said.
        // What can be recorded now: no paid method without its reasons, no method whose tool is not fully usable here
        // (its prep steps still run: a cut-out by shape or colour still works when the model is missing).
        const { toolStates } = await import("./studioStatus");
        const states = await toolStates(ws);
        const NEEDS: Partial<Record<string, string>> = { background_removal: "cut_out", ai_environment: "make_ai_image", ai_still_edit: "edit_ai_image" };
        const usable = (x: string) => !NEEDS[x] || states.find((t) => t.tool === NEEDS[x])?.installed === true;
        const free = p.methods.filter((x) => !PAID_METHODS.has(x) && usable(x));
        const dropped = p.methods.filter((x) => !free.includes(x));
        const again = free.length ? await call("choose_method", { methods: free, reason: `${p.method_reason} (recorded without ${dropped.join(", ")}: ${m.replace(/^Not recorded: /, "").slice(0, 240)})`, alternatives: p.alternatives }) : m;
        note("method_narrowed", `${m}\n→ ${again}`);
        paidAllowed = !dropped.some((x) => PAID_METHODS.has(x as never));
        if (!/^Method recorded/.test(again)) return await end("no_piece", again);
      }
      const ids: Record<string, string> = assetId ? { photo: assetId } : {};
      for (const s of p.prep) {
        const args = json(fillAssets(s.args_json || "{}", ids)) as Record<string, unknown> | null;
        const from = ids[s.from.replace(/^\$/, "")] ?? s.from;
        const key = s.id.replace(/^\$/, "");
        if ((s.tool === "ai_image" || s.tool === "ai_edit") && !paidAllowed) {
          // 7D.12: a paid method that could not be recorded is not made either (no picture paid behind a refusal).
          note("ai_skipped", `${s.id}: not made: the paid method behind it was not recorded`);
          if (ids[s.from.replace(/^\$/, "")]) ids[s.id.replace(/^\$/, "")] = ids[s.from.replace(/^\$/, "")];
          continue;
        }
        if (s.tool === "ai_image" || s.tool === "ai_edit") {
          // 7D.11: an AI picture or edit is planned (free), and made only when the owner's standing allowance
          // approves its cost; otherwise its plan waits for the owner and the step stands in for its source.
          const spec = ((args?.spec as Record<string, unknown>) ?? {}) as Record<string, unknown>;
          const purpose = String(args?.purpose ?? "for this ad").slice(0, 300);
          const edit = s.tool === "ai_edit";
          const full = edit ? { sourceId: from, ...spec } : spec;
          const plan = await call(edit ? "plan_ai_edit" : "plan_ai_image", { spec: full, purpose, ...(askFirst ? { owner_asks_first: true } : {}) });
          const had = /Already made for this business with the same brief: asset (\S+) /.exec(plan)?.[1];
          let req = /Spend request ([a-f0-9]{16}): approved/.exec(plan)?.[1];
          // 7D.12: a request that waits is put to the owner when the caller can ask them now; only their answer approves it.
          const waiting = /Spend request ([a-f0-9]{16}): awaiting/.exec(plan)?.[1];
          if (!req && waiting && input.askOwner) {
            const { requests, decideSpend } = await import("../visual/spend");
            const r = requests(ws).find((x) => x.id === waiting);
            const yes = r ? await input.askOwner({ requestId: waiting, summary: r.summary, estimateUsd: r.estimateUsd }) : false;
            if (r) decideSpend(ws, waiting, yes, "owner");
            note(yes ? "owner_approved_spend" : "owner_declined_spend", `${waiting}: ${r?.summary ?? ""} (up to $${r?.estimateUsd ?? "?"})`);
            if (yes) req = waiting;
          }
          let made: string | undefined = had;
          if (!made && req) {
            const out = await call(edit ? "edit_ai_image" : "make_ai_image", { request_id: req, spec: full });
            made = (edit ? /final (\S+)\./ : /sized (\S+) \(/).exec(out)?.[1];
            if (!made) note("ai_not_made", out);
          } else if (!made) note("ai_awaiting_owner", plan.slice(0, 1200));
          if (made) aiMade.push(made);
          // Without a source picture (no photo) a missing AI picture stands for nothing: the document must work without it.
          const stand = made ?? (from && !from.startsWith("$") ? from : undefined);
          if (stand) ids[key] = stand;
          continue;
        }
        const out = await call(s.tool, { ...(args ?? {}), asset_id: from });
        const id = s.tool === "cut_out" ? /Cut-out (\S+) \(/.exec(out)?.[1] : /Final asset (\S+) \(/.exec(out)?.[1];
        if (id) ids[key] = id;
      }
      const filled = fillAssets(p.doc_json, ids);
      composedDocs += filled;
      const doc = json(filled);
      made = await call("compose_layers", { format: delivery.format, subject: p.subject, request: input.request, rationale: p.rationale, doc: doc ?? {}, directions_id: job.directionsId });
      // A refused document gets one more chance below, as a fix with the whole document.
      subject = p.subject;
      if (tOn && made) {
        const m = await T.afterRender(ws, runKey, { made, docJson: filled, format: delivery.format, subject });
        if (m) note("measured", m);
      }
    }

    // 6. fixes
    // T6 (apply only): fix rounds the piece can still render (the per-piece round cap: a first round and one fix).
    let fixRenders = 0;
    const roundsLeft = (k: number) => Math.max(0, Math.min(maxFixes - k, MAX_ROUNDS_PER_PIECE - 1 - fixRenders));
    for (let k = 0; k < maxFixes; k++) {
      const v = verdictOf(made);
      if (v === "ready_for_owner") break;
      if (v === "not_critiqued_budget") break;
      const next = await fixOnce(ws, { call, note, system, subject, made, format: delivery.format, request: input.request, directionsId: getJob(ws, job!.id)?.directionsId, ...(tOn ? { tamar: { runKey, job: getJob(ws, job!.id), roundsLeft: roundsLeft(k) } } : {}) });
      if (next === made) break; // no fix was run (none chosen, or a kind that needs a new round)
      made = next;
      if (tOn && rendered(made)) {
        const m = await T.afterRender(ws, runKey, { made, docJson: composedDocs, format: delivery.format, subject: `${subject}#fix${k + 1}` });
        if (m) note("measured_after_fix", m);
        // T6 (apply only, no call): the existing re-critique of the post-fix render, read in full and decided on.
        fixRenders++;
        const rv = await T.afterFixReview(ws, runKey, { subject, made, roundsLeft: roundsLeft(k + 1), fixOpen: true, jobId: job!.id });
        if (rv) note("post_fix_review", rv);
      }
    }
    // T6 (TAMAR_POSTFIX_LOOK=apply only): her own look at the post-fix render when no call of hers has shown it to her.
    if (tOn) for (const [k, v] of await T.finalLook(ws, runKey, { subject, made, system })) note(k, v);
    lastMade = made;
    return await end(null, "");
  } catch (e) {
    // Whatever stopped it, the job ends with what was made saved and a true status (never an unfinished job).
    stoppedBy = isBudgetStop(e) ? "budget" : "error";
    note("stopped", stoppedBy === "budget" ? "the job's money cannot pay the next model call" : `a step failed: ${(e as Error)?.message ?? e}`.slice(0, 600));
    return await end(null, "");
  } finally {
    if (job) codeClosedJobs.delete(job.id);
    T.endRun(runKey);
    if (tOn) inPipeline.delete(ws);
  }

  async function end(forced: "no_piece" | null, why: string): Promise<PipelineResult> {
    if (forced) note("ended", why.slice(0, 600));
    const j = job ?? openJob(ws);
    // Every call of this run, the plan included (it is made before the job exists).
    const rows = db().prepare("SELECT what, coalesce(cost_usd, est_usd) AS usd FROM budget_ledger WHERE workspace_id = ? AND at >= ? AND state != 'released' ORDER BY at").all(ws, t0) as { what: string; usd: number }[];
    const total = Math.round(rows.reduce((s, r) => s + r.usd, 0) * 1e6) / 1e6;
    // 7D.12: the owner asked for an AI picture: an ad without one does not meet the brief, whatever else it does.
    const unmet = aiAsked && !aiMade.some((id) => composedDocs.includes(id)) ? [workspaceLocale(ws) === "it" ? "manca l’immagine che hai chiesto di creare con l’AI" : "התבקשה תמונה שנוצרה ב-AI והיא לא נוצרה"] : [];
    // The design profession (apply only): no version is ready without the visual check of the final version.
    if (tOn && lastMade) for (const u of T.visualCheckUnmet(ws, runKey, lastMade, verdictOf(lastMade))) {
      unmet.push(u);
      note("requirement_unmet", "the visual check of the final version did not run: not ready");
    }
    if (aiAsked && !aiMade.some((id) => composedDocs.includes(id))) note("requirement_unmet", "the owner asked for an AI picture and the ad has none: not ready");
    const st = j ? await jobStatusMessage(ws, { jobId: j.id, stopped: stoppedBy, close: true, costUsd: total, unmet }) : null;
    const done = j ? getJob(ws, j.id) : null;
    const status: PipelineResult["status"] = !st?.pieceId ? (stoppedBy ? "stopped" : "no_piece") : done?.status === "ready" ? "ready" : "not_ready";
    const said = tOn && status !== "ready" && st?.text ? T.ownerSentence(ws, runKey) : "";
    return {
      jobId: j?.id ?? null,
      status,
      stoppedBy,
      message: said ? `${st!.text}\n\n${said}` : st?.text ?? (workspaceLocale(ws) === "it" ? "Non è stato creato nessun annuncio." : "לא נוצרה מודעה."),
      pieceId: st?.pieceId ?? null,
      mediaId: st?.mediaId ?? null,
      steps,
      calls: rows.map((r) => ({ what: r.what, usd: Math.round(r.usd * 1e6) / 1e6 })),
      costUsd: total,
    };
  }
}
/**
 * One fix, as the art director: Tamar gets her render (the picture), what the check and the critic said, and the
 * layer list, and sends only the changes; code applies them with revise_layers (rendered, checked, and critiqued
 * again by code when the job's money allows). A piece that was not rendered gets its whole document again.
 * Nothing of ours is added: no notes, no scores, no suggested words; only what the tools returned.
 */
export async function fixOnce(
  ws: string,
  o: { call: (name: string, args: unknown) => Promise<string>; note?: (step: string, out: string) => void; system: string; subject: string; made: string; format: string; request: string; directionsId?: string; tamar?: { runKey: string; job: AdJob | null; /** fix calls left, this one included */ roundsLeft?: number } }
): Promise<string> {
  const isRendered = rendered(o.made);
  const layers = isRendered ? await o.call("read_layers", { subject: o.subject }) : "";
  const picId = /\(piece [^,]+, picture ([^,)\s]+)/.exec(o.made)?.[1];
  const pic = picId ? await (o.tamar ? designerPhoto(ws, picId) : photoForTeam(ws, picId)) : null;
  // T6 (apply only): after an earlier fix, this call is her look at its result: also the version before it and the owner's photo.
  const more = pic && o.tamar ? await T.reviewPictures(ws, o.tamar.runKey, o.subject, picId!) : [];
  // 7D.10 part 6: the kinds of fix open for this job (money left, approvals, keys), decided by code.
  const room = headroom(ws);
  const open = fixTypesOpen({ roomUsd: room?.usd ?? null, callUsd: 0.14, imageKey: !!process.env.OPENAI_API_KEY, imageApproved: allowance(ws) - spentThisMonth(ws) > 0, roundsLeft: 0 });
  // 7D.10: a fix is paid for only if its comparison can be paid too. A fix nobody can judge cannot be kept as
  // better (it is never delivered as ready), so its money is wasted: 7D.9 paid $0.13 for a fix it could not judge.
  if (room && isRendered) {
    const { critiquePairWorst } = await import("./blindCritic");
    const { worstCase } = await import("../../llm");
    const { route } = await import("../economy/routing");
    const fixWorst = worstCase(route("design_fix").model, o.system.length + LAYER_HELP.length + Math.min(o.made.length, 9000) + layers.length + 3000, (pic ? 1 : 0) + more.length, 3000);
    const pair = critiquePairWorst({ brief: o.request, rationale: "x".repeat(1200), raw: true, compare: { goals: "x".repeat(600), measured: "x".repeat(1200) } });
    if (room.usd < fixWorst + pair) {
      o.note?.("fix_not_run", `the money left ($${room.usd.toFixed(4)}) cannot pay the fix and its comparison (at least $${(fixWorst + pair).toFixed(4)}): a fix that cannot be judged is not paid for`);
      return o.made;
    }
  }
  const fixT = o.tamar ? await T.fixHook(ws, o.tamar.runKey, { subject: o.subject, job: o.tamar.job, sees: !!pic }) : null;
  const f = await generateStructured({
    workspaceId: ws,
    feature: "design_fix",
    schema: (fixT?.text ? T.extendFix(FixOut) : FixOut) as typeof FixOut,
    system: `${o.system}\n\n${layerHelp(workspaceLocale(ws))}`,
    images: pic ? [pic, ...more.map((m) => m.pic)] : undefined,
    effort: "high",
    task: "fix",
    maxTokens: 6000,
    minTokens: 3000,
    prompt: [
      pic ? "Picture 1 is your render, as the critic saw it." : "",
      more.length ? more.map((m, i) => `Picture ${i + 2} is ${m.what}.`).join(" ") : "",
      `Your piece "${o.subject}" and what came back:\n${cap(o.made.replace(/⟦see:[^⟧]*⟧/g, ""), 9000)}`,
      layers ? `Its layers now:\n${layers}` : "It was not rendered: send the whole corrected document in doc_json and leave changes_json empty.",
      "Fix what the critic and the check found, as the art director: keep the idea unless the critic says the idea itself fails. changes_json: a JSON array of changes for revise_layers ({set:{id,...}}, {remove:\"id\"}, {add:{...}, after:\"id\"|null}, {move:\"id\", after:\"id\"|null}, {doc:{...}}); doc_json empty. rationale: the goals of this fix, one per line, each one checkable in the picture (what changes, where, and why); the critic checks each goal on the new render and compares it with this one.",
      fixTypesText(open),
      "Your fix will be measured by code (did every change land where you asked) and compared by the critic with this version, side by side. It is kept only if it is better; a fix that is not better is dropped and this version stays. If the piece needs a kind of fix that is not open, choose the open kind that helps most and say in rationale what it really needs; or fix_type none with empty changes if no open kind would make it better.",
      studioAdvice(ws, "fix", {}, fixT ? { maxRules: fixT.pbMax } : undefined),
      fixT?.text ?? "",
    ]
      .filter(Boolean)
      .join("\n\n"),
  });
  // 7D.10 part 7: the whole answer is kept as evidence (the display may shorten it, the record does not).
  o.note?.("fix", JSON.stringify(f));
  if (o.tamar && pic) T.sawRender(ws, o.tamar.runKey, picId!);
  const kind = open.find((x) => x.type === f.fix_type);
  if (fixT?.text && o.tamar) {
    const d = T.afterFix(ws, o.tamar.runKey, { subject: o.subject, made: o.made, criticVerdict: verdictOf(o.made), fixOpen: open.some((x) => x.open && FIX_TYPE_INFO[x.type]?.patch), roundsLeft: o.tamar.roundsLeft, f: f as never });
    for (const [k, v] of d.notes) o.note?.(k, v);
    if (!d.run) return o.made;
  }
  if (f.fix_type === "none" || (kind && !kind.open) || (FIX_TYPE_INFO[f.fix_type] && !FIX_TYPE_INFO[f.fix_type].patch)) {
    const why = f.fix_type === "none" ? "Tamar chose no fix: no open kind of fix would make it better" : `Tamar chose ${f.fix_type}, which is ${kind && !kind.open ? `not open (${kind.why})` : "a new production round"}: recorded and offered to the owner, not run`;
    o.note?.("fix_not_run", `${why}. ${f.rationale}`);
    return o.made;
  }
  const changes = json(f.changes_json);
  return isRendered && Array.isArray(changes) && changes.length
    ? o.call("revise_layers", { subject: o.subject, rationale: f.rationale, changes, fix_type: f.fix_type })
    : o.call("compose_layers", { format: o.format, subject: o.subject, request: o.request, rationale: f.rationale, doc: json(f.doc_json) ?? {}, directions_id: o.directionsId });
}

const rendered = (out: string) => /\(piece [^,]+, picture /.test(out);

/** The last verdict in a compose/revise result (with its automatic critique). */
export function verdictOf(out: string): "ready_for_owner" | "fix_first" | "rethink" | "blocked" | "not_rendered" | "not_critiqued_budget" | "not_critiqued" {
  if (!rendered(out)) return "not_rendered";
  if (/CRITIQUE: not run\. The money left/.test(out)) return "not_critiqued_budget";
  const all = [...out.matchAll(/Verdict: (ready_for_owner|fix_first|rethink)/g)];
  if (all.length) return all.at(-1)![1] as "ready_for_owner" | "fix_first" | "rethink";
  if (/found blocking problems/.test(out)) return "blocked";
  return "not_critiqued";
}

/** What an AI picture can do in this job now (key and the owner's allowance), said to the designer plainly. */
function aiNow(job: AdJob): string {
  if (!process.env.OPENAI_API_KEY) return "the picture service is not connected here: an AI step will not be made now";
  try {
    const left = allowance(job.workspaceId) - spentThisMonth(job.workspaceId);
    return left > 0 ? `allowance left this month about $${left.toFixed(2)}` : "no allowance is set: an AI step will wait for the owner";
  } catch {
    return "allowance unknown: an AI step will wait for the owner";
  }
}

function produceprompt(job: AdJob, assetId: string | null, assessed: string, concepts: string, byName: Map<string, ToolImpl>, second: boolean, aiAsked = false, carried = false): string {
  const d = (n: string) => byName.get(n)?.description ?? "";
  return [
    `The job: ${job.request}`,
    `Brief: sells ${job.brief.sells}; audience ${job.brief.audience}; goal ${job.brief.goal}; stopper ${job.brief.stopper}; desire ${job.brief.desire}; unique ${job.brief.unique}.`,
    job.delivery ? deliveryText(job.delivery) : "",
    `Every piece is ${job.delivery?.format ?? "portrait"} ${job.delivery?.width ?? 1080}x${job.delivery?.height ?? 1350}.`,
    assetId
      ? `The owner's photo is asset $photo (${assetId}). Your reading and the measurement:\n${cap(assessed.replace(/The photo again:[\s\S]*$/, ""), 2500)}`
      : `${assessed} There is no $photo: build from what the tools make (an AI picture, illustration, vectors, textures, type, or a mix).`,
    aiAsked ? "The owner asked for a picture made by AI: an ad without one does not meet the brief." : "",
    carried
      ? `A price-only change of the previous ad: the team was not asked. The campaign's direction, carried from the previous ad:\n${cap(concepts, 6000)}`
      : `The team's concepts:\n${cap(concepts.replace(/\nWeigh them yourself[\s\S]*$/, ""), 6000)}`,
    carried
      ? "Keep this direction (decision choose, index 0, its name, and why it still fits): only the price changes, so no new idea is asked and a rejection is not open here."
      : second
      ? "This is the team's second round: choose one (decision choose); a second rejection is not possible."
      : "As the art director: choose one concept (decision choose, its index and name as listed, and why it is right for this brief, not only safe), or reject them all in writing (decision reject, reason: what is wrong with them for this brief); the team then tries once more.",
    `Then the method: ${METHODS.join(", ")} (one or more), chosen for the result this brief needs: the photo, its processing, a cut-out, illustration, collage, type, an AI picture or edit, or a mix. A paid method is not better for costing more, and a free one is not better for being free. method_reason: why this way, for this photo and this idea. For a paid method also paid_reason (what it adds that the ad needs) and why_not_free; alternatives: the options you weighed (option and verdict), needed when a tool is not usable here.`,
    `prep: the picture operations before composing, in order; each has an id you name (p1, p2...), tool, from ($photo or an earlier id) and args_json (the tool's arguments as JSON, without asset_id).\nprocess_image: ${d("process_image")}\ncut_out: ${d("cut_out")}\nai_image: a new AI picture (args_json {spec, purpose}; spec as plan_ai_image: ${cap(d("plan_ai_image"), 900)})\nai_edit: an AI edit of the step's source (args_json {spec, purpose}; spec as edit_ai_image: ${cap(d("edit_ai_image"), 600)})\nAn AI step is planned with its cost and made only if the owner's standing allowance approves it (${aiNow(job)}); if not, it waits for the owner and the step stands for its source picture, so build the layer document to work either way.`,
    "Then the layer document (doc_json, a JSON text): place the photo or your prepared assets by $photo / $p1 (they are replaced by the real ids); the owner's product stays real (protected:true on its layer). subject: a short name for the piece. rationale: why it looks like this (the critic reads it only after looking).",
  ]
    .filter(Boolean)
    .join("\n\n");
}

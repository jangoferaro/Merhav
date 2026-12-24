/**
 * 7D.2: the designer's tools (the "design" permission). They follow the work method:
 *   recall_design_knowledge   school units, analysed references and this business's learnings
 *   brand_visual_language     read or save (as a new version) the business's visual language
 *   propose_directions        three or more directions, checked in code to differ in substance
 *   choose_direction          the pick and the reason
 *   render_still              the designer's own page (HTML/CSS) for the chosen direction, rendered, measured
 *                             and saved as a production DRAFT (the owner approves; nothing is sent)
 *   critique_design           the independent critic on the rendered picture (blind first, then informed)
 *   record_design_learning    a learning in its layer, for this business (general knowledge is not written here)
 * Every rendered round is stored with its technical findings, so a fix keeps its before and after.
 */
import fs from "node:fs";
import { z } from "zod";
import { withBudgetScope } from "../economy/budget";
import { critiquesPerPiece } from "../economy/outputBudget";
import { isBudgetStop, type ToolImpl } from "../../llm";
import { withRequestPlan } from "./requestPlan";
import { db } from "../../db";
import { workspaceLocale } from "../../locale";
import { parseProfile } from "../../../shared/profile";
import { recallSchool } from "./school";
import { recallRefs, refText } from "./library";
import { learn, learningsFor, learningsText, LAYERS, SOURCES, LearningRefused, type Layer, type SourceKind } from "./learnings";
import { visualLanguage, visualLanguageText, updateVisualLanguage, VisualLanguage, PROPOSAL } from "./visualLanguage";
import { changeOf } from "../../../shared/changeOf";
import { DesignDirection, directionProblems, conceptProblems, saveDirections, chooseDirection, getDirections, directionBrief } from "./directions";
import { FORMAT_SPECS, techCheck, blocking, type DesignFormat, type DesignIntent, type TechFinding } from "./techCheck";
import type { Inspection } from "../studio/render";
import { visualTools } from "./visualTools";
import { seeMedia } from "../visual/see";
import { blindCritique, critiquePolicy, effectiveJudgement, identicalJudged, recordRound, rounds } from "./blindCritic";
import { toolboxText } from "./toolbox";
import { fontsFor, familiesText } from "./fonts";
import { adTools } from "./adTools";
import { creativeFreedom } from "../../profession/creative/switches";
import { systemTamarMode } from "../../profession/design/mode";
import { withChatNotes } from "../../profession/design/chat";
import { addPiece, enterPhase, linkDirections, openJob, similarToPrevious } from "./adJob";

/**
 * Limits per designer turn, whatever the model asks (7D.3: per piece, so a full set fits).
 * A piece (one subject) gets a first round and one fix: 2 renders and 2 critiques. A turn gets at most
 * three pieces' worth: 6 renders and 6 critiques (post + story + reel frame, each with one fix). Money
 * is also bounded by the turn's step limit and, in paid runs, by the hard budget guard.
 */
export const MAX_ROUNDS_PER_PIECE = 2;
export const MAX_RENDERS_PER_TURN = 6;
/** Read per call: the lab's professional track (STUDIO_TRACK) allows one; the customer path two. */
export const maxCritiquesPerPiece = () => critiquesPerPiece();
/** 7D.5: model rounds that only fix blocking technical findings (after the code fixes) do not use the design
 *  rounds above; they have their own small limit and stop when the same findings come back. */
export const MAX_TECH_ROUNDS_PER_PIECE = 2;
export const MAX_TECH_ROUNDS_PER_TURN = 4;
export const MAX_CRITIQUES_PER_TURN = 6;

const FORMAT_TO_PRODUCTION: Record<DesignFormat, "post" | "story"> = { post: "post", portrait: "post", story: "story", reel_frame: "story" };

/** The business's own pictures, by "media:<id>" in the page: inlined, this business only. Anything else on the network is blocked by the renderer. */
async function inlineMedia(ws: string, html: string) {
  const { getMedia, mediaPath } = await import("../studio");
  const missing: string[] = [];
  const out = html.replace(/media:([A-Za-z0-9_-]{4,64})/g, (all, id: string) => {
    const m = getMedia(ws, id);
    if (!m || !/^image\//.test(m.mime)) {
      missing.push(id);
      return "data:,";
    }
    return `data:${m.mime};base64,${fs.readFileSync(mediaPath(m)).toString("base64")}`;
  });
  return { html: out, missing };
}

/** pre: a page already rendered by the layer engine (7D.4), with its inspection and extra findings. */
export async function renderStill(ws: string, maker: string, input: { format: DesignFormat; html: string; subject: string; directionsId?: string; rationale: string; request: string; parentId?: string }, pre?: { ins: Inspection; tech: TechFinding[]; intent?: DesignIntent; autofixed?: string[] }) {
  const spec = FORMAT_SPECS[input.format];
  const market = workspaceLocale(ws) === "it" ? "it" : "he";
  const { fontCss, inspectPage } = await import("../studio/render");
  const inlined = await inlineMedia(ws, input.html);
  const missing = inlined.missing;
  let html = inlined.html;
  const profile = parseProfile((db().prepare("SELECT profile FROM workspaces WHERE id = ?").get(ws) as { profile: string }).profile);
  // 7D.4: faults with one right answer (text under the minimum size, too little contrast, text out of the canvas)
  // are fixed in code before measuring, without a model round. 7D.5: on by default (DESIGN_AUTOFIX=0 turns it off);
  // a layer document arrives already fixed (pre.autofixed).
  let autofixed: string[] = pre?.autofixed ?? [];
  if (process.env.DESIGN_AUTOFIX !== "0" && !pre) {
    const { localFix } = await import("./autofix");
    const f = await localFix(market, input.format, html, { profile, ownerText: (await import("./adJob")).ownerTextForChecks(ws) });
    html = f.html;
    autofixed = f.applied;
  }
  const page = `<!doctype html><html lang="${market}" dir="${market === "he" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>${fontCss(market)}${fontsFor(html)}html,body{margin:0;width:${spec.w}px;height:${spec.h}px;overflow:hidden}</style></head><body>${html}</body></html>`;
  const dir = input.directionsId ? getDirections(ws, input.directionsId) : null;
  const chosen = dir && dir.chosen != null ? dir.directions[dir.chosen] : null;
  const prod = await import("../studio/production");
  const brief = await prod.buildBrief(ws, { request: input.request, format: FORMAT_TO_PRODUCTION[input.format], artDirection: chosen ? directionBrief(chosen).slice(0, 400) : "", concept: (chosen?.idea ?? "").slice(0, 400), message: input.subject.slice(0, 300) });
  const prior = rounds(ws, input.subject).length;
  let tech: ReturnType<typeof techCheck> = [];
  let mediaId = "";
  const r = await prod.produce(
    ws,
    maker,
    brief,
    {
      copyPiece: async () => {
        const ins = pre ? pre.ins : await inspectPage(page, spec.w, spec.h);
        tech = techCheck(ins, { w: spec.w, h: spec.h }, input.format, { profile, intent: pre?.intent, ownerText: (await import("./adJob")).ownerTextForChecks(ws), brandName: (await import("./autofix")).brandNameOf(ws), units: true, deals: true }); // a verified price keeps its unit, no invented quantity offer: facts, on for everyone since the switch separation (was TAMAR_GUIDANCE=apply)
        if (pre) tech.push(...pre.tech);
        if (missing.length) tech.push({ check: "resolution", detail: `pictures not found in this business: ${missing.join(", ")}`, severity: "block" });
        const { saveUpload } = await import("../studio");
        const m = saveUpload(ws, `${input.subject.slice(0, 60)} (${input.format}, round ${prior + 1})`, ins.image.toString("base64"), { design: true, format: input.format, subject: input.subject, round: prior + 1 });
        mediaId = m.id;
        return { mediaIds: [m.id], text: ins.runs.map((x) => x.text).join("\n"), review: { tech, techBlocks: blocking(tech).map((f) => `${f.check}: ${f.detail}`) } };
      },
    },
    { version: prior + 1, parentId: input.parentId }
  );
  if (r.reused) return { reused: true as const, row: r.row, tech: [], mediaId: (JSON.parse(r.row.media) as string[])[0] ?? "" };
  recordRound(ws, input.subject, mediaId, tech);
  const row = prod.review(ws, r.row.id);
  // 7D.4 part 6: a piece made while an ad job is open belongs to that job.
  const job = openJob(ws);
  if (job) addPiece(ws, job.id, row.id);
  return { reused: false as const, row, tech, mediaId, autofixed };
}

/** The critic's answers to the ad questions (7D.4 part 6), when it gave them. */
function adText(j: import("./blindCritic").ArtJudgement) {
  const a = j.ad;
  const p = j.professional;
  const pro = p
    ? `\nProfessional critic (with the raw photo and the facts):\n- Photo treatment: ${p.photoTreatment}\n- Product preserved: ${p.productPreserved}\n- Brand fit: ${p.brandFit}\n- Idea: ${p.ideaQuality}\n- Credibility: ${p.credibility}\n- Facts: ${p.facts.join("; ") || "none"}\n- Hypotheses (not facts): ${p.hypotheses.join("; ") || "none"}`
    : "";
  const c = j.commercial;
  const com = c
    ? `\nCommercial questions:\n- Stops the scroll (at feed size): ${c.stopsScroll.answer}, ${c.stopsScroll.why}\n- Emotion or desire: ${c.emotionOrDesire.answer}, ${c.emotionOrDesire.why}\n- An idea that belongs to this business: ${c.ideaOwnedByBusiness.answer}, ${c.ideaOwnedByBusiness.why}\n- Makes the viewer want to get in touch: ${c.wantsToContact.answer}, ${c.wantsToContact.why}\n- Worth paying a studio for: ${c.studioWorthy.answer}, ${c.studioWorthy.why}\n- Only restates the brief: ${c.restatesBrief.answer}, ${c.restatesBrief.why}`
    : "";
  if (!a) return pro + com;
  return `${pro}${com}\nAs an ad:\n- Idea: ${a.idea}\n- Reaction: ${a.reaction}\n- Product desirable: ${a.desirable}\n- Professional: ${a.professional}\n- Brand fit: ${a.brandFit}\n- Too close to earlier work: ${a.tooSimilar}\n- Publishable as it is: ${a.publishable ? "yes" : "no"}\n- The one change that would improve it most: ${a.oneChange}`;
}

/** 7D.10: the comparison after a fix, with the labels resolved to original / fix by code. */
export function compareText(j: import("./blindCritic").ArtJudgement) {
  const r = j.resolved;
  if (!r) return "";
  const v = (l: "A" | "B") => r.versions.find((x) => x.label === l)!;
  const o = v(r.originalLabel);
  const f = v(r.fixLabel);
  const mat = (x: typeof o) => (x.material?.length ? ` MATERIAL DEFECTS: ${x.material.map((m) => `${m.kind}: ${m.what}`).join("; ")}.` : "");
  return `\nComparison of the two versions (shown to the critic as ${r.originalLabel} = before, ${r.fixLabel} = after, in a random order):\n- Before: ${o.score}/10, meets the requirements ${o.meetsRequirements ? "yes" : "no"}, publishable ${o.publishable ? "yes" : "no"}. ${o.problems}${mat(o)}\n- After the fix: ${f.score}/10, meets the requirements ${f.meetsRequirements ? "yes" : "no"}, publishable ${f.publishable ? "yes" : "no"}. ${f.problems}${mat(f)}\n- Goals: ${r.goals.map((g) => `${g.goal}: ${g.met}`).join("; ") || "none"}\n- New problems: ${r.newProblems.join("; ") || "none"}\nOutcome: ${r.outcome} (next: ${r.next}). ${r.why}`;
}

type PieceQuota = { art: number; tech: number; blocked: string | null; critiqued: boolean; pendingTech: boolean; repeated: boolean };
const sigOf = (fs: TechFinding[]) => blocking(fs).map((f) => `${f.check}:${f.detail.replace(/\d+(\.\d+)?/g, "#")}`).sort().join("|");

/**
 * 7D.5 round accounting for one task. A render is a TECHNICAL round when the piece's last round still had
 * blocking technical findings and was not critiqued since: it fixes faults, not the design, so it does not use
 * the design rounds (first round + one fix). Technical rounds have their own limit, and stop as soon as the
 * same blocking findings come back. Fixes made in code (autofix) are not rounds at all.
 */
export function makeQuota() {
  let renders = 0;
  let techRounds = 0;
  const st = new Map<string, PieceQuota>();
  const get = (subject: string) => {
    const key = subject.trim().toLocaleLowerCase();
    let s = st.get(key);
    if (!s) st.set(key, (s = { art: 0, tech: 0, blocked: null, critiqued: false, pendingTech: false, repeated: false }));
    return s;
  };
  let lastTake: { s: PieceQuota; kind: "art" | "tech" } | null = null;
  return {
    /**
     * 7D.6: a render that failed in the engine (a missing picture, a renderer crash) made nothing: the round it
     * took is given back, so a tool failure in the middle of the work does not cost the designer a round.
     */
    refund(subject: string) {
      const s = get(subject);
      if (!lastTake || lastTake.s !== s) return;
      if (lastTake.kind === "art") { s.art--; renders--; } else { s.tech--; techRounds--; s.pendingTech = false; }
      lastTake = null;
    },
    take(subject: string): string | null {
      const s = get(subject);
      lastTake = null;
      if (s.art > 0 && s.blocked && !s.critiqued) {
        if (s.repeated) return `Not rendered: "${subject}": the last technical fix brought back the same blocking findings. Stop fixing this way: deliver the best round as a draft and say exactly what is left.`;
        if (s.tech >= MAX_TECH_ROUNDS_PER_PIECE) return `Not rendered: "${subject}" already had ${MAX_TECH_ROUNDS_PER_PIECE} technical fix rounds. Deliver the best round as a draft and say what is left.`;
        if (techRounds >= MAX_TECH_ROUNDS_PER_TURN) return `Not rendered: ${MAX_TECH_ROUNDS_PER_TURN} technical fix rounds in this task already.`;
        s.tech++;
        techRounds++;
        s.pendingTech = true;
        lastTake = { s, kind: "tech" };
        return null;
      }
      if (s.art >= MAX_ROUNDS_PER_PIECE) return `Not rendered: "${subject}" already has a first round and one fix in this task. Deliver the better round as it is and say what is left.`;
      if (renders >= MAX_RENDERS_PER_TURN) return `Not rendered: ${MAX_RENDERS_PER_TURN} renders in this task already. Deliver the best rounds and say what is left.`;
      renders++;
      s.art++;
      s.pendingTech = false;
      lastTake = { s, kind: "art" };
      return null;
    },
    /** After a render: what blocked it (decides whether the next render is a technical round). */
    done(subject: string, tech: TechFinding[]) {
      const s = get(subject);
      const sig = sigOf(tech);
      s.repeated = s.pendingTech && !!sig && sig === s.blocked;
      s.blocked = sig || null;
      s.critiqued = false;
      s.pendingTech = false;
    },
    critiqued(subject: string) {
      get(subject).critiqued = true;
    },
    state: (subject: string) => ({ ...get(subject) }),
  };
}

/** The raw photo as the critic sees it: at most 1568 px on its long side (what the model reads anyway). */
async function rawForCritic(file: string) {
  const sharp = (await import("sharp")).default;
  return sharp(file).rotate().resize(1568, 1568, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
}

export function designTools(ws: string, maker: string): ToolImpl[] {
  let critiques = 0;
  const critPerPiece = new Map<string, number>();
  // 7D.10: the critique of a fix is a comparison with the version it fixed. It has its own count (one per fix the
  // job allows), so a track that allows one first critique per piece no longer blocks it (7D.9: the fix was never
  // critiqued because STUDIO_TRACK=professional allowed one critique per piece).
  const comparePerPiece = new Map<string, number>();
  const maxComparisons = () => Math.max(0, Number(process.env.PIPELINE_FIXES ?? 1));
  const locale = workspaceLocale(ws) === "it" ? "it" : "he";
  const quota = makeQuota();
  const list = [
    {
      name: "recall_design_knowledge",
      description:
        "Retrieve what you know for this brief: design-school principles, common failures and checks; analysed reference works (with what to learn without copying); and this business's own learnings (owner and brand preferences, tested findings). Short keyword queries in English or the business's language.",
      schema: z.object({ query: z.string().min(2).max(300) }),
      inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
      run: async ({ query }: { query: string }) => {
        // The design profession (TAMAR_GUIDANCE=apply): stems, literal brief words, the handbook, a kept record.
        const { tamarApply } = await import("../../profession/design/mode");
        const P = tamarApply(ws) ? await import("../../profession/design/recall") : null;
        const tok = P?.recallOpts(ws) ?? undefined;
        const school = recallSchool(query, 6, locale, tok);
        // T9: only what reaches this business's market, in that market's version (school above, references here).
        const refs = recallRefs(query, 3, { ...(tok ? { tokens: tok } : {}), market: locale });
        // 7D.5: in an ad job, what was retrieved is kept on the job (a direction that applies one names it).
        const open = openJob(ws);
        if (open && refs.length) {
          const { recordRetrieved } = await import("./concepts");
          recordRetrieved(ws, open.id, refs.map((r) => ({ id: r.id, facet: "brief" as const, score: 0, principle: r.principle.slice(0, 240), industry: r.industries.join(", ") || r.area, evidence: r.evidence })));
        }
        const own = learningsText(learningsFor(ws).slice(0, 12));
        const parts = [
          school.length ? `Design school:\n${school.map((h) => `- [${h.title}, ${h.kind}] ${h.text}`).join("\n")}` : "Design school: nothing matched; try other words.",
          refs.length ? `References (learn the principle, never copy the look):\n${refs.map(refText).join("\n---\n")}` : "References: none matched.",
          own ? `This business's learnings:\n${own}` : "This business's learnings: none yet.",
        ];
        if (P) {
          const extra = P.afterRecall(ws, open?.id ?? null, { query, school, refs, text: parts.join("\n\n") });
          if (extra) parts.splice(2, 0, extra);
        }
        return parts.join("\n\n");
      },
    },
    {
      name: "brand_visual_language",
      description:
        "Read the business's visual language and brand kit (action get), or save a change as a new version (action save; lists replace, so you can remove an item). source: owner = the owner agreed to it (it binds every piece); proposal = your own suggestion (it is read as a suggestion until the owner agrees). Do not turn the choices of one piece (its background colour, its layout) into the brand's rules on your own. Rules are what every piece keeps; range is where campaigns may differ.",
      schema: z.object({ action: z.enum(["get", "save"]), patch: changeOf(VisualLanguage).optional(), note: z.string().max(280).optional(), source: z.enum(["owner", "proposal"]).optional() }),
      inputSchema: { type: "object", properties: { action: { type: "string", enum: ["get", "save"] }, patch: { type: "object" }, note: { type: "string" }, source: { type: "string", enum: ["owner", "proposal"], description: "owner = the owner agreed; proposal = your suggestion" } }, required: ["action"] },
      run: async (i: { action: "get" | "save"; patch?: Partial<VisualLanguage>; note?: string; source?: "owner" | "proposal" }) => {
        if (i.action === "get") return visualLanguageText(ws);
        if (!i.patch || !Object.keys(i.patch).length) return "Nothing saved: no change was given.";
        if (!i.note?.trim()) return "Nothing saved: say in the note why (the owner's words, or 'first proposal').";
        const owner = i.source === "owner";
        const v = updateVisualLanguage(ws, i.patch, owner ? i.note : `${PROPOSAL} ${i.note}`);
        return `Saved as version ${v.version}${owner ? "" : ", marked as your proposal until the owner agrees"} (version ${v.version - 1} can be restored).`;
      },
    },
    {
      name: "propose_directions",
      // Round 3 (CREATIVE_FREEDOM only): one strong direction is enough; more only when they differ in substance.
      description: creativeFreedom()
        ? "Before significant creative work: give one to three directions; one strong direction is enough, and more than one only when they differ in substance (idea and composition, not only colours and fonts). Each with pros, cons and whether it needs a paid image. They are checked; directions that are too similar come back with what to change. Nothing is made."
        : "Before significant creative work: give at least three directions that differ in substance (idea and composition, not only colours and fonts), each with pros, cons and whether it needs a paid image. They are checked; directions that are too similar come back with what to change. Nothing is made.",
      schema: z.object({ brief: z.string().min(10).max(2000), directions: z.array(DesignDirection).min(1).max(5) }),
      inputSchema: {
        type: "object",
        properties: {
          brief: { type: "string" },
          directions: {
            type: "array",
            items: {
              type: "object",
              properties: Object.fromEntries(
                ["name", "idea", "composition", "typography", "color", "materiality", "imagery", "emotion", "pros", "cons"]
                  .map((k) => [k, { type: "string" }])
                  .concat([
                    ["cost", { type: "string", enum: ["free", "paid"] } as never],
                    [
                      "concept",
                      {
                        type: "object",
                        description: "The advertising concept (required in an ad job): the human insight, the customer's need, the promise the business can credibly make (its details only), what is seen, the copy's role, the execution, the estimated cost",
                        properties: Object.fromEntries(["insight", "need", "promise", "seen", "copyRole", "execution", "costEstimate"].map((k) => [k, { type: "string" }])),
                        required: ["insight", "need", "promise", "seen", "copyRole", "execution", "costEstimate"],
                      } as never,
                    ],
                  ])
              ),
              required: ["name", "idea", "composition", "typography", "color", "materiality", "imagery", "emotion", "pros", "cons", "cost"],
            },
          },
        },
        required: ["brief", "directions"],
      },
      run: async ({ brief, directions }: { brief: string; directions: DesignDirection[] }) => {
        const job = openJob(ws);
        // 7D.5-D: in a new ad the concept step comes first (Alon and Adi); writing her own follows a failure or a written rejection.
        if (job) {
          const { conceptStep } = await import("./adJob");
          const step = conceptStep(job);
          if (!step.writeOwn) return `Not accepted: ${step.why}.`;
        }
        // 7D.5: in an ad job the directions are concepts (Alon's method), and a new look is not a new concept.
        const problems = [...directionProblems(directions, job?.kind === "adapt" || creativeFreedom() ? 1 : 3), ...(job ? conceptProblems(directions) : [])]; // an adaptation keeps the campaign's idea: one direction is enough (round 3: with CREATIVE_FREEDOM, a new one too)
        if (job) {
          const got = new Set((JSON.parse((db().prepare("SELECT refs FROM ad_jobs WHERE id = ?").get(job.id) as { refs: string }).refs || "[]") as { id: string }[]).map((r) => r.id));
          for (const d of directions) if (d.reference && !got.has(d.reference.id)) problems.push(`"${d.name}" applies reference ${d.reference.id}, which was not retrieved in this job (recall_design_knowledge first)`);
        }
        if (problems.length) return `Not accepted:\n- ${problems.join("\n- ")}`;
        const { id, shown } = saveDirections(ws, brief, directions, { source: maker });
        if (job) {
          linkDirections(ws, job.id, id);
          (await import("./adJob")).logConcept(ws, job.id, { source: "designer", outcome: "offered", directionsId: id });
        }
        return `Directions saved (${id}), in a shuffled order for weighing (the order you wrote them in is kept apart):\n${shown.map((d, k) => `${k}. ${d.name}: ${d.idea}${d.reference ? ` (applies ${d.reference.id}: ${d.reference.principleApplied})` : ""}`).join("\n")}\nWeigh them on their merits, then choose_direction with the index and the name, and the reason. Only the chosen one is produced.`;
      },
    },
    {
      name: "choose_direction",
      description: "Record which direction is produced and why: fit to the goal, the audience and the brand, how distinct it is from what this business and its competitors usually show, and cost. \"Clear\", \"legible\" or \"safe\" are not reasons on their own: every direction must be legible. If you pass over the boldest direction, say what it lacked.",
      schema: z.object({ directions_id: z.string(), index: z.number().int().min(0), name: z.string().max(60).optional(), reason: z.string().min(10).max(600) }),
      inputSchema: { type: "object", properties: { directions_id: { type: "string" }, index: { type: "integer" }, name: { type: "string", description: "The chosen direction's name, as listed" }, reason: { type: "string" } }, required: ["directions_id", "index", "reason"] },
      run: async (i: { directions_id: string; index: number; name?: string; reason: string }) => {
        const d = chooseDirection(ws, i.directions_id, i.index, i.reason, i.name);
        if (!d) return "Not found: check the directions id and index.";
        if ("mismatch" in d) return `Not recorded: ${d.mismatch}. Say which one you mean.`;
        const job = openJob(ws);
        if (job && job.directionsId === i.directions_id) {
          const from = job.concepts.filter((c) => c.directionsId === i.directions_id).at(-1)?.source ?? "designer";
          (await import("./adJob")).logConcept(ws, job.id, { source: from, outcome: "chosen", directionsId: i.directions_id, index: i.index, name: d.name, reason: i.reason.trim() });
        }
        if (d.cost === "paid") return `Chosen "${d.name}". It needs a paid image: do not make one. Write the image plan and its cost for the owner's approval, and render now only what our free tools can make.`;
        // 7D.5-D: inside an ad job the method comes next (rendering waits for it).
        if (job && !job.method) return `Chosen "${d.name}". Next: choose_method (how to make it from this photo), then build it.`;
        return `Chosen "${d.name}". Render it with render_still.`;
      },
    },
    {
      name: "render_still",
      description:
        `Render your design of a still (post 1080x1080, portrait 1080x1350, story or reel key frame 1080x1920) from your own HTML/CSS body: the market's fonts and direction are set, these open-licence families are embedded when your CSS names them: ${familiesText(locale)}. The network is off, the business's own photos are used as src="media:<id>". ` +
        `It is measured (overflow, overlaps, contrast over the real background, ${locale === "he" ? "Hebrew RTL" : "reading order of price and time ranges"}, safe zones, resolution, logo, prices) and saved as a DRAFT piece for the owner. A fix is a new round with the same subject: before and after are both kept.`,
      schema: z.object({ format: z.enum(["post", "portrait", "story", "reel_frame"]), subject: z.string().min(3).max(120), request: z.string().min(3).max(1000), html: z.string().min(20).max(120_000), rationale: z.string().min(10).max(2000), directions_id: z.string().optional() }),
      inputSchema: {
        type: "object",
        properties: {
          format: { type: "string", enum: ["post", "portrait", "story", "reel_frame"] },
          subject: { type: "string", description: "A short name for this piece; use the same one for its fixes" },
          request: { type: "string", description: "What was asked, in the asker's words" },
          html: { type: "string", description: "The body's HTML with inline <style>; mark the logo with data-role=logo" },
          rationale: { type: "string", description: "Why it looks like this (the critic reads it only after looking)" },
          directions_id: { type: "string" },
        },
        required: ["format", "subject", "request", "html", "rationale"],
      },
      run: async (i: { format: DesignFormat; subject: string; request: string; html: string; rationale: string; directions_id?: string }) => {
        const { deliveryRefusal, productionRefusal, followUpJob } = await import("./adJob");
        followUpJob(ws, i.format, String((i as { request?: string }).request ?? (i as { rationale?: string }).rationale ?? "a follow-up of a delivered piece"));
        const early = productionRefusal(ws);
        if (early) return early;
        const wrong = deliveryRefusal(ws, i.format);
        if (wrong) return wrong;
        const deny = quota.take(i.subject);
        if (deny) return deny;
        const r = await renderStill(ws, maker, { ...i, directionsId: i.directions_id });
        if (r.reused) return `Already made (not made again): piece ${r.row.id}.`;
        quota.done(i.subject, r.tech);
        const findings = r.tech.length ? r.tech.map((f) => `- [${f.severity}] ${f.check}: ${f.detail}`).join("\n") : "none";
        const state = r.row.status === "in_review" ? "It is a draft waiting for the owner's approval; nothing was sent." : "The check found blocking problems: fix them and render again with the same subject.";
        const fixed = r.autofixed.length ? `\nFixed in code before measuring (no model round): ${r.autofixed.join("; ")}.` : "";
        return `Rendered ${i.format} (piece ${r.row.id}, picture ${r.mediaId}).${fixed} Technical findings:\n${findings}\n${state} This is your render: look at it yourself, then run critique_design on picture ${r.mediaId}.${seeMedia(r.mediaId)}`;
      },
    },
    {
      name: "critique_design",
      description:
        "The independent critic looks at the rendered picture first without your rationale, then judges ten art dimensions with visible evidence and gives concrete fixes. Only works on a picture that exists; it never judges from a description.",
      schema: z.object({ media_id: z.string(), subject: z.string().min(3).max(120), brief: z.string().min(5).max(3000), rationale: z.string().min(5).max(2000), intent: z.array(z.string().max(400)).max(12).optional(), compare_with: z.string().optional(), fix_goals: z.string().max(4000).optional(), measured: z.string().max(4000).optional() }),
      inputSchema: { type: "object", properties: { media_id: { type: "string" }, subject: { type: "string" }, brief: { type: "string" }, rationale: { type: "string" }, intent: { type: "array", items: { type: "string" }, description: "what you did on purpose (e.g. typeOnly, noCta, a dark palette, a cropped headline), so the critic judges it as a choice" } }, required: ["media_id", "subject", "brief", "rationale"] },
      run: async (i: { media_id: string; subject: string; brief: string; rationale: string; intent?: string[]; compare_with?: string; fix_goals?: string; measured?: string }) => {
        const ck = i.subject.trim().toLocaleLowerCase();
        const prior = rounds(ws, i.subject);
        const myTech = prior.find((r) => r.mediaId === i.media_id)?.tech ?? [];
        let pol = critiquePolicy(ws, i.subject, i.media_id, myTech);
        if (pol.run) {
          const twin = await identicalJudged(ws, i.subject, i.media_id, myTech);
          if (twin) pol = { run: false, reason: `this picture is identical, pixel for pixel, to round ${twin.round} (picture ${twin.mediaId}), which was critiqued: here is that critique, kept for this picture too (no new call)`, cached: twin };
        }
        if (!pol.run) {
          if (!pol.cached) return `Not critiqued: ${pol.reason}.`;
          const j = pol.cached.judgement!;
          return `(${pol.reason})\nBlind first impression: ${pol.cached.blind!.firstImpression}\nGap to the intended idea: ${j.intentGap}\nTop fixes:\n- ${j.topFixes.join("\n- ")}\nVerdict: ${j.verdict}${adText(j)}`;
        }
        // Close-out: when the limit stops the critique of a version revised after an approval, the approval stays with
        // the round the critic saw, and the designer is told which piece that is.
        const approvedEarlier = () => {
          const r = [...prior].reverse().find((x) => x.mediaId !== i.media_id && x.judgement && effectiveJudgement(ws, x.judgement).verdict === "ready_for_owner");
          if (!r) return "";
          const p = db().prepare("SELECT id FROM productions WHERE workspace_id = ? AND media LIKE ? ORDER BY created_at DESC LIMIT 1").get(ws, `%${r.mediaId}%`) as { id: string } | undefined;
          return ` Round ${r.round} (picture ${r.mediaId}${p ? `, piece ${p.id}` : ""}) is the version the critic judged ready; this newer version was not critiqued, so it is not approved: deliver round ${r.round} as ready, or this one as NOT READY with what is left.`;
        };
        const { getMedia, mediaPath } = await import("../studio");
        const readPic = (id: string) => {
          const m = getMedia(ws, id);
          const mime = m?.mime === "image/png" || m?.mime === "image/jpeg" ? (m.mime as "image/png" | "image/jpeg") : null;
          return m && mime && fs.existsSync(mediaPath(m)) ? { mime, data: fs.readFileSync(mediaPath(m)) } : null;
        };
        const before = i.compare_with ? readPic(i.compare_with) : null;
        if (i.compare_with && before) {
          if ((comparePerPiece.get(ck) ?? 0) >= maxComparisons()) return `Not critiqued: "${i.subject}" was already compared ${maxComparisons()} time(s) after a fix in this task.`;
        } else if ((critPerPiece.get(ck) ?? 0) >= maxCritiquesPerPiece()) return `Not critiqued: "${i.subject}" was already critiqued ${maxCritiquesPerPiece()} times in this task.${approvedEarlier()}`;
        if (critiques >= MAX_CRITIQUES_PER_TURN) return `Not critiqued: ${MAX_CRITIQUES_PER_TURN} critiques in this task already.${approvedEarlier()}`;
        critiques++;
        if (i.compare_with && before) comparePerPiece.set(ck, (comparePerPiece.get(ck) ?? 0) + 1);
        else critPerPiece.set(ck, (critPerPiece.get(ck) ?? 0) + 1);
        quota.critiqued(i.subject);
        const picture = readPic(i.media_id);
        const last = rounds(ws, i.subject).at(-1);
        const job = openJob(ws);
        if (job) enterPhase(ws, job.id, "critique");
        const previous = picture ? await similarToPrevious(ws, i.media_id, i.subject).catch(() => null) : null;
        // 7D.5: in an ad job the professional critic also gets the owner's original photo, the verified facts and
        // the real contact channels (the blind viewer still sees only the final picture).
        const rawMedia = job?.mediaId ? getMedia(ws, job.mediaId) : null;
        const rawMime = rawMedia?.mime === "image/png" || rawMedia?.mime === "image/jpeg" ? (rawMedia.mime as "image/png" | "image/jpeg") : null;
        const raw = rawMedia && rawMime && fs.existsSync(mediaPath(rawMedia)) ? { mime: "image/jpeg" as const, data: await rawForCritic(mediaPath(rawMedia)) } : null;
        const { preservationFor } = await import("../visual/preserve");
        const preservation = preservationFor(ws, i.media_id);
        const pro = job ? { raw, facts: job.delivery?.facts ?? [], contact: job.delivery?.business.contact ?? [], ...(preservation ? { preservation } : {}) } : preservation ? { preservation } : {};
        const c = await withBudgetScope({ piece: `design:${ck}` }, () => blindCritique(ws, { subject: i.subject, mediaId: i.media_id, picture, brief: i.brief, rationale: i.rationale, tech: last?.mediaId === i.media_id ? last.tech : [], intent: i.intent?.map((x) => (x.length > 60 ? `${x.slice(0, 57)}...` : x)), previous, ...pro, ...(before && i.compare_with ? { compare: { before, beforeMediaId: i.compare_with, goals: i.fix_goals ?? i.rationale, measured: i.measured ?? "nothing measured" } } : {}) })).finally(() => {
          if (job) enterPhase(ws, job.id, "fixes");
        });
        if (c.status === "not_seen") return `No critique: ${c.reason}. Nothing was judged.`;
        const dims = c.judgement.dimensions.map((d) => `- ${d.dimension}: ${d.score ?? "not judged"}${d.score != null ? ` (${d.evidence})` : ""}${d.fix ? ` → ${d.fix}` : ""}`).join("\n");
        return `Blind first impression: ${c.blind.firstImpression}\nWords the critic could read: ${c.blind.textRead.join(" | ") || "none"}\nGap to the intended idea: ${c.judgement.intentGap}\n${dims}\nTop fixes:\n- ${c.judgement.topFixes.join("\n- ")}\nVerdict: ${c.judgement.verdict}${adText(c.judgement)}${compareText(c.judgement)}${c.dropped.length ? `\n(Scores without visible evidence dropped: ${c.dropped.join(", ")})` : ""}`;
      },
    },
    {
      name: "record_design_learning",
      description:
        "Keep something learned for this business, in its layer: owner_pref (what this owner likes/rejects), brand_pref (how this brand looks), hypothesis (to test), tested (with its test), business_result (with numbers). One owner's reaction stays this business's preference: it never becomes a general rule. Give a way to test it again.",
      schema: z.object({ layer: z.enum(LAYERS), statement: z.string().min(8).max(500), source: z.enum(SOURCES), source_ref: z.string().max(200).optional(), confidence: z.number().min(0).max(1), retest: z.string().min(5).max(300) }),
      inputSchema: {
        type: "object",
        properties: { layer: { type: "string", enum: [...LAYERS] }, statement: { type: "string" }, source: { type: "string", enum: [...SOURCES] }, source_ref: { type: "string" }, confidence: { type: "number" }, retest: { type: "string" } },
        required: ["layer", "statement", "source", "confidence", "retest"],
      },
      run: async (i: { layer: Layer; statement: string; source: SourceKind; source_ref?: string; confidence: number; retest: string }) => {
        if (i.layer === "general") return "Not saved: general professional knowledge is not written from a business's work.";
        try {
          const l = learn({ workspaceId: ws, layer: i.layer, statement: i.statement, source: i.source, sourceRef: i.source_ref, confidence: i.confidence, retest: i.retest });
          return `Saved for this business (${l.layer}, confidence ${l.confidence}).`;
        } catch (e) {
          if (e instanceof LearningRefused) return `Not saved: ${e.message}.`;
          throw e;
        }
      },
    },
    {
      name: "design_toolbox",
      description: "What your tools can and cannot do right now, honestly (ready / not connected / not available / costs money).",
      schema: z.object({}),
      inputSchema: { type: "object", properties: {} },
      run: async () => toolboxText(locale),
    },
    ...visualTools(ws, maker, quota),
    ...adTools(ws),
  ] as unknown as ToolImpl[];
  // The design profession's chat notes (TAMAR_GUIDANCE; off: the list as it was).
  // Spot2-1: the owner's request comes first (requestPlan.ts): outermost, the tools' definitions unchanged.
  return withRequestPlan(ws, systemTamarMode() === "off" ? autoCritique(ws, list) : withChatNotes(ws, autoCritique(ws, list)));
}

/** On unless DESIGN_AUTO_CRITIQUE=0. */
export const autoCritiqueOn = () => process.env.DESIGN_AUTO_CRITIQUE !== "0";

/**
 * 7D.7 part 1: a render that passed the measured check goes to the critic in the same step, by code. Before, the
 * designer read the render's result and asked for the critique in a separate turn: one more call of the main model
 * with the whole conversation (about $0.03 to $0.05 measured in 7D.4), only to forward the picture. Now the
 * compose/revise result carries the critique. Nothing is skipped: the critic's own limits and policy still decide
 * (a blocked render is not critiqued, a picture already critiqued gets that critique back, the per-piece limit holds);
 * the brief the critic reads is the job's saved brief and chosen concept, and the rationale is the designer's own,
 * as sent with the render. Outside an ad job nothing changes.
 */
export function autoCritique(ws: string, list: ToolImpl[]): ToolImpl[] {
  if (!autoCritiqueOn()) return list;
  const crit = list.find((t) => t.name === "critique_design");
  if (!crit) return list;
  return list.map((t) => {
    if (t.name !== "compose_layers" && t.name !== "revise_layers") return t;
    return {
      ...t,
      run: async (input: unknown) => {
        const out = String(await t.run(input as never));
        const job = openJob(ws);
        const m = /\(piece [^,]+, picture ([^,)\s]+)/.exec(out);
        if (!job || !m || !/waiting for the owner's approval/.test(out)) return out;
        const i = input as { subject?: string; rationale?: string; request?: string };
        if (!i.subject) return out;
        const brief = criticBrief(ws, job) || i.request || job.request;
        // 7D.8: a critique the job's money cannot pay does not lose the render: it is saved, and said plainly.
        let c: string;
        try {
          // 7D.10: the critique of a fix compares it with the version it fixed, with the goals and what was measured.
          const { lastFixFor } = await import("../visual/verifyFix");
          const fx = t.name === "revise_layers" ? lastFixFor(ws, m[1]) : null;
          c = String(await crit.run({ media_id: m[1], subject: i.subject, brief, rationale: i.rationale ?? "(revision)", ...(fx ? { compare_with: fx.beforeMediaId, fix_goals: fx.rationale, measured: fx.report.text } : {}) } as never));
        } catch (e) {
          if (!isBudgetStop(e)) throw e;
          return `${out}\n\nCRITIQUE: not run. The money left for this job cannot pay the critic; the render is saved as an uncritiqued draft.`;
        }
        // T18 (G149/G150, apply only): the render's own text no longer asks her to run the critic it already ran, and the
        // critique carries its id, round and picture, so every later statement can be tied to this exact version.
        // T20 kept this under apply (the readiness rule itself is in every mode): no repeat critique is already
        // unconditional in code (critiquePolicy returns the stored critique of the same picture, 0 calls, in every
        // mode), and the id is a label; neither decides "ready". Moving them would rewrite every auto-critiqued render
        // result in the off arm, also when the critic does not contradict itself (docs/agents-audit/tamar/T20/RESULTS.md).
        const { tamarApply } = await import("../../profession/design/mode");
        if (tamarApply(ws)) {
          const r = rounds(ws, i.subject).filter((x) => x.mediaId === m[1] && x.judgement).at(-1);
          const shown = out.replace(/ Then run critique_design on picture \S+; for a fix/, " The system already sent this picture to the critic (its critique is below; do not ask for it again); for a fix").replace("This is your render: look at it yourself before asking the critic.", "This is your render.");
          return `${shown}\n\nCRITIQUE${r ? ` ${r.id} (round ${r.round}, picture ${m[1]})` : ` of picture ${m[1]}`}, run by the system on this render, no call of yours was needed:\n${c}\nNext: if the verdict is fix_first, send only the changes with revise_layers (it is critiqued again the same way); if ready_for_owner, finish the job.`;
        }
        return `${out}\n\nCRITIQUE (run by the system on this render, no call of yours was needed):\n${c}\nNext: if the verdict is fix_first, send only the changes with revise_layers (it is critiqued again the same way); if ready_for_owner, finish the job.`;
      },
    } as ToolImpl;
  });
}

/** The brief the critic reads in an ad job: the saved brief and the chosen concept, from the job (not a summary). */
export function criticBrief(ws: string, job: NonNullable<ReturnType<typeof openJob>>): string {
  const b = job.brief;
  const d = job.directionsId ? getDirections(ws, job.directionsId) : null;
  const c = d && d.chosen != null ? d.directions[d.chosen] : null;
  return [
    `Owner's request: ${job.request}`,
    `Brief: sells ${b.sells}; audience ${b.audience}; goal ${b.goal}; what stops a viewer ${b.stopper}; desire ${b.desire}; unique ${b.unique}.`,
    c ? `Chosen concept: ${directionBrief(c)}${c.concept ? ` · insight ${c.concept.insight} · promise ${c.concept.promise} · copy's role ${c.concept.copyRole}` : ""}` : "",
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 3000);
}

export { visualLanguage };

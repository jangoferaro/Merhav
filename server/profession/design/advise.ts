/**
 * Design profession: what the designer (Tamar in Hebrew, Giada in Italian) receives at each stage behind
 * TAMAR_GUIDANCE (default off). The selection is the core's (select.ts); the wording, the font list and the local
 * conventions are the business's market layer (locales/*.ts). One entry for both paths:
 *  - the reduced path (pipeline.ts): plan = brief, produce = choose + compose, fix = revise;
 *  - the chat path (the agent loop): start_ad_job and ask_concept_team results (brief, choose; N6's tool-note
 *    pattern), the job card when the conversation restarts at make (compose) and fix (revise).
 * Off: every function returns "" / the input unchanged before reading anything, so requests are byte-identical.
 * Shadow: the selection is computed and recorded; nothing is added. Apply: the text is added.
 *
 * The cap (N6): at most 2 doctrine principles (decision cards + Prime Brains rules) per request; see select.ts.
 * School units (at most 2), the font list and the judgement steps are reference and procedure, not principles.
 */
import { db } from "../../db";
import { CARDS, sourcesOf, type CardStage } from "./core";
import { selectCards, cardRoom } from "./select";
import { schoolUnits, type Unit } from "./school";
import type { Market } from "../../modules/design/school";
import { logTamar } from "./log";
import { tamarMode, designLocale, type TamarMode } from "./mode";
import { biggestWeakness, styleWordTest, type ConceptLike, type RoundState } from "./judgment";
import { measuresText, type Measures } from "./measure";
import type { ArtJudgement, BlindSeen } from "../../modules/design/blindCritic";


export type Block = { mode: TamarMode; locale: string; text: string; cards: string[]; units: string[]; signals: string[]; pbMax: number | undefined };
const NONE: Block = { mode: "off", locale: "", text: "", cards: [], units: [], signals: [], pbMax: undefined };

/**
 * The Prime Brains rules that will be sent at this studio stage (K2), so cards share the cap with them.
 * Read without recording anything (studioMode / routeFor / loadPolicy only).
 */
async function primeBrains(ws: string, stage: "plan" | "produce" | "fix" | null, state: { hasPhoto?: boolean; kind?: "new" | "adapt" }) {
  if (!stage) return { sends: false, ids: [] as string[] };
  const G = await import("../../studio7d15/studioGuidance");
  if (G.studioMode(ws, stage, state) !== "apply") return { sends: false, ids: [] };
  const { loadPolicy } = await import("../../studio7d15/policy");
  const route = G.routeFor(stage, state);
  const ids = loadPolicy()?.routes[route] ?? [];
  return { sends: ids.length > 0, ids: ids.slice(0, process.env.PROFESSIONAL_GUIDANCE_MAX_RULES === "1" ? 1 : 2) };
}

/** Select, record and (in apply) write the block of one request. */
export async function stageBlock(
  ws: string,
  o: { path: "pipeline" | "chat"; stage: string; cardStages: CardStage[]; unitStages?: CardStage[]; signals: string[]; pbStage?: "plan" | "produce" | "fix" | null; pbState?: { hasPhoto?: boolean; kind?: "new" | "adapt" }; extra?: string[]; fonts?: boolean; craft?: boolean; excludeUnits?: string[] }
): Promise<Block> {
  const mode = tamarMode(ws);
  const layer = mode === "off" ? null : designLocale(ws);
  if (mode === "off" || !layer) return NONE;
  const pb = await primeBrains(ws, o.pbStage ?? null, o.pbState ?? {});
  // Prime Brains keeps its first rule; a card citing it is not sent next to it.
  const sel = selectCards({ locale: layer.locale, stages: o.cardStages, signals: o.signals, remaining: cardRoom(pb.sends), excludePb: pb.ids.slice(0, 1) });
  const units: Unit[] = schoolUnits(o.unitStages ?? o.cardStages, sel.signals, 2, o.excludeUnits, layer.locale as Market);
  const parts: string[] = [];
  if (sel.items.length) parts.push(`${layer.heads.cards}\n${sel.items.map((c) => `- ${c.text}`).join("\n")}`);
  if (units.length) parts.push(`${layer.heads.units}\n${units.map((u) => `- ${u.text}`).join("\n")}`);
  if (o.craft && layer.craft) parts.push(`${layer.heads.local} ${layer.craft}`);
  if (o.fonts) parts.push(layer.fontsText());
  for (const e of o.extra ?? []) if (e) parts.push(e);
  const text = parts.join("\n\n");
  const pbMax = pb.sends ? Math.max(0, 2 - (mode === "apply" ? sel.items.length : 0)) : undefined;
  logTamar({ ws, locale: layer.locale, path: o.path, stage: o.stage, mode, signals: sel.signals, cards: sel.items.map((c) => c.id), sent: mode === "apply" ? sel.items.map((c) => c.id) : [], sources: [...sel.items.flatMap(sourcesOf), ...sel.folded.flatMap((f) => sourcesOf(CARDS.find((c) => c.id === f.id)!))], units: units.map((u) => u.key), reason: `${sel.reason}${pb.sends ? `; prime-brains sends ${pb.ids.join("+")}, cards room ${cardRoom(true)}` : ""}`, pbMax: pbMax ?? null, chars: mode === "apply" ? text.length : 0 });
  return { mode, locale: layer.locale, text: mode === "apply" ? text : "", cards: sel.items.map((c) => c.id), units: units.map((u) => u.key), signals: sel.signals, pbMax };
}

// ------------------------------------------------------------------------------------------------ the system (G2)

/** Tool names that exist only in the agent loop: in a structured step nothing can call them. */
export const LOOP_TOOLS = ["recall_design_knowledge", "brand_visual_language", "propose_directions", "render_still", "compose_layers", "revise_layers", "critique_design", "start_ad_job", "use_photo", "assess_photo", "choose_method", "finish_ad_job", "ask_teammate", "ask_concept_team", "choose_direction", "reject_concepts", "read_layers", "inspect_photo", "process_image", "cut_out", "plan_ai_image", "make_ai_image", "plan_ai_edit", "edit_ai_image", "design_toolbox", "visual_catalog", "derive_formats", "record_design_learning"];
const STRUCTURED_NOTE =
  "In these structured steps code runs every tool in order: no tool name is yours to call here, and you see your render only in the fix step. Never write that you looked at, rendered, measured or checked something you did not.";
/** Her standing instructions without the loop's tool names (a reduced-path system only; apply only). */
export function structuredSystem(ws: string, system: string): string {
  if (tamarMode(ws) !== "apply") return system;
  const names = LOOP_TOOLS.join("|");
  const cleaned = system
    .replace(new RegExp(`\\s*\\((?:או|or|o|oppure)\\s+(?:${names})\\)`, "g"), "")
    .replace(new RegExp(`\\s+(?:עם|with|using|via|ב־|ב-|con|tramite)\\s+(?:${names})\\b`, "g"), "")
    .replace(new RegExp(`\\b(?:${names})\\b\\s*`, "g"), "");
  return `${cleaned}\n\n${STRUCTURED_NOTE}`;
}

// ------------------------------------------------------------------------------------------------ the photo (e)

/**
 * The owner's photo or her render for TAMAR, independent of CONCEPT_PHOTO (that switch was meant for the concept
 * team; the shared helper also blinded her). Apply only; otherwise the old helper decides, unchanged.
 */
export async function designerPhoto(ws: string, mediaId: string): Promise<{ mime: "image/jpeg"; data: string } | null> {
  const { photoForTeam, PHOTO_SIDE } = await import("../../modules/design/concepts");
  if (tamarMode(ws) !== "apply" || process.env.CONCEPT_PHOTO !== "0") return photoForTeam(ws, mediaId);
  if (!mediaId) return null;
  const fs = await import("node:fs");
  const { getMedia, mediaPath } = await import("../../modules/studio");
  const m = getMedia(ws, mediaId);
  if (!m || !/^image\/(png|jpeg|webp)$/.test(m.mime) || !fs.existsSync(mediaPath(m))) return null;
  const sharp = (await import("sharp")).default;
  const buf = await sharp(mediaPath(m)).rotate().resize(PHOTO_SIDE, PHOTO_SIDE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer();
  return { mime: "image/jpeg", data: buf.toString("base64") };
}

// ------------------------------------------------------------------------------------------------ the procedure texts

export function ideaTestText(cs: ConceptLike[] | null): string {
  const t = cs ? styleWordTest(cs) : null;
  const code = !t
    ? ""
    : t.fails
      ? ` Code ran the same test on the saved concepts: ${[t.styleOnly.length ? `only style is left of ${t.styleOnly.map((n) => `"${n}"`).join(", ")}` : "", t.collapsed.length ? `${t.collapsed.map(([a, b]) => `"${a}" and "${b}"`).join("; ")} are one idea once the style words are gone` : ""].filter(Boolean).join("; ")}.`
      : " Code ran the same test on the saved concepts: each keeps a concrete idea of its own.";
  return `Choosing one idea: in idea_test write, for each concept, what is seen first, the promise it shows, what could disprove it, and its idea with every style word removed (modern, warm, premium, clean, elegant, bold...). A concept that is only style is not a candidate.${code} In reading_order give the layer ids of your focal element, the offer and the brand, in the order a viewer should meet them: code measures after the render whether that order survives a blur.`;
}

export const SELF_LOOK = `Your own look (self), before you weigh the critic: from Picture 1 and the measurements, write what is seen first, the offer a stranger would read, and the single biggest weakness: a place in the picture and its cause, at the highest level that applies, in this order: material (a wrong fact, a changed product, the brand, an offer that cannot be read) > a blocking check > the offer not understood > it does not stop > the idea is not owned > craft. "Make it pop" is not a weakness. Then change ONE variable (size, position, contrast, crop, family, weight, colour or copy length) and name it. action: fix (one variable), restart (the weakness is the idea: no new round is possible in this step, so it ends as an honest draft and is offered to the owner), or stop (no open fix would make it good enough). verdict for the version you see: ready, draft or not_good_enough; it can never be stronger than the critic's (code enforces it). owner_sentence: one sentence for the owner in the business's language: what works, the one thing not good enough yet, and what would solve it (a photo, their decision, another round).`;

/** The critic's last round, in full, ordered by the single biggest weakness first (code's reading of it). */
export function fullCritique(r: RoundState & { blind: BlindSeen | null; judgement: ArtJudgement | null }): string {
  const w = biggestWeakness(r);
  const j = r.judgement;
  const b = r.blind;
  const out: string[] = [`THE CRITIQUE, ordered by the biggest weakness first (code reads it as: ${w.level}, ${w.why}).`];
  const tech = r.tech.filter((t) => t.severity === "block").concat(r.tech.filter((t) => t.severity !== "block"));
  if (tech.length) out.push(`Measured findings:\n${tech.map((t) => `- [${t.severity}] ${t.check}: ${t.detail}`).join("\n")}`);
  if (j) {
    out.push(`Verdict: ${j.verdict}. Gap to the intent: ${j.intentGap}`);
    if (j.topFixes.length) out.push(`Top fixes (the critic's order):\n${j.topFixes.map((f) => `- ${f}`).join("\n")}`);
    const c = j.commercial;
    if (c) {
      const qs = Object.entries(c) as [string, { answer: string; why: string }][];
      const order = (a: string) => (a === "no" ? 0 : a === "partly" ? 1 : 2);
      out.push(`Commercial questions (weakest first):\n${qs.sort((x, y) => order(x[1].answer) - order(y[1].answer)).map(([k, v]) => `- ${k}: ${v.answer}, ${v.why}`).join("\n")}`);
    }
    const dims = j.dimensions.filter((d) => d.score != null).sort((a, b2) => (a.score ?? 9) - (b2.score ?? 9));
    if (dims.length) out.push(`Scores (lowest first):\n${dims.map((d) => `- ${d.dimension} ${d.score}/5: ${d.evidence}${d.fix ? ` Fix: ${d.fix}` : ""}`).join("\n")}`);
    if (j.ad?.oneChange) out.push(`The one change the critic would make: ${j.ad.oneChange}`);
  }
  if (b) out.push(`The blind viewer (saw only the picture): offer seen "${b.offerSeen}"; message "${b.messageRead}"; first attention "${b.attention}"; action asked "${b.actionAsked}"${b.unclear.length ? `; unclear: ${b.unclear.join("; ")}` : ""}${b.feed ? `; at feed size: ${b.feed}` : ""}.`);
  return out.join("\n");
}

// ------------------------------------------------------------------------------------------------ chat: recalled knowledge

let recallReady = false;
function ensureRecall() {
  if (recallReady) return;
  db().exec("CREATE TABLE IF NOT EXISTS design_recall (workspace_id TEXT NOT NULL, job_id TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (workspace_id, job_id, kind, key))");
  recallReady = true;
}
export const resetTamarRecall = () => void (recallReady = false);
/**
 * What her recall returned (apply only), so the make and fix cards can carry a digest of it. Keyed by business and
 * job (a recall before the job opened is kept under the business with no job, and joins the job opened within the
 * hour): nothing of one business is ever read for another.
 */
export function rememberRecall(ws: string, jobId: string | null, items: { kind: "school" | "handbook"; key: string; text: string }[]) {
  ensureRecall();
  const ins = db().prepare("INSERT OR IGNORE INTO design_recall (workspace_id, job_id, kind, key, text, at) VALUES (?,?,?,?,?,?)");
  for (const i of items) ins.run(ws, jobId ?? "", i.kind, i.key.slice(0, 200), i.text.slice(0, 400), Date.now());
}
export function recalled(ws: string, job: { id: string; createdAt: number }): { kind: string; key: string; text: string }[] {
  ensureRecall();
  return db()
    .prepare("SELECT kind, key, text FROM design_recall WHERE workspace_id = ? AND (job_id = ? OR (job_id = '' AND at >= ?)) ORDER BY at, rowid")
    .all(ws, job.id, job.createdAt - 3_600_000) as { kind: string; key: string; text: string }[];
}

export { CARDS };

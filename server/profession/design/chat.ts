/**
 * Design profession: the owner-chat path (the agent loop), behind TAMAR_GUIDANCE. Off: the tools run unchanged and
 * the job card is unchanged (every function returns "" / the original result before reading anything).
 *
 *  open stage   start_ad_job  -> brief cards, as a tool-result note (N6's note rule: at most 2 principles a note,
 *               one note per situation per turn);
 *               ask_concept_team -> choose cards + the style-word test on the saved concepts + the overrule rule.
 *  make stage   the job card (the conversation restarts) carries: the verified facts and her earlier decisions
 *               with their reasons (already in the card), a compact digest of what her recall returned in this job
 *               (finding a), compose cards + code-chosen school units (finding c), the market's fonts and local
 *               conventions.
 *  fix stage    the job card carries her own last render (a see mark resolved into a picture by the loop, counted
 *               by the loop's image reservation like every picture) and the FULL last critique ordered by the single
 *               biggest weakness (finding b), measured by code, revise cards, the self-look and the digest.
 */
import { stageBlock, ideaTestText, SELF_LOOK, fullCritique, recalled } from "./advise";
import { tamarMode, designLocale } from "./mode";
import { LOCALES } from "./locale";
import { marketLeaks } from "../core";
import { briefSignals, produceSignals, reviseSignals, photoWeakFrom } from "./signals";
import { measureRender, measuresText } from "./measure";
import { ownerPhoto, ownerPhotoLine, brandDigest, REAL_ORDER, ownerPrefsLine } from "./carry";
import type { ConceptLike } from "./judgment";
import type { AdJob } from "../../modules/design/adJob";
import type { ToolImpl } from "../../llm";
import type { TechFinding } from "../../modules/design/techCheck";
import type { ArtJudgement, BlindSeen } from "../../modules/design/blindCritic";

/** Workspaces whose reduced pipeline is running now: its own hooks speak there, the chat notes stay silent. */
export const inPipeline = new Set<string>();
/** One note per situation per turn (N6): the same stage note is not repeated within a job. */
const said = new Set<string>();
export const clearChatNotes = () => said.clear();

const CHAT_OVERRULE =
  "Independent judgement: you may reject the team's concepts or copy, or a principle given to you, when it is wrong for THIS brief, but only with a professional reason (what in this brief, photo or fact makes it wrong) AND a worthy alternative you then make. reject_concepts carries both: the reason, and in next whether the team tries again or you write your own.";

/** The team's concepts were just offered and are the ones on the table (the job's concept log, newest entry). */
export function teamConceptsOnTable(j: Pick<AdJob, "concepts" | "directionsId">): boolean {
  const last = j.concepts.at(-1);
  return !!j.directionsId && last?.source === "team" && last.outcome === "offered" && last.directionsId === j.directionsId;
}

/** T17: the team's call in this job was just refused by the concept check (the job's concept log, newest entry). */
export function teamCallFailed(j: Pick<AdJob, "concepts">): boolean {
  const last = j.concepts.at(-1);
  return last?.source === "team" && last.outcome === "failed";
}

async function noteFor(ws: string, tool: string, out: string): Promise<string> {
  if (inPipeline.has(ws)) return "";
  const { openJob } = await import("../../modules/design/adJob");
  const j = openJob(ws);
  if (!j) return "";
  const key = `${ws}:${j.id}:${tool}`;
  if (tool === "start_ad_job") {
    if (!/^Job \S+ started/.test(out) || said.has(key)) return "";
    said.add(key);
    return (await stageBlock(ws, { path: "chat", stage: "open:brief", cardStages: ["brief"], signals: briefSignals({ hasPhoto: !!j.mediaId, kind: j.kind }) })).text;
  }
  if (tool === "ask_concept_team") {
    // T9: the job's own record says the team's concepts are on the table (structured), not the result's wording:
    // the result names the business's own team, so a text match would silently switch this note off.
    // T17 (G212): a team call the concept check refused (one idea in different styles) is recorded on the job as
    // failed: the similar-routes card's own verified source, and the moment she must write distinct concepts herself.
    const failed = teamCallFailed(j);
    if (!failed && !teamConceptsOnTable(j)) return "";
    const turnKey = `${key}:${failed ? `failed:${j.concepts.length}` : j.directionsId}`;
    if (said.has(turnKey)) return "";
    said.add(turnKey);
    const { getDirections } = await import("../../modules/design/directions");
    const cs = (failed ? null : (getDirections(ws, j.directionsId)?.directions ?? null)) as ConceptLike[] | null;
    const layer = designLocale(ws)!;
    const sig = produceSignals(ws, { layer, job: j, hasPhoto: !!j.mediaId, photoWeak: false, concepts: cs }).filter((s) => ["similar_routes", "no_photo", "new_work"].includes(s));
    const b = await stageBlock(ws, { path: "chat", stage: "open:choose", cardStages: ["choose"], signals: sig, extra: [ideaTestText(cs).replace(/ In reading_order[\s\S]*$/, ""), CHAT_OVERRULE] });
    return b.text;
  }
  return "";
}

const CHAT_FIX_OVERRULE =
  "Independent judgement: you may decline one of the critic's fixes, or a principle given to you, when it is wrong for THIS brief, but only with a professional reason AND the worthy alternative you make instead; write both in the rationale of revise_layers.";

/** The design tools with the chat notes attached (the list is returned as it is when the switch is off). */
export function withChatNotes(ws: string, list: ToolImpl[]): ToolImpl[] {
  const NOTED = new Set(["start_ad_job", "ask_concept_team"]);
  return list.map((t) =>
    !NOTED.has(t.name)
      ? t
      : {
          ...t,
          run: async (i: unknown) => {
            const out = await t.run(i);
            if (tamarMode(ws) === "off" || typeof out !== "string") return out;
            const n = await noteFor(ws, t.name, out);
            return n ? `${out}\n\n${n}` : out;
          },
        }
  );
}

/**
 * T9: what reaches this market from the recall record. Retrieval already filters by market; this also drops a record
 * kept before that filter existed (or written by any other path) whose text carries another market's markers.
 */
function recalledHere(ws: string, j: AdJob) {
  const layer = designLocale(ws);
  const items = recalled(ws, j);
  if (!layer) return items;
  const markers = Object.fromEntries(Object.entries(LOCALES).map(([k, L]) => [k, L.markers]));
  return items.filter((i) => !marketLeaks(`${i.key} ${i.text}`, layer.locale, markers).some((x) => x.includes(":hard:")));
}

function digest(ws: string, j: AdJob): string {
  const items = recalledHere(ws, j);
  if (!items.length) return "";
  // Compact: at most 6 items, 220 characters each (the full text is one recall away).
  const lines = items.slice(0, 6).map((i) => `- ${i.key}: ${i.text.length > 220 ? `${i.text.slice(0, 219)}…` : i.text}`);
  return `What your recall returned in this job (kept so it is not lost when the conversation restarts; ${items.length} item(s), the first ${lines.length} shown):\n${lines.join("\n")}`;
}

async function lastRender(ws: string, j: AdJob) {
  const { db } = await import("../../db");
  const r = db()
    .prepare("SELECT subject, media_id, tech, blind, judgement FROM design_critiques WHERE workspace_id = ? AND created_at >= ? ORDER BY created_at DESC, round DESC LIMIT 1")
    .get(ws, j.createdAt) as { subject: string; media_id: string; tech: string | null; blind: string | null; judgement: string | null } | undefined;
  if (!r) return null;
  const p = <T>(s: string | null): T | null => (s ? (JSON.parse(s) as T) : null);
  return { subject: r.subject, mediaId: r.media_id, tech: p<TechFinding[]>(r.tech) ?? [], blind: p<BlindSeen>(r.blind), judgement: p<ArtJudgement>(r.judgement) };
}

/** The design profession's part of the job card at make and fix (apply: text; shadow: recorded only). */
export async function chatCard(ws: string, j: AdJob, stage: "open" | "make" | "fix"): Promise<string> {
  if (tamarMode(ws) === "off" || stage === "open") return "";
  const layer = designLocale(ws)!;
  const dig = digest(ws, j);
  const exclude = recalledHere(ws, j).map((i) => i.key);
  if (stage === "make") {
    let photoWeak = false;
    if (j.photo?.assetId) {
      const { inspectPhoto } = await import("../../modules/visual/inspect");
      photoWeak = photoWeakFrom(await inspectPhoto(ws, j.photo.assetId).catch(() => null));
    }
    const sig = produceSignals(ws, { layer, job: j, hasPhoto: !!j.mediaId, photoWeak, concepts: null });
    // T11: the owner's verified photo (the job's source; on the path through the CEO the request carries none) and
    // the business's own brand digest; then the real order of render, critic and self-look (P10).
    const src = ownerPhoto(ws, j.mediaId);
    const b = await stageBlock(ws, { path: "chat", stage: "make", cardStages: ["compose"], signals: sig, extra: [src ? ownerPhotoLine(src, "make") : "", await ownerPrefsLine(ws), await brandDigest(ws), REAL_ORDER, dig], fonts: true, craft: true, excludeUnits: exclude });
    return b.text;
  }
  // T15: the owner's learned preference stays through fix too (data, not a principle: the N6 cap is unchanged).
  const prefs = await ownerPrefsLine(ws);
  const last = await lastRender(ws, j);
  if (!last) {
    const b = await stageBlock(ws, { path: "chat", stage: "fix", cardStages: ["revise"], signals: [], extra: [prefs, dig] });
    return b.text;
  }
  let meas = null;
  try {
    const fs = await import("node:fs");
    const { getMedia, mediaPath } = await import("../../modules/studio");
    const m = getMedia(ws, last.mediaId);
    if (m && fs.existsSync(mediaPath(m))) meas = await measureRender(fs.readFileSync(mediaPath(m)), { format: (j.delivery?.format ?? "portrait") as never, layers: [] });
  } catch {
    meas = null;
  }
  const measured = meas ? { blurKeepsOrder: meas.blur.keepsOrder, smallestInfoPx: meas.feedText.smallestInfo?.px ?? null, minText: meas.feedText.techMin } : undefined;
  const sig = reviseSignals({ ...last, blurKeepsOrder: meas?.blur.keepsOrder ?? null });
  const { seeMedia } = await import("../../modules/visual/see");
  const src = ownerPhoto(ws, j.mediaId);
  // T11 (P10): render, source, measurements and her own look come before the critique (one request, no extra call).
  const b = await stageBlock(ws, {
    path: "chat",
    stage: "fix",
    cardStages: ["revise"],
    signals: sig,
    extra: [
      `Your last render ("${last.subject}", picture ${last.mediaId}) is shown with this card: look at it before you read the critique.${seeMedia(last.mediaId)}`,
      src ? ownerPhotoLine(src, "fix") : "",
      meas ? measuresText(meas) : "",
      SELF_LOOK.replace(/^Your own look \(self\), before you weigh the critic: from Picture 1 and the measurements, write/, "Your own look, before you read the critique below: from your render and the measurements, decide").replace(/ \(code enforces it\)/, ""),
      fullCritique({ ...last, measured }),
      CHAT_FIX_OVERRULE,
      prefs,
      dig,
    ],
    excludeUnits: exclude,
  });
  return b.text;
}

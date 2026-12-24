/**
 * Studio close-out: the professional short path of an adaptation (start_ad_job kind adapt): an existing piece made
 * again for another format, or updated in its own (a price, a text).
 *
 * Measured in the spot test (spot-1, K1 turn 2, 20 of 20 steps, the story never made): an adaptation went through the
 * whole planning of a new ad again, because the product told it to. start_ad_job answered "use_photo, then
 * assess_photo"; assess_photo answered "write the direction with propose_directions, choose it, then choose_method";
 * propose_directions asked for a full concept (insight, need, promise, ...) for a change of price. The designer looked
 * at the same photo again, wrote and re-wrote directions of the campaign already chosen (three steps each time, two
 * of them refusals), chose one, chose the same method, and revise_layers on the delivered piece answered "Nothing to
 * revise" because it was made in an earlier task. Twice in one turn (post, then story).
 *
 * Now, when an adaptation starts and this business has a delivered piece (named in the request by its id, else the
 * newest one), the job keeps what that piece was made from, from the records, with no model call:
 *   - the concept: the same directions record and its chosen index (the campaign's idea, with its why);
 *   - the owner's photo, and the designer's own reading of it (when the photo is the same one);
 *   - the method (the same photo, the same idea: nothing to choose again);
 *   - the piece itself: its layer document (type, colours, words, layout) is listed in the job card, and revise_layers /
 *     read_layers work on it by its subject (in its own format; another format is refused before any round is used).
 * The job then starts in production (stage make): the conversation starts again from the owner's request and the job
 * card, which shows the photo and the delivered piece, and only the production tools run. The concept tools
 * (ask_concept_team, propose_directions, choose_direction, assess_photo, choose_method) do not run in that stage.
 *
 * What is NOT inherited, on purpose: the composition of the new format (the designer re-composes freely: layout, crop,
 * scale), the technical check and the art critique (every render is checked and critiqued on its own pixels), and the
 * facts of this job (its own brief: a price the owner corrected is this job's price). Every gate stays as it is: the
 * step limit, the budget, the format of the delivery, the price check, readiness.
 *
 * Not inherited when there is nothing safe to keep: another photo than the piece's (it must be read afresh), no
 * delivered piece, or a source whose concept was never chosen. Then the adaptation runs as before.
 * DESIGN_ADAPT_INHERIT=0 turns it off.
 */
import { db, now } from "../../db";
import { getJob, logConcept, linkDirections, enterPhase, type AdJob, type MethodChoice, type PhotoReading } from "./adJob";
import { getDirections } from "./directions";
import { pieceDoc } from "./pieceDoc";
import { seeAsset, seeMedia } from "../visual/see";
import { pricesIn } from "../../precedence";
import { changesOf } from "./deliveryLine";
import { ownerTextForChecks } from "./adJob";
import { workspaceLocale } from "../../locale";

export const adaptInheritOn = () => process.env.DESIGN_ADAPT_INHERIT !== "0";

const MARK = "inherited from piece ";
const PIECE = /\bpr_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/;

type Row = { id: string };
/** This business's jobs that delivered a piece (newest first), apart from `except`. */
function deliveredJobs(ws: string, except: string): AdJob[] {
  const rows = db()
    .prepare("SELECT id FROM ad_jobs WHERE workspace_id = ? AND id != ? AND status NOT IN ('open','rejected') AND selected != '' ORDER BY created_at DESC, rowid DESC LIMIT 50")
    .all(ws, except) as Row[];
  return rows.map((r) => getJob(ws, r.id)).filter((j): j is AdJob => !!j);
}

/** The piece an adaptation starts from, when it was inherited: read from the job's own concept record. */
export function inheritedFrom(j: AdJob): { pieceId: string; jobId: string } | null {
  const e = j.concepts.find((c) => c.outcome === "chosen" && c.reason?.startsWith(MARK));
  const m = e ? /^inherited from piece (\S+) of job (\S+?)[:,]/.exec(e.reason!) : null;
  return m ? { pieceId: m[1], jobId: m[2] } : null;
}

/**
 * Keeps, for an adaptation just started, what its source piece was made from (see the file's comment). Returns what
 * was kept, or null when nothing was (the adaptation then runs as before). No model call, no money.
 */
export function inheritForAdapt(ws: string, jobId: string): { from: AdJob; pieceId: string; kept: string[] } | null {
  if (!adaptInheritOn()) return null;
  const j = getJob(ws, jobId);
  if (!j || j.kind !== "adapt" || j.status !== "open" || j.directionsId || j.pieces.length) return null;
  const jobs = deliveredJobs(ws, j.id);
  // A piece the owner (or the designer) named by its id in the request; else the newest delivered piece.
  const named = PIECE.exec(j.request)?.[0];
  const src = (named ? jobs.find((x) => x.pieces.includes(named)) : null) ?? jobs[0];
  if (!src) return null;
  const pieceId = named && src.pieces.includes(named) ? named : src.selected;
  const d = src.directionsId ? getDirections(ws, src.directionsId) : null;
  if (!d || d.chosen == null) return null;
  // Another photo than the piece's: it is new raw material, read afresh (nothing kept).
  if (j.mediaId && src.mediaId && j.mediaId !== src.mediaId) return null;
  const mediaId = j.mediaId || src.mediaId;
  // The reading and the method: the source job's own, else those of the newest earlier job on the same photo and the
  // same campaign (an adaptation that kept them without writing them again).
  const same = [src, ...jobs.filter((x) => x.id !== src.id && x.mediaId === mediaId)];
  const photo: PhotoReading | null = mediaId ? (same.find((x) => x.photo)?.photo ?? null) : null;
  const method: MethodChoice | null = same.find((x) => x.method)?.method ?? null;
  const kept: string[] = ["concept"];
  if (mediaId && !j.mediaId) db().prepare("UPDATE ad_jobs SET media_id = ? WHERE id = ? AND workspace_id = ?").run(mediaId, j.id, ws);
  if (mediaId) kept.push("photo");
  linkDirections(ws, j.id, src.directionsId);
  logConcept(ws, j.id, {
    source: "designer",
    outcome: "chosen",
    directionsId: src.directionsId,
    index: d.chosen,
    name: d.directions[d.chosen]?.name,
    reason: `${MARK}${pieceId} of job ${src.id}: an adaptation keeps the campaign's chosen concept`,
  });
  const now0 = getJob(ws, j.id)!;
  if (photo) {
    now0.photo = photo;
    kept.push("photo reading");
  }
  if (method) {
    now0.method = {
      ...method,
      reason: `kept from job ${src.id}: ${method.reason}`.slice(0, 800),
      at: now(),
    };
    kept.push("method");
  }
  db()
    .prepare("UPDATE ad_jobs SET photo = ?, method = ?, updated_at = ? WHERE id = ? AND workspace_id = ?")
    .run(now0.photo ? JSON.stringify(now0.photo) : "{}", now0.method ? JSON.stringify(now0.method) : "{}", now(), j.id, ws);
  // Production starts now: nothing is left to plan.
  enterPhase(ws, j.id, "creative");
  return { from: src, pieceId, kept };
}

const box = (l: Record<string, unknown>) => [l.x, l.y, l.w, l.h].map((n) => Math.round(Number(n ?? 0))).join(",");

/**
 * The adaptation's part of the job card (and of start_ad_job's answer): the piece it starts from, its layers, the
 * pictures to look at, and what to do now. "" when the job did not inherit.
 */
export async function adaptCard(ws: string, j: AdJob, o: { now?: boolean } = {}): Promise<string> {
  const from = inheritedFrom(j);
  if (!from || !j.delivery) return "";
  const { getProduction } = await import("../studio/production");
  const p = getProduction(ws, from.pieceId);
  const picture = p ? ((JSON.parse(p.media || "[]") as string[])[0] ?? "") : "";
  const doc = pieceDoc(ws, from.pieceId);
  const f = j.delivery;
  const out: string[] = [];
  const srcFormat = doc?.format ?? p?.format ?? "?";
  out.push(
    `ADAPTATION of piece ${from.pieceId} (job ${from.jobId}${doc ? `, ${doc.format} "${doc.subject}"` : ""}). Kept from it and not done again: the chosen concept, the owner's photo${j.photo ? " and your reading of it" : ""}${j.method ? ", the method" : ""} (above). Not kept: the layout of this format, and the checks: this job's render gets its own technical check and its own critique.`,
  );
  // Past the making (fixing this job's own render): the header only; the source's layers and pictures were for the making.
  if (o.now === false) return out.join("\n");
  if (doc) {
    const layers = (doc.doc.layers as Record<string, unknown>[]) ?? [];
    const d = doc.doc as {
      width?: number;
      height?: number;
      background?: unknown;
    };
    out.push(
      `Its layer document, subject "${doc.subject}" (${doc.format}${d.width ? ` ${d.width}x${d.height}` : ""}, background ${JSON.stringify(d.background ?? "")}, ${layers.length} layers, bottom first; read_layers "${doc.subject}" with ids gives any layer in full):`,
      ...layers.map(
        (l) =>
          `- ${l.id} ${l.kind} [${box(l)}]${l.protected ? " protected" : ""}${typeof l.text === "string" ? ` "${String(l.text).replace(/\n/g, " | ").slice(0, 80)}"` : ""}${l.kind === "text" && l.family ? ` ${String(l.family)}${l.size ? ` ${String(l.size)}px` : ""}${l.fill && typeof l.fill === "string" ? ` ${l.fill}` : ""}` : ""}${l.kind === "image" && l.assetId ? ` asset ${String(l.assetId)}` : ""}`,
      ),
    );
  }
  const photoMark = j.photo ? seeAsset(j.photo.assetId) : j.mediaId ? seeMedia(j.mediaId) : "";
  if (photoMark || picture)
    out.push(
      `Shown with this card: ${[photoMark ? `the owner's photo (media ${j.mediaId}${j.photo ? `, asset ${j.photo.assetId}` : ""})` : "", picture ? `the piece as delivered (picture ${picture})` : ""].filter(Boolean).join(" and ")}.${photoMark}${picture ? seeMedia(picture) : ""}`,
    );
  const sameFormat = srcFormat === f.format;
  const upd = sameFormat && doc ? priceUpdate(ws, doc.doc) : null;
  out.push(
    `Now: make this job's ${f.format} ${f.width}x${f.height} from it, with this job's facts (a price the owner corrected is the one to show). ` +
      (sameFormat && doc
        ? upd
          ? `Same format, a new price: the owner gave ${upd.prices.join(", ")} for the piece they already have, and the price is shown on ${upd.layers.map((l) => `"${l}"`).join(", ")}. If the price is all they asked to change in it, keep the approved design as it is: revise_layers on subject "${doc.subject}" changing only the text of ${upd.layers.length > 1 ? "those layers" : "that layer"} (a new round; the delivered piece stays as it is). The render gets its own technical check, price check and critique.`
          : `Same format: revise_layers on subject "${doc.subject}" with only what changes is enough (a new round; the delivered piece stays as it is), or compose it again if the change needs it.`
        : `A new format is a new composition, not a resize: compose_layers in ${f.format}, re-composing freely for it (layout, crop, scale), with the campaign's idea, photo, type and colours.`) +
      " The system checks and critiques the render on its own pixels; then finish_ad_job.",
  );
  return out.join("\n");
}

/** read_layers / revise_layers of the open adaptation's source piece, by its subject (null when it is not that). */
export function adaptSourceDoc(ws: string, subject: string) {
  const j = db().prepare("SELECT id FROM ad_jobs WHERE workspace_id = ? AND status = 'open' ORDER BY created_at DESC, rowid DESC LIMIT 1").get(ws) as Row | undefined;
  const job = j ? getJob(ws, j.id) : null;
  const from = job ? inheritedFrom(job) : null;
  const doc = from ? pieceDoc(ws, from.pieceId) : null;
  return doc && doc.subject.trim().toLocaleLowerCase() === subject.trim().toLocaleLowerCase() ? doc : null;
}

type AnyLayer = { id?: string; kind?: string; text?: unknown; runs?: { text?: string }[]; children?: AnyLayer[] };
const layerText = (l: AnyLayer) => (typeof l.text === "string" ? l.text : Array.isArray(l.runs) ? l.runs.map((r) => r?.text ?? "").join("") : "");
function allLayers(ls: unknown, out: AnyLayer[] = []): AnyLayer[] {
  if (Array.isArray(ls)) for (const l of ls as AnyLayer[]) if (l && typeof l === "object") (out.push(l), l.kind === "group" && allLayers(l.children, out));
  return out;
}

/**
 * Spot2-1, a price change of a delivered piece (he "₪260 → ₪240", it "45 € → 40 €"): the owner's words of this job give a
 * price the delivered piece does not show, and the piece shows a price on some layer. Returns those layers' ids and the
 * new prices (null when it is not that). Read from the owner's own words (never a model's) and the layer document.
 */
const pricesOnFile = (ws: string): number[] => {
  const w = db().prepare("SELECT profile FROM workspaces WHERE id = ?").get(ws) as { profile: string | null } | undefined;
  try {
    const services = (JSON.parse(w?.profile || "{}") as { services?: { price?: unknown }[] }).services ?? [];
    return services.flatMap((s) => (typeof s.price === "string" ? pricesIn(s.price) : []));
  } catch {
    return [];
  }
};

export function priceUpdate(ws: string, doc: Record<string, unknown>): { prices: string[]; layers: string[] } | null {
  const layers = allLayers(doc.layers).filter((l) => typeof l.id === "string" && pricesIn(layerText(l)).length);
  if (!layers.length) return null;
  const shown = new Set(layers.flatMap((l) => pricesIn(layerText(l))));
  const words = ownerTextForChecks(ws);
  const named = [...new Set(pricesIn(words))];
  // The owner's words name the old price too ("240, not 260"). A piece that already shows a price the owner named and
  // the business details do not hold carries the owner's new price already: not a price update.
  const onFile = new Set(pricesOnFile(ws));
  if (named.some((n) => shown.has(n) && !onFile.has(n))) return null;
  const fresh = named.filter((n) => !shown.has(n));
  if (!fresh.length) return null;
  const cur = /€/.test(words) || layers.some((l) => /€/.test(layerText(l))) ? "€" : "₪";
  return { prices: fresh.map((n) => (cur === "€" ? `${n} €` : `₪${n}`)), layers: layers.map((l) => String(l.id)) };
}

/**
 * Spot2-1: after a render of an adaptation in the delivered piece's own format, what changed against the piece the owner
 * already has, measured on the two layer documents (deliveryLine.changesOf): the price only, or more. "" otherwise.
 */
export function adaptChangeNote(ws: string, renderOut: string): string {
  const id = /\(piece (pr_[0-9a-f-]{36}), picture /.exec(renderOut)?.[1];
  const j = db().prepare("SELECT id FROM ad_jobs WHERE workspace_id = ? AND status = 'open' ORDER BY created_at DESC, rowid DESC LIMIT 1").get(ws) as Row | undefined;
  const job = j ? getJob(ws, j.id) : null;
  const from = job ? inheritedFrom(job) : null;
  if (!id || !from) return "";
  const [a, b] = [pieceDoc(ws, from.pieceId), pieceDoc(ws, id)];
  if (!a || !b || a.format !== b.format) return "";
  const c = changesOf(a.doc, b.doc, workspaceLocale(ws) === "it" ? "it" : "he");
  const price = c.prices.map(([x, y]) => `${x} -> ${y}`).join(", ");
  if (c.priceOnly) return `Measured against the delivered piece the owner already has: only the price changed (${price}); the approved design is kept.`;
  const other = c.items.slice(c.prices.length);
  if (!other.length) return "";
  const upd = priceUpdate(ws, a.doc);
  return `Measured against the delivered piece the owner already has: ${price ? `the price changed (${price}), and the design changed too` : "the design changed"}: ${other.join("; ")}.${upd ? " The owner asked for a new price: the approved design changes only where the owner's request needs it." : ""}`;
}

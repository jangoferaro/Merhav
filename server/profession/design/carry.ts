/**
 * T11: what the owner-chat path carries into the job card behind TAMAR_GUIDANCE=apply, so the designer keeps her
 * source material when the conversation restarts at make and fix (measured missing in T10 on the path through the
 * CEO and the CMO). Both markets; nothing here has market wording. Every read is keyed by THIS workspace, so another
 * business's photo or brand can never be carried (getMedia, visualLanguage and getBrandKit all filter by workspace).
 *
 *  ownerPhoto   the job's photo when it is verifiably the owner's: a media row of this business, an image, saved
 *               from the owner (meta.from = "owner", the mark keepOwnerPhotos and runPipeline set) and not generated.
 *               The same file the direct chat already holds in the owner's request; the agent loop does not send a
 *               picture twice (pictureMemory), so the direct chat gets no extra image.
 *  brandDigest  a compact digest of the business's own brand kit and stored visual language (no model, no summary:
 *               the stored fields, the most binding first, each cut short, the whole capped).
 */
import { db } from "../../db";
import { seeMedia } from "../../modules/visual/see";

export function ownerPhoto(ws: string, mediaId: string): string | null {
  if (!mediaId) return null;
  try {
    const m = db().prepare("SELECT kind, mime, meta FROM media WHERE id = ? AND workspace_id = ?").get(mediaId, ws) as { kind: string; mime: string; meta: string } | undefined;
    if (!m || m.kind !== "upload" || !/^image\//.test(m.mime)) return null;
    const meta = JSON.parse(m.meta || "{}") as { from?: string; generated?: boolean };
    return meta.from === "owner" && !meta.generated ? mediaId : null;
  } catch {
    return null;
  }
}

/** The line that carries the owner's photo (a see mark the agent loop turns into the picture, or drops if shown). */
export function ownerPhotoLine(id: string, stage: "make" | "fix"): string {
  return stage === "make"
    ? `The owner's photo (picture ${id}), the source this job works from, is shown with this card (or above, with the owner's request, when it is already there): keep the product as photographed.${seeMedia(id)}`
    : `The owner's photo (picture ${id}), the source, is shown after your render (or above, with the owner's request): compare your render with it, the product must stay as photographed.${seeMedia(id)}`;
}

export const BRAND_DIGEST_MAX = 900;
const cut = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** The business's own brand, compact: "" when it has neither a stored visual language nor a brand palette. */
export async function brandDigest(ws: string): Promise<string> {
  const { visualLanguage, isProposal } = await import("../../modules/design/visualLanguage");
  const { getBrandKit, hasBrandKit } = await import("../../modules/brandkit");
  const vl = visualLanguage(ws);
  const kitOn = hasBrandKit(ws);
  if (!vl.version && !kitOn) return "";
  const k = getBrandKit(ws);
  const d = vl.data;
  const lines: string[] = [];
  if (vl.version) lines.push(isProposal(vl.note) ? `visual language v${vl.version}: a PROPOSAL not yet agreed by the owner (suggestions, not rules)` : `visual language v${vl.version} (agreed)`);
  if (d.rules.length) lines.push(`must hold: ${cut(d.rules.join("; "), 220)}`);
  for (const [key, v] of [["colour", d.colorRules], ["type", d.typeHierarchy], ["logo", d.logoRules], ["composition", d.composition], ["photography", d.photographic], ["materiality", d.materiality], ["voice", d.voice]] as const) if (v) lines.push(`${key}: ${cut(v, 140)}`);
  if (d.rejected.length) lines.push(`rejected before: ${cut(d.rejected.join("; "), 140)}`);
  if (d.constraints.length) lines.push(`constraints: ${cut(d.constraints.join("; "), 140)}`);
  if (kitOn && k.palette) lines.push(`palette: ${cut(Object.entries(k.palette).map(([n, c]) => `${n} ${c}`).join(", "), 160)}`);
  if (k.font || k.bodyFont) lines.push(`fonts: name ${k.font || "(by voice)"}, text ${k.bodyFont || "(by voice)"}`);
  if (k.logoMediaId) lines.push("logo: the owner's own file, used as is");
  else if (k.drawn) lines.push("logo: drawn, chosen by the owner; used as is, flat, never set again in type");
  const head = "The brand, from this business's own brand kit and visual language (a digest of the stored fields; brand_visual_language get shows all):";
  let body = "";
  for (const l of lines) {
    const next = `${body}\n- ${l}`;
    if (head.length + next.length > BRAND_DIGEST_MAX) break;
    body = next;
  }
  return body ? `${head}${body}` : "";
}

/**
 * P10, the self-look and the critic: the critic runs by code on every render as soon as it passes the measured check
 * (autoCritique), and the conversation restarts at fix. The instruction "look yourself, then ask for the critique"
 * (her standing instructions, both markets) is restated here as it really happens; the fix card shows her render and
 * the measurements, asks for her own look, and only then gives the critique.
 */
export const REAL_ORDER =
  "How the critique works in this product (this replaces \"look yourself, then ask for the critique\" in your instructions): you do not call critique_design. The system's critic judges every render as soon as it passes the measured check. The fixing stage then opens with your render first, then the measurements, then a request for your own look, and only after that the critique: form your own look from the picture before you read it.";

/**
 * T15: what this owner prefers, learned from their own decisions (layer owner_pref), kept through make and fix
 * (T14 measured it only in the start_ad_job result, lost when the conversation restarts). This business's rows
 * only (never a shared row, never another business's), the most confident first, at most 3, each cut short.
 * It is the owner's data, like the owner's memory, not a doctrine principle: the N6 cap (at most 2 decision cards
 * or Prime Brains rules a request) is untouched, the selection does not see it.
 */
export const OWNER_PREFS_MAX = 3;
export async function ownerPrefsLine(ws: string): Promise<string> {
  const { learningsFor } = await import("../../modules/design/learnings");
  const ls = learningsFor(ws, ["owner_pref"]).filter((l) => l.workspace_id === ws).slice(0, OWNER_PREFS_MAX);
  if (!ls.length) return "";
  return `What this owner prefers (learned from their own decisions in this business; a preference to apply, not a rule over the brief, the facts or what the owner asks now; it may change how a fact is shown, never the fact: a price, its unit, a duration, an offer and a contact stay exactly as in the verified facts):\n${ls.map((l) => `- ${cut(l.statement, 200)} (confidence ${l.confidence.toFixed(1)})`).join("\n")}`;
}

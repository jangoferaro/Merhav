/**
 * Photography profession: focused retrieval. No model call, no embedding, no free text: the input is the job's
 * commercial goal and purpose (chosen by the agent from a fixed vocabulary, or set by code), the role (catalog key or
 * product step, set by code), and the evidence of the real material (what the agent says it actually sees in the
 * business's photos, plus what code knows). Never all 24 cards: at most CAP (shot lists SHOT_LIST_CAP, an owner
 * request ONE), in the business's market language only. Zero cards is a valid answer.
 *
 * Roles get only their slice (fields) of a card:
 *   designer  Tamar / Giada  when to use, from existing material, the check (owner request: the phone tip)
 *   creative  Alon / Luca    the same; for video, real footage only, with the phone tip (the owner films)
 *   social    Shira / Sofia  when to use, the phone tip, the check (content the owner shoots)
 *   cmo       Gal / Giulia   when to use (campaign shot lists)
 *   ads       Yoav / Matteo  when to use and the check (an ad's picture against its intent)
 *   quality   Ben / Elisa    the check only (drafts before they go out)
 *   ceo       Maya / Chiara  the phone tip only (the owner's own guide, one focused request; and "keep what you have")
 *   site      the page writer (not an agent): when to use, from existing material, the check (mobile crop)
 *   critic    the art critic's judge (not an agent): the check only, against the job's intent
 * Every other role (front desk, sales, service, operations, copy, SEO, brand, research...) gets nothing.
 *
 * Hard filters are truth ones only: a technique that would show something the real material does not prove (hidden
 * parts, photographed variants, ingredients, package contents, a maker's mark) is not offered without that evidence;
 * and for video, nothing that needs a composite or a generated picture (the owner forbids AI video and any
 * workaround through generated frames). Everything else only ranks.
 */
import { cardOf, fieldsOf, GOALS, HINTS, LIBRARY, type ShotCard, type ShotField, type ShotFields } from "./core";

export const TASKS = ["choose", "shot_list", "owner_guide", "reuse_check", "critique", "ai_brief"] as const;
export type Task = (typeof TASKS)[number];
export const PURPOSES = ["campaign", "site", "product_page", "social", "ad", "video"] as const;
export type Purpose = (typeof PURPOSES)[number];
export const CHANGES = ["none", "price_only", "text_only", "new_piece"] as const;
export type Change = (typeof CHANGES)[number];

export const CAP = 3;
export const SHOT_LIST_CAP = 4;
/** The most characters one retrieval may add (cards and notes): the cap above keeps it well under. */
export const MAX_CHARS = 3200;

type Slice = { tasks: readonly Task[]; fields: readonly ShotField[]; byTask?: Partial<Record<Task, readonly ShotField[]>>; video?: readonly ShotField[]; favour?: readonly string[] };
const ALL: readonly Task[] = TASKS;
export const ROLES: Readonly<Record<string, Slice>> = Object.freeze({
  designer: { tasks: ALL, fields: ["name", "use_when", "from_existing", "check"], byTask: { owner_guide: ["name", "phone_tip"], critique: ["name", "check"], ai_brief: ["name", "use_when", "check"] } },
  creative: { tasks: ["choose", "shot_list", "owner_guide", "reuse_check", "ai_brief"], fields: ["name", "use_when", "from_existing", "check"], byTask: { owner_guide: ["name", "phone_tip"], ai_brief: ["name", "use_when", "check"] }, video: ["name", "use_when", "phone_tip", "check"] },
  social: { tasks: ["choose", "shot_list", "owner_guide", "reuse_check"], fields: ["name", "use_when", "phone_tip", "check"], byTask: { owner_guide: ["name", "phone_tip"] }, video: ["name", "use_when", "phone_tip", "check"] },
  cmo: { tasks: ["choose", "shot_list", "reuse_check"], fields: ["name", "use_when"] },
  ads: { tasks: ["choose", "shot_list", "reuse_check", "critique"], fields: ["name", "use_when", "check"], byTask: { critique: ["name", "check"] } },
  quality: { tasks: ["critique"], fields: ["name", "check"] },
  ceo: { tasks: ["owner_guide", "reuse_check"], fields: ["name", "phone_tip"] },
  site: { tasks: ["choose", "ai_brief"], fields: ["name", "use_when", "from_existing", "check"], byTask: { ai_brief: ["name", "use_when", "check"] }, favour: ["hero", "lifestyle_wide", "collection_lineup", "product_in_use", "frame_within_a_frame"] },
  critic: { tasks: ["critique"], fields: ["name", "check"] },
});
export const roleSlice = (role: string): Slice | null => ROLES[role] ?? null;

/** What each purpose usually needs (ranking only). */
const FAVOUR: Record<Purpose, readonly string[]> = {
  campaign: ["hero", "billboard", "product_in_use", "lifestyle_wide"],
  site: ["hero", "lifestyle_wide", "collection_lineup", "product_in_use", "frame_within_a_frame"],
  product_page: ["straight_on", "three_quarter", "in_hand", "profile", "signature_detail", "macro_texture", "collection_lineup"],
  social: ["in_hand", "pov", "top_down", "product_in_use", "macro_texture"],
  ad: ["hero", "billboard", "signature_detail", "product_in_use"],
  video: ["product_in_use", "pov", "in_hand", "top_down", "lifestyle_wide", "unboxing"],
};

/**
 * Truth requirements: the technique would show something only real evidence can back. Without it the card is not
 * offered and a plain note says what to do instead (the library's smoke checks: one bouquet photo with three sizes,
 * a closed appliance without a parts diagram).
 */
export const NEEDS_EVIDENCE: Readonly<Record<string, { needs: string; instead: string }>> = Object.freeze({
  collection_lineup: { needs: "multiple_verified_variants", instead: "only one variant is photographed: show the one genuine product and list the verified options (sizes, prices) as legible text; never duplicate, resize or invent photographed variants" },
  exploded_view: { needs: "verified_parts", instead: "no verified parts diagram: show the real exterior; never infer hidden parts; if the inside is essential, ask the owner for an approved diagram" },
  ingredient_composition: { needs: "verified_ingredients", instead: "the ingredients are not verified: do not stage ingredients; show the real product" },
  unboxing: { needs: "contents_confirmed", instead: "the package contents are not confirmed: do not stage an unboxing" },
  signature_detail: { needs: "verified_distinctive_detail", instead: "no verified distinctive detail (a mark, a stitch, a finish) is visible: do not invent or retouch one" },
});
/** Footage only: what needs a composite, a cut-out, graphics or a generated picture is not a video technique here. */
export const NOT_FOR_VIDEO: ReadonlySet<string> = new Set(["floating_product", "podium", "exploded_view", "billboard", "color_block"]);

export type Evidence = { seen?: readonly string[]; uploads?: number; priceOnlyVerified?: boolean };
export type Query = { market: "he" | "it"; role: string; task: Task; purpose?: Purpose; goals?: readonly string[]; evidence?: Evidence; change?: Change; shots?: readonly string[] };
export type Picked = { id: string; fields: Partial<ShotFields> };
export type Result = { cards: Picked[]; notes: string[]; reason: string; verdict?: "keep_existing" | "existing_enough" | "one_request" };

const clean = (xs: readonly string[] | undefined, vocab: readonly string[]) => [...new Set((xs ?? []).filter((x) => vocab.includes(x)))];

export function fieldsFor(role: string, task: Task, purpose?: Purpose): readonly ShotField[] {
  const s = roleSlice(role);
  if (!s) return [];
  if (purpose === "video" && s.video && task !== "critique" && task !== "owner_guide") return s.video;
  return s.byTask?.[task] ?? s.fields;
}

function slice(market: "he" | "it", id: string, fields: readonly ShotField[]): Picked | null {
  const f = fieldsOf(market, id);
  if (!f) return null;
  const out: Partial<ShotFields> = {};
  for (const k of fields) out[k] = f[k];
  return { id, fields: out };
}

/** The focused retrieval. Pure: everything it needs is in the query. */
export function retrieveShots(q: Query): Result {
  const none = (reason: string, notes: string[] = [], verdict?: Result["verdict"]): Result => ({ cards: [], notes, reason, ...(verdict ? { verdict } : {}) });
  if (!LIBRARY) return none("no_library");
  if (q.market !== "he" && q.market !== "it") return none("market");
  const role = roleSlice(q.role);
  if (!role) return none("role");
  if (!role.tasks.includes(q.task)) return none("task_not_in_role");
  const fields = fieldsFor(q.role, q.task, q.purpose);
  const seen = new Set(clean(q.evidence?.seen, HINTS));
  const goals = clean(q.goals, GOALS);

  // The smoke check "no_change": a price-only (or text-only) change of an approved piece keeps its shot and direction.
  if (q.task !== "critique" && (q.evidence?.priceOnlyVerified || q.change === "price_only" || q.change === "text_only"))
    return none(
      q.evidence?.priceOnlyVerified ? "price_only_verified" : `change_${q.change}`,
      ["Keep the approved shot, crop and direction exactly as they are; change only the price or the text. Do not request a new photo, do not reopen concepts, do not regenerate the picture."],
      "keep_existing"
    );
  if (q.purpose === "video" && q.task === "ai_brief")
    return none("no_generated_video", ["Not for video: the owner forbids AI-generated video and any generated frame sequence. Plan real footage the owner films, and edit only real material."]);

  // Critique: the checks of the techniques the maker chose (or none: then nothing to add).
  if (q.task === "critique") {
    const ids = [...new Set((q.shots ?? []).map((s) => cardOf(s)?.shot).filter((s): s is string => !!s))].slice(0, CAP);
    const cards = ids.map((id) => slice(q.market, id, fields)).filter((c): c is Picked => !!c);
    return cards.length ? { cards, notes: [], reason: `critique:${ids.join(",")}` } : none("no_declared_technique");
  }

  const held: { id: string; score: number; note: string }[] = [];
  const favour = new Set([...(q.purpose ? FAVOUR[q.purpose] : []), ...(role.favour ?? [])]);
  const scored: { c: ShotCard; score: number }[] = [];
  for (const id of LIBRARY.cards.map((c) => c.id)) {
    const c = cardOf(id)!;
    if (q.purpose === "video" && NOT_FOR_VIDEO.has(id)) continue;
    const goalHits = c.goals.filter((g) => goals.includes(g)).length;
    const hintHits = c.hints.filter((h) => seen.has(h)).length;
    const fav = favour.has(id) ? 1 : 0;
    const score = goalHits * 3 + hintHits * 2 + fav * 2;
    if (score <= 0) continue;
    const req = NEEDS_EVIDENCE[id];
    if (req && !seen.has(req.needs)) {
      // Only worth saying when the card would otherwise have been a real candidate (its goal was asked).
      if (goalHits > 0) held.push({ id, score, note: `${id}: ${req.instead}.` });
      continue;
    }
    scored.push({ c, score });
  }
  scored.sort((a, b) => b.score - a.score || a.c.priority - b.c.priority);
  const cap = q.task === "owner_guide" ? 1 : q.task === "reuse_check" ? 2 : q.task === "shot_list" ? SHOT_LIST_CAP : CAP;
  const picked = scored.slice(0, cap).map((x) => slice(q.market, x.c.shot, fields)).filter((c): c is Picked => !!c);
  // A held-back card is explained only when it would have made the cut.
  const bar = scored.length >= cap ? scored[cap - 1].score : 0;
  const notes = held.filter((h) => h.score >= bar).sort((a, b) => b.score - a.score).map((h) => h.note);

  if (q.task === "reuse_check") {
    // Existing material is enough when what the agent sees already carries a technique that fits the goal.
    const fits = scored.filter((x) => x.c.hints.some((h) => seen.has(h)) && (goals.length === 0 || x.c.goals.some((g) => goals.includes(g))));
    if (fits.length) {
      const keep = fits.slice(0, 2).map((x) => slice(q.market, x.c.shot, fieldsFor(q.role, "choose", q.purpose).filter((f) => f !== "phone_tip"))).filter((c): c is Picked => !!c);
      return { cards: keep, notes: ["The existing photo is enough for this goal: use it (crop, order, light edits only where allowed). Do not ask the owner for new material."], reason: `existing_enough:${fits.slice(0, 2).map((x) => x.c.shot).join(",")}`, verdict: "existing_enough" };
    }
    const one = scored.length ? slice(q.market, scored[0].c.shot, ["name", "phone_tip"]) : null;
    const canAsk = fieldsFor(q.role, "owner_guide").includes("phone_tip");
    return {
      cards: one && canAsk ? [one] : [],
      notes: [canAsk ? "What you have does not show what this goal needs: ask the owner for ONE focused photo, in plain words, with the phone tip below (or use a credible alternative that needs no new photo)." : "What you have does not show what this goal needs: use a credible alternative, or ask the owner (through the colleague who talks to them) for one focused photo."],
      reason: `one_request:${scored[0]?.c.shot ?? "none"}`,
      verdict: "one_request",
    };
  }
  return { cards: picked, notes: [...new Set(notes)].slice(0, 3), reason: picked.length ? `goals:${goals.join(",") || "-"};seen:${[...seen].join(",") || "-"};purpose:${q.purpose ?? "-"}` : "no_match" };
}

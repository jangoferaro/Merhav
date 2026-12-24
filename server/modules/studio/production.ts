/**
 * 7D.1-D: production is separate from sending.
 *
 * One record per piece (productions), with its professional brief and a status that only moves forward:
 *   producing -> draft -> in_review -> (needs_changes -> draft ...) -> approved -> exported -> sent | published
 * Who may move it:
 *   - the creative agent (Alon) plans, produces, reviews and revises drafts: the "studio" permission;
 *   - only the owner approves (owner tools, by the owner, never a delegated agent);
 *   - sending or publishing needs an APPROVED piece and the owner's own request (owner tools);
 *     nothing here sends anything.
 * One piece once: the same brief asked twice (two agents in one chain, a retry, Gal and Alon both) gets the
 * same record back, claimed in a transaction before anything is made or paid.
 * Budget and 7B: every engine keeps its own allowance checks (assertAi / assertMedia) and action records.
 */
import crypto from "node:crypto";
import { z } from "zod";
import { db, newId, now, tx } from "../../db";
import { workspaceLocale } from "../../locale";
import { parseProfile } from "../../../shared/profile";
import { offerCheck } from "../../precedence";
import { priceOnlyCopy } from "./keepWords";

export const FORMATS = ["post", "story", "carousel", "reel", "chat_film", "word_film", "ad"] as const;
export type Format = (typeof FORMATS)[number];

/** How each format is made today, and whether that path is connected to an agent (see docs/agents-audit/7d1). */
export const METHODS: Record<Format, { method: string; engine: string; paid: string[]; video: boolean }> = {
  post: { method: "designed post (brand layout, optional photo)", engine: "studio/index.ts createContent", paid: ["copy (Claude)", "photo (OpenAI image, only if connected)"], video: false },
  story: { method: "designed story 9:16", engine: "studio/index.ts createContent", paid: ["copy (Claude)", "photo (OpenAI image, only if connected)"], video: false },
  carousel: { method: "6-8 slides in the brand", engine: "carousel.ts makeCarousel", paid: ["copy (Claude)", "cover photo (OpenAI image, only if connected)"], video: false },
  reel: { method: "motion-graphics reel (rendered, not AI video)", engine: "studio/index.ts createContent + video.ts", paid: ["copy (Claude)", "music (ElevenLabs, only if enabled)"], video: true },
  chat_film: { method: "WhatsApp-conversation film (rendered)", engine: "studio/chatFilm.ts makeChatFilm", paid: ["brief + script (Claude)", "music (ElevenLabs, only if enabled)"], video: true },
  word_film: { method: "kinetic-type film (rendered)", engine: "studio/wordFilm.ts makeWordFilm", paid: ["brief + script (Claude)", "music / effects (ElevenLabs, only if enabled)"], video: true },
  ad: { method: "video ad: brief cracked, idea chooses chat or word film", engine: "studio/ad.ts makeVideoAd", paid: ["brief + script (Claude)", "music (ElevenLabs, only if enabled)"], video: true },
};

/** The platform's constraints on every brief: not the model's to drop. */
export function platformConstraints(locale: string) {
  return [
    "No AI-generated video and no generative frame sequences: films are rendered motion graphics from our own engines.",
    "Only prices, offers and discounts the business itself lists; anything else is left out or marked for the owner.",
    "The business's brand kit (colours, fonts, logo) when it has one.",
    `Written in ${locale === "it" ? "Italian" : "Hebrew"}, for this business's own customers.`,
    "Nothing is sent or published by the maker: the owner approves first.",
  ];
}

/** The professional brief. The owner never fills it: the agent builds it from a simple request, code completes and checks it. */
/** A picture id as a maker may write it: "media:<id>" or the bare id. */
export const assetId = (id: string): string => id.trim().replace(/^media:/i, "");

export const ProBrief = z.object({
  request: z.string().min(3).max(2000).describe("what the owner asked, in their words"),
  format: z.enum(FORMATS),
  goal: z.string().max(300).default("").describe("the business goal: what should happen after people see it"),
  audience: z.string().max(300).default(""),
  insight: z.string().max(400).default("").describe("the consumer insight: a true observation the audience would nod at"),
  promise: z.string().max(120).default("").describe("the one thing promised, at most 8 words"),
  message: z.string().max(300).default(""),
  concept: z.string().max(400).default("").describe("the creative idea in one line"),
  artDirection: z.string().max(400).default(""),
  visualLanguage: z.string().max(300).default(""),
  emotion: z.string().max(120).default(""),
  script: z.string().max(2000).default(""),
  storyboard: z.array(z.string().max(300)).max(12).default([]),
  existingAssets: z.array(z.string().max(80)).max(12).default([]).describe("ids of the business's own pictures to use"),
  assetsToCreate: z.array(z.string().max(200)).max(12).default([]),
  typography: z.string().max(200).default(""),
  motion: z.string().max(300).default(""),
  sound: z.string().max(300).default(""),
  cta: z.string().max(120).default(""),
  length: z.string().max(60).default(""),
  constraints: z.array(z.string().max(300)).max(20).default([]),
  // Filled by code, never by the model:
  verifiedOffer: z.array(z.object({ service: z.string(), price: z.string() })).default([]),
  budget: z.object({ estimateUsd: z.number(), paid: z.array(z.string()), capUsd: z.number() }).optional(),
  method: z.string().default(""),
});
export type ProBrief = z.infer<typeof ProBrief>;

const words = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));

/** The business's own prices for the services the brief mentions (the only prices a piece may carry). */
function offerFromProfile(p: ReturnType<typeof parseProfile>, b: { request: string; message?: string; concept?: string }) {
  const req = words(`${b.request} ${b.message ?? ""} ${b.concept ?? ""}`);
  // A service is meant when one of its words appears in the request, also with a Hebrew prefix letter (התספורת, לתספורת).
  const mentions = (w: string) => [...req].some((x) => x === w || (x.length > w.length && x.length - w.length <= 2 && x.endsWith(w)));
  return p.services.filter((s) => s.price && [...words(s.name)].some(mentions)).map((s) => ({ service: s.name, price: s.price }));
}

/** Rough upper bound of what one piece costs, in dollars, from the paid parts its method may use. */
function estimateUsd(format: Format, imageReady: boolean) {
  const copy = METHODS[format].video ? 0.06 : 0.03; // Claude: brief/script or copy (a few thousand tokens)
  const image = imageReady && !METHODS[format].video ? 0.05 : 0; // one medium portrait image
  return Math.round((copy + image) * 100) / 100;
}

/**
 * From a simple request (and whatever professional fields the agent already wrote) to a complete brief.
 * The verified offer, the constraints, the method and the budget are always the code's: the model's
 * words there are ignored. Nothing is paid here.
 */
export async function buildBrief(ws: string, input: { request: string; format?: Format } & Partial<ProBrief>): Promise<ProBrief> {
  const locale = workspaceLocale(ws);
  const w = db().prepare("SELECT profile, brand_kit FROM workspaces WHERE id = ?").get(ws) as { profile: string; brand_kit: string | null };
  const p = parseProfile(w.profile);
  const format = input.format ?? "post";
  const verifiedOffer = offerFromProfile(p, input);
  const kit = (() => {
    try {
      return JSON.parse(w.brand_kit || "{}") as { fonts?: { display?: string; body?: string } };
    } catch {
      return {};
    }
  })();
  const own = (db().prepare("SELECT id FROM media WHERE workspace_id = ? AND kind = 'image' AND meta NOT LIKE '%\"format\"%' AND meta NOT LIKE '%\"carousel\"%' ORDER BY created_at DESC LIMIT 4").all(ws) as { id: string }[]).map((r) => r.id);
  // Team 7 E4: a photo the owner uploaded (kind 'upload', an image) may be used, but only when the brief names it by
  // id. The default list (no id named) is unchanged. A product fix (owner data was lost), on for everyone since the
  // release candidate's switch separation (it was behind CREATIVE_FREEDOM).
  const named = new Set<string>();
  if (input.existingAssets?.length) {
    // After R3: the makers name a photo the way the designer's tools do ("media:<id>"); before this, every such id
    // was dropped here without a word and the post fell back to the type-only layout (R3: 4 of 4 route-A photo runs).
    const ids = input.existingAssets.map(assetId);
    input = { ...input, existingAssets: ids };
    const q = db().prepare("SELECT id FROM media WHERE workspace_id = ? AND id = ? AND kind = 'upload' AND mime LIKE 'image/%'");
    for (const id of ids) if (q.get(ws, id)) named.add(id);
  }
  const { imageGenReady } = await import("./imagegen");
  const m = METHODS[format];
  const capUsd = Number(process.env.STUDIO_PIECE_CAP_USD ?? 0.5);
  const lengthDefault = { post: "1 image 4:5", story: "1 image 9:16", carousel: "6-8 slides 4:5", reel: "10-15 s 9:16", chat_film: "about 10 s 4:5", word_film: "about 9 s 4:5", ad: "about 10 s 4:5" }[format];
  return ProBrief.parse({
    ...input,
    format,
    existingAssets: input.existingAssets?.length ? input.existingAssets.filter((id) => own.includes(id) || named.has(id)) : own,
    typography: input.typography || (kit.fonts?.display ? `${kit.fonts.display} / ${kit.fonts.body ?? kit.fonts.display} (brand kit)` : "the platform's type for the market (no brand kit yet)"),
    length: input.length || lengthDefault,
    constraints: [...platformConstraints(locale), ...(input.constraints ?? []).filter((c) => !/ai video|video ai|generat/i.test(c))],
    verifiedOffer,
    method: m.method,
    budget: { estimateUsd: estimateUsd(format, imageGenReady()), paid: m.paid, capUsd },
  });
}

export type ProductionStatus = "producing" | "draft" | "in_review" | "needs_changes" | "approved" | "exported" | "sent" | "published" | "failed" | "rejected";
export type ProductionRow = {
  id: string;
  workspace_id: string;
  agent_id: string;
  format: Format;
  brief: string;
  status: ProductionStatus;
  media: string;
  review: string;
  idem: string;
  version: number;
  parent_id: string | null;
  created_at: number;
  updated_at: number;
  approved_by: string;
};

/** Same piece = same business, format and core of the brief (what is asked and said), on the same day. */
export function idemKey(ws: string, b: Pick<ProBrief, "format" | "request" | "message" | "concept">, at = now(), version = 1) {
  const core = [b.format, b.request, b.message, b.concept].map((s) => (s ?? "").toLowerCase().replace(/\s+/g, " ").trim()).join("|");
  return crypto.createHash("sha256").update(`${ws}|${core}|${Math.floor(at / 86400e3)}|v${version}`).digest("hex").slice(0, 32);
}

export const getProduction = (ws: string, id: string) => db().prepare("SELECT * FROM productions WHERE workspace_id = ? AND id = ?").get(ws, id) as ProductionRow | undefined;
export const listProductions = (ws: string, limit = 20) => db().prepare("SELECT * FROM productions WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?").all(ws, limit) as ProductionRow[];

/** Claims the piece before anything is made: the second asker gets the first one's record. */
export function claim(ws: string, agentId: string, brief: ProBrief, opts: { parentId?: string; version?: number } = {}): { row: ProductionRow; fresh: boolean } {
  const idem = idemKey(ws, brief, now(), opts.version ?? 1);
  return tx(
    db(),
    () => {
      const have = db().prepare("SELECT * FROM productions WHERE workspace_id = ? AND idem = ?").get(ws, idem) as ProductionRow | undefined;
      if (have && have.status !== "failed") return { row: have, fresh: false };
      if (have) db().prepare("DELETE FROM productions WHERE id = ?").run(have.id);
      const id = `pr_${newId()}`;
      db()
        .prepare("INSERT INTO productions (id, workspace_id, agent_id, format, brief, status, media, review, idem, version, parent_id, created_at, updated_at) VALUES (?,?,?,?,?,'producing','[]','{}',?,?,?,?,?)")
        .run(id, ws, agentId, brief.format, JSON.stringify(brief), idem, opts.version ?? 1, opts.parentId ?? null, now(), now());
      return { row: getProduction(ws, id)!, fresh: true };
    },
    "IMMEDIATE"
  );
}

const ORDER: ProductionStatus[] = ["producing", "draft", "in_review", "needs_changes", "approved", "exported", "sent", "published"];
const ALLOWED: Record<ProductionStatus, ProductionStatus[]> = {
  producing: ["draft", "failed"],
  draft: ["in_review"],
  in_review: ["needs_changes", "approved", "rejected"],
  needs_changes: ["draft", "rejected"],
  approved: ["exported", "sent", "published"],
  exported: ["sent", "published"],
  sent: ["published"],
  published: [],
  failed: [],
  rejected: [],
};
export function setStatus(ws: string, id: string, to: ProductionStatus, extra: { media?: string[]; review?: unknown; approvedBy?: string } = {}) {
  const row = getProduction(ws, id);
  if (!row) throw new Error("no such production");
  if (!ALLOWED[row.status].includes(to)) throw new Error(`a ${row.status} piece cannot become ${to}`);
  db()
    .prepare("UPDATE productions SET status = ?, media = coalesce(?, media), review = coalesce(?, review), approved_by = coalesce(?, approved_by), updated_at = ? WHERE id = ?")
    .run(to, extra.media ? JSON.stringify(extra.media) : null, extra.review !== undefined ? JSON.stringify(extra.review) : null, extra.approvedBy ?? null, now(), id);
  return getProduction(ws, id)!;
}
export const statusRank = (s: ProductionStatus) => ORDER.indexOf(s);

/** What the maker hands to an engine for one format. Engines are passed in so tests and the local sample can use the real renderers without a model. */
export type Engines = {
  /**
   * notes: what the agent must tell the owner (a missing cover, a film's limits); gaps: what a film did without.
   * ctx: with CREATIVE_FREEDOM, a revision that keeps the piece's idea hands the engine the brief it already cracked
   * (keep) or the approved words (words); with any switch, a revision of a post, story or reel hands the words of the
   * version before (previous, for the copywriter). idea: the idea the piece carries and who wrote it.
   */
  copyPiece: (ws: string, b: ProBrief, ctx?: PieceContext) => Promise<{ mediaIds: string[]; text: string; notes?: string; gaps?: string[]; review?: { techBlocks?: string[]; tech?: unknown[] }; idea?: IdeaRecord }>;
};
/** Who wrote the idea a piece carries: the maker (the creative lead's concept) or the engine (crackBrief's own). */
export type IdeaRecord = { text: string; by: "creator" | "engine"; kept?: boolean; from?: string };
export type PieceContext = { keep?: { brief: import("./brief").Brief; from: string }; words?: KeptWords; /** A revision of a post, story or reel (any switch): the words of the version before, for the copywriter (pieceCopy.ts). */ previous?: import("./pieceCopy").PreviousWords };
/**
 * Round 3 (CREATIVE_FREEDOM only): a post or story made again with the approved words, not new ones (no copy call).
 * copy: the words of the new version (the approved ones, with only the price changed when price is set); base and swaps:
 * a same-format price change lays the page out with the approved words, then swaps the price into its own element.
 */
export type KeptWords = { copy: import("./keepWords").PieceCopy; photoIds: string[]; layout: string; from: string; base?: import("./keepWords").PieceCopy; swaps?: { layer: import("./keepWords").ImageLayer; text: string }[]; report: string };

/** Runs the engine for the format and saves the result as a draft. Nothing is sent. */
export async function produce(ws: string, agentId: string, brief: ProBrief, engines: Engines, opts: { parentId?: string; version?: number; ctx?: PieceContext } = {}) {
  const { row, fresh } = claim(ws, agentId, brief, opts);
  if (!fresh) return { row, reused: true as const };
  try {
    const out = opts.ctx ? await engines.copyPiece(ws, brief, opts.ctx) : await engines.copyPiece(ws, brief);
    // Close-out: a price the owner gave in this conversation (or with the job it belongs to) is theirs, as in the
    // design's own technical check; before, the render allowed it and this check sent the piece back (needs_changes).
    const owner = (await import("../design/adJob")).ownerTextForChecks(ws);
    const review: Record<string, unknown> = { ...(out.review ?? {}), offer: offerCheck(out.text, parseProfile((db().prepare("SELECT profile FROM workspaces WHERE id = ?").get(ws) as { profile: string }).profile), owner), gaps: out.gaps ?? [] };
    // CREATIVE_FREEDOM (round 2, gap 3): the production row records the idea and who wrote it (creator or engine).
    const { creativeFreedom } = await import("../../profession/creative/switches");
    if (creativeFreedom()) {
      const idea: IdeaRecord | null = out.idea ?? (brief.concept.trim() ? { text: brief.concept.trim(), by: "creator" } : null);
      if (idea) review.idea = { ...idea, ...(opts.ctx?.keep ? { kept: true, from: opts.ctx.keep.from } : opts.ctx?.words ? { kept: true, from: opts.ctx.words.from } : {}) };
      // Round 3: a version made with the approved words says so (no copy call was made for it).
      if (opts.ctx?.words) review.wordsKeptFrom = opts.ctx.words.from;
    }
    return { row: setStatus(ws, row.id, "draft", { media: out.mediaIds, review }), reused: false as const, notes: out.notes ?? "" };
  } catch (e) {
    setStatus(ws, row.id, "failed", { review: { error: (e as Error).message.slice(0, 300) } });
    throw e;
  }
}

/**
 * The maker's own review before the owner sees it: prices and discounts against the business's list,
 * the platform's constraints, that the files exist. Problems send it back as needs_changes.
 */
export function review(ws: string, id: string) {
  const row = getProduction(ws, id);
  if (!row) throw new Error("no such production");
  if (row.status !== "draft") return row;
  const media = JSON.parse(row.media) as string[];
  const files = media.length && media.every((m) => db().prepare("SELECT 1 FROM media WHERE workspace_id = ? AND id = ?").get(ws, m));
  const r = JSON.parse(row.review || "{}") as { offer?: { ok: boolean; unverified: number[]; unverifiedDiscounts: number[] }; techBlocks?: string[] };
  const problems: string[] = [];
  if (!files) problems.push("files_missing");
  if (r.offer && !r.offer.ok) problems.push("unverified_offer");
  // 7D.2: a measured technical fault that blocks (text cut, overlap, unreadable contrast, Hebrew set LTR).
  if (r.techBlocks?.length) problems.push("technical");
  const inReview = setStatus(ws, id, "in_review", { review: { ...r, problems } });
  return problems.length ? setStatus(ws, inReview.id, "needs_changes") : inReview;
}

/** Only the owner: the piece is approved as it is. */
export function approve(ws: string, id: string, by: "owner") {
  const row = getProduction(ws, id);
  if (!row) throw new Error("no such production");
  if (row.status !== "in_review") throw new Error(row.status === "needs_changes" ? "it has open problems; it must be fixed first" : `a ${row.status} piece cannot be approved`);
  return setStatus(ws, id, "approved", { approvedBy: by });
}

/** A new version from notes (fixing an output): a new record that points to the one before. */
export async function revise(ws: string, agentId: string, id: string, notes: string, engines: Engines, opts: { idea?: "keep" | "new"; price?: { new: string; old?: string }; format?: "post" | "story" } = {}) {
  const row = getProduction(ws, id);
  if (!row) throw new Error("no such production");
  const b = JSON.parse(row.brief) as ProBrief;
  // The prices are read again from the business's list, so a price changed there reaches the new version (a product
  // fix: the old price stayed in the revised brief; on for everyone since the switch separation, was CREATIVE_FREEDOM).
  const profile = parseProfile((db().prepare("SELECT profile FROM workspaces WHERE id = ?").get(ws) as { profile: string }).profile);
  const { creativeFreedom } = await import("../../profession/creative/switches");
  // Owner decision (copy in the direct route): a revision of a post, story or reel hands its words to the copywriter.
  const previous = previousWordsOf(ws, row, b);
  if (!creativeFreedom()) {
    const next = ProBrief.parse({ ...b, verifiedOffer: offerFromProfile(profile, b), constraints: [...b.constraints, `Fix: ${notes.slice(0, 280)}`] });
    return produce(ws, agentId, next, engines, { parentId: row.id, version: row.version + 1, ...(previous ? { ctx: { previous } } : {}) });
  }
  // CREATIVE_FREEDOM (round 2, gap 1): a revision fixes the piece, it does not re-ideate it. Unless the maker asks for a
  // new idea (idea: "new", a structured argument; no free text is read), a film keeps the brief its engine already
  // cracked (the chosen idea), so crackBrief is not run again: only the words and the render are redone.
  // Round 3 (owner decision 2): a price-only change, or the same piece in another format, keeps the approved words.
  if (opts.price || opts.format) {
    const words = keptWordsFor(ws, row, b, opts);
    if ("refused" in words) throw new KeepRefused(words.refused);
    const kept = ProBrief.parse({ ...b, format: opts.format ?? b.format, verifiedOffer: offerFromProfile(profile, b), constraints: [...b.constraints, `Fix: ${notes.slice(0, 280)}`] });
    return produce(ws, agentId, kept, engines, { parentId: row.id, version: row.version + 1, ctx: { words } });
  }
  const next = ProBrief.parse({ ...b, verifiedOffer: offerFromProfile(profile, b), constraints: [...b.constraints, `Fix: ${notes.slice(0, 280)}`] });
  const kept = opts.idea !== "new" && METHODS[b.format].video ? crackedBriefOf(ws, row) : null;
  return produce(ws, agentId, next, engines, { parentId: row.id, version: row.version + 1, ...(kept ? { ctx: { keep: { brief: kept, from: row.id } } } : previous ? { ctx: { previous } } : {}) });
}

/**
 * The words of a post, story or reel as they were made (media meta `words`, kept since the copywriter writes this
 * route; `kept.copy` for a still made with CREATIVE_FREEDOM before that), or null.
 */
function previousWordsOf(ws: string, row: ProductionRow, b: ProBrief): import("./pieceCopy").PreviousWords | null {
  if (b.format !== "post" && b.format !== "story" && b.format !== "reel") return null;
  const mid = (JSON.parse(row.media || "[]") as string[])[0];
  const r = mid ? (db().prepare("SELECT meta FROM media WHERE workspace_id = ? AND id = ?").get(ws, mid) as { meta: string } | undefined) : undefined;
  try {
    const meta = JSON.parse(r?.meta || "{}") as { words?: import("./keepWords").PieceCopy; kept?: { copy?: import("./keepWords").PieceCopy } };
    const words = meta.words ?? meta.kept?.copy;
    return words?.headline !== undefined ? { words, from: row.id } : null;
  } catch {
    return null;
  }
}

/** Round 3: a kept-words revision that was not made (nothing to keep safely); the message is for the maker. */
export class KeepRefused extends Error {}

/**
 * Round 3: the approved words of a post or story (its media meta, stored when it was made with CREATIVE_FREEDOM on),
 * with only the price changed when `price` is set. Refused, with the reason for the maker, when there is nothing safe
 * to keep: another kind of piece, no stored words, no price (or an unclear one) to change.
 */
function keptWordsFor(ws: string, row: ProductionRow, b: ProBrief, opts: { price?: { new: string; old?: string }; format?: "post" | "story" }): KeptWords | { refused: string } {
  if (b.format !== "post" && b.format !== "story") return { refused: `price and format keep the words of a post or a story; this piece is a ${b.format}. Use notes alone (its words are written again), and tell the owner` };
  const mid = (JSON.parse(row.media || "[]") as string[])[0];
  const r = mid ? (db().prepare("SELECT meta FROM media WHERE workspace_id = ? AND id = ?").get(ws, mid) as { meta: string } | undefined) : undefined;
  let meta: { layout?: string; kept?: { copy?: import("./keepWords").PieceCopy; photoIds?: string[] } } = {};
  try {
    meta = JSON.parse(r?.meta || "{}");
  } catch {
    /* no meta: nothing to keep */
  }
  const approved = meta.kept?.copy;
  if (!approved || !meta.layout) return { refused: "this piece's approved words were not stored with it (it was made before they were kept), so they cannot be kept word for word. Nothing was made: tell the owner, and use notes alone only if they accept new words" };
  const sameFormat = !opts.format || opts.format === b.format;
  let copy = approved;
  let report = `Kept as approved: the idea, the headline, every line and the design (no new copy was written).`;
  let swaps: KeptWords["swaps"];
  if (opts.price) {
    const p = priceOnlyCopy(approved, opts.price.new, opts.price.old);
    if (!p.ok) return { refused: `${p.why}. Nothing was made and no other words were changed: tell the owner` };
    copy = p.copy;
    swaps = sameFormat ? p.layers.map((l) => ({ layer: l, text: p.copy[l] ?? "" })) : undefined;
    report = `Kept as approved: the idea, the headline, every other line and the design (no new copy was written). Changed: only the price, ${p.from} -> ${p.to} (in ${p.fields.join(", ")}).${p.flags.length ? ` To tell the owner: ${p.flags.join("; ")}.` : ""}`;
  }
  if (!sameFormat) report += ` Made as a ${opts.format} with the same words and photo (a new layout for the new format).`;
  return { copy, photoIds: meta.kept?.photoIds ?? [], layout: meta.layout, from: row.id, ...(sameFormat && opts.price ? { base: approved, swaps } : {}), report };
}
/** The brief a film's engine cracked for this piece (kept in its media's meta), or null. */
export function crackedBriefOf(ws: string, row: ProductionRow): import("./brief").Brief | null {
  for (const m of JSON.parse(row.media || "[]") as string[]) {
    const r = db().prepare("SELECT meta FROM media WHERE workspace_id = ? AND id = ?").get(ws, m) as { meta: string } | undefined;
    try {
      const b = JSON.parse(r?.meta || "{}").brief;
      if (b && Array.isArray(b.concepts) && b.concepts.length) return b;
    } catch {
      /* a meta that is not JSON: nothing to keep */
    }
  }
  return null;
}

/** Export: the approved files, ready to download (or to publish). */
export function exportProduction(ws: string, id: string) {
  const row = getProduction(ws, id);
  if (!row) throw new Error("no such production");
  if (row.status !== "approved") throw new Error("only an approved piece is exported");
  return setStatus(ws, id, "exported");
}

/** May this piece leave the business? Only approved (or exported) ones, and only by the owner's tools. */
export function sendable(ws: string, id: string) {
  const row = getProduction(ws, id);
  return !!row && (row.status === "approved" || row.status === "exported");
}


/* ---------------- the real engines (each keeps its own allowance checks and action records) ---------------- */

/** The brief as a direction for the existing engines, which take one text. */
export function briefDirection(b: ProBrief) {
  return [
    b.request,
    b.goal && `Goal: ${b.goal}`,
    b.audience && `Audience: ${b.audience}`,
    b.insight && `Insight: ${b.insight}`,
    b.promise && `Promise: ${b.promise}`,
    b.message && `Message: ${b.message}`,
    b.concept && `Concept: ${b.concept}`,
    b.artDirection && `Art direction: ${b.artDirection}`,
    b.emotion && `Emotion: ${b.emotion}`,
    b.cta && `Call to action: ${b.cta}`,
    b.verifiedOffer.length ? `Verified offer (the only prices allowed): ${b.verifiedOffer.map((o) => `${o.service} ${o.price}`).join("; ")}` : "No prices or offers.",
    ...b.constraints.filter((c) => c.startsWith("Fix:")),
  ]
    .filter(Boolean)
    .join("\n");
}

export const realEngines: Engines = {
  async copyPiece(ws, b, ctx) {
    const topic = briefDirection(b);
    // Round 3 (CREATIVE_FREEDOM only: ctx is never passed when it is off): the approved words, made again without a
    // copy call; only the price (when it changed) is new, in its own element.
    if (ctx?.words && (b.format === "post" || b.format === "story")) {
      const w = ctx.words;
      const studio = await import("./index");
      const m = await studio.createContent(ws, { format: b.format, layout: w.layout as "photo" | "split" | "bold" | "ad", photoIds: w.photoIds, copy: w.copy, title: w.copy.headline, keep: { ...(w.base ? { base: w.base } : {}), ...(w.swaps?.length ? { swaps: w.swaps } : {}) } });
      const fit = ((JSON.parse(m.meta || "{}") as { kept?: { fit?: { layer: string; fromPx: number; toPx: number; shrunk: boolean }[] } }).kept?.fit ?? []).filter((f) => f.shrunk);
      const fitNote = fit.length ? ` The new price did not fit its line, so only that element was set smaller (${fit.map((f) => `${f.layer} ${f.fromPx}px -> ${f.toPx}px`).join(", ")}); every other element is where it was.` : "";
      return { mediaIds: [m.id], text: [w.copy.setup, w.copy.headline, w.copy.sub, w.copy.cta, ...(w.copy.contact ? [w.copy.contact] : []), w.copy.caption].join("\n"), notes: `${w.report}${fitNote}` };
    }
    if (b.format === "post" || b.format === "story" || b.format === "reel") {
      const studio = await import("./index");
      // Owner decision: the business's copywriter writes these words (pieceCopy.ts), in the one copy call there was.
      const { imagePrompt: _ip, ...copy } = await (await import("./pieceCopy")).writePieceCopy(ws, b, b.format, ctx?.previous);
      const photoIds = b.existingAssets.slice(0, b.format === "reel" ? 4 : 1);
      // Round 3 (CREATIVE_FREEDOM only): a still keeps its words and layer boxes in its meta, for a later price-only change.
      const keepIt = b.format !== "reel" && (await import("../../profession/creative/switches")).creativeFreedom();
      const m = await studio.createContent(ws, { format: b.format, layout: photoIds.length ? (b.format === "reel" ? "photo" : "ad") : "bold", photoIds, copy, title: copy.headline, notes: { words: copy }, ...(keepIt ? { keep: {} } : {}) });
      return { mediaIds: [m.id], text: [copy.setup, copy.headline, copy.sub, copy.cta, ...(copy.contact ? [copy.contact] : []), copy.caption].join("\n") };
    }
    if (b.format === "carousel") {
      const { makeCarousel } = await import("../carousel");
      const c = await makeCarousel(ws, { body: topic });
      const caption = (db().prepare("SELECT caption FROM media WHERE id = ?").get(c.slides[0]?.id) as { caption: string } | undefined)?.caption ?? c.caption;
      const notes = c.coverError ? ` NOTE: the cover photo could not be made (${c.coverError}); the cover is set in type instead. Say so to the owner.` : "";
      return { mediaIds: c.slides.map((x) => x.id), text: `${c.title}\n${caption}`, notes };
    }
    const { creativeFreedom } = await import("../../profession/creative/switches");
    const free = creativeFreedom();
    // CREATIVE_FREEDOM (round 2): a revision that keeps the idea hands the film its cracked brief (gap 1); a new film
    // develops the creative lead's own concept instead of inventing others (gap 3). Off: exactly the calls before.
    const keep = free ? ctx?.keep?.brief : undefined;
    const concept = free && !keep && b.concept.trim() ? b.concept.trim() : undefined;
    const film = keep
      ? b.format === "chat_film" || (b.format === "ad" && keep.format === "chat")
        ? { ...(await (await import("./chatFilm")).makeChatFilm(ws, topic, keep)), idea: (keep.concepts[keep.chosen] ?? keep.concepts[0]).idea }
        : await (await import("./wordFilm")).makeWordFilm(ws, topic, keep)
      : b.format === "chat_film"
        ? await (await import("./chatFilm")).makeChatFilm(ws, topic)
        : b.format === "word_film"
          ? concept ? await (await import("./wordFilm")).makeWordFilm(ws, topic, undefined, undefined, { concept }) : await (await import("./wordFilm")).makeWordFilm(ws, topic)
          : concept ? await (await import("./ad")).makeVideoAd(ws, topic, { concept }) : await (await import("./ad")).makeVideoAd(ws, topic);
    const f = film as { id: string; title?: string; caption?: string; idea?: string; ideaBy?: "creator" | "engine"; gaps?: string[] };
    const { filmGaps } = await import("../ownerTools");
    const notes = (f.idea ? ` The idea behind it: ${f.idea}.` : "") + (await filmGaps(ws, f));
    const idea: IdeaRecord | undefined = !free || !f.idea ? undefined : { text: f.idea, by: keep ? (keep.ideaBy ?? "engine") : (f.ideaBy ?? "engine") };
    return { mediaIds: [f.id], text: `${f.title ?? ""}\n${f.caption ?? ""}`, notes, gaps: f.gaps ?? [], ...(idea ? { idea } : {}) };
  },
};

/** Tests and the local sample run the same flow with engines that need no model (renderers only, or a stub). */
let current: Engines = realEngines;
export const setEngines = (e: Engines | null) => {
  current = e ?? realEngines;
};
export const engines = () => current;

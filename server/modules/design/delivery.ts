/**
 * 7D.5 parts 2-3: what is delivered, and which version.
 *
 * DeliverySpec follows an ad job from start to end: platform, format and aspect, pixel size, language and
 * direction, the business, its verified commercial facts (from the business details, never from a model),
 * the contact channels that really exist, the owner's own requirements and commitments, and the budget.
 * Tamar receives it in plain words when the job starts; compose_layers / render_still refuse another format;
 * finish_ad_job checks the delivered FILE (its real pixels), not the intention.
 *
 * Version states: every piece of a job has a state that only moves forward on evidence:
 *   created → passed_tech (no blocking technical finding) → passed_art (the critic did not say fix_first/rethink)
 *   → selected (named by the designer in finish_ad_job) → awaiting_owner → approved_for_publish
 *   rejected: by the designer (a later round replaced it) or by the owner.
 * Delivery uses the id selected in the job, never "the last round"; a later round that fails never
 * replaces an earlier one that passed; a piece the critic sent back (fix_first) is never "ready".
 */
import sharp from "sharp";
import fs from "node:fs";
import { db } from "../../db";
import { FORMAT_SPECS, type DesignFormat } from "./techCheck";
import { readabilityBlocks } from "./readability";
import { parseProfile, type Profile } from "../../../shared/profile";
import { effectiveJudgement as gate, NOT_PUBLISHABLE_NOTE } from "./blindCritic";
import { discountsIn, dealsIn } from "../../precedence";

export const PLATFORMS = {
  instagram_feed: { format: "portrait", aspect: "4:5", note: "Instagram feed: 4:5 portrait shows largest in the feed" },
  instagram_square: { format: "post", aspect: "1:1", note: "Instagram feed, square" },
  instagram_story: { format: "story", aspect: "9:16", note: "Instagram/Facebook story" },
  instagram_reel_cover: { format: "reel_frame", aspect: "9:16", note: "reel cover frame" },
  facebook_feed: { format: "post", aspect: "1:1", note: "Facebook feed" },
  whatsapp_status: { format: "story", aspect: "9:16", note: "WhatsApp status" },
} as const satisfies Record<string, { format: DesignFormat; aspect: string; note: string }>;
export type Platform = keyof typeof PLATFORMS;

export type DeliverySpec = {
  platform: Platform;
  format: DesignFormat;
  aspect: string;
  width: number;
  height: number;
  language: "he" | "it" | "en";
  direction: "rtl" | "ltr";
  business: { name: string; contact: string[]; channels?: ContactChannel[] };
  /** Commercial facts from the business details (source named), the only ones a design may state. */
  facts: string[];
  /** What the owner asked for in their own words (format, must-haves, must-nots). */
  ownerRequirements: string[];
  /** Constraints and commitments: what may not be promised, policies. */
  commitments: string[];
  budgetUsd: number | null;
  /** Who fixed the format: the owner, the runner (an order), or the platform's default. */
  lockedBy: "owner" | "order" | "platform_default";
  /** Close-out: the owner's own words in the turn that opened the job (ownerWords), for the price checks of this job. */
  ownerSaid?: string;
};

const ASPECTS: Record<DesignFormat, string> = { post: "1:1", portrait: "4:5", story: "9:16", reel_frame: "9:16" };

/**
 * 7D.5 fix: a contact channel, with three separate answers that were one before.
 *   exists          the business really has this channel: a detail field, the owner's own words in the business
 *                   description, the publishing platform, or a connected integration;
 *   verifiedDetail  the number / address / link itself, only from a structured detail field or a connected
 *                   integration (never read out of free text, never derived from another channel);
 *   canSend         the product can really send and receive on it for this business (a connected integration).
 * A channel named only in free text exists, with no detail and no sending: the design may name it ("send us a
 * photo on WhatsApp") and never writes a number for it. Before, a WhatsApp the owner wrote about was not seen at
 * all, and the designer was told the only channel was the Instagram DM.
 */
export type ContactChannel = {
  channel: "phone" | "whatsapp" | "email" | "website" | "booking_link" | "instagram" | "facebook";
  exists: true;
  source: "details_field" | "owner_description" | "publishing_platform" | "connected_integration";
  verifiedDetail: string | null;
  canSend: boolean;
};

/** The owner names WhatsApp in their own words (he / it / en spellings). */
const WHATSAPP_WORDS = /whats\s?app|וואטסאפ|ווטסאפ|וואצאפ|ווצאפ|wa\.me/i;
const PHONE_LIKE = /^\+?[\d\s\-()]{7,20}$/;

/**
 * T15 (behind TAMAR_GUIDANCE=apply; off: none of this is read). Two structured fields the job card ignored:
 *  bookingDetail  the owner's own "how to book" field (bookingInfo) holds exactly one phone-like number: that
 *                 number, verbatim, is the channel's detail (WhatsApp when the same field names WhatsApp, else a
 *                 phone), with source details_field. Never from the description, the FAQ or the chat; two numbers
 *                 in the field are ambiguous and give no detail; a connected number or the phone field wins.
 *  offers         the offer as the owner wrote it in the business details: a line of other policies, a service's
 *                 notes or an FAQ answer that names a discount, read by the same code test the offer check
 *                 (precedence.ts businessDiscounts / techCheck) already uses to accept a discount. Quoted, never
 *                 rewritten or summarised; the line's field is named.
 */
export type FactsMore = { about?: string; whatsappFrom?: string; bookingDetail?: boolean; offers?: boolean };
const NUMBER_TOKEN = /\+?\d[\d\s\-()]{5,18}\d/g;
/** The one phone-like number in the owner's booking field, verbatim; null when there is none or more than one. */
export function bookingNumber(bookingInfo: string): string | null {
  const found = [...bookingInfo.matchAll(NUMBER_TOKEN)].map((m) => m[0].trim()).filter((t) => PHONE_LIKE.test(t) && (t.match(/\d/g) ?? []).length >= 7 && (t.match(/\d/g) ?? []).length <= 15);
  return found.length === 1 ? found[0] : null;
}

export function contactChannels(p: Profile, platform: Platform, more: FactsMore = {}): ContactChannel[] {
  const out: ContactChannel[] = [];
  const phone = p.phone.trim();
  if (phone && PHONE_LIKE.test(phone)) out.push({ channel: "phone", exists: true, source: "details_field", verifiedDetail: phone, canSend: false });
  const email = p.email.trim();
  if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) out.push({ channel: "email", exists: true, source: "details_field", verifiedDetail: email, canSend: false });
  if (p.website.trim()) out.push({ channel: "website", exists: true, source: "details_field", verifiedDetail: p.website.trim(), canSend: false });
  if (p.bookingLink.trim()) out.push({ channel: "booking_link", exists: true, source: "details_field", verifiedDetail: p.bookingLink.trim(), canSend: false });
  // WhatsApp: a number connected to this business (its own line) is verified and can send; the owner's words alone
  // say the channel exists, nothing more (the phone field is not assumed to be the WhatsApp number).
  const wa = (more.whatsappFrom ?? "").replace(/^whatsapp:/, "").trim();
  const booked = more.bookingDetail && !wa ? bookingNumber(p.bookingInfo) : null;
  if (wa) out.push({ channel: "whatsapp", exists: true, source: "connected_integration", verifiedDetail: wa, canSend: true });
  else if (booked && WHATSAPP_WORDS.test(p.bookingInfo)) out.push({ channel: "whatsapp", exists: true, source: "details_field", verifiedDetail: booked, canSend: false });
  else {
    if (booked && !out.some((c) => c.channel === "phone")) out.unshift({ channel: "phone", exists: true, source: "details_field", verifiedDetail: booked, canSend: false });
    const said = [more.about ?? "", p.bookingInfo, p.otherPolicies, p.escalation, ...p.faq.map((f) => f.a)].some((t) => WHATSAPP_WORDS.test(t));
    if (said) out.push({ channel: "whatsapp", exists: true, source: "owner_description", verifiedDetail: null, canSend: false });
  }
  // The platform's own channel always exists for a post published there (a DM, a reply).
  if (platform.startsWith("instagram")) out.push({ channel: "instagram", exists: true, source: "publishing_platform", verifiedDetail: null, canSend: false });
  if (platform === "facebook_feed") out.push({ channel: "facebook", exists: true, source: "publishing_platform", verifiedDetail: null, canSend: false });
  if (platform === "whatsapp_status" && !out.some((c) => c.channel === "whatsapp")) out.push({ channel: "whatsapp", exists: true, source: "publishing_platform", verifiedDetail: null, canSend: false });
  return out;
}

/** One channel in plain words for the designer and the critic (what may be written on the design). */
export function channelText(c: ContactChannel): string {
  switch (c.channel) {
    case "phone":
      return `phone ${c.verifiedDetail}`;
    case "email":
      return `email ${c.verifiedDetail}`;
    case "website":
      return `website ${c.verifiedDetail}`;
    case "booking_link":
      return `booking link ${c.verifiedDetail}`;
    case "instagram":
      return "Instagram DM / comments on the post (the publishing channel)";
    case "facebook":
      return "Facebook messages / comments (the publishing channel)";
    case "whatsapp":
      if (c.verifiedDetail && c.source === "details_field") return `WhatsApp ${c.verifiedDetail} (as the owner wrote it in the business details, how to book: copy it exactly)`;
      if (c.verifiedDetail) return `WhatsApp ${c.verifiedDetail} (connected: the business receives and answers there)`;
      if (c.source === "publishing_platform") return "a WhatsApp reply to the status (the publishing channel)";
      return "WhatsApp (the owner says in the business details that customers can write there; no WhatsApp contact detail is given: name the channel, write no digits)";
  }
}

/** Verified facts and real contact channels, from the business details only. */
export function businessFacts(p: Profile, platform: Platform, more: FactsMore = {}) {
  const facts: string[] = [];
  for (const s of p.services) facts.push(`${s.name}${s.price ? ` — ${s.price}` : ""}${(s as { duration?: string }).duration ? ` (${(s as { duration?: string }).duration})` : ""} [business details: services]`);
  // R3 close: what the owner wrote about a service ("includes a general check of the mechanism") is a verified
  // fact too. Without it the critic called the owner's own words invented. Quoted, never rewritten. Facts reaching the
  // work: on for everyone since the switch separation (it was behind CREATIVE_FREEDOM).
  for (const s of p.services) {
    const n = (s.notes ?? "").replace(/\s+/g, " ").trim();
    if (n) facts.push(`${s.name}: ${n.length > 240 ? `${n.slice(0, 239)}…` : n} [business details: services, notes]`);
  }
  if (p.hours.trim()) facts.push(`hours: ${p.hours.trim()} [business details]`);
  if (p.address.trim()) facts.push(`address: ${p.address.trim()} [business details]`);
  if (more.offers) facts.push(...offerFacts(p));
  const channels = contactChannels(p, platform, more);
  const contact = channels.map(channelText);
  const commitments: string[] = [];
  if (p.neverPromise.trim()) commitments.push(`never promise: ${p.neverPromise.trim()}`);
  if (p.cancellationPolicy.trim()) commitments.push(`cancellation: ${p.cancellationPolicy.trim().slice(0, 200)}`);
  return { facts, contact, channels, commitments };
}

/** T15: the offers the owner wrote in the business details (see FactsMore), quoted with their field; at most 3.
 * T22: a quantity offer without a percentage ("1+1", "2 במחיר 1", "prendi 2 paghi 1", "3x2") is an offer too (dealsIn,
 * the same test the design gate uses). Read from these structured fields only, never from the chat. */
export function offerFacts(p: Profile): string[] {
  const fields: [string, string][] = [["other policies", p.otherPolicies], ...p.services.map((s): [string, string] => [`services: ${s.name}`, s.notes]), ...p.faq.map((f): [string, string] => ["FAQ", f.a])];
  const out: string[] = [];
  for (const [field, text] of fields)
    for (const part of (text ?? "").split(/\n|;\s|(?<=\D)\.\s/)) {
      const t = part.replace(/\s+/g, " ").trim();
      if (t && (discountsIn(t).length || dealsIn(t).length) && out.length < 3) out.push(`offer: ${t.length > 200 ? `${t.slice(0, 199)}…` : t} [business details: ${field}]`);
    }
  return out;
}

/** The platform from the owner's words, when they name one (else Instagram feed, the common case). */
export function platformFrom(text: string): { platform: Platform; named: boolean } {
  const t = text.toLowerCase();
  if (/stor(y|ia|ie)|סטורי/.test(t)) return { platform: /whats|וואטס|ווטס/.test(t) ? "whatsapp_status" : "instagram_story", named: true };
  if (/reel|ריל/.test(t)) return { platform: "instagram_reel_cover", named: true };
  if (/facebook|פייסבוק/.test(t)) return { platform: "facebook_feed", named: true };
  if (/instagram|אינסטגרם|אינסטה|insta/.test(t)) return { platform: /quadrat|square|מרובע/.test(t) ? "instagram_square" : "instagram_feed", named: true };
  return { platform: "instagram_feed", named: false };
}

/** A format the owner (or an order) wrote: "4:5", "1:1", "9:16", "1080x1350". */
export function formatFrom(text: string): DesignFormat | null {
  if (/\b4\s*[:/x]\s*5\b|1080\s*[x×]\s*1350/.test(text)) return "portrait";
  if (/\b1\s*[:/x]\s*1\b|1080\s*[x×]\s*1080|מרובע|quadrat/.test(text)) return "post";
  if (/\b9\s*[:/x]\s*16\b|1080\s*[x×]\s*1920/.test(text)) return "story";
  return null;
}

/** `language` (T19): an output language the owner explicitly asked for (the start_ad_job argument, offered only on
 * the Hebrew language rule v3); absent, the business's language, as before. */
export function buildDelivery(ws: string, i: { request: string; platform?: Platform; format?: DesignFormat; orderFormat?: DesignFormat; ownerRequirements?: string[]; budgetUsd?: number | null; language?: DeliverySpec["language"] }): DeliverySpec {
  const w = db().prepare("SELECT name, locale, profile, business_description, whatsapp_from FROM workspaces WHERE id = ?").get(ws) as { name: string; locale: string; profile: string; business_description: string | null; whatsapp_from: string | null };
  const fromText = platformFrom(i.request);
  const platform = i.platform ?? fromText.platform;
  const ownerFormat = formatFrom(i.request);
  const format = i.orderFormat ?? ownerFormat ?? i.format ?? PLATFORMS[platform].format;
  const lockedBy: DeliverySpec["lockedBy"] = i.orderFormat ? "order" : ownerFormat || i.format ? "owner" : "platform_default";
  const spec = FORMAT_SPECS[format];
  const language = i.language ?? (w.locale === "it" ? "it" : w.locale === "en" ? "en" : "he");
  // V2 run 3: the owner's offer and the booking field's number are verified facts of the business, so every
  // designer gets them, whatever the professional-guidance switch (before, only TAMAR_GUIDANCE=apply did).
  const b = businessFacts(parseProfile(w.profile), platform, { about: w.business_description ?? "", whatsappFrom: w.whatsapp_from ?? "", bookingDetail: true, offers: true });
  return {
    platform,
    format,
    aspect: ASPECTS[format],
    width: spec.w,
    height: spec.h,
    language,
    direction: language === "he" ? "rtl" : "ltr",
    business: { name: w.name, contact: b.contact, channels: b.channels },
    facts: b.facts,
    ownerRequirements: [i.request.trim().slice(0, 600), ...(i.ownerRequirements ?? [])].filter(Boolean),
    commitments: b.commitments,
    budgetUsd: i.budgetUsd ?? null,
    lockedBy,
  };
}

/** The spec in plain words for the designer (and the production tools' refusals). */
export function deliveryText(d: DeliverySpec) {
  return [
    `Delivery: ${d.platform} · ${d.format} ${d.width}x${d.height} (${d.aspect}) · ${d.language} (${d.direction}) · format fixed by ${d.lockedBy === "order" ? "the order" : d.lockedBy === "owner" ? "the owner" : "the platform's default"}.`,
    `Business: ${d.business.name}. Contact that really exists: ${d.business.contact.join("; ") || "none in the details"} (never invent a number or a contact).`,
    `Verified facts you may state: ${d.facts.length ? d.facts.join("; ") : "none in the business details: state no price, date or offer the owner did not give"}.`,
    d.commitments.length ? `Commitments: ${d.commitments.join("; ")}.` : "",
    `The owner asked: ${d.ownerRequirements.join(" | ")}`,
    d.budgetUsd != null ? `Budget for this job: $${d.budgetUsd.toFixed(2)}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/* --------------------------------- the delivered file --------------------------------- */

/** The real pixels of a piece's picture against the spec. */
export async function checkFile(ws: string, productionId: string, d: DeliverySpec): Promise<{ ok: boolean; width: number; height: number; mediaId: string; problem?: string }> {
  const { getProduction } = await import("../studio/production");
  const { getMedia, mediaPath } = await import("../studio");
  const p = getProduction(ws, productionId);
  const mediaId = p ? ((JSON.parse(p.media) as string[])[0] ?? "") : "";
  const m = mediaId ? getMedia(ws, mediaId) : null;
  if (!m || !fs.existsSync(mediaPath(m))) return { ok: false, width: 0, height: 0, mediaId, problem: "the piece has no picture file" };
  const meta = await sharp(mediaPath(m)).metadata();
  const width = meta.width ?? 0, height = meta.height ?? 0;
  if (width !== d.width || height !== d.height) {
    const got = width && height ? `${width}x${height} (${ratioName(width, height)})` : "unreadable";
    return { ok: false, width, height, mediaId, problem: `the file is ${got}; the job is delivered as ${d.width}x${d.height} (${d.aspect}, ${d.platform})` };
  }
  return { ok: true, width, height, mediaId };
}
const ratioName = (w: number, h: number) => {
  const r = w / h;
  return Math.abs(r - 1) < 0.01 ? "1:1" : Math.abs(r - 0.8) < 0.01 ? "4:5" : Math.abs(r - 9 / 16) < 0.01 ? "9:16" : r.toFixed(3);
};

/* ----------------------------------- version states ----------------------------------- */

export const VERSION_STATES = ["created", "rejected", "selected", "passed_tech", "passed_art", "awaiting_owner", "approved_for_publish"] as const;
export type VersionState = (typeof VERSION_STATES)[number];
export type Version = {
  productionId: string;
  mediaId: string;
  subject: string;
  round: number;
  tech: "passed" | "blocked";
  art: "passed" | "fix_first" | "rethink" | "not_critiqued";
  score: number | null;
  states: VersionState[];
  /** 7D.10: what the comparison after a fix said about this version (it covers both: the original and the fix). */
  /** T5: texts that failed the readability gate on this version (only when there are some). */
  readability?: string[];
  /** T22: what else blocks this version, with the text concerned (ownerReasons.ts; only when there is some). */
  reasons?: import("./ownerReasons").OwnerReason[];
  /** T18, T20 (every mode): the critic said ready but answered that it cannot be published as it is (read as fix_first). */
  unpublishable?: true;
  compared?: { outcome: (typeof import("./blindCritic").OUTCOMES)[number]; next: string; role: "original" | "fix"; score10: number; publishable: boolean; meetsRequirements: boolean; material: string[]; otherMediaId: string; why: string };
};

/** Each piece of a job with what is proven about it (measured, critiqued), in the order made. */
export async function versionsOf(ws: string, pieces: string[], selected = "", owner: Record<string, "approve" | "reject" | "fix"> = {}): Promise<Version[]> {
  const { getProduction } = await import("../studio/production");
  const out: Version[] = [];
  for (const id of pieces) {
    const p = getProduction(ws, id);
    if (!p) continue;
    const mediaId = (JSON.parse(p.media) as string[])[0] ?? "";
    const row = db().prepare("SELECT subject, round, tech, judgement FROM design_critiques WHERE workspace_id = ? AND media_id = ? ORDER BY round DESC LIMIT 1").get(ws, mediaId) as { subject: string; round: number; tech: string; judgement: string | null } | undefined;
    const tech = (row ? (JSON.parse(row.tech) as { severity: string }[]) : []).some((f) => f.severity === "block") || p.status === "needs_changes" ? "blocked" : "passed";
    const stored = row?.judgement ? (JSON.parse(row.judgement) as { verdict?: string; scores?: Record<string, number>; dimensions?: { score: number | null }[]; ad?: { publishable?: boolean }; intentGap?: string }) : null;
    // T18, T20 (every mode): a round stored as ready_for_owner whose own answer says "not publishable" is read as
    // fix_first (a round stored before the rule, or by off mode before T20, is read the same way).
    const j = stored?.verdict ? (gate(ws, stored as never) as typeof stored) : stored;
    const unpublishable = !!(j && stored && j.verdict !== stored.verdict) || !!(j?.verdict === "fix_first" && j.intentGap?.includes(NOT_PUBLISHABLE_NOTE));
    const art: Version["art"] = !j?.verdict ? "not_critiqued" : j.verdict === "ready_for_owner" ? "passed" : (j.verdict as "fix_first" | "rethink");
    // 7D.10: the mean of the critic's ten dimensions (it read a "scores" field the critic never writes, so every
    // version had no score and the rank fell back to the verdict alone).
    const nums = (j?.dimensions ? j.dimensions.map((d) => d.score) : j?.scores ? Object.values(j.scores) : []).filter((x): x is number => typeof x === "number");
    const states: VersionState[] = ["created"];
    if (tech === "passed") states.push("passed_tech");
    if (art === "passed") states.push("passed_art");
    if (id === selected) states.push("selected");
    if (id === selected && tech === "passed" && art !== "fix_first" && art !== "rethink") states.push("awaiting_owner");
    if (owner[id] === "approve") states.push("approved_for_publish");
    if (owner[id] === "reject") states.push("rejected");
    const unread = row ? readabilityBlocks(JSON.parse(row.tech) as { check: string; detail: string; severity: string }[]) : [];
    const R = await import("./ownerReasons");
    const why = row ? R.techReasons(JSON.parse(row.tech) as { check: string; detail: string; severity: string }[], R.layerTexts((await import("./pieceDoc")).pieceDoc(ws, id)?.doc)) : [];
    out.push({ productionId: id, mediaId, subject: row?.subject ?? "", round: row?.round ?? 0, tech, art, score: nums.length ? Math.round((nums.reduce((s, x) => s + x, 0) / nums.length) * 100) / 100 : null, states, ...(unread.length ? { readability: unread } : {}), ...(why.length ? { reasons: why } : {}), ...(unpublishable ? { unpublishable: true as const } : {}) });
  }
  // 7D.10: the comparison after a fix is stored with the fix's critique; it speaks about both versions.
  for (const v of out) {
    const row = db().prepare("SELECT judgement FROM design_critiques WHERE workspace_id = ? AND media_id = ? AND judgement IS NOT NULL ORDER BY round DESC LIMIT 1").get(ws, v.mediaId) as { judgement: string } | undefined;
    const r = row ? (JSON.parse(row.judgement) as { resolved?: import("./blindCritic").ResolvedComparison }).resolved : undefined;
    if (!r) continue;
    for (const [role, media, label] of [["fix", r.fixMediaId, r.fixLabel], ["original", r.originalMediaId, r.originalLabel]] as const) {
      const target = out.find((x) => x.mediaId === media);
      const s = r.versions.find((x) => x.label === label);
      if (target && s) target.compared = { outcome: r.outcome, next: r.next, role, score10: s.score, publishable: s.publishable, meetsRequirements: s.meetsRequirements, material: (s.material ?? []).map((m) => `${m.kind}: ${m.what}`), otherMediaId: role === "fix" ? r.originalMediaId : r.fixMediaId, why: r.why };
    }
  }
  return out;
}

/**
 * Evidence rank of a version: technical pass, then the critic's verdict, then its mean score.
 * 7D.10: a version the critic never saw no longer outranks one it sent back for a fix (7D.9: the uncritiqued fix
 * was delivered over the critiqued original only because "not critiqued" ranked above "fix_first"). Unseen is not
 * evidence of anything: it gets no bonus and no score, so the version with evidence wins.
 */
export const rank = (v: Version) => (v.tech === "passed" ? 100 : 0) + (v.art === "passed" ? 50 : 0) + (v.score ?? 0);

export type Choice = { productionId: string; ready: boolean; why: string; outcome?: string; next?: string; inconsistent?: boolean };

/**
 * 7D.10 part 5: which version to show, decided professionally and checked in code.
 * After a fix the critic compared both versions. 7D.11: material defects decide first (a version with one never wins
 * over one without, whatever the scores); then the critic's outcome. When its outcome contradicts its own scores the
 * version before the fix is kept, the contradiction is said and nothing is ready (a number never overrides a reason). A version is "ready" only with
 * evidence: technically clean, the critic's own verdict ready, and in a comparison publishable and meeting the
 * requirements. When no version is ready, the best is shown as a draft and nothing is called ready.
 */
export function chooseVersion(vs: Version[]): Choice | null {
  if (!vs.length) return null;
  const fix = [...vs].reverse().find((v) => v.compared?.role === "fix");
  const orig = fix ? vs.find((v) => v.mediaId === fix.compared!.otherMediaId) : undefined;
  const readyOf = (v: Version) => v.tech === "passed" && v.art === "passed" && (!v.compared || (v.compared.publishable && v.compared.meetsRequirements));
  if (fix && orig && fix.compared && orig.compared) {
    const c = fix.compared;
    // 7D.11: material defects come first. A version with one (a fact, the brand, the offer or action, the product,
    // words that cannot be read; a measured blocking fault; the brief not met) never wins over one without, whatever
    // the scores say: a good mean must not hide a defect that makes the ad unfit.
    const flaws = (v: Version) => [...(v.compared?.material ?? []), ...(v.tech === "blocked" ? ["technical: a blocking measured fault"] : []), ...(v.compared && !v.compared.meetsRequirements ? ["brief: does not meet the requirements"] : [])];
    const fF = flaws(fix), oF = flaws(orig);
    let pick: Version;
    let inconsistent = false;
    let basis: string;
    if (fF.length && !oF.length) [pick, basis] = [orig, `the fix has a material defect (${fF.join("; ")})`];
    else if (oF.length && !fF.length) [pick, basis] = [fix, `the version before the fix has a material defect (${oF.join("; ")})`];
    else {
      // The critic's reasoned outcome decides, not its numbers. When its words and its numbers disagree the judgement
      // is not reliable: the version before the fix stays (a change has to prove itself) and nothing is ready.
      const named = c.outcome === "take_fix" ? fix : c.outcome === "keep_original" || c.outcome === "fix_new_problems" ? orig : null;
      if (named) {
        const other = named === fix ? orig : fix;
        inconsistent = named.compared!.score10 < other.compared!.score10;
        pick = inconsistent ? orig : named;
        basis = inconsistent ? `the critic said ${c.outcome} but scored ${fix.compared.score10}/10 after against ${orig.compared.score10}/10 before: a contradiction, so the version before the fix is kept and nothing is ready` : `critic: ${c.outcome}`;
      } else {
        // neither_ready, partial_improvement, idea_fails name no version: the one the critic scored higher is shown (a tie keeps the original); none is ready.
        pick = fix.compared.score10 > orig.compared.score10 ? fix : orig;
        basis = `critic: ${c.outcome}`;
      }
      if (fF.length && oF.length) basis += `; both versions have material defects (before: ${oF.join("; ")}; after: ${fF.join("; ")})`;
    }
    const ready = readyOf(pick) && !inconsistent && !flaws(pick).length && (c.outcome === "take_fix" || c.outcome === "keep_original" || c.outcome === "fix_new_problems");
    const role = pick === fix ? "the fix" : "the version before the fix";
    const why = `${role} (${basis}; before ${orig.compared.score10}/10, after ${fix.compared.score10}/10)${pick.unpublishable ? "; the critic answered that it cannot be published as it is" : ""}${ready ? "" : "; no version is proven ready"}`;
    return { productionId: pick.productionId, ready, why, outcome: c.outcome, next: c.next, inconsistent };
  }
  const best = [...vs].sort((a, b) => rank(b) - rank(a) || a.round - b.round)[0];
  const ready = readyOf(best) && !(best.art === "not_critiqued");
  return { productionId: best.productionId, ready, why: ready ? "passed the technical check and the critic" : best.tech === "blocked" ? "it still has blocking technical findings" : best.art === "not_critiqued" ? "not critiqued" : best.unpublishable ? "the critic answered that it cannot be published as it is" : `the critic said ${best.art}` };
}

/**
 * Whether the chosen piece may be delivered: refused when an earlier piece of the job is better on evidence
 * (a later failed round never replaces a better earlier one). Returns whether it is "ready" or only a draft
 * (the critic said fix_first/rethink, or it is blocked technically: never shown as ready).
 */
export function judgeSelection(vs: Version[], chosen: string): { ok: true; ready: boolean; why: string } | { ok: false; why: string } {
  const me = vs.find((v) => v.productionId === chosen);
  if (!me) return { ok: false, why: `piece ${chosen} is not in this job` };
  // 7D.10: after a comparison, the version it chose is the one delivered (the latest is not better for being latest).
  if (me.compared) {
    const c = chooseVersion(vs)!;
    if (c.productionId !== chosen) return { ok: false, why: `the comparison after the fix chose piece ${c.productionId}: ${c.why}` };
    return { ok: true, ready: c.ready, why: c.why };
  }
  // A failed piece (blocked, or sent back by the critic) never replaces one that passed where it failed.
  const failedArt = me.art === "fix_first" || me.art === "rethink";
  const strictlyBetter = vs.filter((v) => v.productionId !== chosen && ((me.tech === "blocked" && v.tech === "passed") || (failedArt && v.tech === "passed" && v.art === "passed")));
  if (strictlyBetter.length) {
    const b = strictlyBetter.sort((a, c) => rank(c) - rank(a))[0];
    return { ok: false, why: `piece ${b.productionId} (round ${b.round}) is better on evidence (technical ${b.tech}, critic ${b.art}) than ${chosen} (technical ${me.tech}, critic ${me.art}): deliver it, or fix ${chosen} first` };
  }
  if (me.tech === "blocked") return { ok: true, ready: false, why: "it still has blocking technical findings" };
  if (me.art === "fix_first" || me.art === "rethink") return { ok: true, ready: false, why: me.unpublishable ? "the critic answered that it cannot be published as it is" : `the critic said ${me.art}` };
  // 7D.8: a version the critic has not seen, in a job whose critic did look at an earlier version, is not proven
  // ready (a fix after "fix_first" that could not be critiqued again is a draft, said plainly).
  // Close-out (he r-11877e51 turn 1): when an earlier version of the job was approved by the critic, the approval stays
  // with it and is named: the revision is a draft, never "checked" on the strength of the earlier round.
  if (me.art === "not_critiqued" && vs.some((v) => v.art !== "not_critiqued")) {
    const ok = [...vs].reverse().find((v) => v.productionId !== chosen && v.tech === "passed" && v.art === "passed");
    return { ok: true, ready: false, why: `this version was not critiqued after the fix${ok ? `; piece ${ok.productionId} (round ${ok.round}) is the version the critic approved: deliver it as ready, or this one as a draft` : ""}` };
  }
  return { ok: true, ready: true, why: me.art === "passed" ? "passed the technical check and the critic" : "passed the technical check (not critiqued)" };
}

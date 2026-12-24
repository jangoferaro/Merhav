/**
 * 7D.15 K1: which professional principles fit the work an agent is doing right now, decided in code from trusted
 * server-side state only: the agent's role (catalog key), the channel, the conversation's mode and hand-off, the
 * verified contact's records (opt-out, open service case, open balance, cancelled or upcoming booking), and the
 * result a tool computed. Never from the customer's words, a transcript, the model or any free text. A state we do
 * not know gives no rules.
 *
 * Priority on a customer channel: human handling > payment dispute / unverified "I paid" claim (7D.17: nothing at
 * all) > complaint / hand-off > cancellation > collections > customer
 * already decided > a plain conversation (7D.16 M2: the stage guide of stages.ts, whose lines the trusted gates
 * choose and the model applies after recognising the stage; the words never select a state, a price or a permission). Nothing promotional is ever selected on a customer channel: every customer
 * situation is a service / ops / decided one, and select.ts drops a promotional rule from those families.
 */
import { db } from "../db";
import { normalizePhone } from "../../shared/phone";
import { workspaceLocale } from "../locale";
import type { Situation } from "./select";
import { parseProfile } from "../../shared/profile";
import { NO_GATES, RETURNING_DAYS, type StageGates } from "./stages";

const S = (id: string, rules: string[], family: Situation["family"], roles: Situation["roles"], packageTask: string, why: string): Situation => ({
  id,
  source: "prime-brains",
  rules,
  family,
  roles,
  packageTask,
  why,
});

/** Product situations. Where the package has the task, the same id and the same rules. */
export const SITUATIONS: Record<string, Situation> = Object.fromEntries(
  [
    // ---- customer channels (state machine below) ----
    S("inbox.direct", ["answer", "voice"], "service", "*", "inbox.direct", "a customer wrote; the default of a customer turn"),
    S("service.handoff", ["care", "status"], "service", "*", "service.handoff", "the conversation was handed to a person, or the verified contact has an open service case"),
    S("service.cancellation", ["status", "terms"], "service", "*", "", "a booking of this conversation / verified contact was cancelled lately: state and terms, nothing to sell"),
    S("operations.payment", ["status", "answer"], "ops", "*", "operations.payment", "the verified contact has an open balance, or a payment tool just reported"),
    S("sales.decided", ["close", "status"], "decided", "*", "sales.decided", "an active upcoming booking was made in this conversation: the customer already chose"),
    S("operations.booking", ["status", "answer"], "ops", "*", "operations.booking", "a booking / stay tool just returned its result"),
    // ---- team roles (web, routine, delegated by the CEO or a head, asked by a colleague) ----
    S("owner.ceo", ["diagnose", "position"], "owner", ["ceo"], "owner.diagnosis", "brief A: diagnosis (exposure / selling / offer), opportunities and positioning proposed to the owner"),
    S("owner.diagnosis", ["diagnose"], "owner", ["analyst"], "owner.diagnosis", "reading the business's data"),
    S("operations.lead", ["diagnose", "status"], "owner", ["coo"], "", "money and order head: data-based, verified states only"),
    S("pricing.review", ["diagnose", "position"], "owner", ["pricing"], "owner.positioning", "price and package review: proposals only, never a price change"),
    S("research.market", ["diagnose", "proof"], "owner", ["research"], "", "market research: hypotheses tied to sources, no invented numbers"),
    S("marketing.strategy", ["audience", "proof"], "marketing", ["cmo"], "", "brief D: the real audience, proof instead of superlatives"),
    S("marketing.offer", ["benefit", "proof"], "marketing", ["copywriter"], "marketing.offer", "copy: one real benefit with a basis"),
    S("marketing.concept", ["audience", "scene"], "marketing", ["social"], "marketing.concept", "content plan for a recognisable audience"),
    S("marketing.article", ["answer", "proof"], "marketing", ["seo"], "", "search content answers the searcher's question with facts"),
    S("marketing.campaign", ["launch", "audience"], "marketing", ["ads"], "marketing.launch", "paid campaigns: a small measured test, every budget authorised"),
    S("marketing.offer_terms", ["reason", "benefit"], "marketing", ["email"], "marketing.offer_terms", "newsletter offers and their conditions"),
    S("marketing.identity", ["voice", "distinct"], "marketing", ["brand"], "marketing.identity", "the business in its own words, recognisable without the logo"),
    S("reputation.reply", ["care", "voice"], "service", ["reputation"], "", "public replies to reviews: care first, no selling"),
    S("review.quality", ["proof", "respect"], "owner", ["quality"], "", "checking drafts before they go out: basis and respect"),
    S("sales.lead_review", ["listen", "scope"], "sales", ["cso"], "", "brief B: listen before recommending; keep the offer's value, exceptions need approval"),
    S("sales.consult", ["fit", "listen"], "sales", ["qualifier"], "sales.consult", "lead qualification"),
    S("sales.setter", ["close", "status"], "decided", ["setter"], "sales.decided", "booking a meeting the lead asked for: the practical step, no re-selling"),
    S("sales.proposal", ["value", "proof"], "sales", ["proposals"], "sales.proposal", "written quotes for the owner to approve"),
    S("sales.objection", ["objection", "listen"], "sales", ["closer"], "sales.objection", "call scripts and answers to objections, for the owner"),
    S("outbound.follow", ["follow", "respect"], "outbound", ["followup"], "outbound.follow", "follow-up drafts: guarded (permission, due, new reason) - unknown at turn start today"),
    S("outbound.first", ["outreach", "action"], "outbound", ["retention"], "outbound.first", "win-back drafts: guarded (known permission) - unknown at turn start today"),
    S("service.delay", ["care", "updates"], "service", ["cxo"], "service.delay", "service head: every customer gets a right answer, delays disclosed"),
    S("service.care", ["care", "status"], "service", ["care"], "service.handoff", "complex inquiries and complaints"),
    S("service.knowledge", ["answer", "boundaries"], "service", ["kb"], "service.hours", "suggested answers for the business brain"),
    S("service.reminder", ["status", "answer"], "ops", ["reminders"], "operations.booking", "appointment reminders and confirmations"),
    S("operations.collections", ["status", "answer"], "ops", ["collections"], "operations.payment", "payment reminders: the system's balance, nothing else"),
  ].map((s) => [s.id, s])
);

/** The situation of a team role. Roles absent here get nothing (suppliers, hr: technical / staffing; designer and creative: studio, track K2). */
export const ROLE_SITUATION: Record<string, string> = {
  ceo: "owner.ceo",
  analyst: "owner.diagnosis",
  coo: "operations.lead",
  pricing: "pricing.review",
  research: "research.market",
  cmo: "marketing.strategy",
  copywriter: "marketing.offer",
  social: "marketing.concept",
  seo: "marketing.article",
  ads: "marketing.campaign",
  email: "marketing.offer_terms",
  brand: "marketing.identity",
  reputation: "reputation.reply",
  quality: "review.quality",
  cso: "sales.lead_review",
  qualifier: "sales.consult",
  setter: "sales.setter",
  proposals: "sales.proposal",
  closer: "sales.objection",
  followup: "outbound.follow",
  retention: "outbound.first",
  cxo: "service.delay",
  care: "service.care",
  kb: "service.knowledge",
  reminders: "service.reminder",
  collections: "operations.collections",
};

/** Tool results that carry a short wording note (only in apply mode, after the tool computed its result). */
export const TOOL_SITUATION: Record<string, string> = {
  check_availability: "operations.booking",
  book_appointment: "operations.booking",
  find_booking: "operations.booking",
  cancel_booking: "operations.booking",
  reschedule_booking: "operations.booking",
  check_stay_availability: "operations.booking",
  book_stay: "operations.booking",
  find_stay: "operations.booking",
  change_stay: "operations.booking",
  cancel_stay: "operations.booking",
  get_payment_balance: "operations.payment",
  list_open_balances: "operations.payment",
  create_payment_request: "operations.payment",
  create_payment_link: "operations.payment",
  note_payment_claim: "operations.payment",
  customer_says_paid: "operations.payment",
  send_payment_reminder: "operations.payment",
  handoff_to_human: "service.handoff",
};

/**
 * The 40 package task ids and where they live in the product. `situation` = the product situation that carries
 * the same rules (wired), or null with the reason no trusted connection exists.
 */
export const PACKAGE_TASK_MAP: Record<string, { situation: string | null; where: string }> = {
  "inbox.direct": { situation: "inbox.direct", where: "every customer-channel turn (widget, WhatsApp, e-mail, phone) with no stronger state" },
  "inbox.discovery": { situation: "inbox.direct", where: "7D.16 M2: stage line 'unsure' (listen, freedom) of a plain customer conversation, when there is nothing to recommend from; the model recognises the stage in the same call" },
  "sales.compare": { situation: "inbox.direct", where: "7D.16 M2: stage line 'comparing' (recommend, freedom) of a plain customer conversation; offered only with >= 2 catalog services and sales not suppressed" },
  "sales.list": { situation: null, where: "no trusted state: 'show me all options' is in the customer's words; 'answer' already covers it on customer turns" },
  "sales.price": { situation: "inbox.direct", where: "7D.16 M2: stage line 'price' (quote, answer) of a plain customer conversation; offered only with a priced service in the business's catalog" },
  "sales.proposal": { situation: "sales.proposal", where: "proposals agent (web / routine / delegated by the CSO)" },
  "sales.discount": { situation: "sales.lead_review", where: "7D.16 M2: CSO stage line 'discount' (scope, freedom); not on customer channels (a discount is never decided from the customer's words)" },
  "sales.objection": { situation: "sales.objection", where: "closer agent (scripts for the owner)" },
  "sales.decided": { situation: "sales.decided", where: "customer turn with an active upcoming booking made in this conversation; setter agent (sales.setter)" },
  "sales.consult": { situation: "sales.consult", where: "qualifier agent" },
  "sales.terms": { situation: null, where: "no trusted state for a refund question; 'terms' reaches customer turns after a recorded cancellation (service.cancellation)" },
  "sales.b2b": { situation: null, where: "no B2B decision-maker state in the product" },
  "outbound.first": { situation: "outbound.first", where: "retention agent - guarded: per-lead permission unknown at turn start, so zero today" },
  "outbound.follow": { situation: "outbound.follow", where: "followup agent - guarded: permission, due date and new reason unknown at turn start, so zero today" },
  "service.handoff": { situation: "service.handoff", where: "customer turn after a hand-off / with an open service case; handoff_to_human tool result; care agent (service.care)" },
  "service.delay": { situation: "service.delay", where: "service head (cxo)" },
  "service.aftercare": { situation: null, where: "no 'after closing' service state in the product yet" },
  "service.hours": { situation: "service.knowledge", where: "kb agent (answers for the business brain); not on customer turns (needs text classification)" },
  "service.scope": { situation: null, where: "no trusted state: a scope-change request is in the customer's words" },
  "operations.booking": { situation: "operations.booking", where: "result of the booking / stay tools (any agent holding them); reminders agent (service.reminder)" },
  "operations.payment": { situation: "operations.payment", where: "verified contact with an open balance; payment tool results; collections agent" },
  "marketing.concept": { situation: "marketing.concept", where: "social agent" },
  "marketing.offer": { situation: "marketing.offer", where: "copywriter agent" },
  "marketing.launch": { situation: "marketing.campaign", where: "ads agent (launch + audience)" },
  "marketing.advantage": { situation: "marketing.offer", where: "7D.16 M2: copywriter / CMO stage line 'advantage' (friction, proof) when the brief names a concern customers raised" },
  "marketing.offer_terms": { situation: "marketing.offer_terms", where: "email agent (newsletters)" },
  "marketing.differentiation": { situation: "marketing.identity", where: "7D.16 M2: brand stage line 'differentiation' (distinct, frame)" },
  "marketing.introduction": { situation: "marketing.offer", where: "7D.16 M2: copywriter / CMO stage line 'introduction' (frame, benefit) for a new or unfamiliar product" },
  "marketing.headline": { situation: null, where: "copywriter uses marketing.offer; headline-only is not a separate product task" },
  "marketing.sensitive": { situation: null, where: "no trusted sensitive-topic state; respect reaches quality (review.quality)" },
  "marketing.identity": { situation: "marketing.identity", where: "brand agent" },
  "studio.art": { situation: null, where: "studio: track K2" },
  "studio.storyboard": { situation: null, where: "studio: track K2" },
  "studio.demo": { situation: null, where: "studio: track K2" },
  "review.blind": { situation: null, where: "studio critic (frozen): track K2 / K3" },
  "review.commercial": { situation: null, where: "studio critic: track K2; quality agent uses review.quality" },
  "review.visual": { situation: null, where: "studio critic: track K2" },
  "owner.diagnosis": { situation: "owner.diagnosis", where: "analyst agent; the CEO gets diagnose in owner.ceo" },
  "owner.positioning": { situation: "pricing.review", where: "pricing agent; the CEO gets position in owner.ceo" },
  "owner.review": { situation: "owner.ceo", where: "7D.16 M2: CEO / pricing stage line 'owner_decision' (collaborate + diagnose / position); approvals stay enforced in code" },
};

export const CUSTOMER_CHANNELS = new Set(["widget", "whatsapp", "email", "phone"]);

export type TurnState = {
  situation: string | null;
  /** Why (a state name, never content). */
  state: string;
  policyChecked: boolean;
  blocked: boolean;
  salesSuppressed: boolean | undefined;
  contactPermitted?: boolean;
  followupDue?: boolean;
  usefulUpdate?: boolean;
  /** 7D.16 M2: trusted facts that decide which stage lines may be offered (stages.ts). Never the customer's words. */
  gates?: StageGates;
};

const unknown = (state: string): TurnState => ({ situation: null, state, policyChecked: false, blocked: true, salesSuppressed: undefined });

function contactForms(ws: string, contact: string): string[] {
  const raw = contact.replace(/^whatsapp:/, "").trim();
  if (!raw || raw.includes("@")) return raw ? [raw.toLowerCase()] : [];
  const p = normalizePhone(raw, workspaceLocale(ws));
  return [...new Set([p, raw])];
}

/** The customer-channel state, from the conversation and the verified contact's records. */
export function customerState(ws: string, conversationId: string | undefined, verifiedContact: string | undefined): TurnState {
  if (!conversationId) return unknown("no_conversation");
  const d = db();
  const conv = d.prepare("SELECT mode, handoff_at FROM conversations WHERE id = ? AND workspace_id = ?").get(conversationId, ws) as { mode: string; handoff_at: number | null } | undefined;
  if (!conv) return unknown("no_conversation");
  if (conv.mode !== "ai") return { ...unknown("human_handling"), policyChecked: true };
  let optedOut: boolean | undefined;
  const forms = verifiedContact ? contactForms(ws, verifiedContact) : [];
  if (verifiedContact) {
    try {
      // Same source of truth as the send path (channels.marketingOptedOut).
      optedOut = (require_channels().marketingOptedOut as (w: string, r: string) => boolean)(ws, verifiedContact);
    } catch {
      optedOut = undefined;
    }
  }
  const base = { policyChecked: true, blocked: false, salesSuppressed: optedOut === undefined ? undefined : optedOut };
  // 7D.17 N6: a payment the customer disputes, or says they paid while the system still shows a balance, is a matter
  // for a person and the payment review: the layer withholds everything (no rule, no tool note), like a person handling.
  if (forms.length && paymentDispute(ws, forms)) return { ...unknown("payment_dispute"), policyChecked: true };
  if (conv.handoff_at) return { ...base, situation: "service.handoff", state: "handed_off" };
  if (forms.length) {
    const ph = forms.map(() => "?").join(",");
    const openCase = d
      .prepare(`SELECT 1 FROM conversations WHERE workspace_id = ? AND id != ? AND (contact IN (${ph}) OR external_id IN (${forms.map(() => "?").join(",")})) AND (mode = 'human' OR (handoff_at IS NOT NULL AND handoff_at > ?)) LIMIT 1`)
      .get(ws, conversationId, ...forms, ...forms.map((f) => `whatsapp:${f}`), Date.now() - 14 * 864e5);
    if (openCase) return { ...base, situation: "service.handoff", state: "open_service_case" };
  }
  const since = Date.now() - 30 * 864e5;
  const cancelled = forms.length
    ? d.prepare(`SELECT 1 FROM bookings WHERE workspace_id = ? AND status = 'cancelled' AND starts_at > ? AND (conversation_id = ? OR phone IN (${forms.map(() => "?").join(",")})) LIMIT 1`).get(ws, since, conversationId, ...forms)
    : d.prepare("SELECT 1 FROM bookings WHERE workspace_id = ? AND status = 'cancelled' AND starts_at > ? AND conversation_id = ? LIMIT 1").get(ws, since, conversationId);
  if (cancelled) return { ...base, situation: "service.cancellation", state: "cancellation" };
  if (forms.length && openBalance(ws, forms)) return { ...base, situation: "operations.payment", state: "collections" };
  const upcoming = d.prepare("SELECT 1 FROM bookings WHERE workspace_id = ? AND conversation_id = ? AND status != 'cancelled' AND starts_at > ? LIMIT 1").get(ws, conversationId, Date.now());
  if (upcoming) return { ...base, situation: "sales.decided", state: "decided" };
  // 7D.17 N6: an anonymous visitor (no verified contact) passes undefined: not "sales ok" (unknown -> neutral).
  return { ...base, situation: "inbox.direct", state: "direct", gates: directGates(ws, conversationId, forms, verifiedContact ? optedOut : undefined) };
}

/**
 * 7D.16 M2: the gates of a plain customer conversation, from the business's own records only.
 *  - salesOk: a verified contact known not to have opted out. 7D.17 N6: an anonymous visitor is no longer ok (nothing
 *    is verified about them, the conversation may be a complaint); a failed opt-out lookup (undefined) is not ok either:
 *    when unsure, neutral. (salesOk alone sends nothing: a sales line also needs a trusted stage, stages.ts.)
 *  - options / priced: the business's catalog (profile price list + active calendar services), not the customer's words.
 *  - returning: the VERIFIED contact's earlier conversations or past bookings, the latest at least RETURNING_DAYS ago.
 *    A customer who only says "I was here before" is not returning for the layer.
 * Any read that fails gives the neutral value (no line).
 */
export function directGates(ws: string, conversationId: string, forms: string[], optedOut: boolean | undefined): StageGates {
  const g: StageGates = { ...NO_GATES, salesOk: optedOut === false };
  try {
    const d = db();
    const w = d.prepare("SELECT profile FROM workspaces WHERE id = ?").get(ws) as { profile: string | null } | undefined;
    const names = new Map<string, boolean>();
    for (const sv of parseProfile(w?.profile ?? "").services) if (sv.name.trim()) names.set(sv.name.trim().toLowerCase(), /\d/.test(sv.price ?? ""));
    try {
      const cal = d.prepare("SELECT name, price FROM booking_services WHERE workspace_id = ? AND active = 1").all(ws) as { name: string; price: string | null }[];
      for (const c of cal) if (c.name.trim()) names.set(c.name.trim().toLowerCase(), /\d/.test(c.price ?? "") || names.get(c.name.trim().toLowerCase()) === true);
    } catch {
      /* no calendar services table: the profile alone */
    }
    g.options = names.size;
    g.priced = [...names.values()].filter(Boolean).length;
  } catch {
    g.options = 0;
    g.priced = 0;
  }
  if (forms.length) {
    try {
      const d = db();
      const ph = forms.map(() => "?").join(",");
      const conv = d.prepare(`SELECT max(updated_at) AS at FROM conversations WHERE workspace_id = ? AND id != ? AND (contact IN (${ph}) OR external_id IN (${ph}))`).get(ws, conversationId, ...forms, ...forms.map((f) => `whatsapp:${f}`)) as { at: number | null };
      const past = d.prepare(`SELECT max(starts_at) AS at FROM bookings WHERE workspace_id = ? AND status != 'cancelled' AND starts_at < ? AND phone IN (${ph})`).get(ws, Date.now(), ...forms) as { at: number | null };
      const last = Math.max(conv?.at ?? 0, past?.at ?? 0);
      g.returning = last > 0 && last < Date.now() - RETURNING_DAYS * 864e5;
    } catch {
      g.returning = false;
    }
  }
  return g;
}

/** 7D.17 N6: the verified contact has a live request marked disputed, or a recorded "I paid" claim while a balance remains. */
function paymentDispute(ws: string, forms: string[]): boolean {
  try {
    const rows = d2()
      .prepare(`SELECT id, amount_minor, disputed, claim FROM biz_pay_requests WHERE workspace_id = ? AND cancelled = 0 AND (disputed = 1 OR claim <> '') AND customer_contact IN (${forms.map(() => "?").join(",")})`)
      .all(ws, ...forms) as { id: string; amount_minor: number; disputed: number; claim: string }[];
    if (!rows.length) return false;
    const { totals } = require_payments();
    return rows.some((r) => r.disputed === 1 || totals(r.id, r.amount_minor).balance > 0);
  } catch {
    // No payments table for this business yet: nothing disputed is known.
    return false;
  }
}

function openBalance(ws: string, forms: string[]): boolean {
  try {
    const rows = d2().prepare(`SELECT id, amount_minor, cancelled FROM biz_pay_requests WHERE workspace_id = ? AND cancelled = 0 AND customer_contact IN (${forms.map(() => "?").join(",")})`).all(ws, ...forms) as { id: string; amount_minor: number }[];
    if (!rows.length) return false;
    const { totals } = require_payments();
    return rows.some((r) => totals(r.id, r.amount_minor).balance > 0);
  } catch {
    // No payments table for this business yet: no open balance known.
    return false;
  }
}

// Late-bound modules (keeps this file free of import cycles with agents.ts / channels.ts).
let chan: typeof import("../channels") | null = null;
let pay: typeof import("../modules/payments") | null = null;
export async function preloadState() {
  chan ??= await import("../channels");
  pay ??= await import("../modules/payments");
}
const require_channels = () => {
  if (!chan) throw new Error("not loaded");
  return chan;
};
const require_payments = () => {
  if (!pay) throw new Error("not loaded");
  return pay;
};
const d2 = () => require_payments().pdb();

/** The state of a team turn: the role decides; nothing about a particular customer is known, so nothing is suppressed. */
export function teamState(role: string): TurnState {
  const situation = ROLE_SITUATION[role];
  if (!situation) return unknown("role_unmapped");
  // Outbound drafting: per-lead permission, due date and a new reason are not known at turn start -> left undefined
  // (the guard then gives zero rules, as the package asks).
  return { situation, state: "role", policyChecked: true, blocked: false, salesSuppressed: false, gates: { ...NO_GATES, salesOk: true } };
}

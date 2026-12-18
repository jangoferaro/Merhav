/**
 * 7D.16 M2 -> 7D.17 N6: conversation stages and task kinds.
 *
 * 7D.16 (stages.1) sent the WHOLE menu of a situation's stage lines and let the model pick one: each line had at most
 * two principles, but the request carried the union of every line the gates allowed (front desk 8 principles, CEO 3,
 * CMO 7), and an angry customer's first message got recommend / quote / close because no trusted complaint state
 * exists at turn 1 (pilot, docs/agents-audit/7d16/pilot/RESULTS.he.md section 3). See docs/agents-audit/7d17/N6/.
 *
 * 7D.17 (stages.2): exactly ONE line is sent per request, chosen IN CODE from trusted state only:
 *  - the first line of every set is the neutral default (the situation's own two principles); it is what is sent
 *    whenever the stage is not established by trusted state, i.e. "unknown state -> safe, neutral guidance";
 *  - any other line is sent only when trusted server state establishes that stage (gates.stage === line id) AND its
 *    own gate passes. Nothing in the product establishes a stage today, so those lines are kept (the rules stay in the
 *    registry and the lines stay versioned here) but are dormant until a verified signal exists (owner decision);
 *  - on a customer channel a line holding a sales / marketing / outbound or promotional principle additionally needs
 *    salesOk = a VERIFIED contact known not to have opted out (an anonymous visitor is no longer "sales ok");
 *  - the customer's words never select a line, a state, a price or a permission (no keyword matching, no model call).
 * So at most two principles are sent per request by this guide (tested), plus the verified returning-customer context
 * line (product text, no principle) when the verified history shows it.
 *
 * Rule texts are the package's, verbatim (registry). Only the stage labels, the headers (kept for the record, no longer
 * emitted: with one line there is nothing to choose) and the returning-customer context line are product text,
 * versioned here (STAGES_VERSION).
 */
import { createHash } from "node:crypto";
import { registry, type Rule } from "./registry";
import type { Locale, Mode } from "./select";

export const STAGES_VERSION = "stages.2";
/** How a line is chosen (part of the fingerprint): stages.1 = the menu, the model picks; stages.2 = one line, chosen in code from trusted state. */
export const SELECTION = "stages.2: one line per request, chosen in code from trusted state (gates.stage), neutral first line otherwise; customer sales lines need a verified non-opted-out contact";

type T = { he: string; it: string };
export type StageGates = {
  /** Sales talk may be offered: a VERIFIED contact known not to have opted out (7D.17: an anonymous visitor is not). */
  salesOk: boolean;
  /** Active services in the business's own catalog (profile price list and calendar services). */
  options: number;
  /** Of them, with a price. */
  priced: number;
  /** Verified contact history shows earlier activity, the latest at least RETURNING_DAYS ago. */
  returning: boolean;
  /**
   * 7D.17: the stage established by TRUSTED server state (a line id), never by the customer's words or the model.
   * Absent = unknown stage = the neutral first line. No product path sets it today (see the file header).
   */
  stage?: string;
};
export const NO_GATES: StageGates = { salesOk: false, options: 0, priced: 0, returning: false };
export const RETURNING_DAYS = 30;

/** `gate` = the text of `when`, hashed in the fingerprint (7D.17: function source differs between tsx and vitest). */
type Line = { id: string; label: T; rules: string[]; when?: (g: StageGates) => boolean; gate?: string };
type StageSet = { header: T; lines: Line[]; returning?: T };

const CUSTOMER_HEADER: T = {
  he: "שלב השיחה: זהה מדברי הלקוח באיזה שלב הוא ופעל לפי שורה אחת. דבריו מכוונים טון וסדר בלבד; מחיר, זהות, הרשאה וביצוע רק לפי המערכת. אם השלב לא ברור, השורה הראשונה.",
  it: "Fase della conversazione: riconosci dalle parole del cliente in che fase è e segui una sola riga. Le sue parole orientano tono e ordine; prezzi, identità, permessi e azioni solo dal sistema. Se la fase non è chiara, la prima riga.",
};
const TEAM_HEADER: T = {
  he: "סוג המשימה: זהה מהבקשה את סוג המשימה ופעל לפי שורה אחת. אם לא ברור, השורה הראשונה.",
  it: "Tipo di compito: riconosci dalla richiesta il tipo di compito e segui una sola riga. Se non è chiaro, la prima riga.",
};
const CARE_TEAM: Line = { id: "sensitive_task", label: { he: "תלונה, ביטול, חוב או נושא רגיש, בלי שכנוע", it: "Reclamo, disdetta, debito o tema delicato, senza persuasione" }, rules: ["care", "voice"] };

/** Stage sets by product situation id (situations.ts). A situation without one keeps its 7D.15 two rules. */
export const STAGE_SETS: Record<string, StageSet> = {
  // ---- customer channels: a plain conversation (no stronger trusted state) ----
  "inbox.direct": {
    header: CUSTOMER_HEADER,
    lines: [
      { id: "interested", label: { he: "מתעניין או שואל שאלה", it: "Si informa o fa una domanda" }, rules: ["answer", "voice"] },
      { id: "disappointed", label: { he: "מאוכזב, מתלונן או בנושא רגיש (גובר על השאר)", it: "Deluso, si lamenta o tema delicato (prevale)" }, rules: ["care", "status"] },
      { id: "comparing", label: { he: "מתלבט בין אפשרויות או מבקש המלצה", it: "Indeciso tra opzioni o chiede un consiglio" }, rules: ["recommend", "freedom"], when: (g) => g.salesOk && g.options >= 2, gate: "salesOk && options >= 2" },
      { id: "unsure", label: { he: "מתלבט או לא בטוח מה מתאים לו", it: "Indeciso o non sa cosa gli serve" }, rules: ["listen", "freedom"], when: (g) => g.salesOk && g.options < 2, gate: "salesOk && options < 2" },
      { id: "price", label: { he: "שואל מחיר או משווה מחירים", it: "Chiede il prezzo o confronta prezzi" }, rules: ["quote", "answer"], when: (g) => g.salesOk && g.priced >= 1, gate: "salesOk && priced >= 1" },
      { id: "ready", label: { he: "מוכן לרכוש או מבקש להזמין", it: "Pronto ad acquistare o chiede di prenotare" }, rules: ["close", "status"] },
    ],
    returning: {
      he: "הקשר מאומת: לפי רישומי העסק זה לקוח שחוזר אחרי תקופה. הזכר רק היסטוריה שמופיעה במערכת ובדוק מחדש מחיר וזמינות.",
      it: "Dato verificato: dai registri è un cliente che torna dopo un periodo. Cita solo lo storico presente nel sistema e ricontrolla prezzi e disponibilità.",
    },
  },
  // ---- team roles: the kind of task, read from the request (owner, CEO or a head wrote it) ----
  "owner.ceo": {
    header: TEAM_HEADER,
    lines: [
      { id: "diagnosis", label: { he: "אבחון או שאלה על מצב העסק", it: "Diagnosi o domanda sull'attività" }, rules: ["diagnose", "position"] },
      { id: "owner_decision", label: { he: "הצגת הצעה או תוכנית להחלטת הבעלים", it: "Proposta o piano da far decidere al titolare" }, rules: ["collaborate", "diagnose"] },
    ],
  },
  "pricing.review": {
    header: TEAM_HEADER,
    lines: [
      { id: "review", label: { he: "בדיקת מחיר או חבילה", it: "Analisi di prezzo o pacchetto" }, rules: ["diagnose", "position"] },
      { id: "owner_decision", label: { he: "הצעת שינוי מחיר או חבילה לאישור הבעלים", it: "Proposta di modifica di prezzo o pacchetto da approvare" }, rules: ["collaborate", "position"] },
    ],
  },
  "marketing.offer": {
    header: TEAM_HEADER,
    lines: [
      { id: "offer", label: { he: "ניסוח הצעה, מודעה או כותרת", it: "Testo di offerta, annuncio o titolo" }, rules: ["benefit", "proof"] },
      { id: "introduction", label: { he: "מוצר או שירות חדש, או לא מוכר לקהל", it: "Prodotto o servizio nuovo o poco noto al pubblico" }, rules: ["frame", "benefit"] },
      { id: "advantage", label: { he: "הבקשה מציינת חשש או חיסרון שהלקוחות העלו", it: "La richiesta cita un dubbio o un limite segnalato dai clienti" }, rules: ["friction", "proof"] },
      CARE_TEAM,
    ],
  },
  "marketing.strategy": {
    header: TEAM_HEADER,
    lines: [
      { id: "strategy", label: { he: "תוכנית או קהל", it: "Piano o pubblico" }, rules: ["audience", "proof"] },
      { id: "introduction", label: { he: "השקת מוצר או שירות חדש", it: "Lancio di un prodotto o servizio nuovo" }, rules: ["frame", "benefit"] },
      { id: "advantage", label: { he: "הבקשה מציינת חשש או חיסרון שהלקוחות העלו", it: "La richiesta cita un dubbio o un limite segnalato dai clienti" }, rules: ["friction", "proof"] },
      CARE_TEAM,
    ],
  },
  "marketing.identity": {
    header: TEAM_HEADER,
    lines: [
      { id: "identity", label: { he: "שפת העסק וזהותו", it: "Voce e identità dell'attività" }, rules: ["voice", "distinct"] },
      { id: "differentiation", label: { he: "בידול מול חלופות דומות", it: "Distinguersi da alternative simili" }, rules: ["distinct", "frame"] },
    ],
  },
  "sales.lead_review": {
    header: TEAM_HEADER,
    lines: [
      { id: "lead_review", label: { he: "בדיקת ליד או צינור מכירות", it: "Analisi di lead o pipeline" }, rules: ["listen", "scope"] },
      { id: "discount", label: { he: "ליד מבקש הנחה או תנאים מיוחדים", it: "Un lead chiede uno sconto o condizioni speciali" }, rules: ["scope", "freedom"] },
    ],
  },
};

export type StageGuide = { ids: string[]; lines: string[]; text: string };

/** A principle that sells, markets or reaches out (kind or promotional flag): never on a customer line without verified permission. */
export const isSalesRule = (r: Pick<Rule, "kind" | "promotional">) => r.promotional || r.kind === "sales" || r.kind === "marketing" || r.kind === "outbound";

/** Situations served on customer channels (the rest are team roles). */
export const CUSTOMER_STAGE_SITUATIONS = new Set(["inbox.direct"]);

/**
 * The stage guide of a situation for these trusted gates, or null when the situation has none: ONE line (at most two
 * principles), the neutral first line unless trusted state establishes another stage and its gate passes.
 */
export function stageGuide(o: { situation: string | null; locale: unknown; mode: Mode; gates: StageGates; disabled?: Set<string> }): StageGuide | null {
  const set = o.situation ? STAGE_SETS[o.situation] : undefined;
  if (!set || (o.mode !== "apply" && o.mode !== "shadow") || (o.locale !== "he" && o.locale !== "it")) return null;
  const src = registry().sources.find((s) => s.id === "prime-brains");
  if (!src) return null;
  const loc = o.locale as Locale;
  const customer = CUSTOMER_STAGE_SITUATIONS.has(o.situation!);
  const live = (id: string) => {
    const r = src.rules.find((x) => x.id === id);
    return r && r.status === "active" && !o.disabled?.has(id) && !o.disabled?.has(`${src.id}:${id}`) ? r : undefined;
  };
  const allowed = (l: Line, isDefault: boolean) => {
    if (!isDefault && (o.gates.stage === undefined || o.gates.stage !== l.id)) return false;
    if (l.when && !l.when(o.gates)) return false;
    // A customer line that sells needs a verified contact known not to have opted out, whatever the stage says.
    if (customer && l.rules.some((id) => { const r = live(id); return r ? isSalesRule(r) : false; }) && !o.gates.salesOk) return false;
    return true;
  };
  const chosen = set.lines.slice(1).find((l) => allowed(l, false)) ?? (allowed(set.lines[0], true) ? set.lines[0] : undefined);
  if (!chosen) return null;
  const ids = chosen.rules.filter((id) => live(id)).slice(0, 2);
  if (!ids.length) return null;
  const lines = [chosen.id];
  const parts = [src.preamble[loc], ...ids.map((id) => live(id)!.text[loc])];
  if (set.returning && o.gates.returning) {
    parts.push(set.returning[loc]);
    lines.push("returning");
  }
  return { ids, lines, text: o.mode === "apply" ? parts.join("\n") : "" };
}

/** The default (neutral) line's rules. */
export const defaultLineRules = (situation: string | null) => (situation && STAGE_SETS[situation] ? STAGE_SETS[situation].lines[0].rules : []);

/**
 * The doctrine version the pilot freezes: the package source version + the stage version + a hash of every text the
 * layer can emit (preamble, rule texts, situations' rule lists, stage labels, headers, gates' line ids).
 */
export function doctrineVersion(situations: Record<string, { rules: string[] }>): { id: string; sha256: string } {
  const src = registry().sources.find((s) => s.id === "prime-brains");
  const body = JSON.stringify({
    source: src ? { id: src.id, version: src.version, preamble: src.preamble, rules: src.rules.map((r) => [r.id, r.status, r.text]) } : null,
    situations: Object.fromEntries(Object.entries(situations).map(([k, v]) => [k, v.rules])),
    stages: Object.fromEntries(Object.entries(STAGE_SETS).map(([k, v]) => [k, { header: v.header, returning: v.returning ?? null, lines: v.lines.map((l) => [l.id, l.label, l.rules, l.gate ?? null]) }])),
    selection: SELECTION,
  });
  const sha256 = createHash("sha256").update(body).digest("hex");
  return { id: `${src ? `${src.id}@${src.version}` : "none"}+${STAGES_VERSION}`, sha256 };
}

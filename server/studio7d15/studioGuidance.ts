/**
 * 7D.15 K2: professional guidance for the studio (Tamar the designer, Alon the creative lead, Adi the copywriter,
 * and, only behind its own switch, the critic). Brief step 4 ה.
 *
 * What it is: at each stage of the reduced ad pipeline, code picks (locally, no model call) at most two of the
 * package's rules that fit the stage and the job's known state, and, in the stages where a work is made, the owner's
 * nine questions for every work. The text goes at the END of the stage's user prompt, after everything else: the
 * system prompt (the cached prefix) is never touched.
 *
 * What it is not: no creative solution, art direction, layout, palette, wording or design template is written here
 * (7D.12: "אסור לך לכתוב עבורם פתרונות יצירתיים, להוסיף הנחיות אמנותיות או להתערב בהחלטות הסוכנים").
 * The rules are judgement questions. Facts, verified details, the owner's words, permissions and every tool's own
 * check come first (the package preamble says so in each advice text).
 *
 * Switches (server side only; nothing a customer, a transcript, a model or a free string says can set them):
 *   PROFESSIONAL_GUIDANCE=off|shadow|apply          the system switch shared with track K1 (default off)
 *   PROFESSIONAL_GUIDANCE_STUDIO=off|shadow|apply   optional studio override of the system switch
 *   PROFESSIONAL_GUIDANCE_STAGES=plan,concepts,...  which studio stages may receive it (default: all four)
 *   PROFESSIONAL_GUIDANCE_WORKSPACES=ws1,ws2        which businesses (default: every business)
 *   PROFESSIONAL_GUIDANCE_MAX_RULES=1|2             rules per stage (default 2)
 *   PROFESSIONAL_GUIDANCE_STUDIO_QUESTIONS=off      drop the nine questions (ablation)
 *   PROFESSIONAL_GUIDANCE_STUDIO_ROUTES=stage=route,...  another package route for a stage (validated)
 *   STUDIO_CRITIC_GUIDANCE=off|shadow|apply         THE CRITIC, separately (default off). The system switch never
 *                                                   turns it on: for a fair blind comparison the critic and its
 *                                                   questions stay the same in both arms (package README §6).
 * Off (the default): nothing is read, nothing is recorded, every prompt is byte-identical to before.
 * Shadow: the selection is computed and recorded (ids, version, stage, sizes; no customer content), prompts unchanged.
 * Apply: the advice is appended to the stage's prompt.
 *
 * The integrator may route the mode through track K1's per-business / per-agent / per-task registry with
 * setStudioModeResolver (it cannot turn the critic on).
 */
import { workspaceLocale } from "../locale";
import { POLICY_VERSION, selectGuidance, type GuidanceLocale } from "./policy";

export type GuidanceMode = "off" | "shadow" | "apply";
export type StudioStage = "plan" | "concepts" | "produce" | "fix" | "critic_blind" | "critic_judge";
export const CREATIVE_STAGES = ["plan", "concepts", "produce", "fix"] as const;
export type StageState = { hasPhoto?: boolean; kind?: "new" | "adapt" };

/** Who works at each stage (the agents' catalog keys) and which package route it maps to by default. */
export const STAGE_MAP: Record<StudioStage, { agents: string[]; what: string; route: (s: StageState) => string; questions: (s: StageState) => boolean; critic: boolean }> = {
  // Tamar writes the brief: what is sold, for whom, what stops, what makes them want it, what is unique.
  plan: { agents: ["designer"], what: "the brief and the question to the team", route: () => "marketing.offer", questions: () => false, critic: false },
  // Alon (insight and idea) and Adi (what the words do, the headline), one combined call.
  concepts: { agents: ["creative", "copywriter"], what: "three advertising concepts and the copy's role", route: () => "marketing.concept", questions: (s) => s.kind !== "adapt", critic: false },
  // Tamar as art director: weighs the concepts, chooses the method, builds the layer document. Without the owner's
  // photo the picture is made (illustration, AI, type), so the rule that an illustration is not shown as proof applies.
  produce: { agents: ["designer"], what: "art direction, method and the layer document", route: (s) => (s.hasPhoto === false ? "studio.demo" : "studio.art"), questions: (s) => s.kind !== "adapt", critic: false },
  // Tamar fixes what the critic and the measured check found, keeping the idea: no new concept questions here.
  fix: { agents: ["designer"], what: "a fix of the render after the critique", route: () => "review.visual", questions: () => false, critic: false },
  critic_blind: { agents: ["critic"], what: "the blind viewer (sees only the picture)", route: () => "review.blind", questions: () => false, critic: true },
  critic_judge: { agents: ["critic"], what: "the professional judge", route: () => "review.commercial", questions: () => true, critic: true },
};

/** Routes a stage may be pointed at by PROFESSIONAL_GUIDANCE_STUDIO_ROUTES (nothing about sales, service or money). */
const ALLOWED_ROUTE = (stage: StudioStage, route: string) =>
  stage === "critic_blind" ? route === "review.blind" : stage === "critic_judge" ? /^review\.(commercial|visual)$/.test(route) : /^(marketing|studio)\./.test(route) || route === "review.visual";

/**
 * The owner's nine questions for every work (7D.15 brief, step 4 ה), verbatim in Hebrew. The Italian is our
 * translation (to be checked by a native speaker). With the line on artistic freedom, also verbatim.
 */
export const NINE_QUESTIONS: Record<GuidanceLocale, string[]> = {
  he: [
    "האם יש רעיון שגורם לעצור?",
    "האם הלקוח יכול לזהות את עצמו?",
    "האם מומחשת התועלת?",
    "האם יש הוכחה אמינה?",
    "האם הפרסומת מובנת גם בלי קול?",
    "האם אפשר לזהות את העסק בלי הלוגו?",
    "האם נוצר רצון במוצר?",
    "האם ברור מה עושים עכשיו?",
    "האם היצירה הייתה נשארת מעניינת גם בלי האפקטים?",
  ],
  it: [
    "C'è un'idea che fa fermare chi guarda?",
    "Il cliente può riconoscersi?",
    "Il beneficio si vede?",
    "C'è una prova credibile?",
    "L'annuncio si capisce anche senza audio?",
    "Si riconosce l'attività anche senza il logo?",
    "Fa nascere il desiderio del prodotto?",
    "È chiaro cosa fare adesso?",
    "Il lavoro resterebbe interessante anche senza gli effetti?",
  ],
};
export const FREEDOM: Record<GuidanceLocale, string> = {
  he: "שמור על חופש אמנותי, מקוריות וגיוון. אל תהפוך את הכללים לתבניות עיצוב חוזרות.",
  it: "Mantieni libertà artistica, originalità e varietà. Non trasformare le regole in modelli grafici ripetuti.",
};
/** Ours: how the questions are meant (judgement, not a checklist) and the truth guard on the proof question. */
const QUESTIONS_HEAD: Record<GuidanceLocale, string> = {
  he: "שאלות לבחינת העבודה לפני שהיא יוצאת. הן לשיקול דעת, לא תבנית ולא רשימת חובה. תשובה שלילית היא תשובה כנה: אין להמציא עובדה, מספר, המלצה או הוכחה כדי להפוך אותה לחיובית.",
  it: "Domande per valutare il lavoro prima che esca. Servono al giudizio: non sono un modello né una lista obbligatoria. Un «no» è una risposta onesta: non inventare fatti, cifre, testimonianze o prove per trasformarlo in «sì».",
};
const ADVICE_HEAD: Record<GuidanceLocale, string> = {
  he: "שיקול דעת מקצועי לשלב הזה (ייעוץ):",
  it: "Criteri professionali per questa fase (consigli):",
};

const MODES = new Set(["off", "shadow", "apply"]);
const asMode = (v: string | undefined): GuidanceMode | null => (v && MODES.has(v.trim()) ? (v.trim() as GuidanceMode) : null);
const list = (v: string | undefined) => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);

type Resolver = (ws: string, stage: Exclude<StudioStage, "critic_blind" | "critic_judge">, agents: string[], route: string) => GuidanceMode | null;
let resolver: Resolver | null = null;
/** The integrator's hook to K1's per-business / per-agent / per-task switches. null = the env switches above. */
export function setStudioModeResolver(r: Resolver | null) {
  resolver = r;
}

/** The mode of one stage in one business, decided only from server state (env and the resolver). */
export function studioMode(ws: string, stage: StudioStage, state: StageState = {}): GuidanceMode {
  const e = process.env;
  if (STAGE_MAP[stage].critic) return asMode(e.STUDIO_CRITIC_GUIDANCE) ?? "off";
  const base = asMode(e.PROFESSIONAL_GUIDANCE_STUDIO) ?? asMode(e.PROFESSIONAL_GUIDANCE) ?? "off";
  const fromResolver = resolver ? resolver(ws, stage as Exclude<StudioStage, "critic_blind" | "critic_judge">, STAGE_MAP[stage].agents, routeFor(stage, state)) : null;
  const m = fromResolver ?? base;
  if (m === "off") return "off";
  const stages = list(e.PROFESSIONAL_GUIDANCE_STAGES);
  if (stages.length && !stages.includes(stage)) return "off";
  const wss = list(e.PROFESSIONAL_GUIDANCE_WORKSPACES);
  if (wss.length && !wss.includes(ws)) return "off";
  return m;
}

/** The package route of a stage: the default for its state, or a validated override. */
export function routeFor(stage: StudioStage, state: StageState = {}): string {
  const o = list(process.env.PROFESSIONAL_GUIDANCE_STUDIO_ROUTES)
    .map((x) => x.split("="))
    .find(([s]) => s === stage)?.[1];
  return o && ALLOWED_ROUTE(stage, o) ? o : STAGE_MAP[stage].route(state);
}

export type StudioSelection = { stage: StudioStage; mode: GuidanceMode; route: string; ids: string[]; questions: boolean; version: string; reason: string; text: string; chars: number };
export type TraceRow = Omit<StudioSelection, "text"> & { at: number; ws: string; locale: string; estTokens: number };
const TRACE: TraceRow[] = [];
/** The last selections (ids, sizes, versions; never the prompt or any customer content). */
export const studioGuidanceTrace = (): readonly TraceRow[] => TRACE;
export const clearStudioGuidanceTrace = () => void TRACE.splice(0);

/** Calculated (not measured) token count of an advice text: Hebrew is token-heavy, 2.5 characters a token (llm.ts). */
export const estTokens = (chars: number) => Math.ceil(chars / 2.5);

/** The full selection for a stage (for shadow records, tests and the cost measurement). */
export function selectForStage(ws: string, stage: StudioStage, state: StageState = {}, opts: { maxRules?: number } = {}): StudioSelection {
  const mode = studioMode(ws, stage, state);
  const route = routeFor(stage, state);
  const none = (reason: string): StudioSelection => ({ stage, mode, route, ids: [], questions: false, version: POLICY_VERSION(), reason, text: "", chars: 0 });
  if (mode === "off") return none("off");
  const locale = workspaceLocale(ws) as string;
  const envMax = process.env.PROFESSIONAL_GUIDANCE_MAX_RULES === "1" ? 1 : 2;
  // The design profession's cards share N6's cap with these rules (server/profession/design/select.ts): it may only
  // lower the number, never raise it; 0 = its cards fill the cap and nothing of Prime Brains is sent.
  const maxRules = opts.maxRules === 1 ? Math.min(1, envMax) : envMax;
  if (opts.maxRules === 0) return none("cap_used_by_design_cards");
  // Guards from server state: the stage runs inside an owner-requested ad job (checked by the pipeline before this
  // call); nothing is blocked at this step; the work is the owner's own marketing material, not a message to a
  // customer (publishing or sending it stays behind the owner's approval and its own checks).
  const sel = selectGuidance({ mode: "apply", locale, task: route, policyChecked: true, blocked: false, salesSuppressed: false, maxRules });
  const loc = locale as GuidanceLocale;
  const questions = sel.ids.length > 0 && STAGE_MAP[stage].questions(state) && process.env.PROFESSIONAL_GUIDANCE_STUDIO_QUESTIONS !== "off";
  const parts: string[] = [];
  if (sel.text) {
    // The blind viewer gets the package's review rule alone (no preamble, no brief, no header).
    if (stage === "critic_blind") parts.push(sel.text);
    else parts.push(`${ADVICE_HEAD[loc]}\n${sel.text}`);
  }
  if (questions) parts.push(`${QUESTIONS_HEAD[loc]}\n${NINE_QUESTIONS[loc].map((q) => `- ${q}`).join("\n")}\n${FREEDOM[loc]}`);
  const text = parts.join("\n\n");
  const out: StudioSelection = { stage, mode, route, ids: sel.ids, questions, version: sel.version, reason: sel.reason, text, chars: text.length };
  const { text: _omit, ...row } = out;
  TRACE.push({ ...row, at: Date.now(), ws, locale, estTokens: estTokens(text.length) });
  if (TRACE.length > 200) TRACE.splice(0, TRACE.length - 200);
  return out;
}

/**
 * The advice for a stage's prompt: "" when off or shadow (and when nothing fits), so a prompt built as
 * [...parts, studioAdvice(...)].filter(Boolean) is byte-identical to before.
 */
export function studioAdvice(ws: string, stage: StudioStage, state: StageState = {}, opts: { maxRules?: number } = {}): string {
  if (studioMode(ws, stage, state) === "off") return "";
  const s = selectForStage(ws, stage, state, opts);
  return s.mode === "apply" ? s.text : "";
}

/** For a prompt built as one string: the same prompt when there is no advice. */
export function withStudioAdvice(ws: string, stage: StudioStage, prompt: string, state: StageState = {}): string {
  const a = studioAdvice(ws, stage, state);
  return a ? `${prompt}\n\n${a}` : prompt;
}

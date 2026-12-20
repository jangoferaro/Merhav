import { createHash } from "node:crypto";
import METHODS from "./refs/lab/methods.json";
import DEVICES from "./refs/lab/devices.json";
import HOOKS from "./refs/lab/hooks.json";
import CRITIQUE from "./refs/lab/critique.json";
import SOURCES from "./refs/lab/sources.json";
import METHODS_IT from "./refs/lab-it/methods.json";
import DEVICES_IT from "./refs/lab-it/devices.json";
import CRITIQUE_IT from "./refs/lab-it/critique.json";
import { itStem } from "../../profession/design/ita";

/**
 * The studio's handbook (phase 2): 50 methods for cracking a brief, 200 devices in 20 families,
 * 100 opening patterns (picture, sound, speech, text), 10 critique questions and 100 more places to
 * study. For each brief a few are drawn by word overlap with variety across families, plus one jump
 * from a distant field. Only the questions, actions and open patterns go to the strategist: the solved
 * examples stay out, so the ideas are not anchored to them. Thinking material, never a template.
 */

type Row = Record<string, string> & { id: string };
const methods = METHODS as Row[];
const devices = DEVICES as Row[];
const hooks = HOOKS as Row[];
export const critique = CRITIQUE as { id: string; name: string; question: string; fix: string }[];
export const labSources = SOURCES as { id: string; name: string; url: string; area: string; question: string; access: string; evidence: string }[];

const STOP = new Set(["עם", "בלי", "של", "את", "הוא", "היא", "הם", "על", "אתם", "איך", "מה", "כל", "זה", "גם", "או", "רק", "אחד", "אחת", "שלו", "כדי", "the", "and", "for", "that"]);
export const words = (s: string) => new Set((s.toLocaleLowerCase().match(/[א-תa-z0-9]+/g) ?? []).filter((w) => w.length > 1 && !STOP.has(w)));

const hash = (s: string) => createHash("sha256").update(s).digest("hex");

/** `n` rows, best match first, one per `axis` (family, mode or area); with `far`, plus one from a field the brief never mentions. */
function pick(pool: Row[], n: number, axis: string, seed: string, terms: Set<string>, context: Set<string>, far = false, tok: (s: string) => Set<string> = words) {
  const points = (r: Row) => {
    const t = tok(Object.entries(r).filter(([k, v]) => typeof v === "string" && k !== "id" && k !== "url").map(([, v]) => v).join(" "));
    let p = 0;
    for (const w of t) p += terms.has(w) ? 4 : context.has(w) ? 1 : 0;
    return p;
  };
  const scored = pool.map((r) => ({ r, p: points(r), h: hash(seed + r.id) })).sort((a, b) => b.p - a.p || (a.h < b.h ? -1 : 1));
  let extra: Row | null = null;
  if (far) {
    const outside = scored.filter((x) => x.p === 0).map((x) => x.r);
    extra = (outside.length ? outside : pool).reduce((a, b) => (hash("cross" + seed + b.id) < hash("cross" + seed + a.id) ? b : a));
  }
  const used = new Set(extra ? [extra[axis]] : []);
  const out: Row[] = [];
  for (const { r } of scored) {
    if (used.has(r[axis])) continue;
    out.push(r);
    used.add(r[axis]);
    if (out.length === n) break;
  }
  return { picked: out, far: extra };
}

/** locale: set only by the Italian handbook (labDrawIt); the Hebrew draw has no such key, as before. */
export type LabDraw = { questions: string[]; actions: string[]; hooks: string[]; crossField: string[]; ids: string[]; locale?: "it" };

/** The thinking material for one brief (`edition` changes the draw between near-equal choices and the far jump). */
export function labDraw(id: string, brief: string, tags: string[], edition = 1): LabDraw {
  const terms = words(tags.join(" "));
  const context = new Set([...words(brief)].filter((w) => !terms.has(w)));
  const seed = `${id}|${edition}|`;
  const m = pick(methods, 2, "family", seed, terms, context);
  const d = pick(devices, 3, "family", seed, terms, context, true);
  const h = pick(hooks, 4, "mode", seed, terms, context);
  const s = pick(labSources as unknown as Row[], 2, "area", seed, terms, context, true);
  const ds = [...d.picked, d.far!];
  const ss = [...s.picked, s.far!];
  return {
    questions: m.picked.map((r) => r.question),
    actions: ds.map((r) => r.action),
    hooks: h.picked.map((r) => r.template),
    crossField: ss.map((r) => r.question),
    ids: [...m.picked, ...ds, ...h.picked, ...ss].map((r) => r.id),
  };
}

/** The draw as prompt text for the strategist, with the critique questions to test the ideas against. */
export function labText(d: LabDraw) {
  return [
    `Questions to crack it: ${d.questions.join(" / ")}`,
    `Devices (the last one from far away: move only its principle): ${d.actions.join(" / ")}`,
    // The Italian handbook has no opening patterns and no study sites (refs/lab-it): those lines are left out there.
    d.locale === "it" && !d.hooks.length ? "" : `Opening patterns (fill the brackets from this business's real world): ${d.hooks.join(" / ")}`,
    d.locale === "it" && !d.crossField.length ? "" : `Questions from other fields: ${d.crossField.join(" / ")}`,
    `Before choosing, test each idea: ${(d.locale === "it" ? critiqueIt : critique).map((c) => c.question).join(" / ")}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/* ---------------- STUDIO_LAB_IT: the Italian handbook for Italian briefs (round 2, task C) ---------------- */

/**
 * The Italian handbook (refs/lab-it: the same 50 methods, 200 devices and 10 critique questions as the Hebrew one,
 * item for item by id, written for Italy; no opening patterns and no study sites exist in Italian). Used only by
 * crackBrief behind STUDIO_LAB_IT (default off), for a business in the Italian market. Nothing Hebrew is read.
 */
const methodsIt = METHODS_IT as Row[];
const devicesIt = DEVICES_IT as Row[];
export const critiqueIt = CRITIQUE_IT as { id: string; name: string; question: string; fix: string }[];

/** Italian function words (articles, prepositions and their contractions, pronouns, common verbs) that say nothing about a brief. */
const STOP_IT = new Set(
  "il lo la le gli i un una uno l dell nell all dall sull coll quell c m t s v n di del della dello dei degli delle d da dal dalla dallo dai dagli dalle a al alla allo ai agli alle in nel nella nello nei negli nelle con col su sul sulla sullo sui sugli sulle per tra fra che chi cui e ed o od ma se non più meno anche come già ancora poi qui lì là ci ne si mi ti vi lo li noi voi lui lei loro mio mia tuo tua suo sua nostro vostro questo questa questi queste quello quella quelli quelle ogni tutto tutta tutti tutte solo molto poco cosa è sono era essere ha hanno avere fa fare dove quando perché quale quali senza dopo prima sempre mai the and for that".split(" ")
);
/** Italian words of a text, accented letters kept (città, più, perché, caffè), split at apostrophes (l’idea, dell'attività). */
export const wordsIt = (s: string): string[] => (s.normalize("NFC").toLocaleLowerCase("it").match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !STOP_IT.has(w));
/** The same words as stems, so singular and plural, masculine and feminine meet (piumone / piumoni, corso / corsi). */
export const stemsIt = (s: string) => new Set(wordsIt(s).map(itStem));

/**
 * The Italian draw for one brief: two methods and three devices by relevance to the brief (its topic and services
 * weigh most, the business's description less), one per family, plus one device from a field the brief never touches.
 * The seed (`id|edition`) only orders items that are equally relevant, and picks the far device among the
 * irrelevant ones: variety, never in place of relevance.
 */
export function labDrawIt(id: string, brief: string, tags: string[], edition = 1): LabDraw {
  const terms = stemsIt(tags.join(" "));
  const context = new Set([...stemsIt(brief)].filter((w) => !terms.has(w)));
  const seed = `${id}|${edition}|`;
  const m = pick(methodsIt, 2, "family", seed, terms, context, false, stemsIt);
  const d = pick(devicesIt, 3, "family", seed, terms, context, true, stemsIt);
  const ds = [...d.picked, d.far!];
  return { questions: m.picked.map((r) => r.question), actions: ds.map((r) => r.action), hooks: [], crossField: [], ids: [...m.picked, ...ds].map((r) => r.id), locale: "it" };
}

/** How relevant one Italian handbook item is to a brief (the score the draw sorts by); for tests and the report. */
export function labScoreIt(itemId: string, brief: string, tags: string[]): number {
  const terms = stemsIt(tags.join(" "));
  const context = new Set([...stemsIt(brief)].filter((w) => !terms.has(w)));
  const r = [...methodsIt, ...devicesIt].find((x) => x.id === itemId);
  if (!r) return 0;
  let p = 0;
  for (const w of stemsIt(Object.entries(r).filter(([k, v]) => typeof v === "string" && k !== "id" && k !== "url").map(([, v]) => v).join(" "))) p += terms.has(w) ? 4 : context.has(w) ? 1 : 0;
  return p;
}

/** Words a lazy ad leans on, promises it cannot keep, cheap hooks, and generative video: for a second look. */
const PATTERNS: [RegExp, string][] = [
  [/פורצ[תוי]? דרך|משנה את (?:כללי )?המשחק|העתיד כבר כאן|הדור הבא|הגיע הזמן ל|מהפכני|ברמה אחרת|מושלם|ללא פשרות|חוויה בלתי נשכחת|game.chang|next level|revolutionary|unlock the/i, "replace the adjective or slogan with a detail you can see"],
  [/מספר אחת|הכי טוב|מוביל בישראל|תמיד|מובטח|תוך שניות|24\/7|\d+\s*%|guarantee|number one/i, "a claim that needs proof in the brief; remove it if there is none"],
  [/עצרו הכול|חכו לסוף|לא תאמינו|מה שאף אחד לא מספר|wait for it|stop scrolling/i, "open with an act that raises a question specific to the business"],
  [/runway|text.to.video|image.to.video|sora|veo\s*[23]|kling|מחולל וידאו|וידאו גנרטיבי/i, "production must be local, without a video model"],
];
export function lint(text: string) {
  const flags: { phrase: string; check: string }[] = [];
  for (const [re, check] of PATTERNS) {
    const m = re.exec(text);
    if (m) flags.push({ phrase: m[0], check });
  }
  return flags;
}

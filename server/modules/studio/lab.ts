import { createHash } from "node:crypto";
import METHODS from "./refs/lab/methods.json";
import DEVICES from "./refs/lab/devices.json";
import HOOKS from "./refs/lab/hooks.json";
import CRITIQUE from "./refs/lab/critique.json";
import SOURCES from "./refs/lab/sources.json";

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
function pick(pool: Row[], n: number, axis: string, seed: string, terms: Set<string>, context: Set<string>, far = false) {
  const points = (r: Row) => {
    const t = words(Object.entries(r).filter(([k, v]) => typeof v === "string" && k !== "id" && k !== "url").map(([, v]) => v).join(" "));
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

export type LabDraw = { questions: string[]; actions: string[]; hooks: string[]; crossField: string[]; ids: string[] };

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
    `Opening patterns (fill the brackets from this business's real world): ${d.hooks.join(" / ")}`,
    `Questions from other fields: ${d.crossField.join(" / ")}`,
    `Before choosing, test each idea: ${critique.map((c) => c.question).join(" / ")}`,
  ].join("\n");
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

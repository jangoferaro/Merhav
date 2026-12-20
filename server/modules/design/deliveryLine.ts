/**
 * V2 run 3 (final round): the line under the owner's answer that says, from the records, what this turn delivered.
 *
 * Seen in run 3: the designer rendered an updated post and a story, the job was never opened, nothing was
 * delivered, and her answer said the work was done. The model's words stay as they are; this line is written by
 * code from ad_jobs and productions, so a piece is never "ready" or "updated" in the owner's eyes unless a job
 * delivered it. No line when the turn made no design work.
 *
 * Close-out (final acceptance, he r-11877e51 and it r-ab7d22c9, turn 2: "fix the price in the post and make a story"):
 * per format, what was ASKED (the formats of the jobs opened in this turn and the formats the owner's own words name),
 * what was made, what was delivered and in which state, and what is missing. A story asked and never made was not
 * named at all before. When the turn stopped (step cap, cut, money), the same records give the owner the whole
 * summary and what they can do now, instead of "I stopped before I could sum up" (no model call).
 */
import fs from "node:fs";
import { db } from "../../db";
import { workspaceLocale } from "../../locale";
import { getMedia, mediaPath } from "../studio";
import { pieceDoc } from "./pieceDoc";
import { pricesIn } from "../../precedence";
import { creativeFreedom } from "../../profession/creative/switches";

const NAMES: Record<string, Record<string, string>> = {
  he: { post: "פוסט ריבועי", portrait: "פוסט לפיד (4:5)", story: "סטורי (9:16)", reel_frame: "פריים לריל (9:16)" },
  it: { post: "post quadrato", portrait: "post per il feed (4:5)", story: "storia (9:16)", reel_frame: "fotogramma per reel (9:16)" },
};
/** Italian agrees with the noun (la storia, il post); Hebrew's four names are all masculine. */
const FEM: Record<string, boolean> = { story: true };
export type Stop = "cap" | "cut" | "budget" | "error";
const WORDS = {
  he: {
    head: "סטטוס מהמערכת:",
    ready: (_f: string) => "נמסר לאישורך",
    draft: (_f: string) => "נמסר כטיוטה, עוד לא מוכן לפרסום",
    none: "לא נמסר",
    notDelivered: (n: number) => (n === 1 ? "נוצרה גרסה שלא נמסרה" : `נוצרו ${n} גרסאות שלא נמסרו`),
    nothing: "שום עבודה לא נמסרה בהודעה הזו.",
    asked: (_f: string) => "התבקש",
    notMade: (_f: string) => "לא נוצר, לא נמסר",
    stopped: {
      cap: "עצרתי באמצע, לפני שסיכמתי במילים שלי (ההודעה הגיעה למספר הצעדים המרבי). זה הסיכום מהרישומים של המערכת:",
      cut: "התשובה נקטעה לפני שהפעולה האחרונה רצה, והיא לא בוצעה. זה הסיכום מהרישומים של המערכת:",
      budget: "עצרתי כאן: הכסף שהוקצב לעבודה הזאת לא מספיק לצעד נוסף. זה הסיכום מהרישומים של המערכת:",
      error: "עצרתי כאן: שלב בעבודה נכשל בגלל תקלה טכנית, והעבודה נעצרה. זה הסיכום מהרישומים של המערכת:",
    },
    file: (size: string) => `הקובץ${size ? ` (${size})` : ""} נמצא בסטודיו.`,
    noFile: "הקובץ עוד לא זמין לך בסטודיו.",
    fixes: (n: number) => (n === 1 ? "המבקר ביקש תיקון אחד לפני שהוא מוכן." : `המבקר ביקש ${n} תיקונים לפני שהוא מוכן.`),
    critiqued: { ready_for_owner: "הגרסה עברה ביקורת ונמצאה מוכנה", fix_first: "הביקורת ביקשה תיקונים", rethink: "הביקורת ביקשה לחשוב מחדש על הרעיון", not_critiqued: "הגרסה לא עברה ביקורת" } as Record<string, string>,
    now: "מה אפשר לעשות עכשיו:",
    finish: (list: string) => `לכתוב "המשך" כדי שאשלים את מה שחסר: ${list}.`,
    drafts: "לפתוח את הטיוטות בלוח הבקרה ולאשר, לדחות או לבקש תיקון. שום דבר לא פורסם.",
    approve: "לעבור על מה שנמסר לאישורך ולאשר או לבקש שינוי. שום דבר לא פורסם.",
    again: 'לכתוב "המשך" כדי שאמשיך מהמקום שבו עצרתי.',
    changed: (f: string) => `מה השתנה ב${f} מהגרסה הקודמת:`,
    price: (a: string, b: string) => `המחיר: ${b} במקום ${a}`,
    text: (a: string, b: string) => `"${b}" במקום "${a}"`,
    added: (t: string) => `נוסף "${t}"`,
    removed: (t: string) => `הוסר "${t}"`,
    look: (t: string) => `שינוי בעיצוב של "${t}"`,
    shapes: (n: number) => (n === 1 ? "שינוי באלמנט עיצובי אחד" : `שינויים ב-${n} אלמנטים עיצוביים`),
    more: (n: number) => (n === 1 ? "ועוד שינוי קטן אחד" : `ועוד ${n} שינויים קטנים`),
  },
  it: {
    head: "Stato dal sistema:",
    // spot2-1: the word agrees with the noun ("la storia ... consegnata"), as asked/notMade already did.
    ready: (f: string) => (FEM[f] ? "consegnata per la tua approvazione" : "consegnato per la tua approvazione"),
    draft: (f: string) => (FEM[f] ? "consegnata come bozza, non ancora pronta da pubblicare" : "consegnato come bozza, non ancora pronto da pubblicare"),
    none: "non consegnato",
    notDelivered: (n: number) => (n === 1 ? "una versione creata ma non consegnata" : `${n} versioni create ma non consegnate`),
    nothing: "Nessun lavoro è stato consegnato in questo messaggio.",
    asked: (f: string) => (FEM[f] ? "richiesta" : "richiesto"),
    notMade: (f: string) => (FEM[f] ? "non creata, non consegnata" : "non creato, non consegnato"),
    stopped: {
      cap: "Il lavoro si è fermato a metà, prima del riepilogo a parole (il messaggio ha raggiunto il numero massimo di passi). Ecco il riepilogo dai registri del sistema:",
      cut: "La risposta si è interrotta prima che l'ultima azione partisse, e l'azione non è stata eseguita. Ecco il riepilogo dai registri del sistema:",
      budget: "Il lavoro si è fermato qui: il budget di questo lavoro non basta per un altro passo. Ecco il riepilogo dai registri del sistema:",
      error: "Il lavoro si è fermato qui: un passaggio non è riuscito per un problema tecnico. Ecco il riepilogo dai registri del sistema:",
    },
    file: (size: string) => `Il file${size ? ` (${size})` : ""} è nello Studio.`,
    noFile: "Il file non è ancora disponibile nello Studio.",
    fixes: (n: number) => (n === 1 ? "Il revisore ha chiesto una correzione prima che sia pronto." : `Il revisore ha chiesto ${n} correzioni prima che sia pronto.`),
    critiqued: { ready_for_owner: "la versione ha superato la revisione ed è risultata pronta", fix_first: "la revisione ha chiesto delle correzioni", rethink: "la revisione ha chiesto di ripensare l'idea", not_critiqued: "la versione non è stata revisionata" } as Record<string, string>,
    now: "Cosa puoi fare ora:",
    finish: (list: string) => `scrivere "continua" per completare ciò che manca: ${list}.`,
    drafts: "aprire le bozze nella dashboard e approvarle, rifiutarle o chiedere una modifica. Niente è stato pubblicato.",
    approve: "guardare quanto consegnato per la tua approvazione e approvarlo o chiedere una modifica. Niente è stato pubblicato.",
    again: 'scrivere "continua" per riprendere da dove il lavoro si è fermato.',
    changed: (f: string) => `Cosa è cambiato nel ${f} rispetto alla versione precedente:`,
    price: (a: string, b: string) => `il prezzo: ${b} invece di ${a}`,
    text: (a: string, b: string) => `"${b}" invece di "${a}"`,
    added: (t: string) => `aggiunto "${t}"`,
    removed: (t: string) => `tolto "${t}"`,
    look: (t: string) => `cambiato l'aspetto di "${t}"`,
    shapes: (n: number) => (n === 1 ? "una modifica a un elemento grafico" : `modifiche a ${n} elementi grafici`),
    more: (n: number) => (n === 1 ? "e un'altra piccola modifica" : `e altre ${n} piccole modifiche`),
  },
};

/**
 * Alon/Luca round 3 (external Italian review, section F; CREATIVE_FREEDOM only, so the baseline stays as it was): two
 * clear errors in what the Italian owner reads. "Stato dal sistema" (the preposition) is "Aggiornamento dal sistema";
 * "revisionata" (a formal inspection, a car's service) is "controllata". Previous texts: WORDS.it above, and
 * /home/user/alon-luca-work/round3/CHANGELOG.md.
 */
const IT_FREE = { head: "Aggiornamento dal sistema:", not_critiqued: "questa versione non è ancora stata controllata" } as const;
function wordsFor(loc: "he" | "it"): (typeof WORDS)["he" | "it"] {
  const w = WORDS[loc];
  if (loc !== "it" || !creativeFreedom()) return w;
  return { ...w, head: IT_FREE.head, critiqued: { ...w.critiqued, not_critiqued: IT_FREE.not_critiqued } };
}

type Job = { id: string; status: string; selected: string; pieces: string; delivery: string };

/**
 * The formats the owner's own words name (never a model's): a story, a reel, a feed post. "feed" is the post format
 * the turn's work used for the feed (portrait or square), else the feed's default (portrait, 4:5).
 */
const ASKED: [RegExp, "story" | "reel" | "feed"][] = [
  [/סטורי|סטוריז|\bstor(?:y|ies|ia|ie)\b/i, "story"],
  [/ריל|\breels?\b/i, "reel"],
  [/פוסט|\bpost\b|\bfeed\b/i, "feed"],
];
export function askedFormats(ownerText: string, feedFormats: string[]): string[] {
  const out: string[] = [];
  for (const [re, kind] of ASKED) {
    if (!re.test(ownerText)) continue;
    if (kind === "story") out.push("story");
    else if (kind === "reel") out.push("reel_frame");
    else out.push(...(feedFormats.length ? feedFormats : ["portrait"]));
  }
  return [...new Set(out)];
}

/* ------------------------------------------------------------------ what changed from the previous delivered piece */
type AnyLayer = { id?: string; kind?: string; text?: unknown; runs?: { text?: string }[]; children?: AnyLayer[]; [k: string]: unknown };
const layersOf = (doc: Record<string, unknown> | undefined): Map<string, AnyLayer> => {
  const out = new Map<string, AnyLayer>();
  const walk = (ls: unknown) => {
    if (!Array.isArray(ls)) return;
    for (const l of ls as AnyLayer[]) {
      if (!l || typeof l !== "object" || typeof l.id !== "string") continue;
      out.set(l.id, l);
      if (l.kind === "group") walk(l.children);
    }
  };
  walk(doc?.layers);
  return out;
};
const textOf = (l: AnyLayer) => (typeof l.text === "string" ? l.text : Array.isArray(l.runs) ? l.runs.map((r) => r?.text ?? "").join("") : "").replace(/\s+/g, " ").trim();
const short = (t: string) => (t.length > 40 ? `${t.slice(0, 38)}…` : t);
/** Everything about a layer but its id and text (where it is, its size, type, colour, effects): canonical JSON. */
const lookOf = (l: AnyLayer) => {
  const { id: _i, text: _t, runs, children: _c, ...rest } = l;
  const r = Array.isArray(runs) ? runs.map(({ text: _x, ...o }) => o) : undefined;
  const sort = (v: unknown): unknown => (Array.isArray(v) ? v.map(sort) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sort((v as Record<string, unknown>)[k])])) : v);
  return JSON.stringify(sort({ ...rest, runs: r }));
};
export type PieceChanges = { priceOnly: boolean; prices: [string, string][]; items: string[] };
/**
 * The measured difference between two layer documents of the same piece in the same format (the earlier delivered one
 * and the new one): price changes, other text changes, layers added or removed, and layers whose look changed.
 * `priceOnly` is true only when nothing but prices changed.
 */
const MAX_ITEMS = 5;

export function changesOf(prev: Record<string, unknown>, next: Record<string, unknown>, loc: "he" | "it"): PieceChanges {
  const w = wordsFor(loc);
  const a = layersOf(prev);
  const b = layersOf(next);
  const prices: [string, string][] = [];
  const items: string[] = [];
  let shapes = 0;
  const label = (l: AnyLayer) => textOf(l);
  for (const [id, nl] of b) {
    const ol = a.get(id);
    if (!ol) {
      if (label(nl)) items.push(w.added(short(label(nl))));
      else shapes++;
      continue;
    }
    const [ot, nt] = [textOf(ol), textOf(nl)];
    if (ot !== nt) {
      const strip = (t: string) => t.replace(/[₪€$]\s?\d[\d.,]*|\d[\d.,]*\s?(?:[₪€$]|ש"ח|ש״ח)/g, "#");
      const [op, np] = [pricesIn(ot), pricesIn(nt)];
      if (op.length && np.length && strip(ot) === strip(nt)) {
        const cur = /€/.test(nt) ? "€" : "₪";
        const fmt = (n: number) => (cur === "€" ? `${n} €` : `₪${n}`);
        prices.push([op.map(fmt).join(", "), np.map(fmt).join(", ")]);
      } else items.push(w.text(short(ot), short(nt)));
    }
    // A text that changed is named once (its new words), not again for its look.
    if (ot === nt && lookOf(ol) !== lookOf(nl)) {
      if (nt) items.push(w.look(short(nt)));
      else shapes++;
    }
  }
  for (const [id, ol] of a) {
    if (b.has(id)) continue;
    if (label(ol)) items.push(w.removed(short(label(ol))));
    else shapes++;
  }
  if (shapes) items.push(w.shapes(shapes));
  if (JSON.stringify(prev.background ?? null) !== JSON.stringify(next.background ?? null)) items.push(w.shapes(1));
  // The owner reads a few lines, not an inventory: the price first, then at most MAX_ITEMS changes, the rest counted.
  const all = [...prices.map(([x, y]) => w.price(x, y)), ...items];
  const shown = all.length > MAX_ITEMS ? [...all.slice(0, MAX_ITEMS - 1), w.more(all.length - (MAX_ITEMS - 1))] : all;
  return { priceOnly: prices.length > 0 && items.length === 0, prices, items: shown };
}

/** The delivered pieces of this turn compared with the previous delivered piece of the same format (an update). */
export function turnChanges(ws: string, since: number): { format: string; changes: PieceChanges }[] {
  const has = db().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ad_jobs'").get();
  if (!has) return [];
  const loc = workspaceLocale(ws) === "it" ? "it" : "he";
  const all = db().prepare("SELECT id, status, selected, delivery, created_at, updated_at FROM ad_jobs WHERE workspace_id = ? AND selected != '' ORDER BY created_at, rowid").all(ws) as { id: string; status: string; selected: string; delivery: string; created_at: number; updated_at: number }[];
  const fmt = (j: { delivery: string }) => (JSON.parse(j.delivery || "{}") as { format?: string }).format ?? "";
  const out: { format: string; changes: PieceChanges }[] = [];
  for (const [i, j] of all.entries()) {
    if (j.updated_at < since || (j.status !== "ready" && j.status !== "not_ready")) continue;
    const prev = all.slice(0, i).reverse().find((p) => p.created_at < since && fmt(p) === fmt(j) && p.selected !== j.selected);
    if (!prev) continue;
    try {
      const [a, b] = [pieceDoc(ws, prev.selected), pieceDoc(ws, j.selected)];
      if (a && b) out.push({ format: fmt(j), changes: changesOf(a.doc, b.doc, loc) });
    } catch {
      /* no layer documents kept in this database */
    }
  }
  return out;
}

/**
 * Spot2-1: what this turn's work is for the owner, per format, with four states kept apart (never one word for all):
 *   made        pieces rendered in this turn in that format;
 *   critique    the art critique of the piece that counts (the delivered one, else the newest made): its verdict, or
 *               not critiqued;
 *   delivered   a job of the turn finished on a piece of that format (internally: ready, or a draft that is not ready);
 *   accessible  the delivered piece's file is there for the owner (its picture is one of this business's pictures, in
 *               the Studio, and the file exists): only then is the owner told where it is.
 * A piece made and critiqued but not delivered is never called delivered; a delivered piece whose file is missing is
 * never called available.
 */
export type FormatState = {
  format: string;
  asked: boolean;
  made: number;
  critique: "ready_for_owner" | "fix_first" | "rethink" | "not_critiqued" | null;
  fixes: number;
  delivered: "ready" | "draft" | null;
  accessible: { mediaId: string; size: string } | null;
};

const verdictOf = (ws: string, mediaId: string): { verdict: FormatState["critique"]; fixes: number } => {
  if (!mediaId) return { verdict: null, fixes: 0 };
  const r = db().prepare("SELECT judgement FROM design_critiques WHERE workspace_id = ? AND media_id = ? AND judgement IS NOT NULL ORDER BY round DESC, created_at DESC LIMIT 1").get(ws, mediaId) as { judgement: string } | undefined;
  if (!r) return { verdict: "not_critiqued", fixes: 0 };
  try {
    const j = JSON.parse(r.judgement) as { verdict?: string; topFixes?: string[] };
    const v = j.verdict === "ready_for_owner" || j.verdict === "fix_first" || j.verdict === "rethink" ? j.verdict : "not_critiqued";
    return { verdict: v, fixes: j.topFixes?.length ?? 0 };
  } catch {
    return { verdict: "not_critiqued", fixes: 0 };
  }
};
const mediaOf = (ws: string, productionId: string): string => {
  const p = db().prepare("SELECT media FROM productions WHERE workspace_id = ? AND id = ?").get(ws, productionId) as { media: string | null } | undefined;
  try {
    return (JSON.parse(p?.media || "[]") as string[])[0] ?? "";
  } catch {
    return "";
  }
};
const fileThere = (ws: string, mediaId: string): boolean => {
  if (!mediaId) return false;
  try {
    const m = getMedia(ws, mediaId);
    return !!m && fs.existsSync(mediaPath(m));
  } catch {
    return false;
  }
};

/** The states of this turn's work per format (see FormatState), and the facts deliveryLine writes from. */
export function turnPieces(ws: string, since: number, ownerText = "") {
  const has = db().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ad_jobs'").get();
  const made = db().prepare("SELECT id, format FROM productions WHERE workspace_id = ? AND created_at >= ? ORDER BY created_at, rowid").all(ws, since) as { id: string; format: string }[];
  // Jobs worked on in this turn: opened in it, or still open or delivered in it (an owner's decision on an earlier job,
  // which also updates it, is not design work of this turn).
  const jobs = has ? (db().prepare("SELECT id, status, selected, pieces, delivery, created_at FROM ad_jobs WHERE workspace_id = ? AND updated_at >= ? ORDER BY created_at, rowid").all(ws, since) as (Job & { created_at: number })[]).filter((j) => j.created_at >= since || ["open", "ready", "not_ready"].includes(j.status)) : [];
  const fmtOf = (j: Job) => (JSON.parse(j.delivery || "{}") as { format?: string }).format ?? "";
  const sizeOf = (j: Job) => {
    const d = JSON.parse(j.delivery || "{}") as { width?: number; height?: number };
    return d.width && d.height ? `${d.width}x${d.height}` : "";
  };
  const formatOf = (p: { id: string; format: string }) => {
    try {
      return pieceDoc(ws, p.id)?.format || p.format;
    } catch {
      return p.format; // no layer documents kept in this database: the studio's own format
    }
  };
  const delivered = jobs.filter((j) => j.selected && (j.status === "ready" || j.status === "not_ready"));
  const deliveredIds = new Set(delivered.map((j) => j.selected));
  // Earlier rounds of a delivered piece are not counted as left over: they are its versions.
  const inDelivered = new Set(delivered.flatMap((j) => JSON.parse(j.pieces || "[]") as string[]));
  const left = made.filter((p) => !deliveredIds.has(p.id) && !inDelivered.has(p.id));
  const feed = [...new Set([...jobs.map(fmtOf), ...made.map(formatOf)].filter((f) => f === "post" || f === "portrait"))];
  const asked = new Set([...jobs.map(fmtOf).filter(Boolean), ...askedFormats(ownerText, feed)]);
  const deliveredStates = delivered.map((j) => {
    const media = mediaOf(ws, j.selected);
    const c = verdictOf(ws, media);
    const state: FormatState = {
      format: fmtOf(j),
      asked: asked.has(fmtOf(j)),
      made: made.filter((p) => formatOf(p) === fmtOf(j)).length,
      critique: c.verdict,
      fixes: c.fixes,
      delivered: j.status === "ready" ? "ready" : "draft",
      accessible: fileThere(ws, media) ? { mediaId: media, size: sizeOf(j) } : null,
    };
    return state;
  });
  const leftByFormat = new Map<string, { id: string; format: string }[]>();
  for (const p of left) leftByFormat.set(formatOf(p), [...(leftByFormat.get(formatOf(p)) ?? []), p]);
  const deliveredFormats = new Set(deliveredStates.map((d) => d.format));
  const leftStates: FormatState[] = [...leftByFormat].map(([f, ps]) => {
    const c = verdictOf(ws, mediaOf(ws, ps.at(-1)!.id));
    return { format: f, asked: asked.has(f), made: ps.length, critique: c.verdict, fixes: c.fixes, delivered: null, accessible: null };
  });
  const missing = [...asked].filter((f) => !deliveredFormats.has(f));
  const notMade: FormatState[] = missing.filter((f) => !leftByFormat.has(f)).map((f) => ({ format: f, asked: true, made: 0, critique: null, fixes: 0, delivered: null, accessible: null }));
  return { any: made.length > 0 || jobs.length > 0, delivered: deliveredStates, left: leftStates, notMade, missing, deliveredFormats };
}

/**
 * The line for the work done since `since` (the turn's start), or "" when the turn made no design work.
 * `ownerText`: the owner's own words of this turn (the formats they asked for). `stopped`: the turn stopped before the
 * model summed up (step cap, cut, money, an error); the line then opens with why, and ends with what the owner can do.
 */
export function deliveryLine(ws: string, since: number, opts: { ownerText?: string; stopped?: Stop } = {}): string {
  const t = turnPieces(ws, since, opts.ownerText ?? "");
  if (!t.any) return "";
  const loc = workspaceLocale(ws) === "it" ? "it" : "he";
  const w = wordsFor(loc);
  const name = (f: string) => NAMES[loc][f] ?? f;
  const lines: string[] = [];
  let drafts = 0;
  let ready = 0;
  for (const d of t.delivered) {
    if (d.delivered === "ready") ready++;
    else drafts++;
    // Spot2-1: a delivered piece is shown with where its file is (or that it is not there yet): ready and accessible
    // pieces reach the owner even when another piece of the same request was not delivered.
    const file = d.accessible ? w.file(d.accessible.size) : w.noFile;
    const fixes = d.delivered === "draft" && d.fixes ? ` ${w.fixes(d.fixes)}` : "";
    lines.push(`- ${name(d.format)}: ${d.delivered === "ready" ? w.ready(d.format) : w.draft(d.format)}. ${file}${fixes}`);
  }
  // Pieces made in this turn that no job delivered: made (and critiqued, or not) is never called delivered.
  for (const l of t.left) {
    const crit = l.critique ? ` (${w.critiqued[l.critique]})` : "";
    if (l.asked && !t.deliveredFormats.has(l.format)) lines.push(`- ${name(l.format)}: ${w.asked(l.format)}, ${w.notDelivered(l.made)}${crit}.`);
    else lines.push(`- ${name(l.format)}: ${w.none} (${w.notDelivered(l.made)})${crit}.`);
  }
  for (const n of t.notMade) lines.push(`- ${name(n.format)}: ${w.asked(n.format)}, ${w.notMade(n.format)}.`);
  if (!t.delivered.length) lines.push(w.nothing);
  // Spot-1: an update of a delivered piece says what really changed (measured on the two layer documents), so the
  // owner is never told "only the price changed" about a piece whose design changed too.
  const changed = turnChanges(ws, since)
    .filter((c) => c.changes.items.length)
    .map((c) => `${w.changed(name(c.format))} ${c.changes.items.join("; ")}.`);
  const body = [`${w.head}\n${lines.join("\n")}`, ...changed].join("\n");
  const missing = t.missing;
  // Spot-1: what is missing comes with what the owner can do now (nothing is retried on its own).
  if (!opts.stopped) return missing.length ? `${body}\n${w.now}\n- ${w.finish(missing.map(name).join(", "))}` : body;
  const now: string[] = [];
  if (missing.length) now.push(w.finish(missing.map(name).join(", ")));
  if (drafts) now.push(w.drafts);
  else if (ready) now.push(w.approve);
  if (!now.length) now.push(w.again);
  return `${w.stopped[opts.stopped]}\n${body}\n${w.now}\n${now.map((x) => `- ${x}`).join("\n")}`;
}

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
import { db } from "../../db";
import { workspaceLocale } from "../../locale";
import { pieceDoc } from "./pieceDoc";
import { pricesIn } from "../../precedence";

const NAMES: Record<string, Record<string, string>> = {
  he: { post: "פוסט ריבועי", portrait: "פוסט לפיד (4:5)", story: "סטורי (9:16)", reel_frame: "פריים לריל (9:16)" },
  it: { post: "post quadrato", portrait: "post per il feed (4:5)", story: "storia (9:16)", reel_frame: "fotogramma per reel (9:16)" },
};
/** Italian agrees with the noun (la storia, il post); Hebrew's four names are all masculine. */
const FEM: Record<string, boolean> = { story: true };
export type Stop = "cap" | "cut" | "budget";
const WORDS = {
  he: {
    head: "סטטוס מהמערכת:",
    ready: "נמסר לאישורך",
    draft: "נמסר כטיוטה, עוד לא מוכן לפרסום",
    none: "לא נמסר",
    notDelivered: (n: number) => (n === 1 ? "נוצרה גרסה שלא נמסרה" : `נוצרו ${n} גרסאות שלא נמסרו`),
    nothing: "שום עבודה לא נמסרה בהודעה הזו.",
    asked: (_f: string) => "התבקש",
    notMade: (_f: string) => "לא נוצר, לא נמסר",
    stopped: {
      cap: "עצרתי באמצע, לפני שסיכמתי במילים שלי (ההודעה הגיעה למספר הצעדים המרבי). זה הסיכום מהרישומים של המערכת:",
      cut: "התשובה נקטעה לפני שהפעולה האחרונה רצה, והיא לא בוצעה. זה הסיכום מהרישומים של המערכת:",
      budget: "עצרתי כאן: הכסף שהוקצב לעבודה הזאת לא מספיק לצעד נוסף. זה הסיכום מהרישומים של המערכת:",
    },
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
    ready: "consegnato per la tua approvazione",
    draft: "consegnato come bozza, non ancora pronto da pubblicare",
    none: "non consegnato",
    notDelivered: (n: number) => (n === 1 ? "una versione creata ma non consegnata" : `${n} versioni create ma non consegnate`),
    nothing: "Nessun lavoro è stato consegnato in questo messaggio.",
    asked: (f: string) => (FEM[f] ? "richiesta" : "richiesto"),
    notMade: (f: string) => (FEM[f] ? "non creata, non consegnata" : "non creato, non consegnato"),
    stopped: {
      cap: "Il lavoro si è fermato a metà, prima del riepilogo a parole (il messaggio ha raggiunto il numero massimo di passi). Ecco il riepilogo dai registri del sistema:",
      cut: "La risposta si è interrotta prima che l'ultima azione partisse, e l'azione non è stata eseguita. Ecco il riepilogo dai registri del sistema:",
      budget: "Il lavoro si è fermato qui: il budget di questo lavoro non basta per un altro passo. Ecco il riepilogo dai registri del sistema:",
    },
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
  const w = WORDS[loc];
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
 * The line for the work done since `since` (the turn's start), or "" when the turn made no design work.
 * `ownerText`: the owner's own words of this turn (the formats they asked for). `stopped`: the turn stopped before the
 * model summed up; the line then opens with why, and ends with what the owner can do now.
 */
export function deliveryLine(ws: string, since: number, opts: { ownerText?: string; stopped?: Stop } = {}): string {
  const has = db().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ad_jobs'").get();
  const made = db().prepare("SELECT id, format FROM productions WHERE workspace_id = ? AND created_at >= ? ORDER BY created_at, rowid").all(ws, since) as { id: string; format: string }[];
  // Jobs worked on in this turn: opened in it, or still open or delivered in it (an owner's decision on an earlier job,
  // which also updates it, is not design work of this turn).
  const jobs = has ? (db().prepare("SELECT id, status, selected, pieces, delivery, created_at FROM ad_jobs WHERE workspace_id = ? AND updated_at >= ? ORDER BY created_at, rowid").all(ws, since) as (Job & { created_at: number })[]).filter((j) => j.created_at >= since || ["open", "ready", "not_ready"].includes(j.status)) : [];
  if (!made.length && !jobs.length) return "";
  const loc = workspaceLocale(ws) === "it" ? "it" : "he";
  const w = WORDS[loc];
  const name = (f: string) => NAMES[loc][f] ?? f;
  const fmtOf = (j: Job) => (JSON.parse(j.delivery || "{}") as { format?: string }).format ?? "";
  const lines: string[] = [];
  const delivered = new Set<string>();
  const deliveredFormats = new Set<string>();
  let drafts = 0;
  let ready = 0;
  for (const j of jobs) {
    if (!j.selected || (j.status !== "ready" && j.status !== "not_ready")) continue;
    delivered.add(j.selected);
    deliveredFormats.add(fmtOf(j));
    if (j.status === "ready") ready++;
    else drafts++;
    lines.push(`- ${name(fmtOf(j))}: ${j.status === "ready" ? w.ready : w.draft}.`);
  }
  // Pieces made in this turn that no job delivered (earlier rounds of a delivered piece are not counted: they are its versions).
  const inDelivered = new Set(jobs.filter((j) => j.selected && delivered.has(j.selected)).flatMap((j) => JSON.parse(j.pieces || "[]") as string[]));
  const left = made.filter((p) => !delivered.has(p.id) && !inDelivered.has(p.id));
  const formatOf = (p: { id: string; format: string }) => {
    try {
      return pieceDoc(ws, p.id)?.format || p.format;
    } catch {
      return p.format; // no layer documents kept in this database: the studio's own format
    }
  };
  const byFormat = new Map<string, number>();
  for (const p of left) {
    const f = formatOf(p);
    byFormat.set(f, (byFormat.get(f) ?? 0) + 1);
  }
  // What was asked in this turn: the format of every job opened (or worked on) in it, and what the owner's words name.
  const feed = [...new Set([...jobs.map(fmtOf), ...made.map(formatOf)].filter((f) => f === "post" || f === "portrait"))];
  const asked = new Set([...jobs.map(fmtOf).filter(Boolean), ...askedFormats(opts.ownerText ?? "", feed)]);
  for (const [f, n] of byFormat) {
    if (asked.has(f) && !deliveredFormats.has(f)) lines.push(`- ${name(f)}: ${w.asked(f)}, ${w.notDelivered(n)}.`);
    else lines.push(`- ${name(f)}: ${w.none} (${w.notDelivered(n)}).`);
  }
  const missing = [...asked].filter((f) => !deliveredFormats.has(f));
  for (const f of missing) if (!byFormat.has(f)) lines.push(`- ${name(f)}: ${w.asked(f)}, ${w.notMade(f)}.`);
  if (!delivered.size) lines.push(w.nothing);
  // Spot-1: an update of a delivered piece says what really changed (measured on the two layer documents), so the
  // owner is never told "only the price changed" about a piece whose design changed too.
  const changed = turnChanges(ws, since)
    .filter((c) => c.changes.items.length)
    .map((c) => `${w.changed(name(c.format))} ${c.changes.items.join("; ")}.`);
  const body = [`${w.head}\n${lines.join("\n")}`, ...changed].join("\n");
  // Spot-1: what is missing comes with what the owner can do now (nothing is retried on its own).
  if (!opts.stopped) return missing.length ? `${body}\n${w.now}\n- ${w.finish(missing.map(name).join(", "))}` : body;
  const now: string[] = [];
  if (missing.length) now.push(w.finish(missing.map(name).join(", ")));
  if (drafts) now.push(w.drafts);
  else if (ready) now.push(w.approve);
  if (!now.length) now.push(w.again);
  return `${w.stopped[opts.stopped]}\n${body}\n${w.now}\n${now.map((x) => `- ${x}`).join("\n")}`;
}

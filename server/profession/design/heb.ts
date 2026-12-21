/**
 * Tamar track T2 (chat finding d): Hebrew retrieval that does not miss on inflection. Generic rules of Hebrew
 * morphology only, not tuned to any brief: niqqud and geresh removed, final letters normalised, up to two leading
 * particles (ו ה ב ל מ ש כ) and one common suffix (ים ות יות ה ת י) removed when a root of 3+ letters is left.
 * Used behind TAMAR_GUIDANCE=apply: in the glossary lookup of her recall tool, and to search the studio handbook
 * (studio/refs/lab, written in Hebrew), which the design path never searched before.
 */
import type { MarketScope } from "../core";
import fs from "node:fs";
import path from "node:path";

const FINAL: Record<string, string> = { "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ" };
const STOP = new Set("את של על עם אל גם כל לא או זה זו הוא היא הם הן אם כי מה יותר רק כמו בלי עד אחד אחת יש אין גם לכל".split(" "));

export function normHe(s: string): string {
  return s
    .replace(/[\u0591-\u05C7]/g, "")
    .replace(/[׳״'"`]/g, "")
    .replace(/־/g, " ")
    .replace(/[ךםןףץ]/g, (c) => FINAL[c]);
}
/** The forms of one Hebrew word to match on (itself and its stems). */
export function heForms(word: string): string[] {
  const w = normHe(word);
  if (!/^[א-ת]+$/.test(w)) return [w.toLowerCase()];
  const out = new Set([w]);
  let bases = [w];
  for (let k = 0; k < 2; k++) {
    const next: string[] = [];
    for (const b of bases) if (/^[והבלמשכ]/.test(b) && b.length - 1 >= 3) next.push(b.slice(1));
    next.forEach((n) => out.add(n));
    bases = next;
  }
  for (const b of [...out]) {
    const m = /^(.{3,}?)(יות|ימ|ות|ה|ת|י)$/.exec(b);
    if (m) out.add(m[1]);
  }
  return [...out];
}
/** Stems of a text (Hebrew and Latin words), function words left out. */
export function heStems(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of normHe(text.toLocaleLowerCase()).match(/[a-z0-9א-ת]+/g) ?? []) {
    if (w.length < 2 || STOP.has(w)) continue;
    for (const f of heForms(w)) if (f.length >= 2) out.add(f);
  }
  return out;
}

type LabItem = { id: string; name?: string; family?: string; [k: string]: unknown };
let lab: { id: string; title: string; text: string; head: Set<string>; body: Set<string> }[] | null = null;
function loadLab() {
  if (lab) return lab;
  const dir = path.join(import.meta.dirname, "../../modules/studio/refs/lab");
  lab = [];
  for (const f of ["methods", "devices", "critique"]) {
    let items: LabItem[] = [];
    try {
      items = JSON.parse(fs.readFileSync(path.join(dir, `${f}.json`), "utf8")) as LabItem[];
    } catch {
      continue;
    }
    for (const it of items) {
      const fields = Object.entries(it).filter(([k, v]) => k !== "id" && typeof v === "string").map(([, v]) => String(v));
      const title = [it.family, it.name].filter(Boolean).join(" · ");
      lab.push({ id: it.id, title, text: fields.join(" ").replace(/\s+/g, " "), head: heStems(title), body: heStems(fields.join(" ")) });
    }
  }
  return lab;
}
/**
 * The studio handbook items (methods, devices, critique checks; Hebrew) that best match a query, by stems.
 * At least two distinct query stems must match: one shared word is chance, not fit.
 */
/** T9: the studio handbook is written in Hebrew for the Hebrew market: its market scope. */
export const HANDBOOK_SCOPE: MarketScope = Object.freeze({ markets: ["he"] });
export function recallHandbook(query: string, k = 3): { id: string; title: string; text: string; score: number }[] {
  const q = (normHe(query.toLocaleLowerCase()).match(/[a-z0-9א-ת]+/g) ?? []).filter((w) => w.length >= 2 && !STOP.has(w)).map(heForms);
  if (!q.length) return [];
  return loadLab()
    .map((x) => {
      let hits = 0, sc = 0;
      for (const forms of q) {
        if (forms.some((f) => x.head.has(f))) (sc += 2), hits++;
        else if (forms.some((f) => x.body.has(f))) (sc += 1), hits++;
      }
      return { id: x.id, title: x.title, text: x.text.length > 360 ? `${x.text.slice(0, 359)}…` : x.text, score: sc, hits };
    })
    .filter((x) => x.hits >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map(({ hits: _h, ...x }) => x);
}

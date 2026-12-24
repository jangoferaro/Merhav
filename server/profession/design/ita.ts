/**
 * Tamar track T17 (Giada review G259-G262): Italian retrieval with the same care as the Hebrew one (heb.ts).
 * Before T17 Giada's recall had neither: the Hebrew stems were Hebrew-only and the studio handbook (studio/refs/lab)
 * exists only in Hebrew, scoped to the Hebrew market, so an Italian business got no handbook at all.
 *
 * Generic rules of Italian morphology only, not tuned to any brief:
 *  - forms (for the glossary lookup to the English library): the word, its singular / base candidates
 *    (prezzi -> prezzo, fotografie -> fotografia, tecniche -> tecnica, tipografica -> tipografia);
 *  - stems (to match Italian text to Italian text): plural and gender endings, -ità, -mente and the -ico/-ica family
 *    folded to one stem (colore / colori -> color; gerarchia / gerarchie -> gerarchi; tecnica / tecniche -> tecni).
 * The Italian handbook (studio/refs/lab-it) is the same professional content as the Hebrew one, item for item (the
 * same ids), adapted for Italy (Italian trades, places and habits; no translation of Israeli examples), market it.
 * Used behind TAMAR_GUIDANCE=apply only (recall.ts), like the Hebrew stems and handbook.
 */
import type { MarketScope } from "../core";
import fs from "node:fs";
import path from "node:path";

const STOP = new Set(
  "il lo la le gli i un una uno di del della dello dei degli delle da dal dalla dai con su sul sulla sui per tra fra che e ed o od al alla allo ai agli non è sono come più anche ma se in nel nella nei nelle si ci ne lui lei loro questo questa quello quella cosa ogni tutto tutti solo prima dopo".split(" ")
);
const VOWEL_END = /[aeiouàèéìòù]$/;

/** The forms of one Italian word to look up (itself and its singular / base candidates). */
export function itForms(word: string): string[] {
  const w = word.toLocaleLowerCase();
  if (!/^[a-zà-ÿ]+$/.test(w) || w.length < 4) return [w];
  const out = new Set([w]);
  const swap = (re: RegExp, to: string[]) => {
    if (re.test(w)) for (const t of to) out.add(w.replace(re, t));
  };
  swap(/chi$/, ["co"]);
  swap(/ghi$/, ["go"]);
  swap(/che$/, ["ca"]);
  swap(/ghe$/, ["ga"]);
  swap(/ie$/, ["ia"]);
  swap(/i$/, ["o", "e", "a"]);
  swap(/e$/, ["a"]);
  // An adjective of a field names the field: tipografica -> tipografia, fotografico -> fotografia.
  swap(/(?:iche|ici|ica|ico)$/, ["ia"]);
  return [...out];
}

/** One Italian word's stem (for Italian-to-Italian matching). */
export function itStem(word: string): string {
  let w = word.toLocaleLowerCase();
  if (w.length < 4) return w;
  if (w.endsWith("mente") && w.length - 5 >= 4) w = w.slice(0, -5);
  if (/(?:iche|ici|ica|ico)$/.test(w) && w.replace(/(?:iche|ici|ica|ico)$/, "").length >= 3) w = w.replace(/(?:iche|ici|ica|ico)$/, "i");
  else if (/ità$/.test(w) && w.length - 3 >= 4) w = w.slice(0, -3);
  // A noun and its participle share one stem: concorrenza / concorrenti, differenza / differente, importanza / importante.
  else if (/(?:enza|enze|ente|enti|anza|anze|ante|anti)$/.test(w) && w.length - 4 >= 4) w = w.slice(0, -3);
  else if (VOWEL_END.test(w) && w.length - 1 >= 3) w = w.slice(0, -1);
  return w.replace(/([cg])h$/, "$1");
}

/** Stems of an Italian text (and of any Latin words in it), function words left out. */
export function itStems(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.toLocaleLowerCase().match(/[a-z0-9à-ÿ]+/g) ?? []) {
    if (w.length < 2 || STOP.has(w)) continue;
    out.add(itStem(w));
  }
  return out;
}

type LabItem = { id: string; name?: string; family?: string; [k: string]: unknown };
let lab: { id: string; title: string; text: string; shown: string; head: Set<string>; body: Set<string> }[] | null = null;
/**
 * T21 (T23's finding): what Giada is shown of an item. The Hebrew handbook cuts at 360 characters, which no Hebrew
 * item reaches; Italian runs about 1.5x longer, so the same cut took the pitfall or the example off 164 of 260
 * items. Cut by field instead: the family and the name are already in the title (not repeated), every other field
 * (question, steps, output, example, action, pitfall, fix) is kept whole. SHOWN_MAX is only a guard (the longest
 * item shown is below it). Tamar's handbook (heb.ts) is not touched.
 */
export const SHOWN_MAX = 600;
const TITLE_FIELDS = new Set(["id", "family", "name"]);
export const resetItHandbook = () => void (lab = null);
function loadLab() {
  if (lab) return lab;
  const dir = path.join(import.meta.dirname, "../../modules/studio/refs/lab-it");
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
      const own = Object.entries(it).filter(([k, v]) => !TITLE_FIELDS.has(k) && typeof v === "string").map(([, v]) => String(v)).join(" ").replace(/\s+/g, " ");
      lab.push({ id: it.id, title, text: fields.join(" ").replace(/\s+/g, " "), shown: own.length > SHOWN_MAX ? `${own.slice(0, SHOWN_MAX - 1)}…` : own, head: itStems(title), body: itStems(fields.join(" ")) });
    }
  }
  return lab;
}
/** The Italian handbook items, for the drift and market checks (the same ids as the Hebrew handbook). */
export function itHandbookItems(): { id: string; title: string; text: string; shown: string }[] {
  return loadLab().map(({ id, title, text, shown }) => ({ id, title, text, shown }));
}

/** T17: the Italian studio handbook is written for the Italian market: its market scope. */
export const IT_HANDBOOK_SCOPE: MarketScope = Object.freeze({ markets: ["it"] });
/**
 * The Italian handbook items (methods, devices, critique checks) that best match a query, by stems: the same rule as
 * the Hebrew handbook (heb.ts recallHandbook): at least two distinct query stems must match; a title hit counts double.
 */
export function recallHandbookIt(query: string, k = 3): { id: string; title: string; text: string; score: number }[] {
  const q = [...new Set((query.toLocaleLowerCase().match(/[a-z0-9à-ÿ]+/g) ?? []).filter((w) => w.length >= 2 && !STOP.has(w)).map(itStem))];
  if (!q.length) return [];
  return loadLab()
    .map((x) => {
      let hits = 0,
        sc = 0;
      for (const s of q) {
        if (x.head.has(s)) (sc += 2), hits++;
        else if (x.body.has(s)) (sc += 1), hits++;
      }
      return { id: x.id, title: x.title, text: x.shown, score: sc, hits };
    })
    .filter((x) => x.hits >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map(({ hits: _h, ...x }) => x);
}

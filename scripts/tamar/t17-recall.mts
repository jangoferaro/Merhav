/**
 * Tamar track T17 (G259-G262): recall parity. The same professional need asked in Hebrew (Tamar) and in Italian
 * (Giada), through the designer's real tool (recall_design_knowledge, the product's own run function), with
 * TAMAR_GUIDANCE=apply. No model, no network: recall is lexical code.
 *
 *   npx tsx scripts/tamar/t17-recall.mts --root=<checkout> --out=<file.json>
 * --root lets the same script read an older checkout (the base commit) for the before / after comparison.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const flag = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const ROOT = path.resolve(flag("root") ?? ".");
const OUT = path.resolve(flag("out") ?? "recall.json");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t17-recall-"));
process.env.ANTHROPIC_API_KEY = "dry-run-not-a-key";
process.env.TAMAR_GUIDANCE = "apply";
const imp = (p: string) => import(path.join(ROOT, p));
const { ENV } = await imp("server/env.ts");
Object.assign(ENV, { dataDir: tmp, market: null });
const { openDb, setDb, db } = await imp("server/db.ts");
setDb(openDb(":memory:"));
const { designTools } = await imp("server/modules/design/tools.ts");
const ins = db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)");
ins.run("he_r", "סדנת אופניים", "he", JSON.stringify({ services: [] }));
ins.run("it_r", "Officina bici", "it", JSON.stringify({ services: [] }));

export const NEEDS: { need: string; he: string; it: string }[] = [
  { need: "price and offer hierarchy", he: "היררכיית מחירים והצעה במודעה", it: "gerarchia dei prezzi e dell’offerta nell’annuncio" },
  { need: "small text readable on a phone in the feed", he: "קריאות של טקסט קטן בטלפון בפיד", it: "leggibilità dei testi piccoli sul telefono nel feed" },
  { need: "no product photo: how to show proof", he: "בלי צילום של המוצר, איך מראים הוכחה", it: "senza foto del prodotto, come mostrare una prova" },
  { need: "directions that differ only in style", he: "כיוונים שונים רק בסגנון ובפונטים", it: "direzioni diverse solo per stile e caratteri" },
  { need: "a brand recognisable without its logo", he: "מותג מזוהה בלי לוגו ובלי צבעים", it: "marchio riconoscibile senza logo e senza colori" },
  { need: "a dark, blurred product photo", he: "צילום חשוך ומטושטש של המוצר", it: "foto scura e sfocata del prodotto" },
  { need: "vertical story and safe zones", he: "סטורי אנכי ואזורים בטוחים לטקסטים", it: "storia verticale e zone sicure per i testi" },
  { need: "proof instead of superlatives", he: "הוכחה במקום סופרלטיבים ומחמאות", it: "prove invece di superlativi e complimenti" },
  { need: "a list with many prices", he: "מחירון עם הרבה מחירים ופריטים", it: "listino con molti prezzi e voci" },
  { need: "one clear action at the end", he: "קריאה לפעולה אחת ברורה בסוף המודעה", it: "un solo invito all’azione chiaro alla fine dell’annuncio" },
  { need: "standing apart from competitors", he: "בידול מהמתחרים בענף", it: "distinguersi dai concorrenti del settore" },
  { need: "colour contrast and headline typography", he: "ניגודיות צבעים וטיפוגרפיה בכותרת", it: "contrasto dei colori e tipografia del titolo" },
  { need: "a local event and when to publish", he: "אירוע מקומי בשכונה ותזמון הפרסום", it: "evento locale nel quartiere e tempi della pubblicità" },
  { need: "comparing two versions of an ad", he: "השוואה בין שתי גרסאות של מודעה", it: "confronto tra due versioni dell’annuncio" },
];

async function recall(ws: string, query: string) {
  const tool = (designTools(ws, "designer") as { name: string; run: (i: unknown) => Promise<string> }[]).find((t) => t.name === "recall_design_knowledge")!;
  const out = String(await tool.run({ query }));
  const school = [...out.matchAll(/^- \[([^\]]+?), (principle|failure|assessment|example)\] ([^:\n]+)/gm)].map((m) => `${m[1]} · ${m[3].slice(0, 70)}`);
  const refs = [...out.matchAll(/^(?:---\n)?([^\n]+?), "([^"]+)"(?: \(\d{4}\))?\. Source:/gm)].map((m) => `${m[1]} "${m[2]}"`.slice(0, 80));
  const hbBlock = /Studio handbook \(([^;]+);[^\n]*\n((?:- [^\n]*\n?)+)/.exec(out);
  const handbook = hbBlock ? [...hbBlock[2].matchAll(/^- (\S+) ([^:\n]+)/gm)].map((m) => `${m[1]} ${m[2]}`) : [];
  return { school, refs, handbook, handbookLang: hbBlock?.[1] ?? "", chars: out.length };
}

const rows = [];
for (const n of NEEDS) rows.push({ need: n.need, he: { query: n.he, ...(await recall("he_r", n.he)) }, it: { query: n.it, ...(await recall("it_r", n.it)) } });
fs.writeFileSync(OUT, JSON.stringify({ root: ROOT, rows }, null, 1));
for (const r of rows) console.log(`${r.need}\n  he: school ${r.he.school.length} refs ${r.he.refs.length} handbook ${r.he.handbook.length} [${r.he.handbook.join("; ")}]\n  it: school ${r.it.school.length} refs ${r.it.refs.length} handbook ${r.it.handbook.length} [${r.it.handbook.join("; ")}]`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);

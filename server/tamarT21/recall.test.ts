/**
 * T21: recall parity, Tamar (he) and Giada (it). Data and code decisions only: no model, no network.
 *  1. owner decisions 5, item 4: "proof" and "competitors" reach the same school units in both markets (the shared
 *     glossary had no Hebrew word for them, so Tamar got none); the terms live on the recall path (apply only).
 *  2. T23's finding: the Italian handbook items were cut at 360 characters (164 of 260 longer), so a pitfall or an
 *     example reached Giada only in part. Now cut by field: no Italian item loses any field; Tamar's is unchanged.
 *  3. coverage: every handbook item is retrievable by a query made of its own name (count reported, nothing fixed).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t21-recall-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb } = await import("../db");
const { recallSchool } = await import("../modules/design/school");
const { heForms, recallHandbook } = await import("../profession/design/heb");
const ita = await import("../profession/design/ita");
const { LITERAL, NEED_TERMS } = await import("../profession/design/recall");

beforeAll(() => setDb(openDb(":memory:")));
const LAB = path.join(import.meta.dirname, "../modules/studio/refs");
const items = (dir: string) => ["methods", "devices", "critique"].flatMap((f) => JSON.parse(fs.readFileSync(path.join(LAB, dir, `${f}.json`), "utf8")) as Record<string, string>[]);
const opts = (market: "he" | "it", terms: boolean) => ({ forms: market === "he" ? heForms : ita.itForms, override: terms ? { ...NEED_TERMS, ...LITERAL } : LITERAL });
const school = (q: string, market: "he" | "it", terms = true) => recallSchool(q, 6, market, opts(market, terms)).map((h) => `${h.domain}/${h.text.split(":")[0]}`);

describe("T21: proof and competitors, parallel queries", () => {
  const NEEDS = [
    { need: "proof", he: "הוכחה במקום סופרלטיבים ומחמאות", it: "prove invece di superlativi e complimenti", domains: ["visual_psychology"] },
    { need: "competitors", he: "בידול מהמתחרים בענף", it: "distinguersi dai concorrenti del settore", domains: ["visual_identity_branding", "logo_design"] },
  ];
  for (const n of NEEDS)
    it(`${n.need}: Tamar had no school unit, now both markets reach the need's units`, () => {
      expect(school(n.he, "he", false)).toEqual([]);
      const he = school(n.he, "he");
      const itx = school(n.it, "it");
      expect(he.length).toBe(6);
      expect(itx.length).toBe(6);
      for (const d of n.domains) {
        expect(he.some((u) => u.startsWith(`${d}/`))).toBe(true);
        expect(itx.some((u) => u.startsWith(`${d}/`))).toBe(true);
      }
    });
  it("the terms are parallel: every Hebrew entry's English expansion has an Italian entry with the same expansion", () => {
    const he = Object.entries(NEED_TERMS).filter(([k]) => /[א-ת]/.test(k));
    const itx = Object.entries(NEED_TERMS).filter(([k]) => !/[א-ת]/.test(k));
    expect(new Set(he.map(([, v]) => v))).toEqual(new Set(itx.map(([, v]) => v)));
  });
});

describe("T21: Giada's handbook items reach her whole (T23)", () => {
  it("no Italian item loses its pitfall, example or any other field; the family and name are in the title", () => {
    const shown = new Map(ita.itHandbookItems().map((x) => [x.id, x]));
    let pitfalls = 0;
    for (const x of items("lab-it")) {
      const s = shown.get(x.id)!;
      for (const [k, v] of Object.entries(x)) {
        if (typeof v !== "string" || k === "id") continue;
        if (k === "family" || k === "name") expect(s.title).toContain(v);
        else expect(s.shown).toContain(v.replace(/\s+/g, " "));
        if (k === "pitfall") pitfalls++;
      }
      expect(s.shown.length).toBeLessThan(ita.SHOWN_MAX);
    }
    expect(pitfalls).toBe(200);
  });
  it("a recalled Italian item carries its full pitfall (the case T23 measured)", () => {
    const dev = items("lab-it").filter((x) => x.pitfall).sort((a, b) => JSON.stringify(b).length - JSON.stringify(a).length)[0];
    const hit = ita.recallHandbookIt(`${dev.family} ${dev.name}`, 3).find((h) => h.id === dev.id)!;
    expect(hit.text).toContain(dev.pitfall);
  });
  it("Tamar's handbook is unchanged: no Hebrew item reaches the 360 cut, so every field is sent as before", () => {
    for (const x of items("lab")) {
      const text = Object.entries(x).filter(([k, v]) => k !== "id" && typeof v === "string").map(([, v]) => v).join(" ").replace(/\s+/g, " ");
      expect(text.length).toBeLessThanOrEqual(360);
    }
    const r = recallHandbook("היררכיית מחירים והצעה במודעה", 3);
    for (const h of r) expect(h.text.endsWith("…")).toBe(false);
  });
});

describe("T21: coverage, every handbook item by its own name (reported, not fixed)", () => {
  it("Italian 253/260 and Hebrew 258/260 items come back first for a query of their own name; the rest are one-word names", () => {
    const count = (list: Record<string, string>[], f: (q: string) => { id: string }[]) => list.filter((x) => f(x.name)[0]?.id === x.id);
    const itx = count(items("lab-it"), (q) => ita.recallHandbookIt(q, 3));
    const he = count(items("lab"), (q) => recallHandbook(q, 3));
    console.log(`[T21 coverage] it ${itx.length}/260, he ${he.length}/260`);
    expect(itx.length).toBe(253);
    expect(he.length).toBe(258);
  });
});

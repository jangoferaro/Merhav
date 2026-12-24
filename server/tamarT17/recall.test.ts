/**
 * T17, G259-G262: Giada's recall against Tamar's. Before T17 an Italian business got no studio handbook at all (the
 * Hebrew one is scoped to he, and nothing replaced it) and no Italian morphology (recallOpts gave Hebrew stems or
 * nothing). Here: the Italian handbook (studio/refs/lab-it) is the same professional content item for item, written
 * for Italy; it reaches only the it market, the Hebrew one only he; Italian words are matched by their stems; and
 * with the switch off recall adds nothing in either market. Data and code decisions only: no model, no network.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t17-recall-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("../db");
const core = await import("../profession/core");
const { LOCALES } = await import("../profession/design/locale");
const ita = await import("../profession/design/ita");
const heb = await import("../profession/design/heb");
const { afterRecall, recallOpts } = await import("../profession/design/recall");

const LAB = path.join(import.meta.dirname, "../modules/studio/refs");
const read = (dir: string, f: string) => JSON.parse(fs.readFileSync(path.join(LAB, dir, `${f}.json`), "utf8")) as { id: string; [k: string]: unknown }[];
const MARKERS = Object.fromEntries(Object.entries(LOCALES).map(([k, L]) => [k, L.markers]));

afterEach(() => void delete process.env.TAMAR_GUIDANCE);
beforeAll(() => {
  setDb(openDb(":memory:"));
  const ins = db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)");
  ins.run("he_r", "סדנת אופניים", "he", JSON.stringify({ services: [] }));
  ins.run("it_r", "Officina bici", "it", JSON.stringify({ services: [] }));
});

describe("T17: the Italian handbook is the Hebrew one's equal, for Italy", () => {
  it("the same items, the same ids, in the same families, for methods, devices and critique checks", () => {
    for (const f of ["methods", "devices", "critique"]) {
      const he = read("lab", f);
      const itx = read("lab-it", f);
      expect(itx.map((x) => x.id)).toEqual(he.map((x) => x.id));
      expect(Object.keys(itx[0]).sort()).toEqual(Object.keys(he[0]).sort());
      if (f !== "critique") expect(new Set(itx.map((x) => x.family)).size).toBe(new Set(he.map((x) => x.family)).size);
    }
  });
  it("passes the market audit: no Hebrew script, shekel or Israeli place in it, and it reaches only Italy", () => {
    const pieces = ita.itHandbookItems().map((x) => ({ id: x.id, scope: ita.IT_HANDBOOK_SCOPE, text: () => `${x.title} ${x.text}`, fields: [x.text] }));
    expect(pieces.length).toBe(260);
    expect(core.auditKnowledge(pieces, MARKERS)).toEqual([]);
    expect(core.reachesMarket(ita.IT_HANDBOOK_SCOPE, "it")).toBe(true);
    expect(core.reachesMarket(ita.IT_HANDBOOK_SCOPE, "he")).toBe(false);
    expect(core.reachesMarket(heb.HANDBOOK_SCOPE, "it")).toBe(false);
  });
  it("Italian morphology: plurals, feminine forms, field adjectives and noun/participle pairs meet one stem", () => {
    expect(ita.itForms("tipografica")).toContain("tipografia");
    expect(ita.itForms("prezzi")).toContain("prezzo");
    expect(ita.itForms("fotografiche")).toContain("fotografica");
    expect(ita.itStem("prezzi")).toBe(ita.itStem("prezzo"));
    expect(ita.itStem("concorrenti")).toBe(ita.itStem("concorrenza"));
    expect(ita.itStem("differenti")).toBe(ita.itStem("differenza"));
    expect([...ita.itStems("il prezzo e la promessa")].sort()).toEqual([ita.itStem("prezzo"), ita.itStem("promessa")].sort());
  });
  it("an Italian need finds the Italian item; a Hebrew query finds nothing in it, and the Hebrew handbook nothing in Italian", () => {
    expect(ita.recallHandbookIt("distinguersi dai concorrenti del settore").map((x) => x.id)).toContain("M017");
    expect(ita.recallHandbookIt("confrontare due versioni dell’annuncio").map((x) => x.id)).toContain("M048");
    expect(ita.recallHandbookIt("היררכיית מחירים והצעה במודעה")).toEqual([]);
    expect(heb.recallHandbook("gerarchia dei prezzi e dell’offerta")).toEqual([]);
  });
});

describe("T17: recall in each market, behind the switch", () => {
  const o = (query: string) => ({ query, school: [], refs: [], text: "" });
  it("apply: Giada gets the Italian handbook and Italian forms; Tamar keeps the Hebrew one, word for word", () => {
    process.env.TAMAR_GUIDANCE = "apply";
    const it_ = afterRecall("it_r", null, o("gerarchia dei prezzi e dell’offerta nell’annuncio"));
    expect(it_).toMatch(/^Studio handbook \(Italian; methods and checks to judge by, not to copy\):\n- M\d{3} /);
    expect(it_).not.toMatch(/[\u0590-\u05FF]/);
    expect(recallOpts("it_r")?.forms).toBe(ita.itForms);
    const he_ = afterRecall("he_r", null, o("היררכיית מחירים והצעה במודעה"));
    expect(he_).toMatch(/^Studio handbook \(Hebrew; methods and checks to judge by, not to copy\):\n- M\d{3} /);
    expect(he_).not.toMatch(/€|Italian/);
    expect(recallOpts("he_r")?.forms).toBe(heb.heForms);
  });
  it("off: nothing added in either market (the request stays as it was)", () => {
    expect(afterRecall("it_r", null, o("gerarchia dei prezzi e dell’offerta nell’annuncio"))).toBe("");
    expect(afterRecall("he_r", null, o("היררכיית מחירים והצעה במודעה"))).toBe("");
    expect(recallOpts("it_r")).toBeNull();
    expect(recallOpts("he_r")).toBeNull();
  });
});

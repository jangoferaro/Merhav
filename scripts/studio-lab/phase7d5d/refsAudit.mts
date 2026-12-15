/**
 * 7D.5-D part 4: every reference of the library, classified. What is stored here (an image? text only?), whether
 * its source page opens now (one GET per page, no image is downloaded), whether the page shows a picture of the
 * work (og:image), what the page says about its licence, and so whether a picture of it may be passed to a model.
 *   tsx scripts/studio-lab/phase7d5d/refsAudit.mts [--live] > out.json
 * Without --live the source pages are not opened and "link" stays "not checked".
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
process.env.ANTHROPIC_API_KEY ||= "audit-not-a-key";
const { openDb, setDb } = await import("../../../server/db");
setDb(openDb(":memory:"));
const { allRefs } = await import("../../../server/modules/design/library");
const { visualFor } = await import("../../../server/modules/design/refVisuals");
const live = process.argv.includes("--live");

type Row = {
  id: string;
  origin: string;
  source: string;
  url: string;
  storedImage: boolean;
  analysis: "professional analysis (text)";
  link: "opens" | "blocked" | "error" | "not checked";
  http?: number;
  pictureAtSource: boolean | null;
  licence: string;
  passToModel: "allowed (licensed thumbnail)" | "text only";
};

const get = (url: string) => {
  try {
    const out = execFileSync("curl", ["-sS", "-L", "--max-time", "20", "--max-filesize", "1500000", "-A", "Mozilla/5.0 (reference audit)", "-w", "\n__HTTP__%{http_code}", url], { encoding: "utf8", maxBuffer: 4e6, stdio: ["ignore", "pipe", "pipe"] });
    const i = out.lastIndexOf("\n__HTTP__");
    return { code: Number(out.slice(i + 9)), body: out.slice(0, i) };
  } catch (e) {
    const m = /__HTTP__(\d+)/.exec(String((e as { stdout?: string }).stdout ?? ""));
    return { code: m ? Number(m[1]) : 0, body: "" };
  }
};

const rows: Row[] = [];
for (const r of allRefs()) {
  const v = visualFor(r);
  const row: Row = { id: r.id, origin: r.origin, source: r.source.name, url: r.source.url, storedImage: !!v, analysis: "professional analysis (text)", link: "not checked", pictureAtSource: null, licence: "not stated in the library (editorial page: all rights reserved unless the page says otherwise)", passToModel: v ? "allowed (licensed thumbnail)" : "text only" };
  if (live) {
    const { code, body } = get(r.source.url);
    row.http = code;
    row.link = code >= 200 && code < 400 ? "opens" : code === 401 || code === 403 || code === 429 || code === 451 ? "blocked" : "error";
    if (row.link === "opens") {
      row.pictureAtSource = /<meta[^>]+property=["']og:image["']/i.test(body);
      const cc = /creativecommons\.org\/(licenses|publicdomain)\/[a-z0-9.\-/]+/i.exec(body);
      if (cc) row.licence = `the page links a Creative Commons licence (${cc[0]}): check which picture it covers`;
      else if (/©|&copy;|copyright/i.test(body)) row.licence = "the page states copyright (all rights reserved)";
    }
  }
  rows.push(row);
}
const count = (f: (r: Row) => boolean) => rows.filter(f).length;
const summary = {
  total: rows.length,
  storedImage: count((r) => r.storedImage),
  textAnalysis: count((r) => r.analysis.length > 0),
  linkOpens: count((r) => r.link === "opens"),
  linkBlocked: count((r) => r.link === "blocked"),
  linkError: count((r) => r.link === "error"),
  linkNotChecked: count((r) => r.link === "not checked"),
  pictureAtSource: count((r) => r.pictureAtSource === true),
  creativeCommonsOnPage: count((r) => /Creative Commons/.test(r.licence)),
  copyrightStated: count((r) => /copyright/.test(r.licence)),
  mayPassPicture: count((r) => r.passToModel !== "text only"),
  checkedAt: live ? new Date().toISOString() : null,
};
const out = { summary, rows };
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify(summary, null, 1));

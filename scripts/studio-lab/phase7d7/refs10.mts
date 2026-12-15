/**
 * 7D.7 part 4: reference retrieval on ten different businesses, old (7D.5-D, the run's) vs new.
 * The briefs are written the way the designer writes them in a run: the brief in the owner's language, the
 * photo reading in English. Output: docs/agents-audit/7d7/refs10.json. No model call.
 */
import fs from "node:fs";
import path from "node:path";
import { retrieveRefs, refMedium, deliveryMedium } from "../../../server/modules/design/concepts";
import { allRefs } from "../../../server/modules/design/library";
import { queryTokens } from "../../../server/modules/design/glossary";
import { tokens } from "../../../server/modules/studio/refbank.js";
import { BUSINESSES, newQuery } from "./businesses";

/** The 7D.5-D retrieval as the paid runs had it (best single facet per reference, no medium, no floor). */
function oldRetrieve(q: Record<string, string>, k = 4) {
  const F: Record<string, (r: ReturnType<typeof allRefs>[number]) => string> = {
    brief: (r) => [r.challenge, r.idea, r.area, ...r.tags].join(" "),
    principle: (r) => [r.principle, r.idea, r.learnWithoutCopying].join(" "),
    emotion: (r) => [r.strength, r.observed, r.idea].join(" "),
  };
  const best = new Map<string, { id: string; score: number; facet: string; medium: string }>();
  for (const [facet, text] of Object.entries(q)) {
    const qt = queryTokens(text);
    if (!qt.size || !F[facet]) continue;
    for (const r of allRefs()) {
      if (r.status !== "analysed") continue;
      const body = tokens(F[facet](r));
      let sc = 0;
      for (const w of qt) if (body.has(w)) sc++;
      const score = sc / Math.sqrt(qt.size);
      if (score <= 0) continue;
      const had = best.get(r.id);
      if (!had || had.score < score) best.set(r.id, { id: r.id, score: Math.round(score * 100) / 100, facet, medium: refMedium(r) });
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, k);
}

if (process.argv[1]?.endsWith("refs10.mts")) {
  const rows = BUSINESSES.map((b) => {
    const old = oldRetrieve({ brief: `${b.sells} ${b.audience} ${b.goal}`, emotion: b.desire, principle: `${b.stopper} ${b.unique}` });
    const medium = deliveryMedium(b.format);
    const now = retrieveRefs(newQuery(b), 4, { medium }).map((h) => ({ id: h.ref.id, score: h.hit.score, medium: h.hit.medium, facets: h.hit.facets, industries: h.ref.industries.join(", "), principle: h.ref.principle.slice(0, 160) }));
    return { business: b.key, lang: b.lang, medium, old, new: now };
  });
  const out = path.resolve("docs/agents-audit/7d7/refs10.json");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ note: "Ten businesses, old retrieval (the paid runs') vs new (7D.7). No model call.", rows }, null, 2));
  for (const r of rows) {
    console.log(`\n== ${r.business} (${r.lang}, ${r.medium})`);
    console.log("  old:", r.old.map((o) => `${o.id} ${o.score} ${o.medium}`).join(" | ") || "none");
    console.log("  new:", r.new.map((o) => `${o.id} ${o.score} ${o.medium} [${o.facets?.join(",")}]`).join(" | ") || "none");
  }
}

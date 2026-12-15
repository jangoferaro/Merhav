/**
 * 7D.6 proof: the 02 run's two compose_layers inputs, read by the engine code of a given checkout, exactly as the
 * agent loop reads them (the fix mechanism, then the document repair and check of compose_layers). No model call.
 *
 *   npx tsx scripts/studio-lab/phase7d6/proof.mts <checkout root> <label>
 *
 * Run once on the code of the paid run (old) and once on this code (new).
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? ".");
const label = process.argv[3] ?? "code";
const RUN = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../../../docs/agents-audit/7d5/D/run02/turn.json"), "utf8"));
const calls = RUN.events.filter((e: { type: string; name?: string }) => e.type === "tool" && e.name === "compose_layers").map((e: { input: Record<string, unknown> }) => e.input);
const L = await import(path.join(root, "server/modules/visual/layers.ts"));
const R = await import(path.join(root, "server/modules/visual/docRepair.ts"));
const S = await import(path.join(root, "server/modules/economy/loopSavings.ts"));

// What compose_layers does with a document, in that checkout.
const check = (doc: Record<string, unknown>) => {
  const raw = { ...doc, width: 1080, height: 1350 };
  if (R.repairAndParse) {
    const r = R.repairAndParse(raw, L.LayerDoc);
    return r.ok ? { valid: true, repaired: r.notes.length } : { valid: false, why: R.explainIssues(r.issues, r.doc).split("\n").slice(0, 3) };
  }
  const rep = R.repairDoc(raw);
  const p = L.LayerDoc.safeParse(rep.doc);
  return p.success ? { valid: true, repaired: rep.notes.length } : { valid: false, why: R.explainIssues(p.error.issues, rep.doc).split("\n").slice(0, 3) };
};

const out: Record<string, unknown> = { code: label };
out.first = check(calls[0].doc);
// The loop keeps the refused input as draft fix1, then resolves the fix exactly as it was sent.
const d = S.draftStore();
d.keep("compose_layers", calls[0]);
const res = d.resolve("compose_layers", calls[1]);
out.fix = "error" in res ? { valid: false, why: [res.error] } : check((res.input as { doc: Record<string, unknown> }).doc);
console.log(JSON.stringify(out, null, 1));

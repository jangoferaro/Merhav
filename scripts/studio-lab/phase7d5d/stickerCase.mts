/**
 * 7D.5-D part 5: the real run-01 piece (the cassette with a handwritten sticker), checked again with the product
 * layer verified on its own before the layers over it, and the cover sorted apart. Real document and real
 * assets from the 7D.5 run (docs/agents-audit/7d5/accept/run/01), no model, no money.
 *   tsx scripts/studio-lab/phase7d5d/stickerCase.mts
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sticker-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../../../server/env");
ENV.dataDir = tmp;
const WS = "x7d4ad-01";
const RUN = path.join(process.cwd(), "docs/agents-audit/7d5/accept/run/01");
const dst = path.join(tmp, "visual", WS);
fs.mkdirSync(dst, { recursive: true });
for (const f of fs.readdirSync(path.join(RUN, "assets"))) if (!f.startsWith("_")) fs.copyFileSync(path.join(RUN, "assets", f), path.join(dst, f));

const turn = JSON.parse(fs.readFileSync(path.join(RUN, "turn.json"), "utf8"));
const uses: { name: string; input: { doc: Record<string, unknown> } }[] = [];
const walk = (m: unknown) => {
  if (Array.isArray(m)) m.forEach(walk);
  else if (m && typeof m === "object") {
    const b = m as { type?: string; name?: string; input?: unknown };
    if (b.type === "tool_use" && b.name === "compose_layers") uses.push(b as never);
    Object.values(m).forEach(walk);
  }
};
walk(turn.appended);
const raw = uses.at(-1)!.input.doc; // the document that was rendered (the second compose_layers)
const L = await import("../../../server/modules/visual/layers");
const P = await import("../../../server/modules/visual/preserve");
const { repairDoc } = await import("../../../server/modules/visual/docRepair");

const run = async (label: string, doc: unknown) => {
  const c = await L.compose(WS, repairDoc(doc).doc);
  const r = c.preserved[0];
  return { label, product: { verdict: r.verdict, change: r.change ?? "none", changedPct: r.changedPct, edgeMatch: r.edgeMatch, method: r.method }, finalChangedPct: r.finalChangedPct, cover: r.cover, refused: c.problems.filter((p) => /protected/.test(p)), text: P.preservationText(c.preserved) };
};
const asRun = await run("as in the 7D.5 run (no cover declared)", raw);
const declared = await run("the same, with the sticker declared as a cover", { ...raw, intent: { ...(raw.intent as object), covers: [{ layer: "sticker", product: "tape", why: "a paper sticker over the cassette's blank label, with the audience's question" }, { layer: "handwriting", product: "tape", why: "the question written on that sticker" }, { layer: "sticker_line", product: "tape", why: "the ruled line of that sticker" }] } });
const bigger = await run("a declared cover over most of the cassette", { ...raw, layers: (raw.layers as Record<string, unknown>[]).map((l) => (l.id === "sticker" ? { ...l, box: [100, 300, 880, 460] } : l)), intent: { covers: [{ layer: "sticker", product: "tape", why: "a big sticker over the cassette, as a test" }] } });
const out = { source: "docs/agents-audit/7d5/accept/run/01 (real document and assets)", cases: [asRun, declared, bigger] };
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
fs.rmSync(tmp, { recursive: true, force: true });

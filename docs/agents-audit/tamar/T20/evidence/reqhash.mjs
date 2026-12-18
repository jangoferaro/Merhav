// T20: one hash per captured request (scripts/tamar/capture.mts, CAPTURE_SEED=7), keyed
// "<market>:<scenario>#<n>" -> "<hash> <who>/<kind> <stage>"; ids, hex asset names and timings normalised.
// node reqhash.mjs <captureRoot> <market-mode>...   e.g. node reqhash.mjs capnew he-off it-off > requests-off-t20.json
import fs from "node:fs";
import crypto from "node:crypto";
const [root, ...dirs] = process.argv.slice(2);
const norm = (t) => t.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<id>").replace(/\b[0-9a-f]{24}\b/g, "<hex>").replace(/\d+ ms\b/g, "<n> ms");
const out = {};
for (const d of dirs) {
  const market = d.split("-")[0];
  for (const f of fs.readdirSync(`${root}/${d}`).filter((x) => x.endsWith(".json") && x !== "matrix.json").sort()) {
    const J = JSON.parse(fs.readFileSync(`${root}/${d}/${f}`, "utf8"));
    const scen = f.replace(/\.json$/, "");
    if (!J.requests) { out[`${market}:${scen}`] = crypto.createHash("sha256").update(norm(JSON.stringify(J))).digest("hex").slice(0, 16); continue; }
    for (const [i, r] of J.requests.entries()) {
      const body = norm(JSON.stringify({ system: r.system, messages: r.messages, toolNames: r.toolNames, outputSchema: r.outputSchema, model: r.model, maxTokens: r.maxTokens, images: r.images }));
      out[`${market}:${scen}#${i}`] = `${crypto.createHash("sha256").update(body).digest("hex").slice(0, 16)} ${r.who}/${r.kind} ${r.stage}`;
    }
  }
}
console.log(JSON.stringify(out, null, 1));

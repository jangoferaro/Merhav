// T20: compare two capture folders (scripts/tamar/capture.mts, CAPTURE_SEED=7), request by request.
// node reqdiff.mjs <baseDir> <newDir> [--full]   prints, per scenario, the request keys (#n who/kind stage) that
// differ in system, messages, tools or schema, with the changed span of the messages.
import fs from "node:fs";
const [a, b] = process.argv.slice(2);
const full = process.argv.includes("--full");
const norm = (t) => t.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<id>").replace(/\b[0-9a-f]{24}\b/g, "<hex>").replace(/\d+ ms\b/g, "<n> ms");
const seen = new Map(); // a change already printed (same base and t20 span) is named, not repeated
const files = fs.readdirSync(a).filter((f) => f.endsWith(".json") && f !== "matrix.json").sort();
for (const f of files) {
  const A = JSON.parse(fs.readFileSync(`${a}/${f}`, "utf8")), B = JSON.parse(fs.readFileSync(`${b}/${f}`, "utf8"));
  if (!A.requests) { const same = norm(JSON.stringify(A)) === norm(JSON.stringify(B)); console.log(`${f} tools ${same ? "identical" : "DIFFER"}`); continue; }
  const keys = [];
  const n = Math.max(A.requests.length, B.requests.length);
  for (let i = 0; i < n; i++) {
    const x = A.requests[i], y = B.requests[i];
    const parts = ["system", "messages", "toolNames", "outputSchema", "model", "maxTokens", "images"].filter((k) => norm(JSON.stringify(x?.[k] ?? null)) !== norm(JSON.stringify(y?.[k] ?? null)));
    if (!parts.length) continue;
    const who = `#${i} ${(y ?? x).who}/${(y ?? x).kind} ${(y ?? x).stage}`;
    keys.push(`${who} [${parts.join(",")}]`);
    if (parts.includes("maxTokens")) keys.push(`    maxTokens ${x?.maxTokens} -> ${y?.maxTokens}`);
    if (full && parts.includes("messages")) {
      // message by message, content block by block: the changed span of each changed block
      const blocks = (m) => (m ?? []).flatMap((msg, i) => (typeof msg.content === "string" ? [msg.content] : msg.content ?? []).map((c, k) => [`m${i}.${k}`, norm(JSON.stringify(c))]));
      const X = new Map(blocks(x?.messages)), Y = blocks(y?.messages);
      for (const [k, t] of Y) {
        const s = X.get(k) ?? "";
        if (s === t) continue;
        let p = 0; while (p < s.length && s[p] === t[p]) p++;
        let q = 0; while (q < s.length - p && q < t.length - p && s[s.length - 1 - q] === t[t.length - 1 - q]) q++;
        const sb = s.slice(Math.max(0, p - 60), s.length - q).slice(0, 360), tb = t.slice(Math.max(0, p - 60), t.length - q).slice(0, 480);
        const id = `${sb}\u0000${tb}`;
        if (seen.has(id)) { keys.push(`    ${k}: the same change as ${seen.get(id)}`); continue; }
        seen.set(id, `${f} ${who} ${k}`);
        keys.push(`    ${k} base: …${sb}…\n    ${k} t20 : …${tb}…`);
      }
      for (const k of X.keys()) if (!Y.some(([kk]) => kk === k)) keys.push(`    ${k} only in base`);
    }
  }
  const nd = keys.filter((k) => k.startsWith("#")).length;
  console.log(`${f} ${nd}/${n} differ${A.requests.length !== B.requests.length ? ` (count ${A.requests.length} -> ${B.requests.length})` : ""}`);
  for (const k of keys) console.log(`  ${k}`);
}

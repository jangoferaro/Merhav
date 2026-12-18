// T15: compare two t14-handoff capture dirs, normalising only per-run ids (hex, uuid, piece/job ids) and timings.
import fs from "node:fs";
const [a, b, only] = process.argv.slice(2);
const norm = (t) => t
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<uuid>")
  .replace(/\b[0-9a-f]{16,40}\b/g, "<hex>")
  .replace(/\b(pr|job|aj|p|m|dc|req)_[A-Za-z0-9-]{6,}/g, "$1_<id>")
  .replace(/in \d+ ms/g, "in <n> ms").replace(/\d+ ms\b/g, "<n> ms");
let total = 0, differ = 0;
for (const f of fs.readdirSync(a).filter((f) => f.endsWith(".json") && (!only || f.includes(only))).sort()) {
  if (!fs.existsSync(`${b}/${f}`)) { console.log(f, "missing in after"); continue; }
  const A = JSON.parse(fs.readFileSync(`${a}/${f}`)), B = JSON.parse(fs.readFileSync(`${b}/${f}`));
  const n = Math.max(A.requests.length, B.requests.length);
  let d = 0;
  for (let i = 0; i < n; i++) if (!A.requests[i] || !B.requests[i] || norm(JSON.stringify(A.requests[i])) !== norm(JSON.stringify(B.requests[i]))) d++;
  const rest = (o) => { const { requests, ...r } = o; return norm(JSON.stringify(r)); };
  total += n; differ += d;
  console.log(f, `${d}/${n} requests differ`, rest(A) === rest(B) ? "· outcome identical" : "· OUTCOME DIFFERS");
}
console.log(`TOTAL ${differ}/${total} differ`);

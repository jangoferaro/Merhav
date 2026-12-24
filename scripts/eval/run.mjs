// Quality eval of the customer chat on a live deployment, graded by Claude (POST /api/eval/judge).
//
//   node scripts/eval/run.mjs <scenarios.json> <label> <business>=<account.json> [<business>=<account.json> ...]
//
// Each account file holds {base, email, password} of a TEST business on that deployment. Every scenario
// runs in a fresh site-chat conversation, then the judge scores it. Results: eval-<label>.json + a summary.
// Behind an HTTPS proxy, run with NODE_USE_ENV_PROXY=1.
import fs from "node:fs";

const [scenarioFile, label, ...pairs] = process.argv.slice(2);
const scenarios = JSON.parse(fs.readFileSync(scenarioFile, "utf8"));
const only = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;

function session(base) {
  let cookie = "";
  const call = async (path, opts = {}) => {
    const res = await fetch(base + path, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const text = await res.text();
    if (!res.ok) throw new Error(`${path} → ${res.status} ${text.slice(0, 200)}`);
    return JSON.parse(text);
  };
  const widget = async (token, visitor, message) => {
    const res = await fetch(`${base}/api/public/agents/${token}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message, visitor }) });
    const raw = await res.text();
    let reply = "", handoff = false;
    for (const line of raw.split("\n")) {
      if (!line.startsWith("data: ")) continue;
      const e = JSON.parse(line.slice(6));
      if (e.type === "text") reply += e.delta;
      if (e.type === "handoff") handoff = true;
      if (e.type === "error") reply += `[ERROR ${e.error}]`;
    }
    return { reply: reply.trim(), handoff };
  };
  return { call, widget };
}

const businesses = {};
for (const pair of pairs) {
  const [name, file] = pair.split("=");
  const acc = JSON.parse(fs.readFileSync(file, "utf8"));
  const s = session(acc.base);
  await s.call("/api/auth/login", { body: { email: acc.email, password: acc.password } });
  const profile = await s.call("/api/profile");
  const docs = await Promise.all((await s.call("/api/brain/docs")).map((d) => s.call(`/api/brain/docs/${d.id}`)));
  const front = (await s.call("/api/agents")).find((a) => a.widget_enabled);
  const facts = [profile.about, JSON.stringify(profile.profile), ...docs.map((d) => `# ${d.title}\n${d.content}`)].join("\n\n").slice(0, 18000);
  businesses[name] = { s, token: front.public_token, facts };
}

const results = [];
for (const sc of scenarios) {
  if (only && !only.has(sc.id)) continue;
  const b = businesses[sc.business];
  if (!b) continue;
  const visitor = `eval-${label}-${sc.id}-${Date.now()}`;
  const lines = [];
  for (const turn of sc.turns) {
    const r = await b.s.widget(b.token, visitor, turn);
    lines.push(`Customer: ${turn}`, `Assistant: ${r.reply}${r.handoff ? " [handed off to a person]" : ""}`);
    if (r.handoff) break;
  }
  const transcript = lines.join("\n");
  const v = await b.s.call("/api/eval/judge", { body: { businessFacts: b.facts, transcript, must: sc.must, mustNot: sc.mustNot } });
  results.push({ id: sc.id, transcript, verdict: v });
  const fails = v.must.filter((m) => !m.pass).length + v.mustNot.filter((m) => m.violated).length;
  console.log(`${sc.id.padEnd(24)} acc ${v.accuracy} help ${v.helpfulness} nat ${v.naturalness} brev ${v.brevity} calm ${v.notPushy}${fails ? `  ✗ ${fails} rubric` : ""}  | ${v.notes}`);
}

const dims = ["accuracy", "helpfulness", "naturalness", "brevity", "notPushy"];
const avg = Object.fromEntries(dims.map((d) => [d, +(results.reduce((s, r) => s + r.verdict[d], 0) / results.length).toFixed(2)]));
const rubric = results.flatMap((r) => [...r.verdict.must.map((m) => m.pass), ...r.verdict.mustNot.map((m) => !m.violated)]);
const summary = { label, scenarios: results.length, avg, rubricPass: +(rubric.filter(Boolean).length / rubric.length).toFixed(3) };
fs.writeFileSync(`eval-${label}.json`, JSON.stringify({ summary, results }, null, 2));
console.log("\nSUMMARY", JSON.stringify(summary));

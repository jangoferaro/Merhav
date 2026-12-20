/**
 * Free reproduction of a recorded follow-up run that stopped on its budget (no key, no network, $0).
 *
 *   tsx scripts/tamar/cert/spot/stopReplay.mts <recordedRunDir> <caseDir> <outDir>
 *
 * <recordedRunDir> is one case of a real run (runs/<id>: records.json, ledger.jsonl, result.json). Turn 1 is restored
 * as the follow-ups spot test restores it (run-one.mts --restore: the recorded tool calls through the real product, zero
 * usage, checked by restoreCheck.ts against the work really delivered). Turn 2 sends the recorded tool calls of the run's
 * own turn 2, in order, each step reporting the usage the real step was billed (replay.ts recordedUsage, the run's
 * ledger.jsonl), under the same cap and the same spend guard (run-one.mts --cap-usd), so the guard stops where it
 * stopped in the real run. What the product does at that stop (the owner's answer) is what this shows.
 *
 * A replay sends what the real model sent; it cannot show what the model would choose on a product that answers
 * differently. The plan and the run-one output are written under <outDir>.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

const [runDir, caseDir, outDir] = process.argv.slice(2).filter((a) => !a.startsWith("--")).map((a) => path.resolve(a));
// --turn2=<file.json>: turn 2's steps as a plan gives them ({ steps, critiques, final, finalUsageOf }), instead of the
// recorded calls exactly (used to show what the product does when it refuses a recorded call: the steps after it are
// the product's own next step, said in that file). The usage stays the recorded one (recordedUsage, ledgerTurn 2).
const turn2Arg = process.argv.slice(2).find((a) => a.startsWith("--turn2="))?.slice("--turn2=".length);
const turn2 = turn2Arg ? (JSON.parse(fs.readFileSync(path.resolve(turn2Arg), "utf8")) as Record<string, unknown>) : null;
if (!runDir || !caseDir || !outDir) {
  console.error("usage: stopReplay.mts <recordedRunDir> <caseDir> <outDir>");
  process.exit(2);
}
type Block = { type: string; name?: string; text?: string };
type Msg = { role: string; content: string | Block[] };
const ledger = path.join(runDir, "ledger.jsonl");
const rec = JSON.parse(fs.readFileSync(path.join(runDir, "records.json"), "utf8")) as { conversation: Msg[] };
const result = JSON.parse(fs.readFileSync(path.join(runDir, "result.json"), "utf8")) as { caps: { perArmUsd: number; pictureAllowanceUsd: number }; setup: { pictureService: string }; turns: { n: number; text: string }[] };
const conv = rec.conversation;
fs.mkdirSync(outDir, { recursive: true });
// A turn that ended with an error kept only what its loop appended (run-one.mts: e.appended): the owner's own message of
// that turn is not in the stored conversation. It is put back here, from result.json (the text the runner sent), right
// after the previous turn's closing answer (the first assistant message without a tool call), so the turns are counted
// as they happened. The archive itself is never changed: the plan points at this copy.
const isOwner = (m: Msg) => m.role === "user" && (typeof m.content === "string" || (Array.isArray(m.content) && m.content.some((b) => b.type === "text") && !m.content.some((b) => b.type === "tool_result")));
const ownerCount = conv.filter(isOwner).length;
let inserted: number | null = null;
if (ownerCount < result.turns.length) {
  const closing = conv.findIndex((m, i) => i > 0 && m.role === "assistant" && Array.isArray(m.content) && !m.content.some((b) => b.type === "tool_use"));
  if (closing < 0 || ownerCount !== result.turns.length - 1) throw new Error("cannot place the missing owner message");
  inserted = closing + 1;
  conv.splice(inserted, 0, { role: "user", content: result.turns[ownerCount].text });
}
// The copy sits in a folder that is the recorded run's otherwise (its result.json, pictures and layered assets, linked),
// so the restore check (restoreCheck.ts recordedSide) reads the recorded delivery as it was.
const recDir = path.join(outDir, "recorded");
fs.rmSync(recDir, { recursive: true, force: true });
fs.mkdirSync(recDir, { recursive: true });
for (const f of ["result.json", "pictures", "data"]) fs.symlinkSync(path.join(runDir, f), path.join(recDir, f));
const records = path.join(recDir, "records.json");
fs.writeFileSync(records, JSON.stringify(rec));
// The owner's messages (a user message with text and no tool result), as replay.ts counts them.
const owners = conv.map((m, i) => ({ m, i })).filter(({ m }) => m.role === "user" && (typeof m.content === "string" || (Array.isArray(m.content) && m.content.some((b) => b.type === "text") && !m.content.some((b) => b.type === "tool_result"))));
const turnOf = (t: number) => {
  const from = owners[t - 1].i;
  const to = owners[t]?.i ?? conv.length;
  const msgs = conv.slice(from + 1, to).map((m, k) => ({ m, i: from + 1 + k }));
  const steps = msgs.filter(({ m }) => m.role === "assistant" && Array.isArray(m.content) && m.content.some((b) => b.type === "tool_use")).map(({ i }) => ({ msg: i }));
  const last = [...msgs].reverse().find(({ m }) => m.role === "assistant" && Array.isArray(m.content) && !m.content.some((b) => b.type === "tool_use"));
  const final = last ? (last.m.content as Block[]).map((b) => (b.type === "text" ? b.text : "")).join("") : "";
  return { steps, final };
};
// A --turn2 file names messages by their index in the recorded records.json; in the copy every message from the
// inserted owner message on sits one further.
const shift = (n: unknown) => (typeof n === "number" && inserted !== null && n >= inserted ? n + 1 : n);
const turn2Spec = turn2 && {
  ...turn2,
  steps: (turn2.steps as Record<string, unknown>[]).map((st) => ({ ...st, ...("msg" in st ? { msg: shift(st.msg) } : {}), ...("usageOf" in st ? { usageOf: shift(st.usageOf) } : {}) })),
  ...("finalUsageOf" in turn2 ? { finalUsageOf: shift(turn2.finalUsageOf) } : {}),
};
const t1 = turnOf(1);
const t2 = turnOf(2);
const plan = {
  note: "Generated by stopReplay.mts: turn 1 restored (zero usage), turn 2 the recorded calls with the recorded per-step usage (ledgerTurn 2).",
  records,
  zeroUsage: true,
  ledger,
  ledgerTurn: 2,
  turns: { "1": { steps: t1.steps, final: t1.final }, "2": { steps: t2.steps, recordedUsage: 1, final: t2.final || "(replay: the recorded turn never answered)", ...(turn2Spec ?? {}) } },
};
const planFile = path.join(outDir, "plan.json");
fs.writeFileSync(planFile, JSON.stringify(plan, null, 1));
// The case as the real run had it: its picture service and allowance (result.json), the cap given on the command line.
const caseCopy = path.join(outDir, "case");
fs.rmSync(caseCopy, { recursive: true, force: true });
fs.cpSync(caseDir, caseCopy, { recursive: true });
const cj = JSON.parse(fs.readFileSync(path.join(caseCopy, "case.json"), "utf8")) as Record<string, unknown>;
fs.writeFileSync(path.join(caseCopy, "case.json"), JSON.stringify({ ...cj, pictureService: result.setup.pictureService, pictureAllowanceUsd: result.caps.pictureAllowanceUsd }, null, 1));
const sha = crypto.createHash("sha256").update(fs.readFileSync(records)).digest("hex");
const run = path.join(outDir, "run");
const env: Record<string, string> = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...(process.env.PLAYWRIGHT_BROWSERS_PATH ? { PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH } : {}), NODE_ENV: "test", TAMAR_GUIDANCE: "off", CERT_IMAGES_SEEN: "1", REPLAY_PLAN: planFile, ...(process.env.DESIGN_REQUEST_PLAN ? { DESIGN_REQUEST_PLAN: process.env.DESIGN_REQUEST_PLAN } : {}) };
const tsx = path.resolve("node_modules/.bin/tsx");
const t0 = Date.now();
const r = spawnSync(tsx, ["scripts/tamar/cert/run-one.mts", caseCopy, run, `--cap-usd=${result.caps.perArmUsd}`, "--dry", "--script=scripts/tamar/cert/spot/replay.ts", `--restore=${planFile}`, "--restore-turns=1", `--restore-sha256=${sha}`], { env, encoding: "utf8", maxBuffer: 1 << 28 });
fs.writeFileSync(path.join(outDir, "run.log"), `${r.stdout}\n--- stderr\n${r.stderr}\nexit ${r.status}\n`);
const res = fs.existsSync(path.join(run, "result.json")) ? (JSON.parse(fs.readFileSync(path.join(run, "result.json"), "utf8")) as { turns: { n: number; reply: string; error: string; tools: string[] }[]; restored?: { check?: { ok: boolean } }; cost?: { guardUsd?: number } }) : null;
const t = res?.turns.find((x) => x.n === 2);
const lines = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { usd: number }) : []);
const spent = lines(path.join(run, "ledger.jsonl")).reduce((s, x) => s + x.usd, 0);
const summary = { insertedOwnerMessageAt: inserted, exit: r.status, seconds: Math.round((Date.now() - t0) / 1000), restoreOk: res?.restored?.check?.ok ?? null, turn2: t ? { tools: t.tools, steps: t.tools.length, error: t.error, reply: t.reply } : null, guardSpentUsd: Math.round(spent * 1e4) / 1e4 };
fs.writeFileSync(path.join(outDir, "summary.json"), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));

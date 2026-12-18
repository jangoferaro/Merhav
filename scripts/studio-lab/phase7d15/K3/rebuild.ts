/**
 * 7D.17-N5: rebuild a sealed run from its saved data only (no model, no network, no money) and reconcile every
 * metered record with the product's budget ledger.
 *
 * For the 7D.16 Hebrew pilot (docs/agents-audit/7d16/pilot/reveal/sealed.json): 100 records were sealed for 50 API
 * requests. Each record is classified (meter.ts classifyRecords):
 *   unique            one record per API request (36 agent calls + 14 judge calls);
 *   zero_shadow       the inner messages.create({stream:true}) of a streamed agent call: 0 tokens, $0 (36);
 *   priced_duplicate  the inner messages.create of the judge's messages.parse: same request, same usage, priced again (14).
 * The ledger holds each request once (llm.ts recordUsage after budgeted()), so unique records == ledger; the excess of
 * the meter is exactly the priced duplicates (the judge), the zero shadows add $0.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { classifyRecords, sum, uniqueCalls, type CallRec } from "./meter";
import { revealSealed, type SealedRun } from "./harness";
import { armLeaks } from "./redact";
import { REQUIRED_FACTS } from "./judge";

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export function reconcile(calls: CallRec[], ledgerUsd: number) {
  const k = classifyRecords(calls);
  const group = (phase: string, kind: string) => k.filter((x) => x.rec.phase === phase && x.kind === kind).map((x) => x.rec);
  const row = (label: string, cs: CallRec[]) => ({ label, records: cs.length, input: cs.reduce((a, c) => a + c.input, 0), output: cs.reduce((a, c) => a + c.output, 0), cacheWrite: cs.reduce((a, c) => a + c.cacheWrite, 0), cacheRead: cs.reduce((a, c) => a + c.cacheRead, 0), usd: sum(cs).usd });
  const rows = [
    row("agent, unique (the streamed request, real usage)", group("agent", "unique")),
    row("agent, zero shadow (inner create of stream: no usage)", group("agent", "zero_shadow")),
    row("judge, unique (the parse request)", group("judge", "unique")),
    row("judge, priced duplicate (inner create of parse: same usage)", group("judge", "priced_duplicate")),
  ];
  const other = k.filter((x) => !["agent", "judge"].includes(x.rec.phase) || (x.rec.phase === "agent" && x.kind === "priced_duplicate") || (x.rec.phase === "judge" && x.kind === "zero_shadow"));
  if (other.length) rows.push(row("other", other.map((x) => x.rec)));
  const unique = uniqueCalls(calls);
  const allUsd = sum(calls).usd;
  const uniqueUsd = sum(unique).usd;
  const perCall = k
    .map((x) => ({ seq: x.rec.seq ?? null, case: x.rec.case, arm: x.rec.arm, phase: x.rec.phase, kind: x.kind, twinOfSeq: x.twinSeq, request: x.rec.requestHash.slice(0, 10), input: x.rec.input, output: x.rec.output, cacheWrite: x.rec.cacheWrite, cacheRead: x.rec.cacheRead, usd: r6(x.rec.usd), latencyMs: x.rec.latencyMs }))
    .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  // every unique request appears once more at most, as its twin (never twice, never as an orphan)
  const twins = new Map<number, number>();
  for (const x of k) if (x.twinSeq !== null) twins.set(x.twinSeq, (twins.get(x.twinSeq) ?? 0) + 1);
  const twinCheck = { everyDuplicateHasItsRequest: k.filter((x) => x.kind !== "unique").every((x) => unique.some((u) => u.seq === x.twinSeq)), noRequestDuplicatedTwice: [...twins.values()].every((n) => n === 1) };
  return {
    records: calls.length,
    uniqueRequests: unique.length,
    rows,
    allRecordsUsd: allUsd,
    uniqueUsd,
    ledgerUsd,
    uniqueMinusLedgerUsd: r6(uniqueUsd - ledgerUsd),
    excessUsd: r6(allUsd - uniqueUsd),
    excessIsJudgeDuplicatesUsd: rows[3].usd,
    twinCheck,
    perCall,
  };
}

/** The blind artifacts of a sealed run, scanned for arm leaks (the turn ids of the run when it stored them). */
export function leakAudit(files: string[], arms: string[], ids: string[] = []) {
  return files.filter((f) => fs.existsSync(f)).map((f) => ({ file: f, leaks: armLeaks(fs.readFileSync(f, "utf8"), { arms, ids }) }));
}

export function rebuild(sealedFile: string, out: string, sealFile?: string) {
  const text = fs.readFileSync(sealedFile, "utf8");
  if (sealFile) {
    const want = fs.readFileSync(sealFile, "utf8").split(/\s+/)[0];
    if (sha(text) !== want) throw new Error(`K3 rebuild: ${sealedFile} does not match its seal ${sealFile}.`);
  }
  const s = JSON.parse(text) as SealedRun & { judgeFacts?: unknown };
  fs.mkdirSync(out, { recursive: true });
  const rv = revealSealed(s, out);
  const rc = reconcile(s.calls, s.ledger.totalUsd);
  // the facts the judge had: 7D.16 sealed no judge facts; its judgePrompt sent services, staff, tomorrow, owed and the
  // standing rule only (judge.ts at 4f3e541, line 96), so every required business fact below was missing
  const judgeHadFullFacts = !!s.judgeFacts;
  const missingForJudge = judgeHadFullFacts ? [] : [...REQUIRED_FACTS].filter((x) => x !== "services");
  const dir = path.dirname(sealedFile);
  const pilotDir = path.dirname(dir);
  const leaks = leakAudit([path.join(pilotDir, "blind.html"), path.join(pilotDir, "transcripts.md")], s.arms.map((a) => a.id));
  const summary = {
    sealed: sealedFile,
    seal: sha(text),
    records: rc.records,
    uniqueRequests: rc.uniqueRequests,
    byKind: rc.rows.map((r) => `${r.label}: ${r.records} records, $${r.usd}`),
    allRecordsUsd: rc.allRecordsUsd,
    uniqueUsd: rc.uniqueUsd,
    ledgerUsd: rc.ledgerUsd,
    excessUsd: rc.excessUsd,
    excessIsJudgeDuplicatesUsd: rc.excessIsJudgeDuplicatesUsd,
    outcomes: rv.outcomes,
    overhead: rv.overhead.map((x) => `${x.case} ${x.delta >= 0 ? "+" : ""}${x.delta}`),
    judgeHadFullFacts,
    missingForJudge,
    leaks: leaks.map((l) => `${path.basename(l.file)}: ${l.leaks.join("; ") || "none"}`),
  };
  fs.writeFileSync(path.join(out, "reconciliation.json"), JSON.stringify({ summary, reconciliation: rc, leaks }, null, 1));
  const md = [
    `# Reconciliation of ${path.relative(process.cwd(), sealedFile)} (rebuilt from the saved data; no model, no money)`,
    "",
    `Seal: \`${summary.seal}\`${sealFile ? " (matches its SEAL file)" : ""}. Records: **${rc.records}**; API requests: **${rc.uniqueRequests}**.`,
    "",
    "| kind | records | input | output | cache write | cache read | USD |",
    "|---|---|---|---|---|---|---|",
    ...rc.rows.map((r) => `| ${r.label} | ${r.records} | ${r.input} | ${r.output} | ${r.cacheWrite} | ${r.cacheRead} | ${r.usd} |`),
    `| **all records (the 7D.16 meter)** | ${rc.records} | | | | | **${rc.allRecordsUsd}** |`,
    `| **one record per request** | ${rc.uniqueRequests} | | | | | **${rc.uniqueUsd}** |`,
    `| **budget ledger (product)** | | | | | | **${rc.ledgerUsd}** |`,
    "",
    `Unique requests minus ledger: $${rc.uniqueMinusLedgerUsd}. Meter excess: $${rc.excessUsd}, of which judge priced duplicates $${rc.excessIsJudgeDuplicatesUsd}; zero shadows $0.`,
    `Twin check: every duplicate points to its request: ${rc.twinCheck.everyDuplicateHasItsRequest}; no request recorded more than twice: ${rc.twinCheck.noRequestDuplicatedTwice}.`,
    "",
    "## Every record",
    "",
    "| seq | case | arm | phase | kind | twin of seq | request | in | out | cw | cr | USD | ms |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...rc.perCall.map((c) => `| ${c.seq} | ${c.case} | ${c.arm} | ${c.phase} | ${c.kind} | ${c.twinOfSeq ?? ""} | ${c.request} | ${c.input} | ${c.output} | ${c.cacheWrite} | ${c.cacheRead} | ${c.usd} | ${c.latencyMs} |`),
    "",
  ].join("\n");
  fs.writeFileSync(path.join(out, "RECONCILIATION.md"), md);
  if (!judgeHadFullFacts)
    fs.appendFileSync(
      path.join(out, "REVEAL.md"),
      `\n\n## Validity under the 7D.17 rules\n\nThis run's judge was not given ${missingForJudge.join(", ")} (nor the tool arguments, and only 160 characters of each tool result). Under the 7D.17 rules a verdict needs those facts: none of the ${s.judged.length} verdicts above is valid evidence for either arm, the "real tie" rows included. They are shown as judged, with the inconsistent ones no longer counted as ties.\n`
    );
  return { summary, reconciliation: rc, reveal: rv };
}

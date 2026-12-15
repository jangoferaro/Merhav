/** 7D.12: the staged routing experiment's costs and caps (no calls). npx tsx scripts/studio-lab/phase7d12/routing/print-plan.mts [out.json] */
import fs from "node:fs";
import { minimalPlan } from "../../phase7d11/routing/stages";
import { s3Plan, studioStage, agentStage } from "./plan";

const old = minimalPlan();
const A1 = studioStage("S1");
const A2 = studioStage("S2");
const A3 = s3Plan(["opus", "sonnet", "luna"]);
const A3min = s3Plan(["opus", "sonnet"]);
const B1 = agentStage("B1 customer roles: Haiku vs Opus", 24, ["opus", "haiku"], 24);
const B2 = agentStage("B2 only roles Haiku failed: Sonnet", 24, ["sonnet"], 24);
const capA12 = Math.ceil((A1.worst + A2.worst + 0.3) * 10) / 10;
const out = {
  corrected7d11: { S1: { before: old.S1.expected, now: A1.expected }, S2: { before: old.S2.expected, now: A2.expected }, S3: { before: old.S3.expected, now: A3.expected } },
  studio: { A1, A2, A12: { expected: Math.round((A1.expected + A2.expected) * 100) / 100, worst: Math.round((A1.worst + A2.worst) * 100) / 100, capUsd: capA12 }, A3, A3min },
  agents: { B1, B2 },
};
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));

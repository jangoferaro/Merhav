/**
 * V2: the preflight for the lab (preflight.ts). Run on the experimenter's checkout, at the exact commit pushed to the
 * lab, with the opened cases and materials of both markets. Prints counts only, never brief content.
 *
 *   tsx scripts/tamar/cert/preflight.mts <casesDir> <outFile>
 */
import fs from "node:fs";
import path from "node:path";
import { buildPreflight } from "./preflight";
import { V2_DEFAULTS } from "./v2";
import type { ArmsFile } from "./switches";
import type { Plan } from "./guards";

const [casesDir, outFile] = process.argv.slice(2);
if (!casesDir || !outFile) throw new Error("usage: preflight.mts <casesDir> <outFile>");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const arms = JSON.parse(fs.readFileSync(path.join(root, "scripts/tamar/cert/arms.json"), "utf8")) as ArmsFile;
const plan = JSON.parse(fs.readFileSync(path.join(root, V2_DEFAULTS.plan), "utf8")) as Plan;
const { pre, problems } = await buildPreflight(root, path.resolve(casesDir), arms, plan);
fs.writeFileSync(outFile, JSON.stringify(pre, null, 1) + "\n");
const ex = (m: string) => pre.exposure[m].result;
console.log(JSON.stringify({ commit: pre.commit.slice(0, 12), files: Object.keys(pre.tree).length, arms: Object.fromEntries(Object.entries(pre.arms).map(([k, v]) => [k, v.problems.length])), exposure: Object.fromEntries(["he", "it"].map((m) => [m, { cases: pre.exposure[m].cases.length, industry: ex(m).industry.length, identity: ex(m).identity.length, similarity: ex(m).similarity.length, problems: ex(m).problems.length }])), problems: problems.length }));
process.exit(problems.length ? 2 : 0);

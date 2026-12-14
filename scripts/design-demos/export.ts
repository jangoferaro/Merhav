/**
 * 7D.2: the dashboard's data (docs/agents-audit/7d2/data.json): toolbox, school, references, demos, tests.
 *   npx vitest run server/modules/design --reporter=json --outputFile=docs/agents-audit/7d2/tests.json
 *   npx tsx scripts/design-demos/export.ts && python3 docs/agents-audit/build.py
 */
import fs from "node:fs";
import path from "node:path";
import { TOOLBOX } from "../../server/modules/design/toolbox";
import { domains } from "../../server/modules/design/school";
import { allRefs, researchFile } from "../../server/modules/design/library";

const OUT = path.resolve("docs/agents-audit/7d2");
const research = JSON.parse(fs.readFileSync(path.resolve("server/modules/design/refs/research-7d2.json"), "utf8")) as { checked_on: string; sources: { name: string; status?: string; reachable?: boolean }[] };
const refs = allRefs();
const count = (xs: string[]) => xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});
const demos = ["cafe", "perfume", "swim"].map((k) => ({ key: k, ...JSON.parse(fs.readFileSync(path.join(OUT, "demos", k, "manifest.json"), "utf8")) }));
const t = JSON.parse(fs.readFileSync(path.join(OUT, "tests.json"), "utf8")) as { numTotalTests: number; numPassedTests: number; testResults: { name: string; assertionResults: { fullName: string; status: string }[] }[] };
const data = {
  toolbox: TOOLBOX,
  school: domains().map((d) => ({ key: d.key, title: d.title, principles: d.principles.length, examples: d.examples.length, exercises: d.exercises.length, failures: d.failures.length, assessment: d.assessment.length })),
  refs: { total: refs.length, byOrigin: count(refs.map((r) => r.origin)), byStatus: count(refs.map((r) => r.status)), research: (() => { const f = researchFile(); return { checkedOn: research.checked_on, sources: f.sources, works: f.works.length, rejected: f.rejected, inFile: (JSON.parse(fs.readFileSync(path.resolve("server/modules/design/refs/research-7d2.json"), "utf8")).works ?? []).length }; })() },
  demos,
  tests: { total: t.numTotalTests, passed: t.numPassedTests, tests: t.testResults.flatMap((f) => f.assertionResults.map((a) => ({ file: path.basename(f.name), name: a.fullName, status: a.status }))) },
};
fs.writeFileSync(path.join(OUT, "data.json"), JSON.stringify(data, null, 1));
console.log("toolbox", data.toolbox.length, "school", data.school.length, "refs", data.refs.total, "tests", data.tests.passed, "/", data.tests.total);

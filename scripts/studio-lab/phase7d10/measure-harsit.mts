/**
 * 7D.10: what the new measured check says about the Harsit fix, on the frozen engine (as delivered in 7D.9) and
 * on the engine after 7D.10. No model, no render: the documents the replay wrote (as drawn, after the code's
 * own automatic fixes) and the changes Tamar sent.
 *   npx tsx scripts/studio-lab/phase7d10/measure-harsit.mts <replay dir> <label> <out.json>
 */
import fs from "node:fs";
import path from "node:path";
import { LayerDoc, LayerChange } from "../../../server/modules/visual/layers";
import { repairChanges } from "../../../server/modules/visual/docRepair";
import { verifyChanges } from "../../../server/modules/visual/verifyFix";

const [dir, label, out] = process.argv.slice(2);
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, `${label}-${f}.json`), "utf8"));
const doc = (j: { layers?: unknown; doc?: unknown }) => LayerDoc.parse(j.layers ? j : j.doc);
const sent = read("fix-0-changes-as-sent");
const changes = (repairChanges(Array.isArray(sent) ? sent : sent.changes).changes as unknown[]).map((c) => LayerChange.parse(c));
const before = doc(read("original-2-autofixed"));
const after = doc(read("fixed-2-autofixed"));
const r = verifyChanges({ before, changes, after, afterProbe: { width: 1080, height: 1350, layers: [] } });
fs.writeFileSync(out, JSON.stringify({ label, applied: r.applied, notApplied: r.notApplied, checks: r.checks }, null, 2));
console.log(r.text);

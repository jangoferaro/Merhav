/**
 * 7D.13 F: which provider models retire, when, and what this server is set to do about it.
 * Reads settings only (no key needed, nothing is called). Run where the settings live:
 *   npx tsx scripts/continuity-report.ts            # now
 *   npx tsx scripts/continuity-report.ts 2027-02-11 # as on a given day (UTC)
 */
import { continuityReport } from "../server/modules/continuity/retirements";

const day = process.argv[2];
const at = day ? Date.parse(`${day}T00:00:00Z`) : Date.now();
if (Number.isNaN(at)) throw new Error(`not a date: ${day}`);
for (const r of continuityReport(at)) {
  const succ = r.successorConfigured || "(not set)";
  console.log(`${r.status.toUpperCase().padEnd(8)} ${r.model.padEnd(18)} shuts ${r.shutdown} (${r.daysLeft} d)  in use: ${r.inUse ? "yes" : "no (setting points elsewhere)"}`);
  if (r.successorProblem) console.log(`         WARNING: ${r.successorSetting}=${r.successorConfigured} cannot replace it (${r.successorProblem}); it will be ignored`);
  console.log(`         ${r.successorSetting} = ${succ}   documented: ${r.documented.join(", ") || "none: owner decision"}`);
  console.log(`         ${r.where}`);
  if (r.note) console.log(`         ${r.note}`);
}

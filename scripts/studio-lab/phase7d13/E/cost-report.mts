/**
 * 7D.13 E: the metering report from a database file (a copy of the server's): cost per business, agent and task type
 * for one month, measured vs estimated. Reads only. Its averages replace the forecast's assumed unit sizes.
 *   npx tsx scripts/studio-lab/phase7d13/E/cost-report.mts <platform.db> [YYYY-MM] [workspace id]
 */
const [file, month = new Date().toISOString().slice(0, 7), ws] = process.argv.slice(2);
if (!file) {
  console.error("usage: cost-report.mts <platform.db> [YYYY-MM] [workspace]");
  process.exit(1);
}
const { openDb, setDb } = await import("../../../../server/db");
setDb(openDb(file));
const { costReport } = await import("../../../../server/modules/economy/costReport");
const r = costReport({ month, ws });
const $ = (x: number) => `$${x.toFixed(4)}`;
console.log(`# Model cost ${r.month} (${r.scope}): ${r.label}`);
console.log(`tasks: ${r.tasks.count}, average ${$(r.tasks.avgUsd)}, largest ${$(r.tasks.maxUsd)}`);
const sections: [string, { key: string; calls: number; usd: number; measuredUsd: number; estimatedUsd: number; name?: string; agentKey?: string }[]][] = [
  ["business", r.byBusiness],
  ["agent", r.byAgent],
  ["task type", r.byTaskType],
  ["model", r.byModel],
];
for (const [title, rows] of sections) {
  console.log(`\n## by ${title}`);
  for (const l of rows.slice(0, 40)) {
    const label = l.name ? `${l.name} (${l.agentKey})` : l.key;
    console.log(`${label.padEnd(48)} calls ${String(l.calls).padStart(6)}  ${$(l.usd)}  measured ${$(l.measuredUsd)}  estimated ${$(l.estimatedUsd)}  avg ${$(l.usd / Math.max(1, l.calls))}`);
  }
}

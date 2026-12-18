/** 7D.17-N4: evidence per scenario (tool results, calendar rows, outbox, provider), written only with N4_EVIDENCE=1. Dummy data only. */
import fs from "node:fs";
import path from "node:path";

const DIR = path.resolve(import.meta.dirname, "../../docs/agents-audit/7d17/N4/evidence");

export function evidence(name: string, data: unknown) {
  if (process.env.N4_EVIDENCE !== "1") return;
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, `${name}.json`), JSON.stringify(data, null, 1) + "\n");
}

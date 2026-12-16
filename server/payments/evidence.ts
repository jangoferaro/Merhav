/** 7D.13-C: evidence files, written only when PAY_EVIDENCE=1 (never during an ordinary test run). */
import fs from "node:fs";
import path from "node:path";

const DIR = path.resolve(import.meta.dirname, "../../docs/agents-audit/7d13/C/evidence");

export function evidence(name: string, data: unknown) {
  if (process.env.PAY_EVIDENCE !== "1") return;
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, `${name}.json`), JSON.stringify(data, null, 2) + "\n");
}

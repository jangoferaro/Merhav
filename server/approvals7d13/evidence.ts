/** 7D.13 track A: evidence files, written only when A_EVIDENCE=1 (never during an ordinary test run). */
import fs from "node:fs";
import path from "node:path";

const DIR = path.resolve(import.meta.dirname, "../../docs/agents-audit/7d13/A/evidence");

export function evidence(name: string, data: unknown) {
  if (process.env.A_EVIDENCE !== "1") return;
  fs.mkdirSync(DIR, { recursive: true });
  const tag = process.env.A_TAG ? `.${process.env.A_TAG}` : "";
  fs.writeFileSync(path.join(DIR, `${name}${tag}.json`), JSON.stringify(data, null, 2) + "\n");
}

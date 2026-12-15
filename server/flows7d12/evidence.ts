/** 7D.12 flows: evidence files, written only when FLOWS_EVIDENCE=1 (never during an ordinary test run). */
import fs from "node:fs";
import path from "node:path";

const DIR = path.resolve(import.meta.dirname, "../../docs/agents-audit/7d12/flows/evidence");

export function evidence(name: string, data: unknown) {
  if (process.env.FLOWS_EVIDENCE !== "1") return;
  fs.mkdirSync(DIR, { recursive: true });
  const tag = process.env.FLOWS_TAG ? `.${process.env.FLOWS_TAG}` : "";
  fs.writeFileSync(path.join(DIR, `${name}${tag}.json`), JSON.stringify(data, null, 2) + "\n");
}

/**
 * 7D.15-K3: the 12+12 blind cases are sealed (step 1). Only the K3 A/B harness may use them, as test inputs only.
 * This test proves they are byte-identical to the hashes recorded in docs/agents-audit/7d15/baseline/SHA256SUMS
 * (the working copy, the sealed copy, and the T4 harness files they belong to), and that the K3 harness refuses to
 * run if they changed. It reads hashes only; it never prints or parses the cases' content.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const REPO = path.resolve(import.meta.dirname, "../..");
const sums = Object.fromEntries(
  fs
    .readFileSync(path.join(REPO, "docs/agents-audit/7d15/baseline/SHA256SUMS"), "utf8")
    .split("\n")
    .map((l) => l.match(/^([0-9a-f]{64})\s+(.+)$/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => [m[2], m[1]])
);
const sha = (f: string) => crypto.createHash("sha256").update(fs.readFileSync(path.join(REPO, f))).digest("hex");

describe("7D.15-K3: sealed blind cases", () => {
  const sealed = ["scripts/studio-lab/phase7d14/T4/blind/cases.ts", "docs/agents-audit/7d15/sealed/blind-cases.ts", "scripts/studio-lab/phase7d14/T4/blind/harness.ts", "scripts/studio-lab/phase7d14/T4/blind/run.mts"];
  it.each(sealed)("%s matches its sealed sha256", (f) => {
    expect(sums[f], `${f} is listed in SHA256SUMS`).toMatch(/^[0-9a-f]{64}$/);
    expect(sha(f)).toBe(sums[f]);
  });
  it("the working copy and the sealed copy are the same file", () => {
    expect(sha(sealed[0])).toBe(sha(sealed[1]));
  });
  it("the K3 harness checks the seal before any run", async () => {
    const H = await import("../../scripts/studio-lab/phase7d15/K3/harness");
    expect(() => H.assertSealedIntact()).not.toThrow();
    expect(H.sealedHashes()[H.SEALED_CASES]).toBe(sums[H.SEALED_CASES]);
  });
});

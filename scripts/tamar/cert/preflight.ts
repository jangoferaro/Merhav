/**
 * V2 on the lab: the lab image has no git (.git is not in the build context), so the checks that read the repository
 * through git (the commit, a clean tree, which server files read each switch, the exposure check, the images tracked
 * in the repository) are run HERE, on the experimenter's checkout at the exact commit that is pushed, and written into
 * a preflight file. On the lab, run-cert accepts that file only if every code file it lists has the same sha256 in the
 * lab's copy: the same code gives the same git answers. Nothing is relaxed: every check still runs, on the full
 * repository (docs/ included, which the lab image leaves out), and any problem refuses the run there as well.
 *
 *   tsx scripts/tamar/cert/preflight.mts <casesDir> <outFile>     (opened cases with their materials, both markets)
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { listCases, sha256 } from "./lib";
import { exposureCheck, repoImageHashes, type Exposure, type Plan } from "./guards";
import { armProblems, type ArmsFile } from "./switches";

export type Preflight = {
  kind: "tamar-cert-v2-preflight";
  commit: string;
  /** sha256 of each tracked code file the lab image carries (server, shared, scripts, client, package files). */
  tree: Record<string, string>;
  arms: Record<string, { problems: string[]; switchKeys: string[]; readBy: Record<string, string[]>; modes: Record<string, string> }>;
  exposure: Record<string, { cases: string[]; result: Exposure }>;
  repoImageHashes: string[];
};

export const gitAvailable = (root: string) => spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).status === 0;

/** The files the lab image carries and the run depends on: tracked code, not docs, not tests (.dockerignore). */
// The preflight file itself is the attestation, not code it attests (a later preflight would otherwise see it "changed").
export const LAB_CODE = (f: string) => (/^(server|shared|scripts|client)\//.test(f) && !/\.test\.tsx?$/.test(f) && !/(^|\/)tests?\//.test(f) && f !== "scripts/tamar/cert/v2/PREFLIGHT.json" && f !== "scripts/tamar/cert/final/PREFLIGHT.json") || f === "package.json" || f === "package-lock.json";

export async function buildPreflight(root: string, casesDir: string, arms: ArmsFile, plan: Plan): Promise<{ pre: Preflight; problems: string[] }> {
  const git = (a: string[]) => spawnSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 }).stdout.trim();
  const problems: string[] = [];
  if (git(["status", "--porcelain", "--untracked-files=no"])) problems.push("the working tree has uncommitted changes");
  const tree: Record<string, string> = {};
  for (const f of git(["ls-files"]).split("\n").filter((f) => f && LAB_CODE(f))) {
    const p = path.join(root, f);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) tree[f] = sha256(fs.readFileSync(p));
  }
  const armsOut: Preflight["arms"] = {};
  for (const comparison of Object.keys(arms.comparisons)) {
    const c = await armProblems(root, arms, comparison);
    armsOut[comparison] = { problems: c.problems, switchKeys: c.switchKeys, readBy: c.readBy, modes: c.modes };
  }
  if (!plan.waiver || plan.waiver.scope !== "v2") problems.push("v2/plan.json carries no V2 waiver");
  const exposure: Preflight["exposure"] = {};
  for (const market of ["he", "it"]) {
    const cases = listCases(casesDir).filter((c) => c.business.market === market);
    const result = exposureCheck(root, cases, { waiver: `${plan.waiver?.date} ${plan.waiver?.by}: ${plan.waiver?.what}` });
    exposure[market] = { cases: cases.map((c) => c.meta.id), result };
    problems.push(...result.problems);
  }
  return { pre: { kind: "tamar-cert-v2-preflight", commit: git(["rev-parse", "HEAD"]), tree, arms: armsOut, exposure, repoImageHashes: [...repoImageHashes(root)].sort() }, problems };
}

/** On the lab: the code there must be byte-identical to the code the preflight was taken on. */
export function verifyPreflight(root: string, pre: Preflight): string[] {
  if (pre.kind !== "tamar-cert-v2-preflight") return ["not a V2 preflight file"];
  const bad: string[] = [];
  for (const [f, h] of Object.entries(pre.tree)) {
    const p = path.join(root, f);
    if (!fs.existsSync(p)) bad.push(`${f}: missing`);
    else if (sha256(fs.readFileSync(p)) !== h) bad.push(`${f}: changed`);
  }
  if (Object.keys(pre.tree).length < 100) bad.push("the preflight lists too few files to stand for the code");
  return bad;
}

/**
 * Tamar certification (T8): the arms' switches, checked against the product before anything runs. No model, no network.
 *
 * - A switch counts as "read by the product" only if a non-test file under server/ reads it as an environment
 *   variable (`process.env.NAME` or `process.env["NAME"]`). A comment or a doc that names it does not count.
 * - TAMAR_GUIDANCE is interpreted with the product's own parser (server/profession/design/mode.ts systemTamarMode):
 *   a value the product does not know ("on", "yes", a typo) is "off" there, so an arm meant to be the candidate would
 *   silently be the baseline. The harness refuses that.
 * - The readability gate (T5) is product behaviour with no switch: it runs in every arm. An arm that sets any variable
 *   the gate's files read would make the gate differ between arms, so that is refused too.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** The guidance switch (T2). Values the product knows: off | shadow | apply. */
export const GUIDANCE = "TAMAR_GUIDANCE";
/** The optional post-fix look (T6; being built). Optional third configuration, compared against the candidate. */
export const POSTFIX = "TAMAR_POSTFIX_LOOK";
/** The readability gate's files (T5, docs/agents-audit/tamar/T5/READABILITY.md): no switch, in both arms. */
export const GATE_FILES = ["server/modules/design/readability.ts", "server/modules/design/techCheck.ts", "server/modules/design/autofix.ts", "server/modules/design/delivery.ts", "server/modules/design/ownerMessage.ts", "server/studio/render.ts", "server/modules/visual/layers.ts"];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const readRe = (k: string) => new RegExp(`process\\.env(\\.${esc(k)}\\b|\\[\\s*["'\`]${esc(k)}["'\`]\\s*\\])`);

/** Non-test files under server/ that read `name` from the environment (git-tracked files of the checkout). */
export function serverReads(root: string, name: string): string[] {
  const r = spawnSync("git", ["grep", "-l", "-F", name, "--", "server"], { cwd: root, encoding: "utf8" });
  return r.stdout
    .split("\n")
    .filter((f) => f && !/\.test\.ts$/.test(f) && !/\/tests?\//.test(f))
    .filter((f) => readRe(name).test(fs.readFileSync(path.join(root, f), "utf8")));
}

/** Environment variables the readability gate's files read. */
export function gateEnv(root: string): string[] {
  const out = new Set<string>();
  for (const f of GATE_FILES) {
    const p = path.join(root, f);
    if (!fs.existsSync(p)) continue;
    for (const m of fs.readFileSync(p, "utf8").matchAll(/process\.env(?:\.([A-Z0-9_]+)|\[\s*["'`]([A-Z0-9_]+)["'`]\s*\])/g)) out.add(m[1] ?? m[2]);
  }
  return [...out].sort();
}

/** What the product makes of TAMAR_GUIDANCE in an environment (the product's own parser, not a copy of it). */
export async function guidanceMode(env: Record<string, string | undefined>): Promise<"off" | "shadow" | "apply"> {
  const { systemTamarMode } = await import("../../../server/profession/design/mode");
  const before = process.env[GUIDANCE];
  try {
    if (env[GUIDANCE] === undefined) delete process.env[GUIDANCE];
    else process.env[GUIDANCE] = env[GUIDANCE];
    return systemTamarMode();
  } finally {
    if (before === undefined) delete process.env[GUIDANCE];
    else process.env[GUIDANCE] = before;
  }
}

export type ArmCfg = { env: Record<string, string>; he?: string; optional?: boolean };
export type ArmsFile = { common: { env: Record<string, string> }; configs: Record<string, ArmCfg>; comparisons: Record<string, [string, string]> };

/**
 * Every reason the comparison `cmp` may not run (empty = it may). The same checks in dry and real mode: a dry run
 * with a switch the product does not read would "prove" a wiring that does not exist.
 */
export async function armProblems(root: string, arms: ArmsFile, cmp: string): Promise<{ problems: string[]; switchKeys: string[]; readBy: Record<string, string[]>; modes: Record<string, string> }> {
  const problems: string[] = [];
  const pair = arms.comparisons[cmp];
  if (!pair) return { problems: [`no comparison "${cmp}" in arms.json (known: ${Object.keys(arms.comparisons).join(", ")})`], switchKeys: [], readBy: {}, modes: {} };
  const [a, b] = pair.map((n) => arms.configs[n]);
  if (!a || !b) problems.push(`comparison "${cmp}" names an unknown configuration`);
  if (!a || !b) return { problems, switchKeys: [], readBy: {}, modes: {} };
  const switchKeys = [...new Set([...Object.keys(a.env), ...Object.keys(b.env)])].sort();
  if (!switchKeys.length || switchKeys.every((k) => a.env[k] === b.env[k])) problems.push("the two arms do not differ");
  for (const k of switchKeys) if (k in arms.common.env) problems.push(`${k} is both common and per arm`);
  const readBy = Object.fromEntries(switchKeys.map((k) => [k, serverReads(root, k)]));
  for (const k of switchKeys) if (!readBy[k].length) problems.push(`the switch ${k} is not read anywhere under server/ (a switch nobody reads makes two identical arms)`);
  const modes: Record<string, string> = {};
  if (switchKeys.includes(GUIDANCE)) {
    for (const n of pair) modes[n] = await guidanceMode({ ...arms.common.env, ...arms.configs[n].env });
    for (const n of pair) {
      const v = arms.configs[n].env[GUIDANCE];
      if (v !== undefined && modes[n] !== v.trim()) problems.push(`${n}: ${GUIDANCE}=${v} is "${modes[n]}" for the product (it knows off, shadow, apply)`);
    }
  }
  if (cmp === "main") {
    if (modes[pair[0]] !== "off") problems.push(`the baseline must be today's designer (${GUIDANCE}=off), not "${modes[pair[0]]}"`);
    if (modes[pair[1]] !== "apply") problems.push(`the candidate must be ${GUIDANCE}=apply, not "${modes[pair[1]]}"`);
  }
  const gate = gateEnv(root);
  for (const n of pair) for (const k of Object.keys(arms.configs[n].env)) if (gate.includes(k)) problems.push(`${n} sets ${k}, which the readability gate reads: the gate must be the same product behaviour in both arms`);
  return { problems, switchKeys, readBy, modes };
}

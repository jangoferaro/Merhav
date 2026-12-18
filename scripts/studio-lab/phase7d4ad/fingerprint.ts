/**
 * 7D.4 part 6 freeze: one fingerprint (sha256) for everything that decides how the designer turns a photo into an ad.
 * Taken before the briefs arrive (freeze.json in this folder); the designer run recomputes it and refuses to
 * start if anything changed. A later fix is a new experiment round with a new freeze, never a silent change.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const sha = (b: string | Buffer) => crypto.createHash("sha256").update(b).digest("hex");
const walk = (p: string): string[] =>
  fs.statSync(p).isDirectory()
    ? fs
        .readdirSync(p)
        .filter((n) => n !== "tests" && n !== "__pycache__")
        .sort()
        .flatMap((n) => walk(path.join(p, n)))
    : [p];

/** The code and knowledge that make up the photo-to-ad designer, by group (paths are relative to the repo root). */
export const FROZEN = {
  agent: ["shared/team/he.ts", "shared/team/it.ts", "shared/team/types.ts", "server/modules/agents.ts", "server/upgrades/releases.ts", "server/upgrades/catalog.ts", "server/upgrades/coreRules.ts"],
  tools: [
    "server/modules/design/tools.ts",
    "server/modules/design/adTools.ts",
    "server/modules/design/adJob.ts",
    "server/modules/design/visualTools.ts",
    "server/modules/design/toolbox.ts",
    "server/modules/design/directions.ts",
    "server/modules/design/visualLanguage.ts",
    "server/modules/design/learnings.ts",
    "server/modules/design/fonts.ts",
    "server/modules/design/glossary.ts",
    "server/modules/design/autofix.ts",
    "server/modules/design/ownerWords.ts",
    // 7D.5: delivery requirements, concepts and references, real tool availability
    "server/modules/design/delivery.ts",
    "server/modules/design/concepts.ts",
    "server/modules/design/studioStatus.ts",
    "server/modules/tools.ts",
    "server/modules/studio/render.ts",
    "server/modules/studio/production.ts",
    "server/modules/studio/productionTools.ts",
    // 7D.5-D: stages and the job card, references passed to the team, the loop's savings
    "server/modules/design/adStages.ts",
    "server/modules/design/refVisuals.ts",
    "server/modules/economy/loopSavings.ts",
    // 7D.8: the reduced pipeline (fix step) and the owner message written by code
    "server/modules/design/pipeline.ts",
    "server/modules/design/ownerMessage.ts",
    "scripts/studio-lab/phase7d8/harsit-fix.mts",
    "scripts/studio-lab/phase7d9/run02",
    // 7D.10: the kinds of fix, the scripted model of the dry run, the strict readiness rule
    "server/modules/design/fixTypes.ts",
    "scripts/studio-lab/phase7d8/scripted8.ts",
    "scripts/studio-lab/phase7d10/readinessRule.ts",
    // 7D.11: the model-routing experiment (stages, router, runners) stays as tested until it runs
    "scripts/studio-lab/phase7d11/routing",
    // 7D.12: the dry runner of the acceptance test (a business with or without a photo, fake picture service)
    "scripts/studio-lab/phase7d12/studio-dry.mts",
    // Tamar/Giada track: the shared profession core with its he/it locale layers, and the readability gate
    "server/profession",
    "server/modules/design/readability.ts",
    "scripts/studio-lab/phase7d12/convert-brief.mts",
  ],
  visual: ["server/modules/visual"],
  knowledge: ["server/modules/design/school.ts", "server/modules/design/library.ts", "server/modules/design/school", "server/modules/design/refs"],
  critic: ["server/modules/design/blindCritic.ts", "server/modules/design/techCheck.ts"],
  runtime: ["server/llm.ts", "server/env.ts", "server/modules/economy/budget.ts", "server/modules/economy/outputBudget.ts", "server/evals/spendGuard.ts"],
};

export async function fingerprint(root = process.cwd()) {
  const groups: Record<string, { files: number; sha256: string }> = {};
  const files: Record<string, string> = {};
  for (const [g, list] of Object.entries(FROZEN)) {
    const all = list.flatMap((p) => (fs.existsSync(path.join(root, p)) ? walk(path.join(root, p)) : []));
    const h = crypto.createHash("sha256");
    for (const f of all) {
      const rel = path.relative(root, f);
      const d = sha(fs.readFileSync(f));
      files[rel] = d;
      h.update(`${rel}\0${d}\n`);
    }
    groups[g] = { files: all.length, sha256: h.digest("hex") };
  }
  // The designer as the model sees it: its system prompt and its tools, for a fresh Israeli and Italian business.
  const { openDb, setDb, db } = await import("../../../server/db");
  const { ENV } = await import("../../../server/env");
  const { installTeam } = await import("../../../server/modules/team");
  const { listAgents, buildSystemPrompt } = await import("../../../server/modules/agents");
  const { buildTools } = await import("../../../server/modules/tools");
  const { NOW_LINE_RE } = await import("../../../shared/time"); // 7D.17 N3: the local date sentence, normalised like the old one
  (ENV as { market?: unknown }).market = null;
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('fp-he','x','he','business',0), ('fp-it','x','it','business',0)").run();
  const prompts: Record<string, { name: string; version: number | null; tools: string[]; systemSha256: string; toolsSha256: string }> = {};
  for (const ws of ["fp-he", "fp-it"]) {
    installTeam(ws);
    const a = listAgents(ws).find((x) => x.catalog_key === "designer");
    if (!a) throw new Error(`no designer in ${ws}`);
    const offered = buildTools(ws, a.tools, a.id, undefined, true).map((t) => ({ name: t.name, description: (t as { description?: string }).description, input: (t as { inputSchema?: unknown }).inputSchema }));
    prompts[ws.slice(3)] = {
      name: a.name,
      version: (a as { catalog_version?: number }).catalog_version ?? null,
      tools: offered.map((t) => t.name),
      // 7D.13: the prompt says what day it is; the date is not part of what was frozen (it broke the check every day).
      systemSha256: sha(buildSystemPrompt(a, "web", []).replace(NOW_LINE_RE, "Today is <date>.")),
      toolsSha256: sha(JSON.stringify(offered)),
    };
  }
  const model = { model: ENV.model, chatEffort: ENV.chatEffort };
  const all = sha(JSON.stringify({ groups, prompts, model }));
  return { sha256: all, model, groups, designer: prompts, files };
}

if (process.argv[1]?.endsWith("fingerprint.ts")) {
  const out = process.argv[2];
  const fp = await fingerprint();
  const text = JSON.stringify({ takenAt: new Date().toISOString(), ...fp }, null, 2);
  if (out) fs.writeFileSync(out, text);
  console.log(JSON.stringify({ sha256: fp.sha256, model: fp.model, designer: fp.designer, groups: fp.groups }, null, 2));
}

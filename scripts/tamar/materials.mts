/**
 * Tamar track T1: which training material is in which captured request, where (system / tool definitions /
 * messages) and how big. Reads the scenario files written by capture.mts. Detection is by probe strings taken from
 * the material itself (the first characters of each unit), so a material counts only when its own words are in the
 * request. Sizes in characters; tokens estimated at 2.5 characters a token (Hebrew-heavy text; the budget code uses
 * the same rate).
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = (p: string) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));
export const tok = (chars: number) => Math.round(chars / 2.5);

/** Long string values of a JSON file (its own words), first `len` characters of each. */
function strings(v: unknown, min = 40, len = 50, out: string[] = []): string[] {
  if (typeof v === "string") {
    if (v.length >= min) out.push(v.slice(0, len));
  } else if (Array.isArray(v)) v.forEach((x) => strings(x, min, len, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => strings(x, min, len, out));
  return out;
}

type Material = { id: string; what: string; source: string; probes: string[]; block?: RegExp };

export async function materials(): Promise<Material[]> {
  const { TEAM_HE } = await import("../../shared/team/he");
  const d = TEAM_HE.members.find((m) => m.key === "designer")!;
  const { domains } = await import("../../server/modules/design/school");
  const { allRefs } = await import("../../server/modules/design/library");
  const { NINE_QUESTIONS } = await import("../../server/studio7d15/studioGuidance");
  const { LAYER_HELP } = await import("../../server/modules/design/visualTools");
  const { AD_CHECKS, MEANING_CHECKS } = await import("../../server/modules/studio/artDirection");
  const { TOOLBOX } = await import("../../server/modules/design/toolbox");
  const school = domains().flatMap((x) => [...x.principles.map((p) => `${p.name}: ${p.rule}`.slice(0, 60)), ...x.failures.map((f) => `Failure: ${f.failure}`.slice(0, 60)), ...x.assessment.map((a) => `Check: ${a.criterion}`.slice(0, 60)), ...x.examples.map((e) => `${e.work} (${e.creator}`.slice(0, 50))]);
  const pb = read("server/guidance/sources/prime-brains-v1.json") as { rules: Record<string, Record<string, string>>; preamble?: Record<string, string> };
  const pbRules = strings(pb.rules, 30, 45);
  const studioPolicy = (() => {
    try {
      const p = read("docs/agents-audit/7d15/source/prime-brains-v1/policy.json") as { rules: unknown };
      return strings(p.rules, 30, 45);
    } catch {
      return [];
    }
  })();
  const lab = ["server/modules/studio/refs/lab/devices.json", "server/modules/studio/refs/lab/hooks.json", "server/modules/studio/refs/lab/methods.json", "server/modules/studio/refs/lab/drills.json", "server/modules/studio/refs/lab/critique.json", "server/modules/studio/refs/lab/sources.json"].flatMap((f) => strings(read(f)).slice(0, 400));
  const units = strings(read("server/modules/studio/refs/creative/units.json")).slice(0, 400);
  const seed = strings(read("server/modules/studio/refs/seed.json")).slice(0, 300);
  const axes = strings(read("server/modules/studio/refs/ad/axes.json")).concat(strings(read("server/modules/studio/refs/ad/hypotheses.json")));
  return [
    { id: "role.description", what: "catalog description of the role", source: "shared/team/he.ts designer.description", probes: [d.description!] },
    { id: "role.instructions", what: "the role's working method (instructions)", source: "shared/team/he.ts designer.instructions", probes: [d.instructions!.slice(0, 80)] },
    { id: "role.rules", what: "the role's own rules", source: "shared/team/he.ts designer.rules", probes: [d.rules!.slice(0, 60)] },
    { id: "team.sharedRules", what: "the team's shared rules (runtime)", source: "shared/team/he.ts sharedRules / upgrades/coreRules", probes: [TEAM_HE.sharedRules.split("\n")[0].slice(0, 60)] },
    { id: "school", what: "design school, 32 domains (principles, failures, checks, examples)", source: "server/modules/design/school/domains-*.json", probes: school, block: /Design school:\n[\s\S]*?(?=\n\nReferences|$)/ },
    { id: "refs.library", what: "analysed reference works (research-7d2 + 6C units)", source: "server/modules/design/refs/research-7d2.json, library.ts", probes: allRefs().map((r) => r.principle.slice(0, 60)).filter((s) => s.length > 20) },
    { id: "refbank.seed", what: "studio reference bank cards", source: "server/modules/studio/refs/seed.json (refbank.ts)", probes: seed },
    { id: "studio.lab", what: "studio lab material (devices, hooks, methods, drills, critique, sources)", source: "server/modules/studio/refs/lab/*.json", probes: lab },
    { id: "studio.units", what: "creative units", source: "server/modules/studio/refs/creative/units.json", probes: units },
    { id: "studio.adAxes", what: "art-direction axes and hypotheses", source: "server/modules/studio/refs/ad/*.json (artDirection.ts)", probes: axes },
    { id: "artDirection.checks", what: "AD_CHECKS / MEANING_CHECKS", source: "server/modules/studio/artDirection.ts", probes: [...AD_CHECKS, ...MEANING_CHECKS].map((s) => s.slice(0, 60)) },
    { id: "guidance.K1", what: "Prime Brains doctrine (K1 turn layer)", source: "server/guidance/sources/prime-brains-v1.json", probes: pbRules },
    { id: "guidance.K2", what: "Prime Brains doctrine as the studio reads it (K2 stage advice)", source: "docs/agents-audit/7d15/source/prime-brains-v1/policy.json", probes: studioPolicy },
    { id: "nineQuestions", what: "the owner's nine questions", source: "server/studio7d15/studioGuidance.ts", probes: NINE_QUESTIONS.he },
    { id: "learnings.business", what: "this business's learnings (marker)", source: "design_learnings rows", probes: ["MARKER-LEARNING"] },
    { id: "visualLanguage", what: "the brand's visual language (marker)", source: "visual language rows", probes: ["MARKER-VL"] },
    { id: "memory.owner", what: "the owner's saved preferences (marker)", source: "memories rows", probes: ["MARKER-MEMORY"] },
    { id: "toolbox", what: "honest toolbox", source: "server/modules/design/toolbox.ts", probes: [TOOLBOX[0].name ?? "Layout and rendering"].map(String) },
    { id: "studioStatus", what: "studio tool status", source: "server/modules/design/studioStatus.ts", probes: ["Studio right now"] },
    { id: "delivery", what: "delivery spec and verified facts", source: "server/modules/design/delivery.ts", probes: ["Verified facts you may state", "Verified facts:"] },
    { id: "layerHelp", what: "layer document help", source: "server/modules/design/visualTools.ts LAYER_HELP", probes: [LAYER_HELP.slice(0, 60)] },
    { id: "jobCard", what: "job card at a stage restart", source: "server/modules/design/adStages.ts", probes: ["JOB CARD"], block: /JOB CARD[\s\S]*?\nNow: [^\n]*/ },
    { id: "techCheck", what: "measured technical findings", source: "server/modules/design/techCheck.ts", probes: ["Technical findings"] },
    { id: "critique", what: "critic output (blind + judge)", source: "server/modules/design/blindCritic.ts", probes: ["Blind first impression"] },
    { id: "ownerDecisions", what: "the owner's recent decisions", source: "adJob.ts contextForJob", probes: ["The owner's recent decisions"] },
  ];
}

type Req = { n: number; api: string; who: string; kind: string; stage: string; model: string; system: unknown; systemChars: number; toolNames: string[]; toolChars: number; messages: unknown; messagesChars: number; images: number; imageBytes: number[] };

export async function analyse(dir: string) {
  const mats = await materials();
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json") && !f.includes(".tools-") && f !== "matrix.json");
  const out: Record<string, unknown> = { note: "LOCAL REPRODUCTION, scripted model: what text reaches which call. tokens = chars / 2.5 (estimate).", scenarios: {} as Record<string, unknown> };
  for (const f of files) {
    const s = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as { scenario: string; requests: Req[] };
    const toolDefs = (who: string) => {
      const p = path.join(dir, `${s.scenario}.tools-${who}.json`);
      return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "";
    };
    const rows = s.requests.map((r) => {
      const flat = (v: unknown): string => (typeof v === "string" ? v : Array.isArray(v) ? v.map(flat).join("\n") : v && typeof v === "object" ? Object.values(v).map(flat).join("\n") : "");
      const sys = flat(r.system);
      const msg = flat(r.messages);
      const tools = r.toolNames.length ? flat(JSON.parse(toolDefs(r.who) || "[]")) : "";
      const found: Record<string, { where: string[]; hits: number; blockChars?: number }> = {};
      for (const m of mats) {
        const where: string[] = [];
        let hits = 0;
        for (const [loc, text] of [["system", sys], ["tools", tools], ["messages", msg]] as const) {
          let h = 0;
          for (const p of m.probes) if (p && text.includes(p)) h++;
          if (h) {
            where.push(loc);
            hits += h;
          }
        }
        if (where.length) {
          const blk = m.block ? msg.match(m.block)?.[0] : undefined;
          found[m.id] = { where, hits, ...(blk ? { blockChars: blk.length } : {}) };
        }
      }
      return { n: r.n, who: r.who, kind: r.kind, stage: r.stage, model: r.model, systemChars: r.systemChars, toolChars: r.toolChars, tools: r.toolNames.length, messagesChars: r.messagesChars, totalChars: r.systemChars + r.toolChars + r.messagesChars, estTokens: tok(r.systemChars + r.toolChars + r.messagesChars), images: r.imageBytes, found };
    });
    (out.scenarios as Record<string, unknown>)[s.scenario] = rows;
  }
  out.materials = mats.map((m) => ({ id: m.id, what: m.what, source: m.source, probes: m.probes.length }));
  return out;
}

if (process.argv[1] && process.argv[1].endsWith("materials.mts")) {
  const dir = path.resolve(process.argv[2] ?? path.join(ROOT, "docs/agents-audit/tamar/T1/requests"));
  const m = await analyse(dir);
  fs.writeFileSync(path.join(dir, "matrix.json"), JSON.stringify(m, null, 1));
  console.log("written", path.join(dir, "matrix.json"));
}

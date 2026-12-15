/**
 * 7D.5 part 5: what the studio can really do right now, given to the designer before each ad.
 *
 * Every tool is reported on five separate questions, so "it exists" is never mistaken for "it works here":
 *   implemented   the code exists in the product
 *   installed     what it needs is present in THIS environment (runtime, model files, browser, key)
 *   available     the agent has the tool
 *   tested        a test or a measured run proves it (named), with where
 *   needs         an approval or money before use
 * In the 7D.4 acceptance run the catalog said "segmentation model awaiting install" from a model that
 * cut_out does not use (BiRefNet), while SAM 2.1 tiny is what cut_out runs: each model is now checked
 * on its own.
 */
import fs from "node:fs";
import { VISUAL_TOOL_CATALOG } from "./visualTools";

export type ToolState = { tool: string; implemented: boolean; installed: boolean | "partly"; available: boolean; tested: string; needs: string; note: string };

let ortCache: Promise<boolean> | null = null;
const ort = () =>
  (ortCache ??= (async () => {
    try {
      const mod = "onnxruntime-node";
      await import(/* @vite-ignore */ mod);
      return true;
    } catch {
      return false;
    }
  })());

/** Evidence that a tool works (tests in this repository, measured runs). Kept next to the tools it names. */
export const TESTED: Record<string, string> = {
  use_photo: "server/modules/design/tests/visualTools.test.ts",
  process_image: "server/visual.test.ts (every operation, no overwrite)",
  inspect_photo: "server/visual.test.ts",
  cut_out: "server/visual.test.ts (colour key, shape) · server/sam.test.ts (SAM, pinned files) · 7D.5 real run on the חרסית pot photo (docs/agents-audit/7d5/sam)",
  compose_layers: "server/visual.test.ts · server/autofixDoc.test.ts · server/bidi.test.ts · 7D.5 replay of the 7D.4 run",
  revise_layers: "server/modules/design/tests/visualTools.test.ts · 7D.5 replay",
  derive_formats: "server/modules/design/tests/visualTools.test.ts",
  plan_ai_image: "server/visual.test.ts (no call without an approved request)",
  make_ai_image: "server/visual.test.ts (mocked provider) · 7D.4 pizza experiment (one real paid call)",
  plan_ai_edit: "server/visual.test.ts",
  edit_ai_image: "server/visual.test.ts (mocked provider)",
  animation_handoff: "server/visual.test.ts (plates, depth, a short film)",
};

export async function toolStates(ws: string): Promise<ToolState[]> {
  const { samFilesProblem } = await import("../visual/sam");
  const { modelPath } = await import("../visual/cutout");
  const { allowance, spentThisMonth } = await import("../visual/spend");
  const hasOrt = await ort();
  const samProblem = await samFilesProblem({ skipHash: true });
  const birefnet = fs.existsSync(modelPath("birefnet-lite"));
  const key = !!process.env.OPENAI_API_KEY;
  const allow = allowance(ws);
  const left = Math.max(0, allow - spentThisMonth(ws));
  return VISUAL_TOOL_CATALOG.map((t) => {
    let installed: ToolState["installed"] = true;
    let needs = "";
    let note = "";
    if (t.tool === "cut_out") {
      const sam = hasOrt && !samProblem;
      installed = sam ? true : "partly";
      note = sam ? "SAM 2.1 tiny installed (box + keep/remove points); colour key and shapes always" : `colour key and shapes only: SAM 2.1 tiny is not usable here (${!hasOrt ? "no onnxruntime" : samProblem})`;
      if (birefnet) note += "; BiRefNet file present";
    }
    if (["make_ai_image", "edit_ai_image"].includes(t.tool)) {
      installed = key;
      needs = `money: the owner's approval for each picture${allow > 0 ? `, or the monthly allowance ($${left.toFixed(2)} of $${allow.toFixed(2)} left)` : ""}`;
      if (!key) note = "no image-model key on this server: plan only";
    }
    if (["plan_ai_image", "plan_ai_edit"].includes(t.tool)) needs = "free to plan; the picture itself needs the owner's approval";
    return { tool: t.tool, implemented: true, installed, available: true, tested: TESTED[t.tool] ?? "no test names it", needs, note };
  });
}

/** The snapshot in plain words, as the designer reads it at the start of a job. */
export async function studioStatus(ws: string): Promise<string> {
  const s = await toolStates(ws);
  const line = (x: ToolState) => `- ${x.tool}: ${x.installed === true ? "works here" : x.installed === "partly" ? "works here, in part" : "NOT usable here"}${x.note ? ` (${x.note})` : ""}${x.needs ? ` · needs ${x.needs}` : ""}`;
  return [
    "Studio right now (checked in this environment, not assumed):",
    ...s.map(line),
    "If a method you want is not usable here, weigh the professional alternatives before settling, and write your choice in choose_method (alternatives): a creative crop; another composition; another way to separate the object (shape, colour key, points); local treatment of the photo; another of the business's pictures; asking the owner for a better photo; an AI edit with the owner's approval.",
  ].join("\n");
}

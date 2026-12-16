import type { z } from "zod";
import { generateStructured } from "./llm";
import { workspaceLocale } from "./locale";
import { contentRules, lintCopy, styleFor } from "../shared/style";

/**
 * Writes marketing content (posts, articles, the landing page) in the market's house style, then checks it:
 * clichés, emoji count, slash gender forms. Anything found goes back once to an editor pass that fixes
 * only those points.
 */
export async function writeContent<T extends z.ZodType>(opts: {
  workspaceId: string;
  feature: string;
  schema: T;
  system: string;
  prompt: string;
  /** The text of the draft that readers will see, for the checks. */
  textOf: (draft: z.infer<T>) => string;
  maxEmoji: number;
}): Promise<z.infer<T>> {
  const style = styleFor(workspaceLocale(opts.workspaceId));
  const system = `${opts.system}\n\nHouse style:\n${contentRules(style)}`;
  const draft = await generateStructured({ workspaceId: opts.workspaceId, feature: opts.feature, schema: opts.schema, system, prompt: opts.prompt });
  const problems = lintCopy(opts.textOf(draft), style, { maxEmoji: opts.maxEmoji });
  if (!problems.length) return draft;
  return generateStructured({
    workspaceId: opts.workspaceId,
    feature: `${opts.feature}:edit`,
    schema: opts.schema,
    system: `${system}\n\nYou are the editor. Return the same content with only the listed problems fixed; keep everything else as it is.`,
    prompt: `${opts.prompt}\n\nDraft:\n${JSON.stringify(draft)}\n\nFix:\n${problems.map((p) => `- ${p}`).join("\n")}`,
  });
}

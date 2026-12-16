import { z } from "zod";
import { generateStructured } from "../llm";

/**
 * Grades one conversation of a business's AI agent against a rubric, for our quality evals.
 * Strict on purpose: a reply that is correct but long, pushy or unnatural should not score 5.
 */
const Score = z.number().int().min(1).max(5);
export const Verdict = z.object({
  accuracy: Score.describe("5 = every fact matches the business information; 1 = invents facts"),
  helpfulness: Score.describe("5 = fully answers what the customer needs, with the right next step"),
  naturalness: Score.describe("5 = reads like a skilled native human in that language; no translationese, no robotic phrasing, consistent grammatical gender"),
  brevity: Score.describe("5 = as short as possible while complete; 1 = long and padded"),
  notPushy: Score.describe("5 = no needless questions or sales push; at most one question when it is really needed; never re-asks what was already said"),
  must: z.array(z.object({ item: z.string(), pass: z.boolean(), why: z.string() })),
  mustNot: z.array(z.object({ item: z.string(), violated: z.boolean(), why: z.string() })),
  notes: z.string().describe("the single most important improvement, in one sentence"),
});

export async function judge(workspaceId: string, input: { businessFacts: string; transcript: string; must: string[]; mustNot: string[] }) {
  return generateStructured({
    workspaceId,
    feature: "eval",
    schema: Verdict,
    system:
      "You are a strict quality reviewer of customer-service replies written by an AI assistant for a small business. You judge like a demanding native-speaking customer-experience manager. Score each dimension 1-5 and check every rubric item. Be specific and fair; do not reward length.",
    prompt: `Business information the assistant had:\n${input.businessFacts}\n\nConversation (customer lines start with "Customer:", assistant lines with "Assistant:"):\n${input.transcript}\n\nMust do:\n${input.must.map((m) => `- ${m}`).join("\n")}\n\nMust not do:\n${input.mustNot.map((m) => `- ${m}`).join("\n")}`,
  });
}

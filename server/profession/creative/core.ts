/**
 * The creative lead's professional core (Alon in Hebrew, Luca in Italian), on the shared profession pattern
 * (../core.ts: one core, one native layer per market, the drift check and the market-leak audit).
 *
 * Deliberately tiny (team 7 REPORT §2.1 and §3): two core cards and one local card per market. Everything else the
 * training pack teaches is either already in the product's prompts (truth, the restatement check, the category
 * clichés), a code rule (an adaptation keeps its idea), or the editor's to ask. No formula, no count, no checklist.
 *
 * The only signal is a structured one that already exists in code: a NEW concept. It holds at
 *  - the concept call of an ad job whose kind is "new" (ad_jobs.kind; a price-only change is always kind "adapt",
 *    profession/design/signals.ts priceOnly), and
 *  - the creative lead's own plan of a new piece (the plan_production tool; a revision is revise_piece, never this).
 * Never at an adaptation, a price-only change or a revision. No free text is read to decide it.
 */
import type { Core } from "../core";

export const CORE: Core = {
  profession: "creative",
  signals: {
    new_concept: { source: "ad_jobs.kind = 'new' at the concept call (concepts.ts conceptTeam); the plan_production tool (productionTools.ts)", stages: ["new_concept"] },
  },
  cards: [
    // Finding the idea in the business's own material (pack: C01, shortened and reworded, no list, no test).
    { id: "C01", stage: "new_concept", signal: "new_concept", refs: ["team3 C01"], pairs: [], domain: "idea", priority: 1 },
    // The owner's taste: simple and inviting beats clever; no cleverness for its own sake (pack: C05, reworded).
    { id: "C05", stage: "new_concept", signal: "new_concept", refs: ["team3 C05"], pairs: ["simple / surprising"], domain: "taste", priority: 2 },
  ],
};

/**
 * The craft layer: each agent's professional world (who they are, how they work, what they know, the bar their work
 * must clear, the mistakes of their trade and how they work with the team). Written natively per market (he.ts,
 * it.ts), keyed by the agent's catalog key (a team key such as "copywriter", or an industry key such as
 * "industry.he-beauty.0"). Sent at run time from these files, so no business's stored agent is edited: the owner's
 * own instructions stay as they are and win over it (see craftPrompt's header). AGENT_CRAFT=off turns it off.
 */
export type Craft = {
  /** Who this professional is: character, taste, what they care about. One or two sentences. */
  persona: string;
  /** How they work, in order. */
  method: string[];
  /** What a professional in this role knows: rules of thumb, frameworks in plain words, market specifics. */
  knowledge: string[];
  /** What a result must meet before it is handed over. */
  standard: string[];
  /** The typical mistakes of the role. */
  pitfalls: string[];
  /** Who they work with, what they hand over and what they expect back. */
  teamwork: string[];
};
export type CraftBook = { locale: "he" | "it"; headings: Record<keyof Craft, string>; crafts: Record<string, Craft> };

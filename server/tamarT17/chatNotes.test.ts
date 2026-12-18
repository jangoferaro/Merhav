/**
 * T17, G212 (design.choose.similar_routes) on the owner-chat path. When the concept team's concepts are one idea
 * under different styles, the product's own concept check refuses them: the job records the team call as failed
 * (ConceptEvent outcome "failed", the card's verified source) and tells the designer to write her own concepts.
 * Before T17 the choose note was attached only when concepts were offered, so in chat this card could never reach
 * the model: the one moment it is about was the moment it was silent. Both markets; scripted state only.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t17-notes-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("../db");
const J = await import("../modules/design/adJob");
const { withChatNotes, clearChatNotes } = await import("../profession/design/chat");
const { cardsFor } = await import("../profession/design/locale");

afterEach(() => {
  delete process.env.TAMAR_GUIDANCE;
  clearChatNotes();
});
beforeAll(() => {
  setDb(openDb(":memory:"));
  const ins = db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)");
  ins.run("he_n", "סדנת אופניים", "he", JSON.stringify({ services: [] }));
  ins.run("it_n", "Officina bici", "it", JSON.stringify({ services: [] }));
});

/** A stand-in for ask_concept_team that records what the real tool records when the team's concepts are refused. */
const failingTeam = (ws: string) => ({
  name: "ask_concept_team",
  description: "",
  schema: undefined as never,
  inputSchema: {},
  run: async () => {
    const j = J.openJob(ws)!;
    J.logConcept(ws, j.id, { source: "team", outcome: "failed", directionsId: "", reason: '"A" and "B" are one concept' });
    return "The team's concepts were not accepted:\n- \"A\" and \"B\" are one concept\nWrite the concepts yourself with propose_directions.";
  },
});

describe.each([["he", "he_n"], ["it", "it_n"]])("market %s", (L, ws) => {
  it("a refused team call (one idea in different styles) carries the similar-routes card, in the market's words", async () => {
    J.startJob(ws, { request: "r", mediaId: "", brief: { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "u" } });
    const card = cardsFor(L).find((c) => c.id === "design.choose.similar_routes")!.text;
    process.env.TAMAR_GUIDANCE = "apply";
    const [tool] = withChatNotes(ws, [failingTeam(ws) as never]);
    const out = String(await tool.run({ question: "three concepts" }));
    expect(out).toContain(card);
    // Off: the tool's result is exactly the tool's own.
    process.env.TAMAR_GUIDANCE = "off";
    clearChatNotes();
    const [off] = withChatNotes(ws, [failingTeam(ws) as never]);
    expect(String(await off.run({ question: "three concepts" }))).toBe("The team's concepts were not accepted:\n- \"A\" and \"B\" are one concept\nWrite the concepts yourself with propose_directions.");
  });
});

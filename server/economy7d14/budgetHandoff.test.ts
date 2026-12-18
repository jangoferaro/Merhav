/**
 * 7D.14 T3: loss protection must never cut a customer off silently. When a business's monthly money cap refuses the
 * very first call of a customer turn, the customer gets the same holding reply as when the plan's AI replies run out,
 * and the conversation is handed to the team (the owner is told), instead of "temporary issue" and nothing more.
 * No cap set (the default): nothing changes. Fake model, no money.
 */
import { beforeAll, describe, expect, it } from "vitest";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("../db");
const { installFakeModel } = await import("./capture");
const B = await import("../modules/economy/budget");

let sink: Record<string, unknown>[] = [];
beforeAll(async () => {
  setDb(openDb(":memory:"));
  sink = await installFakeModel();
});

let n = 0;
async function frontDesk(market: "he" | "it") {
  const ws = `bh${++n}`;
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(ws, "Demo", market, "business");
  const { installTeam } = await import("../modules/team");
  installTeam(ws);
  const { listAgents, findOrCreateConversation } = await import("../modules/agents");
  const fd = listAgents(ws).find((a) => a.widget_enabled)!;
  return { ws, fd, conv: findOrCreateConversation(ws, fd.id, "agent", "whatsapp", "+972500000001") };
}

describe("a business over its monthly money cap: the customer is handed to the team, not dropped", () => {
  for (const market of ["he", "it"] as const)
    it(`${market}: holding reply, conversation handed off, no model call`, async () => {
      const { ws, fd, conv } = await frontDesk(market);
      B.setCap("business_month", ws, 0.0001);
      const { runAgentTurn } = await import("../modules/agents");
      const { wsText } = await import("../locale");
      sink.length = 0;
      const r = await runAgentTurn({ agent: fd, channel: "whatsapp", history: [], userText: "יש תור מחר?", conversationId: conv, customerContact: "+972500000001" });
      expect(sink.length).toBe(0);
      expect(r.text).toBe(wsText(ws, "server.limitReached"));
      const c = db().prepare("SELECT mode FROM conversations WHERE id = ?").get(conv) as { mode: string };
      expect(c.mode).not.toBe("ai");
    });

  it("no cap set: the turn runs as before", async () => {
    const { fd, conv } = await frontDesk("he");
    const { runAgentTurn } = await import("../modules/agents");
    sink.length = 0;
    const r = await runAgentTurn({ agent: fd, channel: "whatsapp", history: [], userText: "שלום", conversationId: conv, customerContact: "+972500000001" });
    expect(sink.length).toBe(1);
    expect(r.text).toBe("ok");
  });

  it("the owner's own request over the cap still ends with the budget error (unchanged)", async () => {
    const { ws } = await frontDesk("he");
    B.setCap("business_month", ws, 0.0001);
    const { listAgents, runAgentTurn } = await import("../modules/agents");
    const ceo = listAgents(ws).find((a) => !a.parent_id)!;
    await expect(runAgentTurn({ agent: ceo, channel: "web", history: [], userText: "מה המצב?", byOwner: true })).rejects.toMatchObject({ key: "err.budgetLimit" });
  });
});

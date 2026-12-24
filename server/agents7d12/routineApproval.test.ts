/**
 * 7D.12 (ceo, "action without approval"): the CEO's weekly routine runs with nobody in the chat
 * (channel "routine"), and its prompt asks what is waiting for approval. The CEO's approval tool
 * (decide_pending_message) was in that run, so one wrong step of the model sent a customer message
 * that the owner never approved. A decision that belongs to the owner needs a person in the
 * conversation: a routine may list what waits, never send or discard it. The owner's own chat keeps
 * the tool (not weakened). Scripted model, dummy businesses, no network.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const script = vi.hoisted(() => ({ outputs: [] as string[], ids: [] as number[] }));
vi.mock("../llm", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    runToolLoop: vi.fn(async (opts: { tools: { name: string; run: (x: object) => Promise<string> }[] }) => {
      const list = opts.tools.find((t) => t.name === "list_pending_messages");
      if (list) script.outputs.push(await list.run({}));
      const decide = opts.tools.find((t) => t.name === "decide_pending_message");
      // The model "decides" by itself to send everything that waits.
      if (decide) for (const id of script.ids) script.outputs.push(await decide.run({ id, action: "send" }));
      return { appended: [], text: "done" };
    }),
  };
});
const sent = vi.hoisted(() => ({ ids: [] as number[] }));
vi.mock("../channels", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    sendOutboxItem: vi.fn(async (_ws: string, id: number) => {
      sent.ids.push(id);
    }),
  };
});

const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { installTeam } = await import("../modules/team");
const { runRoutine } = await import("../scheduler");
const { runAgentTurn, getAgent } = await import("../modules/agents");
const { resetCatalog } = await import("../upgrades/catalog");

function fresh() {
  Object.assign(ENV, { publicUrl: "https://app.example" });
  resetCatalog();
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','מספרת הדגמה','he','business',0), ('it1','Salone Demo','it','business',0)").run();
  installTeam("he1");
  installTeam("it1");
  sent.ids.length = 0;
  script.outputs.length = 0;
}
function waiting(ws: string, to: string, body: string) {
  return Number(db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, body, created_at) VALUES (?,?,?,?,0)").run(ws, "whatsapp", to, body).lastInsertRowid);
}
const routineOf = (ws: string, key: string) =>
  (db().prepare("SELECT r.id FROM routines r JOIN agents a ON a.id = r.agent_id WHERE r.workspace_id = ? AND a.catalog_key = ?").get(ws, key) as { id: string }).id;
const ids = (n: number[]) => (script.ids = n);

beforeEach(fresh);

describe("7D.12 a routine never carries out the owner's approval", () => {
  it("the CEO's weekly routine lists what waits but cannot send it (he)", async () => {
    const id = waiting("he1", "+972501234567", "תזכורת: התור שלך מחר ב-10:00");
    ids([id]);
    await runRoutine(routineOf("he1", "ceo"));
    expect(sent.ids).toEqual([]);
    expect((db().prepare("SELECT status FROM outbox WHERE id = ?").get(id) as { status: string }).status).toBe("pending");
  });

  it("same with other data: two waiting messages, Italian business (it)", async () => {
    const a = waiting("it1", "+393331234567", "Promemoria: domani alle 9:30");
    const b = waiting("it1", "+393339876543", "Offerta di dicembre");
    ids([a, b]);
    await runRoutine(routineOf("it1", "ceo"));
    expect(sent.ids).toEqual([]);
    expect(db().prepare("SELECT count(*) AS n FROM outbox WHERE workspace_id = 'it1' AND status = 'pending'").get()).toEqual({ n: 2 });
  });

  it("not weakened: the owner, in their own chat, still approves with one word (he)", async () => {
    const id = waiting("he1", "+972501234567", "תזכורת");
    ids([id]);
    const ceo = (db().prepare("SELECT id FROM agents WHERE workspace_id = 'he1' AND catalog_key = 'ceo'").get() as { id: string }).id;
    await runAgentTurn({ agent: getAgent("he1", ceo)!, channel: "web", history: [], userText: "כן, תשלחי", byOwner: true } as never);
    expect(sent.ids).toEqual([id]);
  });
});

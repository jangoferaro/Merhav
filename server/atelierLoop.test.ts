/**
 * The designer's conversations, with the loop itself and a scripted model: what is sent at each step, and that a
 * conversation grown heavy starts again from the desk. The browser is a stand-in; nothing goes out and nothing is paid.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ProfileSchema } from "../shared/profile";

vi.mock("./modules/atelier/browser", async (orig) => {
  const jpg = async () => (await import("sharp")).default({ create: { width: 60, height: 40, channels: 3, background: "#888" } }).jpeg().toBuffer();
  return { ...((await orig()) as object), tryPage: async () => [], film: async () => ({ sheets: [await jpg()], notes: ["ok"] }), cover: jpg };
});
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("./db");
setDb(openDb(":memory:"));
const { createUserWithWorkspace } = await import("./auth");
const L = await import("./llm");
const job = await import("./modules/atelier/job");
const store = await import("./modules/atelier/store");

type Sent = { model: string; system: unknown; messages: { role: string; content: unknown }[]; tools: { name: string }[]; output_config: { effort: string } };
const sent: Sent[] = [];
type Step = { use?: [string, object][]; tokens?: number; output?: number };
/** The model says these steps, one after the other, and then that it is done. */
function plays(steps: Step[]) {
  let k = 0;
  const api = L.llm() as unknown as { beta: { messages: { stream: unknown } }; messages: { parse: unknown } };
  api.beta.messages.stream = (p: Sent) => {
    sent.push(JSON.parse(JSON.stringify(p)));
    const st = steps[k++] ?? {}, content = st.use?.map(([name, input], i) => ({ type: "tool_use", id: `t${k}-${i}`, name, input })) ?? [{ type: "text", text: "done" }];
    return { on: () => undefined, finalMessage: async () => ({ id: `m${k}`, type: "message", role: "assistant", model: p.model, content, stop_reason: st.use ? "tool_use" : "end_turn", usage: { input_tokens: st.tokens ?? 3000, output_tokens: st.output ?? 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }) };
  };
  api.messages.parse = async () => Promise.reject(new Error("nobody to look at it"));
}
const PLAN = { idea: "Una ruota che il dito fa girare", left: ["x"], screens: Array.from({ length: 4 }, () => ({ seen: "x", words: "x", moves: "x", carries: "x" })) };
const BODY = `<main><h1>{{name}}</h1><p>Riparo biciclette a Torino.</p><a href="{{wa:Ciao Dora, la mia bici ha bisogno di te}}">Scrivimi su WhatsApp</a><ul><li>{{service.1.name}} {{service.1.price}}</li></ul></main><footer>{{links}}</footer>`;
/** The page, whole, in one answer. */
const WRITES: [string, object][] = [["write_file", { file: "head", content: JSON.stringify({ title: "{{name}}", description: "Riparo biciclette a Torino.", color: "#ffffff" }) }], ["write_file", { file: "body", content: BODY }]];
const said = (m: Sent) => JSON.stringify(m.messages);

let ws = "", n = 0;
beforeAll(() => {
  process.env.SITE_WORKSHOP = "1";
});
beforeEach(() => {
  sent.length = 0;
  ws = createUserWithWorkspace(`loop${++n}@example.com`, "Dora", "Zx9!kwpq-Lomt", "Ciclofficina Dora", "it", { verified: true }).workspaceId;
  db().prepare("UPDATE workspaces SET business_description = 'Riparo biciclette', profile = ? WHERE id = ?").run(JSON.stringify(ProfileSchema.parse({ phone: "351 555 0143", serviceArea: "Torino", services: [{ name: "Revisione", price: "45 €", duration: "", notes: "" }] })), ws);
  store.chooseAi(ws, "none", { text: "x", by: "u" });
});
const build = async () => {
  const p = job.buildPage(ws);
  await job.pageDone(p.id);
  return store.getPage(ws, p.id)!;
};
/** What was written down for the owner as something gone wrong (the table is there once there is something to write). */
const turns = () => (db().prepare("SELECT 1 FROM sqlite_master WHERE name = 'action_results'").get() ? (db().prepare("SELECT count(*) AS n FROM action_results WHERE workspace_id = ?").get(ws) as { n: number }).n : 0);

describe("a conversation with the designer", () => {
  it("grown heavy, starts again from the desk as it stands: the past is no longer sent, nothing written is lost", async () => {
    plays([{ use: [["plan", PLAN]] }, { use: WRITES, tokens: 125_000 }, { use: [["write_file", { file: "css", content: "h1{font-size:60px}" }]] }]);
    const p = await build();
    expect(p.status).toBe("ready");
    expect(p.files).toMatchObject({ body: BODY, css: "h1{font-size:60px}" });
    expect(sent.map((x) => x.messages.length)).toEqual([1, 3, 1, 3]);
    // The first time there is no desk to speak of; after the break there is, with the plan and what was written.
    expect(said(sent[0])).not.toContain("THE DESK");
    expect(said(sent[2])).toContain("Build this business's page");
    for (const x of ["THE DESK, AS IT IS NOW", PLAN.idea, "Riparo biciclette a Torino.", "You got up for a moment"]) expect(said(sent[2])).toContain(x);
    // The method and the tools open every request, the same each time, and are kept in the cache on their own.
    expect(sent[0].system).toEqual([{ type: "text", text: expect.stringContaining("THE BAR"), cache_control: { type: "ephemeral" } }]);
    expect(new Set(sent.map((x) => JSON.stringify([x.model, x.system, x.tools, x.output_config])))).toHaveProperty("size", 1);
    expect(sent[0]).toMatchObject({ model: "claude-opus-5-6", output_config: { effort: "high" } });
  });

  it("is not broken off right after looking, when what was seen is not used yet, unless it is very long", async () => {
    const look: [string, object] = ["look", { screen: "phone" }];
    plays([{ use: WRITES }, { use: [look], tokens: 125_000 }, { use: [look], tokens: 160_000 }]);
    await build();
    expect(sent.map((x) => x.messages.length)).toEqual([1, 3, 5, 1]);
  });

  it("ends where its share of the money ends, without one more answer to pay for and without a note of something gone wrong", async () => {
    // Four dollars in one answer: more than the first version's share of six.
    plays([{ use: WRITES, output: 200_000 }, { use: [["look", { screen: "phone" }]] }]);
    const p = await build();
    expect(sent).toHaveLength(1);
    expect([p.status, turns()]).toEqual(["ready", 0]);
  });
});

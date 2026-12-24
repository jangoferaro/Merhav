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
type Step = { use?: [string, object][]; tokens?: number; output?: number; thought?: number; /** It grew too long, and was cut off. */ cut?: boolean };
/** The model says these steps, one after the other, and then that it is done. */
function plays(steps: Step[]) {
  let k = 0;
  const api = L.llm() as unknown as { beta: { messages: { stream: unknown } }; messages: { parse: unknown } };
  api.beta.messages.stream = (p: Sent) => {
    sent.push(JSON.parse(JSON.stringify(p)));
    const st = steps[k++] ?? {}, content = st.use?.map(([name, input], i) => ({ type: "tool_use", id: `t${k}-${i}`, name, input })) ?? [{ type: "text", text: "done" }];
    return { on: () => undefined, finalMessage: async () => ({ id: `m${k}`, type: "message", role: "assistant", model: p.model, content, stop_reason: st.cut ? "max_tokens" : st.use ? "tool_use" : "end_turn", usage: { input_tokens: st.tokens ?? 3000, output_tokens: st.output ?? 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens_details: { thinking_tokens: st.thought ?? 0 } } }) };
  };
  api.messages.parse = async () => Promise.reject(new Error("nobody to look at it"));
}
const PLAN = { kind: "different", idea: "Una ruota che il dito fa girare", left: ["x"], colours: { owns: "#0d5c3b", from: "il telaio in officina", ink: "#141414", light: "#ffffff", guest: "" }, screens: Array.from({ length: 4 }, () => ({ seen: "x", words: "x", moves: "x", carries: "x" })) };
const BODY = `<main><h1>{{name}}</h1><p>Riparo biciclette a Torino.</p><a href="{{wa:Ciao Dora, la mia bici ha bisogno di te}}">Scrivimi su WhatsApp</a><ul><li>{{service.1.name}} {{service.1.price}}</li></ul></main><footer>{{links}}</footer>`;
/** The page, whole, in one answer. */
const WRITES: [string, object][] = [["write_file", { file: "head", content: JSON.stringify({ title: "{{name}}", description: "Riparo biciclette a Torino.", color: "#ffffff" }) }], ["write_file", { file: "body", content: BODY }]];
const said = (m: Sent) => JSON.stringify(m.messages);

let ws = "", n = 0;
beforeAll(() => {
  process.env.SITE_WORKSHOP = "1";
});
/** A business that has no page yet. */
const another = () => {
  ws = createUserWithWorkspace(`loop${++n}@example.com`, "Dora", "Zx9!kwpq-Lomt", "Ciclofficina Dora", "it", { verified: true }).workspaceId;
  db().prepare("UPDATE workspaces SET business_description = 'Riparo biciclette', profile = ? WHERE id = ?").run(JSON.stringify(ProfileSchema.parse({ phone: "351 555 0143", serviceArea: "Torino", services: [{ name: "Revisione", price: "45 €", duration: "", notes: "" }] })), ws);
  store.chooseAi(ws, "none", { text: "x", by: "u" });
};
beforeEach(() => {
  sent.length = 0;
  another();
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

  it("an answer that grew too long and was cut off is asked again, and does not cost the owner the page", async () => {
    plays([{ use: [["plan", PLAN]], cut: true, output: 64_000 }, { use: [["plan", { ...PLAN, idea: "Una catena che si tende" }]] }, { use: WRITES }]);
    const p = await build();
    expect([p.status, JSON.parse(p.plan).idea, turns()]).toEqual(["ready", "Una catena che si tende", 0]);
    expect(sent.map((x) => x.messages.length)).toEqual([1, 1, 3, 5]);
    // Asked again with the reason; what was cut off is not in front of the designer any more.
    expect(said(sent[1])).toContain("and was cut off. Nothing of it was kept");
    expect(said(sent[1])).not.toContain(PLAN.idea);
    expect((sent[0] as unknown as { max_tokens: number }).max_tokens).toBe(64_000);
    // What was written to its end before the cut stays: only the piece it broke off in is written again.
    const [last] = WRITES.slice(-1);
    plays([{ use: [["plan", PLAN]] }, { use: WRITES, cut: true }, { use: [last] }]);
    another();
    sent.length = 0;
    expect((await build()).status).toBe("ready");
    expect(said(sent[2])).toContain("What is answered here was done; what came after it was not kept");
    expect(said(sent[2]).split('"tool_result"').length - 1).toBe(WRITES.length);
    // Three times in a row: the page ends there, as one that could not be made.
    plays(Array.from({ length: 3 }, () => ({ use: [["plan", PLAN]] as [string, object][], cut: true })));
    another();
    sent.length = 0;
    expect((await build()).status).toBe("failed");
    expect(sent).toHaveLength(3);
  });

  it("the designer hears after an answer how long it was, how much of that was thought, and what is left", async () => {
    plays([{ use: [["plan", PLAN]], output: 41_000, thought: 36_000 }, { use: WRITES }]);
    await build();
    // After what the tools answered, in words of its own; and once more after the next answer.
    expect((sent[1].messages.at(-1)!.content as { type: string; text?: string }[]).map((c) => c.text ?? c.type)).toEqual(["tool_result", expect.stringMatching(/^\(Your last answer took 41,000 tokens, 36,000 of them in thought\. About 9\d,000 are left of this round\.\)$/)]);
    expect(said(sent[2])).toMatch(/\(About 9\d,000 tokens are left of this round\.\)/);
  });

  it("pictures asked for together are made together, three at a time; whatever leans on something else waits for it", async () => {
    const log: string[] = [], open = new Set<string>();
    let most = 0;
    const slow = (name: string) => ({
      name, description: "", inputSchema: {}, schema: null as never,
      run: async (i: unknown) => {
        const me = `${name}:${(i as { name?: string }).name ?? ""}`;
        log.push(`+${me}`), open.add(me), (most = Math.max(most, open.size));
        await new Promise((ok) => setTimeout(ok, me.endsWith("a") ? 60 : 20));
        log.push(`-${me}`), open.delete(me);
        if (me.endsWith("bad")) throw new Error("no");
        return me;
      },
    });
    const [draw, write] = job.inTurn([slow("make_picture"), slow("write_file")] as unknown as Parameters<typeof job.inTurn>[0], () => undefined);
    const got = await Promise.allSettled([write.run({ name: "1" }), ...["a", "b", "bad", "c", "d"].map((name) => draw.run({ name })), draw.run({ name: "e", from: ["a"] }), draw.run({ name: "b" }), write.run({ name: "2" }), draw.run({ name: "f" })]);
    expect(got.map((r) => (r.status === "fulfilled" ? r.value : "failed"))).toEqual(["write_file:1", "make_picture:a", "make_picture:b", "failed", "make_picture:c", "make_picture:d", "make_picture:e", "make_picture:b", "write_file:2", "make_picture:f"]);
    const at = (x: string, from = 0) => log.indexOf(x, from);
    expect(most).toBe(3);
    expect(log.slice(0, 5)).toEqual(["+write_file:1", "-write_file:1", "+make_picture:a", "+make_picture:b", "+make_picture:bad"]);
    expect(at("+make_picture:e")).toBeGreaterThan(at("-make_picture:a"));
    expect(at("+make_picture:b", at("+make_picture:b") + 1)).toBeGreaterThan(at("-make_picture:b"));
    // The next file waits for every picture before it, and the next picture for the file.
    expect(log.slice(-4)).toEqual(["+write_file:2", "-write_file:2", "+make_picture:f", "-make_picture:f"]);
  });

  it("ends where its share of the money ends, without one more answer to pay for and without a note of something gone wrong", async () => {
    // Four dollars in one answer: more than the first version's share of six.
    plays([{ use: WRITES, output: 200_000 }, { use: [["look", { screen: "phone" }]] }]);
    const p = await build();
    expect(sent).toHaveLength(1);
    expect([p.status, turns()]).toEqual(["ready", 0]);
  });
});

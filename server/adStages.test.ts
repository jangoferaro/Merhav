/**
 * 7D.5-D: the agent loop in short conversations (stages), the fix of a refused input by its failing fields, and the
 * concept step of a new ad vs an adaptation. A scripted model, no network, no money.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("./db");
const B = await import("./modules/economy/budget");
const L = await import("./llm");
const J = await import("./modules/design/adJob");

type Call = { tools: string[]; messages: unknown[] };
const calls: Call[] = [];
function script(steps: unknown[][]) {
  let k = 0;
  (L.llm().beta.messages as unknown as { stream: unknown }).stream = (p: { tools?: { name: string }[]; messages: unknown[] }) => {
    calls.push({ tools: (p.tools ?? []).map((t) => t.name), messages: JSON.parse(JSON.stringify(p.messages)) });
    const content = steps[k++] ?? [{ type: "text", text: "done" }];
    const tool = content.some((b) => (b as { type: string }).type === "tool_use");
    return { on: () => undefined, finalMessage: async () => ({ id: `m${k}`, type: "message", role: "assistant", model: "claude-opus-5-5", content, stop_reason: tool ? "tool_use" : "end_turn", usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }) };
  };
}
const use = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input });
const tool = (name: string, run: (i: Record<string, unknown>) => Promise<string>, schema: z.ZodType = z.object({}).passthrough()) =>
  ({ name, description: name, schema, inputSchema: { type: "object" as const }, run }) as unknown as import("./llm").ToolImpl;

const WS = "st";
beforeAll(() => {
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(WS, "x", "he", "pro");
  B.setCap("business_month", WS, 5);
});

describe("7D.5-D: short conversations with a shared work state", () => {
  it("when the stage changes the conversation starts again from the request and the card; the tool list stays (cached), only the stage's tools run", async () => {
    calls.length = 0;
    let stage = "open";
    const tools = ["choose_method", "compose_layers", "critique_design", "revise_layers", "finish_ad_job", "create_social_content"].map((n) =>
      tool(n, async () => {
        if (n === "choose_method") stage = "make";
        if (n === "critique_design") stage = "fix";
        return `${n} ok`;
      }),
    );
    script([
      [{ type: "text", text: "a long concept discussion ".repeat(200) }, use("t1", "choose_method", {})],
      [use("t2", "compose_layers", { doc: "x".repeat(5000) })],
      [use("t3", "critique_design", {})],
      [use("t4", "revise_layers", {})],
      [use("t5", "finish_ad_job", {})],
      [{ type: "text", text: "Here is your ad." }],
    ]);
    const res = await L.runToolLoop({
      workspaceId: WS,
      feature: "agent:designer",
      system: "s",
      history: [{ role: "user", content: [{ type: "text", text: "make an ad from my photo" }] }],
      tools,
      stages: {
        key: () => stage,
        card: async () => `JOB CARD stage=${stage}`,
        tools: (k) => (k === "make" ? ["compose_layers", "critique_design"] : k === "fix" ? ["revise_layers", "critique_design", "finish_ad_job"] : null),
      },
    });
    expect(calls).toHaveLength(6);
    // Call 1: every tool (the turn may not be an ad).
    expect(calls[0].tools).toHaveLength(6);
    // Call 2 (production): a new conversation: the request with the card, no concept discussion. The tool list is
    // the same (it opens the cached prefix); what may run is the stage's.
    expect(calls[1].tools).toEqual(calls[0].tools);
    expect(calls[1].messages).toHaveLength(1);
    expect(JSON.stringify(calls[1].messages)).toMatch(/make an ad from my photo/);
    expect(JSON.stringify(calls[1].messages)).toMatch(/JOB CARD stage=make/);
    expect(JSON.stringify(calls[1].messages)).not.toMatch(/a long concept discussion/);
    // The layer document written in production is not carried into fixing.
    expect(calls[3].tools).toEqual(calls[0].tools);
    expect(JSON.stringify(calls[3].messages)).toMatch(/JOB CARD stage=fix/);
    expect(JSON.stringify(calls[3].messages)).not.toMatch(/x{5000}/);
    // The fixing conversation grows on its own from there.
    expect(calls[4].messages.length).toBeGreaterThan(calls[3].messages.length);
    // Nothing is lost: the whole transcript is returned, and the restarts are reported.
    expect(JSON.stringify(res.appended)).toMatch(/a long concept discussion/);
    expect(JSON.stringify(res.appended)).toMatch(/x{5000}/);
    expect(res.restarts?.map((r) => r.stage)).toEqual(["make", "fix"]);
    expect(res.text).toBe("Here is your ad.");
  });

  it("a tool outside the stage is not run: it answers with the stage's tools", async () => {
    calls.length = 0;
    let stage = "open";
    const ran: string[] = [];
    const tools = ["choose_method", "compose_layers", "create_social_content"].map((n) =>
      tool(n, async () => {
        ran.push(n);
        if (n === "choose_method") stage = "make";
        return `${n} ok`;
      }),
    );
    script([[use("t1", "choose_method", {})], [use("t2", "create_social_content", {})], [{ type: "text", text: "done" }]]);
    await L.runToolLoop({
      workspaceId: WS,
      feature: "agent:designer",
      system: "s",
      history: [{ role: "user", content: "make an ad" }],
      tools,
      stages: { key: () => stage, card: async () => "CARD", tools: (k) => (k === "make" ? ["compose_layers"] : null) },
    });
    expect(ran).toEqual(["choose_method"]);
    expect(JSON.stringify(calls[2].messages)).toMatch(/Not available at this stage \(make\)\. Tools here: compose_layers/);
  });

  it("a refused input is fixed by its failing fields only, through the loop", async () => {
    calls.length = 0;
    const got: unknown[] = [];
    const t = tool("propose_directions", async (i) => {
      got.push(i);
      return "saved";
    }, z.object({ directions: z.array(z.object({ name: z.string(), promise: z.string().min(12) })) }));
    script([
      [use("a", "propose_directions", { directions: [{ name: "A", promise: "a promise long enough" }, { name: "B", promise: "short" }] })],
      [use("b", "propose_directions", { fix_of: "fix1", set: { "directions.1.promise": "a promise long enough too" } })],
      [{ type: "text", text: "ok" }],
    ]);
    await L.runToolLoop({ workspaceId: WS, feature: "agent:designer", system: "s", history: [{ role: "user", content: "x" }], tools: [t] });
    const first = JSON.stringify(calls[1].messages.at(-1));
    expect(first).toMatch(/Invalid input/);
    expect(first).toMatch(/kept as draft \\"fix1\\"/);
    expect(got).toEqual([{ directions: [{ name: "A", promise: "a promise long enough" }, { name: "B", promise: "a promise long enough too" }] }]);
  });
});

describe("7D.5-D: the concept step: a new ad vs an adaptation", () => {
  const mk = (kind: "new" | "adapt") => J.startJob(WS, { kind, request: "r", mediaId: "m", brief: { sells: "s", audience: "a", goal: "g", stopper: "st", desire: "d", unique: "u" } });
  it("7D.6: a fix sent INSIDE a required field (the 02 run's shape) is read as the fix, through the loop", async () => {
    calls.length = 0;
    const got: unknown[] = [];
    const t = tool("compose_layers", async (i) => {
      got.push(i);
      const ok = (i.doc as { layers?: { viewBox?: unknown }[] }).layers?.[0]?.viewBox;
      return Array.isArray(ok) ? "Rendered" : "Not rendered (no round used): the document is not valid.\n- layers[0].viewBox";
    }, z.object({ format: z.string(), subject: z.string(), doc: z.record(z.string(), z.unknown()) }));
    script([
      [use("a", "compose_layers", { format: "portrait", subject: "s", doc: { layers: [{ id: "cup", viewBox: "0 0 2 2" }] } })],
      [use("b", "compose_layers", { format: "portrait", subject: "s", doc: { fix_of: "fix1", set: { "doc.layers.0.viewBox": [0, 0, 2, 2] } } })],
      [{ type: "text", text: "ok" }],
    ]);
    await L.runToolLoop({ workspaceId: WS, feature: "agent:designer", system: "s", history: [{ role: "user", content: "x" }], tools: [t] });
    expect(got).toHaveLength(2);
    expect(got[1]).toEqual({ format: "portrait", subject: "s", doc: { layers: [{ id: "cup", viewBox: [0, 0, 2, 2] }] } });
    expect(JSON.stringify(calls[2].messages.at(-1))).toMatch(/Read as a fix: the fix was sent inside \\"doc\\"/);
  });

  it("7D.6: a turn that starts inside a job in production (resumed after a stop) gets the card, the stage's tools and the saved draft", async () => {
    calls.length = 0;
    const got: unknown[] = [];
    const t = tool("compose_layers", async (i) => {
      got.push(i);
      return "Rendered";
    });
    const other = tool("create_social_content", async () => "x");
    script([[use("a", "compose_layers", { fix_of: "job", set: { "doc.layers.0.viewBox": [0, 0, 2, 2] } })], [{ type: "text", text: "ok" }]]);
    const res = await L.runToolLoop({
      workspaceId: WS,
      feature: "agent:designer",
      system: "s",
      history: [{ role: "user", content: "continue the ad" }],
      tools: [t, other],
      stages: {
        key: () => "make",
        card: async () => "JOB CARD resumed",
        tools: (k) => (k === "make" ? ["compose_layers"] : null),
        drafts: () => [{ id: "job", tool: "compose_layers", input: { format: "portrait", subject: "s", doc: { layers: [{ id: "cup", viewBox: "0 0 2 2" }] } } }],
      },
    });
    expect(JSON.stringify(calls[0].messages)).toMatch(/continue the ad/);
    expect(JSON.stringify(calls[0].messages)).toMatch(/JOB CARD resumed/);
    expect(got).toEqual([{ format: "portrait", subject: "s", doc: { layers: [{ id: "cup", viewBox: [0, 0, 2, 2] }] } }]);
    expect(res.restarts?.[0]).toMatchObject({ stage: "make", atStep: 0 });
  });

  it("a new ad: the team first; own concepts only after a failure or a written rejection; two team rounds at most", () => {
    const j = mk("new");
    expect(J.conceptStep(J.getJob(WS, j.id)!)).toMatchObject({ askTeam: true, writeOwn: false });
    J.linkDirections(WS, j.id, "dd1");
    J.logConcept(WS, j.id, { source: "team", outcome: "offered", directionsId: "dd1" });
    expect(J.conceptStep(J.getJob(WS, j.id)!)).toMatchObject({ askTeam: false, writeOwn: false });
    J.logConcept(WS, j.id, { source: "team", outcome: "rejected", directionsId: "dd1", reason: "promises what the owner never said", next: "ask_team_again" });
    J.linkDirections(WS, j.id, "");
    expect(J.conceptStep(J.getJob(WS, j.id)!)).toMatchObject({ askTeam: true, writeOwn: false });
    J.logConcept(WS, j.id, { source: "team", outcome: "offered", directionsId: "dd2" });
    J.logConcept(WS, j.id, { source: "team", outcome: "rejected", directionsId: "dd2", reason: "still generic", next: "ask_team_again" });
    // Two team rounds were used: a third is not asked; she writes her own.
    expect(J.conceptStep(J.getJob(WS, j.id)!)).toMatchObject({ askTeam: false, writeOwn: true });
  });
  it("the team failing the checks lets her write her own", () => {
    const j = mk("new");
    J.logConcept(WS, j.id, { source: "team", outcome: "failed", directionsId: "" });
    expect(J.conceptStep(J.getJob(WS, j.id)!)).toMatchObject({ askTeam: false, writeOwn: true });
  });
  it("an adaptation (price, size, text, an existing campaign) needs no concept step", () => {
    const j = mk("adapt");
    expect(J.conceptStep(J.getJob(WS, j.id)!)).toMatchObject({ writeOwn: true });
    expect(J.getJob(WS, j.id)!.kind).toBe("adapt");
  });
  it("the method waits for a chosen concept, not only for concepts on the table", () => {
    const j = mk("new");
    db().prepare("INSERT INTO design_directions (id, workspace_id, brief, directions, created_at) VALUES ('ddx', ?, 'b', '[]', 0)").run(WS);
    J.setPhoto(WS, j.id, { assetId: "a", composition: "", light: "", colorTexture: "", productQuality: "", distractions: "", commercialPotential: "", improvements: "", brandFit: "", measured: null });
    J.linkDirections(WS, j.id, "ddx");
    expect(J.chooseMethod(WS, j.id, { methods: ["original_photo"], reason: "the photo is good as it is, relit locally" })).toMatchObject({ ok: false, problem: expect.stringMatching(/no concept was chosen yet/) });
    // Nor can a piece be rendered around the concept step.
    expect(J.productionRefusal(WS)).toMatch(/no chosen concept yet/);
  });
  it("no open job: rendering is not gated", () => {
    db().prepare("UPDATE ad_jobs SET status = 'done' WHERE workspace_id = ?").run(WS);
    expect(J.productionRefusal(WS)).toBeNull();
  });
  it("the professional track (lab only) allows one critique; the customer path keeps two", async () => {
    const OB = await import("./modules/economy/outputBudget");
    const was = process.env.STUDIO_TRACK;
    delete process.env.STUDIO_TRACK;
    expect(OB.critiquesPerPiece()).toBe(2);
    process.env.STUDIO_TRACK = "professional";
    expect(OB.critiquesPerPiece()).toBe(1);
    process.env.STUDIO_TRACK = "anything else";
    expect(OB.critiquesPerPiece()).toBe(2);
    if (was === undefined) delete process.env.STUDIO_TRACK;
    else process.env.STUDIO_TRACK = was;
  });
});

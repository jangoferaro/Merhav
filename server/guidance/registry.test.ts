/**
 * 7D.15 K1: the knowledge registry (versions, layers, a second source dropping in, no promotion of a business's
 * preference), the product situations (every package task mapped or marked, at most two rules, nothing promotional
 * where a customer is served), and the switch (off / shadow / apply; per business, agent, task, rule; env ceiling).
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("../db");
const { registry, registerSource, resetRegistry, parseSource } = await import("./registry");
const { selectGuidance } = await import("./select");
const { SITUATIONS, ROLE_SITUATION, PACKAGE_TASK_MAP, TOOL_SITUATION, teamState } = await import("./situations");
const C = await import("./control");

const PKG = path.resolve(import.meta.dirname, "../../docs/agents-audit/7d15/source/prime-brains-v1");
const policy = JSON.parse(fs.readFileSync(path.join(PKG, "policy.json"), "utf8")) as { routes: Record<string, string[]> };
const pb = () => registry().sources.find((s) => s.id === "prime-brains")!;
const rule = (id: string) => pb().rules.find((r) => r.id === id)!;

beforeAll(() => {
  setDb(openDb(":memory:"));
  C.resetGuidanceTables();
});
afterEach(() => {
  delete process.env.PROFESSIONAL_GUIDANCE;
  delete process.env.PROFESSIONAL_GUIDANCE_DEFAULT;
  resetRegistry();
});

describe("registry", () => {
  it("every principle has source, roles, activation decision, when not to apply and a way to check it helps", () => {
    expect(pb().rules).toHaveLength(37);
    for (const r of pb().rules) {
      expect(r.layer).toBe("shared");
      expect(r.status).toBe("active");
      expect(r.reason.length).toBeGreaterThan(10);
      expect(Array.isArray(r.notWhen)).toBe(true);
      expect(r.check.length).toBeGreaterThan(0);
      expect(r.reels.length).toBeGreaterThan(0);
      if (r.decision === "adopt" || r.decision === "adapt") expect(r.roles.length).toBeGreaterThan(0);
      else expect(r.roles).toEqual([]);
    }
  });

  it("a second knowledge source drops in as one more file: same shape, its own id and version", () => {
    const second = {
      id: "second-pack",
      version: "0.1.0",
      title: "demo",
      layer: "shared",
      preamble: { he: "הקדמה", it: "Premessa" },
      rules: [{ id: "answer", rev: 1, status: "active", layer: "shared", text: { he: "כלל דמו", it: "Regola demo" }, kind: "service", promotional: false, binding: false, roles: ["frontdesk"], decision: "adopt", reason: "demo source", notWhen: [], check: "demo", reels: [] }],
      routes: { "inbox.direct": ["answer"] },
    };
    registerSource(second);
    expect(registry().sources.map((s) => `${s.id}@${s.version}`)).toEqual(["prime-brains@1.0.0", "second-pack@0.1.0"]);
    // The same rule id in two sources does not collide: rules are read per source.
    expect(registry().rule("second-pack", "answer")!.text.he).toBe("כלל דמו");
    expect(registry().rule("prime-brains", "answer")!.text.he).toBe(rule("answer").text.he);
    const s = selectGuidance({ mode: "apply", locale: "it", situation: { ...SITUATIONS["inbox.direct"], source: "second-pack", rules: ["answer"] }, role: "frontdesk", policyChecked: true, blocked: false, salesSuppressed: false });
    expect(s).toMatchObject({ version: "second-pack@0.1.0", ids: ["answer"], text: "Premessa\nRegola demo" });
    expect(() => registerSource({ ...second })).not.toThrow();
    expect(registry().error).toMatch(/two sources named second-pack/);
  });

  it("refuses the brand and owner layers and any workspace origin: one business's preference is never promoted", () => {
    const base = { id: "xx", version: "1.0.0", title: "t", layer: "shared", preamble: { he: "a", it: "b" }, rules: [], routes: {} };
    expect(() => parseSource({ ...base, layer: "owner" })).toThrow(/per business/);
    expect(() => parseSource({ ...base, layer: "brand" })).toThrow(/per business/);
    const r = { ...pb().rules[0], workspace_id: "w1" };
    expect(() => parseSource({ ...base, rules: [r] })).toThrow(/workspace origin/);
    expect(() => parseSource({ ...base, rules: [pb().rules[0]], routes: { t: ["nope"] } })).toThrow(/unknown rule/);
    expect(() => parseSource({ ...base, rules: [pb().rules[0], pb().rules[0]] })).toThrow(/duplicate/);
    // No code path writes a source from a business's memories.
    const files = ["registry.ts", "select.ts", "situations.ts", "control.ts", "turn.ts"].map((f) => fs.readFileSync(path.join(import.meta.dirname, f), "utf8")).join("\n");
    expect(files).not.toMatch(/modules\/memory|FROM memories|INTO memories/);
    expect(files).not.toMatch(/writeFileSync/);
  });

  it("industry knowledge needs a named industry", () => {
    const base = { id: "ind", version: "1.0.0", title: "t", layer: "industry", preamble: { he: "a", it: "b" }, routes: {} };
    expect(() => parseSource({ ...base, rules: [{ ...pb().rules[0], layer: "industry" }] })).toThrow(/names no industry/);
    expect(() => parseSource({ ...base, industries: ["lodging"], rules: [{ ...pb().rules[0], layer: "industry" }] })).not.toThrow();
  });
});

describe("situations", () => {
  it("all 40 package tasks are mapped to a product situation or marked 'no connection found' with the reason", () => {
    expect(Object.keys(PACKAGE_TASK_MAP).sort()).toEqual(Object.keys(policy.routes).sort());
    for (const [task, m] of Object.entries(PACKAGE_TASK_MAP)) {
      expect(m.where.length).toBeGreaterThan(5);
      if (m.situation) expect(SITUATIONS[m.situation], task).toBeTruthy();
    }
    // Where the product keeps the package task id, it keeps the package's rules.
    for (const [id, s] of Object.entries(SITUATIONS)) if (policy.routes[id]) expect(s.rules, id).toEqual(policy.routes[id]);
  });

  it("each situation names known rules, at most two; each role's rules list the role", () => {
    for (const s of Object.values(SITUATIONS)) {
      expect(s.rules.length).toBeGreaterThan(0);
      expect(s.rules.length).toBeLessThanOrEqual(2);
      for (const id of s.rules) expect(rule(id), `${s.id}:${id}`).toBeTruthy();
    }
    for (const [role, sit] of Object.entries(ROLE_SITUATION)) {
      expect(SITUATIONS[sit].roles).toContain(role);
      for (const id of SITUATIONS[sit].rules) expect(rule(id).roles, `${role}:${id}`).toContain(role);
    }
    for (const sit of Object.values(TOOL_SITUATION)) expect(SITUATIONS[sit].roles).toBe("*");
  });

  it("nothing promotional where a customer is served or the result is an operation", () => {
    for (const s of Object.values(SITUATIONS))
      if (s.roles === "*" || s.family === "service" || s.family === "ops" || s.family === "decided") for (const id of s.rules) expect(rule(id).promotional, `${s.id}:${id}`).toBe(false);
  });

  it("roles outside the doctrine get no situation (studio is track K2; staffing and inventory are technical)", () => {
    for (const role of ["designer", "creative", "suppliers", "hr", "", "custom_agent"]) expect(teamState(role).situation).toBeNull();
  });
});

describe("selection", () => {
  const sit = SITUATIONS["marketing.offer"];
  const ok = { policyChecked: true, blocked: false, salesSuppressed: false };
  it("role must match; unknown state gives nothing; at most two rules", () => {
    expect(selectGuidance({ mode: "apply", locale: "he", situation: sit, role: "copywriter", ...ok }).ids).toEqual(["benefit", "proof"]);
    expect(selectGuidance({ mode: "apply", locale: "he", situation: sit, role: "frontdesk", ...ok }).ids).toEqual([]);
    expect(selectGuidance({ mode: "apply", locale: "he", situation: null, role: "copywriter", ...ok }).ids).toEqual([]);
    expect(selectGuidance({ mode: "apply", locale: "fr", situation: sit, role: "copywriter", ...ok }).ids).toEqual([]);
    expect(selectGuidance({ mode: "apply", locale: "he", situation: sit, role: "copywriter", policyChecked: true, blocked: false, salesSuppressed: undefined }).ids).toEqual([]);
    const wide = { ...sit, rules: ["benefit", "proof", "audience", "scene"] };
    expect(selectGuidance({ mode: "apply", locale: "he", situation: wide, role: "copywriter", ...ok }).ids).toHaveLength(2);
  });
  it("a promotional rule never rides on a service situation, whatever the route says", () => {
    const bad = { ...SITUATIONS["inbox.direct"], rules: ["recommend", "answer"] };
    expect(selectGuidance({ mode: "apply", locale: "it", situation: bad, role: "frontdesk", ...ok }).ids).toEqual(["answer"]);
  });
  it("outbound needs known permission (and for a follow-up a due date and a new reason)", () => {
    const f = SITUATIONS["outbound.follow"];
    expect(selectGuidance({ mode: "apply", locale: "he", situation: f, role: "followup", ...ok }).reason).toBe("outbound_guard");
    expect(selectGuidance({ mode: "apply", locale: "he", situation: f, role: "followup", ...ok, contactPermitted: true }).reason).toBe("outbound_guard");
    expect(selectGuidance({ mode: "apply", locale: "he", situation: f, role: "followup", ...ok, contactPermitted: true, followupDue: true, usefulUpdate: true }).ids).toEqual(["follow", "respect"]);
    expect(selectGuidance({ mode: "apply", locale: "he", situation: SITUATIONS["outbound.first"], role: "retention", ...ok, contactPermitted: true }).ids).toEqual(["outreach", "action"]);
  });
  it("shadow chooses ids and adds no text; disabled and already-given rules are skipped", () => {
    expect(selectGuidance({ mode: "shadow", locale: "he", situation: sit, role: "copywriter", ...ok })).toMatchObject({ ids: ["benefit", "proof"], text: "" });
    expect(selectGuidance({ mode: "apply", locale: "he", situation: sit, role: "copywriter", ...ok, disabled: new Set(["proof"]) }).ids).toEqual(["benefit"]);
    expect(selectGuidance({ mode: "apply", locale: "he", situation: sit, role: "copywriter", ...ok, given: new Set(["benefit", "proof"]) })).toMatchObject({ ids: [], reason: "nothing_new" });
  });
  it("a retired rule (status) is never selected", () => {
    const src = JSON.parse(JSON.stringify(pb()));
    src.id = "retire-demo";
    src.rules.find((r: { id: string }) => r.id === "benefit").status = "retired";
    registerSource(src);
    expect(selectGuidance({ mode: "apply", locale: "he", situation: { ...sit, source: "retire-demo" }, role: "copywriter", ...ok }).ids).toEqual(["proof"]);
  });
});

describe("switch", () => {
  const agent = { id: "a1", catalog_key: "copywriter" };
  it("off by default and for anything that is not off|shadow|apply; nothing is read or written when off", () => {
    expect(C.systemMode()).toBe("off");
    process.env.PROFESSIONAL_GUIDANCE = "on";
    expect(C.systemMode()).toBe("off");
    process.env.PROFESSIONAL_GUIDANCE = "apply";
    expect(C.effectiveMode("w1", agent, "marketing.offer")).toBe("apply");
  });
  it("the env switch is the ceiling; task > agent > agent kind > business > system rows > default", () => {
    process.env.PROFESSIONAL_GUIDANCE = "shadow";
    C.setGuidance("w1", "business", "*", "apply", "test");
    expect(C.effectiveMode("w1", agent, "marketing.offer")).toBe("shadow");
    process.env.PROFESSIONAL_GUIDANCE = "apply";
    expect(C.effectiveMode("w1", agent, "marketing.offer")).toBe("apply");
    C.setGuidance("w1", "agent", "copywriter", "shadow", "test");
    expect(C.effectiveMode("w1", agent, "marketing.offer")).toBe("shadow");
    C.setGuidance("w1", "agent", "a1", "off", "test");
    expect(C.effectiveMode("w1", agent, "marketing.offer")).toBe("off");
    C.setGuidance("w1", "task", "marketing.offer", "apply", "test");
    expect(C.effectiveMode("w1", agent, "marketing.offer")).toBe("apply");
    expect(C.effectiveMode("w2", agent, "marketing.offer")).toBe("apply");
    C.setGuidance("", "business", "*", "off", "test");
    expect(C.effectiveMode("w2", agent, "marketing.offer")).toBe("off");
    C.clearGuidance("", "business", "*");
    process.env.PROFESSIONAL_GUIDANCE_DEFAULT = "off";
    expect(C.effectiveMode("w2", agent, "marketing.offer")).toBe("off");
    expect(C.effectiveMode("w1", agent, "marketing.offer")).toBe("apply");
  });
  it("a rule can be switched off for one business or retired system-wide", () => {
    C.setGuidance("w1", "rule", "proof", "off", "test");
    C.setGuidance("", "rule", "voice", "off", "test");
    expect([...C.disabledRules("w1")].sort()).toEqual(["proof", "voice"]);
    expect([...C.disabledRules("w2")]).toEqual(["voice"]);
    expect(() => C.setGuidance("w1", "rule", "proof", "apply", "test")).toThrow();
  });
  it("the record holds ids only, and comparison reads it by version, mode and situation", () => {
    C.logGuidance({ ws: "w1", agentKey: "copywriter", channel: "web", depth: 1, via: "turn", situation: "marketing.offer", state: "role", version: "prime-brains@1.0.0", mode: "apply", reason: "advice", ids: ["benefit", "proof"], chars: 400, scopeTask: "t_1" });
    C.logGuidance({ ws: "w1", agentKey: "copywriter", channel: "web", depth: 1, via: "turn", situation: "marketing.offer", state: "role", version: "prime-brains@1.0.0", mode: "shadow", reason: "shadow", ids: ["benefit", "proof"], chars: 0, scopeTask: "t_2" });
    const cmp = C.compareGuidance({ workspaceId: "w1" });
    expect(cmp.map((r) => `${r.mode}:${r.situation}:${r.turns}:${r.avgChars}`)).toEqual(["apply:marketing.offer:1:400", "shadow:marketing.offer:1:0"]);
    const cols = (db().prepare("PRAGMA table_info(guidance_log)").all() as { name: string }[]).map((c) => c.name).sort();
    // 7D.17 N6 (schema change on purpose): sent_ids, evidence and evidence_basis keep "selected", "sent" and "shown to
    // be applied" apart. Still ids and states only, no content.
    expect(cols).toEqual(["agent_key", "at", "channel", "chars", "depth", "evidence", "evidence_basis", "id", "mode", "ms", "reason", "rule_ids", "scope_task", "sent_ids", "situation", "state", "version", "via", "workspace_id"]);
  });
});

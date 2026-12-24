/**
 * 7C acceptance: upgrading agents of new and old businesses (Hebrew and Italian) while everything the
 * owner made or changed stays theirs. Dummy businesses; no network, no paid call, no real data.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { db, newId } from "../../db";
import { installTeam } from "../../modules/team";
import { saveAgent } from "../../modules/agents";
import { identifyAgents } from "../identify";
import { applyUpgrade, approveGrant, planUpgrade, rollbackUpgrade } from "../engine";
import { catalogContent, latestVersion, registerAgentKind } from "../catalog";
import { agentByKey, DEMO_TARGETS, fresh, makeLegacy, registerDemoV2, snapshotBusiness } from "./setup";

const tools = (a: { tools: string } | undefined) => JSON.parse(a!.tools) as string[];
const open = (ws: string) => db().prepare("SELECT field, reason, catalog_key FROM agent_conflicts WHERE workspace_id = ? AND status = 'open'").all(ws) as { field: string; reason: string; catalog_key: string }[];

beforeEach(() => fresh());

describe.each(["he1", "it1"])("%s", (ws) => {
  const loc = ws === "he1" ? "he" : "it";

  it("new business: every agent is recorded at install, and the release upgrades the untouched ones", () => {
    installTeam(ws);
    expect(identifyAgents(ws).every((i) => i.evidence === "recorded")).toBe(true);
    const rel = registerDemoV2();
    const res = applyUpgrade(ws, rel);
    expect(res.upgraded).toBe(4);
    expect(agentByKey(ws, "copywriter")!.instructions).toContain(loc === "he" ? "[v2 הדגמה]" : "[v2 demo]");
    expect(agentByKey(ws, "frontdesk")!.greeting).toContain("v2");
    // A free tool comes with the version; a tool that acts outside waits for the owner.
    expect(tools(agentByKey(ws, "social"))).toContain("read_data");
    expect(tools(agentByKey(ws, "copywriter"))).not.toContain("web_search");
    expect(db().prepare("SELECT status FROM agent_grants WHERE agent_id = ? AND tool = 'web_search'").get(agentByKey(ws, "copywriter")!.id)).toMatchObject({ status: "waiting" });
    // A tool the catalog removed is taken away (narrowing only).
    expect(tools(agentByKey(ws, "seo"))).not.toContain("blog");
    expect(agentByKey(ws, "copywriter")!.catalog_version).toBe(DEMO_TARGETS.copywriter);
  });

  it("old business (before versioning): identified by content, adopted, then upgraded", () => {
    installTeam(ws);
    makeLegacy(ws);
    const ids = identifyAgents(ws);
    expect(ids.filter((i) => i.evidence === "exact").length).toBe(31);
    const rel = registerDemoV2();
    const dry = planUpgrade(ws, rel);
    expect(dry.agents.filter((a) => a.adopt).length).toBe(31);
    expect(dry.unidentified.length).toBe(0);
    const res = applyUpgrade(ws, rel);
    expect(res.adopted + res.upgraded).toBe(31);
    expect(agentByKey(ws, "copywriter")!.catalog_version).toBe(DEMO_TARGETS.copywriter);
    expect(agentByKey(ws, "ceo")!.catalog_version).toBe(1);
  });

  it("owner renamed the agent: the name stays, the professional update lands", () => {
    installTeam(ws);
    const cw = agentByKey(ws, "copywriter")!;
    db().prepare("UPDATE agents SET name = ? WHERE id = ?").run(loc === "he" ? "רותם הכותבת" : "Rossella", cw.id);
    applyUpgrade(ws, registerDemoV2());
    const after = agentByKey(ws, "copywriter")!;
    expect(after.name).toBe(loc === "he" ? "רותם הכותבת" : "Rossella");
    expect(after.instructions).toContain("v2");
  });

  it("owner changed the instructions: theirs stay, and it is a conflict for a person", () => {
    installTeam(ws);
    const cw = agentByKey(ws, "copywriter")!;
    const mine = `${cw.instructions}\nOWNER: always mention the free parking.`;
    db().prepare("UPDATE agents SET instructions = ? WHERE id = ?").run(mine, cw.id);
    const rel = registerDemoV2();
    expect(planUpgrade(ws, rel).agents.find((a) => a.key === "copywriter")!.conflicts).toEqual(["instructions"]);
    applyUpgrade(ws, rel);
    expect(agentByKey(ws, "copywriter")!.instructions).toBe(mine);
    expect(open(ws)).toContainEqual({ field: "instructions", reason: "both_changed", catalog_key: "copywriter" });
  });

  it("owner restricted permissions: a removed tool never comes back; a proposed tool needs the owner's yes", () => {
    installTeam(ws);
    const fd = agentByKey(ws, "frontdesk")!;
    db().prepare("UPDATE agents SET tools = ? WHERE id = ?").run(JSON.stringify(["knowledge", "read_data"]), fd.id); // no booking, no write
    const approvals = JSON.stringify({ bookings: "approve", messages: "approve" });
    db().prepare("UPDATE workspaces SET approvals = ? WHERE id = ?").run(approvals, ws);
    applyUpgrade(ws, registerDemoV2());
    expect(tools(agentByKey(ws, "frontdesk"))).toEqual(["knowledge", "read_data"]);
    expect((db().prepare("SELECT approvals FROM workspaces WHERE id = ?").get(ws) as { approvals: string }).approvals).toBe(approvals);
    const cw = agentByKey(ws, "copywriter")!;
    expect(approveGrant(ws, cw.id, "web_search")).toBe(true);
    expect(tools(agentByKey(ws, "copywriter"))).toContain("web_search");
    expect(approveGrant(ws, cw.id, "web_search")).toBe(false); // once
  });

  it("the business's own agents are reported as custom and never touched", () => {
    installTeam(ws);
    const mine = saveAgent(ws, { name: "Bot Pizza", role: "specialist", description: "my own", instructions: "mine", tools: ["knowledge"], rules: "", widget_enabled: false, greeting: "" });
    const before = JSON.stringify(db().prepare("SELECT * FROM agents WHERE id = ?").get(mine.id));
    const rel = registerDemoV2();
    const dry = planUpgrade(ws, rel);
    expect(dry.unidentified.find((u) => u.agentId === mine.id)).toMatchObject({ custom: true });
    applyUpgrade(ws, rel);
    expect(JSON.stringify(db().prepare("SELECT * FROM agents WHERE id = ?").get(mine.id))).toBe(before);
  });

  it("memories, conversations, messages, routines, approvals and branding are left exactly as they were", () => {
    installTeam(ws);
    const fd = agentByKey(ws, "frontdesk")!;
    db().prepare("INSERT INTO memories (workspace_id, text, created_at) VALUES (?, 'likes mornings', 1)").run(ws);
    const conv = newId();
    db().prepare("INSERT INTO conversations (id, workspace_id, agent_id, channel, created_at, updated_at) VALUES (?,?,?, 'widget', 1, 1)").run(conv, ws, fd.id);
    db().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, 'user', 'hi', 1)").run(conv);
    db().prepare("UPDATE workspaces SET brand_kit = ? WHERE id = ?").run(JSON.stringify({ colors: ["#123456"] }), ws);
    const pick = () => {
      const s = JSON.parse(snapshotBusiness(ws));
      return JSON.stringify({ m: s.memories, c: s.conversations, msg: s.messages, r: s.routines, w: s.workspace });
    };
    const before = pick();
    applyUpgrade(ws, registerDemoV2());
    expect(pick()).toBe(before);
  });

  it("an interrupted upgrade leaves nothing half-done, and running it again finishes it", () => {
    installTeam(ws);
    makeLegacy(ws);
    const rel = registerDemoV2();
    const before = snapshotBusiness(ws);
    expect(() => applyUpgrade(ws, rel, { runId: "r1", interruptAfter: 7 })).toThrow(/interrupted/);
    expect(snapshotBusiness(ws)).toBe(before);
    expect(db().prepare("SELECT count(*) AS n FROM agent_upgrades").get()).toEqual({ n: 0 });
    expect(applyUpgrade(ws, rel, { runId: "r1" }).status).toBe("applied");
    expect(agentByKey(ws, "copywriter")!.catalog_version).toBe(DEMO_TARGETS.copywriter);
  });

  it("running the same upgrade twice changes nothing the second time (no duplicate agent, tool, grant or routine)", () => {
    installTeam(ws);
    const rel = registerDemoV2();
    applyUpgrade(ws, rel, { runId: "r1" });
    const after1 = snapshotBusiness(ws);
    const counts = () => db().prepare("SELECT (SELECT count(*) FROM agents) a, (SELECT count(*) FROM agent_grants) g, (SELECT count(*) FROM routines) r, (SELECT count(*) FROM agent_conflicts) c").get();
    const c1 = counts();
    expect(applyUpgrade(ws, rel, { runId: "r1" }).status).toBe("already_applied");
    expect(applyUpgrade(ws, rel, { runId: "r2" }).status).toBe("nothing_to_do");
    expect(snapshotBusiness(ws)).toBe(after1);
    expect(counts()).toEqual(c1);
  });

  it("rollback brings back exactly the business as it was, personalisation included", () => {
    installTeam(ws);
    makeLegacy(ws);
    const cw = agentByKey(ws, "copywriter") ?? (db().prepare("SELECT * FROM agents WHERE workspace_id = ? AND department = 'marketing' AND description = ?").get(ws, catalogContent("copywriter", loc, latestVersion("copywriter"))!.description) as { id: string });
    db().prepare("UPDATE agents SET name = 'Renamed' WHERE id = ?").run(cw.id);
    const before = snapshotBusiness(ws);
    const res = applyUpgrade(ws, registerDemoV2(), { runId: "r1" });
    expect(res.upgraded).toBeGreaterThan(0);
    expect(snapshotBusiness(ws)).not.toBe(before);
    const rb = rollbackUpgrade(ws, "r1");
    expect(rb.blocked).toEqual([]);
    expect(snapshotBusiness(ws)).toBe(before);
    expect(db().prepare("SELECT count(*) AS n FROM agent_base WHERE workspace_id = ?").get(ws)).toEqual({ n: 0 });
    expect(rollbackUpgrade(ws, "r1")).toEqual({ restored: 0, removed: 0, blocked: [] }); // again: nothing
  });

  it("rollback never erases a change the owner made after the upgrade", () => {
    installTeam(ws);
    applyUpgrade(ws, registerDemoV2(), { runId: "r1" });
    const cw = agentByKey(ws, "copywriter")!;
    db().prepare("UPDATE agents SET greeting = 'mine, after' WHERE id = ?").run(cw.id);
    const rb = rollbackUpgrade(ws, "r1");
    expect(rb.blocked).toEqual([{ agentId: cw.id, reason: "changed_after_upgrade" }]);
    expect(agentByKey(ws, "copywriter")!.greeting).toBe("mine, after");
    expect(agentByKey(ws, "copywriter")!.catalog_version).toBe(DEMO_TARGETS.copywriter);
    expect(agentByKey(ws, "social")!.catalog_version).toBe(DEMO_TARGETS.social - 1); // the version installed before the demo
  });

  it("a new kind of agent joins an existing team: right department and manager, no outside tools, paused, once", () => {
    installTeam(ws);
    const content = { name: loc === "he" ? "דנה · מלאי" : "Dario · Magazzino", description: "DEMO inventory", instructions: "DEMO", rules: "", greeting: "", tools: ["knowledge", "read_data", "write_data"], department: "operations", avatar: "", reportsTo: "coo", widget: false };
    registerAgentKind({ key: "demo_inventory", layer: "team", professional: "demo_inventory", department: "operations", content: { [loc]: content } });
    const rel = { id: "demo-add", targets: {}, add: ["demo_inventory"] };
    expect(planUpgrade(ws, rel).adds[0]).toMatchObject({ status: "add", parentKey: "coo", toolsGranted: ["knowledge", "read_data"], grantsWaiting: ["write_data"] });
    applyUpgrade(ws, rel, { runId: "a1" });
    const a = agentByKey(ws, "demo_inventory")!;
    expect((a as unknown as { parent_id: string }).parent_id).toBe(agentByKey(ws, "coo")!.id);
    expect(tools(a)).toEqual(["knowledge", "read_data"]);
    expect(a.widget_enabled).toBe(0);
    expect(applyUpgrade(ws, rel, { runId: "a2" }).status).toBe("nothing_to_do");
    expect(db().prepare("SELECT count(*) AS n FROM agents WHERE workspace_id = ? AND catalog_key = 'demo_inventory'").get(ws)).toEqual({ n: 1 });
    // The other market has no content for it: not added there.
    const other = ws === "he1" ? "it1" : "he1";
    installTeam(other);
    expect(planUpgrade(other, rel).adds[0].status).toBe("no_market");
  });
});

describe("identification edge cases", () => {
  it("an old CEO under a past name, with the shipped instructions, is identified by content (it)", () => {
    installTeam("it1");
    makeLegacy("it1");
    db().prepare("UPDATE agents SET name = 'Marco · Direttore' WHERE workspace_id = 'it1' AND department = 'ceo'").run();
    const ceo = identifyAgents("it1").find((i) => i.name === "Marco · Direttore")!;
    expect(ceo).toMatchObject({ key: "ceo", evidence: "exact" });
  });

  it("an agent that matches only by name is not adopted: a person decides (he)", () => {
    installTeam("he1");
    makeLegacy("he1");
    const cw = db().prepare("SELECT id, name FROM agents WHERE workspace_id = 'he1' AND department = 'marketing' AND instructions = ?").get(catalogContent("copywriter", "he", latestVersion("copywriter"))!.instructions) as { id: string; name: string };
    db().prepare("UPDATE agents SET instructions = 'owner rewrote all', description = 'owner rewrote' WHERE id = ?").run(cw.id);
    const i = identifyAgents("he1").find((x) => x.agentId === cw.id)!;
    expect(i).toMatchObject({ key: null, evidence: "weak", candidates: ["copywriter"] });
    const dry = planUpgrade("he1", registerDemoV2());
    expect(dry.needsHuman).toBe(true);
    expect(dry.agents.find((a) => a.agentId === cw.id)).toBeUndefined();
    applyUpgrade("he1", { id: "demo-next", targets: { copywriter: DEMO_TARGETS.copywriter } });
    expect((db().prepare("SELECT instructions, catalog_key FROM agents WHERE id = ?").get(cw.id) as { instructions: string; catalog_key: string })).toEqual({ instructions: "owner rewrote all", catalog_key: "" });
  });

  it("old business: a field only the owner changed is theirs, with nothing to review; a field the catalog also changed is reviewed (he)", () => {
    installTeam("he1");
    makeLegacy("he1");
    const pickBy = (key: string) => db().prepare("SELECT id, instructions FROM agents WHERE workspace_id = 'he1' AND instructions = ?").get(catalogContent(key, "he", latestVersion(key))!.instructions) as { id: string; instructions: string };
    const cw = pickBy("copywriter");
    const so = pickBy("social");
    db().prepare("UPDATE agents SET name = 'רותם' WHERE id = ?").run(cw.id); // v2 does not change names
    // 7D.13-P: social's rules: no version (real or demo) changes them, so the field is the owner's alone.
    db().prepare("UPDATE agents SET rules = rules || ? WHERE id = ?").run("\nOWNER", so.id);
    applyUpgrade("he1", registerDemoV2());
    expect(open("he1")).toEqual([]);
    expect((db().prepare("SELECT name FROM agents WHERE id = ?").get(cw.id) as { name: string }).name).toBe("רותם");
    expect((db().prepare("SELECT rules FROM agents WHERE id = ?").get(so.id) as { rules: string }).rules).toMatch(/OWNER$/);

    fresh();
    installTeam("he1");
    makeLegacy("he1");
    const cw2 = pickBy("copywriter");
    db().prepare("UPDATE agents SET instructions = ? WHERE id = ?").run(`${cw2.instructions}\nOWNER`, cw2.id); // and v2 changes it too
    applyUpgrade("he1", registerDemoV2());
    expect(open("he1")).toEqual([{ field: "instructions", reason: "base_unknown", catalog_key: "copywriter" }]);
    expect((db().prepare("SELECT instructions FROM agents WHERE id = ?").get(cw2.id) as { instructions: string }).instructions).toMatch(/OWNER$/);
  });

  it("an old business on a plan with no room gets no new agent (plan limit)", () => {
    fresh("starter");
    for (let i = 0; i < 8; i++) saveAgent("he1", { name: `a${i}`, role: "specialist", description: "", instructions: "", tools: [], rules: "", widget_enabled: false, greeting: "" });
    registerAgentKind({ key: "demo_x", layer: "team", professional: "demo_x", department: "operations", content: { he: { name: "x", description: "x", instructions: "x", rules: "", greeting: "", tools: ["knowledge"], department: "operations", avatar: "", reportsTo: null, widget: false } } });
    expect(planUpgrade("he1", { id: "x", targets: {}, add: ["demo_x"] }).adds[0].status).toBe("plan_limit");
    expect(applyUpgrade("he1", { id: "x", targets: {}, add: ["demo_x"] }).added).toBe(0);
  });

  it("a business with no industry template upgrades like any other (it)", () => {
    installTeam("it1");
    expect(identifyAgents("it1").some((i) => i.key?.startsWith("industry."))).toBe(false);
    expect(applyUpgrade("it1", registerDemoV2()).upgraded).toBe(4);
  });

  it("complete isolation: upgrading and rolling back one business never touches another", () => {
    installTeam("he1");
    installTeam("it1");
    const it = snapshotBusiness("it1");
    const rel = registerDemoV2();
    applyUpgrade("he1", rel, { runId: "r1" });
    expect(snapshotBusiness("it1")).toBe(it);
    rollbackUpgrade("he1", "r1");
    rollbackUpgrade("it1", "r1"); // another business's run id: nothing to do here
    expect(snapshotBusiness("it1")).toBe(it);
  });
});

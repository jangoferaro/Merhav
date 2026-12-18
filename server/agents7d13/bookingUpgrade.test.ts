/**
 * 7D.13-D2: existing businesses reach the booking roles' new versions only through RELEASE_7D13_BOOKING,
 * with the owner's changes kept and an exact rollback. Two old businesses with different data:
 *   he1  team made before versioning (adopted by evidence), the owner renamed the setter and added a line of
 *        their own; the he-bnb template at version 1, the owner took "messaging" away from reservations;
 *   it1  team + it-fitness at version 1 (versioned), the owner added a line to the front desk and took
 *        "booking" away from the setter; no staff, services or units: the single calendar keeps working.
 * Level: code-proof (real installers, real engine, real tool building; the model is scripted).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../regression-agents/fakeSdk");
const { db } = await import("../db");
const { installTeam } = await import("../modules/team");
const { installTemplate } = await import("../modules/templates");
const { saveAgent, getAgent, runAgentTurn } = await import("../modules/agents");
const { catalogContent, latestVersion } = await import("../upgrades/catalog");
const { applyUpgrade, planUpgrade, rollbackUpgrade } = await import("../upgrades/engine");
const { RELEASE_7D13_BOOKING, RELEASES_7D13_BOOKING } = await import("../upgrades/releases");
const { pick } = await import("../upgrades/merge");
const { deniedTools } = await import("../precedence");
const booking = await import("../modules/booking");
const lodging = await import("../modules/lodging");
const { fresh, makeLegacy, snapshotBusiness, agentByKey } = await import("../upgrades/tests/setup");

const KEYS = Object.keys(RELEASE_7D13_BOOKING.targets);
const loc = (ws: string) => (ws === "he1" ? "he" : "it");

/** Every targeted agent present in the business back at version 1 (as before this release). */
function toV1(ws: string) {
  for (const k of KEYS) {
    const a = agentByKey(ws, k);
    if (!a) continue;
    const v1 = catalogContent(k, loc(ws), 1)!;
    db().prepare("UPDATE agents SET description = ?, instructions = ?, tools = ?, catalog_version = 1 WHERE id = ?").run(v1.description, v1.instructions, JSON.stringify(v1.tools), a.id);
    db().prepare("UPDATE agent_base SET version = 1, base = ? WHERE agent_id = ?").run(JSON.stringify(pick(v1)), a.id);
  }
}
const toolsOf = async (ws: string, id: string) => {
  setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
  await runAgentTurn({ agent: getAgent(ws, id)!, channel: "web", history: [], userText: "task", depth: 1 } as never);
  return calls[0].tools?.map((t) => t.name) ?? [];
};
const idNamed = (ws: string, like: string) => (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND name LIKE ?").get(ws, like) as { id: string }).id;

beforeEach(() => fresh());

describe("7D.13-D2 booking release on old businesses", () => {
  it("each targeted kind has a version 2 in its markets; no permission is added or removed; the designer is not part of it", () => {
    expect(KEYS).toHaveLength(17);
    for (const r of RELEASES_7D13_BOOKING) {
      expect(latestVersion(r.key)).toBe(2);
      expect(r.version.toolsAdded).toEqual([]);
      expect(r.version.toolsRemoved).toEqual([]);
      for (const l of r.version.compat.markets) expect(catalogContent(r.key, l, 2)!.tools).toEqual(catalogContent(r.key, l, 1)!.tools);
    }
    expect(KEYS).not.toContain("designer");
  });

  it("he1 (legacy team + he-bnb): renamed setter and its own line kept, messaging stays away from reservations, rollback exact", async () => {
    installTeam("he1");
    toV1("he1");
    makeLegacy("he1");
    installTemplate("he1", "he-bnb");
    toV1("he1");
    const setterId = idNamed("he1", "שקד%");
    const s = getAgent("he1", setterId)!;
    saveAgent("he1", { ...s, name: "שקד שלנו · יומן", instructions: `${s.instructions}\nבימי שישי לא קובעים.` }, setterId);
    const res = getAgent("he1", agentByKey("he1", "industry.he-bnb.1")!.id)!;
    saveAgent("he1", { ...res, tools: res.tools.filter((t) => t !== "messaging") }, res.id);
    lodging.saveUnit("he1", { name: "צימר הגפן", max_adults: 2 });
    const before = snapshotBusiness("he1");

    const plan = planUpgrade("he1", RELEASE_7D13_BOOKING);
    for (const a of plan.agents) expect(a.grantsWaiting).toEqual([]);
    expect(plan.agents.filter((a) => a.from === 1 && a.to === 2).map((a) => a.key).sort()).toEqual(["industry.he-bnb.1", "industry.he-bnb.2", "setter"]);
    applyUpgrade("he1", RELEASE_7D13_BOOKING, { runId: "d2-he1" });
    expect(applyUpgrade("he1", RELEASE_7D13_BOOKING, { runId: "d2-he1" }).upgraded ?? 0).toBe(0);

    const after = getAgent("he1", setterId)!;
    expect(after.name).toBe("שקד שלנו · יומן");
    // The owner's own instructions win; the new line is a conflict a person reviews (the tools work either way).
    expect(after.instructions).toContain("בימי שישי לא קובעים.");
    expect(after.instructions).not.toContain("add_services");
    expect(plan.agents.find((a) => a.key === "setter")!.conflicts).toContain("instructions");
    expect(getAgent("he1", agentByKey("he1", "industry.he-bnb.2")!.id)!.instructions).toContain("list_stays");
    const resAfter = getAgent("he1", res.id)!;
    expect(resAfter.instructions).toContain("prepare_stay_message");
    expect(resAfter.tools).not.toContain("messaging");
    expect(deniedTools(res.id)).toEqual(["messaging"]);
    const t = await toolsOf("he1", res.id);
    expect(t).toContain("list_stays");
    expect(t).not.toContain("prepare_stay_message");
    expect(t).not.toContain("send_message");
    expect(db().prepare("SELECT count(*) n FROM routines WHERE workspace_id = 'he1' AND enabled = 1").get()).toEqual({ n: 0 });

    rollbackUpgrade("he1", "d2-he1");
    expect(snapshotBusiness("he1")).toBe(before);
  });

  it("it1 (team + it-fitness, versioned, no staff/services/units): the owner's line and removed booking kept; single calendar unchanged; rollback exact", async () => {
    // The set-up order of onboarding: the team without its generic desk, then the template's receptionist
    // (7D.13-P: a template added to a business that already has a desk maps its receptionist onto it).
    installTeam("it1", { skipFrontDesk: true });
    installTemplate("it1", "it-fitness");
    toV1("it1");
    const fd = getAgent("it1", agentByKey("it1", "industry.it-fitness.0")!.id)!;
    saveAgent("it1", { ...fd, instructions: `${fd.instructions}\nDai sempre del Lei.` }, fd.id);
    const setter = getAgent("it1", agentByKey("it1", "setter")!.id)!;
    saveAgent("it1", { ...setter, tools: setter.tools.filter((x) => x !== "booking") }, setter.id);
    booking.saveBookingSettings("it1", { ...booking.getBookingSettings("it1").settings, enabled: true, minNoticeHours: 0 });
    const before = snapshotBusiness("it1");

    applyUpgrade("it1", RELEASE_7D13_BOOKING, { runId: "d2-it1" });
    for (const k of ["setter", "industry.it-fitness.0"]) expect(agentByKey("it1", k)!.catalog_version).toBe(2);
    const fdAfter = getAgent("it1", fd.id)!;
    expect(fdAfter.instructions).toContain("Dai sempre del Lei.");
    expect(fdAfter.instructions).not.toContain("join_waitlist"); // both changed: the owner's text stays, a person reviews
    // The setter's text was not touched by the owner (only its tools): it takes the new line.
    expect(getAgent("it1", setter.id)!.instructions).toContain("join_waitlist");
    expect(getAgent("it1", setter.id)!.tools).not.toContain("booking");
    expect(await toolsOf("it1", setter.id)).not.toContain("book_appointment");
    // No staff, services or units: the front desk's tools are the single calendar's, with no staff field, and stays tools are absent.
    setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
    await runAgentTurn({ agent: fdAfter, channel: "widget", history: [], userText: "hi", conversationId: "cv1" } as never);
    const check = (calls[0].tools as { name: string; input_schema?: { properties?: Record<string, unknown> } }[]).find((x) => x.name === "check_availability")!;
    expect(Object.keys(check.input_schema!.properties!)).not.toContain("staff");
    expect(calls[0].tools!.map((x) => x.name)).not.toContain("check_stay_availability");

    rollbackUpgrade("it1", "d2-it1");
    expect(snapshotBusiness("it1")).toBe(before);
  });
});

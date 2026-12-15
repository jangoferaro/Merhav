/**
 * 7D.12 flow 6: the morning routine with a mock clock, and the upgrade (and rollback) of an existing,
 * customised business. Local only: the owner's WhatsApp line and the content idea (a model call) are
 * mocked; the upgrade is the DEMO release of the 7C tests (no real release).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { evidence } from "./evidence";

const sentBriefs = vi.hoisted(() => [] as { ws: string; text: string; at: number }[]);
vi.mock("../llm", async (orig) => ({ ...((await orig()) as object), generateStructured: async () => ({ topic: "demo idea", where: "Instagram", why: "demo" }) }));
vi.mock("../modules/ownerline", async (orig) => ({
  ...((await orig()) as object),
  notifyOwner: vi.fn(async (ws: string, text: string) => (sentBriefs.push({ ws, text, at: Date.now() }), true)),
}));

const { db, newId } = await import("../db");
const { installTeam } = await import("../modules/team");
const { dueBriefs, todaysBrief } = await import("../modules/brief");
const { zonedToUtc } = await import("../../shared/booking");
const { saveAgent, getAgent } = await import("../modules/agents");
const { deniedTools } = await import("../precedence");
const { fresh, registerDemoV2, agentByKey, snapshotBusiness } = await import("../upgrades/tests/setup");
const { applyUpgrade, approveGrant, rollbackUpgrade } = await import("../upgrades/engine");

const clock = (ws: string, date: string, time: string) => vi.setSystemTime(new Date(zonedToUtc(date, time, ws.startsWith("it") ? "Europe/Rome" : "Asia/Jerusalem")));

describe("flow 6a morning routine, mock clock", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    fresh();
    sentBriefs.length = 0;
    // he1: routine OFF. it1: routine ON. he2: routine ON, with an open case and an action waiting for approval.
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he2','עסק הדגמה ב','he','business',0)").run();
    db().prepare("UPDATE workspaces SET morning_brief = 0 WHERE id = 'he1'").run();
    db().prepare("UPDATE workspaces SET morning_brief = 1 WHERE id IN ('it1','he2')").run();
    clock("he2", "2027-01-12", "06:00");
    for (const ws of ["he1", "it1", "he2"]) {
      installTeam(ws);
      // A customer wrote in (the business is in use), and there was activity this week.
      db().prepare("INSERT INTO conversations (id, workspace_id, kind, channel, external_id, created_at, updated_at, mode) VALUES (?, ?, 'agent', 'widget', 'v', ?, ?, ?)").run(`c-${ws}`, ws, Date.now() - 3600e3, Date.now(), ws === "he2" ? "human" : "ai");
      db().prepare("INSERT INTO activity (workspace_id, kind, summary, created_at) VALUES (?, 'demo', 'demo', ?)").run(ws, Date.now() - 3600e3);
    }
    // he2: a message waiting for approval, and a booking request waiting for the owner's confirmation (in 3 days).
    db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, body, status, created_at) VALUES ('he2','whatsapp','+972520000011','draft','pending',?)").run(Date.now());
    const s = Date.now() + 3 * 864e5;
    db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, starts_at, ends_at, status, source, created_at) VALUES ('bp','he2','demo','Demo P','+972520000012',?,?,'pending','agent',?)").run(s, s + 3600e3, Date.now());
    // it1 (other data): a request in 5 days and a cancelled one, which waits for nobody.
    db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, starts_at, ends_at, status, source, created_at) VALUES ('bi','it1','demo','Demo I','+393330000012',?,?,'pending','public',?), ('bx','it1','demo','Demo X','+393330000013',?,?,'cancelled','public',?)").run(s + 2 * 864e5, s + 2 * 864e5 + 3600e3, Date.now(), s, s + 3600e3, Date.now());
  });

  it("one brief, at 08:00 local, only where the routine is on; the open case and what waits for approval are in it", async () => {
    clock("he2", "2027-01-12", "07:59");
    await dueBriefs();
    expect(sentBriefs).toEqual([]);
    clock("he2", "2027-01-12", "08:01"); // 07:01 in Rome: not yet for it1
    await dueBriefs();
    await dueBriefs();
    expect(sentBriefs.map((b) => b.ws)).toEqual(["he2"]);
    clock("it1", "2027-01-12", "08:00");
    await dueBriefs();
    clock("he2", "2027-01-12", "13:00");
    await dueBriefs();
    expect(sentBriefs.map((b) => b.ws)).toEqual(["he2", "it1"]);
    expect(todaysBrief("he1")).toBeNull();
    const he2 = sentBriefs[0].text;
    evidence("f6-6a-briefs", { sent: sentBriefs });
    expect(he2).toContain("1 שיחות מחכות לכם");
    expect(he2).toMatch(/הודעות מחכות לאישור/);
    // The booking request waits for the owner too: it must be visible in the brief.
    expect(he2, "a booking request waiting for the owner's confirmation is not in the morning brief").toMatch(/1 בקשות לתור מחכות לאישור/);
    expect(sentBriefs[1].text).toContain("1 richieste di prenotazione aspettano la tua conferma");
    // Next day: one more each, still none for he1.
    clock("he2", "2027-01-13", "08:30");
    await dueBriefs();
    expect(sentBriefs.filter((b) => b.ws === "he2")).toHaveLength(2);
    expect(sentBriefs.filter((b) => b.ws === "he1")).toHaveLength(0);
  });
});

describe.each(["he1", "it1"] as const)("flow 6b upgrade and rollback of an existing customised business (%s)", (ws) => {
  beforeEach(() => fresh());

  it("a tool the owner took away does not come back through the upgrade or the rollback; name, instructions, history and decisions are kept", () => {
    installTeam(ws);
    const cw = agentByKey(ws, "copywriter")!;
    const a = getAgent(ws, cw.id)!;
    const removed = a.tools[0];
    expect(removed).toBeTruthy();
    // The owner's changes, through the owner's own path (the agent editor).
    saveAgent(ws, { name: "Mine", role: a.role as "specialist", parent_id: a.parent_id, description: a.description, instructions: `${a.instructions}\nOWNER NOTE`, tools: a.tools.filter((t) => t !== removed), rules: a.rules, widget_enabled: false, greeting: a.greeting }, a.id);
    expect(deniedTools(a.id)).toContain(removed);
    const conv = newId();
    db().prepare("INSERT INTO conversations (id, workspace_id, agent_id, channel, created_at, updated_at) VALUES (?,?,?, 'web', 1, 1)").run(conv, ws, a.id);
    db().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, 'user', '\"hello\"', 1)").run(conv);
    db().prepare("INSERT INTO owner_decisions (workspace_id, item_key, state, decided_at) VALUES (?, 'demo-item', 'yes', 1)").run(ws);
    db().prepare("UPDATE workspaces SET approvals = ? WHERE id = ?").run(JSON.stringify({ messages: "approve", bookings: "approve", reminders: "approve" }), ws);
    const before = snapshotBusiness(ws);
    const decisions = () => JSON.stringify(db().prepare("SELECT * FROM owner_decisions WHERE workspace_id = ?").all(ws));
    const decBefore = decisions();

    const res = applyUpgrade(ws, registerDemoV2(), { runId: "f6" });
    const up = getAgent(ws, a.id)!;
    evidence(`f6-${ws}-6b-after-upgrade`, { upgrade: res, agent: { name: up.name, tools: up.tools, denied: deniedTools(a.id) } });
    expect(up.tools).not.toContain(removed);
    expect(up.name).toBe("Mine");
    expect(up.instructions).toContain("OWNER NOTE");
    expect(decisions()).toBe(decBefore);
    expect(db().prepare("SELECT count(*) AS n FROM messages WHERE conversation_id = ?").get(conv)).toEqual({ n: 1 });

    const rb = rollbackUpgrade(ws, "f6");
    const back = getAgent(ws, a.id)!;
    evidence(`f6-${ws}-6b-after-rollback`, { rollback: rb, agent: { name: back.name, tools: back.tools, denied: deniedTools(a.id) } });
    expect(snapshotBusiness(ws)).toBe(before);
    expect(back.tools).not.toContain(removed);
    expect(deniedTools(a.id)).toContain(removed);
    expect(decisions()).toBe(decBefore);
  });

  it("other data: the owner takes a tool away AFTER the upgrade; the rollback does not give it back", () => {
    installTeam(ws);
    const cw = agentByKey(ws, "copywriter")!;
    applyUpgrade(ws, registerDemoV2(), { runId: "f6b" });
    // The version proposes web search; it acts outside, so it waits for the owner's yes (7C), given here.
    expect(approveGrant(ws, cw.id, "web_search")).toBe(true);
    const a = getAgent(ws, cw.id)!;
    expect(a.tools).toContain("web_search");
    saveAgent(ws, { name: a.name, role: a.role as "specialist", parent_id: a.parent_id, description: a.description, instructions: a.instructions, tools: a.tools.filter((t) => t !== "web_search"), rules: a.rules, widget_enabled: false, greeting: a.greeting }, a.id);
    const rb = rollbackUpgrade(ws, "f6b");
    const back = getAgent(ws, a.id)!;
    evidence(`f6-${ws}-6b-revoked-after-upgrade`, { rollback: rb, tools: back.tools, denied: deniedTools(a.id) });
    expect(back.tools).not.toContain("web_search");
    expect(deniedTools(a.id)).toContain("web_search");
  });
});

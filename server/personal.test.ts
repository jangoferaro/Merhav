import { describe, expect, it } from "vitest";

process.env.ELEVENLABS_API_KEY = "el";
process.env.ELEVENLABS_VOICE_ID = "v1";
process.env.ERRAND_FROM = "+97230000000";
process.env.TWILIO_ACCOUNT_SID = "AC1";
process.env.TWILIO_AUTH_TOKEN = "tok";
const { openDb, setDb, db } = await import("./db");
const { ENV } = await import("./env");
const { workspacePlan } = await import("./plans");
const p = await import("./modules/personal");
const e = await import("./modules/errands");
const { listAgents } = await import("./modules/agents");
const { teamLead } = await import("./modules/ownerline");

Object.assign(ENV, { twilioSid: "AC1", twilioToken: "tok", publicUrl: "https://app.example" });
setDb(openDb(":memory:"));
const day = 864e5;
const now = Date.now();
db().prepare("INSERT INTO workspaces (id, name, locale, plan, trial_ends_at, created_at) VALUES ('p','טל','he','free',?,?), ('b','עסק','he','business',NULL,?)").run(now + 30 * day, now, now);
db().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u','t@x.co','טל כהן','x',0)").run();
db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('p','u','owner')").run();
e.setErrandTwilio((async () => ({ sid: "CA1" })) as never);

describe("the personal plan", () => {
  it("sets up one assistant, no business questions, no morning brief", () => {
    const a = p.setupPersonal("p");
    expect(p.isPersonal("p")).toBe(true);
    expect(p.isPersonal("b")).toBe(false);
    expect(listAgents("p")).toHaveLength(1);
    expect(teamLead("p")?.id).toBe(a.id);
    const w = db().prepare("SELECT morning_brief, onboarded_at FROM workspaces WHERE id = 'p'").get() as { morning_brief: number; onboarded_at: number };
    expect(w.morning_brief).toBe(0);
    expect(w.onboarded_at).toBeGreaterThan(0);
  });

  it("on trial: 3 calls and no other add-on; paid: 15; after the trial: none", () => {
    let wp = workspacePlan("p");
    expect(wp.plan).toBe("personal");
    expect(wp.trial).toBe(true);
    expect(wp.addons.assistantCalls).toMatchObject({ active: true, quota: 3 });
    expect(wp.addons.phone.active).toBe(false);
    db().prepare("UPDATE workspaces SET plan = 'personal' WHERE id = 'p'").run();
    wp = workspacePlan("p");
    expect(wp).toMatchObject({ plan: "personal", trial: false });
    expect(wp.addons.assistantCalls.quota).toBe(15);
    db().prepare("UPDATE workspaces SET plan = 'free', trial_ends_at = ? WHERE id = 'p'").run(now - day);
    expect(workspacePlan("p").plan).toBe("free");
    expect(workspacePlan("p").addons.assistantCalls.active).toBe(false);
    db().prepare("UPDATE workspaces SET plan = 'personal' WHERE id = 'p'").run();
  });

  it("a business with the personal plan stored is not given it", () => {
    db().prepare("UPDATE workspaces SET plan = 'personal' WHERE id = 'b'").run();
    expect(workspacePlan("b").plan).toBe("free");
    db().prepare("UPDATE workspaces SET plan = 'business' WHERE id = 'b'").run();
  });

  it("calls the same number at most once a day, unless the last call waits for the owner", async () => {
    const tue11 = Date.UTC(2026, 11, 8, 9, 0);
    const r = await e.requestErrand("p", { toName: "דני", toPhone: "03-1234567", goal: "לקבוע תספורת ביום חמישי" }, tue11);
    db().prepare("UPDATE errands SET status = 'done', outcome = 'done' WHERE id = ?").run(r.id);
    await expect(e.requestErrand("p", { toName: "דני", toPhone: "03-1234567", goal: "עוד תספורת" }, tue11 + 2 * 3600e3)).rejects.toMatchObject({ key: "errand.err.daily" });
    db().prepare("UPDATE errands SET outcome = 'needs_owner' WHERE id = ?").run(r.id);
    const again = await e.requestErrand("p", { toName: "דני", toPhone: "03-1234567", goal: "לאשר את השעה" }, tue11 + 2 * 3600e3);
    db().prepare("UPDATE errands SET status = 'done', outcome = 'done' WHERE id = ?").run(again.id);
  });

  it("never calls a number that asked not to be called, from any account", async () => {
    const tue11 = Date.UTC(2026, 11, 8, 9, 0);
    const r = await e.requestErrand("p", { toName: "יאיר", toPhone: "052-7654321", goal: "להגיד שלום ולשאול מה שלומו" }, tue11);
    const row = e.errandRow(r.id)!;
    const tool = e.callTools(row as never, {}, {}).find((t) => t.name === "do_not_call_again")!;
    await (tool as unknown as { run: (i: object) => Promise<string> }).run({});
    expect(e.onDoNotCall("+972527654321")).toBe(true);
    db().prepare("UPDATE errands SET status = 'done' WHERE id = ?").run(r.id);
    await expect(e.requestErrand("p", { toName: "יאיר", toPhone: "052-7654321", goal: "שוב" }, tue11 + 3 * day)).rejects.toMatchObject({ key: "errand.err.doNotCall" });
  });

  it("she speaks as a personal assistant, without a business", async () => {
    expect(p.personalPrompt("p", "טל")).toMatch(/personal assistant/);
    expect(p.personalPrompt("p", "טל")).toMatch(/Never a sales, marketing/);
    const row = db().prepare("SELECT * FROM errands WHERE workspace_id = 'p' LIMIT 1").get();
    const sys = await e.errandSystem(row as never);
    expect(sys).not.toContain("owns the business");
    expect(p.personalHello("p", "טל")).toContain("נירית");
  });

  it("she gets the CEO's brief, so she has something to say", async () => {
    const tue11 = Date.UTC(2026, 11, 8, 9, 0);
    const r = await e.requestErrand("p", { toName: "אבא", toPhone: "054-1111111", goal: "לספר לו על המוצר", brief: "30 יום חינם, בלי כרטיס אשראי" }, tue11);
    const sys = await e.errandSystem(e.errandRow(r.id)! as never);
    expect(sys).toContain("30 יום חינם, בלי כרטיס אשראי");
    expect(sys).toMatch(/Never go quiet/);
    db().prepare("UPDATE errands SET status = 'done', outcome = 'done' WHERE id = ?").run(r.id);
  });

  it("asking again for a number that waits for its second try calls now, not a refusal", async () => {
    const sun11 = Date.UTC(2026, 11, 13, 9, 0);
    const r = await e.requestErrand("p", { toName: "רינה", toPhone: "03-7777777", goal: "לברר מחיר לניקוי שטיח" }, sun11);
    db().prepare("UPDATE errands SET status = 'queued', attempts = 1, due_at = ? WHERE id = ?").run(sun11 + 15 * 60e3, r.id);
    expect(await e.errandPrompt("p")).toMatch(/tries again by herself/);
    const again = await e.requestErrand("p", { toName: "רינה", toPhone: "03-7777777", goal: "לברר מחיר לניקוי שטיח" }, sun11 + 5 * 60e3);
    expect(again).toMatchObject({ id: r.id, moved: true });
    db().prepare("UPDATE errands SET status = 'no_answer' WHERE id = ?").run(r.id);
    await expect(e.requestErrand("p", { toName: "רינה", toPhone: "03-7777777", goal: "שוב" }, sun11 + 20 * 60e3)).rejects.toMatchObject({ key: "errand.err.recent" });
  });
});

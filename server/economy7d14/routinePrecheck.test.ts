/**
 * 7D.14 T3: a routine with nothing at all to work on makes no paid call (ROUTINE_PRECHECK=1), and says why in the
 * activity log; with the flag off, or with anything to work on, it runs exactly as before. Fake model, no money.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db, newId } = await import("../db");
const { installFakeModel } = await import("./capture");
const { routineSkip } = await import("../modules/economy/routinePrecheck");

let sink: Record<string, unknown>[] = [];
beforeAll(async () => {
  setDb(openDb(":memory:"));
  sink = await installFakeModel();
});
afterEach(() => delete process.env.ROUTINE_PRECHECK);

let n = 0;
async function biz(market: "he" | "it" = "he") {
  const ws = `rp${++n}`;
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(ws, "Demo", market, "business");
  const { installTeam } = await import("../modules/team");
  installTeam(ws);
  (await import("../modules/payments")).pdb(); // the payments ledger exists, as in a running server once used
  return ws;
}
const routineOf = (ws: string, key: string) =>
  (db().prepare("SELECT r.id FROM routines r JOIN agents a ON a.id = r.agent_id WHERE r.workspace_id = ? AND a.catalog_key = ?").get(ws, key) as { id: string }).id;
function record(ws: string, data: Record<string, unknown>, at = Date.now()) {
  const app = newId();
  db().prepare("INSERT INTO apps (id, workspace_id, slug, name, spec, created_at, updated_at) VALUES (?,?,?,?,?,?,?)").run(app, ws, `crm-${app}`, "CRM", "{}", at, at);
  db().prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)").run(newId(), app, ws, "lead", JSON.stringify(data), at, at);
}
function booking(ws: string, startsAt: number, createdAt = Date.now()) {
  db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, starts_at, ends_at, created_at) VALUES (?,?,?,?,?,?,?,?)").run(newId(), ws, "cut", "Demo Customer", "+972500000001", startsAt, startsAt + 36e5, createdAt);
}

describe("the checks (code only)", () => {
  it("an empty business: follow-up, collections, reminders and the weekly reports have nothing to work on; others always run", async () => {
    const ws = await biz();
    expect(routineSkip(ws, "followup")).toBe("noRecords");
    expect(routineSkip(ws, "collections")).toBe("noRecords");
    expect(routineSkip(ws, "reminders")).toBe("noUpcoming");
    expect(routineSkip(ws, "analyst")).toBe("quietWeek");
    expect(routineSkip(ws, "ceo")).toBe("quietWeek");
    for (const k of ["cmo", "copywriter", "frontdesk", "", "anything"]) expect(routineSkip(ws, k)).toBeNull();
  });

  it("any raw material makes the routine run: a lead, a booking tomorrow, a message this week", async () => {
    const a = await biz();
    record(a, { name: "Lead Demo" }, Date.now() - 30 * 864e5);
    expect(routineSkip(a, "followup")).toBeNull();
    expect(routineSkip(a, "collections")).toBeNull();
    expect(routineSkip(a, "reminders")).toBeNull(); // records may hold meetings: run
    expect(routineSkip(a, "analyst")).toBe("quietWeek"); // the lead is a month old: nothing new this week
    const b = await biz();
    booking(b, Date.now() + 20 * 3600e3, Date.now() - 30 * 864e5);
    // Day-before reminders are on by default: code reminds the booking, the routine would only duplicate it.
    expect(routineSkip(b, "reminders")).toBe("codeReminds");
    db().prepare("INSERT INTO booking_settings (workspace_id, settings, public_token) VALUES (?,?,?)").run(b, JSON.stringify({ reminders: false }), `t${b}`);
    expect(routineSkip(b, "reminders")).toBeNull();
    expect(routineSkip(b, "followup")).toBe("noRecords");
    const c = await biz("it");
    const { appendMessages, findOrCreateConversation } = await import("../modules/agents");
    const ag = (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND widget_enabled = 1").get(c) as { id: string }).id;
    appendMessages(findOrCreateConversation(c, ag, "agent", "whatsapp", "+393330000000"), [{ role: "user", content: "ciao" }]);
    expect(routineSkip(c, "ceo")).toBeNull();
    expect(routineSkip(c, "analyst")).toBeNull();
  });

  it("a check that cannot read its table answers 'run'", async () => {
    const ws = await biz();
    // biz_pay_requests is created lazily by the payments module: before that, collections must not be skipped wrongly.
    db().exec("DROP TABLE IF EXISTS biz_pay_requests");
    expect(routineSkip(ws, "collections")).toBeNull();
  });
});

describe("the scheduler", () => {
  it("flag off: an empty business's follow-up routine runs and makes its paid call, as before", async () => {
    const ws = await biz();
    const { runRoutine } = await import("../scheduler");
    sink.length = 0;
    await runRoutine(routineOf(ws, "followup"));
    expect(sink.length).toBeGreaterThan(0);
  });

  it("flag on: no paid call, the reason in the activity log (he and it); with a lead it runs", async () => {
    process.env.ROUTINE_PRECHECK = "1";
    const { runRoutine } = await import("../scheduler");
    for (const m of ["he", "it"] as const) {
      const ws = await biz(m);
      sink.length = 0;
      const out = await runRoutine(routineOf(ws, "followup"));
      expect(sink.length).toBe(0);
      const log = db().prepare("SELECT summary AS text, detail AS meta FROM activity WHERE workspace_id = ? AND kind = 'routine' ORDER BY id DESC LIMIT 1").get(ws) as { text: string; meta: string };
      expect(JSON.parse(log.meta).skipped).toBe("noRecords");
      expect(log.text).toContain(out);
      expect(log.text).toMatch(m === "he" ? /בלי עלות/ : /senza costi/);
      record(ws, { name: "Lead" });
      sink.length = 0;
      await runRoutine(routineOf(ws, "followup"));
      expect(sink.length).toBeGreaterThan(0);
    }
  });
});

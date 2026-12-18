/**
 * 7D.17-N7 bug (found by the role audit, he/it parity): the Hebrew fitness template's retention role
 * ("שימור מתאמנים", industry.he-fitness.1) runs the routine "תזכורות לאימוני ניסיון של מחר" (reminders for tomorrow's
 * trial sessions), exactly like its Italian twin (industry.it-fitness.1, "Promemoria per domani"). But the code
 * recognised a template role as an appointment-reminder sender only by the words "תזכור" / "promemoria" in its
 * NAME or DESCRIPTION. The Hebrew description says "מזכיר" (a verb), so the Hebrew role was not a reminder sender:
 * its reminder was not bound to the booking, so the system's own day-before reminder was queued as well (two
 * reminders for one booking waiting for the owner), and the agent's reminder was not withdrawn when the booking
 * moved or was cancelled. The Italian role was bound and deduplicated.
 * Fix (tools.ts): a template role is also a reminder sender when one of ITS template routines is a reminder routine
 * (routine name "תזכור" / "promemoria"). The set of reminder senders changes only by industry.he-fitness.1 (asserted
 * below); the payment/lead follow-up roles (freelancer, professional) stay out, so their messages are never taken
 * for a booking's reminder.
 * Level: code-proof with a scripted model.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain } = await import("../regression-agents/fakeSdk");
const { db } = await import("../db");
const { setFetch } = await import("../channels");
const { saveApprovals } = await import("../approvals");
const { installTemplate } = await import("../modules/templates");
const { runAgentTurn, listAgents } = await import("../modules/agents");
const booking = await import("../modules/booking");
const { templateReminderSenders } = await import("../modules/tools");
const { fresh } = await import("../upgrades/tests/setup");

type Req = { messages: { role: string; content: unknown }[] };
const results = (req: Req) =>
  req.messages.flatMap((m) => (Array.isArray(m.content) ? (m.content as { type: string; content?: unknown }[]) : [])).filter((b) => b.type === "tool_result").map((b) => String(b.content));

beforeEach(() => {
  fresh();
  setFetch((async () => new Response(JSON.stringify({ sid: "SM1" }), { status: 201 })) as unknown as typeof fetch);
  for (const ws of ["he1", "it1"]) saveApprovals(ws, { messages: "approve", bookings: "auto", reminders: "approve" });
});

describe.each([
  ["he1", "he-fitness", "+972521119001"],
  ["it1", "it-fitness", "+393331119001"],
] as const)("7D.17-N7 template reminder routine and the system's reminder (%s %s)", (ws, tpl, phone) => {
  it("one reminder for a booking, whoever drafts it first (the role's routine, then the system)", async () => {
    installTemplate(ws, tpl);
    const role = listAgents(ws).find((a) => a.catalog_key === `industry.${tpl}.1`)!;
    const appId = (db().prepare("SELECT id FROM apps WHERE workspace_id = ?").get(ws) as { id: string }).id;
    // The trial request, entered by the owner in the template's app (not outside text), and the trial booked for tomorrow.
    db().prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_by, created_at, updated_at) VALUES ('T1',?,?, 'trials', ?, 'user', 0, 0)").run(appId, ws, JSON.stringify({ full_name: "Demo", phone }));
    const start = Date.now() + 24 * 3600e3;
    db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, starts_at, ends_at, status, source, created_at) VALUES ('B1',?, 'Trial', 'Demo', ?, ?, ?, 'confirmed', 'widget', 0)").run(ws, phone, start, start + 3600e3);
    let said = "";
    setBrain((req) => {
      const got = results(req);
      if (got.length === 0) return { stop_reason: "tool_use", content: [{ type: "tool_use", id: "q", name: "query_records", input: { app: appId, entity: "trials" } }] };
      if (got.length === 1) return { stop_reason: "tool_use", content: [{ type: "tool_use", id: "s", name: "send_message", input: { channel: "whatsapp", to: phone, body: "reminder: trial tomorrow" } }] };
      said = got[1];
      return { stop_reason: "end_turn", content: [{ type: "text", text: "1 reminder" }] };
    });
    await runAgentTurn({ agent: role, channel: "routine", history: [], userText: "reminders for tomorrow's trials" } as never);
    expect(said).toMatch(/^Queued/);
    await booking.prepareReminders();
    const pending = db().prepare("SELECT body FROM outbox WHERE workspace_id = ? AND recipient = ? AND status = 'pending'").all(ws, phone);
    expect(pending).toHaveLength(1);
    // Bound to the booking: cancelling it withdraws the reminder.
    await booking.setBookingStatus(ws, "B1", "cancelled");
    expect(db().prepare("SELECT count(*) AS n FROM outbox WHERE workspace_id = ? AND recipient = ? AND status = 'pending'").get(ws, phone)).toEqual({ n: 0 });
  });
});

it("the reminder senders among template roles: exactly the roles with a reminder routine (he-fitness.1 added; payment follow-ups stay out)", () => {
  expect([...templateReminderSenders()].sort()).toEqual(
    [
      "industry.he-beauty.1",
      "industry.he-bnb.1",
      "industry.he-farmstay.1",
      "industry.he-fitness.1",
      "industry.he-lessons.1",
      "industry.it-agriturismo.1",
      "industry.it-beauty.1",
      "industry.it-bnb.1",
      "industry.it-fitness.1",
      "industry.it-lessons.1",
    ].sort()
  );
});

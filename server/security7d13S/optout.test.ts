/**
 * 7D.13-S: the new message paths (B: a stay confirmation; C: a payment reminder) against A's opt-out rules
 * (service vs marketing) and the outbox ref withdrawal, and the right to erasure over every new table.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { db, openDb, setDb } from "../db";
import { ENV } from "../env";
import { setFetch } from "../channels";
import { saveApprovals } from "../approvals";
import * as P from "../modules/payments";
import * as lodging from "../modules/lodging";
import { forgetCustomer } from "../modules/forget";

const PHONE = { he1: "+972521230001", it1: "+393331230001" } as const;
const OTHER = { he1: "+972521230002", it1: "+393331230002" } as const;
const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const box = (ws: string) => db().prepare("SELECT id, status, recipient, ref, purpose FROM outbox WHERE workspace_id = ? ORDER BY id").all(ws) as { id: number; status: string; recipient: string; ref: string; purpose: string }[];

beforeEach(() => {
  Object.assign(ENV, { publicUrl: "https://app.example", twilioSid: "", twilioToken: "", twilioWhatsappFrom: "" });
  setDb(openDb(":memory:"));
  setFetch((async () => new Response("{}", { status: 201 })) as unknown as typeof fetch);
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','צימר','he','business',0), ('it1','Agriturismo','it','business',0)").run();
  for (const ws of ["he1", "it1"]) saveApprovals(ws, { messages: "approve", bookings: "approve", reminders: "approve" });
});

describe.each(["he1", "it1"] as const)("7D.13-S opt-out, outbox and erasure on the new paths (%s)", (ws) => {
  it("O1 a guest who opted out of marketing still gets the stay confirmation and the payment reminder (service), and both are withdrawn when their subject goes away", async () => {
    db().prepare("INSERT INTO marketing_optouts (workspace_id, contact, at) VALUES (?,?,0)").run(ws, PHONE[ws]);
    lodging.saveUnit(ws, { name: "A", max_adults: 2 });
    const s = lodging.createStay(ws, { unit: "A", guest_name: "G", phone: PHONE[ws], adults: 2, check_in: day(10), check_out: day(12), source: "agent" }, { needsConfirm: true });
    const c = await lodging.confirmStay(ws, s.id);
    expect(c.guestNotice?.state).toBe("queued");
    const id = P.createRequest(ws, { customer_name: "G", customer_contact: PHONE[ws], amount: 200 }).request.id;
    expect((await P.prepareReminder(ws, id)).state).toBe("queued");
    expect(box(ws).map((o) => [o.purpose, o.status])).toEqual([
      ["service", "pending"],
      ["service", "pending"],
    ]);
    // The stay moves: the confirmation of the old dates is withdrawn. The balance is paid: the reminder is withdrawn.
    lodging.changeStay(ws, s.id, { check_in: day(11), check_out: day(13) });
    P.recordOwnerPayment(ws, id, { amount: 200 });
    expect(box(ws).map((o) => o.status)).toEqual(["discarded", "discarded"]);
  });

  it("O2 forgetting a customer reaches every new table: stays and their nights, stay notices, class seats, waiting list, payment identity and reminders; others untouched", async () => {
    lodging.saveUnit(ws, { name: "A", max_adults: 2 });
    const s = lodging.createStay(ws, { unit: "A", guest_name: "Forget Me", phone: PHONE[ws], adults: 2, check_in: day(10), check_out: day(12), source: "agent", notes: "allergic to cats" }, { needsConfirm: true });
    await lodging.confirmStay(ws, s.id);
    const keep = lodging.createStay(ws, { unit: "A", guest_name: "Keep", phone: OTHER[ws], adults: 1, check_in: day(20), check_out: day(21), source: "manual" });
    const t = Date.now() + 3 * 864e5;
    db().prepare("INSERT INTO bookings (id, workspace_id, customer_name, phone, starts_at, ends_at, status, created_at, seats) VALUES ('seat1',?,?,?,?,?,'confirmed',0,2)").run(ws, "Forget Me", PHONE[ws], t, t + 3600e3);
    const id = P.createRequest(ws, { customer_name: "Forget Me", customer_contact: PHONE[ws], amount: 300, description: "stay of Forget Me" }).request.id;
    await P.prepareReminder(ws, id);
    const other = P.createRequest(ws, { customer_name: "Keep", customer_contact: OTHER[ws], amount: 100 }).request.id;
    await forgetCustomer(ws, { contact: PHONE[ws] });
    const all = JSON.stringify(
      ["stays", "stay_nights", "bookings", "outbox", "biz_pay_requests", "biz_pay_log", "biz_pay_reminders", "biz_pay_entries", "activity", "waitlist"].map((tb) => db().prepare(`SELECT * FROM ${tb} WHERE workspace_id = ?`).all(ws))
    );
    expect(all).not.toMatch(/Forget Me|allergic|1230001/);
    expect(lodging.getStay(ws, s.id)).toBeFalsy();
    expect(lodging.getStay(ws, keep.id)?.guest_name).toBe("Keep");
    expect(P.view(ws, id)).toMatchObject({ customer_name: "-", amount_minor: 30000 });
    expect(P.view(ws, other).customer_name).toBe("Keep");
    // The nights are free again.
    expect(lodging.createStay(ws, { unit: "A", guest_name: "New", phone: OTHER[ws], adults: 1, check_in: day(10), check_out: day(12), source: "manual" }).status).toBe("confirmed");
  });
  it("O3 (D2) a stay's review request is marketing like every review request: not to a guest who opted out, nor during their open complaint; the pre-arrival reminder (service) still goes", async () => {
    db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ reviewLink: "https://g.page/r/demo" }), ws);
    lodging.saveUnit(ws, { name: "A", max_adults: 2 });
    const past = lodging.createStay(ws, { unit: "A", guest_name: "Opted Out", phone: PHONE[ws], adults: 1, check_in: day(-3), check_out: day(-1), source: "manual" });
    const next = lodging.createStay(ws, { unit: "A", guest_name: "Opted Out", phone: PHONE[ws], adults: 1, check_in: day(5), check_out: day(6), source: "manual" });
    db().prepare("INSERT INTO marketing_optouts (workspace_id, contact, at) VALUES (?,?,0)").run(ws, PHONE[ws]);
    const r = await lodging.prepareStayMessage(ws, { stay_id: past.id, kind: "review" });
    expect(r).toMatch(/^Not prepared/);
    expect(box(ws)).toEqual([]);
    expect(await lodging.prepareStayMessage(ws, { stay_id: next.id, kind: "reminder" })).toMatch(/^Prepared/);
    // Another guest, no opt-out, but an open complaint (handed to a person): no review request while it is open.
    const other = lodging.createStay(ws, { unit: "A", guest_name: "Unhappy", phone: OTHER[ws], adults: 1, check_in: day(-6), check_out: day(-4), source: "manual" });
    db().prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, mode, handoff_at, created_at, updated_at) VALUES (?,?,NULL,'agent','whatsapp',?, 't','human',?,?,?)").run(`cx-${ws}`, ws, `whatsapp:${OTHER[ws]}`, Date.now(), Date.now(), Date.now());
    expect(await lodging.prepareStayMessage(ws, { stay_id: other.id, kind: "review" })).toMatch(/^Not prepared/);
    expect(box(ws).map((o) => o.purpose)).toEqual(["service"]);
  });
});

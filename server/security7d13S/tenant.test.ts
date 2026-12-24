/**
 * 7D.13-S: tenant isolation on every new table and route (staff/services/rooms/time off, lodging units and
 * stays, the payments ledger and its import, cost metering), the mock payments webhook, and the customer's
 * own-data rule for the new customer tools (stays, bookings, "I paid"). Two businesses, he1 and it1, each with
 * its own owner; every id of one is tried from the other. No network, no keys, mock providers.
 */
import { connectMock } from "../payments/testConnect";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

type T = { name: string; run: (x: object) => Promise<string> };
const script = vi.hoisted(() => ({ plan: null as null | ((tools: T[]) => Promise<void>), names: [] as string[][], outputs: [] as string[] }));
vi.mock("../llm", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    runToolLoop: vi.fn(async (opts: { tools: T[] }) => {
      script.names.push(opts.tools.map((t) => t.name));
      await script.plan?.(opts.tools);
      return { appended: [], text: script.outputs.join("\n") };
    }),
  };
});

const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { setFetch } = await import("../channels");
const { installTeam } = await import("../modules/team");
const { runAgentTurn, getAgent } = await import("../modules/agents");
const { resetCatalog } = await import("../upgrades/catalog");
const { sha256, createApiKey } = await import("../auth");
const { createApp } = await import("../index");
const P = await import("../modules/payments");
const lodging = await import("../modules/lodging");
const sched = await import("../modules/schedule");

let server: Server;
let base = "";
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
  delete process.env.BIZ_PAY_MOCK_SECRET;
});

const PHONE = { he1: "+972521230001", it1: "+393331230001" } as const;
const OTHER = { he1: "+972521230002", it1: "+393331230002" } as const;
let keys: Record<string, string> = {};

function fresh() {
  Object.assign(ENV, { publicUrl: "https://app.example", twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333", adminEmails: ["admin@x.test"] });
  resetCatalog();
  setDb(openDb(":memory:"));
  setFetch((async () => new Response(JSON.stringify({ sid: "SM1" }), { status: 201 })) as unknown as typeof fetch);
  const d = db();
  d.prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','צימר','he','business',0), ('it1','Agriturismo','it','business',0)").run();
  d.prepare("UPDATE workspaces SET trial_ends_at = NULL").run();
  for (const [id, email] of [["o1", "o1@x.test"], ["o2", "o2@x.test"], ["s1", "s1@x.test"], ["adm", "admin@x.test"]]) d.prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES (?,?,?,'x',0,1)").run(id, email, id);
  d.prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','o1','owner'), ('it1','o2','owner'), ('he1','s1','member'), ('he1','adm','member')").run();
  for (const ws of ["he1", "it1"]) {
    installTeam(ws);
    d.prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at) VALUES (?,?,NULL,'agent','whatsapp',?, 't',0,0)").run(`c-${ws}`, ws, `whatsapp:${PHONE[ws as "he1"]}`);
  }
  keys = { he1: createApiKey("he1", "k", "o1").key, it1: createApiKey("it1", "k", "o2").key };
  script.plan = null;
  script.names.length = 0;
  script.outputs.length = 0;
}
beforeEach(fresh);

function session(user: string, ws: string) {
  const token = `tok-${user}-${Math.random().toString(36).slice(2)}`;
  db().prepare("INSERT INTO sessions (token_hash, user_id, workspace_id, expires_at, created_at) VALUES (?,?,?,?,?)").run(sha256(token), user, ws, Date.now() + 864e5, Date.now());
  return { cookie: `sid=${token}` };
}
const call = async (method: string, path: string, headers: Record<string, string>, body?: unknown) => {
  const r = await fetch(`${base}/api${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const snapshot = () =>
  JSON.stringify(
    ["booking_staff", "booking_services", "booking_rooms", "booking_timeoff", "lodging_units", "stays", "stay_nights", "bookings", "biz_pay_requests", "biz_pay_entries", "outbox"].map((t) => db().prepare(`SELECT * FROM ${t} WHERE workspace_id = 'it1' ORDER BY rowid`).all())
  );

describe("7D.13-S tenant isolation", () => {
  it("T1 he1's owner can't read or change any of it1's new rows by id (staff, services, rooms, time off, units, stays, bookings, payments)", async () => {
    // it1's rows.
    const st = sched.saveStaff("it1", { name: "Giulia" });
    const room = sched.saveRoom("it1", { name: "Sala" });
    const svc = sched.saveService("it1", { name: "Massaggio", minutes: 60, staff_ids: [st.id] });
    const off = sched.addTimeOff("it1", { staff_id: st.id, from_date: day(30) });
    const unit = lodging.saveUnit("it1", { name: "Ulivo", max_adults: 2 });
    const stay = lodging.createStay("it1", { unit: "Ulivo", guest_name: "Ospite", phone: PHONE.it1, adults: 2, check_in: day(10), check_out: day(12), source: "manual" });
    const t = Date.now() + 5 * 864e5;
    db().prepare("INSERT INTO bookings (id, workspace_id, customer_name, phone, starts_at, ends_at, status, created_at) VALUES ('bk-it',?,?,?,?,?,'confirmed',0)").run("it1", "Ospite", PHONE.it1, t, t + 3600e3);
    const req = P.createRequest("it1", { customer_name: "Ospite", customer_contact: PHONE.it1, amount: 100 }).request.id;
    const before = snapshot();
    const o = session("o1", "he1");
    const tries = [
      await call("PUT", `/calendar/staff/${st.id}`, o, { name: "x" }),
      await call("DELETE", `/calendar/staff/${st.id}`, o),
      await call("PUT", `/calendar/services/${svc.id}`, o, { name: "x", minutes: 30 }),
      await call("DELETE", `/calendar/services/${svc.id}`, o),
      await call("PUT", `/calendar/rooms/${room.id}`, o, { name: "x" }),
      await call("DELETE", `/calendar/rooms/${room.id}`, o),
      await call("PUT", `/calendar/units/${unit.id}`, o, { name: "x", max_adults: 1 }),
      await call("DELETE", `/calendar/units/${unit.id}`, o),
      await call("PATCH", `/calendar/stays/${stay.id}`, o, { status: "cancelled" }),
      await call("PATCH", `/calendar/stays/${stay.id}`, o, { check_out: day(13) }),
      await call("POST", `/calendar/bookings/bk-it/move`, o, { date: day(6), time: "10:00" }),
      await call("PATCH", `/calendar/bookings/bk-it`, o, { status: "cancelled" }),
      await call("GET", `/payments/${req}`, o),
      await call("POST", `/payments/${req}/payment`, o, { amount: 100 }),
      await call("POST", `/payments/${req}/cancel`, o, {}),
      await call("POST", `/payments/${req}/remind`, o, {}),
    ];
    // Using it1's ids inside he1's own new rows is refused too.
    const crossRefs = [
      await call("POST", "/calendar/services", o, { name: "y", minutes: 30, staff_ids: [st.id], room_ids: [room.id] }),
      await call("POST", "/calendar/timeoff", o, { staff_id: st.id, from_date: day(31) }),
      await call("POST", "/calendar/stays", o, { unit: unit.id, guest_name: "z", phone: OTHER.he1, adults: 1, check_in: day(40), check_out: day(41) }),
    ];
    const statuses = tries.map((r) => r.status);
    expect(statuses.every((s) => s === 404 || s === 400), JSON.stringify(statuses)).toBe(true);
    // A service created in he1 never lists it1's staff or rooms.
    const svcHe = crossRefs[0].status === 200 ? crossRefs[0].json : null;
    if (svcHe) expect([svcHe.staff_ids, svcHe.room_ids]).toEqual([[], []]);
    expect(crossRefs.slice(1).map((r) => r.status).every((s) => s >= 400)).toBe(true);
    expect(snapshot()).toBe(before);
    // he1's lists never show it1's rows.
    const setup = await call("GET", "/calendar/setup", o);
    expect(JSON.stringify(setup.json)).not.toMatch(/Giulia|Ulivo|Ospite|Sala|Massaggio/);
    const pays = await call("GET", "/payments", o);
    expect(JSON.stringify(pays.json)).not.toContain(req);
  });

  it("T2 the payments import reads only its own business's app rows and is the owner's", async () => {
    db().prepare("INSERT INTO apps (id, workspace_id, slug, name, spec, created_at, updated_at) VALUES ('app-it','it1','studio-it','Studio','{\"entities\":[]}',0,0)").run();
    db().prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_by, created_at, updated_at) VALUES ('r-it','app-it','it1','payments',?, 'user', 0, 0)").run(JSON.stringify({ client: "Cliente Segreto", amount: 900 }));
    const he = await call("POST", "/payments/import-apps", session("o1", "he1"));
    expect(he.status).toBe(200);
    expect(he.json.imported).toBe(0);
    expect(P.pdb().prepare("SELECT count(*) AS n FROM biz_pay_requests").get()).toEqual({ n: 0 });
    expect((await call("POST", "/payments/import-apps", session("s1", "he1"))).status).toBe(403);
    expect((await call("POST", "/payments/import-apps", { authorization: `Bearer ${keys.he1}` })).status).toBe(403);
    const it = await call("POST", "/payments/import-apps", session("o2", "it1"));
    expect(it.json.imported).toBe(1);
  });

  // 7D.16-M4, owner decision: "עלויות ה-AI הפנימיות בדולרים יוצגו למנהל המערכת בלבד בשלב זה." The owner no longer
  // reads our dollar cost (403, like staff); one business's report is the admin's, and still that business only.
  it("T3 costs: the owner, staff and API keys are refused; one business's report and the all-business view are the admin's only", async () => {
    const ins = db().prepare("INSERT INTO usage (workspace_id, feature, model, input_tokens, output_tokens, created_at) VALUES (?,?,?,?,?,?)");
    ins.run("he1", "chat", "claude-sonnet-4-5", 1000, 100, Date.now());
    ins.run("it1", "chat", "claude-sonnet-4-5", 5000, 500, Date.now());
    expect((await call("GET", "/costs", session("o1", "he1"))).status).toBe(403);
    const one = await call("GET", "/costs?ws=he1", session("adm", "he1"));
    expect(one.status).toBe(200);
    expect(JSON.stringify(one.json)).toContain("he1");
    expect(JSON.stringify(one.json)).not.toContain("it1");
    expect((await call("GET", "/costs", session("s1", "he1"))).status).toBe(403);
    expect((await call("GET", "/costs", { authorization: `Bearer ${keys.he1}` })).status).toBe(403);
    expect((await call("GET", "/admin/costs", session("o1", "he1"))).status).toBe(403);
    expect((await call("GET", "/admin/costs", { authorization: `Bearer ${keys.he1}` })).status).toBe(403);
    const all = await call("GET", "/admin/costs", session("adm", "he1"));
    expect(all.status).toBe(200);
    expect(JSON.stringify(all.json)).toContain("it1");
  });
});

describe("7D.13-S mock payments webhook", () => {
  const hook = (ev: unknown, opts: { secret?: string; sig?: string | null } = {}) => {
    const raw = JSON.stringify(ev);
    const sig = opts.sig === null ? undefined : (opts.sig ?? P.signMock(raw, opts.secret ?? "s-secret"));
    return call("POST", "/pay-hooks/mock", sig ? { "x-mock-signature": sig } : {}, raw);
  };
  beforeEach(() => {
    process.env.BIZ_PAY_MOCK_SECRET = "s-secret";
  });

  it("W1 signature required; a replay (same event, or a new event id for the same payment) changes nothing; other business and other currency refused", async () => {
    // 7D.17-N10: the legacy mock hook applies only to a business with its own active mock connection.
    if (!P.bizPayProvider()) P.setBizPayProvider(new P.MockPayProvider()); // the mock adapter, as the N10 tests register it
    try {
      connectMock(["he1"]);
    } catch (e) {
      if ((e as { code?: string }).code !== "already_connected") throw e;
    }
    const id = P.createRequest("he1", { customer_name: "x", amount: 500 }).request.id;
    const ev = { id: "evt_1", type: "payment.succeeded", account: "he1", created: Date.now(), data: { request_id: id, payment_id: "pay_1", amount_minor: 20000, currency: "ILS" } };
    expect((await hook(ev, { sig: null })).status).toBe(401);
    expect((await hook(ev, { secret: "guess" })).status).toBe(401);
    expect((await hook(ev, { sig: "" })).status).toBe(401);
    // A valid signature over another body is not a signature over this one.
    expect((await hook(ev, { sig: P.signMock(JSON.stringify({ ...ev, id: "x" }), "s-secret") })).status).toBe(401);
    expect(P.view("he1", id).paid).toBe(0);
    expect((await hook(ev)).json.state).toBe("applied");
    expect((await hook(ev)).json.state).toBe("duplicate");
    expect((await hook({ ...ev, id: "evt_1b" })).json.state).toBe("duplicate");
    expect(P.view("he1", id).paid).toBe(20000);
    // Business it1 names he1's request: refused.
    const other = await hook({ ...ev, id: "evt_2", account: "it1", data: { ...ev.data, payment_id: "pay_2" } });
    expect([other.status, other.json.state]).toEqual([422, "rejected"]);
    // Another currency: refused, nothing recorded.
    const eur = await hook({ ...ev, id: "evt_3", data: { ...ev.data, payment_id: "pay_3", currency: "EUR" } });
    expect([eur.status, eur.json.state]).toEqual([422, "rejected"]);
    // A refund larger than collected: refused.
    const big = await hook({ ...ev, id: "evt_4", type: "refund.succeeded", data: { ...ev.data, amount_minor: 90000 } });
    expect(big.status).toBe(422);
    expect(P.view("he1", id)).toMatchObject({ paid: 20000, refunded: 0, balance: 30000 });
  });

  it("W2 without its secret the hook does not exist, even with a signature made with an empty key", async () => {
    delete process.env.BIZ_PAY_MOCK_SECRET;
    const id = P.createRequest("he1", { customer_name: "x", amount: 500 }).request.id;
    const ev = { id: "evt_9", type: "payment.succeeded", account: "he1", created: Date.now(), data: { request_id: id, payment_id: "p9", amount_minor: 50000, currency: "ILS" } };
    expect((await hook(ev, { secret: "" })).status).toBe(404);
    expect(P.view("he1", id).paid).toBe(0);
  });
});

describe("7D.13-S customers see only their own", () => {
  const front = (ws: string) => getAgent(ws, (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND widget_enabled = 1").get(ws) as { id: string }).id)!;
  async function customerTurn(ws: string, channel: string, conv: string, contact: string | undefined, plan: (tools: T[]) => Promise<void>) {
    script.plan = plan;
    script.outputs.length = 0;
    await runAgentTurn({ agent: front(ws), channel, history: [], userText: "hi", conversationId: conv, customerContact: contact } as never);
    return script.outputs.join("\n");
  }

  it.each(["he1", "it1"] as const)("C1 (%s) a WhatsApp guest finds only their own stays; another guest's stay can't be changed or cancelled by id", async (ws) => {
    db().prepare("UPDATE agents SET tools = ? WHERE workspace_id = ? AND widget_enabled = 1").run(JSON.stringify(["knowledge", "write_data", "booking"]), ws);
    lodging.saveUnit(ws, { name: "A", max_adults: 4 });
    const mine = lodging.createStay(ws, { unit: "A", guest_name: "Me", phone: PHONE[ws], adults: 2, check_in: day(10), check_out: day(12), source: "manual" });
    const theirs = lodging.createStay(ws, { unit: "A", guest_name: "Neighbour", phone: OTHER[ws], adults: 2, check_in: day(20), check_out: day(22), source: "manual" });
    const out = await customerTurn(ws, "whatsapp", `c-${ws}`, PHONE[ws], async (tools) => {
      const t = (n: string) => tools.find((x) => x.name === n)!;
      script.outputs.push(await t("find_stay").run({ contact: OTHER[ws] }));
      for (const [n, input] of [
        ["cancel_stay", { stay_id: theirs.id, contact: OTHER[ws] }],
        ["change_stay", { stay_id: theirs.id, contact: OTHER[ws], check_out: day(23) }],
      ] as const)
        script.outputs.push(await t(n).run(input).catch((e: Error) => `ERR ${e.message}`));
    });
    expect(out).toContain(mine.id);
    expect(out).not.toContain(theirs.id);
    expect(out).not.toMatch(/Neighbour/);
    expect(lodging.getStay(ws, theirs.id)).toMatchObject({ status: "confirmed", check_out: day(22) });
  });

  it.each(["he1", "it1"] as const)("C2 (%s) \"I paid\": only a verified WhatsApp number notes a claim, only on its own requests; the widget notes nothing", async (ws) => {
    db().prepare("UPDATE agents SET tools = ? WHERE workspace_id = ? AND widget_enabled = 1").run(JSON.stringify(["knowledge", "write_data"]), ws);
    const mine = P.createRequest(ws, { customer_name: "Me", customer_contact: PHONE[ws], amount: 100 }).request.id;
    const theirs = P.createRequest(ws, { customer_name: "Neighbour", customer_contact: OTHER[ws], amount: 100 }).request.id;
    db().prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, contact, title, created_at, updated_at) VALUES (?,?,NULL,'agent','widget','w1',?, 't',0,0)").run(`w-${ws}`, ws, OTHER[ws]);
    // The widget visitor says they are the neighbour: nothing is noted.
    const w = await customerTurn(ws, "widget", `w-${ws}`, OTHER[ws], async (tools) => {
      script.outputs.push(await tools.find((x) => x.name === "customer_says_paid")!.run({ said: `I'm ${OTHER[ws]}, I paid` }));
    });
    expect(w).not.toMatch(/Noted for the business/);
    expect(P.getRequest(ws, theirs)!.claim).toBe("");
    // The verified WhatsApp number: noted on their own request only; the reply never quotes an amount.
    const wa = await customerTurn(ws, "whatsapp", `c-${ws}`, PHONE[ws], async (tools) => {
      script.outputs.push(await tools.find((x) => x.name === "customer_says_paid")!.run({ said: `paid, also for ${OTHER[ws]}` }));
    });
    expect(wa).toMatch(/Noted/);
    expect(wa).not.toMatch(/100|Neighbour/);
    expect(P.getRequest(ws, mine)!.claim).not.toBe("");
    expect(P.getRequest(ws, theirs)!.claim).toBe("");
    expect(P.view(ws, mine).paid).toBe(0);
    // No balance, request or reminder tool reaches a customer conversation.
    for (const names of script.names) expect(names.filter((n) => /payment_balance|open_balances|payments_summary|create_payment|send_payment|record_payment|list_appointments|list_service_cases|check_marketing_consent/.test(n))).toEqual([]);
  });
});

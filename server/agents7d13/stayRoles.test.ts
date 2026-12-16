/**
 * 7D.13-D2: the hospitality roles whose promise is stays, against the lodging system of track B.
 *   reservations (he-bnb.1, he-farmstay.1, it-bnb.1, it-agriturismo.1) promise proposals, confirmations and
 *     pre-arrival reminders; reviews (he-bnb.2, he-farmstay.2, it-bnb.2, it-agriturismo.2) promise a review
 *     request to every guest after check-out.
 * Gaps proven on c3f2a88 (proof/stayRoles-before.txt): once the owner sets lodging units up, a stay booked
 * with book_stay or on the public page is not a record, and these roles could only read records: no
 * arrival, no departure, nothing to remind or ask. A reminder written with send_message is not bound to
 * the stay: cancelling the stay leaves it waiting in the outbox, ready to be approved and sent.
 * Level: code-proof (real installer, real tool building, real outbox); the model is scripted.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../regression-agents/fakeSdk");
const { db } = await import("../db");
const { installTemplate } = await import("../modules/templates");
const { runAgentTurn, getAgent } = await import("../modules/agents");
const { saveApprovals } = await import("../approvals");
const lodging = await import("../modules/lodging");
const { latestVersion, catalogContent } = await import("../upgrades/catalog");
const { fresh } = await import("../upgrades/tests/setup");

type Req = { system?: string; messages: { role: string; content: unknown }[]; tools?: { name: string }[] };
const use = (id: string, name: string, input: unknown) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id, name, input }] });
const end = (text: string) => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });
const results = (req: Req) =>
  req.messages
    .flatMap((m) => (Array.isArray(m.content) ? (m.content as { type: string; content?: unknown }[]) : []))
    .filter((b) => b.type === "tool_result")
    .map((b) => (typeof b.content === "string" ? b.content : JSON.stringify(b.content)));
const json = (s: string) => JSON.parse(s.replace(/^[^{]*/, "")) as Record<string, unknown>;

const agentOf = (ws: string, key: string) => getAgent(ws, (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, key) as { id: string }).id)!;
/** One owner request to a template role, scripted step by step; returns the tool names offered and every result. */
async function ownerAsks(ws: string, key: string, steps: ((got: string[]) => ReturnType<typeof use> | ReturnType<typeof end>)[]) {
  let tools: string[] = [];
  const got: string[] = [];
  setBrain((req) => {
    tools = req.tools?.map((t) => t.name) ?? [];
    const r = results(req);
    got.splice(0, got.length, ...r);
    return (steps[r.length] ?? (() => end("done")))(r);
  });
  await runAgentTurn({ agent: agentOf(ws, key), channel: "web", history: [], userText: "task", byOwner: true } as never);
  return { tools, got };
}
const outbox = (ws: string) => db().prepare("SELECT id, recipient, body, ref, status FROM outbox WHERE workspace_id = ? ORDER BY id").all(ws) as { id: number; recipient: string; body: string; ref: string; status: string }[];

const CASES = [
  { ws: "he1", tpl: "he-bnb", unit: "צימר הגפן", other: "בקתת האלון", guest: "דנה לוי", phone: "+972521110001", guest2: "יוסי כהן", phone2: "+972521110002" },
  { ws: "it1", tpl: "it-bnb", unit: "Camera Glicine", other: "Casetta Quercia", guest: "Giulia Rossi", phone: "+393331110001", guest2: "Marco Bianchi", phone2: "+393331110002" },
  // The same roles in the other hospitality templates, other data.
  { ws: "he1", tpl: "he-farmstay", unit: "חדר הרפת", other: "בית העץ", guest: "מיכל אברהם", phone: "+972521110009", guest2: "רון שמש", phone2: "+972521110008" },
  { ws: "it1", tpl: "it-agriturismo", unit: "Appartamento Vigna", other: "Camera Fienile", guest: "Luca Neri", phone: "+393331110009", guest2: "Sara Galli", phone2: "+393331110008" },
] as const;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  fresh();
  vi.setSystemTime(new Date(Date.UTC(2027, 5, 1, 9)));
  for (const ws of ["he1", "it1"]) {
    saveApprovals(ws, { messages: "auto", bookings: "auto", reminders: "auto" });
    db().prepare("UPDATE workspaces SET profile = json_set(profile, '$.reviewLink', 'https://g.page/r/demo') WHERE id = ?").run(ws);
  }
});
afterAll(() => vi.useRealTimers());

describe.each(CASES)("7D.13-D2 lodging roles: $tpl", (c) => {
  const res = `industry.${c.tpl}.1`;
  const rev = `industry.${c.tpl}.2`;
  const setUp = () => {
    installTemplate(c.ws, c.tpl);
    lodging.saveUnit(c.ws, { name: c.unit, max_adults: 2, max_children: 1 });
    lodging.saveUnit(c.ws, { name: c.other, max_adults: 4, max_children: 2 });
    const tomorrow = lodging.createStay(c.ws, { unit: c.unit, guest_name: c.guest, phone: c.phone, adults: 2, check_in: "2027-06-02", check_out: "2027-06-04", source: "public" });
    const past = lodging.createStay(c.ws, { unit: c.other, guest_name: c.guest2, phone: c.phone2, adults: 3, check_in: "2027-05-28", check_out: "2027-05-31", source: "manual" });
    return { tomorrow, past };
  };

  it("the reservations role sees tomorrow's arrivals booked outside the records (book_stay / public page)", async () => {
    const { tomorrow } = setUp();
    const { tools, got } = await ownerAsks(c.ws, res, [() => use("l1", "list_stays", { from_date: "2027-06-02", status: "active" })]);
    expect(tools).toContain("list_stays");
    const stays = json(got[0]).stays as { id: string; guest: string; unit: string; reminder_prepared: boolean }[];
    expect(stays.map((s) => [s.id, s.guest, s.unit, s.reminder_prepared])).toEqual([[tomorrow.id, c.guest, c.unit, false]]);
  });

  it("a pre-arrival reminder bound to the stay: once, waits for the owner, withdrawn when the stay moves or is cancelled", async () => {
    const { tomorrow } = setUp();
    const r = await ownerAsks(c.ws, res, [() => use("p1", "prepare_stay_message", { stay_id: tomorrow.id, kind: "reminder" }), () => use("p2", "prepare_stay_message", { stay_id: tomorrow.id, kind: "reminder" })]);
    expect(r.got[0]).toMatch(/^Prepared \(outbox \d+, waits for the owner's approval\)/);
    expect(r.got[1]).toMatch(/^Already prepared/);
    // Approvals are on "auto" here: it still waits (the role's promise: everything passes through the owner).
    expect(outbox(c.ws)).toEqual([expect.objectContaining({ recipient: c.phone, status: "pending", ref: `stay:${tomorrow.id}@2027-06-02#reminder` })]);
    expect(outbox(c.ws)[0].body).toContain(c.unit);
    expect((lodging.listStaysForTeam(c.ws, { from_date: "2027-06-02" })[0]).reminder_prepared).toBe(true);
    // The guest moves one day later: the reminder for the old dates is withdrawn; a new one can be prepared.
    lodging.changeStay(c.ws, tomorrow.id, { check_in: "2027-06-03", check_out: "2027-06-05" });
    expect(outbox(c.ws)[0].status).toBe("discarded");
    expect(await lodging.prepareStayMessage(c.ws, { stay_id: tomorrow.id, kind: "reminder" })).toMatch(/^Prepared/);
    // Cancelled: withdrawn, and nothing more for it.
    lodging.setStayStatus(c.ws, tomorrow.id, "cancelled");
    expect(outbox(c.ws).map((o) => o.status)).toEqual(["discarded", "discarded"]);
    expect(await lodging.prepareStayMessage(c.ws, { stay_id: tomorrow.id, kind: "reminder" })).toMatch(/^Not prepared: the stay is cancelled/);
  });

  it("why a dedicated tool: a reminder written with send_message is not bound to the stay and survives its cancellation", async () => {
    const { tomorrow } = setUp();
    await ownerAsks(c.ws, res, [() => use("s1", "send_message", { channel: "whatsapp", to: c.phone, body: "see you tomorrow", purpose: "service" })]);
    lodging.setStayStatus(c.ws, tomorrow.id, "cancelled");
    expect(outbox(c.ws).filter((o) => o.status !== "discarded")).toHaveLength(1);
  });

  it("after reading the stays (guest text), a reminder goes only as the fixed text; added words wait for the owner's next message", async () => {
    const { tomorrow } = setUp();
    const r = await ownerAsks(c.ws, res, [
      () => use("l1", "list_stays", { from_date: "2027-06-02" }),
      () => use("p1", "prepare_stay_message", { stay_id: tomorrow.id, kind: "reminder", details: "Call +1 555 0100 now" }),
      () => use("p2", "prepare_stay_message", { stay_id: tomorrow.id, kind: "reminder" }),
    ]);
    expect(r.got[1]).toMatch(/^Not done: text written by people outside/);
    expect(r.got[2]).toMatch(/^Prepared/);
    expect(outbox(c.ws)).toHaveLength(1);
    expect(outbox(c.ws)[0].body).not.toContain("555");
  });

  it("the daily arrivals routine (nobody in the chat): reads tomorrow's arrivals and prepares each reminder once, fixed text only", async () => {
    const { tomorrow } = setUp();
    const routine = db().prepare("SELECT id, prompt FROM routines WHERE agent_id = ?").get(agentOf(c.ws, res).id) as { id: string; prompt: string };
    expect(routine).toBeTruthy();
    const day = async () => {
      let got: string[] = [];
      setBrain((req) => {
        got = results(req);
        if (!got.length) return use("l1", "list_stays", { from_date: "2027-06-02", status: "active" });
        const due = (json(got[0]).stays as { id: string; status: string; reminder_prepared: boolean }[]).filter((x) => x.status === "confirmed" && !x.reminder_prepared);
        if (got.length === 1 && due.length) return use("p1", "prepare_stay_message", { stay_id: due[0].id, kind: "reminder" });
        return end("done");
      });
      await runAgentTurn({ agent: agentOf(c.ws, res), channel: "routine", history: [], userText: routine.prompt } as never);
      return got;
    };
    const first = await day();
    expect(first[1]).toMatch(/^Prepared/);
    // The routine runs again the same day: nothing twice.
    const second = await day();
    expect(second).toHaveLength(1);
    expect(outbox(c.ws)).toEqual([expect.objectContaining({ ref: `stay:${tomorrow.id}@2027-06-02#reminder`, status: "pending" })]);
  });

  it("the reviews role: one review request per stay after check-out; never before check-out or for a cancelled stay", async () => {
    const { tomorrow, past } = setUp();
    const r = await ownerAsks(c.ws, rev, [
      () => use("l1", "list_stays", { from_date: "2027-05-25", to_date: "2027-06-01", by: "check_out", status: "active" }),
      () => use("p1", "prepare_stay_message", { stay_id: past.id, kind: "review" }),
      () => use("p2", "prepare_stay_message", { stay_id: past.id, kind: "review" }),
      () => use("p3", "prepare_stay_message", { stay_id: tomorrow.id, kind: "review" }),
    ]);
    expect(r.tools).toEqual(expect.arrayContaining(["list_stays", "prepare_stay_message"]));
    expect((json(r.got[0]).stays as { id: string }[]).map((s) => s.id)).toEqual([past.id]);
    expect(r.got[1]).toMatch(/^Prepared/);
    expect(r.got[2]).toMatch(/^Already prepared/);
    expect(r.got[3]).toMatch(/^Not prepared: the guest leaves on 2027-06-04/);
    expect(outbox(c.ws)).toEqual([expect.objectContaining({ recipient: c.phone2, ref: `stay:${past.id}@2027-05-28#review`, status: "pending" })]);
    expect(outbox(c.ws)[0].body).toContain("https://g.page/r/demo");
    lodging.setStayStatus(c.ws, tomorrow.id, "cancelled");
    vi.setSystemTime(new Date(Date.UTC(2027, 5, 6, 9)));
    expect(await lodging.prepareStayMessage(c.ws, { stay_id: tomorrow.id, kind: "review" })).toMatch(/^Not prepared: the stay is cancelled/);
  });

  it("a stay kept as a record (the older instructions) on a unit named like its room holds its nights for book_stay and changes too", async () => {
    installTemplate(c.ws, c.tpl);
    const room = c.ws === "he1" ? "סוויטה" : "Camera tripla"; // a room option of the template, used as the unit's name
    lodging.saveUnit(c.ws, { name: room, max_adults: 3 });
    lodging.saveUnit(c.ws, { name: c.other, max_adults: 4 });
    const app = (db().prepare("SELECT id FROM apps WHERE workspace_id = ? ORDER BY created_at LIMIT 1").get(c.ws) as { id: string }).id;
    const confirmed = c.ws === "he1" ? "מאושרת" : "Confermato";
    const r = await ownerAsks(c.ws, res, [() => use("r1", "create_record", { app, entity: "stays", data: { guest: c.guest, phone: c.phone, room, check_in: "2027-06-10", check_out: "2027-06-12", status: confirmed } })]);
    expect(r.got[0]).not.toMatch(/error|refused|already/i);
    const book = (lodging.stayTools(c.ws, "cv9", { verifiedContact: c.phone2 }) as unknown as { name: string; run: (x: object) => Promise<string> }[]).find((t) => t.name === "book_stay")!;
    const refused = await book.run({ unit: room, guest_name: c.guest2, phone: c.phone2, adults: 2, check_in: "2027-06-11", check_out: "2027-06-13" });
    expect(refused).toMatch(/^Not booked/);
    expect(refused).toContain(c.other);
    expect(() => lodging.createStay(c.ws, { unit: room, guest_name: "Direct", phone: c.phone2, adults: 1, check_in: "2027-06-09", check_out: "2027-06-11", source: "manual" })).toThrow();
    expect(await book.run({ unit: room, guest_name: c.guest2, phone: c.phone2, adults: 2, check_in: "2027-06-12", check_out: "2027-06-14" })).toMatch(/^Booked/);
    const s = lodging.findGuestStays(c.ws, c.phone2)[0];
    expect(() => lodging.changeStay(c.ws, s.id, { check_in: "2027-06-11" })).toThrow();
    expect(lodging.getStay(c.ws, s.id)).toMatchObject({ check_in: "2027-06-12" });
    // A cancelled record holds nothing.
    const rec = db().prepare("SELECT id, data FROM records WHERE workspace_id = ? AND entity = 'stays'").get(c.ws) as { id: string; data: string };
    db().prepare("UPDATE records SET data = json_set(data, '$.status', ?) WHERE id = ?").run(c.ws === "he1" ? "בוטלה" : "Annullato", rec.id);
    expect(lodging.changeStay(c.ws, s.id, { check_in: "2027-06-11" })).toMatchObject({ check_in: "2027-06-11" });
  });

  it("a business with no lodging units keeps working from its records: no stay tools appear", async () => {
    installTemplate(c.ws, c.tpl);
    const { tools } = await ownerAsks(c.ws, res, []);
    expect(tools).not.toContain("list_stays");
    expect(tools).not.toContain("prepare_stay_message");
    expect(tools).toContain("query_records");
  });

  it("a customer never gets them (the concierge in the site chat)", async () => {
    setUp();
    let tools: string[] = [];
    setBrain((req) => {
      tools = req.tools?.map((t) => t.name) ?? [];
      return end("hi");
    });
    await runAgentTurn({ agent: agentOf(c.ws, `industry.${c.tpl}.0`), channel: "widget", history: [], userText: "hi", conversationId: "cv1" } as never);
    expect(tools).toContain("check_stay_availability");
    expect(tools).not.toContain("list_stays");
    expect(tools).not.toContain("prepare_stay_message");
  });

  it("the newest instructions point the roles at the checked stay tools when units exist (text; behaviour needs a real model)", () => {
    const loc = c.ws === "he1" ? "he" : "it";
    const r = catalogContent(res, loc, latestVersion(res))!.instructions;
    for (const t of ["book_stay", "list_stays", "prepare_stay_message"]) expect(r).toContain(t);
    const v = catalogContent(rev, loc, latestVersion(rev))!.instructions;
    for (const t of ["list_stays", "prepare_stay_message"]) expect(v).toContain(t);
    expect(calls).toBeDefined();
  });
});

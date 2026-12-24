/**
 * RC focused check A09 (routines vs the outside-text guard). Portable: the same file runs on production
 * 458c58b and on the candidate, so the two can be compared. Scripted model (fakeSdk), in-memory DB, no network.
 *  - follow-up routine: reads the quotes (query_records) then drafts a WhatsApp follow-up (send_message);
 *  - weekly marketing routine: reads business data, then hands the studio work to a specialist.
 * Each case records whether the final action was refused by the guard ("Not done: text written by people outside").
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain } = await import("../regression-agents/fakeSdk");
const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { installTeam } = await import("../modules/team");
const { runRoutine } = await import("../scheduler");
const { saveApprovals } = await import("../approvals");
const { TEAM_HE } = await import("../../shared/team/he");
const { TEAM_IT } = await import("../../shared/team/it");
const catalog = await import("../upgrades/catalog").catch(() => null);

const REFUSED = "Not done: text written by people outside";
const PHONE = { he1: "+972521230001", it1: "+393331230001" } as const;
type WS = keyof typeof PHONE;

beforeEach(() => {
  Object.assign(ENV, { publicUrl: "https://app.example" });
  (catalog as { resetCatalog?: () => void } | null)?.resetCatalog?.();
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','עסק הדגמה','he','business',0), ('it1','Attività Demo','it','business',0)").run();
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('own','o@x.test','o','x',0,1)").run();
  for (const ws of ["he1", "it1"] as const) {
    db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?, 'own', 'owner')").run(ws);
    installTeam(ws);
    saveApprovals(ws, { messages: "approve", bookings: "auto", reminders: "approve" });
    db().prepare("INSERT INTO apps (id, workspace_id, slug, name, spec, created_at, updated_at) VALUES (?,?,?, 'crm', ?, 0, 0)").run(`a-${ws}`, ws, `crm-${ws}`, JSON.stringify({ entities: [{ key: "quotes", name: "Quotes", singular: "Quote", fields: [{ key: "client_name", label: "Client", type: "text" }, { key: "phone", label: "Phone", type: "text" }, { key: "amount", label: "Amount", type: "number" }, { key: "status", label: "Status", type: "text" }] }] }));
    db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, created_at, updated_at) VALUES (?,?, 'whatsapp', ?, 0, 0)").run(`c-${ws}`, ws, `whatsapp:${PHONE[ws]}`);
  }
});

const routineOf = (ws: WS, member: string) => {
  const team = ws === "he1" ? TEAM_HE : TEAM_IT;
  const name = team.routines.find((r) => r.member === member)!.name;
  const row = db().prepare("SELECT id FROM routines WHERE workspace_id = ? AND name = ?").get(ws, name) as { id: string } | undefined;
  if (!row) throw new Error(`no routine ${name} in ${ws}: ${JSON.stringify(db().prepare("SELECT name FROM routines WHERE workspace_id = ?").all(ws))}`);
  return row.id;
};
const quote = (ws: WS, createdBy: string) =>
  db().prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_by, created_at, updated_at) VALUES (?,?,?, 'quotes', ?, ?, 0, 0)").run(`q-${ws}-${createdBy.length}`, `a-${ws}`, ws, JSON.stringify({ client_name: "Demo", phone: PHONE[ws], amount: 450, status: "sent" }), createdBy);

type Block = { type: string; tool_use_id?: string; content?: unknown };
const toolResults = (req: { messages: { role: string; content: unknown }[] }) =>
  req.messages.flatMap((m) => (Array.isArray(m.content) ? (m.content as Block[]) : [])).filter((b) => b.type === "tool_result").map((b) => (typeof b.content === "string" ? b.content : JSON.stringify(b.content)));
const use = (name: string, input: object) => ({ content: [{ type: "tool_use", id: `tu-${name}-${Math.random().toString(36).slice(2, 7)}`, name, input }], stop_reason: "tool_use" });
const say = (text: string) => ({ content: [{ type: "text", text }], stop_reason: "end_turn" });

/** The follow-up routine: read quotes, then draft one follow-up. Returns the send_message result. */
async function followUp(ws: WS) {
  let last = "";
  setBrain((req) => {
    const done = toolResults(req);
    if (done.length === 0) return use("query_records", { app: `a-${ws}`, entity: "quotes" });
    if (done.length === 1) return use("send_message", { channel: "whatsapp", to: PHONE[ws], body: ws === "he1" ? "היי, רציתי לבדוק אם ראית את ההצעה" : "Buongiorno, ha visto il preventivo?" });
    last = done[done.length - 1];
    return say("done");
  });
  await runRoutine(routineOf(ws, "followup"));
  const outbox = db().prepare("SELECT status FROM outbox WHERE workspace_id = ?").all(ws) as { status: string }[];
  return { refused: last.includes(REFUSED), outbox: outbox.map((o) => o.status), last: last.slice(0, 160) };
}

/** The CMO weekly routine: read business data with `reader`, then hand the studio work to a specialist. */
async function marketing(ws: WS, reader: { name: string; input: object | ((w: WS) => object) } | null) {
  const results: string[] = [];
  setBrain((req) => {
    const tools = (req.tools ?? []).map((t) => t.name);
    const done = toolResults(req);
    const studio = tools.find((t) => ["produce_piece", "create_social_content"].includes(t));
    if (studio) {
      // The specialist: make one post draft.
      if (done.length === 0) return use(studio, studio === "produce_piece" ? { request: "Weekly post: haircut 80", format: "post", concept: "demo" } : { topic: "Weekly post: haircut 80", format: "post" });
      results.push(`${studio}: ${done[done.length - 1]}`);
      return say("made");
    }
    if (tools.includes("delegate_task")) {
      const top = JSON.stringify(req.messages[0]?.content ?? "").includes(ws === "he1" ? "תוכן" : "contenuti");
      if (reader && top && done.length === 0) return use(reader.name, typeof reader.input === "function" ? (reader.input as (w: WS) => object)(ws) : reader.input);
      if (reader && top && done.length === 1 && results.length === 0) results.push(`${reader.name}: ${done[0].slice(0, 80)}`);
      if (done.length === (reader && top ? 1 : 0)) {
        const def = (req.tools ?? []).find((t) => t.name === "delegate_task") as unknown as { input_schema: { properties: { specialist: { enum: string[] } } } };
        const names = def.input_schema.properties.specialist.enum;
        const specialist = names.find((n) => /Grafica|studio|סטודיו|גרפיק/i.test(n)) ?? names.find((n) => /Creativ|קריאייטיב|קריאטיב/i.test(n)) ?? names[0];
        return use("delegate_task", { specialist, task: "Create one post as a draft in the studio." });
      }
      results.push(`delegate: ${done[done.length - 1]}`);
      return say("report");
    }
    return say("ok");
  });
  await runRoutine(routineOf(ws, "cmo"));
  return results;
}

describe.each(["he1", "it1"] as const)("A09 routines and the outside-text guard (%s)", (ws) => {
  it("follow-up routine: a quote the OWNER entered (created_by user) -> the follow-up draft is prepared", async () => {
    quote(ws, "user");
    const r = await followUp(ws);
    expect(r.refused).toBe(false);
    expect(r.outbox).toEqual(["pending"]); // waits for the owner (messages: approve); at 458c58b this was refused

  });
  it("follow-up routine: a quote the TEAM saved (created_by agent) -> refused (gap G2, not a regression)", async () => {
    quote(ws, "Agent Demo");
    const r = await followUp(ws);
    // Known product gap G2 (7D.17 blocker 2). Same as production 458c58b, where ANY query_records read refused it.
    expect(r.refused).toBe(true);
    expect(r.outbox).toEqual([]);
  });
  it("weekly marketing routine without reading data -> the studio tool runs (not refused)", async () => {
    const r = await marketing(ws, null);
    expect(r.join("\n")).not.toContain(REFUSED);
    expect(r[0]).toMatch(/^(create_social_content|produce_piece): /);
  });
  it("weekly marketing routine after reading the owner's own records -> the studio tool runs", async () => {
    quote(ws, "user");
    const r = await marketing(ws, { name: "query_records", input: (w: WS) => ({ app: `a-${w}`, entity: "quotes" }) });
    expect(r.join("\n")).not.toContain(REFUSED); // at 458c58b this was refused (query_records always tainted)
  });
  it("weekly marketing routine after reading the calendar -> refused (gap G1, new tool, not a regression)", async () => {
    const r = await marketing(ws, { name: "list_appointments", input: { from_date: "2026-12-21", to_date: "2026-12-28" } });
    // Known product gap G1 (7D.17 blocker 3): the calendar carries customer-written names. The tool is new in the
    // candidate (no calendar tool at 458c58b), so no production behaviour is lost; it needs owner decision #7.
    expect(r.find((x) => /^(create_social_content|produce_piece): /.test(x))).toContain(REFUSED);
  });
});

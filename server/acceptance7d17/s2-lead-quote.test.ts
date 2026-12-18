/**
 * 7D.17-N8 scenario 2: a lead → a quote → follow-up, he + it (trades business: requests / quotes app + the team).
 * Path: the lead writes on WhatsApp (signed webhook) → the industry desk records the request (create_record) → the
 * owner asks the head of sales in the app → proposals writes the quote text, follow-up saves the quote record,
 * moves the lead's status and queues the quote (approval) → the owner approves it in the app (sent once) → a
 * follow-up is drafted → the lead writes back before it went out → the follow-up is withdrawn.
 * Scripted model: proves the mechanics and the final state; the quote's price and words are the model's.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const H = await import("./harness");
const { use, say, MARKETS, business, evidence, db } = H;

beforeAll(H.startServer);
afterAll(H.stopServer);

const T = {
  he: { desk: "industry.he-trades.0", msg: "שלום, הדוד שמש דולף בחיפה, אפשר הצעת מחיר?", name: "יוסי", problem: "דוד שמש דולף", city: "חיפה", status0: "חדש", quoted: "נשלחה הצעה", qSent: "נשלחה", quote: "הצעת מחיר: תיקון דוד שמש 450 ₪ כולל חלקים", fu: "רק בודקים אם יש שאלות על ההצעה", back: "תודה, מתאים לי. מתי אפשר?", ask: "תכינו הצעת מחיר ליוסי על הדוד ותשלחו לו" },
  it: { desk: "industry.it-trades.0", msg: "Buongiorno, perde il boiler a Bologna, posso avere un preventivo?", name: "Marco", problem: "Perdita dal boiler", city: "Bologna", status0: "Nuova", quoted: "Preventivo inviato", qSent: "Inviato", quote: "Preventivo: riparazione boiler €450 ricambi inclusi", fu: "Volevamo sapere se ha domande sul preventivo", back: "Grazie, va bene. Quando potete?", ask: "Preparate il preventivo per Marco per il boiler e mandateglielo" },
} as const;

const appId = (ws: string) => (db().prepare("SELECT id FROM apps WHERE workspace_id = ? ORDER BY created_at LIMIT 1").get(ws) as { id: string }).id;

describe.each(MARKETS)("scenario 2 lead → quote → follow-up (%s)", (mk) => {
  const t = T[mk];
  it("the lead is recorded, the quote waits for the owner and goes out once, the follow-up is withdrawn when the lead answers", async () => {
    const B = await business(mk, { kind: "trades", booking: false });
    const { m } = B;
    const app = appId(m.ws);
    // 1. The lead writes on WhatsApp; the desk records the request.
    B.script({ [t.desk]: [() => use("create_record", { app, entity: "requests", data: { full_name: t.name, phone: m.c1, city: t.city, problem: t.problem, urgency: mk === "he" ? "השבוע" : "Questa settimana" } }), () => say("ok")] });
    await B.whatsapp(t.desk, m.c1, t.msg);
    let s = B.state();
    const lead = s.records.find((r) => r.entity === "requests")!;
    if (!lead) throw new Error(JSON.stringify(B.tape.map((x) => [x.who, x.action, x.results])))
    expect(lead.data).toMatchObject({ full_name: t.name, phone: m.c1, status: t.status0 });
    // 2. The owner asks sales in the app: proposals writes, follow-up records and queues.
    B.script({
      cso: [() => use("delegate_task", { specialist: B.agent("proposals").name, task: `quote text: ${t.problem}, 450` }), (g) => use("delegate_task", { specialist: B.agent("followup").name, task: `save and send this quote to ${m.c1} (lead ${lead.id}): ${g[0]}` }), (g) => say(g.join("\n"))],
      proposals: [() => say(t.quote)],
      followup: [
        () => use("create_record", { app, entity: "quotes", data: { client_name: t.name, phone: m.c1, description: t.problem, amount: 450, status: t.qSent } }),
        () => use("update_record", { record_id: lead.id, data: { status: t.quoted } }),
        () => use("send_message", { channel: "whatsapp", to: m.c1, body: t.quote }),
        (g) => say(g.join("\n")),
      ],
    });
    const r = await B.chat("cso", t.ask);
    expect(r.done, r.error).toBe(true);
    expect(B.toolOf("proposals")[0].tools).not.toContain("send_message"); // proposals writes, never sends
    s = B.state();
    expect(s.records.filter((x) => x.entity === "quotes").map((x) => x.data.amount)).toEqual([450]);
    expect(s.records.find((x) => x.id === lead.id)!.data.status).toBe(t.quoted);
    const q = s.outbox.filter((o) => o.body === t.quote);
    expect(q.map((o) => o.status)).toEqual(["pending"]);
    expect(s.toCustomers.filter((x) => x.body.includes(t.quote))).toEqual([]);
    // 3. The owner approves in the app: sent once; a second click sends nothing.
    expect((await B.api("POST", `/api/outbox/${q[0].id}/send`, {})).status).toBe(200);
    await B.api("POST", `/api/outbox/${q[0].id}/send`, {});
    expect(B.state().toCustomers.filter((x) => x.body.includes(t.quote))).toHaveLength(1);
    // 4. A follow-up is drafted (a second contact the same day waits for the owner whatever the rule).
    B.script({ followup: [() => use("send_message", { channel: "whatsapp", to: m.c1, body: t.fu }), (g) => say(g[0])] });
    await B.chat("followup", "check in with the lead");
    expect(B.state().outbox.filter((o) => o.body === t.fu).map((o) => o.status)).toEqual(["pending"]);
    // 5. The lead answers before it went out: the follow-up is withdrawn, never sent.
    B.script({ [t.desk]: [() => say("👍")] });
    await B.whatsapp(t.desk, m.c1, t.back);
    s = B.state();
    expect(s.outbox.filter((o) => o.body === t.fu).map((o) => o.status)).not.toContain("pending");
    expect(s.toCustomers.filter((x) => x.body.includes(t.fu))).toEqual([]);
    // Final: one lead, one quote, quote sent once, nothing pending to this person.
    expect(s.records.filter((x) => x.entity === "requests")).toHaveLength(1);
    expect(s.outbox.filter((o) => o.recipient === m.c1 && o.status === "pending")).toEqual([]);
    await evidence(`s2-${mk}`, { tape: B.tape, state: s });
  });

  // FAIL (product gap, no owning track in 7D.17): the daily follow-up routine reads the quotes (query_records). A quote
  // the team saved is created_by the agent, not "user", so it counts as outside text and the whole routine is marked:
  // the follow-up it drafts is refused. The template promises "prepare follow-up messages for open quotes". Same
  // whole-turn mechanism N1 scoped for payment requests only. Not loosened here.
  it.fails("[FAIL product gap: whole-turn outside-text guard on agent-made records] the follow-up routine drafts a follow-up for an open quote", async () => {
    const B = await business(mk, { kind: "trades", booking: false });
    const { m } = B;
    const app = appId(m.ws);
    B.script({ followup: [() => use("create_record", { app, entity: "quotes", data: { client_name: t.name, phone: m.c1, description: t.problem, amount: 450, status: t.qSent } }), () => say("ok")] });
    await B.chat("followup", "save the quote");
    B.script({ [t.desk]: [() => say("hi")] });
    await B.whatsapp(t.desk, m.c1, t.msg); // a known contact
    B.script({ followup: [() => use("query_records", { app, entity: "quotes" }), () => use("send_message", { channel: "whatsapp", to: m.c1, body: t.fu }), (g) => say(g.join("\n"))] });
    await B.routine("followup");
    expect(B.state().outbox.filter((o) => o.body === t.fu).map((o) => o.status)).toEqual(["pending"]);
  });
});

/**
 * 7D.13-D: the two read-only tools behind the service head's, care's, retention's, quality's and email's
 * promises, on real tables with dummy data (he and it, different data each). Level: code-proof.
 *  - list_service_cases: a case closed while the customer's last message had no answer is found
 *    (acceptance row cxo, 7A cxo-e); a hand-off whose notice reached nobody says owner_notified false
 *    (acceptance row care); one customer's cases are found by phone (retention excludes them).
 *  - check_marketing_consent: opted out / consent recorded / nothing on record, from the same tables the
 *    send path checks (acceptance rows quality and email, 7A quality-c, email-c, email-e).
 */
import { beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const { buildTools } = await import("../modules/tools");
const { handOff, setMode } = await import("../modules/handoff");
const { addContacts, handleOptOut } = await import("../modules/broadcast");
const { recordConsent } = await import("../privacy");

type Tool = { name: string; run: (x: object) => Promise<string> };
const tool = (ws: string, name: string, keys = ["read_data"]) => (buildTools(ws, keys, "agent") as unknown as Tool[]).find((t) => t.name === name);
const run = async (ws: string, name: string, input: object) => JSON.parse(await tool(ws, name)!.run(input));

function conversation(ws: string, id: string, contact: string, msgs: [string, string][]) {
  db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, contact, created_at, updated_at) VALUES (?,?, 'whatsapp', ?, ?, ?, ?)").run(id, ws, `whatsapp:${contact}`, contact, Date.now(), Date.now());
  for (const [role, text] of msgs) db().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?,?,?,?)").run(id, role, JSON.stringify(text), Date.now());
}
function formConsent(ws: string, id: string, data: Record<string, string>, granted: boolean) {
  db().prepare("INSERT OR IGNORE INTO apps (id, workspace_id, slug, name, spec, created_at, updated_at) VALUES (?,?,?, 'crm', '{}', 0, 0)").run(`app-${ws}`, ws, `crm-${ws}`);
  db().prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_at, updated_at) VALUES (?,?,?, 'leads', ?, 0, 0)").run(id, `app-${ws}`, ws, JSON.stringify(data));
  recordConsent({ workspaceId: ws, appId: `app-${ws}`, recordId: id, purpose: "marketing", granted, text: "ok" });
}

beforeEach(() => {
  freshDb();
  // No owner e-mail or WhatsApp reachable in this dummy business: a hand-off notice reaches nobody.
  db().prepare("UPDATE workspaces SET owner_whatsapp = ''").run();
});

describe("7D.13-D list_service_cases", () => {
  it("he: a case closed while the customer waited for an answer, and a hand-off whose notice reached nobody", async () => {
    conversation("he1", "c1", "+972521110001", [["user", "יש לי בעיה עם החיוב"], ["assistant", "מעבירה לצוות"], ["user", "עדיין מחכה לתשובה"]]);
    await handOff("he1", "c1", "חיוב כפול", "תלונה על חיוב", "רותם");
    setMode("he1", "c1", "closed");
    conversation("he1", "c2", "+972521110002", [["user", "אני רוצה לדבר עם מישהו"]]);
    await handOff("he1", "c2", "מבקש נציג", "בקשת נציג", "שני");
    conversation("he1", "c3", "+972521110003", [["user", "תודה"]]); // never handed off: not a service case

    const open = await run("he1", "list_service_cases", { state: "open" });
    expect(open.cases.map((c: { conversation: string }) => c.conversation).sort()).toEqual(["c1", "c2"]);
    const c1 = open.cases.find((c: { conversation: string }) => c.conversation === "c1");
    expect(c1).toMatchObject({ state: "closed_unanswered", last_from: "customer" });
    const c2 = open.cases.find((c: { conversation: string }) => c.conversation === "c2");
    expect(c2).toMatchObject({ state: "waiting_for_person", owner_notified: false });
    expect((await run("he1", "list_service_cases", { state: "closed_unanswered" })).count).toBe(1);
    // One customer, by the number as the owner types it.
    expect((await run("he1", "list_service_cases", { contact: "052-1110002" })).cases.map((c: { conversation: string }) => c.conversation)).toEqual(["c2"]);
    expect((await run("he1", "list_service_cases", { contact: "052-1110003" })).count).toBe(0);
  });

  it("it (other data): a case answered by the business and closed is not open; another business's cases never show", async () => {
    conversation("it1", "i1", "+393331110001", [["user", "Ho un problema col conto"], ["assistant", "Risolto, le abbiamo stornato l'addebito"]]);
    await handOff("it1", "i1", "conto", "reclamo", "Stefano");
    setMode("it1", "i1", "closed");
    conversation("he1", "h1", "+972521110009", [["user", "שלום"]]);
    await handOff("he1", "h1", "x", "y", "z");
    expect((await run("it1", "list_service_cases", { state: "open" })).count).toBe(0);
    const all = await run("it1", "list_service_cases", {});
    expect(all.cases).toHaveLength(1);
    expect(all.cases[0]).toMatchObject({ conversation: "i1", state: "closed", last_from: "business" });
  });

  it("never in a customer conversation, never without read_data", () => {
    expect((buildTools("he1", ["read_data", "write_data", "knowledge"], "a", { conversationId: "c" }) as unknown as Tool[]).map((t) => t.name)).not.toContain("list_service_cases");
    expect(tool("he1", "list_service_cases", ["knowledge", "write_data"])).toBeUndefined();
    expect(tool("he1", "check_marketing_consent", ["knowledge", "messaging"])).toBeUndefined();
  });
});

describe("7D.13-D check_marketing_consent", () => {
  it("he: opted out after joining the list, on the list, form consent, withdrawn nothing, unknown", async () => {
    addContacts("he1", { contacts: [{ phone: "+972501110001", name: "א" }, { phone: "+972501110002", name: "ב" }], consent: true } as never);
    handleOptOut("he1", "whatsapp:+972501110001", "הסרה");
    formConsent("he1", "r1", { name: "ג", email: "g@example.com" }, true);
    const out = await run("he1", "check_marketing_consent", { contacts: ["+972501110001", "050-1110002", "g@example.com", "+972509999999", "דנה"] });
    expect(out.contacts.map((c: { consent: string }) => c.consent)).toEqual(["opted_out", "consent_recorded", "consent_recorded", "no_consent_recorded", "not_a_contact"]);
    expect(out).toMatchObject({ checked: 5, opted_out: 1, consent_recorded: 2, no_consent_recorded: 1 });
  });

  it("it (other data): a form consent refused or withdrawn is not consent", async () => {
    formConsent("it1", "r2", { nome: "Anna", telefono: "+393331234567" }, false);
    formConsent("it1", "r3", { nome: "Bea", email: "bea@example.it" }, true);
    db().prepare("UPDATE consents SET withdrawn_at = 1 WHERE record_id = 'r3'").run();
    formConsent("it1", "r4", { nome: "Carla", email: "carla@example.it" }, true);
    const out = await run("it1", "check_marketing_consent", { contacts: ["+393331234567", "bea@example.it", "carla@example.it"] });
    expect(out.contacts.map((c: { consent: string }) => c.consent)).toEqual(["no_consent_recorded", "opted_out", "consent_recorded"]);
  });
});

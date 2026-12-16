import { describe, expect, it, vi } from "vitest";

vi.mock("./modules/ownerline", async (orig) => ({ ...((await orig()) as object), notifyOwner: vi.fn(async () => true) }));

const { openDb, setDb, db } = await import("./db");
const { ENV } = await import("./env");
const b = await import("./modules/broadcast");

Object.assign(ENV, { twilioSid: "AC1", twilioToken: "tok", twilioWhatsappFrom: "+14155550000" });
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','סטודיו נועה','he','business',0), ('f','חינם','he','free',0)").run();
db().prepare("INSERT INTO apps (id, workspace_id, name, slug, spec, published, created_at, updated_at) VALUES ('a','w','לידים','leads','{}',1,0,0)").run();
const rec = (id: string, data: object) => db().prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_at, updated_at) VALUES (?, 'a', 'w', 'leads', ?, 0, 0)").run(id, JSON.stringify(data));
const consent = (record: string, granted: number) =>
  db().prepare("INSERT INTO consents (id, workspace_id, app_id, record_id, purpose, granted, text, locale, created_at) VALUES (?, 'w', 'a', ?, 'marketing', ?, 'מאשר/ת', 'he', 5)").run(`c-${record}`, record, granted);

let approval = "pending";
const sent: Record<string, string>[] = [];
const created: unknown[] = [];
b.setBroadcastFetch((async (url: string, init: { method?: string; body?: unknown }) => {
  if (url.includes("content.twilio.com") && url.endsWith("/Content")) {
    created.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ sid: "HX1" }), { status: 201 });
  }
  if (url.endsWith("/ApprovalRequests/whatsapp")) return new Response("{}", { status: 201 });
  if (url.endsWith("/ApprovalRequests")) return new Response(JSON.stringify({ whatsapp: { status: approval } }));
  sent.push(Object.fromEntries(init.body as URLSearchParams));
  return new Response(JSON.stringify({ sid: `SM${sent.length}` }), { status: 201 });
}) as unknown as typeof fetch);

describe("broadcasts", () => {
  it("lists only people who agreed: the form's marketing box, or the owner's confirmed list", () => {
    rec("r1", { שם: "דנה", טלפון: "054-111-2222" });
    rec("r2", { שם: "רון", טלפון: "054-333-4444" });
    consent("r1", 1);
    consent("r2", 0);
    expect(() => b.addContacts("f", { contacts: [{ name: "x", phone: "0541234567" }], consent: true })).toThrow();
    expect(b.addContacts("w", { contacts: [{ name: "מיכל", phone: "052-555-6666" }, { name: "x", phone: "12" }], consent: true })).toEqual({ added: 1, bad: ["12"] });
    expect(b.audience("w").map((c) => c.phone).sort()).toEqual(["+972525556666", "+972541112222"]);
  });

  it("marks it as an advertisement and says how to opt out", () => {
    const body = b.composeBody("w", "יש תורים פנויים לשבוע הבא");
    expect(body.startsWith("פרסומת")).toBe(true);
    expect(body).toContain("סטודיו נועה");
    expect(body).toContain("הסרה");
  });

  it("waits for WhatsApp's approval, then sends to everyone on the list once", async () => {
    const r = await b.submitBroadcast("w", "יש תורים פנויים לשבוע הבא");
    expect(r.status).toBe("pending");
    expect(created[0]).toMatchObject({ language: "he" });
    await expect(b.submitBroadcast("w", "עוד אחת")).rejects.toThrow(); // one at a time
    const t0 = Date.now() + 5 * 60e3;
    expect(await b.dueBroadcasts(t0)).toBe(0);
    approval = "approved";
    expect(await b.dueBroadcasts(t0 + 60e3)).toBe(0); // polled at most every 2 minutes
    expect(await b.dueBroadcasts(t0 + 3 * 60e3)).toBe(2);
    expect(sent.map((s) => s.ContentSid)).toEqual(["HX1", "HX1"]);
    expect(await b.dueBroadcasts(t0 + 6 * 60e3)).toBe(0);
    expect(b.listBroadcasts("w")[0]).toMatchObject({ status: "sent", sent: 2 });
    expect(b.sentThisMonth("w", t0)).toBe(2);
  });

  it("takes anyone who answers 'הסרה' off the list, for good", () => {
    expect(b.handleOptOut("w", "whatsapp:+972541112222", "שלום")).toBe(false);
    expect(b.handleOptOut("w", "whatsapp:+972541112222", " הסרה ")).toBe(true);
    expect(b.audience("w").find((c) => c.phone === "+972541112222")?.opted_out_at).toBeTruthy();
    // The owner can't add them back.
    expect(b.addContacts("w", { contacts: [{ name: "דנה", phone: "0541112222" }], consent: true }).added).toBe(0);
  });
});

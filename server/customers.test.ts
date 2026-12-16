import { describe, expect, it } from "vitest";

const { openDb, setDb, db } = await import("./db");
const c = await import("./modules/customers");

setDb(openDb(":memory:"));
const DAY = 864e5;
const AT = Date.UTC(2026, 11, 13, 9); // a Sunday morning, Israel
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, owner_whatsapp) VALUES ('w','סטודיו','he','business',0,'+972500000000')").run();
let n = 0;
const booking = (name: string, phone: string, daysAgo: number, status = "completed", service = "תספורת") =>
  db()
    .prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, starts_at, ends_at, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(`b${++n}`, "w", service, name, phone, AT - daysAgo * DAY, AT - daysAgo * DAY + 36e5, status, AT - (daysAgo + 2) * DAY);

// Dana: every ~3 weeks, last 70 days ago, nothing booked: lapsed.
for (const d of [70, 91, 112, 133]) booking("דנה", "050-111-1111", d);
// Yossi: every ~2 weeks, came 10 days ago: fine.
for (const d of [10, 24, 38]) booking("יוסי", "+972502222222", d);
// Rina: two visits, last 80 days ago, but booked for next week: not lapsed.
booking("רינה", "0503333333", 80);
booking("רינה", "0503333333", 120);
booking("רינה", "0503333333", -7, "confirmed");
// Old: last seen 400 days ago: gone, not late.
booking("ותיק", "0504444444", 400);
booking("ותיק", "0504444444", 430);
// A cancelled and a no-show don't count as visits.
booking("מיכל", "0505555555", 90, "cancelled");
booking("מיכל", "0505555555", 100, "no_show");
// A new WhatsApp contact, and the owner's own chat that must not become a "customer".
db()
  .prepare("INSERT INTO conversations (id, workspace_id, kind, channel, external_id, created_at, updated_at) VALUES ('c1','w','agent','whatsapp','whatsapp:+972506666666',?,?), ('c2','w','agent','whatsapp','whatsapp:+972500000000',?,?)")
  .run(AT - 3 * DAY, AT - 2 * DAY, AT - DAY, AT - DAY);
// A phone call from Yossi (the caller's number is on the conversation), and Dana's invoices by name.
db().prepare("INSERT INTO conversations (id, workspace_id, kind, channel, external_id, contact, created_at, updated_at) VALUES ('p1','w','agent','phone','CA1','+972502222222',?,?)").run(AT - 5 * DAY, AT - 5 * DAY);
db()
  .prepare("INSERT INTO invoice_docs (id, workspace_id, provider, kind, client, total, payment, created_at) VALUES ('i1','w','morning','invrec','דנה',120,'cash',0), ('i2','w','morning','invrec','דנה',80,'cash',0), ('i3','w','morning','receipt','דנה',80,'cash',0)")
  .run();
db().prepare("INSERT INTO broadcast_contacts (workspace_id, phone, name, source, consent_at) VALUES ('w','+972501111111','דנה כהן','manual',?)").run(AT - 200 * DAY);

describe("customer cards", () => {
  it("joins bookings, chats and the customer list by phone, whatever way the number was typed, and skips the owner", () => {
    const cards = c.customerCards("w", AT);
    const dana = cards.find((x) => x.phone === "+972501111111")!;
    expect(dana).toMatchObject({ name: "דנה", visits: 4, onList: true });
    expect(cards.some((x) => x.phone === "+972500000000")).toBe(false);
    expect(cards.find((x) => x.phone === "+972505555555")).toMatchObject({ visits: 0, noShows: 1 });
    expect(cards.find((x) => x.phone === "+972502222222")).toMatchObject({ calls: 1 });
    // Two invoice-receipts; the separate receipt is the same sale, not counted twice.
    expect(dana).toMatchObject({ invoices: 2, spent: 200 });
  });

  it("lapsed: regulars overdue for their usual visit, not those booked ahead or gone for a year", () => {
    expect(c.lapsedRegulars("w", AT).map((x) => x.name)).toEqual(["דנה"]);
  });

  it("loyal, new and find", () => {
    expect(c.loyalCustomers("w", AT)[0].name).toBe("דנה");
    expect(c.newCustomers("w", AT).map((x) => x.phone)).toEqual(["+972506666666"]);
    expect(c.findCustomers("w", "יוסי", AT)).toHaveLength(1);
    expect(c.findCustomers("w", "050-222", AT)).toHaveLength(1);
  });

  it("the CEO's tool gives dates, days since and the usual gap, so she needn't compute", async () => {
    const tool = c.customerTools("w")[0] as unknown as { run: (a: object) => Promise<string> };
    const out = JSON.parse(await tool.run({ view: "find", query: "דנה" }));
    expect(out.customers[0]).toMatchObject({ visits: 4, usuallyEveryDays: 21, onCustomerList: true });
    expect(typeof out.customers[0].daysSinceLastVisit).toBe("number");
    expect(await tool.run({ view: "find", query: "אין כזה" })).toBe("No customer matches.");
  });
});

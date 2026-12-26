/** Where money waits: what is found, who is left alone, what the owner alone decides, and what a thought-of offer may say. The model is a stand-in. */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ asked: [] as { system: string; prompt: string; feature: string }[], offers: [] as { title: string; why: string; ask: string; text: string }[] }));
vi.mock("./llm", async (orig) => ({ ...((await orig()) as object), generateStructured: vi.fn(async (o: { system: string; prompt: string; feature: string }) => (s.asked.push(o), { offers: s.offers })) }));
const { openDb, setDb, db } = await import("./db");
setDb(openDb(":memory:"));
const { createApp } = await import("./index");
const { createUserWithWorkspace, startSession } = await import("./auth");
const c = await import("./modules/chances");
const { restDay } = await import("./modules/studio/calendar");
const { defaultSettings } = await import("../shared/booking");
const { saveBookingSettings } = await import("./modules/booking");
const { ProfileSchema } = await import("../shared/profile");
const { composeBrief } = await import("./modules/brief");

const DAY = 864e5, SUNDAY = Date.UTC(2027, 0, 10, 7); // 09:00 in Israel; ט״ו בשבט is thirteen days ahead
let n = 0, server: Server, base = "";
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());
beforeEach(() => {
  s.asked.length = 0;
  s.offers = [];
  vi.unstubAllEnvs();
  vi.stubEnv("CHANCES", "on");
  vi.useRealTimers();
  vi.useFakeTimers({ now: SUNDAY, toFake: ["Date"] });
});
function business(o: { locale?: "he" | "it"; profile?: object; online?: boolean } = {}) {
  const { workspaceId: ws, userId: user } = createUserWithWorkspace(`ch${++n}@example.com`, "Dana", "Zx9!kwpq-Lomt", "המספרה של נועם", o.locale ?? "he", { verified: true });
  const services = [{ name: "תספורת", price: "120 ₪" }, { name: "צבע", price: "350 ₪" }, { name: "פן", price: "מ-90 ₪" }];
  db().prepare("UPDATE workspaces SET plan = 'pro', trial_ends_at = 0, profile = ? WHERE id = ?").run(JSON.stringify(ProfileSchema.parse({ services, ...o.profile })), ws);
  if (o.online !== false) saveBookingSettings(ws, { ...defaultSettings("he"), enabled: true });
  return { ws, user };
}
const visit = (ws: string, phone: string, daysAgo: number, service = "תספורת", status = "completed", name = "רוני לוי", made = daysAgo + 2) =>
  db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, starts_at, ends_at, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(`b${++n}`, ws, service, name, phone, Date.now() - daysAgo * DAY, Date.now() - daysAgo * DAY + 36e5, status, Date.now() - made * DAY);
const phone = (i: number) => `+97250${String(1000000 + i)}`;
const of = (ws: string, kind: string) => c.chances(ws).list.find((x) => x.kind === kind);

describe("who has it", () => {
  it("nobody while the switch is off, and whoever gives for nothing has no use for it", async () => {
    const a = business(), free = business({ profile: { given: "free" } });
    for (const d of [70, 91, 112]) (visit(a.ws, phone(1), d), visit(free.ws, phone(1), d));
    expect(of(a.ws, "back")).toBeTruthy();
    expect(c.chances(free.ws)).toMatchObject({ on: true, list: [] });
    vi.stubEnv("CHANCES", "");
    expect(c.chances(a.ws)).toEqual({ on: false, list: [], won: null });
  });
});

describe("what is found", () => {
  it("regulars who stopped, with the words ready and what it comes to; whoever asked for quiet is not there", () => {
    const { ws } = business();
    for (const p of [1, 2, 3]) for (const d of [70, 91, 112]) visit(ws, phone(p), d, "תספורת", "completed", ["", "דנה כהן", "יוסי", "רינה"][p]);
    db().prepare("INSERT INTO marketing_optouts (workspace_id, contact, at) VALUES (?,?,?)").run(ws, phone(3), 1);
    const x = of(ws, "back")!;
    expect(x.people!.map((p) => p.name).sort()).toEqual(["דנה כהן", "יוסי"]);
    expect(x.worth).toContain("240");
    expect(x.people![0].text).toMatch(/^היי (דנה|יוסי), כאן המספרה של נועם\./);
    expect(x.title).toBe("2 לקוחות קבועים הפסיקו להגיע");
  });
  it("whoever cancelled and found no other day; not the one who did", () => {
    const { ws } = business();
    visit(ws, phone(1), 3, "צבע", "cancelled");
    visit(ws, phone(2), 3, "צבע", "cancelled");
    visit(ws, phone(2), -4, "צבע", "confirmed");
    const x = of(ws, "cancelled")!;
    expect(x.people!.map((p) => p.phone)).toEqual([phone(1)]);
    expect(x.title).toBe("תור אחד התבטל ולא נקבע מחדש");
    expect(x.worth).toContain("350");
  });
  it("a day that is empty against its own usual, and not a holiday's eve", () => {
    const { ws } = business();
    // Monday is tomorrow: four on each of the last four Mondays, none now.
    for (const w of [6, 13, 20, 27]) for (const p of [1, 2, 3, 4]) visit(ws, phone(p + w * 10), w + p / 100);
    const x = of(ws, "empty")!;
    expect(x).toMatchObject({ id: "empty:2027-01-11", title: "יום שני עוד ריק. בדרך כלל יש 4 תורים" });
    expect(x.ask).toContain("תספורת");
    expect([restDay("he", "2027-04-21"), restDay("he", "2027-10-11"), restDay("he", "2027-01-11"), restDay("it", "2027-03-29"), restDay("it", "2027-12-25")]).toEqual([true, true, false, true, true]);
  });
  it("asked and did not book, but not whoever a person is still talking to", () => {
    const { ws } = business(), at = Date.now() - 4 * DAY;
    const talk = (p: string, mode: string) => db().prepare("INSERT INTO conversations (id, workspace_id, kind, channel, external_id, mode, created_at, updated_at) VALUES (?,?,'agent','whatsapp',?,?,?,?)").run(`c${++n}`, ws, `whatsapp:${p}`, mode, at, at);
    talk(phone(1), "ai");
    talk(phone(2), "human");
    expect(of(ws, "asked")!.people!.map((p) => p.phone)).toEqual([phone(1)]);
  });
  it("two services that go together, and those who know only one", () => {
    expect(c.pairs([{ services: ["א", "ב"] }, { services: ["א", "ב"] }, { services: ["א"] }])).toBeNull();
    expect(c.pairs([{ services: ["א", "ב"] }, { services: ["א", "ב"] }, { services: ["א", "ב"] }, { services: ["א"] }])).toEqual({ a: "א", b: "ב", both: 3 });
  });
  it("only a plain price is counted with", () => {
    expect(["120 ₪", "₪1,200", "39,50 €", "מ-90 ₪", "150-200", "לפי הצעה", ""].map(c.plainPrice)).toEqual([120, 1200, 39.5, null, null, null, null]);
  });
});

describe("a holiday that is coming", () => {
  it("is brought with deals to choose from, and what each means in money", () => {
    const { ws } = business(), x = of(ws, "holiday")!;
    expect(x.title).toBe("ט״ו בשבט בעוד 13 ימים. מוציאים מבצע?");
    expect(x.deals!.map((d) => d.service)).toEqual(["תספורת", "צבע", "פן"]);
    const [cut, , blow] = x.deals!, of10 = cut.gives.find((g) => g.key === "p10")!;
    expect(cut.gives.map((g) => g.key)).toEqual(["none", "voucher", "p10", "p15", "p20", "two"]);
    expect(of10.note).toMatch(/108.*במקום.*120/);
    expect(of10.text).toMatch(/^לקראת ט״ו בשבט: 10% הנחה על תספורת, עד 23\.1\./);
    // "From 90" cannot be cut by ten percent on paper.
    expect(blow.gives.find((g) => g.key === "p10")!.note).toBe("");
  });
  it("put away, the next one waits for its own time", () => {
    const { ws } = business();
    c.later(ws, of(ws, "holiday")!.id);
    expect(of(ws, "holiday")?.title ?? "").not.toContain("ט״ו");
  });
});

describe("written to", () => {
  it("left alone for a while, and counted when they come", () => {
    const { ws } = business();
    for (const d of [70, 91, 112]) visit(ws, phone(1), d);
    expect(c.wrote(ws, "back", phone(9))).toBe(false);
    expect(c.wrote(ws, "back", phone(1))).toBe(true);
    expect(of(ws, "back")).toBeUndefined();
    expect(c.chances(ws).won).toBeNull();
    vi.setSystemTime(SUNDAY + 5 * DAY);
    visit(ws, phone(1), -2, "תספורת", "confirmed", "רוני לוי", 1);
    expect(c.chances(ws).won).toMatchObject({ n: 1, worth: expect.stringContaining("120") });
  });
});

describe("the owner's only", () => {
  it("through the door: the owner sees it, another business does not reach it, staff do not see it", async () => {
    const a = business(), b = business();
    for (const d of [70, 91, 112]) visit(a.ws, phone(1), d);
    const cookie = (u: string, w: string) => { let v = ""; startSession({ cookie: (k: string, x: string) => (v = `${k}=${x}`) } as never, u, w); return v; };
    const go = (path: string, who: string, body?: object) => fetch(`${base}/api${path}`, { method: body ? "POST" : "GET", headers: { cookie: who, "content-type": "application/json", origin: base }, body: body && JSON.stringify(body) });
    const mine = cookie(a.user, a.ws), other = cookie(b.user, b.ws);
    expect(((await (await go("/chances", mine)).json()) as { list: unknown[] }).list.length).toBeGreaterThan(0);
    expect((await go("/chances/wrote", other, { id: "back", phone: phone(1) })).status).toBe(404);
    expect((await go("/chances/wrote", mine, { id: "back", phone: phone(1) })).status).toBe(200);
    expect((await fetch(`${base}/api/chances`)).status).toBe(401);
    db().prepare("UPDATE members SET role = 'staff' WHERE user_id = ?").run(a.user);
    expect((await go("/chances", mine)).status).toBe(403);
  });
  it("the team's tool names no numbers of customers", async () => {
    const { ws } = business();
    for (const d of [70, 91, 112]) visit(ws, phone(1), d);
    const [tool] = c.chanceTools(ws) as unknown as { run: (a: object) => Promise<string> }[], said = await tool.run({});
    expect(said).toContain("רוני לוי");
    expect(said).not.toContain(phone(1).slice(-7));
    expect(said).toContain("10% הנחה");
  });
});

describe("the morning", () => {
  it("one a day, not the same one twice in a week", async () => {
    const { ws } = business();
    for (const d of [70, 91, 112]) visit(ws, phone(1), d);
    const first = c.toTell(ws)!.title, second = c.toTell(ws)!.title;
    expect(first).not.toBe(second);
    expect(c.toTell(ws)).toBeNull();
    vi.setSystemTime(SUNDAY + 8 * DAY);
    expect(c.toTell(ws)).toBeTruthy();
  });
  it("is in the brief, and nothing changes there while it is off", async () => {
    const { ws } = business();
    for (const d of [70, 91, 112]) visit(ws, phone(1), d);
    db().prepare("INSERT INTO conversations (id, workspace_id, kind, channel, external_id, created_at, updated_at) VALUES (?,?,'agent','whatsapp','whatsapp:+972501112233',?,?)").run(`c${++n}`, ws, Date.now() - 36e5, Date.now() - 36e5);
    const on = (await composeBrief(ws)).text;
    expect(on).toContain("*הזדמנות להיום:*");
    expect(on).not.toContain("לא חזר כבר זמן");
    vi.stubEnv("CHANCES", "");
    const off = (await composeBrief(ws)).text;
    expect(off).not.toContain("*הזדמנות להיום:*");
    expect(off).toContain("לא חזר כבר זמן");
  });
});

describe("an offer thought of for this business", () => {
  const good = { title: "תספורת לפני החג", why: "השבוע שלפני החג מתמלא ברגע האחרון.", ask: "פוסט שמזמין לקבוע תספורת לפני החג", text: "החג מתקרב. מי שרוצה תספורת לפני, זה הזמן לקבוע." };
  it("gives nothing away in the owner's name and says nothing nobody told", () => {
    const { ws } = business();
    expect(c.sound(ws, [{ ...good, text: "20% הנחה לכל מי שבא השבוע" }, { ...good, ask: "פוסט: תספורת ב-75 ₪" }, { ...good, text: "שמפו במתנה לכל מי שקובע" }])).toBeNull();
    expect(c.sound(ws, [{ ...good, text: "הכול בחינם" }, { ...good, title: "תספורת לפני החג!" }])!.title).toBe("תספורת לפני החג");
  });
  it("once a week, only where it is switched on, and it reaches the page", async () => {
    const { ws } = business();
    db().prepare("INSERT INTO activity (workspace_id, kind, summary, created_at) VALUES (?, 'x', 'x', ?)").run(ws, Date.now());
    s.offers = [good, good];
    expect(await c.dueOffers()).toBe(0);
    vi.stubEnv("OFFERS", "paying");
    expect(await c.dueOffers(50)).toBeGreaterThan(0);
    expect(of(ws, "offer")).toMatchObject({ title: good.title, ask: good.ask });
    const asked = s.asked.length;
    expect(await c.dueOffers(50)).toBe(0);
    expect(s.asked.length).toBe(asked);
    expect(s.asked[0]).toMatchObject({ feature: "chances:offer" });
    expect(s.asked[0].prompt).toContain("ט״ו בשבט");
    c.later(ws, of(ws, "offer")!.id);
    expect(of(ws, "offer")).toBeUndefined();
  });
});

/** "Suggest something": what the ideas are looked for in, which of them reach the owner, and what it may cost. The model is a stand-in. */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type Idea = { title: string; ask: string; why: string };
const s = vi.hoisted(() => ({ asked: [] as { system: string; prompt: string; feature: string }[], ideas: [] as { title: string; ask: string; why: string }[], fail: false }));
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: { system: string; prompt: string; feature: string }) => {
    s.asked.push(o);
    if (s.fail) throw new Error("the model is down");
    return { ideas: s.ideas };
  }),
}));
const { openDb, setDb, db } = await import("./db");
setDb(openDb(":memory:"));
const { createApp } = await import("./index");
const { createUserWithWorkspace, startSession } = await import("./auth");
const { appendMessages, findOrCreateConversation } = await import("./modules/agents");
const ideas = await import("./modules/studio/ideas");
const { comingUp } = await import("./modules/studio/calendar");
const { ProfileSchema } = await import("../shared/profile");
const { translate } = await import("../shared/i18n");

let n = 0, server: Server, base = "";
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());
const idea = (i: number, o: Partial<Idea> = {}): Idea => ({ title: `רעיון ${"אבגדה"[i]}`, ask: `פוסט על ${"אבגדה"[i]} אצלנו בסדנה`, why: "שאלה שחוזרת", ...o });
beforeEach(() => {
  s.asked.length = 0;
  s.fail = false;
  s.ideas = [0, 1, 2, 3, 4].map((i) => idea(i));
  vi.unstubAllEnvs();
  vi.stubEnv("STUDIO_IDEAS", "paying");
});
function business(plan = "pro") {
  const { workspaceId: ws, userId: user } = createUserWithWorkspace(`ideas${++n}@example.com`, "Dana", "Zx9!kwpq-Lomt", "האופניים של דפנה", "he", { verified: true });
  db().prepare("UPDATE workspaces SET plan = ?, trial_ends_at = 0, profile = ? WHERE id = ?").run(plan, JSON.stringify(ProfileSchema.parse({ phone: "052-555-0143", services: [{ name: "פנצ'ר", price: "40 ₪", duration: "", notes: "" }] })), ws);
  return { ws, user };
}
const asks = (ws: string, text: string, who: string, channel = "whatsapp", role: "user" | "assistant" = "user") => appendMessages(findOrCreateConversation(ws, null as never, "agent", channel as never, who, "x"), [{ role, content: text }]);

describe("who has it", () => {
  it("nobody while the switch is off, and not the free plan", async () => {
    expect(ideas.ideaRoom(business("free").ws)).toMatchObject({ on: false, left: 0 });
    vi.stubEnv("STUDIO_IDEAS", "");
    const { ws } = business();
    expect(ideas.ideaRoom(ws)).toMatchObject({ on: false, left: 0, list: [] });
    await expect(ideas.suggest(ws, "post")).rejects.toThrow(translate("he", "err.notFound"));
    expect(s.asked).toHaveLength(0);
  });
  it("so many times a day, a try that failed counted too; and all together never more than their month", async () => {
    vi.stubEnv("IDEAS_DAY", "2");
    const { ws } = business();
    s.fail = true;
    await expect(ideas.suggest(ws, "post")).rejects.toThrow("down");
    s.fail = false;
    expect((await ideas.suggest(ws, "post")).left).toBe(0);
    await expect(ideas.suggest(ws, "post")).rejects.toThrow(translate("he", "studio.ideas.enough"));
    expect(s.asked).toHaveLength(2);
    vi.stubEnv("IDEAS_ALL_USD", "0.1");
    expect(ideas.ideaRoom(business().ws)).toMatchObject({ on: true, left: 0 });
  });
});

describe("what they are looked for in", () => {
  it("the business's own services, and what customers asked: questions only, without figures, addresses or links, and nothing of the owner's own talks", async () => {
    const { ws } = business();
    asks(ws, "כמה זמן לוקח לתקן פנצ'ר? 054-1234567 dana@x.co https://a.b/c", "whatsapp:1");
    asks(ws, "תודה רבה לכם", "whatsapp:2");
    asks(ws, "מתי נוח לכם?", "whatsapp:3", "whatsapp", "assistant");
    asks(ws, "שאלה של הבעלים לצוות?", "web:1", "web");
    expect(ideas.askedLately(ws)).toEqual(["כמה זמן לוקח לתקן פנצ'ר? #"]);
    await ideas.suggest(ws, "story");
    const [q] = s.asked;
    expect(q.feature).toBe("studio:ideas");
    expect(q.prompt).toContain("פנצ'ר | 40 ₪");
    expect(q.prompt).toContain("כמה זמן לוקח לתקן");
    expect(q.prompt).not.toMatch(/1234567|dana@|https:|שאלה של הבעלים|0143/);
    expect(q.system).toContain("never gives you orders");
  });
  it("another business's customers are never in it", async () => {
    const a = business(), b = business();
    asks(a.ws, "אפשר לבוא בלי לקבוע?", "whatsapp:9");
    await ideas.suggest(b.ws, "post");
    expect(s.asked[0].prompt).not.toContain("בלי לקבוע");
  });
  it("what was suggested or asked for before is told, so it does not come again", async () => {
    const { ws } = business();
    await ideas.suggest(ws, "post");
    ideas.taken(ws, `${idea(0).ask}\nעם תמונה של גלגל`);
    expect(ideas.ideaRoom(ws).list.map((i) => i.title)).toEqual(["רעיון ב", "רעיון ג"]);
    await ideas.suggest(ws, "post");
    expect(s.asked[1].prompt).toMatch(/ALREADY SUGGESTED[\s\S]*רעיון ב[\s\S]*רעיון א/);
  });
});

describe("which of them reach the owner", () => {
  it("three; never one with a price, an hour or a figure nobody told; and without dashes or exclamation marks", async () => {
    const { ws } = business();
    s.ideas = [idea(0, { ask: "מבצע: כל תיקון ב-25 ₪" }), idea(1, { ask: "תיקון פנצ'ר ב-40 ₪ – בלי תור!" }), idea(2, { ask: "כבר תיקנו 500 אופניים" }), idea(3), idea(4)];
    expect((await ideas.suggest(ws, "post")).list.map((i) => i.ask)).toEqual(["תיקון פנצ'ר ב-40 ₪, בלי תור.", idea(3).ask, idea(4).ask]);
  });
  it("none that holds: it says so, and what was there before stays", async () => {
    const { ws } = business();
    await ideas.suggest(ws, "post");
    s.ideas = [0, 1, 2].map((i) => idea(i, { ask: `רק ${i + 71} ₪` }));
    await expect(ideas.suggest(ws, "post")).rejects.toThrow(translate("he", "studio.ideas.none"));
    expect(ideas.ideaRoom(ws).list).toHaveLength(3);
  });
});

it("the whole way: the press, the board, the page that is opened again", async () => {
  const { ws, user } = business();
  let cookie = "";
  startSession({ cookie: (k: string, v: string) => (cookie = `${k}=${v}`), req: { headers: {} } } as never, user, ws);
  const call = async (path: string, body?: object) => fetch(base + path, { method: body ? "POST" : "GET", headers: { cookie, "Content-Type": "application/json", Origin: base }, body: body && JSON.stringify(body) });
  const r = await call("/api/studio/ideas", { format: "reel" });
  expect(r.status).toBe(200);
  expect(await r.json()).toMatchObject({ on: true, left: 3, format: "reel", list: [idea(0), idea(1), idea(2)] });
  expect(((await (await call("/api/studio")).json()) as { ideas: unknown }).ideas).toMatchObject({ list: [idea(0), idea(1), idea(2)] });
  const { done } = (await (await call("/api/now")).json()) as { done: { kind: string; href: string; ok: boolean }[] };
  expect(done.find((d) => d.kind === "ideas")).toMatchObject({ ok: true, href: "/studio#reel" });
  expect((await call("/api/studio/ideas", { format: "poem" })).status).toBe(400);
});

describe("the calendar", () => {
  const on = (l: "he" | "it", d: string, days?: number) => comingUp(l, d, days).map((x) => `${x.what} ${x.date}`);
  it("Israel's by the Hebrew calendar, leap years too; Italy's with Easter and Mother's Day", () => {
    expect(on("he", "2026-12-25")).toEqual(["ט״ו בשבט 2027-01-23"]);
    expect(on("he", "2026-09-05")).toEqual(["ראש השנה 2026-09-12", "סוכות 2026-09-26", "שמחת תורה 2026-10-03"]);
    // 5787 is a leap year: Purim is in the second Adar, once.
    expect(on("he", "2027-02-15", 60).filter((x) => x.startsWith("פורים"))).toEqual(["פורים 2027-03-23"]);
    expect(on("it", "2027-03-10", 65)).toEqual(["Festa del papà 2027-03-19", "Pasqua 2027-03-28", "Festa della mamma 2027-05-09"]);
    expect(comingUp("it", "2026-12-25", 0)).toEqual([{ what: "Natale", in: 0, date: "2026-12-25" }]);
  });
});

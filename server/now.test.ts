/**
 * What is happening right now (modules/now.ts): what the bar at the top of every page and the live office are told.
 * The user, 24 Dec 2026: "always see at every stage, wherever you are in the site, that something is happening … also when
 * you leave the office and come back". The model is scripted; everything else (the team, the routes, the sessions) is real.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { LoopEvent } from "./llm";
import type { LastTalk, Now } from "../shared/now";

type Tool = { name: string; run: (x: object) => Promise<string>; inputSchema: { properties: Record<string, { enum?: string[] }> } };
const s = vi.hoisted(() => ({ gate: Promise.resolve() as Promise<void>, open: () => {}, fail: "", handTo: "", there: 0 }));
/** Everything the model does from here on waits until the test lets it. */
const hold = () => void ((s.gate = new Promise((r) => (s.open = r))), (s.there = 0));
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  runToolLoop: vi.fn(async (o: { feature: string; history: { role: string; content: unknown }[]; tools: Tool[]; onEvent?: (e: LoopEvent) => void }) => {
    const answer = async () => {
      const del = o.tools.find((t) => t.name === "delegate_task"), to = del && s.handTo;
      if (to && del!.inputSchema.properties.specialist!.enum!.includes(to)) {
        o.onEvent?.({ type: "text", delta: "אני על זה. " });
        o.onEvent?.({ type: "tool", name: "delegate_task", input: {} });
        s.handTo = "";
        await del!.run({ specialist: to, task: "לכתוב שלושה פוסטים" });
      } else {
        o.onEvent?.({ type: "tool", name: "search_knowledge", input: {} });
        s.there++;
        await s.gate;
      }
      if (s.fail) throw new Error(s.fail);
      o.onEvent?.({ type: "text", delta: "הנה התשובה." });
      return { appended: [{ role: "assistant", content: [{ type: "text", text: "אני על זה. הנה התשובה." }] }], text: "הנה התשובה." };
    };
    return answer();
  }),
  generateStructured: vi.fn(async () => {
    s.there++;
    await s.gate;
    if (s.fail) throw new Error(s.fail);
    return { headline: "x", sub: "", cta: "", caption: "", hashtags: [], scenes: [] };
  }),
}));

const { openDb, setDb, db, now } = await import("./db");
const { createUserWithWorkspace, startSession } = await import("./auth");
const { installTeam } = await import("./modules/team");
const { runAgentTurn, getAgent, findOrCreateConversation } = await import("./modules/agents");
const { clearBoard, whatsNow } = await import("./modules/now");
const { createApp } = await import("./index");

setDb(openDb(":memory:"));
const jar: Record<string, string> = {};
const enter = (who: string, user: string, ws: string) => startSession({ cookie: (n: string, t: string) => void (jar[who] = `${n}=${t}`) } as never, user, ws);
const biz = (["he", "it"] as const).map((l) => {
  const b = createUserWithWorkspace(`${l}@example.com`, "Dana", "Zx9!kwpq-Lomt", l === "he" ? "סטודיו" : "Studio", l, { verified: true });
  db().prepare("UPDATE workspaces SET plan = 'pro' WHERE id = ?").run(b.workspaceId);
  installTeam(b.workspaceId);
  enter(l, b.userId, b.workspaceId);
  return { l, ws: b.workspaceId, user: b.userId };
});
const [he, it_] = biz;
const mate = createUserWithWorkspace("mate@example.com", "Noam", "Zx9!kwpq-Lomt", "אחר", "he", { verified: true });
db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,?,'staff')").run(he.ws, mate.userId);
enter("mate", mate.userId, he.ws);

const id = (ws: string, key: string) => (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, key) as { id: string }).id;
const named = (ws: string, key: string) => getAgent(ws, id(ws, key))!.name;
const settle = () => new Promise((r) => setTimeout(r, 40));
/** Until the model is at work (and waits). */
const atWork = () => vi.waitFor(() => expect(s.there).toBeGreaterThan(0), { timeout: 5000 });

let server: Server, base = "";
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());
beforeEach(() => {
  clearBoard();
  s.gate = Promise.resolve();
  s.fail = s.handTo = "";
});
const get = async <T,>(who: string, path: string) => (await fetch(base + path, { headers: { cookie: jar[who] } })).json() as Promise<T>;
const post = (who: string, path: string, body: object, signal?: AbortSignal) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json", cookie: jar[who] }, body: JSON.stringify(body), signal });

describe("the board of what is happening now", () => {
  it.each(["he", "it"] as const)("the owner writes to the team and leaves the page: the work goes on, is seen everywhere, and the answer is there on the way back (%s)", async (l) => {
    const { ws } = l === "he" ? he : it_, ceo = id(ws, "ceo"), cmo = named(ws, "cmo");
    s.handTo = cmo;
    hold();
    const gone = new AbortController();
    const asked = post(l, `/api/agents/${ceo}/chat`, { message: "תכינו לי שלושה פוסטים\nלשבוע הבא" }, gone.signal).then((r) => r.text()).catch(() => "left");
    await atWork();
    gone.abort(); // another page
    expect(await asked).toBe("left");
    await settle();

    const n = await get<Now>(l, "/api/now");
    expect(n.running).toHaveLength(1);
    expect(n.running[0]).toMatchObject({ kind: "talk", title: "תכינו לי שלושה פוסטים לשבוע הבא", who: { id: ceo }, href: "/office", ended: 0, channel: "web" });
    expect(n.running[0].workers).toEqual([{ id: id(ws, "cmo"), name: cmo, avatar: getAgent(ws, id(ws, "cmo"))!.avatar, state: "working", task: "לכתוב שלושה פוסטים", tool: "search_knowledge" }]);
    expect(n.running[0].text).toBeUndefined();
    const office = (await get<Now>(l, "/api/now?talk=1")).running[0];
    expect(office.text).toBe("אני על זה. ");
    expect(office.log).toEqual([expect.objectContaining({ what: "handed", from: named(ws, "ceo"), to: cmo, task: "לכתוב שלושה פוסטים" })]);
    // Back in the office before it is done: the question stands there, with whoever is on it.
    const back = await get<LastTalk>(l, `/api/agents/${ceo}/talk`);
    expect(back).toMatchObject({ asking: "תכינו לי שלושה פוסטים\nלשבוע הבא", error: "", cut: false, open: true, messages: [] });
    expect(back.run).toMatchObject({ ended: 0, text: "אני על זה. ", workers: [{ name: cmo, state: "working" }] });

    s.open();
    await settle();
    const after = await get<LastTalk>(l, `/api/agents/${ceo}/talk`);
    expect(after).toMatchObject({ id: back.id, asking: "", cut: false, open: true });
    expect(after.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(after.run!.ended).toBeGreaterThan(0);
    expect(after.run!.workers[0].state).toBe("done");
    expect(after.run!.log!.map((x) => x.what)).toEqual(["handed", "done"]);
    const then = await get<Now>(l, "/api/now");
    expect(then.running).toEqual([]);
    expect(then.done[0]).toMatchObject({ kind: "talk", ok: true, href: "/office" });
  });

  it("whoever works for the business sees that the team is at work for the owner, not on what; another business sees nothing", async () => {
    s.handTo = named(he.ws, "cmo");
    hold();
    const asked = post("he", `/api/agents/${id(he.ws, "ceo")}/chat`, { message: "כמה הרווחתי החודש?" });
    await atWork();
    const seen = await get<Now>("mate", "/api/now?talk=1");
    expect(seen.running[0]).toMatchObject({ kind: "talk", title: "", conversation: "", workers: [{ state: "working", task: "" }] });
    expect(JSON.stringify(seen)).not.toMatch(/הרווחתי|פוסטים|אני על זה/);
    expect(await get("mate", `/api/agents/${id(he.ws, "ceo")}/talk`)).toBeNull();
    expect((await get<Now>("it", "/api/now?talk=1")).running).toEqual([]);
    expect((await fetch(base + "/api/now")).status).toBe(401);
    s.open();
    await (await asked).text();
  });

  it("an answer that failed, or that a restart cut off: the question is still there, with the reason", async () => {
    const ceo = id(he.ws, "ceo");
    s.fail = "boom";
    await (await post("he", `/api/agents/${ceo}/chat`, { message: "מה עם הלידים?" })).text();
    const failed = await get<LastTalk>("he", `/api/agents/${ceo}/talk`);
    expect(failed).toMatchObject({ asking: "מה עם הלידים?", cut: false });
    expect(failed.error).not.toBe("");
    expect(failed.error).not.toMatch(/boom/);
    // Asked before this start of the system, and nobody is on it.
    db().prepare("UPDATE talks SET error = '', asked_at = 1 WHERE conversation_id = ?").run(failed.id);
    clearBoard();
    expect(await get("he", `/api/agents/${ceo}/talk`)).toMatchObject({ asking: "מה עם הלידים?", error: "", cut: true, run: null });
    // Asked again in the same talk, and answered.
    s.fail = "";
    await (await post("he", `/api/agents/${ceo}/chat`, { message: "מה עם הלידים?", conversationId: failed.id })).text();
    expect(await get("he", `/api/agents/${ceo}/talk`)).toMatchObject({ id: failed.id, asking: "", error: "", cut: false });
  });

  it("the same for a question to the business brain, and a second question does not strike out the first", async () => {
    expect(await get("he", "/api/brain/talk")).toBeNull();
    hold();
    const asked = post("he", "/api/brain/ask", { message: "מי הלקוחה הכי ותיקה?" });
    await atWork();
    expect((await get<Now>("he", "/api/now")).running[0]).toMatchObject({ kind: "brain", title: "מי הלקוחה הכי ותיקה?", href: "/brain", who: null });
    const t = await get<LastTalk>("he", "/api/brain/talk");
    expect(t).toMatchObject({ asking: "מי הלקוחה הכי ותיקה?", messages: [], run: { ended: 0, tool: "search_knowledge" } });
    const second = post("he", "/api/brain/ask", { message: "ומי החדשה?", conversationId: t.id });
    await settle();
    s.open();
    await (await asked).text();
    await (await second).text();
    const after = await get<LastTalk>("he", "/api/brain/talk");
    expect(after.asking).toBe("");
    expect(after.messages.filter((m) => m.role === "user").map((m) => m.text)).toEqual(["מי הלקוחה הכי ותיקה?", "ומי החדשה?"]);
  });

  it("a talk from days ago is still there to read, and the next words begin a new one", async () => {
    const ceo = id(it_.ws, "ceo");
    db().prepare("DELETE FROM conversations WHERE workspace_id = ?").run(it_.ws);
    expect(await get("it", `/api/agents/${ceo}/talk`)).toBeNull();
    await (await post("it", `/api/agents/${ceo}/chat`, { message: "Come va?" })).text();
    db().prepare("UPDATE conversations SET updated_at = updated_at - 3 * 864e5 WHERE workspace_id = ?").run(it_.ws);
    db().prepare("UPDATE talks SET asked_at = asked_at - 3 * 864e5 WHERE workspace_id = ?").run(it_.ws);
    const old = await get<LastTalk>("it", `/api/agents/${ceo}/talk`);
    expect(old.open).toBe(false);
    expect(old.messages).toHaveLength(2);
  });

  it("what is made for someone who pressed a button is on the board from start to end; what is refused at once never was", async () => {
    hold();
    const made = post("he", "/api/studio/copy", { topic: "מבצע חורף", format: "post" });
    await atWork();
    const n = await get<Now>("mate", "/api/now");
    expect(n.running).toEqual([expect.objectContaining({ kind: "copy", title: "מבצע חורף", href: "/studio", who: expect.objectContaining({ id: id(he.ws, "copywriter") }) })]);
    s.open();
    expect((await made).status).toBe(200);
    expect((await get<Now>("he", "/api/now")).done[0]).toMatchObject({ kind: "copy", title: "מבצע חורף", ok: true });
    clearBoard();
    expect((await post("he", "/api/studio/copy", { topic: "", format: "post" })).status).toBe(400);
    expect((await post("mate", "/api/brand/suggest", {})).status).toBe(403);
    expect((await get<Now>("he", "/api/now")).done.filter((d) => d.kind !== "talk")).toEqual([]);
  });

  it("a customer's words are never on it; their talk is one line that goes on between the answers, and then it is over", async () => {
    const desk = getAgent(he.ws, id(he.ws, "frontdesk"))!, conv = findOrCreateConversation(he.ws, desk.id, "agent", "whatsapp", "whatsapp:+972501234567", "x");
    vi.useFakeTimers({ now: Date.now(), toFake: ["Date"] });
    try {
      await runAgentTurn({ agent: desk, channel: "whatsapp", history: [], userText: "כמה עולה תספורת? קוראים לי רות", conversationId: conv, customerContact: "+972501234567" } as never);
      const n = whatsNow(he.ws, { owner: true, talk: true });
      expect(n.running).toEqual([expect.objectContaining({ kind: "customer", title: "", channel: "whatsapp", href: `/inbox/${conv}`, ended: 0 })]);
      expect(JSON.stringify(n)).not.toContain("רות");
      await runAgentTurn({ agent: desk, channel: "whatsapp", history: [], userText: "ומחר?", conversationId: conv, customerContact: "+972501234567" } as never);
      expect(whatsNow(he.ws, { owner: true }).running).toHaveLength(1);
      vi.setSystemTime(Date.now() + 30e3);
      const later = whatsNow(he.ws, { owner: true });
      expect(later.running).toEqual([]);
      expect(later.done.filter((d) => d.kind === "customer")).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("what is written down: the site being built, what waits for the owner, and what goes up next and when", async () => {
    const t = now(), w = he.ws, cmo = id(w, "cmo");
    const page = db().prepare("INSERT INTO site_pages (id, workspace_id, version, status, stage, ask, wrong, look, far, trial, plan, files, facts, created_at, updated_at) VALUES (?,?,?,?,?,'','','classic',2,0,'','{}','{}',?,?)");
    page.run("p1", w, 1, "making", "building", t - 6e5, t);
    db().prepare("INSERT INTO social_posts (id, workspace_id, media_id, caption, targets, status, publish_at, created_at) VALUES ('s1',?,'m','פוסט לשבת','[\"instagram\",\"facebook\"]','scheduled',?,?), ('s2',?,'m','פוסט מאתמול','[\"instagram\"]','published',?,?)").run(w, t + 36e5, t, w, t - 36e5, t);
    db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, body, status, created_at) VALUES (?,'whatsapp','x','y','pending',?)").run(w, t);
    db().prepare("INSERT INTO routines (id, workspace_id, agent_id, name, prompt, every_minutes, enabled, next_run_at, created_at) VALUES ('r1',?,?,'סיכום יומי','סודי',1440,1,?,?)").run(w, cmo, t + 72e5, t);
    const conv = findOrCreateConversation(w, id(w, "frontdesk"), "agent", "widget", "v1", "x");
    db().prepare("UPDATE conversations SET mode = 'human' WHERE id = ?").run(conv);
    const n = await get<Now>("he", "/api/now");
    expect(n.running).toEqual([expect.objectContaining({ kind: "site", stage: "sitePage.stage.building", href: "/site", since: t - 6e5, who: expect.objectContaining({ id: id(w, "designer") }) })]);
    expect(n.waiting).toEqual([{ kind: "people", n: 1, href: "/inbox" }, { kind: "outbox", n: 1, href: "/outbox" }]);
    expect(n.next.map((x) => [x.kind, x.title, x.at, x.where])).toEqual([["post", "פוסט לשבת", t + 36e5, ["instagram", "facebook"]], ["routine", "סיכום יומי", t + 72e5, []]]);
    expect(n.done.find((d) => d.id === "s2")).toMatchObject({ kind: "publish", ok: true, href: "/social" });
    // The owner's routines say what they want done: not for whoever works there.
    expect((await get<Now>("mate", "/api/now")).next.map((x) => x.kind)).toEqual(["post"]);
    // Built: it waits for the owner's yes.
    db().prepare("UPDATE site_pages SET status = 'ready', stage = '', updated_at = ? WHERE id = 'p1'").run(t);
    const ready = await get<Now>("he", "/api/now");
    expect(ready.running).toEqual([]);
    expect(ready.waiting[0]).toEqual({ kind: "site", n: 1, href: "/site" });
    expect(ready.done).toContainEqual(expect.objectContaining({ kind: "site", ok: true }));
    // A place that cannot be read does not take the others with it.
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    db().exec("ALTER TABLE social_posts RENAME TO social_posts_x");
    expect((await get<Now>("he", "/api/now")).waiting).toHaveLength(3);
    db().exec("ALTER TABLE social_posts_x RENAME TO social_posts");
    quiet.mockRestore();
  });

  it("every question it asks finds its rows by the business, not by reading everyone's", () => {
    const asked: string[] = [], d = db(), real = d.prepare.bind(d);
    const spy = vi.spyOn(d, "prepare").mockImplementation((sql: string) => (asked.push(sql), real(sql)));
    whatsNow(he.ws, { owner: true });
    spy.mockRestore();
    expect(asked.length).toBeGreaterThan(12);
    const whole = asked.filter((sql) => !/^CREATE/.test(sql)).filter((sql) => (real(`EXPLAIN QUERY PLAN ${sql}`).all(...Array(sql.split("?").length - 1).fill("x")) as { detail: string }[]).some((r) => /^SCAN /.test(r.detail)));
    expect(whole).toEqual([]);
  });
});

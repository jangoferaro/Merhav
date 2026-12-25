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
    return { headline: "x", sub: "", cta: "", caption: "", hashtags: [], scenes: [], title: "x", lines: ["x"], text: "תודה רבה, רות.", reply: "תודה רבה, רות." };
  }),
}));

const { openDb, setDb, db, now } = await import("./db");
const { createUserWithWorkspace, startSession } = await import("./auth");
const { installTeam } = await import("./modules/team");
const { runAgentTurn, getAgent, findOrCreateConversation } = await import("./modules/agents");
const { clearBoard, whatsNow, begin, ended } = await import("./modules/now");
const { createApp } = await import("./index");
const { as, at, heard, through } = await import("./atWork");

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
    expect(n.running[0].workers).toEqual([{ id: id(ws, "cmo"), name: cmo, avatar: getAgent(ws, id(ws, "cmo"))!.avatar, state: "working", task: "לכתוב שלושה פוסטים", tool: "search_knowledge", does: "" }]);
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

  it("whoever did not wait for it is told that it is ready, and the page they asked on gets what came of it: only them, also after a restart, for a day", async () => {
    const r = await post("he", "/api/studio/copy", { topic: "מבצע חורף", format: "post" }), work = r.headers.get("x-work")!, made = await r.json();
    expect(work).toBeTruthy();
    // The system starts again: what was in memory is gone.
    clearBoard(true);
    const mine = (await get<Now>("he", "/api/now")).done.find((d) => d.id === work)!;
    expect(mine).toMatchObject({ kind: "copy", ok: true, mine: true, path: "/api/studio/copy", title: "מבצע חורף" });
    expect(await get("he", `/api/now/${work}`)).toEqual(made);
    // Whoever works there knows that it is ready; what came of it is given to whoever asked.
    const seen = (await get<Now>("mate", "/api/now")).done.find((d) => d.id === work)!;
    expect(seen).toMatchObject({ kind: "copy", mine: false, path: "" });
    for (const who of ["mate", "it"]) expect((await fetch(`${base}/api/now/${work}`, { headers: { cookie: jar[who] } })).status).toBe(404);
    expect((await fetch(`${base}/api/now/${work}`)).status).toBe(401);
    // A day later nobody is told, and with the next piece of work it is thrown away.
    db().prepare("UPDATE works SET began_at = began_at - 25 * 36e5, ended_at = ended_at - 25 * 36e5 WHERE id = ?").run(work);
    expect((await get<Now>("he", "/api/now")).done.some((d) => d.id === work)).toBe(false);
    await post("he", "/api/studio/copy", { topic: "משהו חדש", format: "post" });
    expect(db().prepare("SELECT count(*) AS n FROM works WHERE id = ?").get(work)).toEqual({ n: 0 });
  });

  it("what a restart cut off in the middle is told as cut off, not as going on and not as done", async () => {
    hold();
    const asked = post("he", "/api/studio/copy", { topic: "מבצע חורף", format: "post" });
    await atWork();
    db().prepare("UPDATE works SET began_at = ? WHERE workspace_id = ?").run(now() - 36e5, he.ws);
    expect((await get<Now>("he", "/api/now")).running).toHaveLength(1);
    clearBoard(true);
    const n = await get<Now>("he", "/api/now");
    expect(n.running).toEqual([]);
    expect(n.done.find((d) => d.kind === "copy")).toMatchObject({ ok: false, cut: true, mine: true, path: "/api/studio/copy" });
    s.open();
    await asked;
  });

  it("what did not work says why to whoever asked, in words for people; what fails at once is told by its page alone", async () => {
    vi.useFakeTimers({ now: Date.now(), toFake: ["Date"] });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      hold();
      const asked = post("he", "/api/studio/copy", { topic: "מבצע חורף", format: "post" });
      await atWork();
      vi.setSystemTime(Date.now() + 9e3);
      s.fail = "boom";
      s.open();
      const r = await asked, said = ((await r.json()) as { error: string }).error;
      expect(r.status).toBe(500);
      const mine = (await get<Now>("he", "/api/now")).done.find((d) => d.kind === "copy")!;
      expect(mine).toMatchObject({ ok: false, error: said });
      expect(said).not.toMatch(/boom/);
      const seen = (await get<Now>("mate", "/api/now")).done.find((d) => d.kind === "copy")!;
      expect([seen.ok, seen.error]).toEqual([false, undefined]);
      expect((await fetch(`${base}/api/now/${mine.id}`, { headers: { cookie: jar.he } })).status).toBe(404);
      clearBoard();
      expect((await post("he", "/api/studio/copy", { topic: "עוד אחד", format: "post" })).status).toBe(500);
      expect((await get<Now>("he", "/api/now")).done.filter((d) => d.kind === "copy")).toEqual([]);
      expect(db().prepare("SELECT count(*) AS n FROM works").get()).toEqual({ n: 0 });
    } finally {
      quiet.mockRestore();
      vi.useRealTimers();
    }
  });

  it("a fixed task somebody runs by hand is one line on the board, leads back to it, and is not told as done when it was not", async () => {
    const cmo = id(he.ws, "cmo"), run = "/api/routines/byhand/run";
    db().prepare("INSERT INTO routines (id, workspace_id, agent_id, name, prompt, every_minutes, enabled, next_run_at, created_at) VALUES ('byhand',?,?,'רעיון ליום','סודי',1440,0,?,?)").run(he.ws, cmo, now(), now());
    hold();
    const asked = post("he", run, {});
    await atWork();
    const n = await get<Now>("he", "/api/now");
    expect(n.running).toEqual([expect.objectContaining({ kind: "routine", title: "רעיון ליום", mine: true, path: run, href: `/agents/${cmo}#routines`, who: expect.objectContaining({ id: cmo }), tool: "search_knowledge" })]);
    // The owner's fixed tasks say what they want done.
    expect((await get<Now>("mate", "/api/now")).running[0]).toMatchObject({ kind: "routine", title: "", path: "" });
    s.open();
    const r = await asked;
    expect(await r.json()).toEqual({ result: "הנה התשובה." });
    expect(await get("he", `/api/now/${r.headers.get("x-work")}`)).toEqual({ result: "הנה התשובה." });
    clearBoard();
    s.fail = "boom";
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const failed = await post("he", run, {});
    quiet.mockRestore();
    expect(failed.status).toBe(500);
    expect(((await failed.json()) as { error: string }).error).not.toMatch(/boom/);
    db().prepare("DELETE FROM routines WHERE id = 'byhand'").run();
  });

  it("a piece of work says who does each part of it, by the names they have in this business", async () => {
    for (const l of ["he", "it"] as const) {
      const { ws } = l === "he" ? he : it_, writer = id(ws, "seo");
      hold();
      const asked = post(l, "/api/blog/write", { topic: `איך שומרים על בצק ${l}` });
      await atWork();
      const [run] = (await get<Now>(l, "/api/now")).running;
      expect(run).toMatchObject({ kind: "article", who: { id: writer, name: named(ws, "seo") } });
      // Nothing here makes pictures, so nobody is said to be about to make one.
      expect(run.workers).toEqual([{ id: writer, name: named(ws, "seo"), avatar: getAgent(ws, writer)!.avatar, state: "working", does: "now.step.article", tool: "", task: "" }]);
      // The owner calls her something else: that is her name. Sent to rest, nobody is said to be at it, only what is done.
      const was = named(ws, "seo");
      db().prepare("UPDATE agents SET name = 'Maria' WHERE id = ?").run(writer);
      expect((await get<Now>(l, "/api/now")).running[0].workers[0]).toMatchObject({ id: writer, name: "Maria" });
      db().prepare("UPDATE agents SET name = ?, paused = 'plan' WHERE id = ?").run(was, writer);
      expect((await get<Now>(l, "/api/now")).running[0]).toMatchObject({ workers: [{ id: "", name: "", does: "now.step.article", state: "working" }] });
      db().prepare("UPDATE agents SET paused = '' WHERE id = ?").run(writer);
      s.open();
      await asked;
    }
  });

  it("in a talk each of the team is told by what they themselves do this moment, also when two are at it side by side", async () => {
    const ceo = id(he.ws, "ceo"), a = id(he.ws, "cmo"), b = id(he.ws, "designer"), run = begin(he.ws, { kind: "talk", by: he.user, agent: ceo });
    const seen = () => whatsNow(he.ws, { owner: true, user: he.user }).running[0], does = () => seen().workers.map((x) => [x.id, x.does, x.tool, x.state]);
    const start = (who: string) => run.event({ type: "agent_start", agentId: who, parentId: ceo, name: getAgent(he.ws, who)!.name, task: "משהו" } as LoopEvent);
    start(a), start(b);
    run.event({ type: "agent_tool", agentId: a, tool: "create_social_content" } as LoopEvent), run.event({ type: "agent_tool", agentId: b, tool: "make_picture" } as LoopEvent);
    await heard(run.hear, () => Promise.all([as(a, async () => at("studio", "picture", "page")), as(b, async () => at("picture"))]));
    expect(does()).toEqual([[a, "now.step.words", "create_social_content", "working"], [b, "now.step.picture", "make_picture", "working"]]);
    // The next tool is told by its own name again, and whoever is done is done.
    run.event({ type: "agent_tool", agentId: a, tool: "web_search" } as LoopEvent), run.event({ type: "agent_done", agentId: b, ok: true } as LoopEvent);
    expect(does()).toEqual([[a, "", "web_search", "working"], [b, "", "", "done"]]);
    // Whoever leads the talk: inside the tool they use. Without one, a request to a model is only their thinking.
    heard(run.hear, () => at("studio"));
    expect(seen().stage).toBe("office.reading");
    run.event({ type: "tool", name: "write_blog_post", input: {} } as LoopEvent);
    heard(run.hear, () => at("blog", "picture"));
    expect(seen()).toMatchObject({ who: { id: ceo }, stage: "now.step.article", tool: "write_blog_post" });
    heard(run.hear, () => through());
    expect(seen()).toMatchObject({ stage: "", tool: "write_blog_post" });
    run.end(true);
  });

  it("everything that takes a while is on it, wherever in the system it is asked for", async () => {
    const file = Buffer.from("שעות פתיחה: ראשון עד חמישי, תשע עד שש.").toString("base64");
    const asks: [string, object, Partial<Now["done"][0]>][] = [
      ["/api/brain/upload", { filename: "hours.txt", base64: file }, { kind: "doc", title: "hours.txt", href: "/brain" }],
      ["/api/studio/scripts", { topic: "טיפ לחורף", seconds: 30 }, { kind: "copy", title: "טיפ לחורף", href: "/studio/record" }],
      ["/api/gbp/reviews/draft?for=r7", { author: "רות", stars: 5, comment: "מקום נהדר" }, { kind: "copy", href: "/social#reviews" }],
    ];
    for (const [path, body, on] of asks) {
      clearBoard();
      const r = await post("he", path, body);
      expect([path, r.status, !!r.headers.get("x-work")]).toEqual([path, 200, true]);
      expect((await get<Now>("he", "/api/now")).done.find((d) => d.path === path)).toMatchObject({ ...on, ok: true });
      await r.text();
    }
  });

  it("what goes on by itself for long is told when it is over: to whoever asked, or to the owner when nobody wrote down who; staff hear nothing of the calls", async () => {
    ended(he.ws, { kind: "import", title: "dana.co.il" }, true);
    ended(he.ws, { kind: "call", title: "המוסך" }, false, "אין תשובה");
    ended(he.ws, { kind: "languages", by: mate.userId, title: "ערבית" }, true);
    const own = (await get<Now>("he", "/api/now")).done, his = (await get<Now>("mate", "/api/now")).done;
    const of = (list: Now["done"], kind: string) => list.find((d) => d.kind === kind);
    expect(of(own, "import")).toMatchObject({ ok: true, mine: true, title: "dana.co.il", href: "/site" });
    expect(of(own, "call")).toMatchObject({ ok: false, mine: true, error: "אין תשובה", href: "/settings#assistant" });
    expect(of(own, "languages")).toMatchObject({ ok: true, mine: false, href: "/site" });
    expect(of(his, "import")).toMatchObject({ ok: true, mine: false });
    expect(of(his, "call")).toBeUndefined();
    expect(of(his, "languages")).toMatchObject({ ok: true, mine: true });
    // Neither of them is on another business's board.
    expect((await get<Now>("it", "/api/now")).done).toEqual([]);
  });

  it("work with a name of its own goes on under it after a restart, for the same person, and is told also when it failed at once", async () => {
    begin(he.ws, { kind: "video", id: "video:v1", by: mate.userId, title: "סיור בסטודיו" });
    clearBoard(true);
    const again = begin(he.ws, { kind: "video", id: "video:v1", title: "סיור בסטודיו" });
    expect((await get<Now>("mate", "/api/now")).running).toEqual([expect.objectContaining({ id: "video:v1", kind: "video", mine: true })]);
    again.end(false, { error: "הקובץ פגום" });
    expect((await get<Now>("mate", "/api/now")).done).toEqual([expect.objectContaining({ id: "video:v1", ok: false, mine: true, error: "הקובץ פגום" })]);
    expect((await get<Now>("he", "/api/now")).done[0]).toMatchObject({ id: "video:v1", mine: false });
    // Thrown away in the meantime: nothing is told about it.
    begin(he.ws, { kind: "video", id: "video:v2", title: "עוד אחד" }).gone();
    expect((await get<Now>("he", "/api/now")).done.map((d) => d.id)).toEqual(["video:v1"]);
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
    expect(n.running).toEqual([expect.objectContaining({ kind: "site", href: "/site", since: t - 6e5, who: expect.objectContaining({ id: id(w, "designer") }), workers: [expect.objectContaining({ id: id(w, "designer"), name: named(w, "designer"), state: "working", does: "sitePage.stage.building" })] })]);
    // Whoever tries every button is not whoever built it.
    db().prepare("UPDATE site_pages SET stage = 'trying' WHERE id = 'p1'").run();
    expect((await get<Now>("he", "/api/now")).running[0]).toMatchObject({ who: { id: id(w, "quality") }, workers: [{ name: named(w, "quality"), does: "sitePage.stage.trying" }] });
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
    // Once the owner has looked at it the bar stops calling; whoever only works there cannot say so for them.
    const waits = async () => (await get<Now>("he", "/api/now")).waiting.some((w) => w.kind === "site"), look = (who: string, what: string) => fetch(`${base}/api/now/seen/${what}`, { method: "POST", headers: { cookie: jar[who] } }).then((r) => r.status);
    expect([await look("mate", "site/p1"), await waits()]).toEqual([403, true]);
    expect([await look("he", "nothing/p1"), await waits(), await look("he", "site/p1"), await waits()]).toEqual([200, true, 200, false]);
    db().prepare("UPDATE site_pages SET seen = 0 WHERE id = 'p1'").run();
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

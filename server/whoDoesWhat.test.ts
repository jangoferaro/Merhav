/**
 * The whole way of a piece of work, from hand to hand, as the board tells it (modules/steps.ts): run through the real
 * functions that make it, with the models and the browser played. The user, 24 Dec 2026: "who exactly works on the
 * article, who writes, what they do".
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "who-"));
process.env.OPENAI_API_KEY = "played";
const s = vi.hoisted(() => ({ polish: false, noPicture: false }));
const png = async () => (await import("sharp")).default({ create: { width: 64, height: 64, channels: 3, background: "#2f6a59" } }).png().toBuffer();
vi.mock("./writing", async (orig) => ({
  ...((await orig()) as object),
  // What the real one does: a second reader polishes it, only when there is something to polish.
  writeContent: vi.fn(async (o: { feature: string }) => {
    const { at } = await import("./atWork");
    at(o.feature);
    if (s.polish) at(`${o.feature}:edit`);
    return {
      title: "איך שומרים על בצק", excerpt: "קצר", body: "## למה\nכי.", imagePrompt: "a bowl of dough", headline: "בצק", sub: "טרי", cta: "לכתוב לנו", caption: "כל בוקר.", hashtags: ["בצק"], scenes: [{ headline: "בוקר", sub: "לשים" }], music: "calm",
      cover: { title: "שלושה דברים", sub: "על בצק" }, points: [{ title: "קמח", text: "טוב" }, { title: "מים", text: "קרים" }, { title: "זמן", text: "הרבה" }], coverImage: "a bowl of dough", end: { title: "בואו", text: "לטעום" },
    };
  }),
}));
vi.mock("./modules/studio/imagegen", async (orig) => ({
  ...((await orig()) as object),
  generateImage: vi.fn(async () => {
    if (s.noPicture) throw new Error("the picture model is down");
    return png();
  }),
}));
vi.mock("./modules/studio/render", async (orig) => ({ ...((await orig()) as object), renderPng: vi.fn(png) }));

const { openDb, setDb, db } = await import("./db");
const { createUserWithWorkspace } = await import("./auth");
const { heard } = await import("./atWork");
const { moved } = await import("./modules/steps");
const { writePost } = await import("./modules/blog");
const { makeCarousel } = await import("./modules/carousel");
const { launchPosts } = await import("./modules/launch");
const { makePiece } = await import("./modules/studio/make");
const { llm } = await import("./llm");
const { installTeam } = await import("./modules/team");
const { getAgent, runAgentTurn, toChatView } = await import("./modules/agents");
const { whatsNow } = await import("./modules/now");

setDb(openDb(":memory:"));
const ws = createUserWithWorkspace("who@example.com", "Dana", "Zx9!kwpq-Lomt", "מאפייה", "he", { verified: true }).workspaceId;
db().prepare("UPDATE workspaces SET plan = 'pro' WHERE id = ?").run(ws);

/** Every picture of the list, from the first word to the last: "writer article…, designer picture" with what is behind in brackets and what comes after dots. */
const way = async (work: () => Promise<unknown>) => {
  const seen: string[] = [];
  let list: ReturnType<typeof moved> = [];
  await heard((h) => {
    list = h.part ? [] : moved(list, h);
    const is = h.part ? `${h.part.n}/${h.part.of}` : list.map((x) => `${x.job}:${x.does.replace("now.step.", "")}${{ done: "+", failed: "!", working: "", next: "…" }[x.state]}`).join(" ");
    if (is !== seen.at(-1)) seen.push(is);
  }, work);
  return seen;
};
beforeEach(() => void (s.polish = s.noPicture = false));

describe("who does what, from hand to hand", () => {
  it("an article: written, polished only when there is something to polish, and given its picture", async () => {
    expect(await way(() => writePost(ws, "בצק ראשון"))).toEqual(["seo:article designer:picture…", "seo:article+ designer:picture"]);
    s.polish = true;
    expect(await way(() => writePost(ws, "בצק שני"))).toEqual(["seo:article designer:picture…", "seo:article+ copywriter:edit designer:picture…", "seo:article+ copywriter:edit+ designer:picture"]);
    s.polish = false;
    s.noPicture = true;
    const quiet = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await way(() => writePost(ws, "בצק שלישי"))).at(-1)).toBe("seo:article+ designer:picture!");
    quiet.mockRestore();
  });

  it("a post: the words, a new picture only when one is asked for, and the layout", async () => {
    expect(await way(() => makePiece(ws, { format: "post", topic: "בצק", picture: "new", photoIds: [], wish: "" }))).toEqual(["copywriter:words designer:picture… designer:page…", "copywriter:words+ designer:picture designer:page…", "copywriter:words+ designer:picture+ designer:page"]);
    expect(await way(() => makePiece(ws, { format: "post", topic: "בצק", picture: "none", photoIds: [], wish: "" }))).toEqual(["copywriter:words designer:page…", "copywriter:words+ designer:page"]);
  });

  it("a carousel: the words, the cover's picture, and the slides", async () => {
    expect(await way(() => makeCarousel(ws, { title: "בצק", body: "הרבה על בצק" }))).toEqual(["copywriter:words designer:picture… designer:slides…", "copywriter:words+ designer:picture designer:slides…", "copywriter:words+ designer:picture+ designer:slides"]);
  });

  it("the posts of the first week: each one from its beginning, and which of them it is", async () => {
    const week = ["א", "ב", "ג"].map((d) => ({ day: d, task: `משימה ${d}`, post: d === "ג" ? "" : `פוסט ${d}` }));
    db().prepare("INSERT INTO launch_plans (workspace_id, plan, done, created_at) VALUES (?, ?, '[]', 0)").run(ws, JSON.stringify({ week }));
    const one = ["copywriter:words designer:picture… designer:page…", "copywriter:words+ designer:picture designer:page…", "copywriter:words+ designer:picture+ designer:page"];
    expect(await way(() => launchPosts(ws))).toEqual(["1/2", ...one, "2/2", ...one]);
  });

  it("a search on the web: told while it runs, inside the answer itself, of a colleague it was handed to and of whoever was asked", async () => {
    installTeam(ws);
    const by = (key: string) => getAgent(ws, (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, key) as { id: string }).id)!;
    const seen: string[] = [], look = () => {
      const r = whatsNow(ws, { owner: true }).running[0], who = r.workers.find((x) => x.state === "working");
      seen.push(who ? `${who.name.split(" · ")[0]}: ${who.tool || who.task}` : `${r.who!.name.split(" · ")[0]}: ${r.tool || r.stage}`);
    };
    const usage = { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    const c = llm() as unknown as { beta: { messages: { stream: unknown } } }, real = c.beta.messages.stream;
    c.beta.messages.stream = (p: { model: string; tools?: { name: string }[]; messages: { content: unknown }[] }) => {
      const on: Record<string, (e: unknown) => void> = {}, web = p.tools?.some((x) => x.name === "web_search"), back = JSON.stringify(p.messages.at(-1)).includes("tool_result");
      return {
        on: (name: string, f: (e: unknown) => void) => void (on[name] = f),
        abort: () => undefined,
        finalMessage: async () => {
          look();
          const say = (content: unknown[], stop_reason: string) => ({ id: "m", type: "message", role: "assistant", model: p.model, content, stop_reason, usage });
          if (!web && !back) return say([{ type: "tool_use", id: "d1", name: "delegate_task", input: { specialist: by("research").name, task: "מה המחירים בשוק", context: "" } }], "tool_use");
          if (!web) return say([{ type: "text", text: "הנה." }], "end_turn");
          const search = { type: "server_tool_use", id: "s1", name: "web_search", input: {} };
          on.streamEvent({ type: "content_block_start", index: 0, content_block: search });
          look();
          on.text?.("מצאתי");
          look();
          return say([search, { type: "web_search_tool_result", tool_use_id: "s1", content: [] }, { type: "text", text: "מצאתי" }], "end_turn");
        },
      };
    };
    try {
      const lead = db().prepare("SELECT catalog_key AS k FROM agents WHERE id = ?").get(by("research").parent_id!) as { k: string };
      await runAgentTurn({ agent: by(lead.k), channel: "web", history: [], userText: "מה המחירים בשוק?", byOwner: true });
      const boss = by(lead.k).name.split(" · ")[0], keren = by("research").name.split(" · ")[0];
      expect(seen).toEqual([`${boss}: office.reading`, `${keren}: מה המחירים בשוק`, `${keren}: web_search`, `${keren}: web_search`, `${boss}: `]);
      seen.length = 0;
      const out = await runAgentTurn({ agent: by("research"), channel: "web", history: [], userText: "מה המחירים בשוק?", byOwner: true });
      expect(seen).toEqual([`${keren}: office.reading`, `${keren}: web_search`, `${keren}: office.writing`]);
      // The same is told of it in the talk that is opened again later.
      expect(toChatView(out.appended as never).at(-1)).toEqual({ role: "assistant", text: "מצאתי", tools: ["web_search"] });
    } finally {
      c.beta.messages.stream = real;
    }
  });
});

/**
 * 7D.13-P: the five team pieces whose release slot was held by the upgrade tests' demo fixture (copywriter,
 * social, frontdesk, seo and the CEO's weekly routine), checked against their promise (he / it).
 * Proven gaps on c3ee334 (docs/agents-audit/7d13/P/proof/promisesP-before.txt):
 *   seo        promises articles that "appear on the business page after approval" (landing, both markets)
 *              and has the blog permission, but its instructions say "return title, text and keywords":
 *              a model that follows them writes the article in the chat, no draft reaches the Blog page;
 *              they also promise "an update for the Google profile" with no tool that posts to Google.
 *   frontdesk  the team's front desk books with the calendar's tools (staff, services, combined visit,
 *              class seats, waiting list: 7D.13-D2), but its text names none of them; the eight template
 *              front desks got that text in 7D.13-D2, the team's was blocked by the demo fixture.
 * copywriter, social and the CEO's weekly routine: no gap proven in code (needs-real-model; RESULTS.md).
 * Level: code-proof + simulation (real tools, real blog drafts, real calendar; the model is scripted and
 * uses only the tools its instructions name).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
vi.mock("../writing", async (orig) => ({
  ...((await orig()) as Record<string, unknown>),
  writeContent: vi.fn(async () => ({ title: "Article", excerpt: "Excerpt", body: "## Title\nBody", imagePrompt: "" })),
}));
const { setBrain } = await import("../regression-agents/fakeSdk");
const { db } = await import("../db");
const { installTeam } = await import("../modules/team");
const { runAgentTurn, getAgent } = await import("../modules/agents");
const { latestVersion, catalogContent } = await import("../upgrades/catalog");
const { fresh, agentByKey } = await import("../upgrades/tests/setup");

type Req = { system?: string; messages: { role: string; content: unknown }[]; tools?: { name: string }[] };
const use = (name: string, input: object) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: `t${Math.random()}`, name, input }] });
const end = (text: string) => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });
const results = (req: Req) => req.messages.flatMap((m) => (Array.isArray(m.content) ? (m.content as { type: string; content?: unknown }[]) : [])).filter((b) => b.type === "tool_result").map((b) => String(b.content));
const named = (req: Req, tool: string) => (req.system ?? "").includes(tool);
const posts = (ws: string) => db().prepare("SELECT status FROM posts WHERE workspace_id = ?").all(ws) as { status: string }[];

const M = [
  { ws: "he1", topic: "תספורת לילדים בגבעתיים", other: "צבע לשיער מתולתל" },
  { ws: "it1", topic: "Taglio per bambini a Bologna", other: "Colore per capelli ricci" },
] as const;

/** A model that follows its instructions: it saves an article only through a tool its instructions name. */
async function askSeo(ws: string, topic: string) {
  let offered: string[] = [];
  setBrain((req) => {
    const r = req as Req;
    offered = (r.tools ?? []).map((t) => t.name);
    const got = results(r);
    if (!named(r, "write_blog_post")) return end(`Title: ${topic}\n\nArticle text...\n\nKeywords: ${topic}`);
    if (!got.length) return use("write_blog_post", { topic });
    return end(`done: ${got[0].slice(0, 120)}`);
  });
  const seo = getAgent(ws, agentByKey(ws, "seo")!.id)!;
  const res = await runAgentTurn({ agent: seo, channel: "web", history: [], userText: `article: ${topic}`, depth: 1 } as never);
  return { offered, text: res.text };
}

beforeEach(() => fresh());

describe.each(M)("7D.13-P seo: an article is a draft on the Blog page ($ws)", (c) => {
  it("the article it writes reaches the Blog page as a draft, once per topic; nothing is published", async () => {
    installTeam(c.ws);
    const first = await askSeo(c.ws, c.topic);
    expect(first.offered).toContain("write_blog_post");
    expect(posts(c.ws)).toEqual([{ status: "draft" }]);
    // The same topic again (the CMO, a routine, a retry): the draft already made, not a second one.
    const again = await askSeo(c.ws, c.topic);
    expect(again.text).toContain("already written");
    expect(posts(c.ws)).toHaveLength(1);
    await askSeo(c.ws, c.other);
    expect(posts(c.ws)).toEqual([{ status: "draft" }, { status: "draft" }]);
  });

  it("its promise text says what it cannot do: Google profile texts are for the owner to post", () => {
    const v = catalogContent("seo", c.ws === "he1" ? "he" : "it", latestVersion("seo"))!;
    expect(v.instructions).toContain("write_blog_post");
    expect(v.instructions).toContain("web_search");
    expect(v.instructions).toMatch(c.ws === "he1" ? /אין לך כלי שמפרסם בגוגל/ : /non hai uno strumento che pubblica su Google/);
    // No tool was added or removed by the release.
    expect(v.tools).toEqual(catalogContent("seo", c.ws === "he1" ? "he" : "it", 1)!.tools);
  });
});

describe.each(["he1", "it1"] as const)("7D.13-P team front desk: the calendar's booking tools named in its text (%s)", (ws) => {
  it("its instructions name the services list, staff, one visit for several services, seats and the waiting list", async () => {
    installTeam(ws);
    const fd = getAgent(ws, agentByKey(ws, "frontdesk")!.id)!;
    for (const t of ["check_availability", "staff", "add_services", "seats", "join_waitlist"]) expect(fd.instructions).toContain(t);
    // The same line the eight template front desks got in 7D.13-D2 (one text for one job).
    const tpl = catalogContent(ws === "he1" ? "industry.he-beauty.0" : "industry.it-beauty.0", ws === "he1" ? "he" : "it", 2)!;
    const line = fd.instructions.split("\n").at(-1)!;
    expect(tpl.instructions.endsWith(line)).toBe(true);
    // The customer chat still has the booking tools and only them (no new permission).
    expect(fd.tools).toEqual(catalogContent("frontdesk", ws === "he1" ? "he" : "it", 1)!.tools);
  });
});

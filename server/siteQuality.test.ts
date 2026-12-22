import { beforeAll, describe, expect, it, vi } from "vitest";

/** What each person of the team is handed on a turn, with a scripted model. */
const seen = vi.hoisted(() => ({ tools: [] as { name: string; run: (x: object) => Promise<string> }[] }));
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  runToolLoop: vi.fn(async (o: { tools: typeof seen.tools }) => {
    seen.tools = o.tools;
    return { appended: [], text: "ok" };
  }),
  generateStructured: vi.fn(async () => {
    throw new Error("down");
  }),
}));
const { db, openDb, setDb } = await import("./db");
const { installTeam } = await import("./modules/team");
const { runAgentTurn, getAgent } = await import("./modules/agents");
const { getSiteContent, getSiteSettings, saveSiteContent } = await import("./modules/site");
const { checkView, setInspector } = await import("./modules/siteInspect");
const { SiteContentSchema } = await import("../shared/site");
setInspector(async () => ({ faults: [{ key: "dead", what: "לקביעת תור", at: "phone", wayIn: true }], controls: 9, messages: 2, pages: 0, outside: [], shots: [] }));

beforeAll(() => {
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile, site_slug) VALUES ('he','מאפיית נחום','he','business',0,'{\"phone\":\"0525550143\"}','he'), ('it','Forno Nino','it','business',0,'{\"phone\":\"3515550143\"}','it')").run();
  installTeam("he");
  installTeam("it");
});
const turn = async (ws: string, key: string, channel = "web") => {
  const id = (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, key) as { id: string }).id;
  await runAgentTurn({ agent: getAgent(ws, id)!, channel, history: [], userText: "x", ...(channel === "web" ? { byOwner: true } : { conversationId: `c-${ws}` }) } as never);
  return seen.tools.map((t) => t.name);
};

describe.each(["he", "it"])("the quality person of the team (%s)", (ws) => {
  it("checks a page our designer laid out, and only that person has the tool; other pages: the team is as it was", async () => {
    expect(await turn(ws, "quality")).not.toContain("check_business_page");
    saveSiteContent(ws, SiteContentSchema.parse({ ...getSiteContent(ws), headline: "x", design: { layout: "sign" } }));
    expect(await turn(ws, "ceo")).not.toContain("check_business_page");
    expect(await turn(ws, "quality", "widget")).not.toContain("check_business_page"); // not for customers
    expect(await turn(ws, "quality")).toContain("check_business_page");
    const told = await seen.tools.find((t) => t.name === "check_business_page")!.run({});
    expect(told).toContain("לקביעת תור");
    expect(told).not.toMatch(/inspect\./);
    expect(checkView(ws)).toMatchObject({ result: "stop", by: ws === "he" ? "בן" : "Elisa" });
    expect(getSiteSettings(ws).enabled).toBe(false);
  });
});

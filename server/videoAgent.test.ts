import { describe, expect, it } from "vitest";
process.env.ADDONS_ON = "videoAgent,twin"; // "coming soon" in the catalog; switched on here to test them

const { openDb, setDb, db } = await import("./db");
const { ENV } = await import("./env");
const v = await import("./modules/videoAgent");
const { callFromMessages } = await import("./modules/realtime");

Object.assign(ENV, { publicUrl: "https://app.example" });
process.env.TAVUS_API_KEY = "k";
process.env.TAVUS_REPLICA_ID = "r1";
process.env.SITE_VIDEO = "on"; // the site call is off by default (the add-on is now the owner's meeting)
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','סטודיו נועה','he','business',0), ('f','חינם','he','free',0)").run();
db().prepare("INSERT INTO agents (id, workspace_id, name, role, public_token, widget_enabled, created_at) VALUES ('a','w','נועה','manager','tok-w',1,0), ('b','f','x','manager','tok-f',1,0)").run();

const sent: { url: string; body: Record<string, unknown> }[] = [];
v.setTavusFetch((async (url: string, init: { body?: string }) => {
  const body = init.body ? JSON.parse(init.body) : {};
  sent.push({ url, body });
  if (url.endsWith("/personas")) return new Response(JSON.stringify({ persona_id: "p1" }));
  if (url.endsWith("/conversations")) return new Response(JSON.stringify({ conversation_id: "c1", conversation_url: "https://tavus.daily.co/c1" }));
  return new Response("{}");
}) as unknown as typeof fetch);

describe("live video assistant", () => {
  it("is offered only with the add-on", async () => {
    expect(v.videoAgentReady("w")).toBe(true);
    expect(v.videoAgentReady("f")).toBe(false);
    await expect(v.startVideoCall("f")).rejects.toThrow();
  });

  it("answers with the business's own front desk, says it's an AI, and keeps to the minutes left", async () => {
    const call = await v.startVideoCall("w");
    expect(call.url).toBe("https://tavus.daily.co/c1");
    const persona = sent.find((s) => s.url.endsWith("/personas"))!.body as { layers: { llm: { base_url: string } } };
    expect(persona.layers.llm.base_url).toBe("https://app.example/api/voice-llm/tok-w");
    const conv = sent.find((s) => s.url.endsWith("/conversations"))!.body as { custom_greeting: string; conversational_context: string; properties: { max_call_duration: number } };
    expect(conv.custom_greeting).toContain("AI");
    expect(conv.properties.max_call_duration).toBeLessThanOrEqual(600);
    // Our LLM endpoint finds this conversation (and its history) from the context line.
    expect(callFromMessages([{ role: "system", content: conv.conversational_context }])?.conversation).toBe(`vid-${call.id}`);
    // A second call reuses the persona.
    await v.startVideoCall("w");
    expect(sent.filter((s) => s.url.endsWith("/personas"))).toHaveLength(1);
  });

  it("counts minutes until the call ends", async () => {
    const id = (db().prepare("SELECT id FROM video_calls ORDER BY started_at LIMIT 1").get() as { id: string }).id;
    db().prepare("UPDATE video_calls SET started_at = ?").run(Date.now() - 3 * 60e3 + 5000); // just under 3 minutes
    await v.endVideoCall("w", id);
    expect(sent.some((s) => s.url.endsWith("/conversations/c1/end"))).toBe(true);
    expect(v.videoMinutesThisMonth("w")).toBe(3 + 10); // the ended call, and the open one at its limit
  });
});

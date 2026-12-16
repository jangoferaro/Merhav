import { afterAll, beforeAll, describe, expect, it } from "vitest";
process.env.ADDONS_ON = "videoAgent,twin"; // "coming soon" in the catalog; switched on here to test them
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const { openDb, setDb, db } = await import("./db");
const { ENV } = await import("./env");
const v = await import("./modules/videoAgent");
const m = await import("./modules/meeting");
const { llmSecret } = await import("./modules/realtime");
const { createApp } = await import("./index");

Object.assign(ENV, { publicUrl: "https://app.example" });
process.env.TAVUS_API_KEY = "k";
process.env.TAVUS_REPLICA_ID = "r-maya";
process.env.ELEVENLABS_API_KEY = "el-key";
process.env.ELEVENLABS_VOICE_ID = "v-maya";
delete process.env.SITE_VIDEO;
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','סטודיו','he','business',0), ('f','חינם','he','free',0)").run();
db()
  .prepare("INSERT INTO agents (id, workspace_id, name, role, department, public_token, widget_enabled, created_at) VALUES ('ceo','w','מאיה · מנכ\"לית','manager','ceo','tok-ceo',0,0), ('desk','w','קבלה','agent','service','tok-desk',1,0)")
  .run();

const sent: { url: string; body: Record<string, unknown> }[] = [];
v.setTavusFetch((async (url: string, init: { body?: string }) => {
  const body = init.body ? JSON.parse(init.body) : {};
  sent.push({ url, body });
  if (url.includes("/replicas?")) return new Response(JSON.stringify({ data: [{ replica_id: "r-anna", replica_name: "Anna", thumbnail_video_url: "https://x/a.mp4", status: "completed" }, { replica_id: "r-tr", status: "training" }] }));
  if (url.endsWith("/personas")) return new Response(JSON.stringify({ persona_id: "p1" }));
  if (url.endsWith("/conversations")) return new Response(JSON.stringify({ conversation_id: "c1", conversation_url: "https://tavus.daily.co/c1" }));
  return new Response("{}");
}) as unknown as typeof fetch);

describe("meeting with the CEO", () => {
  it("the site no longer offers a video call: the add-on is the owner's meeting", () => {
    expect(v.videoAgentReady("w")).toBe(false);
    expect(m.meetingReady("w")).toBe(true);
    expect(m.meetingReady("f")).toBe(false);
  });

  it("opens a meeting with the CEO's face and address, greeting the owner by name", async () => {
    const call = await m.startMeeting("w", "טל איצחק");
    expect(call.url).toBe("https://tavus.daily.co/c1");
    const persona = sent.find((s) => s.url.endsWith("/personas"))!.body as { default_replica_id: string; layers: { llm: { base_url: string } } };
    expect(persona.default_replica_id).toBe("r-maya"); // one face for everyone
    // Our ElevenLabs voice, not Tavus' own.
    expect((persona as unknown as { layers: { tts: Record<string, string> } }).layers.tts).toMatchObject({ tts_engine: "elevenlabs", external_voice_id: "v-maya", api_key: "el-key" });
    expect(persona.layers.llm.base_url).toBe("https://app.example/api/meeting-llm/tok-ceo");
    const conv = sent.find((s) => s.url.endsWith("/conversations"))!.body as { custom_greeting: string; conversational_context: string };
    expect(conv.custom_greeting).toContain("היי טל");
    expect(m.openMeeting("w", [{ role: "system", content: conv.conversational_context }])).toBe(call.id);
    // Not another business's, and not once it ended.
    expect(m.openMeeting("f", [{ role: "system", content: conv.conversational_context }])).toBeNull();
    await m.endMeeting("w", call.id, false);
    expect(m.openMeeting("w", [{ role: "system", content: conv.conversational_context }])).toBeNull();
    expect(sent.some((s) => s.url.endsWith("/conversations/c1/end"))).toBe(true);
  });

  describe("the LLM endpoint", () => {
    let server: Server;
    let base = "";
    beforeAll(async () => {
      server = createApp().listen(0);
      await new Promise((r) => server.once("listening", r));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(() => server.close());
    const ask = (token: string, context: string, auth = llmSecret()) =>
      fetch(`${base}/api/meeting-llm/${token}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${auth}` },
        body: JSON.stringify({ stream: true, messages: [{ role: "system", content: context }, { role: "user", content: "מה קורה?" }] }),
      });

    it("answers only with our secret, for an open meeting, as the CEO", async () => {
      const call = await m.startMeeting("w", "");
      expect((await ask("tok-ceo", `Owner meeting ${call.id}.`, "wrong-secret-of-another-length")).status).toBe(401);
      expect((await ask("tok-ceo", "Owner meeting not-a-meeting.")).status).toBe(404);
      // The front desk's address can't be used to reach the owner's meeting.
      expect((await ask("tok-desk", `Owner meeting ${call.id}.`)).status).toBe(404);
    });
  });
});

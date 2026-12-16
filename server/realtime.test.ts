import { afterEach, beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { saveAgent } from "./modules/agents";
import { callFromMessages, lastUserText, llmSecret, registerCall } from "./modules/realtime";
import { createApp } from "./index";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at, plan) VALUES ('r','מספרה','he',0,'pro')").run();
const agent = saveAgent("r", { name: "נוי", role: "manager" as const, tools: [] as string[], description: "", instructions: "", rules: "", widget_enabled: true, greeting: "" });
afterEach(() => vi.unstubAllGlobals());

describe("real-time phone (ElevenLabs)", () => {
  it("reads the call id and the caller's last words from what ElevenLabs sends", () => {
    const msgs = [
      { role: "system", content: "Phone call conv_9 twilio CA123 from +972501234567." },
      { role: "assistant", content: "שלום" },
      { role: "user", content: "אפשר לקבוע תור?" },
    ];
    expect(callFromMessages(msgs)).toEqual({ conversation: "conv_9", sid: "CA123", caller: "+972501234567" });
    expect(lastUserText(msgs)).toBe("אפשר לקבוע תור?");
  });

  it("creates the voice agent once (Hebrew, μ-law, our LLM endpoint, the disclosure first) and registers calls", async () => {
    Object.assign(ENV, { publicUrl: "https://beesness.ai" });
    process.env.ELEVENLABS_API_KEY = "k";
    process.env.ELEVENLABS_VOICE_ID = "dalit";
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        const body = init.body ? JSON.parse(String(init.body)) : {};
        calls.push({ url, body });
        if (url.endsWith("/convai/secrets")) return new Response(JSON.stringify({ secret_id: "sec1" }));
        if (url.endsWith("/convai/agents/create")) return new Response(JSON.stringify({ agent_id: "ag1" }));
        if (url.endsWith("/convai/twilio/register-call")) return new Response("<Response><Connect><Stream url='wss://x'/></Connect></Response>");
        return new Response("{}");
      })
    );
    const twiml = await registerCall(agent, { sid: "CA1", from: "+972501111111", to: "+97230000000" });
    expect(twiml).toContain("<Stream");
    const create = calls.find((c) => c.url.endsWith("/agents/create"))!.body as { conversation_config: Record<string, Record<string, unknown>> };
    const cfg = create.conversation_config;
    expect(cfg.agent.language).toBe("he");
    expect(String(cfg.agent.first_message)).toContain("AI");
    expect((cfg.agent.prompt as { custom_llm: { url: string; api_key: unknown } }).custom_llm).toEqual({ url: `https://beesness.ai/api/voice-llm/${agent.public_token}`, api_key: { secret_id: "sec1" } });
    expect(cfg.tts).toMatchObject({ voice_id: "dalit", agent_output_audio_format: "ulaw_8000", model_id: "eleven_v3_conversational" });
    expect(cfg.asr).toMatchObject({ user_input_audio_format: "ulaw_8000" });
    const reg = calls.find((c) => c.url.endsWith("/register-call"))!.body;
    expect(reg).toMatchObject({ agent_id: "ag1", direction: "inbound", conversation_initiation_client_data: { dynamic_variables: { call_sid: "CA1" } } });
    // Second call: no new agent.
    await registerCall(agent, { sid: "CA2", from: "+972501111111", to: "+97230000000" });
    expect(calls.filter((c) => c.url.endsWith("/agents/create")).length).toBe(1);
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.ELEVENLABS_VOICE_ID;
  });

  describe("our LLM endpoint", () => {
    let server: Server;
    let base = "";
    beforeAll(async () => {
      server = createApp().listen(0);
      await new Promise((r) => server.once("listening", r));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(() => server.close());
    const ask = (said: string, auth = llmSecret()) =>
      fetch(`${base}/api/voice-llm/${agent.public_token}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${auth}` },
        body: JSON.stringify({ stream: true, messages: [{ role: "system", content: "Phone call CA9 from +972501111111." }, { role: "user", content: said }] }),
      });

    it("refuses requests without our secret", async () => {
      expect((await ask("היי", "wrong-secret-of-another-length")).status).toBe(401);
    });

    it("answers as an OpenAI-style stream, emergencies by a fixed rule", async () => {
      const r = await ask("יש ריח של גז בבית");
      expect(r.headers.get("content-type")).toContain("text/event-stream");
      const body = await r.text();
      expect(body).toContain("מאה ואחת"); // 101, said as a word
      expect(body).toContain('"finish_reason":"stop"');
      expect(body.trim().endsWith("data: [DONE]")).toBe(true);
    });
  });
});

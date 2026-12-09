import { describe, expect, it } from "vitest";

const { openDb, setDb, db } = await import("./db");
const v = await import("./modules/voiceClone");

process.env.ELEVENLABS_API_KEY = "test-key";
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','מספרת דנה','he','business',0), ('f','חינם','he','free',0)").run();

const calls: { url: string; method: string }[] = [];
let n = 0;
v.setVoiceCloneFetch((async (url: string, init: { method?: string }) => {
  calls.push({ url, method: init.method ?? "GET" });
  if (init.method === "DELETE") return new Response("{}");
  return new Response(JSON.stringify({ voice_id: `voice-${++n}` }));
}) as unknown as typeof fetch);

const audio = Buffer.alloc(100 * 1024, 1);

describe("the owner's own voice", () => {
  it("needs the add-on, the owner's consent and a real recording", async () => {
    await expect(v.createClone("f", { audio, mime: "audio/webm", consent: true })).rejects.toThrow();
    await expect(v.createClone("w", { audio: Buffer.alloc(1000), mime: "audio/webm", consent: true })).rejects.toThrow();
    expect(v.ownVoice("w")).toBeNull();
  });

  it("clones it, records the consent, and the business speaks in it", async () => {
    const s = await v.createClone("w", { audio, mime: "audio/webm", consent: true, userId: "u1", ip: "1.2.3.4" });
    expect(s.has).toBe(true);
    expect(v.ownVoice("w")).toBe("voice-1");
    const row = db().prepare("SELECT consent_text, user_id, ip_hash FROM voice_clones WHERE workspace_id = 'w'").get() as { consent_text: string; user_id: string; ip_hash: string };
    expect(row.consent_text).toContain("הסכים");
    expect(row.user_id).toBe("u1");
    expect(row.ip_hash).not.toContain("1.2.3.4");
    expect(calls[0]).toMatchObject({ url: "https://api.elevenlabs.io/v1/voices/add", method: "POST" });
  });

  it("replaces an old voice, and deletes it at the provider too", async () => {
    await v.createClone("w", { audio, mime: "audio/webm", consent: true });
    expect(v.ownVoice("w")).toBe("voice-2");
    expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith("/voices/voice-1"))).toBe(true);
    await v.deleteClone("w");
    expect(v.ownVoice("w")).toBeNull();
    expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith("/voices/voice-2"))).toBe(true);
  });
});

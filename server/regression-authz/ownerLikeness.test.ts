/**
 * AUTHZ-1 / AUTHZ-2: the owner's cloned voice and digital twin are created and deleted by the owner
 * only (core.ts:690-718, studio.ts:183-223, with the owner's consent), but their sibling routes that USE
 * them have no role check:
 *   - POST /api/tts (core.ts:389-418) speaks any text (<= 2500 chars) and returns the MP3. speak()
 *     (modules/tts.ts:75-78) switches to the owner's cloned voice whenever the business has one.
 *   - POST /api/twin/videos (studio.ts:208-215) renders a video of the owner's face saying any script.
 * Staff members and API keys can therefore make audio / video of the owner saying whatever they want.
 *
 * Asserts the secure behaviour (fails today): a non-owner never gets the owner's likeness.
 */
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

process.env.ADDONS_ON = "voiceClone,twin";
process.env.ELEVENLABS_API_KEY = "test-eleven-key"; // never reaches the network: fetch is stubbed below
process.env.TAVUS_API_KEY = "test-tavus-key";

const { openDb, setDb, db } = await import("../../server/db");
setDb(openDb(":memory:"));
const { ENV } = await import("../../server/env");
Object.assign(ENV, { publicUrl: "https://app.example" });
const { sha256, createApiKey } = await import("../../server/auth");
const { setTwinFetch } = await import("../../server/modules/twin");
const { createApp } = await import("../../server/index");

// Every outside call is caught here (ElevenLabs text-to-speech goes through the global fetch).
const eleven: { url: string; text: string }[] = [];
vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
  if (String(url).startsWith("https://api.elevenlabs.io/")) {
    eleven.push({ url: String(url), text: init?.body ? JSON.parse(init.body).text : "" });
    return new Response(Buffer.from("ID3-fake-mp3"), { status: 200 });
  }
  throw new Error(`unexpected network call: ${url}`);
});
const tavus: { url: string; body: Record<string, unknown> }[] = [];
setTwinFetch((async (url: string, init: { body?: string }) => {
  tavus.push({ url, body: init.body ? JSON.parse(init.body) : {} });
  return new Response(JSON.stringify({ video_id: `v${tavus.length}` }));
}) as unknown as typeof fetch);

const t0 = Date.now();
db().prepare("INSERT INTO workspaces (id, name, plan, locale, created_at) VALUES ('A','Biz A','business','he',?)").run(t0);
db().prepare("UPDATE workspaces SET trial_ends_at = NULL, primary_owner = 'owner' WHERE id = 'A'").run();
for (const [u, role] of [["owner", "owner"], ["staff", "member"]]) {
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES (?,?,?,?,?,1)").run(u, `${u}@a.test`, u, "x", t0);
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('A',?,?)").run(u, role);
}
// The owner cloned their voice and trained their twin (both owner-only, with consent).
db().prepare("INSERT INTO voice_clones (workspace_id, voice_id, consent_text, consent_at, user_id, created_at) VALUES ('A','OWNER-VOICE-ID','I agree',?, 'owner', ?)").run(t0, t0);
db().prepare("INSERT INTO twin_replicas (workspace_id, replica_id, status, created_at) VALUES ('A','OWNER-REPLICA','ready',?)").run(t0);
const sid = (u: string) => {
  const token = `tok-${u}`;
  db().prepare("INSERT INTO sessions (token_hash, user_id, workspace_id, expires_at, created_at) VALUES (?,?,?,?,?)").run(sha256(token), u, "A", t0 + 864e5, t0);
  return `sid=${token}`;
};
const staff = sid("staff");
const owner = sid("owner");
const key = createApiKey("A", "zapier", "owner").key;

let server: Server;
let port = 0;
function post(path: string, body: unknown, h: Record<string, string>): Promise<{ status: number; type: string }> {
  return new Promise((resolve, reject) => {
    const b = JSON.stringify(body);
    const req = http.request({ host: "127.0.0.1", port, method: "POST", path, headers: { "content-type": "application/json", "content-length": Buffer.byteLength(b), ...h } }, (res) => {
      res.resume();
      res.on("end", () => resolve({ status: res.statusCode ?? 0, type: String(res.headers["content-type"] ?? "") }));
    });
    req.on("error", reject);
    req.end(b);
  });
}
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => server.close());

const FAKE = "Hi, it's me. Please wire the supplier payment to the new account I sent you today.";

describe("AUTHZ-1: the owner's cloned voice", () => {
  it("staff can't make the owner's voice say arbitrary text (POST /api/tts)", async () => {
    eleven.length = 0;
    const r = await post("/api/tts", { text: FAKE }, { cookie: staff });
    const inOwnerVoice = eleven.some((c) => c.url.includes("/text-to-speech/OWNER-VOICE-ID") && c.text.includes("supplier payment"));
    // Others hear the default voice, never the owner's.
    void r;
    expect(inOwnerVoice).toBe(false);
  });
  it("nor can an API key", async () => {
    eleven.length = 0;
    const r = await post("/api/tts", { text: FAKE }, { authorization: `Bearer ${key}` });
    const inOwnerVoice = eleven.some((c) => c.url.includes("/text-to-speech/OWNER-VOICE-ID"));
    void r;
    expect(inOwnerVoice).toBe(false);
  });
});

describe("AUTHZ-2: the owner's digital twin", () => {
  it("staff can't render a video of the owner's face saying a script (POST /api/twin/videos)", async () => {
    tavus.length = 0;
    const r = await post("/api/twin/videos", { script: FAKE }, { cookie: staff });
    const rendered = tavus.some((c) => c.url.endsWith("/videos") && c.body.replica_id === "OWNER-REPLICA");
    // Today: 200, a Tavus video of OWNER-REPLICA with the staff member's script, counted on the owner's allowance.
    expect({ status: r.status, rendered }).toEqual({ status: 403, rendered: false });
  });
  it("nor can an API key", async () => {
    tavus.length = 0;
    const r = await post("/api/twin/videos", { script: FAKE }, { authorization: `Bearer ${key}` });
    expect({ status: r.status, rendered: tavus.length > 0 }).toEqual({ status: 403, rendered: false });
  });
  it("(control) the owner can", async () => {
    tavus.length = 0;
    expect((await post("/api/twin/videos", { script: FAKE }, { cookie: owner })).status).toBe(200);
  });
});

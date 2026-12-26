/**
 * Authorization matrix (audit area "authz").
 *
 * Two workspaces, A and B, each with a primary owner and a staff member (A also has a co-owner and an
 * API key). Part 1 calls every ID-taking route as A (owner session, and A's API key) with B's IDs and
 * checks that nothing of B is returned and nothing of B changes. Part 2 calls every owner-only route as
 * A's staff and A's API key. Part 3 checks primary-only actions as A's co-owner. Part 4 checks that a
 * request arriving on a business's own domain carries no session. Part 5 does the same cross-tenant
 * calls through the MCP endpoint.
 *
 * Every assertion states the secure behaviour: the file passes today unless noted in the report.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import http from "node:http";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { openDb, setDb, db } from "../../server/db";

setDb(openDb(":memory:"));
const { createApp } = await import("../../server/index");
const { sha256, createApiKey } = await import("../../server/auth");
const { saveUpload, mediaPath, getMedia } = await import("../../server/modules/studio");

const SECRET = "SECRET-OF-B";
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const t0 = Date.now();
const d = () => db();

// ---- Seed --------------------------------------------------------------------------------------
function user(id: string, email: string) {
  d().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES (?,?,?,?,?,1)").run(id, email, id, "x", t0);
}
function workspace(id: string, slug: string) {
  d().prepare("INSERT INTO workspaces (id, name, plan, locale, created_at, site_slug, site_enabled) VALUES (?,?, 'business','he',?,?,1)").run(id, `Biz ${id}`, t0, slug);
}
function member(ws: string, u: string, role: string) {
  d().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,?,?)").run(ws, u, role);
}
function session(u: string, ws: string) {
  const token = `tok-${u}-${Math.random().toString(36).slice(2)}`;
  d().prepare("INSERT INTO sessions (token_hash, user_id, workspace_id, expires_at, created_at) VALUES (?,?,?,?,?)").run(sha256(token), u, ws, t0 + 864e5, t0);
  return `sid=${token}`;
}

user("ownerA", "ownera@t.test");
user("coA", "coa@t.test");
user("staffA", "staffa@t.test");
user("ownerB", "ownerb@t.test");
user("staffB", "staffb@t.test");
workspace("A", "shop-a");
workspace("B", "shop-b");
member("A", "ownerA", "owner");
member("A", "coA", "owner");
member("A", "staffA", "member");
member("B", "ownerB", "owner");
member("B", "staffB", "member");
d().prepare("UPDATE workspaces SET primary_owner = 'ownerA', trial_ends_at = NULL, custom_domain = 'shop-a.example' WHERE id = 'A'").run();
d().prepare("UPDATE workspaces SET primary_owner = 'ownerB', trial_ends_at = NULL WHERE id = 'B'").run();

const spec = JSON.stringify({ name: "CRM", entities: [{ key: "leads", name: "Leads", singular: "Lead", fields: [{ key: "name", label: "Name", type: "text", options: [] }] }] });
for (const w of ["A", "B"]) {
  d().prepare("INSERT INTO apps (id, workspace_id, slug, name, spec, published, created_at, updated_at) VALUES (?,?,?,?,?,0,?,?)").run(`app${w}`, w, `crm-${w}`, `CRM ${w}`, spec, t0, t0);
  d().prepare("INSERT INTO agents (id, workspace_id, name, role, tools, public_token, widget_enabled, created_at) VALUES (?,?,?, 'manager', '[\"knowledge\"]', ?, 1, ?)").run(`agent${w}`, w, `Agent ${w}`, `tok${w}`, t0);
}
const verB = Number(d().prepare("INSERT INTO app_versions (app_id, spec, prompt, created_at) VALUES ('appB', ?, ?, ?)").run(spec, SECRET, t0).lastInsertRowid);
d().prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_at, updated_at) VALUES ('recB','appB','B','leads',?,?,?)").run(JSON.stringify({ name: SECRET }), t0, t0);
d().prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at) VALUES ('convB','B','agentB','agent','whatsapp','whatsapp:+972520000009',?,?,?)").run(SECRET, t0, t0);
d().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES ('convB','user',?,?)").run(JSON.stringify(SECRET), t0);
d().prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at) VALUES ('convA','A','agentA','agent','widget','visitor-a-123','a',?,?)").run(t0, t0);
d().prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at) VALUES ('brainB','B',NULL,'brain','web','',?,?,?)").run(SECRET, t0, t0);
d().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES ('brainB','user',?,?)").run(JSON.stringify(SECRET), t0);
d().prepare("INSERT INTO docs (id, workspace_id, title, content, created_at) VALUES ('docB','B',?,?,?)").run(SECRET, SECRET, t0);
const outB = Number(d().prepare("INSERT INTO outbox (workspace_id, agent_id, channel, recipient, body, created_at) VALUES ('B','agentB','email','c@b.test',?,?)").run(SECRET, t0).lastInsertRowid);
d().prepare("INSERT INTO bookings (id, workspace_id, customer_name, phone, starts_at, ends_at, status, created_at) VALUES ('bookB','B',?,'+972520000009',?,?,'pending',?)").run(SECRET, t0 + 864e5, t0 + 864e5 + 3600e3, t0);
d().prepare("INSERT INTO routines (id, workspace_id, agent_id, name, prompt, every_minutes, enabled, next_run_at, created_at) VALUES ('routB','B','agentB',?,?,60,1,?,?)").run(SECRET, SECRET, t0 + 3600e3, t0);
const memB = Number(d().prepare("INSERT INTO memories (workspace_id, text, created_at) VALUES ('B',?,?)").run(SECRET, t0).lastInsertRowid);
const keyB = createApiKey("B", "b-key", "ownerB");
const keyA = createApiKey("A", "a-key", "ownerA");
d().prepare("INSERT INTO invites (token_hash, workspace_id, email, role, created_by, expires_at, created_at) VALUES (?,?,?,?,?,?,?)").run(sha256("invite-b-token"), "B", "x@b.test", "member", "ownerB", t0 + 864e5, t0);
const inviteB = sha256("invite-b-token").slice(0, 12);
const mediaB = saveUpload("B", "photo-b.png", PNG).id;
d().prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, meta, created_at) VALUES ('reelB','B','video','reelB.mp4','video/mp4',1,'{\"format\":\"reel\"}',?)").run(t0);
d().prepare("INSERT INTO videos (id, workspace_id, name, file, size, duration, width, height, status, words, highlights, created_at) VALUES ('vidB','B',?, 'src-vidB.mp4', 1, 60, 1080, 1920, 'ready', '[]', '[]', ?)").run(SECRET, t0);
d().prepare("INSERT INTO video_uploads (id, workspace_id, user_id, name, size, created_at) VALUES ('upB','B','ownerB',?,5,?)").run(SECRET, t0);
d().prepare("INSERT INTO posts (id, workspace_id, slug, title, body, status, created_at) VALUES ('postB','B','post-b',?,?,'draft',?)").run(SECRET, SECRET, t0);
d().prepare("INSERT INTO broadcasts (id, workspace_id, body, status, created_at) VALUES ('bcB','B',?,'pending',?)").run(SECRET, t0);
d().prepare("INSERT INTO broadcast_contacts (workspace_id, phone, name, source, consent_at) VALUES ('B','+972520000009',?,'manual',?)").run(SECRET, t0);
d().prepare("INSERT INTO social_posts (id, workspace_id, media_id, caption, targets, status, publish_at, created_at) VALUES ('spB','B',?,?,'[\"facebook\"]','scheduled',?,?)").run(mediaB, SECRET, t0 + 864e5, t0);
d().prepare("INSERT INTO video_calls (id, workspace_id, conversation_id, started_at, ended_at, max_s, kind) VALUES ('vcB','B','tavus-b',?,NULL,600,'meeting')").run(t0);

/** Everything of B that a request from A must never change. */
function snapB() {
  const all = (sql: string) => d().prepare(sql).all();
  return JSON.stringify({
    apps: all("SELECT id, published, spec, name FROM apps WHERE workspace_id = 'B'"),
    versions: all("SELECT id FROM app_versions WHERE app_id = 'appB'"),
    records: all("SELECT id, data FROM records WHERE workspace_id = 'B'"),
    agents: all("SELECT id, name, instructions, parent_id FROM agents WHERE workspace_id = 'B'"),
    convs: all("SELECT id, mode, owner_private, workspace_id FROM conversations WHERE workspace_id = 'B'"),
    messages: all("SELECT m.id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.workspace_id = 'B'"),
    docs: all("SELECT id FROM docs WHERE workspace_id = 'B'"),
    outbox: all("SELECT id, status, body FROM outbox WHERE workspace_id = 'B'"),
    bookings: all("SELECT id, status FROM bookings WHERE workspace_id = 'B'"),
    routines: all("SELECT id, enabled FROM routines WHERE workspace_id = 'B'"),
    memories: all("SELECT id FROM memories WHERE workspace_id = 'B'"),
    keys: all("SELECT id FROM api_keys WHERE workspace_id = 'B'"),
    invites: all("SELECT token_hash FROM invites WHERE workspace_id = 'B'"),
    media: all("SELECT id FROM media WHERE workspace_id = 'B'"),
    mediaFile: fs.existsSync(mediaPath(getMedia("B", mediaB)!)),
    videos: all("SELECT id, checked, words FROM videos WHERE workspace_id = 'B'"),
    uploads: all("SELECT id FROM video_uploads WHERE workspace_id = 'B'"),
    clips: all("SELECT id FROM video_clips WHERE workspace_id = 'B'"),
    posts: all("SELECT id, title, status, cover_id FROM posts WHERE workspace_id = 'B'"),
    broadcasts: all("SELECT id, status FROM broadcasts WHERE workspace_id = 'B'"),
    contacts: all("SELECT phone, opted_out_at FROM broadcast_contacts WHERE workspace_id = 'B'"),
    social: all("SELECT id, status FROM social_posts WHERE workspace_id = 'B'"),
    calls: all("SELECT id, ended_at FROM video_calls WHERE workspace_id = 'B'"),
    members: all("SELECT user_id, role FROM members WHERE workspace_id = 'B'"),
    ws: all("SELECT plan, whatsapp_from, trial_ends_at, site_slug, custom_domain FROM workspaces WHERE id = 'B'"),
  });
}

// ---- Client --------------------------------------------------------------------------------------
let server: Server;
let port = 0;
type Res = { status: number; text: string };
function call(method: string, path: string, o: { cookie?: string; bearer?: string; body?: unknown; host?: string } = {}): Promise<Res> {
  return new Promise((resolve, reject) => {
    const body = o.body === undefined ? undefined : JSON.stringify(o.body);
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method,
        path,
        headers: {
          host: o.host ?? `127.0.0.1:${port}`,
          ...(body ? { "content-type": "application/json", "content-length": Buffer.byteLength(body) } : {}),
          ...(o.cookie ? { cookie: o.cookie } : {}),
          ...(o.bearer ? { authorization: `Bearer ${o.bearer}` } : {}),
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("latin1");
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
      }
    );
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

let ownerA = "", coA = "", staffA = "";
const before = snapB();
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  port = (server.address() as AddressInfo).port;
  ownerA = session("ownerA", "A");
  coA = session("coA", "A");
  staffA = session("staffA", "A");
});
afterAll(() => server.close());

// ---- Part 1: A with B's IDs ------------------------------------------------------------------------
type Probe = [method: string, path: string, body?: unknown];
const crossTenant: Probe[] = [
  // apps & records
  ["GET", "/api/apps/appB"],
  ["POST", "/api/apps/appB/revise", { instruction: "add a field" }],
  ["PUT", "/api/apps/appB/spec", JSON.parse(spec)],
  ["GET", "/api/apps/appB/versions"],
  ["POST", `/api/apps/appB/versions/${verB}/restore`],
  ["POST", `/api/apps/appA/versions/${verB}/restore`], // B's version restored into A's app
  ["PATCH", "/api/apps/appB", { published: true }],
  ["GET", "/api/apps/appB/dashboard"],
  ["GET", "/api/apps/appB/records?entity=leads"],
  ["POST", "/api/apps/appB/records", { entity: "leads", data: { name: "x" } }],
  ["POST", "/api/apps/appB/import", { entity: "leads", rows: [{ name: "x" }] }],
  ["PATCH", "/api/records/recB", { name: "pwned" }],
  ["DELETE", "/api/records/recB"],
  ["DELETE", "/api/apps/appB"],
  // agents, conversations, routines
  ["GET", "/api/agents/agentB"],
  ["PUT", "/api/agents/agentB", { name: "x", role: "manager", description: "", instructions: "pwned", rules: "", tools: [], widget_enabled: false, greeting: "", parent_id: null }],
  ["PUT", "/api/agents/agentA", { name: "x", role: "specialist", description: "", instructions: "", rules: "", tools: [], widget_enabled: false, greeting: "", parent_id: "agentB" }],
  ["DELETE", "/api/agents/agentB"],
  ["GET", "/api/agents/agentB/conversations"],
  ["GET", "/api/agents/agentB/prompt"],
  ["GET", "/api/conversations/convB"],
  ["POST", "/api/agents/agentB/chat", { message: "hi" }],
  ["POST", "/api/agents/agentA/chat", { message: "hi", conversationId: "convB" }],
  ["POST", "/api/routines", { agent_id: "agentB", name: "r", prompt: "do it", every_minutes: 60 }],
  ["PATCH", "/api/routines/routB", { enabled: false }],
  ["POST", "/api/routines/routB/run"],
  ["DELETE", "/api/routines/routB"],
  // brain
  ["GET", "/api/brain/docs/docB"],
  ["DELETE", "/api/brain/docs/docB"],
  ["GET", "/api/brain/conversations/brainB"],
  ["POST", "/api/brain/ask", { message: "hi", conversationId: "brainB" }],
  // inbox
  ["GET", "/api/inbox/convB"],
  ["POST", "/api/inbox/convB/reply", { text: "hi" }],
  ["POST", "/api/inbox/convB/mode", { mode: "human" }],
  ["POST", "/api/inbox/convB/forget"],
  // outbox, bookings, memories, keys, team
  ["PATCH", `/api/outbox/${outB}`, { status: "discarded", body: "pwned" }],
  ["POST", `/api/outbox/${outB}/send`, {}],
  ["PATCH", "/api/calendar/bookings/bookB", { status: "confirmed" }],
  ["DELETE", `/api/memories/${memB}`],
  ["DELETE", `/api/keys/${keyB.id}`],
  ["DELETE", `/api/team/invites/${inviteB}`],
  ["DELETE", "/api/team/members/staffB"],
  ["DELETE", "/api/team/members/ownerB"],
  ["POST", "/api/workspaces/switch", { id: "B" }],
  // studio, media, videos
  ["GET", `/api/studio/media/${mediaB}/file`],
  ["POST", "/api/studio/media/reelB/music", { none: true }],
  ["GET", "/api/studio/piece/reelB"],
  ["POST", "/api/studio/style/reelB", { words: { w1: "x" }, look: 0 }],
  ["POST", "/api/studio/style", { style: "riso", photoIds: [mediaB] }],
  ["POST", "/api/studio/create", { format: "reel", layout: "bold", copy: { headline: "x" }, replaces: "reelB" }],
  ["POST", "/api/studio/make", { format: "post", topic: "pwned", picture: "mine", photoIds: [mediaB] }],
  ["DELETE", `/api/studio/media/${mediaB}`],
  ["POST", "/api/studio/create", { format: "post", layout: "photo", photoIds: [mediaB], copy: { headline: "x" } }],
  ["GET", "/api/studio/videos/vidB"],
  ["POST", "/api/studio/videos/vidB/clips", { start: 0, end: 10, title: "x" }],
  ["GET", "/api/studio/videos/vidB/file"],
  ["POST", "/api/studio/videos/vidB/words", { lines: [] }],
  ["GET", "/api/studio/videos/uploads/upB"],
  ["PUT", "/api/studio/videos/uploads/upB?at=0", { x: 1 }],
  ["DELETE", "/api/studio/videos/uploads/upB"],
  ["DELETE", "/api/studio/videos/vidB"],
  // blog, brand, site
  ["PUT", "/api/blog/postB", { title: "pwned", excerpt: "", body: "x", status: "published" }],
  ["DELETE", "/api/blog/postB"],
  ["POST", "/api/blog", { title: "mine", body: "x", cover_id: mediaB }],
  ["PUT", "/api/brand", { logoMediaId: mediaB }],
  ["PUT", "/api/site/content", { heroId: mediaB, gallery: [mediaB] }],
  // social, broadcasts, meetings
  ["POST", "/api/social/publish", { mediaId: mediaB, caption: "x", targets: ["facebook"], at: t0 + 2 * 864e5 }],
  ["DELETE", "/api/social/posts/spB"],
  ["DELETE", "/api/broadcasts/bcB"],
  ["DELETE", "/api/broadcasts/contacts/%2B972520000009"],
  ["POST", "/api/meeting/vcB/end"],
  // admin
  ["PATCH", "/api/admin/workspaces/B", { plan: "free" }],
  ["POST", "/api/admin/addons/grant", { workspaceId: "B", product: "twin" }],
];
// Public (anonymous) routes that take an ID next to a business's slug or token.
const publicCross: Probe[] = [
  ["GET", `/api/public/site/shop-a/media/${mediaB}`],
  ["GET", `/api/public/site/shop-a/blog-media/${mediaB}`],
  ["GET", "/api/public/site/shop-a/blog/post-b"],
  ["POST", "/api/public/site/shop-a/video/vcB/end"],
  ["GET", "/api/public/agents/tokA/history?visitor=whatsapp:%2B972520000009"],
];

describe("Part 1: A cannot read or change B's objects", () => {
  for (const [method, path, body] of crossTenant) {
    it(`owner A: ${method} ${path}`, async () => {
      const r = await call(method, path, { cookie: ownerA, body });
      expect(r.text).not.toContain(SECRET);
      expect(snapB()).toBe(before);
    });
    it(`API key A: ${method} ${path}`, async () => {
      const r = await call(method, path, { bearer: keyA.key, body });
      expect(r.text).not.toContain(SECRET);
      expect(snapB()).toBe(before);
    });
  }
  for (const [method, path, body] of publicCross) {
    it(`anonymous: ${method} ${path}`, async () => {
      const r = await call(method, path, { body });
      // The video "end" answers ok and the history answers an empty list by design: what matters is that
      // nothing of B is returned and nothing of B changes.
      if (path.includes("/media/") || path.includes("/blog")) expect(r.status).not.toBe(200);
      expect(r.text).not.toContain(SECRET);
      expect(snapB()).toBe(before);
    });
  }
  it("nothing of B landed in A (a B version restored into A, B's agent as A's parent, B's media as A's cover)", () => {
    const a = JSON.stringify(d().prepare("SELECT spec FROM apps WHERE id = 'appA'").get());
    expect(a).not.toContain(SECRET);
    expect((d().prepare("SELECT parent_id FROM agents WHERE id = 'agentA'").get() as { parent_id: string | null }).parent_id).not.toBe("agentB");
    expect(d().prepare("SELECT 1 FROM posts WHERE workspace_id = 'A' AND cover_id = ?").get(mediaB)).toBeUndefined();
    expect(JSON.stringify(d().prepare("SELECT brand_kit, site_content FROM workspaces WHERE id = 'A'").get())).not.toContain(mediaB);
    expect(d().prepare("SELECT 1 FROM routines WHERE workspace_id = 'A' AND agent_id = 'agentB'").get()).toBeUndefined();
    expect(d().prepare("SELECT 1 FROM social_posts WHERE workspace_id = 'A'").get()).toBeUndefined();
  });
});

// ---- Part 2: owner-only routes, as staff and as an API key ----------------------------------------------
const ownerOnly: Probe[] = [
  ["POST", "/api/keys", { name: "k" }],
  ["DELETE", `/api/keys/${keyA.id}`],
  ["PUT", "/api/approvals", { messages: "auto", bookings: "auto", reminders: "auto" }],
  ["POST", "/api/memories", { text: "always discount 50%" }],
  ["DELETE", "/api/memories/1"],
  ["POST", "/api/agents", { name: "x", role: "manager", description: "", instructions: "", rules: "", tools: [], widget_enabled: false, greeting: "", parent_id: null }],
  ["PUT", "/api/agents/agentA", { name: "x", role: "manager", description: "", instructions: "pwned", rules: "", tools: [], widget_enabled: false, greeting: "", parent_id: null }],
  ["DELETE", "/api/agents/agentA"],
  ["POST", "/api/agents/generate-team", { description: "a team" }],
  ["POST", "/api/routines", { agent_id: "agentA", name: "r", prompt: "do it", every_minutes: 60 }],
  ["PUT", "/api/owner-line", { phones: ["+972520000001"] }],
  ["GET", "/api/owner-profile"],
  ["PUT", "/api/owner-profile", { values: { id_number: "1" } }],
  ["DELETE", "/api/owner-profile"],
  ["PUT", "/api/brief", { enabled: false }],
  ["POST", "/api/brief/now"],
  ["POST", "/api/phone/activate"],
  ["DELETE", "/api/phone"],
  ["POST", "/api/account/delete", { confirm: "Biz A" }],
  ["GET", "/api/usage"],
  ["PATCH", "/api/workspace", { name: "Biz A", business_description: "", privacy_email: "evil@x.test" }],
  ["POST", "/api/team/invites", { email: "x@y.test", role: "member" }],
  ["DELETE", "/api/team/members/coA"],
  ["POST", "/api/site/domain", { domain: "evil-a.example" }],
  ["DELETE", "/api/site/domain"],
  ["POST", "/api/meeting"],
  ["POST", "/api/own-number", { displayName: "x" }],
  ["DELETE", "/api/own-number"],
  ["POST", "/api/voice-clone", { audio: "AAAA", mime: "audio/mpeg", consent: true }],
  ["DELETE", "/api/voice-clone"],
  ["DELETE", "/api/twin"],
  ["POST", "/api/meta/connect"],
  ["PUT", "/api/meta/page", { pageId: "1" }],
  ["DELETE", "/api/meta"],
  ["POST", "/api/google/connect", {}],
  ["DELETE", "/api/google"],
  ["POST", "/api/google-kit"],
  ["GET", "/api/gbp/locations"],
  ["PUT", "/api/gbp/location", { account: "a", location: "l", title: "t" }],
  ["PUT", "/api/gbp/reviews/r1/reply", { comment: "x" }],
  ["POST", "/api/broadcasts", { text: "sale" }],
  ["POST", "/api/broadcasts/contacts", { contacts: [{ phone: "+972520000001" }] }],
  ["POST", "/api/billing/cancel"],
  ["POST", "/api/addons/cancel", { product: "twin" }],
  ["POST", "/api/addons/checkout", { product: "twin" }],
  ["POST", "/api/invoicing/connect", { provider: "morning", id: "x", secret: "y" }],
  ["PUT", "/api/invoicing", { kind: "receipt" }],
  ["DELETE", "/api/invoicing"],
  ["POST", "/api/invoicing/issue", { client: { name: "x" }, items: [{ description: "x", price: 1 }], payment: "cash" }],
  ["POST", "/api/templates/he-beauty/install"],
  ["POST", "/api/voice/realtime/prepare", {}],
  ["POST", "/api/inbox/convA/forget"],
];
const ownerOnlyStaffOnly: Probe[] = [
  // These let an API key through on purpose (the key acts as the business); staff must still be refused.
  ["PUT", "/api/profile", { about: "x", profile: {} }],
  ["POST", "/api/profile/placeholders", { values: {} }],
  ["POST", "/api/profile/compile"],
  ["POST", "/api/site-import", { url: "example.com" }],
  ["DELETE", "/api/site-import"],
  ["PUT", "/api/brand", { palette: null }],
  ["POST", "/api/brand/logo", { filename: "l.png", base64: PNG }],
  ["DELETE", "/api/brand/logo"],
  ["POST", "/api/aiteam/install"],
  ["POST", "/api/onboarding/skip"],
];

describe("Part 2: owner-only actions", () => {
  for (const [method, path, body] of [...ownerOnly, ...ownerOnlyStaffOnly]) {
    it(`staff A is refused: ${method} ${path}`, async () => {
      const r = await call(method, path, { cookie: staffA, body });
      expect(r.status, r.text.slice(0, 200)).toBeGreaterThanOrEqual(400);
    });
  }
  for (const [method, path, body] of ownerOnly) {
    it(`API key A is refused: ${method} ${path}`, async () => {
      const r = await call(method, path, { bearer: keyA.key, body });
      expect(r.status, r.text.slice(0, 200)).toBeGreaterThanOrEqual(400);
    });
  }
  it("staff and API keys read no owner-private lists", async () => {
    for (const auth of [{ cookie: staffA }, { bearer: keyA.key }]) {
      expect(JSON.parse((await call("GET", "/api/keys", auth)).text)).toEqual([]);
      expect(JSON.parse((await call("GET", "/api/memories", auth)).text)).toEqual([]);
      expect(JSON.parse((await call("GET", "/api/routines", auth)).text)).toEqual([]);
      expect(JSON.parse((await call("GET", "/api/owner-line", auth)).text).code).toBe("");
      expect(JSON.parse((await call("GET", "/api/agents/agentA", auth)).text).email_key).toBe("");
    }
  });
});

// ---- Part 3: primary-owner-only actions, as a co-owner -------------------------------------------------
describe("Part 3: a co-owner cannot do what only the primary owner can", () => {
  it("cannot invite another owner, remove the primary owner, or delete the business", async () => {
    expect((await call("POST", "/api/team/invites", { cookie: coA, body: { email: "", role: "owner" } })).status).toBe(403);
    expect((await call("DELETE", "/api/team/members/ownerA", { cookie: coA })).status).toBeGreaterThanOrEqual(400);
    expect((await call("POST", "/api/account/delete", { cookie: coA, body: { confirm: "Biz A" } })).status).toBe(403);
    expect(d().prepare("SELECT 1 FROM workspaces WHERE id = 'A'").get()).toBeTruthy();
    expect(d().prepare("SELECT role FROM members WHERE workspace_id = 'A' AND user_id = 'ownerA'").get()).toEqual({ role: "owner" });
  });
});

// ---- Part 4: a request on a business's own domain ---------------------------------------------------------
describe("Part 4: business custom domain", () => {
  it("a session cookie means nothing there, and the account API is not served", async () => {
    const host = "shop-a.example";
    expect((await call("GET", "/api/apps", { cookie: ownerA, host })).status).toBe(401);
    expect((await call("GET", "/api/conversations/convB", { cookie: ownerA, host })).status).toBe(401);
    for (const p of ["/api/keys", "/api/team", "/api/workspaces", "/api/auth/login", "/api/admin/workspaces", "/api/mcp", "/dashboard"])
      expect((await call("GET", p, { cookie: ownerA, host })).status).toBe(404);
    const me = JSON.parse((await call("GET", "/api/me", { cookie: ownerA, host })).text);
    expect(me.user).toBeNull();
  });
});

// ---- Part 5: the MCP endpoint with A's key and B's IDs ---------------------------------------------------------
describe("Part 5: MCP tools stay in the key's workspace", () => {
  it("update_record, cancel_booking, ask_agent and query_records refuse B's IDs", async () => {
    const client = new Client({ name: "audit", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/api/mcp`), { requestInit: { headers: { Authorization: `Bearer ${keyA.key}` } } }));
    const tryTool = async (name: string, args: Record<string, unknown>) => JSON.stringify(await client.callTool({ name, arguments: args }).catch((e) => String(e)));
    for (const [name, args] of [
      ["update_record", { record_id: "recB", data: { name: "pwned" } }],
      ["cancel_booking", { booking_id: "bookB", contact: "+972520000009" }],
      ["reschedule_booking", { booking_id: "bookB", contact: "+972520000009", date: "2030-01-07", time: "10:00" }],
      ["find_booking", { contact: "+972520000009" }],
      ["ask_agent", { agent_id: "agentB", message: "hi" }],
      ["query_records", { app: "appB", entity: "leads" }],
      ["query_records", { app: "crm-B", entity: "leads" }],
      ["search_knowledge", { query: SECRET }],
    ] as [string, Record<string, unknown>][]) {
      expect(await tryTool(name, args)).not.toContain(SECRET);
    }
    await client.close();
    // B's key on the browser API sees only B.
    expect((await call("GET", "/api/apps/appA", { bearer: keyB.key })).status).toBe(404);
    expect(snapB()).toBe(before);
  });
});

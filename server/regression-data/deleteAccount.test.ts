/**
 * PoC (data): deleting a business (POST /api/account/delete -> server/modules/deleteAccount.ts).
 *
 * Part 1 seeds one row in EVERY table that has a workspace_id column (found from the live schema, so new
 * tables are covered automatically), plus the rows tied to the business without a workspace_id column,
 * plus its files in DATA_DIR, then deletes the business through the real route and asserts nothing is
 * left. Part 2: what Paddle charges every month, the plan and the add-on, must be cancelled when the business is deleted.
 * Assertions describe the SECURE behaviour.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

// Paddle configured (the Italian market pays through it), before any server module reads ENV.
process.env.PUBLIC_URL = "https://it.example";
Object.assign(process.env, { PADDLE_API_KEY: "pdl_sdbx_apikey_dummy", PADDLE_CLIENT_TOKEN: "test_x", PADDLE_WEBHOOK_SECRET: "s" });

const { db, openDb, setDb } = await import("../../server/db");
setDb(openDb(":memory:"));
const { ENV } = await import("../../server/env");
const { createUserWithWorkspace } = await import("../../server/auth");
const { createApp } = await import("../../server/index");

const calls: { url: string; method: string }[] = [];
let server: Server;
let base = "";
let ws = "";
let other = "";
const LINE = "+390212345678"; // the business's own WhatsApp sender
const CLIP = "a".repeat(32);

function call(p: string, body?: unknown, cookie = ""): Promise<{ status: number; json: unknown; setCookie: string[] }> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const r = http.request(base + p, { method: data ? "POST" : "GET", headers: { "content-type": "application/json", cookie, ...(data ? { "content-length": Buffer.byteLength(data) } : {}) } }, (res) => {
      let t = "";
      res.on("data", (x) => (t += x));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, json: t ? JSON.parse(t) : null, setCookie: (res.headers["set-cookie"] as string[]) ?? [] }));
    });
    r.on("error", reject);
    if (data) r.write(data);
    r.end();
  });
}

const tables = () => (db().prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
const cols = (t: string) => db().prepare(`PRAGMA table_info("${t}")`).all() as { name: string; type: string; notnull: number; dflt_value: unknown; pk: number }[];
const wsTables = () => tables().filter((t) => cols(t).some((c) => c.name === "workspace_id"));

/** One row in every table with a workspace_id, every NOT NULL column filled. */
function seedEverything(id: string) {
  const d = db();
  d.exec("PRAGMA foreign_keys = OFF");
  for (const t of wsTables()) {
    const cs = cols(t);
    // A column limited by CHECK (col IN ('a', ...)) gets its first allowed value (7D.14 product_decisions.state).
    const sql = (d.prepare("SELECT sql FROM sqlite_master WHERE name = ?").get(t) as { sql: string } | undefined)?.sql ?? "";
    const allowed = (c: string) => sql.match(new RegExp(`CHECK \\(\\s*"?${c}"?\\s+IN\\s*\\(\\s*'([^']*)'`))?.[1];
    const names: string[] = [];
    const vals: unknown[] = [];
    for (const c of cs) {
      if (c.name === "workspace_id") (names.push(c.name), vals.push(id));
      else if (c.pk && /INT/i.test(c.type) && cs.filter((x) => x.pk).length === 1) continue; // rowid alias
      else if (allowed(c.name) !== undefined) (names.push(c.name), vals.push(allowed(c.name)));
      else if (c.pk || (c.notnull && c.dflt_value === null)) (names.push(c.name), vals.push(/INT|REAL/i.test(c.type) ? (c.pk ? Math.floor(Math.random() * 1e9) : 1) : `${id}-${t}-${c.name}`));
      else if (!c.type) (names.push(c.name), vals.push(`${id}-${t}-${c.name}`)); // fts5 columns
    }
    d.prepare(`INSERT INTO "${t}" (${names.map((n) => `"${n}"`).join(",")}) VALUES (${names.map(() => "?").join(",")})`).run(...(vals as never[]));
  }
  d.exec("PRAGMA foreign_keys = ON");
}

beforeAll(async () => {
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? "GET" });
    return new Response('{"data":{}}', { status: 200, headers: { "content-type": "application/json" } });
  });
  const a = createUserWithWorkspace("owner@del.test", "Owner", "sunset-garden-42", "Bottega", "it", { verified: true });
  ws = a.workspaceId;
  other = createUserWithWorkspace("other@del.test", "Other", "orange-river-77", "Altro", "it", { verified: true }).workspaceId;
  seedEverything(ws);
  seedEverything(other);
  const d = db();
  d.prepare("UPDATE workspaces SET whatsapp_from = ?, plan = 'pro' WHERE id = ?").run(LINE, ws);
  d.prepare("UPDATE subscriptions SET provider = 'paddle', ext_id = 'sub_plan1', status = 'active' WHERE workspace_id = ?").run(ws);
  d.prepare("UPDATE addon_subscriptions SET provider = 'paddle', ext_id = 'sub_addon1', status = 'canceled' WHERE workspace_id = ?").run(ws);
  // The seed writes 1 into every number: each business's correction belongs to a message of its own.
  d.prepare("UPDATE corrections SET outbox_id = (SELECT id FROM outbox WHERE outbox.workspace_id = corrections.workspace_id)").run();
  // Rows tied to the business that have no workspace_id column.
  const conv = `${ws}-conversations-id`;
  d.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, 'user', 'private customer message', 1)").run(conv);
  d.prepare("INSERT INTO app_versions (app_id, spec, created_at) VALUES (?, '{}', 1)").run(`${ws}-apps-id`);
  d.prepare("INSERT INTO conversation_records (conversation_id, record_id) VALUES (?, ?)").run(conv, `${ws}-records-id`);
  d.prepare("INSERT INTO broadcast_sends (broadcast_id, phone, sid, sent_at) VALUES (?, '+393331234567', 'SM', 1)").run(`${ws}-broadcasts-id`);
  // A reply waiting on the business's OWN WhatsApp line for a customer (channels.ts templateText).
  d.prepare("INSERT INTO wa_pending (contact, line, body, media, created_at) VALUES ('+393331234567', ?, '…the rest of the reply', '', ?)").run(LINE, Date.now());
  d.prepare("INSERT INTO wa_inbound (contact, line, at) VALUES ('+393331234567', ?, ?)").run(LINE, Date.now());
  // Files.
  fs.mkdirSync(path.join(ENV.dataDir, "media", ws), { recursive: true });
  fs.writeFileSync(path.join(ENV.dataDir, "media", ws, "photo.jpg"), "x");
  fs.mkdirSync(path.join(ENV.dataDir, "voice"), { recursive: true });
  fs.writeFileSync(path.join(ENV.dataDir, "voice", `${CLIP}.mp3`), "x");
  d.prepare("UPDATE voice_clips SET id = ? WHERE workspace_id = ?").run(CLIP, ws);

  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const login = await call("/api/auth/login", { email: "owner@del.test", password: "sunset-garden-42" });
  const cookie = login.setCookie.map((c) => c.split(";")[0]).join("; ");
  const del = await call("/api/account/delete", { confirm: "Bottega" }, cookie);
  expect(del.status).toBe(200);
});
afterAll(() => {
  server?.close();
  vi.unstubAllGlobals();
});

describe("delete a business: every trace goes", () => {
  it("[D0] no row with its workspace_id remains in any table (and the other business is untouched)", () => {
    const left = wsTables().filter((t) => (db().prepare(`SELECT count(*) AS n FROM "${t}" WHERE workspace_id = ?`).get(ws) as { n: number }).n > 0);
    expect(left).toEqual([]);
    const otherMissing = wsTables().filter((t) => t !== "sessions" && t !== "members" && (db().prepare(`SELECT count(*) AS n FROM "${t}" WHERE workspace_id = ?`).get(other) as { n: number }).n === 0);
    expect(otherMissing).toEqual([]);
  });

  it("[D0] child rows without a workspace_id column go with it", () => {
    const n = (sql: string, ...p: string[]) => (db().prepare(sql).get(...p) as { n: number }).n;
    expect({
      messages: n("SELECT count(*) AS n FROM messages WHERE conversation_id = ?", `${ws}-conversations-id`),
      app_versions: n("SELECT count(*) AS n FROM app_versions WHERE app_id = ?", `${ws}-apps-id`),
      broadcast_sends: n("SELECT count(*) AS n FROM broadcast_sends WHERE broadcast_id = ?", `${ws}-broadcasts-id`),
    }).toEqual({ messages: 0, app_versions: 0, broadcast_sends: 0 });
  });

  it("[D0] its files in DATA_DIR are gone", () => {
    expect(fs.existsSync(path.join(ENV.dataDir, "media", ws))).toBe(false);
    expect(fs.existsSync(path.join(ENV.dataDir, "voice", `${CLIP}.mp3`))).toBe(false);
  });

  it("[D2] customer data on the business's own WhatsApp line (pending replies, contacts, record links) is gone", () => {
    const n = (sql: string, ...p: string[]) => (db().prepare(sql).get(...p) as { n: number }).n;
    expect({
      wa_pending: n("SELECT count(*) AS n FROM wa_pending WHERE line = ?", LINE),
      wa_inbound: n("SELECT count(*) AS n FROM wa_inbound WHERE line = ?", LINE),
      conversation_records: n("SELECT count(*) AS n FROM conversation_records WHERE conversation_id = ?", `${ws}-conversations-id`),
    }).toEqual({ wa_pending: 0, wa_inbound: 0, conversation_records: 0 });
  });

  it("[D1] the plan and the add-on are cancelled at Paddle, so the deleted business is not charged again", () => {
    const cancelled = calls.filter((c) => c.method === "POST" && c.url.endsWith("/cancel")).map((c) => c.url);
    expect(cancelled.sort()).toEqual(["sub_addon1", "sub_plan1"].map((id) => `https://sandbox-api.paddle.com/subscriptions/${id}/cancel`));
  });
});

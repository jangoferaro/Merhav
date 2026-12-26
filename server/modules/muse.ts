import type { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { brandFor } from "../../shared/brand";
import { createApiKey, limitedKey } from "../auth";
import { db, logActivity, newId, now } from "../db";
import { ENV } from "../env";
import { UserError } from "../errors";
import { workspaceLocale } from "../locale";
import { ourOwn } from "./atelier/store";
import { getPost, publicMediaUrl } from "./social";
import { getMedia } from "./studio";

/**
 * Muse, the personal agent of Meta, puts up what our team prepared. The owner approves a post here and hands it over;
 * Muse reads it with a key of its own, asks its user once more, publishes, and tells us. The key opens nothing but the
 * posts the owner handed over: no customers, no messages, no profile.
 */

/** MUSE: "own" the platform owner's own business only; "on" everybody, and the home page tells about it. Only in Hebrew: Muse is not known to be open to our Italian businesses. */
export const museOpen = () => process.env.MUSE === "on" && ENV.market !== "it";
export const museOn = (ws: string) => workspaceLocale(ws) === "he" && (museOpen() || (process.env.MUSE === "own" && ourOwn(ws)));

// ---- The connection ---------------------------------------------------------------------------------------------------

type KeyRow = { id: string; created_at: number; used_at: number };
const keyRow = (ws: string) => db().prepare("SELECT id, created_at, used_at FROM api_keys WHERE workspace_id = ? AND scope = 'posts' ORDER BY created_at DESC LIMIT 1").get(ws) as KeyRow | undefined;
export const museAddress = () => `${ENV.publicUrl}/api/muse`;

/** "waiting": the owner has the key and Muse has not come with it yet. "connected" only once Muse really came. */
export function museStatus(ws: string) {
  const k = museOn(ws) ? keyRow(ws) : undefined;
  return { on: museOn(ws), state: !k ? ("none" as const) : k.used_at ? ("connected" as const) : ("waiting" as const), seen: k?.used_at ?? 0, address: museAddress() };
}
/** A new key takes the place of the one before: there is one Muse to a business. It is shown once. */
export function museConnect(ws: string, userId: string) {
  if (!museOn(ws)) throw new UserError("err.notFound", {}, 404);
  museDisconnect(ws);
  return { ...museStatus(ws), key: createApiKey(ws, "Muse", userId, "posts").key, state: "waiting" as const };
}
export const museDisconnect = (ws: string) => void db().prepare("DELETE FROM api_keys WHERE workspace_id = ? AND scope = 'posts'").run(ws);

// ---- What the owner hands over ---------------------------------------------------------------------------------------

/** The owner's own press: this picture with these words, not before `at`. */
export function handOver(ws: string, x: { mediaId: string; caption: string; at?: number }) {
  if (!museOn(ws)) throw new UserError("err.notFound", {}, 404);
  if (!getMedia(ws, x.mediaId)) throw new UserError("err.notFound", {}, 404);
  const id = newId(), at = x.at && x.at > now() ? x.at : now();
  db().prepare("INSERT INTO social_posts (id, workspace_id, media_id, caption, targets, status, publish_at, results, created_at) VALUES (?,?,?,?,'[\"muse\"]','ready',?,'{}',?)").run(id, ws, x.mediaId, x.caption.slice(0, 2200), at, now());
  return getPost(ws, id)!;
}

type Ready = { id: string; media_id: string; caption: string; publish_at: number; kind: string };
const ready = (ws: string, id = "") =>
  db().prepare("SELECT p.id, p.media_id, p.caption, p.publish_at, m.kind FROM social_posts p JOIN media m ON m.id = p.media_id AND m.workspace_id = p.workspace_id WHERE p.workspace_id = ? AND p.status = 'ready' AND (? = '' OR p.id = ?) ORDER BY p.publish_at LIMIT 20").all(ws, id, id) as Ready[];
const shown = (p: Ready) => ({ id: p.id, caption: p.caption, media_type: p.kind === "video" ? "video" : "image", publish_after: new Date(p.publish_at).toISOString() });
export const readyPosts = (ws: string) => ready(ws).map(shown);
/** With an address the picture can be taken from for a day. */
export async function readyPost(ws: string, id: string) {
  const p = ready(ws, id)[0];
  return p ? { ...shown(p), media_url: await publicMediaUrl(ws, p.media_id) } : null;
}

const OUTCOME = {
  published: z.boolean().describe("true only when the post is really up; false when it could not be published"),
  where: z.enum(["facebook", "instagram", "other"]).optional().describe("Where it was published"),
  link: z.string().max(500).optional().describe("The address of the published post"),
  reason: z.string().max(300).optional().describe("When it was not published: why, in one short sentence"),
};
const Outcome = z.object(OUTCOME);
/** An address is kept only when it leads to where a post can be. */
const postLink = (s = "") => {
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !u.username && !u.port && /(^|\.)(facebook\.com|instagram\.com|fb\.watch|threads\.net|threads\.com)$/.test(u.hostname) ? u.href : "";
  } catch {
    return "";
  }
};
/** What became of a post that was handed over. Said twice, it counts once. */
export function outcome(ws: string, id: string, x: z.infer<typeof Outcome>, by: "muse" | "owner" = "muse") {
  const link = postLink(x.link);
  const result = x.published ? { ok: true, by, ...(x.where && { where: x.where }), ...(link && { link }) } : { ok: false, by, error: x.reason?.trim() || "Muse" };
  const done = db().prepare("UPDATE social_posts SET status = ?, results = ?, publish_at = ? WHERE id = ? AND workspace_id = ? AND status = 'ready'").run(x.published ? "published" : "failed", JSON.stringify({ muse: result }), now(), id, ws).changes;
  if (done) logActivity(ws, "social", `${x.published ? "✓" : "!"} Muse`, { id });
  const p = getPost(ws, id);
  return p?.targets.includes("muse" as never) ? { id, status: p.status } : null;
}

// ---- Muse at the door ------------------------------------------------------------------------------------------------

/** Whose Muse this is. Null: no key, a key that was taken back, or a business this is closed for. */
export function museKey(req: Request) {
  const k = limitedKey(req, "posts");
  if (!k || !museOn(k.workspaceId)) return null;
  db().prepare("UPDATE api_keys SET used_at = ? WHERE id = ?").run(now(), k.id);
  return k.workspaceId;
}

/** What Muse reads when it is asked to connect: plain facts, and what each address does. */
export const museManual = () => `# ${brandFor(ENV.market).nameEn}: posts that are ready to publish

A business owner's team at ${brandFor(ENV.market).nameEn} prepares posts. This connector gives the posts the owner has already approved: the text, a link to the picture or video, and the time after which it may go up. It gives nothing else about the business.

## Authentication
Send the header "Authorization: Bearer <key>" with every request. The owner has the key and can take it back at any time. Store it in secure credential storage; it does not belong in a chat message or in an address.

## MCP
Streamable HTTP, POST ${museAddress()}/mcp
- list_ready_posts (read)
- get_ready_post (read): one post with a link to its media
- report_post (write): tells what became of a post

## REST
- GET ${museAddress()}/posts (read): { "posts": [{ "id", "caption", "media_type", "publish_after" }] }
- GET ${museAddress()}/posts/{id} (read): the same, with "media_url". The link works for 24 hours.
- POST ${museAddress()}/posts/{id}/result (write), JSON: { "published": true, "where": "facebook" | "instagram" | "other", "link": "https://..." } or { "published": false, "reason": "..." }

## Use
Publishing happens on the owner's own accounts, outside this connector. The owner expects to see each post and confirm it before it goes up, and not before "publish_after". After publishing, report the result once, so the owner sees it and the post is not offered again.
Limit: 60 requests a minute. 401: the key is missing or was taken back. 404: the post is not waiting any more.
`;

function serverFor(ws: string) {
  const server = new McpServer({ name: `${brandFor(ENV.market).nameEn} posts`, version: "1.0.0" });
  const text = (x: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(x) }] });
  const gone = { content: [{ type: "text" as const, text: "This post is not waiting to be published." }], isError: true };
  server.registerTool("list_ready_posts", { title: "Posts ready to publish", description: "Lists the posts the business owner has approved for publishing and that are not up yet: id, caption, media type, and the time after which each may go up.", annotations: { readOnlyHint: true } }, async () => text({ posts: readyPosts(ws) }));
  server.registerTool("get_ready_post", { title: "One ready post", description: "Returns one approved post with its caption and a link to its picture or video. The link works for 24 hours.", inputSchema: { id: z.string().max(60) }, annotations: { readOnlyHint: true } }, async ({ id }) => {
    const p = await readyPost(ws, id);
    return p ? text(p) : gone;
  });
  server.registerTool("report_post", { title: "Report the result", description: "Records what became of a ready post: published (where, and its link) or not published (why). It does not publish anything. The post is then not offered again.", inputSchema: { id: z.string().max(60), ...OUTCOME }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true } }, async ({ id, ...x }) => {
    const r = outcome(ws, id, x);
    return r ? text(r) : gone;
  });
  return server;
}

export async function museMcp(ws: string, req: Request, res: Response) {
  const server = serverFor(ws), transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => (transport.close(), server.close()));
  await server.connect(transport);
  await transport.handleRequest(req as unknown as Parameters<typeof transport.handleRequest>[0], res, req.body);
}
export const parseOutcome = (x: unknown) => Outcome.parse(x);

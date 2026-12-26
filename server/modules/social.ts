import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db, newId, now, logActivity } from "../db";
import { ENV } from "../env";
import { seal, unseal } from "./google";
import { getMedia, mediaPath } from "./studio";

/**
 * Publishing studio content to the business's own channels:
 *  - Instagram (a Business/Creator account linked to a Facebook Page) and the Facebook Page, through
 *    Meta's Graph API (META_APP_ID / META_APP_SECRET; the owner connects once with Facebook Login);
 *  - Google Business Profile posts (through the Google connector, with the "business.manage" consent).
 * Posts go out now or at a scheduled time (the scheduler publishes due posts). Meta and Google fetch the
 * picture from a short-lived public link to it.
 */
const GRAPH = () => `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || "v23.0"}`;
export const metaReady = () => Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET);
export const META_SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "instagram_basic", "instagram_content_publish", "business_management"];

type MetaRow = { workspace_id: string; page_id: string; page_name: string; page_token: string; ig_id: string; ig_username: string; pages: string; error: string };
const metaRow = (ws: string) => db().prepare("SELECT * FROM meta_accounts WHERE workspace_id = ?").get(ws) as MetaRow | undefined;

export function metaStatus(ws: string) {
  const r = metaRow(ws);
  const pages = r ? (JSON.parse(unseal(r.pages)) as { id: string; name: string; ig_username: string }[]).map((p) => ({ id: p.id, name: p.name, igUsername: p.ig_username })) : [];
  return { available: metaReady(), connected: !!r, pageId: r?.page_id ?? "", pageName: r?.page_name ?? "", igUsername: r?.ig_username ?? "", pages, error: r?.error ?? "" };
}

/** Where this business can publish right now, so the team suggests content only for what it has. */
export async function publishingChannels(ws: string) {
  const m = metaStatus(ws);
  const { gbpChosen } = await import("./gbp");
  return { instagram: m.igUsername, facebook: m.pageName, google: gbpChosen(ws)?.title ?? "" };
}

/** The same, as a line for the team's instructions. */
/** Asked once: where they advertise today, and help to open what they want (step by step, nothing to set up alone). */
function channelsQuestion(ws: string) {
  const r = db().prepare("SELECT owner_channels FROM workspaces WHERE id = ?").get(ws) as { owner_channels: string } | undefined;
  const help =
    "To open one, you do the work and they only tap. First the account itself, in one short message: two or three name options, " +
    "a ready bio (Instagram allows 150 characters), and how to open it in two or three short steps; send the profile picture with send_profile_picture in the same turn. " +
    "Speak as yourself: don't credit a teammate the owner hasn't met. " +
    "Content comes after, and little of it: one sample at most (a carousel or a post, in the brand, about what the business really does), then ask before making more. " +
    "Never send a batch of posts nobody asked for. ";
  if (r?.owner_channels)
    return `What the owner told you about their channels: "${r.owner_channels}". If they want to open one they don't have yet, help. ${help}`;
  return (
    "You don't know yet where the owner advertises. When it fits naturally (not in the middle of a task), ask once, in one short line: " +
    "do they have Instagram, Facebook, TikTok or a Google profile, and would they like help opening one. Save the answer with save_owner_channels. " +
    help
  );
}

export async function channelsPrompt(ws: string) {
  const c = await publishingChannels(ws);
  const has = (v: string) => (v ? `yes (${v})` : "no");
  return (
    `Where this business publishes today: Instagram ${has(c.instagram && "@" + c.instagram)}, Facebook page ${has(c.facebook)}, Google Business Profile ${has(c.google)}. ` +
    "Suggest content only for places it has. Without Instagram, don't push Instagram: offer what brings customers to a small business anyway - " +
    "an update on its Google profile (if connected), a picture or short video for the owner's WhatsApp Status (make it, then send_to_my_whatsapp so they forward it in one tap), " +
    "and a message to the customer list. " +
    channelsQuestion(ws) +
    (c.google ? "" : "It has no Google profile, which is how most local customers find a business: offer once, when it fits, to prepare the Google kit (google_kit) so opening one takes the owner a few minutes.")
  );
}

async function graph<T>(pathOrUrl: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(pathOrUrl.startsWith("http") ? pathOrUrl : `${GRAPH()}${pathOrUrl}`, { ...init, signal: AbortSignal.timeout(60_000) });
  const j = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok || (j as { error?: unknown }).error) throw new Error(`Meta: ${(j as { error?: { message?: string } }).error?.message ?? res.status}`);
  return j;
}

export function metaAuthUrl(ws: string, userId: string, redirectUri: string) {
  const state = crypto.randomBytes(18).toString("base64url");
  db().prepare("DELETE FROM google_oauth_state WHERE created_at < ?").run(now() - 15 * 60e3);
  db().prepare("INSERT INTO google_oauth_state (state, workspace_id, user_id, created_at) VALUES (?,?,?,?)").run(`meta:${state}`, ws, userId, now());
  const q = new URLSearchParams({ client_id: process.env.META_APP_ID!, redirect_uri: redirectUri, state, response_type: "code", scope: META_SCOPES.join(",") });
  return `https://www.facebook.com/${process.env.META_GRAPH_VERSION || "v23.0"}/dialog/oauth?${q}`;
}

type PageInfo = { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username?: string } };

/** End of Facebook Login: long-lived token, the Pages the owner manages and their Instagram accounts. */
export async function metaFinish(state: string, code: string, userId: string, redirectUri: string) {
  const s = db().prepare("SELECT * FROM google_oauth_state WHERE state = ?").get(`meta:${state}`) as { workspace_id: string; user_id: string; created_at: number } | undefined;
  db().prepare("DELETE FROM google_oauth_state WHERE state = ?").run(`meta:${state}`);
  if (!s || s.user_id !== userId || s.created_at < now() - 15 * 60e3) throw new Error("meta: bad state");
  const app = { client_id: process.env.META_APP_ID!, client_secret: process.env.META_APP_SECRET! };
  const short = await graph<{ access_token: string }>(`/oauth/access_token?${new URLSearchParams({ ...app, redirect_uri: redirectUri, code })}`);
  const long = await graph<{ access_token: string }>(`/oauth/access_token?${new URLSearchParams({ ...app, grant_type: "fb_exchange_token", fb_exchange_token: short.access_token })}`);
  // Page tokens obtained with a long-lived user token do not expire.
  const pages = await graph<{ data: PageInfo[] }>(`/me/accounts?${new URLSearchParams({ fields: "id,name,access_token,instagram_business_account{id,username}", access_token: long.access_token, limit: "50" })}`);
  if (!pages.data.length) throw new Error("meta: no pages");
  const list = pages.data.map((p) => ({ id: p.id, name: p.name, token: p.access_token, ig_id: p.instagram_business_account?.id ?? "", ig_username: p.instagram_business_account?.username ?? "" }));
  const first = list.find((p) => p.ig_id) ?? list[0];
  db()
    .prepare(
      `INSERT INTO meta_accounts (workspace_id, page_id, page_name, page_token, ig_id, ig_username, pages, error, created_at) VALUES (?,?,?,?,?,?,?,'',?)
       ON CONFLICT(workspace_id) DO UPDATE SET page_id = excluded.page_id, page_name = excluded.page_name, page_token = excluded.page_token,
         ig_id = excluded.ig_id, ig_username = excluded.ig_username, pages = excluded.pages, error = ''`
    )
    .run(s.workspace_id, first.id, first.name, seal(first.token), first.ig_id, first.ig_username, seal(JSON.stringify(list)), now());
  logActivity(s.workspace_id, "social", `Meta: ${first.name}${first.ig_username ? ` / @${first.ig_username}` : ""}`, {});
  return s.workspace_id;
}

export function metaChoosePage(ws: string, pageId: string) {
  const r = metaRow(ws);
  if (!r) return metaStatus(ws);
  const list = JSON.parse(unseal(r.pages)) as { id: string; name: string; token: string; ig_id: string; ig_username: string }[];
  const p = list.find((x) => x.id === pageId);
  if (p) db().prepare("UPDATE meta_accounts SET page_id = ?, page_name = ?, page_token = ?, ig_id = ?, ig_username = ? WHERE workspace_id = ?").run(p.id, p.name, seal(p.token), p.ig_id, p.ig_username, ws);
  return metaStatus(ws);
}

export function metaDisconnect(ws: string) {
  db().prepare("DELETE FROM meta_accounts WHERE workspace_id = ?").run(ws);
}

// ---- A public link to a picture, for Meta and Google to fetch ------------------------------

/** A link that works for a day, to one media file; Instagram needs JPEG, so images get a JPEG copy. */
export async function publicMediaUrl(ws: string, mediaId: string) {
  const m = getMedia(ws, mediaId);
  if (!m) throw new Error("media not found");
  let file = mediaPath(m);
  let mime = m.mime;
  if (m.mime === "image/png" || m.mime === "image/webp") {
    const jpg = file.replace(/\.(png|webp)$/, ".share.jpg");
    if (!fs.existsSync(jpg)) {
      const { toJpeg } = await import("./studio/video");
      await toJpeg(file, jpg);
    }
    file = jpg;
    mime = "image/jpeg";
  }
  const token = crypto.randomBytes(18).toString("base64url");
  db().prepare("DELETE FROM public_media WHERE expires_at < ?").run(now());
  db().prepare("INSERT INTO public_media (token, workspace_id, file, mime, expires_at) VALUES (?,?,?,?,?)").run(token, ws, file, mime, now() + 864e5);
  return `${ENV.publicUrl}/api/public/share/${token}${mime === "video/mp4" ? ".mp4" : ".jpg"}`;
}

export function sharedFile(token: string) {
  const r = db().prepare("SELECT file, mime FROM public_media WHERE token = ? AND expires_at > ?").get(token, now()) as { file: string; mime: string } | undefined;
  return r && fs.existsSync(r.file) ? r : null;
}

// ---- Publishing -----------------------------------------------------------------------------

export type Target = "instagram" | "facebook" | "google";
type PostRow = { id: string; workspace_id: string; media_id: string; caption: string; targets: string; status: string; publish_at: number; results: string };

async function waitForContainer(id: string, token: string) {
  for (let i = 0; i < 30; i++) {
    const s = await graph<{ status_code?: string }>(`/${id}?${new URLSearchParams({ fields: "status_code", access_token: token })}`);
    if (s.status_code === "FINISHED") return;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error(`Instagram: ${s.status_code}`);
    await new Promise((r) => setTimeout(r, 4000));
  }
  throw new Error("Instagram: still processing");
}

async function toInstagram(ws: string, mediaId: string, caption: string) {
  const r = metaRow(ws);
  if (!r?.ig_id) throw new Error("Instagram not connected");
  const token = unseal(r.page_token);
  const m = getMedia(ws, mediaId)!;
  const url = await publicMediaUrl(ws, mediaId);
  const video = m.mime === "video/mp4";
  const body = new URLSearchParams({ caption, access_token: token, ...(video ? { media_type: "REELS", video_url: url } : { image_url: url }) });
  const c = await graph<{ id: string }>(`/${r.ig_id}/media`, { method: "POST", body });
  await waitForContainer(c.id, token);
  const p = await graph<{ id: string }>(`/${r.ig_id}/media_publish`, { method: "POST", body: new URLSearchParams({ creation_id: c.id, access_token: token }) });
  return p.id;
}

async function toFacebook(ws: string, mediaId: string, caption: string) {
  const r = metaRow(ws);
  if (!r) throw new Error("Facebook not connected");
  const token = unseal(r.page_token);
  const m = getMedia(ws, mediaId)!;
  const url = await publicMediaUrl(ws, mediaId);
  const video = m.mime === "video/mp4";
  const p = await graph<{ id?: string; post_id?: string }>(`/${r.page_id}/${video ? "videos" : "photos"}`, {
    method: "POST",
    body: new URLSearchParams(video ? { file_url: url, description: caption, access_token: token } : { url, caption, access_token: token }),
  });
  return p.post_id ?? p.id ?? "";
}

async function publishOne(ws: string, target: Target, mediaId: string, caption: string) {
  if (target === "instagram") return toInstagram(ws, mediaId, caption);
  if (target === "facebook") return toFacebook(ws, mediaId, caption);
  const { gbpPost } = await import("./gbp");
  return gbpPost(ws, mediaId, caption);
}

/** Publishes now, or schedules for later. Returns the post with each channel's result. */
export async function publish(ws: string, input: { mediaId: string; caption: string; targets: Target[]; at?: number }) {
  if (!getMedia(ws, input.mediaId)) throw new Error("media not found");
  const id = newId();
  const later = input.at && input.at > now() + 60e3;
  db()
    .prepare("INSERT INTO social_posts (id, workspace_id, media_id, caption, targets, status, publish_at, results, created_at) VALUES (?,?,?,?,?,?,?,'{}',?)")
    .run(id, ws, input.mediaId, input.caption.slice(0, 2200), JSON.stringify(input.targets), later ? "scheduled" : "publishing", later ? input.at! : now(), now());
  if (!later) await runPost(id);
  return getPost(ws, id);
}

async function runPost(id: string) {
  const p = db().prepare("SELECT * FROM social_posts WHERE id = ?").get(id) as PostRow | undefined;
  if (!p) return;
  db().prepare("UPDATE social_posts SET status = 'publishing' WHERE id = ?").run(id);
  const results: Record<string, { ok: boolean; id?: string; error?: string }> = {};
  for (const t of JSON.parse(p.targets) as Target[]) {
    try {
      results[t] = { ok: true, id: await publishOne(p.workspace_id, t, p.media_id, p.caption) };
    } catch (e) {
      results[t] = { ok: false, error: (e as Error).message.slice(0, 300) };
    }
  }
  const ok = Object.values(results).every((r) => r.ok);
  db().prepare("UPDATE social_posts SET status = ?, results = ? WHERE id = ?").run(ok ? "published" : "failed", JSON.stringify(results), id);
  logActivity(p.workspace_id, "social", `${ok ? "✓" : "!"} ${Object.keys(results).join(", ")}`, { id });
}

export function getPost(ws: string, id: string) {
  const p = db().prepare("SELECT * FROM social_posts WHERE id = ? AND workspace_id = ?").get(id, ws) as PostRow | undefined;
  return p ? { ...p, targets: JSON.parse(p.targets) as Target[], results: JSON.parse(p.results) } : null;
}

export function listPosts(ws: string) {
  return (db().prepare("SELECT * FROM social_posts WHERE workspace_id = ? ORDER BY publish_at DESC LIMIT 50").all(ws) as PostRow[]).map((p) => ({
    ...p,
    targets: JSON.parse(p.targets) as Target[],
    results: JSON.parse(p.results),
  }));
}

export function cancelPost(ws: string, id: string) {
  db().prepare("DELETE FROM social_posts WHERE id = ? AND workspace_id = ? AND status IN ('scheduled','ready')").run(id, ws);
}

/** Scheduler: publish what is due. */
export async function dueSocial() {
  const due = db().prepare("SELECT id FROM social_posts WHERE status = 'scheduled' AND publish_at <= ? LIMIT 5").all(now()) as { id: string }[];
  for (const d of due) await runPost(d.id);
}

export const socialStatus = (ws: string) => ({ meta: metaStatus(ws) });
void path;

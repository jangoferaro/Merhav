import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { db, now, newId, logActivity } from "../db";
import { ENV } from "../env";
import { UserError } from "../errors";
import { workspaceLocale, wsText } from "../locale";
import { assertAddon, hasAddon } from "./addons";
import { ended } from "./now";
import { notifyOwner } from "./ownerline";
import { usageCycle, workspacePlan } from "../plans";
import { generateStructured } from "../llm";
import { givenLine } from "./given";

/**
 * The digital twin (the "twin" add-on, Tavus): the owner records about two minutes of themselves once,
 * starting with Tavus's consent statement, and Tavus trains a replica (a few hours). From then on the
 * owner writes, or lets the system draft, a short script, and gets a video of themselves saying it,
 * for reels and stories. Each video is AI-generated and the page says to label it so when posting.
 * The training video is kept only until training ends.
 */

let fetchImpl: typeof fetch = (...args) => fetch(...args);
export function setTwinFetch(f: typeof fetch) {
  fetchImpl = f;
}

const API = "https://tavusapi.com/v2";
const MIN_BYTES = 2 * 1024 * 1024;
export const MAX_TRAINING_BYTES = 400 * 1024 * 1024;
const POLL_REPLICA = 10 * 60e3;

export const twinReady = () => Boolean(process.env.TAVUS_API_KEY && ENV.publicUrl);
const dir = () => path.join(ENV.dataDir, "twin");

async function tavus<T>(p: string, body?: unknown, method?: string): Promise<T> {
  const res = await fetchImpl(`${API}${p}`, {
    method: method ?? (body ? "POST" : "GET"),
    headers: { "x-api-key": process.env.TAVUS_API_KEY!, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { message?: string; error?: string };
  if (!res.ok) throw new Error(`Tavus ${res.status}: ${data.message ?? data.error ?? ""}`.trim());
  return data;
}

type Replica = { workspace_id: string; replica_id: string; status: string; error: string; file_token: string; checked_at: number; created_at: number };
type Video = { id: string; workspace_id: string; video_id: string; script: string; status: string; url: string; created_at: number };

function replica(ws: string) {
  return (db().prepare("SELECT * FROM twin_replicas WHERE workspace_id = ?").get(ws) as Replica | undefined) ?? null;
}

export function videosThisMonth(ws: string, at = now()) {
  const { start } = usageCycle(ws, at);
  return (db().prepare("SELECT COUNT(*) AS n FROM twin_videos WHERE workspace_id = ? AND created_at >= ? AND status != 'error'").get(ws, start) as { n: number }).n;
}

export function twinStatus(ws: string) {
  const a = workspacePlan(ws).addons.twin;
  const r = replica(ws);
  return {
    active: a.active,
    ready: twinReady(),
    replica: r ? { status: r.status, error: r.error, since: r.created_at } : null,
    left: a.active ? Math.max(0, a.quota - videosThisMonth(ws)) : 0,
    quota: a.quota,
    videos: db().prepare("SELECT id, script, status, url, created_at FROM twin_videos WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 20").all(ws),
  };
}

/** The training video, served to Tavus under an unguessable address until training ends. */
export function trainingFile(token: string) {
  if (!/^[a-f0-9]{48}$/.test(token)) return null;
  // Only a training video of a twin that still exists (a deleted business's file is never served).
  if (!db().prepare("SELECT 1 FROM twin_replicas WHERE file_token = ?").get(token)) return null;
  const f = path.join(dir(), `${token}.mp4`);
  return fs.existsSync(f) ? f : null;
}

function dropTraining(token: string) {
  if (token) fs.rmSync(path.join(dir(), `${token}.mp4`), { force: true });
}

/** The owner's recording (consent statement first): starts training their replica. */
export async function startTraining(ws: string, video: Buffer, consent: boolean) {
  assertAddon(ws, "twin");
  if (!twinReady()) throw new UserError("twin.err.notReady", undefined, 503);
  if (!consent) throw new UserError("twin.err.consent");
  if (video.length < MIN_BYTES) throw new UserError("twin.err.short");
  if (video.length > MAX_TRAINING_BYTES) throw new UserError("twin.err.long");
  const old = replica(ws);
  if (old?.status === "training") throw new UserError("twin.err.busy", undefined, 409);
  const token = crypto.randomBytes(24).toString("hex");
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(path.join(dir(), `${token}.mp4`), video);
  const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string };
  let created: { replica_id: string };
  try {
    created = await tavus<{ replica_id: string }>("/replicas", { replica_name: `${w.name}`.slice(0, 60), train_video_url: `${ENV.publicUrl}/api/public/twin-training/${token}` });
  } catch (e) {
    dropTraining(token);
    console.error("twin train:", (e as Error).message);
    throw new UserError("twin.err.failed", undefined, 502);
  }
  if (old?.replica_id) await tavus(`/replicas/${encodeURIComponent(old.replica_id)}`, undefined, "DELETE").catch(() => null);
  db()
    .prepare(
      `INSERT INTO twin_replicas (workspace_id, replica_id, status, error, file_token, checked_at, created_at) VALUES (?,?, 'training', '', ?, ?, ?)
       ON CONFLICT(workspace_id) DO UPDATE SET replica_id = excluded.replica_id, status = 'training', error = '', file_token = excluded.file_token, checked_at = excluded.checked_at, created_at = excluded.created_at`
    )
    .run(ws, created.replica_id, token, now(), now());
  logActivity(ws, "video", wsText(ws, "twin.activity.training"), {});
  return twinStatus(ws);
}

/** The system drafts a short script for a reel; the owner edits it. */
export async function suggestTwinScript(ws: string, topic: string) {
  assertAddon(ws, "twin");
  const w = db().prepare("SELECT name, business_description FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string };
  const out = await generateStructured({
    workspaceId: ws,
    feature: "twin-script",
    schema: z.object({ script: z.string() }),
    system:
      "You write what a small-business owner says to camera in a 20 to 40 second vertical video (reel/story): first person, spoken, warm and specific, one idea, " +
      "a hook in the first sentence, a simple ask at the end. No hashtags, no emojis, no stage directions, no invented prices, discounts or dates. 50 to 90 words. Language: " +
      (workspaceLocale(ws) === "it" ? "Italian." : "Hebrew."),
    prompt: `Business: ${w.name}\nAbout: ${w.business_description.slice(0, 1500)}${givenLine(ws)}\n\nTopic: ${topic || "(choose something useful for this business's customers)"}`,
  });
  return out.script.trim();
}

/** A new video of the owner saying the script. */
export async function makeTwinVideo(ws: string, script: string) {
  assertAddon(ws, "twin");
  const r = replica(ws);
  if (!r || r.status !== "ready") throw new UserError("twin.err.noReplica");
  const text = script.trim();
  if (text.length < 10 || text.length > 1500) throw new UserError("err.invalidInput");
  if (twinStatus(ws).left <= 0) throw new UserError("twin.err.noAllowance");
  const v = await tavus<{ video_id: string }>("/videos", { replica_id: r.replica_id, script: text, video_name: `${ws.slice(0, 8)}-${Date.now()}` });
  const id = newId();
  db().prepare("INSERT INTO twin_videos (id, workspace_id, video_id, script, status, url, created_at) VALUES (?,?,?,?, 'generating', '', ?)").run(id, ws, v.video_id, text, now());
  return twinStatus(ws);
}

/** Follows training and video rendering. Runs from the scheduler. */
export async function dueTwin(at = now()) {
  const training = db().prepare("SELECT * FROM twin_replicas WHERE status = 'training' AND checked_at <= ?").all(at - POLL_REPLICA) as Replica[];
  for (const r of training) {
    db().prepare("UPDATE twin_replicas SET checked_at = ? WHERE workspace_id = ?").run(at, r.workspace_id);
    const s = await tavus<{ status?: string; training_progress?: string; error_message?: string }>(`/replicas/${encodeURIComponent(r.replica_id)}`).catch(() => null);
    if (s?.status === "completed" || s?.status === "ready") {
      db().prepare("UPDATE twin_replicas SET status = 'ready', file_token = '' WHERE workspace_id = ?").run(r.workspace_id);
      dropTraining(r.file_token);
      logActivity(r.workspace_id, "video", wsText(r.workspace_id, "twin.activity.ready"), {});
      ended(r.workspace_id, { kind: "training" }, true);
      void notifyOwner(r.workspace_id, wsText(r.workspace_id, "twin.owner.ready"));
    } else if (s?.status === "error" || s?.status === "failed") {
      db().prepare("UPDATE twin_replicas SET status = 'error', error = ?, file_token = '' WHERE workspace_id = ?").run((s.error_message ?? "").slice(0, 300), r.workspace_id);
      dropTraining(r.file_token);
      ended(r.workspace_id, { kind: "training" }, false);
      void notifyOwner(r.workspace_id, wsText(r.workspace_id, "twin.owner.failed"));
    }
  }
  const rendering = db().prepare("SELECT * FROM twin_videos WHERE status = 'generating' ORDER BY created_at LIMIT 20").all() as Video[];
  for (const v of rendering) {
    if (!hasAddon(v.workspace_id, "twin")) continue;
    const s = await tavus<{ status?: string; download_url?: string; hosted_url?: string; stream_url?: string }>(`/videos/${encodeURIComponent(v.video_id)}`).catch(() => null);
    if (s?.status === "ready") {
      db().prepare("UPDATE twin_videos SET status = 'ready', url = ? WHERE id = ?").run(s.download_url || s.hosted_url || s.stream_url || "", v.id);
      ended(v.workspace_id, { kind: "twin", title: v.script }, true);
      void notifyOwner(v.workspace_id, wsText(v.workspace_id, "twin.owner.video"));
    } else if (s?.status === "error" || s?.status === "deleted") {
      db().prepare("UPDATE twin_videos SET status = 'error' WHERE id = ?").run(v.id);
      ended(v.workspace_id, { kind: "twin", title: v.script }, false);
    }
  }
}

/** Deletes the owner's replica, here and at Tavus. */
export async function deleteTwin(ws: string) {
  const r = replica(ws);
  if (!r) return twinStatus(ws);
  if (twinReady()) await tavus(`/replicas/${encodeURIComponent(r.replica_id)}`, undefined, "DELETE").catch((e) => console.error("twin delete:", (e as Error).message));
  dropTraining(r.file_token);
  db().prepare("DELETE FROM twin_replicas WHERE workspace_id = ?").run(ws);
  logActivity(ws, "video", wsText(ws, "twin.activity.deleted"), {});
  return twinStatus(ws);
}

/** The owner's own replica, once trained (the video assistant can use the owner's face too). */
export function ownReplica(ws: string) {
  const r = replica(ws);
  return r?.status === "ready" && hasAddon(ws, "twin") ? r.replica_id : null;
}

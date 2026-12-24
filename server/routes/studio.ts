import express, { Router } from "express";
import { z } from "zod";
import { rateLimit, requireAuth } from "../auth";
import { db } from "../db";
import { changeMusic, createImageFromScratch, deleteMedia, getMedia, listMedia, mediaPath, saveUpload, writeCopy, type MediaRow } from "../modules/studio";
import { composed, correctPiece, makePiece } from "../modules/studio/make";
import { hasBrandKit } from "../modules/brandkit";
import { FORMATS } from "../../shared/studio";
import { assertMedia, mediaThisMonth, workspacePlan } from "../plans";
import { imageGenReady } from "../modules/studio/imagegen";
import { h, isOwnerUser, long, ws } from "./util";
import { tr } from "../locale";

export const studio = Router();
studio.use("/studio", requireAuth);

studio.get(
  "/studio",
  h((req, res) => res.json({ media: listMedia(ws(req)), used: mediaThisMonth(ws(req)), limit: workspacePlan(ws(req)).limits.media, imageGen: imageGenReady(), branded: hasBrandKit(ws(req)) }))
);

/** A piece as the screens get it: without where its file is kept. */
const shown = ({ file: _f, workspace_id: _w, ...m }: MediaRow) => ({ ...m, meta: JSON.parse(m.meta) as Record<string, unknown> });

studio.post(
  "/studio/uploads",
  h((req, res) => {
    const { filename, base64 } = z.object({ filename: z.string().min(1).max(300), base64: z.string().min(1) }).parse(req.body);
    const { file: _f, workspace_id: _w, ...m } = saveUpload(ws(req), filename, base64);
    res.json(m);
  })
);

const Format = z.enum(FORMATS);

/** One press: the words, a new picture when one is wanted, and the piece (modules/studio/make.ts). */
const AskSchema = z.object({
  format: Format,
  topic: z.string().trim().min(2, "studio.needTopic").max(2000),
  picture: z.enum(["mine", "new", "none"]).default("none"),
  photoIds: z.array(z.string().max(64)).max(5).default([]),
  wish: z.string().max(2000).optional(),
});
studio.post(
  "/studio/make",
  long("post", async (req, res, seen) => {
    const { piece, without } = await makePiece(ws(req), AskSchema.parse(req.body), seen.stage);
    res.json({ piece: shown(piece), without });
  }, (sent) => ({ kind: sent.format === "reel" ? "clips" : "post", title: sent.topic }), (made: { piece: { id: string } }) => made.piece.id)
);

/** One piece with what it was made of, to correct its words, its picture or its look. */
studio.get(
  "/studio/piece/:id",
  h((req, res) => {
    const m = getMedia(ws(req), req.params.id);
    if (!m || m.kind === "upload") return res.status(404).json({ error: tr(req, "err.notFound") });
    res.json(shown(m));
  })
);

studio.post(
  "/studio/generate",
  long("image", async (req, res) => {
    const { prompt, aspect } = z.object({ prompt: z.string().min(3).max(2000), aspect: z.enum(["square", "portrait", "landscape"]) }).parse(req.body);
    const { file: _f, workspace_id: _w, ...m } = await createImageFromScratch(ws(req), prompt, aspect);
    res.json({ ...m, meta: JSON.parse(m.meta) });
  }, (sent) => ({ title: sent.prompt }), (m: { id: string }) => m.id)
);

studio.post(
  "/studio/copy",
  long("copy", async (req, res) => {
    const { topic, format } = z.object({ topic: z.string().min(2).max(2000), format: Format }).parse(req.body);
    res.json(await writeCopy(ws(req), topic, format));
  }, (sent) => ({ title: sent.topic }))
);

const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/).optional();
const CreateSchema = z.object({
  format: Format,
  layout: z.enum(["photo", "split", "bold", "ad"]),
  color: Hex,
  accent: Hex,
  title: z.string().max(120).optional(),
  photoIds: z.array(z.string().max(64)).max(5).default([]),
  // Wider than what the screen lets a person write: the writer's own words come back here too, and are held to no length.
  copy: z.object({
    setup: z.string().max(200).optional(),
    headline: z.string().trim().min(1, "studio.needHeadline").max(300),
    sub: z.string().max(600).default(""),
    cta: z.string().max(200).default(""),
    caption: z.string().max(5000).default(""),
    hashtags: z.array(z.string().max(60)).max(30).default([]),
    scenes: z.array(z.object({ headline: z.string().max(300), sub: z.string().max(600).default("") })).max(5).default([]),
    music: z.string().max(400).optional(),
  }),
  music: z.boolean().optional(),
  /** The piece this one corrects. */
  replaces: z.string().max(64).optional(),
});

studio.post(
  "/studio/create",
  long("post", async (req, res) => {
    const { copy, replaces, ...x } = CreateSchema.parse(req.body), parts = { ...x, words: { ...copy, scenes: copy.scenes.filter((s) => s.headline.trim()) } };
    res.json(shown(await (replaces ? correctPiece(ws(req), replaces, parts) : composed(ws(req), parts))));
  }, (sent) => ({ kind: sent.format === "reel" ? "clips" : "post", title: sent.copy?.headline }), (m: { id: string }) => m.id)
);

studio.get(
  "/studio/media/:id/file",
  h((req, res) => {
    const m = getMedia(ws(req), req.params.id);
    if (!m) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.setHeader("Content-Type", m.mime);
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.query.download) {
      const ext = m.file.split(".").pop();
      res.setHeader("Content-Disposition", `attachment; filename="${m.id}.${ext}"; filename*=UTF-8''${encodeURIComponent(`${m.title || m.id}.${ext}`)}`);
    }
    res.sendFile(mediaPath(m));
  })
);

/** Other music under a generated video: a new brief in the owner's words, or none at all. */
studio.post(
  "/studio/media/:id/music",
  long("music", async (req, res) => {
    const body = z.object({ brief: z.string().max(400).optional(), none: z.boolean().optional() }).parse(req.body ?? {});
    const { file: _f, workspace_id: _w, ...m } = await changeMusic(ws(req), req.params.id, body);
    res.json({ ...m, meta: JSON.parse(m.meta) });
  }, (sent) => ({ title: sent.brief }), (m: { id: string }) => m.id)
);

studio.delete(
  "/studio/media/:id",
  h((req, res) => {
    deleteMedia(ws(req), req.params.id);
    res.json({ ok: true });
  })
);

// ---- From a phone video to Reels (modules/studio/clips.ts) ----------------------------------

studio.get(
  "/studio/videos",
  h(async (req, res) => {
    const c = await import("../modules/studio/clips");
    res.json({ ready: c.clipsReady(), videos: c.listVideos(ws(req)) });
  })
);

/** The raw video file as the request body (Content-Type video/*), the name in X-File-Name. */
studio.post(
  "/studio/videos",
  h(async (req, res) => {
    const c = await import("../modules/studio/clips");
    if (!c.clipsReady()) return res.status(503).json({ error: tr(req, "video.failed") });
    if (!/^video\//.test(String(req.headers["content-type"] ?? ""))) return res.status(400).json({ error: tr(req, "video.unreadable") });
    if (Number(req.headers["content-length"] ?? 0) > c.MAX_BYTES) return res.status(413).json({ error: tr(req, "video.tooBig") });
    // Each upload is transcribed (paid) and kept on disk: only within the plan, a few a day, and a
    // bounded library per business.
    assertMedia(ws(req));
    if (!rateLimit(`video-upload:${ws(req)}`, Number(process.env.VIDEO_UPLOADS_PER_DAY) || 15, 864e5)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    const stored = db().prepare("SELECT coalesce(sum(size),0) AS b FROM videos WHERE workspace_id = ?").get(ws(req)) as { b: number };
    if (stored.b > (Number(process.env.VIDEO_STORAGE_GB) || 5) * 1024 ** 3) return res.status(413).json({ error: tr(req, "video.storageFull") });
    const name = decodeURIComponent(String(req.headers["x-file-name"] ?? "video")).slice(0, 120);
    // A take from the teleprompter becomes a Reel by itself, titled from the script.
    const auto = req.headers["x-auto-clip"] !== undefined ? decodeURIComponent(String(req.headers["x-auto-clip"])).slice(0, 80) : undefined;
    res.json(await c.saveVideo(ws(req), name, req, { autoClip: auto, by: req.auth!.user?.id }));
  })
);

studio.get(
  "/studio/videos/:id",
  h(async (req, res) => {
    const c = await import("../modules/studio/clips");
    const v = c.getVideo(ws(req), req.params.id);
    if (!v) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.json(c.videoView(v));
  })
);

studio.post(
  "/studio/videos/:id/clips",
  h(async (req, res) => {
    const c = await import("../modules/studio/clips");
    const id = c.startClip(ws(req), req.params.id, c.ClipInput.parse(req.body), { by: req.auth!.user?.id });
    res.json({ id });
  })
);

studio.delete(
  "/studio/videos/:id",
  h(async (req, res) => {
    const c = await import("../modules/studio/clips");
    c.deleteVideo(ws(req), req.params.id);
    res.json({ ok: true });
  })
);

studio.post(
  "/studio/scripts",
  long("copy", async (req, res) => {
    const { topic, seconds } = z.object({ topic: z.string().min(2).max(500), seconds: z.union([z.literal(30), z.literal(45), z.literal(60)]).default(45) }).parse(req.body);
    const c = await import("../modules/studio/clips");
    res.json(await c.writeScript(ws(req), topic, seconds));
  }, (sent) => ({ title: sent.topic, href: "/studio/record" }))
);

// ---- The digital twin (the "twin" add-on) ----------------------------------------------------------

studio.get("/twin", requireAuth, h(async (req, res) => res.json((await import("../modules/twin")).twinStatus(ws(req)))));
// The training video comes as the raw file (it is too large for JSON); consent in the query.
studio.post(
  "/twin/training",
  requireAuth,
  // Checked before the (large) body is read into memory.
  async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { hasAddon } = await import("../modules/addons");
    if (!hasAddon(ws(req), "twin")) return res.status(402).json({ error: tr(req, "addons.err.needed") });
    if (!rateLimit(`twin-upload:${ws(req)}`, 5, 864e5)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    next();
  },
  express.raw({ type: ["video/*", "application/octet-stream"], limit: "400mb" }),
  h(async (req, res) => {
    const { startTraining } = await import("../modules/twin");
    res.json(await startTraining(ws(req), Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), req.query.consent === "1"));
  })
);
studio.post(
  "/twin/suggest",
  requireAuth,
  long("copy", async (req, res) => {
    const { topic } = z.object({ topic: z.string().max(500).default("") }).parse(req.body ?? {});
    res.json({ script: await (await import("../modules/twin")).suggestTwinScript(ws(req), topic) });
  }, (sent) => ({ title: sent.topic, href: "/studio#video" }))
);
studio.post(
  "/twin/videos",
  requireAuth,
  h(async (req, res) => {
    // The owner's face says only what the owner writes.
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { script } = z.object({ script: z.string().max(1500) }).parse(req.body);
    res.json(await (await import("../modules/twin")).makeTwinVideo(ws(req), script));
  })
);
studio.delete(
  "/twin",
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json(await (await import("../modules/twin")).deleteTwin(ws(req)));
  })
);

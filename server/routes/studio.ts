import express, { Router, type Request } from "express";
import { z } from "zod";
import { rateLimit, requireAuth } from "../auth";
import { UserError } from "../errors";
import { changeMusic, createImageFromScratch, deleteMedia, getMedia, listMedia, mediaPath, saveUpload, writeCopy, type MediaRow } from "../modules/studio";
import { composed, correctPiece, makePiece } from "../modules/studio/make";
import { ideaRoom, suggest, taken } from "../modules/studio/ideas";
import { correctStyle, makeStyle, styleRoom } from "../modules/styles/make";
import { STYLES } from "../../shared/styles";
import { filmRoom, makeFilm } from "../modules/reel/job";
import { changePoster, makePoster, posterRoom } from "../modules/poster/job";
import { FILM_PHOTOS, POSTER_PHOTOS } from "../../shared/studio";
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
  h((req, res) => res.json({ media: listMedia(ws(req)), used: mediaThisMonth(ws(req)), limit: workspacePlan(ws(req)).limits.media, imageGen: imageGenReady(), branded: hasBrandKit(ws(req)), film: filmRoom(ws(req)), poster: posterRoom(ws(req)), ideas: ideaRoom(ws(req)), styles: styleRoom(ws(req)) }))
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
  long("post", async (req, res) => {
    const a = AskSchema.parse(req.body), { piece, without } = await makePiece(ws(req), a);
    taken(ws(req), a.topic);
    res.json({ piece: shown(piece), without });
  }, (sent) => ({ kind: sent.format === "reel" ? "clips" : "post", title: sent.topic }), (made: { piece: { id: string } }) => made.piece.id)
);

/** Three ideas for the next piece, for an owner who has none (modules/studio/ideas.ts). */
studio.post(
  "/studio/ideas",
  long("ideas", async (req, res) => res.json(await suggest(ws(req), z.object({ format: Format }).parse(req.body).format)), undefined, (room: { format: string }) => `/studio#${room.format}`)
);

/** A short film in a style they chose by looking (modules/styles/make.ts); and the same one with other words or colours, which costs nothing. */
studio.post(
  "/studio/style",
  long("clips", async (req, res) => {
    const a = z.object({ style: z.enum(STYLES), topic: z.string().trim().max(2000).default(""), photoIds: z.array(z.string().max(64)).max(7).default([]) }).parse(req.body), piece = await makeStyle(ws(req), a);
    taken(ws(req), a.topic);
    res.json(shown(piece));
  }, (sent) => ({ title: sent.topic }), (m: { id: string }) => m.id)
);
studio.post(
  "/studio/style/:media",
  long("clips", async (req, res) => {
    const x = z.object({ words: z.record(z.string().max(8), z.string().max(120)), look: z.number().int().min(0).max(20) }).parse(req.body);
    res.json(shown(await correctStyle(ws(req), req.params.media, x)));
  }, undefined, (m: { id: string }) => m.id)
);

/** A short film by our director (modules/reel/job.ts): it goes on by itself, and the bar tells how far it is. */
studio.post(
  "/studio/film",
  h((req, res) => {
    const a = AskSchema.omit({ format: true }).extend({ photoIds: z.array(z.string().max(64)).max(FILM_PHOTOS).default([]) }).parse(req.body), wish = a.wish?.trim();
    makeFilm(ws(req), { ask: wish && a.picture === "new" ? `${a.topic}\n${wish}` : a.topic, photos: a.picture === "mine" ? a.photoIds : [], draw: a.picture === "new" });
    taken(ws(req), a.topic);
    res.json(filmRoom(ws(req)));
  })
);

/** A post or a story drawn from an empty sheet by our designer (modules/poster/job.ts), and a change of one, in the owner's words: both go on by themselves. */
studio.post(
  "/studio/poster",
  h((req, res) => {
    const a = AskSchema.extend({ format: z.enum(["post", "story"]), photoIds: z.array(z.string().max(64)).max(POSTER_PHOTOS).default([]) }).parse(req.body), wish = a.wish?.trim();
    makePoster(ws(req), { format: a.format, ask: wish && a.picture === "new" ? `${a.topic}\n${wish}` : a.topic, photos: a.picture === "mine" ? a.photoIds : [], draw: a.picture === "new" });
    taken(ws(req), a.topic);
    res.json(posterRoom(ws(req)));
  })
);
studio.post(
  "/studio/poster/:media/change",
  h((req, res) => {
    const { ask } = z.object({ ask: z.string().trim().min(2, "poster.needAsk").max(1000) }).parse(req.body);
    changePoster(ws(req), req.params.media, ask);
    res.json(posterRoom(ws(req)));
  })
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

/** Each video is transcribed (paid) and kept on disk: only within the plan, a few a day, and a bounded library per business. */
const mayUpload = (req: Request, stored: number) => {
  assertMedia(ws(req));
  if (!rateLimit(`video-upload:${ws(req)}`, Number(process.env.VIDEO_UPLOADS_PER_DAY) || 15, 864e5)) throw new UserError("err.tooManyAttempts", undefined, 429);
  if (stored > (Number(process.env.VIDEO_STORAGE_GB) || 5) * 1024 ** 3) throw new UserError("video.storageFull", undefined, 413);
};

/** A video in parts, so that nothing that cuts it off sends it back to its beginning (modules/studio/clips.ts). `for`: the business it was filmed for, also when another one is open by now. */
studio.post(
  "/studio/videos/uploads",
  h(async (req, res) => {
    const c = await import("../modules/studio/clips");
    const x = z.object({ for: z.string().max(64), name: z.string().trim().min(1).max(300), size: z.number().int().positive(), auto: z.string().max(80).optional(), flip: z.boolean().default(false) }).parse(req.body);
    if (x.for !== ws(req)) return res.status(409).json({ error: tr(req, "err.notFound"), other: true });
    if (!c.clipsReady()) return res.status(503).json({ error: tr(req, "video.failed") });
    if (x.size > c.MAX_BYTES) throw new UserError("video.tooBig", undefined, 413);
    mayUpload(req, c.videoBytes(ws(req)));
    res.json(c.beginUpload(ws(req), x.name, x.size, { autoClip: x.auto, flip: x.flip, by: req.auth!.user?.id }));
  })
);
studio.get("/studio/videos/uploads/:id", h(async (req, res) => res.json((await import("../modules/studio/clips")).uploadState(ws(req), req.params.id))));
studio.put(
  "/studio/videos/uploads/:id",
  h(async (req, res) => {
    const at = z.coerce.number().int().min(0).parse(req.query.at);
    res.json(await (await import("../modules/studio/clips")).addPart(ws(req), req.params.id, at, req, Number(req.headers["content-length"] ?? 0)));
  })
);
studio.delete(
  "/studio/videos/uploads/:id",
  h(async (req, res) => {
    (await import("../modules/studio/clips")).cancelUpload(ws(req), req.params.id);
    res.json({ ok: true });
  })
);

/** The whole raw video file as the request body (Content-Type video/*), the name in X-File-Name. */
studio.post(
  "/studio/videos",
  h(async (req, res) => {
    const c = await import("../modules/studio/clips");
    if (!c.clipsReady()) return res.status(503).json({ error: tr(req, "video.failed") });
    if (!/^video\//.test(String(req.headers["content-type"] ?? ""))) return res.status(400).json({ error: tr(req, "video.unreadable") });
    if (Number(req.headers["content-length"] ?? 0) > c.MAX_BYTES) return res.status(413).json({ error: tr(req, "video.tooBig") });
    mayUpload(req, c.videoBytes(ws(req)));
    const name = decodeURIComponent(String(req.headers["x-file-name"] ?? "video")).slice(0, 120);
    // A take from the teleprompter becomes a Reel as a whole, titled from the script, once its words are approved.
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
    res.json(c.videoView(v, true));
  })
);
/** The video as it was sent, to hear it while its words are read. */
studio.get(
  "/studio/videos/:id/file",
  h(async (req, res) => {
    const c = await import("../modules/studio/clips");
    const v = c.getVideo(ws(req), req.params.id);
    if (!v) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.setHeader("Content-Type", "video/mp4");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.sendFile(c.videoPath(v));
  })
);
/** The owner has read the transcript and approves it, as it is or corrected: only now something is made of the video. */
studio.post(
  "/studio/videos/:id/words",
  h(async (req, res) => {
    const c = await import("../modules/studio/clips");
    const x = z.object({ lines: z.array(z.string().max(2000)).max(3000), title: z.string().max(80).optional() }).parse(req.body);
    res.json(c.approveWords(ws(req), req.params.id, x, req.auth!.user?.id));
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

import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { createImageFromScratch, createContent, deleteMedia, getMedia, listMedia, mediaPath, saveUpload, writeCopy } from "../modules/studio";
import { mediaThisMonth, workspacePlan } from "../plans";
import { imageGenReady } from "../modules/studio/imagegen";
import { h, ws } from "./util";
import { tr } from "../locale";

export const studio = Router();
studio.use("/studio", requireAuth);

studio.get(
  "/studio",
  h((req, res) => res.json({ media: listMedia(ws(req)), used: mediaThisMonth(ws(req)), limit: workspacePlan(ws(req)).limits.media, imageGen: imageGenReady() }))
);

studio.post(
  "/studio/uploads",
  h((req, res) => {
    const { filename, base64 } = z.object({ filename: z.string().min(1).max(300), base64: z.string().min(1) }).parse(req.body);
    const { file: _f, workspace_id: _w, ...m } = saveUpload(ws(req), filename, base64);
    res.json(m);
  })
);

const Format = z.enum(["post", "story", "reel"]);

studio.post(
  "/studio/generate",
  h(async (req, res) => {
    const { prompt, aspect } = z.object({ prompt: z.string().min(3).max(2000), aspect: z.enum(["square", "portrait", "landscape"]) }).parse(req.body);
    const { file: _f, workspace_id: _w, ...m } = await createImageFromScratch(ws(req), prompt, aspect);
    res.json({ ...m, meta: JSON.parse(m.meta) });
  })
);

studio.post(
  "/studio/copy",
  h(async (req, res) => {
    const { topic, format } = z.object({ topic: z.string().min(2).max(2000), format: Format }).parse(req.body);
    res.json(await writeCopy(ws(req), topic, format));
  })
);

const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/).optional();
const CreateSchema = z.object({
  format: Format,
  layout: z.enum(["photo", "split", "bold"]),
  color: Hex,
  accent: Hex,
  title: z.string().max(120).optional(),
  photoIds: z.array(z.string().max(64)).max(5).default([]),
  copy: z.object({
    headline: z.string().min(1, "studio.needHeadline").max(120),
    sub: z.string().max(200).default(""),
    cta: z.string().max(40).default(""),
    caption: z.string().max(2200).default(""),
    hashtags: z.array(z.string().max(60)).max(30).default([]),
    scenes: z.array(z.object({ headline: z.string().max(120), sub: z.string().max(200).default("") })).max(5).default([]),
  }),
});

studio.post(
  "/studio/create",
  h(async (req, res) => {
    const input = CreateSchema.parse(req.body);
    input.copy.scenes = input.copy.scenes.filter((s) => s.headline.trim());
    const { file: _f, workspace_id: _w, ...m } = await createContent(ws(req), input);
    res.json({ ...m, meta: JSON.parse(m.meta) });
  })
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

studio.delete(
  "/studio/media/:id",
  h((req, res) => {
    deleteMedia(ws(req), req.params.id);
    res.json({ ok: true });
  })
);

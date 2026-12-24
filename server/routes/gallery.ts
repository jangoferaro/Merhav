import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { db } from "../db";
import { tr } from "../locale";
import type { MessageKey } from "../../shared/i18n";
import { pictureAt } from "../modules/atelier/store";
import { ASSETS, brandFile, type AssetKind } from "../modules/brandkit";
import { beforeDeleting, deletePieces, galleryOf, pieceOf } from "../modules/gallery";
import { kept, outOfVideo, smaller } from "../modules/small";
import { getMedia, mediaPath } from "../modules/studio";
import { h, ws } from "./util";

/** Everything made for the business: one list, small copies of its pictures, and taking something out of it. */
export const gallery = Router();
gallery.use("/gallery", requireAuth);

gallery.get("/gallery", h(async (req, res) => res.json(await galleryOf(ws(req)))));
gallery.get("/gallery/piece/:id", h(async (req, res) => res.json(await pieceOf(ws(req), req.params.id))));

/** A video as the owner sent it, before anything was cut out of it. */
const takeOf = async (w: string, id: string) => {
  const c = await import("../modules/studio/clips");
  const v = c.getVideo(w, id);
  return v ? { file: c.videoPath(v), name: v.name } : null;
};
gallery.get(
  "/gallery/take/:id",
  h(async (req, res) => {
    const v = await takeOf(ws(req), req.params.id);
    if (!v) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.setHeader("Content-Type", "video/mp4");
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.query.download) res.setHeader("Content-Disposition", `attachment; filename="${req.params.id}.mp4"; filename*=UTF-8''${encodeURIComponent(`${v.name.replace(/\.\w+$/, "") || "video"}.mp4`)}`);
    res.sendFile(v.file, { cacheControl: false });
  })
);

/** The small copy of a picture, or a picture out of a video. The address of what may change (the brand) carries what it looks like. */
const small: Record<string, (w: string, id: string) => Promise<string | null>> = {
  async media(w, id) {
    const m = getMedia(w, id);
    return m && kept(w, `${m.id}.webp`, () => (m.kind === "video" ? outOfVideo(mediaPath(m)) : smaller(mediaPath(m))));
  },
  async take(w, id) {
    const v = await takeOf(w, id);
    return v && kept(w, `${id}.webp`, () => outOfVideo(v.file));
  },
  async page(w, file) {
    const own = db().prepare("SELECT 1 FROM site_page_pictures WHERE workspace_id = ? AND file = ? UNION ALL SELECT 1 FROM site_pages WHERE workspace_id = ? AND card = ? LIMIT 1").get(w, file, w, file);
    const p = own ? pictureAt(file) : null;
    return p && kept(w, `${file}.webp`, () => smaller(p.path));
  },
  async brand(w, kind) {
    if (!Object.hasOwn(ASSETS, kind)) return null;
    const file = await brandFile(w, kind as AssetKind, true);
    // Whoever sees the logo opens its category next: the other files are drawn meanwhile.
    if (kind === "logo") void Promise.all((Object.keys(ASSETS) as AssetKind[]).map((k) => brandFile(w, k, true))).catch((e: Error) => console.warn("[gallery] brand files:", e.message));
    return file;
  },
};
gallery.get(
  "/gallery/small/:what/:id",
  h(async (req, res) => {
    const of = Object.hasOwn(small, req.params.what) ? small[req.params.what] : null;
    // A file that cannot be read has no small copy: the shelf shows what it is without it.
    const file = of && (await of(ws(req), req.params.id).catch((e: Error) => void console.warn("[gallery] small copy:", e.message)));
    if (!file) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.setHeader("Content-Type", "image/webp");
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    res.sendFile(file, { cacheControl: false });
  })
);

/** Out of the library for good. Without `sure` nothing happens: the answer is what to ask the owner first, with every place it is in use. */
gallery.post(
  "/gallery/delete",
  h((req, res) => {
    const { ids, sure } = z.object({ ids: z.array(z.string().max(80)).min(1).max(40), sure: z.boolean().default(false) }).parse(req.body);
    const own = ids.filter((id) => getMedia(ws(req), id));
    if (!own.length) return res.status(404).json({ error: tr(req, "err.notFound") });
    if (!sure) return res.json({ ask: beforeDeleting(ws(req), own, (key, vars) => tr(req, key as MessageKey, vars)) });
    deletePieces(ws(req), own);
    res.json({ ok: true });
  })
);

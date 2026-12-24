import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { PostInput, deletePost, getPost, listPosts, savePost, writePost } from "../modules/blog";
import { getMedia, mediaPath } from "../modules/studio";
import { getSiteSettings } from "../modules/site";
import { visiblePage } from "../modules/siteInspect";
import { h, long, ws } from "./util";
import { tr } from "../locale";

export const blog = Router();

blog.get("/blog", requireAuth, h((req, res) => res.json({ posts: listPosts(ws(req)), site: getSiteSettings(ws(req)) })));
blog.post("/blog", requireAuth, h((req, res) => res.json(savePost(ws(req), req.body))));
blog.put(
  "/blog/:id",
  requireAuth,
  h((req, res) => res.json(savePost(ws(req), PostInput.parse(req.body), req.params.id)))
);
blog.delete(
  "/blog/:id",
  requireAuth,
  h((req, res) => {
    deletePost(ws(req), req.params.id);
    res.json({ ok: true });
  })
);
blog.post(
  "/blog/write",
  requireAuth,
  long("article", async (req, res, seen) => {
    const { topic } = z.object({ topic: z.string().min(3).max(1000) }).parse(req.body);
    res.json(await writePost(ws(req), topic, seen.stage));
  }, (sent) => ({ title: sent.topic }), (p: { id: string }) => `/blog?article=${p.id}`)
);

/** The article as an Instagram carousel in the brand: slides in the content studio, and a caption. */
blog.post(
  "/blog/:id/carousel",
  requireAuth,
  long("post", async (req, res) => {
    const p = getPost(ws(req), req.params.id);
    if (!p) return res.status(404).json({ error: tr(req, "err.notFound") });
    const { makeCarousel } = await import("../modules/carousel");
    res.json(await makeCarousel(ws(req), { title: p.title, body: `${p.excerpt}\n\n${p.body}` }));
  }, undefined, (c: { slides: { id: string }[] }) => c.slides[0]?.id)
);
blog.post(
  "/carousel/send",
  requireAuth,
  h(async (req, res) => {
    const { ids, caption } = z.object({ ids: z.array(z.string().max(80)).min(1).max(10), caption: z.string().max(2200).default("") }).parse(req.body);
    const { sendCarouselToOwner } = await import("../modules/carousel");
    res.json({ sent: await sendCarouselToOwner(ws(req), ids, caption) });
  })
);

// ---- Public: the articles on the business's page -----------------------------------------

const publicPost = (slug: string, p: { slug: string; title: string; excerpt: string; body?: string; cover_id: string; published_at: number | null }) => ({
  slug: p.slug,
  title: p.title,
  excerpt: p.excerpt,
  ...(p.body !== undefined ? { body: p.body } : {}),
  cover: p.cover_id ? `/api/public/site/${slug}/blog-media/${p.cover_id}` : null,
  published_at: p.published_at,
});

blog.get(
  "/public/site/:slug/blog",
  h((req, res) => {
    const w = visiblePage(req, req.params.slug)?.ws;
    if (!w) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.json(listPosts(w, true).map(({ body: _b, ...p }) => publicPost(req.params.slug, p)));
  })
);
blog.get(
  "/public/site/:slug/blog/:post",
  h((req, res) => {
    const w = visiblePage(req, req.params.slug)?.ws ?? null;
    const p = w ? getPost(w, req.params.post) : null;
    if (!p || p.status !== "published") return res.status(404).json({ error: tr(req, "err.notFound") });
    res.json(publicPost(req.params.slug, p));
  })
);
/** Cover images of published articles only. */
blog.get(
  "/public/site/:slug/blog-media/:id",
  h((req, res) => {
    const page = visiblePage(req, req.params.slug);
    const w = page?.ws;
    const used = w && listPosts(w, true).some((p) => p.cover_id === req.params.id);
    const m = used ? getMedia(w!, req.params.id) : null;
    if (!m) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.setHeader("Content-Type", m.mime);
    res.setHeader("Cache-Control", page!.draft ? "private, no-store" : "public, max-age=86400");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.sendFile(mediaPath(m));
  })
);

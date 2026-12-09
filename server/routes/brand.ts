import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { db } from "../db";
import { tr, workspaceLocale } from "../locale";
import { h, ws } from "./util";
import { ASSETS, brandFontCss, brandFontFile, getBrandKit, renderBrandAsset, saveBrandKit, suggestBrand, type AssetKind } from "../modules/brandkit";
import { BrandKitSchema, VOICE_IDS, type VoiceId } from "../../shared/brandkit";
import { saveUpload } from "../modules/studio";

/** The brand kit: read, change, ideas, the logo upload, and the files (logo, profile picture, cover...). */
export const brand = Router();
brand.use("/brand", requireAuth);

const owner = (req: import("express").Request) =>
  !req.auth?.user || (db().prepare("SELECT role FROM members WHERE user_id = ? AND workspace_id = ?").get(req.auth.user.id, ws(req)) as { role: string } | undefined)?.role === "owner";
const market = (req: import("express").Request) => (workspaceLocale(ws(req)) === "it" ? "it" : "he");

brand.get("/brand", h((req, res) => {
  const k = getBrandKit(ws(req));
  res.json({ kit: k, market: market(req), logoUrl: k.logoMediaId ? `/api/studio/media/${k.logoMediaId}/file` : null });
}));

brand.put("/brand", h((req, res) => {
  if (!owner(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
  const patch = BrandKitSchema.omit({ ideas: true }).partial().parse(req.body);
  res.json({ kit: saveBrandKit(ws(req), patch) });
}));

brand.post("/brand/suggest", h(async (req, res) => {
  if (!owner(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
  const { apply } = z.object({ apply: z.boolean().default(false) }).parse(req.body ?? {});
  res.json({ kit: await suggestBrand(ws(req), { apply }) });
}));

brand.post("/brand/logo", h((req, res) => {
  if (!owner(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
  const { filename, base64 } = z.object({ filename: z.string().min(1).max(200), base64: z.string().min(1) }).parse(req.body);
  const m = saveUpload(ws(req), filename, base64, { brand: "logo" });
  res.json({ kit: saveBrandKit(ws(req), { logoMediaId: m.id }) });
}));

brand.delete("/brand/logo", h((req, res) => {
  if (!owner(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
  res.json({ kit: saveBrandKit(ws(req), { logoMediaId: "" }) });
}));

brand.get("/brand/asset/:kind", h(async (req, res) => {
  const kind = req.params.kind.replace(/\.png$/, "") as AssetKind;
  if (!(kind in ASSETS)) return res.status(404).json({ error: tr(req, "err.notFound") });
  const png = await renderBrandAsset(ws(req), kind);
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "no-store");
  if (req.query.download) res.setHeader("Content-Disposition", `attachment; filename="${kind}.png"`);
  res.send(png);
}));

/** Public: the fonts of a voice (stylesheet and files), for business pages and the brand screen. */
export const brandFonts = Router();
brandFonts.get("/brand-fonts/all-:market.css", (req, res) => {
  const mk = req.params.market === "it" ? "it" : "he";
  res.setHeader("Content-Type", "text/css");
  res.setHeader("Cache-Control", "public, max-age=604800");
  res.send([...new Set(VOICE_IDS.map((v) => brandFontCss(v, mk)).join("\n").split("\n"))].join("\n"));
});
brandFonts.get("/brand-fonts/:sheet.css", (req, res) => {
  const m = /^([a-z]+)-(he|it)$/.exec(req.params.sheet);
  if (!m || !VOICE_IDS.includes(m[1] as VoiceId)) return res.status(404).end();
  res.setHeader("Content-Type", "text/css");
  res.setHeader("Cache-Control", "public, max-age=604800");
  res.send(brandFontCss(m[1] as VoiceId, m[2] as "he" | "it"));
});
brandFonts.get("/brand-fonts/:pkg/:file", (req, res) => {
  const buf = /^[a-z0-9-]+$/.test(req.params.pkg) && /^[a-z0-9-]+\.woff2$/.test(req.params.file) ? brandFontFile(req.params.pkg, req.params.file) : null;
  if (!buf) return res.status(404).end();
  res.setHeader("Content-Type", "font/woff2");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.send(buf);
});

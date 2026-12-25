import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { db } from "../db";
import { tr, workspaceLocale } from "../locale";
import { h, long, ws } from "./util";
import { ASSETS, brandFile, brandFontCss, brandFontFile, getBrandKit, saveBrandKit, suggestBrand, type AssetKind } from "../modules/brandkit";
import { BrandKitSchema, FONTS, VOICE_IDS, marketFonts, nearestWeight, voiceSet, type FontId, type VoiceId } from "../../shared/brandkit";
import { changeOf } from "../../shared/changeOf";
import { saveUpload } from "../modules/studio";
import { changeLogo, chooseLogo, drawnFile, logoRoom, makeLogo, undoLogo } from "../modules/logo/job";

/** The brand kit: read, change, ideas, the logo upload, and the files (logo, profile picture, cover...). */
export const brand = Router();
brand.use("/brand", requireAuth);

const owner = (req: import("express").Request) =>
  !req.auth?.user || (db().prepare("SELECT role FROM members WHERE user_id = ? AND workspace_id = ?").get(req.auth.user.id, ws(req)) as { role: string } | undefined)?.role === "owner";
const market = (req: import("express").Request) => (workspaceLocale(ws(req)) === "it" ? "it" : "he");

brand.get("/brand", h((req, res) => {
  const k = getBrandKit(ws(req));
  res.json({ kit: k, market: market(req), logoUrl: k.logoMediaId ? `/api/studio/media/${k.logoMediaId}/file` : null, logo: logoRoom(ws(req)) });
}));

brand.put("/brand", h((req, res) => {
  if (!owner(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
  const patch = changeOf(BrandKitSchema.omit({ ideas: true, drawn: true })).parse(req.body);
  // Another font picked by hand comes in its own weight, not in the one our designer set the last one in.
  res.json({ kit: saveBrandKit(ws(req), "font" in patch && !patch.weight ? { ...patch, weight: undefined } : patch) });
}));

brand.post("/brand/suggest", long("brand", async (req, res) => {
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

/** The logo our designer draws: ask for one, ask for a change to a direction, take one, and back to what there was. */
const Ask = z.string().trim().max(1000);
brand.post("/brand/drawn", h((req, res) => {
  if (!owner(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
  const { name, ask, stands } = z.object({ stands: z.string().trim().max(80).optional(), name: z.string().trim().max(40).default(""), ask: Ask.default("") }).parse(req.body ?? {});
  makeLogo(ws(req), ask, name, stands);
  res.json({ logo: logoRoom(ws(req)) });
}));
brand.post("/brand/drawn/:id/:n/change", h((req, res) => {
  if (!owner(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
  changeLogo(ws(req), req.params.id, Number(req.params.n), z.object({ ask: Ask.min(2) }).parse(req.body).ask);
  res.json({ logo: logoRoom(ws(req)) });
}));
brand.post("/brand/drawn/:id/:n/choose", h((req, res) => {
  if (!owner(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
  const kit = chooseLogo(ws(req), req.params.id, Number(req.params.n));
  res.json({ kit, logo: logoRoom(ws(req)) });
}));
brand.post("/brand/drawn/:id/back", h((req, res) => {
  if (!owner(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
  const kit = undoLogo(ws(req), req.params.id);
  res.json({ kit, logo: logoRoom(ws(req)) });
}));
/** For a print shop or a sign maker: outlines, that stay sharp at any size. */
brand.get("/brand/drawn/:what.svg", h((req, res) => {
  const svg = drawnFile(ws(req), req.params.what);
  if (!svg) return res.status(404).json({ error: tr(req, "err.notFound") });
  res.setHeader("Content-Type", "image/svg+xml");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Disposition", `attachment; filename="${req.params.what}.svg"`);
  res.send(svg);
}));

brand.get("/brand/asset/:kind", h(async (req, res) => {
  const kind = req.params.kind.replace(/\.png$/, "") as AssetKind;
  if (!(kind in ASSETS)) return res.status(404).json({ error: tr(req, "err.notFound") });
  const file = await brandFile(ws(req), kind);
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "no-store");
  if (req.query.download) res.setHeader("Content-Disposition", `attachment; filename="${kind}.png"`);
  res.sendFile(file, { cacheControl: false });
}));

/** Public: the fonts (stylesheets and files), for business pages and the brand screen. */
export const brandFonts = Router();
const css = (res: import("express").Response, body: string) => {
  res.setHeader("Content-Type", "text/css");
  res.setHeader("Cache-Control", "public, max-age=604800");
  res.send(body);
};
const uniq = (parts: string[]) => [...new Set(parts.join("\n").split("\n"))].join("\n");
/** Every voice of a market (the site designs use them). */
brandFonts.get("/brand-fonts/all-:market.css", (req, res) => {
  const mk = req.params.market === "it" ? "it" : "he";
  css(res, uniq(VOICE_IDS.map((v) => brandFontCss(voiceSet(v, mk)))));
});
/** Every font of a market, in the weight a name would take: the brand screen's font picker. */
brandFonts.get("/brand-fonts/catalog-:market.css", (req, res) => {
  const mk = req.params.market === "it" ? "it" : "he";
  css(res, uniq(marketFonts(mk).map((id) => brandFontCss({ display: id, weight: nearestWeight(id, 700), body: id }))));
});
/** One kit's fonts: display, its weight, body. */
brandFonts.get("/brand-fonts/set/:display/:weight/:body.css", (req, res) => {
  const { display, body } = req.params;
  const weight = Number(req.params.weight);
  if (!Object.hasOwn(FONTS, display) || !Object.hasOwn(FONTS, body) || !(FONTS[display as FontId].weights as readonly number[]).includes(weight)) return res.status(404).end();
  css(res, brandFontCss({ display: display as FontId, weight, body: body as FontId }));
});
/** One voice (older pages ask for these). */
brandFonts.get("/brand-fonts/:sheet.css", (req, res) => {
  const m = /^([a-z]+)-(he|it)$/.exec(req.params.sheet);
  if (!m || !VOICE_IDS.includes(m[1] as VoiceId)) return res.status(404).end();
  css(res, brandFontCss(voiceSet(m[1] as VoiceId, m[2] as "he" | "it")));
});
brandFonts.get("/brand-fonts/:pkg/:file", (req, res) => {
  const buf = /^[a-z0-9-]+$/.test(req.params.pkg) && /^[a-z0-9-]+\.woff2$/.test(req.params.file) ? brandFontFile(req.params.pkg, req.params.file) : null;
  if (!buf) return res.status(404).end();
  res.setHeader("Content-Type", "font/woff2");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  // A page our designer built runs locked, as if from nowhere (atelier/): letters are fetched like from another site.
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.send(buf);
});

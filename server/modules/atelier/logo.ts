/**
 * The business's logo on the designer's and the director's desk: the one our designer drew and the owner chose, or the
 * file they brought. It lies there as pictures that are ready to be laid down, in the colours for each ground, so that
 * nobody sets the name again in some typeface, recolours it or asks a picture model for it.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { lookInks, shapeSvg, tileSvg } from "../../../shared/logo";
import { getBrandKit } from "../brandkit";
import { getMedia, mediaPath } from "../studio";
import type { Picture } from "./page";
import { dropPicture, keepPicture, picturesOf, type Page } from "./store";

const NAMES = ["brand-logo", "brand-logo-own", "brand-logo-light", "brand-mark"] as const;
type Name = (typeof NAMES)[number];

/** What there is, and a word that changes whenever it does. */
function logoOf(ws: string): { mark: string; files: { name: Name; about: string; data: () => Buffer }[] } | null {
  const k = getBrandKit(ws), d = k.drawn, own = (id: string) => (id ? getMedia(ws, id) : null);
  const files: { name: Name; about: string; data: () => Buffer }[] = [];
  // A file the owner brought comes before what we drew, as everywhere else.
  const logo = own(k.logoMediaId), icon = own(k.iconMediaId);
  if (logo && fs.existsSync(mediaPath(logo))) files.push({ name: "brand-logo", about: "the owner's own logo file", data: () => fs.readFileSync(mediaPath(logo)) });
  else if (d) {
    const svg = (s: string) => () => Buffer.from(s);
    files.push(
      { name: "brand-logo", about: "the logo in its colours for a light page", data: svg(shapeSvg(d.name, lookInks(d.colours, "paper"), { width: 1600 })) },
      { name: "brand-logo-own", about: `the logo in the colours for its own ground, ${d.colours.ground}`, data: svg(shapeSvg(d.name, lookInks(d.colours, "room"), { width: 1600 })) },
      { name: "brand-logo-light", about: `the logo in one light colour, ${d.colours.paper}, for a photograph or a dark ground`, data: svg(shapeSvg(d.name, lookInks(d.colours, "light"), { width: 1600 })) }
    );
  }
  if (icon && fs.existsSync(mediaPath(icon))) files.push({ name: "brand-mark", about: "the owner's own small sign", data: () => fs.readFileSync(mediaPath(icon)) });
  else if (d && !logo) files.push({ name: "brand-mark", about: "its sign alone, square, on its ground", data: () => Buffer.from(tileSvg(d, 800)) });
  return files.length ? { mark: `brand:${crypto.createHash("sha1").update(JSON.stringify([d && !logo ? d : null, logo?.id, icon?.id])).digest("hex").slice(0, 16)}`, files } : null;
}

/** Lays it with the pictures; a logo that was changed takes the place of the old one, one that is gone goes. */
export async function layLogo(page: Pick<Page, "id" | "ws">) {
  const l = logoOf(page.ws), have = picturesOf(page.id);
  const lies = (name: string) => have.find((p) => p.name === name);
  for (const p of have) if (p.origin === "brand" && !l?.files.some((f) => f.name === p.name)) dropPicture(page, p.name);
  if (!l) return;
  const sharp = (await import("sharp")).default;
  for (const f of l.files) {
    const was = lies(f.name);
    if (was && (was.origin !== "brand" || was.media === l.mark)) continue;
    try {
      const r = await sharp(f.data()).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).webp({ lossless: true, effort: 3 }).toBuffer({ resolveWithObject: true });
      const cut = f.name !== "brand-mark" && !(await sharp(r.data).stats()).isOpaque;
      keepPicture(page, { name: f.name, w: r.info.width, h: r.info.height, mime: "image/webp", origin: "brand", cut, about: f.about }, r.data, l.mark);
    } catch (e) {
      console.warn("[logo] on the desk:", page.ws, (e as Error).message);
    }
  }
}

/** What whoever makes a page or a film is told of it; nothing for a business without one. */
export function saysLogo(ws: string, pictures: Picture[], where: "page" | "film" | "post") {
  const here = pictures.filter((p) => p.origin === "brand");
  if (!here.length) return "";
  const k = getBrandKit(ws), c = k.logoMediaId ? null : k.drawn?.colours;
  return `

THE LOGO, CHOSEN BY THE OWNER: ${here.map((p) => `${p.name} (${p.about}, ${p.w}x${p.h}${p.cut ? ", nothing behind it" : ""})`).join("; ")}.
It is finished. ${where === "page" ? "It stands on the first screen, where a visitor looks for who this is, wide enough to be read, with the name as its alt text; it may be huge once, if the page is about that. On a page made before there was a logo it takes the place of the name in this round, and nothing else moves for it." : where === "post" ? "It stands on the sheet once, small and whole, where the picture leaves it room; the idea and the line come before it." : "It closes the film in place of the typed name: large, whole, at rest. It is not the cover."} It is laid down as it is: its proportions kept, flat, air around it. Nobody types the name in another face beside it, recolours it, tilts it, cuts it, or gives it a shadow, an outline, a ripple or depth.${c ? `
Its colours: ground ${c.ground}, main ${c.main}, accent ${c.accent}, paper ${c.paper}, ink ${c.ink}. The ${where} is of the same house: whoever saw the one knows the other. Take from them, or choose a ground that makes the logo look better; what you add has to live beside it.` : `
See_picture it first: the ${where} is of the same house, so its colours and its temper come from there.`}`;
}

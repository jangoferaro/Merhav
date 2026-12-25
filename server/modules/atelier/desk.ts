/**
 * What lies ready on the desk of whoever makes a film (../reel) or a post (../poster): the owner's photos, and who the
 * business is. The page's own desk (job.ts) says more, and says it its own way.
 */
import { givenNote } from "../../../shared/profile";
import { getMedia, mediaPath } from "../studio";
import { keepPicture, photosOf, picturesOf } from "./store";
import type { Desk } from "./tools";

/** What a stage needs of a picture beside itself lies with it, under a name no tool shows. */
export const own = (id: string) => picturesOf(id).filter((p) => !p.name.startsWith("."));

/** The photos picked for this piece, or else all the owner gave for their site; as they are, without what a phone writes into them (where, when). None when they asked for one without pictures. */
export async function layPhotos(f: { id: string; ws: string; photos: string[]; draw: boolean }, what: "film" | "piece") {
  const sharp = (await import("sharp")).default, there = new Set(picturesOf(f.id).map((p) => p.media).filter(Boolean)), site = photosOf(f.ws);
  const kinds = { me: "the owner", place: "their place", work: "their work", product: "something they sell" } as const, names = new Set(own(f.id).map((p) => p.name));
  const all = [...f.photos.map((id) => ({ id, kind: site.find((p) => p.id === id)?.kind ?? ("work" as const), about: site.find((p) => p.id === id)?.about ?? "", picked: true })), ...(f.draw && !f.photos.length ? site.map((p) => ({ ...p, picked: false })) : [])].slice(0, 12);
  for (const p of all) {
    const m = getMedia(f.ws, p.id);
    if (!m || there.has(p.id)) continue;
    let n = 1;
    while (names.has(`${p.kind}-${n}`)) n++;
    const name = `${p.kind}-${n}`;
    try {
      const r = await sharp(mediaPath(m)).rotate().resize(2200, 2400, { fit: "inside", withoutEnlargement: true }).webp({ quality: 88, effort: 4 }).toBuffer({ resolveWithObject: true });
      keepPicture(f, { name, w: r.info.width, h: r.info.height, mime: "image/webp", origin: "owner", face: p.kind === "me", sold: p.kind === "product", about: `${p.picked ? `picked by the owner for this ${what}` : kinds[p.kind]}${p.about ? `: ${p.about}` : ""}` }, r.data, p.id);
      names.add(name);
    } catch (e) {
      console.warn(`[${what}] photo:`, f.ws, (e as Error).message);
    }
  }
}

/** Who it is made for, as the owner told us. `draw`: what is said of new pictures. */
export function saysBusiness(d: Pick<Desk, "facts" | "told" | "pictures">, draw: string) {
  const x = d.facts, t = d.told, b = t?.content.brief, said = (k: string, v?: string) => (v?.trim() ? `${k}: ${v.trim()}\n` : ""), photos = d.pictures().filter((p) => p.origin === "owner");
  return `THE BUSINESS
${said("Name", x.name)}${said("About, in the owner's words", t?.about)}${t ? said("Not a shop", givenNote(t.profile)) : ""}${said("Their story", b?.story)}${said("What people say or fear", b?.praise)}${said("What is different here", b?.different)}${said("A small thing they always do", b?.detail)}${said("Where", [x.address, x.area].filter(Boolean).join(" | "))}${said("Hours", x.hours)}${said("Phone", x.phone)}Services:
${x.services.map((s) => `  - ${[s.name, s.price || "no price told", s.duration, s.notes].filter(Boolean).join(" | ")}`).join("\n") || "  none told"}
${photos.length ? `Photos the owner sent (see_picture shows them, up to nine at once): ${photos.map((p) => `${p.name} (${p.about}, ${p.w}x${p.h})`).join(", ")}.` : "The owner sent no photos: nobody in a picture may be taken for the owner."}
New pictures: ${draw}`;
}

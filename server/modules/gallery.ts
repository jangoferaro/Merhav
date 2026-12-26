import { db } from "../db";
import { isPiece, named, type Gallery, type Piece, type Shelf, type Shot, type Use, type What } from "../../shared/gallery";
import { family, kitSet, paletteOf } from "../../shared/brandkit";
import { fmtWhen } from "../../shared/i18n";
import { workspaceLocale } from "../locale";
import { byModel, onPage, owned } from "./atelier/page";
import { livePage, nextPage, pageOnline, picturesOf, pictureAt, type Page } from "./atelier/store";
import { ASSETS, brandMark, getBrandKit, hasBrandKit } from "./brandkit";
import { getSiteContent, getSiteSettings } from "./site";
import { ratioOf } from "./small";
import { deleteMedia, getMedia, mediaPath, type MediaRow } from "./studio";

/**
 * The gallery: everything made for a business, in one place and one shape, wherever it is kept: the brand's files, the
 * site and its pictures, posts, videos, the owner's own photos, articles, forms and documents. Each says what it is, what
 * it looks like, where it is in use and where it is worked on, so whoever looks for something finds it here first.
 */

/** As many as anybody looks through; what is older is still in the studio and on the pages that use it. */
const MOST = 600;

type Meta = { aiPictures?: boolean; film?: string; poster?: string; brand?: string; source?: string; generated?: boolean; prompt?: string; format?: string; fromVideo?: string; carousel?: string; index?: number; design?: boolean; subject?: string; parts?: object; replaces?: string };
type Row = MediaRow & { m: Meta };
type PostRow = { media_id: string; targets: string; status: string; publish_at: number; results: string };

const library = (ws: string) =>
  (db().prepare("SELECT * FROM media WHERE workspace_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?").all(ws, MOST) as MediaRow[]).map((r): Row => ({ ...r, m: JSON.parse(r.meta || "{}") as Meta }));

/** What the work needed on its way and is no piece of its own: the name set for a film, the picture the brand already has. */
const inside = (m: Meta) => m.source === "studio-wordmark" || m.brand === "profile";
/** The slides of a carousel came one after the other, but some of its files may have been made in the same moment. */
const inOrder = (a: Row, b: Row) => (a.m.index ?? 0) - (b.m.index ?? 0);

function kindOf(r: Row): [Shelf, What] {
  if (r.kind === "video") return ["videos", r.m.fromVideo ? "clip" : "reel"];
  if (r.m.carousel) return ["posts", "carousel"];
  if (r.kind === "image" || r.m.design) return ["posts", r.m.format === "story" || r.m.format === "reel_frame" ? "story" : "post"];
  if (r.m.brand) return ["brand", "mark"];
  return ["pictures", r.m.generated ? "drawn" : "photo"];
}

/** A file of the library never changes, so what it measures is asked once. */
const ratios = new Map<string, number>();
async function ratioFor(r: Row): Promise<number> {
  const was = ratios.get(r.id);
  if (was) return was;
  let k = 0;
  if (r.kind !== "video") k = await ratioOf(mediaPath(r));
  else if (r.m.format === "square") k = 1;
  else if (r.m.format === "original") {
    const v = db().prepare("SELECT width, height FROM videos WHERE id = ?").get(r.m.fromVideo ?? "") as { width: number; height: number } | undefined;
    if (v?.height) k = v.width / v.height;
  }
  if (ratios.size > 50_000) ratios.clear();
  k ||= r.kind === "video" ? 9 / 16 : 1;
  ratios.set(r.id, k);
  return k;
}
const shotOf = async (r: Row): Promise<Shot> => {
  const file = `/api/studio/media/${r.id}/file`;
  return { media: r.id, small: `/api/gallery/small/media/${r.id}`, full: file, file: `${file}?download=1`, video: r.kind === "video", ratio: await ratioFor(r) };
};
/** A picture that belongs to the site: kept with it, at an address of its own. */
const siteShot = (file: string, ratio: number): Shot => ({ media: "", small: `/api/gallery/small/page/${file}`, full: `/page-pictures/${file}`, file: `/page-pictures/${file}`, video: false, ratio });

/** Where every picture and video of the library is in use, or will be. */
export function usesOf(ws: string): Map<string, Use[]> {
  const all = new Map<string, Use[]>();
  const add = (id: string, u: Use) => id && all.set(id, [...(all.get(id) ?? []), u]);
  const plain = (where: Use["where"], href: string): Use => ({ where, planned: false, at: 0, title: "", href });
  const k = getBrandKit(ws);
  for (const id of new Set([k.logoMediaId, k.iconMediaId])) add(id, plain("logo", "/brand"));
  if (getSiteSettings(ws).enabled) {
    const ours = pageOnline(ws), c = getSiteContent(ws);
    for (const id of new Set(ours ? onPage(ours.files, picturesOf(ours.id)).map((p) => p.media) : [c.heroId, ...c.gallery])) add(id, plain("site", "/site"));
  }
  for (const p of db().prepare("SELECT id, title, cover_id, status, published_at FROM posts WHERE workspace_id = ? AND cover_id <> ''").all(ws) as { id: string; title: string; cover_id: string; status: string; published_at: number | null }[])
    add(p.cover_id, { where: "article", planned: p.status !== "published", at: p.published_at ?? 0, title: p.title, href: `/blog?article=${p.id}` });
  for (const p of db().prepare("SELECT media_id, targets, status, publish_at, results FROM social_posts WHERE workspace_id = ? ORDER BY publish_at DESC LIMIT 1000").all(ws) as PostRow[]) {
    const went = JSON.parse(p.results || "{}") as Record<string, { ok?: boolean }>;
    for (const where of JSON.parse(p.targets) as ("instagram" | "facebook" | "google" | "muse")[])
      if (p.status === "scheduled" || p.status === "ready" || went[where]?.ok) add(p.media_id, { where, planned: p.status === "scheduled" || p.status === "ready", at: p.publish_at, title: "", href: "/social" });
  }
  return all;
}

/** Which pieces are versions of one another: the newest stands on the shelf, the others behind it. */
function chains(ws: string) {
  const rows = db().prepare("SELECT id, status, media, parent_id FROM productions WHERE workspace_id = ? ORDER BY created_at, rowid").all(ws) as { id: string; status: string; media: string; parent_id: string | null }[];
  const up = new Map(rows.map((r) => [r.id, r.parent_id]));
  const first = (id: string) => {
    for (let n = 0; n < 60 && up.get(id); n++) id = up.get(id)!;
    return id;
  };
  const of = new Map<string, string>(), last = new Map<string, string>();
  for (const r of rows) {
    const root = first(r.id);
    last.set(root, r.status);
    for (const m of JSON.parse(r.media || "[]") as string[]) of.set(m, root);
  }
  /** The owner said no to it. */
  return { of, refused: (root: string) => last.get(root) === "rejected" };
}

const EMPTY = { title: "", text: "", asked: "", at: 0, shots: [], before: [], ai: false, state: "", uses: [], open: "", edit: "" } satisfies Omit<Piece, "id" | "shelf" | "what">;

/** Everything of the library: one piece for a carousel, and one for all the versions of a piece. */
async function fromLibrary(ws: string, uses: Map<string, Use[]>): Promise<Piece[]> {
  const line = chains(ws), logo = getBrandKit(ws), units = new Map<string, Row[]>(), all = library(ws);
  /** What the owner corrected on the studio's screen: every version leads back to the first. */
  const from = new Map(all.flatMap((r) => (r.m.replaces ? [[r.id, r.m.replaces] as const] : [])));
  const origin = (id: string) => {
    for (let n = 0; n < 60 && from.get(id); n++) id = from.get(id)!;
    return id;
  };
  const corrected = new Set([...from.keys()].map(origin));
  for (const r of all) {
    if (inside(r.m) || r.id === logo.logoMediaId || r.id === logo.iconMediaId) continue;
    const key = r.m.carousel ? `carousel:${r.m.carousel}` : r.id;
    units.set(key, [...(units.get(key) ?? []), r]);
  }
  const versions = new Map<string, Row[][]>();
  for (const [key, rows] of units) {
    const [r] = rows, root = line.of.get(r.id), as = r.m.format ?? "";
    if (root && line.refused(root)) continue;
    const chain = r.m.design && r.m.subject ? `design:${as}:${r.m.subject}` : root ? `made:${as}:${root}` : corrected.has(origin(r.id)) ? `again:${origin(r.id)}` : key;
    versions.set(chain, [...(versions.get(chain) ?? []), [...rows].sort(inOrder)]);
  }
  return Promise.all(
    [...versions.values()].map(async ([now, ...before]): Promise<Piece> => {
      const [r] = now, [shelf, what] = kindOf(r), ids = new Set(now.map((x) => x.id));
      const said = r.m.design ? r.m.subject ?? "" : r.m.carousel ? r.title.replace(/\s*\(\d+\/\d+\)$/, "") : r.m.generated ? "" : r.title;
      return {
        ...EMPTY, id: `media:${r.id}`, shelf, what, title: named(said), text: r.caption, asked: r.m.generated ? r.m.prompt ?? r.title : "", at: Math.max(...now.map((x) => x.created_at)), ai: !!(r.m.generated || r.m.aiPictures),
        shots: await Promise.all(now.map(shotOf)), before: await Promise.all(before.map((b) => shotOf(b[0]))), uses: [...ids].flatMap((id) => uses.get(id) ?? []),
        edit: shelf === "brand" ? "/brand" : r.m.parts || r.m.poster || (r.m.format === "reel" && !r.m.film) ? `/studio?piece=${r.id}` : "",
      };
    })
  );
}

function brandFiles(ws: string): Piece[] {
  const k = getBrandKit(ws);
  if (!hasBrandKit(ws) && !k.logoMediaId) return [];
  const mark = brandMark(ws);
  return (Object.keys(ASSETS) as (keyof typeof ASSETS)[]).map((kind) => {
    const { w, h } = ASSETS[kind], file = `/api/brand/asset/${kind}`;
    return { ...EMPTY, id: `brand:${kind}`, shelf: "brand", what: kind === "post" ? "opening" : kind, edit: "/brand", shots: [{ media: "", small: `/api/gallery/small/brand/${kind}?v=${mark}`, full: `${file}?v=${mark}`, file: `${file}?download=1&v=${mark}`, video: false, ratio: w / h }] };
  });
}

/** The site people see now, the one that waits for the owner, and what was drawn for them. */
async function fromSite(ws: string): Promise<Piece[]> {
  const s = getSiteSettings(ws), open = s.customDomain ? `https://${s.customDomain}` : `/p/${s.slug}`;
  const live = livePage(ws), online = s.enabled ? pageOnline(ws) : null, next = nextPage(ws), out: Piece[] = [];
  const site = async (p: Page, state: Piece["state"]): Promise<Piece> => {
    const at = p.card ? pictureAt(p.card) : null;
    return { ...EMPTY, id: `page:${p.id}`, shelf: "site", what: "site", at: p.updated, state, shots: at ? [siteShot(p.card, (await ratioOf(at.path)) || 1.9)] : [], open: state === "online" ? open : "", edit: "/site" };
  };
  if (next) out.push(await site(next, next.status === "making" ? "making" : "waiting"));
  if (online) out.push(await site(online, "online"));
  else if (s.enabled) {
    const hero = getMedia(ws, getSiteContent(ws).heroId);
    out.push({ ...EMPTY, id: "page:standard", shelf: "site", what: "page", state: "online", open, edit: "/site", shots: hero ? [await shotOf({ ...hero, m: {} })].map((x) => ({ ...x, media: "" })) : [] });
  }
  // Made and once online, and not now: the free month is over, or the site was closed.
  if (live && live.id !== online?.id) out.push(await site(live, "off"));
  const seen = new Set<string>();
  for (const p of [online, next, live]) {
    if (!p || p.status === "making") continue;
    const shown = new Set(onPage(p.files, picturesOf(p.id)).map((x) => x.name));
    for (const x of picturesOf(p.id)) {
      if (owned(x) || x.approved === false || !shown.has(x.name) || seen.has(x.file)) continue;
      seen.add(x.file);
      const drawn = byModel(x), up = p.id === online?.id;
      out.push({
        ...EMPTY, id: `picture:${x.file}`, shelf: "pictures", what: drawn ? "drawn" : "cutout", at: p.created, ai: drawn, state: drawn && x.approved === null && !up ? "waiting" : "", shots: [siteShot(x.file, x.w / x.h || 1)], edit: "/site",
        uses: up ? [{ where: "site", planned: false, at: 0, title: "", href: "/site" }] : [],
      });
    }
  }
  return out;
}

/** What is read and not only looked at, and videos that are kept elsewhere. */
function theRest(ws: string): Piece[] {
  const slug = getSiteSettings(ws).slug, all = <T>(sql: string) => db().prepare(sql).all(ws) as T[];
  const cover = (id: string): Shot[] => {
    const file = `/api/studio/media/${id}/file`;
    return id && getMedia(ws, id) ? [{ media: "", small: `/api/gallery/small/media/${id}`, full: file, file: `${file}?download=1`, video: false, ratio: ratios.get(id) ?? 1.5 }] : [];
  };
  return [
    ...all<{ id: string; slug: string; title: string; excerpt: string; cover_id: string; status: string; at: number }>("SELECT id, slug, title, excerpt, cover_id, status, coalesce(published_at, created_at) AS at FROM posts WHERE workspace_id = ? ORDER BY at DESC LIMIT 200").map(
      (p): Piece => ({ ...EMPTY, id: `article:${p.id}`, shelf: "articles", what: "article", title: p.title, text: p.excerpt, at: p.at, state: p.status === "published" ? "online" : "draft", shots: cover(p.cover_id), open: p.status === "published" ? `/p/${slug}/blog/${p.slug}` : "", edit: `/blog?article=${p.id}` })
    ),
    ...all<{ id: string; slug: string; name: string; published: number; at: number }>("SELECT id, slug, name, published, updated_at AS at FROM apps WHERE workspace_id = ? ORDER BY at DESC LIMIT 100").map(
      (a): Piece => ({ ...EMPTY, id: `app:${a.id}`, shelf: "apps", what: "app", title: a.name, at: a.at, state: a.published ? "online" : "draft", open: a.published ? `/a/${a.slug}` : "", edit: `/apps/${a.id}` })
    ),
    // What the team reads that came from a template or from the old website is no work of anybody's here.
    ...all<{ id: string; title: string; source: string; at: number }>("SELECT id, title, source, created_at AS at FROM docs WHERE workspace_id = ? AND source NOT IN ('template', 'website') ORDER BY at DESC LIMIT 100").map(
      (d): Piece => ({ ...EMPTY, id: `doc:${d.id}`, shelf: "docs", what: d.source === "recording" ? "summary" : "doc", title: d.title, at: d.at, edit: "/brain" })
    ),
    ...all<{ id: string; name: string; width: number; height: number; at: number }>("SELECT id, name, width, height, created_at AS at FROM videos WHERE workspace_id = ? ORDER BY at DESC LIMIT 50").map(
      (v): Piece => ({ ...EMPTY, id: `take:${v.id}`, shelf: "videos", what: "take", title: named(v.name), at: v.at, edit: "/studio#video", shots: [{ media: "", small: `/api/gallery/small/take/${v.id}`, full: `/api/gallery/take/${v.id}`, file: `/api/gallery/take/${v.id}?download=1`, video: true, ratio: v.width && v.height ? v.width / v.height : 9 / 16 }] })
    ),
    ...all<{ id: string; script: string; url: string; at: number }>("SELECT id, script, url, created_at AS at FROM twin_videos WHERE workspace_id = ? AND status = 'ready' AND url <> '' ORDER BY at DESC LIMIT 50").map(
      (v): Piece => ({ ...EMPTY, id: `twin:${v.id}`, shelf: "videos", what: "twin", text: v.script, at: v.at, open: v.url, edit: "/studio#video", ai: true })
    ),
  ];
}

export async function galleryOf(ws: string): Promise<Gallery> {
  const k = getBrandKit(ws), set = kitSet(k, workspaceLocale(ws) === "it" ? "it" : "he");
  const made = [...(await fromLibrary(ws, usesOf(ws))), ...(await fromSite(ws)), ...theRest(ws)].sort((a, b) => b.at - a.at);
  return { pieces: [...brandFiles(ws), ...made], brand: hasBrandKit(ws) ? { palette: paletteOf(k), fonts: [...new Set([family(set.display), family(set.body)])] } : null };
}

export const pieceOf = async (ws: string, id: string) => (await galleryOf(ws)).pieces.find((p) => isPiece(p, id)) ?? null;

const CALLED: Partial<Record<What, string>> = { story: "a story", carousel: "a carousel", reel: "a video", clip: "a clip cut from a video of theirs", photo: "a photo of theirs", drawn: "a picture drawn by AI", mark: "a logo file of theirs" };
/** Which piece the owner points at when they ask for a change from the gallery, as the team reads it after their words. */
export function noteAbout(ws: string, piece: string): string {
  const m = getMedia(ws, piece.replace(/^media:/, ""));
  if (!m) return "";
  const said = (s: string, most: number) => s.replace(/[[\]"]/g, " ").replace(/\s+/g, " ").trim().slice(0, most);
  const [shelf, what] = kindOf({ ...m, m: JSON.parse(m.meta || "{}") as Meta }), title = said(m.title, 160), text = said(m.caption, 500);
  const made = db().prepare("SELECT p.id FROM productions p, json_each(p.media) j WHERE p.workspace_id = ? AND j.value = ? ORDER BY p.created_at DESC LIMIT 1").get(ws, m.id) as { id: string } | undefined;
  const how = made ? ` It is piece ${made.id}: revise_piece changes it.` : shelf === "pictures" || shelf === "brand" ? "" : " It was made on the studio screen, so it has no piece id: a change to it is a new piece that keeps what the owner did not ask to change.";
  return `\n[From the gallery: the owner means ${CALLED[what] ?? "a post"}, media:${m.id}${title ? `, titled: ${title}` : ""}.${text ? ` The words that go with it: ${text}` : ""}${how} Whoever makes the change needs these ids: hand them on with the task.]`;
}

/** What deleting these means, as the owner is asked before it happens. */
export function beforeDeleting(ws: string, ids: string[], say: (key: string, vars?: Record<string, string | number>) => string) {
  const all = usesOf(ws), locale = workspaceLocale(ws), uses = ids.flatMap((id) => all.get(id) ?? []), words = new Set<string>();
  const plan = uses.filter((u) => u.planned && u.where !== "article").sort((a, b) => a.at - b.at)[0];
  if (plan) words.add(say("gallery.del.planned", { when: fmtWhen(locale, plan.at) }));
  for (const u of uses) {
    if (u.where === "logo") words.add(say("gallery.del.logo"));
    if (u.where === "site") words.add(say(pageOnline(ws) ? "gallery.del.site" : "gallery.del.page"));
    if (u.where === "article") words.add(say("gallery.del.article", { title: u.title }));
  }
  return [...words, say(ids.length > 1 ? "gallery.del.askAll" : words.size ? "gallery.del.askStill" : "gallery.del.ask", { n: ids.length })].join(" ");
}
export function deletePieces(ws: string, ids: string[]) {
  for (const id of ids) deleteMedia(ws, id);
}

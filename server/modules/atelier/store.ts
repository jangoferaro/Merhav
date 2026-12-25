/**
 * Where the pages our designer builds are kept: every try is a version of its own (being made, waiting for the owner,
 * online, or replaced), with its files, its plan and its pictures. The pictures are files with random names; a version
 * made out of another shares them, and a file goes when no version shows it any more.
 *
 * What the owner gave (photos, and the answer about pictures made with AI) is kept apart from the pages: it is theirs to
 * change or take back at any time.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ENV } from "../../env";
import { db, newId, now, tx } from "../../db";
import { UserError } from "../../errors";
import { workspaceLocale } from "../../locale";
import { ownerIsAdmin, workspacePlan } from "../../plans";
import { SITE_GIFT_DAYS } from "../../../shared/plans";
import { parseProfile } from "../../../shared/profile";
import { wsText } from "../../locale";
import { brandFor } from "../../../shared/brand";
import { isFar, isLook, NO_WISH, settled, type Wish } from "../../../shared/siteLook";
import { hideAccessSecretsDeep } from "../accessSecrets";
import { joinedSince } from "../brandStart";
import type { Told } from "../facts";
import { siteBase } from "../seo";
import { getSiteContent, publicSite, siteAt } from "../site";
import { getMedia, mediaPath } from "../studio";
import type { Fault } from "./browser";
import { forPhone, lostMarks, NO_FILES, waHref, type Facts, type Files, type L, type Picture, type Service } from "./page";

/** The platform owner's own business: its owner's address is one of ADMIN_EMAILS, or its page is named in SITE_WORKSHOP_FOR ("one-page, another"). */
export const ourOwn = (ws: string) => ownerIsAdmin(ws) || (process.env.SITE_WORKSHOP_FOR ?? "").split(",").some((s) => !!s.trim() && siteAt(s.trim())?.id === ws);
/**
 * Who the designer works for. Nobody, unless SITE_WORKSHOP is set. "own": the platform owner's own business, as the
 * first step. "paying": also those who joined since the new pages, and building and changing are for whoever pays
 * (`locked`); what is online stays online. "1": the same, without asking who pays. A business that was here before finds
 * nothing changed.
 */
export const workshopOn = (ws: string) => {
  const to = process.env.SITE_WORKSHOP ?? "";
  return /^(own|paying|1)$/.test(to) && (ourOwn(ws) || (to !== "own" && joinedSince(ws)));
};
/** What a business in its free month may have of this work, in dollars. Nought, as long as nobody decided otherwise. */
export const trialUsd = () => Number(process.env.SITE_TRIAL_USD) || 0;
/** In its free month, where that month has some of this work too. */
export const freeMonth = (ws: string) => !!trialUsd() && !ourOwn(ws) && workspacePlan(ws).trial;
/** On a plan of its own: not in the free month, and not after it. Where nobody asks who pays, everybody is. */
function onPlan(ws: string) {
  if (process.env.SITE_WORKSHOP !== "paying" || ourOwn(ws)) return true;
  const { plan, trial } = workspacePlan(ws);
  return plan !== "free" && plan !== "personal" && !trial;
}
/** A page like this costs us dollars: with SITE_WORKSHOP=paying a trial sees what it would get, and has the standard page. Where trials are open too, a trial is one that has confirmed its mail. */
export function locked(ws: string) {
  if (onPlan(ws)) return false;
  const { plan, trial } = workspacePlan(ws);
  return plan === "personal" || !trial || !trialUsd() || !(db().prepare("SELECT trial_full FROM workspaces WHERE id = ?").get(ws) as { trial_full: number }).trial_full;
}

/**
 * "taken": the owner took their pictures back, and it was made out of them. "gone": newer versions took its place. Of
 * both only this line is left, so that what a business asked for in a month is still known.
 */
export type Status = "making" | "ready" | "live" | "old" | "failed" | "taken" | "gone";
export const MONTH = 30 * 86_400_000;
/** What the designer is doing now, as the owner sees it. */
export type Stage = "waiting" | "idea" | "search" | "pictures" | "building" | "looking" | "trying" | "eyes" | "again" | "";
/** Where on the page the owner pointed: which screen, how far down (0 to 1), where on the screen (0 to 1), and what lies there, from the front to the back. */
export type Spot = { screen: "phone" | "computer"; way: number; x: number; y: number; things: string[] };
export type Page = { id: string; ws: string; version: number; status: Status; stage: Stage; ask: string; /** `ask` is no wish but something that does not work: ours to put right, and not counted as a change. */ wrong: { spot?: Spot; /** The platform's people sent the designer: it is on us, and takes nothing from what the business has. */ ours?: true } | null; /** The kind of site and how far its idea goes, as the owner chose before it was built; a change keeps them. */ wish: Wish; /** Made in the free month (`asleep`): 0 when it was not, or when they are on a plan by now. */ trial: number; plan: string; files: Files; /** The version that worked before the round now going on, to go back to. */ stood: Files | null; /** The services as they were when the page was built. */ facts: { services: Service[]; /** What moved in the profile since the version this one is made from, in words. */ moved?: string }; eyes: string; faults: Fault[]; /** The picture a shared link shows. */ card: string; tries: number; created: number; updated: number };
export type Kept = Picture & { file: string; /** The owner's upload it is. */ media: string; approved: boolean | null; note: string };

const wishFrom = (look: unknown, far: unknown): Wish => ({ look: isLook(look) ? look : "", far: isFar(far) ? far : NO_WISH.far });
type PageRow = { id: string; workspace_id: string; version: number; status: Status; stage: Stage; ask: string; wrong: string; look: string; far: number; trial: number; plan: string; files: string; facts: string; eyes: string; faults: string; stood: string; card: string; tries: number; created_at: number; updated_at: number };
const pageOf = (r: PageRow): Page => ({
  id: r.id, ws: r.workspace_id, version: r.version, status: r.status, stage: r.stage, ask: r.ask, wrong: r.wrong ? (JSON.parse(r.wrong) as NonNullable<Page["wrong"]>) : null, wish: wishFrom(r.look, r.far), trial: r.trial, plan: r.plan, eyes: r.eyes, card: r.card, tries: r.tries, created: r.created_at, updated: r.updated_at,
  files: { ...NO_FILES, ...(JSON.parse(r.files) as Partial<Files>) },
  facts: { services: [], ...(JSON.parse(r.facts) as Partial<Page["facts"]>) },
  faults: JSON.parse(r.faults) as Fault[],
  stood: r.stood ? (JSON.parse(r.stood) as Files) : null,
});

export const getPage = (ws: string, id: string) => {
  const r = db().prepare("SELECT * FROM site_pages WHERE id = ? AND workspace_id = ?").get(id, ws) as PageRow | undefined;
  return r ? pageOf(r) : null;
};
/** Newest first. */
export const pagesOf = (ws: string) => (db().prepare("SELECT * FROM site_pages WHERE workspace_id = ? ORDER BY version DESC").all(ws) as PageRow[]).map(pageOf);
/**
 * A page made in the free month is online for that month, and after it with a plan. Until there is one, visitors see the
 * standard page and this one is kept as it is; the day they are on a plan it is back, without anybody doing anything.
 */
export const asleep = (p: Page) => p.trial > 0 && !onPlan(p.ws) && !workspacePlan(p.ws).trial && !filesOwned(p.ws);
/** The files of the site are theirs: bought, or a year on Business. Such a site stays online here too, plan or not. */
export function filesOwned(ws: string) {
  const r = db().prepare("SELECT plan, plan_since, site_owned FROM workspaces WHERE id = ?").get(ws) as { plan: string; plan_since: number; site_owned: number } | undefined;
  return !!r && (r.site_owned > 0 || (r.plan === "business" && r.plan_since > 0 && now() - r.plan_since >= SITE_GIFT_DAYS * 86_400_000));
}
/** The same for whoever tells the owner: the day the free month ends for their site, made or not made yet, and whether it is over. Null: nothing of the kind. */
export function freeUntil(ws: string): { until: number; over: boolean } | null {
  const { trial, trialEndsAt } = workspacePlan(ws), p = livePage(ws) ?? nextPage(ws);
  if (p ? !p.trial || onPlan(ws) || filesOwned(ws) : !freeMonth(ws) || locked(ws)) return null;
  return { until: trialEndsAt ?? 0, over: !trial };
}
/** The page the public sees now, when it is one of ours; null when it is the standard one. */
export const pageOnline = (ws: string): Page | null => {
  const p = workshopOn(ws) ? livePage(ws) : null;
  if (p && asleep(p)) return null;
  // A page nobody can write from is worse than the standard one, which says what is missing.
  return p && waHref(factsOf(ws), "") ? p : null;
};
export const livePage = (ws: string) => {
  const r = db().prepare("SELECT * FROM site_pages WHERE workspace_id = ? AND status = 'live' ORDER BY version DESC LIMIT 1").get(ws) as PageRow | undefined;
  return r ? pageOf(r) : null;
};
/** What the owner has to look at besides the page that is online: the one being made, or made and not yet online. */
export const nextPage = (ws: string) => {
  const online = livePage(ws)?.version ?? 0;
  return pagesOf(ws).find((p) => (p.status === "making" || p.status === "ready") && p.version > online) ?? null;
};
/** Pages of free months, by the clock (team.ts): whoever is on a plan by now has theirs like every customer, whatever comes after. */
export function trialPages() {
  const all = db().prepare("SELECT id, workspace_id AS ws, status, trial FROM site_pages WHERE trial > 0").all() as Pick<Page, "id" | "ws" | "status" | "trial">[];
  const theirs = (p: { ws: string }) => onPlan(p.ws) || filesOwned(p.ws);
  for (const p of all) if (theirs(p)) markTrial(p.id, 0);
  return all.filter((p) => !theirs(p));
}
/** 0: theirs for good. 2: they heard that the month ends. 3: that it is over. */
export const markTrial = (id: string, now: 0 | 2 | 3) => void db().prepare("UPDATE site_pages SET trial = ? WHERE id = ?").run(now, id);
export const pagesBeingMade = () => (db().prepare("SELECT * FROM site_pages WHERE status = 'making' ORDER BY created_at").all() as PageRow[]).map(pageOf);

/** A new version: empty, or everything of an earlier one with what the owner asks to change. */
export function newPage(ws: string, o: { from?: Page; ask?: string; wrong?: Page["wrong"] } = {}): Page {
  const id = newId(), at = now(), start = o.from ? inPlace(o.from) : { files: NO_FILES, moved: "" }, wish = o.from?.wish ?? settled(wishOf(ws));
  tx(db(), () => {
    const v = (db().prepare("SELECT max(version) AS v FROM site_pages WHERE workspace_id = ?").get(ws) as { v: number | null }).v ?? 0;
    db()
      .prepare("INSERT INTO site_pages (id, workspace_id, version, status, stage, ask, wrong, look, far, trial, plan, files, facts, created_at, updated_at) VALUES (?,?,?,'making','waiting',?,?,?,?,?,?,?,?,?,?)")
      .run(id, ws, v + 1, o.ask ?? "", o.wrong ? JSON.stringify(o.wrong) : "", wish.look, wish.far, onPlan(ws) ? 0 : o.from?.trial ?? 1, o.from?.plan ?? "", JSON.stringify(start.files), JSON.stringify({ services: [], moved: start.moved }), at, at);
    if (o.from) db().prepare("INSERT INTO site_page_pictures (page_id, workspace_id, name, file, w, h, mime, origin, cut, face, sold, about, made_from, media_id, approved, note) SELECT ?, workspace_id, name, file, w, h, mime, origin, cut, face, sold, about, made_from, media_id, approved, note FROM site_page_pictures WHERE page_id = ?").run(id, o.from.id);
  });
  return getPage(ws, id)!;
}
const COLUMNS = { status: (v: Status) => v, stage: (v: Stage) => v, plan: (v: string) => v, eyes: (v: string) => v, tries: (v: number) => v, files: (v: Files) => JSON.stringify(v), stood: (v: Files | null) => (v ? JSON.stringify(v) : ""), facts: (v: Page["facts"]) => JSON.stringify(v), faults: (v: Fault[]) => JSON.stringify(v.slice(0, 60)) } as const;
export function savePage(id: string, set: Partial<Pick<Page, keyof typeof COLUMNS>>) {
  const keys = Object.keys(set) as (keyof typeof COLUMNS)[];
  if (keys.length) db().prepare(`UPDATE site_pages SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => (COLUMNS[k] as (v: unknown) => string | number)(set[k])), now(), id);
}

// ---- Pictures of a page --------------------------------------------------------------------------------------------

const FILE = /^[a-f0-9]{32}\.(?:webp|jpg|png)$/;
const dirOf = (ws: string) => {
  if (!/^[\w-]{1,80}$/.test(ws)) throw new Error("bad workspace id");
  const d = path.join(ENV.dataDir, "pages", ws);
  fs.mkdirSync(d, { recursive: true });
  return d;
};
type PictureRow = { page_id: string; workspace_id: string; name: string; file: string; w: number; h: number; mime: string; origin: Picture["origin"]; cut: number; face: number; sold: number; about: string; made_from: string; media_id: string; approved: number | null; note: string };
const keptOf = (r: PictureRow): Kept => ({ name: r.name, file: r.file, w: r.w, h: r.h, mime: r.mime, origin: r.origin, cut: !!r.cut, face: !!r.face, sold: !!r.sold, about: r.about, from: JSON.parse(r.made_from) as string[], media: r.media_id, approved: r.approved === null ? null : !!r.approved, note: r.note });

export const picturesOf = (page: string) => (db().prepare("SELECT * FROM site_page_pictures WHERE page_id = ? ORDER BY rowid").all(page) as PictureRow[]).map(keptOf);
export function pictureData(ws: string, file: string): Buffer | null {
  if (!FILE.test(file)) return null;
  const p = path.join(dirOf(ws), file);
  return fs.existsSync(p) ? fs.readFileSync(p) : null;
}
/** A picture by its address alone: the name of the file cannot be guessed. */
export function pictureAt(file: string): { path: string; mime: string } | null {
  if (!FILE.test(file)) return null;
  const r = db().prepare("SELECT workspace_id, mime FROM site_page_pictures WHERE file = ? UNION ALL SELECT workspace_id, 'image/jpeg' FROM site_pages WHERE card = ? LIMIT 1").get(file, file) as { workspace_id: string; mime: string } | undefined;
  const p = r && path.join(dirOf(r.workspace_id), file);
  return r && p && fs.existsSync(p) ? { path: p, mime: r.mime } : null;
}
const phoneFile = (p: string) => p.replace(/\.\w+$/, "-phone.webp");
/** The same picture for a phone: made when the first phone asks for it, and kept beside the whole one. */
export async function pictureForPhone(p: { path: string }): Promise<string> {
  const small = phoneFile(p.path);
  if (!fs.existsSync(small)) {
    const half = `${small}.${newId()}`;
    fs.writeFileSync(half, await forPhone(fs.readFileSync(p.path)));
    // Taken back in the meantime: nothing of it stays.
    if (fs.existsSync(p.path)) fs.renameSync(half, small);
    else fs.rmSync(half, { force: true });
  }
  return small;
}
/** Files no version shows any more. */
function sweep(ws: string, files: string[]) {
  for (const f of new Set(files)) if (FILE.test(f) && !db().prepare("SELECT 1 FROM site_page_pictures WHERE file = ? UNION ALL SELECT 1 FROM site_pages WHERE card = ? LIMIT 1").get(f, f)) for (const x of [f, phoneFile(f)]) fs.rmSync(path.join(dirOf(ws), x), { force: true });
}
const newFile = (ws: string, data: Buffer, ext: string) => {
  const file = `${crypto.randomBytes(16).toString("hex")}.${ext}`;
  fs.writeFileSync(path.join(dirOf(ws), file), data);
  return file;
};
/** Keeps a picture under its name; one of the same name is replaced, and the owner is asked about the new one. */
export function keepPicture(page: Pick<Page, "id" | "ws">, p: Picture, data: Buffer, media = "") {
  const file = newFile(page.ws, data, { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" }[p.mime] ?? "webp");
  const was = db().prepare("SELECT file FROM site_page_pictures WHERE page_id = ? AND name = ?").get(page.id, p.name) as { file: string } | undefined;
  db()
    .prepare("INSERT OR REPLACE INTO site_page_pictures (page_id, workspace_id, name, file, w, h, mime, origin, cut, face, sold, about, made_from, media_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(page.id, page.ws, p.name, file, p.w, p.h, p.mime, p.origin, p.cut ? 1 : 0, p.face ? 1 : 0, p.sold ? 1 : 0, p.about.slice(0, 2000), JSON.stringify(p.from ?? []), media);
  if (was) sweep(page.ws, [was.file]);
}
/** What the owner wrote under a photo of theirs. */
export const sayAbout = (page: Pick<Page, "id">, media: string, about: string) => void db().prepare("UPDATE site_page_pictures SET about = ? WHERE page_id = ? AND media_id = ? AND origin = 'owner'").run(about.slice(0, 2000), page.id, media);
export function dropPicture(page: Pick<Page, "id" | "ws">, name: string) {
  const was = db().prepare("SELECT file FROM site_page_pictures WHERE page_id = ? AND name = ?").get(page.id, name) as { file: string } | undefined;
  db().prepare("DELETE FROM site_page_pictures WHERE page_id = ? AND name = ?").run(page.id, name);
  if (was) sweep(page.ws, [was.file]);
}
/** What a shared link shows: the first screen, photographed. */
export function keepCard(page: Pick<Page, "id" | "ws">, jpg: Buffer) {
  const was = (db().prepare("SELECT card FROM site_pages WHERE id = ?").get(page.id) as { card: string } | undefined)?.card;
  db().prepare("UPDATE site_pages SET card = ? WHERE id = ?").run(newFile(page.ws, jpg, "jpg"), page.id);
  if (was) sweep(page.ws, [was]);
}
export const judgePicture = (page: string, name: string, approved: boolean | null, note = "") => db().prepare("UPDATE site_page_pictures SET approved = ?, note = ? WHERE page_id = ? AND name = ?").run(approved === null ? null : approved ? 1 : 0, note.slice(0, 400), page, name).changes > 0;
export function deletePage(p: Page) {
  const files = [...picturesOf(p.id).map((x) => x.file), p.card].filter(Boolean);
  tx(db(), () => {
    db().prepare("DELETE FROM site_page_pictures WHERE page_id = ?").run(p.id);
    db().prepare("DELETE FROM site_pages WHERE id = ?").run(p.id);
  });
  sweep(p.ws, files);
}
/** Its pictures, code and card go; the line that it was made stays. */
function emptyPage(p: Page, status: Status) {
  const files = [...picturesOf(p.id).map((x) => x.file), p.card].filter(Boolean);
  tx(db(), () => {
    db().prepare("DELETE FROM site_page_pictures WHERE page_id = ?").run(p.id);
    db().prepare("UPDATE site_pages SET card = '' WHERE id = ?").run(p.id);
    savePage(p.id, { status, stage: "", files: NO_FILES, stood: null });
  });
  sweep(p.ws, files);
}
/** Only the last few versions are kept beside the one online: each holds megabytes of pictures. Of the others the line stays for a month. */
export function forgetOldPages(ws: string, keep = 4) {
  const all = pagesOf(ws), since = now() - MONTH, are = (...s: Status[]) => all.filter((p) => s.includes(p.status));
  for (const p of [...are("old").slice(keep), ...are("failed").slice(1), ...are("taken", "gone")]) {
    if (p.created < since) deletePage(p);
    else if (p.files.body) emptyPage(p, p.status === "old" ? "gone" : p.status);
  }
}
/** A newer version is there to look at: the ones before it that were never put online are earlier versions now. */
export const passOver = (p: Page) => db().prepare("UPDATE site_pages SET status = 'old' WHERE workspace_id = ? AND status = 'ready' AND version < ?").run(p.ws, p.version);

// ---- What the owner gives ------------------------------------------------------------------------------------------

export const KINDS = ["me", "place", "work", "product"] as const;
export type Kind = (typeof KINDS)[number];
export type Photo = { id: string; kind: Kind; about: string };
export const MOST_PHOTOS = 20;
export const photosOf = (ws: string) =>
  db().prepare("SELECT p.media_id AS id, p.kind, p.about FROM site_photos p JOIN media m ON m.id = p.media_id AND m.workspace_id = p.workspace_id WHERE p.workspace_id = ? ORDER BY p.created_at, p.rowid").all(ws) as Photo[];
export async function addPhoto(ws: string, p: Photo) {
  const m = getMedia(ws, p.id);
  if (!m || !/^image\//.test(m.mime)) throw new UserError("err.imageType");
  // Small photos make a stranger's face: what is missing in them is made up.
  const size = await (await import("sharp")).default(mediaPath(m)).metadata().catch(() => null);
  if (!size?.width || Math.min(size.width, size.height ?? 0) < (p.kind === "me" ? 600 : 400)) throw new UserError("sitePage.err.small");
  if (photosOf(ws).filter((x) => x.id !== p.id).length >= MOST_PHOTOS) throw new UserError("sitePage.err.photos", { n: MOST_PHOTOS });
  db().prepare("INSERT INTO site_photos (workspace_id, media_id, kind, about, created_at) VALUES (?,?,?,?,?) ON CONFLICT(workspace_id, media_id) DO UPDATE SET kind = excluded.kind, about = excluded.about").run(ws, p.id, p.kind, p.about.trim().slice(0, 200), now());
}
export const removePhoto = (ws: string, id: string) => db().prepare("DELETE FROM site_photos WHERE workspace_id = ? AND media_id = ?").run(ws, id).changes > 0;

/** Pictures made with AI: also out of my photos; only things and places, never me; none. "" : not asked yet. */
export type AiChoice = "me" | "things" | "none" | "";
export const PURPOSE = "site_photos_ai";
export const aiChoice = (ws: string) => (db().prepare("SELECT site_ai FROM workspaces WHERE id = ?").get(ws) as { site_ai: AiChoice } | undefined)?.site_ai ?? "";
/**
 * The owner's answer. "me" is a consent about their own likeness, so what they read is kept with it (GDPR art. 7), and
 * taking it back is as easy: every picture made out of their photos goes at once, also from the page that is online,
 * which is then taken down until it is made again without them. Returns whether that happened.
 */
export function chooseAi(ws: string, choice: Exclude<AiChoice, "">, said: { text: string; by: string }): { tookDown: boolean } {
  const locale = workspaceLocale(ws), before = aiChoice(ws);
  let tookDown = false;
  const files: string[] = [], taken = new Set<string>();
  tx(db(), () => {
    db().prepare("UPDATE workspaces SET site_ai = ? WHERE id = ?").run(choice, ws);
    if (choice === "me") {
      if (before !== "me") db().prepare("INSERT INTO consents (id, workspace_id, purpose, granted, text, locale, user_agent, created_at) VALUES (?,?,?,1,?,?,?,?)").run(newId(), ws, PURPOSE, said.text.slice(0, 2000), locale, `user:${said.by}`, now());
      return;
    }
    db().prepare("UPDATE consents SET withdrawn_at = ? WHERE workspace_id = ? AND purpose = ? AND withdrawn_at IS NULL").run(now(), ws, PURPOSE);
    const mine = db().prepare("SELECT page_id, name, file FROM site_page_pictures WHERE workspace_id = ? AND origin = 'from-owner'").all(ws) as { page_id: string; name: string; file: string }[];
    for (const m of mine) {
      files.push(m.file);
      db().prepare("DELETE FROM site_page_pictures WHERE page_id = ? AND name = ?").run(m.page_id, m.name);
      const p = db().prepare("SELECT status FROM site_pages WHERE id = ?").get(m.page_id) as { status: Status } | undefined;
      if (p?.status === "live") tookDown = true;
      if (!p || p.status === "making" || p.status === "failed") continue;
      db().prepare("UPDATE site_pages SET status = 'taken', stage = '', updated_at = ? WHERE id = ?").run(now(), m.page_id);
      taken.add(m.page_id);
    }
  });
  sweep(ws, files);
  for (const p of pagesOf(ws)) if (taken.has(p.id)) emptyPage(p, "taken");
  return { tookDown };
}

/** The kind of site they asked for, and how far its idea may go: for the next page that is built from nothing. */
export const wishOf = (ws: string): Wish => {
  const r = db().prepare("SELECT site_look, site_far FROM workspaces WHERE id = ?").get(ws) as { site_look: string; site_far: number } | undefined;
  return wishFrom(r?.site_look, r?.site_far);
};
export const chooseLook = (ws: string, w: Wish) => void db().prepare("UPDATE workspaces SET site_look = ?, site_far = ? WHERE id = ?").run(w.look, w.far, ws);
/** What else they ask for on it, in their own words: written on the screen, or said to the team, a line each time. */
export const wordsOf = (ws: string) => (db().prepare("SELECT site_words FROM workspaces WHERE id = ?").get(ws) as { site_words: string } | undefined)?.site_words ?? "";
export const WORDS = 2000;
export const keepWords = (ws: string, words: string) => void db().prepare("UPDATE workspaces SET site_words = ? WHERE id = ?").run(words.trim().slice(-WORDS), ws);

// ---- The facts -----------------------------------------------------------------------------------------------------

const row = (ws: string) => db().prepare("SELECT name, business_description, profile, created_at FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string; profile: string; created_at: number };
export const localeOf = (ws: string): L => (workspaceLocale(ws) === "it" ? "it" : "he");
/** What a page may show of a business: what is public about it, without entry codes. */
export function factsOf(ws: string): Facts {
  const s = publicSite(ws), p = parseProfile(row(ws).profile), locale = localeOf(ws), base = siteBase(ws);
  // The articles, and the page in other languages, are pages of ours: a visitor reaches them from the small links.
  const article = db().prepare("SELECT slug FROM posts WHERE workspace_id = ? AND status = 'published' ORDER BY published_at DESC LIMIT 1").get(ws) as { slug: string } | undefined;
  return hideAccessSecretsDeep(ws, {
    name: s.business, locale, phone: s.phone, email: s.email, hours: s.hours, address: s.address, area: s.serviceArea,
    services: p.services.filter((x) => x.name.trim()).map((x) => ({ name: x.name, price: x.price, duration: x.duration, notes: x.notes })),
    faq: s.faq.map((x) => ({ q: x.q, a: x.a })),
    book: s.bookingPath ?? s.externalBooking ?? s.contactFormPath ?? "",
    chat: s.widgetToken ? `/w/${s.widgetToken}` : "",
    links: [
      { label: wsText(ws, "privacy.link"), href: s.privacy.url },
      ...(s.vat ? [{ label: wsText(ws, "site.vat", { vat: s.vat }), href: "" }] : []),
      ...(article ? [{ label: wsText(ws, "blog.title"), href: `${base}/blog/${encodeURIComponent(article.slug)}` }] : []),
      ...s.languages.slice(1).map((l) => ({ label: l.label, href: `${base}?lang=${encodeURIComponent(l.code)}` })),
      ...(s.branding ? [{ label: wsText(ws, "common.poweredBy", { brand: brandFor(ENV.market).name }), href: ENV.publicUrl || "/" }] : []),
    ],
  });
}
/**
 * The facts for a page that was built earlier. The page knows a service by its place in the list, so each place keeps
 * the service it was built for, wherever that one stands in the profile now and whatever it costs now: a price can
 * never slip under another name. One that is gone from the profile stays as it was until the page is changed (`stale`).
 */
export function factsFor(page: Page): { facts: Facts; stale: boolean } {
  const facts = factsOf(page.ws), then = page.facts.services;
  if (!then.length) return { facts, stale: false };
  const today = facts.services, at = whereNow(then, today), fresh = today.filter((_, i) => !at.includes(i));
  return { facts: { ...facts, services: [...then.map((s, n) => today[at[n]] ?? s), ...fresh] }, stale: fresh.length > 0 || at.includes(-1) };
}
/** Where each service of an earlier list stands in today's: by its name; else, the same place with a name nobody else had (renamed); -1 when it is gone. */
function whereNow(then: Service[], today: Service[]): number[] {
  const key = (s: Service) => s.name.trim().toLowerCase(), free = new Set(today.keys());
  const take = (i: number | undefined) => (i !== undefined && free.delete(i) ? i : -1);
  const byName = then.map((s) => take([...free].find((i) => key(today[i]) === key(s))));
  return byName.map((i, n) => (i >= 0 ? i : take(n)));
}
/** The files of an earlier version with each {{service.N.…}} pointing at the same service in today's list, and what moved, in words for the designer. */
function inPlace(page: Page): { files: Files; moved: string } {
  const then = page.facts.services, today = factsOf(page.ws).services, at = whereNow(then, today);
  const fresh = today.map((s, i) => ({ s, i })).filter(({ i }) => !at.includes(i));
  if (!then.length || (!fresh.length && at.every((i, n) => i === n))) return { files: page.files, moved: "" };
  const move = (t: string) => t.replace(/\{\{\s*service\.(\d+)\./g, (all, n: string) => (at[Number(n) - 1] === undefined ? all : `{{service.${at[Number(n) - 1] < 0 ? "gone" : at[Number(n) - 1] + 1}.`));
  const f = page.files, says = [
    ...at.flatMap((i, n) => (i < 0 ? [`service ${n + 1} (${then[n].name}) is not offered any more: take it off the page`] : i !== n ? [`service ${n + 1} (${then[n].name}) is now number ${i + 1}: the marks were moved, but look at SITE.services[…] in your js`] : [])),
    ...fresh.map(({ s, i }) => `new: service ${i + 1}, ${[s.name, s.price, s.duration, s.notes].filter(Boolean).join(" | ")}`),
  ];
  return { files: { ...f, title: move(f.title), description: move(f.description), body: move(f.body), css: move(f.css) }, moved: says.join("; ") };
}
/** Marks in the page's files that lead nowhere with today's facts. */
export const lostOn = (page: Page, facts: Facts, pictures: Picture[]) => [page.files.body, page.files.css, page.files.title, page.files.description].flatMap((t) => lostMarks(t, facts, pictures));
/** Everything the owner told us, for holding the words of the page against it: what they asked for on the way too, and what they wrote under a photo. */
export function toldOf(ws: string): Told {
  const w = row(ws), more = [wordsOf(ws), ...pagesOf(ws).map((p) => p.ask), ...photosOf(ws).map((p) => p.about)].filter(Boolean).join("\n");
  return { name: w.name, about: w.business_description, profile: parseProfile(w.profile), content: getSiteContent(ws), locale: localeOf(ws), joined: w.created_at, more };
}

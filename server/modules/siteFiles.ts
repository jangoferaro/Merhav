/**
 * The site our designer built, as a folder its owner takes along: bought once, or theirs after a year on Business. It
 * stands on any hosting without us: the page, its pictures and its letters. What only works here (the chat, the booking
 * page, the articles) leads to WhatsApp instead or is left out, so nothing on it leads back to a place they left.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { FONTS } from "../../shared/brandkit";
import { SITE_GIFT_DAYS, SITE_PRICE } from "../../shared/plans";
import { db, logActivity, now } from "../db";
import { ENV } from "../env";
import { workspaceLocale, wsText } from "../locale";
import { sendMail } from "../mailer";
import { ownerIsAdmin, workspacePlan } from "../plans";
import { zip } from "../zip";
import { factsFor, filesOwned, livePage, pictureData, picturesOf, workshopOn, type Page } from "./atelier/store";
import { assemble, lettersCss, lettersOf, onPage, waHref, type Facts } from "./atelier/page";
import { brandFontFile } from "./brandkit";
import { ownerEmail } from "./ownerline";
import { publicSite } from "./site";

const require = createRequire(import.meta.url);
const EXTRA = path.join(import.meta.dirname, "..", "fonts", "extra");
const KIND: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** The facts as they stand on a page that is on its own: nothing leads to a page of ours. */
const alone = ({ ws, files }: Page, f: Facts): Facts => {
  // A page that has a way to the booking page or the chat keeps a way to write, also when that one is switched off by now.
  const has = (k: string) => new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}`).test(files.body);
  const write = waHref(f, ""), theirs = publicSite(ws).externalBooking ?? "";
  return { ...f, book: f.book && f.book === theirs ? theirs : f.book || has("book") ? write : "", chat: f.chat || has("chat") ? write : "", links: f.links.filter((l) => !l.href) };
};

const missing = (what: string): never => {
  throw new Error(`a picture of the page is missing: ${what}`);
};
/** Every file of the folder. */
export function filesOf(page: Page): { name: string; data: Buffer }[] {
  const facts = alone(page, factsFor(page).facts), pictures = onPage(page.files, picturesOf(page.id));
  const out: { name: string; data: Buffer }[] = [];
  const nameOf = new Map(pictures.map((p) => [p.name, `images/${p.name}.${KIND[p.mime] ?? path.extname(p.file).slice(1)}`]));
  const letters = lettersOf(page.files.css, facts.locale), used = new Set<string>();
  const css = lettersCss(letters, (pkg, file) => {
    used.add(`${pkg}/${file}`);
    return `fonts/${file}`;
  });
  const html = assemble(page.files, facts, pictures, { img: (name) => nameOf.get(name) ?? "" }, { letters: css });
  out.push({ name: "index.html", data: Buffer.from(html, "utf8") });
  for (const p of pictures) out.push({ name: nameOf.get(p.name)!, data: pictureData(page.ws, p.file) ?? missing(p.name) });
  for (const x of used) {
    const [pkg, file] = x.split("/"), data = brandFontFile(pkg, file);
    if (!data) throw new Error(`a letter of the page is missing: ${x}`);
    out.push({ name: `fonts/${file}`, data });
  }
  // The letters are free to use and to pass on, with their licence beside them.
  for (const id of letters) if (!("local" in FONTS[id])) out.push({ name: `fonts/licences/${id}.txt`, data: fs.readFileSync(path.join(path.dirname(require.resolve(`@fontsource/${id}/package.json`)), "LICENSE")) });
  if (letters.some((id) => "local" in FONTS[id])) for (const f of ["LICENSES.md", "OFL-1.1.txt", "GPL-2.0.txt"]) out.push({ name: `fonts/licences/${f}`, data: fs.readFileSync(path.join(EXTRA, f)) });
  out.push({ name: "README.txt", data: Buffer.from(`\ufeff${wsText(page.ws, "siteFiles.readme", { business: facts.name })}\n`, "utf8") });
  return out;
}
export const folderOf = (page: Page) => zip(filesOf(page));

const asked = (ws: string) => !!db().prepare("SELECT 1 FROM billing_checkouts WHERE lp_id = ? AND created_at > ?").get(`asked:${ws}:site`, now() - 30 * 864e5);
/** What the plan page shows: null for whoever our designer does not work for. */
export function siteFilesView(ws: string) {
  if (!workshopOn(ws)) return null;
  const { plan, trial } = workspacePlan(ws), live = livePage(ws);
  const since = (db().prepare("SELECT plan_since AS s FROM workspaces WHERE id = ?").get(ws) as { s: number }).s;
  return {
    price: SITE_PRICE[workspaceLocale(ws)],
    // "none": there is no site of theirs online yet, so there is nothing to take.
    state: !live ? ("none" as const) : filesOwned(ws) ? ("yours" as const) : asked(ws) ? ("asked" as const) : ("can" as const),
    gift: plan === "business" && !trial && !ownerIsAdmin(ws) && since ? since + SITE_GIFT_DAYS * 864e5 : null,
  };
}

/** Nobody can pay online yet: the owner asks, and we write back. Asked again within a week, it is the same request. */
export async function askForFiles(ws: string, by: { name: string; email: string; phone: string }) {
  const fresh = db()
    .prepare("INSERT INTO billing_checkouts (lp_id, workspace_id, plan, amount, status, created_at, provider) VALUES (?,?,'site',0,'asked',?,'asked') ON CONFLICT(lp_id) DO UPDATE SET created_at = excluded.created_at WHERE billing_checkouts.created_at < excluded.created_at - 604800000")
    .run(`asked:${ws}:site`, ws, now()).changes;
  if (!fresh) return;
  const { name: business } = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string };
  const about = { business, price: SITE_PRICE[workspaceLocale(ws)], name: by.name || "-", email: by.email, phone: by.phone || "-" };
  for (const to of ENV.adminEmails) await sendMail({ to, subject: wsText(ws, "siteFiles.mailSubject", about), text: wsText(ws, "siteFiles.mailText", about) }).catch(() => false);
}

/** The platform's people: it was paid (or was a mistake, and is taken back). The owner hears that the folder is ready. */
export async function giveFiles(ws: string, yes: boolean) {
  const moved = db().prepare("UPDATE workspaces SET site_owned = ? WHERE id = ? AND (site_owned > 0) != ?").run(yes ? now() : 0, ws, yes ? 1 : 0).changes;
  if (!moved || !yes) return;
  logActivity(ws, "site", wsText(ws, "siteFiles.ready"));
  const to = ownerEmail(ws), link = `${ENV.publicUrl}/plan`;
  if (to) await sendMail({ to, subject: wsText(ws, "siteFiles.ready"), text: wsText(ws, "siteFiles.readyText", { link }) }).catch(() => false);
}

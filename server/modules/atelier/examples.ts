/**
 * A page of each kind the owner can ask for (shared/siteLook.ts), to look at before choosing. Whole pages, made in this
 * workshop for businesses that do not exist, and put together by the same code as a customer's page, so a test can hold
 * them to the same check. Beside each its first screen at every step of "how far", for the cards the owner chooses from.
 *
 * Nobody can be reached from them: the names and numbers are invented, and an invented number may be somebody's. WhatsApp
 * opens with the message that is waiting there and with nobody to send it to, and a phone number is only words.
 */
import fs from "node:fs";
import path from "node:path";
import { isLook, LOOKS, type Far, type Look } from "../../../shared/siteLook";
import { translate } from "../../../shared/i18n";
import { assemble, type Facts, type Files, type L, type Picture } from "./page";

const ROOT = path.join(import.meta.dirname, "examples");
const isLocale = (x: string): x is L => x === "he" || x === "it";
const dirOf = (locale: L, look: Look) => path.join(ROOT, locale, look);
const read = (dir: string, file: string) => fs.readFileSync(path.join(dir, file), "utf8");

export type Example = { files: Files; facts: Facts; pictures: Picture[] };
const known = new Map<string, Example>();
/** They come with the code and never change while it runs. */
export function exampleOf(locale: L, look: Look): Example | null {
  const dir = dirOf(locale, look);
  if (!known.has(dir)) {
    if (!fs.existsSync(path.join(dir, "body.html"))) return null;
    const head = JSON.parse(read(dir, "head.json")) as Pick<Files, "title" | "description" | "color">;
    known.set(dir, {
      files: { ...head, body: read(dir, "body.html"), css: read(dir, "style.css"), js: read(dir, "code.js") },
      facts: { ...(JSON.parse(read(dir, "facts.json")) as Facts), links: [{ label: translate(locale, "sitePage.exampleMade"), href: "/" }] },
      pictures: (JSON.parse(read(dir, "pictures.json")) as Omit<Picture, "about">[]).map((p) => ({ ...p, about: "" })),
    });
  }
  return known.get(dir)!;
}

/** The kinds that have a page to show in this language, and the steps whose first screen can be seen. */
export const examplesFor = (locale: L) =>
  LOOKS.flatMap((look) => (exampleOf(locale, look) ? [{ look, url: `/site-examples/${locale}/${look}`, steps: ([1, 2, 3, 4] as Far[]).filter((n) => fs.existsSync(path.join(dirOf(locale, look), `step-${n}.webp`))) }] : []));

export function exampleDocument(locale: string, look: string): string | null {
  const e = isLocale(locale) && isLook(look) ? exampleOf(locale, look) : null;
  if (!e) return null;
  const html = assemble(e.files, e.facts, e.pictures, { img: (name) => `/site-examples/${locale}/${look}/${name}.webp` }, { head: '<meta name="robots" content="noindex">\n' });
  return html.replace(/https:\/\/wa\.me\/\d+/g, "https://wa.me/").replace(/ href="tel:[^"]*"/g, "").replace(/"tel:[^"]*"/g, '""');
}
/** A picture of one of them, or a first screen; never anything else that lies there. */
export function exampleFile(locale: string, look: string, name: string): string | null {
  if (!isLocale(locale) || !isLook(look) || !/^[a-z0-9-]{1,40}\.webp$/.test(name)) return null;
  const file = path.join(dirOf(locale, look), /^step-\d\.webp$/.test(name) ? name : path.join("pictures", name));
  return fs.existsSync(file) ? file : null;
}

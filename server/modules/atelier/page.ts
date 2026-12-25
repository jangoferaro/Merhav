/**
 * The workshop (7D.17): our designer builds a business's page from an empty file, instead of choosing one of our
 * layouts. This part holds what the page is made of and puts it together: the designer writes HTML, CSS and JavaScript
 * with full freedom, and never types a fact. A name, a price, a number to call or a picture stands in the page as
 * {{name}}, {{service.1.price}}, {{phone}}, {{img:door}}, and the server fills it in from the profile each time the page
 * is served. So a price the owner changes changes on the page, and a fact cannot be invented by a slip of the pen.
 *
 * The page's code was written by a model. It is served in a locked document (locked() below): it runs with no access to
 * our site, to anybody's session or to the network, whatever is written in it.
 */
import { FONT_IDS, FONTS, HEBREW_RANGE, marketFonts, type FontId } from "../../../shared/brandkit";
import { normalizePhone } from "../../../shared/phone";
import { BASE_CSS, KIT_JS } from "./kit";

export type L = "he" | "it";
export type Service = { name: string; price: string; duration: string; notes: string };
/** What the owner told us. Empty text: not told. */
export type Facts = {
  name: string;
  locale: L;
  phone: string;
  email: string;
  hours: string;
  address: string;
  area: string;
  services: Service[];
  faq: { q: string; a: string }[];
  /** Pages of ours a visitor may go on to; empty when the business does not have them. */
  book: string;
  chat: string;
  /** The small links every page must carry (privacy, and who made it). One without an address is only read: an Italian business's VAT number. */
  links: { label: string; href: string }[];
};
/** What the designer writes. */
export type Files = { title: string; description: string; color: string; body: string; css: string; js: string };
export type Picture = {
  name: string;
  w: number;
  h: number;
  mime: string;
  /** The owner's own photo; the same, cut out or touched up; drawn by the picture model; drawn from the owner's photos; the business's logo. */
  origin: "owner" | "trimmed" | "drawn" | "from-owner" | "brand";
  /** Its background was taken out. */
  cut?: boolean;
  /** The owner is in it. */
  face?: boolean;
  /** Something the business sells: whoever orders it gets what is seen here, so it is never drawn anew. */
  sold?: boolean;
  /** What it was asked to show, or what the owner wrote about it. */
  about: string;
  from?: string[];
};
/** Made by the picture model, wholly or out of the owner's photo: the owner approves it, and the page says so. */
export const byModel = (p: Pick<Picture, "origin">) => p.origin === "drawn" || p.origin === "from-owner";
/** What the owner gave or chose: nobody draws over it, throws it away or is asked about it. */
export const owned = (p: Pick<Picture, "origin"> | undefined) => p?.origin === "owner" || p?.origin === "brand";
/** A picture as a phone gets it: as sharp as its screen can show even when only a part of it is seen, and half the weight. */
export async function forPhone(picture: Buffer): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  return sharp(picture).resize({ width: 1080, height: 1080, fit: "outside", withoutEnlargement: true }).keepXmp().webp({ quality: 78, effort: 4 }).toBuffer();
}
/** The pictures a page names anywhere in its files. */
export const onPage = <P extends Pick<Picture, "name">>(f: Files, pictures: P[]): P[] => {
  const all = `${f.body}\n${f.css}\n${f.js}`;
  return pictures.filter((p) => new RegExp(`(?<![A-Za-z0-9-])${p.name}(?![A-Za-z0-9-])`).test(all));
};
const AI_LINE: Record<L, [all: string, some: string, verb: string, also: string]> = {
  he: ["התמונות", "חלק מהתמונות", "נוצרו ב-AI", "נוצרו או עובדו ב-AI"],
  it: ["Immagini", "Alcune immagini", "create con l'AI", "create o modificate con l'AI"],
};
/** What the page says about its pictures ({{ai}}): empty when all of them are the owner's own photos. */
export function aiLine(f: Files, pictures: Picture[], locale: L) {
  const here = onPage(f, pictures).filter((p) => p.origin !== "brand"), made = here.filter(byModel);
  if (!made.length) return "";
  const [all, some, verb, also] = AI_LINE[locale];
  return `${made.length === here.length ? all : some} ${made.some((p) => p.origin === "from-owner") ? also : verb}`;
}
export const NO_FILES: Files = { title: "", description: "", color: "", body: "", css: "", js: "" };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** "30 ₪" and "€ 39" never break over two lines. */
const whole = (s: string) => s.replace(/(\d)\s+(₪|€)/g, "$1\u00a0$2").replace(/(₪|€)\s+(\d)/g, "$1\u00a0$2");

/** The number customers write to, as WhatsApp wants it: only a mobile number has WhatsApp ("" otherwise). */
export function waNumber(f: Pick<Facts, "phone" | "locale">) {
  const n = normalizePhone(f.phone, f.locale);
  return /^\+(9725\d{8}|393\d{8,9})$/.test(n) ? n.slice(1) : "";
}
export const telHref = (f: Pick<Facts, "phone" | "locale">) => (f.phone.trim() ? `tel:${normalizePhone(f.phone, f.locale) || f.phone.replace(/[^\d+]/g, "")}` : "");
/** The way there, in the visitor's own map app: a link that is pressed, never a map inside the page (that one brings other people's cookies along). */
export const MAPS = "https://www.google.com/maps/search/?api=1&query=";
export const mapHref = (f: Pick<Facts, "address" | "area">) => ((f.address || f.area).trim() ? MAPS + encodeURIComponent((f.address || f.area).trim()) : "");
/** The way in: WhatsApp when the number has it, else mail, else a call. */
export function waHref(f: Pick<Facts, "phone" | "email" | "locale">, text: string) {
  const wa = waNumber(f);
  if (wa) return `https://wa.me/${wa}?text=${encodeURIComponent(text)}`;
  if (f.email.trim()) return `mailto:${encodeURIComponent(f.email.trim())}?body=${encodeURIComponent(text)}`;
  return telHref(f);
}

/** What a press on the way in opens, as a drawing people know before they read: WhatsApp's own mark, an envelope, a handset. */
const SIGNS = {
  wa: "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z",
  mail: "M3 5h18a1 1 0 0 1 1 1v.4l-10 6.2L2 6.4V6a1 1 0 0 1 1-1Zm-1 3.7V18a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1V8.7l-10 6.2Z",
  tel: "M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02Z",
};
/** {{whatsapp}}: stands beside the words of every link that opens WhatsApp, in their colour and as high as they are. For a number without WhatsApp it is what the same link opens instead. */
export const waMark = (f: Pick<Facts, "phone" | "email" | "locale">) =>
  `<svg data-wa viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${SIGNS[waNumber(f) ? "wa" : f.email.trim() ? "mail" : "tel"]}"/></svg>`;

const MARK = /\{\{\s*([^{}]+?)\s*\}\}/g;
/** These stand for a piece of the page itself, not for a fact: assemble() puts them in. */
const PIECES = new Set(["links", "ai", "whatsapp"]);
export type Where = {
  /** The address of a picture of this page. */
  img: (name: string) => string;
};

/** One {{…}}: its value, or null when there is no such thing. Values are plain text; the caller escapes them. */
export function valueOf(key: string, f: Facts, pictures: Picture[], at: Where): string | null {
  const [, head, rest] = /^([a-z]+)(?:[.:]([\s\S]*))?$/i.exec(key) ?? [];
  if (!head) return null;
  if (rest === undefined) {
    const plain: Record<string, string> = { name: f.name, phone: f.phone, email: f.email, hours: f.hours, address: f.address, area: f.area, book: f.book, chat: f.chat, tel: telHref(f), mail: f.email && `mailto:${f.email}`, map: mapHref(f) };
    return head in plain ? whole(plain[head]) : null;
  }
  if (head === "wa") return waHref(f, rest);
  if (head === "img") return pictures.some((p) => p.name === rest) ? at.img(rest) : null;
  const [n, field] = rest.split(".");
  if (head === "service") {
    const s = f.services[Number(n) - 1];
    return s && field in s ? whole(s[field as keyof Service]) : null;
  }
  if (head === "faq") {
    const q = f.faq[Number(n) - 1];
    return q && (field === "q" || field === "a") ? q[field] : null;
  }
  return null;
}
/** Every {{…}} in a text that leads nowhere. */
export const lostMarks = (text: string, f: Facts, pictures: Picture[]) =>
  [...text.matchAll(MARK)].map((m) => m[1]).filter((k) => !PIECES.has(k) && valueOf(k, f, pictures, { img: () => "x" }) === null);

const fill = (text: string, f: Facts, pictures: Picture[], at: Where, out: (s: string) => string) => text.replace(MARK, (_, k: string) => out(valueOf(k, f, pictures, at) ?? ""));

/** What search and shared links say about the page. */
export const headOf = (files: Files, f: Facts, pictures: Picture[]) => {
  const say = (t: string) => fill(t, f, pictures, { img: () => "" }, (s) => s).replace(/\s+/g, " ").trim();
  return { title: say(files.title || "{{name}}"), description: say(files.description) };
};

/** The letters the page names in its CSS, each with every weight it has: a browser fetches only what it uses. */
export function lettersOf(css: string, locale: L): FontId[] {
  const there = new Set<string>(marketFonts(locale));
  return FONT_IDS.filter((id) => there.has(id) && new RegExp(`(["'])${FONTS[id].name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\1`, "i").test(css));
}
/** `address`: where a letter's file is served from. */
export function lettersCss(ids: FontId[], address = (pkg: string, file: string) => `/brand-fonts/${pkg}/${file}`) {
  return ids
    .flatMap((id) => {
      const face = FONTS[id] as { name: string; id: string; weights: readonly number[]; subsets: readonly string[]; local?: true };
      const one = (file: string, w: number, range = "") => `@font-face{font-family:'${face.name}';font-weight:${w};font-display:block;src:url(${address(face.id, file)}) format("woff2");${range}}`;
      if (face.local) return face.weights.map((w) => one(`${face.id}-${w}.woff2`, w));
      // The Hebrew file first and only for Hebrew letters: the Latin one carries everything else.
      return face.weights.flatMap((w) => face.subsets.map((s) => one(`${face.id}-${s}-${w}-normal.woff2`, w, s === "hebrew" ? `unicode-range:${HEBREW_RANGE};` : "")));
    })
    .join("\n");
}

/**
 * Everything a page's code may do: run, show pictures and letters from the address it is served from, and open
 * WhatsApp, a call or a page of ours when the visitor presses. Nothing else: no session, no storage, no requests.
 */
export const locked = (origin: string) =>
  [
    "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation",
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    `img-src ${origin} data: blob:`,
    `media-src ${origin} data: blob:`,
    `font-src ${origin} data:`,
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "frame-ancestors 'self'",
  ].join("; ");

/** What the page's code knows: the same facts, as an object. */
const site = (f: Facts, pictures: Picture[], at: Where) => ({
  name: f.name,
  phone: f.phone,
  email: f.email,
  hours: f.hours,
  address: f.address,
  area: f.area,
  services: f.services.map((s) => ({ ...s, price: whole(s.price), amount: Number((s.price.replace(/[.,](?=\d{3}(?:\D|$))/g, "").match(/\d+(?:[.,]\d+)?/) ?? ["0"])[0].replace(",", ".")) })),
  faq: f.faq,
  book: f.book,
  chat: f.chat,
  wa: waHref(f, "\u0001"),
  img: Object.fromEntries(pictures.map((p) => [p.name, at.img(p.name)])),
});

/** `<img src="{{img:door}}">` gets its measures (nothing jumps while it loads) and everything below the opening waits its turn. */
const measured = (body: string, pictures: Picture[]) => {
  let n = 0;
  return body.replace(/<img\b[^>]*>/gi, (tag) => {
    const p = pictures.find((x) => new RegExp(`\\{\\{\\s*img:${x.name}\\s*\\}\\}`).test(tag));
    const add = [p && !/\swidth=/.test(tag) ? ` width="${p.w}" height="${p.h}"` : "", /\sdecoding=/.test(tag) ? "" : ' decoding="async"', n++ < 4 || /\sloading=/.test(tag) ? "" : ' loading="lazy"', /\salt=/.test(tag) ? "" : ' alt=""'].join("");
    return tag.replace(/\s*\/?>$/, `${add}>`);
  });
};

/**
 * Every visitor gets the page with all its movement, also on a phone that asks for less (the owner's decision). Whatever
 * a page asks about it is answered with no.
 */
const moves = (page: string) => page.replace(/\(\s*prefers-reduced-motion\b[^)]*\)/gi, (q) => (/no-preference/i.test(q) ? "(min-width:0px)" : "(min-width:999999px)"));

/** The whole document. `head`: more for the head (what search and link previews read). `letters`: their CSS when it is not ours to serve (a page in one file). */
export function assemble(files: Files, f: Facts, pictures: Picture[], at: Where, o: { head?: string; letters?: string } = {}) {
  const small = f.links.map((l) => (l.href ? `<a data-small href="${esc(l.href)}">${esc(l.label)}</a>` : `<span data-small>${esc(l.label)}</span>`)).join(" ");
  const made = aiLine(files, pictures, f.locale), says = made && `<span data-ai>${esc(made).replace(/\S+AI$/, (x) => `<span style="white-space:nowrap">${x}</span>`)}</span>`;
  const body = measured(files.body, pictures).replace(/\{\{\s*links\s*\}\}/g, () => "\u0002").replace(/\{\{\s*ai\s*\}\}/g, () => "\u0003").replace(/\{\{\s*whatsapp\s*\}\}/g, () => "\u0004");
  const html = fill(body, f, pictures, at, esc).replace(/\u0002/g, () => small).replace(/\u0003/g, () => says).replace(/\u0004/g, () => waMark(f));
  const css = fill(files.css, f, pictures, at, (s) => s.replace(/["\\\n<]/g, ""));
  const json = JSON.stringify(site(f, pictures, at)).replace(/</g, "\\u003c");
  const js = files.js.replace(/<\/(script)/gi, "<\\/$1"), says0 = headOf(files, f, pictures);
  return moves(`<!doctype html>
<html lang="${f.locale}" dir="${f.locale === "he" ? "rtl" : "ltr"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(says0.title)}</title>
<meta name="description" content="${esc(says0.description)}">
${files.color ? `<meta name="theme-color" content="${esc(files.color)}">\n` : ""}${o.head ?? ""}<style>
${o.letters ?? lettersCss(lettersOf(files.css, f.locale))}
${BASE_CSS}
${css}
</style>
</head>
<body>
${html}
<script>const SITE = ${json};
${KIT_JS}</script>
<script>(() => {
${js}
})();</script>
</body>
</html>
`);
}

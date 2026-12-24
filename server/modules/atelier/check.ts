/**
 * Reading the page before it is opened: what the code may not hold (it runs locked, so an outside address or a request
 * would simply not work), facts typed by hand where the page must follow the profile, facts nobody told us, and words
 * that sound like every other page. What only a browser can tell is in browser.ts.
 */
import { NO_WISH, type Wish } from "../../../shared/siteLook";
import { lintCopy, styleFor } from "../../../shared/style";
import { beyondTold, type Told } from "../facts";
import type { Fault } from "./browser";
import { SIZE } from "./look";
import { byModel, lostMarks, onPage, valueOf, type Facts, type Files, type Picture } from "./page";

const text = (html: string) =>
  html
    .replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(?:br|\/p|\/h\d|\/li|\/div|\/section|\/button|\/a|\/label|\/legend|\/dt|\/dd)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&apos;/g, "'")
    .replace(/[^\S\n]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
/** Words a visitor may read that live in attributes and in the code: labels, descriptions, sentences put together there. */
const attrs = (html: string) => [...html.matchAll(/\s(?:alt|aria-label|title|placeholder|value)=(?:"([^"]*)"|'([^']*)')/gi)].map((m) => m[1] ?? m[2]).filter((s) => s.trim());
export function spoken(js: string, locale: Facts["locale"]) {
  const code = js.replace(/\/\*[\s\S]*?\*\/|(?<![:"'`\\])\/\/[^\n]*/g, " ");
  const all = [...code.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)].map((m) => (m[1] ?? m[2] ?? m[3]).replace(/\$\{[^}]*\}/g, " … "));
  return all.filter((s) => (locale === "he" ? /[א-ת]{2}/.test(s) : /[a-zàèéìòù]{2,}['’ ]+[a-zàèéìòù]{2,}/i.test(s) && !/[{};<>#=]|\dpx|\brgba?\b|\b(?:ease|solid|translate|cubic|scale|rotate|canvas|sans-serif)\b/.test(s)));
}

/** Section names and phrases every page has. */
const STOCK: Record<Facts["locale"], RegExp> = {
  he: /^(?:אודות|מי אנחנו|עלינו|השירותים שלנו|שירותים|למה אנחנו|למה לבחור בנו|צור קשר|צרו קשר|יצירת קשר|איך זה עובד|מחירון|נעים להכיר|לקוחות מספרים|שאלות נפוצות|הסיפור שלנו)[?!:.]*$/,
  it: /^(?:chi siamo|i nostri servizi|servizi|perché sceglierci|perche sceglierci|contatti|contattaci|come funziona|listino|dicono di noi|domande frequenti|la nostra storia)[?!:.]*$/i,
};

/** On a classic site a plain title is what one looks for: what there is, what it costs, how to reach them. */
const HELPS: Record<Facts["locale"], RegExp> = { he: /^(?:שירותים|מחירון|שאלות נפוצות|יצירת קשר)/, it: /^(?:servizi|listino|contatti|domande frequenti)/i };

export type Reading = { faults: Fault[]; words: number };
export function readPage(files: Files, f: Facts, pictures: Picture[], told: Told | null, wish: Wish = NO_WISH): Reading {
  const faults: Fault[] = [], add = (level: Fault["level"], what: string) => faults.push({ level, what });
  const { body, css, js } = files, code = `${body}\n${css}\n${js}`;
  if (!body.trim()) return { faults: [{ level: "stop", what: "there is no page yet" }], words: 0 };

  // What cannot work in a locked page.
  for (const [re, what] of [
    [/<script\b/i, "a <script> tag in the body: your code goes in js"],
    [/<link\b|@import\b/i, "a <link> or @import: letters come by naming their family in your CSS, nothing else is loaded"],
    [/<(iframe|object|embed|form|base|meta)\b/i, "a tag that does not work here (iframe, object, embed, form, base, meta)"],
    [/\son(?:click|load|error|input|change|submit|mouse\w+|pointer\w+|touch\w+|key\w+|scroll)\s*=/i, "an inline handler (onclick=…): listen from js"],
    [/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b\s*\(?/, "a network request: the page cannot make any"],
    [/\b(?:localStorage|sessionStorage|indexedDB|document\.cookie)\b/, "storage or cookies: the page has none, and reaching for them throws an error"],
    [/\beval\s*\(|new Function\b/, "code made from text (eval, new Function)"],
    [/\(\?<[=!]/, "a lookbehind in a regular expression ((?<=…), (?<!…)): an iPhone older than iOS 16.4 cannot read it, and none of your code runs there. Say it another way"],
  ] as [RegExp, string][]) if (re.test(code)) add("stop", what);
  const outside = [...code.matchAll(/(?:https?:)?\/\/(?!www\.w3\.org\/)[a-z0-9-]+\.[a-z]{2,}[^\s"'`)<]*/gi)].map((m) => m[0]);
  if (outside.length) add("stop", `an outside address: ${outside[0].slice(0, 80)}. Pictures are {{img:name}}, WhatsApp is {{wa:message}}`);
  for (const k of new Set([...lostMarks(body, f, pictures), ...lostMarks(css, f, pictures), ...lostMarks(files.title, f, pictures), ...lostMarks(files.description, f, pictures)])) add("stop", `{{${k}}} leads nowhere`);
  if (/\{\{/.test(js)) add("stop", "{{…}} does not work in js: use SITE, kit.wa() and kit.photo()");
  for (const m of js.matchAll(/SITE\.img\.([A-Za-z0-9_$]+)|SITE\.img\[["']([^"']+)["']\]|kit\.photo\(["']([^"']+)["']\)/g)) if (!pictures.some((p) => p.name === (m[1] ?? m[2] ?? m[3]))) add("stop", `there is no picture called "${m[1] ?? m[2] ?? m[3]}"`);
  if (!/\{\{\s*wa:/.test(body)) add("stop", "no {{wa:…}} link in the body: WhatsApp must work even before any code runs");
  if ((body.match(/\{\{\s*links\s*\}\}/g) ?? []).length !== 1) add("fix", "{{links}} must stand once, at the bottom (the privacy page and who made the site)");
  const ai = (body.match(/\{\{\s*ai\s*\}\}/g) ?? []).length, made = onPage(files, pictures).filter(byModel);
  const beside = /(?:^|>)([^<>]*)\{\{\s*ai\s*\}\}([^<>]*)/.exec(body);
  if (beside && /\p{L}{2}/u.test(`${beside[1]} ${beside[2]}`.replace(/\{\{[^}]*\}\}/g, ""))) add("fix", "{{ai}} is a whole sentence, and it changes with the pictures: take away the words of yours beside it");
  if (made.length && ai !== 1) add("stop", `{{ai}} must stand once in the body: a few words of ours that say these pictures were made with AI (${made.map((p) => p.name).join(", ")})`);
  if ((body.match(/<h1\b/gi) ?? []).length !== 1) add("fix", "one <h1>, no more and no less");
  if (!files.title.trim() || !files.description.trim()) add("fix", "title and description are what people see in a search and in a shared link: write both");

  // What is written on it.
  const show = (s: string) => s.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, k: string) => (/^(?:wa|img)[:.]|^(?:tel|mail|book|chat|links|ai)$/.test(k) ? "" : (valueOf(k, f, pictures, { img: () => "" }) ?? "")));
  const typed = [...text(body).split("\n"), ...attrs(body), files.title, files.description, ...[...body.matchAll(/\{\{\s*wa:([^{}]*)\}\}/g)].map((m) => m[1]), ...spoken(js, f.locale)].map((s) => s.trim()).filter(Boolean);
  const lines = typed.map(show).map((s) => s.trim()).filter(Boolean);
  const phone = f.phone.replace(/\D/g, "").slice(-8);
  if (phone && typed.some((s) => s.replace(/[\s.()-]/g, "").includes(phone))) add("fix", "the phone number is typed: write {{phone}} (and {{tel}} for the link), so it follows the owner's");
  f.services.forEach((s, i) => {
    const n = s.price.replace(/[.,](?=\d{3}(?:\D|$))/g, "").match(/\d+/)?.[0];
    if (n && typed.some((t) => new RegExp(`(?:₪|€)\\s?${n}(?!\\d)|(?<!\\d)${n}\\s?(?:₪|€|ש"ח|ש״ח|שקל|euro)`, "i").test(t.replace(/[.,](?=\d{3}(?:\D|$))/g, "")))) add("fix", `a price is typed (${s.price}): write {{service.${i + 1}.price}}, or SITE.services[${i}].price in code, so it follows when the owner changes it`);
  });
  if (told) {
    const beyond = beyondTold(told);
    for (const l of lines) for (const x of beyond(l)) add(x.key === "number" ? "fix" : "stop", `"${x.what}" in "${l.slice(0, 80)}": the owner never told us that`);
  }
  for (const l of typed) if (STOCK[f.locale].test(l) && !(wish.look === "classic" && HELPS[f.locale].test(l))) add("fix", `"${l}" is on every site: say what this part says, or let it stand without a title`);
  for (const p of lintCopy(lines.join("\n"), styleFor(f.locale), { maxEmoji: 0 })) add("fix", p);
  if (/[—–]\s/.test(typed.filter((s) => !/\d\s?[—–]\s?\d/.test(s)).join("\n"))) add("fix", "a dash between two halves of a sentence: people don't write like that; a full stop or a comma");
  const words = text(body).split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;
  // What a minimal page is asked to be ends well below what any page may hold.
  const most = wish.look === "minimal" ? Math.round(SIZE.minimal.words[1] * 1.8) : 380;
  if (words > most) add("fix", `${words} words on the page${wish.look === "minimal" ? `: the owner asked for a minimal one (${SIZE.minimal.words.join(" to ")})` : ": a visitor reads few, very large ones"}. Cut to what only this business can say`);
  for (const l of text(show(body)).split("\n")) if (l.split(" ").length > 48) add("note", `a long paragraph: "${l.slice(0, 60)}…"`);
  // The same word written twice in a row, or twice the same line, is usually a slip.
  const seen = new Map<string, number>();
  for (const l of text(body).split("\n")) if (l.length > 24) seen.set(l, (seen.get(l) ?? 0) + 1);
  for (const [l, n] of seen) if (n > 1) add("note", `written ${n} times: "${l.slice(0, 60)}"`);
  const known = new Set<string>();
  return { faults: faults.filter((x) => !known.has(x.what) && known.add(x.what)), words };
}

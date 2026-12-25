/**
 * A page as words alone. Our pages are drawn in the browser, and whoever does not run scripts (most AI assistants, link
 * previews, a search engine on its first visit) saw an empty one. From one list of lines come the text inside the HTML,
 * the text-only page and the Markdown for AI assistants (modules/textSite.ts).
 */
export type Line = { t: "h1" | "h2" | "h3" | "q" | "p" | "li"; s: string; href?: string };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " };
const decode = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (all, x, n, name) => (x ? String.fromCodePoint(parseInt(x, 16)) : n ? String.fromCodePoint(Number(n)) : ENTITIES[name] ?? all));
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const tidy = (s: string) => decode(s).replace(/\s+/g, " ").replace(/ ([.,:;!?)])/g, "$1").trim();

const VOID = /^(img|br|hr|input|meta|link|source|wbr)$/;
/** Not the page's own words: its menus and buttons, its drawings, and the pictures of work that only illustrate (data-nosnippet). */
const SKIP = /^(svg|button|form|header|footer|nav|style|script|select|textarea)$/;
const BLOCK: Record<string, Line["t"]> = { h1: "h1", h2: "h2", h3: "h3", summary: "q", p: "p", li: "li" };
const FLOW = /^(div|section|article|main|ul|ol|details)$/;

/** From the markup React writes for one of our own pages (well formed, no comments): never for a stranger's HTML. */
export function linesOf(html: string): Line[] {
  const out: Line[] = [];
  let kind: Line["t"] = "p", text = "", skip = 0;
  const depth: { tag: string; skipped: boolean; note: boolean }[] = [];
  const flush = () => {
    const s = tidy(text);
    text = "";
    // A number that only decorates a card says nothing by itself.
    if (s && !/^\d{1,2}$/.test(s)) out.push({ t: kind, s });
    kind = "p";
  };
  for (const m of html.matchAll(/<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|[^">])*)>|([^<]+)/gi)) {
    const [, close, name, attrs = "", words] = m;
    if (words !== undefined) {
      if (!skip) text += words;
      continue;
    }
    const tag = name.toLowerCase();
    if (close) {
      const was = depth.pop();
      if (was?.note) text += ")";
      if (was?.skipped) skip--;
      if (!skip && (BLOCK[tag] || FLOW.test(tag))) flush();
      continue;
    }
    if (!skip) text += " ";
    if (VOID.test(tag) || /\/\s*$/.test(attrs)) continue;
    // A link that is a button of the page is not a sentence of it.
    const skipped = SKIP.test(tag) || tag === "a" || /\baria-hidden(="true")?(?=[\s>]|$)/.test(attrs) || /\bdata-nosnippet\b/.test(attrs);
    const note = !skip && !skipped && /\bdata-note\b/.test(attrs);
    depth.push({ tag, skipped, note });
    if (skipped) skip++;
    if (skip) continue;
    if (BLOCK[tag] || FLOW.test(tag)) flush();
    if (BLOCK[tag]) kind = BLOCK[tag];
    if (note) text += "(";
  }
  flush();
  // The hour of a day's entry stands above its title: together they are one line.
  return out.reduce<Line[]>((all, l) => {
    const last = all[all.length - 1];
    if (last && /^\d\d:\d\d$/.test(last.s)) all[all.length - 1] = { ...l, s: `${last.s} · ${l.s}` };
    else all.push(l);
    return all;
  }, []);
}

/** From an article's own Markdown: headings, lists and paragraphs; the signs of bold and of links are dropped. */
export function linesOfMarkdown(md: string): Line[] {
  const bare = (s: string) => s.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").trim();
  const out: Line[] = [];
  for (const part of md.replace(/\r/g, "").split(/\n\s*\n/)) {
    let open = false;
    for (const row of part.split("\n")) {
      const h = row.match(/^\s*#{1,6}\s+(.+)/), li = row.match(/^\s*(?:[-*•]|\d+[.)])\s+(.+)/), s = bare(h?.[1] ?? li?.[1] ?? row);
      if (!s) continue;
      if (h) out.push({ t: "h2", s });
      else if (li) out.push({ t: "li", s });
      else if (open) out[out.length - 1].s += ` ${s}`;
      else out.push({ t: "p", s });
      open = !h && !li;
    }
  }
  return out;
}

const safe = (href?: string) => (href && /^(https?:\/\/|\/|tel:|mailto:)/i.test(href) ? href : "");
export function toHtml(lines: Line[]): string {
  let html = "", list = false;
  for (const l of lines) {
    if ((l.t === "li") !== list) html += (list = !list) ? "<ul>" : "</ul>";
    const href = safe(l.href), s = href ? `<a href="${esc(href)}">${esc(l.s)}</a>` : esc(l.s), tag = l.t === "q" ? "h3" : l.t;
    html += `<${tag}>${s}</${tag}>\n`;
  }
  return html + (list ? "</ul>" : "");
}
/** In a business's own words a sign of Markdown is a sign, not a command. */
const md = (s: string) => s.replace(/\s+/g, " ").replace(/([\\`*_[\]<>])/g, "\\$1");
export function toMarkdown(lines: Line[], origin = ""): string {
  const sign = { h1: "# ", h2: "## ", h3: "### ", q: "### ", p: "", li: "- " };
  let out = "", before: Line["t"] | "" = "";
  for (const l of lines) {
    const href = safe(l.href), s = href ? `[${md(l.s)}](${href.startsWith("/") ? origin + href : href})` : md(l.s);
    out += `${before ? (l.t === "li" && before === "li" ? "\n" : "\n\n") : ""}${sign[l.t]}${s}`;
    before = l.t;
  }
  return `${out}\n`;
}
/** The questions and answers of the page, as search engines ask for them. */
export function questions(lines: Line[]) {
  const out: { q: string; a: string }[] = [];
  let open = false;
  for (const l of lines) {
    if (l.t === "q") (out.push({ q: l.s, a: "" }), (open = true));
    else if (open && l.t[0] !== "h") out[out.length - 1].a = `${out[out.length - 1].a} ${l.s}`.trim();
    else open = false;
  }
  return out.filter((x) => x.a);
}

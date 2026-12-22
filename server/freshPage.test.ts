import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import FreshPage from "../client/src/site/FreshPage";
import type { Site } from "../client/src/pages/SitePage";
import { contrast, mix } from "../shared/brandkit";
import { translate, type MessageKey, type Vars } from "../shared/i18n";
import { SITE_BANDS, SITE_LAYOUTS, SITE_NEXT, SITE_SHAPES, SiteContentSchema } from "../shared/site";
import { COLOUR_SETS, paletteOfSet } from "./modules/brandStart";

// React says of every layout effect that it does nothing here. It does not have to.
const quiet = vi.spyOn(console, "error");
beforeAll(() => void quiet.mockImplementation((m: unknown) => { if (!String(m).includes("useLayoutEffect")) throw new Error(String(m)); }));
afterAll(() => quiet.mockRestore());

const FIELDS = ["primary", "accent", "ink"] as const;
const SERVICES = ["Taglio", "Barba", "Taglio e barba", "Bambini", "Rasatura", "Contorni", "Colore"].map((name, i) => ({ name, price: `€ ${10 + i * 7}`, minutes: 30 }));
const given: [string, string][] = [];
function draw(o: { design?: object; set?: (typeof COLOUR_SETS)[number]; services?: number; locale?: "he" | "it"; site?: Partial<Site>; wa?: string | null } = {}) {
  const locale = o.locale ?? "it";
  const text = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `Titolo ${i}`, text: `Testo ${i}` }));
  const content = SiteContentSchema.parse({
    headline: "Due poltrone, nessuna fretta", sub: "Taglio e barba in zona Isola.", ctaLabel: "Prenota", storyTitle: "La seconda poltrona", story: "Mio padre.\n\nIo.", ownerName: "Luca", ownerRole: "barbiere",
    benefits: text(2).map((x) => ({ ...x, icon: "star" })), steps: text(3), closingTitle: "La prossima", closingText: "Scrivici.", testimonials: [{ quote: "Bravo.", name: "Ugo", detail: "Milano" }],
    design: { layout: "sign", ...o.design },
  });
  const site = {
    content: { ...content, heroUrl: null, galleryUrls: [] }, business: "Barbieria Monti", locale, about: "", services: SERVICES.slice(0, o.services ?? 2), hours: "Da martedì a sabato, 9:00-19:30", address: "Via Borsieri 14", serviceArea: "",
    phone: "+393515550199", email: "", website: "", reviewLink: "https://g.co/r", faq: [{ q: "Si paga con carta?", a: "Sì." }], bookingPath: null, externalBooking: null, contactFormPath: null, widgetToken: null,
    privacy: { controller: "x", url: "/privacy" }, languages: [], lang: locale, dir: null, chrome: null,
    brand: { palette: paletteOfSet(o.set ?? "tomato"), logoUrl: null, logoHtml: null, logoHtmlLight: null, fontCss: "" },
    ...o.site,
  } as unknown as Site;
  const t = ((k: MessageKey, v?: Vars) => translate(locale, k, v)) as never;
  const extras = (letters: string, surface: string) => (given.push([letters, surface]), null);
  return renderToStaticMarkup(createElement(FreshPage, { site, t, wa: o.wa === undefined ? "https://wa.me/393515550199" : o.wa, extras, languages: null, onChat: () => {}, onReady: () => {} }));
}

/** How far apart two colours look (CIE76). White on yellow is little contrast and plain to see (70); two near-blacks are not (3). */
function apart(a: string, b: string) {
  const lab = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const [x, y, z] = [(0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.9505, 0.2126 * r + 0.7152 * g + 0.0722 * bl, (0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.089].map((v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116));
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(...p.map((v, i) => v - q[i]));
}

/** Every piece of text with the colours it really stands in, and every button with the surface around it. */
function look(html: string) {
  const EMPTY = new Set(["img", "input", "br", "hr"]);
  const texts: { text: string; fg: string; bg: string }[] = [], buttons: { bg: string; around: string }[] = [];
  const stack = [{ bg: "", fg: "", seen: 1 }];
  for (const [all, close, tag, attrs, value] of html.matchAll(/<(\/?)([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g)) {
    const top = stack.at(-1)!;
    if (value !== undefined) {
      if (value.trim() && top.fg && top.bg) texts.push({ text: value.trim(), fg: mix(top.bg, top.fg, top.seen), bg: top.bg });
    } else if (close) stack.pop();
    else if (!all.endsWith("/>") && !EMPTY.has(tag)) {
      const style = /style="([^"]*)"/.exec(attrs)?.[1] ?? "", cls = /class="([^"]*)"/.exec(attrs)?.[1] ?? "";
      const bg = /(?:^|;)background:(#[0-9a-fA-F]{6})/.exec(style)?.[1], fg = /(?:^|;)color:(#[0-9a-fA-F]{6})/.exec(style)?.[1];
      const seen = /(?:^|\s)opacity-(\d+)/.exec(cls)?.[1];
      if (bg && (tag === "a" || tag === "button")) buttons.push({ bg, around: top.bg });
      stack.push({ bg: bg ?? top.bg, fg: fg ?? top.fg, seen: top.seen * (seen ? Number(seen) / 100 : 1) });
    }
  }
  return { texts, buttons };
}

describe("a page our designer laid out", () => {
  it("in every colour set, on every field, in every layout: each text can be read and each button is seen", () => {
    let n = 0;
    for (const set of COLOUR_SETS)
      for (const field of FIELDS)
        for (const layout of SITE_LAYOUTS) {
          const design = { layout, field, band: SITE_BANDS[n % SITE_BANDS.length], shape: SITE_SHAPES[n % SITE_SHAPES.length], next: SITE_NEXT[n % SITE_NEXT.length], question: n % 2 ? "Per che ora?" : "", answer: n % 2 ? "Per le {answer}." : "" };
          const { texts, buttons } = look(draw({ set, design, services: 1 + (n % 7) }));
          const at = `${set} ${field} ${layout} ${design.band}`;
          expect(texts.length, at).toBeGreaterThan(20);
          expect(buttons.length, at).toBeGreaterThanOrEqual(2);
          for (const x of texts) expect(contrast(x.fg, x.bg), `${at}: "${x.text}" ${x.fg} on ${x.bg}`).toBeGreaterThanOrEqual(4.5);
          for (const b of buttons) expect(apart(b.bg, b.around), `${at}: a button ${b.bg} on ${b.around}`).toBeGreaterThanOrEqual(20);
          n++;
        }
    // What the paid extras get for the footer (call me back, a video call): letters that are read there also where they
    // are set quietly (85%), and the button cut out of the one with the other on it.
    expect(given.length).toBe(n);
    for (const [letters, surface] of given) expect(contrast(mix(surface, letters, 0.85), surface), `${letters} on ${surface}`).toBeGreaterThanOrEqual(4.5);
  });

  it("shows every service with its price, however many, each one tap from a message about that very one", () => {
    for (const layout of SITE_LAYOUTS)
      for (const services of [0, 1, 2, 3, 4, 5, 7]) {
        const html = draw({ design: { layout, message: "Ciao, vorrei prenotare: {service}" }, services });
        for (const s of SERVICES.slice(0, services)) {
          expect(html, `${layout} ${services}`).toContain(`>${s.name}<`);
          expect(html, `${layout} ${services}`).toContain(`>${s.price.replace(" ", "\u00a0")}<`);
          expect(html, `${layout} ${services}`).toContain(`https://wa.me/393515550199?text=${encodeURIComponent(`Ciao, vorrei prenotare: ${s.name}`)}"`);
        }
        for (const s of SERVICES.slice(services)) expect(html).not.toContain(`>${s.name}<`);
      }
  });

  it("no line ends in the middle of the hours", () => {
    expect(draw({ design: { layout: "letter" } })).toContain('Da martedì a sabato, <span class="whitespace-nowrap">9:00-19:30</span>');
    expect(draw({ locale: "he", site: { hours: "ראשון–חמישי, 9:00–17:00" } })).toContain('ראשון–חמישי, <span class="whitespace-nowrap">9:00–17:00</span>');
  });

  it("the mark on a button says what a tap opens, and none ends in an arrow", () => {
    const marks = (html: string) => new Set([...html.matchAll(/lucide-(arrow-left|arrow-right|phone|mail|calendar-days|pen-line)\b/g)].map((x) => x[1]));
    const mail = { email: "info@example.com" };
    for (const layout of SITE_LAYOUTS) {
      const design = { layout };
      expect([...marks(draw({ design }))], layout).toEqual(["phone"]); // the number at the top; the ready messages wear WhatsApp's own mark
      expect([...marks(draw({ design, wa: null, site: { ...mail, phone: "" } }))], layout).toEqual(["mail"]);
      expect([...marks(draw({ design, wa: null }))], layout).toEqual(["phone"]);
      expect([...marks(draw({ design, wa: null, site: { phone: "", contactFormPath: "/f/x" } }))], layout).toEqual(["pen-line"]);
      const booked = draw({ design, site: { bookingPath: "/b/x" } });
      expect([...marks(booked)].sort(), layout).toEqual(["calendar-days", "phone"]);
      expect(booked, layout).toMatch(/<a href="https:\/\/wa\.me[^>]*>(?:(?!<\/a>).)*Taglio/);
    }
  });

  it("without WhatsApp: the message goes by email, or the button calls; with no way at all the page still stands", () => {
    expect(draw({ wa: null, site: { email: "info@example.com" } })).toContain("mailto:info@example.com?body=");
    const calls = draw({ wa: null });
    expect(calls).toContain('href="tel:+393515550199"');
    expect(calls).not.toMatch(/wa\.me|mailto:/);
    expect(draw({ wa: null, site: { phone: "" } })).toContain("Due poltrone");
  });
});

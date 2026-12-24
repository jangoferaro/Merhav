import { Suspense, lazy, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, MessageCircle, Minus, Phone, Plus, Star, X } from "lucide-react";
import "@fontsource/frank-ruhl-libre/400.css";
import "@fontsource/frank-ruhl-libre/500.css";
import "@fontsource/karantina/400.css";
import "@fontsource/karantina/700.css";
import "@fontsource/bellefair/400.css";
import "@fontsource/fraunces/400.css";
import "@fontsource/anton/400.css";
import "@fontsource/cormorant-garamond/400.css";
import "@fontsource/cormorant-garamond/500.css";
import { isLocale } from "@shared/locale";
import { normalizePhone } from "@shared/phone";
import { STYLE_BASE, type SiteContent, type SiteStyle } from "@shared/site";
import { safeLink } from "@shared/profile";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useReveal } from "../lib/reveal";
import { useI18n } from "../lib/i18n";
import { Spinner, cn } from "../components/ui";
import { FitLogo } from "../components/FitLogo";
import { WhatsAppMark } from "../site/WhatsAppMark";

// Design toolkit: the optional Hairline signature, in its own lazy chunk (never loaded by a page without a figure).
const HairlineSignature = lazy(() => import("../site/HairlineSignature"));
// The pages our designer lays out for one business (content.design), in their own chunk.
const FreshPage = lazy(() => import("../site/FreshPage"));

export type Site = {
  content: SiteContent & { heroUrl: string | null; galleryUrls: string[] };
  business: string;
  locale: string;
  about: string;
  services: { name: string; price: string; minutes: number }[];
  hours: string;
  address: string;
  serviceArea: string;
  phone: string;
  email: string;
  website: string;
  reviewLink: string;
  faq: { q: string; a: string }[];
  bookingPath: string | null;
  externalBooking: string | null;
  contactFormPath: string | null;
  widgetToken: string | null;
  privacy: { controller: string; url: string };
  /** An Italian business's VAT number, which the law wants on its home page. */
  vat?: string;
  branding?: boolean;
  callback?: boolean;
  video?: boolean;
  /** Not online yet: only the business's own people get it. */
  draft?: boolean;
  languages: { code: string; label: string }[];
  lang: string;
  dir: "rtl" | "ltr" | null;
  chrome: Record<string, string> | null;
  brand: { palette: { primary: string; accent: string; ink: string; paper: string }; logoUrl: string | null; logoHtml: string | null; logoHtmlLight: string | null; fontCss: string; display?: string; displayWeight?: number; body?: string } | null;
};

export type PostCard = { slug: string; title: string; excerpt: string; cover: string | null; published_at: number | null };

/**
 * Thirteen designs on three page rhythms, each with its own type, paper and ink, so two businesses never get the same page.
 * Display faces carry the character; body text stays quiet. The business colour is only an accent.
 */
const LOOKS: Record<SiteStyle, { paper: string; ink: string; alt: string; display: { he: string; it: string }; weight: number; tracking: string; upper?: boolean; scale: string }> = {
  editorial: { paper: "#F4EFE7", ink: "#1C1A17", alt: "#ECE5D9", display: { he: '"Frank Ruhl Libre", serif', it: '"Fraunces", serif' }, weight: 400, tracking: "-0.025em", scale: "clamp(3rem, 7.4vw, 7.2rem)" },
  bold: { paper: "#F1F0EC", ink: "#0E0E0D", alt: "#0E0E0D", display: { he: '"Karantina", sans-serif', it: '"Anton", sans-serif' }, weight: 700, tracking: "-0.01em", upper: true, scale: "clamp(4.6rem, 14vw, 13.5rem)" },
  warm: { paper: "#EFE6D8", ink: "#2A2017", alt: "#E6D9C5", display: { he: '"Bellefair", serif', it: '"Cormorant Garamond", serif' }, weight: 400, tracking: "-0.015em", scale: "clamp(3.2rem, 7vw, 7rem)" },
  minimal: { paper: "#FFFFFF", ink: "#111111", alt: "#F3F3F1", display: { he: '"Heebo", sans-serif', it: '"Manrope", sans-serif' }, weight: 800, tracking: "-0.045em", scale: "clamp(3rem, 7vw, 6.8rem)" },
  luxury: { paper: "#F3EEE7", ink: "#15120F", alt: "#E9E1D5", display: { he: '"Bona Nova", serif', it: '"Bona Nova", serif' }, weight: 400, tracking: "0.02em", upper: true, scale: "clamp(2.8rem, 6.4vw, 6.2rem)" },
  heritage: { paper: "#F0E9DA", ink: "#221A12", alt: "#E5DAC4", display: { he: '"Suez One", serif', it: '"DM Serif Display", serif' }, weight: 400, tracking: "-0.01em", scale: "clamp(3rem, 7vw, 6.8rem)" },
  literary: { paper: "#FAF7F1", ink: "#1E1B18", alt: "#F0EAE0", display: { he: '"David Libre", serif', it: '"Playfair Display", serif' }, weight: 700, tracking: "-0.02em", scale: "clamp(3rem, 7vw, 6.8rem)" },
  tech: { paper: "#F5F6F7", ink: "#101418", alt: "#E9ECEF", display: { he: '"IBM Plex Sans Hebrew", sans-serif', it: '"IBM Plex Sans Hebrew", sans-serif' }, weight: 600, tracking: "-0.03em", scale: "clamp(2.8rem, 6.4vw, 6.2rem)" },
  modern: { paper: "#F3F3F1", ink: "#121212", alt: "#121212", display: { he: '"Rubik", sans-serif', it: '"Rubik", sans-serif' }, weight: 700, tracking: "-0.04em", scale: "clamp(3.6rem, 10vw, 10rem)" },
  poster: { paper: "#EFEDE6", ink: "#111110", alt: "#111110", display: { he: '"Secular One", sans-serif', it: '"Bebas Neue", sans-serif' }, weight: 400, tracking: "0", upper: true, scale: "clamp(4rem, 12vw, 12rem)" },
  playful: { paper: "#FFF6EA", ink: "#2B2016", alt: "#FBE6CB", display: { he: '"Fredoka", sans-serif', it: '"Fredoka", sans-serif' }, weight: 600, tracking: "-0.02em", scale: "clamp(3rem, 7vw, 6.8rem)" },
  soft: { paper: "#F6F3EF", ink: "#2A2724", alt: "#ECE6DF", display: { he: '"Varela Round", sans-serif', it: '"Varela Round", sans-serif' }, weight: 400, tracking: "-0.02em", scale: "clamp(2.8rem, 6.4vw, 6.2rem)" },
  handmade: { paper: "#F2EADC", ink: "#2A2118", alt: "#E7DAC3", display: { he: '"Amatic SC", sans-serif', it: '"Amatic SC", sans-serif' }, weight: 700, tracking: "0.01em", scale: "clamp(4rem, 10vw, 10rem)" },
};

/** A WhatsApp link only for a mobile number (Israel +9725…, Italy +393…). */
function whatsappLink(phone: string, locale: string) {
  const e164 = normalizePhone(phone, locale);
  return /^\+(9725\d{8}|393\d{8,9})$/.test(e164) ? `https://wa.me/${e164.slice(1)}` : null;
}

/** Keeps "30 ₪", "€ 39" and "ב-30 ₪" on one line. */
const nb = (x: string) => x.replace(/(\d)\s+(₪|€)/g, "$1\u00a0$2").replace(/(€)\s+(\d)/g, "$1\u00a0$2");

/** Each word rises from behind its own mask, one after the other. */
function Words({ text, className, style, delay = 0, as: Tag = "h2" }: { text: string; className?: string; style?: CSSProperties; delay?: number; as?: "h1" | "h2" | "p" }) {
  return (
    <Tag className={cn("sx-words", className)} style={{ ...style, "--d": `${delay}ms` } as CSSProperties}>
      {nb(text).split(/[ \t\n]+/).map((w, i) => (
        <span key={i} className="w" style={{ "--i": i } as CSSProperties}>
          <span>{w}</span>
          {" "}
        </span>
      ))}
    </Tag>
  );
}

/** A photo that uncovers from the edge, then drifts slowly with the scroll. */
function Photo({ src, className, ratio, delay = 0, drift = 0.06, onClick }: { src: string; className?: string; ratio?: string; delay?: number; drift?: number; onClick?: () => void }) {
  const inner = (
    <div className={cn("sx-unveil relative", ratio)} style={{ "--d": `${delay}ms` } as CSSProperties}>
      <div className={cn("sx-clip absolute inset-0 overflow-hidden", className)}>
        <div className="sx-zoom absolute inset-0">
          <img src={src} alt="" loading="lazy" data-drift={drift} className="sx-parallax absolute inset-0 h-[112%] w-full -translate-y-[6%] object-cover" />
        </div>
      </div>
    </div>
  );
  return onClick ? (
    <button onClick={onClick} className="block w-full text-start" aria-label="">
      {inner}
    </button>
  ) : (
    inner
  );
}

/** Slow parallax for every [data-drift] image, from one scroll listener. */
function useDrift(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    let raf = 0;
    const tick = () => {
      raf = 0;
      const vh = window.innerHeight;
      document.querySelectorAll<HTMLElement>("[data-drift]").forEach((el) => {
        const box = el.parentElement!.getBoundingClientRect();
        if (box.bottom < -100 || box.top > vh + 100) return;
        const k = Number(el.dataset.drift) || 0;
        const p = (box.top + box.height / 2 - vh / 2) / vh;
        el.style.transform = `translate3d(0, ${(-6 - p * k * 100).toFixed(2)}%, 0)`;
      });
    };
    const on = () => (raf ||= requestAnimationFrame(tick));
    tick();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
      cancelAnimationFrame(raf);
    };
  }, [ready]);
}

/** A section with its label in a narrow side column, like a magazine spread. */
function Block({ id, label, children, className, tone }: { id?: string; label?: string; children: ReactNode; className?: string; tone?: CSSProperties }) {
  return (
    <section id={id} className={cn("scroll-mt-20 px-6 py-24 md:px-10 md:py-36", className)} style={tone}>
      <div className="mx-auto grid max-w-[1320px] gap-10 md:grid-cols-12">
        {label && (
          <div className="md:col-span-3">
            <div className="sx-line mb-4 h-px w-full bg-current opacity-30" />
            <p className="sx-fade text-[13px] font-medium uppercase tracking-[0.22em] opacity-60">{label}</p>
          </div>
        )}
        <div className={label ? "md:col-span-9" : "md:col-span-12"}>{children}</div>
      </div>
    </section>
  );
}

/** The business's public landing page (/p/:slug, or its own domain), from its profile and its page content. */
export default function SitePage({ slug }: { slug: string }) {
  const { t: baseT, setLocale, brand, info } = useI18n();
  const { me } = useAuth();
  // The language the visitor chose (the "languages" add-on); empty means the business's own.
  const [lang, setLang] = useState(() => new URLSearchParams(window.location.search).get("lang") ?? "");
  const [site, setSite] = useState<Site | null>(null);
  const [missing, setMissing] = useState(false);
  const [chat, setChat] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [posts, setPosts] = useState<PostCard[]>([]);
  const [open, setOpen] = useState<number | null>(0);
  const heroRef = useRef<HTMLElement>(null);

  useEffect(() => {
    api<Site>(`/api/public/site/${encodeURIComponent(slug)}${lang ? `?lang=${encodeURIComponent(lang)}` : ""}`)
      .then((s) => {
        if (isLocale(s.locale)) setLocale(s.locale);
        setSite(s);
        document.title = s.content.headline ? `${s.business} · ${s.content.headline}` : s.business;
        const meta = document.querySelector('meta[name="description"]') ?? document.head.appendChild(Object.assign(document.createElement("meta"), { name: "description" }));
        meta.setAttribute("content", (s.content.sub || s.about).slice(0, 160));
      })
      .catch(() => setMissing(true));
    api<PostCard[]>(`/api/public/site/${encodeURIComponent(slug)}/blog`).then(setPosts).catch(() => setPosts([]));
  }, [slug, lang]);
  useEffect(() => {
    if (site?.lang) document.documentElement.lang = site.lang;
  }, [site?.lang]);
  // The page's own labels in the chosen language, when the page is shown translated.
  const t: typeof baseT = ((key: string, vars?: Record<string, string | number>) => {
    const own = site?.chrome?.[key];
    if (!own) return baseT(key as Parameters<typeof baseT>[0], vars);
    return own.replace(/\{(\w+)\}/g, (m, k: string) => (vars && k in vars ? String(vars[k]) : m));
  }) as typeof baseT;
  const pickLang = (code: string) => {
    const next = code === site?.locale ? "" : code;
    const u = new URL(window.location.href);
    if (next) u.searchParams.set("lang", next);
    else u.searchParams.delete("lang");
    window.history.replaceState(null, "", u);
    setLang(next);
  };
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > (heroRef.current?.offsetHeight ?? 400) - 90);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [site]);
  // The fonts of every design and of the business's logo; the browser fetches only those in use.
  useEffect(() => {
    if (!site) return;
    const id = `brand-fonts-${site.locale === "it" ? "it" : "he"}`;
    if (!document.getElementById(id))
      document.head.appendChild(Object.assign(document.createElement("link"), { id, rel: "stylesheet", href: `/brand-fonts/all-${site.locale === "it" ? "it" : "he"}.css` }));
    // The owner may have picked their own fonts, beyond the voices.
    if (site.brand?.fontCss && !document.querySelector(`link[href="${site.brand.fontCss}"]`))
      document.head.appendChild(Object.assign(document.createElement("link"), { rel: "stylesheet", href: site.brand.fontCss }));
  }, [site]);
  // A page in its own chunk appears a moment later: its entrances are watched from then.
  const [ready, setReady] = useState(false);
  useReveal(!!site && (!site.content.design || ready));
  useDrift(!!site);

  if (missing)
    return (
      <div className="space-y-3 p-10 text-center text-lg text-slate-600">
        <p>{t("site.notFound")}</p>
        {/* A page that is switched off is seen by its own people once they are in: they may have come by their own link, on another device. */}
        {window.location.pathname.startsWith("/p/") && !me?.user && <a className="inline-flex min-h-11 items-center text-base underline underline-offset-4" href={`/login?next=${encodeURIComponent(window.location.pathname)}`}>{t("site.ownerIn")}</a>}
      </div>
    );
  if (!site) return <Spinner />;

  const c = site.content;
  const style: SiteStyle = c.style || "editorial";
  const rhythm = STYLE_BASE[style] ?? "editorial";
  const look = LOOKS[style] ?? LOOKS.editorial;
  // The business's brand kit, when it has one: its colours lead, and its display font names it.
  const kit = site.brand;
  const he = site.locale !== "it";
  const dark = c.theme === "dark";
  const accent = c.color || kit?.palette.primary || brand.primary;
  const paper = dark ? "#141311" : look.paper;
  const ink = dark ? "#EDE7DC" : look.ink;
  const alt = dark ? "#1C1B18" : look.alt;
  const display: CSSProperties = { fontFamily: he ? look.display.he : look.display.it, fontWeight: look.weight, letterSpacing: look.tracking, textTransform: look.upper && !he ? "uppercase" : undefined };
  const logoDark = !scrolled && rhythm === "bold";
  const logo = kit?.logoUrl ? (
    <img src={kit.logoUrl} alt={site.business} className={cn("h-9 w-auto max-w-[180px] object-contain", logoDark && "rounded bg-white/90 p-1")} />
  ) : kit?.logoHtml ? (
    <span role="img" aria-label={site.business} className="block [zoom:0.8]"><FitLogo html={logoDark ? kit.logoHtmlLight! : kit.logoHtml} start /></span>
  ) : null;

  const base = window.location.pathname.startsWith("/p/") ? `/p/${slug}` : "";
  const book = site.bookingPath ?? (safeLink(site.externalBooking) || null) ?? site.contactFormPath;
  const bookLabel = c.ctaLabel || (site.bookingPath || site.externalBooking ? t("site.book") : t("site.contact"));
  const wa = site.phone ? whatsappLink(site.phone, site.locale) : null;
  const dir = site.dir ?? info.dir;
  const Arrow = dir === "rtl" ? ArrowLeft : ArrowRight;
  const headline = c.headline || site.business;
  const sub = nb(c.sub || site.about);
  const place = (site.address || site.serviceArea).split("\n")[0];
  const firstHours = site.hours.split("\n")[0];
  const storyImage = c.galleryUrls[0] ?? null;
  const gallery = c.galleryUrls.slice(storyImage && (c.story || site.about) ? 1 : 0);
  const reviews = safeLink(site.reviewLink);
  const nav = [
    site.services.length > 0 && { href: "#menu", label: t("site.menu") },
    (c.story || site.about) && { href: "#about", label: t("site.aboutLabel") },
    site.faq.length > 0 && { href: "#faq", label: t("site.faq") },
    { href: "#visit", label: t("site.visit") },
  ].filter(Boolean) as { href: string; label: string }[];
  const meta = [place, firstHours].filter(Boolean);

  // Buttons: a solid ink (or accent) block and a quiet text link. No pills with shadows.
  const solid = (big = false, onDark = false) =>
    book ? (
      <a
        href={book}
        className={cn("group inline-flex items-center gap-3 font-medium transition-colors duration-300", big ? "px-8 py-4 text-base md:text-lg" : "px-5 py-2.5 text-sm", rhythm === "editorial" ? "rounded-full" : rhythm === "warm" ? "rounded-[3px]" : "rounded-none")}
        style={{ background: rhythm === "bold" ? accent : onDark ? paper : ink, color: rhythm === "bold" ? "#fff" : onDark ? ink : paper }}
      >
        {bookLabel}
        <Arrow className="size-4 transition-transform duration-500 group-hover:-translate-x-1 ltr:group-hover:translate-x-1" />
      </a>
    ) : null;
  const quiet = (onDark = false) =>
    site.widgetToken ? (
      <button onClick={() => setChat(true)} className={cn("inline-flex items-center gap-2 border-b pb-1 text-base transition-opacity hover:opacity-70", onDark ? "border-white/50" : "border-current")}>
        {t("site.chat")}
      </button>
    ) : wa ? (
      <a href={wa} target="_blank" rel="noopener" className={cn("inline-flex items-center gap-2 border-b pb-1 text-base transition-opacity hover:opacity-70", onDark ? "border-white/50" : "border-current")}>
        <WhatsAppMark className="size-5" />
        {t("site.whatsapp")}
      </a>
    ) : null;

  const metaRow = (onDark = false) =>
    meta.length > 0 && (
      <p className={cn("sx-fade flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] uppercase tracking-[0.2em]", onDark ? "text-white/75" : "opacity-60")}>
        {meta.map((m, i) => (
          <span key={i} className="inline-flex items-center gap-4">
            {i > 0 && <span aria-hidden className="inline-block h-px w-6 bg-current opacity-60" />}
            {m}
          </span>
        ))}
      </p>
    );

  const chatWindow = (
    <>
      {chat && site.widgetToken && (
        <div className="fixed bottom-4 end-4 z-50 h-[min(600px,calc(100vh-2rem))] w-[min(380px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <button onClick={() => setChat(false)} className="absolute end-2 top-2 z-10 rounded-full bg-white/80 p-1 text-slate-600" aria-label={t("common.close")}>
            <X className="size-4" />
          </button>
          <iframe title={t("site.chat")} src={`/w/${site.widgetToken}`} className="h-full w-full border-0" />
        </div>
      )}
    </>
  );
  // A page that is not online yet, seen by the business's own people.
  const draftBar = site.draft && (
    <div className="flex flex-wrap items-center justify-center gap-x-6 bg-slate-900 px-4 py-1 text-base text-white">
      <p className="py-2">{t("site.draft")}</p>
      <a href="/site" className="inline-flex min-h-11 items-center underline underline-offset-4">{t("site.draftBack")}</a>
    </div>
  );
  if (c.design)
    return (
      <Suspense fallback={<Spinner />}>
        {draftBar}
        <FreshPage
          site={site}
          t={t}
          wa={wa}
          onReady={() => setReady(true)}
          onChat={site.widgetToken ? () => setChat(true) : null}
          languages={
            site.languages.length > 1 ? (
              <select aria-label={baseT("siteLangs.switch")} value={site.lang} onChange={(e) => pickLang(e.target.value)} className="min-h-11 cursor-pointer appearance-none bg-transparent text-base outline-offset-2">
                {site.languages.map((l) => (
                  <option key={l.code} value={l.code} className="text-slate-900">{l.label}</option>
                ))}
              </select>
            ) : null
          }
          extras={(letters, surface) =>
            site.video || site.callback || posts.length > 0 ? (
              <div className="md:col-span-2">
                {posts.length > 0 && (
                  <ul>
                    {posts.slice(0, 4).map((p) => (
                      <li key={p.slug}><a href={`${base}/blog/${p.slug}`} className="inline-flex min-h-11 items-center text-xl underline-offset-4 hover:underline">{p.title}</a></li>
                    ))}
                  </ul>
                )}
                {site.video && <VideoCall slug={slug} t={t} ink={letters} accent={letters} surface={surface} />}
                {site.callback && <CallbackForm slug={slug} t={t} ink={letters} accent={letters} surface={surface} privacyUrl={site.privacy.url} />}
              </div>
            ) : null
          }
        />
        {chatWindow}
      </Suspense>
    );

  const marqueeItems = (site.services.length ? site.services.map((s) => s.name) : c.benefits.map((b) => b.title)).filter(Boolean);

  return (
    <main dir={dir} className="min-h-full pb-16 md:pb-0" style={{ background: paper, color: ink, "--color-brand-600": accent } as CSSProperties}>
      {draftBar && <div className="fixed inset-x-0 bottom-0 z-50">{draftBar}</div>}
      {/* Top bar: a wordmark, a few quiet links, one action. Clear over the opening, paper once scrolled. */}
      <header
        className={cn("fixed inset-x-0 top-0 z-40 transition-all duration-500", scrolled ? "border-b backdrop-blur-md" : "border-b border-transparent")}
        style={scrolled ? { background: `${paper}e6`, borderColor: `${ink}1f` } : undefined}
      >
        <div className="mx-auto flex h-16 max-w-[1320px] items-center gap-8 px-6 md:px-10">
          <a href="#top" className={cn("min-w-0 text-[1.6rem] leading-none transition-colors", !scrolled && rhythm === "bold" && "text-white")} style={display}>
            {logo ?? site.business}
          </a>
          <nav className={cn("ms-auto hidden items-center gap-8 text-[14px] md:flex", !scrolled && rhythm === "bold" && "text-white/85")}>
            {nav.map((n) => (
              <a key={n.href} href={n.href} className="transition-opacity hover:opacity-60">
                {n.label}
              </a>
            ))}
          </nav>
          {site.languages.length > 1 && (
            <select
              aria-label={baseT("siteLangs.switch")}
              value={site.lang}
              onChange={(e) => pickLang(e.target.value)}
              className={cn("ms-auto cursor-pointer appearance-none bg-transparent text-[13px] outline-none md:ms-0", !scrolled && rhythm === "bold" && "text-white")}
            >
              {site.languages.map((l) => (
                <option key={l.code} value={l.code} className="text-slate-900">{l.label}</option>
              ))}
            </select>
          )}
          {book && (
            <a href={book} className={cn("ms-auto inline-flex flex-none items-center gap-2 border-b pb-0.5 text-[14px] font-medium md:ms-0", !scrolled && rhythm === "bold" ? "border-white/60 text-white" : "border-current")}>
              {bookLabel} <Arrow className="size-3.5" />
            </a>
          )}
        </div>
      </header>

      {/* ---------- Opening ---------- */}
      {rhythm === "bold" ? (
        <section id="top" ref={heroRef} className="relative isolate flex min-h-[100svh] flex-col justify-end overflow-hidden" style={{ background: look.ink, color: "#fff" }}>
          {c.heroUrl && (
            <>
              <img src={c.heroUrl} alt="" className="sx-hero-img absolute inset-0 -z-10 size-full object-cover" />
              <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black via-black/45 to-black/20" />
            </>
          )}
          <div className="mx-auto w-full max-w-[1320px] px-6 pb-10 pt-28 md:px-10 md:pb-14">
            {metaRow(true)}
            <Words as="h1" text={headline} className="mt-6 leading-[0.86] [text-wrap:balance]" style={{ ...display, fontSize: look.scale }} />
            <div className="sx-line mt-10 h-px w-full bg-white/40" style={{ "--d": "500ms" } as CSSProperties} />
            <div className="mt-8 grid items-end gap-8 md:grid-cols-12">
              {sub && <p className="sx-fade whitespace-pre-line text-lg leading-relaxed text-white/85 md:col-span-6 md:text-xl" style={{ "--d": "600ms" } as CSSProperties}>{sub}</p>}
              <div className="sx-fade flex flex-wrap items-center gap-6 md:col-span-6 md:justify-end" style={{ "--d": "750ms" } as CSSProperties}>
                {solid(true)}
                {quiet(true)}
              </div>
            </div>
          </div>
        </section>
      ) : rhythm === "warm" ? (
        <section id="top" ref={heroRef} className="px-6 pb-10 pt-32 md:px-10 md:pt-40">
          <div className="mx-auto max-w-[1320px] text-center">
            <div className="flex justify-center">{metaRow()}</div>
            <Words as="h1" text={headline} className="mx-auto mt-8 max-w-5xl leading-[1.02] [text-wrap:balance]" style={{ ...display, fontSize: look.scale }} />
            {sub && <p className="sx-fade mx-auto mt-8 max-w-xl whitespace-pre-line text-lg leading-relaxed opacity-75 md:text-xl" style={{ "--d": "500ms" } as CSSProperties}>{sub}</p>}
            <div className="sx-fade mt-10 flex flex-wrap items-center justify-center gap-6" style={{ "--d": "650ms" } as CSSProperties}>
              {solid(true)}
              {quiet()}
            </div>
          </div>
          {c.heroUrl && (
            <div className="mx-auto mt-16 max-w-[1320px] md:mt-24">
              <Photo src={c.heroUrl} ratio="aspect-[4/5] md:aspect-[21/9]" className="rounded-[3px]" delay={300} drift={0.08} />
              {place && <p className="sx-fade mt-3 text-[13px] opacity-55">{site.business} · {place}</p>}
            </div>
          )}
        </section>
      ) : (
        <section id="top" ref={heroRef} className="px-6 pt-24 md:px-10 md:pt-28">
          <div className="mx-auto grid max-w-[1320px] items-end gap-12 md:min-h-[calc(100svh-7rem)] md:grid-cols-12">
            <div className={cn("pb-6 md:pb-16", c.heroUrl ? "md:col-span-7" : "md:col-span-12")}>
              {metaRow()}
              <Words as="h1" text={headline} className="mt-8 leading-[0.98] [text-wrap:balance]" style={{ ...display, fontSize: look.scale }} />
              {sub && <p className="sx-fade mt-8 max-w-lg whitespace-pre-line text-lg leading-relaxed opacity-70 md:text-xl" style={{ "--d": "500ms" } as CSSProperties}>{sub}</p>}
              <div className="sx-fade mt-10 flex flex-wrap items-center gap-6" style={{ "--d": "650ms" } as CSSProperties}>
                {solid(true)}
                {quiet()}
              </div>
            </div>
            {c.heroUrl && (
              <div className="md:col-span-5 md:-me-10">
                <Photo src={c.heroUrl} ratio="aspect-[4/5]" delay={250} drift={0.08} />
                {place && <p className="sx-fade mt-3 text-[13px] opacity-55">{place}</p>}
              </div>
            )}
          </div>
        </section>
      )}

      {/* A slow strip of what the place does (bold and warm). */}
      {rhythm !== "editorial" && marqueeItems.length >= 2 && (
        <div dir="ltr" className="overflow-hidden border-y py-5" style={{ borderColor: `${ink}1f`, background: rhythm === "bold" ? accent : "transparent", color: rhythm === "bold" ? "#fff" : ink }}>
          <div className="sx-marquee-track" style={{ "--speed": `${Math.max(24, marqueeItems.length * 7)}s` } as CSSProperties}>
            {[0, 1].map((k) => (
              <div key={k} className="flex shrink-0 items-center" aria-hidden={k === 1}>
                {[...marqueeItems, ...marqueeItems].map((m, i) => (
                  <span key={i} className="flex items-center whitespace-nowrap text-3xl md:text-5xl" style={display}>
                    <span className="px-8">{m}</span>
                    <span aria-hidden className="inline-block size-2 rounded-full bg-current opacity-60" />
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---------- The price list, set like a menu ---------- */}
      {site.services.length > 0 && (
        <Block id="menu" label={t("site.menu")}>
          <ul>
            {site.services.map((s, i) => (
              <li key={s.name} className="sx-fade" style={{ "--d": `${Math.min(i, 8) * 60}ms` } as CSSProperties}>
                <a href={book ?? "#visit"} className="sx-row group flex items-baseline gap-4 border-b py-6 no-underline md:py-7" style={{ borderColor: `${ink}26` }}>
                  <span className="text-2xl leading-tight md:text-[2.4rem]" style={display}>{s.name}</span>
                  {s.minutes > 0 && <span className="hidden text-[13px] uppercase tracking-[0.18em] opacity-50 sm:inline">{t("site.minutes", { n: s.minutes })}</span>}
                  <span aria-hidden className="mx-2 hidden flex-1 border-b border-dotted opacity-30 md:block" style={{ borderColor: ink }} />
                  <span className="ms-auto whitespace-nowrap text-xl tabular-nums md:ms-0 md:text-2xl" style={{ ...display, color: rhythm === "bold" ? accent : undefined }}>{s.price}</span>
                  <Arrow className="size-5 shrink-0 opacity-0 transition-opacity duration-300 group-hover:opacity-60" />
                </a>
              </li>
            ))}
          </ul>
        </Block>
      )}

      {/* ---------- The story, with the person behind it ---------- */}
      {(c.story || site.about) && (
        <Block id="about" label={t("site.aboutLabel")} tone={{ background: alt, color: rhythm === "bold" && !dark ? "#fff" : ink }}>
          <div className={cn("grid items-start gap-12", storyImage && "lg:grid-cols-9")}>
            <div className={storyImage ? "lg:col-span-5" : ""}>
              {c.storyTitle && <Words text={c.storyTitle} className="text-4xl leading-[1.05] md:text-6xl" style={display} />}
              <p className="sx-fade mt-8 max-w-2xl whitespace-pre-line text-lg leading-[1.75] opacity-80 md:text-xl" style={{ "--d": "200ms" } as CSSProperties}>
                {c.story || site.about}
              </p>
              {(c.ownerName || c.ownerRole) && (
                <div className="sx-fade mt-10 flex items-center gap-4" style={{ "--d": "300ms" } as CSSProperties}>
                  <span aria-hidden className="inline-block h-px w-10 bg-current opacity-50" />
                  <p>
                    <span className="text-2xl" style={display}>{c.ownerName}</span>
                    {c.ownerRole && <span className="ms-3 text-[13px] uppercase tracking-[0.18em] opacity-60">{c.ownerRole}</span>}
                  </p>
                </div>
              )}
            </div>
            {storyImage && (
              <div className="lg:col-span-4 lg:mt-24">
                <Photo src={storyImage} ratio="aspect-[3/4]" className={rhythm === "warm" ? "rounded-[3px]" : ""} drift={0.1} onClick={() => setLightbox(storyImage)} />
              </div>
            )}
          </div>
        </Block>
      )}

      {/* ---------- Design toolkit: the owner's chosen ready line figure, only when the page carries one ---------- */}
      {c.figure && (
        <Suspense fallback={null}>
          <HairlineSignature figure={c.figure} locale={site.locale} paper={paper} ink={ink} />
        </Suspense>
      )}

      {/* ---------- Why here: a numbered list, not cards ---------- */}
      {c.benefits.length > 0 && (
        <Block label={t("site.why")}>
          <ol>
            {c.benefits.map((b, i) => (
              <li key={i} className="grid gap-3 border-b py-10 md:grid-cols-9 md:gap-10" style={{ borderColor: `${ink}26` }}>
                <span className="sx-fade text-[13px] tabular-nums opacity-50 md:col-span-1" style={{ "--d": `${i * 80}ms` } as CSSProperties}>({String(i + 1).padStart(2, "0")})</span>
                <Words text={b.title} className="text-3xl leading-[1.05] md:col-span-4 md:text-[2.6rem]" style={display} delay={i * 80} />
                <p className="sx-fade text-lg leading-relaxed opacity-70 md:col-span-4" style={{ "--d": `${i * 80 + 150}ms` } as CSSProperties}>{b.text}</p>
              </li>
            ))}
          </ol>
        </Block>
      )}

      {/* ---------- Pictures, set like a magazine page ---------- */}
      {gallery.length > 0 && (
        <section className="px-6 pb-24 md:px-10 md:pb-36">
          <div className="mx-auto grid max-w-[1320px] gap-4 md:grid-cols-12 md:gap-6">
            {gallery.slice(0, 5).map((url, i) => {
              const spans = ["md:col-span-7", "md:col-span-5 md:mt-32", "md:col-span-4 md:col-start-2", "md:col-span-6 md:mt-20", "md:col-span-5 md:col-start-4"];
              const ratios = ["aspect-[4/3]", "aspect-[3/4]", "aspect-square", "aspect-[16/10]", "aspect-[4/3]"];
              return (
                <div key={url} className={spans[i]}>
                  <Photo src={url} ratio={ratios[i]} className={rhythm === "warm" ? "rounded-[3px]" : ""} delay={i * 120} drift={0.05 + (i % 2) * 0.05} onClick={() => setLightbox(url)} />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ---------- What customers said (the owner's real quotes only) ---------- */}
      {(c.testimonials ?? []).length > 0 && (
        <Block label={t("site.words")} tone={{ background: rhythm === "bold" ? look.ink : alt, color: rhythm === "bold" ? "#fff" : ink }}>
          <div className="space-y-16">
            {c.testimonials.map((q, i) => (
              <figure key={i}>
                <Words as="p" text={`“${q.quote}”`} className="text-3xl leading-[1.2] md:text-5xl" style={display} />
                <figcaption className="sx-fade mt-6 text-[13px] uppercase tracking-[0.18em] opacity-60" style={{ "--d": "300ms" } as CSSProperties}>
                  {q.name}
                  {q.detail && ` · ${q.detail}`}
                </figcaption>
              </figure>
            ))}
            {reviews && (
              <a href={reviews} target="_blank" rel="noopener" className="sx-fade inline-flex items-center gap-2 border-b border-current pb-1 text-sm">
                <span className="flex">{[0, 1, 2, 3, 4].map((i) => <Star key={i} className="size-3.5 fill-current" />)}</span> {t("site.reviews")}
              </a>
            )}
          </div>
        </Block>
      )}

      {/* ---------- Questions ---------- */}
      {site.faq.length > 0 && (
        <Block id="faq" label={t("site.faq")}>
          <div className="border-t" style={{ borderColor: `${ink}26` }}>
            {site.faq.map((f, i) => (
              <div key={f.q} className="sx-fade border-b" style={{ borderColor: `${ink}26`, "--d": `${Math.min(i, 6) * 50}ms` } as CSSProperties}>
                <button onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i} className="flex w-full items-center justify-between gap-6 py-6 text-start text-xl md:text-2xl" style={display}>
                  {f.q}
                  {open === i ? <Minus className="size-5 shrink-0 opacity-60" /> : <Plus className="size-5 shrink-0 opacity-60" />}
                </button>
                <div className={cn("grid transition-all duration-500 ease-out", open === i ? "grid-rows-[1fr] pb-7 opacity-100" : "grid-rows-[0fr] opacity-0")}>
                  <p className="max-w-2xl overflow-hidden whitespace-pre-line text-lg leading-relaxed opacity-75">{f.a}</p>
                </div>
              </div>
            ))}
          </div>
        </Block>
      )}

      {/* ---------- Closing: one big line and the way in ---------- */}
      {book && (
        <section className="overflow-hidden px-6 py-28 md:px-10 md:py-40" style={{ background: rhythm === "bold" ? accent : ink, color: rhythm === "bold" ? "#fff" : paper }}>
          <div className="mx-auto max-w-[1320px]">
            <Words text={c.closingTitle || headline} className="max-w-5xl leading-[0.98] [text-wrap:balance]" style={{ ...display, fontSize: rhythm === "bold" ? "clamp(3.6rem, 10vw, 9rem)" : "clamp(2.8rem, 6vw, 5.6rem)" }} />
            {c.closingText && <p className="sx-fade mt-8 max-w-xl text-lg leading-relaxed opacity-80 md:text-xl" style={{ "--d": "300ms" } as CSSProperties}>{c.closingText}</p>}
            {c.steps.length > 0 && (
              <ol className="sx-fade mt-12 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] uppercase tracking-[0.18em] opacity-70" style={{ "--d": "400ms" } as CSSProperties}>
                {c.steps.map((s, i) => (
                  <li key={i} className="flex items-center gap-5">
                    {i > 0 && <Arrow aria-hidden className="size-3.5" />}
                    {s.title}
                  </li>
                ))}
              </ol>
            )}
            <div className="sx-fade mt-12" style={{ "--d": "500ms" } as CSSProperties}>
              {rhythm === "bold" ? (
                <a href={book} className="group inline-flex items-center gap-3 bg-white px-8 py-4 text-lg font-medium" style={{ color: look.ink }}>
                  {bookLabel} <Arrow className="size-5 transition-transform duration-500 group-hover:-translate-x-1 ltr:group-hover:translate-x-1" />
                </a>
              ) : (
                solid(true, true)
              )}
            </div>
          </div>
        </section>
      )}

      {/* ---------- From the blog: a reading list ---------- */}
      {posts.length > 0 && (
        <Block id="blog" label={t("site.blog")}>
          <ul className="border-t" style={{ borderColor: `${ink}26` }}>
            {posts.slice(0, 4).map((p, i) => (
              <li key={p.slug} className="sx-fade" style={{ "--d": `${i * 70}ms` } as CSSProperties}>
                <a href={`${base}/blog/${p.slug}`} className="sx-row group flex items-center gap-6 border-b py-7 no-underline" style={{ borderColor: `${ink}26` }}>
                  {p.cover && <img src={p.cover} alt="" loading="lazy" className="hidden size-20 shrink-0 object-cover grayscale transition duration-500 group-hover:grayscale-0 sm:block" />}
                  <span className="flex-1">
                    <span className="block text-2xl leading-tight md:text-3xl" style={display}>{p.title}</span>
                    <span className="mt-2 line-clamp-1 block opacity-60">{p.excerpt}</span>
                  </span>
                  <Arrow className="size-5 shrink-0 opacity-40 transition-opacity group-hover:opacity-100" />
                </a>
              </li>
            ))}
          </ul>
        </Block>
      )}

      {/* ---------- Visit: an information table. The map opens in the visitor's own app: one shown here would bring Google's cookies with it ---------- */}
      <Block id="visit" label={t("site.visit")}>
        <div className="grid gap-12">
          <dl className="border-t" style={{ borderColor: `${ink}26` }}>
            {[
              place && { k: t("site.addressLabel"), v: <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(site.address || site.serviceArea)}`} target="_blank" rel="noopener" className="hover:opacity-70">{site.address || site.serviceArea} <Arrow className="inline size-4" /></a> },
              site.hours && { k: t("site.hours"), v: <span className="whitespace-pre-line">{site.hours}</span> },
              site.phone && { k: t("site.phoneLabel"), v: <a href={`tel:${site.phone}`} dir="ltr" className="hover:opacity-70">{site.phone}</a> },
              wa && { k: t("site.whatsapp"), v: <a href={wa} target="_blank" rel="noopener" className="inline-flex items-center gap-2 hover:opacity-70"><WhatsAppMark className="size-5" />{t("site.whatsapp")} <Arrow className="size-4" /></a> },
              site.email && { k: t("site.emailLabel"), v: <a href={`mailto:${site.email}`} dir="ltr" className="break-all hover:opacity-70">{site.email}</a> },
            ]
              .filter(Boolean)
              .map((row, i) => {
                const r = row as { k: string; v: ReactNode };
                return (
                  <div key={i} className="sx-fade grid grid-cols-3 gap-4 border-b py-5" style={{ borderColor: `${ink}26`, "--d": `${i * 60}ms` } as CSSProperties}>
                    <dt className="text-[13px] uppercase tracking-[0.18em] opacity-55">{r.k}</dt>
                    <dd className="col-span-2 text-lg leading-relaxed">{r.v}</dd>
                  </div>
                );
              })}
          </dl>
        </div>
        {site.video && <VideoCall slug={slug} t={t} ink={ink} accent={accent} />}
        {site.callback && <CallbackForm slug={slug} t={t} ink={ink} accent={accent} privacyUrl={site.privacy.url} />}
      </Block>

      {/* ---------- Footer: the name, very large ---------- */}
      <footer className="overflow-hidden px-6 pb-8 pt-16 md:px-10" style={{ borderTop: `1px solid ${ink}1f` }}>
        <div className="mx-auto max-w-[1320px]">
          <Words as="p" text={site.business} className="leading-[0.9]" style={{ ...display, fontSize: "clamp(3rem, 11vw, 11rem)" }} />
          <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] opacity-55">
            <span>© {new Date().getFullYear()} {site.business}</span>
            <a href={site.privacy.url} className="underline-offset-4 hover:underline">{t("privacy.link")}</a>
            {site.vat && <span>{t("site.vat", { vat: site.vat })}</span>}
            {site.branding !== false && <span>{t("common.poweredBy", { brand: brand.name })}</span>}
          </div>
        </div>
      </footer>

      {/* Phone: the actions always at hand, in the page's own ink. */}
      <div className="fixed inset-x-0 bottom-0 z-40 flex md:hidden" style={{ background: ink, color: paper }}>
        {site.phone && (
          <a href={`tel:${site.phone}`} className="flex flex-1 items-center justify-center gap-2 py-4 text-sm" aria-label={t("site.call")}>
            <Phone className="size-4" /> {t("site.call")}
          </a>
        )}
        {wa && (
          <a href={wa} target="_blank" rel="noopener" className="flex flex-1 items-center justify-center gap-2 border-s py-4 text-sm" style={{ borderColor: `${paper}33` }}>
            <WhatsAppMark className="size-4" /> {t("site.whatsapp")}
          </a>
        )}
        {book && (
          <a href={book} className="flex flex-[1.3] items-center justify-center gap-2 py-4 text-sm font-medium" style={{ background: accent, color: "#fff" }}>
            {bookLabel} <Arrow className="size-4" />
          </a>
        )}
      </div>

      {/* Chat with the business's agent */}
      {site.widgetToken && !chat && (
        <button
          onClick={() => setChat(true)}
          aria-label={t("site.chat")}
          className={cn("fixed bottom-20 end-5 z-40 size-14 place-items-center rounded-full shadow-lg transition hover:scale-105 md:bottom-6 md:grid", scrolled ? "grid" : "hidden")}
          style={{ background: ink, color: paper }}
        >
          <MessageCircle className="size-6" />
        </button>
      )}
      {chatWindow}

      {lightbox && (
        <button onClick={() => setLightbox(null)} className="fixed inset-0 z-50 grid place-items-center bg-black/90 p-6" aria-label={t("common.close")}>
          <img src={lightbox} alt="" className="max-h-full max-w-full" />
        </button>
      )}
    </main>
  );
}

/** The add-ons' buttons on a page our designer laid out: cut like the rest of that page. */
const FRESH_BUTTON = "min-h-14 rounded-[var(--btn)] px-7 text-lg font-semibold transition-opacity duration-200 hover:opacity-90 disabled:opacity-60";

/**
 * "Call me back": a name and a number; the business's assistant calls within minutes (the "leadCallback" add-on).
 * `surface`: on a page our designer laid out, the colour it stands on (often nearly black): the button is then cut out
 * of the letters' colour, and what is typed, asked and refused is as clear there as on paper.
 */
function CallbackForm({ slug, t, ink, accent, surface, privacyUrl }: { slug: string; t: ReturnType<typeof useI18n>["t"]; ink: string; accent: string; surface?: string; privacyUrl: string }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "now" | "later">("idle");
  const [error, setError] = useState<string | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setState("sending");
    setError(null);
    try {
      const r = await api<{ now: boolean }>(`/api/public/site/${encodeURIComponent(slug)}/callback`, { method: "POST", body: { name, phone } });
      setState(r.now ? "now" : "later");
    } catch (err) {
      setError((err as Error).message);
      setState("idle");
    }
  };
  const field = cn("w-full border-b bg-transparent py-3 text-lg outline-none", surface ? "placeholder:text-current placeholder:opacity-85 focus-visible:border-b-2" : "placeholder:opacity-40");
  const line = { borderColor: `${ink}${surface ? "99" : "40"}` };
  return (
    <div className="sx-fade mt-14 border-t pt-10" style={{ borderColor: `${ink}26` }}>
      <h3 className="text-2xl">{t("site.callback.title")}</h3>
      <p className={cn("mt-2", surface ? "text-lg opacity-85" : "opacity-70")}>{t("site.callback.hint")}</p>
      {state === "now" || state === "later" ? (
        <p className="mt-6 text-lg" role="status">{t(state === "now" ? "site.callback.now" : "site.callback.later")}</p>
      ) : (
        <form onSubmit={send} className="mt-6 grid gap-6 md:grid-cols-[1fr_1fr_auto] md:items-end">
          <input aria-label={t("site.callback.name")} placeholder={t("site.callback.name")} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" className={field} style={line} />
          <input aria-label={t("site.callback.phone")} placeholder={t("site.callback.phone")} value={phone} onChange={(e) => setPhone(e.target.value)} required type="tel" dir="ltr" autoComplete="tel" className={field} style={line} />
          <button type="submit" disabled={state === "sending"} className={surface ? FRESH_BUTTON : "px-6 py-3 text-[15px] font-medium text-white disabled:opacity-60"} style={{ background: accent, color: surface }}>
            {t("site.callback.send")}
          </button>
        </form>
      )}
      {error && <p className={surface ? "mt-3 text-lg font-semibold" : "mt-3 text-sm text-red-700"} role="alert">{error}</p>}
      <a href={privacyUrl} className={cn("mt-4 inline-block underline-offset-4 hover:underline", surface ? "py-2 text-base opacity-85" : "text-[13px] opacity-55")}>{t("privacy.link")}</a>
    </div>
  );
}

/** A live video call with the assistant (the "videoAgent" add-on): a room shown in a full-screen frame. */
function VideoCall({ slug, t, ink, accent, surface }: { slug: string; t: ReturnType<typeof useI18n>["t"]; ink: string; accent: string; surface?: string }) {
  const [call, setCall] = useState<{ id: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/public/site/${encodeURIComponent(slug)}/video`;
  const end = () => {
    if (call) void api(`${base}/${call.id}/end`, { method: "POST", body: {} }).catch(() => null);
    setCall(null);
  };
  useEffect(() => {
    if (!call) return;
    const bye = () => navigator.sendBeacon?.(`${base}/${call.id}/end`);
    window.addEventListener("pagehide", bye);
    return () => window.removeEventListener("pagehide", bye);
  }, [call]);
  return (
    <div className="sx-fade mt-14 border-t pt-10" style={{ borderColor: `${ink}26` }}>
      <h3 className="text-2xl">{t("site.video.title")}</h3>
      <p className={cn("mt-2", surface ? "text-lg opacity-85" : "opacity-70")}>{t("site.video.note")}</p>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            setCall(await api<{ id: string; url: string }>(base, { method: "POST", body: {} }));
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
        className={cn("mt-6", surface ? FRESH_BUTTON : "px-6 py-3 text-[15px] font-medium text-white disabled:opacity-60")}
        style={{ background: accent, color: surface }}
      >
        {t("site.video.open")}
      </button>
      {error && <p className={surface ? "mt-3 text-lg font-semibold" : "mt-3 text-sm text-red-700"} role="alert">{error}</p>}
      {call && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/90 p-3 md:p-8" role="dialog" aria-modal="true" aria-label={t("site.video.title")}>
          <iframe title={t("site.video.title")} src={safeLink(call.url)} allow="camera; microphone; autoplay; fullscreen; display-capture" className="w-full flex-1 rounded-xl border-0 bg-black" />
          <button type="button" onClick={end} className="mx-auto mt-3 rounded-full bg-white px-6 py-2.5 text-sm font-medium text-slate-900">
            {t("site.video.close")}
          </button>
        </div>
      )}
    </div>
  );
}

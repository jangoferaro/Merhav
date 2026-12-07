import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CalendarCheck,
  Camera,
  ChevronDown,
  Clock,
  Coffee,
  Heart,
  Home,
  Leaf,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  ShieldCheck,
  Smile,
  Sparkles,
  Star,
  Users,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { isLocale } from "@shared/locale";
import { normalizePhone } from "@shared/phone";
import type { SiteContent, SiteIcon } from "@shared/site";
import { api } from "../lib/api";
import { useReveal } from "../lib/reveal";
import { useI18n } from "../lib/i18n";
import { safeLink } from "@shared/profile";
import { Spinner, cn } from "../components/ui";

type Site = {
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
  branding?: boolean;
};

const ICONS: Record<SiteIcon, typeof Star> = {
  sparkles: Sparkles,
  heart: Heart,
  star: Star,
  clock: Clock,
  shield: ShieldCheck,
  users: Users,
  leaf: Leaf,
  award: Award,
  smile: Smile,
  zap: Zap,
  map: MapPin,
  phone: Phone,
  home: Home,
  wrench: Wrench,
  camera: Camera,
  coffee: Coffee,
};

/** A WhatsApp link only for a mobile number (Israel +9725…, Italy +393…). */
function whatsappLink(phone: string, locale: string) {
  const e164 = normalizePhone(phone, locale);
  return /^\+(9725\d{8}|393\d{8,9})$/.test(e164) ? `https://wa.me/${e164.slice(1)}` : null;
}

/** The business's color drives the whole page: every brand-* class follows it. */
function palette(color: string): CSSProperties {
  return {
    "--color-brand-50": `color-mix(in oklab, ${color} 7%, white)`,
    "--color-brand-100": `color-mix(in oklab, ${color} 16%, white)`,
    "--color-brand-500": `color-mix(in oklab, ${color} 82%, white)`,
    "--color-brand-600": color,
    "--color-brand-700": `color-mix(in oklab, ${color} 78%, black)`,
  } as CSSProperties;
}

function Section({ id, eyebrow, title, children, className }: { id?: string; eyebrow?: string; title?: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cn("scroll-mt-20 px-6 py-20 md:py-28", className)}>
      <div className="mx-auto max-w-6xl">
        {(eyebrow || title) && (
          <div className="mb-12 max-w-2xl" data-reveal>
            {eyebrow && <p className="mb-3 text-sm font-bold uppercase tracking-[0.18em] text-brand-600">{eyebrow}</p>}
            {title && <h2 className="text-3xl font-black leading-tight tracking-tight md:text-5xl">{title}</h2>}
          </div>
        )}
        {children}
      </div>
    </section>
  );
}

export type PostCard = { slug: string; title: string; excerpt: string; cover: string | null; published_at: number | null };

/** The business's public landing page (/p/:slug, or its own domain), from its profile and its page content. */
export default function SitePage({ slug }: { slug: string }) {
  const { t, setLocale, brand, info } = useI18n();
  const [site, setSite] = useState<Site | null>(null);
  const [missing, setMissing] = useState(false);
  const [chat, setChat] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [posts, setPosts] = useState<PostCard[]>([]);
  const heroRef = useRef<HTMLElement>(null);

  useEffect(() => {
    api<Site>(`/api/public/site/${encodeURIComponent(slug)}`)
      .then((s) => {
        if (isLocale(s.locale)) setLocale(s.locale);
        setSite(s);
        document.title = s.content.headline ? `${s.business} · ${s.content.headline}` : s.business;
        const meta = document.querySelector('meta[name="description"]') ?? document.head.appendChild(Object.assign(document.createElement("meta"), { name: "description" }));
        meta.setAttribute("content", (s.content.sub || s.about).slice(0, 160));
      })
      .catch(() => setMissing(true));
    api<PostCard[]>(`/api/public/site/${encodeURIComponent(slug)}/blog`).then(setPosts).catch(() => setPosts([]));
  }, [slug]);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > (heroRef.current?.offsetHeight ?? 400) - 80);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [site]);
  useReveal(!!site);

  if (missing) return <div className="p-10 text-center text-slate-500">{t("site.notFound")}</div>;
  if (!site) return <Spinner />;

  const c = site.content;
  // On the platform the page lives at /p/<slug>; on the business's own domain, at the root.
  const base = window.location.pathname.startsWith("/p/") ? `/p/${slug}` : "";
  const dark = c.theme === "dark";
  const book = site.bookingPath ?? (safeLink(site.externalBooking) || null) ?? site.contactFormPath;
  const bookLabel = c.ctaLabel || (site.bookingPath || site.externalBooking ? t("site.book") : t("site.contact"));
  const wa = site.phone ? whatsappLink(site.phone, site.locale) : null;
  const Arrow = info.dir === "rtl" ? ArrowLeft : ArrowRight;
  const headline = c.headline || site.business;
  const sub = c.sub || site.about;
  const mapQuery = site.address || site.serviceArea;
  const storyImage = c.galleryUrls[0] ?? null;
  const gallery = c.galleryUrls.slice(storyImage && c.story ? 1 : 0);
  const nav = [
    site.services.length > 0 && { href: "#services", label: t("site.services") },
    (c.story || site.about) && { href: "#about", label: c.storyTitle || t("site.why") },
    site.faq.length > 0 && { href: "#faq", label: t("site.faq") },
    { href: "#contact", label: t("site.contactUs") },
  ].filter(Boolean) as { href: string; label: string }[];

  const primaryBtn = (big = false) =>
    book ? (
      <a
        href={book}
        className={cn(
          "group inline-flex items-center gap-2 rounded-full bg-brand-600 font-bold text-white shadow-xl shadow-brand-600/30 transition hover:-translate-y-0.5 hover:bg-brand-700",
          big ? "px-8 py-4 text-lg" : "px-5 py-2.5 text-sm"
        )}
      >
        <CalendarCheck className={big ? "size-5" : "size-4"} /> {bookLabel}
        {big && <Arrow className="size-5 transition group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />}
      </a>
    ) : null;

  return (
    <main style={palette(c.color || brand.primary)} className={cn("min-h-full pb-20 md:pb-0", dark ? "bg-slate-950 text-slate-100" : "bg-white text-slate-900")}>
      {/* Top bar: clear over the photo, solid once the visitor scrolls past it. */}
      <header className={cn("fixed inset-x-0 top-0 z-40 transition-all duration-300", scrolled ? (dark ? "bg-slate-950/90 shadow-lg backdrop-blur" : "bg-white/90 shadow-sm backdrop-blur") : "bg-transparent")}>
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-6 py-3">
          <a href="#top" className={cn("text-lg font-black tracking-tight", !scrolled && "text-white drop-shadow")}>{site.business}</a>
          <nav className="ms-auto hidden items-center gap-6 text-sm font-medium md:flex">
            {nav.map((n) => (
              <a key={n.href} href={n.href} className={cn("transition hover:opacity-70", !scrolled && "text-white/90")}>{n.label}</a>
            ))}
          </nav>
          <div className="ms-auto md:ms-0">{primaryBtn()}</div>
        </div>
      </header>

      {/* Hero */}
      <section id="top" ref={heroRef} className="relative isolate flex min-h-[92vh] items-end overflow-hidden bg-slate-950 text-white">
        {c.heroUrl ? (
          <img src={c.heroUrl} alt="" className="site-hero-img absolute inset-0 -z-10 size-full object-cover" />
        ) : (
          <div className="absolute inset-0 -z-10 bg-brand-700">
            <div className="site-blob absolute -start-1/4 -top-1/4 size-[70vmax] rounded-full bg-brand-500 opacity-60 blur-3xl" />
            <div className="site-blob absolute -bottom-1/3 -end-1/4 size-[60vmax] rounded-full bg-amber-300 opacity-25 blur-3xl [animation-delay:-6s]" />
            <div className="absolute inset-0 opacity-[0.07] [background-image:radial-gradient(white_1px,transparent_1px)] [background-size:22px_22px]" />
          </div>
        )}
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/40 to-black/10" />
        <div className="mx-auto w-full max-w-6xl px-6 pb-20 pt-32 md:pb-28">
          <div className="max-w-3xl">
            {mapQuery && (
              <p data-reveal className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-sm backdrop-blur">
                <MapPin className="size-4" /> {mapQuery.split("\n")[0]}
              </p>
            )}
            <h1 data-reveal style={{ "--d": "80ms" } as CSSProperties} className="text-[2.6rem] font-black leading-[1.05] tracking-tight [text-wrap:balance] sm:text-5xl md:text-7xl">
              {headline}
            </h1>
            {sub && (
              <p data-reveal style={{ "--d": "160ms" } as CSSProperties} className="mt-6 max-w-2xl whitespace-pre-line text-lg leading-relaxed text-white/85 md:text-xl">
                {sub}
              </p>
            )}
            <div data-reveal style={{ "--d": "240ms" } as CSSProperties} className="mt-10 flex flex-wrap items-center gap-3">
              {primaryBtn(true)}
              {site.widgetToken && (
                <button onClick={() => setChat(true)} className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/10 px-7 py-4 text-lg font-semibold backdrop-blur transition hover:bg-white/20">
                  <MessageCircle className="size-5" /> {t("site.chat")}
                </button>
              )}
              {!site.widgetToken && wa && (
                <a href={wa} target="_blank" rel="noopener" className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/10 px-7 py-4 text-lg font-semibold backdrop-blur transition hover:bg-white/20">
                  <MessageCircle className="size-5" /> {t("site.whatsapp")}
                </a>
              )}
            </div>
            {safeLink(site.reviewLink) && (
              <a data-reveal style={{ "--d": "320ms" } as CSSProperties} href={safeLink(site.reviewLink)} target="_blank" rel="noopener" className="mt-8 inline-flex items-center gap-2 text-sm text-white/80 hover:text-white">
                <span className="flex text-amber-300">{[0, 1, 2, 3, 4].map((i) => <Star key={i} className="size-4 fill-current" />)}</span> {t("site.reviews")}
              </a>
            )}
          </div>
        </div>
        <a href={nav[0]?.href ?? "#contact"} aria-label="↓" className="absolute bottom-6 start-1/2 hidden -translate-x-1/2 animate-bounce text-white/70 md:block rtl:translate-x-1/2">
          <ChevronDown className="size-7" />
        </a>
      </section>

      {/* Why us */}
      {c.benefits.length > 0 && (
        <Section eyebrow={t("site.why")} className={dark ? "" : "bg-white"}>
          <div className={cn("grid gap-5", c.benefits.length === 4 ? "md:grid-cols-2 lg:grid-cols-4" : "md:grid-cols-3")}>
            {c.benefits.map((b, i) => {
              const Icon = ICONS[b.icon] ?? Sparkles;
              return (
                <div
                  key={i}
                  data-reveal
                  style={{ "--d": `${i * 90}ms` } as CSSProperties}
                  className={cn("group rounded-3xl p-7 transition duration-300 hover:-translate-y-1", dark ? "bg-white/5 ring-1 ring-white/10 hover:bg-white/10" : "bg-brand-50 hover:shadow-xl hover:shadow-brand-600/10")}
                >
                  <span className="mb-5 grid size-12 place-items-center rounded-2xl bg-brand-600 text-white shadow-lg shadow-brand-600/30 transition group-hover:rotate-6">
                    <Icon className="size-6" />
                  </span>
                  <h3 className="text-lg font-bold">{b.title}</h3>
                  <p className={cn("mt-2 leading-relaxed", dark ? "text-slate-300" : "text-slate-600")}>{b.text}</p>
                </div>
              );
            })}
          </div>
        </Section>
      )}

      {/* Services and prices */}
      {site.services.length > 0 && (
        <Section id="services" eyebrow={t("site.services")} className={dark ? "bg-slate-900" : "bg-slate-50"}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {site.services.map((s, i) => (
              <div
                key={s.name}
                data-reveal
                style={{ "--d": `${(i % 3) * 80}ms` } as CSSProperties}
                className={cn("flex flex-col rounded-3xl p-6 ring-1 transition duration-300 hover:-translate-y-1 hover:shadow-2xl", dark ? "bg-slate-950 ring-white/10" : "bg-white ring-slate-200 hover:shadow-slate-900/10")}
              >
                <h3 className="text-lg font-bold">{s.name}</h3>
                {s.minutes > 0 && (
                  <p className={cn("mt-1 flex items-center gap-1 text-sm", dark ? "text-slate-400" : "text-slate-500")}>
                    <Clock className="size-3.5" /> {t("site.minutes", { n: s.minutes })}
                  </p>
                )}
                <div className="mt-6 flex items-end justify-between gap-3 pt-2">
                  {s.price ? <span className="text-3xl font-black tabular-nums text-brand-600">{s.price}</span> : <span />}
                  {book && (
                    <a href={book} className="inline-flex items-center gap-1 rounded-full bg-brand-600/10 px-4 py-2 text-sm font-bold text-brand-600 transition hover:bg-brand-600 hover:text-white">
                      {t("site.book")} <Arrow className="size-4" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* Our story */}
      {c.story && (
        <Section id="about">
          <div className={cn("grid items-center gap-12", storyImage && "md:grid-cols-2")}>
            {storyImage && (
              <div data-reveal className="relative">
                <div className="absolute -inset-3 -z-0 rotate-2 rounded-[2rem] bg-brand-100" />
                <img src={storyImage} alt="" loading="lazy" className="relative aspect-[4/5] w-full rounded-[2rem] object-cover shadow-2xl" />
              </div>
            )}
            <div data-reveal style={{ "--d": "120ms" } as CSSProperties}>
              <p className="mb-3 text-sm font-bold uppercase tracking-[0.18em] text-brand-600">{site.business}</p>
              <h2 className="text-3xl font-black leading-tight tracking-tight md:text-5xl">{c.storyTitle}</h2>
              <p className={cn("mt-6 whitespace-pre-line text-lg leading-relaxed", dark ? "text-slate-300" : "text-slate-600")}>{c.story}</p>
              {book && <div className="mt-8">{primaryBtn()}</div>}
            </div>
          </div>
        </Section>
      )}
      {!c.story && site.about && c.headline && (
        <Section id="about">
          <p data-reveal className={cn("max-w-3xl whitespace-pre-line text-2xl leading-relaxed md:text-3xl", dark ? "text-slate-200" : "text-slate-700")}>{site.about}</p>
        </Section>
      )}

      {/* Gallery */}
      {gallery.length > 0 && (
        <Section eyebrow={t("site.gallery")} className={dark ? "bg-slate-900" : "bg-slate-50"}>
          <div className="grid auto-rows-[200px] grid-cols-2 gap-3 md:auto-rows-[260px] md:grid-cols-3">
            {gallery.map((url, i) => (
              <button
                key={url}
                data-reveal
                style={{ "--d": `${i * 70}ms` } as CSSProperties}
                onClick={() => setLightbox(url)}
                aria-label={`${t("site.gallery")} ${i + 1}`}
                className={cn("group overflow-hidden rounded-3xl", i === 0 && gallery.length > 2 && "row-span-2")}
              >
                <img src={url} alt="" loading="lazy" className="size-full object-cover transition duration-700 group-hover:scale-105" />
              </button>
            ))}
          </div>
        </Section>
      )}

      {/* How it works */}
      {c.steps.length > 0 && (
        <Section eyebrow={t("site.how")}>
          <ol className="grid gap-8 md:grid-cols-3">
            {c.steps.map((s, i) => (
              <li key={i} data-reveal style={{ "--d": `${i * 100}ms` } as CSSProperties} className="relative">
                <span aria-hidden className="block text-7xl font-black leading-none text-brand-600/70">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="-mt-6 text-xl font-bold">{s.title}</h3>
                <p className={cn("mt-2 leading-relaxed", dark ? "text-slate-300" : "text-slate-600")}>{s.text}</p>
              </li>
            ))}
          </ol>
        </Section>
      )}

      {/* From the blog */}
      {posts.length > 0 && (
        <Section id="blog" eyebrow={t("site.blog")}>
          <div className="grid gap-5 md:grid-cols-3">
            {posts.slice(0, 3).map((p, i) => (
              <a key={p.slug} href={`${base}/blog/${p.slug}`} data-reveal style={{ "--d": `${i * 90}ms` } as CSSProperties} className={cn("group overflow-hidden rounded-3xl ring-1 transition duration-300 hover:-translate-y-1 hover:shadow-xl", dark ? "ring-white/10" : "ring-slate-200")}>
                {p.cover && <img src={p.cover} alt="" loading="lazy" className="aspect-[16/9] w-full object-cover transition duration-700 group-hover:scale-105" />}
                <div className="p-5">
                  <h3 className="text-lg font-bold leading-snug">{p.title}</h3>
                  <p className={cn("mt-2 line-clamp-3 text-sm leading-relaxed", dark ? "text-slate-300" : "text-slate-600")}>{p.excerpt}</p>
                  <span className="mt-3 inline-block text-sm font-bold text-brand-600">{t("site.readMore")}</span>
                </div>
              </a>
            ))}
          </div>
        </Section>
      )}

      {/* FAQ */}
      {site.faq.length > 0 && (
        <Section id="faq" eyebrow={t("site.faq")} className={dark ? "bg-slate-900" : "bg-slate-50"}>
          <div className="mx-auto max-w-3xl space-y-3">
            {site.faq.map((f, i) => (
              <details key={f.q} data-reveal style={{ "--d": `${i * 50}ms` } as CSSProperties} className={cn("group rounded-2xl px-6 py-5 ring-1", dark ? "bg-slate-950 ring-white/10" : "bg-white ring-slate-200")}>
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold">
                  {f.q}
                  <ChevronDown className="size-5 shrink-0 text-brand-600 transition group-open:rotate-180" />
                </summary>
                <p className={cn("mt-3 whitespace-pre-line leading-relaxed", dark ? "text-slate-300" : "text-slate-600")}>{f.a}</p>
              </details>
            ))}
          </div>
        </Section>
      )}

      {/* Closing call to action */}
      {book && (
        <section className="px-6 py-10">
          <div data-reveal className="relative mx-auto max-w-6xl overflow-hidden rounded-[2.5rem] bg-brand-600 px-8 py-16 text-center text-white md:py-24">
            <div className="site-blob absolute -end-24 -top-24 size-96 rounded-full bg-white/15 blur-2xl" />
            <div className="site-blob absolute -bottom-32 -start-16 size-96 rounded-full bg-black/15 blur-2xl [animation-delay:-8s]" />
            <h2 className="relative mx-auto max-w-3xl text-3xl font-black leading-tight tracking-tight [text-wrap:balance] md:text-5xl">{c.closingTitle || headline}</h2>
            {c.closingText && <p className="relative mx-auto mt-4 max-w-2xl text-lg text-white">{c.closingText}</p>}
            <a href={book} className="relative mt-10 inline-flex items-center gap-2 rounded-full bg-white px-8 py-4 text-lg font-bold text-brand-700 shadow-2xl transition hover:-translate-y-0.5">
              <CalendarCheck className="size-5" /> {bookLabel}
            </a>
          </div>
        </section>
      )}

      {/* Contact and how to get here */}
      <Section id="contact" eyebrow={t("site.contactUs")}>
        <div className={cn("grid gap-6", mapQuery && site.address && "lg:grid-cols-2")}>
          <div data-reveal className="grid content-start gap-4 sm:grid-cols-2">
            {site.phone && (
              <a href={`tel:${site.phone}`} className={cn("rounded-3xl p-6 ring-1 transition hover:-translate-y-0.5", dark ? "ring-white/10 hover:bg-white/5" : "ring-slate-200 hover:shadow-lg")}>
                <Phone className="mb-3 size-6 text-brand-600" />
                <p className="text-sm opacity-60">{t("site.call")}</p>
                <p dir="ltr" className="text-lg font-bold rtl:text-end">{site.phone}</p>
              </a>
            )}
            {wa && (
              <a href={wa} target="_blank" rel="noopener" className={cn("rounded-3xl p-6 ring-1 transition hover:-translate-y-0.5", dark ? "ring-white/10 hover:bg-white/5" : "ring-slate-200 hover:shadow-lg")}>
                <MessageCircle className="mb-3 size-6 text-emerald-500" />
                <p className="text-sm opacity-60">{t("site.whatsapp")}</p>
                <p dir="ltr" className="text-lg font-bold rtl:text-end">{site.phone}</p>
              </a>
            )}
            {site.email && (
              <a href={`mailto:${site.email}`} className={cn("rounded-3xl p-6 ring-1 transition hover:-translate-y-0.5", dark ? "ring-white/10 hover:bg-white/5" : "ring-slate-200 hover:shadow-lg")}>
                <Mail className="mb-3 size-6 text-brand-600" />
                <p className="text-sm opacity-60">Email</p>
                <p dir="ltr" className="break-all text-lg font-bold rtl:text-end">{site.email}</p>
              </a>
            )}
            {site.hours && (
              <div className={cn("rounded-3xl p-6 ring-1", dark ? "ring-white/10" : "ring-slate-200")}>
                <Clock className="mb-3 size-6 text-brand-600" />
                <p className="text-sm opacity-60">{t("site.hours")}</p>
                <p className="whitespace-pre-line font-semibold leading-relaxed">{site.hours}</p>
              </div>
            )}
            {mapQuery && (
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`}
                target="_blank"
                rel="noopener"
                className={cn("rounded-3xl p-6 ring-1 transition hover:-translate-y-0.5 sm:col-span-2", dark ? "ring-white/10 hover:bg-white/5" : "ring-slate-200 hover:shadow-lg")}
              >
                <MapPin className="mb-3 size-6 text-brand-600" />
                <p className="text-sm opacity-60">{t("site.findUs")}</p>
                <p className="text-lg font-bold">{mapQuery}</p>
              </a>
            )}
          </div>
          {site.address && (
            <div data-reveal style={{ "--d": "120ms" } as CSSProperties} className="min-h-80 overflow-hidden rounded-3xl ring-1 ring-slate-200">
              <iframe
                title={t("site.findUs")}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                src={`https://maps.google.com/maps?q=${encodeURIComponent(site.address)}&z=15&output=embed`}
                className={cn("size-full min-h-80 border-0", dark && "invert-[.9] hue-rotate-180")}
              />
            </div>
          )}
        </div>
      </Section>

      <footer className={cn("border-t px-6 py-8 text-center text-xs", dark ? "border-white/10 text-slate-500" : "border-slate-100 text-slate-400")}>
        <p className="mb-2 font-semibold">{site.business}</p>
        <a href={site.privacy.url} className="underline">{t("privacy.link")}</a>
        {site.branding !== false && <> · {t("common.poweredBy", { brand: brand.name })}</>}
      </footer>

      {/* Phone: the three actions always at hand. */}
      <div className={cn("fixed inset-x-0 bottom-0 z-40 grid gap-px border-t md:hidden", dark ? "border-white/10 bg-slate-950/95" : "border-slate-200 bg-white/95", "backdrop-blur")} style={{ gridTemplateColumns: `repeat(${[site.phone, wa, book].filter(Boolean).length || 1}, minmax(0,1fr))` }}>
        {site.phone && (
          <a href={`tel:${site.phone}`} className="flex flex-col items-center gap-0.5 py-2.5 text-xs font-semibold">
            <Phone className="size-5 text-brand-600" /> {t("site.call")}
          </a>
        )}
        {wa && (
          <a href={wa} target="_blank" rel="noopener" className="flex flex-col items-center gap-0.5 py-2.5 text-xs font-semibold">
            <MessageCircle className="size-5 text-emerald-500" /> {t("site.whatsapp")}
          </a>
        )}
        {book && (
          <a href={book} className="m-1.5 flex flex-col items-center justify-center gap-0.5 rounded-xl bg-brand-600 py-1.5 text-xs font-bold text-white">
            <CalendarCheck className="size-5" /> {bookLabel}
          </a>
        )}
      </div>

      {/* Chat with the business's agent */}
      {site.widgetToken && !chat && (
        <button
          onClick={() => setChat(true)}
          aria-label={t("site.chat")}
          className="fixed bottom-20 end-5 z-40 grid size-14 place-items-center rounded-full bg-brand-600 text-white shadow-2xl shadow-brand-600/40 transition hover:scale-105 md:bottom-6"
        >
          <MessageCircle className="size-6" />
        </button>
      )}
      {chat && site.widgetToken && (
        <div className="fixed bottom-4 end-4 z-50 h-[min(600px,calc(100vh-2rem))] w-[min(380px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <button onClick={() => setChat(false)} className="absolute end-2 top-2 z-10 rounded-full bg-white/80 p-1 text-slate-600" aria-label={t("common.close")}>
            <X className="size-4" />
          </button>
          <iframe title={t("site.chat")} src={`/w/${site.widgetToken}`} className="h-full w-full border-0" />
        </div>
      )}

      {lightbox && (
        <button onClick={() => setLightbox(null)} className="fixed inset-0 z-50 grid place-items-center bg-black/90 p-6" aria-label={t("common.close")}>
          <img src={lightbox} alt="" className="max-h-full max-w-full rounded-2xl" />
        </button>
      )}
    </main>
  );
}

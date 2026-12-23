import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowDown, CalendarDays, Check, Mail, PenLine, Phone } from "lucide-react";
import { DEFAULT_PALETTE, contrast, mix, onColor } from "@shared/brandkit";
import { siteMessage, type SiteDesign } from "@shared/site";
import { cn } from "../components/ui";
import type { useI18n } from "../lib/i18n";
import type { Site } from "../pages/SitePage";
import { Band, FLOWS, HANGS } from "./Band";

type T = ReturnType<typeof useI18n>["t"];

/** The corners a business's page is cut with: buttons and fields, then tiles and cards. */
const CORNERS: Record<SiteDesign["shape"], [string, string]> = { sharp: ["0px", "0px"], soft: ["8px", "16px"], round: ["18px", "32px"] };

/**
 * A business page as our designer laid it out (content.design): four ways to build a page, not one page in four
 * colours. The business's colours fill whole surfaces, its real prices, days and words are the picture, and every
 * way in opens a message already written, straight in the owner's WhatsApp. One band drawn from its own world (Band.tsx)
 * runs across it. A photo, when there is one, takes its place in the opening. No labels in capitals, no numbered rows,
 * no moving strips.
 */
export default function FreshPage({ site, t, wa, extras, languages, onChat, onReady }: { site: Site; t: T; wa: string | null; extras: (letters: string, surface: string) => ReactNode; languages: ReactNode; onChat: (() => void) | null; onReady: () => void }) {
  useEffect(onReady, []);
  const away = useAway();
  const c = site.content;
  const d = c.design!;
  const he = site.locale !== "it";
  const pal = site.brand?.palette ?? DEFAULT_PALETTE;
  const { ink, paper } = pal;
  const field = pal[d.field];
  // The second colour: whichever of the business's own stands clearly apart from the field.
  const spot = [pal.accent, pal.primary, paper].find((x) => x !== field && contrast(x, field) >= 1.8) ?? paper;
  const on = (bg: string) => onColor(bg, ink, mix("#FFFFFF", paper, 0.5));
  const soft = mix(paper, field, 0.1);
  /** Two darks this close look like one of them went wrong. */
  const near = (a: string, b: string) => contrast(a, b) < 1.5;
  // The last two surfaces of a page, the way in and the footer: each in a colour of its own.
  const end = d.layout === "days" && !near(field, ink) ? field : spot;
  const foot = near(end, ink) ? field : ink;
  const titleColor = contrast(field, paper) >= 4.5 ? field : ink;
  const beside = near(spot, ink) ? field : ink; // the call button next to the main one, on a phone
  const [btn, card] = CORNERS[d.shape] ?? CORNERS.soft;
  const font = site.brand?.display ? `"${site.brand.display}", ${he ? '"Rubik"' : '"Manrope"'}, sans-serif` : he ? '"Rubik", sans-serif' : '"Manrope", sans-serif';
  const body = site.brand?.body ? `"${site.brand.body}", system-ui, sans-serif` : undefined;
  const display: CSSProperties = { fontFamily: font, fontWeight: site.brand?.displayWeight ?? 700, letterSpacing: 0 };

  const services = site.services;
  const priced = services.filter((s) => s.price.trim());
  const headline = c.headline || site.business;
  const sub = nb(c.sub || site.about);
  const place = site.address || site.serviceArea;
  const send = (text: string) => (wa ? `${wa}?text=${encodeURIComponent(text)}` : site.email ? `mailto:${site.email}?body=${encodeURIComponent(text)}` : null);
  const hello = d.hello.trim() || t("site.compose.hello");
  const about = (service: string) => siteMessage({ ...d, hello, message: d.message.includes("{service}") ? d.message : t("site.compose.service", { service: "{service}" }) }, service);
  // Online booking or an outside link leads when the business has one; otherwise the ready message does.
  const direct = send(hello) ?? (site.phone ? `tel:${site.phone}` : null);
  const book = site.bookingPath ?? site.externalBooking;
  const main = book ?? direct ?? site.contactFormPath;
  const label = c.ctaLabel || (book ? t("site.book") : t("site.contact"));
  const outside = (href: string) => (/^https?:/.test(href) ? { target: "_blank", rel: "noopener" } : {});
  /** The mark says what a tap opens: their WhatsApp, a call, a mail, a calendar, a form. Never an arrow. */
  const mark = (href: string, className: string) => {
    if (wa && href.startsWith(wa)) return <WhatsAppMark className={className} />;
    const Icon = href.startsWith("tel:") ? Phone : href.startsWith("mailto:") ? Mail : href === book ? CalendarDays : PenLine;
    return <Icon aria-hidden="true" className={cn("shrink-0", className)} />;
  };

  // Plain functions, not components: a component made inside a render is a new one every time, and would lose what the
  // visitor typed (and its entrance) whenever the page around it renders again.
  const cta = (bg: string, className = "", first = false) =>
    main ? (
      <a href={main} {...outside(main)} data-way={first ? "" : undefined} className={cn("inline-flex min-h-14 items-center justify-center gap-3 rounded-[var(--btn)] px-7 text-lg font-semibold transition-opacity duration-200 hover:opacity-90", className)} style={{ background: bg, color: on(bg) }}>
        {mark(main, "size-6")}
        {label}
      </a>
    ) : null;

  /** The business's own logo when its colours read on this surface; otherwise its name in its own letters. */
  const nameOf = (bg: string) => {
    const kit = site.brand;
    if (kit?.logoUrl) return <img src={kit.logoUrl} alt={site.business} className="h-12 w-auto max-w-[210px] rounded-[var(--btn)] bg-white/90 object-contain p-1" />;
    const drawn = bg === paper ? kit?.logoHtml : on(bg) !== ink ? kit?.logoHtmlLight : null;
    if (drawn) return <span role="img" aria-label={site.business} className={site.business.length > 18 ? "inline-block [zoom:0.6] sm:[zoom:0.9]" : "inline-block [zoom:0.8] sm:[zoom:1]"} dangerouslySetInnerHTML={{ __html: drawn }} />;
    return <span className="text-2xl leading-tight md:text-[1.75rem]" style={display}>{site.business}</span>;
  };

  const bar = (bg: string) => (
    <header className="mx-auto flex w-full max-w-[1360px] items-center justify-between gap-6 px-5 py-5 md:px-10 md:py-7">
      {nameOf(bg)}
      <div className="flex items-center gap-6">
        {languages}
        {site.phone && (
          <a href={`tel:${site.phone}`} aria-label={`${t("site.call")} ${local(site.phone)}`} className="-me-2.5 inline-flex min-h-11 min-w-11 items-center justify-center gap-2.5 text-xl font-semibold hover:underline sm:me-0">
            <Phone className="size-6 sm:size-5" />
            <bdi dir="ltr" className="hidden sm:inline">{local(site.phone)}</bdi>
          </a>
        )}
      </div>
    </header>
  );

  const h2 = (children: ReactNode, className = "", style: CSSProperties = {}) => (
    <h2 className={cn("text-[2.25rem] [text-wrap:balance] md:text-[3.25rem]", className)} style={{ ...display, lineHeight: he ? 1.12 : 1.04, ...style }}>{children}</h2>
  );
  const h3 = (children: ReactNode, className = "") => <h3 className={cn("text-[1.6rem] [text-wrap:balance]", className || "md:text-3xl")} style={{ ...display, lineHeight: 1.15 }}>{children}</h3>;
  const wrap = "mx-auto w-full max-w-[1360px] px-5 md:px-10";

  // ---- The parts every page has, set differently by each layout ----

  /** Services as big tiles: the price is the picture. A bigger price stands taller. */
  const shown = (priced.length ? priced : services).slice(0, 4);
  // One or two stand on the opening's edge like goods on a counter; more, or over a band that flows on, are cards.
  const standing = shown.length <= 2 && !FLOWS.has(d.band);
  const tiles = (tones: string[]) => {
    const rank = [...shown].sort((a, b) => amount(a.price) - amount(b.price));
    return (
      <ul className={cn("grid items-end gap-3 md:gap-4", ["", "grid-cols-1", "grid-cols-2", "grid-cols-2 lg:grid-cols-3", "grid-cols-2"][shown.length])}>
        {shown.map((s, i) => {
          const bg = tones[i % tones.length];
          const href = send(about(s.name)) ?? main;
          const step = priced.length > 1 ? rank.indexOf(s) : 0;
          const inner = (
            <>
              <span className="flex items-start justify-between gap-3">
                <span className="text-lg leading-snug md:text-2xl" style={display}>{s.name}</span>
                {href && mark(href, "size-6 md:size-7")}
              </span>
              {s.price && <span className="mt-auto whitespace-nowrap pt-6 leading-none" style={{ ...display, fontSize: s.price.length > 7 ? "clamp(1.5rem, 2.6vw, 2.4rem)" : "clamp(2.4rem, 5vw, 4.75rem)" }}>{nb(s.price)}</span>}
            </>
          );
          const css: CSSProperties = { background: bg, color: on(bg), minHeight: `${10.5 + step * 3.5}rem` };
          const cls = cn("flex h-full flex-col p-5 md:p-7", standing ? "rounded-t-[var(--card)]" : "rounded-[var(--card)]");
          return (
            <li key={s.name}>
              {href ? <a href={href} {...outside(href)} className={cn(cls, "transition-opacity duration-200 hover:opacity-90")} style={css}>{inner}</a> : <div className={cls} style={css}>{inner}</div>}
            </li>
          );
        })}
      </ul>
    );
  };

  /** Services as a plain list, one tap from a message about that very one. */
  const list = ({ rows, line, big = false }: { rows: typeof services; line: string; big?: boolean }) => (
    <ul>
      {rows.map((s, i) => {
        const href = send(about(s.name)) ?? main;
        const inner = (
          <>
            <span className={cn("min-w-0", big ? "text-[1.6rem] md:text-[2.5rem]" : "text-xl md:text-2xl")} style={{ ...display, lineHeight: 1.15 }}>{s.name}</span>
            <span className="ms-auto flex shrink-0 items-center gap-4">
              {s.price && <span className={cn("whitespace-nowrap tabular-nums", big ? "text-[1.6rem] md:text-[2.5rem]" : "text-xl md:text-2xl")} style={{ ...display, lineHeight: 1.15 }}>{nb(s.price)}</span>}
              {href && mark(href, "size-6")}
            </span>
          </>
        );
        const cls = cn("flex items-center gap-5 border-b", big ? cn("py-6 md:py-8", i === 0 && "md:pt-1") : "min-h-16 py-4");
        // `rounded-none`: these rows are buttons, not links in running text (index.css underlines those).
        return <li key={s.name}>{href ? <a href={href} {...outside(href)} className={cn(cls, "rounded-none transition-opacity duration-200 hover:opacity-75")} style={{ borderColor: line }}>{inner}</a> : <div className={cls} style={{ borderColor: line }}>{inner}</div>}</li>;
      })}
    </ul>
  );

  /** What happens and when, as wide bands of the business's colours. */
  const bands = () => {
    const tones = [field, spot, ink, soft];
    return (
      <ol className={cn("grid", ["", "", "md:grid-cols-2", "md:grid-cols-3", "md:grid-cols-4"][c.steps.length])}>
        {c.steps.map((s, i) => (
          <li key={i} className="flex flex-col gap-4 px-5 py-9 md:min-h-[17rem] md:justify-between md:px-10 md:py-10" style={{ background: tones[i], color: on(tones[i]) }}>
            <h3 className="text-[2rem] [text-wrap:balance] md:text-[2.75rem]" style={{ ...display, lineHeight: he ? 1.1 : 1.02 }}>{s.title}</h3>
            <p className="max-w-sm text-xl leading-relaxed">{nb(s.text)}</p>
          </li>
        ))}
      </ol>
    );
  };

  /** How it goes: one thing leads to the next, down the page. */
  const steps = (mark = titleColor) => (
    <ol className="grid gap-9 md:gap-10">
      {c.steps.map((s, i) => (
        <li key={i} className="grid grid-cols-[2.25rem_1fr] gap-x-4 md:grid-cols-[3.25rem_1fr] md:gap-x-6">
          <span aria-hidden="true" className="pt-1 md:pt-1.5" style={{ color: mark }}>
            {i < c.steps.length - 1 ? <ArrowDown className="size-8 md:size-10" strokeWidth={2.5} /> : <Check className="size-8 md:size-10" strokeWidth={2.5} />}
          </span>
          <div>
            {h3(s.title, "text-[1.75rem] md:text-[2.25rem]")}
            <p className="mt-2 max-w-[34em] text-lg leading-relaxed md:text-xl">{nb(s.text)}</p>
          </div>
        </li>
      ))}
    </ol>
  );

  /** What is good here: across the page, or one under the other with the line itself set large. */
  const reasons = (as: "across" | "down" | "large" | "column" | "beside", columns = "md:grid-cols-[5fr_7fr]") =>
    as === "column" || (as === "beside" && c.benefits.length > 1) ? (
      <div className={cn("grid content-start gap-10 md:gap-12", as === "beside" && (c.benefits.length % 3 ? "md:grid-cols-2 md:gap-x-14 lg:gap-x-20" : "md:grid-cols-3"))}>
        {c.benefits.map((b, i) => (
          <div key={i}>
            {h3(b.title, as === "beside" && c.benefits.length % 3 === 0 ? "text-[2rem] md:text-[2.25rem]" : "text-[2rem] md:text-[2.75rem]")}
            <p className="mt-3 max-w-[34em] text-lg leading-relaxed md:text-xl">{nb(b.text)}</p>
          </div>
        ))}
      </div>
    ) : as === "across" ? (
      <div className={cn("grid gap-10 md:gap-12", ["", "", "md:grid-cols-2", "md:grid-cols-3", "md:grid-cols-2", "md:grid-cols-3", "md:grid-cols-3"][c.benefits.length])}>
        {c.benefits.map((b, i) => (
          <div key={i}>
            {h3(b.title)}
            <p className="mt-3 text-lg leading-relaxed">{nb(b.text)}</p>
          </div>
        ))}
      </div>
    ) : (
      <div className={cn("grid", as !== "down" ? "gap-12 md:gap-16" : "gap-9")}>
        {c.benefits.map((b, i) => (
          <div key={i} className={cn("grid gap-3 md:items-baseline md:gap-8", as !== "down" ? cn(columns, "md:gap-14") : "md:grid-cols-[2fr_3fr]")}>
            {h3(b.title, as !== "down" ? "text-[2rem] md:text-[3rem]" : "")}
            <p className={cn("max-w-[36em] leading-relaxed", as !== "down" ? "text-xl md:text-2xl md:leading-[1.55]" : "text-lg md:text-xl")}>{nb(b.text)}</p>
          </div>
        ))}
      </div>
    );

  /** What is good here beside how it goes, which stands on a colour of its own. */
  const both = () => {
    const on1 = <div key="r" className="md:py-10">{reasons("column")}</div>;
    const on2 = <div key="s" className="self-start rounded-[var(--card)] px-6 py-9 md:p-12" style={{ background: field, color: on(field) }}>{steps(spot)}</div>;
    return <div className="grid gap-12 md:grid-cols-2 md:gap-14 lg:gap-20">{d.next === "steps" ? [on2, on1] : [on1, on2]}</div>;
  };

  const story = (large = false) =>
    c.story || site.about ? (
      <div>
        <p className={cn("max-w-[38em] whitespace-pre-line", large ? "text-xl leading-[1.65] md:text-[1.6rem] md:leading-[1.6]" : "text-lg leading-[1.7] md:text-xl")}>{nb(c.story || site.about)}</p>
        {(c.ownerName || c.ownerRole) && (
          <p className="mt-6 text-lg"><span className="text-2xl" style={display}>{c.ownerName}</span>{c.ownerRole && <span className="block">{c.ownerRole}</span>}</p>
        )}
      </div>
    ) : null;

  const facts = (bg: string, className = "") => (
    <dl className={cn("grid text-lg", className)}>
      {[
        place && { k: site.address ? t("site.addressLabel") : t("site.area"), v: site.address ? <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(site.address)}`} target="_blank" rel="noopener" className="-my-2.5 inline-flex min-h-12 items-center hover:underline">{site.address}</a> : site.serviceArea },
        site.hours && { k: t("site.hoursPlain"), v: <span className="whitespace-pre-line">{whole(site.hours)}</span> },
        site.phone && { k: t("site.phoneLabel"), v: <a href={`tel:${site.phone}`} className="-my-2.5 inline-flex min-h-12 items-center hover:underline"><bdi dir="ltr">{local(site.phone)}</bdi></a> },
        site.email && { k: t("site.emailLabel"), v: <a href={`mailto:${site.email}`} className="-my-2.5 inline-flex min-h-12 items-center break-all hover:underline"><bdi dir="ltr">{site.email}</bdi></a> },
      ]
        .flatMap((r) => (r ? [r as { k: string; v: ReactNode }] : []))
        .map((r) => (
          <div key={r.k} className="grid grid-cols-[7.5rem_1fr] gap-4 border-b py-4" style={{ borderColor: mix(bg, on(bg), 0.28) }}>
            <dt style={{ color: quiet(bg, on(bg)) }}>{r.k}</dt>
            <dd className="leading-relaxed">{r.v}</dd>
          </div>
        ))}
    </dl>
  );

  /** The way in, at the end of every page: the message written and ready, or the one way the business can be reached. */
  const closing = (bg: string, stack = false) => {
    const head = (
      <>
        <h2 className="text-[2.25rem] leading-[1.1] [text-wrap:balance] md:text-[3.25rem]" style={display}>{c.closingTitle.trim() || t("site.compose.title")}</h2>
        {c.closingText.trim() && <p className="mt-5 max-w-xl text-xl leading-relaxed">{nb(c.closingText)}</p>}
      </>
    );
    if (!send("")) return main ? <div>{head}<div className="mt-8">{cta(!near(bg, ink) ? ink : near(spot, ink) ? field : spot)}</div></div> : null;
    return (
      <Composer d={{ ...d, hello }} t={t} head={head} about={about} services={services.map((s) => s.name)} send={send} byMail={!wa} bg={bg} fg={on(bg)} display={display} stack={stack} to={{ name: site.business, where: wa ? local(site.phone) : site.email }}>
        {(href) => (
          <a href={href} {...outside(href)} data-way="" className="m-2 inline-flex min-h-16 items-center justify-center gap-3 rounded-[calc(var(--card)-8px)] px-6 text-xl font-semibold transition-opacity duration-200 hover:opacity-90" style={{ background: ink, color: on(ink) }}>
            {wa && <WhatsAppMark className="size-7" />}
            {wa ? t("site.compose.send") : t("site.compose.mail")}
          </a>
        )}
      </Composer>
    );
  };

  /** What a page gains as the business grows: photos, words of customers, questions. */
  const later = () => {
    const shots = c.galleryUrls;
    const talk = c.testimonials.filter((x) => x.quote.trim());
    return (
      <>
        {shots.length > 0 && (
          <div className={cn(wrap, "grid grid-cols-2 gap-3 pb-16 md:gap-4 md:pb-24", shots.length > 2 && "md:grid-cols-3")}>
            {shots.map((u) => <img key={u} src={u} alt="" loading="lazy" className="aspect-[4/5] w-full rounded-[var(--card)] object-cover" />)}
          </div>
        )}
        {talk.length > 0 && (
          <div className={cn(wrap, "grid gap-10 pb-16 md:pb-24", talk.length > 1 && "md:grid-cols-2")}>
            {talk.map((q, i) => (
              <figure key={i}>
                <blockquote className="text-2xl md:text-3xl" style={{ ...display, lineHeight: 1.25 }}>{q.quote}</blockquote>
                <figcaption className="mt-4 text-lg">{[q.name, q.detail].filter(Boolean).join(", ")}</figcaption>
              </figure>
            ))}
          </div>
        )}
        {site.faq.length > 0 && (
          <div className={cn(wrap, "grid gap-8 pb-16 md:grid-cols-[1fr_2fr] md:pb-24")}>
            {h2(t("site.faq"))}
            <div>
              {site.faq.map((f) => (
                <details key={f.q} className="border-b py-5" style={{ borderColor: mix(paper, ink, 0.18) }}>
                  <summary className="min-h-11 cursor-pointer text-xl md:text-2xl" style={display}>{f.q}</summary>
                  <p className="mt-3 max-w-2xl whitespace-pre-line text-lg leading-relaxed">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        )}
      </>
    );
  };

  const photo = c.heroUrl;
  const title = (o: { cap: number; tall: number; color?: string; className?: string }) => <Sign text={headline} display={display} he={he} {...o} />;
  /** The middle of the page in the order the designer chose: `next` comes first, the rest follow. */
  const inOrder = (parts: Partial<Record<SiteDesign["next"], ReactNode>>) =>
    ([d.next, "story", "reasons", "steps"] as const).filter((k, i, all) => all.indexOf(k) === i).map((k) => <div key={k} className="contents">{parts[k]}</div>);
  const hasReasons = c.benefits.length > 0;
  const hasSteps = c.steps.length > 0;
  /** The drawn band: hung from the top of the page, or where the opening ends and the next surface begins. */
  const hung = HANGS.has(d.band);
  const band = (above: string, below = above, className = "") => <Band kind={d.band} colours={{ field, spot, ink, paper, below }} above={above} className={className} />;

  let page: ReactNode;
  if (d.layout === "sign") {
    page = (
      <>
        <section className={cn("flex flex-col", hung || d.band === "none" ? "md:min-h-[100svh]" : "md:min-h-[calc(100svh-7rem)]")} style={{ background: field, color: on(field) }}>
          {hung && band(field)}
          {bar(field)}
          <div className={cn(wrap, "flex flex-1 flex-col")}>
            {title({ cap: 11.5, tall: 0.42, className: "pt-6 md:pt-8" })}
            <div className={cn("mt-8 grid flex-1 gap-10 md:mt-10", services.length > 0 && "lg:grid-cols-[5fr_7fr] lg:gap-14")}>
              <div className="sx-fade lg:pb-14">
                <p className="max-w-xl text-xl leading-relaxed md:text-[1.4rem]">{sub}</p>
                <div className="mt-7">{cta(spot, "w-full sm:w-auto", true)}</div>
                {photo && <img src={photo} alt="" className="mt-8 aspect-[4/3] w-full rounded-[var(--card)] object-cover" />}
              </div>
              {services.length > 0 && <div className={cn("sx-fade self-end", !standing && (FLOWS.has(d.band) ? "pb-3 md:pb-5" : "pb-8 md:pb-12"))}>{tiles([paper, spot === paper ? soft : spot])}</div>}
            </div>
          </div>
        </section>
        {!hung && band(field, d.next !== "story" && services.length <= shown.length && (hasReasons || hasSteps) ? soft : paper)}
        {services.length > shown.length && (
          <section className={cn(wrap, "grid gap-6 pt-16 md:grid-cols-[5fr_7fr] md:gap-14 md:pt-24", d.next !== "story" && "pb-16 md:pb-24")}>
            {h2(priced.length ? t("site.prices") : t("site.offer"))}
            {list({ rows: services.filter((s) => !shown.includes(s)), line: mix(paper, ink, 0.2) })}
          </section>
        )}
        {inOrder({
          story: (
            <section className={cn(wrap, "grid gap-6 py-16 md:grid-cols-[5fr_7fr] md:gap-14 md:py-28")}>
              {h2(c.storyTitle)}
              {story(true)}
            </section>
          ),
          [d.next === "steps" ? "steps" : "reasons"]: (hasReasons || hasSteps) && (
            <section style={{ background: soft }}>
              <div className={cn(wrap, "py-16 md:py-24")}>{hasReasons && hasSteps ? both() : hasReasons ? reasons("large") : steps()}</div>
            </section>
          ),
        })}
        {later()}
        {main && <section style={{ background: end, color: on(end) }}><div className={cn(wrap, "py-14 md:py-24")}>{closing(end)}</div></section>}
      </>
    );
  } else if (d.layout === "days") {
    page = (
      <>
        <section style={{ background: paper, color: ink }}>
          {hung && band(paper)}
          {bar(paper)}
          <div className={cn(wrap, "pb-10 pt-5 md:pb-14 md:pt-6")}>
            {title({ cap: 10.5, tall: 0.4, color: titleColor })}
            <div className="sx-fade mt-7 flex flex-col gap-6 md:mt-9 md:flex-row md:items-end md:justify-between md:gap-14">
              <p className="max-w-3xl text-xl leading-relaxed md:text-[1.4rem]">{sub}</p>
              <div className="shrink-0">{cta(ink, "w-full sm:w-auto", true)}</div>
            </div>
          </div>
          {photo && <img src={photo} alt="" className="h-[46svh] w-full object-cover md:h-[60svh]" />}
          {!hung && band(paper, hasSteps ? field : paper)}
          {hasSteps && bands()}
        </section>
        {services.length > 0 && (
          <section className={cn(wrap, "grid gap-6 pt-16 md:grid-cols-[1fr_2fr] md:gap-14 md:pt-28")}>
            {h2(priced.length ? t("site.prices") : t("site.offer"))}
            {list({ rows: services, line: mix(paper, ink, 0.2), big: true })}
          </section>
        )}
        <div className="grid gap-16 py-16 md:gap-24 md:py-28">
          {inOrder({
            story: (
              <section className={cn(wrap, "grid gap-6 md:grid-cols-[1fr_2fr] md:gap-14")}>
                {h2(c.storyTitle)}
                {story(true)}
              </section>
            ),
            reasons: hasReasons && <section className={wrap}>{reasons("beside", "md:grid-cols-[1fr_2fr]")}</section>,
          })}
        </div>
        {later()}
        {main && <section style={{ background: end, color: on(end) }}><div className={cn(wrap, "py-14 md:py-24")}>{closing(end)}</div></section>}
      </>
    );
  } else if (d.layout === "split") {
    const bleed = "-mx-5 px-5 md:-mx-12 md:px-12 xl:-mx-20 xl:px-20";
    page = (
      <div className="lg:grid lg:grid-cols-[43fr_57fr]">
        {/* The colour runs the whole length of the page; what stands in it stays in view. */}
        <aside style={{ background: field, color: on(field) }}>
          <div className="flex flex-col lg:sticky lg:top-0 lg:h-[100svh]">
            {hung && band(field, field, "shrink-0")}
            {bar(field)}
            {photo && <img src={photo} alt="" className="h-[38svh] w-full object-cover lg:order-last lg:h-auto lg:min-h-0 lg:flex-1" />}
            <div className={cn("flex flex-col justify-end px-5 pb-10 pt-6 md:px-10 lg:pb-12", !photo && "lg:flex-1")}>
              {title({ cap: 9, tall: 0.44 })}
              <p className="sx-fade mt-6 max-w-md text-lg leading-relaxed md:text-xl">{sub}</p>
              <div className="sx-fade mt-7">{cta(spot, "w-full sm:w-auto", true)}</div>
            </div>
            {!hung && band(field, paper, "shrink-0 lg:order-last")}
          </div>
        </aside>
        <div className="grid gap-16 px-5 pt-14 md:gap-24 md:px-12 md:pt-20 xl:px-20">
          {services.length > 0 && (
            <section>
              {h2(priced.length ? t("site.prices") : t("site.offer"), "mb-4")}
              {list({ rows: services, line: mix(paper, ink, 0.2) })}
            </section>
          )}
          {inOrder({
            story: <section>{h2(c.storyTitle, "mb-6")}{story()}</section>,
            reasons: hasReasons && <section>{reasons("down")}</section>,
            steps: hasSteps && <section className={cn(bleed, "py-12")} style={{ background: soft }}>{steps()}</section>,
          })}
          <div className="-mx-5 empty:hidden md:-mx-10">{later()}</div>
          {main && <section className={cn(bleed, "py-14 md:py-20")} style={{ background: end, color: on(end) }}>{closing(end, true)}</section>}
        </div>
      </div>
    );
  } else {
    page = (
      <>
        {band(paper)}
        {bar(paper)}
        <section className={cn(wrap, "grid gap-10 pb-16 pt-4 md:pb-28 md:pt-8 lg:grid-cols-[7fr_5fr] lg:gap-16")}>
          <div>
            {title({ cap: 7, tall: 0.36, color: titleColor })}
            <p className="sx-fade mt-6 max-w-xl text-xl leading-relaxed">{sub}</p>
            <div className="sx-fade mt-7 lg:hidden">{cta(ink, "w-full sm:w-auto", true)}</div>
            <div className="mt-14 md:mt-20">
              {h2(c.storyTitle, "mb-5", { fontSize: "clamp(1.8rem, 2.9vw, 2.4rem)" })}
              {story(true)}
            </div>
          </div>
          {/* It stays beside the letter while it is read, as long as the whole of it fits on a screen. */}
          <div className={cn("self-start overflow-hidden rounded-[var(--card)]", services.length <= 4 && !photo && "lg:sticky lg:top-8")} style={{ background: field, color: on(field) }}>
            {photo && <img src={photo} alt="" className="aspect-[4/3] w-full object-cover" />}
            <div className="p-6 md:p-9">
              {services.length > 0 && list({ rows: services, line: mix(field, on(field), 0.28) })}
              {facts(field, "mt-2")}
              <div className="mt-7">{cta(spot, "w-full")}</div>
            </div>
          </div>
        </section>
        {(hasReasons || hasSteps) && (
          <section style={{ background: soft }}>
            <div className={cn(wrap, "py-14 md:py-24")}>{hasReasons && hasSteps ? both() : hasReasons ? reasons("across") : steps()}</div>
          </section>
        )}
        <div className="pt-14 empty:hidden md:pt-24">{later()}</div>
        {main && <section style={{ background: end, color: on(end) }}><div className={cn(wrap, "py-14 md:py-24")}>{closing(end)}</div></section>}
      </>
    );
  }

  return (
    <main dir={site.dir ?? undefined} className="min-h-full [&_p]:[text-wrap:pretty]" style={{ background: paper, color: ink, fontFamily: body, "--color-brand-600": titleColor, "--btn": btn, "--card": card } as CSSProperties}>
      {page}
      {/* The room for the button that follows a visitor on a phone belongs to the footer, in its own colour. */}
      <footer className="pb-16 md:pb-0" style={{ background: foot, color: on(foot) }}>
        <div className={cn(wrap, "grid gap-10", d.layout === "letter" ? "py-9" : "py-12 md:grid-cols-2 md:py-16")}>
          <div className={cn(d.layout === "letter" && "flex flex-wrap items-center justify-between gap-x-10 gap-y-4")}>
            {nameOf(foot)}
            <div className={cn("flex flex-wrap items-center gap-x-6 gap-y-2 text-base", d.layout !== "letter" && "mt-6")} style={{ color: quiet(foot, on(foot)) }}>
              <a href={site.privacy.url} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">{t("privacy.link")}</a>
              {site.reviewLink && <a href={site.reviewLink} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">{t("site.reviews")}</a>}
              {onChat && <button type="button" onClick={onChat} className="min-h-11 underline-offset-4 hover:underline">{t("site.chat")}</button>}
              {site.vat && <span>{t("site.vat", { vat: site.vat })}</span>}
              {site.branding !== false && <span>{t("common.poweredBy", { brand: he ? "BEESNESS.ai" : "AIGENTI.it" })}</span>}
            </div>
          </div>
          {d.layout !== "letter" && facts(foot)}
          {extras(on(foot), foot)}
        </div>
      </footer>

      {/* On a phone the way in is always at hand: once the page's own button is off the screen, this one is on it. */}
      {main && away && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex md:hidden">
          <a href={main} {...outside(main)} className="flex min-h-16 flex-1 items-center justify-center gap-3 rounded-none text-lg font-semibold" style={{ background: spot, color: on(spot) }}>
            {mark(main, "size-6")}{label}
          </a>
          {site.phone && main !== `tel:${site.phone}` && (
            <a href={`tel:${site.phone}`} aria-label={t("site.call")} className="grid w-16 place-items-center" style={{ background: beside, color: on(beside) }}><Phone className="size-5" /></a>
          )}
        </div>
      )}
    </main>
  );
}

/** The visitor picks what it is about and sees the message written; one tap opens it in the owner's WhatsApp. */
function Composer({ d, t, head, to, about, services, send, byMail, bg, fg, display, stack, children }: {
  d: SiteDesign; t: T; head: ReactNode; to: { name: string; where: string }; about: (s: string) => string; services: string[]; send: (text: string) => string | null; byMail: boolean;
  bg: string; fg: string; display: CSSProperties; stack: boolean; children: (href: string) => ReactNode;
}) {
  // null: nothing chosen yet (what the main button sends); "": something else.
  const [pick, setPick] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [own, setOwn] = useState<string | null>(null);
  const first = pick === null ? d.hello : pick ? about(pick) : t("site.compose.hello");
  const text = own ?? [first, siteMessage({ ...d, hello: "" }, "", answer)].filter(Boolean).join(" ");
  const line = edge(bg, fg);
  return (
    <div className={cn("grid gap-10", !stack && "lg:grid-cols-2 lg:gap-16")} data-composer="">
      <div>
        {head}
        <p className="mt-8 text-lg">{t(byMail ? "site.compose.hintMail" : "site.compose.hint")}</p>
        {services.length > 0 && (
          <fieldset className="mt-5">
            <legend className="sr-only">{t("site.compose.about")}</legend>
            <div className="flex flex-wrap gap-3">
              {[...services.slice(0, 8), ""].map((s) => {
                const active = pick === s;
                return (
                  <button key={s || "other"} type="button" aria-pressed={active} onClick={() => { setPick(active ? null : s); setOwn(null); }} className="min-h-12 rounded-[var(--btn)] border-2 px-4 py-2 text-start text-lg leading-snug transition-colors duration-200" style={{ borderColor: active ? fg : line, background: active ? fg : "transparent", color: active ? bg : fg }}>
                    {s || t("site.compose.other")}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
        {d.question && d.answer.includes("{answer}") && (
          <label className="mt-7 block max-w-sm text-lg">
            {d.question}
            <input value={answer} onChange={(e) => { setAnswer(e.target.value.slice(0, 60)); setOwn(null); }} maxLength={60} autoComplete="off" className="mt-2 min-h-12 w-full rounded-[var(--btn)] border-2 bg-transparent px-4 text-lg outline-offset-2" style={{ borderColor: line }} />
          </label>
        )}
      </div>
      <div className="flex flex-col self-end overflow-hidden rounded-[var(--card)]" style={{ background: "#FFFFFF", color: "#1C1A17" }}>
        <p className="flex flex-wrap items-baseline justify-between gap-x-4 px-5 pt-5 text-lg md:px-7 md:pt-6">
          <span style={display}>{to.name}</span>
          <bdi dir="ltr" className="text-base text-[#5E5A54]">{to.where}</bdi>
        </p>
        <textarea aria-label={t("site.compose.text")} value={text} onChange={(e) => setOwn(e.target.value.slice(0, 600))} rows={3} className="min-h-[8.5rem] w-full resize-none bg-transparent px-5 py-4 text-xl leading-relaxed outline-offset-[-4px] [field-sizing:content] md:px-7 md:text-2xl md:leading-relaxed" />
        {children(send(text)!)}
      </div>
    </div>
  );
}

/** True while none of the page's own ways in (its main button, the ready message) is on the screen. */
function useAway() {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const seen = new Set<Element>();
    const io = new IntersectionObserver((es) => {
      for (const e of es) e.isIntersecting ? seen.add(e.target) : seen.delete(e.target);
      setAway(seen.size === 0);
    });
    document.querySelectorAll("[data-way]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return away;
}

/** A slightly quieter tone of the text colour that still reads easily on this surface (6 to 1). */
const quiet = (bg: string, fg: string) => [0.24, 0.16, 0.08].map((x) => mix(fg, bg, x)).find((x) => contrast(x, bg) >= 6) ?? fg;
/** The edge of a field or a choice: it has to be seen (3 to 1). */
const edge = (bg: string, fg: string) => [0.4, 0.5, 0.6, 0.7, 0.8].map((x) => mix(bg, fg, x)).find((x) => contrast(x, bg) >= 3) ?? fg;

/** A line that says two things says each on its own line, when both are long enough to stand alone. */
const phrases = (h: string) => {
  const parts = h.split(/(?<=[,:;.])\s+/);
  return parts.length === 2 && parts.every((x) => x.length >= 8) && Math.max(...parts.map((x) => x.length)) <= 34 ? parts : [h];
};

/**
 * The headline, set like a painted sign: as large as its width and a share of the screen's height allow, measured in
 * the business's own letters once they are here. No word is ever wider than the screen.
 */
function Sign({ text, display, he, cap, tall, color, className }: { text: string; display: CSSProperties; he: boolean; cap: number; tall: number; color?: string; className?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const lines = phrases(text);
  const lh = he ? 1.06 : 1;
  const [px, setPx] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const font = `${display.fontWeight} 100px ${display.fontFamily}`;
    const pen = document.createElement("canvas").getContext("2d");
    const set = () => {
      const w = el.clientWidth * 0.985;
      if (!w || !pen) return;
      pen.font = font;
      const em = (x: string) => pen.measureText(x).width / 100;
      const fits = w / Math.max(...text.split(/\s+/).map(em));
      const top = Math.min((window.innerWidth * cap) / 100, 200, fits);
      const room = Math.max(300, window.innerHeight * tall);
      // From the largest down: the first size whose lines, wrapped as they will be, stay inside the height.
      const rows = (size: number) => lines.reduce((n, l) => n + wrapped(l.split(/\s+/).map(em), em(" "), w / size), 0);
      let size = Math.max(top, Math.min(44, fits));
      while (size > 40 && rows(size) * size * lh > room) size -= 2;
      // A little smaller, when that saves a row: a phrase broken in one place less.
      for (let s = size; s >= size * 0.84; s--) if (rows(s) < rows(size)) { size = s; break; }
      // A phrase that fits whole on its line at nearly this size stays whole.
      const whole = w / Math.max(...lines.map(em));
      if (whole < size && whole >= size * (lines.length > 1 ? 0.66 : 0.85)) size = whole;
      setPx(Math.floor(size));
    };
    set();
    let live = true;
    void document.fonts.load(font, text).then(() => live && set());
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      live = false;
      ro.disconnect();
    };
  }, [text, cap, tall, display.fontFamily, display.fontWeight]);
  return (
    <h1 ref={ref} className={cn("sx-fade", className)} style={{ ...display, color, fontSize: px || "3.4rem", lineHeight: lh }}>
      {lines.map((l, i) => (
        <span key={i} className="block [text-wrap:balance]">{i < lines.length - 1 ? `${l} ` : l}</span>
      ))}
    </h1>
  );
}
/** How many rows these words take at this width (all in the same unit). */
function wrapped(words: number[], space: number, width: number) {
  let rows = 1, x = 0;
  for (const w of words) {
    if (x && x + space + w > width) { rows++; x = w; }
    else x += (x ? space : 0) + w;
  }
  return rows;
}
const amount = (price: string) => Number((price.match(/\d[\d.,]*/)?.[0] ?? "0").replace(/[.,](?=\d{3}\b)/g, "").replace(",", ".")) || 0;
/** Keeps "30 ₪", "€ 39" on one line. */
const nb = (x: string) => x.replace(/(\d)\s+(₪|€)/g, "$1\u00a0$2").replace(/(€)\s+(\d)/g, "$1\u00a0$2");
/** "9:00-19:30" stays in one piece: no line ends at its hyphen. */
const whole = (x: string) => x.split(/(\d[\d:.]*\s?[-–]\s?\d[\d:.]*)/).map((part, i) => (i % 2 ? <span key={i} className="whitespace-nowrap">{part}</span> : part));
/** The number as people here write it. */
const local = (p: string) => p.replace(/^\+972/, "0").replace(/^\+39\s?/, "").replace(/^(05\d)(\d{3})(\d{4})$/, "$1-$2-$3").replace(/^(3\d{2})(\d{3})(\d{3,4})$/, "$1 $2 $3");

function WhatsAppMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={cn("shrink-0", className)}>
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
    </svg>
  );
}

import { useEffect, useState } from "react";
import { CalendarCheck, Clock, Mail, MapPin, MessageCircle, Phone, Star, X } from "lucide-react";
import { isLocale } from "@shared/locale";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Spinner } from "../components/ui";

type Site = {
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

/** The business's public page (/p/:slug, or its own domain), built from the profile. */
export default function SitePage({ slug }: { slug: string }) {
  const { t, setLocale, brand } = useI18n();
  const [site, setSite] = useState<Site | null>(null);
  const [missing, setMissing] = useState(false);
  const [chat, setChat] = useState(false);
  useEffect(() => {
    api<Site>(`/api/public/site/${encodeURIComponent(slug)}`)
      .then((s) => {
        if (isLocale(s.locale)) setLocale(s.locale);
        setSite(s);
        document.title = s.business;
        const meta = document.querySelector('meta[name="description"]') ?? document.head.appendChild(Object.assign(document.createElement("meta"), { name: "description" }));
        meta.setAttribute("content", s.about.slice(0, 160));
      })
      .catch(() => setMissing(true));
  }, [slug]);
  if (missing) return <div className="p-10 text-center text-slate-500">{t("site.notFound")}</div>;
  if (!site) return <Spinner />;
  const book = site.bookingPath ?? site.externalBooking;

  return (
    <div className="min-h-full bg-white">
      <header className="bg-gradient-to-b from-brand-50 to-white">
        <div className="mx-auto max-w-4xl px-6 pb-12 pt-16 text-center">
          <h1 className="text-4xl font-extrabold text-slate-900 md:text-5xl">{site.business}</h1>
          {site.about && <p className="mx-auto mt-4 max-w-2xl whitespace-pre-line text-lg text-slate-600">{site.about}</p>}
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            {book && (
              <a href={book} className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-6 py-3 font-semibold text-white shadow-lg shadow-brand-600/20 hover:bg-brand-700">
                <CalendarCheck className="size-5" /> {t("site.book")}
              </a>
            )}
            {site.widgetToken && (
              <button onClick={() => setChat(true)} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-6 py-3 font-semibold text-slate-800 hover:border-brand-500">
                <MessageCircle className="size-5" /> {t("site.chat")}
              </button>
            )}
            {!book && site.contactFormPath && (
              <a href={site.contactFormPath} className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-6 py-3 font-semibold text-white">{t("site.contact")}</a>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-4xl gap-8 px-6 pb-16 md:grid-cols-5">
        <section className="md:col-span-3">
          {site.services.length > 0 && (
            <>
              <h2 className="mb-3 text-xl font-bold">{t("site.services")}</h2>
              <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
                {site.services.map((s) => (
                  <li key={s.name} className="flex items-center justify-between gap-4 px-4 py-3">
                    <span>
                      <span className="font-medium">{s.name}</span>
                      {s.minutes > 0 && <span className="ms-2 text-sm text-slate-400">{t("site.minutes", { n: s.minutes })}</span>}
                    </span>
                    {s.price && <span className="font-semibold tabular-nums">{s.price}</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
          {site.faq.length > 0 && (
            <>
              <h2 className="mb-3 mt-8 text-xl font-bold">{t("site.faq")}</h2>
              <div className="space-y-2">
                {site.faq.map((f) => (
                  <details key={f.q} className="rounded-xl border border-slate-200 px-4 py-3">
                    <summary className="cursor-pointer font-medium">{f.q}</summary>
                    <p className="mt-2 whitespace-pre-line text-slate-600">{f.a}</p>
                  </details>
                ))}
              </div>
            </>
          )}
        </section>
        <aside className="space-y-3 md:col-span-2">
          <div className="space-y-3 rounded-2xl border border-slate-200 p-5 text-sm">
            {site.hours && <p className="flex gap-2"><Clock className="size-4 shrink-0 text-brand-600" /> <span className="whitespace-pre-line">{site.hours}</span></p>}
            {site.address && (
              <p className="flex gap-2">
                <MapPin className="size-4 shrink-0 text-brand-600" />
                <a className="underline" target="_blank" rel="noopener" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(site.address)}`}>{site.address}</a>
              </p>
            )}
            {!site.address && site.serviceArea && <p className="flex gap-2"><MapPin className="size-4 shrink-0 text-brand-600" /> {site.serviceArea}</p>}
            {site.phone && <p className="flex gap-2"><Phone className="size-4 shrink-0 text-brand-600" /> <a dir="ltr" href={`tel:${site.phone}`}>{site.phone}</a></p>}
            {site.email && <p className="flex gap-2"><Mail className="size-4 shrink-0 text-brand-600" /> <a dir="ltr" href={`mailto:${site.email}`}>{site.email}</a></p>}
          </div>
          {site.reviewLink && (
            <a href={site.reviewLink} target="_blank" rel="noopener" className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 p-4 text-sm font-medium hover:border-brand-500">
              <Star className="size-4 text-amber-500" /> {t("site.reviews")}
            </a>
          )}
        </aside>
      </main>

      <footer className="border-t border-slate-100 py-6 text-center text-xs text-slate-400">
        <a href={site.privacy.url} className="underline">{t("privacy.link")}</a>
        {site.branding !== false && <> · {t("common.poweredBy", { brand: brand.name })}</>}
      </footer>

      {chat && site.widgetToken && (
        <div className="fixed bottom-4 end-4 z-50 h-[min(600px,calc(100vh-2rem))] w-[min(380px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <button onClick={() => setChat(false)} className="absolute end-2 top-2 z-10 rounded-full bg-white/80 p-1 text-slate-600" aria-label={t("common.close")}>
            <X className="size-4" />
          </button>
          <iframe title={t("site.chat")} src={`/w/${site.widgetToken}`} className="h-full w-full border-0" />
        </div>
      )}
    </div>
  );
}

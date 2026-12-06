import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { isLocale } from "@shared/locale";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Markdown } from "../components/Chat";
import { Spinner } from "../components/ui";

type Post = { slug: string; title: string; excerpt: string; body: string; cover: string | null; published_at: number | null };
type Site = { business: string; locale: string; content: { color: string } };

/** One article of a business's blog, on its public page (/p/<slug>/blog/<post> or /blog/<post> on its domain). */
export default function BlogPostPage({ slug, post }: { slug: string; post: string }) {
  const { t, setLocale, brand, day, info } = useI18n();
  const [p, setP] = useState<Post | null>(null);
  const [site, setSite] = useState<Site | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    api<Site>(`/api/public/site/${encodeURIComponent(slug)}`)
      .then((s) => {
        if (isLocale(s.locale)) setLocale(s.locale);
        setSite(s);
      })
      .catch(() => setMissing(true));
    api<Post>(`/api/public/site/${encodeURIComponent(slug)}/blog/${encodeURIComponent(post)}`)
      .then((x) => {
        setP(x);
        document.title = x.title;
        const meta = document.querySelector('meta[name="description"]') ?? document.head.appendChild(Object.assign(document.createElement("meta"), { name: "description" }));
        meta.setAttribute("content", x.excerpt.slice(0, 160));
      })
      .catch(() => setMissing(true));
  }, [slug, post]);
  if (missing) return <div className="p-10 text-center text-slate-500">{t("site.notFound")}</div>;
  if (!p || !site) return <Spinner />;
  const home = window.location.pathname.startsWith("/p/") ? `/p/${slug}` : "/";
  const Back = info.dir === "rtl" ? ArrowRight : ArrowLeft;
  return (
    <div className="min-h-full bg-white text-slate-900" style={site.content.color ? ({ "--color-brand-600": site.content.color } as React.CSSProperties) : undefined}>
      <header className="border-b border-slate-100">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-4">
          <a href={home} className="text-lg font-bold">{site.business}</a>
          <a href={home} className="inline-flex items-center gap-1 text-sm text-brand-600"><Back className="size-4" /> {t("site.backToSite")}</a>
        </div>
      </header>
      <article className="mx-auto max-w-3xl px-6 py-10">
        {p.cover && <img src={p.cover} alt="" className="mb-8 aspect-[2/1] w-full rounded-3xl object-cover" />}
        <h1 className="text-4xl font-black leading-tight [text-wrap:balance] md:text-5xl">{p.title}</h1>
        {p.published_at && <p className="mt-3 text-sm text-slate-500">{day(p.published_at)}</p>}
        {p.excerpt && <p className="mt-6 text-xl leading-relaxed text-slate-600">{p.excerpt}</p>}
        <div className="prose-article mt-8 text-lg leading-loose"><Markdown text={p.body} /></div>
        <div className="mt-12 rounded-3xl bg-brand-600 p-8 text-center text-white">
          <p className="text-2xl font-bold">{site.business}</p>
          <a href={home} className="mt-4 inline-block rounded-full bg-white px-6 py-3 font-bold text-brand-600">{t("site.backToSite")}</a>
        </div>
      </article>
      <footer className="py-6 text-center text-xs text-slate-500">{t("common.poweredBy", { brand: brand.name })}</footer>
    </div>
  );
}

import { useEffect, useState } from "react";
import { ExternalLink, LayoutTemplate, Plus, Sparkles, Trash2 } from "lucide-react";
import { type SiteContent } from "@shared/site";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, Input, Label, Select, Textarea, cn } from "./ui";

type Media = { id: string; kind: string; mime: string; title: string };
type Res = { content: SiteContent; imageGen: boolean };

/** The words and pictures of the business's landing page: written by the AI, edited by the owner. */
export function SiteEditor() {
  const { t, brand } = useI18n();
  const [c, setC] = useState<SiteContent | null>(null);
  const [imageGen, setImageGen] = useState(false);
  const [withImages, setWithImages] = useState(true);
  const [media, setMedia] = useState<Media[]>([]);
  const [busy, setBusy] = useState<"" | "gen" | "save">("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [slug, setSlug] = useState<string>("");

  const loadMedia = () => api<{ media: Media[] }>("/api/studio").then((d) => setMedia(d.media.filter((m) => m.mime.startsWith("image/"))));
  useEffect(() => {
    api<Res>("/api/site/content").then((r) => {
      setC(r.content);
      setImageGen(r.imageGen);
    });
    loadMedia();
    api<{ slug: string }>("/api/site").then((s) => setSlug(s.slug));
  }, []);
  if (!c) return null;

  const run = async (what: typeof busy, fn: () => Promise<Res>) => {
    setBusy(what);
    setError(null);
    setSaved(false);
    try {
      const r = await fn();
      setC(r.content);
      setImageGen(r.imageGen);
      setSaved(true);
      if (what === "gen") loadMedia();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const save = () => run("save", () => api<Res>("/api/site/content", { method: "PUT", body: c }));
  const generate = () => run("gen", () => api<Res>("/api/site/content/generate", { method: "POST", body: { images: imageGen && withImages } }));
  const set = (patch: Partial<SiteContent>) => setC({ ...c, ...patch });
  const img = (id: string) => `/api/studio/media/${id}/file`;
  const toggleGallery = (id: string) => set({ gallery: c.gallery.includes(id) ? c.gallery.filter((g) => g !== id) : [...c.gallery, id].slice(0, 12) });

  return (
    <Card className="space-y-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold"><LayoutTemplate className="size-4 text-brand-600" /> {t("siteEditor.title")}</h2>
          <p className="mt-1 text-sm text-slate-500">{t("siteEditor.subtitle")}</p>
        </div>
        {slug && (
          <a href={`/p/${slug}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-brand-600 underline">
            {t("siteEditor.preview")} <ExternalLink className="size-3.5" />
          </a>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-50 p-3">
        <Button onClick={generate} loading={busy === "gen"} disabled={!!busy}>
          <Sparkles className="size-4" /> {t("siteEditor.generate")}
        </Button>
        {imageGen && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-brand-600" checked={withImages} onChange={(e) => setWithImages(e.target.checked)} /> {t("siteEditor.generateImages")}
          </label>
        )}
        {busy === "gen" && <span className="text-sm text-slate-600">{t("siteEditor.generating")}</span>}
      </div>

      <div>
        <Label hint={t("siteEditor.pickHint")}>{t("siteEditor.hero")}</Label>
        {media.length === 0 ? (
          <p className="text-sm text-slate-500">{t("siteEditor.noImages")}</p>
        ) : (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {media.map((m) => (
              <button key={m.id} type="button" onClick={() => set({ heroId: c.heroId === m.id ? "" : m.id })} className={cn("size-20 shrink-0 overflow-hidden rounded-lg border-2", c.heroId === m.id ? "border-brand-600" : "border-transparent opacity-80 hover:opacity-100")}>
                <img src={img(m.id)} alt={m.title} loading="lazy" className="size-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
      {media.length > 0 && (
        <div>
          <Label>{t("siteEditor.gallery")} ({c.gallery.length})</Label>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {media.map((m) => {
              const i = c.gallery.indexOf(m.id);
              return (
                <button key={m.id} type="button" onClick={() => toggleGallery(m.id)} className={cn("relative size-20 shrink-0 overflow-hidden rounded-lg border-2", i >= 0 ? "border-brand-600" : "border-transparent opacity-80 hover:opacity-100")}>
                  <img src={img(m.id)} alt={m.title} loading="lazy" className="size-full object-cover" />
                  {i >= 0 && <span className="absolute start-1 top-1 grid size-5 place-items-center rounded-full bg-brand-600 text-xs font-bold text-white">{i + 1}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label>{t("siteEditor.headline")}</Label>
          <Input value={c.headline} maxLength={120} onChange={(e) => set({ headline: e.target.value })} />
        </div>
        <div className="sm:col-span-2">
          <Label>{t("siteEditor.sub")}</Label>
          <Textarea rows={2} value={c.sub} maxLength={300} onChange={(e) => set({ sub: e.target.value })} />
        </div>
        <div>
          <Label>{t("siteEditor.cta")}</Label>
          <Input value={c.ctaLabel} maxLength={40} onChange={(e) => set({ ctaLabel: e.target.value })} />
        </div>
        <div className="flex items-end gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="color" value={c.color || brand.primary} onChange={(e) => set({ color: e.target.value })} className="h-9 w-11 cursor-pointer rounded border border-slate-200" /> {t("siteEditor.color")}
          </label>
          <label className="flex items-center gap-2 text-sm">
            {t("siteEditor.theme")}
            <Select value={c.theme} onChange={(e) => set({ theme: e.target.value as SiteContent["theme"] })} className="w-auto">
              <option value="light">{t("siteEditor.theme.light")}</option>
              <option value="dark">{t("siteEditor.theme.dark")}</option>
            </Select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            {t("siteEditor.style")}
            <Select value={c.style} onChange={(e) => set({ style: e.target.value as SiteContent["style"] })} className="w-auto">
              <option value="">{t("siteEditor.style.auto")}</option>
              <option value="editorial">{t("siteEditor.style.editorial")}</option>
              <option value="bold">{t("siteEditor.style.bold")}</option>
              <option value="warm">{t("siteEditor.style.warm")}</option>
            </Select>
          </label>
        </div>
      </div>

      <div className="space-y-2">
        <Label>{t("siteEditor.benefits")}</Label>
        {c.benefits.map((b, i) => (
          <div key={i} className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
            <Input className="sm:w-48" value={b.title} placeholder={t("siteEditor.benefitTitle")} onChange={(e) => set({ benefits: c.benefits.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} />
            <Input value={b.text} placeholder={t("siteEditor.benefitText")} onChange={(e) => set({ benefits: c.benefits.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
            <Button variant="ghost" className="px-2" aria-label={t("common.delete")} onClick={() => set({ benefits: c.benefits.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></Button>
          </div>
        ))}
        {c.benefits.length < 6 && (
          <Button variant="ghost" className="text-sm" onClick={() => set({ benefits: [...c.benefits, { icon: "sparkles", title: "", text: "" }] })}><Plus className="size-4" /> {t("siteEditor.add")}</Button>
        )}
      </div>

      <div className="grid gap-3">
        <div>
          <Label>{t("siteEditor.storyTitle")}</Label>
          <Input value={c.storyTitle} maxLength={120} onChange={(e) => set({ storyTitle: e.target.value })} />
        </div>
        <div>
          <Label>{t("siteEditor.story")}</Label>
          <Textarea rows={4} value={c.story} maxLength={1500} onChange={(e) => set({ story: e.target.value })} />
        </div>
      </div>

      <div className="space-y-2">
        <Label>{t("siteEditor.owner")}</Label>
        <div className="grid gap-2 sm:grid-cols-2">
          <Input value={c.ownerName} maxLength={80} placeholder={t("siteEditor.ownerName")} onChange={(e) => set({ ownerName: e.target.value })} />
          <Input value={c.ownerRole} maxLength={80} placeholder={t("siteEditor.ownerRole")} onChange={(e) => set({ ownerRole: e.target.value })} />
        </div>
      </div>

      <div className="space-y-2">
        <Label>{t("siteEditor.testimonials")}</Label>
        <p className="text-xs text-slate-500">{t("siteEditor.testimonialsHint")}</p>
        {c.testimonials.map((q, i) => (
          <div key={i} className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1fr_auto]">
            <Textarea rows={2} value={q.quote} maxLength={600} placeholder={t("siteEditor.quote")} onChange={(e) => set({ testimonials: c.testimonials.map((x, j) => (j === i ? { ...x, quote: e.target.value } : x)) })} />
            <Button variant="ghost" className="px-2" aria-label={t("common.delete")} onClick={() => set({ testimonials: c.testimonials.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></Button>
            <div className="grid gap-2 sm:col-span-2 sm:grid-cols-2">
              <Input value={q.name} maxLength={80} placeholder={t("siteEditor.quoteName")} onChange={(e) => set({ testimonials: c.testimonials.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              <Input value={q.detail} maxLength={80} placeholder={t("siteEditor.quoteDetail")} onChange={(e) => set({ testimonials: c.testimonials.map((x, j) => (j === i ? { ...x, detail: e.target.value } : x)) })} />
            </div>
          </div>
        ))}
        {c.testimonials.length < 6 && (
          <Button variant="ghost" className="text-sm" onClick={() => set({ testimonials: [...c.testimonials, { quote: "", name: "", detail: "" }] })}><Plus className="size-4" /> {t("siteEditor.add")}</Button>
        )}
      </div>

      <div className="space-y-2">
        <Label>{t("siteEditor.steps")}</Label>
        {c.steps.map((s, i) => (
          <div key={i} className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
            <span className="mt-2 w-6 text-sm font-bold text-brand-600">{i + 1}</span>
            <Input className="sm:w-48" value={s.title} placeholder={t("siteEditor.benefitTitle")} onChange={(e) => set({ steps: c.steps.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} />
            <Input value={s.text} placeholder={t("siteEditor.benefitText")} onChange={(e) => set({ steps: c.steps.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
            <Button variant="ghost" className="px-2" aria-label={t("common.delete")} onClick={() => set({ steps: c.steps.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></Button>
          </div>
        ))}
        {c.steps.length < 4 && (
          <Button variant="ghost" className="text-sm" onClick={() => set({ steps: [...c.steps, { title: "", text: "" }] })}><Plus className="size-4" /> {t("siteEditor.add")}</Button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label>{t("siteEditor.closingTitle")}</Label>
          <Input value={c.closingTitle} maxLength={120} onChange={(e) => set({ closingTitle: e.target.value })} />
        </div>
        <div>
          <Label>{t("siteEditor.closingText")}</Label>
          <Input value={c.closingText} maxLength={300} onChange={(e) => set({ closingText: e.target.value })} />
        </div>
      </div>

      <ErrorText error={error} />
      <div className="flex items-center gap-3">
        <Button onClick={save} loading={busy === "save"} disabled={!!busy}>{t("siteEditor.save")}</Button>
        {saved && <span className="text-sm text-emerald-700">{t("common.saved")}</span>}
      </div>
    </Card>
  );
}

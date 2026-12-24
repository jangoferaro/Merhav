import { useEffect, useState } from "react";
import { Camera, ExternalLink, LayoutTemplate, Plus, Sparkles, Trash2, Upload } from "lucide-react";
import { SITE_LAYOUTS, SITE_NEXT, SITE_SHAPES, SITE_STYLES, type SiteContent, type SiteDesign } from "@shared/site";
import type { MessageKey } from "@shared/i18n";
import { api, sendEach } from "../lib/api";
import { t, useI18n } from "../lib/i18n";
import { useWork } from "../lib/work";
import { Meanwhile } from "./AtWork";
import { Button, Card, ErrorText, Input, Label, Select, Textarea, cn } from "./ui";

type Media = { id: string; kind: string; mime: string; title: string };
type Res = { content: SiteContent; imageGen: boolean };

/** The words and pictures of the business's landing page: written by the AI, edited by the owner. `slug`: the page's address. */
export function SiteEditor({ slug, onSaved }: { slug: string; onSaved?: () => void }) {
  const { t, brand } = useI18n();
  const [c, setC] = useState<SiteContent | null>(null);
  const [imageGen, setImageGen] = useState(false);
  const [withImages, setWithImages] = useState(true);
  const [media, setMedia] = useState<Media[]>([]);
  const [doing, setBusy] = useState<"" | "save" | "upload">("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const loadMedia = () => api<{ media: Media[] }>("/api/studio").then((d) => setMedia(d.media.filter((m) => m.mime.startsWith("image/"))));
  useEffect(() => {
    api<Res>("/api/site/content").then((r) => {
      setC(r.content);
      setImageGen(r.imageGen);
    });
    loadMedia();
  }, []);
  const writing = useWork<Res>("/api/site/content/generate", (r) => {
    setC(r.content);
    setImageGen(r.imageGen);
    setSaved(true);
    onSaved?.();
    void loadMedia();
  });
  const busy = writing.busy ? "gen" : doing;
  if (!c) return null;

  const run = async (what: typeof doing, fn: () => Promise<Res>) => {
    setBusy(what);
    setError(null);
    setSaved(false);
    try {
      const r = await fn();
      setC(r.content);
      setImageGen(r.imageGen);
      setSaved(true);
      onSaved?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const save = () => run("save", () => api<Res>("/api/site/content", { method: "PUT", body: c }));
  // The owner's answers are saved first: the page is written from them.
  const generate = () => (setSaved(false), setError(null), writing.start(async () => (await api<Res>("/api/site/content", { method: "PUT", body: c }), { images: imageGen && withImages })));
  /** Real photos from the phone: made lighter, uploaded, and put on the page (first one on top if empty). */
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy("upload");
    setError(null);
    try {
      const made = await sendEach([...files].slice(0, 12), "/api/studio/uploads", async (f) => api<{ id: string }>("/api/studio/uploads", { method: "POST", body: { filename: f.name.replace(/\.[^.]+$/, "") + ".jpg", base64: await shrink(f) } }));
      const ids = made.map((m) => m.id);
      const heroId = c.heroId || ids[0];
      const rest = ids.filter((id) => id !== heroId);
      const next = { ...c, heroId, gallery: [...rest, ...c.gallery.filter((g) => !rest.includes(g))].slice(0, 12) };
      const r = await api<Res>("/api/site/content", { method: "PUT", body: next });
      setC(r.content);
      onSaved?.();
      await loadMedia();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const set = (patch: Partial<SiteContent>) => setC({ ...c, ...patch });
  const img = (id: string) => `/api/studio/media/${id}/file`;
  const toggleGallery = (id: string) => set({ gallery: c.gallery.includes(id) ? c.gallery.filter((g) => g !== id) : [...c.gallery, id].slice(0, 12) });

  return (
    <Card className="space-y-5 p-5">
      <div id="site-editor" className="flex scroll-mt-20 flex-wrap items-start justify-between gap-3">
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

      <div className="space-y-3 rounded-xl border border-slate-200 p-4">
        <Label hint={t("siteEditor.briefHint")}>{t("siteEditor.brief")}</Label>
        {(["story", "praise", "different", "detail"] as const).map((k) => (
          <div key={k}>
            <p className="mb-1 text-sm text-slate-700">{t(`siteEditor.brief.${k}`)}</p>
            <Textarea rows={2} aria-label={t(`siteEditor.brief.${k}`)} value={c.brief[k]} maxLength={k === "story" ? 1000 : 600} onChange={(e) => set({ brief: { ...c.brief, [k]: e.target.value } })} />
          </div>
        ))}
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
        <Meanwhile on={busy === "gen"} className="basis-full" />
      </div>
      <ErrorText error={writing.error} />

      <div className="space-y-3 rounded-xl border border-dashed border-slate-300 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className={cn("inline-flex cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white", busy && "pointer-events-none opacity-60")}>
            <Upload className="size-4" /> {busy === "upload" ? t("siteEditor.uploading") : t("siteEditor.upload")}
            <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
          </label>
          <p className="text-sm text-slate-600">{t("siteEditor.realFirst")}</p>
        </div>
        <div className="text-sm text-slate-600">
          <p className="mb-1 flex items-center gap-1.5 font-medium text-slate-700"><Camera className="size-4" /> {t("siteEditor.shots")}</p>
          <ol className="list-inside list-decimal space-y-0.5">
            {([1, 2, 3, 4, 5] as const).map((n) => <li key={n}>{t(`siteEditor.shot${n}`)}</li>)}
          </ol>
        </div>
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
        {!c.design && <div className="grid grid-cols-[auto_1fr_1fr] items-end gap-3">
          <label className="text-sm">
            <span className="mb-1 block text-slate-700">{t("siteEditor.color")}</span>
            <input type="color" value={c.color || brand.primary} onChange={(e) => set({ color: e.target.value })} className="block h-10 w-12 cursor-pointer rounded border border-slate-200" />
          </label>
          <label className="min-w-0 text-sm">
            <span className="mb-1 block text-slate-700">{t("siteEditor.theme")}</span>
            <Select value={c.theme} onChange={(e) => set({ theme: e.target.value as SiteContent["theme"] })}>
              <option value="light">{t("siteEditor.theme.light")}</option>
              <option value="dark">{t("siteEditor.theme.dark")}</option>
            </Select>
          </label>
          <label className="min-w-0 text-sm">
            <span className="mb-1 block text-slate-700">{t("siteEditor.style")}</span>
            <Select value={c.style} onChange={(e) => set({ style: e.target.value as SiteContent["style"] })}>
              <option value="">{t("siteEditor.style.auto")}</option>
              {SITE_STYLES.map((st) => <option key={st} value={st}>{t(`siteEditor.style.${st}` as MessageKey)}</option>)}
            </Select>
          </label>
        </div>}
      </div>
      {c.design && <DesignFields d={c.design} set={(patch) => set({ design: { ...c.design!, ...patch } })} />}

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

/** How a page our designer laid out is built, and the messages its visitors send: the owner may change any of it. */
function DesignFields({ d, set }: { d: SiteDesign; set: (patch: Partial<SiteDesign>) => void }) {
  const { t } = useI18n();
  const pick = <K extends "layout" | "field" | "shape" | "next">(k: K, options: readonly SiteDesign[K][]) => (
    <label className="text-sm">
      <span className="mb-1 block text-slate-700">{t(`siteEditor.${k}`)}</span>
      <Select value={d[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<SiteDesign>)}>
        {options.map((o) => <option key={o} value={o}>{t(`siteEditor.${k}.${o}` as MessageKey)}</option>)}
      </Select>
    </label>
  );
  const line = (k: "hello" | "message" | "question" | "answer", max: number, hint?: MessageKey) => (
    <label className="block text-sm">
      <span className="mb-1 block text-slate-700">{t(`siteEditor.${k}`)}</span>
      <Input value={d[k]} maxLength={max} onChange={(e) => set({ [k]: e.target.value })} />
      {hint && <span className="mt-1 block text-slate-500">{t(hint)}</span>}
    </label>
  );
  return (
    <>
      <div className="space-y-2">
        <Label hint={t("siteEditor.lookHint")}>{t("siteEditor.look")}</Label>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {pick("layout", SITE_LAYOUTS)}
          {pick("field", ["primary", "accent", "ink"])}
          {pick("shape", SITE_SHAPES)}
          {pick("next", SITE_NEXT)}
        </div>
      </div>
      <div className="space-y-3">
        <Label>{t("siteEditor.messages")}</Label>
        {line("hello", 200)}
        {line("message", 240, "siteEditor.messageHint")}
        <div className="grid gap-3 sm:grid-cols-2">
          {line("question", 80)}
          {line("answer", 120, "siteEditor.answerHint")}
        </div>
      </div>
    </>
  );
}

/** A phone photo, resized to at most 2000 px and saved as JPEG (base64 without the data: prefix). */
export function shrink(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 2000 / Math.max(im.width, im.height));
      const cv = document.createElement("canvas");
      cv.width = Math.round(im.width * k);
      cv.height = Math.round(im.height * k);
      cv.getContext("2d")!.drawImage(im, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      resolve(cv.toDataURL("image/jpeg", 0.86).split(",")[1]);
    };
    im.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(t("siteEditor.badPhoto", { name: file.name })));
    };
    im.src = url;
  });
}

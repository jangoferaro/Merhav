import { useEffect, useRef, useState } from "react";
import { confirmDialog } from "../lib/dialogs";
import { Check, Copy, Download, Film, Music, VolumeX, ImagePlus, Plus, Send, Smartphone, Sparkles, Square, Trash2, Wand2, X } from "lucide-react";
import { PublishModal } from "../components/PublishModal";
import type { MessageKey } from "@shared/i18n";
import { ApiError, api, fileToBase64 } from "../lib/api";
import { useCopy } from "../lib/copy";
import { useI18n } from "../lib/i18n";
import { VideoClips } from "../components/VideoClips";
import { TwinCard } from "../components/TwinCard";
import { Button, Card, ErrorText, Input, Label, PageHeader, Spinner, Textarea, cn } from "../components/ui";

type Format = "post" | "story" | "reel";
type Layout = "photo" | "split" | "bold";
type Media = { id: string; kind: "upload" | "image" | "video"; mime: string; size: number; title: string; caption: string; meta: { format?: Format; generated?: boolean; music?: string }; created_at: number };
type Data = { media: Media[]; used: number; limit: number; imageGen: boolean };
type Scene = { headline: string; sub: string };
type CopyState = { headline: string; sub: string; cta: string; caption: string; hashtags: string; scenes: Scene[]; music?: string };

const EMPTY: CopyState = { headline: "", sub: "", cta: "", caption: "", hashtags: "", scenes: [] };
const fileUrl = (id: string, download = false) => `/api/studio/media/${id}/file${download ? "?download=1" : ""}`;

export default function Studio() {
  const { t, brand, num } = useI18n();
  const [data, setData] = useState<Data | null>(null);
  const [format, setFormat] = useState<Format>("post");
  const [topic, setTopic] = useState("");
  const [publishing, setPublishing] = useState<Media | null>(null);
  const [layout, setLayout] = useState<Layout>("photo");
  const [color, setColor] = useState(brand.primary);
  const [accent, setAccent] = useState(brand.key === "aiuto" ? "#F5C65D" : "#facc15");
  const [photos, setPhotos] = useState<string[]>([]);
  const [copy, setCopy] = useState<CopyState>(EMPTY);
  const [busy, setBusy] = useState<"" | "copy" | "upload" | "create" | "generate" | `music:${string}`>("");
  const [genPrompt, setGenPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { copied, copy: copyText } = useCopy();
  const fileInput = useRef<HTMLInputElement>(null);

  const load = () => api<Data>("/api/studio").then(setData);
  useEffect(() => {
    load();
  }, []);
  if (!data) return <Spinner />;

  const uploads = data.media.filter((m) => m.kind === "upload");
  const created = data.media.filter((m) => m.kind !== "upload");
  const maxPhotos = format === "reel" ? 5 : 1;
  const run = async (what: typeof busy, fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const togglePhoto = (id: string) =>
    setPhotos((p) => (p.includes(id) ? p.filter((x) => x !== id) : maxPhotos === 1 ? [id] : [...p, id].slice(0, maxPhotos)));

  const upload = (files: FileList | null) =>
    files?.length &&
    run("upload", async () => {
      const added: string[] = [];
      for (const f of [...files].slice(0, 10)) {
        const m = await api<Media>("/api/studio/uploads", { method: "POST", body: { filename: f.name, base64: await fileToBase64(f) } });
        added.push(m.id);
      }
      await load();
      setPhotos((p) => (maxPhotos === 1 ? added.slice(0, 1) : [...p, ...added].slice(0, maxPhotos)));
    });

  const generate = () =>
    run("generate", async () => {
      const m = await api<Media>("/api/studio/generate", { method: "POST", body: { prompt: (genPrompt.trim() || topic.trim()), aspect: format === "post" ? "square" : "portrait" } });
      await load();
      setPhotos((p) => (maxPhotos === 1 ? [m.id] : [...p, m.id].slice(0, maxPhotos)));
    });

  const writeCopy = () =>
    run("copy", async () => {
      const c = await api<{ headline: string; sub: string; cta: string; caption: string; hashtags: string[]; scenes: Scene[]; imagePrompt: string; music?: string }>("/api/studio/copy", {
        method: "POST",
        body: { topic, format },
      });
      setCopy({ headline: c.headline, sub: c.sub, cta: c.cta, caption: c.caption, scenes: c.scenes, music: c.music, hashtags: c.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" ") });
      if (c.imagePrompt) setGenPrompt(c.imagePrompt);
    });

  const create = () =>
    run("create", async () => {
      await api("/api/studio/create", {
        method: "POST",
        body: {
          format,
          layout,
          color,
          accent,
          photoIds: photos,
          copy: {
            ...copy,
            hashtags: copy.hashtags.split(/[\s,]+/).map((h) => h.replace(/^#/, "")).filter(Boolean),
            scenes: format === "reel" ? copy.scenes : [],
          },
        },
      });
      await load();
    });

  // Other original music under a generated video, or none: the video comes back as a new draft.
  const music = (m: Media, none: boolean) =>
    run(`music:${m.id}`, async () => {
      await api(`/api/studio/media/${m.id}/music`, { method: "POST", body: { none } });
      await load();
    });

  const remove = async (m: Media) => {
    if (!(await confirmDialog(t("studio.deleteConfirm"), { danger: true }))) return;
    await api(`/api/studio/media/${m.id}`, { method: "DELETE" });
    setPhotos((p) => p.filter((x) => x !== m.id));
    load();
  };

  const setScene = (i: number, patch: Partial<Scene>) => setCopy((c) => ({ ...c, scenes: c.scenes.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));
  const formats: { key: Format; icon: typeof Square }[] = [
    { key: "post", icon: Square },
    { key: "story", icon: Smartphone },
    { key: "reel", icon: Film },
  ];
  const full = data.used >= data.limit;

  return (
    <div className="mx-auto max-w-6xl p-6">
      <PublishModal media={publishing} onClose={() => setPublishing(null)} />
      <PageHeader title={t("studio.title")} subtitle={t("studio.subtitle")} actions={<span className={cn("text-sm", full ? "text-red-600" : "text-slate-500")}>{t("studio.usage", { used: num(data.used), limit: num(data.limit) })}</span>} />
      <div className="mb-6"><VideoClips onClipDone={load} /></div>
      <div className="mb-6"><TwinCard /></div>
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          <Card className="space-y-4 p-5">
            <div>
              <Label>{t("studio.format")}</Label>
              <div className="grid grid-cols-3 gap-2">
                {formats.map(({ key, icon: Icon }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setFormat(key);
                      if (key !== "reel") setPhotos((p) => p.slice(0, 1));
                    }}
                    className={cn("flex flex-col items-center gap-1 rounded-lg border p-3 text-sm transition", format === key ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200 hover:bg-slate-50")}
                  >
                    <Icon className="size-5" />
                    <span className="font-medium">{t(`studio.format.${key}` as MessageKey)}</span>
                  </button>
                ))}
              </div>
              <p className="mt-1 text-xs text-slate-500">{t(`studio.formatHint.${format}` as MessageKey)}</p>
            </div>
            <div>
              <Label>{t("studio.topic")}</Label>
              <Textarea rows={2} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={t("studio.topicPh")} />
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <Button variant="secondary" onClick={writeCopy} loading={busy === "copy"} disabled={topic.trim().length < 2 || !!busy}>
                  <Sparkles className="size-4" /> {busy === "copy" ? t("studio.writing") : t("studio.writeAi")}
                </Button>
                <span className="text-xs text-slate-500">{t("studio.tip")}</span>
              </div>
            </div>
          </Card>

          <Card className="space-y-3 p-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold">{t("studio.photos")}</h2>
                <p className="text-xs text-slate-500">{t(maxPhotos === 1 ? "studio.photosHint.one" : "studio.photosHint.many")}</p>
              </div>
              <Button variant="secondary" onClick={() => fileInput.current?.click()} loading={busy === "upload"} disabled={!!busy}>
                <ImagePlus className="size-4" /> {busy === "upload" ? t("studio.uploading") : t("studio.upload")}
              </Button>
              <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
            </div>
            <div className="rounded-lg border border-dashed border-brand-200 bg-brand-50/40 p-3">
              <p className="mb-2 flex items-center gap-2 text-sm font-medium text-brand-700"><Wand2 className="size-4" /> {t("studio.generate")}</p>
              {data.imageGen ? (
                <>
                  <Textarea rows={2} value={genPrompt} onChange={(e) => setGenPrompt(e.target.value)} placeholder={t("studio.generatePh")} />
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <Button onClick={generate} loading={busy === "generate"} disabled={!!busy || full || (genPrompt.trim() || topic.trim()).length < 3}>
                      <Wand2 className="size-4" /> {busy === "generate" ? t("studio.generating") : t("studio.generate")}
                    </Button>
                    <span className="text-xs text-slate-500">{t("studio.generateHint")}</span>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-500">{t("studio.generateOff")}</p>
              )}
            </div>
            {uploads.length === 0 ? (
              <p className="text-sm text-slate-500">{t("studio.noPhotos")}</p>
            ) : (
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                {uploads.map((m, at) => {
                  const i = photos.indexOf(m.id);
                  return (
                    <div key={m.id} className="group relative">
                      <button type="button" aria-label={m.title || t("studio.photoN", { n: at + 1 })} aria-pressed={i >= 0} onClick={() => togglePhoto(m.id)} className={cn("block aspect-square w-full overflow-hidden rounded-lg border-2", i >= 0 ? "border-brand-600" : "border-transparent")}>
                        <img src={fileUrl(m.id)} alt={m.title} className="size-full object-cover" loading="lazy" />
                      </button>
                      {m.meta.generated && <span className="absolute bottom-1 start-1 rounded bg-black/60 px-1 text-[10px] text-white"><Wand2 className="inline size-3" /></span>}
                      {i >= 0 && <span className="absolute start-1 top-1 grid size-5 place-items-center rounded-full bg-brand-600 text-xs font-bold text-white">{maxPhotos === 1 ? <Check className="size-3" /> : i + 1}</span>}
                      <button type="button" onClick={() => remove(m)} aria-label={t("common.delete")} className="absolute end-1 top-1 rounded-full bg-white/90 p-0.5 text-red-600 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                        <X className="size-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card className="space-y-3 p-5">
            <h2 className="font-semibold">{t("studio.design")}</h2>
            <div className="flex flex-wrap gap-2">
              {(["photo", "split", "bold"] as Layout[]).map((l) => (
                <button key={l} type="button" onClick={() => setLayout(l)} className={cn("rounded-full border px-3 py-1 text-sm", layout === l ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200 hover:bg-slate-50")}>
                  {t(`studio.layout.${l}` as MessageKey)}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-6 text-sm">
              <label className="flex items-center gap-2">
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-slate-200" /> {t("studio.color")}
              </label>
              <label className="flex items-center gap-2">
                <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-slate-200" /> {t("studio.accent")}
              </label>
            </div>
          </Card>

          <Card className="space-y-3 p-5">
            <h2 className="font-semibold">{t("studio.text")}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Label>{t("studio.headline")}</Label>
                <Input value={copy.headline} maxLength={120} onChange={(e) => setCopy({ ...copy, headline: e.target.value })} />
              </div>
              <div>
                <Label>{t("studio.sub")}</Label>
                <Input value={copy.sub} maxLength={200} onChange={(e) => setCopy({ ...copy, sub: e.target.value })} />
              </div>
              <div>
                <Label>{t("studio.cta")}</Label>
                <Input value={copy.cta} maxLength={40} onChange={(e) => setCopy({ ...copy, cta: e.target.value })} />
              </div>
            </div>
            {format === "reel" && (
              <div className="space-y-2">
                <Label>{t("studio.scenes")}</Label>
                {copy.scenes.map((s, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <span className="mt-2 w-14 shrink-0 text-xs text-slate-500">{t("studio.scene", { n: i + 1 })}</span>
                    <div className="grid flex-1 gap-1 sm:grid-cols-2">
                      <Input value={s.headline} maxLength={120} onChange={(e) => setScene(i, { headline: e.target.value })} placeholder={t("studio.headline")} />
                      <Input value={s.sub} maxLength={200} onChange={(e) => setScene(i, { sub: e.target.value })} placeholder={t("studio.sub")} />
                    </div>
                    <Button variant="ghost" className="px-2" onClick={() => setCopy({ ...copy, scenes: copy.scenes.filter((_, j) => j !== i) })} aria-label={t("common.delete")}>
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                ))}
                {copy.scenes.length < 5 && (
                  <Button variant="ghost" className="text-sm" onClick={() => setCopy({ ...copy, scenes: [...copy.scenes, { headline: "", sub: "" }] })}>
                    <Plus className="size-4" /> {t("studio.addScene")}
                  </Button>
                )}
              </div>
            )}
            <div>
              <Label>{t("studio.caption")}</Label>
              <Textarea rows={4} value={copy.caption} maxLength={2200} onChange={(e) => setCopy({ ...copy, caption: e.target.value })} />
            </div>
            <div>
              <Label hint={t("studio.hashtagsHint")}>{t("studio.hashtags")}</Label>
              <Input value={copy.hashtags} onChange={(e) => setCopy({ ...copy, hashtags: e.target.value })} dir="auto" />
            </div>
            <ErrorText error={error} />
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={create} loading={busy === "create"} disabled={!copy.headline.trim() || !!busy || full}>
                <Sparkles className="size-4" /> {busy === "create" ? t("studio.creating") : t("studio.create")}
              </Button>
              {busy === "create" && format === "reel" && <span className="text-sm text-slate-500">{t("studio.creatingVideo")}</span>}
            </div>
            {format === "reel" && <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500"><Music className="size-3.5" aria-hidden /> {t("studio.musicNote")}</p>}
          </Card>
        </div>

        <div className="lg:col-span-2">
          <Card className="p-5">
            <h2 className="mb-3 font-semibold">{t("studio.gallery")}</h2>
            {created.length === 0 ? (
              <p className="text-sm text-slate-500">{t("studio.galleryEmpty")}</p>
            ) : (
              <ul className="space-y-4">
                {created.map((m) => (
                  <li key={m.id} className="overflow-hidden rounded-lg border border-slate-100">
                    {m.kind === "video" ? (
                      <video src={fileUrl(m.id)} controls playsInline preload="metadata" className="mx-auto max-h-96 bg-black" />
                    ) : (
                      <img src={fileUrl(m.id)} alt={m.title} loading="lazy" className={cn("mx-auto", m.meta.format === "story" ? "max-h-96" : "w-full")} />
                    )}
                    <div className="space-y-2 p-3">
                      <p className="text-sm font-medium">{m.title}</p>
                      {m.caption && <p className="line-clamp-3 whitespace-pre-line text-xs text-slate-500">{m.caption}</p>}
                      <div className="flex flex-wrap gap-1">
                        <a href={fileUrl(m.id, true)} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700">
                          <Download className="size-3.5" /> {t("studio.download")}
                        </a>
                        {m.caption && (
                          <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => copyText(m.caption, m.id)}>
                            {copied === m.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied === m.id ? t("common.copied") : t("studio.copyCaption")}
                          </Button>
                        )}
                        {m.kind !== "upload" && (
                          <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setPublishing(m)}>
                            <Send className="size-3.5" /> {t("publish.button")}
                          </Button>
                        )}
                        {m.kind === "video" && m.meta.format === "reel" && (
                          <>
                            <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => music(m, false)} loading={busy === `music:${m.id}`} disabled={!!busy}>
                              <Music className="size-3.5" /> {t(m.meta.music ? "studio.musicOther" : "studio.musicAdd")}
                            </Button>
                            {m.meta.music && (
                              <Button variant="ghost" className="px-2 py-1.5 text-xs" onClick={() => music(m, true)} disabled={!!busy} aria-label={t("studio.musicNone")} title={t("studio.musicNone")}>
                                <VolumeX className="size-3.5" />
                              </Button>
                            )}
                          </>
                        )}
                        <Button variant="ghost" className="px-2 py-1.5 text-xs text-red-600" onClick={() => remove(m)} aria-label={t("common.delete")}>
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

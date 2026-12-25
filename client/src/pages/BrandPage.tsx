import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, Download, Loader2, RefreshCw, Trash2, Upload, Wand2 } from "lucide-react";
import { FONTS, LAYOUTS, VOICE_IDS, family, fontCat, kitSet, logoHtml, marketFonts, paletteFromColors, paletteOf, type BrandKit, type Concept, type FontCat, type FontId, type LogoLayout, type Palette, type VoiceId } from "@shared/brandkit";
import { lookInks, shapeSvg, type LogoRoom } from "@shared/logo";
import type { MessageKey } from "@shared/i18n";
import { api, sendEach } from "../lib/api";
import { useGoingUp } from "../lib/now";
import { useWork } from "../lib/work";
import { Meanwhile } from "../components/AtWork";
import { useI18n } from "../lib/i18n";
import { FitLogo } from "../components/FitLogo";
import { LogoDesk } from "../components/LogoDesk";
import { Button, Card, ErrorText, Input, Label, PageHeader, Spinner, cn } from "../components/ui";

/**
 * The brand kit screen: the logo (ours, set in type, or the owner's own), the colours, the fonts, how it
 * all looks on the things a business uses, and the files to download. Everything else in the system
 * (the page, posts, videos) takes its look from here.
 */
type Res = { kit: BrandKit; market: "he" | "it"; logoUrl: string | null; logo: LogoRoom };

/** Loads every voice's fonts and the whole font catalog once, so the choices show in their own letters. */
function useAllFonts(market: "he" | "it") {
  useEffect(() => {
    for (const sheet of [`all-${market}`, `catalog-${market}`]) {
      const id = `brand-fonts-${sheet}`;
      if (document.getElementById(id)) continue;
      const l = document.createElement("link");
      l.id = id;
      l.rel = "stylesheet";
      l.href = `/brand-fonts/${sheet}.css`;
      document.head.appendChild(l);
    }
  }, [market]);
}
const CATS: ("all" | FontCat)[] = ["all", "serif", "sans", "display", "hand"];

/** The colours most used in an uploaded logo, transparent and near-white pixels aside. */
async function logoColors(file: File): Promise<string[]> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = bad;
      i.src = url;
    });
    const c = document.createElement("canvas");
    const s = Math.min(1, 160 / Math.max(img.width, img.height));
    c.width = Math.max(1, Math.round(img.width * s));
    c.height = Math.max(1, Math.round(img.height * s));
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const count = new Map<string, number>();
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      const [r, gg, b] = [d[i], d[i + 1], d[i + 2]];
      if (r > 238 && gg > 238 && b > 238) continue;
      const q = (v: number) => Math.min(255, Math.round(v / 24) * 24);
      const key = "#" + [q(r), q(gg), q(b)].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
      count.set(key, (count.get(key) ?? 0) + 1);
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const toBase64 = (f: File) =>
  new Promise<string>((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] ?? "");
    r.onerror = bad;
    r.readAsDataURL(f);
  });

const ASSET_KINDS = ["logo", "logo-light", "logo-dark", "profile", "cover", "card", "post"] as const;
const SWATCHES: (keyof Palette)[] = ["primary", "secondary", "accent", "ink", "paper"];

export default function BrandPage() {
  const { t } = useI18n();
  const [data, setData] = useState<Res | null>(null);
  const [doing, setBusy] = useState<"" | "save" | "upload">("");
  const [wrong, setError] = useState<string | null>(null);
  const [v, setV] = useState(0); // bumps the preview images after a change
  const work = useWork<{ kit: BrandKit }>("/api/brand/suggest", (r) => (setData((d) => (d ? { ...d, kit: r.kit } : d)), setV((x) => x + 1)));
  const busy = work.busy ? "ideas" : doing, error = work.error ?? wrong;
  const [cat, setCat] = useState<"all" | FontCat>("all");
  const load = () => api<Res>("/api/brand").then(setData);
  useEffect(() => {
    load();
  }, []);
  // A logo that was still on its way when the page was left takes its place when it is there.
  useGoingUp("/api/brand/logo", () => load().then(() => setV((x) => x + 1)));
  const market = data?.market ?? "he";
  useAllFonts(market);

  const kit = data?.kit;
  const pal = kit ? paletteOf(kit) : null;
  const save = async (patch: Partial<BrandKit>) => {
    if (!data) return;
    setData({ ...data, kit: { ...data.kit, ...patch } });
    setBusy("save");
    setError(null);
    try {
      const r = await api<{ kit: BrandKit }>("/api/brand", { method: "PUT", body: patch });
      setData((d) => (d ? { ...d, kit: r.kit } : d));
      setV((x) => x + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const ideas = (apply: boolean) => work.start({ apply });
  const upload = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    setBusy("upload");
    setError(null);
    try {
      const colors = await logoColors(f).catch(() => []);
      await sendEach([f], "/api/brand/logo", async () => api("/api/brand/logo", { body: { filename: f.name, base64: await toBase64(f) } }));
      if (colors.length) await api("/api/brand", { method: "PUT", body: { palette: paletteFromColors(colors) } });
      await load();
      setV((x) => x + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const removeLogo = async () => {
    await api("/api/brand/logo", { method: "DELETE" });
    await load();
    setV((x) => x + 1);
  };

  // Our logo options: the chosen voice in every layout, and the chosen layout in every voice.
  const voices = useMemo(() => (kit ? [...new Set([...kit.ideas.voices, ...VOICE_IDS])] : []), [kit?.ideas.voices.join()]);
  if (!data || !kit || !pal) return <Spinner />;
  const started = !!kit.palette;
  // Designs we once made for this business, and none of them on: a press brings the brand back, nothing is made again.
  const first = kit.ideas.concepts[0];
  const own = !!data.logoUrl, drawn = own ? undefined : kit.drawn, look = drawn?.colours;
  // The logo our designer draws: it takes the place of the three typed ones wherever it is there to be had.
  const desk = data.logo.on && <LogoDesk room={data.logo} name={kit.name} on={drawn?.id} onRoom={(logo) => setData((d) => (d ? { ...d, logo } : d))} onKit={() => load().then(() => setV((x) => x + 1))} />;
  const fonts = marketFonts(market);
  const set = kitSet(kit, market);
  const conceptPatch = (c: Concept): Partial<BrandKit> => ({ font: c.font, weight: c.weight, bodyFont: c.bodyFont, layout: c.layout, palette: c.palette });
  const isOn = (c: Concept) => kit.font === c.font && kit.layout === c.layout && SWATCHES.every((k) => c.palette[k].toUpperCase() === pal[k].toUpperCase());
  const current = own ? undefined : kit.ideas.concepts.find(isOn);
  const preview = (opts: { layout?: LogoLayout; voice?: VoiceId; font?: FontId; weight?: number; palette?: Palette; size?: number; tone?: "color" | "light"; tagline?: string }) => (
    <FitLogo html={logoHtml(kit, market, { size: 34, ...opts })} />
  );

  if (!started && !own)
    return (
      <div className="mx-auto max-w-3xl p-6">
        <PageHeader title={t("brand.title")} subtitle={t("brand.subtitle")} />
        {desk}
        <Card className={cn("space-y-5 p-8 text-center", desk && "mt-6")}>
          <Wand2 className="mx-auto size-10 text-brand-600" />
          <h2 className="text-xl font-bold">{t(first ? "brand.stillHere" : desk ? "brand.quickTitle" : "brand.startTitle")}</h2>
          <p className="text-slate-600">{t(first ? "brand.stillHereText" : desk ? "brand.quickText" : "brand.startText")}</p>
          <div className="flex flex-wrap justify-center gap-3">
            {first && (
              <Button onClick={() => save({ ...conceptPatch(first), name: kit.name || kit.ideas.names[0] || "", tagline: kit.tagline || first.tagline || kit.ideas.taglines[0] || "" })} disabled={!!busy}>
                {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} {t("brand.bringBack")}
              </Button>
            )}
            <Button variant={first || desk ? "secondary" : undefined} onClick={() => ideas(true)} disabled={!!busy}>
              {busy === "ideas" ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />} {t("brand.make")}
            </Button>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 font-medium hover:bg-slate-50">
              {busy === "upload" ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} {t("brand.haveLogo")}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => upload(e.target.files)} />
            </label>
          </div>
          <ErrorText error={error} />
          <Meanwhile on={busy === "ideas"} />
        </Card>
      </div>
    );

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <PageHeader title={t("brand.title")} subtitle={t("brand.subtitle")} />

      {/* What is to be asked for or chosen stands first; a drawn logo in use is shown before the desk it came from. */}
      {!drawn && desk}
      {/* The logo, big, on light and on the brand colour. */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex min-h-56 min-w-0 items-center justify-center rounded-2xl p-8" style={{ background: look?.paper ?? pal.paper }}>
          {own ? <img src={data.logoUrl!} alt={kit.name} className="max-h-40 max-w-full object-contain" /> : preview({ size: 52 })}
        </div>
        <div className="flex min-h-56 min-w-0 items-center justify-center rounded-2xl p-8" style={{ background: look?.ground ?? pal.primary }}>
          {own ? <img src={data.logoUrl!} alt="" className="max-h-40 max-w-full rounded-lg bg-white/95 object-contain p-3" /> : drawn ? <FitLogo html={shapeSvg(drawn.name, lookInks(drawn.colours, "room"), { height: 120, label: kit.name })} /> : preview({ size: 52, tone: "light" })}
        </div>
      </div>
      <ErrorText error={error} />
      <Meanwhile on={busy === "ideas"} />
      {drawn && desk}

      {current && !drawn && <p className="-mt-2 text-center text-sm text-slate-600">{current.why}</p>}
      {/* The designer's three directions: we decide, they pick. Each says in one line why. */}
      {!own && !drawn && kit.ideas.concepts.length > 0 && (
        <Card className="space-y-4 p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-semibold">{t("brand.concepts")}</h2>
              <p className="text-sm text-slate-500">{t("brand.conceptsHint")}</p>
            </div>
            <button type="button" onClick={() => ideas(false)} disabled={!!busy} className="inline-flex items-center gap-2 text-sm text-brand-700 hover:underline">
              {busy === "ideas" ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} {t("brand.moreIdeas")}
            </button>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {kit.ideas.concepts.map((c, i) => {
              const on = isOn(c);
              return (
                <button key={c.font + i} type="button" onClick={() => save(conceptPatch(c))} aria-pressed={on}
                  className={cn("relative flex flex-col overflow-hidden rounded-2xl border-2 text-start transition", on ? "border-brand-600 shadow-md" : "border-slate-100 hover:border-slate-300")}>
                  <div className="flex h-40 w-full items-center justify-center overflow-hidden p-4" style={{ background: c.palette.paper }}>
                    {preview({ font: c.font, weight: c.weight, layout: c.layout, palette: c.palette, tagline: kit.tagline || c.tagline, size: 27 })}
                  </div>
                  <div className="flex h-2 w-full">{SWATCHES.map((k) => <span key={k} className="flex-1" style={{ background: c.palette[k] }} />)}</div>
                  <div className="w-full space-y-1 p-4">
                    <div className="flex items-center gap-2 font-semibold">
                      {c.title}
                      {i === 0 && <span className="rounded-full bg-brand-600 px-2 text-[10px] font-semibold text-white">{t("brand.recommended")}</span>}
                    </div>
                    <p className="text-sm leading-relaxed text-slate-600">{c.why}</p>
                  </div>
                  {on && <Check className="absolute end-3 top-3 size-5 text-brand-600" />}
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {/* Name, tagline, and the owner's own logo. */}
      <Card className="grid gap-4 p-5 md:grid-cols-2">
        {!drawn && !(data.logo.on && data.logo.left) && <div>
          <Label>{t("brand.name")}</Label>
          <Input value={kit.name} onChange={(e) => setData({ ...data, kit: { ...kit, name: e.target.value, initials: "" } })} onBlur={() => save({ name: kit.name, initials: "" })} />
          {kit.ideas.names.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {kit.ideas.names.map((n) => <button key={n} type="button" onClick={() => save({ name: n, initials: "" })} className="rounded-full bg-slate-100 px-3 py-1 text-sm hover:bg-slate-200">{n}</button>)}
            </div>
          )}
        </div>}
        <div>
          <Label>{t("brand.tagline")}</Label>
          <Input value={kit.tagline} onChange={(e) => setData({ ...data, kit: { ...kit, tagline: e.target.value } })} onBlur={() => save({ tagline: kit.tagline })} />
          {kit.ideas.taglines.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {kit.ideas.taglines.map((n) => <button key={n} type="button" onClick={() => save({ tagline: n })} className="rounded-full bg-slate-100 px-3 py-1 text-sm hover:bg-slate-200">{n}</button>)}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 md:col-span-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50">
            {busy === "upload" ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} {own ? t("brand.replaceLogo") : t("brand.haveLogo")}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => upload(e.target.files)} />
          </label>
          {own && (
            <button type="button" onClick={removeLogo} className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-red-600">
              <Trash2 className="size-4" /> {t("brand.useOurs")}
            </button>
          )}
        </div>
      </Card>

      {/* On the things the business uses, each a file to download. */}
      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">{t("brand.files")}</h2>
        <p className="text-sm text-slate-500">{t("brand.filesHint")}</p>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          {ASSET_KINDS.map((k) => (
            <div key={k} className="space-y-2">
              <div className={cn("flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl", k === "logo" || k === "logo-light" ? "bg-[repeating-conic-gradient(#f1f5f9_0_25%,#fff_0_50%)] bg-[length:16px_16px]" : "bg-slate-100")}
                style={k === "logo-light" ? { background: pal.ink } : undefined}>
                <img src={`/api/brand/asset/${k}?v=${v}`} alt="" loading="lazy" className={cn("max-h-full max-w-full object-contain", k === "profile" && "aspect-square h-[85%] rounded-full")} />
              </div>
              <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                <span className="text-sm font-medium">{t(`brand.asset.${k}` as MessageKey)}</span>
                <a href={`/api/brand/asset/${k}?download=1&v=${v}`} className="inline-flex items-center gap-1 text-sm text-brand-700 hover:underline">
                  <Download className="size-4" /> {t("brand.download")}
                </a>
              </div>
            </div>
          ))}
        </div>
        {drawn && (
          <div className="border-t border-slate-100 pt-4">
            <h3 className="text-sm font-semibold">{t("logo.outlines")}</h3>
            <p className="text-sm text-slate-500">{t("logo.outlinesHint")}</p>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
              {(["logo", "one-colour", "mark", "round"] as const).map((k) => (
                <a key={k} href={`/api/brand/drawn/${k}.svg`} className="inline-flex min-h-11 items-center gap-1 text-sm text-brand-700 hover:underline"><Download className="size-4" /> {t(`logo.outline.${k}` as MessageKey)}</a>
              ))}
            </div>
          </div>
        )}
      </Card>
      {/* Everything else is here for whoever wants to play; closed by default so the page stays calm. */}
      <details className="group rounded-2xl border border-slate-200 bg-white">
        <summary className="flex cursor-pointer list-none items-center justify-between p-5 font-semibold">
          <span>{t("brand.playTitle")}<span className="block text-sm font-normal text-slate-500">{t("brand.playHint")}</span></span>
          <ChevronDown className="size-5 transition group-open:rotate-180" />
        </summary>
        <div className="space-y-6 border-t border-slate-100 p-5">
        {/* Our logos: layouts in the chosen voice, then the voice itself. */}
        {!own && !drawn && (
          <Card className="space-y-5 p-5">
            <div>
              <h2 className="font-semibold">{t("brand.layouts")}</h2>
              <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3">
                {LAYOUTS.map((l) => (
                  <button key={l} type="button" onClick={() => save({ layout: l })}
                    className={cn("relative flex h-36 items-center justify-center overflow-hidden rounded-xl border-2 p-3", kit.layout === l ? "border-brand-600" : "border-transparent hover:border-slate-300")}
                    style={{ background: pal.paper }}>
                    {preview({ layout: l, size: 26 })}
                    {kit.layout === l && <Check className="absolute end-2 top-2 size-5 text-brand-600" />}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <h2 className="font-semibold">{t("brand.voices")}</h2>
              <p className="text-sm text-slate-500">{t("brand.voicesHint")}</p>
              <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                {voices.map((vo) => (
                  <button key={vo} type="button" onClick={() => save({ voice: vo, font: "", bodyFont: "" })}
                    className={cn("relative flex h-28 flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border-2 p-2", kit.voice === vo && !kit.font ? "border-brand-600" : "border-slate-100 hover:border-slate-300")}
                    style={{ background: pal.paper }}>
                    {preview({ voice: vo, layout: "wordmark", size: 30, tagline: "" })}
                    <span className="text-xs text-slate-500">{t(`brand.voice.${vo}` as MessageKey)}</span>
                    {kit.ideas.voices[0] === vo && <span className="absolute start-2 top-2 rounded-full bg-brand-600 px-2 text-[10px] font-semibold text-white">{t("brand.recommended")}</span>}
                  </button>
                ))}
              </div>
            </div>
          </Card>
        )}

        {/* Every font we have that writes the language: one for the name, one for text. */}
        <Card className="space-y-4 p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-semibold">{t("brand.fonts")}</h2>
              <p className="text-sm text-slate-500">{t("brand.fontsHint", { n: fonts.length })}</p>
            </div>
            {(kit.font || kit.bodyFont) && (
              <button type="button" onClick={() => save({ font: "", bodyFont: "" })} className="text-sm text-brand-700 hover:underline">
                {t("brand.fontsReset")}
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2" role="tablist">
            {CATS.map((c) => (
              <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => setCat(c)}
                className={cn("rounded-full px-3 py-1 text-sm", cat === c ? "bg-brand-600 text-white" : "bg-slate-100 hover:bg-slate-200")}>
                {t(`brand.fontCat.${c}` as MessageKey)}
              </button>
            ))}
          </div>
          <div className="grid max-h-[28rem] grid-cols-2 gap-3 overflow-y-auto p-1 md:grid-cols-4">
            {fonts.filter((id) => cat === "all" || fontCat(id) === cat).map((id) => (
              <button key={id} type="button" onClick={() => save({ font: id })}
                className={cn("relative flex h-24 flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border-2 p-2", set.display === id ? "border-brand-600" : "border-slate-100 hover:border-slate-300")}
                style={{ background: pal.paper }}>
                {preview({ font: id, layout: "wordmark", size: 24, tagline: "" })}
                <span className="text-[11px] text-slate-500" dir="ltr">{family(id)}</span>
                {set.display === id && <Check className="absolute end-2 top-2 size-4 text-brand-600" />}
              </button>
            ))}
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="block">
              <Label>{t("brand.bodyFont")}</Label>
              <select value={set.body} onChange={(e) => save({ bodyFont: e.target.value as FontId })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                {fonts.filter((id) => fontCat(id) === "sans" || fontCat(id) === "serif").map((id) => (
                  <option key={id} value={id}>{FONTS[id].name}</option>
                ))}
              </select>
            </label>
            <p className="self-end rounded-lg p-3 text-sm leading-relaxed" style={{ background: pal.paper, fontFamily: `'${family(set.body)}', sans-serif` }}>
              {t("brand.bodySample")}
            </p>
          </div>
        </Card>

        {/* Colours: our ideas, and every colour editable. */}
        <Card className="space-y-4 p-5">
          <h2 className="font-semibold">{t("brand.colors")}</h2>
          {kit.ideas.palettes.length > 0 && (
            <div className="grid gap-3 md:grid-cols-3">
              {kit.ideas.palettes.map((p, i) => {
                const on = SWATCHES.every((k) => p[k].toUpperCase() === pal[k].toUpperCase());
                return (
                  <button key={i} type="button" onClick={() => save({ palette: { primary: p.primary, secondary: p.secondary, accent: p.accent, ink: p.ink, paper: p.paper } })}
                    className={cn("overflow-hidden rounded-xl border-2 text-start", on ? "border-brand-600" : "border-slate-100 hover:border-slate-300")}>
                    <div className="flex h-14">{SWATCHES.map((k) => <span key={k} className="flex-1" style={{ background: p[k] }} />)}</div>
                    <div className="px-3 py-2 text-sm font-medium">{p.label}</div>
                  </button>
                );
              })}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {SWATCHES.map((k) => (
              <label key={k} className="block cursor-pointer">
                <span className="block h-16 rounded-xl border border-black/5" style={{ background: pal[k] }} />
                <input type="color" value={pal[k]} className="sr-only" onChange={(e) => setData({ ...data, kit: { ...kit, palette: { ...pal, [k]: e.target.value.toUpperCase() } } })} onBlur={() => save({ palette: kit.palette ?? pal })} />
                <span className="mt-1 block text-sm font-medium">{t(`brand.swatch.${k}` as MessageKey)}</span>
                <span className="block font-mono text-xs text-slate-500" dir="ltr">{pal[k]}</span>
              </label>
            ))}
          </div>
        </Card>
        </div>
      </details>
      {busy === "save" && <p className="text-center text-sm text-slate-400"><Loader2 className="inline size-4 animate-spin" /></p>}
    </div>
  );
}

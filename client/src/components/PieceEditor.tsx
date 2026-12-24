import { useState } from "react";
import { Link } from "wouter";
import { Plus, Trash2 } from "lucide-react";
import type { Piece } from "@shared/gallery";
import type { MessageKey } from "@shared/i18n";
import type { Format, Parts, Scene } from "@shared/studio";
import { useI18n } from "../lib/i18n";
import { PhotoPick } from "./PhotoPick";
import { Button, ErrorText, Input, Label, Textarea, cn } from "./ui";

export type Layout = "photo" | "split" | "bold";
export type Edited = { parts: Parts; layout: Layout };
export const EMPTY: Parts = { headline: "", sub: "", cta: "", caption: "", hashtags: [], scenes: [], photoIds: [] };

/** The writer marks the words that matter with *asterisks*; whoever corrects them sees only the words. */
const plain = (s = "") => s.replace(/\*([^*]+)\*/g, "$1");

/** The words of a piece, its picture and its look, in the owner's own hands. Nothing here is written or drawn by anybody else. */
export function PieceEditor({ format, start, layout: was, photos, branded, busy, error, save, onSave, onCancel, onAdded }: {
  format: Format;
  start: Parts;
  layout: Layout;
  photos: Piece[];
  /** The colours come from the business's brand, and are changed there. */
  branded: boolean;
  busy: boolean;
  error: string | null;
  /** What the button says. */
  save: string;
  onSave: (e: Edited) => void;
  onCancel: () => void;
  onAdded: () => Promise<unknown>;
}) {
  const { t, brand } = useI18n();
  const [p, setP] = useState<Parts>(start);
  const [tags, setTags] = useState(start.hashtags.map((h) => `#${h.replace(/[#\s]+/g, "")}`).join(" "));
  const [layout, setLayout] = useState<Layout>(was);
  const set = (x: Partial<Parts>) => setP((o) => ({ ...o, ...x }));
  const scene = (i: number, x: Partial<Scene>) => set({ scenes: p.scenes.map((s, j) => (j === i ? { ...s, ...x } : s)) });
  const reel = format === "reel", pictured = p.photoIds.length > 0;
  // Without a picture the first two are one and the same: colour or paper, and the words on it.
  const layouts: { key: Layout; label: MessageKey }[] = pictured
    ? [{ key: "photo", label: "studio.layout.photo" }, { key: "split", label: "studio.layout.split" }, { key: "bold", label: "studio.layout.bold" }]
    : [{ key: "bold", label: "studio.layout.color" }, { key: "split", label: "studio.layout.light" }];
  const at = pictured || layout === "split" ? layout : "bold";
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ layout: at, parts: { ...p, hashtags: tags.split(/[\s,]+/).map((h) => h.replace(/^#/, "")).filter(Boolean) } });
      }}
    >
      <div>
        <Label>{t(reel ? "studio.filmName" : "studio.headline")}</Label>
        <Input value={plain(p.headline)} maxLength={120} onChange={(e) => set({ headline: e.target.value })} autoFocus={!start.headline} />
      </div>
      {!reel && (
        <>
          <div>
            <Label hint={t("studio.optional")}>{t("studio.setup")}</Label>
            <Input value={plain(p.setup)} maxLength={80} onChange={(e) => set({ setup: e.target.value })} />
          </div>
          <div>
            <Label hint={t("studio.optional")}>{t("studio.sub")}</Label>
            <Input value={plain(p.sub)} maxLength={200} onChange={(e) => set({ sub: e.target.value })} />
          </div>
        </>
      )}
      {reel && (
        <div className="space-y-2">
          <Label>{t("studio.scenes")}</Label>
          {p.scenes.map((s, i) => (
            <div key={i} className="flex items-start gap-2">
              <span className="mt-2.5 w-4 shrink-0 text-center text-sm tabular-nums text-slate-500">{i + 1}</span>
              <div className="grid min-w-0 flex-1 gap-1">
                <Input value={plain(s.headline)} maxLength={120} onChange={(e) => scene(i, { headline: e.target.value })} aria-label={`${t("studio.scene", { n: i + 1 })}: ${t("studio.headline")}`} placeholder={t("studio.headline")} />
                <Input value={plain(s.sub)} maxLength={200} onChange={(e) => scene(i, { sub: e.target.value })} aria-label={`${t("studio.scene", { n: i + 1 })}: ${t("studio.sub")}`} placeholder={t("studio.sub")} />
              </div>
              <Button type="button" variant="ghost" className="px-2" onClick={() => set({ scenes: p.scenes.filter((_, j) => j !== i) })} aria-label={`${t("common.delete")}: ${t("studio.scene", { n: i + 1 })}`}>
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </div>
          ))}
          {p.scenes.length < 5 && <Button type="button" variant="ghost" onClick={() => set({ scenes: [...p.scenes, { headline: "", sub: "" }] })}><Plus className="size-4" aria-hidden /> {t("studio.addScene")}</Button>}
        </div>
      )}
      <div>
        <Label hint={t("studio.optional")}>{t("studio.cta")}</Label>
        <Input value={plain(p.cta)} maxLength={40} onChange={(e) => set({ cta: e.target.value })} />
      </div>
      <div>
        <Label>{t("studio.caption")}</Label>
        <Textarea rows={5} value={p.caption} maxLength={2200} onChange={(e) => set({ caption: e.target.value })} />
        <Input value={tags} onChange={(e) => setTags(e.target.value)} dir="auto" aria-label={t("studio.hashtags")} placeholder={t("studio.hashtags")} className="mt-1.5" />
      </div>
      <div>
        <p className="mb-1.5 text-sm font-medium text-slate-700">{t(reel ? "studio.picks" : "studio.pickOne")}</p>
        <PhotoPick photos={photos} chosen={p.photoIds} most={reel ? 5 : 1} onChange={(photoIds) => set({ photoIds })} onAdded={onAdded} />
      </div>
      {!reel && (
        <div>
          <p className="mb-1.5 text-sm font-medium text-slate-700">{t("studio.design")}</p>
          <div className="flex flex-wrap gap-2">
            {layouts.map((l) => (
              <button key={l.key} type="button" aria-pressed={at === l.key} onClick={() => setLayout(l.key)} className={cn("rounded-full border px-3.5 py-1.5 text-sm transition-colors", at === l.key ? "border-brand-600 bg-brand-50 font-medium text-brand-700" : "border-slate-200 hover:bg-slate-50")}>{t(l.label)}</button>
            ))}
          </div>
        </div>
      )}
      {branded ? (
        <p className="text-sm text-slate-600">{t("studio.branded")} <Link href="/brand" className="font-medium text-brand-600 underline underline-offset-2">{t("nav.brand")}</Link></p>
      ) : (
        <div className="flex flex-wrap gap-5 text-sm">
          <label className="flex items-center gap-2"><input type="color" value={p.color ?? brand.primary} onChange={(e) => set({ color: e.target.value })} className="h-9 w-11 cursor-pointer rounded border border-slate-200" /> {t("studio.color")}</label>
          <label className="flex items-center gap-2"><input type="color" value={p.accent ?? (brand.key === "aiuto" ? "#F5C65D" : "#facc15")} onChange={(e) => set({ accent: e.target.value })} className="h-9 w-11 cursor-pointer rounded border border-slate-200" /> {t("studio.accent")}</label>
        </div>
      )}
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy} disabled={!p.headline.trim() || busy}>{busy && reel ? t("studio.creatingVideo") : save}</Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>{t("common.cancel")}</Button>
      </div>
    </form>
  );
}

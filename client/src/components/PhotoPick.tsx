import { useRef, useState } from "react";
import { Check, ImagePlus, Loader2 } from "lucide-react";
import type { Piece } from "@shared/gallery";
import { api, fileToBase64, sendEach } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useGoingUp } from "../lib/now";
import { Face } from "./Tiles";
import { ErrorText, cn } from "./ui";

/** The pictures of the library that can stand on a piece: the owner's own photos, and what was drawn for them. */
export const photosIn = (pieces: Piece[]) => pieces.filter((p) => p.shelf === "pictures" && p.shots[0]?.media);
const FEW = 11;
const UPLOADS = "/api/studio/uploads";

/** Which of the business's pictures: the newest first, with a place to add one. `most`: how many can be chosen. */
export function PhotoPick({ photos, chosen, most, onChange, onAdded }: { photos: Piece[]; chosen: string[]; most: number; onChange: (ids: string[]) => void; onAdded: () => Promise<unknown> }) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  /** Sent from here: they are chosen as soon as they are there. Whatever else goes up takes its place by itself. */
  const here = useRef(false);
  const busy = !!useGoingUp(UPLOADS, () => here.current || onAdded());
  const press = (id: string) => onChange(chosen.includes(id) ? chosen.filter((x) => x !== id) : most === 1 ? [id] : [...chosen, id].slice(-most));
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    here.current = true;
    setError(null);
    const made = await sendEach([...files].slice(0, 10), UPLOADS, async (f) => api<{ id: string }>(UPLOADS, { body: { filename: f.name, base64: await fileToBase64(f) } })).catch((e: Error & { there?: { id: string }[] }) => (setError(e.message), e.there ?? []));
    const added = made.map((m) => m.id);
    if (added.length) {
      await onAdded();
      onChange(most === 1 ? added.slice(0, 1) : [...chosen, ...added].slice(-most));
    }
    here.current = false;
  };
  // What is chosen is always seen, also when it is an old one.
  const few = photos.slice(0, FEW), shown = all ? photos : [...photos.filter((p) => chosen.includes(p.shots[0].media) && !few.includes(p)), ...few];
  return (
    <div>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
        <button type="button" onClick={() => input.current?.click()} disabled={busy} className="flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 px-1 text-center text-xs font-medium leading-tight text-brand-600 transition-colors hover:border-brand-500 hover:bg-brand-50">
          {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <ImagePlus className="size-5" strokeWidth={1.6} aria-hidden />} {t(busy ? "studio.uploading" : "studio.upload")}
        </button>
        {shown.map((p, n) => {
          const id = p.shots[0].media, at = chosen.indexOf(id);
          return (
            <button key={id} type="button" aria-pressed={at >= 0} aria-label={p.title || t("studio.photoN", { n: n + 1 })} onClick={() => press(id)} className={cn("relative aspect-square overflow-hidden rounded-lg outline-offset-2 transition-shadow", at >= 0 ? "ring-[3px] ring-brand-600" : "hover:ring-2 hover:ring-brand-100")}>
              <Face p={p} />
              {at >= 0 && <span className="absolute start-1 top-1 grid size-6 place-items-center rounded-full bg-brand-600 text-xs font-bold text-white">{most === 1 ? <Check className="size-3.5" strokeWidth={3} aria-hidden /> : at + 1}</span>}
            </button>
          );
        })}
      </div>
      {!all && photos.length > FEW && <button type="button" onClick={() => setAll(true)} className="mt-2 text-sm font-medium text-brand-600 underline underline-offset-2">{t("studio.photosAll", { n: photos.length })}</button>}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple={most > 1} hidden onChange={(e) => { void add(e.target.files); e.target.value = ""; }} />
      <ErrorText error={error} />
    </div>
  );
}

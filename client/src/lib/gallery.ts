import type { Piece, Shelf, Use, What } from "@shared/gallery";
import type { MessageKey } from "@shared/i18n";
import { api } from "./api";
import { confirmDialog, notify } from "./dialogs";
import { t } from "./i18n";

/** What the gallery and whoever else shows a business's pictures have in common. */
export const shelfName = (s: Shelf) => t(`gallery.shelf.${s}` as MessageKey);
export const whatName = (w: What) => t(`gallery.what.${w}` as MessageKey);
export const placeName = (u: Use) => t(`now.where.${u.where}` as MessageKey);

/** The small copy of a picture of the library, or a picture out of a video. */
export const smallOf = (media: string) => `/api/gallery/small/media/${media}`;

/** Whether this device can hand a file on (to WhatsApp, Instagram, the phone's own photos). */
export const canShare = () => typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [new File([""], "a.png", { type: "image/png" })] }) && window.matchMedia("(pointer: coarse)").matches;
export async function share(url: string, title: string, text: string) {
  const blob = await fetch(url, { credentials: "same-origin" }).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))));
  const file = new File([blob], `${title.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 60) || "file"}.${blob.type.split("/")[1]?.replace("jpeg", "jpg") ?? "bin"}`, { type: blob.type });
  await navigator.share({ files: [file], ...(text && { text }) });
}

/** Asks first, with every place it is in use, and deletes after a yes. True: it is gone. */
export async function deleteMedia(ids: string[]): Promise<boolean> {
  try {
    const { ask } = await api<{ ask: string }>("/api/gallery/delete", { body: { ids } });
    if (!(await confirmDialog(ask, { danger: true, confirmLabel: t("common.delete") }))) return false;
    await api("/api/gallery/delete", { body: { ids, sure: true } });
    return true;
  } catch (e) {
    notify((e as Error).message);
    return false;
  }
}

/** One small mark on a piece: what waits for the owner, else where it stands, else that it is in use. */
export function markOf(p: Piece): { text: string; tone: "wait" | "live" | "plain" } | null {
  if (p.state === "waiting") return { text: t("gallery.state.waiting"), tone: "wait" };
  if (p.state === "online") return { text: t("gallery.state.online"), tone: "live" };
  if (p.state) return { text: t(`gallery.state.${p.state}` as MessageKey), tone: "plain" };
  const planned = p.uses.find((u) => u.planned && u.where !== "article"), site = p.uses.find((u) => u.where === "site"), article = p.uses.find((u) => u.where === "article");
  if (planned) return { text: t("gallery.mark.planned"), tone: "plain" };
  if (p.uses.some((u) => u.where === "instagram" || u.where === "facebook" || u.where === "google" || u.where === "muse")) return { text: t("gallery.mark.posted"), tone: "live" };
  return site ? { text: t("gallery.mark.site"), tone: "live" } : article ? { text: t("gallery.mark.article"), tone: "plain" } : null;
}

/**
 * Pictures side by side at one height, each row as wide as the page: nothing is cut and nothing is left over. `from` and
 * `to` are the pieces in a row, `height` is how high it is.
 */
export function rowsOf(ratios: number[], width: number, high: number, gap: number): { from: number; to: number; height: number }[] {
  const out: { from: number; to: number; height: number }[] = [];
  let from = 0, sum = 0;
  ratios.forEach((r, i) => {
    sum += r;
    const free = width - gap * (i - from);
    if (sum * high < free && i < ratios.length - 1) return;
    // The last row ends where it ends; one that is nearly full is made full by standing a little higher than the others.
    out.push({ from, to: i + 1, height: free / sum <= high * 1.2 ? free / sum : high });
    from = i + 1;
    sum = 0;
  });
  return out;
}
/** A very wide or a very narrow picture takes the place of an ordinary one, and is seen whole when it is opened. */
export const placeFor = (ratio: number) => Math.min(2.6, Math.max(0.5, ratio));

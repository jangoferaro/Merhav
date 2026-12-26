import type { Palette } from "./brandkit";

/** Everything made for a business, as its gallery shows it (server/modules/gallery.ts, client/src/pages/Gallery.tsx). */

/** The shelves of the gallery, in the order they stand. */
export const SHELVES = ["brand", "site", "posts", "videos", "pictures", "articles", "apps", "docs"] as const;
export type Shelf = (typeof SHELVES)[number];

/** What a piece is; the words for it are `gallery.what.<what>`. */
export const WHATS = [
  "logo", "logo-light", "logo-dark", "profile", "cover", "card", "opening", "mark",
  "site", "page", "post", "story", "carousel", "reel", "clip", "take", "twin", "photo", "drawn", "cutout",
  "article", "app", "doc", "summary",
] as const;
export type What = (typeof WHATS)[number];

/** One picture or video, as it is looked at. */
export type Shot = {
  /** In the library of the business: what can be published and deleted. "" for what is drawn anew each time, or belongs to the site. */
  media: string;
  /** A small copy for the shelves; "" when there is none. */
  small: string;
  full: string;
  /** Where it is downloaded from. */
  file: string;
  video: boolean;
  /** Width by height, so its place is kept before it is there. */
  ratio: number;
};

/** Somewhere a piece is in use, or will be. */
export type Use = {
  where: "logo" | "site" | "article" | "instagram" | "facebook" | "google" | "muse";
  /** It goes up later, at `at`. */
  planned: boolean;
  at: number;
  /** The article's name. */
  title: string;
  /** Where it is seen or changed. */
  href: string;
};

export type Piece = {
  id: string;
  shelf: Shelf;
  what: What;
  title: string;
  /** The words that go up with it (a post), or what it is about (an article). */
  text: string;
  /** What a picture was made from, in the words it was asked for. */
  asked: string;
  at: number;
  /** What it looks like: one, the slides of a carousel, or nothing (a document). */
  shots: Shot[];
  /** Earlier versions of it, the latest first. */
  before: Shot[];
  /** Made with AI. */
  ai: boolean;
  /** For what has a life of its own: the site, an article, a form, a picture that waits for a yes. */
  state: "" | "online" | "waiting" | "making" | "draft" | "off";
  uses: Use[];
  /** Its address for everybody. */
  open: string;
  /** Where it is worked on in the system. */
  edit: string;
};

/** A name worth reading: not what a camera or a phone called the file, and not a note of ours. */
export function named(raw: string) {
  const s = raw.replace(/\.(?:jpe?g|png|webp|heic|gif|mp4|mov|webm)$/i, "").replace(/\s+/g, " ").trim();
  return /^(?:owner photo|img|image|dsc|dcim|pxl|photo|picture|screen ?shot|whatsapp|fb_img|signal|file|unnamed|untitled|blob|download|תמונה של whatsapp|צילום מסך|immagine whatsapp|schermata)(?!\p{L})/iu.test(s) || !/\p{L}{3}/u.test(s) || /^[\da-f_-]{16,}$/i.test(s) ? "" : s;
}

/** Whether an address means this piece: its own name, or any picture or version of it. */
export const isPiece = (p: Piece, id: string) => p.id === id || [...p.shots, ...p.before].some((s) => !!s.media && `media:${s.media}` === id);

export type Gallery = {
  pieces: Piece[];
  /** The colours and the letters, when the business has a brand. */
  brand: { palette: Palette; fonts: string[] } | null;
};

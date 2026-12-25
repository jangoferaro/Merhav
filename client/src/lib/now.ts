import { useEffect, useRef, useSyncExternalStore } from "react";
import type { Now } from "@shared/now";
import { visit } from "./place";

/**
 * What is happening now, one board for every page. It lives above the pages: whoever goes from page to page, or comes
 * back to the office, finds the same work going on. Asked again every few seconds while something is going on, rarely
 * when all is quiet, never while the page is not looked at, and at once when this screen itself asked for something.
 */
export type Board = { now: Now | null; /** How far this device's clock is from the server's. */ skew: number; /** No answer from the server for a while. */ lost: boolean; /** What this window has in the air. */ asks: Ask[] };
/**
 * A request this window sent and has no answer to yet, or files on their way up from this device. The server cannot
 * tell of them all; so whatever is pressed, on whichever page, shows at the top when it takes more than a moment.
 */
export type Ask = {
  id: number;
  /** Where it was sent, and the page it was asked on (and which visit of it: lib/place.ts); `href`: the very place on it. */
  path: string;
  page: string;
  href: string;
  visit: number;
  since: number;
  /** What is going up, and how much of it is there (0 to 1). `of`: several files, `n` of them are there. */
  file?: { name: string; part: number; n: number; of: number; /** Kept on this device until it is there (lib/takes.ts): it goes on also after the window was closed. */ kept?: boolean; /** No connection for now. */ waits?: boolean };
  /** Over, while the person is on another page: told there. */
  ended: number;
  ok: boolean;
  error: string;
};
const EMPTY: Board = { now: null, skew: 0, lost: false, asks: [] };
const BUSY = 2000, OFFICE = 1500, QUIET = 20_000, AGAIN = 6000;

let board = EMPTY;
const watching = new Set<() => void>();
let offices = 0, out = 0, fails = 0;
let timer = 0, poked = 0, leaving = 0;
let asking = false, again = false, signedOut = false;

const show = (b: Board) => {
  board = b;
  for (const f of watching) f();
};

/** Asks the server now. */
export async function look() {
  window.clearTimeout(timer);
  if (!watching.size || signedOut || document.visibilityState === "hidden") return;
  if (asking) return void (again = true);
  asking = true;
  again = false;
  try {
    const r = await fetch(offices ? "/api/now?talk=1" : "/api/now", { credentials: "same-origin" });
    // Signed out on this device: the next thing the person does says so (lib/api.ts), not a look in the background.
    if (r.status === 401) signedOut = true;
    else if (!r.ok) throw new Error(String(r.status));
    else {
      const now = (await r.json()) as Now;
      fails = 0;
      show({ ...board, now, skew: Date.now() - now.at, lost: false });
    }
  } catch {
    if (++fails > 1) show({ ...board, lost: true });
  }
  asking = false;
  if (again) return void look();
  timer = window.setTimeout(look, fails ? AGAIN : board.now?.running.length || out ? (offices ? OFFICE : BUSY) : QUIET);
}

/** Something has just been asked for, or is over: look again in a moment (many of these in a row are one look). */
export function poke(ms = 350) {
  if (!watching.size || poked) return;
  poked = window.setTimeout(() => {
    poked = 0;
    void look();
  }, ms);
}

/** What this window has in the air and the server's board does not tell of as well. */
export const inAir = ({ now, skew, asks }: Board) =>
  asks.filter((a) => !a.ended && (a.file || !(asks.some((f) => f.file && !f.ended && f.path === a.path) || now?.running.some((r) => r.path === a.path) || now?.done.some((d) => d.path === a.path && d.at >= a.since - skew))));
/** Files that are there, and the server tells what becomes of them (a video being read, documents that went into the brain): that says more than "it is up". */
export const goesOn = ({ now, skew }: Board, a: Ask) => {
  const at = (p: string) => p.split("?")[0] === a.path.split("?")[0], since = a.since - skew;
  return a.ok && !!now && (now.running.some((r) => at(r.path) && r.since >= since) || now.done.some((d) => at(d.path) && d.at >= since));
};
/** What takes less than this never shows; and how long what is over stands at the top, from the moment this person first sees it. */
const MOMENT = 1200;
export const NEWS = 3 * 60e3;
let count = 0;
const put = (a: Ask) => show({ ...board, asks: [...board.asks.filter((x) => x.id !== a.id), a].slice(-12) });
/** Off the bar: it was seen, or its page tells it. */
export const drop = (id: number) => board.asks.some((a) => a.id === id) && show({ ...board, asks: board.asks.filter((a) => a.id !== id) });
export type Over = { ok: boolean; error?: string; /** The server's own name for it, when it is on its board. */ work?: string; /** No answer came: the connection broke, or the server did not say. */ broken?: boolean };
const begun = (path: string): Ask => ({ id: ++count, path, page: window.location.pathname, href: window.location.pathname + window.location.search + window.location.hash, visit: visit(), since: Date.now(), ended: 0, ok: true, error: "" });
/** On the page it was asked on, the page itself says how it ended. Elsewhere it is told, unless the server's board does that. `minds`: the page looks after it (lib/work.ts). */
function over(a: Ask, seen: boolean, { ok, error = "", work = "", broken }: Over, minds = false) {
  const away = visit() !== a.visit, now = Date.now();
  if (work && !away && !minds) told.enough(work);
  // Told in another way: a file by its own line, and work the server still has at hand (only the connection broke) by its board.
  const elsewhere = (!a.file && board.asks.some((f) => f.file && !f.ended && f.path === a.path)) || (broken && board.now?.running.some((r) => r.path === a.path));
  // What failed at once is not on the server's board either (modules/now.ts BEGAN).
  if ((away || (a.file && !ok)) && !elsewhere && (!ok && (!work || now - a.since < 2500) || (seen && !work))) put({ ...a, ended: now, ok, error });
  else drop(a.id);
}

/** Around every request that changes or makes something (lib/api.ts); returns what to call when it is answered. Without a `path` it is told of in another way (a talk). */
export function asked(path = "", minds = false) {
  out++;
  poke();
  const a = begun(path);
  let seen = false;
  const later = path ? window.setTimeout(() => (put(a), (seen = true)), MOMENT) : 0;
  return (how: Over = { ok: true }) => {
    out--;
    poke(50);
    window.clearTimeout(later);
    if (path) over(a, seen, how, minds);
  };
}

const up = () => board.asks.some((a) => a.file && !a.ended && !a.file.kept);
/** Closing the window would lose what is on its way: the browser asks first. */
const stay = (e: BeforeUnloadEvent) => e.preventDefault();
/** Files on their way from this device: they go on when the person moves to another page, and the bar says how far they are. */
export function sending(name: string, path: string, of = 1, kept = false) {
  let a: Ask = { ...begun(path), file: { name, part: 0, n: 0, of, kept } };
  put(a);
  if (!kept) window.addEventListener("beforeunload", stay);
  return {
    /** How much is there (0 to 1), and how many of them. */
    at(part: number, n = 0, waits = false) {
      if (Math.floor(part * 100) === Math.floor(a.file!.part * 100) && n === a.file!.n && waits === !!a.file!.waits) return;
      put((a = { ...a, file: { ...a.file!, part, n, waits } }));
    },
    /** Given up by the person: nothing to tell. */
    gone() {
      drop(a.id);
      if (!up()) window.removeEventListener("beforeunload", stay);
    },
    end(how: Over) {
      over(a, true, how);
      if (!up()) window.removeEventListener("beforeunload", stay);
      poke(50);
    },
  };
}

/** What goes up to this address now, also when it was begun before the page was left. `there`: when it has arrived (or has not). */
export function useGoingUp(path: string, there: () => unknown) {
  const up = useNow().asks.find((a) => a.file && !a.ended && a.path === path), was = useRef(false);
  useEffect(() => {
    if (was.current && !up) there();
    was.current = !!up;
  }, [!up]);
  return up && { ...up.file!, pct: Math.floor(up.file!.part * 100) };
}

/** What this device has already told: since when the bar says that something is over (0: enough of it), and whose answer a page has (-1). */
export const told = (() => {
  const KEY = "now.told";
  let all: Record<string, number> = {};
  try {
    all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, number>;
  } catch {
    /* private mode: only for as long as the page is open */
  }
  const keep = (id: string, at: number) => {
    all = Object.fromEntries([...Object.entries(all).filter(([k]) => k !== id), [id, at] as const].slice(-120));
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch {
      /* as above */
    }
  };
  return {
    /** Still news: it stands at the top for a few minutes, from the moment this person first sees it. */
    fresh(id: string) {
      if (!(id in all)) keep(id, Date.now());
      return Date.now() - all[id] < NEWS;
    },
    enough: (id: string) => all[id] !== -1 && (keep(id, 0), show({ ...board })),
    /** The page it was asked on shows what came of it. */
    has: (id: string) => all[id] === -1,
    take: (id: string) => (keep(id, -1), show({ ...board })),
  };
})();
/** Someone else sits here now: nothing of the last person's board stays. */
export const forget = () => show(EMPTY);

const seen = () => void look();
function watch(f: () => void) {
  if (!watching.size) {
    window.clearTimeout(leaving);
    signedOut = false;
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("online", seen);
  }
  watching.add(f);
  if (watching.size === 1) void look();
  return () => {
    watching.delete(f);
    if (watching.size) return;
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", seen);
    window.removeEventListener("online", seen);
    // Between two pages nobody watches for a moment; after a longer one it is another visit.
    leaving = window.setTimeout(() => (board = EMPTY), 5000);
  };
}

const nothing = () => () => {};
/** The board as it is now. `office`: also the answer so far and who handed what to whom (for the talk on the screen). `on`: someone without a business has no board. */
export function useNow(office = false, on = true): Board {
  useEffect(() => {
    if (!office) return;
    offices++;
    void look();
    return () => void offices--;
  }, [office]);
  return useSyncExternalStore(on ? watch : nothing, () => (on ? board : EMPTY), () => EMPTY);
}
/** Its page shows what waited for this person (`id`: that one, and it is ready): the bar has called them, and stops. */
export function useSeen(kind: "logo" | "site", id = "") {
  const calls = !!useNow().now?.waiting.some((w) => w.kind === kind);
  // That it is ready is no news any more either.
  useEffect(() => void (id && told.enough(`${id}:ready`)), [id]);
  useEffect(() => {
    if (id && calls) void fetch(`/api/now/seen/${kind}/${id}`, { method: "POST", credentials: "same-origin" }).then(look, () => {});
  }, [kind, id, calls]);
}
/** Whether something asked for at this address is still going on, or that very one has ended. */
export const workAt = (path: string, id: string) => !!board.now && (board.now.running.some((r) => r.path === path) || board.now.done.some((d) => d.id === id));

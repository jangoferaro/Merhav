import { useEffect, useSyncExternalStore } from "react";
import type { Now } from "@shared/now";

/**
 * What is happening now, one board for every page. It lives above the pages: whoever goes from page to page, or comes
 * back to the office, finds the same work going on. Asked again every few seconds while something is going on, rarely
 * when all is quiet, never while the page is not looked at, and at once when this screen itself asked for something.
 */
export type Board = { now: Now | null; /** How far this device's clock is from the server's. */ skew: number; /** No answer from the server for a while. */ lost: boolean };
const EMPTY: Board = { now: null, skew: 0, lost: false };
const BUSY = 3000, OFFICE = 1500, QUIET = 20_000, AGAIN = 6000;

let board = EMPTY;
const watching = new Set<() => void>();
let offices = 0, out = 0, fails = 0;
let timer = 0, poked = 0, leaving = 0;
let asking = false, again = false, signedOut = false;

const show = (b: Board) => {
  board = b;
  for (const f of watching) f();
};

async function look() {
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
      show({ now, skew: Date.now() - now.at, lost: false });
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
/** Around every request that changes or makes something (lib/api.ts); returns what to call when it is answered. */
export function asked() {
  out++;
  poke();
  return () => {
    out--;
    poke(50);
  };
}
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

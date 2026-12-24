import { useSyncExternalStore } from "react";

// An address that came with a slash at its end is the page without it (browsers remember such an address of old for /brand).
if (typeof window !== "undefined" && /.\/$/.test(window.location.pathname)) window.history.replaceState(window.history.state, "", window.location.pathname.replace(/\/+$/, "") + window.location.search + window.location.hash);

const MOVES = ["pushState", "replaceState", "hashchange", "popstate"];
const watch = (told: () => void) => {
  for (const e of MOVES) window.addEventListener(e, told);
  return () => {
    for (const e of MOVES) window.removeEventListener(e, told);
  };
};

let at = "", visits = 0;
/** Which visit of a page this is. Whoever leaves a page and comes back has a new one before them: it knows nothing of what the old one was in the middle of. */
export const visit = () => {
  if (window.location.pathname !== at) {
    at = window.location.pathname;
    visits++;
  }
  return visits;
};
if (typeof window !== "undefined") watch(visit);

/** The place on a page that the address names (/settings#whatsapp), also when only that part of it changes. */
export const useHash = () => useSyncExternalStore(watch, () => window.location.hash.slice(1), () => "");

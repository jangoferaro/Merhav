import { useSyncExternalStore } from "react";

const MOVES = ["pushState", "replaceState", "hashchange", "popstate"];
const watch = (told: () => void) => {
  for (const e of MOVES) window.addEventListener(e, told);
  return () => {
    for (const e of MOVES) window.removeEventListener(e, told);
  };
};

/** The place on a page that the address names (/settings#whatsapp), also when only that part of it changes. */
export const useHash = () => useSyncExternalStore(watch, () => window.location.hash.slice(1), () => "");

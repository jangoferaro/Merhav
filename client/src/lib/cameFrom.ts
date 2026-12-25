import { cameFrom } from "@shared/cameFrom";

/** Noted when the page opens and held in memory only: a visitor who leaves takes nothing of ours along (shared/cameFrom.ts). */
export const CAME_FROM = cameFrom(location.search, document.referrer, location.host, location.pathname);

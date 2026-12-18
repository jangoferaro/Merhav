/**
 * 7D.17 N3: a workspace's local time. The zone comes from the workspace's market (shared/locale timeZone), the one
 * setting the product already has; nothing new is stored. Storage stays UTC.
 */
import { workspaceLocale } from "../locale";
import { localeInfo } from "../../shared/locale";
import { localDay, localStamp, nowLine } from "../../shared/time";

export const zoneOf = (ws: string) => localeInfo(workspaceLocale(ws)).timeZone;
/** "2026-12-18 15:09" in the business's zone. */
export const wsStamp = (ws: string, at: number) => localStamp(at, zoneOf(ws));
/** "2026-12-18" in the business's zone. */
export const wsDay = (ws: string, at: number) => localDay(at, zoneOf(ws));
/** The agent's date-and-zone sentence for this workspace (shared/time nowLine). */
export const wsNowLine = (ws: string, at: number = Date.now()) => nowLine(workspaceLocale(ws), at);

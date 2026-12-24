import type { Request } from "express";
import { db } from "./db";
import { ENV } from "./env";
import { asLocale, isLocale, type Locale } from "../shared/locale";
import { translate, type MessageKey, type Vars } from "../shared/i18n";

/** The workspace language (the instance market, or he, when unknown). */
export function workspaceLocale(workspaceId: string): Locale {
  const row = db().prepare("SELECT locale FROM workspaces WHERE id = ?").get(workspaceId) as { locale?: string } | undefined;
  return ENV.market ?? asLocale(row?.locale);
}

/** A string in the workspace language: activity log, record authors, text customers see. */
export const wsText = (workspaceId: string, key: MessageKey, vars?: Vars) => translate(workspaceLocale(workspaceId), key, vars);

/**
 * Language for a response: the logged-in workspace, else the instance market, else the browser's
 * Accept-Language, else Hebrew.
 */
export function reqLocale(req: Request): Locale {
  if (req.auth?.workspaceId) return workspaceLocale(req.auth.workspaceId);
  if (ENV.market) return ENV.market;
  const first = String(req.headers["accept-language"] ?? "").slice(0, 2).toLowerCase();
  return isLocale(first) ? first : asLocale(undefined);
}

/** A response string in the request's language. */
export const tr = (req: Request, key: MessageKey, vars?: Vars) => translate(reqLocale(req), key, vars);

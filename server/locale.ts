import { db } from "./db";
import { asLocale, type Locale } from "../shared/locale";
import { translate, type MessageKey, type Vars } from "../shared/i18n";

/** The workspace language (he when unknown). */
export function workspaceLocale(workspaceId: string): Locale {
  const row = db().prepare("SELECT locale FROM workspaces WHERE id = ?").get(workspaceId) as { locale?: string } | undefined;
  return asLocale(row?.locale);
}

/** A UI string in the workspace language, for text the business's customers see. */
export const wsText = (workspaceId: string, key: MessageKey, vars?: Vars) => translate(workspaceLocale(workspaceId), key, vars);

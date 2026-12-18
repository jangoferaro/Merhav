/**
 * T12: versioned runtime core texts, per business.
 *
 * Some platform texts are not stored in any agent: they are written into every prompt at run time (the CORE layer,
 * catalog.ts). A change to them used to reach every business, existing and new, the moment the code was deployed,
 * with no preview, no staged rollout and no rollback per business. Here each such text has versions; the business
 * records the version it is on (workspaces.core_texts, JSON {key: version}; absent = 1). Then:
 *   - a NEW business starts on the newest version of its market (initCoreTexts, at sign-up);
 *   - an EXISTING business moves only through a release: each version above 1 is a platform migration
 *     (migrations.ts, id "core-text:<key>@<version>", only in the version's markets) that runs inside applyUpgrade,
 *     in the same transaction, is shown by the dry run, recorded in agent_upgrades and undone by the same rollback;
 *   - the text a prompt gets is chosen from the recorded version (coreTextVersion), never from the name or free text.
 *
 * languageRule (shared/locale.ts answerLanguageRule):
 *   1  as shipped: the Hebrew and the Italian grammar clauses in every market.
 *   2  only the market's own language clause. Shipped for Italy only (Giada review I-10: the Hebrew clause, with Hebrew
 *      words, reached every Italian agent). Hebrew stays on 1, byte for byte; moving Hebrew too is one entry in
 *      `markets` and goes through the same release.
 */
import { db } from "../db";
import { asLocale, type Locale } from "../../shared/locale";

export type CoreTextKey = "languageRule";
export type CoreTextVersion = { version: number; date: string; summary: string; markets: Locale[] };

export const CORE_TEXTS: Record<CoreTextKey, CoreTextVersion[]> = {
  languageRule: [
    { version: 1, date: "2026-12-14", summary: "Answer language and the grammar clauses of every language (Hebrew and Italian) in every market", markets: ["he", "it"] },
    { version: 2, date: "2026-12-18", summary: "Answer language and the grammar clause of the market's own language only (no Hebrew clause for Italian agents)", markets: ["it"] },
  ],
};

/** The newest version of a text that exists for a market. */
export function latestCoreText(key: CoreTextKey, locale: Locale) {
  return Math.max(...CORE_TEXTS[key].filter((v) => v.markets.includes(locale)).map((v) => v.version));
}
export const latestCoreTexts = (locale: Locale) => Object.fromEntries((Object.keys(CORE_TEXTS) as CoreTextKey[]).map((k) => [k, latestCoreText(k, locale)])) as Record<CoreTextKey, number>;

export function readCoreTexts(workspaceId: string): Partial<Record<CoreTextKey, number>> {
  const r = db().prepare("SELECT core_texts FROM workspaces WHERE id = ?").get(workspaceId) as { core_texts?: string } | undefined;
  try {
    return JSON.parse(r?.core_texts || "{}");
  } catch {
    return {};
  }
}

/** The version a business is on; a version that does not exist for its market falls back to 1. */
export function coreTextVersion(workspaceId: string, key: CoreTextKey, locale: Locale): number {
  const v = readCoreTexts(workspaceId)[key] ?? 1;
  return CORE_TEXTS[key].some((x) => x.version === v && x.markets.includes(locale)) ? v : 1;
}

/** A new business: the newest version of every text of its market. Only for a business with no recorded version. */
export function initCoreTexts(workspaceId: string, locale: unknown) {
  db().prepare("UPDATE workspaces SET core_texts = ? WHERE id = ? AND core_texts = '{}'").run(JSON.stringify(latestCoreTexts(asLocale(locale))), workspaceId);
}

/** The answer-language sentence for this business, in the version it is on. */
export function languageRuleGrammar(workspaceId: string, locale: unknown): "all" | "market" {
  return coreTextVersion(workspaceId, "languageRule", asLocale(locale)) >= 2 ? "market" : "all";
}

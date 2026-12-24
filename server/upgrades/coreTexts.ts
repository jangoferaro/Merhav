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
 *   3  T19 (owner decisions 4, item 5), Hebrew only, NOT RELEASED: only the Hebrew clause, plus the clause of an
 *      explicit output language taken from structured state (the open ad job's delivery language, set by the
 *      start_ad_job `language` argument): a Hebrew business whose owner asked for an Italian ad gets the Italian
 *      clause, byte-identical to version 1. Never guessed from the name or from free text.
 *
 * `unreleased` (T19): a version that waits for the owner's approval. It reaches no business by itself:
 *   - a new business does not start on it (latestCoreText skips it);
 *   - its migration is carried ONLY by the named release (pendingMigrations), never by any other release;
 *   - so with the code deployed nothing changes until a person runs that release's rollout (production still needs
 *     AGENT_UPGRADES=manual). Approving it for new businesses is deleting `unreleased` (a reviewed code change).
 */
import { db } from "../db";
import { answerLanguageRule, asLocale, isLocale, type Locale } from "../../shared/locale";

export type CoreTextKey = "languageRule";
export type CoreTextVersion = { version: number; date: string; summary: string; markets: Locale[]; unreleased?: { release: string } };

export const CORE_TEXTS: Record<CoreTextKey, CoreTextVersion[]> = {
  languageRule: [
    { version: 1, date: "2026-12-14", summary: "Answer language and the grammar clauses of every language (Hebrew and Italian) in every market", markets: ["he", "it"] },
    { version: 2, date: "2026-12-18", summary: "Answer language and the grammar clause of the market's own language only (no Hebrew clause for Italian agents)", markets: ["it"] },
    {
      version: 3,
      date: "2026-12-18",
      summary: "Hebrew: the Hebrew grammar clause only, plus the clause of an explicit output language (an ad job the owner asked for in Italian)",
      markets: ["he"],
      unreleased: { release: "t19-he-language-rule" },
    },
  ],
};

/** The newest released version of a text that exists for a market (what a new business starts on). */
export function latestCoreText(key: CoreTextKey, locale: Locale) {
  return Math.max(...CORE_TEXTS[key].filter((v) => v.markets.includes(locale) && !v.unreleased).map((v) => v.version));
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

/**
 * T19: the languages a business has explicitly asked its output in, other than its market's, from structured state
 * only: the delivery language of the open ad job (ad_jobs.delivery.language, written by start_ad_job). Free text and
 * the business's name are never read. Only a language with a grammar clause counts ("en" has none).
 */
export function explicitOutputLanguages(workspaceId: string, locale: unknown): Locale[] {
  const r = db().prepare("SELECT delivery FROM ad_jobs WHERE workspace_id = ? AND status = 'open' ORDER BY created_at DESC, rowid DESC LIMIT 1").get(workspaceId) as { delivery?: string } | undefined;
  let lang: unknown;
  try {
    lang = r?.delivery ? (JSON.parse(r.delivery) as { language?: unknown }).language : undefined;
  } catch {
    lang = undefined;
  }
  return isLocale(lang) && lang !== asLocale(locale) ? [lang] : [];
}

/**
 * The whole answer-language sentence for this business (agents.ts, routes/brain.ts). Versions 1 and 2 give exactly
 * what answerLanguageRule gave before T19 and read nothing more; only version 3 reads the open job's language.
 */
export function languageRuleFor(workspaceId: string, locale: unknown): string {
  const v = coreTextVersion(workspaceId, "languageRule", asLocale(locale));
  if (v >= 3) return answerLanguageRule(locale, "market", explicitOutputLanguages(workspaceId, locale));
  return answerLanguageRule(locale, v >= 2 ? "market" : "all");
}

/** T19: whether this business is on the Hebrew language rule that can take an explicit output language (v3). */
export const takesOutputLanguage = (workspaceId: string, locale: unknown) => coreTextVersion(workspaceId, "languageRule", asLocale(locale)) >= 3;

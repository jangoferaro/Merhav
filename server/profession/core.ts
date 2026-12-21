/**
 * The profession-core + locale-layer pattern (owner's architecture directive, 2026-12-18). Generic: nothing here
 * knows about design; only design uses it today (server/profession/design). A later profession defines its own
 * core and locale layers with the same three types and the same check, and gets the same guarantees.
 *
 * Three layers:
 *  1. CORE (one file per profession, never copied): card ids, stage, signal, logic fields (priority, refs, pairs,
 *     dormant reason) and the signal table with each signal's verified structured source. No user-facing wording.
 *  2. LOCALE (one file per market): the native professional wording of EVERY live core card (written for that
 *     market, not translated), plus what is truly local: local cards on local signals, typography, culture and
 *     consumption rules, the headings. A locale may not add wording for a card the core does not have, and may not
 *     word a dormant card.
 *  3. BUSINESS: never in these files. Signals are computed per workspace from that workspace's own records, and
 *     every record is keyed by workspace (and job). Nothing in a core or locale file names a business.
 *
 * checkProfession() is the drift guard: a core card without a rendering in any locale, a rendering for an unknown
 * card, a dormant card with wording, a local card on an unverified signal or with a core id, all fail it. The
 * profession's test runs it on the real files, and the runtime refuses to send anything for a profession that
 * fails it (it stays silent, as with the switch off).
 */

export type CoreSignal = { source: string | null; stages: string[] };
export type CoreCard = {
  id: string;
  stage: string;
  signal: string;
  /** Source keys this card was built from (for the record and for de-duplication). */
  refs: string[];
  /** Judgement pairs the card carries (when to use the principle, when its opposite). */
  pairs: string[];
  domain: string;
  /** Lower = earlier within one request. */
  priority: number;
  /** Why the card can never fire. A dormant card has no wording in any locale. */
  dormant?: string;
  /**
   * A folded card (T21): never sent on its own and never counted against the principle cap. When its own signal
   * holds, its wording is appended to the first of these host cards (same stage) that the selector sent, or, if
   * none of them was sent, to the last card of its stage that was sent. Its firing condition stays its own.
   */
  foldInto?: string[];
};
export type Core = { profession: string; signals: Record<string, CoreSignal>; cards: readonly CoreCard[] };

/** A card that exists only in one market (a local convention), on a local signal. Same shape as a core card. */
export type LocalCard = Omit<CoreCard, "dormant"> & { text: string };
export type LocaleLayer = {
  locale: string;
  /** Native wording of every live core card, by core card id. */
  cards: Record<string, string>;
  /** Signals only this market has, with their verified structured source. */
  localSignals: Record<string, CoreSignal>;
  local: readonly LocalCard[];
  /** What identifies knowledge as local to this market (see market scope below). */
  markers?: MarketMarkers;
};

export function checkProfession(core: Core, layers: readonly LocaleLayer[]): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const c of core.cards) {
    if (ids.has(c.id)) out.push(`core: duplicate card id ${c.id}`);
    ids.add(c.id);
    const s = core.signals[c.signal];
    if (!s) out.push(`core: ${c.id} waits for unknown signal ${c.signal}`);
    else if (!s.source && !c.dormant) out.push(`core: ${c.id} waits for unverified signal ${c.signal} but is not dormant`);
  }
  for (const c of core.cards)
    for (const h of c.foldInto ?? []) {
      const host = core.cards.find((x) => x.id === h);
      if (!host) out.push(`core: ${c.id} folds into unknown card ${h}`);
      else if (host.stage !== c.stage) out.push(`core: ${c.id} folds into ${h} of another stage`);
      else if (host.dormant || host.foldInto?.length) out.push(`core: ${c.id} folds into ${h}, which is dormant or itself folded`);
    }
  const live = core.cards.filter((c) => !c.dormant).map((c) => c.id);
  for (const L of layers) {
    for (const id of live) if (!L.cards[id]?.trim()) out.push(`${L.locale}: core card ${id} has no rendering`);
    for (const id of Object.keys(L.cards)) {
      if (!ids.has(id)) out.push(`${L.locale}: rendering for unknown card ${id}`);
      else if (core.cards.find((c) => c.id === id)?.dormant) out.push(`${L.locale}: dormant card ${id} has wording`);
    }
    for (const lc of L.local) {
      if (ids.has(lc.id)) out.push(`${L.locale}: local card ${lc.id} reuses a core id`);
      if (!lc.id.startsWith(`${L.locale}.`)) out.push(`${L.locale}: local card ${lc.id} is not namespaced by its locale`);
      if (core.signals[lc.signal]) out.push(`${L.locale}: local card ${lc.id} waits for core signal ${lc.signal} (a core judgement belongs in the core)`);
      if (!L.localSignals[lc.signal]?.source) out.push(`${L.locale}: local card ${lc.id} waits for unverified local signal ${lc.signal}`);
      if (!lc.text.trim()) out.push(`${L.locale}: local card ${lc.id} has no text`);
    }
  }
  // The live card sets of all locales are the same set (the core's), so they cannot drift apart.
  const sets = layers.map((L) => Object.keys(L.cards).filter((k) => ids.has(k)).sort().join("|"));
  if (new Set(sets).size > 1) out.push(`locales drift: ${layers.map((L, i) => `${L.locale}=${sets[i].split("|").length}`).join(", ")}`);
  return out;
}

/** The card as one market sees it: the core's logic with that locale's wording. */
export type Rendered = CoreCard & { text: string; local: boolean };
export function render(core: Core, layer: LocaleLayer): Rendered[] {
  return [
    ...core.cards.filter((c) => !c.dormant && layer.cards[c.id]).map((c) => ({ ...c, text: layer.cards[c.id], local: false })),
    ...layer.local.map((c) => ({ ...c, local: true })),
  ];
}

// ------------------------------------------------------------------------------------------------ market scope (T9)
/**
 * Market scope of a piece of shared knowledge (a school unit, a reference, a handbook entry), for every profession.
 * The knowledge base is written once; each piece carries structured tags that say which markets it reaches:
 *  - `markets`: absent = not market-specific (reaches every market). A list = it reaches only those markets. A list
 *    naming every market = reviewed and shared on purpose (its mentions of one market are facts, e.g. a work's origin).
 *  - `variants`: a span of the text that belongs to some markets only. A market named in the variant gets its own
 *    text in place of the span; a market not named gets the span removed. The rest of the text is shared.
 * A locale layer declares `markers` (what identifies knowledge as local to that market): `hard` markers (its script,
 * its currency, its phone prefix, its direction attributes) may never reach another market, tagged or not; `soft`
 * markers (its name, its language's name) reach another market only in a piece reviewed as shared.
 * auditKnowledge() is the guard a profession's test runs over its whole knowledge base; retrieval calls
 * reachesMarket() and localizeText() on every piece before scoring it, so a market never even matches on text that is
 * not its own.
 */
export type MarketVariant = { span: string } & Partial<Record<string, string>>;
export type MarketScope = { markets?: readonly string[]; variants?: readonly MarketVariant[] };
export type MarketMarkers = { hard: RegExp; soft: RegExp };

export const reachesMarket = (s: MarketScope | undefined, market: string): boolean => !s?.markets?.length || s.markets.includes(market);

/** The text as one market reads it: every variant span replaced by that market's text, or removed. */
export function localizeText(text: string, variants: readonly MarketVariant[] | undefined, market: string): string {
  if (!variants?.length) return text;
  let out = text;
  for (const v of variants) if (out.includes(v.span)) out = out.split(v.span).join(v[market] ?? "");
  // Tidy only what a removal can leave behind (a double space, a space before punctuation, a leading separator).
  return out === text ? text : out.replace(/ {2,}/g, " ").replace(/ ([,.;:)])/g, "$1").replace(/^[\s;,]+/, "").trim();
}

/** Markers of other markets found in a text one market is about to receive (empty = clean). */
export function marketLeaks(text: string, market: string, markers: Readonly<Record<string, MarketMarkers | undefined>>, o: { reviewedShared?: boolean } = {}): string[] {
  const out: string[] = [];
  for (const [m, mk] of Object.entries(markers)) {
    if (m === market || !mk) continue;
    const g = (r: RegExp) => new RegExp(r.source, r.flags.includes("g") ? r.flags : `${r.flags}g`);
    for (const x of text.match(g(mk.hard)) ?? []) out.push(`${m}:hard:${x}`);
    if (!o.reviewedShared) for (const x of text.match(g(mk.soft)) ?? []) out.push(`${m}:soft:${x}`);
  }
  return [...new Set(out)];
}

export type ScopedPiece = { id: string; scope: MarketScope | undefined; text: (market: string) => string; fields?: string[] };
/**
 * The knowledge-base guard: for every market, every piece that reaches it is read in that market's version and must
 * carry no other market's hard markers, and no soft markers unless the piece is reviewed as shared. Variants must
 * name known markets and spans that exist.
 */
export function auditKnowledge(pieces: readonly ScopedPiece[], markers: Readonly<Record<string, MarketMarkers | undefined>>): string[] {
  const markets = Object.keys(markers);
  const out: string[] = [];
  for (const p of pieces) {
    for (const m of p.scope?.markets ?? []) if (!markets.includes(m)) out.push(`${p.id}: unknown market ${m}`);
    const reviewedShared = !!p.scope?.markets && markets.every((m) => p.scope!.markets!.includes(m));
    for (const v of p.scope?.variants ?? []) {
      for (const k of Object.keys(v)) if (k !== "span" && !markets.includes(k)) out.push(`${p.id}: variant for unknown market ${k}`);
      if (p.fields && !p.fields.some((f) => f.includes(v.span))) out.push(`${p.id}: variant span not found: "${v.span.slice(0, 60)}"`);
    }
    for (const m of markets) {
      if (!reachesMarket(p.scope, m)) continue;
      const leaks = marketLeaks(p.text(m), m, markers, { reviewedShared });
      if (leaks.length) out.push(`${p.id} -> ${m}: ${leaks.join(", ")}`);
    }
  }
  return out;
}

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

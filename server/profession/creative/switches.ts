/**
 * The creative lead's switches (Alon in Hebrew, Luca in Italian). Server side only: nothing a customer, a transcript,
 * a model or a free string can set them. CREATIVE_FREEDOM is ON by default since the release; the others are OFF by default, and off means every request is byte-identical to
 * the code before them (local-baseline-alon-luca, 0484e1e).
 *
 *   CREATIVE_FREEDOM=on   the creative method (team 7 E1, rounds 2-3): the concept call and the video brief accept
 *                         one to three ideas, the presentation fields, the market line, the ad voice.
 *                         Release candidate (switch separation): the product fixes that were here are on for everyone
 *                         whatever this switch says: no Hebrew handbook or reference cards outside the Hebrew market,
 *                         fixes route to the real maker, an owner photo named by id is used, the engine's notes reach
 *                         the maker, a paused or unpermitted member does not speak, service notes are facts, the
 *                         Italian owner texts and film critic are corrected (release-prep/SWITCH-SEPARATION.md).
 *   CREATIVE_CARDS=on     the creative lead's small professional knowledge layer (./cards.ts), only at a new concept.
 *   STUDIO_LAB_IT=on      the video brief of an Italian business draws from the Italian handbook (studio/refs/lab-it) by
 *                         relevance to the brief (off: no handbook; never the Hebrew one).
 *                         Round 2: must NOT be turned on before the baseline test.
 * CREATIVE_FREEDOM also carries the round-2 fixes: a revision keeps the piece's idea, the creative lead's concept is
 * developed rather than replaced, and a rejected set goes back to the team in round two.
 */
const ON = new Set(["on", "1", "apply", "true"]);
const isOn = (v: string | undefined) => !!v && ON.has(v.trim().toLowerCase());

// Release 2026-12-21 (owner: the team works with freedom; no demanded count): ON unless set to "off" (or 0/false).
// Off is the rollback: every request is again byte-identical to the code before it.
export const creativeFreedom = (): boolean => {
  const v = (process.env.CREATIVE_FREEDOM ?? "").trim().toLowerCase();
  return v === "" ? true : isOn(v);
};
export const creativeCards = (): boolean => isOn(process.env.CREATIVE_CARDS);
export const studioLabIt = (): boolean => isOn(process.env.STUDIO_LAB_IT);

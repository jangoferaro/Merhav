/**
 * The creative lead's switches (Alon in Hebrew, Luca in Italian). Server side only: nothing a customer, a transcript,
 * a model or a free string can set them. Both are OFF by default, and off means every request is byte-identical to
 * the code before them (local-baseline-alon-luca, 0484e1e).
 *
 *   CREATIVE_FREEDOM=on   product fixes (team 7, E1-E5): the concept call and the video brief accept one to three
 *                         ideas; no Hebrew handbook or Hebrew reference cards outside the Hebrew market; fixes route
 *                         to the real maker; an owner photo named by id may be used; the engine's idea and notes reach
 *                         the maker.
 *   CREATIVE_CARDS=on     the creative lead's small professional knowledge layer (./cards.ts), only at a new concept.
 *   STUDIO_LAB_IT=on      the video brief of an Italian business draws from the Italian handbook (studio/refs/lab-it) by
 *                         relevance to the brief, instead of the Hebrew handbook (or nothing, with CREATIVE_FREEDOM).
 *                         Round 2: must NOT be turned on before the baseline test.
 * CREATIVE_FREEDOM also carries the round-2 fixes: a revision keeps the piece's idea, the creative lead's concept is
 * developed rather than replaced, a rejected set goes back to the team in round two, and a paused or unpermitted
 * member does not speak in the concept call.
 */
const ON = new Set(["on", "1", "apply", "true"]);
const isOn = (v: string | undefined) => !!v && ON.has(v.trim().toLowerCase());

export const creativeFreedom = (): boolean => isOn(process.env.CREATIVE_FREEDOM);
export const creativeCards = (): boolean => isOn(process.env.CREATIVE_CARDS);
export const studioLabIt = (): boolean => isOn(process.env.STUDIO_LAB_IT);

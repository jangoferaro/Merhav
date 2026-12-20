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
 */
const ON = new Set(["on", "1", "apply", "true"]);
const isOn = (v: string | undefined) => !!v && ON.has(v.trim().toLowerCase());

export const creativeFreedom = (): boolean => isOn(process.env.CREATIVE_FREEDOM);
export const creativeCards = (): boolean => isOn(process.env.CREATIVE_CARDS);

/**
 * T21, G225 (owner decisions 5, item 4): design.compose.new_work is folded into the history card of compose
 * (first_piece / series), under its OWN condition (new_work = the job's kind is new), without raising the cap of two.
 * Selection only (the real-path proof is the T17 harness, evidence/results-*.json). No model, no network.
 */
import { describe, expect, it } from "vitest";
import { selectCards, CAP } from "../profession/design/select";
import { cardsFor, PROBLEMS } from "../profession/design/locale";
import { checkProfession } from "../profession/core";
import { CORE } from "../profession/design/core";
import { HE } from "../profession/design/locales/he";
import { IT } from "../profession/design/locales/it";

const FOLD = "design.compose.new_work";
const sel = (locale: string, signals: string[], remaining = 2) => selectCards({ locale, stages: ["compose"], signals, remaining });
const textOf = (locale: string, id: string) => cardsFor(locale).find((c) => c.id === id)!.text;

for (const L of ["he", "it"]) {
  describe(`G225 fold, ${L}`, () => {
    it("a new job: the reading-order line rides on the history card; still two cards", () => {
      for (const host of ["first_piece", "series"]) {
        const r = sel(L, ["owner_photo", host, "new_work"]);
        expect(r.items.map((c) => c.id)).toEqual(["design.compose.owner_photo", `design.compose.${host}`]);
        expect(r.items[1].text).toBe(`${textOf(L, `design.compose.${host}`)} ${textOf(L, FOLD)}`);
        expect(r.items[1].folded).toEqual([FOLD]);
        expect(r.items[0].text).toBe(textOf(L, "design.compose.owner_photo"));
        expect(r.folded).toEqual([{ id: FOLD, host: `design.compose.${host}` }]);
      }
    });
    it("an adaptation (no new_work): the host card is sent alone, without the line", () => {
      const r = sel(L, ["price_only", "owner_photo", "price_fact", "first_piece"]);
      expect(r.items.every((c) => !c.text.includes(textOf(L, FOLD)))).toBe(true);
      expect(r.folded).toEqual([]);
      const h = sel(L, ["owner_photo", "first_piece"]);
      expect(h.items[1].text).toBe(textOf(L, "design.compose.first_piece"));
    });
    it("the folded card is never a card of its own and never raises the cap", () => {
      expect(sel(L, ["new_work"]).items).toEqual([]);
      for (const s of [["owner_photo", "first_piece", "new_work"], ["price_only", "photo_weak", "many_prices", "series", "new_work"], ["no_photo", "brand_language", "first_piece", "new_work"]]) {
        const r = sel(L, s);
        expect(r.items.length).toBeLessThanOrEqual(CAP);
        expect(r.items.map((c) => c.id)).not.toContain(FOLD);
      }
      expect(sel(L, ["owner_photo", "first_piece", "new_work"], 1).items.length).toBe(1);
    });
    it("no history card sent (the brand language outranks it): the line rides on the last compose card", () => {
      const r = sel(L, ["owner_photo", "first_piece", "brand_language", "new_work"]);
      expect(r.items.map((c) => c.id)).toEqual(["design.compose.owner_photo", "design.compose.brand_language"]);
      expect(r.items[1].text.endsWith(textOf(L, FOLD))).toBe(true);
    });
  });
}

describe("G225 fold: the core stays consistent", () => {
  it("both locales still word the folded card (native, reviewed text kept), and the drift check passes", () => {
    expect(PROBLEMS).toEqual([]);
    expect(HE.cards[FOLD]).toBeTruthy();
    expect(IT.cards[FOLD]).toBeTruthy();
    expect(CORE.cards.find((c) => c.id === FOLD)!.foldInto).toEqual(["design.compose.first_piece", "design.compose.series"]);
  });
  it("the drift check refuses a fold into an unknown card or another stage", () => {
    const bad = { ...CORE, cards: CORE.cards.map((c) => (c.id === FOLD ? { ...c, foldInto: ["design.revise.compare", "design.compose.nope"] } : c)) };
    const p = checkProfession(bad, [HE, IT]);
    expect(p).toContain(`core: ${FOLD} folds into design.revise.compare of another stage`);
    expect(p).toContain(`core: ${FOLD} folds into unknown card design.compose.nope`);
  });
});

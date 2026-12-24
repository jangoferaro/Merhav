/** 7D.13-H (QA): a bare price the owner typed ("120") reaches the customer with the currency. */
import { describe, expect, it } from "vitest";
import { priceLabel } from "./money";

describe("priceLabel", () => {
  it("a bare number gets the market's currency", () => {
    expect(priceLabel("he-IL", "ILS", "120")).toMatch(/120/);
    expect(priceLabel("he-IL", "ILS", "120")).toMatch(/₪/);
    expect(priceLabel("it-IT", "EUR", "35,50")).toMatch(/35,50\s?€/);
  });
  it("anything else is shown as the owner wrote it", () => {
    expect(priceLabel("he-IL", "ILS", "החל מ-120 ₪")).toBe("החל מ-120 ₪");
    expect(priceLabel("it-IT", "EUR", "€ 40")).toBe("€ 40");
    expect(priceLabel("it-IT", "EUR", "")).toBe("");
  });
});

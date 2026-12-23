/** The designer's eyes: the page as a visitor sees it, what a press does, and what a shared link shows. */
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { cover, film, tryPage } from "./modules/atelier/browser";
import { hasBrowser, work } from "./tests/atelierPage";

describe.skipIf(!hasBrowser)("looking at a page", () => {
  it("the designer sees the page as a visitor does, and what a press does; in Italy the line about AI stands beside the first such picture", { timeout: 90_000 }, async () => {
    const w = await work("it");
    const [phone, pressed, card] = [await film(w, { screen: "phone" }), await film(w, { screen: "phone", at: ["#pick"], act: [{ press: "#pick" }] }), await cover(w)];
    expect(phone.sheets.length).toBeGreaterThan(0);
    expect(phone.notes[0]).toMatch(/^390x844\. The page is \d/);
    expect(pressed.sheets).toHaveLength(1);
    expect(await sharp(card).metadata()).toMatchObject({ width: 1200, height: 630, format: "jpeg" });
    expect((await tryPage(w)).map((x) => `${x.level}: ${x.what}`)).toEqual([]);
  });
});

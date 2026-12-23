/** A page whose code never ends: the designer is told, and the browser is free for the next page. */
import { describe, expect, it } from "vitest";
import { film, HANGS, PATIENCE, tryPage } from "./modules/atelier/browser";
import { hasBrowser, work } from "./tests/atelierPage";

describe.skipIf(!hasBrowser)("a page that never ends", () => {
  it("code that never ends is told to the designer, and does not keep the browser from the next page", { timeout: 90_000 }, async () => {
    const turns = { atOnce: "while (true) {}", onScroll: 'addEventListener("scroll", () => { while (true) {} });', onPress: '$("#pick").onclick = () => { while (true) {} };' };
    const usual = PATIENCE.ms;
    PATIENCE.ms = 2000;
    try {
      for (const [when, js] of Object.entries(turns)) {
        const w = await work("it", { js });
        await expect(film(w, { screen: "phone", ...(when === "onPress" ? { act: [{ press: "#pick" }] } : {}) }), when).rejects.toThrow(HANGS);
        // Said once: there is no use in asking the same page on five more screens.
        expect((await tryPage(w)).map((x) => `${x.level}: ${x.what}`), when).toEqual([`stop: ${HANGS} [phone 390x844]`]);
      }
    } finally {
      PATIENCE.ms = usual;
    }
    expect((await film(await work("it"), { screen: "phone", at: [0] })).notes).toHaveLength(1);
  });
});

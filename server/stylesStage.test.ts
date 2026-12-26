/** The stage of the styles in a real browser: every one of them is drawn to its end in Hebrew and in Italian, with words as long as are allowed, and none of them hangs over the edge. */
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { STYLE, STYLES, isSign, type StyleKey } from "../shared/styles";
import { coloursOf, looksOf } from "./modules/styles/colours";
import { styleStills, type Pic, type StyleFilm } from "./modules/styles/film";
import { hasBrowser } from "./tests/atelierPage";

const WORDS = { he: "אנחנו פותחים בשבע בבוקר ומחכים לכם עם קפה חם ולחם שיצא עכשיו מהתנור ועוד משהו קטן", it: "Apriamo alle sette del mattino e ti aspettiamo con il pane appena uscito dal forno e altro" };
/** As many whole words as fit into the length. */
const fill = (l: "he" | "it", most: number) => WORDS[l].split(" ").reduce((a, w) => ((a ? `${a} ${w}` : w).length <= most ? (a ? `${a} ${w}` : w) : a), "") || WORDS[l].slice(0, most);
const pic = async (cut: boolean): Promise<Pic> => {
  const b = await sharp({ create: { width: 600, height: 800, channels: 4, background: cut ? "#0000" : "#806040" } }).composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect x="40" y="40" width="520" height="720" rx="200" fill="#c84"/></svg>') }]).png().toBuffer();
  return { src: `data:image/png;base64,${b.toString("base64")}`, w: 600, h: 800, cut };
};
const film = async (style: StyleKey, locale: "he" | "it"): Promise<StyleFilm> => ({
  style, locale, name: locale === "he" ? "המאפייה של נורית" : "Panificio Aurora", contact: "052-555-0143", logo: null, colours: coloursOf(style, null, locale === "he" ? 0 : looksOf(style, null) - 1),
  words: Object.fromEntries(Object.entries(STYLE[style].fields).map(([k, f]) => [k, isSign(f) ? "coffee" : fill(locale, f.most)])),
  pics: await Promise.all(Array.from({ length: locale === "he" ? STYLE[style].pics[1] : STYLE[style].pics[0] }, () => pic(!!STYLE[style].cut && locale === "he"))),
});

describe.skipIf(!hasBrowser)("every style", () => {
  it.each(STYLES)("%s", { timeout: 90_000 }, async (style) => {
    for (const l of ["he", "it"] as const) {
      const f = await film(style, l), r = await styleStills(f, [0.4, 0.98], 0.2);
      // Whoever stays three seconds knows what this is: it is there in the very first picture.
      const [[first], [without]] = await Promise.all([f, { ...f, words: { ...f.words, who: "" } }].map(async (x) => (await styleStills(x, [0], 0.2)).images));
      expect(first.equals(without), `${l}: the first picture does not say what this is`).toBe(false);
      expect(r.spilled, l).toEqual([]);
      expect(r.seconds, l).toBeGreaterThan(6);
      expect(r.seconds, l).toBeLessThan(24);
      const { channels } = await sharp(r.images[1]).stats();
      expect(Math.max(...channels.map((c) => c.stdev)), `${l}: an empty picture at the end`).toBeGreaterThan(5);
    }
  });
});

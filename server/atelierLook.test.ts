/** The designer's eyes: the page as a visitor sees it, what a press does, and what a shared link shows. */
import { chromium } from "playwright-core";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { cover, film, tryPage } from "./modules/atelier/browser";
import { KIT_JS } from "./modules/atelier/kit";
import { assemble } from "./modules/atelier/page";
import { hasBrowser, work } from "./tests/atelierPage";

describe.skipIf(!hasBrowser)("looking at a page", () => {
  it("the designer sees the page as a visitor does, and what a press does; in Italy the line about AI stands beside the first such picture", { timeout: 90_000 }, async () => {
    const w = await work("it");
    const [phone, pressed, card] = [await film(w, { screen: "phone" }), await film(w, { screen: "phone", at: ["#pick"], act: [{ press: "#pick" }] }), await cover(w)];
    expect(phone.sheets.length).toBeGreaterThan(0);
    expect(phone.notes[0]).toMatch(/^390x844\. The page is \d/);
    expect(pressed.sheets).toHaveLength(1);
    expect(await sharp(card).metadata()).toMatchObject({ width: 1200, height: 630, format: "jpeg" });
    // A quick movement is caught in its middle when asked for: the page is red for 300 ms after the press.
    const quick = await work("it", { second: '<button type="button" class="snap">Scatta</button>', css: ".red *{visibility:hidden}.red,.red body{background:#e00!important}", js: 'const all = document.documentElement; $(".snap").onclick = () => { all.classList.add("red"); setTimeout(() => all.classList.remove("red"), 300); };' });
    const red = async (wait?: number) => {
      const s = await film(quick, { screen: "phone", at: [0], close: true, act: [{ press: ".snap", wait }] });
      expect(s.notes.join()).not.toContain("did not work");
      const [r, g] = (await sharp(s.sheets[1]).stats()).channels;
      return r.mean > 200 && g.mean < 20;
    };
    expect([await red(60), await red()]).toEqual([true, false]);
    // And it can go on from there: the page is red at its end only when the button was pressed before.
    const down = await work("it", { css: ".red *{visibility:hidden}.red,.red body{background:#e00!important}", js: 'addEventListener("scroll", () => document.documentElement.classList.toggle("red", scrollY > innerHeight * 0.8 && $("#pick").getAttribute("aria-pressed") === "true"));' });
    const end = await film(down, { screen: "phone", at: [0], act: [{ press: "#pick" }, { go: 1 }] });
    const { width = 0, height = 0 } = await sharp(end.sheets[0]).metadata(); // three side by side: the last one
    const last = { left: Math.round(width * 0.74), top: Math.round(height * 0.3), width: Math.round(width * 0.18), height: Math.round(height * 0.3) };
    expect(end.notes.join()).not.toContain("did not work");
    const third = await sharp(await sharp(end.sheets[0]).extract(last).toBuffer()).stats(); // stats() alone would measure the whole sheet
    expect([third.channels[0].mean > 200, third.channels[1].mean < 20]).toEqual([true, true]);
    expect((await tryPage(w)).map((x) => `${x.level}: ${x.what}`)).toEqual([]);
  });

  it("inside a frame a picture parked off the screen still comes; a scene glides after the thumb, and one that is out of sight is at its end at once", { timeout: 60_000 }, async () => {
    const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
    try {
      const p = await b.newPage({ viewport: { width: 390, height: 800 }, reducedMotion: "reduce" });
      const page = `<body style="margin:0"><div style="position:fixed;transform:translateX(-4000px)"><img id="bus" loading="lazy" src="https://pictures.test/bus.svg"></div><section id="s" style="height:300vh"></section><div style="height:300vh"></div><script>${KIT_JS}</script></body>`;
      await p.route("https://pictures.test/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>' }));
      await p.route("https://frame.test/", (r) => r.fulfill({ contentType: "text/html", body: page }));
      await p.setContent('<iframe src="https://frame.test/" sandbox="allow-scripts" style="width:390px;height:800px"></iframe>');
      const f = await (await p.waitForSelector("iframe")).contentFrame();
      await f!.waitForFunction("document.querySelector('#bus').naturalWidth === 40", null, { timeout: 8000 });
      const soft = (await f!.evaluate(`new Promise((ok) => { const v = [], to = kit.soften((x) => { v.push(x); if (x === 1) ok(v); }, 200); to(0); to(1); })`)) as number[];
      expect([soft[0], soft.at(-1), soft.some((x) => x > 0.05 && x < 0.95)]).toEqual([0, 1, true]);
      expect(await f!.evaluate("new Promise((ok) => { const v = [], to = kit.soften((x) => v.push(x), 200); to(0); to(1, true); requestAnimationFrame(() => requestAnimationFrame(() => ok(v))); })")).toEqual([0, 1]);
      const still = await b.newPage({ viewport: { width: 390, height: 800 }, reducedMotion: "reduce" });
      await still.route("https://frame.test/", (r) => r.fulfill({ contentType: "text/html", body: page }));
      await still.goto("https://frame.test/");
      const glide = (await still.evaluate(`new Promise((ok) => { const v = []; kit.pin("#s", (x) => v.push(x)); setTimeout(() => { scrollTo(0, 800); setTimeout(() => { const near = v.slice(); v.length = 0; scrollTo(0, 3200); setTimeout(() => ok([near, v]), 300); }, 900); }, 100); })`)) as number[][];
      expect(glide[0].length).toBeGreaterThan(4); expect(glide[0].at(-1)).toBeCloseTo(0.5, 2); expect(glide[1]).toEqual([1]);
    } finally { await b.close(); }
  });

  it("a phone that asks for less movement gets all of it, whatever the page itself asks about that", { timeout: 60_000 }, async () => {
    const w = await work("it", {
      second: '<p class="box">Subito</p>',
      css: ".box{width:100px;transition:width .5s linear}.box.on{width:200px}@media (prefers-reduced-motion: reduce){.box{transition:none}}@media (prefers-reduced-motion:no-preference){.box{color:#010203}}",
      js: `window.asked = [matchMedia("(prefers-reduced-motion: reduce)").matches, matchMedia('(prefers-reduced-motion)').matches, matchMedia("(prefers-reduced-motion: no-preference)").matches];`,
    });
    const html = assemble(w.files, w.facts, w.pictures, { img: () => "data:," }, { letters: "" });
    expect(html).not.toContain("prefers-reduced-motion");
    const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
    try {
      const p = await b.newPage({ viewport: { width: 390, height: 800 }, reducedMotion: "reduce" });
      expect(await p.evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches')).toBe(true); // the phone does ask
      await p.setContent(html);
      expect(await p.evaluate("window.asked")).toEqual([false, false, true]);
      const seen = (await p.evaluate(`new Promise((ok) => { const e = $(".box"), v = []; e.classList.add("on"); const go = () => { v.push(e.offsetWidth); v.length < 60 && v.at(-1) < 200 ? requestAnimationFrame(go) : ok([getComputedStyle(e).color, ...v]); }; requestAnimationFrame(go); })`)) as (string | number)[];
      expect(seen[0]).toBe("rgb(1, 2, 3)");
      expect(seen.slice(1).some((x) => Number(x) > 110 && Number(x) < 190)).toBe(true);
      const ran = (await p.evaluate("new Promise((ok) => { const v = []; kit.run(300, (k) => v.push(k)).then(() => ok(v)); })")) as number[];
      expect([ran.length > 3, ran.at(-1)]).toEqual([true, 1]);
    } finally { await b.close(); }
  });
});

/**
 * What the browser itself finds on a page our designer built: a small page that works, on every screen, gives nothing
 * to settle; the same page with known faults gives each of them, by its name. And the scissors that take a subject off
 * its backdrop. (What the designer sees of a page: atelierLook.test.ts.)
 */
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { tryPage } from "./modules/atelier/browser";
import { cutOut } from "./modules/atelier/cutOut";
import { madeWithAi } from "./modules/atelier/tools";
import { hasBrowser, work } from "./tests/atelierPage";

const said = (f: Awaited<ReturnType<typeof tryPage>>) => f.map((x) => `${x.level}: ${x.what}`);

describe.skipIf(!hasBrowser)("trying a page in a browser", () => {
  it("a page that works has nothing to settle, on eight screens; in Hebrew the line about AI may stand at the bottom", { timeout: 90_000 }, async () => {
    const plain = await work("he", {
      first: '<img src="{{img:bench}}" alt="">', foot: '<p class="way"><a href="{{tel}}">דפנה</a>, מאחורי הבית עם הגג האדום שבסוף הסמטה.</p><small>{{ai}}</small>',
      // A sentence that goes on under the link it begins with: no word lies on a word.
      // At the last step but one the small links are behind the bar; only at the very end do they stand free above it.
      css: `.way{width:160px}main{display:flex;flex-direction:column;min-height:calc(220svh + 45px)}footer{margin-top:auto}.bar{position:fixed;inset:auto 0 0;height:84px;background:#141414;color:#fff;display:flex;align-items:center}.bar .wa{position:static;background:none}`,
      wa: '<nav class="bar"><a class="wa" href="{{wa:היי דפנה, האופניים צריכים טיפול}}">{{whatsapp}} WhatsApp</a></nav>',
    });
    expect(said(await tryPage(plain))).toEqual([]);
  });

  it("nor has one that does clever things right", { timeout: 90_000 }, async () => {
    const clever = await work("it", {
      second: `<div class="stage"><p class="floor">Quando esco è asciutto.</p><div class="cloth"><img src="{{img:bench}}" alt=""><p>Prima metto il telo.</p></div></div>
<p class="grows">Subito, dal primo giorno.</p><p class="year">1961</p>
<div class="steps"><div class="step on"><button type="button">Di mattina</button></div><div class="step"><button type="button">Sabato</button><a href="{{tel}}">Chiama Dora</a></div></div>
<p class="wide">Biciclette</p><div class="tilt"><p class="slant"><span>Biciclette</span></p></div><p class="tel">351 555 0199</p><button type="button" class="drag">Tira</button><div class="dot" aria-hidden="true"><button type="button" tabindex="-1"></button></div><p class="said"></p>`,
      css: `.tilt{transform:rotate(-7deg) scale(.8);overflow:hidden}.stage{position:relative;height:60svh;overflow:hidden}.floor{font-size:24px;padding-top:60px}.cloth{position:absolute;inset:0;pointer-events:none}.cloth img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.cloth p{position:relative;font-size:24px;padding-top:60px;color:#fff}
.grows{font-size:20px;transform-origin:0 50%}.year{font-family:"Anton";font-size:min(48vw,56svh);line-height:.9;margin:20px 0;overflow:hidden}.tel{font-size:min(17vw,30svh);line-height:1;width:min-content}.steps{display:grid}.step{grid-area:1/1;visibility:hidden}.step.on{visibility:visible}.dot button{width:20px;height:20px}.said{margin-bottom:60svh}`,
      js: `const cloth = $(".cloth"), grows = $(".grows"), sentence = $(".said");
const say = () => { sentence.innerHTML = "Ciao Dora, ti porto la bici sabato mattina.".split(" ").map((w) => "<span>" + w + "</span>").join(" "); };
let again = false;
const go = () => {
  const h = innerHeight, top = $(".stage").getBoundingClientRect().top;
  // The cloth leaves the floor on the way down; the words grow out of nothing; the sentence is put together anew once it is out of sight.
  cloth.style.transform = "translateX(" + (top < h * 0.35 ? 110 : 0) + "%)";
  grows.style.transform = "scale(" + Math.min(1, Math.max(0.1, (h * 0.95 - grows.getBoundingClientRect().top) / (h * 0.3))) + ")";
  if (sentence.getBoundingClientRect().bottom < 0 && !again) { again = true; say(); }
};
say(); addEventListener("scroll", go); go();
kit.fit(".slant"); kit.letters.then(() => { const share = $(".slant span").offsetWidth / $(".slant").clientWidth; if (Math.abs(share - 1) > .02) throw new Error("kit.fit, turned: " + share.toFixed(2)); });
kit.fit(".wide", { wide: .9 }); let pulled = 0; kit.hand(".drag", { down: () => pulled++, up: () => ($(".drag").textContent = "Tirato " + pulled) }); $(".drag").onclick = () => $(".drag").classList.toggle("on");
kit.letters.then(() => { const w = $(".wide"), r = document.createRange(); r.selectNodeContents(w); const share = r.getBoundingClientRect().width / w.clientWidth; if (Math.abs(share - .9) > .03) throw new Error("kit.fit: " + share.toFixed(2)); });
$(".dot button").onclick = () => $(".dot").classList.toggle("lit");
$$(".step button").forEach((b) => (b.onclick = () => $$(".step").forEach((x) => x.classList.toggle("on"))));`,
    });
    expect(said(await tryPage(clever))).toEqual([]);
  });

  it("whatever a visitor would stumble on is found", { timeout: 90_000 }, async () => {
    const f = said(
      await tryPage(
        await work("it", {
          // Pictures made with AI, and the words that say so only at the very bottom.
          first: '<img src="{{img:bench}}" alt=""><p class="long">Unaparolalunghissimachenonstadentroloschermo</p>',
          foot: '<small>{{ai}}</small><div class="row"><i class="tail"></i></div>',
          second: `<button type="button">Fermo</button><p class="pale">Quasi invisibile</p><p class="tiny">Piccolissimo</p><div class="on"><p>Una riga sopra</p><p>Un'altra riga sotto</p></div><div class="under"><a href="{{tel}}">Chiama Dora</a><b></b></div><div class="under"><p>Sempre coperta</p><b></b></div><p class="mark">Una frase intera<span>.</span></p><p class="torn">da 180 €</p><p class="late">Arrivo dopo, con tutto quello che serve sapere dei prezzi e degli orari.</p>`,
          css: `.tail{display:block;width:130vw;height:6px;background:#111}.long{font-size:60px;white-space:nowrap;overflow:hidden}.pale{color:#d8d8d8}.tiny{font-size:9px}.late{opacity:0}.mark span{display:block}.torn{font-size:40px;width:70px}.on{position:relative;height:30px}.on p{position:absolute;top:0;inset-inline-start:0}.under{position:relative;height:50px}.under a{display:block;padding:12px 0}.under b{position:absolute;inset:0;background:#eee}.plan svg{width:100%;height:auto}`,
          js: `setTimeout(() => { throw new Error("rotto"); }, 50);`,
          wa: '<p style="padding:20px"><a href="{{wa:Ciao Dora}}">WhatsApp</a></p><p class="plan"><a href="{{wa:Ciao Dora, quando?}}">Scrivi per sabato {{whatsapp}}</a></p>',
        })
      )
    );
    const has = (level: string, re: RegExp) => expect(f.filter((x) => x.startsWith(level) && re.test(x)), `${level} ${re}\n${f.join("\n")}`).not.toEqual([]);
    has("stop", /no way to write to the business on the first screen/);
    has("stop", /a picture made with AI is seen before the words that say so/);
    has("stop", /an error in your code: rotto/);
    has("stop", /"Chiama Dora" can never be pressed/);
    has("stop", /"Quasi invisibile" is hard to read/);
    has("fix", /"Sempre coperta" always has something lying over it/);
    has("fix", /"Unaparolalunghissima[^"]*" is never seen whole/);
    has("fix", /"Piccolissimo" is too small/);
    has("fix", /wider than the screen: i\.tail sticks out/);
    has("fix", /"." stands alone on a line of its own/);
    has("fix", /"180 €" is broken over two lines/);
    has("fix", /never seen on the way down: "Arrivo dopo,/);
    has("fix", /words lie on words: "Una riga sopra" and "Un'altra riga sotto"/);
    has("fix", /nothing happens when "Fermo" is pressed/);
    has("fix", /"WhatsApp" opens WhatsApp and does not carry its mark/);
    has("fix", /the WhatsApp mark in "Scrivi per sabato" is \d{3,4}px wide beside letters of 18px/);
    // Each once, with the screens it was seen on, not once for every screen.
    expect(f.filter((x) => /Piccolissimo/.test(x))).toHaveLength(1);
  });

  it("letters filled by a picture end where their box ends: a price without half of its first digit is found, one that fits is not", { timeout: 60_000 }, async () => {
    const page = (wide: string, more = "") => work("it", { second: `<p class="paint">Sostituzione</p>${more}`, css: `.paint{width:${wide};font:900 40px/0.8 Rubik;white-space:nowrap;background:linear-gradient(#123,#234);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent}.turned{transform:rotate(-6deg) scaleY(1.3)}` });
    const cut = said(await tryPage(await page("220px"), /^phone 390/));
    expect(cut).toEqual([expect.stringMatching(/^fix: "Sostituzione" is never seen whole: its letters are filled by a background/)]);
    expect(said(await tryPage(await page("max-content", '<p class="paint turned">Perdita</p>'), /^phone 390/))).toEqual([]);
  });

  it("letters that code draws on a canvas are as large as their element, however wide the unseen words under them; an outline is what it is", { timeout: 60_000 }, async () => {
    const page = (more: string) => work("it", { second: '<div class="cut"><p class="ink">Sostituzione</p></div>', css: `.cut{overflow:clip}.ink{width:100%;height:60px;font:900 64px/60px Rubik;white-space:nowrap;color:#111;-webkit-text-fill-color:transparent;${more}}` });
    expect(said(await tryPage(await page(""), /^phone 390/))).toEqual([]);
    expect(said(await tryPage(await page("-webkit-text-stroke:2px #111"), /^phone 390/)).join()).toMatch(/"Sostituzione" is never seen whole/);
  });

  it("one word of a sentence that has the colour of what is behind it, and a headline cut by the bottom of the window", { timeout: 60_000 }, async () => {
    const page = (ink: string, high: string) =>
      work("it", {
        first: `<p class="huge" style="top:${high}">Subito</p>`,
        second: '<p class="half">Sempre buio pesto qui sotto</p>',
        css: `.huge{font:900 60px/1 Rubik;position:absolute;right:20px;margin:0}.half{font:700 20px/1.6 Rubik;white-space:nowrap;display:inline-block;color:${ink};background:linear-gradient(90deg,#111 0 24%,#f4d35e 24%)}`,
      });
    const f = said(await tryPage(await page("#111", "calc(100svh - 34px)"), /^phone 390/));
    expect(f).toEqual([
      expect.stringMatching(/^fix: "Subito" is cut by the bottom of the window before anyone scrolls/),
      expect.stringMatching(/^fix: "Sempre" is hard to read where it stands in "Sempre buio pesto qui sotto"/),
    ]);
    expect(said(await tryPage(await page("#c23b22", "40svh"), /^phone 390/))).toEqual([]);
  });

  it("the first screen ends where the bar at the bottom begins: a word behind the bar is the next screen, one the bar cuts in two is a fault", { timeout: 60_000 }, async () => {
    const page = (high: string) =>
      work("he", {
        first: `<p class="huge" style="top:${high}">מיד</p>`,
        css: `.huge{font:900 60px/1 Rubik;position:absolute;right:20px;margin:0}main{padding-bottom:84px}.bar{position:fixed;inset:auto 0 0;height:84px;background:#141414;color:#fff;display:flex;align-items:center}.bar .wa{position:static;background:none}`,
        wa: '<nav class="bar"><a class="wa" href="{{wa:היי דפנה, האופניים צריכים טיפול}}">{{whatsapp}} WhatsApp</a></nav>',
      });
    expect(said(await tryPage(await page("calc(100svh - 76px)"), /^phone 390/))).toEqual([]);
    expect(said(await tryPage(await page("calc(100svh - 116px)"), /^phone 390/))).toEqual([expect.stringMatching(/^fix: "מיד" is cut by the bottom of the window before anyone scrolls/)]);
  });

  it("words that stand free between two photographs are looked at there: under a panel that stays on top they are not covered, and pale ones are found", { timeout: 60_000 }, async () => {
    const page = (ink: string) =>
      work("he", {
        second: `<div class="tour"><div class="panel"></div>${["אחת", "שתיים", "שלוש", "ארבע", "חמש", "שש"].map((n) => `<p class="row">שורה ${n} מתוך שש</p>`).join("")}</div>`,
        css: `.panel{position:sticky;top:0;z-index:2;height:54svh;background:#1b3be0}.row{min-height:46svh;display:flex;align-items:center;font-size:24px;color:${ink}}`,
      });
    expect(said(await tryPage(await page("#141414"), /^phone 390/))).toEqual([]);
    const pale = said(await tryPage(await page("#d8d8d8"), /^phone 390/));
    expect(pale.filter((x) => /is hard to read/.test(x)), pale.join("\n")).toHaveLength(6);
  });

  it("two words that a line break held apart, where it is switched off; a space beside it, a break that works and letters set one by one are left alone", { timeout: 60_000 }, async () => {
    const page = (words: string) => work("it", { second: `<p class="way">${words}</p>`, css: ".way{font-size:18px}.way .off{display:none}.way i{font-style:normal}" });
    expect(said(await tryPage(await page('La prima lezione<br class="off">si fa nel piazzale.'), /^phone 390/))).toEqual([expect.stringMatching(/^fix: "lezionesi" is two words without a space/)]);
    expect(said(await tryPage(await page('La prima lezione <br class="off">si fa<br class="off"> nel<br>piazzale. <i>V</i><i>i</i><i>a</i><br><b>libera</b>'), /^phone 390/))).toEqual([]);
  });

  it("words that stand free only for a moment, and scrolling under which nothing happens; what stands for half a screen is left alone", { timeout: 60_000 }, async () => {
    const scene = (moments: string) =>
      work("it", {
        second: '<div class="tall"><div class="pin"><p class="a">Una frase che passa in un attimo</p><p class="b">Questa invece resta a lungo</p><p class="c">E poi si riparte da qui</p></div></div>',
        css: ".tall{height:460svh}.pin{position:sticky;top:0;height:100svh;overflow:hidden}.pin p{position:absolute;top:30svh;visibility:hidden}.pin .in{visibility:visible}",
        js: `const at = ${moments}; const go = () => { const far = -$(".tall").getBoundingClientRect().top / innerHeight; for (const k in at) $("." + k).classList.toggle("in", far >= at[k][0] && far < at[k][1]); }; addEventListener("scroll", go); go();`,
      });
    const f = said(await tryPage(await scene("{ a: [0.5, 0.7], b: [0.9, 2.8], c: [2.8, 9] }"), /^phone 390/));
    expect(f).toEqual([
      expect.stringMatching(/^fix: "Una frase che passa in un attimo" can be read only for a moment: it stands whole and free for about (15|20|25)% of a screen/),
      expect.stringMatching(/^fix: nothing on the screen changes for about 1\.[2-8] screens of scrolling, from [\d.]+ screens down/),
    ]);
    expect(said(await tryPage(await scene("{ a: [0.3, 1.1], b: [1.1, 2], c: [2, 9] }"), /^phone 390/))).toEqual([]);
  });
});

describe("taking a subject off its backdrop", () => {
  const drawn = (ground: string, inside: string, w = 900, h = 600) => sharp({ create: { width: w, height: h, channels: 3, background: ground } }).composite([{ input: Buffer.from(`<svg width="${w}" height="${h}">${inside}</svg>`) }]).png().toBuffer();

  it("the subject stays whole and in its own colour, and nothing of the backdrop stays around it", async () => {
    const c = await cutOut(await drawn("#F2401F", '<ellipse cx="450" cy="300" rx="200" ry="180" fill="#1d2b64"/><circle cx="450" cy="300" r="40" fill="#F2401F"/>'), 1400, madeWithAi("drawn"));
    if (!c.ok) throw new Error(c.why);
    expect(c.w / c.h).toBeCloseTo(400 / 360, 1);
    const { data, info } = await sharp(c.webp).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => [...data.subarray((Math.round(y * (info.height - 1)) * info.width + Math.round(x * (info.width - 1))) * 4).subarray(0, 4)];
    expect(at(0.01, 0.01)[3]).toBe(0);
    expect(at(0.5, 0.5)[3]).toBe(255); // a hole no edge leads to belongs to the subject
    const [r, g, b, a] = at(0.25, 0.5);
    expect(a).toBe(255);
    expect(Math.hypot(r - 0x1d, g - 0x2b, b - 0x64)).toBeLessThan(12);
    // Along the rim, no red one could see.
    let rim = 0, red = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200 && Math.hypot((i / 4) % info.width - info.width / 2, Math.floor(i / 4 / info.width) - info.height / 2) > 120) (rim++, data[i] > 110 && red++);
    expect(red / rim).toBeLessThan(0.002);
    expect((await sharp(c.webp).metadata()).xmp?.toString()).toContain("trainedAlgorithmicMedia");
  });

  it("where it cannot be done it says why, and gives nothing", async () => {
    expect(await cutOut(await drawn("#8a8a88", '<circle cx="450" cy="300" r="150" fill="#1d2b64"/>'))).toEqual({ ok: false, why: expect.stringContaining("too grey") });
    expect(await cutOut(await drawn("#F2401F", '<rect x="0" y="0" width="500" height="600" fill="#1d2b64"/>'))).toEqual({ ok: false, why: expect.stringContaining("something other than one flat colour") });
    expect(await cutOut(await drawn("#F2401F", ""))).toEqual({ ok: false, why: expect.stringContaining("nothing stands out") });
    const low = await cutOut(await drawn("#F2401F", '<rect x="300" y="250" width="300" height="350" fill="#1d2b64"/>'));
    expect(low).toMatchObject({ ok: true, notes: [expect.stringContaining("cut by the bottom")] });
    // Only the end of its shadow reaches the edge: the subject itself is whole.
    const whole = await cutOut(await drawn("#F2401F", '<rect x="300" y="380" width="300" height="220" fill="#000" fill-opacity=".22"/><rect x="300" y="150" width="300" height="260" fill="#1d2b64"/>'));
    expect(whole).toMatchObject({ ok: true, notes: [] });
  });
});

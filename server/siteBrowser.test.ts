/**
 * The part of the delivery check that opens the page: a small page that is right in everything, and the same page with
 * known faults. Each fault must be found, by its own name, and the right page must give none.
 */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium } from "playwright-core";
import { inspectPage } from "./modules/siteBrowser";

const hasBrowser = !!process.env.CHROMIUM_PATH || fs.existsSync(chromium.executablePath());

/** A page as ours are: a heading, a main way in, a ready message to choose and change, and a button that opens something. */
type Parts = { head?: string; first?: string; body?: string; script?: string; message?: string; dir?: string; phone?: string };
const PHONE = "972525550143";
const page = (p: Parts) => `<!doctype html><html lang="he" dir="${p.dir ?? "rtl"}"><head><meta charset="utf-8"><link rel="icon" href="data:,"><meta name="viewport" content="width=device-width,initial-scale=1"><title>x</title>
<style>body{margin:0;font:18px/1.6 sans-serif;color:#111;background:#fff}main{padding:16px}a.b,button{display:inline-flex;min-height:44px;align-items:center;padding:0 16px;font-size:18px;color:#111;background:#ddd;border:0}input,textarea{display:block;min-height:44px;font-size:18px}</style>${p.head ?? ""}</head>
<body><main><h1>מספרה לכלבים</h1><p>עד הבית, ברחובות.</p>
${p.first ?? `<a class="b" data-way href="https://wa.me/${PHONE}?text=${encodeURIComponent("היי, אשמח לתור")}" target="_blank" rel="noopener">לקבוע תור</a>`}
${p.body ?? ""}
<p><a href="tel:052-555-0143" class="b">052-555-0143</a></p>
<button id="more" type="button" aria-expanded="false">עוד פרטים</button><p id="extra" hidden>שואלים, עונים.</p>
<div data-composer><fieldset><legend>על מה?</legend><button type="button">תספורת</button><button type="button">רחצה</button><button type="button">משהו אחר</button></fieldset>
<label>איך קוראים לכלב?<input></label><label>ההודעה<textarea rows="3" cols="30"></textarea></label><a class="b" data-way target="_blank" rel="noopener" href="#">לשלוח בוואטסאפ</a></div>
<a class="b" href="/inner">שאלות נפוצות</a>
</main><script>
const q=(s)=>document.querySelector(s), box=q("[data-composer]"), area=box.querySelector("textarea"), send=box.querySelector("a[data-way]"), dog=box.querySelector("input");let about="תספורת";
const link=()=>send.href="https://wa.me/${p.phone ?? PHONE}?text="+encodeURIComponent(area.value);
const write=()=>{area.value=(about?"היי, אשמח לתור: "+about:"היי, יש לי שאלה")+(dog.value?". הכלב הוא "+dog.value:"");link()};
box.querySelectorAll("fieldset button").forEach((b,i)=>b.onclick=()=>{about=i<2?b.textContent:"";write()});dog.oninput=write;area.oninput=link;write();
${p.message ?? ""}
q("#more").onclick=()=>{q("#extra").hidden=!q("#extra").hidden};
${p.script ?? ""}
</script></body></html>`;

const PAGES: Record<string, string> = {
  good: page({}),
  // Everything that can be seen without pressing anything, each in its own place.
  seen: page({
    dir: "ltr",
    body: `<h1>כותרת שנייה</h1><button type="button" onclick="document.title+='x'"></button><a href="#nowhere" class="b">לשום מקום</a><a href="#" class="b">ריק</a>
      <p style="font-size:9px">אותיות זעירות</p><p style="color:#ccc">חיוור מאוד</p><p style="opacity:0">לא רואים אותי</p><p style="width:80px;overflow:hidden;white-space:nowrap">משפט ארוך שנחתך באמצע שלו</p>
      <div style="position:relative;height:30px"><p style="position:absolute;left:0;width:1500px;white-space:nowrap;margin:0;text-align:right">רחב מהמסך</p></div>
      <img src="/missing.png" alt="תמונה" width="50" height="50"><p><a href="tel:054-999-8877" class="b">054-999-8877</a> <a href="mailto:someone@else.com" class="b">דואר</a></p>
      <a href="/inner" style="display:block;font-size:14px;line-height:16px;height:16px;width:60px">קטן</a>`,
  }),
  // What only pressing can tell.
  pressed: page({
    first: `<div style="position:relative;display:inline-block"><a class="b" data-way href="https://wa.me/${PHONE}?text=hi" target="_blank" rel="noopener">לקבוע תור</a><div style="position:absolute;inset:0"></div></div>`,
    body: `<button type="button">כפתור שלא עושה כלום</button><p style="height:1px"></p>`,
    message: `box.querySelectorAll("fieldset button")[1].onclick=()=>{about="רחצה";write();send.href=send.href.replace("%D7%A8","%D7%A9")};`,
    script: `fetch("/broken").catch(()=>{});setTimeout(()=>{throw new Error("נשבר")},10);`,
  }),
  wrong: page({ phone: "972549998877" }),
  late: page({ first: `<div style="height:1400px"></div><a class="b" data-way href="https://wa.me/${PHONE}?text=hi" target="_blank" rel="noopener">לקבוע תור</a>` }),
  empty: "<!doctype html><title>x</title><p>x</p>",
};

describe.skipIf(!hasBrowser)("the browser part of the delivery check", () => {
  let server: http.Server;
  let base = "";
  const asked: { path: string; pass: string }[] = [];
  beforeAll(async () => {
    server = http
      .createServer((req, res) => {
        const path = (req.url ?? "").slice(1).split("?")[0];
        asked.push({ path, pass: String(req.headers["x-pass"] ?? "") });
        if (path === "inner") return void res.setHeader("content-type", "text/html").end("<!doctype html><link rel=icon href='data:,'><h1>שאלות נפוצות</h1><p>כן.</p>");
        const body = PAGES[path];
        res.writeHead(body ? 200 : path === "broken" ? 500 : 404, { "content-type": "text/html" }).end(body ?? "");
      })
      .listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  });
  afterAll(() => server.close());
  const run = async (name: string, shots = false) => {
    const r = await inspectPage(base + name, { phone: "052-555-0143", email: "me@shop.co.il", locale: "he", headers: { "x-pass": "p1" } }, { shots });
    return { ...r, list: r.faults.map((f) => `${f.at === "phone" ? "p" : "d"} ${f.key}${f.wayIn ? "!" : ""}${f.what ? `: ${f.what}` : ""}`) };
  };

  it("a page that is right gives nothing, its buttons are really pressed, and nobody outside is contacted", async () => {
    const r = await run("good", true);
    expect(r.list).toEqual([]);
    // Two screens, each: the opening text, three choices, an answer, and the visitor's own words.
    expect(r.messages).toBe(12);
    expect(r.controls).toBeGreaterThan(15);
    expect(r.pages).toBe(1);
    expect([...new Set(r.outside.map((u) => u.split("?")[0]))]).toEqual([`https://wa.me/${PHONE}`]);
    expect(r.shots.map((x) => x.at)).toEqual(["phone", "desktop"]);
    expect(asked.filter((a) => a.path === "good").every((a) => a.pass === "p1")).toBe(true);
  }, 30_000);

  it("finds what can be seen: missing, cut, pale, tiny, nameless, and links to nowhere or to someone else", async () => {
    const { list } = await run("seen");
    for (const f of [
      "p heading: 2", "p heading: ltr", "p unnamed: button", "p badLink: לשום מקום", "p badLink: ריק", "p small: אותיות זעירות", "p pale: חיוור מאוד", "p hidden: לא רואים אותי",
      "p cut: משפט ארוך שנחתך באמצע שלו", "p wide: רחב מהמסך", "p image: /missing.png", "p wrongContact!: 054-999-8877", "p wrongContact!: דואר", "p tiny: קטן",
    ])
      expect(list, f).toContain(f);
    // The same fault on both screens is told once, and what costs customers comes first.
    expect(list.filter((f) => f.startsWith("d "))).toEqual([]);
    expect(list.findIndex((f) => !f.includes("!"))).toBe(list.filter((f) => f.includes("!")).length);
    // And nothing that was right is blamed.
    expect(list.filter((f) => /לקבוע תור|052-555-0143|עוד פרטים|תספורת|שאלות נפוצות/.test(f))).toEqual([]);
  }, 30_000);

  it("finds what only pressing can tell: a covered button, one that does nothing, a message that is not the one shown", async () => {
    const quietly = await run("pressed");
    for (const f of ["p covered!: לקבוע תור", "p dead!: לקבוע תור", "p dead: כפתור שלא עושה כלום", "p message!: רחצה", "p request: 500 /broken", "p notOpen: נשבר"]) expect(quietly.list, f).toContain(f);
    expect(quietly.list.filter((f) => /עוד פרטים/.test(f))).toEqual([]);
  }, 40_000);

  it("a ready message to the wrong number; a first screen with no way in; a page that is not there", async () => {
    const [wrong, late, empty] = [await run("wrong"), await run("late"), await run("empty")];
    expect(wrong.list.length).toBeGreaterThan(0);
    expect(new Set(wrong.list.map((f) => f.split(":")[0].slice(2)))).toEqual(new Set(["wrongContact!"]));
    expect(late.list).toEqual(["p firstScreen"]);
    expect(empty.list.map((f) => f.split(":")[0])).toEqual(["p notOpen"]);
  }, 60_000);
});

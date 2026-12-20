const { chromium } = require("/home/user/Merhav/node_modules/playwright-core");
const fs = require("fs");
const ENGINE = fs.readFileSync(process.argv[2], "utf8");
const AXE = fs.readFileSync("/home/user/design-tools-lab/checks/node_modules/axe-core/axe.min.js", "utf8");
const OUT = process.argv[3];
const page = (lang, dir, label) => `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>t</title></head><body style="margin:0;background:#f2ebe0;color:#2b241d;font-family:sans-serif"><main><h1 style="padding:16px">${lang === "he" ? "מעבדת טלפונים" : "Laboratorio telefoni"}</h1><section style="padding:0 24px 64px"><div style="max-width:520px;margin:0 auto"><div id="fig" style="aspect-ratio:5/4;width:100%;--hairline-plate:#f2ebe0;--hairline-hi:#2b241d"></div><p style="text-align:center;font-size:12px;opacity:.75"><a href="https://github.com/lucasmarkes/hairline">Hairline</a> (MIT)</p></div></section></main><script type="module">import { phone } from "http://kit.local/engine.js"; window.fig = phone(document.getElementById("fig"), { label: ${JSON.stringify(label)}, intensity: 0.5 }); window.ready = true;</script></body></html>`;
(async () => {
  const b = await chromium.launch();
  const res = [];
  for (const [lang, dir, label] of [["he", "rtl", "איור קו של טלפון שנפתח לשכבותיו"], ["it", "ltr", "Illustrazione al tratto di un telefono che si apre nei suoi strati"]]) {
    for (const motion of ["reduce", "no-preference"]) {
      const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: motion });
      const p = await ctx.newPage();
      const errors = [];
      p.on("pageerror", (e) => errors.push(String(e)));
      p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      const external = [];
      await p.route("**/*", (r) => {
        const u = r.request().url();
        if (u === "http://kit.local/page.html") return r.fulfill({ contentType: "text/html; charset=utf-8", body: page(lang, dir, label) });
        if (u === "http://kit.local/engine.js") return r.fulfill({ contentType: "text/javascript", body: ENGINE });
        external.push(u); return r.abort();
      });
      await p.goto("http://kit.local/page.html");
      await p.waitForFunction(() => window.ready === true);
      await p.mouse.move(200, 300); await p.waitForTimeout(400);
      const m = await p.evaluate(() => ({ svg: !!document.querySelector("#fig svg"), role: document.querySelector("#fig [role=img], #fig[role=img]")?.getAttribute("aria-label") ?? document.querySelector("#fig")?.getAttribute("aria-label") ?? document.querySelector("#fig svg")?.getAttribute("aria-label"), hscroll: document.documentElement.scrollWidth > innerWidth, box: document.getElementById("fig").getBoundingClientRect().height }));
      await p.addScriptTag({ content: AXE });
      const axe = await p.evaluate(async () => (await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "best-practice"] })).violations.map((v) => `${v.id}(${v.nodes.length})`));
      if (motion === "reduce") await p.screenshot({ path: `${OUT}/hairline-${lang}-mobile.png` });
      res.push({ lang, dir, motion, ...m, axe, errors, external });
      await ctx.close();
    }
  }
  await b.close();
  console.log(JSON.stringify(res, null, 1));
})();

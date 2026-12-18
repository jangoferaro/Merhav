const { chromium, devices } = require("/opt/node22/lib/node_modules/playwright");
(async () => {
  const [base, email, out] = process.argv.slice(2);
  const b = await chromium.launch();
  for (const [name, opts] of [["mobile", devices["iPhone 13"]], ["desktop", { viewport: { width: 1366, height: 900 } }]]) {
    const ctx = await b.newContext({ ...opts, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const r = await p.request.post(base + "/api/auth/login", { data: { email, password: "tramonto-verde-42" } });
    console.log("login", r.status());
    const plan = await (await p.request.get(base + "/api/plan")).json();
    console.log(JSON.stringify(plan.agentsActive && { limit: plan.agentsActive.limit, active: plan.agentsActive.active, hold: plan.agentsActive.hold, wouldPause: plan.agentsActive.wouldPause.length }));
    await p.goto(base + "/plan", { waitUntil: "networkidle" });
    await p.waitForTimeout(1500);
    const txt = await p.locator("body").innerText();
    console.log(name, "hold card:", /ממשיכים לעבוד|continuano a lavorare/.test(txt), "overflow:", await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), "errors:", errors.length);
    await p.screenshot({ path: `${out}-${name}.png`, fullPage: false });
    const card = p.locator("text=/ממשיכים לעבוד|continuano a lavorare/").first();
    if (await card.count()) { await card.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}-${name}-card.png` }); }
    await ctx.close();
  }
  await b.close();
})();

const { chromium, devices } = require('/opt/node-tools/node_modules/playwright');
const fs = require('fs');
const [,, market, base, outDir] = process.argv;
const inst = JSON.parse(fs.readFileSync(`/tmp/claude-0/s/753500139127/scratchpad/qa/install-${market}.json`, 'utf8'));
(async () => {
  const browser = await chromium.launch();
  for (const [vp, opts] of [['mobile', { ...devices['iPhone 13'], deviceScaleFactor: 1 }], ['desktop', { viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 }]]) {
    const ctx = await browser.newContext({ ...opts, locale: market === 'he' ? 'he-IL' : 'it-IT' });
    await ctx.addCookies(inst.salon.cookie.split('; ').map((kv) => { const i = kv.indexOf('='); return { name: kv.slice(0, i), value: kv.slice(i + 1), domain: 'localhost', path: '/' }; }));
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(base + '/payments', { waitUntil: 'networkidle' });
    await page.locator('button.rounded-xl').first().click();
    await page.waitForTimeout(600);
    // over-balance: type 9999 and submit
    await page.locator('input[inputmode="decimal"]').last().fill('9999');
    await page.locator('input[inputmode="decimal"]').last().press('Tab');
    await page.locator('input[inputmode="decimal"]').last().locator('xpath=..').locator('button').last().click();
    await page.waitForTimeout(600);
    const text = await page.evaluate(() => document.querySelector('main')?.innerText || document.body.innerText);
    const f = `${outDir}/${market}-${vp}-payments-detail.png`;
    const card = page.locator('h1').first();
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: f, fullPage: false });
    console.log(f, Math.round(fs.statSync(f).size / 1024) + 'KB', errs, JSON.stringify(text.split('\n').filter((l) => /[a-z]{4,}/i.test(l) && !/@/.test(l)).slice(0, 12)));
    await ctx.close();
  }
  await browser.close();
})();

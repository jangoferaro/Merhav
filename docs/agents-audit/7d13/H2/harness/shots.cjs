// usage: node shots.cjs MARKET BASE TOKENS.json OUTDIR TAG — public booking pages at iPhone 13 and 1366 px, 1x.
// Checks: page direction, horizontal overflow, reading order of the time grid, what the page offers.
const { chromium, devices } = require('/opt/node-tools/node_modules/playwright');
const fs = require('fs');
const [, , market, base, tokFile, outDir, tag] = process.argv;
const tok = JSON.parse(fs.readFileSync(tokFile, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
const ymd = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
(async () => {
  const browser = await chromium.launch();
  const out = [];
  for (const [vp, opts] of [['mobile', { ...devices['iPhone 13'], deviceScaleFactor: 1 }], ['desktop', { viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 }]]) {
    for (const biz of ['bnb', 'agri', 'salon']) {
      const ctx = await browser.newContext({ ...opts, locale: market === 'he' ? 'he-IL' : 'it-IT', timezoneId: market === 'he' ? 'Asia/Jerusalem' : 'Europe/Rome' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
      page.on('response', (r) => { if (r.status() >= 500) errors.push('HTTP ' + r.status() + ' ' + r.url()); });
      await page.goto(`${base}/b/${tok[biz]}`, { waitUntil: 'networkidle', timeout: 60000 });
      await page.waitForTimeout(800);
      const info = await page.evaluate(() => {
        const dir = getComputedStyle(document.querySelector('main') || document.body).direction;
        const slots = [...document.querySelectorAll('[data-slots] button, .grid.grid-cols-4 button')].slice(0, 2).map((b) => b.getBoundingClientRect().left);
        return {
          dir,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          // In RTL the first (earliest) time should be the right-most one in its row.
          slotOrder: slots.length === 2 ? (slots[0] > slots[1] ? 'right-to-left' : 'left-to-right') : 'n/a',
          firstSlots: [...document.querySelectorAll('[data-slots] button, .grid.grid-cols-4 button')].slice(0, 4).map((b) => b.textContent),
          hasStayForm: !!document.querySelector('[data-stay-search]'),
          hasHourly: !!document.querySelector('[data-slots], .grid.grid-cols-4'), modes: [...document.querySelectorAll('[data-mode]')].map((b) => b.textContent),
          text: document.body.innerText.slice(0, 300),
        };
      });
      await page.screenshot({ path: `${outDir}/${market}-${vp}-${biz}-${tag}.png`, fullPage: true });
      const rec = { market, vp, biz, ...info, errors };
      if (info.hasStayForm) {
        await page.fill('[data-stay-in]', ymd(10));
        await page.fill('[data-stay-out]', ymd(12));
        await page.click('[data-stay-search]');
        await page.waitForTimeout(800);
        rec.units = await page.$$eval('[data-unit]', (els) => els.map((e) => e.getAttribute('data-unit')));
        if (biz === 'bnb') {
          await page.screenshot({ path: `${outDir}/${market}-${vp}-${biz}-${tag}-units.png`, fullPage: true });
          if (rec.units.length) {
            await page.click('[data-unit] button');
            await page.waitForTimeout(300);
            await page.fill('[data-guest-name]', market === 'he' ? 'דנה כהן' : 'Maria Rossi');
            await page.fill('[data-guest-phone]', market === 'he' ? '050-1234567' : '333 1234567');
            await page.click('[data-stay-submit]');
            await page.waitForTimeout(1000);
            rec.doneText = await page.evaluate(() => (document.querySelector('main h2')?.parentElement?.innerText ?? ''));
            await page.screenshot({ path: `${outDir}/${market}-${vp}-${biz}-${tag}-done.png`, fullPage: true });
          }
        }
      }
      if (info.modes.length) {
        await page.click('[data-mode="time"]');
        await page.waitForTimeout(800);
        rec.timeMode = await page.evaluate(() => {
          const b = [...document.querySelectorAll('[data-slots] button')];
          return { slots: b.slice(0, 4).map((x) => x.textContent), order: b.length > 1 ? (b[0].getBoundingClientRect().left > b[1].getBoundingClientRect().left ? 'right-to-left' : 'left-to-right') : 'n/a' };
        });
        await page.screenshot({ path: `${outDir}/${market}-${vp}-${biz}-${tag}-time.png`, fullPage: true });
      }
      out.push(rec);
      await ctx.close();
    }
  }
  await browser.close();
  fs.writeFileSync(`${outDir}/checks-${market}-${tag}.json`, JSON.stringify(out, null, 1));
  for (const r of out) console.log(r.market, r.vp, r.biz, r.dir, 'overflow', r.overflow, 'slots', r.slotOrder, r.firstSlots.join(' '), 'stay', r.hasStayForm, 'hourly', r.hasHourly, r.units ? 'units ' + r.units.join('|') : '', r.doneText ? 'done: ' + r.doneText.replace(/\n/g, ' ').slice(0, 120) : '', r.modes.length ? 'modes ' + r.modes.join('|') + ' time ' + JSON.stringify(r.timeMode) : '', r.errors.join(';'));
})();

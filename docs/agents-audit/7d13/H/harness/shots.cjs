const { chromium, devices } = require('/opt/node-tools/node_modules/playwright');
const fs = require('fs');
const [,, market, base, outDir] = process.argv;
const inst = JSON.parse(fs.readFileSync(`/tmp/claude-0/s/753500139127/scratchpad/qa/install-${market}.json`, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
const ENGLISH = /\b(the|and|you|your|save|cancel|delete|add|staff|service|services|booking|bookings|payment|payments|request|balance|loading|error|undefined|null|NaN|minutes|price|room|rooms|unit|units|edit|close|open|new|settings|team|agents|week|day|today|tomorrow)\b/i;
(async () => {
  const browser = await chromium.launch();
  const results = [];
  const pages = [
    ['salon', '/calendar', 'calendar-salon'],
    ['bnb', '/calendar', 'calendar-bnb'],
    ['salon', '/payments', 'payments'],
    ['salon', '/office', 'office'],
    ['salon', '/agents', 'agents'],
    ['salon', 'PUBLIC', 'public-booking'],
  ];
  for (const [vpName, ctxOpts] of [['mobile', { ...devices['iPhone 13'], deviceScaleFactor: 1 }], ['desktop', { viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 }]]) {
    for (const [biz, path, name] of pages) {
      const ctx = await browser.newContext({ ...ctxOpts, locale: market === 'he' ? 'he-IL' : 'it-IT', timezoneId: market === 'he' ? 'Asia/Jerusalem' : 'Europe/Rome' });
      const cookies = inst[biz].cookie.split('; ').map((kv) => { const i = kv.indexOf('='); return { name: kv.slice(0, i), value: kv.slice(i + 1), domain: 'localhost', path: '/' }; });
      if (path !== 'PUBLIC') await ctx.addCookies(cookies);
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
      page.on('response', (r) => { if (r.status() >= 500) errors.push('HTTP ' + r.status() + ' ' + r.url()); });
      const url = path === 'PUBLIC' ? `/b/${inst[biz].publicToken}` : path;
      await page.goto(base + url, { waitUntil: 'networkidle', timeout: 60000 }).catch((e) => errors.push('goto ' + e.message));
      await page.waitForTimeout(1200);
      const info = await page.evaluate((src) => {
        const ENGLISH = new RegExp(src, 'i');
        const dir = document.documentElement.dir || getComputedStyle(document.body).direction;
        const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const clipped = [];
        const leaks = new Set();
        for (const el of document.querySelectorAll('body *')) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ');
          if (own && el.scrollWidth > el.clientWidth + 1 && (cs.overflowX === 'hidden' || cs.overflow === 'hidden') && cs.textOverflow !== 'ellipsis') clipped.push(el.tagName + ': ' + own.slice(0, 40));
          if (own && (r.right > window.innerWidth + 2 || r.left < -2) && cs.position !== 'fixed') clipped.push('offscreen ' + el.tagName + ': ' + own.slice(0, 40));
          if (own && ENGLISH.test(own) && !/@|https?:/.test(own)) leaks.add(own.slice(0, 60));
          for (const a of ['placeholder', 'aria-label', 'title']) { const v = el.getAttribute(a); if (v && ENGLISH.test(v)) leaks.add(a + '=' + v.slice(0, 50)); }
        }
        const money = (document.body.innerText.match(/[₪€]\s?[\d.,]+|[\d.,]+\s?[₪€]|\b(ILS|EUR|NIS)\b[^\n]{0,12}/g) || []).slice(0, 8);
        return { dir, lang: document.documentElement.lang, docOverflow, clipped: clipped.slice(0, 10), leaks: [...leaks].slice(0, 15), money, title: document.title };
      }, ENGLISH.source);
      // keyboard focus: tab 4 times and check the focused element has a visible indicator
      const focus = [];
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press('Tab');
        focus.push(await page.evaluate(() => {
          const el = document.activeElement; if (!el || el === document.body) return 'body';
          const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
          const vis = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
          return `${el.tagName}${vis ? '' : '[NO-RING]'}${r.bottom < 0 || r.top > innerHeight ? '[offscreen]' : ''}:${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20)}`;
        }));
      }
      await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
      await page.evaluate(() => window.scrollTo(0, 0));
      const file = `${outDir}/${market}-${vpName}-${name}.png`;
      await page.screenshot({ path: file, fullPage: vpName === 'desktop' });
      let size = fs.statSync(file).size;
      if (size > 300e3) { await page.screenshot({ path: file, fullPage: false }); size = fs.statSync(file).size; }
      const extra = [];
      if (path === '/calendar') {
        for (const [k, rx] of [['setup', market === 'he' ? /צוות, שירותים וחדרים/ : /Staff, servizi|Personale, servizi|servizi e (stanze|sale)/i], ['units', market === 'he' ? /יחידות אירוח/ : /Unità|Camere|alloggi/i]]) {
          const h = page.locator('h2').filter({ hasText: rx }).first();
          if (await h.count()) { await h.evaluate((el) => el.scrollIntoView({ block: 'start' })); await page.waitForTimeout(200); const f = `${outDir}/${market}-${vpName}-${name}-${k}.png`; await page.screenshot({ path: f }); extra.push(f.split('/').pop() + ' ' + Math.round(fs.statSync(f).size/1024) + 'KB'); }
        }
      }
      results.push({ extra, file: file.split('/').pop(), kb: Math.round(size / 1024), ...info, focus, errors: errors.slice(0, 5) });
      await ctx.close();
    }
  }
  await browser.close();
  fs.writeFileSync(`${outDir}/checks-${market}.json`, JSON.stringify(results, null, 1));
  for (const r of results) console.log(JSON.stringify(r));
})();

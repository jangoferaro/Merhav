const { chromium } = require('/opt/node-tools/node_modules/playwright');
const fs = require('fs');
const [,, out] = process.argv;
const inst = JSON.parse(fs.readFileSync('/tmp/claude-0/s/753500139127/scratchpad/r2/install.json', 'utf8'));
const base = 'http://localhost:5917';
const res = {};
(async () => {
  const browser = await chromium.launch();
  for (const m of ['he', 'it']) {
    const r = (res[m] = {});
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 }, deviceScaleFactor: 1, locale: m === 'he' ? 'he-IL' : 'it-IT' });
    await ctx.addCookies(inst[m].cookie.split('; ').map((kv) => { const i = kv.indexOf('='); return { name: kv.slice(0, i), value: kv.slice(i + 1), domain: 'localhost', path: '/' }; }));
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // 1. Payments while loading: hold the request.
    let release;
    const held = new Promise((ok) => (release = ok));
    let first = true;
    await page.route('**/api/payments', async (route) => { if (first && route.request().method() === 'GET') { first = false; await held; } await route.continue(); });
    await page.goto(base + '/payments', { waitUntil: 'domcontentloaded' });
    const sp = page.locator('[role=status] .animate-spin').first();
    await sp.waitFor({ timeout: 20000 });
    r.loadingSpinner = await sp.isVisible();
    r.loadingLabel = await page.locator('[role=status]:has(.animate-spin)').first().getAttribute('aria-label');
    await page.screenshot({ path: `${out}/payments-loading-${m}.jpg`, type: 'jpeg', quality: 50 });
    release();
    await page.locator('button[aria-pressed]', { hasText: m === 'he' ? 'רונית' : 'Giulia' }).first().click();
    await page.waitForTimeout(800);
    const pageText = await page.locator('main, body').first().innerText();
    r.historyEnglish = /handed to|nothing left|provider|withdrawn because/i.test(pageText);
    r.dir = await page.evaluate(() => document.documentElement.dir);
    // 2. Reminder after a credit note: no thanks
    await page.getByRole('button', { name: m === 'he' ? 'הכנת תזכורת' : 'Prepara promemoria' }).click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${out}/payments-detail-${m}.jpg`, type: 'jpeg', quality: 50 });
    r.unnamedInputs = await page.evaluate(() => [...document.querySelectorAll('input,select')].filter((e) => !e.getAttribute('aria-label') && !e.labels?.length && e.type !== 'hidden').length);
    // 3. Calendar set-up: a refused add keeps the typing.
    await page.goto(base + '/calendar', { waitUntil: 'networkidle' });
    await page.route('**/api/calendar/staff', (route) => route.request().method() === 'POST' ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: m === 'he' ? 'נדחה לבדיקה' : 'Rifiutato per prova' }) }) : route.continue());
    const nameInput = page.locator(`input[aria-label="${m === 'he' ? 'שם' : 'Nome'}"]`).first();
    await nameInput.fill(m === 'he' ? 'דנה' : 'Marco');
    await nameInput.press('Enter');
    await page.waitForTimeout(800);
    r.keptTyping = await nameInput.inputValue();
    r.errorShown = await page.getByText(m === 'he' ? 'נדחה לבדיקה' : 'Rifiutato per prova').count();
    await nameInput.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/setup-refused-${m}.jpg`, type: 'jpeg', quality: 50 });
    r.errors = errors;
    await ctx.close();
  }
  await browser.close();
  console.log(JSON.stringify(res, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });

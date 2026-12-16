const { chromium } = require('/opt/node-tools/node_modules/playwright');
const fs = require('fs');
const [,, market, base] = process.argv;
const inst = JSON.parse(fs.readFileSync(`/tmp/claude-0/s/753500139127/scratchpad/qa/install-${market}.json`, 'utf8'));
(async () => {
  const b = await chromium.launch();
  for (const [biz, path] of [['salon', '/calendar'], ['bnb', '/calendar'], ['salon', '/payments'], ['salon', 'PUB']]) {
    const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } });
    if (path !== 'PUB') await ctx.addCookies(inst[biz].cookie.split('; ').map((kv) => { const i = kv.indexOf('='); return { name: kv.slice(0, i), value: kv.slice(i + 1), domain: 'localhost', path: '/' }; }));
    const p = await ctx.newPage();
    await p.goto(base + (path === 'PUB' ? `/b/${inst[biz].publicToken}` : path), { waitUntil: 'networkidle' }); await p.waitForTimeout(800);
    const bad = new Set(); let n = 0; const seen = new Set();
    for (let i = 0; i < 160; i++) {
      await p.keyboard.press('Tab');
      const r = await p.evaluate(() => {
        const el = document.activeElement; if (!el || el === document.body) return null;
        const cs = getComputedStyle(el);
        const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
        const id = el.tagName + '|' + (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.type || '').trim().slice(0, 30);
        return { id, ring };
      });
      if (!r) continue; if (seen.has(r.id)) continue; seen.add(r.id); n++;
      if (!r.ring) bad.add(r.id);
    }
    console.log(market, biz, path, 'focusable seen', n, 'without visible ring', bad.size, [...bad].slice(0, 12));
    await ctx.close();
  }
  await b.close();
})();

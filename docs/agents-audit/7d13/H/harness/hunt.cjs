const { chromium, devices } = require('/opt/node-tools/node_modules/playwright');
const fs = require('fs');
const [,, market, base, path] = process.argv;
const inst = JSON.parse(fs.readFileSync(`/tmp/claude-0/s/753500139127/scratchpad/qa/install-${market}.json`, 'utf8'));
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
  await ctx.addCookies(inst.salon.cookie.split('; ').map((kv) => { const i = kv.indexOf('='); return { name: kv.slice(0, i), value: kv.slice(i + 1), domain: 'localhost', path: '/' }; }));
  const p = await ctx.newPage();
  await p.goto(base + path, { waitUntil: 'networkidle' }); await p.waitForTimeout(800);
  const r = await p.evaluate(() => {
    const main = document.querySelector('main');
    const base = main.scrollWidth;
    const res = [];
    // walk down: at each level, find the child whose hiding removes the overflow
    let node = main; const trail = [];
    for (let depth = 0; depth < 25; depth++) {
      let found = null;
      for (const c of node.children) { const old = c.style.display; c.style.display = 'none'; const sw = main.scrollWidth; c.style.display = old; if (sw <= main.clientWidth) { found = c; break; } }
      if (!found) break;
      trail.push(`${found.tagName}.${(found.className || '').toString().slice(0, 70)} "${(found.textContent || '').trim().slice(0, 40)}"`);
      node = found;
    }
    return { base, cw: main.clientWidth, trail };
  });
  console.log(JSON.stringify(r, null, 1));
  await b.close();
})();

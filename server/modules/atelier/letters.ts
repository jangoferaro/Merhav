/** The real headline in the typefaces a page can use, so the choice is made with the eyes and not from a name. */
import { family, FONTS, fontCat, type FontId } from "../../../shared/brandkit";
import { brandFontFile } from "../brandkit";
import { withBrowser } from "../studio/render";
import { lettersCss, type L } from "./page";

const HOME = "https://letters.local";
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

/** Rows of three on one photograph: more would be too small to judge. */
const ON_SHEET = 39;
/** `large`: a few faces, each in its lightest and heaviest weight; otherwise every face once, heavy. */
export function letterSheet(text: string, ids: FontId[], locale: L, large: boolean): Promise<Buffer[]> {
  const rows = ids.flatMap((id) => {
    const w = [...(FONTS[id].weights as readonly number[])].sort((a, b) => a - b), use = large ? [...new Set([w[0], w[w.length - 1]])] : [w[w.length - 1]];
    return use.map((weight) => `<div class="r"><small>${esc(family(id))} · ${weight}${large ? "" : ` · ${fontCat(id)}`}</small><p style="font-family:'${family(id)}';font-weight:${weight}"><span>${esc(text)}</span></p></div>`);
  });
  const html = `<!doctype html><html lang="${locale}" dir="${locale === "he" ? "rtl" : "ltr"}"><meta charset="utf-8"><style>${lettersCss(ids)}
*{box-sizing:border-box}body{margin:0;padding:18px;background:#fff;color:#111;display:grid;grid-template-columns:repeat(${large ? 1 : 3},1fr);gap:${large ? 18 : 10}px 26px;width:${large ? 1000 : 1320}px}
.r{overflow:hidden;border-bottom:1px solid #ddd;padding-bottom:8px}small{font:13px sans-serif;color:#777;direction:ltr;display:block;text-align:${locale === "he" ? "right" : "left"}}p{margin:0;height:${large ? 150 : 92}px;display:flex;align-items:center;white-space:nowrap;line-height:1.15;font-size:100px}</style>${rows.join("")}
<script>document.fonts.ready.then(()=>{for(const p of document.querySelectorAll("p")){const s=p.firstChild,w=s.getBoundingClientRect().width;p.style.fontSize=Math.min(${large ? 128 : 70},100*(p.clientWidth-6)/w)+"px"}document.title="ready"})</script></html>`;
  return withBrowser(async (b) => {
    const ctx = await b.newContext({ viewport: { width: large ? 1000 : 1320, height: 800 } });
    try {
      await ctx.route("**", (r) => {
        const { origin, pathname } = new URL(r.request().url()), [, kind, pkg, file] = pathname.split("/");
        if (origin !== HOME) return r.abort();
        if (pathname === "/") return r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html });
        const f = kind === "brand-fonts" && file ? brandFontFile(pkg, file) : null;
        return f ? r.fulfill({ status: 200, contentType: "font/woff2", body: f }) : r.fulfill({ status: 404, body: "" });
      });
      const page = await ctx.newPage();
      await page.goto(`${HOME}/`, { waitUntil: "load" });
      await page.waitForFunction(() => document.title === "ready", undefined, { timeout: 15_000 });
      await page.waitForTimeout(150);
      const all = page.locator(".r"), n = await all.count(), step = large ? 8 : ON_SHEET, sheets: Buffer[] = [];
      for (let i = 0; i < n; i += step) {
        await page.evaluate(([from, to]) => document.querySelectorAll<HTMLElement>(".r").forEach((r, k) => (r.style.display = k >= from && k < to ? "" : "none")), [i, i + step]);
        sheets.push(await page.screenshot({ type: "jpeg", quality: 86, fullPage: true }));
      }
      return sheets;
    } finally {
      await ctx.close();
    }
  }, 60_000);
}

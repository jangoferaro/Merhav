import { fontCss } from "./render";

/**
 * Designs for social content, as HTML. Every layout gets real text layout from the browser:
 * wrapping, right-to-left, and font fallback, so the owner's words never overflow or break.
 */
export type Copy = { headline: string; sub: string; cta: string; business: string };
export type Look = { market: "he" | "it"; color: string; accent: string; layout: "photo" | "split" | "bold"; /** The business's own fonts, as "Display" and "Body" (brand kit). */ fonts?: string };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function shell(look: Look, w: number, h: number, body: string, extraCss = "", transparent = false) {
  const dir = look.market === "he" ? "rtl" : "ltr";
  return `<!doctype html><html lang="${look.market}" dir="${dir}"><head><meta charset="utf-8"><style>
${fontCss(look.market)}
${look.fonts ?? ""}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${w}px;height:${h}px;overflow:hidden;background:${transparent ? "transparent" : "#fff"}}
body{font-family:"Body",system-ui,sans-serif;color:#111;-webkit-font-smoothing:antialiased}
.h{font-family:"Display","Body",sans-serif;font-weight:800;line-height:1.05;letter-spacing:${look.market === "he" ? "0" : "-0.02em"};text-wrap:balance}
.s{font-weight:400;line-height:1.3;text-wrap:pretty}
.cta{display:inline-block;align-self:flex-start;font-weight:700;border-radius:999px;font-size:.36em;padding:.55em 1.25em;margin-top:1.4em;color:#111}
.fit{display:flex;flex-direction:column;overflow:hidden}
.fit .h{font-size:1em}.fit .s{font-size:.42em;margin-top:.8em}.fit .biz{font-size:.3em;margin-top:1.8em}
.biz{font-weight:700;opacity:.9}
${extraCss}
</style></head><body>${body}
<script>
// Shrink each text block until it fits its box, so long words never overflow the design.
for (const el of document.querySelectorAll(".fit")) {
  let size = parseFloat(el.style.fontSize);
  while ((el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) && size > 24) {
    size *= 0.93;
    el.style.fontSize = size + "px";
  }
}
</script></body></html>`;
}

/** A square post (1080×1080) or a story (1080×1920). photo is a data: URL or null. */
export function imageHtml(kind: "post" | "story", copy: Copy, look: Look, photo: string | null) {
  const w = 1080;
  const h = kind === "post" ? 1080 : 1920;
  const big = kind === "post" ? 96 : 120;
  const pad = kind === "post" ? 80 : 96;
  const layout = photo ? look.layout : "bold";
  const text = `
    <div class="h">${esc(copy.headline)}</div>
    ${copy.sub ? `<div class="s">${esc(copy.sub)}</div>` : ""}
    ${copy.cta ? `<div class="cta" style="background:${look.accent}">${esc(copy.cta)}</div>` : ""}
    <div class="biz">${esc(copy.business)}</div>`;

  if (layout === "photo") {
    return shell(look, w, h, `
      <div style="position:absolute;inset:0;background:url('${photo}') center/cover"></div>
      <div style="position:absolute;inset:0;background:linear-gradient(to top, rgba(0,0,0,.78) 0%, rgba(0,0,0,.35) 50%, rgba(0,0,0,0) 75%)"></div>
      <div class="fit" style="position:absolute;inset:auto 0 0 0;max-height:${Math.round(h * 0.72)}px;padding:${pad}px;color:#fff;font-size:${big}px">${text}</div>`);
  }
  if (layout === "split") {
    return shell(look, w, h, `
      <div style="height:55%;background:url('${photo}') center/cover"></div>
      <div class="fit" style="height:45%;padding:${pad}px;background:${look.color};color:#fff;justify-content:center;font-size:${big}px">${text}</div>`);
  }
  return shell(look, w, h, `
    <div style="position:absolute;inset:0;background:${look.color}"></div>
    <div style="position:absolute;width:${w * 0.9}px;height:${w * 0.9}px;border-radius:50%;background:${look.accent};opacity:.35;top:-${w * 0.25}px;${look.market === "he" ? "left" : "right"}:-${w * 0.25}px"></div>
    <div class="fit" style="position:absolute;inset:0;padding:${pad}px;color:#fff;justify-content:center;font-size:${big}px">${text}</div>`);
}

/** Background of a video scene: the photo (larger than the frame, for the camera move) or a colour field. */
export function sceneBackgroundHtml(look: Look, photo: string | null, w: number, h: number) {
  if (photo) {
    return shell(look, w, h, `<div style="position:absolute;inset:0;background:url('${photo}') center/cover"></div>
      <div style="position:absolute;inset:0;background:linear-gradient(to top, rgba(0,0,0,.7), rgba(0,0,0,.1) 60%)"></div>`);
  }
  return shell(look, w, h, `<div style="position:absolute;inset:0;background:linear-gradient(160deg, ${look.color}, ${look.color} 55%, ${look.accent})"></div>`);
}

/** Text layer of a video scene, on a transparent background. */
export function sceneTextHtml(look: Look, headline: string, sub: string, last: { cta: string; business: string } | null) {
  const w = 1080;
  const h = 1920;
  return shell(
    look,
    w,
    h,
    `<div class="fit" style="position:absolute;inset:auto 0 220px 0;max-height:1100px;padding:0 96px;color:#fff;text-shadow:0 4px 24px rgba(0,0,0,.35);font-size:112px">
      <div class="h">${esc(headline)}</div>
      ${sub ? `<div class="s">${esc(sub)}</div>` : ""}
      ${last?.cta ? `<div class="cta" style="background:${look.accent};text-shadow:none">${esc(last.cta)}</div>` : ""}
      ${last ? `<div class="biz">${esc(last.business)}</div>` : ""}
    </div>`,
    "",
    true
  );
}

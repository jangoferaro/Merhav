import { fontCss } from "./render";

/**
 * Designs for social content, as HTML. Every layout gets real text layout from the browser:
 * wrapping, right-to-left, and font fallback, so the owner's words never overflow or break.
 */
export type Copy = { setup?: string; headline: string; sub: string; cta: string; business: string };
export type Look = {
  market: "he" | "it";
  color: string;
  accent: string;
  layout: "photo" | "split" | "bold" | "ad";
  /** The business's own fonts, as "Display" and "Body" (brand kit). */
  fonts?: string;
  /** From the brand kit: light background, text colour, the logo (data: URL) and the colour that reads on `color`. */
  paper?: string;
  ink?: string;
  logo?: string | null;
  onColor?: string;
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * The words with their emphasis: *a key phrase* (marked by the writer) is set apart, in the accent colour
 * on a dark ground or with a highlighter stroke on a light one, and heavier in running text.
 */
export function rich(text: string, em: { color?: string; mark?: string; weight?: number }) {
  return esc(text).replace(/\*([^*\n]{1,80})\*/g, (_, w: string) => {
    const style = [
      em.color ? `color:${em.color}` : "",
      em.weight ? `font-weight:${em.weight}` : "",
      em.mark ? `background:linear-gradient(transparent 58%, ${em.mark} 58%, ${em.mark} 88%, transparent 88%);-webkit-box-decoration-break:clone;box-decoration-break:clone;padding:0 .06em` : "",
    ].filter(Boolean).join(";");
    return style ? `<span style="${style}">${w}</span>` : w;
  }).replace(/\*/g, "");
}

function shell(look: Look, w: number, h: number, body: string, extraCss = "", transparent = false) {
  const dir = look.market === "he" ? "rtl" : "ltr";
  return `<!doctype html><html lang="${look.market}" dir="${dir}"><head><meta charset="utf-8"><style>
${fontCss(look.market)}
${look.fonts ?? ""}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${w}px;height:${h}px;overflow:hidden;background:${transparent ? "transparent" : "#fff"}}
body{font-family:"Body",system-ui,sans-serif;color:#111;-webkit-font-smoothing:antialiased}
.h{font-family:"Display","Body",sans-serif;font-weight:900;line-height:.98;letter-spacing:${look.market === "he" ? "0" : "-0.02em"};text-wrap:balance}
.s{font-weight:300;line-height:1.35;text-wrap:pretty}
.cta{display:inline-block;align-self:flex-start;font-weight:700;border-radius:999px;font-size:.36em;padding:.55em 1.25em;margin-top:1.4em;color:#111}
.fit{display:flex;flex-direction:column;overflow:hidden}
.fit .h{font-size:1.15em}.fit .s{font-size:.38em;margin-top:.9em}.fit .biz{font-size:.3em;margin-top:1.8em}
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

/**
 * A feed post (1080×1350, 4:5) or a story (1080×1920). photo is a data: URL or null.
 * Editorial rules: one typeface pair from the brand, a clear hierarchy (headline, one line, one action),
 * a fixed margin grid, the logo in the same corner every time, and no decoration that isn't the brand's.
 */
export function imageHtml(kind: "post" | "story", copy: Copy, look: Look, photo: string | null) {
  const w = 1080;
  const h = kind === "post" ? 1350 : 1920;
  const m = kind === "post" ? 88 : 104; // the margin: every block lines up on it
  const big = kind === "post" ? 104 : 132;
  const paper = look.paper ?? "#F7F4EE";
  const ink = look.ink ?? "#141414";
  const on = look.onColor ?? "#fff";
  const layout = photo ? look.layout : look.layout === "split" ? "editorial" : "bold";
  // The brand mark: the logo on a light chip where the ground is dark or a photo, the name set in type otherwise.
  const mark = (ground: "dark" | "light") =>
    look.logo
      ? `<img src="${look.logo}" style="height:${kind === "post" ? 58 : 70}px;max-width:340px;object-fit:contain;${ground === "dark" ? `background:${paper};padding:10px 16px;border-radius:10px` : ""}">`
      : `<div class="h" style="font-size:${kind === "post" ? 34 : 40}px;color:${ground === "dark" ? on : look.color}">${esc(copy.business)}</div>`;
  const text = (color: string, accentRule = true, subColor = color) => `
    ${accentRule ? `<div style="width:120px;height:12px;background:${look.accent};margin-bottom:.45em;flex:none"></div>` : ""}
    ${copy.setup ? `<div class="s" style="font-size:.4em;margin:0 0 .35em;color:${subColor}">${rich(copy.setup, { weight: 600 })}</div>` : ""}
    <div class="h" style="color:${color}">${rich(copy.headline, {})}</div>
    ${copy.sub ? `<div class="s" style="color:${subColor};opacity:.88">${rich(copy.sub, { weight: 600 })}</div>` : ""}
    ${copy.cta ? `<div class="cta" style="background:${look.accent};color:${onAccent(look.accent, ink)}">${esc(copy.cta)}</div>` : ""}`;
  const footer = (ground: "dark" | "light") =>
    `<div style="position:absolute;inset:auto ${m}px ${m}px ${m}px;display:flex;align-items:center">${mark(ground)}</div>`;

  if (layout === "ad") {
    // The campaign layout: the picture carries the idea; the words sit on its calm side, in two tiers
    // (the situation, light; the answer, heavy), one action, the logo small. The veil only keeps the words legible.
    const toSide = look.market === "he" ? "to left" : "to right";
    const em = look.color === "#fff" ? ink : look.color;
    return shell(look, w, h, `
      <div style="position:absolute;inset:0;background:url('${photo}') center/cover"></div>
      <div style="position:absolute;inset:0;background:linear-gradient(${toSide}, ${paper} 0%, ${paper}F2 34%, ${paper}00 64%)"></div>
      <div class="fit" style="position:absolute;inset:${m * 1.6}px ${m}px ${m + 120}px ${m}px;width:${Math.round(w * 0.56)}px;inset-inline-end:auto;justify-content:center;font-size:${kind === "post" ? 100 : 120}px">
        ${copy.setup ? `<div class="s" style="font-size:.4em;margin:0 0 .35em;color:${ink}">${rich(copy.setup, { weight: 600 })}</div>` : ""}
        <div class="h" style="color:${em}">${rich(copy.headline, {})}</div>
        ${copy.sub ? `<div class="s" style="color:${ink};opacity:.85">${rich(copy.sub, { weight: 600 })}</div>` : ""}
        ${copy.cta ? `<div class="cta" style="background:${look.accent};color:${onAccent(look.accent, ink)}">${esc(copy.cta)}</div>` : ""}
      </div>
      ${footer("light")}`);
  }
  if (layout === "photo") {
    return shell(look, w, h, `
      <div style="position:absolute;inset:0;background:url('${photo}') center/cover"></div>
      <div style="position:absolute;inset:0;background:linear-gradient(to top, rgba(0,0,0,.82) 0%, rgba(0,0,0,.45) 45%, rgba(0,0,0,0) 72%)"></div>
      <div style="position:absolute;inset:${m}px ${m}px auto ${m}px">${mark("dark")}</div>
      <div class="fit" style="position:absolute;inset:auto ${m}px ${m}px ${m}px;max-height:${Math.round(h * 0.62)}px;justify-content:flex-end;font-size:${big}px">${text("#fff")}</div>`);
  }
  if (layout === "split") {
    const ph = Math.round(h * (kind === "post" ? 0.52 : 0.56));
    return shell(look, w, h, `
      <div style="position:absolute;inset:0 0 auto 0;height:${ph}px;background:url('${photo}') center/cover"></div>
      <div style="position:absolute;inset:${ph}px 0 0 0;background:${paper}"></div>
      <div style="position:absolute;top:${ph - 6}px;inset-inline-start:${m}px;width:120px;height:12px;background:${look.accent}"></div>
      <div class="fit" style="position:absolute;inset:${ph + m * 0.6}px ${m}px ${m + 90}px ${m}px;justify-content:center;font-size:${Math.round(big * 0.82)}px">${text(look.color, false, ink)}</div>
      ${footer("light")}`);
  }
  if (layout === "editorial") {
    return shell(look, w, h, `
      <div style="position:absolute;inset:0;background:${paper}"></div>
      <div style="position:absolute;top:0;bottom:0;inset-inline-start:0;width:20px;background:${look.color}"></div>
      <div class="fit" style="position:absolute;inset:${m * 1.4}px ${m}px ${m + 110}px ${m}px;justify-content:center;font-size:${big}px">${text(look.color, true, ink)}</div>
      ${footer("light")}`);
  }
  return shell(look, w, h, `
    <div style="position:absolute;inset:0;background:${look.color}"></div>
    <div style="position:absolute;inset:auto 0 0 0;height:16px;background:${look.accent}"></div>
    <div class="fit" style="position:absolute;inset:${m * 1.4}px ${m}px ${m + 110}px ${m}px;justify-content:center;font-size:${big}px">${text(on)}</div>
    ${footer("dark")}`);
}

/** Text on the accent: dark or white, whichever reads. */
function onAccent(bg: string, ink: string) {
  const n = parseInt(bg.slice(1), 16);
  const l = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.6 ? ink : "#fff";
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
      <div class="h">${rich(headline, {})}</div>
      ${sub ? `<div class="s">${rich(sub, { weight: 600 })}</div>` : ""}
      ${last?.cta ? `<div class="cta" style="background:${look.accent};text-shadow:none">${esc(last.cta)}</div>` : ""}
      ${last ? `<div class="biz">${esc(last.business)}</div>` : ""}
    </div>`,
    "",
    true
  );
}

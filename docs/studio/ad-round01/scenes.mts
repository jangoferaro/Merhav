// The three phase-3 briefs as single-parameter pages (900x1600, 6 s). Original SVG drawings only.
import { fontCss } from "../../../server/modules/studio/render";
import type { PairCase } from "../../../server/modules/studio/artDirection";

const FONTS = fontCss("he");

function page(o: { bg: string; ink: string; accent: string; headline: string; end: string; stage: string; css: string }) {
  return `<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><style>
${FONTS}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:900px;height:1600px;overflow:hidden;background:${o.bg};color:${o.ink};font-family:'Display',sans-serif;-webkit-font-smoothing:antialiased}
.h{position:absolute;inset-inline:72px;top:150px;height:250px;display:flex;align-items:center}
.h span{font-weight:800;font-size:92px;line-height:1.08;letter-spacing:-.01em;text-wrap:balance;opacity:0;animation:hin .45s cubic-bezier(.16,1,.3,1) .1s forwards}
.e{position:absolute;inset-inline:72px;top:1270px;height:140px;display:flex;align-items:center;gap:22px}
.e span{font-weight:700;font-size:56px;line-height:1.2;white-space:nowrap;opacity:0;animation:hin .5s cubic-bezier(.16,1,.3,1) 4s forwards}
.e i{display:block;height:6px;width:90px;background:${o.accent};border-radius:3px;transform:scaleX(0);transform-origin:right;animation:bar .5s cubic-bezier(.16,1,.3,1) 4.15s forwards}
.stage{position:absolute;left:0;right:0;top:450px;height:760px}
@keyframes hin{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:none}}
@keyframes bar{to{transform:scaleX(1)}}
${o.css}
</style></head><body>
<div class="h"><span data-ad="headline">${o.headline}</span></div>
<div class="stage">${o.stage}</div>
<div class="e"><span data-ad="end">${o.end}</span><i></i></div>
</body></html>`;
}

// ---- 1. Personal stamps: the demonstration group at 60% or 78% of the frame width, same centre.
const SCRIBBLE = "M8 72 C 30 70, 34 20, 52 22 C 70 24, 58 70, 44 64 C 30 58, 60 30, 78 46 C 92 58, 96 74, 110 62 C 124 50, 118 24, 132 26 C 148 28, 140 70, 128 66 C 116 62, 146 40, 162 52 C 178 64, 186 70, 214 48";
export const stamp: PairCase = {
  id: "stamp",
  axis: "group width",
  levels: ["0.60", "0.78"],
  allowed: [{ x0: 0, x1: 900, y0: 450, y1: 1210 }],
  holds: [0.6, 2.4, 3.4, 5.5],
  html: (level) => {
    const w = Math.round(900 * Number(level));
    const h = Math.round((w * 560) / 600);
    const stage = `<svg data-ad="action" class="g" viewBox="0 0 600 560" style="width:${w}px;height:${h}px;left:${450 - w / 2}px;top:${380 - h / 2}px">
  <defs><filter id="soft"><feGaussianBlur stdDeviation="6"/></filter></defs>
  <!-- the handwriting on its sheet (right: Hebrew reads from here) -->
  <ellipse cx="452" cy="452" rx="128" ry="12" fill="#000" opacity=".12" filter="url(#soft)"/>
  <g transform="rotate(-3 452 290)"><rect x="330" y="130" width="244" height="320" rx="6" fill="#fbf8f1"/>
    ${[0, 1, 2, 3, 4, 5].map((k) => `<line x1="350" x2="554" y1="${170 + k * 46}" y2="${170 + k * 46}" stroke="#d9e3ee" stroke-width="2"/>`).join("")}
    <path class="pen" d="${SCRIBBLE}" transform="translate(342 214)" pathLength="1" fill="none" stroke="#3b3b3b" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></g>
  <!-- the card it is stamped on -->
  <ellipse cx="150" cy="412" rx="122" ry="11" fill="#000" opacity=".12" filter="url(#soft)"/>
  <rect x="30" y="200" width="240" height="206" rx="10" fill="#f3ead9" stroke="#d6c7ad" stroke-width="2"/>
  <path class="ink" d="${SCRIBBLE}" transform="translate(38 248)" fill="none" stroke="#2c43a8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  <!-- the stamp: comes down on the card, lifts, leaves the same line -->
  <g class="st"><rect x="112" y="6" width="76" height="62" rx="26" fill="#b5804e"/><rect x="132" y="60" width="36" height="26" fill="#9a6a3e"/>
    <rect x="34" y="84" width="232" height="44" rx="8" fill="#7a5638"/><rect x="40" y="126" width="220" height="10" rx="3" fill="#2a2a2a"/></g>
</svg>`;
    const css = `.g{position:absolute;overflow:visible}
.pen{stroke-dasharray:1;stroke-dashoffset:1;animation:pen 1.1s cubic-bezier(.45,0,.55,1) .3s forwards}
@keyframes pen{to{stroke-dashoffset:0}}
.st{animation:press 1.4s cubic-bezier(.65,0,.35,1) 1.5s both}
@keyframes press{0%{transform:translateY(0)}38%{transform:translateY(196px)}55%{transform:translateY(196px)}100%{transform:translateY(-6px)}}
.ink{opacity:0;animation:inkin .25s ease-out 2.3s forwards}
@keyframes inkin{to{opacity:1}}`;
    return page({ bg: "#e9e2d6", ink: "#23201c", accent: "#2c43a8", headline: "מהכתב שלך. לחותמת שלך.", end: "שלחו דוגמת כתב יד", stage, css });
  },
};

// ---- 2. A couple's pottery class: the background, deep blue or plum; mugs and type fixed.
export const mugs: PairCase = {
  id: "mugs",
  axis: "background colour",
  levels: ["#193557", "#562839"],
  allowed: "all",
  holds: [0.6, 2.2, 3.6, 5.5],
  html: (level) => {
    const body = (x: number) => `M${x} 120 C ${x - 4} 210, ${x + 2} 300, ${x + 14} 322 Q ${x + 80} 340, ${x + 150} 324 C ${x + 162} 300, ${x + 168} 210, ${x + 164} 118 Z`;
    const stage = `<svg data-ad="action" class="g" viewBox="0 0 640 420" style="width:760px;height:499px;left:70px;top:130px">
  <defs><radialGradient id="dent" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#9c6f4c" stop-opacity=".85"/><stop offset=".7" stop-color="#b98a63" stop-opacity=".35"/><stop offset="1" stop-color="#d8b08c" stop-opacity="0"/></radialGradient>
  <linearGradient id="clay" x1="0" x2="1"><stop offset="0" stop-color="#e2bd97"/><stop offset=".55" stop-color="#d6ab84"/><stop offset="1" stop-color="#bf916a"/></linearGradient>
  <filter id="sh"><feGaussianBlur stdDeviation="8"/></filter></defs>
  <!-- right mug: a dent for the thumb -->
  <g class="mr"><g transform="translate(6 0)"><ellipse cx="408" cy="336" rx="98" ry="12" fill="#000" opacity=".35" filter="url(#sh)"/>
    <path d="M478 170 C 540 160, 548 262, 474 262" fill="none" stroke="#c99b74" stroke-width="22" stroke-linecap="round"/>
    <path d="${body(328)}" fill="url(#clay)"/><ellipse cx="410" cy="120" rx="82" ry="14" fill="#a87a55"/><ellipse cx="410" cy="118" rx="74" ry="10" fill="#6e4a30"/>
    <ellipse cx="366" cy="212" rx="26" ry="32" fill="url(#dent)"/><path d="M352 190 q 10 -8 22 2" fill="none" stroke="#8d6040" stroke-width="2.5" stroke-linecap="round" opacity=".7"/></g></g>
  <!-- left mug: its handle a little crooked -->
  <g class="ml"><g transform="translate(-6 0)"><ellipse cx="232" cy="336" rx="98" ry="12" fill="#000" opacity=".35" filter="url(#sh)"/>
    <path d="M160 160 C 74 150, 92 250, 156 282" fill="none" stroke="#c99b74" stroke-width="22" stroke-linecap="round"/>
    <path d="${body(148)}" fill="url(#clay)"/><ellipse cx="230" cy="120" rx="82" ry="14" fill="#a87a55"/><ellipse cx="230" cy="118" rx="74" ry="10" fill="#6e4a30"/></g></g>
</svg>`;
    const css = `.g{position:absolute;overflow:visible}
.mr{animation:mr 2.6s cubic-bezier(.33,0,.15,1) .7s both}.ml{animation:ml 2.6s cubic-bezier(.33,0,.15,1) .7s both}
@keyframes mr{from{transform:translateX(118px)}to{transform:translateX(0)}}
@keyframes ml{from{transform:translateX(-118px)}to{transform:translateX(0)}}`;
    return page({ bg: level, ink: "#f3e8d8", accent: "#e2bd97", headline: "שני ספלים. ערב אחד.", end: "הזמינו שיעור זוגי", stage, css });
  },
};

// ---- 3. Bicycle repair: a floor pump beside the wheel, or the same place left empty.
const PUMP = { x0: 40, x1: 200, y0: 700, y1: 1190 };
export const wheel: PairCase = {
  id: "wheel",
  axis: "secondary prop",
  levels: ["pump", "none"],
  allowed: [PUMP],
  holds: [0.6, 2.0, 3.8, 5.5],
  html: (level) => {
    const cx = 480, cy = 380, R = 270;
    const spokes = Array.from({ length: 16 }, (_, k) => {
      const a = (k * Math.PI) / 8;
      return `<line x1="${cx}" y1="${cy}" x2="${(cx + (R - 14) * Math.cos(a)).toFixed(1)}" y2="${(cy + (R - 14) * Math.sin(a)).toFixed(1)}"/>`;
    }).join("");
    // the old path of the rim's edge: a wavering dashed line beside the straight one
    const ghost = Array.from({ length: 25 }, (_, k) => {
      const y = cy - 150 + k * 12.5;
      return `${k ? "L" : "M"}${(cx + R + 10 + 13 * Math.sin(k * 0.9)).toFixed(1)} ${y.toFixed(1)}`;
    }).join(" ");
    const pump = level === "pump"
      ? `<g class="pump" fill="#2a3138"><rect x="66" y="372" width="34" height="300" rx="10"/><rect x="40" y="350" width="86" height="16" rx="8"/><rect x="78" y="358" width="10" height="20"/>
         <path d="M30 690 L136 690 L126 672 L40 672 Z"/><path d="M100 640 C 150 660, 170 700, 210 704" fill="none" stroke="#2a3138" stroke-width="8" stroke-linecap="round"/></g>`
      : "";
    const stage = `<svg data-ad="action" class="g" viewBox="0 0 900 760" style="width:900px;height:760px;left:0;top:0">
  ${pump}
  <ellipse cx="${cx}" cy="${cy + R + 34}" rx="${R}" ry="16" fill="#000" opacity=".1"/>
  <g class="wob"><g class="spin" fill="none" stroke="#5b636b" stroke-width="3">${spokes}</g>
    <circle cx="${cx}" cy="${cy}" r="${R - 12}" fill="none" stroke="#9aa3ab" stroke-width="10"/>
    <circle cx="${cx}" cy="${cy}" r="${R + 2}" fill="none" stroke="#1f262c" stroke-width="26"/>
    <circle cx="${cx}" cy="${cy}" r="26" fill="#3a434b"/><circle cx="${cx}" cy="${cy}" r="9" fill="#c9ced3"/></g>
  <path class="ghost" d="${ghost}" fill="none" stroke="#e0662a" stroke-width="4" stroke-dasharray="10 10"/>
  <!-- the fixed mark the rim is trued against -->
  <rect x="${cx + R + 30}" y="${cy - 6}" width="70" height="12" rx="6" fill="#e0662a"/><rect x="${cx + R + 92}" y="${cy - 60}" width="14" height="120" rx="5" fill="#2a3138"/>
</svg>`;
    const css = `.g{position:absolute;overflow:visible}
.spin{transform-origin:${cx}px ${cy}px;animation:spin 1.6s linear 0s infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.wob{animation:wob 3.2s linear .2s both}
@keyframes wob{0%{transform:translateX(0)}8%{transform:translateX(14px)}18%{transform:translateX(-12px)}28%{transform:translateX(12px)}38%{transform:translateX(-9px)}48%{transform:translateX(7px)}58%{transform:translateX(-4px)}68%{transform:translateX(2px)}78%,100%{transform:translateX(0)}}
.ghost{opacity:0;animation:gin .5s ease 3.4s forwards}
@keyframes gin{to{opacity:.9}}`;
    return page({ bg: "#ece6dc", ink: "#1d232a", accent: "#e0662a", headline: "הגלגל חוזר לקו.", end: "הביאו את האופניים לבדיקה", stage, css });
  },
};

export const CASES = [stamp, mugs, wheel];

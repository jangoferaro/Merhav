/**
 * Demo A: "רעש לבן" (White Noise), an independent urban café in Tel Aviv: coffee, vinyl, a young crowd.
 * Art language: a risograph gig poster. Two inks (fluoro pink, blue) printed over each other on off-white
 * paper, a slight misregistration, grain. The logo: a cup seen from above that is also a record.
 * MADE BY: code written by Claude (the developer) in this session, rendered and checked through the
 * designer's real tools (render_still path: inspectPage + techCheck). Not an autonomous agent run.
 */
export const CAFE = {
  key: "cafe",
  locale: "he" as const,
  name: "רעש לבן",
  profile: {
    services: [
      { name: "אספרסו", price: "12 ₪" },
      { name: "קורטדו", price: "15 ₪" },
      { name: "פילטר היום", price: "16 ₪" },
      { name: "קרואסון חמאה", price: "14 ₪" },
    ],
  },
  brief:
    "בית קפה עצמאי בפלורנטין, תל אביב. קהל: 20–35, סטודנטים, מוזיקאים, אנשי תרבות. עמדת תקליטים פתוחה בשישי בבוקר. מטרה: למלא את שישי בבוקר ולבנות זהות שמזוהה ברחוב ובפיד. מחירים רק מהתפריט.",
};

const PINK = "#ff4f8b";
const BLUE = "#2d4bff";
const PAPER = "#f3efe6";
const INK = "#16130f";

/** Paper grain + riso texture, as one SVG filter layer over everything. */
export const grain = (op = 0.35) => `<svg width="100%" height="100%" style="position:absolute;inset:0;pointer-events:none;mix-blend-mode:multiply;opacity:${op}"><filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="7"/><feColorMatrix values="0 0 0 0 0.1  0 0 0 0 0.08  0 0 0 0 0.06  0 0 0 -1.6 1.15"/></filter><rect width="100%" height="100%" filter="url(#g)"/></svg>`;

/** The mark: a cup from above (saucer, rim, handle) whose coffee is a record (grooves, label). */
export function mark(size: number, ink = INK, label = PINK) {
  const grooves = Array.from({ length: 9 }, (_, i) => `<circle cx="100" cy="100" r="${30 + i * 5.2}" fill="none" stroke="${PAPER}" stroke-opacity="${0.18 + (i % 2) * 0.1}" stroke-width="1.4"/>`).join("");
  return `<svg width="${size}" height="${size}" viewBox="0 0 220 200" style="display:block"><g>
    <path d="M178 84 q34 0 34 16 q0 16 -34 16" fill="none" stroke="${ink}" stroke-width="13" stroke-linecap="round"/>
    <circle cx="100" cy="100" r="92" fill="${ink}"/>
    <circle cx="100" cy="100" r="82" fill="${ink}" stroke="${PAPER}" stroke-width="3"/>
    ${grooves}
    <circle cx="100" cy="100" r="22" fill="${label}"/>
    <circle cx="100" cy="100" r="3.5" fill="${ink}"/>
  </g></svg>`;
}

const wordmark = (h: number, color = INK) => `<div style="font-family:Karantina;font-weight:700;font-size:${h}px;line-height:.82;color:${color};letter-spacing:.5px">רעש לבן</div>`;
const halftone = (color: string, cell = 14, r = 3.2) => `background-image:radial-gradient(${color} ${r}px, transparent ${r + 0.6}px);background-size:${cell}px ${cell}px`;

/** Feed post 1080x1080: Friday morning billed like a concert lineup, printed in two riso inks. */
export const cafePost = () => `
<div style="position:relative;width:1080px;height:1080px;background:${PAPER};overflow:hidden;font-family:Heebo;color:${INK}">
  <div style="position:absolute;left:-300px;top:440px;mix-blend-mode:multiply;opacity:.95;transform:rotate(-18deg)">${mark(880, PINK, PAPER)}</div>
  <div style="position:absolute;left:-300px;top:440px;mix-blend-mode:multiply;opacity:.9;transform:rotate(-18deg);-webkit-mask:radial-gradient(circle at 40% 52%, #000 0 34%, transparent 34.2%);mask:radial-gradient(circle at 40% 52%, #000 0 34%, transparent 34.2%)"><div style="width:880px;height:880px;${halftone(BLUE, 12, 2.6)}"></div></div>
  <div style="position:absolute;right:70px;left:70px;top:62px;display:flex;justify-content:space-between;align-items:center;border-bottom:5px solid ${INK};padding-bottom:18px">
    <div style="font-weight:800;font-size:32px">שישי · <span dir="ltr">09:00–13:00</span></div>
    <div data-role="logo" style="display:flex;align-items:center;gap:14px">${wordmark(62)}${mark(70)}</div>
  </div>
  <div style="position:absolute;right:70px;top:150px;font-family:Karantina;font-weight:700;font-size:320px;line-height:.74;color:${BLUE};mix-blend-mode:multiply;text-shadow:9px 6px 0 rgba(255,79,139,.55)">בוקר<br>תקליטים</div>
  <div style="position:absolute;right:70px;top:668px;width:430px">
    <div style="font-family:Karantina;font-weight:700;font-size:58px;line-height:1;letter-spacing:1px">על הבמה הבוקר</div>
    <div style="margin-top:14px;border-top:3px solid ${INK}">
      ${[["אספרסו", "12 ₪"], ["קורטדו", "15 ₪"], ["פילטר היום", "16 ₪"]].map(([n, p]) => `<div style="display:flex;justify-content:space-between;font-size:36px;font-weight:800;padding:10px 0;border-bottom:2px solid ${INK}"><span>${n}</span><span dir="ltr">${p}</span></div>`).join("")}
    </div>
  </div>
  <div style="position:absolute;left:96px;bottom:86px;width:300px;transform:rotate(-5deg);background:${INK};color:${PAPER};padding:20px 22px;font-weight:800;font-size:32px;line-height:1.15;text-align:center;box-shadow:8px 8px 0 ${BLUE}">תביאו תקליט,<br>נשים אותו</div>
  ${grain(0.34)}
</div>`;

/** Story 1080x1920: the free ticket, torn along the dashed line, the record-cup rolling out of it. */
export const cafeStory = () => `
<div style="position:relative;width:1080px;height:1920px;background:${BLUE};overflow:hidden;font-family:Heebo;color:${PAPER}">
  <div style="position:absolute;inset:0;${halftone(PINK, 10, 2)};opacity:.35;mix-blend-mode:screen;-webkit-mask:linear-gradient(180deg,#000,transparent 70%);mask:linear-gradient(180deg,#000,transparent 70%)"></div>
  <div style="position:absolute;right:90px;left:90px;top:270px;display:flex;justify-content:space-between;align-items:center">
    <div data-role="logo" style="display:flex;align-items:center;gap:16px">${wordmark(92, PAPER)}${mark(86, PAPER, PINK)}</div>
    <div style="font-size:32px;font-weight:700">פלורנטין</div>
  </div>
  <div style="position:absolute;left:50%;top:430px;transform:translateX(-50%) rotate(-3deg);width:860px;background:${PAPER};color:${INK};box-shadow:16px 20px 0 ${PINK}">
    <div style="padding:52px 64px 40px;border-bottom:5px dashed ${INK}">
      <div style="font-weight:800;font-size:32px;letter-spacing:.5px">כרטיס כניסה · חינם</div>
      <div style="font-family:Karantina;font-weight:700;font-size:250px;line-height:.78;margin-top:22px">שישי<br>בבוקר</div>
      <div style="font-size:42px;font-weight:700;margin-top:26px;line-height:1.25">עמדת תקליטים פתוחה.<br>הקפה ממשיך להתנגן.</div>
    </div>
    <div style="padding:30px 64px 40px;display:flex;justify-content:space-between;align-items:flex-end">
      <div><div style="font-size:30px;font-weight:700">פותחים</div><div style="font-family:Karantina;font-weight:700;font-size:110px;line-height:.9" dir="ltr">09:00</div></div>
      <div style="text-align:left"><div style="font-size:30px;font-weight:700">אספרסו</div><div style="font-family:Karantina;font-weight:700;font-size:110px;line-height:.9" dir="ltr">12 ₪</div></div>
    </div>
  </div>
  <div style="position:absolute;left:-170px;top:1250px;transform:rotate(24deg)">${mark(640, INK, PINK)}</div>
  <div style="position:absolute;right:90px;top:1330px;width:420px;font-family:Karantina;font-weight:700;font-size:118px;line-height:.85;color:${PAPER};text-align:right">תביאו<br>תקליט</div>
  ${grain(0.26)}
</div>`;

/** Reel key frame 1080x1920: the record-cup from above, huge, spinning (motion lines are code, not AI). */
export const cafeReel = () => `
<div style="position:relative;width:1080px;height:1920px;background:${PAPER};overflow:hidden;font-family:Heebo;color:${INK}">
  <div style="position:absolute;left:50%;top:560px;transform:translateX(-50%)">${mark(940, INK, PINK)}</div>
  <svg style="position:absolute;left:0;top:480px;mix-blend-mode:multiply" width="1080" height="1000"><g fill="none" stroke="${BLUE}" stroke-width="10" stroke-linecap="round" opacity=".85">
    <path d="M120 430 A430 430 0 0 1 300 150"/><path d="M80 520 A470 470 0 0 1 120 330"/><path d="M960 590 A430 430 0 0 1 780 870"/><path d="M1000 500 A470 470 0 0 1 960 690"/></g></svg>
  <div style="position:absolute;right:80px;left:80px;top:250px;font-family:Karantina;font-weight:700;font-size:210px;line-height:.8;color:${BLUE};mix-blend-mode:multiply">הקפה מסתובב</div>
  <div style="position:absolute;right:80px;left:80px;bottom:430px;display:flex;justify-content:space-between;align-items:flex-end">
    <div style="font-size:44px;font-weight:800;line-height:1.2">שישי, 09:00<br><span style="background:${PINK};color:${INK};padding:0 12px">תקליטים חיים</span></div>
    <div data-role="logo">${wordmark(110)}</div>
  </div>
  ${grain(0.3)}
</div>`;

export const CAFE_DIRECTIONS = [
  {
    name: "פוסטר הופעה",
    idea: "The café as tonight's venue: the Friday menu billed like a concert lineup, every coffee a band on the bill",
    composition: "Stacked full-bleed condensed headline, a big overprinted circle behind, lineup list with prices, a tilted sticker",
    typography: "Karantina condensed poster display, very large, tight leading; Heebo bold for lists",
    color: "Two riso inks, fluoro pink and electric blue, overprinted on off-white paper with grain",
    materiality: "Risograph misregistration, halftone dots, paper grain like a street poster",
    imagery: "No photos: type, halftone and the record-cup mark as the only picture",
    emotion: "Loud, local, invited",
    pros: "Ownable on the street and in the feed; free to make; works for every event",
    cons: "Can get busy; needs discipline in hierarchy",
    cost: "free" as const,
  },
  {
    name: "הקבועים",
    idea: "Portraits of the neighbourhood regulars each with their usual order written by hand next to them",
    composition: "Off-centre portrait with wide empty margin where the order is handwritten, small caption grid at the base",
    typography: "Gveret Levin handwritten marker notes plus a small Heebo caption",
    color: "Natural daylight photo tones with one green accent for the café",
    materiality: "Polaroid frame, marker on paper, tape",
    imagery: "Real photos of real customers, with written consent, shot by the owner",
    emotion: "Belonging, warmth",
    pros: "Human, builds community, very local",
    cons: "Needs real photos and consent forms; slower to produce",
    cost: "free" as const,
  },
  {
    name: "גל קול",
    idea: "Every coffee drawn as the sound wave of its brewing: the grinder, the steam, the pour as waveforms",
    composition: "One horizontal waveform crossing the full frame, tiny label under each peak, vast empty field",
    typography: "IBM Plex Sans Hebrew light, small, technical labels like a mixing desk",
    color: "Black field, single phosphor green line",
    materiality: "Screen glow, oscilloscope lines, no paper",
    imagery: "Generated from real audio recorded in the café, drawn in code",
    emotion: "Cool, precise, nerdy",
    pros: "Unique concept, links coffee and music",
    cons: "Cold for a neighbourhood café; abstract for first-time viewers",
    cost: "free" as const,
  },
];
export const CAFE_CHOICE = { index: 0, reason: "Fits the Friday goal (an event), the young music crowd and the street; free to make with our tools; the regulars direction stays for later, once the owner has photos and consent." };

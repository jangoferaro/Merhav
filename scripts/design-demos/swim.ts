/**
 * Demo C: "מים רכים" (Soft Water), a children's swim school in Haifa. Parents decide; children feel.
 * Art language: layered paper-cut illustration split at the waterline. Above: warm air, the parent.
 * Below: teal water with a caustic light net, the child, the adult hands holding. Children are drawn
 * as simple shapes (cap, goggles, no faces), never photographed. Rounded Hebrew type.
 * MADE BY: code written by Claude (the developer) in this session, rendered and checked through the
 * designer's real tools (render_still path: inspectPage + techCheck). Not an autonomous agent run.
 */
export const SWIM = {
  key: "swim",
  locale: "he" as const,
  name: "מים רכים",
  profile: {
    services: [
      { name: "שיעור היכרות", price: "60 ₪" },
      { name: "פעוטות עם הורה", price: "70 ₪" },
      { name: "קורס 10 מפגשים", price: "650 ₪" },
    ],
    facts: ["קבוצות של עד 4 ילדים", "מדריכים עם תעודת מציל", "בריכה מקורה מחוממת ל-31 מעלות", "נווה שאנן, חיפה"],
  },
  brief:
    "בית ספר לשחייה לילדים בגילאי 2–8 בנווה שאנן, חיפה. קהל: הורים צעירים, הרבה מהם חוששים מהמים בעצמם. מטרה: למלא שיעורי היכרות. המסר: בטיחות ורוגע, לא תחרות. אין לצלם ילדים אמיתיים. מחירים ועובדות רק מהפרופיל.",
};

const WATER = "#0e7c86";
const DEEP = "#0a4f5c";
const AIR = "#fff4d8";
const SUN = "#ffc94a";
const CORAL = "#ff7a59";
const NAVY = "#0f2a3d";
const FOAM = "#e8fbf7";

const display = "font-family:Fredoka;font-weight:600";
const body = "font-family:Rubik;font-weight:500";

/** Paper-cut depth: a soft drop shadow under every layer. */
const cut = (id: string, dy = 6, op = 0.28) => `<filter id="${id}" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="${dy}" stdDeviation="${dy * 0.9}" flood-color="#06303a" flood-opacity="${op}"/></filter>`;

/** Caustic light net: noise cut into thin contour lines, tinted foam, blended over the water. */
const caustics = (id: string, seed = 4, freq = 0.011) => `<filter id="${id}" x="0" y="0" width="100%" height="100%">
  <feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="2" seed="${seed}" result="n"/>
  <feComponentTransfer in="n" result="lines"><feFuncA type="table" tableValues="0 0 0 0 0 .8 0 0 0 0 0 .8 0 0 0 0 0 .8 0 0"/></feComponentTransfer>
  <feFlood flood-color="${FOAM}" result="c"/><feComposite in="c" in2="lines" operator="in" result="net"/>
  <feGaussianBlur in="net" stdDeviation="0.8"/>
</filter>`;

/** A wavy waterline path across width w at height y. */
const wave = (w: number, y: number, amp = 14, len = 180, bottom = 4000) => {
  let d = `M0 ${y}`;
  for (let x = 0; x < w; x += len) d += ` q${len / 4} ${-amp} ${len / 2} 0 t${len / 2} 0`;
  return `${d} V${bottom} H0 Z`;
};

/** A child, drawn as shapes: cap, goggles strap, round body; arms out. No face. */
function child(x: number, y: number, s: number, cap = CORAL, suit = SUN) {
  return `<g transform="translate(${x} ${y}) scale(${s})" filter="url(#cut)">
    <path d="M-70 40 q-40 -10 -62 18" stroke="#f2c6a5" stroke-width="22" stroke-linecap="round" fill="none"/>
    <path d="M70 40 q40 -10 62 18" stroke="#f2c6a5" stroke-width="22" stroke-linecap="round" fill="none"/>
    <rect x="-58" y="10" width="116" height="140" rx="52" fill="${suit}"/>
    <circle cx="0" cy="-40" r="54" fill="#f2c6a5"/>
    <path d="M-54 -40 a54 54 0 0 1 108 0 q-54 -16 -108 0Z" fill="${cap}"/>
    <rect x="-55" y="-34" width="110" height="12" rx="6" fill="${NAVY}" opacity=".85"/>
    <rect x="-34" y="-38" width="26" height="20" rx="9" fill="#8fe3ef" stroke="${NAVY}" stroke-width="4"/>
    <rect x="8" y="-38" width="26" height="20" rx="9" fill="#8fe3ef" stroke="${NAVY}" stroke-width="4"/>
  </g>`;
}

/** A striped swim ring around the child at the waterline (front half drawn after the child). */
function ring(x: number, y: number, s: number, half: "back" | "front") {
  const clip = half === "back" ? `M-200 -200 H200 V0 H-200Z` : `M-200 0 H200 V200 H-200Z`;
  const id = `rc${half}${x}`;
  return `<g transform="translate(${x} ${y}) scale(${s})" filter="url(#cut)"><clipPath id="${id}"><path d="${clip}"/></clipPath>
    <g clip-path="url(#${id})"><ellipse cx="0" cy="0" rx="150" ry="46" fill="none" stroke="${FOAM}" stroke-width="44"/>
    <ellipse cx="0" cy="0" rx="150" ry="46" fill="none" stroke="${CORAL}" stroke-width="44" stroke-dasharray="70 70"/></g></g>`;
}

/** Two adult hands from below, palms up: the safety, without a face. */
function hands(x: number, y: number, s: number) {
  const hand = (dx: number, flip: number) => `<g transform="translate(${dx} 0) scale(${flip} 1)">
    <path d="M0 260 C-10 160 -6 90 20 40 q30 -30 70 -10 q40 20 40 60 q0 40 -40 70 C60 200 60 230 70 260Z" fill="#d9a17f"/>
    <path d="M40 30 q10 -30 40 -26" stroke="#c98f6e" stroke-width="10" fill="none" stroke-linecap="round"/>
  </g>`;
  return `<g transform="translate(${x} ${y}) scale(${s})" filter="url(#cut)" opacity=".96">${hand(-150, 1)}${hand(150, -1)}</g>`;
}

const bubbles = (pts: [number, number, number][]) => pts.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${FOAM}" stroke-width="${Math.max(2, r / 6)}" opacity=".8"/><circle cx="${x - r * 0.35}" cy="${y - r * 0.35}" r="${r * 0.18}" fill="${FOAM}" opacity=".9"/>`).join("");

/** The mark: a drop whose lower half is a wave, in a rounded tile. */
export function mark(size: number, fill = WATER, bg = AIR) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" style="display:block">
    <rect width="100" height="100" rx="30" fill="${bg}"/>
    <path d="M50 14 C66 36 76 50 76 64 a26 26 0 0 1 -52 0 C24 50 34 36 50 14Z" fill="${fill}"/>
    <path d="M24 62 q6.5 -7 13 0 t13 0 t13 0 t13 0 V66 a26 26 0 0 1 -52 0Z" fill="${SUN}"/>
  </svg>`;
}
const logo = (h: number, color = NAVY, bg = AIR) => `<div data-role="logo" style="display:flex;align-items:center;gap:${h * 0.3}px">${mark(h * 1.15, WATER, bg)}<div style="${display};font-size:${h}px;line-height:1;color:${color}">מים רכים</div></div>`;

/** Feed post 1080x1080: the split view. A child floats at the line in a striped ring. */
const post = () => `
<div style="position:relative;width:1080px;height:1080px;overflow:hidden;background:${AIR};direction:rtl">
  <svg width="1080" height="1080" style="position:absolute;inset:0"><defs>${cut("cut")}${cut("cutL", 10, 0.22)}${caustics("ca", 4)}
    <linearGradient id="wg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${WATER}"/><stop offset="1" stop-color="${DEEP}"/></linearGradient></defs>
    <circle cx="930" cy="130" r="210" fill="${SUN}" opacity=".55"/>
    <path d="${wave(1080, 560, 16, 200)}" fill="url(#wg)" filter="url(#cutL)"/>
    <rect y="570" width="1080" height="510" filter="url(#ca)" opacity=".3"/>
    <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${DEEP}" stop-opacity="0"/><stop offset="1" stop-color="${DEEP}" stop-opacity=".85"/></linearGradient>
    <rect y="860" width="1080" height="220" fill="url(#fade)"/>
    ${ring(540, 600, 1.05, "back")}
    ${child(540, 520, 1.05)}
    ${ring(540, 600, 1.05, "front")}
    <path d="${wave(1080, 600, 10, 140)}" fill="${WATER}" opacity=".38"/>
    ${bubbles([[250, 820, 16], [290, 760, 9], [820, 900, 12], [860, 850, 7], [180, 940, 6]])}
  </svg>
  <div style="position:absolute;right:80px;top:70px">${logo(46)}</div>
  <div style="position:absolute;right:80px;top:190px;width:620px;${display};font-size:96px;line-height:1.02;color:${NAVY}">המים הראשונים<br>מרגישים בטוחים</div>
  <div style="position:absolute;right:80px;left:80px;bottom:70px;display:flex;justify-content:space-between;align-items:flex-end;color:${FOAM}">
    <div style="${body};font-size:34px;line-height:1.35;color:#fff">קבוצות של עד 4 ילדים<br>מדריכים עם תעודת מציל</div>
    <div style="background:${SUN};color:${NAVY};border-radius:999px;padding:18px 34px;${display};font-size:38px">שיעור היכרות · <span dir="ltr">60 ₪</span></div>
  </div>
</div>`;

/** Story 1080x1920: deep water, a column of bubbles from a child blowing out, three gentle first steps. */
const story = () => `
<div style="position:relative;width:1080px;height:1920px;overflow:hidden;background:${DEEP};direction:rtl">
  <svg width="1080" height="1920" style="position:absolute;inset:0"><defs>${cut("cut")}${caustics("cb", 9, 0.008)}
    <linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${WATER}"/><stop offset=".5" stop-color="${DEEP}"/><stop offset="1" stop-color="#062f38"/></linearGradient></defs>
    <rect width="1080" height="1920" fill="url(#sg)"/>
    <rect width="1080" height="1920" filter="url(#cb)" opacity=".22"/>
    <path d="${wave(1080, 210, 18, 220, 0)}" fill="${AIR}" transform="translate(0 0)"/>
    <rect width="1080" height="200" fill="${AIR}"/>
    ${bubbles([[300, 1030, 26], [330, 945, 18], [290, 870, 14], [320, 805, 10], [300, 750, 7], [318, 705, 5]])}
    ${child(300, 1180, 1.35, "#7ad3a0", CORAL)}
  </svg>
  <div style="position:absolute;right:90px;top:280px;color:${FOAM}">
    <div style="${display};font-size:110px;line-height:1">בשבוע הראשון</div>
    <div style="${display};font-size:110px;line-height:1;color:${SUN}">לומדים לנשוף</div>
  </div>
  <div style="position:absolute;right:90px;top:640px;width:560px;color:#fff;${body};font-size:40px;line-height:1.3">
    ${[["1", "נכנסים למים יחד עם הורה"], ["2", "משחקים בבועות"], ["3", "צפים עם מצוף, המדריך לידם"]].map(([n, t]) => `<div style="display:flex;gap:22px;align-items:flex-start;margin-bottom:34px"><div style="flex:none;width:64px;height:64px;border-radius:50%;background:${SUN};color:${NAVY};${display};font-size:38px;display:flex;align-items:center;justify-content:center">${n}</div><div>${t}</div></div>`).join("")}
  </div>
  <div style="position:absolute;right:90px;left:90px;bottom:380px;display:flex;justify-content:space-between;align-items:center">
    ${logo(48, FOAM, FOAM)}
    <div style="background:${SUN};color:${NAVY};border-radius:999px;padding:16px 30px;${display};font-size:36px">שיעור היכרות · <span dir="ltr">60 ₪</span></div>
  </div>
</div>`;

/** Reel key frame 1080x1920: four caps bobbing on the line, holding one shared foam noodle. */
const reel = () => {
  const caps = [[260, CORAL], [440, SUN], [640, "#7ad3a0"], [820, "#b59cff"]] as const;
  return `
<div style="position:relative;width:1080px;height:1920px;overflow:hidden;background:${AIR};direction:rtl">
  <svg width="1080" height="1920" style="position:absolute;inset:0"><defs>${cut("cut")}${cut("cutL", 12, 0.2)}${caustics("cr", 13, 0.009)}
    <linearGradient id="rg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${WATER}"/><stop offset="1" stop-color="${DEEP}"/></linearGradient></defs>
    <circle cx="1010" cy="120" r="190" fill="${SUN}" opacity=".5"/>
    <path d="${wave(1080, 1020, 18, 240)}" fill="url(#rg)" filter="url(#cutL)"/>
    <rect y="1030" width="1080" height="890" filter="url(#cr)" opacity=".5"/>
    ${caps.map(([x, c], i) => child(x, 990 + (i % 2) * 18, 0.78, c, i % 2 ? CORAL : SUN)).join("")}
    <path d="${wave(1080, 1060, 10, 160)}" fill="${WATER}" opacity=".4"/>
    <rect x="150" y="1052" width="780" height="40" rx="20" fill="${SUN}" filter="url(#cut)"/>
    <rect x="150" y="1052" width="780" height="12" rx="6" fill="#fff" opacity=".35"/>
    ${bubbles([[200, 1500, 14], [880, 1420, 10], [540, 1640, 18], [570, 1580, 8]])}
  </svg>
  <div style="position:absolute;right:90px;left:90px;top:300px;text-align:center;color:${NAVY}">
    <div style="${display};font-size:150px;line-height:.95">עד 4 ילדים</div>
    <div style="${display};font-size:150px;line-height:.95;color:${WATER}">למדריך</div>
    <div style="${body};font-size:42px;margin-top:34px">בריכה מקורה, מים חמימים ב-31 מעלות</div>
  </div>
  <div style="position:absolute;left:0;right:0;bottom:440px;display:flex;justify-content:center">${logo(56, FOAM, FOAM)}</div>
</div>`;
};

export const swimPieces = () => [
  { format: "post" as const, subject: "post", html: post(), rationale: "The parent's fear answered by a picture: the child above the line, two adult hands under it; the safety facts and the trial price, nothing else" },
  { format: "story" as const, subject: "story", html: story(), rationale: "What really happens in week one, in three gentle steps; the bubbles are the first skill; everything inside the safe zone" },
  { format: "reel_frame" as const, subject: "reel-key-frame", html: reel(), rationale: "Group size as the hero: four caps bobbing on one shared noodle; the reel bobs the caps in code" },
];

export const SWIM_DIRECTIONS = [
  {
    name: "קו המים",
    idea: "Split view at the waterline: above, calm air and the parent's world; below, the child afloat in a striped ring",
    composition: "Horizontal wavy waterline across the frame, the child crossing it, text in the air above, facts in the water below",
    typography: "Fredoka rounded display, large and soft; Rubik medium for facts",
    color: "Teal water, sun yellow, coral cap, warm cream air, navy text",
    materiality: "Layered paper cut with soft shadows, a caustic light net in the water",
    imagery: "Illustrated children as simple shapes, no faces and no photos of real children",
    emotion: "Calm, held, safe",
    pros: "Answers the parent's fear in one picture; no child privacy issue; free; a series is easy",
    cons: "Illustration can read as a kids' brand rather than a professional school; needs real facts beside it",
    cost: "free" as const,
  },
  {
    name: "יומן הצלחות",
    idea: "Each child's small wins collected as stickers in a swim passport: first bubble, first float, first jump",
    composition: "A notebook page grid of round stamps, one big new stamp being pressed, a handwritten date",
    typography: "Playpen Sans Hebrew handwriting for notes, stamp lettering around the circles",
    color: "Kraft paper, rubber-stamp blue and red inks",
    materiality: "Paper, rubber stamps, pencil",
    imagery: "Stamps and doodles drawn in code; later scans of the real passport the school hands out",
    emotion: "Pride, progress",
    pros: "Shows progress, parents share it, builds retention",
    cons: "Speaks to existing families more than to first-time parents",
    cost: "free" as const,
  },
  {
    name: "מתחת לפני המים",
    idea: "Real underwater photography of lessons: light rays, bubbles, a child gliding to the instructor",
    composition: "Full-bleed underwater photo, the surface as a bright ceiling, one short line of text",
    typography: "Rubik bold, white, small",
    color: "Natural pool blues, sunlight",
    materiality: "Photography, water, light",
    imagery: "A professional underwater shoot with signed parental consent for every child shown",
    emotion: "Wonder, freedom",
    pros: "Beautiful and real, proves the place exists",
    cons: "Paid shoot, consent for every child, privacy risk with children's images",
    cost: "paid" as const,
  },
];
export const SWIM_CHOICE = { index: 0, reason: "Speaks directly to anxious first-time parents (the goal: trial lessons), avoids photographing children, free to make; the passport is for families already in, the underwater shoot needs a budget and consent forms." };

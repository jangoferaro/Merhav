/**
 * Demo B: "Ombra di Sale", an Italian boutique perfume house. Quiet luxury, materiality, restraint.
 * Art language: a still life drawn entirely in code: a heavy glass flacon on travertine under one raking
 * warm light; the stone is an SVG lighting filter on noise, the glass is layered gradients and highlights.
 * MADE BY: code written by Claude (the developer) in this session, through the designer's render_still path.
 * No photo, no paid image, no model. Not an autonomous agent run.
 */
export const PERFUME = {
  key: "perfume",
  locale: "it" as const,
  name: "Ombra di Sale",
  profile: { services: [{ name: "Eau de Parfum 50 ml", price: "€145" }, { name: "Campioncino 2 ml", price: "€9" }] },
  brief:
    "Maison di profumi artigianali, piccola, italiana. Nuovo profumo: Ombra di Sale (sale, fico, pietra calda). Pubblico: 30-55, cerca oggetti rari e silenziosi, non il lusso rumoroso. Obiettivo: far desiderare il campioncino e la visita in atelier. Prezzi solo dal listino.",
};

const STONE = "#e6ddcf";
const SAND = "#c8b69b";
const INK = "#2a2420";
const GOLD = "#b4955a";

const serif = "font-family:'Cormorant Garamond';font-weight:300";
const sans = "font-family:Manrope;font-weight:400";

/** Travertine: long warm bands and sparse elongated pores (two noises), no lighting tricks. */
const travertine = (id: string, seed = 3, dark = 0) => `<filter id="${id}" x="0" y="0" width="100%" height="100%">
  <feTurbulence type="fractalNoise" baseFrequency="0.002 0.03" numOctaves="5" seed="${seed}" result="b"/>
  <feColorMatrix in="b" values="0.7 0 0 0 ${0.5 - dark}  0.7 0 0 0 ${0.44 - dark}  0.7 0 0 0 ${0.35 - dark}  0 0 0 0 1" result="tone"/>
  <feTurbulence type="fractalNoise" baseFrequency="0.03 0.16" numOctaves="2" seed="${seed + 5}" result="p"/>
  <feColorMatrix in="p" values="0 0 0 0 ${0.52 - dark}  0 0 0 0 ${0.44 - dark}  0 0 0 0 ${0.35 - dark}  -9 0 0 0 2.75" result="pores"/>
  <feComposite in="pores" in2="tone" operator="over"/>
</filter>`;

/** Plaster: a calm, slightly uneven warm wall, so the stone plinth reads as a different material. */
const plaster = (id: string, r: number, g: number, b: number) => `<filter id="${id}" x="0" y="0" width="100%" height="100%">
  <feTurbulence type="fractalNoise" baseFrequency="0.0028" numOctaves="4" seed="8" result="n"/>
  <feColorMatrix in="n" values="0.16 0 0 0 ${r}  0.16 0 0 0 ${g}  0.16 0 0 0 ${b}  0 0 0 0 1"/>
</filter>`;

/** The flacon: thick glass with a heavy base, amber liquid with a meniscus, light passing through from the right. */
export function flacon(w: number, id = "f") {
  return `<svg width="${w}" height="${w * 1.72}" viewBox="0 0 300 516" style="display:block;overflow:visible">
  <defs>
    <linearGradient id="${id}glass" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".08" stop-color="#fff" stop-opacity=".06"/><stop offset=".8" stop-color="#fff" stop-opacity=".08"/><stop offset=".9" stop-color="#fff" stop-opacity=".6"/><stop offset=".96" stop-color="#fff" stop-opacity=".15"/><stop offset="1" stop-color="#6b5a45" stop-opacity=".35"/></linearGradient>
    <linearGradient id="${id}liq" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9a866"/><stop offset=".6" stop-color="#a7843f"/><stop offset="1" stop-color="#7c5d28"/></linearGradient>
    <linearGradient id="${id}pass" x1="0" x2="1"><stop offset="0" stop-color="#fff2cc" stop-opacity="0"/><stop offset=".7" stop-color="#fff2cc" stop-opacity=".0"/><stop offset=".86" stop-color="#ffeebf" stop-opacity=".75"/><stop offset="1" stop-color="#fff2cc" stop-opacity="0"/></linearGradient>
    <linearGradient id="${id}cap" x1="0" x2="1"><stop offset="0" stop-color="#a89880"/><stop offset=".65" stop-color="#e8dfd0"/><stop offset="1" stop-color="#cbbfa9"/></linearGradient>
    <linearGradient id="${id}base" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".15"/><stop offset="1" stop-color="#fff" stop-opacity=".5"/></linearGradient>
    ${travertine(id + "capstone", 9)}
  </defs>
  <rect x="92" y="4" width="116" height="96" rx="4" fill="url(#${id}cap)"/>
  <rect x="92" y="4" width="116" height="96" rx="4" filter="url(#${id}capstone)" opacity=".35"/>
  <rect x="92" y="4" width="116" height="5" fill="#fff" opacity=".5"/>
  <rect x="120" y="100" width="60" height="22" fill="#d9cdb8"/><rect x="120" y="100" width="60" height="5" fill="#8f7f68" opacity=".5"/>
  <rect x="18" y="122" width="264" height="390" rx="30" fill="#e9dfcf" fill-opacity=".38"/>
  <rect x="40" y="168" width="220" height="282" rx="16" fill="url(#${id}liq)"/>
  <ellipse cx="150" cy="170" rx="110" ry="6" fill="#ead6a4" opacity=".9"/>
  <rect x="40" y="168" width="220" height="282" rx="16" fill="url(#${id}pass)"/>
  <rect x="40" y="168" width="18" height="282" rx="9" fill="#5b431c" opacity=".25"/>
  <rect x="18" y="450" width="264" height="62" rx="24" fill="url(#${id}base)"/>
  <rect x="18" y="122" width="264" height="390" rx="30" fill="url(#${id}glass)" stroke="#fff" stroke-opacity=".55" stroke-width="1.5"/>
  <rect x="254" y="146" width="9" height="342" rx="4.5" fill="#fff" opacity=".75"/>
  <rect x="34" y="160" width="3" height="300" rx="1.5" fill="#fff" opacity=".45"/>
  <g data-role="art" fill="#f8efdc" text-anchor="middle" font-family="Cormorant Garamond">
    <text x="150" y="318" font-weight="500" font-size="15" letter-spacing="4.5">OMBRA DI SALE</text>
    <text x="150" y="342" font-weight="400" font-size="10" letter-spacing="3">EAU DE PARFUM</text>
  </g>
</svg>`;
}

const grainLight = `<svg width="100%" height="100%" style="position:absolute;inset:0;pointer-events:none;mix-blend-mode:multiply;opacity:.18"><filter id="gl"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="2"/><feColorMatrix values="0 0 0 0 .2 0 0 0 0 .17 0 0 0 0 .14 0 0 0 -1.4 1.1"/></filter><rect width="100%" height="100%" filter="url(#gl)"/></svg>`;

const logo = (size: number, color = INK) => `<div data-role="logo" style="${serif};font-size:${size}px;letter-spacing:${size * 0.32}px;color:${color};line-height:1">OMBRA&nbsp;DI&nbsp;SALE</div>`;

/** Feed post 1080x1350: the still life. One object, air, the shadow longer than the bottle. */
const post = () => `
<div style="position:relative;width:1080px;height:1350px;overflow:hidden;background:#d9cfbf">
  <svg width="1080" height="1350" style="position:absolute;inset:0"><defs>${plaster("wallp", 0.74, 0.69, 0.61)}${travertine("plinth", 11)}
    <linearGradient id="light" x1="1" y1="0" x2="0" y2=".6"><stop offset="0" stop-color="#fff4dc" stop-opacity=".55"/><stop offset=".55" stop-color="#fff4dc" stop-opacity="0"/></linearGradient>
    <filter id="soft"><feGaussianBlur stdDeviation="26"/></filter><filter id="soft2"><feGaussianBlur stdDeviation="8"/></filter></defs>
    <rect width="1080" height="940" filter="url(#wallp)"/>
    <rect width="1080" height="940" fill="url(#light)"/>
    <rect y="900" width="1080" height="450" filter="url(#plinth)"/>
    <rect y="900" width="1080" height="450" fill="#000" opacity=".1"/>
    <rect y="898" width="1080" height="4" fill="#fff" opacity=".35"/>
    <polygon points="430,930 640,930 210,1040 -120,1040" fill="#3a2d22" opacity=".42" filter="url(#soft)"/>
    <ellipse cx="540" cy="932" rx="170" ry="16" fill="#2a2018" opacity=".7" filter="url(#soft2)"/>
    <rect x="388" y="930" width="240" height="70" fill="${GOLD}" opacity=".18" filter="url(#soft)"/>
  </svg>
  <div style="position:absolute;left:375px;top:390px">${flacon(330, "p")}</div>
  <div style="position:absolute;left:110px;right:110px;top:110px;display:flex;justify-content:center">${logo(32)}</div>
  <div style="position:absolute;left:110px;right:110px;top:1080px;text-align:center;color:${INK}">
    <div style="${serif};font-size:66px;line-height:1.05;font-style:italic">Sale, fico, pietra calda.</div>
    <div style="${sans};font-size:24px;letter-spacing:4px;margin-top:26px;color:#3b332c">EAU DE PARFUM · 50 ML</div>
  </div>
  ${grainLight}
</div>`;

/** Story 1080x1920: dusk. The flacon large and cropped, one slit of light catching the glass; the rest is shadow. */
const story = () => `
<div style="position:relative;width:1080px;height:1920px;overflow:hidden;background:#211b16">
  <svg width="1080" height="1920" style="position:absolute;inset:0"><defs>${plaster("sw", 0.06, 0.045, 0.035)}
    <linearGradient id="slit" x1="0" x2="1"><stop offset="0" stop-color="#ffe9bf" stop-opacity="0"/><stop offset=".5" stop-color="#ffe9bf" stop-opacity=".55"/><stop offset="1" stop-color="#ffe9bf" stop-opacity="0"/></linearGradient>
    <radialGradient id="pool" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#d9a958" stop-opacity=".55"/><stop offset="1" stop-color="#d9a958" stop-opacity="0"/></radialGradient>
    <filter id="s40"><feGaussianBlur stdDeviation="40"/></filter></defs>
    <rect width="1080" height="1920" filter="url(#sw)"/>
    
    <polygon points="600,0 760,0 640,1920 470,1920" fill="url(#slit)" filter="url(#s40)"/>
    <ellipse cx="560" cy="1640" rx="420" ry="90" fill="url(#pool)"/>
  </svg>
  <div style="position:absolute;left:190px;top:640px">${flacon(700, "big")}</div>
  <div style="position:absolute;left:96px;right:96px;top:280px;color:#f2e7d3">
    ${logo(30, "#f2e7d3")}
    <div style="font-family:'Cormorant Garamond';font-weight:400;font-size:96px;color:#fbf4e6;text-shadow:0 0 40px rgba(20,14,10,.6);line-height:1;font-style:italic;margin-top:40px">Il sale<br>trattiene la luce.</div>
    <div style="font-family:Manrope;font-size:28px;letter-spacing:3px;margin-top:34px;color:#e9dcc4">CAMPIONCINO 2 ML · €9</div>
  </div>

  ${grainLight}
</div>`;

/** Reel key frame 1080x1920: the flacon on a plinth, a blade of light crossing the wall behind it. */
const reel = () => `
<div style="position:relative;width:1080px;height:1920px;overflow:hidden;background:#cfc4b2">
  <svg width="1080" height="1920" style="position:absolute;inset:0"><defs>${plaster("w2", 0.7, 0.65, 0.57)}${travertine("p2", 17)}
    <linearGradient id="blade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff3d6" stop-opacity="0"/><stop offset=".5" stop-color="#fff3d6" stop-opacity=".85"/><stop offset="1" stop-color="#fff3d6" stop-opacity="0"/></linearGradient>
    <filter id="s30" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="30"/></filter><filter id="s10" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="10"/></filter></defs>
    <rect width="1080" height="1920" filter="url(#w2)"/>
    <rect width="1080" height="1920" fill="#4a3a2a" opacity=".12"/>
    <polygon points="760,0 980,0 420,1920 200,1920" fill="url(#blade)" filter="url(#s30)" opacity=".9"/>
    <rect x="250" y="1250" width="580" height="670" filter="url(#p2)"/>
    <rect x="250" y="1250" width="580" height="670" fill="#000" opacity=".08"/>
    <rect x="250" y="1248" width="580" height="4" fill="#fff" opacity=".5"/>
    <polygon points="430,1256 640,1256 520,1330 300,1330" fill="#2b2118" opacity=".3" filter="url(#s30)"/>
    <ellipse cx="540" cy="1252" rx="140" ry="12" fill="#21180f" opacity=".6" filter="url(#s10)"/>
  </svg>
  <div style="position:absolute;left:390px;top:745px">${flacon(300, "r")}</div>
  <div style="position:absolute;left:96px;right:96px;top:290px;text-align:center;color:${INK}">
    ${logo(34).replace('data-role="logo" style="', 'data-role="logo" style="justify-content:center;display:flex;')}
    <div style="${serif};font-size:92px;line-height:1;font-style:italic;margin-top:56px">Un'ombra<br>che profuma.</div>
  </div>
  ${grainLight}
</div>`;

export const perfumePieces = () => [
  { format: "portrait" as const, subject: "post", html: post(), rationale: "One object, air, the shadow longer than the bottle: restraint as luxury; the stone and the light carry the notes (salt, fig, warm stone)" },
  { format: "story" as const, subject: "story", html: story(), rationale: "Macro of the glass edge: the light trapped in the liquid is the picture; the sample price from the list, quietly" },
  { format: "reel_frame" as const, subject: "reel-key-frame", html: reel(), rationale: "A blade of light crossing the wall behind the flacon: the reel moves the light, never the bottle (code animation)" },
];

export const PERFUME_DIRECTIONS = [
  {
    name: "Natura morta",
    idea: "A single flacon as a museum still life: salt, fig and warm stone told only by material and light, never shown literally",
    composition: "One object centred low, vast quiet wall above, the long raking shadow as the second element",
    typography: "Cormorant Garamond light italic for one line, wide-tracked small caps for the name; nothing bold",
    color: "Travertine, sand and amber; no pure white, no black",
    materiality: "Travertine stone texture, thick glass, soft daylight grain",
    imagery: "Drawn in code (SVG light and noise); later the owner's real product photographed the same way",
    emotion: "Silence, warmth, rarity",
    pros: "Unmistakably premium, calm in a loud feed, free to make",
    cons: "Slow; depends on light quality; quiet ads need repetition",
    cost: "free" as const,
  },
  {
    name: "Mappa del sale",
    idea: "The perfume as a journey along the salt pans of Trapani: each note drawn as a line on an old nautical chart",
    composition: "Full-bleed chart, thin coordinates grid, a single red route crossing to the bottle's coordinates",
    typography: "Libertinus Serif small with tabular figures for coordinates, like an engraved map legend",
    color: "Faded chart blue-grey with one cinnabar red line",
    materiality: "Old paper, folds, engraving lines",
    imagery: "Vector cartography drawn in code",
    emotion: "Curiosity, travel, memory",
    pros: "Storytelling, a series is easy (one map per note)",
    cons: "Narrative needs reading; risks feeling like tourism",
    cost: "free" as const,
  },
  {
    name: "Pelle e polvere",
    idea: "Close skin and powder: the scent on a wrist in hard noon light, grains of salt on skin",
    composition: "Extreme macro crop of a wrist, diagonal, hard shadow cutting the frame",
    typography: "Very large Bodoni-style display numerals for the year of the formula, tiny sans credits",
    color: "Skin tones, harsh white light, deep shadow",
    materiality: "Skin, salt crystals, powder",
    imagery: "A paid AI still of a wrist (no identifiable person) or a real shoot",
    emotion: "Sensual, intimate",
    pros: "Strong scroll-stopper, sensual category codes",
    cons: "Needs a paid image or a shoot; closer to category clichés",
    cost: "paid" as const,
  },
];
export const PERFUME_CHOICE = { index: 0, reason: "Matches quiet luxury and the materiality brief exactly, is free, and becomes the shooting guide for the real product later; Pelle e polvere would need a paid image (plan and cost first), the map stays as a series idea." };

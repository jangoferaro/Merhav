/**
 * The meaning-motion library (studio phase 6): each verb is a movement that shows what a word or an
 * object means ("רועד" trembles, "נרגע" settles), not a decoration. A verb is a pure function of
 * time, so any frame can be drawn on its own; it moves a whole object, one joint of a drawn part
 * (an ear, a tail, a hand), or each letter of a word with a stagger.
 *
 * Every verb takes the same four settings: intensity (0-1, how far or how hard), speed (0.25-4, how
 * fast it oscillates or how hard it eases), seconds (how long it lasts) and direction.
 *
 * Two kinds:
 * - "state": goes from a start pose to an end pose over its window, and holds the end pose after it
 *   (and the start pose before it: a fade-in is invisible before it starts).
 * - "loop": an oscillation, felt only inside its window, faded in and out so it never pops.
 */

export type Pose = { dx: number; dy: number; rot: number; sx: number; sy: number; opacity: number };
export const REST: Pose = { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, opacity: 1 };
export type Direction = "up" | "down" | "left" | "right" | "in" | "out" | "none";
export type MotionSettings = { intensity: number; speed: number; seconds: number; direction: Direction };
export type Target = "text" | "object" | "joint";
export type Verb = {
  id: string;
  kind: "state" | "loop";
  /** What it means, in Hebrew and English: the director chooses by meaning. */
  means: string[];
  on: Target[];
  /** The direction it moves in when none is given. */
  dir: Direction;
  /** p: 0..1 through the window (state verbs); t: seconds since it started; k: the letter's index (0 for an object). */
  pose: (p: number, t: number, s: MotionSettings, k: number) => Partial<Pose>;
};

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (p: number) => p * p * (3 - 2 * p);
const easeOut = (p: number) => 1 - (1 - p) ** 3;
const easeIn = (p: number) => p * p * p;
const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
/** A damped spring from 0 to 1 (overshoots once, settles). */
const spring = (p: number, k = 6) => 1 - Math.exp(-k * p) * Math.cos(k * 1.6 * p);
/** Smooth deterministic noise in [-1, 1]: the same seed and time always give the same value. */
export function noise(t: number, seed: number) {
  const h = (i: number) => {
    const x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
    return (x - Math.floor(x)) * 2 - 1;
  };
  const i = Math.floor(t);
  const f = t - i;
  return lerp(h(i), h(i + 1), ease(f));
}
/** The unit vector of a direction, in screen coordinates (y grows down). */
export function vector(d: Direction): [number, number] {
  return d === "up" ? [0, -1] : d === "down" ? [0, 1] : d === "left" ? [-1, 0] : d === "right" ? [1, 0] : [0, 0];
}
const far = (s: MotionSettings) => 140 + 520 * s.intensity;

const V: Verb[] = [
  // Fear and tension.
  { id: "tremble", kind: "loop", means: ["רועד", "פחד", "לחץ", "קור", "tremble", "fear", "nervous"], on: ["text", "object", "joint"], dir: "none",
    pose: (_p, t, s, k) => { const a = 4 + 16 * s.intensity, f = 14 * s.speed; return { dx: a * noise(t * f, 1 + k * 7), dy: a * 0.6 * noise(t * f, 2 + k * 7), rot: (1 + 5 * s.intensity) * noise(t * f, 3 + k * 7) }; } },
  { id: "shiver", kind: "loop", means: ["צמרמורת", "קר", "רטוב", "shiver", "cold"], on: ["text", "object", "joint"], dir: "none",
    pose: (_p, t, s) => ({ dx: (3 + 10 * s.intensity) * Math.sin(t * 2 * Math.PI * 11 * s.speed), sx: 1 - 0.02 * s.intensity * Math.abs(Math.sin(t * 40)) }) },
  { id: "freeze", kind: "state", means: ["קופא", "נבהל", "משתתק", "freeze", "startle"], on: ["text", "object"], dir: "none",
    pose: (p, t, s) => { const j = p < 0.35 ? (1 - p / 0.35) : 0; return { dx: j * (6 + 14 * s.intensity) * noise(t * 20, 9), sy: 1 + 0.06 * s.intensity * Math.sin(Math.min(1, p / 0.15) * Math.PI), sx: 1 - 0.03 * s.intensity * Math.sin(Math.min(1, p / 0.15) * Math.PI) }; } },
  { id: "hide", kind: "state", means: ["מתחבא", "נעלם", "מסתתר", "hide", "duck"], on: ["text", "object", "joint"], dir: "down",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const e = easeIn(p) * 0.6 + ease(p) * 0.4; const d = (120 + 380 * s.intensity) * e; return { dx: x * d, dy: y * d, sy: 1 - 0.12 * s.intensity * Math.sin(p * Math.PI) }; } },
  { id: "peek", kind: "state", means: ["מציץ", "חושש", "בודק", "peek", "curious"], on: ["text", "object", "joint"], dir: "up",
    pose: (p, t, s) => { const [x, y] = vector(s.direction); const hidden = 120 + 380 * s.intensity; const out = p < 0.45 ? ease(p / 0.45) * 0.55 : p < 0.7 ? 0.55 - 0.12 * ease((p - 0.45) / 0.25) : 0.43 + 0.2 * ease((p - 0.7) / 0.3); const d = hidden * (1 - out); return { dx: -x * d, dy: -y * d, rot: 2 * noise(t * 3, 4) }; } },
  { id: "hesitate", kind: "state", means: ["מהסס", "לא בטוח", "מתלבט", "hesitate", "unsure"], on: ["text", "object"], dir: "right",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const d = (60 + 180 * s.intensity) * (p < 0.3 ? ease(p / 0.3) * 0.6 : p < 0.5 ? 0.6 - 0.35 * ease((p - 0.3) / 0.2) : 0.25 + 0.75 * ease((p - 0.5) / 0.5)); return { dx: x * d, dy: y * d }; } },
  { id: "grip", kind: "state", means: ["אוחז", "נאחז", "מחזיק חזק", "grip", "hold on"], on: ["object", "joint"], dir: "none",
    pose: (p, t, s) => ({ sx: 1 - 0.05 * s.intensity * ease(p), sy: 1 - 0.05 * s.intensity * ease(p), dx: 2 * s.intensity * ease(p) * noise(t * 18, 5) }) },
  { id: "let-go", kind: "state", means: ["משחרר", "עוזב", "לבד", "let go", "release"], on: ["text", "object", "joint"], dir: "right",
    pose: (p, t, s) => { const [x, y] = vector(s.direction); const pull = p < 0.25 ? 4 * s.intensity * noise(t * 22, 6) : 0; const d = p < 0.25 ? 0 : (80 + 340 * s.intensity) * easeOut((p - 0.25) / 0.75); return { dx: x * d + pull, dy: y * d, rot: (p < 0.25 ? 0 : 6 * s.intensity * easeOut((p - 0.25) / 0.75)) * (x || 1) }; } },
  // Searching and nearing.
  { id: "sniff", kind: "loop", means: ["מרחרח", "מחפש", "סקרן", "sniff", "search"], on: ["text", "object", "joint"], dir: "left",
    pose: (_p, t, s) => { const [x, y] = vector(s.direction); const burst = Math.max(0, Math.sin(t * Math.PI * 2 * 0.9 * s.speed)); const poke = burst * Math.abs(Math.sin(t * Math.PI * 2 * 7 * s.speed)) * (6 + 22 * s.intensity); return { dx: x * poke, dy: y * poke, rot: 1.5 * s.intensity * Math.sin(t * 9) }; } },
  { id: "approach", kind: "state", means: ["מתקרב", "בא", "ניגש", "נכנס", "approach", "come closer"], on: ["text", "object"], dir: "left",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const steps = p + 0.06 * Math.sin(p * Math.PI * 6) * (1 - p); const e = ease(clamp(steps)); const d = -far(s) * 0.6 * (1 - e); return { dx: x * d, dy: y * d, sx: lerp(0.72, 1, e), sy: lerp(0.72, 1, e), opacity: clamp(p * 4) }; } },
  { id: "retreat", kind: "state", means: ["נסוג", "מתרחק", "בורח", "retreat", "back away"], on: ["text", "object"], dir: "right",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const e = ease(p); const d = far(s) * 0.5 * e; return { dx: x * d, dy: y * d, sx: lerp(1, 0.78, e), sy: lerp(1, 0.78, e) }; } },
  { id: "reach", kind: "state", means: ["מושיט", "מגיש", "מציע", "reach", "offer"], on: ["object", "joint"], dir: "up",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const d = (40 + 160 * s.intensity) * easeOut(p); return { dx: x * d, dy: y * d, rot: 4 * s.intensity * Math.sin(p * Math.PI) }; } },
  // Calm.
  { id: "calm", kind: "state", means: ["נרגע", "שקט", "רגוע", "בטוח", "calm", "settle down"], on: ["text", "object", "joint"], dir: "down",
    pose: (p, t, s, k) => { const left = (1 - ease(clamp(p / 0.6))) * (3 + 8 * s.intensity); const [x, y] = vector(s.direction); return { dx: left * noise(t * 10, 11 + k) + x * 10 * s.intensity * ease(p), dy: left * 0.5 * noise(t * 10, 12 + k) + y * 14 * s.intensity * ease(p), sy: 1 + 0.015 * Math.sin(t * Math.PI * 2 * 0.35) * ease(p) }; } },
  { id: "breathe", kind: "loop", means: ["נושם", "חי", "רגוע", "breathe"], on: ["text", "object", "joint"], dir: "none",
    pose: (_p, t, s) => { const b = Math.sin(t * Math.PI * 2 * 0.3 * s.speed); return { sx: 1 + 0.02 * s.intensity * b, sy: 1 + 0.04 * s.intensity * b }; } },
  { id: "settle", kind: "state", means: ["מתיישב", "נוחת", "נח", "settle", "rest"], on: ["text", "object", "joint"], dir: "down",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const d = -(40 + 120 * s.intensity) * (1 - spring(p, 5)); return { dx: x * d, dy: y * d }; } },
  // Joy and life.
  { id: "bounce", kind: "loop", means: ["קופץ", "שמח", "מתלהב", "bounce", "happy"], on: ["text", "object"], dir: "up",
    pose: (_p, t, s, k) => { const h = Math.abs(Math.sin((t * 2.2 * s.speed - k * 0.08) * Math.PI)); return { dy: -(20 + 70 * s.intensity) * h, sy: 1 - 0.08 * s.intensity * (1 - h) ** 4, sx: 1 + 0.06 * s.intensity * (1 - h) ** 4 }; } },
  { id: "jump", kind: "state", means: ["קופץ", "מזנק", "jump", "leap"], on: ["text", "object"], dir: "up",
    pose: (p, _t, s) => { const h = 4 * p * (1 - p); return { dy: -(80 + 260 * s.intensity) * h, sy: p < 0.1 ? 1 - 0.15 * Math.sin((p / 0.1) * Math.PI) : 1, rot: 0 }; } },
  { id: "wag", kind: "loop", means: ["מכשכש", "שמח", "ידידותי", "wag", "friendly"], on: ["joint", "object", "text"], dir: "none",
    pose: (_p, t, s) => ({ rot: (10 + 28 * s.intensity) * Math.sin(t * Math.PI * 2 * 3.2 * s.speed) }) },
  { id: "wave", kind: "loop", means: ["מנופף", "שלום", "מזמין", "wave hello"], on: ["joint", "object"], dir: "none",
    pose: (_p, t, s) => ({ rot: (8 + 22 * s.intensity) * Math.sin(t * Math.PI * 2 * 1.6 * s.speed) }) },
  { id: "nod", kind: "loop", means: ["מהנהן", "מסכים", "כן", "nod", "yes"], on: ["text", "object", "joint"], dir: "none",
    pose: (_p, t, s) => { const v = Math.max(0, Math.sin(t * Math.PI * 2 * 1.2 * s.speed)); return { dy: (4 + 14 * s.intensity) * v, rot: (2 + 6 * s.intensity) * v }; } },
  { id: "shake-no", kind: "loop", means: ["לא", "מסרב", "מתנגד", "shake head", "refuse"], on: ["text", "object", "joint"], dir: "none",
    pose: (_p, t, s) => ({ dx: (8 + 26 * s.intensity) * Math.sin(t * Math.PI * 2 * 2.2 * s.speed), rot: (1 + 3 * s.intensity) * Math.sin(t * Math.PI * 2 * 2.2 * s.speed) }) },
  { id: "pulse", kind: "loop", means: ["דופק", "לב", "חשוב", "heartbeat", "pulse"], on: ["text", "object", "joint"], dir: "none",
    pose: (_p, t, s) => { const c = (t * 1.1 * s.speed) % 1; const b = Math.exp(-((c - 0.1) ** 2) / 0.002) + 0.6 * Math.exp(-((c - 0.28) ** 2) / 0.002); const k = 1 + 0.08 * s.intensity * b; return { sx: k, sy: k }; } },
  { id: "flicker", kind: "loop", means: ["מהבהב", "לא יציב", "flicker"], on: ["text", "object"], dir: "none",
    pose: (_p, t, s) => ({ opacity: clamp(0.55 + 0.45 * Math.sign(noise(t * 9 * s.speed, 13) + 0.6 - s.intensity * 0.4)) }) },
  // Water and air.
  { id: "float", kind: "loop", means: ["צף", "קליל", "מרחף", "float", "light"], on: ["text", "object", "joint"], dir: "up",
    pose: (_p, t, s, k) => ({ dy: -(6 + 22 * s.intensity) * Math.sin(t * Math.PI * 2 * 0.45 * s.speed + k * 0.5), rot: (1 + 3 * s.intensity) * Math.sin(t * Math.PI * 2 * 0.3 * s.speed + k) }) },
  { id: "bob", kind: "loop", means: ["מתנדנד על המים", "בבריכה", "bob"], on: ["text", "object", "joint"], dir: "none",
    pose: (_p, t, s, k) => ({ dy: (4 + 14 * s.intensity) * Math.sin(t * Math.PI * 2 * 0.8 * s.speed + k * 0.7), rot: (1 + 4 * s.intensity) * Math.sin(t * Math.PI * 2 * 0.8 * s.speed + 1 + k * 0.7) }) },
  { id: "sink", kind: "state", means: ["שוקע", "יורד", "כבד", "sink", "heavy"], on: ["text", "object", "joint"], dir: "down",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const d = (80 + 300 * s.intensity) * easeIn(p); return { dx: x * d, dy: y * d, opacity: 1 - 0.5 * s.intensity * p }; } },
  { id: "rise", kind: "state", means: ["עולה", "מתרומם", "צומח", "rise", "grow up"], on: ["text", "object", "joint"], dir: "up",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const d = -(80 + 300 * s.intensity) * (1 - easeOut(p)); return { dx: x * d, dy: y * d, opacity: clamp(p * 2.5) }; } },
  { id: "dive", kind: "state", means: ["צולל", "קופץ למים", "נכנס בבת אחת", "dive"], on: ["text", "object"], dir: "down",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const arc = p < 0.3 ? -Math.sin((p / 0.3) * Math.PI / 2) * 0.25 : -0.25 + 1.25 * easeIn((p - 0.3) / 0.7); const d = (120 + 420 * s.intensity) * arc; return { dx: x * d + (y ? 30 * s.intensity * p : 0), dy: y * d, rot: 30 * s.intensity * easeIn(p) * (y >= 0 ? 1 : -1) }; } },
  { id: "splash", kind: "state", means: ["ניתז", "שפריץ", "פוגע", "splash", "impact"], on: ["text", "object"], dir: "none",
    pose: (p, t, s) => { const k = p < 0.15 ? 1 + 0.35 * s.intensity * Math.sin((p / 0.15) * Math.PI / 2) : 1 + 0.35 * s.intensity * (1 - spring((p - 0.15) / 0.85, 7)); return { sx: k, sy: 2 - k, dx: (1 - p) * 6 * s.intensity * noise(t * 25, 14) }; } },
  { id: "swim", kind: "state", means: ["שוחה", "חותר", "מתקדם במים", "swim", "paddle"], on: ["text", "object"], dir: "left",
    pose: (p, t, s) => { const [x, y] = vector(s.direction); const d = (140 + 420 * s.intensity) * (p - 0.5); return { dx: x * d, dy: y * d + (6 + 12 * s.intensity) * Math.sin(t * Math.PI * 2 * 1.4 * s.speed), rot: (2 + 4 * s.intensity) * Math.sin(t * Math.PI * 2 * 1.4 * s.speed + 1) }; } },
  { id: "drift", kind: "state", means: ["נסחף", "זורם", "drift", "flow"], on: ["text", "object", "joint"], dir: "right",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const d = (60 + 260 * s.intensity) * p; return { dx: x * d, dy: y * d }; } },
  { id: "sway", kind: "loop", means: ["מתנדנד", "רך", "נינוח", "sway"], on: ["text", "object", "joint"], dir: "none",
    pose: (_p, t, s, k) => ({ rot: (2 + 9 * s.intensity) * Math.sin(t * Math.PI * 2 * 0.5 * s.speed + k * 0.4) }) },
  // Entrances, exits, emphasis.
  { id: "fade-in", kind: "state", means: ["מופיע", "appear", "fade in"], on: ["text", "object", "joint"], dir: "none", pose: (p) => ({ opacity: ease(p) }) },
  { id: "fade-out", kind: "state", means: ["נעלם", "disappear", "fade out"], on: ["text", "object", "joint"], dir: "none", pose: (p) => ({ opacity: 1 - ease(p) }) },
  { id: "pop-in", kind: "state", means: ["קופץ פנימה", "פתאום", "pop"], on: ["text", "object"], dir: "none",
    pose: (p, _t, s) => { const k = p <= 0 ? 0 : 1 + (spring(p, 7) - 1) * (0.6 + 0.4 * s.intensity); return { sx: k, sy: k, opacity: clamp(p * 6) }; } },
  { id: "drop-in", kind: "state", means: ["נוחת", "נופל פנימה", "drop in"], on: ["text", "object"], dir: "down",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const d = -(300 + 700 * s.intensity) * (1 - spring(p, 6)); return { dx: x * d, dy: y * d, opacity: clamp(p * 5) }; } },
  { id: "slide-in", kind: "state", means: ["נכנס", "מגיע", "slide in"], on: ["text", "object"], dir: "left",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const d = -far(s) * (1 - easeOut(p)); return { dx: x * d, dy: y * d, opacity: clamp(p * 3) }; } },
  { id: "slide-out", kind: "state", means: ["יוצא", "הולך", "slide out"], on: ["text", "object"], dir: "right",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const d = far(s) * easeIn(p); return { dx: x * d, dy: y * d, opacity: 1 - clamp((p - 0.6) / 0.4) }; } },
  { id: "rush", kind: "state", means: ["ממהר", "מהר", "לחץ זמן", "rush", "hurry"], on: ["text", "object"], dir: "left",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const v = Math.sin(p * Math.PI); const d = far(s) * 1.4 * (easeIn(p) - 0.5); return { dx: x * d, dy: y * d, sx: 1 + (x ? 0.3 * s.intensity * v : 0), sy: 1 + (y ? 0.3 * s.intensity * v : 0) - (x ? 0.08 * v : 0) }; } },
  { id: "slow-down", kind: "state", means: ["מאט", "לא ממהרים", "בקצב שלו", "slow down"], on: ["text", "object"], dir: "left",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const d = -(100 + 300 * s.intensity) * (1 - easeOut(easeOut(p))); return { dx: x * d, dy: y * d }; } },
  { id: "grow", kind: "state", means: ["גדל", "מתחזק", "grow", "bigger"], on: ["text", "object", "joint"], dir: "none",
    pose: (p, _t, s) => { const k = lerp(1, 1 + 0.6 * s.intensity, ease(p)); return { sx: k, sy: k }; } },
  { id: "shrink", kind: "state", means: ["מתכווץ", "קטן", "מפחד", "shrink", "small"], on: ["text", "object", "joint"], dir: "none",
    pose: (p, _t, s) => { const k = lerp(1, 1 - 0.45 * s.intensity, ease(p)); return { sx: k, sy: k }; } },
  { id: "squash", kind: "state", means: ["נלחץ", "נמחץ", "פגיעה", "squash"], on: ["text", "object"], dir: "none",
    pose: (p, _t, s) => { const v = p < 0.2 ? Math.sin((p / 0.2) * Math.PI / 2) : 1 - spring((p - 0.2) / 0.8, 6); return { sy: 1 - 0.3 * s.intensity * v, sx: 1 + 0.2 * s.intensity * v }; } },
  { id: "stretch", kind: "state", means: ["נמתח", "מתארך", "stretch"], on: ["text", "object"], dir: "up",
    pose: (p, _t, s) => { const v = ease(p); const [x] = vector(s.direction); return x ? { sx: 1 + 0.5 * s.intensity * v } : { sy: 1 + 0.5 * s.intensity * v }; } },
  { id: "droop", kind: "state", means: ["נובל", "עצוב", "מושפל", "droop", "sad"], on: ["text", "object", "joint"], dir: "down",
    pose: (p, _t, s) => ({ rot: (10 + 40 * s.intensity) * ease(p), dy: 10 * s.intensity * ease(p) }) },
  { id: "perk", kind: "state", means: ["מזדקף", "מתעודד", "ער", "perk up"], on: ["text", "object", "joint"], dir: "up",
    pose: (p, _t, s) => ({ rot: -(10 + 40 * s.intensity) * spring(p, 6), dy: -10 * s.intensity * ease(p) }) },
  { id: "spin", kind: "state", means: ["מסתובב", "turn", "spin"], on: ["text", "object", "joint"], dir: "right",
    pose: (p, _t, s) => ({ rot: (s.direction === "left" ? -1 : 1) * 360 * Math.max(1, Math.round(s.intensity * 2)) * ease(p) }) },
  { id: "fall", kind: "state", means: ["נופל", "מאבד שליטה", "fall"], on: ["text", "object"], dir: "down",
    pose: (p, _t, s) => { const [x, y] = vector(s.direction); const d = far(s) * 1.6 * easeIn(p); return { dx: x * d, dy: y * d, rot: 25 * s.intensity * easeIn(p), opacity: 1 - clamp((p - 0.7) / 0.3) }; } },
  // Letters only.
  { id: "type-on", kind: "state", means: ["מוקלד", "נכתב", "type"], on: ["text"], dir: "none", pose: (p) => ({ opacity: p > 0 ? 1 : 0 }) },
  { id: "scatter", kind: "state", means: ["מתפרק", "מתפזר", "כאוס", "scatter", "falls apart"], on: ["text"], dir: "none",
    pose: (p, _t, s, k) => { const e = easeIn(p); return { dx: (60 + 260 * s.intensity) * noise(k * 3.3, 21) * e, dy: (60 + 260 * s.intensity) * noise(k * 5.1, 22) * e, rot: 60 * s.intensity * noise(k * 2.2, 23) * e, opacity: 1 - 0.6 * e }; } },
  { id: "gather", kind: "state", means: ["מתאחד", "מתחבר", "מסתדר", "gather", "comes together"], on: ["text"], dir: "none",
    pose: (p, _t, s, k) => { const e = 1 - easeOut(p); return { dx: (60 + 260 * s.intensity) * noise(k * 3.3, 31) * e, dy: (60 + 260 * s.intensity) * noise(k * 5.1, 32) * e, rot: 40 * s.intensity * noise(k * 2.2, 33) * e, opacity: clamp(p * 3) }; } },
];

export const VERBS: Record<string, Verb> = Object.fromEntries(V.map((v) => [v.id, v]));

export type MotionUse = { verb: string; start: number; seconds: number; intensity?: number; speed?: number; direction?: Direction };

/** The settings of one use, with defaults and limits. */
export function settings(m: MotionUse): MotionSettings {
  const v = VERBS[m.verb];
  return {
    intensity: clamp(m.intensity ?? 0.5),
    speed: clamp(m.speed ?? 1, 0.25, 4),
    seconds: Math.max(0.1, m.seconds),
    direction: m.direction && m.direction !== "none" ? m.direction : v?.dir ?? "none",
  };
}

/**
 * The pose of a target at time `t` (seconds in its shot) under all its motions. `k`: the letter's
 * index, `stagger`: seconds between letters (0 for an object). Moves add; scales and opacity multiply.
 */
export function poseAt(uses: MotionUse[], t: number, k = 0, stagger = 0): Pose {
  const out = { ...REST };
  for (const m of uses) {
    const v = VERBS[m.verb];
    if (!v) throw new Error(`unknown motion: ${m.verb}`);
    const s = settings(m);
    const local = t - m.start - k * stagger;
    let p: Partial<Pose>;
    if (v.kind === "state") {
      p = v.pose(clamp(local / s.seconds), Math.max(0, local), s, k);
    } else {
      if (local < 0 || local > s.seconds) continue;
      const env = Math.min(1, local / 0.15, (s.seconds - local) / 0.15);
      const raw = v.pose(local / s.seconds, local, s, k);
      p = { dx: (raw.dx ?? 0) * env, dy: (raw.dy ?? 0) * env, rot: (raw.rot ?? 0) * env, sx: 1 + ((raw.sx ?? 1) - 1) * env, sy: 1 + ((raw.sy ?? 1) - 1) * env, opacity: 1 + ((raw.opacity ?? 1) - 1) * env };
    }
    out.dx += p.dx ?? 0;
    out.dy += p.dy ?? 0;
    out.rot += p.rot ?? 0;
    out.sx *= p.sx ?? 1;
    out.sy *= p.sy ?? 1;
    out.opacity *= p.opacity ?? 1;
  }
  out.opacity = clamp(out.opacity);
  return out;
}

/** The catalogue the director reads: each verb, what it means, what it moves. */
export function verbCatalog() {
  return V.map((v) => `- ${v.id} (${v.kind}; on ${v.on.join("/")}; default direction ${v.dir}): ${v.means.join(", ")}`).join("\n");
}

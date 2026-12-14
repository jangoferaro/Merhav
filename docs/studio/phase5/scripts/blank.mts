// The three blank frames of the phase-4 conversation film (387-389): where, how long, and whether the
// film's own timing planned them. Reads the existing film; renders nothing new.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const [SRC, OUT] = process.argv.slice(2);
if (fs.existsSync(OUT)) throw new Error("fresh folder please");
fs.mkdirSync(OUT, { recursive: true });
const { ffmpegPath } = await import("/home/user/Merhav/server/modules/studio/video");
const { inspectTransition } = await import("/home/user/Merhav/server/modules/studio/sceneChoice");
const { openDb, setDb, db } = await import("/home/user/Merhav/server/db");
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('demo','דף','he','business',0)").run();
const { filmHtml } = await import("/home/user/Merhav/server/modules/studio/chatFilm");
const FF = ffmpegPath();
const FPS = 30, FROM = 372, TO = 404;

// The same made-up conversation as phase 4 (st4work/produce.mts, section 5): the same timing.
const t = {
  time: "23:40",
  messages: [
    { from: "customer" as const, text: "היי, אפשר מחברת עם האות מ׳ על הכריכה?" },
    { from: "business" as const, text: "בטח. כריכת בד ירוקה או חומה?" },
    { from: "customer" as const, text: "ירוקה. מתי מוכן?" },
    { from: "business" as const, text: "ביום חמישי. שלחתי לך אישור הזמנה." },
  ],
  close: { heavy: "השעה מאוחרת.", light: "ההזמנה כבר אצלנו." },
  caption: "שיחה פיקטיבית להדגמה",
  music: "none",
};
const { html, seconds } = filmHtml("demo", t as never);
const outAt = +html.match(/#stage\{animation:out \.4s ease ([\d.]+)s/)![1];
const finAt = +html.match(/#fin\{opacity:0;animation:fin \.7s cubic-bezier\(\.22,1,\.36,1\) ([\d.]+)s/)![1];

// Grey 90x160 frames, as the motion check reads them.
const probe = execFileSync(FF, ["-v", "error", "-i", SRC, "-vf", "scale=90:160,format=gray", "-f", "rawvideo", "pipe:1"], { maxBuffer: 256 << 20 });
const area = 90 * 160, total = probe.length / area;
const spread = (i: number) => {
  let lo = 255, hi = 0;
  for (let k = i * area; k < (i + 1) * area; k++) (lo = Math.min(lo, probe[k])), (hi = Math.max(hi, probe[k]));
  return hi - lo;
};
const blank: number[] = [];
for (let i = 0; i < total; i++) if (spread(i) < 10) blank.push(i);

// What the timing plans: the stage fades out over 0.4 s (CSS "ease"), then the mark fades in
// (cubic-bezier(.22,1,.36,1), 0.7 s). A frame is planned blank when, at its time, neither layer's
// opacity times its own measured contrast reaches the motion check's threshold (10 grey levels).
function bezier(x1: number, y1: number, x2: number, y2: number) {
  const c = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0, hi = 1;
    for (let i = 0; i < 60; i++) {
      const m = (lo + hi) / 2;
      c(x1, x2, m) < x ? (lo = m) : (hi = m);
    }
    return c(y1, y2, (lo + hi) / 2);
  };
}
const ease = bezier(0.25, 0.1, 0.25, 1), finEase = bezier(0.22, 1, 0.36, 1);
const stageC = spread(Math.floor((outAt - 0.2) * FPS)), finC = spread(Math.min(total - 1, Math.ceil((finAt + 1) * FPS)));
const planned: number[] = [];
const rows = [];
for (let f = FROM; f <= TO; f++) {
  const s = f / FPS;
  const stage = 1 - ease((s - outAt) / 0.4), fin = finEase((s - finAt) / 0.7);
  const plan = stage * stageC < 10 && fin * finC < 10;
  if (plan) planned.push(f);
  rows.push({ frame: f, t_s: +s.toFixed(3), measured_spread: spread(f), stage_opacity: +stage.toFixed(3), mark_opacity: +fin.toFixed(3), blank_measured: spread(f) < 10, blank_planned: plan });
}
const verdict = inspectTransition(blank, planned);

// Clips for a phone: the frames 372-404 at real speed, and four times slower.
const clip = (name: string, extra: string[]) =>
  execFileSync(FF, ["-v", "error", "-y", "-i", SRC, "-vf", `select=between(n\\,${FROM}\\,${TO}),setpts=N/${FPS}/TB${extra.length ? "*4" : ""},scale=720:1280`, "-an", "-r", String(FPS), "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p", "-movflags", "+faststart", path.join(OUT, name)]);
clip("blank-372-404-real.mp4", []);
clip("blank-372-404-slow4x.mp4", ["slow"]);
// Every frame of the window, small, in order (row by row, 11 per row).
execFileSync(FF, ["-v", "error", "-y", "-i", SRC, "-vf", `select=between(n\\,${FROM}\\,${TO}),scale=180:320,tile=11x3`, "-vframes", "1", path.join(OUT, "blank-372-404-frames.jpg")]);
const report = {
  source: SRC,
  fps: FPS,
  frames_total: total,
  seconds_film: seconds,
  blank_measured: blank,
  blank_first_s: blank.length ? +(blank[0] / FPS).toFixed(3) : null,
  blank_last_end_s: blank.length ? +((blank[blank.length - 1] + 1) / FPS).toFixed(3) : null,
  blank_duration_s: +(blank.length / FPS).toFixed(3),
  timing: { stage_fade_out: [outAt, +(outAt + 0.4).toFixed(2)], mark_fade_in: [finAt, +(finAt + 0.7).toFixed(2)], stage_contrast: stageC, mark_contrast: finC },
  blank_planned: planned,
  verdict,
  rows,
  clips: { real: "frames 372-404 (1.100 s) at 30 fps", slow: "same frames, 4x slower (4.400 s)" },
};
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ...report, rows: undefined }, null, 1));
process.exit(0);

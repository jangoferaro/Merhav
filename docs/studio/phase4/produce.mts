// Phase 4 production run, from the engine's own modules. Local only; no network, no keys.
import fs from "node:fs";
import path from "node:path";
import { execFileSync, execSync } from "node:child_process";
import { renderVectorFilm, copyOf, soundEvents } from "../../../server/modules/studio/vectorFilm";
import { motionSheet, frameFaults, filmFaults, pageFaults, slideOrderFaults } from "../../../server/modules/studio/frameCheck";
import { renderFrameStills, renderAnimation, measureText, fontCss } from "../../../server/modules/studio/render";
import { frame, ENGINE_FONTS, JOBS, type SceneId, type Options } from "../../../server/modules/studio/motionKit";
import { ffmpegPath } from "../../../server/modules/studio/video";

const OUT = process.argv[2];
if (fs.existsSync(OUT)) throw new Error("fresh folder please");
fs.mkdirSync(OUT, { recursive: true });
const FF = ffmpegPath();
const metrics: Record<string, unknown> = {};
const save = (p: string, x: unknown) => fs.writeFileSync(path.join(OUT, p), typeof x === "string" || Buffer.isBuffer(x) ? (x as string) : JSON.stringify(x, null, 2));

// Peak memory of node + chromium + ffmpeg, sampled every 200 ms.
let peak = 0;
const sampler = setInterval(() => {
  try {
    const kb = execSync("ps -eo rss,comm --no-headers").toString().split("\n").filter((l) => /node|chrom|headless|ffmpeg/.test(l)).reduce((a, l) => a + Number(l.trim().split(/\s+/)[0] || 0), 0);
    peak = Math.max(peak, kb);
  } catch {}
}, 200);

/** Where each sound starts, measured on the decoded track, against its frame. */
function soundOnsets(file: string, events: { t: number; kind: string }[]) {
  const pcm = execFileSync(FF, ["-v", "error", "-i", file, "-map", "0:a", "-ac", "1", "-ar", "48000", "-f", "f32le", "pipe:1"], { maxBuffer: 64 << 20 });
  const x = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4);
  return events.map((e) => {
    const from = Math.max(0, Math.round((e.t - 0.04) * 48000));
    let at = -1;
    for (let i = from; i < Math.min(x.length, from + 48000 * 0.2); i++) if (Math.abs(x[i]) > 0.02) { at = i; break; }
    return { kind: e.kind, frame: Math.round(e.t * 30), planned_ms: Math.round(e.t * 1000), heard_ms: at < 0 ? null : +((at / 48000) * 1000).toFixed(1), offset_ms: at < 0 ? null : +((at / 48000 - e.t) * 1000).toFixed(1) };
  });
}

const ACTIVE: Record<string, [number, number][]> = { print: [[16, 45], [62, 90]], notebook: [[8, 52], [56, 80], [94, 106]] };

async function reel(id: SceneId, o: Options = {}) {
  const dir = path.join(OUT, `reel-${id}`);
  fs.mkdirSync(dir);
  const film = path.join(dir, `${id}.mp4`);
  peak = 0;
  const r = await renderVectorFilm(id, o, film, "demo-business-01");
  const anchors = Object.values(JOBS[id].events).slice(0, 6);
  const m = await motionSheet(film, 180, { ffmpeg: FF, anchors, active: ACTIVE[id] });
  fs.writeFileSync(path.join(dir, "motion.jpg"), m.sheet);
  const sync = soundOnsets(film, soundEvents(id, "demo-business-01"));
  const probe = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height,r_frame_rate,nb_frames,duration", "-of", "json", film]).toString();
  const touch = JOBS[id].events.touch;
  save(`reel-${id}/report.json`, {
    copy: copyOf(id, o),
    check: r.check,
    motion: { ...m.report, delta: undefined, deltaAroundTouch: touch ? m.report.delta.slice(touch - 2, touch + 3) : null },
    sound: sync,
    streams: JSON.parse(probe).streams,
    render_ms: { picture: r.pictureMs, total: r.totalMs },
    bytes: r.bytes,
    peak_rss_mb: Math.round(peak / 1024),
  });
  metrics[id] = { render_s: +(r.totalMs / 1000).toFixed(1), picture_s: +(r.pictureMs / 1000).toFixed(1), mb: +(r.bytes / 1e6).toFixed(2), peak_rss_mb: Math.round(peak / 1024), faults: r.check.faults.length, sound: sync };
  return r;
}

// 1-2. Two reels through the engine.
const print = await reel("print");
const nb = await reel("notebook", { letter: "ש" });

// 3. Against the source: the reference film's print shot (frames 180-359) beside ours, at the cues.
{
  const dir = path.join(OUT, "compare-print");
  fs.mkdirSync(dir);
  const ref = process.env.STUDIO04_REEL ?? "Studio-04/examples/reel.mp4";
  const at = [0, 45, 46, 61, 91, 123, 179];
  const sel = (base: number) => at.map((f) => `eq(n\\,${base + f})`).join("+");
  execFileSync(FF, ["-v", "error", "-i", ref, "-vf", `select=${sel(180)},scale=270:480,tile=7x1:padding=4:color=white`, "-frames:v", "1", "-y", path.join(dir, "source.jpg")]);
  execFileSync(FF, ["-v", "error", "-i", path.join(OUT, "reel-print/print.mp4"), "-vf", `select=${sel(0)},scale=270:480,tile=7x1:padding=4:color=white`, "-frames:v", "1", "-y", path.join(dir, "engine.jpg")]);
  execFileSync(FF, ["-v", "error", "-i", path.join(dir, "source.jpg"), "-i", path.join(dir, "engine.jpg"), "-filter_complex", "vstack", "-y", path.join(dir, "source-top_engine-bottom.jpg")]);
  // The source has the package's own score; ours has the engine's sounds only.
  const streams = (f: string) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,duration", "-of", "json", f]).toString()).streams;
  save("compare-print/streams.json", { source: streams(ref), engine: streams(path.join(OUT, "reel-print/print.mp4")), frames: at });
}

// 4. Fault, fix, recheck.
{
  const dir = path.join(OUT, "fault-fix");
  fs.mkdirSync(dir);
  const real = [...print.check.faults.map((f) => ({ scene: "print", ...f })), ...nb.check.faults.map((f) => ({ scene: "notebook", ...f }))];
  save("fault-fix/real-faults.json", real);
  // A deliberate fault (marked as such): a longer call to action than the button holds, on the notebook.
  const bad: Options = { letter: "ש", cta: "בחרו את האות שלכם עכשיו" };
  const frames = [126, 150, 179];
  const pick = async (o: Options) => renderFrameStills({ frame: (f) => frame("notebook", f, o, ENGINE_FONTS), width: 1080, height: 1920, frames, head: fontCss("he"), scale: 0.5 });
  const before = await pick(bad);
  const beforeFaults = before.marks.map((m) => frameFaults(m, copyOf("notebook", { cta: "בחרו אות" })));
  fs.writeFileSync(path.join(dir, "before-179.jpg"), before.images[2]);
  // The fix: the brief's words, back in the button (the check found both the size and the wording).
  const good: Options = { letter: "ש" };
  const after = await pick(good);
  const afterFaults = after.marks.map((m) => frameFaults(m, copyOf("notebook", good)));
  fs.writeFileSync(path.join(dir, "after-179.jpg"), after.images[2]);
  execFileSync(FF, ["-v", "error", "-i", path.join(dir, "before-179.jpg"), "-i", path.join(dir, "after-179.jpg"), "-filter_complex", "hstack", "-y", path.join(dir, "before_after.jpg")]);
  save("fault-fix/report.json", {
    deliberate: true,
    note: "DELIBERATE TEST (in addition to the real faults, which are in real-faults.json): a wrong call to action set on purpose, to prove the check finds it and the recheck clears it.",
    source: { scene: "notebook", cta: bad.cta, brief_cta: JOBS.notebook.cta },
    frames,
    before: beforeFaults,
    fix: "the brief's call to action ('בחרו אות'), set by the person running the check, not by a model",
    after: afterFaults,
    recheck_clear: afterFaults.every((x) => x.length === 0),
  });
}

// 5. A conversation film (made-up chat), its motion sheet.
{
  const dir = path.join(OUT, "chat");
  fs.mkdirSync(dir);
  const { openDb, setDb, db } = await import("../../../server/db");
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('demo','דף','he','business',0)").run();
  const { filmHtml } = await import("../../../server/modules/studio/chatFilm");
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
  const { html, seconds } = filmHtml("demo", t);
  const film = path.join(dir, "chat.mp4");
  const t0 = Date.now();
  await renderAnimation(html, 1080, 1920, seconds, film);
  const total = Math.round(seconds * 30);
  const m = await motionSheet(film, Math.min(total, 1800), { ffmpeg: FF });
  fs.writeFileSync(path.join(dir, "motion.jpg"), m.sheet);
  save("chat/report.json", { note: "Made-up conversation (a fictitious brief). Silent: the check reads the picture only.", seconds, render_s: (Date.now() - t0) / 1000, motion: { ...m.report, delta: undefined } });

  // 6. A single post and a carousel, measured as pages.
  const { imageHtml } = await import("../../../server/modules/studio/templates");
  const post = imageHtml("post", { headline: "האות שלך על הכריכה", sub: "כריכת מחברות אישיות, בד והטבעה של אות אחת", cta: "בחרו אות", business: "דף" }, { market: "he", color: "#20302a", accent: "#b5562c", layout: "bold", fonts: fontCss("he"), paper: "#efe6d6", ink: "#20302a" }, null);
  const p = await measureText(post, 1080, 1350);
  fs.mkdirSync(path.join(OUT, "post"));
  fs.writeFileSync(path.join(OUT, "post/post.jpg"), p.image);
  save("post/report.json", { samples: [0], runs: p.runs.length, faults: pageFaults(p.runs, 1080, 1350) });
  const { slideHtml } = await import("../../../server/modules/carousel");
  const ct = {
    cover: { title: "שלושה דברים לפני שבוחרים כריכה", sub: "מדריך קצר" },
    points: [
      { title: "בד או נייר", text: "בד מחזיק יותר שנים. *נייר* קל יותר." },
      { title: "אות אחת", text: "אות אחת על הכריכה *נקראת מרחוק*." },
      { title: "צבע", text: "ירוק כהה מסתיר טביעות אצבע." },
    ],
    end: { title: "רוצים לנסות?", text: "כתבו לנו איזו אות." },
    caption: "",
    coverImage: "",
  };
  fs.mkdirSync(path.join(OUT, "carousel"));
  const slides = [];
  for (let i = 0; i < ct.points.length + 2; i++) {
    const s = await measureText(slideHtml("demo", ct, i), 1080, 1350);
    fs.writeFileSync(path.join(OUT, `carousel/slide-${i + 1}.jpg`), s.image);
    slides.push(s.runs);
  }
  save("carousel/report.json", { slides: slides.length, faults: slides.map((r, i) => ({ slide: i + 1, faults: pageFaults(r, 1080, 1350) })), order: slideOrderFaults(slides), order_shuffled_test: slideOrderFaults([slides[1], slides[0], ...slides.slice(2)]) });
}

clearInterval(sampler);
save("metrics.json", metrics);
console.log(JSON.stringify(metrics, null, 1));
process.exit(0);

// Phase 5: the box in two (and three) real brand kits, A -> B -> A in one process. Local only:
// in-memory database, a scratch data folder, synthetic businesses, no network, no keys.
import fs from "node:fs";
import path from "node:path";
import { execFileSync, execSync } from "node:child_process";

const OUT = process.argv[2];
if (fs.existsSync(OUT)) throw new Error("fresh folder please");
fs.mkdirSync(OUT, { recursive: true });
process.env.DATA_DIR = path.join(OUT, "data"); // before the modules read it

const { openDb, setDb, db } = await import("/home/user/Merhav/server/db");
setDb(openDb(":memory:"));
const { saveUpload } = await import("/home/user/Merhav/server/modules/studio/index");
const { saveBrandKit } = await import("/home/user/Merhav/server/modules/brandkit");
const { renderFrameStills } = await import("/home/user/Merhav/server/modules/studio/render");
const { ffmpegPath } = await import("/home/user/Merhav/server/modules/studio/video");
const VB = await import("/home/user/Merhav/server/modules/studio/vectorBrand");
const { renderVectorFilm } = await import("/home/user/Merhav/server/modules/studio/vectorFilm");
const { gateScene } = await import("/home/user/Merhav/server/modules/studio/sceneChoice");
const { mixSfx } = await import("/home/user/Merhav/server/modules/studio/sfx");
const FF = ffmpegPath();
const save = (p: string, x: unknown) => fs.writeFileSync(path.join(OUT, p), typeof x === "string" || Buffer.isBuffer(x) ? (x as string) : JSON.stringify(x, null, 2));

let peak = 0;
const sampler = setInterval(() => {
  try {
    const kb = execSync("ps -eo rss,comm --no-headers").toString().split("\n").filter((l) => /node|chrom|headless|ffmpeg/.test(l)).reduce((a, l) => a + Number(l.trim().split(/\s+/)[0] || 0), 0);
    peak = Math.max(peak, kb);
  } catch {}
}, 200);

// ---- Three synthetic businesses, each with a logo I drew for this test (shapes only). ----
const LOGOS: Record<string, string> = {
  A: `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="220"><rect x="300" y="10" width="200" height="200" rx="40" fill="#1d5c4a"/><path d="M340 160 L400 60 L460 160 Z" fill="#f3e3c3"/><circle cx="400" cy="128" r="18" fill="#d9824b"/></svg>`,
  B: `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="220"><g transform="translate(400 110)"><polygon points="0,-100 87,-50 87,50 0,100 -87,50 -87,-50" fill="#7a1f3d"/><rect x="-55" y="-14" width="110" height="28" fill="#ffd34d"/><rect x="-14" y="-55" width="28" height="110" fill="#ffd34d"/></g></svg>`,
  C: `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="220"><circle cx="330" cy="110" r="90" fill="#123a8c"/><circle cx="470" cy="110" r="90" fill="#3fa7d6" fill-opacity=".85"/></svg>`,
};
async function png(svg: string) {
  const r = await renderFrameStills({ frame: () => svg, width: 800, height: 220, frames: [0], scale: 1, png: true });
  return r.images[0];
}
const ws = (id: string, name: string) => db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?, 'he', 'pro', 0)").run(id, name);
const KITS = {
  A: { name: "דף ירוק", font: "frank-ruhl-libre", bodyFont: "assistant", motion: "lyrical", palette: { primary: "#1d5c4a", secondary: "#2f7a61", accent: "#d9824b", ink: "#13211c", paper: "#f6eedd" } },
  B: { name: "כתר אדום", font: "rubik", bodyFont: "rubik", motion: "snap", palette: { primary: "#7a1f3d", secondary: "#a33a5a", accent: "#ffd34d", ink: "#1e0b12", paper: "#fff8ea" } },
  C: { name: "שתי טיפות", font: "ibm-plex-sans-hebrew", bodyFont: "ibm-plex-sans-hebrew", motion: "snap", palette: { primary: "#123a8c", secondary: "#3fa7d6", accent: "#f2b134", ink: "#0b1530", paper: "#f2f6fb" } },
} as const;
const W: Record<string, string> = {};
for (const k of ["A", "B", "C"] as const) {
  const id = `biz-${k.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}`;
  W[k] = id;
  ws(id, `עסק בדיקה ${k}`);
  const logoPng = await png(LOGOS[k]);
  fs.writeFileSync(path.join(OUT, `logo-${k}.png`), logoPng);
  const m = saveUpload(id, `logo-${k}.png`, logoPng.toString("base64"));
  saveBrandKit(id, { ...KITS[k], logoMediaId: m.id } as never);
  VB.verifyOffer(id, "custom-folding-carton");
}

// The brief and the choice made by an isolated agent in the selection test (a7): same content for every kit.
const briefs = JSON.parse(fs.readFileSync(process.argv[3], "utf8")) as { id: string; text: string }[];
const decisions = JSON.parse(fs.readFileSync(process.argv[4], "utf8")) as { id: string; scene: string; reason: string; evidence: string }[];
const a7 = briefs.find((b) => b.id === "a7")!.text;
const d7 = decisions.find((d) => d.id === "a7")!;

const runs: Record<string, any> = {};
process.env.STUDIO_VECTOR = "on"; // this process only
for (const [tag, k] of [["A1", "A"], ["B", "B"], ["A2", "A"], ["C", "C"]] as const) {
  const t0 = Date.now();
  const r = await VB.makeBrandedFilm(W[k], a7, d7);
  if (!r.film) throw new Error(`${tag}: ${JSON.stringify(r.route)}`);
  const to = path.join(OUT, `box-${tag}.mp4`);
  fs.copyFileSync(r.film.file, to);
  runs[tag] = { business: W[k], route: r.route, ms: Date.now() - t0, assets: r.film.assets, cacheKey: r.film.cacheKey, faults: r.film.check.faults, readable: r.film.check.readable, events: r.film.events.map((e: any) => ({ t: e.t, kind: e.kind })), file: to };
}

// ---- Pixels of fixed frames ----
const FIXED = [0, 40, 90, 125, 179];
function frameRgb(file: string, f: number) {
  return execFileSync(FF, ["-v", "error", "-i", file, "-vf", `select=eq(n\\,${f}),scale=270:480`, "-vframes", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], { maxBuffer: 16 << 20 });
}
const diff = (a: Buffer, b: Buffer) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return +(s / a.length).toFixed(3);
};
const pixels = FIXED.map((f) => {
  const a1 = frameRgb(runs.A1.file, f), a2 = frameRgb(runs.A2.file, f), b = frameRgb(runs.B.file, f);
  return { frame: f, A1_vs_A2: diff(a1, a2), A1_vs_B: diff(a1, b) };
});

// ---- Sound signature: which business's signature is in each film? ----
function pcm(file: string, from: number, secs: number) {
  const b = execFileSync(FF, ["-v", "error", "-ss", String(from), "-t", String(secs), "-i", file, "-map", "0:a", "-ac", "1", "-ar", "48000", "-f", "f32le", "pipe:1"], { maxBuffer: 64 << 20 });
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
}
const corr = (x: Float32Array, y: Float32Array) => {
  const n = Math.min(x.length, y.length);
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < n; i++) (xy += x[i] * y[i]), (xx += x[i] * x[i]), (yy += y[i] * y[i]);
  return +(xy / Math.sqrt(xx * yy || 1)).toFixed(4);
};
const blank = path.join(OUT, "blank.mp4");
execFileSync(FF, ["-v", "error", "-f", "lavfi", "-i", "color=c=black:s=270x480:r=30:d=6", "-c:v", "libx264", "-pix_fmt", "yuv420p", blank]);
const refs: Record<string, Float32Array> = {};
const sigAt: Record<string, number> = {};
for (const k of ["A", "B", "C"]) {
  const t = runs[k === "A" ? "A1" : k].events.find((e: any) => e.kind === "sig").t;
  sigAt[k] = t;
  const ref = path.join(OUT, `sig-${k}.mp4`);
  await mixSfx(blank, [{ t, kind: "sig", seed: W[k] }], ref, 6, false);
  refs[k] = pcm(ref, t, 1.5);
  fs.rmSync(ref);
}
const signature = Object.fromEntries(
  ["A1", "B", "A2", "C"].map((tag) => {
    const k = tag[0];
    const got = pcm(runs[tag].file, sigAt[k], 1.5);
    const scores = Object.fromEntries(["A", "B", "C"].map((r) => [r, corr(got, refs[r])]));
    const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];
    return [tag, { scores, detected: best, expected: k, ok: best === k }];
  }),
);

// ---- Isolation and edge cases (no rendering) ----
const iso = {
  assets_A1_eq_A2: JSON.stringify(runs.A1.assets) === JSON.stringify(runs.A2.assets),
  assets_shared_A_B: runs.A1.assets.filter((x: string) => runs.B.assets.includes(x)),
  cacheKey_A1_eq_A2: runs.A1.cacheKey === runs.A2.cacheKey,
  cacheKey_A_ne_B: runs.A1.cacheKey !== runs.B.cacheKey,
  same_words_all: new Set(["A1", "B", "A2", "C"].map((t) => JSON.stringify((db().prepare("SELECT title, caption FROM media WHERE workspace_id = ? AND kind = 'video'").all(runs[t].business) as any[])[0]))).size,
};
const edge: Record<string, unknown> = {};
const mk = (tag: string, kit: Record<string, unknown>, offer = true, raw?: string) => {
  const id = `edge-${tag}`;
  ws(id, `עסק ${tag}`);
  if (raw) db().prepare("UPDATE workspaces SET brand_kit = ? WHERE id = ?").run(raw, id);
  else saveBrandKit(id, kit as never);
  if (offer) VB.verifyOffer(id, "custom-folding-carton");
  return id;
};
const logoOf = (k: string) => JSON.parse((db().prepare("SELECT brand_kit FROM workspaces WHERE id = ?").get(W[k]) as any).brand_kit).logoMediaId;
edge.missing_logo = VB.routeFor(mk("nologo", { ...KITS.A }), a7, d7).route;
// A logo that is not a raster image the business uploaded: another business's media id.
edge.logo_of_other_business = VB.routeFor(mk("otherlogo", {}, true, JSON.stringify({ ...KITS.A, logoMediaId: logoOf("B") })), a7, d7).route;
// A font the kit names that is not here.
for (const [tag, font] of [["nofont", "font-that-is-not-installed"], ["latinfont", "anton"]] as const) {
  const id = mk(tag, { ...KITS.A });
  const m = saveUpload(id, "l.png", fs.readFileSync(path.join(OUT, "logo-A.png")).toString("base64"));
  db().prepare("UPDATE workspaces SET brand_kit = ? WHERE id = ?").run(JSON.stringify({ ...KITS.A, font, logoMediaId: m.id }), id);
  edge[`font_unavailable_${tag}`] = VB.routeFor(id, a7, d7).route;
}
{
  const id = mk("lowc", { ...KITS.A, palette: { ...KITS.A.palette, ink: "#bfb6a6" } });
  const m = saveUpload(id, "l.png", fs.readFileSync(path.join(OUT, "logo-A.png")).toString("base64"));
  saveBrandKit(id, { logoMediaId: m.id } as never);
  edge.low_contrast = VB.routeFor(id, a7, d7).route;
}
{
  const id = mk("nooffer", { ...KITS.A }, false);
  const m = saveUpload(id, "l.png", fs.readFileSync(path.join(OUT, "logo-A.png")).toString("base64"));
  saveBrandKit(id, { logoMediaId: m.id } as never);
  edge.missing_service_code = VB.routeFor(id, a7, d7).route;
  let threw = "";
  try {
    VB.verifyOffer(id, "anything-else");
  } catch (e) {
    threw = (e as Error).message;
  }
  edge.unknown_service_code = threw;
}
{
  // Business A's brief carrying business B's kit facts: the host refuses.
  const bk = VB.brandFor(W.B) as any, ak = VB.brandFor(W.A) as any;
  edge.kit_of_other_business = gateScene(VB.localCtx({ [W.A]: ak.assets, [W.B]: bk.assets }), { text: a7, owner: W.A, offerId: "custom-folding-carton", offerVerified: true, format: "reel-916", frames: 180, fps: 30, kit: bk.facts }, d7 as never);
}
edge.agent_declined = VB.routeFor(W.A, a7, { ...d7, scene: "original" } as never).route;
edge.wrong_scene_for_service = VB.routeFor(W.A, a7, { ...d7, scene: "print" } as never).route;
edge.evidence_not_in_brief = VB.routeFor(W.A, a7, { ...d7, evidence: "קופסאות עץ" } as never).route;
// The flag off: the same request stays on the usual route.
delete process.env.STUDIO_VECTOR;
edge.flag_off = VB.routeFor(W.A, a7, d7).route;
let offFilm: unknown;
offFilm = (await VB.makeBrandedFilm(W.A, a7, d7)).route;
edge.flag_off_makeBrandedFilm = offFilm;
process.env.STUDIO_VECTOR = "on";

// ---- My own brief, the agent's own choice (no scene given by hand) ----
const own = JSON.parse(fs.readFileSync(process.argv[5], "utf8"));
const ownBrief = JSON.parse(fs.readFileSync(process.argv[6], "utf8"))[0].text;
const ownRun = await VB.makeBrandedFilm(W.C, ownBrief, own);
fs.copyFileSync(ownRun.film!.file, path.join(OUT, "own-brief-C.mp4"));

// ---- The notebook in kit B: brand colours and font; the ordered letter is not the logo ----
const nbB = VB.brandFor(W.B) as any;
const nb = await renderVectorFilm("notebook", { kit: nbB.kit, letter: "מ" }, path.join(OUT, "notebook-B.mp4"), W.B, { css: nbB.css });
const nbA = VB.brandFor(W.A) as any;
const nb2 = await renderVectorFilm("notebook", { kit: nbA.kit, letter: "מ" }, path.join(OUT, "notebook-A.mp4"), W.A, { css: nbA.css });

// ---- A sheet: the same frames, A / B / C ----
for (const f of [0, 60, 100, 179]) {
  const parts = ["A1", "B", "C"].map((t) => path.join(OUT, `f${f}-${t}.png`));
  ["A1", "B", "C"].forEach((t, i) => execFileSync(FF, ["-v", "error", "-y", "-i", runs[t].file, "-vf", `select=eq(n\\,${f}),scale=360:640`, "-vframes", "1", parts[i]]));
}
execFileSync(FF, ["-v", "error", "-y", ...[0, 60, 100, 179].flatMap((f) => ["A1", "B", "C"].flatMap((t) => ["-i", path.join(OUT, `f${f}-${t}.png`)])), "-filter_complex", `xstack=inputs=12:layout=${[0, 1, 2, 3].flatMap((r) => [0, 1, 2].map((c) => `${c * 360}_${r * 640}`)).join("|")}`, path.join(OUT, "sheet-ABC.jpg")]);
for (const f of fs.readdirSync(OUT)) if (/^f\d+-/.test(f)) fs.rmSync(path.join(OUT, f));
fs.rmSync(blank);

clearInterval(sampler);
const report = {
  runs: Object.fromEntries(Object.entries(runs).map(([k, v]) => [k, { ...v, file: path.basename(v.file) }])),
  pixels,
  signature,
  isolation: iso,
  edge,
  own: { brief: ownBrief, decision: own, route: ownRun.route, faults: ownRun.film?.check.faults, events: ownRun.film?.events },
  notebook: { B: { faults: nb.check.faults, ms: nb.totalMs }, A: { faults: nb2.check.faults } },
  metrics: { peakRssMB: Math.round(peak / 1024), node: process.version, cpus: (await import("node:os")).cpus().length, memGB: +((await import("node:os")).totalmem() / 2 ** 30).toFixed(1), method: "one tsx process, shared Chromium, serial queue; synthetic businesses in an in-memory DB; STUDIO_VECTOR set inside this process only; STUDIO_SFX=synth, no keys" },
};
save("report.json", report);
console.log(JSON.stringify(report, null, 1));
process.exit(0);

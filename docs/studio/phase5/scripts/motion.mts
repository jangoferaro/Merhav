// Motion experiment: the same brand, the same box, only the timing changes (lyrical vs snap). Silent pair,
// sides drawn at random, the key kept in a separate file. Local only.
import fs from "node:fs";
import path from "node:path";
import { randomInt } from "node:crypto";
import { execFileSync } from "node:child_process";
const [OUT, KEYDIR, LOGO] = process.argv.slice(2);
if (fs.existsSync(OUT)) throw new Error("fresh folder please");
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(KEYDIR, { recursive: true });
process.env.DATA_DIR = path.join(OUT, "data");
const { openDb, setDb, db } = await import("/home/user/Merhav/server/db");
setDb(openDb(":memory:"));
const { saveUpload } = await import("/home/user/Merhav/server/modules/studio/index");
const { saveBrandKit } = await import("/home/user/Merhav/server/modules/brandkit");
const VB = await import("/home/user/Merhav/server/modules/studio/vectorBrand");
const { renderVectorFilm } = await import("/home/user/Merhav/server/modules/studio/vectorFilm");
const { ffmpegPath } = await import("/home/user/Merhav/server/modules/studio/video");
const FF = ffmpegPath();
const id = "biz-motion";
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?, 'he', 'pro', 0)").run(id, "עסק בדיקה");
const m = saveUpload(id, "logo.png", fs.readFileSync(LOGO).toString("base64"));
saveBrandKit(id, { name: "דף ירוק", font: "frank-ruhl-libre", bodyFont: "assistant", motion: "lyrical", palette: { primary: "#1d5c4a", secondary: "#2f7a61", accent: "#d9824b", ink: "#13211c", paper: "#f6eedd" }, logoMediaId: m.id } as never);
const b = VB.brandFor(id);
if (!b.ok) throw new Error(b.reason);
const res: Record<string, unknown> = {};
for (const r of ["lyrical", "snap"] as const) {
  const out = path.join(OUT, `_${r}.mp4`);
  const x = await renderVectorFilm("box", { kit: { ...b.kit, rhythm: r }, rhythm: r }, out, id, { css: b.css, silent: true });
  res[r] = { faults: x.check.faults, readable: x.check.readable };
}
const leftIs = randomInt(2) ? "lyrical" : "snap";
const rightIs = leftIs === "lyrical" ? "snap" : "lyrical";
execFileSync(FF, ["-v", "error", "-y", "-i", path.join(OUT, `_${leftIs}.mp4`), "-i", path.join(OUT, `_${rightIs}.mp4`), "-filter_complex", "[0:v]scale=540:960[l];[1:v]scale=540:960[r];[l][r]hstack=inputs=2,pad=1100:960:(ow-iw)/2:0:color=white", "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", path.join(OUT, "pair-silent.mp4")]);
fs.rmSync(path.join(OUT, "_lyrical.mp4"));
fs.rmSync(path.join(OUT, "_snap.mp4"));
fs.rmSync(path.join(OUT, "data"), { recursive: true });
fs.writeFileSync(path.join(KEYDIR, "motion-key.json"), JSON.stringify({ left: leftIs, right: rightIs, checks: res, drawn: "crypto.randomInt(2)", at: new Date().toISOString() }, null, 2));
fs.writeFileSync(path.join(OUT, "pair.json"), JSON.stringify({ question: "באיזה צד היה ברור יותר איך הדף הופך לקופסה ממותגת?", answers: ["ימין", "שמאל", "תיקו", "אף אחד"], note: "Same brand, same words, same frames (6 s, 30 fps); only the timing differs. Silent. The key is in a separate folder." }, null, 2));
console.log("done", JSON.stringify(res));
process.exit(0);

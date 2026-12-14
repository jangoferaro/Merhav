import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { createVisionReviewer, serverGates } from "../../../server/modules/studio/visionCritic";
const A = "out-01", B = "out-03", D = `${B}/fault-fix-real`;
fs.mkdirSync(D);
const grab = (file: string, f: number, out: string) => execFileSync("ffmpeg", ["-v", "error", "-y", "-i", file, "-vf", `select=eq(n\\,${f}),scale=540:960`, "-frames:v", "1", out]);
const cases = [["print", 0], ["print", 85], ["notebook", 6]] as const;
for (const [id, f] of cases) {
  grab(`${A}/reel-${id}/${id}.mp4`, f, `${D}/${id}-${f}-before.jpg`);
  grab(`${B}/reel-${id}/${id}.mp4`, f, `${D}/${id}-${f}-after.jpg`);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", `${D}/${id}-${f}-before.jpg`, "-i", `${D}/${id}-${f}-after.jpg`, "-filter_complex", "hstack", `${D}/${id}-${f}-before_after.jpg`]);
}
const rep = (d: string, id: string) => JSON.parse(fs.readFileSync(`${d}/reel-${id}/report.json`, "utf8")).check;
fs.copyFileSync(`${A}/reel-print/motion.jpg`, `${D}/source-review-sheet-print.jpg`);
fs.writeFileSync(`${D}/report.json`, JSON.stringify({
  source: { run: A, print: rep(A, "print"), notebook: rep(A, "notebook") },
  faults: [
    { scene: "print", frames: "0-2 and 84-87", fault: "the stamp enters the headline's line box (at 0 its handle is ~15 px into the line under the final ך; at 84-87 the lifting, fading stamp)", fix: "engine setting for this scene: headline 34 px higher (24 px left one frame, 87, at 8% opacity; raised again)" },
    { scene: "notebook", frames: "2-13", fault: "the headline slid in from 30 px inside the right margin while it faded in", fix: "it now slides in from inside the margin and settles on it" },
  ],
  fix_by: "code change by the studio, checked by the frame check; no model decided it",
  recheck: { run: B, print: rep(B, "print"), notebook: rep(B, "notebook") },
}, null, 2));

// The vision critic, with a mocked answer: no request leaves, no key is read.
const sheet = fs.readFileSync(`${B}/reel-print/motion.jpg`);
const samples = JSON.parse(fs.readFileSync(`${B}/reel-print/report.json`, "utf8")).motion.samples;
const brief = "הדגמה פיקטיבית: חנות לחותמות לוגו לעסקים. הבריף פיקטיבי.";
let calls = 0;
const mock = createVisionReviewer(async (body) => {
  calls++;
  return { status: "completed", output_text: JSON.stringify({ findings: [{ frame: samples[2], problem: "meaning", evidence: "הדובדבנים נראים כציור על השקית ולא בהכרח כלוגו של לקוח", change: "להחליף את הסימן בלוגו לדוגמה שמסומן כדוגמה" }] }) };
});
const gates = serverGates();
const out = {
  server_gates_now: { ...gates, model: gates.model ? "(set)" : "" },
  default_call: await createVisionReviewer(async () => { calls++; return {}; })({ ...gates, jpeg: sheet, samples, brief, model: "mock" }),
  mocked_call: await mock({ enabled: true, approvedSynthetic: true, budgetApproved: true, delivery: "local-preview", model: "mock-model", jpeg: sheet, samples, brief }),
  second_call_same_reviewer: await mock({ enabled: true, approvedSynthetic: true, budgetApproved: true, delivery: "local-preview", model: "mock-model", jpeg: sheet, samples, brief }),
  sender_calls: calls,
  note: "Mocked answer. Nothing was sent; no key was read. Advice is shown as text only and changes nothing.",
};
fs.mkdirSync(`${B}/critic-mock`);
fs.writeFileSync(`${B}/critic-mock/result.json`, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1).slice(0, 1500));

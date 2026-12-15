/**
 * 7D.6: the 02 run (חרסית, 7D.5-D professional track) replayed locally, free, on this code.
 *
 * Every tool call Tamar made is run again with her own recorded input, in her order, by the product's own tools
 * (designTools, the same ones the agent loop runs). Nothing is decided here: no concept, no text, no layout, no
 * value. The only things not run again are the paid model calls, replaced by what they returned in the run:
 *   - ask_concept_team: the concepts Alon and Adi returned (saved in the run's records) are stored as they were;
 *   - Tamar's own turns: her recorded tool inputs are used as they were.
 * Two ids are mapped, not chosen: the owner's photo gets a new media id when it is saved again (the photo is the
 * same file: its asset id 2a234807b9cb3e0753beddb7 is the run's), and the job gets a new job id.
 * The run stopped after the refused compose_layers; so does this replay (no critique: that is a paid call).
 *
 *   npx tsx scripts/studio-lab/phase7d6/replay02.mts <photo dir: business.json, brief.txt, photo.jpg> <out dir>
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const RUNDIR = path.join(ROOT, "docs/agents-audit/7d5/D/run02");
const INPUT = path.resolve(process.argv[2] ?? "/home/user/Merhav-staging/scripts/studio-lab/phase7d4ad/input/02");
const OUT = path.resolve(process.argv[3] ?? path.join(ROOT, "docs/agents-audit/7d6/replay02"));
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "replay02-"));
process.env.DATA_DIR = tmp;
process.env.ANTHROPIC_API_KEY = "replay-no-model-call";
delete process.env.OPENAI_API_KEY;
const { ENV } = await import("../../../server/env");
ENV.dataDir = tmp;
const { db } = await import("../../../server/db");
const { saveUpload, getMedia, mediaPath } = await import("../../../server/modules/studio");
const { presetDelivery, openJob, linkDirections, logConcept } = await import("../../../server/modules/design/adJob");
const { recordRetrieved } = await import("../../../server/modules/design/concepts");
const { designTools } = await import("../../../server/modules/design/tools");
const { llm } = await import("../../../server/llm");

// No model may be called: any call fails loudly.
const refuse = () => { throw new Error("replay: a model call was attempted"); };
(llm().beta.messages as unknown as { stream: unknown; create: unknown }).stream = refuse;
(llm().beta.messages as unknown as { stream: unknown; create: unknown }).create = refuse;
(llm().messages as unknown as { create: unknown; stream: unknown }).create = refuse;
(llm().messages as unknown as { create: unknown; stream: unknown }).stream = refuse;

const turn = JSON.parse(fs.readFileSync(path.join(RUNDIR, "turn.json"), "utf8")) as { events: { type: string; name?: string; input?: Record<string, unknown>; preview?: string }[] };
const records = JSON.parse(fs.readFileSync(path.join(RUNDIR, "records.json"), "utf8")) as { jobs: Record<string, string>[]; directions: Record<string, unknown>[] };
const biz = JSON.parse(fs.readFileSync(path.join(INPUT, "business.json"), "utf8")) as { market: string; name: string; about: string } & Record<string, unknown>;
const { market, name, about, ...profile } = biz;

const ws = "x7d4ad-02";
db().prepare("INSERT OR IGNORE INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(ws, name, about, market, Date.now(), JSON.stringify(profile));
presetDelivery(ws, { platform: "instagram_feed", format: "portrait" });
const photo = fs.readFileSync(path.join(INPUT, "photo.jpg"));
const media = saveUpload(ws, `owner photo ${new Date().toISOString().slice(0, 10)} 1`, photo.toString("base64"), { from: "owner" });
const RUN_MEDIA = "4298f9a4-0e00-4365-8873-f6df1aefd745";
const mapIds = (o: unknown): unknown => (Array.isArray(o) ? o.map(mapIds) : o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === RUN_MEDIA ? media.id : mapIds(v)])) : o);

const tools = designTools(ws, "designer") as unknown as { name: string; run: (i: unknown) => Promise<string>; schema: { parse(v: unknown): unknown } }[];
const log: { step: number; tool: string; input: unknown; result: string; inRun: string }[] = [];
const calls = turn.events.filter((e) => e.type === "tool");
const results = turn.events.filter((e) => e.type === "tool_result");
let k = 0;
for (const c of calls) {
  k++;
  const inRun = results.find((r, i) => r.name === c.name && i >= 0 && !log.some((l) => l.inRun === r.preview && l.tool === c.name))?.preview ?? "";
  if (c.name === "ask_concept_team" && process.argv.includes("--capture-team")) {
    // What Alon and Adi received: the product's own conceptTeam builds its prompt; the model call is stopped and
    // what it would have sent is written down (system, prompt, pictures, references). Nothing is sent.
    const C = await import("../../../server/modules/design/concepts");
    let sent: Record<string, unknown> | null = null;
    (llm().messages as unknown as { parse: unknown }).parse = (p: Record<string, unknown>) => { sent = p; throw new Error("captured"); };
    const ci = c.input as { question: string; principle?: string; emotion?: string; composition?: string; execution?: string };
    await C.conceptTeam(ws, openJob(ws)!, ci.question, { principle: ci.principle, emotion: ci.emotion, composition: ci.composition, execution: ci.execution }).catch(() => null);
    const msg = (sent as unknown as { system?: unknown; messages: { content: unknown }[]; max_tokens?: number; model?: string }) ?? null;
    const raw = msg?.messages?.[0]?.content;
    const blocks = (typeof raw === "string" ? [{ type: "text", text: raw }] : (raw as { type: string; text?: string }[])) ?? [];
    fs.writeFileSync(path.join(OUT, "concept-team-input.json"), JSON.stringify({ model: msg?.model, max_tokens: msg?.max_tokens, system: msg?.system, prompt: blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n"), pictures: blocks.filter((b) => b.type === "image").length, refsRecorded: JSON.parse(openJob(ws) ? (db().prepare("SELECT refs FROM ad_jobs WHERE id = ?").get(openJob(ws)!.id) as { refs: string }).refs : "[]") }, null, 2));
    console.log("captured the concept team's input");
    break;
  }
  if (c.name === "ask_concept_team") {
    // The paid call's own output, stored as it was (same id, same shown order, same written order).
    const d = records.directions[0];
    db().prepare("INSERT INTO design_directions (id, workspace_id, brief, directions, written, source, created_at) VALUES (?,?,?,?,?,?,?)").run(d.id, ws, d.brief, d.directions, d.written, d.source ?? "", Date.now());
    const j = openJob(ws)!;
    recordRetrieved(ws, j.id, JSON.parse(records.jobs[0].refs));
    linkDirections(ws, j.id, d.id as string);
    logConcept(ws, j.id, { source: "team", outcome: "offered", directionsId: d.id as string });
    log.push({ step: k, tool: c.name, input: c.input, result: `(the run's output, stored as it was: ${d.id})`, inRun });
    continue;
  }
  if (c.name === "compose_layers" && log.some((l) => l.tool === "compose_layers" && /^Rendered/.test(l.result))) {
    // Her second call was the fix of the refused first one; the first already rendered here.
    log.push({ step: k, tool: c.name, input: c.input, result: "(not sent: the first document rendered, there is nothing to fix)", inRun });
    continue;
  }
  const t = tools.find((x) => x.name === c.name)!;
  const input = t.schema.parse(mapIds(c.input));
  const result = await t.run(input);
  log.push({ step: k, tool: c.name, input: c.input, result: result.replace(/\[\[see:[^\]]*\]\]/g, "").slice(0, 3000), inRun });
  console.log(`${k}. ${c.name}: ${result.split("\n")[0].slice(0, 160)}`);
}

// The rendered piece: the job's production picture, at full size.
const prods = db().prepare("SELECT id, media, status FROM productions WHERE workspace_id = ? ORDER BY created_at").all(ws) as { id: string; media: string; status: string }[];
const files: string[] = [];
for (const p of prods) {
  const m = getMedia(ws, (JSON.parse(p.media) as string[])[0]);
  if (!m) continue;
  const f = path.join(OUT, `RECONSTRUCTED-DRAFT-02-harsit-${p.id}.png`);
  fs.copyFileSync(mediaPath(m), f);
  files.push(f);
}
const sharp = (await import("sharp")).default;
const sizes = await Promise.all(files.map(async (f) => { const m = await sharp(f).metadata(); return { file: path.basename(f), width: m.width, height: m.height }; }));
fs.writeFileSync(path.join(OUT, "replay-log.json"), JSON.stringify({ note: "7D.6 replay of the 02 run: Tamar's recorded tool inputs on this code; no model call; nothing decided by the replay", mappedIds: { [RUN_MEDIA]: media.id }, pieces: prods, files: sizes, steps: log }, null, 2));
console.log(JSON.stringify(sizes));

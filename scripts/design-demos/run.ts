/**
 * 7D.2 demos: each business is a dummy workspace in a throwaway database. Its directions go through the
 * real direction check, its pieces through the real render_still path (rendered in Chromium, measured by
 * techCheck, saved as production drafts). Output: PNGs + manifest.json in docs/agents-audit/7d2/demos/<key>/.
 *   DATA_DIR=<scratch> npx tsx scripts/design-demos/run.ts cafe|perfume|swim
 * Nothing is sent, nothing is paid, no model is called.
 */
import fs from "node:fs";
import path from "node:path";
import { db, openDb, setDb } from "../../server/db";
import { ENV } from "../../server/env";
import { renderStill } from "../../server/modules/design/tools";
import { directionProblems, saveDirections, chooseDirection } from "../../server/modules/design/directions";
import { getMedia, mediaPath } from "../../server/modules/studio";

(ENV as { market?: unknown }).market = null;
type Piece = { format: "post" | "story" | "reel_frame" | "portrait"; subject: string; html: string; rationale: string };
export type Demo = { key: string; locale: "he" | "it"; name: string; profile: object; brief: string; directions: Parameters<typeof directionProblems>[0]; choice: { index: number; reason: string }; pieces: Piece[] };

export async function runDemo(d: Demo) {
  const out = path.resolve("docs/agents-audit/7d2/demos", d.key);
  fs.mkdirSync(out, { recursive: true });
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)").run(d.key, d.name, d.locale, JSON.stringify(d.profile));
  const problems = directionProblems(d.directions);
  if (problems.length) throw new Error(`directions rejected: ${problems.join("; ")}`);
  const did = saveDirections(d.key, d.brief, d.directions, { seed: 1 }).id;
  chooseDirection(d.key, did, d.choice.index, d.choice.reason);
  const manifest: object[] = [];
  for (const p of d.pieces) {
    const r = await renderStill(d.key, "designer", { format: p.format, html: p.html, subject: p.subject, rationale: p.rationale, request: d.brief, directionsId: did });
    const m = getMedia(d.key, r.mediaId)!;
    const file = `${p.subject.replace(/[^a-z0-9]+/gi, "-")}.png`;
    fs.copyFileSync(mediaPath(m), path.join(out, file));
    manifest.push({ subject: p.subject, format: p.format, file, status: r.row.status, findings: r.tech });
    console.log(`${d.key} ${p.subject}: ${r.row.status} ${r.tech.map((f) => `[${f.severity}] ${f.check}: ${f.detail}`).join(" | ") || "clean"}`);
  }
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify({ business: d.name, brief: d.brief, directions: d.directions, chosen: d.choice, madeBy: "code written by Claude (developer) in the 7D.2 session, through the designer's render_still path; not an autonomous agent run; no model, no paid image", pieces: manifest }, null, 2));
}

const which = process.argv[2];
if (which === "cafe") {
  const c = await import("./cafe");
  await runDemo({ ...c.CAFE, directions: c.CAFE_DIRECTIONS, choice: c.CAFE_CHOICE, pieces: [
    { format: "post", subject: "post", html: c.cafePost(), rationale: "Friday billed as a gig: lineup with real prices, overprinted riso inks, the record-cup mark" },
    { format: "story", subject: "story", html: c.cafeStory(), rationale: "A free entry ticket for Friday morning; everything inside the safe zone" },
    { format: "reel_frame", subject: "reel-key-frame", html: c.cafeReel(), rationale: "The record-cup spinning: the key frame of a code-animated reel" },
  ] });
}
if (which === "perfume") {
  const c = await import("./perfume");
  await runDemo({ ...c.PERFUME, directions: c.PERFUME_DIRECTIONS, choice: c.PERFUME_CHOICE, pieces: c.perfumePieces() });
}
if (which === "swim") {
  const c = await import("./swim");
  await runDemo({ ...c.SWIM, directions: c.SWIM_DIRECTIONS, choice: c.SWIM_CHOICE, pieces: c.swimPieces() });
}
process.exit(0);

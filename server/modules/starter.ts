/**
 * Starting from nothing: an owner with no website (the "I have none, build it for me" button in the first questions)
 * finds, after the team, the three things a new business needs in order to be found: the business page written as a
 * draft, the Google kit ready to copy, and a plan for the first customers. Made in the background, each on its own:
 * one that fails doesn't stop the others, and can be tried again. Nothing is published or sent: the page stays off
 * until the owner turns it on, and only the owner can open the Google profile. No pictures are made (photos of the
 * real place are the owner's to add). What the owner already has is never written over.
 */
import { as } from "../atWork";
import { rateLimit } from "../auth";
import { db, now } from "../db";
import { UserError } from "../errors";
import { ended, follow } from "./now";
import { getSiteContent, saveSiteContent } from "./site";

export const PARTS = ["site", "google", "customers"] as const;
export type Part = (typeof PARTS)[number];
export type PartState = "running" | "done" | "failed";
type Row = { parts: string; attempts: number };

const MAX_ATTEMPTS = 3;
const jobs = new Map<string, Promise<void>>();
export const starterDone = (ws: string) => jobs.get(ws) ?? Promise.resolve();

const read = (ws: string) => db().prepare("SELECT parts, attempts FROM starter_kits WHERE workspace_id = ?").get(ws) as Row | undefined;

function mark(ws: string, part: Part, state: PartState) {
  // One statement: the parts run side by side and must not write over each other's state.
  db().prepare(`UPDATE starter_kits SET parts = json_set(parts, '$.${part}', ?), updated_at = ? WHERE workspace_id = ?`).run(state, now(), ws);
}

const MAKE: Record<Part, (ws: string) => Promise<unknown>> = {
  // Written, laid out by our designer and checked; a page the owner already had is left as it is.
  site: async (ws) => (await import("./siteDesign")).writeSite(ws, { images: false, starter: true }),
  google: async (ws) => {
    const kit = await import("./googleKit");
    if (!kit.getGoogleKit(ws)) await kit.makeGoogleKit(ws);
  },
  customers: async (ws) => {
    const launch = await import("./launch");
    if (!launch.getLaunch(ws)) await launch.generateLaunch(ws);
  },
};

export function starterStatus(ws: string): { parts: Record<Part, PartState> | null; canRetry: boolean } {
  const r = read(ws);
  if (!r) return { parts: null, canRetry: false };
  return { parts: JSON.parse(r.parts) as Record<Part, PartState>, canRetry: r.attempts < MAX_ATTEMPTS };
}

function run(ws: string) {
  if (jobs.has(ws)) return;
  const r = read(ws);
  if (!r || r.attempts >= MAX_ATTEMPTS) return;
  const parts = JSON.parse(r.parts) as Record<Part, PartState>;
  const todo = PARTS.filter((p) => parts[p] !== "done");
  if (!todo.length) return;
  // One ceiling a day for all new businesses together: accounts opened by the hundred do not get hundreds of pages
  // written on our account. Those refused are told it was not made this time, and "try again" is not used up by it.
  if (!rateLimit("starter-all", Number(process.env.STARTERS_PER_DAY) || 60, 864e5)) {
    console.warn("starter: the day's ceiling for new businesses is reached (STARTERS_PER_DAY)");
    for (const p of todo) mark(ws, p, "failed");
    return;
  }
  db().prepare("UPDATE starter_kits SET attempts = attempts + 1 WHERE workspace_id = ?").run(ws);
  for (const p of todo) mark(ws, p, "running");
  // Side by side, each call holds its highest possible price until it ends, so under a spending cap one part can be
  // refused only because the others are still running. That refusal is free (nothing was sent): tried once more after them.
  const make = async (p: Part, last: boolean): Promise<Part | null> => {
    try {
      await as(p, () => MAKE[p](ws));
      mark(ws, p, "done");
    } catch (e) {
      if (!last && e instanceof UserError && e.key === "err.budgetLimit") return p;
      console.warn(`starter ${p}:`, (e as Error).message);
      mark(ws, p, "failed");
    }
    return null;
  };
  const job = follow(ws, "starter", async () => {
    const again = (await Promise.all(todo.map((p) => make(p, false)))).filter((p) => p !== null);
    for (const p of again) await make(p, true);
    ended(ws, { kind: "starter" }, !Object.values(starterStatus(ws).parts ?? {}).includes("failed"));
  })
    .finally(() => jobs.delete(ws));
  jobs.set(ws, job);
}

/** Once per business: asked for again, it joins or shows what is there. */
export function startStarter(ws: string, story = "") {
  if (!read(ws)) {
    if (story.trim()) {
      const c = getSiteContent(ws);
      if (!c.brief.story.trim()) saveSiteContent(ws, { ...c, brief: { ...c.brief, story: story.trim().slice(0, 1000) } });
    }
    const parts = Object.fromEntries(PARTS.map((p) => [p, "running"]));
    db().prepare("INSERT INTO starter_kits (workspace_id, parts, attempts, updated_at) VALUES (?,?,0,?)").run(ws, JSON.stringify(parts), now());
    run(ws);
  }
  return starterStatus(ws);
}

/** The owner's "try again": only the parts that failed. */
export function retryStarter(ws: string) {
  run(ws);
  return starterStatus(ws);
}

/** At start-up: what a restart cut off goes on; with no attempts left it is marked failed, never left "working" for ever. */
export function resumeStarters() {
  const rows = db().prepare("SELECT workspace_id, attempts FROM starter_kits WHERE parts LIKE '%\"running\"%'").all() as { workspace_id: string; attempts: number }[];
  for (const r of rows) {
    if (r.attempts < MAX_ATTEMPTS) run(r.workspace_id);
    else for (const p of PARTS) if (starterStatus(r.workspace_id).parts?.[p] === "running") mark(r.workspace_id, p, "failed");
  }
  return rows.length;
}

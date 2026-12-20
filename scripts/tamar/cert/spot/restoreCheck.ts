/**
 * After a restore (run-one.mts --restore): is the work the follow-up starts from the work that was really delivered to
 * the owner? For every job the restored turns made, its state is compared with the delivery record of the recorded run
 * (records.json, the same run's pictures and layered assets):
 *   - the job's status and readiness;
 *   - the delivered piece: the recorded one (its id lined up with this run's), never a later round that was not delivered;
 *   - the picture: the same bytes (sha256 of the delivered file in both runs);
 *   - the layers: the same layer document (the layered asset the piece was rendered from, compared field by field);
 *   - the critique of record of that picture: same round, same blind reading, same judgement, same technical findings.
 * Nothing here knows a case: no round number, business or format is named. Any difference fails the restore, and the
 * follow-up is not run (run-one refuses before turn n+1).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

type Job = { id: string; status: string; selected: string | null; selection: string | null; pieces?: string | null; created_at: number };
type Prod = { id: string; status: string; media: string | null };
type Crit = { media_id: string; round: number | string; blind: string | null; judgement: string | null; tech: string | null };
type Msg = { role: string; content: unknown };
export type Side = {
  jobs: Job[];
  productions: Prod[];
  critiques: Crit[];
  conversation: Msg[];
  /** The bytes of a picture by media id (null: not there). */
  picture: (mediaId: string) => Buffer | null;
  /** The layered asset's stored document by asset id (null: not there). */
  asset: (assetId: string) => unknown | null;
};
export type RestoreCheck = { ok: boolean; jobs: number; checks: { job: string; what: string; ok: boolean; detail: string }[] };

const textOf = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (x && typeof x === "object" ? ("text" in x ? String((x as { text: string }).text) : "content" in x ? textOf((x as { content: unknown }).content) : "") : "")).join("\n") : "";
const sha = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");
const firstMedia = (p: Prod | undefined) => {
  try {
    const m = JSON.parse(p?.media ?? "[]") as string[];
    return Array.isArray(m) ? (m[0] ?? null) : null;
  } catch {
    return null;
  }
};
/** The layered asset a piece was rendered from, as its render result says ("(piece X, picture M, layered asset A)"). */
const assetOf = (conv: Msg[], pieceId: string) => {
  const all = conv.map((m) => textOf(m.content)).join("\n");
  return [...all.matchAll(/\(piece (pr_[0-9a-f-]{36}), picture [0-9a-f-]{36}, layered asset ([0-9a-f]{24})\)/g)].filter((m) => m[1] === pieceId).at(-1)?.[2] ?? null;
};
const layersOf = (doc: unknown) => (doc as { op?: { params?: unknown } } | null)?.op?.params ?? null;
const techOf = (t: string | null) => {
  try {
    return JSON.stringify((JSON.parse(t ?? "[]") as { check: string; severity: string; detail?: string }[]).map((x) => [x.check, x.severity, x.detail ?? ""]));
  } catch {
    return String(t);
  }
};
const readyOf = (s: string | null) => {
  try {
    return (JSON.parse(s ?? "{}") as { ready?: boolean }).ready ?? null;
  } catch {
    return null;
  }
};

/** How many jobs the first `turns` owner turns of a recorded conversation started (start_ad_job calls). */
export function jobsStartedBy(conv: Msg[], turns: number): number {
  let owner = 0;
  let n = 0;
  for (const m of conv) {
    const blocks = Array.isArray(m.content) ? (m.content as { type: string; name?: string }[]) : [];
    const isOwner = m.role === "user" && (typeof m.content === "string" || (blocks.some((b) => b.type === "text") && !blocks.some((b) => b.type === "tool_result")));
    if (isOwner && ++owner > turns) break;
    if (m.role === "assistant") n += blocks.filter((b) => b.type === "tool_use" && b.name === "start_ad_job").length;
  }
  return n;
}

/** Compares the restored jobs with the recorded delivery; `idOf` lines a recorded id up with this run's. */
export function checkRestore(rec: Side, now: Side, turns: number, idOf: (recordedId: string) => string | undefined): RestoreCheck {
  const checks: RestoreCheck["checks"] = [];
  const add = (job: string, what: string, ok: boolean, detail: string) => checks.push({ job, what, ok, detail });
  const k = jobsStartedBy(rec.conversation, turns);
  const recJobs = [...rec.jobs].sort((a, b) => a.created_at - b.created_at).slice(0, k);
  const nowJobs = [...now.jobs].sort((a, b) => a.created_at - b.created_at).slice(0, k);
  add("-", "jobs made by the restored turns", recJobs.length === k && nowJobs.length === k, `recorded ${recJobs.length}, restored ${nowJobs.length}, expected ${k}`);
  recJobs.forEach((r, i) => {
    const n = nowJobs[i];
    const tag = `job ${i + 1}`;
    if (!n) return;
    add(tag, "status", r.status === n.status, `recorded ${r.status}, restored ${n.status}`);
    add(tag, "readiness", readyOf(r.selection) === readyOf(n.selection), `recorded ${readyOf(r.selection)}, restored ${readyOf(n.selection)}`);
    const want = r.selected ? idOf(r.selected) : "";
    add(tag, "the delivered piece is the recorded one", (r.selected ? !!want && want === n.selected : !n.selected), r.selected ? `recorded ${r.selected} -> ${want ?? "not lined up"}, restored ${n.selected ?? "none"}` : `nothing delivered; restored ${n.selected ?? "none"}`);
    if (!r.selected || !n.selected) return;
    const rp = rec.productions.find((p) => p.id === r.selected);
    const np = now.productions.find((p) => p.id === n.selected);
    add(tag, "piece status", !!rp && !!np && rp.status === np.status, `recorded ${rp?.status}, restored ${np?.status}`);
    const rm = firstMedia(rp);
    const nm = firstMedia(np);
    const rb = rm ? rec.picture(rm) : null;
    const nb = nm ? now.picture(nm) : null;
    add(tag, "picture (same bytes)", !!rb && !!nb && sha(rb) === sha(nb), `recorded ${rb ? sha(rb).slice(0, 16) : "missing"}, restored ${nb ? sha(nb).slice(0, 16) : "missing"}`);
    const ra = assetOf(rec.conversation, r.selected);
    const na = assetOf(now.conversation, n.selected);
    const rl = ra ? layersOf(rec.asset(ra)) : null;
    const nl = na ? layersOf(now.asset(na)) : null;
    add(tag, "layers (same layer document)", !!rl && !!nl && JSON.stringify(rl) === JSON.stringify(nl), `recorded asset ${ra ?? "missing"}${rl ? "" : " (no document)"}, restored ${na ?? "missing"}${nl ? "" : " (no document)"}`);
    const rc = rec.critiques.filter((c) => c.media_id === rm).at(-1);
    const nc = now.critiques.filter((c) => c.media_id === nm).at(-1);
    // the recorded text with its ids as this run made them (the same pictures, new ids): nothing else may differ
    const mapIds = (t: string | null) => (t == null ? t : t.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, (id) => idOf(id) ?? id));
    const same = !!rc && !!nc && String(rc.round) === String(nc.round) && mapIds(rc.blind) === nc.blind && mapIds(rc.judgement) === nc.judgement && techOf(mapIds(rc.tech)) === techOf(nc.tech);
    add(tag, "critique of record (round, blind reading, judgement, technical findings)", same || (!rc && !nc), rc || nc ? `recorded round ${rc?.round ?? "none"}, restored round ${nc?.round ?? "none"}${rc && nc && techOf(mapIds(rc.tech)) !== techOf(nc.tech) ? "; technical findings differ" : ""}${rc && nc && (mapIds(rc.blind) !== nc.blind || mapIds(rc.judgement) !== nc.judgement) ? "; reading or judgement differ" : ""}` : "no critique in either run");
  });
  return { ok: checks.every((c) => c.ok), jobs: k, checks };
}

/** The recorded side, from a run folder of run-one.mts (records.json, result.json's pictures, data/visual). */
export function recordedSide(recordsFile: string): Side {
  const dir = path.dirname(recordsFile);
  const r = JSON.parse(fs.readFileSync(recordsFile, "utf8")) as { conversation: Msg[]; jobs: Job[]; productions: Prod[]; critiques: Crit[] };
  const res = JSON.parse(fs.readFileSync(path.join(dir, "result.json"), "utf8")) as { pictures: { mediaId: string; file: string }[] };
  const ws = (r.jobs[0] as unknown as { workspace_id?: string })?.workspace_id ?? "";
  return {
    jobs: r.jobs,
    productions: r.productions,
    critiques: r.critiques,
    conversation: r.conversation,
    picture: (id) => {
      const f = res.pictures.find((p) => p.mediaId === id)?.file;
      return f && fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f)) : null;
    },
    asset: (id) => {
      const f = path.join(dir, "data", "visual", ws, `${id}.json`);
      return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
    },
  };
}

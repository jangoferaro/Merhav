/**
 * Owner-approved (2026-12-22), inside the same $2 as onboarding.mts and the first run of this file, which used $1.82
 * between them: at most $0.17 here. The two made-up businesses of ob-2 lose the colours and letters they had, and our
 * designer starts again as in production: a brand from the short list drawn for each (brandStart.ts), then the page.
 * Only these two calls for each: nothing is written again, nobody looks at it for money, and nothing goes online.
 * The cap is held by the product's own budget. The result is sealed. EVAL_RUN=pg-<n>.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const CAP = 0.17;
const run = process.env.EVAL_RUN ?? "";
const ROOT = process.env.EVAL_ROOT || "/data/agents-eval";
const OUT = path.join(ROOT, run.replace(/[^\w-]/g, "") || "none");
const PORT = Number(process.env.PORT ?? 8080);
fs.mkdirSync(OUT, { recursive: true });
Object.assign(process.env, { DATA_DIR: path.join(OUT, "data"), PORT: "4199", VITEST: "1" }); // VITEST: importing the server does not start it, nor its scheduler
const PUB = fs.readFileSync(new URL("./seal-pub.pem", import.meta.url), "utf8");
const log = (s: string) => console.log(`[eval] ${s}`);

function seal(body: Buffer) {
  const key = crypto.randomBytes(32), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([c.update(body), c.final()]);
  const wrapped = crypto.publicEncrypt({ key: PUB, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, key);
  const len = Buffer.alloc(2);
  len.writeUInt16BE(wrapped.length);
  return Buffer.concat([len, wrapped, iv, c.getAuthTag(), enc]);
}
const RESULT = path.join(OUT, "result.json");
http
  .createServer((req, res) => {
    const p = new URL(req.url ?? "/", "http://x").pathname;
    if (p === "/api/healthz") return void res.writeHead(200).end("ok");
    if (p === "/sealed/result.json" && fs.existsSync(RESULT)) return void res.writeHead(200).end(seal(fs.readFileSync(RESULT)));
    res.writeHead(404).end();
  })
  .listen(PORT);

async function main() {
  const SRC = path.join(ROOT, "ob-2/data/eval.db");
  if (!/^pg-\d+$/.test(run)) return log("not running: EVAL_RUN is not pg-<n>");
  if (fs.existsSync(path.join(OUT, "started"))) return log("already started once: not running again, serving what is there");
  if (!fs.existsSync(SRC)) return log("not running: the words of ob-2 are not here");
  fs.writeFileSync(path.join(OUT, "started"), new Date().toISOString());
  const file = path.join(process.env.DATA_DIR!, "eval.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (const x of ["", "-wal", "-shm"]) if (fs.existsSync(SRC + x)) fs.copyFileSync(SRC + x, file + x);
  // What ob-2 spent is on this copy's books too: the cap is that, and this run's own on top.
  const raw = new DatabaseSync(file);
  const spent = (raw.prepare("SELECT COALESCE(SUM(CASE WHEN state = 'reserved' THEN est_usd ELSE COALESCE(cost_usd, 0) END), 0) AS u FROM budget_ledger").get() as { u: number }).u;
  const used = (raw.prepare("SELECT COALESCE(MAX(rowid), 0) AS n FROM usage").get() as { n: number }).n;
  raw.close();
  process.env.BUDGET_SYSTEM_MONTH_USD = process.env.BUDGET_SYSTEM_DAY_USD = String(spent + CAP);

  const { db, openDb, setDb } = await import("../../server/db");
  const { ENV } = await import("../../server/env");
  setDb(openDb(file));
  (ENV as { market?: unknown }).market = null; // one Hebrew and one Italian business in the same process
  const { getSiteContent } = await import("../../server/modules/site");
  const { getBrandKit, hasBrandKit } = await import("../../server/modules/brandkit");
  const { offerFor } = await import("../../server/modules/brandStart");
  const { designSite } = await import("../../server/modules/siteDesign");

  db().prepare("UPDATE workspaces SET brand_kit = '{}' WHERE id IN ('it', 'he')").run();
  const usage = (id: string) => db().prepare("SELECT feature, model, count(*) AS n, SUM(cost_usd) AS usd FROM usage WHERE workspace_id = ? AND rowid > ? GROUP BY feature, model").all(id, used);
  const one = async (id: "it" | "he") => {
    const t0 = Date.now();
    const w = db().prepare("SELECT name, locale, business_description, profile FROM workspaces WHERE id = ?").get(id) as { name: string; locale: string; business_description: string; profile: string };
    const offer = offerFor(id, id, { about: w.business_description });
    await designSite(id);
    return { id, ms: Date.now() - t0, ...w, profile: JSON.parse(w.profile), site: getSiteContent(id), kit: getBrandKit(id), own: hasBrandKit(id), offer, usage: usage(id) };
  };
  const results: (Awaited<ReturnType<typeof one>> | { id: string; error: string })[] = [];
  for (const id of ["it", "he"] as const) {
    results.push(await one(id).catch((e) => ({ id, error: (e as Error).message.slice(0, 300) })));
    const r = results.at(-1)!;
    log(`${id}: ${"error" in r ? r.error : `${r.site.design?.layout} ${r.site.design?.band} ${r.site.design?.why === "plain" ? "(plain)" : ""} ${r.own ? r.kit.font : "(no brand)"} ${r.ms}ms`}`);
  }
  const usd = (db().prepare("SELECT COALESCE(SUM(cost_usd),0) AS u FROM usage WHERE rowid > ?").get(used) as { u: number }).u;
  fs.writeFileSync(RESULT, JSON.stringify({ usd, results }, null, 1));
  log(`done: $${usd.toFixed(3)}`);
}
main().catch((e) => log(`failed: ${(e as Error).message}`));

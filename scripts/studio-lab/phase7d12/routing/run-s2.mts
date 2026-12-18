/** 7D.12: the 7D.11 runner unchanged except that it routes through router12 (official billing rules, fair OpenAI translation).
 *
 * 7D.11 part 6, stage S2: concepts and their words (Alon and Adi's one call) by each candidate, for the 3 test
 * businesses of 7D.4 (two Hebrew, one Italian). The product's own conceptTeam runs every call (its prompt, its
 * references, its photo, its checks); router.ts only changes who answers. The brief is written by code from the
 * business's own brief and details, the same for every candidate. Scored by the product's checks; a blind sheet
 * per business for the owner.
 *   npx tsx scripts/studio-lab/phase7d12/routing/run-s2.mts <inputs dir with 01 02 03> <out dir> [--dry] [--cap=0.95] [--candidates=...]
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const args = process.argv.slice(2);
const [inArg, outArg] = args.filter((a) => !a.startsWith("--"));
const IN = path.resolve(inArg);
const OUT = path.resolve(outArg ?? "s2-out");
const DRY = args.includes("--dry");
const flag = (k: string, d: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const CAP = Number(flag("cap", "0.95"));
const WHO = flag("candidates", "opus,sonnet,haiku,luna,mini").split(",");
fs.mkdirSync(OUT, { recursive: true });
if (DRY) {
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
}
const { ENV } = await import("../../../../server/env");
Object.assign(ENV, { dataDir: path.join(OUT, "data"), market: null });
fs.mkdirSync(ENV.dataDir, { recursive: true });
const { openDb, setDb, db } = await import("../../../../server/db");
setDb(openDb(path.join(OUT, "s2.db")));
const { llm } = await import("../../../../server/llm");
const { installTeam } = await import("../../../../server/modules/team");
const J = await import("../../../../server/modules/design/adJob");
const { conceptTeam } = await import("../../../../server/modules/design/concepts");
const { saveUpload } = await import("../../../../server/modules/studio");
const { installRouter12: installRouter, CapExceeded } = await import("./router12");
if (DRY) (await import("../../phase7d8/scripted8")).installScripted8(llm(), 1, { input: 4, output: 20 });

const ledger: import("./router12").LedgerLine[] = [];
const answers: { kind: string; candidate: string; text: string }[] = [];
const cfg = { assign: {} as Partial<Record<import("./router12").Kind, string>>, fallback: "opus", capUsd: CAP, dry: DRY, ledger, answers };
installRouter(llm(), cfg);

const businesses = fs.readdirSync(IN).filter((d) => fs.existsSync(path.join(IN, d, "business.json"))).sort();
const results: Record<string, unknown>[] = [];
let stopped = "";
outer: for (const biz of businesses) {
  const b = JSON.parse(fs.readFileSync(path.join(IN, biz, "business.json"), "utf8")) as { market: string; name: string; about?: string } & Record<string, unknown>;
  const request = fs.readFileSync(path.join(IN, biz, "brief.txt"), "utf8").trim();
  for (const cand of WHO) {
    cfg.assign = { concepts: cand };
    cfg.fallback = cand;
    const ws = `s2_${biz}_${cand}`;
    const { market, name, about, delivery, ...profile } = b as typeof b & { delivery?: unknown };
    db().prepare("INSERT OR IGNORE INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(ws, name, about ?? "", market, Date.now(), JSON.stringify(profile));
    installTeam(ws);
    J.presetDelivery(ws, { platform: "instagram_feed", format: "portrait" });
    const media = saveUpload(ws, "owner photo", fs.readFileSync(path.join(IN, biz, "photo.jpg")).toString("base64")) as { id: string };
    // The same brief for every candidate, written by code from the business's own words (no model call).
    const brief = { sells: request.slice(0, 400), audience: "unknown", goal: "messages from new customers", stopper: "unknown", desire: "unknown", unique: (about ?? "unknown").slice(0, 300) || "unknown" };
    const job = J.startJob(ws, { request, mediaId: media.id, brief, platform: "instagram_feed", format: "portrait" });
    const before = answers.length;
    try {
      const r = await conceptTeam(ws, job, "Three advertising concepts for this photo and brief, with their words.");
      results.push({ business: biz, market, candidate: cand, ok: r.ok, problems: r.ok ? [] : r.problems, concepts: answers.slice(before).map((a) => a.text).join("\n") });
    } catch (e) {
      if (e instanceof CapExceeded) {
        stopped = (e as Error).message;
        break outer;
      }
      results.push({ business: biz, market, candidate: cand, ok: false, error: String((e as Error).message ?? e).slice(0, 400), concepts: answers.slice(before).map((a) => a.text).join("\n") });
    }
  }
}
const HEB = /[֐-׿]/;
const language = (text: string, market: string) => (market === "it" ? !HEB.test(text) && /\b(il|la|di|che|per|una?|con|del|della)\b/i.test(text) : HEB.test(text));
const score = WHO.map((c) => {
  const mine = results.filter((r) => r.candidate === c);
  return { candidate: c, passedChecks: `${mine.filter((r) => r.ok).length}/${mine.length}`, languageRight: `${mine.filter((r) => language(String(r.concepts), String(r.market))).length}/${mine.length}`, problems: mine.flatMap((r) => (r.problems as string[]) ?? []).slice(0, 8), usd: Math.round(ledger.filter((l) => l.candidate === c).reduce((s, l) => s + l.usd, 0) * 1e4) / 1e4 };
});
const key: Record<string, Record<string, string>> = {};
const sheet: string[] = ["# S2 - blind sheet (models hidden; per business, which concept set would you hand to a designer?)"];
for (const biz of businesses) {
  const order = [...WHO].sort(() => crypto.randomInt(3) - 1);
  key[biz] = Object.fromEntries(order.map((c, i) => [String.fromCharCode(65 + i), c]));
  sheet.push(`## ${biz}`, ...order.map((c, i) => `### ${String.fromCharCode(65 + i)}\n${String(results.find((r) => r.business === biz && r.candidate === c)?.concepts ?? "(none)").slice(0, 8000)}`));
}
fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ dry: DRY, cap: CAP, stopped, score, ledger, results }, null, 2));
fs.writeFileSync(path.join(OUT, "blind-sheet.md"), sheet.join("\n\n"));
fs.writeFileSync(path.join(OUT, "blind-key.json"), JSON.stringify(key));
console.log(JSON.stringify({ dry: DRY, stopped, calls: ledger.length, spent: Math.round(ledger.reduce((s, l) => s + l.usd, 0) * 1e4) / 1e4, score }, null, 1));
process.exit(0);

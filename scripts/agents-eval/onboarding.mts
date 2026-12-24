/**
 * Owner-approved (2026-12-22): one real-model try of "starting from nothing", hard cap $2 in all, on the lab.
 * ob-1 spent $0.68 (one page refused by the cap: parallel calls held it); ob-2, after the fixes, has the $1.30 left.
 * One made-up new business per market goes through the real product (startFinish with fromZero, then the starter kit).
 * The cap is held by the product's own budget on this run's fresh database. Results are sealed. EVAL_RUN=ob-<n>.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const CAP = "1.3";
const run = process.env.EVAL_RUN ?? "";
const OUT = path.join(process.env.EVAL_ROOT || "/data/agents-eval", run.replace(/[^\w-]/g, "") || "none");
fs.mkdirSync(OUT, { recursive: true });
process.env.DATA_DIR = path.join(OUT, "data");
process.env.BUDGET_SYSTEM_MONTH_USD = CAP;
process.env.BUDGET_SYSTEM_DAY_USD = CAP;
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
  .listen(Number(process.env.PORT ?? 8080));

const { db, openDb, setDb, now } = await import("../../server/db");
const { ENV } = await import("../../server/env");
const ob = await import("../../server/modules/onboarding");
const st = await import("../../server/modules/starter");
const { getSiteContent, getSiteSettings } = await import("../../server/modules/site");
const { getGoogleKit } = await import("../../server/modules/googleKit");
const { getLaunch } = await import("../../server/modules/launch");
const { translate } = await import("../../shared/i18n");

// The Hebrew owner gives prices; the Italian one skips them, so an invented price shows at once. Neither gives a street.
const OWNERS = {
  he: {
    name: "פרווה על גלגלים",
    a: ["ספרית כלבים ניידת, אני מגיעה עם ואן עד הבית", "אנשים עם כלבים גדולים או כלבים שמפחדים ממספרה", "כפר סבא ורעננה, ראשון עד חמישי 9 עד 17", "כלב קטן 180, כלב גדול 280"],
    story: "עבדתי 6 שנים במספרת כלבים וראיתי כמה כלבים רועדים שם. קניתי ואן ופתחתי לבד לפני שבועיים. אני עובדת על כלב אחד בכל פעם, בלי כלובים.",
  },
  it: {
    name: "L'attività di Marta",
    a: ["Faccio pasta fresca a mano su ordinazione, tortellini e tagliatelle", "Famiglie del quartiere che la domenica vogliono la pasta buona ma non hanno tempo", "Bologna, zona Savena. Si ritira il sabato mattina dalle 9 alle 12", "", "La Sfoglia di Ines"],
    story: "Ho imparato da mia nonna Ines. Ho aperto da un mese, da sola. Impasto il venerdì sera e chiudo i tortellini uno a uno.",
  },
} as const;
const KEYS = ["welcome.q.what", "welcome.q.who", "welcome.q.where", "welcome.q.price", "welcome.q.bizName"] as const;

async function one(m: "he" | "it") {
  const o = OWNERS[m];
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,'business',?)").run(m, o.name, m, now());
  const t0 = Date.now();
  const answers = KEYS.map((k, i) => ({ q: translate(m, k), a: (o.a[i] ?? "") as string })).filter((x) => x.a);
  ob.startFinish(m, { answers, phone: "", website: "", fromZero: true, story: o.story });
  await ob.finishDone(m);
  const readyMs = Date.now() - t0;
  await st.starterDone(m);
  return {
    market: m, answers, story: o.story, readyMs, allMs: Date.now() - t0, finish: ob.finishStatus(m), parts: st.starterStatus(m),
    business: db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(m),
    site: getSiteContent(m), siteOnline: getSiteSettings(m).enabled, google: getGoogleKit(m), launch: getLaunch(m),
    outbox: (db().prepare("SELECT count(*) AS n FROM outbox WHERE workspace_id = ?").get(m) as { n: number }).n,
    usage: db().prepare("SELECT feature, model, count(*) AS n, SUM(cost_usd) AS usd FROM usage WHERE workspace_id = ? GROUP BY feature, model").all(m),
  };
}

if (!/^ob-\d+$/.test(run)) log("not running: EVAL_RUN is not ob-<n>");
else if (fs.existsSync(path.join(OUT, "started"))) log("already started once: not running again, serving what is there");
else {
  fs.writeFileSync(path.join(OUT, "started"), new Date().toISOString());
  (ENV as { market?: unknown }).market = null;
  setDb(openDb(path.join(process.env.DATA_DIR!, "eval.db")));
  const results: (Awaited<ReturnType<typeof one>> | { market: string; error: string })[] = [];
  for (const m of ["it", "he"] as const) results.push(await one(m).catch((e) => ({ market: m, error: (e as Error).message.slice(0, 300) })));
  const usd = (db().prepare("SELECT COALESCE(SUM(cost_usd),0) AS u FROM usage").get() as { u: number }).u;
  fs.writeFileSync(RESULT, JSON.stringify({ usd, results }, null, 1));
  log(`done: $${usd.toFixed(3)}; ${results.map((r) => `${r.market} ${JSON.stringify("parts" in r ? r.parts?.parts : r.error)}`).join("; ")}`);
}

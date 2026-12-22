/**
 * Owner-approved (2026-12-22), inside the same $2 as onboarding.mts, which used $1.44: at most $0.50 here. The two
 * made-up businesses of ob-2, with the words the product wrote for them, go through the product's new steps as in
 * production: our designer lays the page out, the delivery check opens it (this process serves the site, like the real
 * server) and somebody looks at it once. Then two more, with hand-written words, to see that no two pages come out
 * alike. The cap is held by the product's own budget. Results are sealed. EVAL_RUN=pg-<n>.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const CAP = 0.5;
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

const s = (name: string, price: string) => ({ name, price, duration: "", notes: "" });
/** Two more, words and all by hand: what is tried on them is the designer. */
const MORE = {
  he2: {
    market: "he", phone: "054-555-0178", name: "נועה מלמדת פסנתר", about: "שיעורי פסנתר למבוגרים שמתחילים מאפס, בבית המורה בגבעתיים.",
    profile: { services: [s("שיעור היכרות", "90 ₪"), s("שיעור שבועי, 50 דקות", "210 ₪")], hours: "ראשון, שלישי וחמישי, 16:00 עד 21:00", address: "כצנלסון 42, גבעתיים" },
    site: {
      headline: "גם בגיל 50 אפשר להתחיל לנגן", sub: "אני מלמדת מבוגרים שלא נגעו בפסנתר מעולם. בשיעור הראשון כבר מנגנים שיר שלם, עם שתי ידיים.", ctaLabel: "לקבוע שיעור היכרות",
      storyTitle: "ההורים הביאו ילדים, ונשארו לשאול", story: "שנים לימדתי ילדים. ההורים היו יושבים בסלון, מחכים, ובסוף השיעור שואלים בשקט אם גם הם יכולים.\n\nהיום אני מלמדת רק מבוגרים. בלי מבחנים ובלי קונצרט סוף שנה. מתחילים משיר שאתם אוהבים, וממנו לומדים את התווים.",
      benefits: [{ icon: "heart", title: "שיר שאתם בוחרים", text: "מביאים שיר שאוהבים, ואני כותבת לו גרסה למתחילים." }, { icon: "home", title: "פסנתר אמיתי בסלון", text: "מנגנים על פסנתר עומד, לא על אורגן." }],
      steps: [{ title: "כותבים לי", text: "מספרים איזה שיר תרצו לנגן." }, { title: "שיעור היכרות", text: "יוצאים ממנו עם שיר ראשון." }, { title: "קובעים שעה קבועה", text: "פעם בשבוע, אחר הצהריים או בערב." }],
      closingTitle: "איזה שיר תמיד רציתם לנגן?", closingText: "כתבו לי את שם השיר, ונתחיל ממנו.",
    },
  },
  it2: {
    market: "it", phone: "351 555 0199", name: "Barbieria Monti", about: "Barbiere in zona Isola a Milano. Taglio e barba, con o senza appuntamento.",
    profile: { services: [s("Taglio", "€ 25"), s("Barba con panno caldo", "€ 18"), s("Taglio e barba", "€ 38"), s("Taglio bambino, fino a 10 anni", "€ 18"), s("Rasatura a mano libera", "€ 22"), s("Contorni", "€ 10")], hours: "Da martedì a sabato, 9:00-19:30", address: "Via Borsieri 14, Milano" },
    site: {
      headline: "Due poltrone, nessuna fretta", sub: "Taglio e barba in zona Isola. Se passi senza appuntamento e una poltrona è libera, ti siedi subito.", ctaLabel: "Prenota la poltrona",
      storyTitle: "La seconda poltrona era di mio padre", story: "Mio padre ha tagliato i capelli in questa via per trent'anni. Quando ha smesso ho tenuto la sua poltrona e ne ho aggiunta una.\n\nNe ho due e non ne voglio tre: così chi si siede resta il tempo che serve.",
      benefits: [{ icon: "clock", title: "Un cliente per volta", text: "Chi taglia i capelli a te non sta guardando l'orologio." }, { icon: "star", title: "Panno caldo sempre", text: "Anche per una barba veloce." }],
      steps: [{ title: "Scrivi o passa", text: "Su WhatsApp ti diciamo quando si libera una poltrona." }, { title: "Ti siedi", text: "Prima si parla, poi si taglia." }],
      closingTitle: "La poltrona libera è la prossima", closingText: "Scrivici e ti diciamo a che ora.",
    },
  },
} as const;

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

  const { db, openDb, setDb, now } = await import("../../server/db");
  const { ENV } = await import("../../server/env");
  setDb(openDb(file));
  (ENV as { market?: unknown }).market = null;
  const { createApp } = await import("../../server/index");
  const { setupClient } = await import("../../server/vite");
  const { getSiteContent, getSiteSettings, saveSiteContent } = await import("../../server/modules/site");
  const { getBrandKit } = await import("../../server/modules/brandkit");
  const { writeSite } = await import("../../server/modules/siteDesign");
  const { checkDone, checkView, setContact } = await import("../../server/modules/siteInspect");
  const { installTeam } = await import("../../server/modules/team");
  const { ProfileSchema } = await import("../../shared/profile");
  const app = createApp();
  await setupClient(app, true);
  await new Promise<void>((ok) => void app.listen(ENV.port, "127.0.0.1", () => ok()));

  for (const [id, x] of Object.entries(MORE)) {
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, business_description, profile) VALUES (?,?,?,'business',?,?,?)").run(id, x.name, x.market, now(), x.about, JSON.stringify(ProfileSchema.parse(x.profile)));
    installTeam(id);
    saveSiteContent(id, { ...getSiteContent(id), ...x.site });
  }
  const usage = (id: string) => db().prepare("SELECT feature, model, count(*) AS n, SUM(cost_usd) AS usd FROM usage WHERE workspace_id = ? AND rowid > ? GROUP BY feature, model").all(id, used);
  const one = async (id: string, phone: string) => {
    const t0 = Date.now();
    setContact(id, phone);
    // As a restart leaves it between the writing and the laying out: the product goes on from there by itself.
    saveSiteContent(id, { ...getSiteContent(id), design: { layout: "sign", why: "waiting" } });
    await writeSite(id, { images: false, starter: true });
    const madeMs = Date.now() - t0;
    await checkDone(id);
    const w = db().prepare("SELECT name, locale, business_description, profile FROM workspaces WHERE id = ?").get(id) as { profile: string };
    return { id, madeMs, allMs: Date.now() - t0, ...w, profile: JSON.parse(w.profile), site: getSiteContent(id), kit: getBrandKit(id), check: checkView(id), online: getSiteSettings(id).enabled, usage: usage(id) };
  };
  const results: (Awaited<ReturnType<typeof one>> | { id: string; error: string })[] = [];
  for (const [id, phone] of [["it", "351 555 0143"], ["he", "052-555-0143"], ["it2", MORE.it2.phone], ["he2", MORE.he2.phone]] as const) {
    results.push(await one(id, phone).catch((e) => ({ id, error: (e as Error).message.slice(0, 300) })));
    const r = results.at(-1)!;
    log(`${id}: ${"error" in r ? r.error : `${r.site.design?.layout} ${r.site.design?.why === "plain" ? "(plain)" : ""} ${r.check.result} ${r.madeMs}ms ${r.allMs}ms`}`);
  }
  const usd = (db().prepare("SELECT COALESCE(SUM(cost_usd),0) AS u FROM usage WHERE rowid > ?").get(used) as { u: number }).u;
  fs.writeFileSync(RESULT, JSON.stringify({ usd, results }, null, 1));
  log(`done: $${usd.toFixed(3)}`);
}
main().catch((e) => log(`failed: ${(e as Error).message}`));

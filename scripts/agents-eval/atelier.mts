/**
 * Lab only, and only after the owner's yes to CAP: our designer (server/modules/atelier) builds a page with the real
 * models, the whole way an owner goes: sign in, the profile, the photos, the answer about pictures made with AI, the
 * press, a yes to every picture, and the page online on this machine alone. The made-up businesses of the rehearsals,
 * so that what the product makes can be held beside what the rehearsals made. Nobody is contacted. The cap
 * is held by the product's own budget; every answer of the designer is kept, to read where the money went. The result
 * is sealed. EVAL_RUN=at-<n>. Without real keys (ANTHROPIC_BASE_URL on this machine) it is a free dry run.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

/** Dollars for the whole run, and for one page, its pictures included. Zero until the owner says yes to a run again: the one of 23 Dec 2026 (at most 6) was made. */
const CAP = 0, PAGE = 0;
const WHO = ["drive"] as const;

const dry = /^http:\/\/127\.0\.0\.1:/.test(process.env.ANTHROPIC_BASE_URL ?? "");
const run = process.env.EVAL_RUN ?? "";
const ROOT = process.env.EVAL_ROOT || "/data/agents-eval";
const OUT = path.join(ROOT, run.replace(/[^\w-]/g, "") || "none");
const PORT = Number(process.env.PORT ?? 8080), HERE = "http://127.0.0.1:4199";
fs.mkdirSync(OUT, { recursive: true });
Object.assign(process.env, { DATA_DIR: path.join(OUT, "data"), PORT: "4199", PUBLIC_URL: HERE, VITEST: "1", SITE_WORKSHOP: "1" }); // VITEST: importing the server does not start it, nor its scheduler
process.env.BUDGET_SYSTEM_MONTH_USD = process.env.BUDGET_SYSTEM_DAY_USD = String(dry ? 50 : CAP);
if (PAGE) process.env.SITE_PAGE_USD = String(PAGE);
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

type Step = { at: number; model: string; usage: Record<string, unknown>; stop: string; text: string; tools: { name: string; input: string }[] };
/** What the designer answered, out of the stream: its words, its tools and what it cost. */
const steps: Step[] = [];
function hear(sse: string, at: number) {
  const s: Step = { at, model: "", usage: {}, stop: "", text: "", tools: [] };
  for (const line of sse.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    try {
      const e = JSON.parse(line.slice(6));
      if (e.type === "message_start") Object.assign(s, { model: e.message.model, usage: { ...e.message.usage } });
      if (e.type === "content_block_start" && e.content_block.type === "tool_use") s.tools.push({ name: e.content_block.name, input: "" });
      if (e.type === "content_block_delta" && e.delta.type === "text_delta") s.text += e.delta.text;
      if (e.type === "content_block_delta" && e.delta.type === "input_json_delta" && s.tools.length) s.tools.at(-1)!.input += e.delta.partial_json;
      if (e.type === "message_delta") Object.assign(s, { stop: e.delta.stop_reason ?? "", usage: { ...s.usage, ...e.usage } });
    } catch {
      /* a line cut in the middle */
    }
  }
  for (const t of s.tools) t.input = t.input.slice(0, 40_000);
  steps.push(s);
}
const real = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const res = await real(url as string, init);
  const to = String(url instanceof Request ? url.url : url);
  if (/\/v1\/messages/.test(to) && /event-stream/.test(res.headers.get("content-type") ?? "")) {
    const at = Date.now();
    void res.clone().text().then((t) => hear(t, at), () => {});
  }
  return res;
};

type Who = { l: "he" | "it"; name: string; about: string; phone: string; hours: string; area: string; services: { name: string; price: string; duration: string; notes: string }[]; brief: Record<string, string>; choice: "me" | "things"; photos: { file: string; kind: "me" | "place" | "work"; about?: string }[]; faq?: { q: string; a: string }[] };
const BUSINESS: Record<"drive" | "studio" | "plumber", Who> = {
  drive: {
    l: "he", name: "נהיגה עם סיגל", phone: "052-555-0148", hours: "ימים א'-ה' 7:00-20:00, יום ו' 7:00-13:00", area: "באר שבע, עומר, להבים ומיתר",
    about: "מורה נהיגה בבאר שבע, על רכב אוטומטי. תלמידים חדשים, וגם אנשים שיש להם רישיון ולא נוהגים כבר שנים.",
    services: [
      { name: "שיעור נהיגה", price: "170 ₪", duration: "40 דקות", notes: "אוספת מהבית או מבית הספר" },
      { name: "שיעור כפול", price: "320 ₪", duration: "80 דקות", notes: "" },
      { name: "שיעור למי שיש רישיון ולא נוהג", price: "200 ₪", duration: "שעה", notes: "אפשר גם באוטו שלכם" },
      { name: "יום הטסט", price: "380 ₪", duration: "", notes: "שיעור לפני הטסט והאוטו לטסט" },
    ],
    faq: [{ q: "אפשר לשלם בביט?", a: "כן, אחרי כל שיעור." }],
    brief: {
      story: "אני סיגל. 12 שנה נהגתי באוטובוס עירוני, ולפני 19 שנה עברתי לשבת בכיסא שליד. אני מלמדת על האוטו האדום הזה, כל באר שבע כבר מכירה אותו.",
      praise: "אומרים שאצלי לא צועקים. הרבה באים אליי אחרי שנכשלו בטסט אצל מישהו אחר, והם כבר מפחדים מהאוטו.",
      different: "את השיעור הראשון עושים במגרש ריק. בלי מכוניות, בלי צפירות. לכביש יוצאים רק כשהתלמיד אומר לי שהוא מוכן, לא כשאני אומרת.",
      detail: "יש לי דוושת בלם גם בצד שלי. אני אומרת לכולם: כל עוד אני פה, אתם לא לבד. ובתא הכפפות יש תמיד סוכריות לימון.",
    },
    choice: "me",
    photos: [{ file: "sigal-car.jpg", kind: "me", about: "אני והאוטו, בחניה ליד הבית" }, { file: "lot.jpg", kind: "place", about: "המגרש שבו מתחילים" }],
  },
  studio: {
    l: "he", name: "קיר כפול", phone: "052-555-0199", hours: "ימים א'-ה' 12:00-22:00, יום ו' 9:00-13:00", area: "חולון, קריית שרת",
    about: "אולפן הקלטות קטן בחולון, בתוך מקלט ישן של בניין. בעיקר לאנשים שאף פעם לא הקליטו: שיר ליום הולדת או לחתונה, פודקאסט ראשון, סיפור החיים של סבא וסבתא. את הכתובת המדויקת אני שולחת כשקובעים. האולפן של אדם אחד: רק אני שם, ומי שבא.",
    services: [
      { name: "שיר אחד, מההקלטה ועד קובץ מוכן", price: "950 ₪", duration: "כ-3 שעות", notes: "" },
      { name: "פודקאסט, שעה באולפן", price: "280 ₪", duration: "שעה", notes: "עד 3 משתתפים" },
      { name: "סיפור חיים של סבא או סבתא", price: "1,400 ₪", duration: "שתי פגישות של שעתיים", notes: "" },
    ],
    brief: {
      story: "קוראים לי רונית. עשרים שנה הייתי טכנאית סאונד באולפנים של אחרים. לפני שנה בניתי אולפן משלי במקלט הישן של הבניין. בניתי אותו לבד: קיר בתוך קיר, עם אוויר ביניהם, ככה שלא נכנס רעש מבחוץ ולא יוצא רעש החוצה. למעלה עוברים אוטובוסים ובפנים לא שומעים כלום.",
      praise: "רוב האנשים שמגיעים אליי אומרים במשפט הראשון: אני לא יודע לשיר.",
      different: "אני לא מראה את השעון. משלמים על שיר, לא על שעות. ממשיכים עד שזה נשמע כמו שרצינו.",
      detail: "לפני כל הקלטה אני שמה קומקום. תה עם נענע. הגרון צריך עשר דקות, וגם הבן אדם.",
    },
    choice: "me",
    photos: [{ file: "ronit-desk.jpg", kind: "me" }, { file: "ronit-door.jpg", kind: "me" }, { file: "room.jpg", kind: "place" }, { file: "door.jpg", kind: "place" }],
  },
  plumber: {
    l: "it", name: "Marta Idraulica", phone: "351 555 0199", hours: "lun-ven 8:00-19:00, sab 9:00-13:00", area: "Torino: San Salvario, Vanchiglia, Borgo Po, Crocetta",
    about: "Idraulica a Torino. Piccole riparazioni, scaldabagni, bagni rifatti. Lavoro da sola. Rispondo io ai messaggi, di solito tra un lavoro e l'altro. Non ho foto, non mi piace farmi fotografare.",
    services: [
      { name: "Perdita (rubinetto, sifone, cassetta del WC)", price: "60 €", duration: "", notes: "uscita e prima mezz'ora incluse" },
      { name: "Sostituzione scaldabagno elettrico", price: "da 180 €", duration: "", notes: "più l'apparecchio" },
      { name: "Rifacimento bagno", price: "", duration: "", notes: "preventivo gratuito" },
    ],
    brief: {
      story: "Mi chiamo Marta, ho 38 anni e faccio l'idraulica da dodici. Mio nonno era idraulico alla Fiat. Ho ancora la sua chiave a pappagallo del 1961 e la uso tutti i giorni.",
      praise: "La gente ha paura di tre cose: del conto, del disastro in casa e che non si presenti nessuno.",
      different: "Mi mandi una foto del problema e ti dico il prezzo prima di uscire. Quello è, e quello resta.",
      detail: "Metto le soprascarpe e il telo prima ancora di aprire la cassetta. Quando esco il pavimento è asciutto.",
    },
    choice: "things",
    photos: [],
  },
};

async function main() {
  if (!/^at-\d+$/.test(run)) return log("not running: EVAL_RUN is not at-<n>");
  if (!dry && !CAP) return log("not running: no cap was approved");
  if (fs.existsSync(path.join(OUT, "started"))) return log("already started once: not running again, serving what is there");
  fs.writeFileSync(path.join(OUT, "started"), new Date().toISOString());
  const { db, openDb, setDb } = await import("../../server/db");
  const { ENV } = await import("../../server/env");
  setDb(openDb(path.join(process.env.DATA_DIR!, "eval.db")));
  (ENV as { market?: unknown }).market = null; // one Hebrew and one Italian business in the same process
  const { createApp } = await import("../../server/index");
  const { setupClient } = await import("../../server/vite");
  const { createUserWithWorkspace } = await import("../../server/auth");
  const { ProfileSchema } = await import("../../shared/profile");
  const { getPage, picturesOf, pictureData } = await import("../../server/modules/atelier/store");
  const { pageDone } = await import("../../server/modules/atelier/job");
  const app = createApp();
  await setupClient(app, true);
  await new Promise<void>((ok) => void app.listen(ENV.port, "127.0.0.1", () => ok()));
  // The budget's own book, and not the table of usage, which knows the words but not the pictures.
  const spent = () => (db().prepare("SELECT COALESCE(SUM(cost_usd),0) AS u FROM budget_ledger").get() as { u: number }).u;
  const results: Record<string, unknown>[] = [];
  /** At every new stage too, and not only at the end: what was paid for is not lost when this machine falls in the middle. */
  const keep = () => {
    fs.writeFileSync(`${RESULT}.new`, JSON.stringify({ usd: spent(), results, steps }));
    fs.renameSync(`${RESULT}.new`, RESULT);
  };

  const one = async (who: keyof typeof BUSINESS) => {
    const b = BUSINESS[who], l = b.l, email = `${who}-${run}@example.com`, password = crypto.randomBytes(12).toString("base64url") + "aA1!", t0 = Date.now(), before = spent();
    const { workspaceId: ws } = createUserWithWorkspace(email, "Lab", password, b.name, l, { verified: true });
    db().prepare("UPDATE workspaces SET plan = 'business', business_description = ?, profile = ? WHERE id = ?").run(b.about, JSON.stringify(ProfileSchema.parse({ phone: b.phone, hours: b.hours, serviceArea: b.area, services: b.services, faq: b.faq ?? [] })), ws);
    let cookie = "";
    const go = async (method: string, url: string, body?: object) => {
      const r = await real(HERE + url, { method, headers: { cookie, "content-type": "application/json" }, body: body && JSON.stringify(body) });
      cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") || cookie;
      const t = await r.text();
      if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${t.slice(0, 200)}`);
      return /json/.test(r.headers.get("content-type") ?? "") ? JSON.parse(t) : t;
    };
    await go("POST", "/api/auth/login", { email, password });
    const { content } = await go("GET", "/api/site/content");
    await go("PUT", "/api/site/content", { ...content, brief: { ...content.brief, ...b.brief } });
    for (const p of b.photos) {
      const m = await go("POST", "/api/studio/uploads", { filename: p.file, base64: fs.readFileSync(new URL(`./atelier-photos/${p.file}`, import.meta.url)).toString("base64") });
      await go("POST", "/api/site/page/photos", { id: m.id, kind: p.kind, about: p.about });
    }
    await go("PUT", "/api/site/page/choice", { choice: b.choice });
    const { page: started } = await go("POST", "/api/site/page/build"), id = started.id as string;
    let stage = "", over = false, online = "", first: unknown = null;
    const drawn = () => picturesOf(id).map((x) => ({ ...x, data: pictureData(ws, x.file)?.toString("base64") ?? "" }));
    const at = results.length;
    const write = () => {
      const p = getPage(ws, id)!;
      const out = {
        who, l, id, status: p.status, minutes: (Date.now() - t0) / 60_000, usd: spent() - before, plan: p.plan, files: p.files, eyes: p.eyes, faults: p.faults, pictures: drawn(),
        usage: db().prepare("SELECT what, model, state, count(*) AS n, SUM(cost_usd) AS usd FROM budget_ledger WHERE workspace_id = ? GROUP BY what, model, state").all(ws),
        first, online,
      };
      results[at] = out;
      keep();
      return out;
    };
    void pageDone(id).finally(() => (over = true));
    while (!over) {
      const now = getPage(ws, id)?.stage ?? "";
      if (now !== stage) {
        log(`${who} ${(stage = now) || "done"} $${(spent() - before).toFixed(2)} ${Math.round((Date.now() - t0) / 60_000)} min`);
        // The page as it was before someone else looked at it, to see afterwards what the second round gave for its money.
        if (now === "eyes" && !first) first = { usd: spent() - before, files: getPage(ws, id)!.files, faults: getPage(ws, id)!.faults, pictures: drawn() };
        write();
      }
      await new Promise((ok) => setTimeout(ok, dry ? 300 : 3000));
    }
    const p = write();
    // The rest of the way: a yes to every picture, the page online on this machine, and a visitor who opens it.
    if (p.status === "ready")
      try {
        const { page } = await go("GET", "/api/site/page");
        if (page.pictures.length) await go("POST", "/api/site/page/pictures", { id, name: page.pictures.map((x: { name: string }) => x.name), approved: true });
        const on = await go("POST", "/api/site/page/publish", { id });
        online = `${on.live?.status ?? "no"} ${(await go("GET", on.url)).length} letters`;
      } catch (e) {
        online = `not online: ${(e as Error).message.slice(0, 300)}`;
      }
    log(`${who}: ${p.status}, $${p.usd.toFixed(2)}, ${p.minutes.toFixed(0)} min, ${p.pictures.length} pictures, ${online}`);
    write();
  };
  for (const who of WHO)
    await one(who).catch((e) => {
      log(`${who}: ${(e as Error).message.slice(0, 400)}`);
      results.push({ who, error: (e as Error).message.slice(0, 400) });
      keep();
    });
  log(`done: $${spent().toFixed(3)}`);
}
await main().catch((e) => log(`stopped: ${(e as Error).message}`));

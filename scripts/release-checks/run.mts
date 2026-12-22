/**
 * Release 2026-12-21, owner-approved paid checks (hard cap $1.00 in all), run once on the lab:
 *  1. voices: ElevenLabs library voices, native Hebrew and Italian, each saying two business sentences (eleven_v3);
 *  2. transcription: gpt-transcribe through the product's own transcribe() (languages[]), on those clips;
 *  3. images: 6 pictures with gpt-image-2.6-flare through the product's own provider.
 * The outputs are sealed with a public key whose private half never leaves the operator's machine, and served at
 * /sealed. No key is printed or written anywhere. CHECK_RUN=go-<n> runs once per n.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const CAP = Number(process.env.CHECK_CAP || "0.5"); // owner: $1.00 for all checks; this run takes at most its share
const ROOT = process.env.CHECKS_ROOT || "/data/release-checks";
const run = process.env.CHECK_RUN ?? "";
const OUT = path.join(ROOT, run.replace(/[^\w-]/g, "") || "none");
const PUB = fs.readFileSync(new URL("./seal-pub.pem", import.meta.url), "utf8");
fs.mkdirSync(OUT, { recursive: true });

let spent = 0;
const ledger: { what: string; usd: number; note?: string }[] = [];
const log = (s: string) => {
  console.log(`[checks] ${s}`);
  fs.appendFileSync(path.join(OUT, "log.txt"), `${new Date().toISOString()} ${s}\n`);
};
const reserve = (what: string, usd: number) => {
  if (spent + usd > CAP) throw new Error(`cap: ${what} would pass $${CAP} (spent ${spent.toFixed(3)})`);
  spent += usd;
  ledger.push({ what, usd });
};

// ------------------------------------------------------------------------------------------------ voices
const SENTENCES: Record<"he" | "it", string[]> = {
  he: [
    "שלום, הגעתם למספרה של דנה. מה אפשר לעשות בשבילכם היום?",
    "מעולה, קבעתי לך תור ליום שלישי בארבע וחצי אחר הצהריים. נשלח תזכורת יום לפני.",
  ],
  it: [
    "Buongiorno, avete chiamato il Salone di Anna. Come posso aiutarvi oggi?",
    "Perfetto, le ho fissato un appuntamento per martedì alle quattro e mezza. Le mando un promemoria il giorno prima.",
  ],
};
const EL_PER_CHAR = 0.0001; // eleven_v3 list price, $0.10 per 1,000 characters (conservative)

type Lib = { public_owner_id: string; voice_id: string; name: string; accent?: string; gender?: string; age?: string; use_case?: string; descriptive?: string; language?: string; preview_url?: string; locale?: string };
async function library(lang: string, gender: string): Promise<Lib[]> {
  const q = new URLSearchParams({ language: lang, gender, page_size: "40", sort: "usage_character_count_1y" });
  const r = await fetch(`https://api.elevenlabs.io/v1/shared-voices?${q}`, { headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY! } });
  if (!r.ok) throw new Error(`library ${r.status}`);
  return ((await r.json()) as { voices?: Lib[] }).voices ?? [];
}
const NATIVE: Record<string, RegExp> = { he: /israel|hebrew|^$/i, it: /ital|roman|milan|standard|neutral|^$/i };
const GOOD_USE = /conversational|customer|narrat|social|informative|entertain|^$/i;
function pick(list: Lib[], lang: "he" | "it", n: number) {
  return list.filter((v) => (v.language ?? lang) === lang && NATIVE[lang].test(v.accent ?? "") && GOOD_USE.test(v.use_case ?? "")).slice(0, n);
}

async function speak(voice: string, text: string, lang: string) {
  const t0 = Date.now();
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "content-type": "application/json" },
    body: JSON.stringify({ text, model_id: "eleven_v3", language_code: lang }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!r.ok) throw new Error(`tts ${r.status} ${(await r.text()).slice(0, 160)}`);
  return { mp3: Buffer.from(await r.arrayBuffer()), ms: Date.now() - t0 };
}

type Clip = { lang: "he" | "it"; voice: string; name: string; gender: string; accent: string; age: string; useCase: string; i: number; text: string; file: string; ms: number };
async function voices(): Promise<Clip[]> {
  if (!process.env.ELEVENLABS_API_KEY) {
    log("voices: no ELEVENLABS_API_KEY on this service; test recordings for transcription come from OpenAI speech");
    return openaiClips();
  }
  const clips: Clip[] = [];
  const chosen: Record<string, unknown[]> = {};
  for (const lang of ["he", "it"] as const) {
    const vs = [...pick(await library(lang, "female"), lang, 3), ...pick(await library(lang, "male"), lang, 2)];
    chosen[lang] = vs.map((v) => ({ name: v.name, gender: v.gender, accent: v.accent, age: v.age, use: v.use_case, descriptive: v.descriptive }));
    for (const v of vs) {
      for (const [i, text] of SENTENCES[lang].entries()) {
        reserve(`voice ${lang} ${v.name} #${i + 1}`, text.length * EL_PER_CHAR);
        try {
          const { mp3, ms } = await speak(v.voice_id, text, lang);
          const file = `voices/${lang}-${v.voice_id}-${i + 1}.mp3`;
          fs.mkdirSync(path.join(OUT, "voices"), { recursive: true });
          fs.writeFileSync(path.join(OUT, file), mp3);
          clips.push({ lang, voice: v.voice_id, name: v.name, gender: v.gender ?? "", accent: v.accent ?? "", age: v.age ?? "", useCase: v.use_case ?? "", i: i + 1, text, file, ms });
          log(`voice ${lang} ${v.name} #${i + 1}: ${mp3.length} bytes in ${ms} ms`);
        } catch (e) {
          log(`voice ${lang} ${v.name} #${i + 1}: FAILED ${(e as Error).message}`);
          if (i === 0) break; // the voice itself is not usable: skip its second sentence
        }
      }
    }
  }
  fs.writeFileSync(path.join(OUT, "voices.json"), JSON.stringify({ chosen, clips }, null, 1));
  return clips;
}

/** Recordings to transcribe when ElevenLabs is not here: the business sentences, plus three harder ones, said by gpt-4o-mini-tts. */
const EXTRA: Record<"he" | "it", string[]> = {
  he: ["אפשר לקבוע לי תור לתספורת ביום רביעי בעשר וחצי? הטלפון שלי אפס חמש שתיים, שלוש ארבע חמש, שש שבע שמונה תשע.", "רציתי לבטל את התור של מחר, ואם אפשר להעביר אותו לשבוע הבא.", "כמה עולה צביעת שורשים, וכמה זמן זה לוקח בערך?"],
  it: ["Vorrei prenotare un taglio per mercoledì alle dieci e mezza. Il mio numero è tre quattro sette, uno due tre, quattro cinque sei sette.", "Volevo disdire l'appuntamento di domani e, se possibile, spostarlo alla settimana prossima.", "Quanto costa la tinta alla radice e quanto tempo ci vuole più o meno?"],
};
async function openaiClips(): Promise<Clip[]> {
  const clips: Clip[] = [];
  fs.mkdirSync(path.join(OUT, "voices"), { recursive: true });
  for (const lang of ["he", "it"] as const) {
    for (const [i, text] of [...SENTENCES[lang], ...EXTRA[lang]].entries()) {
      reserve(`speech ${lang} #${i + 1}`, 0.002);
      const t0 = Date.now();
      try {
        const r = await fetch(`${process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"}/audio/speech`, {
          method: "POST",
          headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "content-type": "application/json" },
          body: JSON.stringify({ model: "gpt-4o-mini-tts", voice: "coral", input: text, response_format: "mp3" }),
          signal: AbortSignal.timeout(60_000),
        });
        if (!r.ok) throw new Error(`speech ${r.status} ${(await r.text()).slice(0, 160)}`);
        const file = `voices/${lang}-openai-${i + 1}.mp3`;
        fs.writeFileSync(path.join(OUT, file), Buffer.from(await r.arrayBuffer()));
        clips.push({ lang, voice: "openai-coral", name: "OpenAI coral (today's voice)", gender: "", accent: "", age: "", useCase: "", i: i + 1, text, file, ms: Date.now() - t0 });
        log(`speech ${lang} #${i + 1}: ok in ${Date.now() - t0} ms`);
      } catch (e) {
        log(`speech ${lang} #${i + 1}: FAILED ${(e as Error).message}`);
      }
    }
  }
  return clips;
}

// ------------------------------------------------------------------------------------------------ transcription
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
function cer(ref: string, hyp: string) {
  const a = [...norm(ref)], b = [...norm(hyp)];
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return a.length ? d[a.length][b.length] / a.length : 0;
}
async function transcription(clips: Clip[]) {
  process.env.OPENAI_TRANSCRIBE_MODEL = "gpt-transcribe";
  process.env.OPENAI_TRANSCRIBE_SUCCESSOR_MODEL = "gpt-transcribe";
  const { transcribe } = await import("../../server/modules/transcribe");
  const rows: unknown[] = [];
  for (const lang of ["he", "it"] as const) {
    for (const c of clips.filter((x) => x.lang === lang).slice(0, 5)) {
      reserve(`stt ${c.file}`, 0.0045 * 0.25); // under 15 s a clip
      const t0 = Date.now();
      try {
        const text = await transcribe(fs.readFileSync(path.join(OUT, c.file)), "audio/mpeg", lang);
        rows.push({ lang, file: c.file, said: c.text, heard: text, cer: Number(cer(c.text, text).toFixed(3)), ms: Date.now() - t0 });
        log(`stt ${lang} ${c.file}: cer ${cer(c.text, text).toFixed(3)} in ${Date.now() - t0} ms`);
      } catch (e) {
        rows.push({ lang, file: c.file, error: (e as Error).message });
        log(`stt ${lang} ${c.file}: FAILED ${(e as Error).message}`);
      }
    }
  }
  fs.writeFileSync(path.join(OUT, "transcription.json"), JSON.stringify(rows, null, 1));
}

// ------------------------------------------------------------------------------------------------ images
const SHOTS: { name: string; prompt: string; complexity?: "medium" }[] = [
  { name: "he-bakery", prompt: "Morning in a small neighbourhood bakery in Tel Aviv: fresh challah and sourdough loaves on wooden shelves, warm window light, a baker's floured hands, natural photo, not staged." },
  { name: "he-salon", prompt: "A calm, modern hair salon in Haifa at midday, one stylist finishing a client's haircut, plants, soft daylight, natural documentary photo." },
  { name: "he-poster", prompt: "A clean square social post for a bakery: a loaf of bread on linen, with the Hebrew headline \"לחם טרי כל בוקר\" set in a bold modern Hebrew typeface, right-to-left, spelled exactly.", complexity: "medium" },
  { name: "it-trattoria", prompt: "A family trattoria in Bologna at lunchtime, a plate of fresh tagliatelle al ragù on a checked tablecloth, warm light, natural photo, not staged." },
  { name: "it-bnb", prompt: "A sunny bed and breakfast room in Liguria with a balcony over the sea, linen sheets, terracotta floor, natural photo.", complexity: "medium" },
  { name: "it-poster", prompt: "A clean square social post for a bakery: a loaf of bread on linen, with the Italian headline \"Pane fresco ogni mattina\" in an elegant serif, spelled exactly.", complexity: "medium" },
];
async function images() {
  const { openAI, estimate } = await import("../../server/modules/visual/provider");
  const model = "gpt-image-2.6-flare";
  const rows: unknown[] = [];
  fs.mkdirSync(path.join(OUT, "images"), { recursive: true });
  for (const s of SHOTS) {
    const est = estimate({ quality: "medium", size: "1024x1024", promptChars: s.prompt.length, model });
    reserve(`image ${s.name}`, Math.max(0.06, est.usd));
    const t0 = Date.now();
    try {
      const r = await openAI.generate({ prompt: s.prompt, size: "1024x1024", quality: "medium", transparent: false, model, ...(s.complexity ? { complexity: s.complexity } : {}) });
      fs.writeFileSync(path.join(OUT, "images", `${s.name}.png`), r.png);
      rows.push({ name: s.name, complexity: s.complexity ?? "default (high)", ms: Date.now() - t0, usage: r.usage });
      log(`image ${s.name}: ${r.png.length} bytes in ${Date.now() - t0} ms`);
    } catch (e) {
      rows.push({ name: s.name, error: (e as Error).message });
      log(`image ${s.name}: FAILED ${(e as Error).message}`);
    }
  }
  fs.writeFileSync(path.join(OUT, "images.json"), JSON.stringify(rows, null, 1));
}

// ------------------------------------------------------------------------------------------------ run once, then serve sealed
function seal(body: Buffer) {
  const key = crypto.randomBytes(32), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([c.update(body), c.final()]);
  const wrapped = crypto.publicEncrypt({ key: PUB, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, key);
  const len = Buffer.alloc(2);
  len.writeUInt16BE(wrapped.length);
  return Buffer.concat([len, wrapped, iv, c.getAuthTag(), enc]);
}
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.relative(OUT, path.join(dir, e.name))]));

http
  .createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/api/healthz") return void res.writeHead(200).end("ok");
    if (url.pathname === "/sealed") return void res.writeHead(200).end(seal(Buffer.from(files(OUT).join("\n"))));
    if (url.pathname.startsWith("/sealed/")) {
      const file = path.resolve(OUT, decodeURIComponent(url.pathname.slice(8)));
      if (!file.startsWith(OUT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return void res.writeHead(404).end();
      return void res.writeHead(200).end(seal(fs.readFileSync(file)));
    }
    res.writeHead(404).end();
  })
  .listen(Number(process.env.PORT ?? 8080));

const done = path.join(OUT, "done.json");
if (!/^go-\d+$/.test(run)) log(`not running: CHECK_RUN=${run || "(unset)"}`);
else if (fs.existsSync(done)) log("already ran; serving results");
else {
  try {
    const clips = await voices();
    if (clips.length) await transcription(clips);
    else log("transcription: skipped, no clips");
    await images();
  } catch (e) {
    log(`stopped: ${(e as Error).message}`);
  }
  fs.writeFileSync(done, JSON.stringify({ spentEstimateUsd: Number(spent.toFixed(4)), cap: CAP, ledger }, null, 1));
  log(`done, estimated spend $${spent.toFixed(3)}`);
}

/**
 * 7D.13 F: service continuity for models with a shutdown date. Mock providers only: fetch is stubbed,
 * no key is real and nothing leaves the machine. The clock is injected, before and after each date.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, openDb, setDb } from "./db";
import { ENV } from "./env";
import { translate } from "../shared/i18n";
import { RETIREMENTS, ModelRetiredError, resolveModel, continuityReport, setContinuityClock, _resetContinuity } from "./modules/continuity/retirements";
import { planSpeech } from "./modules/continuity/speech";
import { planMusic } from "./modules/continuity/music";
import { continuityImageProvider } from "./modules/continuity/images";
import { speak } from "./modules/tts";
import { transcribe } from "./modules/transcribe";
import { generateImage } from "./modules/studio/imagegen";
import { ProviderError, type ImageProvider, type GenRequest, type EditRequest } from "./modules/visual/provider";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "continuity-"));
setDb(openDb(":memory:"));
ENV.dataDir = tmp;
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','מספרה','he','business',0), ('it1','Barbiere','it','business',0)").run();

const at = (iso: string) => () => Date.parse(iso);
const ROOT = path.resolve(import.meta.dirname, "..");

type Seen = { url: string; json?: Record<string, unknown>; form?: FormData };
let seen: Seen[];
let reply: (s: Seen) => Response;
const mp3 = Buffer.from("ID3fake-mp3");

const SETTINGS = [
  "OPENAI_API_KEY", "OPENAI_BASE_URL", "ELEVENLABS_API_KEY", "ELEVENLABS_VOICE_ID", "ELEVENLABS_MODEL", "VOICE_ENGINE", "VOICE_FALLBACK_ENGINE",
  "OPENAI_TTS_MODEL", "OPENAI_TTS_SUCCESSOR_MODEL", "OPENAI_AUDIO_MODEL", "OPENAI_AUDIO_SUCCESSOR_MODEL", "OPENAI_TRANSCRIBE_MODEL",
  "OPENAI_TRANSCRIBE_SUCCESSOR_MODEL", "TRANSCRIBE_FALLBACK", "ELEVENLABS_STT_MODEL", "OPENAI_IMAGE_MODEL", "OPENAI_IMAGE_SUCCESSOR_MODEL",
  "OPENAI_IMAGE_TRANSPARENT", "ELEVENLABS_MUSIC_MODEL", "ELEVENLABS_MUSIC_SUCCESSOR_MODEL", "OPENAI_CAPTIONS_SUCCESSOR_MODEL", "CONTINUITY_WARN_DAYS",
  "HEBREW_NIQQUD", "ANTHROPIC_API_KEY", "STUDIO_MUSIC",
];

beforeEach(() => {
  _resetContinuity();
  for (const k of SETTINGS) vi.stubEnv(k, "");
  vi.stubEnv("HEBREW_NIQQUD", "off");
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  // Release 2026-12-21: the code's defaults are now the successors; these tests cover a business still set to the
  // retiring models (an explicit setting), which is what the guards are for.
  vi.stubEnv("OPENAI_TRANSCRIBE_MODEL", "gpt-4o-transcribe");
  vi.stubEnv("OPENAI_IMAGE_MODEL", "gpt-image-2");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  seen = [];
  reply = (s) => {
    if (s.url.includes("/images/")) return Response.json({ data: [{ b64_json: Buffer.from("png").toString("base64") }] });
    if (s.url.includes("/audio/transcriptions")) return Response.json({ text: "  שלום, מחר בעשר  " });
    if (s.url.includes("speech-to-text")) return Response.json({ text: "  ciao, domani alle dieci  ", words: [] });
    if (s.url.includes("/chat/completions")) return Response.json({ choices: [{ message: { audio: { data: mp3.toString("base64") } } }] });
    return new Response(mp3, { status: 200, headers: { "content-type": "audio/mpeg" } });
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const s: Seen = { url: String(url) };
      if (init.body instanceof FormData) s.form = init.body;
      else if (typeof init.body === "string") s.json = JSON.parse(init.body);
      seen.push(s);
      return reply(s);
    })
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setContinuityClock(null);
});

// ---- the registry ------------------------------------------------------------------------------

describe("what retires, and when", () => {
  it("has the dates of the official deprecation pages (gpt-image-2 is 10 Feb, not 26 Feb)", () => {
    expect(Object.fromEntries(Object.values(RETIREMENTS).map((r) => [r.model, r.shutdown]))).toEqual({
      "gpt-4o-mini-tts": "2027-01-06",
      "gpt-audio": "2027-01-20",
      music_v1: "2027-01-31",
      "gpt-image-2": "2027-02-10",
      "gpt-4o-transcribe": "2027-02-26",
      "whisper-1": "2027-02-26",
    });
  });

  it("names only successors recorded in the repo's deprecation docs, and none where none is known", () => {
    const docs = fs.readFileSync(path.join(ROOT, "server/tests/fixtures/release/DEPRECATION.md"), "utf8") + fs.readFileSync(path.join(ROOT, "server/tests/fixtures/release/MODELS-7d9.md"), "utf8");
    for (const r of Object.values(RETIREMENTS)) for (const s of r.documented) expect(docs, `${r.model} -> ${s}`).toContain(s);
    expect(RETIREMENTS["gpt-4o-mini-tts"].documented).toEqual([]); // the documented one needs the Realtime API: owner decision
    expect(RETIREMENTS["whisper-1"].documented).toEqual([]); // no word timestamps in the documented one
  });
});

describe("the guard", () => {
  it("uses the model as configured long before, warns inside 30 days, and never calls it from the date", () => {
    expect(resolveModel("gpt-4o-mini-tts", { now: Date.parse("2026-11-01T12:00:00Z") })).toMatchObject({ model: "gpt-4o-mini-tts", action: "use" });
    expect(resolveModel("gpt-4o-mini-tts", { now: Date.parse("2026-12-20T12:00:00Z") })).toMatchObject({ model: "gpt-4o-mini-tts", action: "warn", daysLeft: 17 });
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("OPENAI_TTS_SUCCESSOR_MODEL"));
    expect(resolveModel("gpt-4o-mini-tts", { now: Date.parse("2027-01-05T23:59:59Z") }).action).toBe("warn");
    expect(() => resolveModel("gpt-4o-mini-tts", { now: Date.parse("2027-01-06T00:00:00Z") })).toThrow(ModelRetiredError);
  });

  it("switches to the configured successor, never to one that is itself shut down", () => {
    const after = Date.parse("2027-02-27T00:00:00Z");
    expect(resolveModel("gpt-4o-transcribe", { now: after, successor: "gpt-transcribe" })).toMatchObject({ model: "gpt-transcribe", action: "switch" });
    expect(() => resolveModel("gpt-4o-mini-tts", { now: after, successor: "gpt-audio" })).toThrow(ModelRetiredError);
    expect(resolveModel("claude-sonnet-5-5", { now: after })).toEqual({ model: "claude-sonnet-5-5", action: "use" });
  });

  it("tells the person what happened and what the admin must set, in Hebrew and in Italian", () => {
    let err: ModelRetiredError | undefined;
    try {
      resolveModel("gpt-4o-transcribe", { now: Date.parse("2027-03-01T00:00:00Z") });
    } catch (e) {
      err = e as ModelRetiredError;
    }
    expect(err?.status).toBe(503);
    const he = translate("he", err!.key, err!.vars);
    const it = translate("it", err!.key, err!.vars);
    for (const t of [he, it]) expect(t).toMatch(/gpt-4o-transcribe.*2027-02-26.*OPENAI_TRANSCRIBE_SUCCESSOR_MODEL/);
    expect(he).toContain("מנהל הפלטפורמה");
    expect(it).toContain("amministratore");
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("Platform admin: set OPENAI_TRANSCRIBE_SUCCESSOR_MODEL (documented: gpt-transcribe)"));
  });

  it("the owner's three dates (2026-12-21): warned now for voice, not yet for images and transcription", () => {
    const today = Date.parse("2026-12-21T09:00:00Z");
    const rows = Object.fromEntries(continuityReport(today).map((r) => [r.model, r]));
    expect(rows["gpt-4o-mini-tts"]).toMatchObject({ shutdown: "2027-01-06", status: "warn", daysLeft: 16, inUse: true });
    expect(rows["gpt-image-2"]).toMatchObject({ shutdown: "2027-02-10", status: "ok" });
    expect(rows["gpt-4o-transcribe"]).toMatchObject({ shutdown: "2027-02-26", status: "ok" });
    // Each is guarded: the day before it runs as configured, from 00:00 UTC on the day it is never called.
    for (const [model, day] of [["gpt-4o-mini-tts", "2027-01-06"], ["gpt-image-2", "2027-02-10"], ["gpt-4o-transcribe", "2027-02-26"]] as const) {
      expect(resolveModel(model, { now: Date.parse(`${day}T00:00:00Z`) - 1 }).model).toBe(model);
      expect(() => resolveModel(model, { now: Date.parse(`${day}T00:00:00Z`) })).toThrow(ModelRetiredError);
    }
  });

  it("a successor that cannot work on our endpoint is never used, and the admin is told before the date", () => {
    const after = Date.parse("2027-03-01T00:00:00Z");
    // Realtime-only models (documented replacements, but not on the endpoints we call).
    expect(() => resolveModel("gpt-4o-mini-tts", { now: after, successor: "gpt-realtime-2.1-mini" })).toThrow(ModelRetiredError);
    expect(() => resolveModel("gpt-4o-mini-tts", { now: after, successor: "tts-1-hd" })).toThrow(ModelRetiredError);
    expect(() => resolveModel("gpt-4o-transcribe", { now: after, successor: "gpt-live-transcribe" })).toThrow(ModelRetiredError);
    expect(() => resolveModel("whisper-1", { now: after, successor: "gpt-transcribe" })).toThrow(ModelRetiredError);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("OPENAI_TRANSCRIBE_SUCCESSOR_MODEL=gpt-live-transcribe cannot replace it"));
    // Inside the warning window the admin learns it now, not on the day.
    vi.stubEnv("OPENAI_TTS_SUCCESSOR_MODEL", "gpt-realtime-2.1-mini");
    expect(resolveModel("gpt-4o-mini-tts", { now: Date.parse("2026-12-21T09:00:00Z") }).action).toBe("warn");
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("OPENAI_TTS_SUCCESSOR_MODEL=gpt-realtime-2.1-mini cannot replace it"));
    expect(continuityReport(after).find((r) => r.model === "gpt-4o-mini-tts")).toMatchObject({ status: "blocked", successorProblem: expect.stringContaining("/v1/audio/speech") });
    // A usable one is announced as the plan.
    vi.stubEnv("OPENAI_IMAGE_SUCCESSOR_MODEL", "gpt-image-2.6-flare");
    resolveModel("gpt-image-2", { now: Date.parse("2027-02-01T00:00:00Z") });
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("From that day gpt-image-2.6-flare (OPENAI_IMAGE_SUCCESSOR_MODEL) will be used"));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports every retirement for the admin without calling anything", () => {
    vi.stubEnv("OPENAI_IMAGE_SUCCESSOR_MODEL", "gpt-image-2.6-flare");
    vi.stubEnv("OPENAI_TRANSCRIBE_MODEL", "gpt-transcribe");
    const rows = continuityReport(Date.parse("2027-02-15T00:00:00Z"));
    const by = Object.fromEntries(rows.map((r) => [r.model, r]));
    expect(by["gpt-4o-mini-tts"].status).toBe("blocked");
    expect(by["gpt-image-2"]).toMatchObject({ status: "switched", successorConfigured: "gpt-image-2.6-flare" });
    expect(by["gpt-4o-transcribe"]).toMatchObject({ status: "warn", daysLeft: 11, inUse: false });
    expect(fetch).not.toHaveBeenCalled();
  });
});

// ---- voice (text to speech) --------------------------------------------------------------------

describe("voice replies (WhatsApp, phone, read-aloud)", () => {
  it("before the date: exactly today's request, MP3, in each language", async () => {
    setContinuityClock(at("2026-12-16T10:00:00Z"));
    for (const locale of ["he", "it"] as const) {
      const audio = await speak(locale === "he" ? "מחר יש מקום" : "Domani c'è posto", locale);
      expect(audio.equals(mp3)).toBe(true);
      expect(seen.at(-1)!.url).toBe("https://api.openai.com/v1/audio/speech");
      expect(seen.at(-1)!.json).toMatchObject({ model: "gpt-4o-mini-tts", voice: "coral", response_format: "mp3" });
      expect(String(seen.at(-1)!.json!.instructions)).toContain(locale === "he" ? "Hebrew" : "Italian");
    }
  });

  it("from 6 Jan 2027 with nothing set: no call to the dead model, a clear error", async () => {
    setContinuityClock(at("2027-01-06T08:00:00Z"));
    const e = await speak("שלום", "he").catch((x) => x);
    expect(e).toBeInstanceOf(ModelRetiredError);
    expect(translate("it", e.key, e.vars)).toContain("OPENAI_TTS_SUCCESSOR_MODEL");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("a successor model on the same endpoint keeps voice, instructions and MP3", async () => {
    setContinuityClock(at("2027-01-07T00:00:00Z"));
    vi.stubEnv("OPENAI_TTS_SUCCESSOR_MODEL", "tts-successor-under-test");
    await speak("Domani c'è posto", "it");
    expect(seen[0].json).toMatchObject({ model: "tts-successor-under-test", voice: "coral", response_format: "mp3" });
  });

  it("the fallback engine (ElevenLabs) takes over: its own voice, MP3 44.1 kHz, the right language", async () => {
    setContinuityClock(at("2027-01-07T00:00:00Z"));
    vi.stubEnv("VOICE_FALLBACK_ENGINE", "elevenlabs");
    vi.stubEnv("ELEVENLABS_API_KEY", "test-el");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "el-voice");
    expect(planSpeech("openai-tts").map((s) => s.engine)).toEqual(["elevenlabs"]);
    for (const locale of ["he", "it"] as const) {
      await speak("ok", locale, { voice: "coral" });
      const s = seen.at(-1)!;
      expect(s.url).toBe("https://api.elevenlabs.io/v1/text-to-speech/el-voice?output_format=mp3_44100_128");
      expect(s.json).toMatchObject({ model_id: "eleven_v3", language_code: locale });
    }
    expect(seen.some((s) => s.url.includes("openai"))).toBe(false);
  });

  it("gpt-audio after 20 Jan 2027 goes to its configured successor with the same MP3 request", async () => {
    setContinuityClock(at("2027-01-21T00:00:00Z"));
    vi.stubEnv("OPENAI_AUDIO_SUCCESSOR_MODEL", "gpt-audio-1.5");
    await speak("Buongiorno", "it", { engine: "openai-audio" });
    expect(seen[0].json).toMatchObject({ model: "gpt-audio-1.5", modalities: ["text", "audio"], audio: { voice: "coral", format: "mp3" } });
  });

  it("a provider failure: the fallback engine answers when set; otherwise the same error as today", async () => {
    setContinuityClock(at("2026-12-16T10:00:00Z"));
    reply = (s) => (s.url.includes("openai") ? new Response("down", { status: 500 }) : new Response(mp3));
    await expect(speak("שלום", "he")).rejects.toMatchObject({ key: "err.transcribeFailed" });
    expect(seen).toHaveLength(1);
    vi.stubEnv("VOICE_FALLBACK_ENGINE", "elevenlabs");
    vi.stubEnv("ELEVENLABS_API_KEY", "test-el");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "el-voice");
    expect((await speak("שלום", "he")).equals(mp3)).toBe(true);
    expect(seen.map((s) => new URL(s.url).host)).toEqual(["api.openai.com", "api.openai.com", "api.elevenlabs.io"]);
  });
});

// ---- transcription -----------------------------------------------------------------------------

describe("transcription (voice notes, microphone, meetings)", () => {
  const ogg = Buffer.from("OggS-fake");

  it("before the date: gpt-4o-transcribe, the business's language, a trimmed string", async () => {
    setContinuityClock(at("2026-12-16T10:00:00Z"));
    for (const lang of ["he", "it"]) {
      expect(await transcribe(ogg, "audio/ogg; codecs=opus", lang)).toBe("שלום, מחר בעשר");
      expect(seen.at(-1)!.form!.get("model")).toBe("gpt-4o-transcribe");
      expect(seen.at(-1)!.form!.get("language")).toBe(lang);
    }
  });

  it("from 26 Feb 2027 with nothing set: no call, a clear error", async () => {
    setContinuityClock(at("2027-02-26T00:00:00Z"));
    await expect(transcribe(ogg, "audio/ogg", "he")).rejects.toBeInstanceOf(ModelRetiredError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("the configured successor gets the same request (languages[] in place of language) and gives the same shape", async () => {
    setContinuityClock(at("2027-03-01T00:00:00Z"));
    vi.stubEnv("OPENAI_TRANSCRIBE_SUCCESSOR_MODEL", "gpt-transcribe");
    expect(await transcribe(ogg, "audio/ogg", "it")).toBe("שלום, מחר בעשר");
    expect(seen[0].form!.get("model")).toBe("gpt-transcribe");
    expect((seen[0].form!.get("file") as File).name).toBe("audio.ogg");
    // The speech-to-text guide: "languages replaces the singular language field. Don't send both fields."
    expect(seen[0].form!.getAll("languages[]")).toEqual(["it"]);
    expect(seen[0].form!.has("language")).toBe(false);
  });

  it("a language hint the model refuses: asked once more without it, the voice note is still heard", async () => {
    setContinuityClock(at("2027-03-01T00:00:00Z"));
    vi.stubEnv("OPENAI_TRANSCRIBE_SUCCESSOR_MODEL", "gpt-transcribe");
    reply = (s) => (s.form!.has("languages[]") ? Response.json({ error: { message: "Unsupported language code: he", param: "languages" } }, { status: 400 }) : Response.json({ text: " בסדר " }));
    expect(await transcribe(ogg, "audio/ogg", "he")).toBe("בסדר");
    expect(seen).toHaveLength(2);
    expect(seen[1].form!.has("languages[]") || seen[1].form!.has("language")).toBe(false);
    // Any other 400 is not retried.
    seen = [];
    reply = () => Response.json({ error: { message: "file is empty" } }, { status: 400 });
    await expect(transcribe(ogg, "audio/ogg", "he")).rejects.toMatchObject({ key: "err.transcribeFailed" });
    expect(seen).toHaveLength(1);
  });

  it("a model already moved by setting is not touched by the guard", async () => {
    setContinuityClock(at("2027-03-01T00:00:00Z"));
    vi.stubEnv("OPENAI_TRANSCRIBE_MODEL", "gpt-transcribe");
    await transcribe(ogg, "audio/ogg", "he");
    expect(seen[0].form!.get("model")).toBe("gpt-transcribe");
  });

  it("ElevenLabs Scribe as the fallback provider: same transcript shape, its language codes", async () => {
    setContinuityClock(at("2027-03-01T00:00:00Z"));
    vi.stubEnv("TRANSCRIBE_FALLBACK", "elevenlabs");
    vi.stubEnv("ELEVENLABS_API_KEY", "test-el");
    expect(await transcribe(ogg, "audio/ogg", "it")).toBe("ciao, domani alle dieci");
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe("https://api.elevenlabs.io/v1/speech-to-text");
    expect(seen[0].form!.get("model_id")).toBe("scribe_v1");
    expect(seen[0].form!.get("language_code")).toBe("ita");
    await transcribe(ogg, "audio/ogg", "he");
    expect(seen[1].form!.get("language_code")).toBe("heb");
  });

  it("a provider failure: Scribe answers when set; otherwise the same error as today", async () => {
    setContinuityClock(at("2026-12-16T10:00:00Z"));
    reply = (s) => (s.url.includes("openai") ? Response.json({ error: { message: "overloaded" } }, { status: 503 }) : Response.json({ text: " ok " }));
    await expect(transcribe(ogg, "audio/ogg", "he")).rejects.toMatchObject({ key: "err.transcribeFailed" });
    vi.stubEnv("TRANSCRIBE_FALLBACK", "elevenlabs");
    vi.stubEnv("ELEVENLABS_API_KEY", "test-el");
    expect(await transcribe(ogg, "audio/ogg", "he")).toBe("ok");
  });
});

// ---- images ------------------------------------------------------------------------------------

describe("images (studio and, once wired, the visual pipeline)", () => {
  it("before 10 Feb 2027: gpt-image-2, same size and quality as today", async () => {
    setContinuityClock(at("2027-02-09T23:00:00Z"));
    await generateImage("a cup", "portrait", "photo");
    expect(seen[0].json).toMatchObject({ model: "gpt-image-2", size: "1024x1536", quality: "medium" });
  });

  it("from 10 Feb 2027: the configured successor with the same size, else a clear error and no call", async () => {
    setContinuityClock(at("2027-02-10T00:00:00Z"));
    await expect(generateImage("a cup", "square", "object")).rejects.toBeInstanceOf(ModelRetiredError);
    expect(fetch).not.toHaveBeenCalled();
    vi.stubEnv("OPENAI_IMAGE_SUCCESSOR_MODEL", "gpt-image-2.6-sunburst");
    await generateImage("a cup", "square", "object");
    expect(seen[0].json).toMatchObject({ model: "gpt-image-2.6-sunburst", size: "1024x1024", quality: "medium" });
    expect(seen[0].json!.background).toBeUndefined(); // transparency is not documented for 2.6
  });

  it("a configured model that is gone falls back to the successor, not to the dead default", async () => {
    setContinuityClock(at("2027-03-01T00:00:00Z"));
    vi.stubEnv("OPENAI_IMAGE_MODEL", "gpt-image-2.5-flare");
    vi.stubEnv("OPENAI_IMAGE_SUCCESSOR_MODEL", "gpt-image-2.6-flare");
    reply = (s) => (s.json!.model === "gpt-image-2.5-flare" ? Response.json({ error: { code: "model_not_found", message: "gone" } }, { status: 404 }) : Response.json({ data: [{ b64_json: "cG5n" }] }));
    await generateImage("a cup", "landscape");
    expect(seen.map((s) => s.json!.model)).toEqual(["gpt-image-2.5-flare", "gpt-image-2.6-flare"]);
  });

  it("the visual pipeline adapter: untouched before, successor after, refused (nothing charged) without one", async () => {
    const asked: (GenRequest | EditRequest)[] = [];
    const fake: ImageProvider = { name: "fake", generate: async (r) => (asked.push(r), { png: Buffer.from("p") }), edit: async (r) => (asked.push(r), { png: Buffer.from("e") }) };
    const req: GenRequest = { prompt: "p", size: "1088x1360", quality: "high", transparent: false, model: "gpt-image-2" };
    let now = Date.parse("2027-02-01T00:00:00Z");
    const p = continuityImageProvider(fake, { now: () => now });
    await p.generate(req);
    expect(asked[0]).toBe(req);
    now = Date.parse("2027-02-10T00:00:00Z");
    const e = await p.generate(req).catch((x) => x);
    expect(e).toBeInstanceOf(ProviderError);
    expect(e.kind).toBe("no_access");
    expect(e.message).toContain("OPENAI_IMAGE_SUCCESSOR_MODEL");
    expect(asked).toHaveLength(1);
    vi.stubEnv("OPENAI_IMAGE_SUCCESSOR_MODEL", "gpt-image-2.6-sunburst");
    await p.edit({ ...req, images: [{ data: Buffer.from("x"), mime: "image/png" }] });
    expect(asked[1]).toMatchObject({ model: "gpt-image-2.6-sunburst", size: "1088x1360", quality: "high" });
  });
});

// ---- music -------------------------------------------------------------------------------------

describe("studio music", () => {
  it("before 31 Jan 2027: no model_id is sent, as today; a set model is sent", () => {
    setContinuityClock(at("2026-12-16T00:00:00Z"));
    expect(planMusic()).toMatchObject({ modelId: null });
    vi.stubEnv("ELEVENLABS_MUSIC_MODEL", "music_v2_5");
    expect(planMusic()).toMatchObject({ modelId: "music_v2_5" });
  });

  it("composes MP3 44.1 kHz with the successor after the date, and never calls music_v1 without one", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "test-el");
    const music = await import("./modules/studio/music");
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    music.setMusicFetch((async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(mp3);
    }) as unknown as typeof fetch);
    try {
      setContinuityClock(at("2027-01-31T00:00:00Z"));
      expect(await music.trackFor("he1", "calm piano", 6)).toBeNull(); // no library yet: the video has no music
      expect(calls).toHaveLength(0);
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining("ELEVENLABS_MUSIC_SUCCESSOR_MODEL"));
      vi.stubEnv("ELEVENLABS_MUSIC_SUCCESSOR_MODEL", "music_v2_5");
      const t = await music.trackFor("it1", "pianoforte calmo", 6);
      expect(t).not.toBeNull();
      expect(calls[0].url).toBe("https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128");
      expect(calls[0].body).toMatchObject({ model_id: "music_v2_5", force_instrumental: true, music_length_ms: 7000 });
    } finally {
      music.setMusicFetch(null);
    }
  });
});

// ---- captions ----------------------------------------------------------------------------------

describe("video captions (whisper-1 fallback)", () => {
  const ff = process.env.FFMPEG_PATH || (createRequire(import.meta.url)("ffmpeg-static") as string);
  const wav = path.join(tmp, "a.wav");
  spawnSync(ff, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", wav]);

  it("before the date whisper-1 is the fallback; after it, Scribe's own error is shown, whisper is not called", async () => {
    const { transcribeWords } = await import("./modules/studio/clips");
    reply = (s) => (s.url.includes("elevenlabs") ? Response.json({ detail: "down" }, { status: 500 }) : Response.json({ words: [{ word: "ciao", start: 0, end: 0.4 }] }));
    vi.stubEnv("ELEVENLABS_API_KEY", "test-el");
    setContinuityClock(at("2027-02-01T00:00:00Z"));
    expect(await transcribeWords(wav, "it")).toEqual([{ text: "ciao", start: 0, end: 0.4 }]);
    expect(seen.map((s) => s.form?.get("model") ?? s.form?.get("model_id"))).toEqual(["scribe_v1", "whisper-1"]);
    seen = [];
    setContinuityClock(at("2027-02-26T00:00:00Z"));
    await expect(transcribeWords(wav, "he")).rejects.toThrow(/ElevenLabs STT 500/);
    expect(seen).toHaveLength(1);
    vi.stubEnv("ELEVENLABS_API_KEY", "");
    await expect(transcribeWords(wav, "he")).rejects.toBeInstanceOf(ModelRetiredError);
    expect(seen).toHaveLength(1);
  });
});

// ---- the customer on WhatsApp ------------------------------------------------------------------

describe("a customer's voice note after the transcription model is shut down", () => {
  it("gets an honest answer in the business's language (asked to write), never silence", async () => {
    const { answerWhatsApp } = await import("./routes/public");
    db().prepare("INSERT INTO agents (id, workspace_id, name, role, public_token, created_at) VALUES ('a-he','he1','נועה','frontdesk','tok-he',0), ('a-it','it1','Giulia','frontdesk','tok-it',0)").run();
    setContinuityClock(at("2027-03-01T00:00:00Z"));
    for (const [id, ws, expected] of [["a-he", "he1", "server.voiceNoteUnavailable"], ["a-it", "it1", "server.voiceNoteUnavailable"]] as const) {
      const agent = db().prepare("SELECT * FROM agents WHERE id = ?").get(id) as never;
      const sent: string[] = [];
      await answerWhatsApp(agent, "whatsapp:+972500000001", undefined, { NumMedia: "1", MediaUrl0: "https://api.twilio.com/media/1", MediaContentType0: "audio/ogg" }, "https://example.test", async (t) => sent.push(t));
      expect(sent).toEqual([translate(ws === "he1" ? "he" : "it", expected)]);
    }
    // Only the media download happened: the dead model was never called.
    expect(seen.every((s) => s.url.startsWith("https://api.twilio.com/"))).toBe(true);
  });

  it("any other transcription failure (provider down) gets the same honest answer, never silence", async () => {
    const { answerWhatsApp } = await import("./routes/public");
    setContinuityClock(at("2026-12-21T10:00:00Z"));
    reply = (s) => (s.url.includes("/audio/transcriptions") ? Response.json({ error: { message: "overloaded" } }, { status: 503 }) : new Response(Buffer.from("OggS-fake"), { headers: { "content-type": "audio/ogg" } }));
    for (const [id, ws] of [["a-he", "he1"], ["a-it", "it1"]] as const) {
      const agent = db().prepare("SELECT * FROM agents WHERE id = ?").get(id) as never;
      const sent: string[] = [];
      await answerWhatsApp(agent, "whatsapp:+972500000002", undefined, { NumMedia: "1", MediaUrl0: "https://api.twilio.com/media/2", MediaContentType0: "audio/ogg" }, "https://example.test", async (t) => sent.push(t));
      expect(sent).toEqual([translate(ws === "he1" ? "he" : "it", "server.voiceNoteUnavailable")]);
    }
  });
});

describe("the visual pipeline is wired to the image guard", () => {
  it("from 10 Feb 2027 with no successor: refused before any call, the budget released; with one: the successor is asked", async () => {
    const P = await import("./modules/visual/provider");
    const $ = await import("./modules/visual/spend");
    const spec = { kind: "food", subject: "a bowl of carrots", lighting: "soft window light", angle: "high", distance: "close", depthOfField: "shallow", palette: ["terracotta"], textFree: [], format: "portrait" };
    setContinuityClock(at("2027-02-10T00:00:00Z"));
    $.setAllowance("vis1", 5, "owner");
    const req = $.requestSpend("vis1", "generate", 0.5, "test picture");
    const e = await P.generate("vis1", spec, req.id).catch((x) => x);
    expect(e).toBeInstanceOf(ProviderError);
    expect(e.kind).toBe("no_access");
    expect(String(e.message)).toContain("OPENAI_IMAGE_SUCCESSOR_MODEL");
    expect(fetch).not.toHaveBeenCalled();
    expect(db().prepare("SELECT state FROM budget_ledger WHERE workspace_id = 'vis1'").all()).not.toContainEqual({ state: "held" });
    vi.stubEnv("OPENAI_IMAGE_SUCCESSOR_MODEL", "gpt-image-2.6-flare");
    const req2 = $.requestSpend("vis1", "generate", 0.5, "test picture 2");
    await P.generate("vis1", { ...spec, subject: "a bowl of lemons" }, req2.id).catch(() => null);
    expect(seen.find((s) => s.url.includes("/images/"))?.json?.model).toBe("gpt-image-2.6-flare");
  });
});

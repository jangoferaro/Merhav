/**
 * 7D.13 F: service continuity. The provider models the product depends on that have an announced
 * shutdown date, and one rule for all of them:
 *  - before the warning window: use the model as configured (behaviour unchanged);
 *  - inside the window (CONTINUITY_WARN_DAYS, default 30): still use it, and warn the platform admin;
 *  - on/after the shutdown date (00:00 UTC): never call it. Use the configured successor, or fail
 *    with a clear message (ModelRetiredError) that says which setting the platform admin must set.
 *    Never a silent degradation.
 *
 * Dates and successor names are ONLY those recorded in docs/agents-audit/7d12/routing/DEPRECATION.md
 * and docs/agents-audit/7d9/MODELS.md (official deprecation pages, checked 2026-12-15). A successor is
 * never picked by the code: it is a setting (an owner decision). `documented` lists the names the docs
 * give, so the admin report can suggest them; an empty list means the successor is unknown.
 */
import { UserError } from "../../errors";

export type Capability = "tts" | "voice-audio" | "transcription" | "captions" | "image" | "music";

export type Retirement = {
  model: string;
  capability: Capability;
  provider: "openai" | "elevenlabs";
  /** Shutdown date, YYYY-MM-DD (UTC). From that day the model is never called. */
  shutdown: string;
  /** The setting that picks the model in use today (unset = this model is the default). */
  modelSetting: string;
  /** The setting that names the successor (read at call time). */
  successorSetting: string;
  /** Successors named by the official docs recorded in the repo. Empty: unknown (owner decision). */
  documented: string[];
  /** Where the product uses it (for the admin report). */
  where: string;
  note?: string;
  /**
   * Names that must never be used as this model's successor, because they do not work on the endpoint
   * our code calls (e.g. a Realtime-only model in place of a speech-endpoint model). A successor setting
   * that matches is treated as not set (the admin sees why), so a wrong setting can never cause a broken
   * paid call. Verified against the official model pages on 2026-12-21.
   */
  incompatible?: { pattern: RegExp; why: string };
};

export const RETIREMENTS: Record<string, Retirement> = {
  "gpt-4o-mini-tts": {
    model: "gpt-4o-mini-tts",
    modelSetting: "OPENAI_TTS_MODEL",
    capability: "tts",
    provider: "openai",
    shutdown: "2027-01-06",
    successorSetting: "OPENAI_TTS_SUCCESSOR_MODEL",
    documented: [],
    where: "tts.ts speak() engine openai-tts (default when VOICE_ENGINE is unset): WhatsApp voice replies, phone receptionist clips, dashboard read-aloud, voice-clone sample",
    note: "No successor on the same speech endpoint: tts-1 and tts-1-hd shut down the same day. The documented replacement gpt-realtime-2.1-mini works only on the Realtime API (not built). Option today: VOICE_FALLBACK_ENGINE=elevenlabs (or openai-audio with gpt-audio-1.5). Owner decision.",
    incompatible: { pattern: /realtime|^tts-1(-hd)?$/, why: "not served on /v1/audio/speech (Realtime-only, or shut down the same day)" },
  },
  "gpt-audio": {
    model: "gpt-audio",
    modelSetting: "OPENAI_AUDIO_MODEL",
    capability: "voice-audio",
    provider: "openai",
    shutdown: "2027-01-20",
    successorSetting: "OPENAI_AUDIO_SUCCESSOR_MODEL",
    documented: ["gpt-audio-1.5"],
    where: "tts.ts speak() engine openai-audio (only when VOICE_ENGINE=openai-audio or chosen in the admin voice lab)",
    note: "gpt-audio-1.5: same Chat Completions route, same price as gpt-audio ($64 per 1M audio output tokens, pricing page 2026-12-21; about 5.3x gpt-4o-mini-tts). Request fields not verified identical (7D.9 3b).",
  },
  music_v1: {
    model: "music_v1",
    modelSetting: "ELEVENLABS_MUSIC_MODEL",
    capability: "music",
    provider: "elevenlabs",
    shutdown: "2027-01-31",
    successorSetting: "ELEVENLABS_MUSIC_SUCCESSOR_MODEL",
    documented: ["music_v2_5"],
    where: "studio/music.ts compose(): background music for studio videos (the request names no model, so ElevenLabs' default music_v1 is used)",
    note: "music_v2_5 is accepted by the same compose endpoint (model_id). One paid run (5 s and 120 s, instrumental) before switching.",
  },
  "gpt-image-2": {
    model: "gpt-image-2",
    modelSetting: "OPENAI_IMAGE_MODEL",
    capability: "image",
    provider: "openai",
    shutdown: "2027-02-10",
    successorSetting: "OPENAI_IMAGE_SUCCESSOR_MODEL",
    documented: ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare"],
    where: "studio/imagegen.ts generateImage() (studio, site, blog, carousel, launch, word films) and visual/provider.ts (frozen; wired through continuity/images.ts later)",
    note: "2.6 has different tokens per quality (price per image differs), transparency not documented. The comment in visual/provider.ts says 2027-02-26: wrong, the date is 2027-02-10.",
  },
  "gpt-4o-transcribe": {
    model: "gpt-4o-transcribe",
    modelSetting: "OPENAI_TRANSCRIBE_MODEL",
    capability: "transcription",
    provider: "openai",
    shutdown: "2027-02-26",
    successorSetting: "OPENAI_TRANSCRIBE_SUCCESSOR_MODEL",
    documented: ["gpt-transcribe"],
    where: "transcribe.ts transcribe(): WhatsApp voice notes, dashboard microphone, meeting recordings",
    note: "gpt-transcribe: same endpoint, $0.0045/min (gpt-4o-transcribe ~$0.006/min); takes languages[] instead of language (transcribe.ts sends the right one). Hebrew/Italian accuracy not yet compared (10 recordings, ~$0.10). gpt-live-transcribe is Realtime-only and cannot replace it here. TRANSCRIBE_FALLBACK=elevenlabs (Scribe) is a second provider option.",
    incompatible: { pattern: /live-transcribe|realtime|^gpt-4o(-mini)?-transcribe|^whisper-1$/, why: "not served on /v1/audio/transcriptions (Realtime-only), or shut down the same day" },
  },
  "whisper-1": {
    model: "whisper-1",
    modelSetting: "",
    capability: "captions",
    provider: "openai",
    shutdown: "2027-02-26",
    successorSetting: "OPENAI_CAPTIONS_SUCCESSOR_MODEL",
    documented: [],
    where: "studio/clips.ts whisper(): fallback for word-timed captions when ElevenLabs Scribe is missing or fails",
    note: "gpt-transcribe is the documented replacement but has no word timestamps, so it cannot make captions. After the date captions rely on ElevenLabs Scribe only.",
    incompatible: { pattern: /transcribe|realtime/, why: "no word timestamps (timestamp_granularities is whisper-1 only)" },
  },
};

// ---- clock -------------------------------------------------------------------------------------

/**
 * Under vitest the default clock is pinned to 2026-12-01 (before every date above), so the rest of the
 * suite keeps testing today's behaviour and does not start failing on a shutdown date. The continuity
 * tests always inject their own time.
 */
const TEST_EPOCH = Date.parse("2026-12-01T00:00:00Z");
const realClock = () => (process.env.VITEST ? TEST_EPOCH : Date.now());
let clock: () => number = realClock;
/** Tests move time; null restores the default clock. */
export function setContinuityClock(fn: (() => number) | null) {
  clock = fn ?? realClock;
}
export const continuityNow = () => clock();

const DAY = 864e5;
export const shutdownAt = (r: Retirement) => Date.parse(`${r.shutdown}T00:00:00Z`);
const warnDays = () => {
  const v = process.env.CONTINUITY_WARN_DAYS?.trim();
  const n = v ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : 30;
};

// ---- the decision ------------------------------------------------------------------------------

/** Thrown instead of calling a model that has been shut down when no successor is set. Translated for the person (he/it). */
export class ModelRetiredError extends UserError {
  constructor(public retirement: Retirement) {
    super("err.modelRetired", { model: retirement.model, date: retirement.shutdown, setting: retirement.successorSetting }, 503);
  }
}

export type Decision = {
  /** The model to call. */
  model: string;
  /** use: as configured; warn: as configured, shutdown is near; switch: the successor replaces a dead model. */
  action: "use" | "warn" | "switch";
  retirement?: Retirement;
  daysLeft?: number;
};

export type ResolveOptions = { now?: number; successor?: string | null };

const successorFrom = (r: Retirement, opts: ResolveOptions) => (opts.successor !== undefined ? opts.successor : process.env[r.successorSetting])?.trim() || "";
/** Why a configured successor cannot replace this model (null: it can, as far as the docs say). */
export const unusableSuccessor = (r: Retirement, next: string) => (next && r.incompatible?.pattern.test(next) ? r.incompatible.why : null);

/**
 * Which model to call for `model` right now. Throws ModelRetiredError when the model is shut down and
 * no successor is configured (callers with a fallback provider catch it and use that instead).
 * A successor that is itself retired is never used.
 */
export function resolveModel(model: string, opts: ResolveOptions = {}): Decision {
  const r = RETIREMENTS[model];
  if (!r) return { model, action: "use" };
  const t = opts.now ?? clock();
  const end = shutdownAt(r);
  if (t < end) {
    const daysLeft = Math.ceil((end - t) / DAY);
    if (daysLeft > warnDays()) return { model, action: "use", retirement: r, daysLeft };
    const set = successorFrom(r, opts);
    const bad = unusableSuccessor(r, set);
    const plan = set && !bad && set !== model
      ? `From that day ${set} (${r.successorSetting}) will be used.`
      : `${bad ? `${r.successorSetting}=${set} cannot replace it (${bad}). ` : ""}Set ${r.successorSetting}${r.documented.length ? ` (documented: ${r.documented.join(", ")})` : " (no documented successor: owner decision)"}, or the ${r.capability} capability stops on that day.`;
    note("warn", r, `${r.model} (${r.capability}) shuts down on ${r.shutdown}, in ${daysLeft} day(s). ${plan}`, t);
    return { model, action: "warn", retirement: r, daysLeft };
  }
  const next = successorFrom(r, opts);
  const unusable = unusableSuccessor(r, next);
  if (unusable) {
    note("blocked", r, `${r.model} was shut down on ${r.shutdown}; ${r.successorSetting}=${next} cannot replace it: ${unusable}. ${r.capability} is unavailable. Platform admin: set a usable successor${r.documented.length ? ` (documented: ${r.documented.join(", ")})` : ""}.`, t);
    throw new ModelRetiredError(r);
  }
  if (next && next !== model && !(RETIREMENTS[next] && t >= shutdownAt(RETIREMENTS[next]))) {
    note("switch", r, `${r.model} was shut down on ${r.shutdown}; using the configured successor ${next} (${r.successorSetting}).${r.documented.length && !r.documented.includes(next) ? ` Note: ${next} is not among the documented successors (${r.documented.join(", ")}).` : ""}`, t);
    return { model: next, action: "switch", retirement: r, daysLeft: 0 };
  }
  note("blocked", r, `${r.model} was shut down on ${r.shutdown} and ${r.successorSetting} is not set: ${r.capability} is unavailable. Platform admin: set ${r.successorSetting}${r.documented.length ? ` (documented: ${r.documented.join(", ")})` : ""}.`, t);
  throw new ModelRetiredError(r);
}

/** Like resolveModel, but returns null instead of throwing (for callers that have their own fallback). */
export function tryResolveModel(model: string, opts: ResolveOptions = {}): Decision | null {
  try {
    return resolveModel(model, opts);
  } catch (e) {
    if (e instanceof ModelRetiredError) return null;
    throw e;
  }
}

// ---- what the admin sees -----------------------------------------------------------------------

type Event = { kind: "warn" | "switch" | "blocked"; message: string; at: number };
const events = new Map<string, Event>();
const logged = new Set<string>();

/** Logs once per model, kind and UTC day (a busy server does not flood the log), and keeps the latest for the report. */
function note(kind: Event["kind"], r: Retirement, message: string, t: number) {
  events.set(`${r.model}|${kind}`, { kind, message, at: t });
  const k = `${r.model}|${kind}|${new Date(t).toISOString().slice(0, 10)}`;
  if (logged.has(k)) return;
  if (logged.size > 500) logged.clear();
  logged.add(k);
  (kind === "warn" ? console.warn : console.error)(`continuity: ${message}`);
}

export type ReportRow = {
  model: string;
  capability: Capability;
  shutdown: string;
  daysLeft: number;
  successorSetting: string;
  successorConfigured: string;
  /** Why the configured successor cannot work on our endpoint (it would be ignored on the date). */
  successorProblem?: string;
  documented: string[];
  status: "ok" | "warn" | "switched" | "blocked";
  /** Whether today's settings still select this model (a setting may already point elsewhere). */
  inUse: boolean;
  where: string;
  note?: string;
  lastEvent?: string;
};

/** Every known retirement with its state now: for the admin, a script, or a health check. Reads settings, calls nothing. */
export function continuityReport(now = clock()): ReportRow[] {
  return Object.values(RETIREMENTS).map((r) => {
    const end = shutdownAt(r);
    const daysLeft = Math.max(0, Math.ceil((end - now) / DAY));
    const next = process.env[r.successorSetting]?.trim() || "";
    const usable = Boolean(next) && next !== r.model && !unusableSuccessor(r, next);
    const status: ReportRow["status"] = now < end ? (daysLeft > warnDays() ? "ok" : "warn") : usable ? "switched" : "blocked";
    const ev = events.get(`${r.model}|blocked`) ?? events.get(`${r.model}|switch`) ?? events.get(`${r.model}|warn`);
    const engine = process.env.VOICE_ENGINE?.trim() || "openai-tts";
    // The voice models are used only by their engine (gpt-audio also by a choice in the admin voice lab).
    const byEngine = r.capability === "tts" ? engine === "openai-tts" || process.env.VOICE_FALLBACK_ENGINE?.trim() === "openai-tts" : true;
    const inUse = byEngine && (!r.modelSetting || (process.env[r.modelSetting]?.trim() || r.model) === r.model);
    return { model: r.model, capability: r.capability, shutdown: r.shutdown, daysLeft, successorSetting: r.successorSetting, successorConfigured: next, successorProblem: unusableSuccessor(r, next) ?? undefined, documented: r.documented, status, inUse, where: r.where, note: r.note, lastEvent: ev?.message };
  });
}

/** For tests only. */
export function _resetContinuity() {
  events.clear();
  logged.clear();
  clock = realClock;
}

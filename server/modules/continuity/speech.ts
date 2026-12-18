/**
 * 7D.13 F: the voice (text to speech) capability behind one interface. tts.ts holds the three
 * providers (OpenAI speech, OpenAI conversational audio, ElevenLabs); this file decides which one
 * to call and with which model, with the shutdown guard of retirements.ts:
 *  - the engine as today (choice.engine, else VOICE_ENGINE, else openai-tts) and its model setting;
 *  - a dead model is replaced by its configured successor model on the same engine;
 *  - else the configured fallback engine (VOICE_FALLBACK_ENGINE: elevenlabs | openai-audio | openai-tts);
 *  - else ModelRetiredError (a clear message, never a silent failure).
 * The fallback engine is also tried when the first provider fails. Not set = exactly today's behaviour.
 * Every provider answers MP3 (WhatsApp and Twilio <Play> take it as is).
 */
import { ModelRetiredError, resolveModel, type Decision } from "./retirements";

export type VoiceEngine = "openai-tts" | "openai-audio" | "elevenlabs";
export const VOICE_ENGINES: readonly VoiceEngine[] = ["openai-tts", "openai-audio", "elevenlabs"];

/** The audio every speech provider returns. */
export const SPEECH_FORMAT = { container: "mp3", mime: "audio/mpeg" } as const;

export interface SpeechProvider {
  engine: VoiceEngine;
  /** Speaks `input` (already made speakable) with `model`; returns MP3 bytes. */
  synthesize(input: string, model: string, locale: string, voice: string | undefined): Promise<Buffer>;
}

export type SpeechStep = { engine: VoiceEngine; model: string; decision: Decision };

export const isEngine = (v: unknown): v is VoiceEngine => typeof v === "string" && (VOICE_ENGINES as readonly string[]).includes(v);

/** The model an engine uses today (read at call time, exactly as before). */
export function engineModel(engine: VoiceEngine, override?: string) {
  if (engine === "openai-tts") return process.env.OPENAI_TTS_MODEL || "gpt-4o-mini-tts";
  if (engine === "openai-audio") return process.env.OPENAI_AUDIO_MODEL || "gpt-audio";
  return override || process.env.ELEVENLABS_MODEL || "eleven_v3";
}

export const fallbackEngine = (): VoiceEngine | null => {
  const v = process.env.VOICE_FALLBACK_ENGINE?.trim();
  return isEngine(v) ? v : null;
};

/**
 * The providers to try, in order. Throws ModelRetiredError when the engine's model is shut down and
 * neither a successor model nor a usable fallback engine is configured.
 */
export function planSpeech(engine: VoiceEngine, opts: { now?: number; elevenModel?: string } = {}): SpeechStep[] {
  const steps: SpeechStep[] = [];
  let retired: ModelRetiredError | null = null;
  for (const e of [engine, fallbackEngine()]) {
    if (!e || steps.some((s) => s.engine === e)) continue;
    try {
      const d = resolveModel(engineModel(e, opts.elevenModel), { now: opts.now });
      steps.push({ engine: e, model: d.model, decision: d });
    } catch (err) {
      if (!(err instanceof ModelRetiredError)) throw err;
      retired ??= err;
    }
  }
  if (!steps.length) throw retired!;
  return steps;
}

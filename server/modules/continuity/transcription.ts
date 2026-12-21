/**
 * 7D.13 F: transcription (voice notes, the dashboard microphone, meeting recordings) behind one
 * interface. transcribe.ts holds the providers (OpenAI transcriptions, ElevenLabs Scribe); this file
 * decides the order, with the shutdown guard of retirements.ts:
 *  - OpenAI with OPENAI_TRANSCRIBE_MODEL (default gpt-4o-transcribe), as today;
 *  - a shut-down model is replaced by OPENAI_TRANSCRIBE_SUCCESSOR_MODEL;
 *  - TRANSCRIBE_FALLBACK=elevenlabs adds Scribe after it (or instead of it, once it is shut down);
 *  - else ModelRetiredError (a clear message).
 * Every provider returns the same shape: the plain transcript text, trimmed.
 */
import { ModelRetiredError, resolveModel, type Decision } from "./retirements";

export type TranscriberName = "openai" | "elevenlabs";

export interface TranscriptionProvider {
  name: TranscriberName;
  /** The transcript as plain text (trimmed). `language` is ISO 639-1 (he, it). */
  transcribe(audio: Buffer, mime: string, ext: string, model: string, language?: string): Promise<string>;
}

export type TranscriptionStep = { provider: TranscriberName; model: string; decision?: Decision };

export const openaiTranscribeModel = () => process.env.OPENAI_TRANSCRIBE_MODEL || "gpt-transcribe"; // release 2026-12-21: gpt-4o-transcribe shuts down 26.02.2027
export const scribeModel = () => process.env.ELEVENLABS_STT_MODEL || "scribe_v1";
export const transcribeFallback = (): TranscriberName | null => (process.env.TRANSCRIBE_FALLBACK?.trim() === "elevenlabs" && process.env.ELEVENLABS_API_KEY ? "elevenlabs" : null);

export function planTranscription(opts: { now?: number } = {}): TranscriptionStep[] {
  const steps: TranscriptionStep[] = [];
  let retired: ModelRetiredError | null = null;
  try {
    const d = resolveModel(openaiTranscribeModel(), { now: opts.now });
    steps.push({ provider: "openai", model: d.model, decision: d });
  } catch (e) {
    if (!(e instanceof ModelRetiredError)) throw e;
    retired = e;
  }
  if (transcribeFallback()) steps.push({ provider: "elevenlabs", model: scribeModel() });
  if (!steps.length) throw retired!;
  return steps;
}

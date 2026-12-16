/**
 * 7D.13 F: studio background music behind one interface. studio/music.ts keeps the ElevenLabs call;
 * this file decides the model, with the shutdown guard of retirements.ts:
 *  - today the request names no model, so ElevenLabs uses its default music_v1 (unchanged);
 *  - ELEVENLABS_MUSIC_MODEL names a model explicitly (e.g. music_v2_5, the documented successor);
 *  - from music_v1's shutdown date: ELEVENLABS_MUSIC_SUCCESSOR_MODEL, else no new track is composed
 *    (the studio reuses the business's library, marked as reused, or the video has no music) and the
 *    admin sees why in the log and in continuityReport().
 * Output: MP3 44.1 kHz 128 kbps, whatever the model.
 */
import { tryResolveModel, type Decision } from "./retirements";

export const MUSIC_OUTPUT_FORMAT = "mp3_44100_128";
/** ElevenLabs' documented default when no model_id is sent. */
export const MUSIC_DEFAULT_MODEL = "music_v1";

export interface MusicProvider {
  name: "elevenlabs";
  /** MP3 bytes; `model` is sent only when set (null keeps ElevenLabs' default, as today). */
  compose(prompt: string, seconds: number, model: string | null): Promise<Buffer>;
}

/** The model_id to send (null: none, as today), or "blocked" when the default is shut down and no successor is set. */
export function planMusic(opts: { now?: number } = {}): { modelId: string | null; decision: Decision } | "blocked" {
  const explicit = process.env.ELEVENLABS_MUSIC_MODEL?.trim() || "";
  const d = tryResolveModel(explicit || MUSIC_DEFAULT_MODEL, { now: opts.now });
  if (!d) return "blocked";
  // Not switched and nothing set: send no model_id, exactly as before.
  return { modelId: d.action === "switch" || explicit ? d.model : null, decision: d };
}

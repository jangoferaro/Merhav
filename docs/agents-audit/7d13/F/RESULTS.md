# 7D.13 F: service continuity for retiring models (mock-only)

**One rule for all of them** (`server/modules/continuity/retirements.ts`):
- More than 30 days before the date: the model runs exactly as today.
- Within 30 days: it still runs, and the admin log warns once a day (`CONTINUITY_WARN_DAYS`).
- From 00:00 UTC on the shutdown date: the model is never called. The server uses the configured `*_SUCCESSOR_MODEL` or a fallback provider. If neither is set, it throws `ModelRetiredError` with a he/it message (`err.modelRetired`). The message names the model, the date and the setting the admin must set.

**Rules for names, dates and checking:**
- Dates and successor names come only from `7d12/routing/DEPRECATION.md` and `7d9/MODELS.md`. A test checks that.
- The code never picks a successor. Every successor is a setting.
- Status check: `npx tsx scripts/continuity-report.ts [YYYY-MM-DD]` reads settings only. The settings are listed in `.env.example`.
- Tests: `server/continuity.test.ts`, 26 tests. They use mock fetch only, inject a clock, and cover he + it.
- Under vitest the default clock is fixed at 2026-12-01, so no other test starts failing on a shutdown date.

| Capability | Model, shutdown | Where used | Adapter | Successor | Owner must decide, by |
|---|---|---|---|---|---|
| Voice / TTS | `gpt-4o-mini-tts`, **2027-01-06** | `tts.ts speak()`: WhatsApp voice replies, phone receptionist clips (`routes/voice.ts`), dashboard read-aloud, voice-clone sample | `continuity/speech.ts` (`SpeechProvider`, `planSpeech`); providers in `tts.ts` | **Unknown** on the same endpoint. `gpt-realtime-2.1-mini` needs the Realtime API, which is not built. Slot: `OPENAI_TTS_SUCCESSOR_MODEL`. Ready option: `VOICE_FALLBACK_ENGINE=elevenlabs` | Check `VOICE_ENGINE` in Railway (both markets), then set `VOICE_FALLBACK_ENGINE`. **By 2027-01-05** |
| Conversational audio | `gpt-audio`, **2027-01-20** | `tts.ts` engine `openai-audio` (not the default) | same | `gpt-audio-1.5` (`OPENAI_AUDIO_SUCCESSOR_MODEL`). Fields not verified; about 5.3x the price | **By 2027-01-19** |
| Realtime phone | ElevenLabs `eleven_v3_conversational` | `realtime.ts` | none needed | No shutdown announced. When realtime is off, the phone uses TTS (row 1). If TTS fails, Twilio `<Say>` takes over and the failure is logged | none |
| Music | ElevenLabs `music_v1` (implicit), **2027-01-31** | `studio/music.ts compose()` | `continuity/music.ts` (`MusicProvider`, `planMusic`) | `music_v2_5` (`ELEVENLABS_MUSIC_SUCCESSOR_MODEL`, or `ELEVENLABS_MUSIC_MODEL` now). Without it, no new track is composed: the video reuses a library track (marked as reused) or has no music, and the admin log says why | One paid run (about 5 s and 120 s). **By 2027-01-30** |
| Images (studio) | `gpt-image-2`, **2027-02-10** | `studio/imagegen.ts generateImage()`: studio, site, blog, carousel, launch, word films | guard inside `generateImage` | `gpt-image-2.6-sunburst` / `-flare` (`OPENAI_IMAGE_SUCCESSOR_MODEL`). Sizes stay the same; transparency is not requested | Sunburst or Flare, after a paid check of 6 images (about $0.25). **By 2027-02-09** |
| Images (visual pipeline) | same | `visual/provider.ts` (**frozen, not edited**) | `continuity/images.ts` `continuityImageProvider(inner)`. Without a successor it raises `ProviderError("no_access")`, so nothing is charged | same setting | **Wiring needed after the studio experiment:** in `visual/provider.ts`, `let provider: ImageProvider = continuityImageProvider(openAI);`. Until then, change `OPENAI_IMAGE_MODEL` by hand before 2027-02-10 |
| Transcription | `gpt-4o-transcribe`, **2027-02-26** | `transcribe.ts`: WhatsApp voice notes (`routes/public.ts`), dashboard mic (`routes/core.ts`), meetings (`recording.ts`) | `continuity/transcription.ts` (`TranscriptionProvider`); OpenAI and Scribe providers in `transcribe.ts` | `gpt-transcribe` / `gpt-live-transcribe` (`OPENAI_TRANSCRIBE_SUCCESSOR_MODEL`). Optional second provider: `TRANSCRIBE_FALLBACK=elevenlabs`. If neither is set, a WhatsApp customer is asked to write (he/it) instead of getting no reply | Compare 10 he/it recordings (about $0.10). **By 2027-02-12** |
| Captions | `whisper-1` fallback, **2027-02-26** | `studio/clips.ts` (after ElevenLabs Scribe) | guard in `transcribeWords` | **Unknown**: the documented replacement has no word timestamps. From the date, captions depend on Scribe only, and its own error is shown | Keep Scribe as the only captions provider, or find another. **By 2027-02-25** |

**Not done (left as documented):**
- The comment in `visual/provider.ts:12` says gpt-image-2 retires on 2027-02-26. The correct date is **2027-02-10**. The file is frozen, so this needs fixing when `visual/*` unfreezes.
- Once the image wiring above is in place, visual's price estimate and asset metadata still name `gpt-image-2`. They do not show the successor that was actually called.
- No paid or quality checks were run on any successor.
- The Realtime TTS successor is not built.

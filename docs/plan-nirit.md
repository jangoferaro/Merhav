# Nirit (Camilla in Italy): the owner's personal assistant who calls for them

Status: built (2026-12-11). Code: server/modules/errands.ts, the routes /hooks/errand and /api/errand-llm in server/routes/voice.ts, the Settings card client/src/components/AssistantCard.tsx, and the add-on `assistantCalls`.

Railway: `ERRAND_FROM` is the voice-capable Twilio number she calls from when the business has no number of its own. `ERRAND_VOICE_ID` is optional: her ElevenLabs voice, otherwise ELEVENLABS_VOICE_ID.

Agreed with the owner, 2026-12-11.

## What it is
- Nirit is a new team member who reports to the CEO (Maya in Israel). The CEO never calls herself.
- The owner asks on WhatsApp: "book me a haircut at Danny's on Thursday after five".
- The CEO checks the details with the owner (who, number, what, limits, in whose name) and gets a "yes".
- She hands the task to Nirit, who makes an outbound call (ElevenLabs + Twilio, the same stack as the phone answering).
- The report comes back through the CEO, the booking goes into the calendar, and a reminder follows.

## Rules
- **She discloses.** At the start of every call: "the digital assistant of <owner>, calling on their behalf".
- **She commits to nothing on her own.** When a decision is needed mid-call, she says "one moment, I'm checking with him", sends the owner a WhatsApp ("Thursday is full; Friday 10:00 or Sunday 17:00?") and waits about a minute. If the owner answers, she closes it. If not, she says "I'll get back to you to confirm" and ends politely.
- **Calls only on request.** One call per request, at reasonable hours. Never marketing.
- **No answer.** She reports and offers to try again. She never leaves a voicemail without asking the owner.
- **Caller ID.** The platform number, or the business's own number with the ownNumber add-on.

## Per market (from the Italy session)
- **Profile fields.** These come from shared config per market, not hard-coded. Israel: national ID, health fund, car number. Italy: codice fiscale, tessera sanitaria, targa.
- **Opener.** In Italy it also says the call is transcribed: "…sono l'assistente virtuale di {owner}, un'intelligenza artificiale. Chiamo per conto suo; la chiamata viene trascritta." Hebrew does the same.
- **Hold line.** Gender-free ("Un attimo, verifico subito"). If a placeholder is added, it is {owner}.
- **Calling hours.** A per-market default in the workspace timezone. Italy: weekdays ~9–13 and 15–19:30, Saturday morning. Israel: Sunday–Thursday ~9–19, Friday morning.

## The owner's personal details (sensitive)
- **Fields:** full name, national ID, date of birth, address, e-mail, health fund, car number, and free extras.
- **Entry.** Only the owner enters them, in Settings ("My details for Nirit"), never in chat or WhatsApp.
- **Storage.** Encrypted at rest with seal/unseal, like provider keys.
- **Use.** Only inside a call, only when the other side asks, and only the field asked for.
- **Never shown elsewhere.** Not in WhatsApp summaries, logs or activity. Masked in transcripts (ID ••••••123).
- **Deletion.** The owner deletes them in one click, and they go with the account. Update the privacy policy for both markets.

## Price
- Add-on "Nirit calls for you": 29 ₪ a month for 10 calls. Italy: 9 € for 10 calls (approved by the user).
- Cost estimate: 1.5–2 ₪ per call of 2–3 minutes. Measure on the first real calls and adjust.

## The wow bar (the owner's rule: no provider that is less than wow)
- Before building on any provider (Nirit's voice, a video face, anything the owner or their customers hear or see), we run a side-by-side test in Hebrew of 2 to 3 candidates.
- The test uses real calls and a real script, and the owner chooses by ear and eye. Price and convenience don't decide it.
- If none of them is wow, we don't ship it, and we say so.

## Build
1. Team member in shared/team/he.ts (Nirit) and it.ts (Camilla, approved by the user).
2. Delegation tool from the CEO: call task {to, number, goal, limits, name to use}.
3. Outbound call: ElevenLabs outbound via Twilio, with a task-specific prompt and our custom LLM endpoint.
4. Mid-call consult with the owner on WhatsApp, with a short wait.
5. Encrypted personal profile, a settings card, and masked transcripts.
6. Report and calendar: summary to WhatsApp, Google Calendar event, and the transcript in the inbox.
7. Add-on in shared/addons.ts, with meters and tests.

# Why 8 of the 9 designs look the same (cream, headline, explanation, graphic, button)

All 9 E1 backgrounds:
- 7D.3: #F2EEE7→#E3DCD0, #F6EEDF, #F6EEE3
- A: #EFE9DF, #F6EBD6, #F6ECDD
- B: #F2EFEA, #F6EFE2, #F4ECDF

The single dark one (#193D33) was not Tamar's choice. It came from a fallback to the platform's colours inside revise_piece.

## Proven (from code, logs and the designer's own words)

| # | Finding | Evidence |
|---|---|---|
| 1 | **The test briefs had no photo and no logo, and the only free medium was HTML/CSS.** Tamar concluded: "type only, so a warm cream background". | Her own rationales: "אין תמונות ולוגו, לכן… על רקע קרם"; "טיפוגרפיה בלבד, כי אין תמונות. רקע קרם חם"; "Senza foto né logo… Sfondo caldo chiaro" |
| 2 | **Tamar is blind.** Tool results are text only, so she never saw her own render, a cut-out or a photo. Only the critic saw pixels. | `server/llm.ts` (the tool_result was `out.slice(0,60000)`, a string) |
| 3 | **The references reached her without a visual description.** `refText` omitted `observed` and `execution`. | `library.ts` `refText` |
| 4 | **The owner's photo reached the model as a picture only on WhatsApp → the team lead.** Not in website chat and not in delegation. | `routes/public.ts:477` vs `routes/agents.ts:148,260` |
| 5 | **A safe choice of direction.** In 6 runs, exactly one dark direction was offered and it was chosen 0 of 6 times. The reasons given: "legible", "clear", "free". | the directions table |
| 6 | **Locked in.** In 7D.3 (b03), Tamar saved "קרם חם #F6EEE3 רקע" as a brand rule on her own, and the next runs read it as a rule. | `brand_visual_language` version history |
| 7 | **The critic pushed toward safety.** It praised the cream palette and asked for a bigger CTA and more contrast. It did not get the declared intent. | the critiques; `blindCritique` without intent |
| 8 | **The Haiku critique broke** on a limit of 12 text lines. | `textRead.max(12)` |

## Not the cause (checked)

- **Token limits:** maximum output was 1,745 (Sonnet) and 4,114 (Opus). Only the Haiku builder hit its limit.
- **Render defaults:** the default background is white (#ffffff). Every cream value was written by the model.
- **The model:** all three models produced cream (see `e1/E1-REVEAL.md`).

## Hypotheses (not proven)

- **Medium effort made arm A skip** looking for references and suggesting directions.
- **School units pulled in by keyword push toward the familiar template**: "headline ≤7 words, one CTA" (domains-01-16.json:16) and "dominant visual + headline" (domains-17-32.json:1381).
- **The references pulled in were off-topic** (Sugru, Spotify, GT America), so they did not take her out of the default.
- **The 7D.4 tools (layers, cut-out, textures) would have changed the medium,** but they were not available in E1.

## What was fixed (at the root, without banning a colour)

1. **Tamar sees:**
   - her own renders (render_still / compose_layers);
   - the owner's photo when she brings it in (use_photo; this also covers website chat and delegation);
   - cut-outs and processing results.
   - It is done with `server/modules/visual/see.ts`: at most 2 pictures, 1024px each, this business only, about $0.005 per picture. `SEE_DISABLED=1` turns it off.
2. **References carry "what it looks like" and "how it is made".**
3. **The critic gets the intent.**
   - It judges deliberate choices as choices.
   - A familiar layout scores low on originality even when it is clean.
   - It does not push toward a safer palette without a reason in the brief.
   - The text line limit went from 12 to 40.
4. **Choosing a direction:** "clear" or "safe" alone is not a reason. If the boldest direction is passed over, she has to say what it lacked.
5. **Visual language:** Tamar's proposal is saved as a "proposal" and read as a suggestion. It binds only after the owner agrees.
6. **Tamar's instructions (he/it):**
   - with no photos, don't fall back to type on a light background automatically;
   - look in the business's library, use the local tools, or ask for a photo;
   - look at the render yourself before the critic.

**Not fixed, and why:**
- **The school and its retrieval:** that is a larger change ("no new school").
- **The test briefs themselves:** the next real run will use a real photo (Part 6).
- **Proof:** none of these fixes has been tested in a real paid run yet. Proving them needs a run, and none is approved.

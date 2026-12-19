# T5 / Readability gate: method, thresholds, examples

Owner decision (BRIEF.md, section 1), implemented as product behaviour, always on (no switch).
Code: `server/modules/design/readability.ts` (rules), `techCheck.ts` (calls it), `studio/render.ts` (measures), `autofix.ts` (fixes), `delivery.ts` + `ownerMessage.ts` (draft status and the owner's explanation), `visual/layers.ts` (text role field, fit before measuring).

## Thresholds

| What | Value | Severity |
|---|---|---|
| Meaningful text, effective size | under **28 px** at 1080 | **block** (piece cannot be "ready") |
| Running marketing text | under **32 px** at 1080 | warn |
| Letter body (x-height / Hebrew letter height) | size × body ÷ 0.45 under the minimum | block |
| Hairline / thin weight (wght ≤ 200) | under 56 px (2 × minimum) | block |
| Light weight (wght ≤ 300) | under 32 px | warn |
| Contrast (WCAG ratio on the real pixels under the text) | under 4.5:1 (3:1 for 48 px+, or 36 px+ bold) | **block** (was a warn between 0.7× and 1× the need) |
| Line spacing of multi-line text | line height under 0.9 × size (text under 64 px) | warn |
| Density | more than 45 words of meaningful text on one piece | warn (unless `intent.dense`) |

**Other sizes.** `min = 28 × narrow side ÷ 1080`, `target = 32 × narrow side ÷ 1080`.
- 1080x1080, 1080x1350, 1080x1920 and 1920x1080 all get 28/32 px.
- A 540x675 export gets 14/16 px. A 2160x2700 master gets 56/64 px.
- Why the narrow side: the phone and the feed scale a picture so its narrow side fits the screen width (portrait and square posts, stories), or fits a landscape slot by its height. The narrow side decides how big a letter appears.

**Feed size.** Every finding states the size in a phone feed: `px × 390 ÷ 1080` CSS px. For example, 28 px is about 10.1 CSS px and 32 px is about 11.6 CSS px.

## How the effective size is measured

All sizes are in the delivered format's pixels.

1. **Font size after transforms** (`InspectRun.eff`, measured in Chromium):
   - For HTML text, the computed font size is multiplied by the smaller singular value of the product of every CSS `transform` and `scale` on the element and its ancestors, and by every ancestor's CSS `zoom`. This covers the layer `scale`, group `scale`, per-letter glyph scale and a squeeze in one direction.
   - For SVG text (text on a path), the font size is multiplied by the screen matrix. That matrix already includes the viewBox and the CSS transforms; this was probed in this Chromium.
   - Rotation and flips do not reduce the size.
2. **Fitting.** Text with `fit: width|box` is measured after the engine's own fit script has run (`inspectPage(..., { prepare: FIT_AND_PROBE })`). Before T5 it was measured at the size written before fitting.
3. **Export resize.** When the canvas differs from the delivered format, the size is converted: `eff × format width ÷ canvas width`. The finding also states the size on the canvas.
4. **Letter body.** The font that is actually drawn is measured with canvas `measureText` at 100 px: `actualBoundingBoxAscent` of "x" for Latin and of "ה" for Hebrew.
   - Measured values: Heebo Hebrew 0.58, Heebo digits 0.53, Inter Latin 0.52.
   - A face whose letters are small for its size is judged at its optical size: `eff × body ÷ 0.45`.
   - Common text faces measure 0.48-0.60, so they pass at the size floor.
5. **Weight.** The drawn weight is used. A variable `wght` axis (`font-variation-settings`) takes precedence over `font-weight`.
6. **Contrast.** The existing method is kept: each pixel under the text is compared with the text colour, with the text hidden, and the 10th percentile of the ratios is used. With a blend mode, the median of the ink pixels is used.
7. **One unit per text layer.** The engine draws a price as separate pieces ("89" and "₪"). A layer is judged as one unit with the worst of its pieces: the smallest size, the thinnest weight and the lowest contrast. Text outside layers is judged per piece.

## Meaningful, decorative and essential text

- **Decorative mark.** Only explicit marks count:
  - `intent.lowContrast` (layer ids);
  - the new text-layer field `role: "decorative"`;
  - text drawn inside artwork (`data-role=art`, raw HTML only).
  A decorative text is exempt from size, weight and contrast.
- **Essential text: the mark is never honoured.** It is recognised only from structured facts:
  - the layer's declared `role` (`price | terms | brand | cta`; new optional field on text layers, listed in `LAYER_HELP`);
  - text inside the logo (`data-role=logo`);
  - text equal to the business's registered name (workspace name);
  - a digit, a currency sign or `%` in the text. This is the product's existing rule, which already protected numbers.
- **What happens when essential text is marked decorative.** The mark is refused with a warning (so the designer sees it and removes it). The text is then checked in full, and it blocks if it is small, thin or low in contrast.
- **No guessing from the wording.** A "Book now" without a role is not assumed to be a CTA, and it is still checked as meaningful text. Only declared roles, the logo, the registered name and numbers decide.
- `intent.textBehind` (text partly hidden by an object) relaxes only contrast. Even that is refused for essential text.

## Ready status and the owner's explanation

- Any blocking finding keeps the piece out of "ready" (`delivery.ts`). This path already existed and is unchanged. The critic is not paid for a piece that still blocks (`blindCritic.ts`).
- The draft is still shown. The owner's closing message names the texts that failed, in their language:
  - he: `טקסט חשוב בה לא ייקרא טוב בטלפון (קטן מדי, דק מדי או חלש מול הרקע): "89 ₪". לכן היא נשארת טיוטה, ועדיין אפשר לראות אותה.`
  - it: `Un testo importante non si legge bene sul telefono (troppo piccolo, troppo sottile o poco staccato dallo sfondo): "Prenota al banco". Per questo resta una bozza, che puoi comunque vedere.`

## Autofix (code, no model, outside the designer's round quota)

- **Previous behaviour.** Text under 22 px was raised to 22 px.
- **Layer documents.**
  - First pass: meaningful text under the 32 px target is raised so that it reads at 32 px after its transforms. The font size is set to `want ÷ (eff ÷ font size)`, so a 40 px text inside a 0.5 group becomes 64 px.
  - If that pass is not kept (the existing rule keeps a pass only if it lowers the findings, for example when 32 px overflows the box), the next pass raises the text to the 28 px minimum.
  - Fitted text (`fit` ≠ none), thin weights and decorative marks on essential text are left to the designer. They are reported in the tool result.
- **Overflow and overlap shrinking.** These never go below the minimum in effective terms. The floor is divided by the layer's scale.
- **Raw HTML (render_still).** The same rule applies: first the target, then the minimum, using the measured effective/font ratio.

## Examples (same Chromium engine, before = the c48a7cc rule re-run on the same inspection)

- Full output: `fixtures/before-after.txt`.
- Pictures: `fixtures/*.png` (as rendered) and `*.autofixed.png` (after the code autofix).
- Script: `scripts/tamar/t5-readability-fixtures.mts`.

| Fixture | Measured | Before (pre-T5) | After (T5) | Autofix |
|---|---|---|---|---|
| he 1080x1350, lines at 24/30/34 px, terms at 20 px | eff = font | warn on the 20 px terms only → ready-eligible | 24 px and 20 px terms **block**, 30 px warns → **draft** | all raised to read at 32 px → clean |
| it 1080x1350, 44 px text in a group scaled 0.55 | eff 24.2 px | clean (it saw 44 px) → ready-eligible | **block**: "font 44px, drawn at 24.2px after scaling" → **draft** | font raised so it reads at 32 px → clean |
| he `fit: box` text in a 300x40 box | eff 20 px after fitting | warn (20 px) | **block** → **draft** | not changed (the designer must widen the box or shorten the text) |
| it hairline 100 at 36 px + pale 40 px line (1.31:1) | wght 100 | contrast block (1.31 < 0.7×4.5) | hairline **block** + contrast **block** | colour fixed; hairline left to the designer |
| he price "89 ₪" and brand name at 18 px marked lowContrast; "· · ·" decorative | | four 18 px warns → ready-eligible | mark refused (warn) and 18 px **block** for price and brand; ornament exempt | price and brand raised to 32 px → clean |
| he 540x675 export, lines at 13 and 16 px | 13 px = 26 px at 1080 | clean | 13 px **block**, 16 px passes | n/a |
| it 2160x2700 master, 48 and 64 px | 48 px = 24 px at 1080 | clean | 48 px **block**, 64 px passes | n/a |

## Known limits (stated, not hidden)

- **Letter height in a fallback or condensed face.** The body height uses the font's real glyph metrics. Width is not measured: a very condensed face at 28 px passes if its height is fine.
- **Contrast** is the existing 10th-percentile measure. It is not perceptual (APCA), and it cannot see legibility lost to busy texture under text that still has a good luminance ratio. The critic still judges that.
- **Density** counts words, not area. A 45-word cap is a heuristic, so it only warns.
- **Feed size** assumes a 390 px wide phone. Larger phones show more.

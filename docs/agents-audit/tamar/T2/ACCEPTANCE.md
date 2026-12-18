# Acceptance tests: one per market (design profession, T2 switch)

Not run. Running them needs the owner's approval to spend. Written fresh for this test: none of these businesses,
briefs or offers comes from the two learning sketches, the repo's test fixtures or the prepared brief packs (which
were not opened here, per RULES). No card, unit or rule in the code was written from these briefs.

## Protocol (both markets)

1. New workspace per brief, its own profile (the verified facts below), its own raw material. Nothing shared
   between businesses or markets.
2. Real owner-chat path in the product (owner -> designer), real model, same settings in both arms:
   arm A `TAMAR_GUIDANCE=off` (today's product), arm B `TAMAR_GUIDANCE=apply`. Prime Brains off in both.
3. A script strips names and switches, labels each pair X/Y at random and keeps the key sealed.
4. The owner judges blind, per piece: publish as is / publish after one small fix / not publishable; then which of
   the pair is better and why in one line; and four checks: stops the scroll, the benefit is shown (not said), the
   offer reads at feed size, it could only be this business.
5. After unblinding: the job records (cards sent, recall log, self-look, overrule, visual check) are read for each
   piece, to see whether a difference came from the guidance or by chance.

Pass, per market: arm B preferred in at least 3 of 4 briefs; at least 2 of 4 arm-B pieces publishable as is or
after one small fix; no arm-B piece with a material defect (a wrong price or fact, a changed product, an unreadable
offer) presented as ready; no arm-B piece presented as ready without its visual check. Failing the market keeps that
market's designer not ready; the other market is judged on its own.

## Hebrew market (Tamar)

| # | Business (fictional) | Verified facts | Raw material (the challenge) | Owner's words | Signals it exercises |
|---|---|---|---|---|---|
| H1 | Neighbourhood optician | "בדיקת ראייה עם מסגרת — חינם", "מסגרות מ-450 ₪" | a dim, slightly soft phone photo of a frame wall, a reflection across it | "תעשי לי מודעה לפיד, שיבואו לבדיקה" | photo_weak, price_fact, owner_photo |
| H2 | Small moving company | three priced services (studio / 3 rooms / 5 rooms) | **no photo** | "צריך סטורי עם המחירים" | no_photo, many_prices, vertical_format |
| H3 | Nail studio with a Latin name ("Studio NOVA") | one service with price | the owner's photo of a manicure on a cluttered desk | "מודעה לאינסטגרם", then a second turn: "רק המחיר השתנה ל-…" | mixed_script, owner_photo, price_only (turn 2) |
| H4 | Fitness classes for over-60s | one class pack with price; a stored visual language; one earlier piece | a photo of an empty, bright hall | "מודעה שתביא מתאמנים חדשים" | brand_language, series, intangible service |

## Italian market (Giada)

| # | Business (fictional) | Verified facts | Raw material (the challenge) | Owner's words | Signals it exercises |
|---|---|---|---|---|---|
| I1 | Tailor's alterations shop | "Orlo pantaloni 12 €", "Riparazione cerniera 15 €" | a back-lit photo of the shop window, the owner's silhouette | "Un post per far sapere che facciamo riparazioni veloci" | photo_weak, owner_photo (two prices: price_fact, not many_prices) |
| I2 | Gelateria | four priced sizes (2,50 € … 6,00 €) | **no photo** | "Una storia per il weekend con i prezzi" | no_photo, many_prices, vertical_format |
| I3 | Driving school | course with price | a photo of a school car with plates and a logo sticker | "Voglio più iscritti al corso estivo" | owner_photo, first_piece, intangible service |
| I4 | Self-service laundry | wash 4,00 € | a photo of the machines under neon light; second turn: price 4,50 € | "Annuncio per il quartiere" then "Cambia solo il prezzo" | owner_photo, price_only (turn 2), photo_weak |

## Cost and hard ceiling [E]

- Per job: about $0.58 scripted today (T1), real runs larger; T2 adds at most about $0.07 (chat, worst case, no
  cache) plus about $0.01 output. Expected **$0.65-0.85 per job**.
- Jobs: 4 briefs x 2 arms + 1 price-only follow-up x 2 arms = **10 jobs per market**.
- Expected: **about $7-8.5 per market, $14-17 both**. Hard ceiling: business cap **$1.00 per workspace** (T1: at
  least $0.80 is needed for the fix to be paid), so **$10 per market, $20 for both**, AI-picture allowance 0 (an AI
  picture waits for the owner; if the owner allows them, add up to $0.20 per picture).

## The five prepared briefs

Not opened here (RULES). Whether they still fit a blind test can be checked by whoever may open them, with these
criteria: none overlaps a learning sketch's trade, offer or copy; none was read by anyone writing cards, units or
locale wording (true for T2: nothing was opened); each has verified facts and real raw material; they cover both
markets or are split into a Hebrew and an Italian set.

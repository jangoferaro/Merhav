# 7D.4 pizza experiment: result

Model: gpt-image-2.6-sunburst (first in the availability check). Size 1024x1280, 4:5.
Spent $0.19 of the $0.50 cap. 4 pictures, no retries, no failures.
The real pizza layer was compared with the source in every version: unchanged (0.007% of pixels moved, mean difference 0.94).

The key's hash matched key.sha256 before it was opened.

| Letter | Route | Quality | Cost (from usage) | Owner |
|---|---|---|---|---|
| S | C: new AI setting + our real pizza | medium | $0.038 | **best (final)** |
| T | C | high | $0.046 | |
| P | B: AI edit of the surroundings | medium | $0.049 | close second |
| Q | B | high | $0.057 | |
| R | A: local, no AI | none | $0.000 | **weakest** |

Measured tokens: output 1248 (medium) / 1510 (high), exactly as the calculator predicts.
Route B input image = 1280 tokens. Route C has text input only (187 tokens).

Two separate judgements, kept apart:

- **Owner:** S is the best (after first S, then P). R is the weakest.
- **External critic (as reported by the owner):** T > Q > P > S > R.

They agree on one thing only: R (local, no AI) is last. The critic prefers high quality (T, Q); the owner prefers medium (S).
No winning model or fixed quality level is set from one photo.

What this shows (from one experiment, one product, one judge):
- The owner's final choice is route C at medium quality: the cheapest AI version ($0.038). The critic ranked high quality first in both routes. One photo is not enough to decide quality.
- Route C is cheaper than B because it sends no photo in. B keeps the photo's own surroundings and costs more ($0.049).
- The local route alone was judged weakest. A real AI background is worth about $0.04 per picture here.
- Cost per owner-approved picture in this experiment: $0.19 (all 4 made to find 1). Not yet a rule: one photo, two judges who disagree.

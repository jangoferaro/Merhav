# 7D.4 pizza experiment: result

Model: gpt-image-2.6-sunburst (first in the availability check). Size 1024x1280, 4:5.
Spent $0.19 of the $0.50 cap. 4 pictures, no retries, no failures.
The real pizza layer was compared with the source in every version: unchanged (0.007% of pixels moved, mean difference 0.94).

The key's hash matched key.sha256 before it was opened.

| Letter | Route | Quality | Cost (from usage) | Owner |
|---|---|---|---|---|
| S | C: new AI setting + our real pizza | medium | $0.038 | first pick, then changed |
| T | C | high | $0.046 | |
| P | B: AI edit of the surroundings | medium | $0.049 | **best (final)** |
| Q | B | high | $0.057 | |
| R | A: local, no AI | none | $0.000 | **weakest** |

Measured tokens: output 1248 (medium) / 1510 (high), exactly as the calculator predicts.
Route B input image = 1280 tokens. Route C has text input only (187 tokens).

The owner first chose S, then corrected: **P is the best.**

What this shows (from one experiment, one product, one judge):
- The owner's choice is route B at medium quality. High quality did not win in either route.
- Route B keeps the photo's own surroundings and asks AI only to improve them. It costs more than C ($0.049 vs $0.038) because it sends the photo in (1280 tokens).
- S and P were close. Both are medium-quality AI backgrounds.
- The local route alone was judged weakest. A real background is worth the money here: about $0.05 per picture.
- Cost per owner-approved picture in this experiment: $0.19 (all 4 made to find 1). Next time, medium only: about $0.09 for B + C together.

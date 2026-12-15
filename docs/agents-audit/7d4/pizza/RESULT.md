# 7D.4 pizza experiment: result

Model: gpt-image-2.6-sunburst (first in the availability check). Size 1024x1280, 4:5.
Spent $0.19 of the $0.50 cap. 4 pictures, no retries, no failures.
The real pizza layer was compared with the source in every version: unchanged (0.007% of pixels moved, mean difference 0.94).

The key's hash matched key.sha256 before it was opened.

| Letter | Route | Quality | Cost (from usage) | Owner |
|---|---|---|---|---|
| S | C: new AI setting + our real pizza | medium | $0.038 | **best** |
| T | C | high | $0.046 | |
| P | B: AI edit of the surroundings | medium | $0.049 | |
| Q | B | high | $0.057 | |
| R | A: local, no AI | none | $0.000 | **weakest** |

Measured tokens: output 1248 (medium) / 1510 (high), exactly as the calculator predicts.
Route B input image = 1280 tokens. Route C has text input only (187 tokens).

What this shows (from one experiment, one product, one judge):
- The owner's choice is the cheapest AI route (C medium). High quality did not win.
- Route C is cheaper than B (no input image) and was preferred.
- The local route alone was judged weakest. A real background is worth the money here: about $0.04 per picture.
- Cost per owner-approved picture in this experiment: $0.19 (all 4 made to find 1).

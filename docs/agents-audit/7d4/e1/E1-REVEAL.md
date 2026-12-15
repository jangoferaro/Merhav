# E1: opening the key

The key was opened after the external judgement (`EXTERNAL-CRITIC.md`). The hash matches.
**Routing in the product has not changed.**

## Who made each version

| Brief | Letter | Made by | Cost of the arm* | Time | Is it a fix? | Critic (ours) |
|---|---|---|---|---|---|---|
| b01 | A | Hybrid: Opus spec, **Haiku** build | $0.35 (whole arm) | 31 s build | Final round of 2. The Haiku critique broke (more than 12 text lines) | — |
| b01 | **B (won)** | **Sonnet** designer (arm A) | $0.177 | 77 s | Round 2, a fix of round 1 | 3.6 |
| b01 | C | Hybrid: Opus spec, **Sonnet** build | (inside $0.35) | 22 s build | 9 local fixes + 1 model round (overlap) | 3.8 |
| b01 | D | **Opus** baseline 7D.3 | $0.651 | 232 s | Round 2, a fix of round 1 | 3.8 |
| b02 | A | Sonnet designer | $0.165 | 71 s | Round 2 | 4.0 |
| b02 | **B (won)** | **Opus** baseline | $0.566 | 199 s | Round 2 | 4.1 |
| b03 | A | Sonnet designer | $0.304 | 130 s | Its last round (1 model round) | 2.8 |
| b03 | B | Hybrid: Opus spec, Sonnet build | $0.241 (whole arm) | 15 s build | 4 local fixes | 4.0 |
| b03 | **C (won)** | **Opus** baseline | $0.603 | 199 s | Round 2 | 3.57 |

\* The cost is the measured cost from the ledger. It includes the critic, the director and every call in the arm.
- The baseline is the 7D.3 run, measured then. It was not run again.
- The hybrid arm's spec (director, Opus) cost about $0.11 per brief. Its build cost $0.02-0.08 with Sonnet and $0.006-0.009 with Haiku.
- In b01, two versions made from the same spec are **siblings**, not fixes of each other.

## Why the number of versions differs between businesses

- **b01: 4 versions.** Every arm produced output.
- **b02: 2 versions.** Both builders in the hybrid arm crashed with "browser closed". This was an infrastructure fault on the lab, not a model fault. Only the reuse story came out.
- **b03: 3 versions.** The Haiku build broke: its structured output was cut off mid-string ("Unterminated string").

## Faults per version

- **Haiku:** 2 of 3 attempts broke (an invalid critique, cut-off output). **It is unreliable as a builder.**
- **Hybrid in b02:** a browser crash (infrastructure).
- **Sonnet b03 (A):** the lowest critic score (2.8). It skipped looking for references and suggesting directions entirely.
- **All 9:** the same technical block, a fault in the owner-price "offer" check. The fair check passed all 9.

## Conclusions on routing (no change in the product)

1. **There is no evidence for moving design to Sonnet.**
   - Opus won 2 of 3.
   - Sonnet won only the brief that got the lowest score (5.5).
2. **Haiku should not build designs.**
3. **The hybrid never won.**
   - It is cheap to build, but the spec is expensive.
   - It does not save money compared with Sonnet alone.
4. **The main problem is the quality ceiling, not the model.**
   - None of the 9 is publishable.
   - The diagnosis (`../CREATIVE-DIAGNOSIS.md`) shows a cause that is common to all the models.
   - Changing the model will not fix it.
5. **Cost per version:** Sonnet is about $0.17-0.30 and Opus is about $0.57-0.65. Saving about $0.40 is not worth it while the quality is not good enough.

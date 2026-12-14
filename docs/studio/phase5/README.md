# Studio — phase 5 (local only)

Nothing here was pushed. STUDIO_VECTOR was set only inside each test process; env files and server defaults are unchanged.

## What was added
- `server/modules/studio/motionKit.ts` — the folding carton (`box`), two rhythms (lyrical / snap), brand kit on the carton and the notebook. The four phase-4 scenes are byte-identical (2,880 frames compared against HEAD, 0 differences; package parity unchanged).
- `server/modules/studio/sceneChoice.ts` — the catalog, the agent's prompt and schema, the host gate (port of the package's route.cjs), the blank-frame verdict.
- `server/modules/studio/vectorBrand.ts` — the business's real brand kit read through the product's brand-kit mechanism (logo from its own media, palette, Hebrew fonts as Display/Body, rhythm), a host-only verified service code, the route, the cache key, `makeBrandedFilm`.
- `server/modules/studio/vectorFilm.ts` — per-kit fonts, silent renders, the carton's sounds (each fold "land", the lock "press", the offer the business signature), the carton in the agents' asset list (only with the flag on).
- `shared/brandkit.ts` — `motion` (lyrical | snap), default lyrical.
- `server/studioBrand.test.ts` — 11 tests.

## Results
| Check | Result |
|---|---|
| Package tests (`node --test tests.cjs`) | 10/10 |
| Selection, 10 briefs, isolated agents | score.cjs: 10, errors [] — no misses, no misleading choices |
| A → B → A, fixed frames 0/40/90/125/179 | A vs A: 0.000 mean pixel difference; A vs B: 13.4–26.7 |
| Asset ids | A = A; A ∩ B = ∅ |
| Sound signature detection | 4/4 films detected as their own business (correlation 1.0 vs ≤ 0.05) |
| Cache key | same for A/A, different for A/B and for another rhythm (no film cache exists today; the key is stored on the film) |
| Edge cases | no logo, another business's logo, font not installed, Latin-only font, low contrast, no service code, unknown code, another business's kit, agent declined, wrong scene, evidence not in brief, flag off → all stay on the usual route with a reason |
| Frame check (all films) | 0 faults after one real fix (the floor shadow was measured as covering the service line) |
| Blank frames 387–389 of the phase-4 chat film | 12.900–13.000 s, 3 frames = 0.100 s at 30 fps; the film's own timing plans exactly these three (stage fades out 12.58–12.98, mark fades in from 12.98) → human-review |
| Project tests | 123 files, 905 tests pass |
| tsc / vite build | clean / built |

## Measured (this container, not Railway)
Node v22.23.5, 4 CPUs, 15.7 GB. One tsx process, shared Chromium, serial queue.
A box film (picture + check + sound) ≈ 18.5–20.5 s. Whole A/B/A/C run with edge cases and two notebooks: 2 m 36 s, peak RSS (node + Chromium + ffmpeg) ≈ 2.0 GB. Full test suite 31 s; build 7 s.

## Real agent vs direct
- Real (stand-in) agent: the 10 selections and my own new brief — isolated Claude Code subagents given only the product prompt. The product's own `chooseScene` (paid API) was **not** called: autonomous choice inside the product is not verified.
- Direct (code): gate, kits, rendering, sound, checks, isolation.

## Missing
- The words in the carton film are the scene's defaults; the agent's copy is not wired into this route yet.
- No film cache (key only).
- The blank transition awaits Tal's judgement.

## Motion pair (judged)
Tal chose the right side, unequivocally. Key: left = lyrical, right = snap. Kept as hypothesis H-M1, not a rule. The default rhythm stays lyrical; snap also keeps the offer on screen longer (2.40 s vs 1.63 s), so the two effects are not separated yet.

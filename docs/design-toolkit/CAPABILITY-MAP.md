# Design toolkit: before / after capability map

Branch `local/design-toolkit` (local only, never pushed). Switch: `DESIGN_TOOLKIT=apply` (also `on` or `1`); unset or
any other value = off. `DESIGN_TOOLKIT_LOCALES=he` narrows the markets. Off = byte-identical to the commit before
(`offIdentity.test.ts`, hashed against `ff4c801`). Independent of `TAMAR_GUIDANCE` (untouched) and of `SHOTS_KNOWLEDGE`.

Where the code is: `server/profession/designkit/` (core, he/it layers, retrieval, checks, agent wiring),
`shared/hairline.ts`, `client/src/site/` (Hairline signature), hooks of a few lines in `agents.ts` (runTurn), `site.ts`
(page writer, public page), `blindCritic.ts` (judge), `apps.ts` (app builder), `shared/site.ts` (optional `figure`).

Proof files (what each agent actually received through the real path, scripted model): `docs/design-toolkit/proof/`.
Tests: `server/profession/designkit/designkit.test.ts` (34) and `offIdentity.test.ts` (4).

| Agent (he / it) | Before | After (switch on) | Where it arrives at run time | Proof test |
|---|---|---|---|---|
| Designer: Tamar / Giada | render_still measured overflow, contrast, RTL, prices | + `design_toolkit` (still, copy, critique, check_copy); + the still check of her own HTML (Hallmark Floor 1/8/9/10/11, Unslop surfaces/glow, Hebrew leading, italic, default face, tracking; Italian quotes) appended to every render_still result | role note in the system prompt; tool result; render_still result | `designkit.test.ts` "each role ... he/it designer", "Tamar / Giada: render_still ... he/it" (real Chromium render, on vs off) |
| CEO: Maya / Chiara (with the owner only) | rewrite_site_page / publish_business_page with no design QA | + `design_toolkit` (site: anatomy by the business's real booking / address+hours / contact; figure; copy; check_copy); + `set_page_signature` (one of 12 ready Hairline figures, after the owner's yes); + page check (hero length, button, hype, invented proof numbers) appended to rewrite and publish results | system prompt, tool results | "Maya / Chiara and the page ... he/it", "the signature ..." |
| CMO: Gal / Giulia | no design-review lens | + `design_toolkit` (critique: AI signs, template swap test, judge against intent; copy; check_copy) | role note, tool result | "each role ... cmo" |
| Copywriter: Adi / Noemi | house style rules only | + `design_toolkit` (copy; check_copy: hype, exclamation, emoji, gender slash, prefix hyphen, quotes, invented proof) | role note, tool result; also on a task handed down CEO -> CMO -> copywriter | "each role ... copywriter", "the copywriter gets it on a task handed down" |
| Social: Shira / Sofia | none | + copy, check_copy | role note, tool result | "each role ... social" |
| Ads: Yoav / Matteo | none | + copy, critique, check_copy | role note, tool result | "each role ... ads" |
| Quality: Ben / Elisa | fact/tone checklist | + copy, critique, check_copy (invented proof against the profile) | role note, tool result | "each role ... quality", "never any spending ..." |
| Page writer (code, run by the CEO) | COPY_RULES + GENERIC list | + site anatomy and copy cards from the business's records, appended to the writer and rewrite system prompts; page check recorded after writing | `generateSiteContent` request | "Maya / Chiara and the page" (writer system contains the right anatomy only) |
| Public business page (client) | 13 LOOKS | + optional Hairline signature block (lazy chunk, localised accessible name, reduced motion, MIT credit); stripped from the public data when the switch is off | `publicSite` / `SitePage.tsx` | "the signature ..." (on shows, off strips); `vite build` |
| Art critic (judge, code) | 10 dimensions | + AI-signs / template / intent cards in the market's words (the blind viewer gets nothing) | judge prompt | "the critic's judge ... he/it" |
| App builder (code, owner's Apps screen) | data-model guidelines | + Astryx-derived principles (short forms, mark the minority, empty states, logical order) + market formats | `generateApp` / `reviseApp` system | "the app builder ... he/it" |
| Everyone else (24 roles incl. Alon / Luca creative, brand, SEO, front desk, sales, service, operations) | - | nothing (byte-identical even with the switch on) | - | `offIdentity.test.ts` "on (apply): ONLY the roles and paths with a real use change" |

Not connected, on purpose:
- **Alon / Luca (creative)**: their studio content goes through `create_social_content` templates and the designer; no
  HTML of theirs to check, and their training round must not start. Nothing connected.
- **Video production**: the studio's film pipeline (director, producer) has its own art direction and is under the
  running studio test; Hallmark's and Unslop's motion rules are about web interfaces. Nothing connected.
- **Customers, personal accounts, routines for the CEO**: nothing (proved).

Developer-only (no runtime): Astryx components (React 19), 21st (account, credits, blocked host, per-component
licences), Hallmark's `sloplint`/`theme.mjs`/image library, Hairline's `hairline-create` / `hairline-adopt` skills.

Hairline figure, checked locally (`proof/hairline-check.cjs`, preinstalled Playwright Chromium, no network): the
vendored engine with the same mount options as `HairlineSignature.tsx`, in a minimal page at 390 px, he RTL and it LTR,
reduced motion on and off: the figure draws, carries the localised accessible name, no horizontal scroll, no console
error, no external request, axe-core (WCAG 2 A/AA + best practice) 0 violations (`proof/hairline-check.json`,
`proof/hairline-*-mobile.png`). The React block itself is verified by `tsc` and `vite build` (lazy 125 kB chunk, the MIT
notice kept in it), not by a browser run of the full `SitePage`.

Not proven here: design quality with a real model (scripted model only); `sloplint --render` and axe on the full React
business page at run time (the product runs only the static checks in `check.ts`).

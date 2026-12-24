# Design toolkit: sources and licences

The design toolkit (`DESIGN_TOOLKIT`, default off) adapts or ships material from these projects. Keep this file, the
credit lines in the code and the licence files when copying or adapting any part of it.

## Unslop (adapted principles and checks)

- Unslop by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), <https://github.com/heydamir/unslop>
- Licence: Creative Commons Attribution 4.0 International (CC BY 4.0), <https://creativecommons.org/licenses/by/4.0/>
- Used: `skills/unslop/references/signs.md` (surfaces, type, icons, copy, landing pages, visuals, template look) and
  `references/rtl.md` (direction, numbers, the Hebrew section: type, punctuation, copy).
- Changes: shortened, rewritten as judgement cards with when to use and when to leave, re-expressed in Hebrew and
  Italian, joined with the product's own truth rules, and re-implemented as checks in our own code. The Italian
  conventions and the Italian hype list are the product's own (Unslop has no Italian section).
- Where the credit appears: `server/profession/designkit/locales/he.ts`, `locales/it.ts`, `check.ts`, `core.ts`
  (`UNSLOP_CREDIT`), and every toolkit text an agent receives that carries an Unslop-derived card or finding.

## Hallmark (adapted rules)

- Hallmark v2.0.0 (Nutlope/hallmark, by Together AI), MIT Licence, Copyright (c) 2026 Hallmark contributors.
- Used: the Floor (rules 1, 8, 9, 10, 11, 12, 13), `references/anatomy.md` (book, visit, hire), `references/imagery.md`
  and the signature idea. Re-implemented in our own code (`check.ts`); `sloplint.mjs` itself is not shipped. Hallmark's
  image library (Wikimedia links, each under its own licence) and `imagegen.mjs` (paid) are not used.

## Hairline (shipped figures)

- `@lucasmarkes/hairline` 0.5.1 by Lucas Marques, MIT Licence, Copyright (c) 2026 Lucas Marques,
  <https://github.com/lucasmarkes/hairline>
- Shipped: `client/src/site/hairline/engine.js` (the package's `dist/index.js`, unchanged but for the source-map comment),
  `engine.d.ts`, and the full licence text in `client/src/site/hairline/LICENSE`. The built chunk keeps the `/*!`
  notice; the page shows a "Hairline (MIT)" credit link under the figure.
- Only the twelve ready figures listed in `shared/hairline.ts` can be put on a page. No figure is created at run time.

## Astryx (principles only)

- Astryx 0.7.30 (meta/astryx), MIT Licence. It needs React 19 and the product is on React 18.3: no component, style or
  code is shipped. The app builder receives three principles written in our own words from its FormLayout,
  EmptyState and bidirectionality specifications.

## frontend-design (principles only)

- frontend-design 1.1.1 by Anthropic, Apache Licence 2.0,
  <https://github.com/anthropics/claude-plugins-official/tree/main/plugins/frontend-design>
- Used as a yardstick for the page a new business gets (`client/src/site/FreshPage.tsx`) and for its colour sets
  (`server/modules/brandStart.ts`): its list of looks a machine falls back on, no arrow at the end of a button, one bold
  thing on a page, structure only where the content has it. In our own words and code; none of its text is shipped.

## 21st (nothing shipped)

- 21st Magic MCP / 21st CLI: needs an account or a key, paid credits for generation, and its host is blocked here; each
  catalogue component carries its own author and licence. Nothing of it runs at run time and no catalogue component is
  used. Developer-only.

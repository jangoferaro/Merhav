# T1 / Item 1: Tamar's training material, inventory

Base commit: e304a99. "Reaches Tamar" is backed by code reading plus the scripted capture in REQUESTS.md.
Labels used: **measured** (bytes on disk or captured chars), **observed** (scripted run or real log), **code** (read from source).

Legend for the "reaches" column:
- **Y-chat**: in Tamar's own chat-agent requests.
- **Y-pipe**: in the reduced pipeline's designer calls (plan, produce, fix).
- **peer**: reaches only Alon/Adi (concept team) or the critic, not Tamar.
- **N**: never reaches Tamar.

## A. Role and catalog

| Material | Path | Size (measured) | Reaches | Form / notes |
|---|---|---|---|---|
| Designer role: person תמר, description, instructions, rules | shared/team/he.ts (designer entry, about lines 166-177) | file 30,393 B; system prompt 5,796 chars (chat) | Y-chat full; Y-pipe instructions (capped 3000) and rules (capped 800), **no description, no shared team rules** | System prompt. Only one version (v1) in upgrades/releases.ts. DESIGNER_RELEASE makes the studio permission wait for the owner's yes in existing teams. |
| Shared team rules | shared/team/he.ts | inside system | Y-chat, N-pipe | System. |
| CMO / creative (אלון) / copywriter (עדי) entries | shared/team/he.ts | inside file | peer | See PEERS.md. |

## B. Design school and references

| Material | Path | Size (measured) | Units | Reaches | Form |
|---|---|---|---|---|---|
| Design school, 32 domains | server/modules/design/school/domains-01-16.json, domains-17-32.json | 148,025 B + 150,525 B | 764 units | Y-chat **only** as the `recall_design_knowledge` tool result, in the open stage; dropped at the make/fix restart. N-pipe. | Word-overlap retrieval (school.ts `recallSchool`). Up to 7 units, 3,154 chars (about 1.26k tokens) in the capture. |
| Research works 7D.2 | server/modules/design/refs/research-7d2.json | 101,678 B | 41 works | Y-chat via the same recall tool result (library.ts). peer in the pipeline (concept team only). | Text only. |
| Reference visuals | server/modules/design/refVisuals.ts | 3,471 B | 0 | N | It expects a `refs/visuals` directory, which **does not exist**. No thumbnails reach anyone. |
| Studio reference bank (seed) | server/modules/studio/refs/seed.json, studio/refbank.ts | 22,956 B | 22 cards | N (film/video studio) | |
| Studio sources | server/modules/studio/refs/sources.json | 10,279 B | | N | |
| Creative units | server/modules/studio/refs/creative/units.json | 100,030 B | 38 | N | Studio (video) path only. |
| Ad axes and hypotheses | server/modules/studio/refs/ad/axes.json, hypotheses.json | 11,598 B, 4,189 B | | N to Tamar (studio/ad.ts) | |

## C. Studio handbook ("Studio-Lab-02 Handbook", cards M/D/H/T/C/S)

| Material | Path | Size (measured) | Count | Reaches |
|---|---|---|---|---|
| Methods (M…, incl. **M042 fingerprint**) | server/modules/studio/refs/lab/methods.json | 28,759 B | 50 | **N** |
| Devices | lab/devices.json | 108,517 B | 200 | N |
| Hooks | lab/hooks.json | 47,377 B | 100 | N |
| Drills | lab/drills.json | 14,681 B | 30 | N |
| Critique | lab/critique.json | 3,166 B | 10 | N |
| Sources | lab/sources.json | 50,170 B | 100 | N |

These cards are loaded only by studio/lab.ts (5,754 B). The only caller is studio/brief.ts `crackBrief`, which serves the film/video studio (feature creative-brief), and the solved examples are withheld there. **No design module imports studio/lab** (pinned in server/tamarT1/reach.test.ts).

## D. Marketing doctrine ("prime brains") and guidance layers

| Material | Path | Size (measured) | Reaches | Notes |
|---|---|---|---|---|
| Prime brains v1: 37 rules (= package R01-R37), 40 routes | server/guidance/sources/prime-brains-v1.json | 37,764 B | **N-chat** even with `PROFESSIONAL_GUIDANCE=apply`. No rule lists the designer in its roles, and `ROLE_SITUATION` in server/guidance/turn.ts has no designer. | K1 layer. |
| Studio policy and principles (K2) | docs/agents-audit/7d15/source/prime-brains-v1/policy.json; server/studio7d15/{studioGuidance,principles,policy}.ts | 16,787 B | Y-pipe only (plan, produce, fix) when guidance is on; peer (concepts, judge). **N-chat.** | `studioAdvice` is called only in pipeline.ts, concepts.ts and blindCritic.ts. The policy is read relative to the working directory. |
| "Nine questions" | via K2 | | Y-pipe produce only; peer concepts | +913 chars measured in produce. |

## E. Taste tests, art direction and critic

| Material | Path | Size | Reaches | Notes |
|---|---|---|---|---|
| Art-direction checks (AD_CHECKS, MEANING_CHECKS) | server/modules/studio/artDirection.ts | 9,723 B | N to Tamar directly; they shape the studio critique | |
| Blind critic and judge | server/modules/design/blindCritic.ts | 27,887 B | Tamar receives the **output**: in chat as a verdict/gap/top-fixes summary in the job card, and as the full critique only in the later fix-stage request; in the pipeline as the full critique in the fix call | Critics see the render (about 52 KB) and the photo. |
| Tech check | server/modules/design/techCheck.ts | 10,917 B | Y (findings in the fix stage) | |
| Autofix | server/modules/design/autofix.ts | 24,079 B | code-side | |

## F. Learnings and business-specific state

| Material | Path | Reaches | Notes |
|---|---|---|---|
| Per-business learnings | server/modules/design/learnings.ts (6,397 B) | Y-chat (recall result, open stage); Y-pipe (system) | Marker MARKER-LEARNING was found. The **general** (cross-business) learnings layer is never written by product code. |
| Visual language | server/modules/design/visualLanguage.ts (4,860 B) | Y-chat (`brand_visual_language` result); Y-pipe (system, capped 1500) | |
| Owner memories | memory | Y (system) | |
| Glossary | server/modules/design/glossary.ts (6,134 B) | Y-chat (tool descriptions) | |
| Toolbox | server/modules/design/toolbox.ts (8,459 B) | Y-chat (`design_toolbox` result, open stage) | |
| Delivery facts | server/modules/design/delivery.ts (25,480 B) | Y-chat, Y-pipe | |
| Studio status | server/modules/design/studioStatus.ts (4,771 B) | Y-chat | |

## G. Earlier audit folders (docs/agents-audit), files and size on disk (measured)

7d2 21 files / 20 MB · 7d3 29 / 2.1 MB · 7d4 141 / 25 MB (PART6-TAMAR.md) · 7d5 82 / 62 MB (real run logs, e.g. D/run02/turn.json) · 7d6 8 / 1.2 MB · 7d7 7 / 0.3 MB · 7d8 45 / 5.3 MB · 7d9 14 / 5.9 MB · 7d10 20 / 7.5 MB · 7d11 20 / 9.1 MB (REPORT.md §5) · 7d12 164 / 6.3 MB · 7d13 323 / 8.2 MB · 7d14 232 / 15.8 MB · 7d15 43 / 0.5 MB (baseline and policy) · 7d16 115 / 7.2 MB · 7d17 78 / 1.3 MB.

The product reads none of these at runtime, except 7d15/source/prime-brains-v1/policy.json (K2).

## H. Package-named sources

- **Missing from the repo and uploads:** Studio-Handbook.html, BEESNESS-Creative.html, Prime-Brains-Transcripts, Brainberry-Transcripts.pdf, Marketing-Decisions-HE.html, Art-Direction-03.md, Creative-Taste-Test.html.
- **Equivalents that exist:**
  - Studio-Lab-02.zip contains Handbook.html ("ספר העבודה של הסטודיו"; 490 cards whose IDs match the repo lab JSONs) and examples/taste-test/Judge.html. Judge.html is probably the taste-test equivalent (not verified).
  - Reference-Desk.html is in Claude-Creative-Studio.zip; RD13 is in seed.json.
  - BEESNESS-Agent-Acceptance.md is in uploads.
  - The Prime-Brains zip maps to prime-brains-v1.json.
  - The PB/BB transcripts and Marketing-Decisions (MD) material are **not in the repo**.

## Bottom line

About 900 KB of curated design knowledge exists. In a chat job, at most about 3 KB of it (7 school units plus a few refs) reaches Tamar, only when she chooses to call recall, and only until the make stage starts. The handbook (490 cards), the doctrine (K1) and the reference visuals never reach her. The pipeline gives her no school and no refs at all.

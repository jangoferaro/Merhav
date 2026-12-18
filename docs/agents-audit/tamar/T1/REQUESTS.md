# T1 / Item 2: what actually reaches Tamar

## How this was captured

- **Script:** `npx tsx scripts/tamar/capture.mts [outDir]`. The default outDir is docs/agents-audit/tamar/T1/requests.
- **What runs:** real product code (agents.ts → runToolLoop, design tools, concepts, the blind critic, the pipeline). It uses a temp DB, a synthetic workspace ("סטודיו לדוגמה", one service), a generated placeholder photo and a fake picture provider. Fetch to non-local URLs is blocked.
- **Fake model:** the scripted fake records every `stream`, `create` and `parse` request. **No paid call was made.**
- **Markers:** MARKER-LEARNING, MARKER-VL and MARKER-MEMORY are seeded so the probes can see where learnings, visual language and memory land.
- **Analysis:** scripts/tamar/materials.mts flattens system, tool definitions and messages to text and probes for each material. Images are replaced by `<base64 …, N bytes>`.
- **Token estimate:** chars / 2.5. **This is an estimate**, and an image counts about 1,600 tokens on top.
- **Output:** requests/*.json, one per scenario, holding the full requests with images stripped; `<scen>.tools-<who>.json` holds tool definitions per agent; requests/matrix.json holds the reach matrix. No keys or personal data are included.
- **Pinned by test:** server/tamarT1/reach.test.ts (16 tests: code facts, plus captured facts when matrix.json exists).

Caveat: the scripted model follows one plan I wrote (recall → visual language → start job → photo → assess → ask Alon or toolbox → concept team → choose → method → compose → revise → finish). A real model may skip recall, as the real 7D.5 run 02 did. The sizes are measured for this run. Whether the real model would follow the same path is **not** measured.

## Scenarios

| Scenario | Path | Switches |
|---|---|---|
| chat-owner-direct | Owner talks to Tamar directly; a second, price-only turn follows | defaults |
| chat-ceo-delegated | Owner → CEO → CMO → Tamar (photo id passed in the task text) | defaults |
| chat-stages-off | as owner-direct | DESIGN_STAGES=0 |
| chat-guidance-apply | as owner-direct | PROFESSIONAL_GUIDANCE=apply |
| pipeline-off | reduced pipeline (runPipeline; only scripts call it, not wired to customers) | defaults, cap $2 |
| pipeline-guidance-apply | pipeline | PROFESSIONAL_GUIDANCE=apply |
| pipeline-economy | pipeline, economy route | STUDIO_TRACK=professional, ROUTES_PROVEN=design_critic_blind, CONCEPT_PHOTO=0, PIPELINE_FIXES=1 |
| pipeline-cap-060 | pipeline | cap $0.60 |
| pipeline-cap-045 | pipeline | cap $0.45 |

## Key findings (measured on the scripted run unless marked)

### Chat path (the product path)

1. **Fixed load per call.** System 5,796 chars plus 36 tool definitions at 34,388 chars, about 16.1k tokens before any content. Tools stay identical across stages for cache reasons, and STAGE_TOOLS only blocks execution.
2. **Stage 1, brief (open).** The first request carries the role, the shared rules, memory and the photo (16,776 B). **No school, no refs, no doctrine.** Professional knowledge arrives only if Tamar calls `recall_design_knowledge`. The result was 7 school units (3,154 chars, about 1.26k tokens) plus research refs plus business learnings, as a tool result.
3. **Stage 2, choose concept (open/planning).** The concept team (Alon+Adi, one structured call, 3,627-char system) receives library refs as text, the photo at 768 px (6,123 B), learnings, VL and delivery. Tamar receives the concepts **without the reference field**.
4. **Stage 3, compose (make).** The stage switch rebuilds messages as history + request + JOB CARD (2,068 chars). **Everything from the open stage is dropped:** school units, refs, learnings, VL result, toolbox, assess_photo notes. The photo stays only because the owner attached it to the turn. Message chars fall from 18,032 to 2,436.
5. **Stage 4, critique/revise (fix).**
   - The first fix request has the job card (2,473 chars) with verdict, gap and top fixes. It has **no full critique and no render image**: the only image is the owner's photo, and the render is not re-sent.
   - The full critique and tech findings appear only in the next fix request, after a second critique round.
   - The critics see the render (about 52 KB) and the photo. Tamar does not see her own render at the start of fix.
6. **Delegated path (CEO → CMO → Tamar).** Tamar gets **no image** until she calls `use_photo` (request 6). The CMO gets only text. Alon, asked via `ask_teammate`, gets the text question only (0 images, 4.9k system, 7k tools).
7. **Follow-up turn (price only).** The whole turn-1 transcript is carried again: 25,298 message chars, about 26.2k tokens, with the school and two images.
8. **DESIGN_STAGES=0.** Nothing is dropped. School, refs and critique persist to the end (about 25.9k tokens by the last call). This shows that the drop is a design choice of stages, not a necessity.
9. **PROFESSIONAL_GUIDANCE=apply.** Tamar's chat requests are **byte-identical** to the default (the only difference is +890 chars in the concept-team call: K1, K2 and the nine questions). **Tamar receives no doctrine in chat.**

### Reduced pipeline

10. **System.** Tamar's system is 2,768 chars (plan) or 6,035 chars (produce and fix, with layer help). It holds instructions (≤3000), rules (≤800), learnings, VL (≤1500) and memory. **There is no role description and no shared team rules.**
11. **Sizes.** Plan about 1.7k tokens, produce about 5.4k, fix about 4.1k. **No school, no refs** in any designer call. Refs go only to the concept team.
12. **With guidance applied.** Plan gets K1+K2 (+379 chars), produce gets K1+K2+nine questions (+913), fix gets K1+K2 (+384). This is the only place Tamar gets doctrine.
13. **Vision.** She sees the photo at 768 px (6,123 B) in plan and produce. She sees her own render in fix (9,462 B).
14. **Economy (CONCEPT_PHOTO=0).** **All of Tamar's calls have 0 images, and the fix call has no render either.** CONCEPT_PHOTO was meant for the concept team, but `photoForTeam` also feeds Tamar.
15. **Budget caps (scripted cost $0.575 per job).** At $0.60 the fix is skipped and the draft is delivered uncritiqued-after-fix. At $0.45 the job stops after concepts, with no produce.

## M042 observation: fingerprint on a mug, Harsit-like ceramics job

- **Real log, observed** (docs/agents-audit/7d5/D/run02/turn.json, an older code version):
  - Tamar's assess_photo noted "fingerprint marks on the clay: the best asset".
  - The concept team (Alon+Adi) offered concept 1 "טביעת אצבע זה כל הניסיון". This was a **peer's** invention, not training material.
  - Tamar chose concept 2 "כל אחד מכין לשני" and rejected the fingerprint idea ("מאקרו מהצילום הזה יוצא רך ולא מסביר מה עושים יחד").
  - She never called recall_design_knowledge.
- **Code.** The handbook card M042 (methods.json, contains "טביעת אצבע") is reachable only through studio/lab.ts, which no design module imports.
- **Reproduction, observed.**
  - `recallSchool` and `recallRefs` for the Hebrew "טביעת אצבע על ספל" return nothing. Both are pinned in the test.
  - English "fingerprint clay mug" returns one weak design_3d principle and an unrelated ref.
- **Answer.** Tamar can receive a fingerprint idea only if a peer (the concept team) or the photo itself suggests it. The method card is never given to her, and Hebrew retrieval cannot find it.

## Per-request tables (measured)

Material keys:
- desc / instr / rules / shared = the role description, instructions and rules, and the shared team rules
- SCHOOL, REFS = the design school and the research refs
- learn, VL, memory = the seeded markers
- CARD = the job card
- CRITIQUE = the full critique
- K1, K2, Q9 = the guidance layers and the nine questions

#### chat-ceo-delegated

| # | who | call | stage | system ch | tools ch | messages ch | est. tokens | images (bytes) | materials (s=system, t=tools, m=messages) |
|---|---|---|---|---|---|---|---|---|---|
| 0 | ceo | agent_turn | open | 12605 | 26859 | 334 | 15919 | 16776 | shared(s) memory(s) |
| 1 | cmo | agent_turn | open | 5841 | 5571 | 159 | 4628 | - | desc(s) shared(s) memory(s) |
| 2 | designer | agent_turn | open | 5900 | 34388 | 168 | 16182 | - | desc(s) instr(s) rules(s) shared(s) memory(s) layerHelp(t) |
| 3 | designer | agent_turn | open | 5900 | 34388 | 8605 | 19557 | - | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) memory(s) layerHelp(t) |
| 4 | designer | agent_turn | open | 5900 | 34388 | 9072 | 19744 | - | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) layerHelp(t) |
| 5 | designer | agent_turn | open/planning | 5900 | 34388 | 11842 | 20852 | - | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) status(m) delivery(m) layerHelp(t) decisions(m) |
| 6 | designer | agent_turn | open/planning | 5900 | 34388 | 12387 | 21070 | 9537 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) status(m) delivery(m) layerHelp(t) decisions(m) |
| 7 | designer | agent_turn | open/planning | 5900 | 34388 | 13610 | 21559 | 9537 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) status(m) delivery(m) layerHelp(t) decisions(m) |
| 8 | creative | agent_turn | open/planning | 4945 | 7065 | 84 | 4838 | - | shared(s) memory(s) |
| 9 | designer | agent_turn | open/planning | 5900 | 34388 | 13955 | 21697 | 9537 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) status(m) delivery(m) layerHelp(t) decisions(m) |
| 10 | creative+copywriter | concepts | open/planning | 3627 | 0 | 2405 | 2413 | 6123 | REFS(m) learn(s) VL(s) memory(s) delivery(m) |
| 11 | designer | agent_turn | open/planning | 5900 | 34388 | 15742 | 22412 | 9537 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) status(m) delivery(m) layerHelp(t) decisions(m) |
| 12 | designer | agent_turn | open/planning | 5900 | 34388 | 16187 | 22590 | 9537 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) status(m) delivery(m) layerHelp(t) decisions(m) |
| 13 | designer | agent_turn | make/creative | 5900 | 34388 | 2286 | 17030 | - | desc(s) instr(s) rules(s) shared(s) memory(s) delivery(m) layerHelp(t) CARD(m) |
| 14 | critic | critic_blind | fix/critique | 895 | 0 | 299 | 478 | 52227, 5784 |  |
| 15 | critic | critic_judge | fix/critique | 3080 | 0 | 2504 | 2234 | 52227, 17049 |  |
| 16 | designer | agent_turn | fix/fixes | 5900 | 34388 | 2700 | 17195 | - | desc(s) instr(s) rules(s) shared(s) memory(s) delivery(m) layerHelp(t) CARD(m) |
| 17 | critic | critic_blind | fix/critique | 895 | 0 | 299 | 478 | 52260, 5802 |  |
| 18 | critic | critic_judge | fix/critique | 4554 | 0 | 3280 | 3134 | 52260, 52227, 17049 |  |
| 19 | designer | agent_turn | fix/fixes | 5900 | 34388 | 5809 | 18439 | 14118 | desc(s) instr(s) rules(s) shared(s) memory(s) delivery(m) layerHelp(t) CARD(m) tech(m) CRITIQUE(m) |
| 20 | designer | agent_turn | open | 5900 | 34388 | 6492 | 18712 | 14118 | desc(s) instr(s) rules(s) shared(s) memory(s) delivery(m) layerHelp(t) CARD(m) tech(m) CRITIQUE(m) |
| 21 | cmo | agent_turn | open | 5841 | 5571 | 571 | 4793 | - | desc(s) shared(s) memory(s) |
| 22 | ceo | agent_turn | open | 12605 | 26859 | 742 | 16082 | 16776 | shared(s) memory(s) |

#### chat-guidance-apply

| # | who | call | stage | system ch | tools ch | messages ch | est. tokens | images (bytes) | materials (s=system, t=tools, m=messages) |
|---|---|---|---|---|---|---|---|---|---|
| 0 | designer | agent_turn | open | 5796 | 34388 | 334 | 16207 | 16776 | desc(s) instr(s) rules(s) shared(s) memory(s) layerHelp(t) |
| 1 | designer | agent_turn | open | 5796 | 34388 | 8771 | 19582 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) memory(s) layerHelp(t) |
| 2 | designer | agent_turn | open | 5796 | 34388 | 9238 | 19769 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) layerHelp(t) |
| 3 | designer | agent_turn | open/planning | 5796 | 34388 | 12008 | 20877 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) status(m) delivery(m) layerHelp(t) decisions(m) |
| 4 | designer | agent_turn | open/planning | 5796 | 34388 | 12538 | 21089 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) status(m) delivery(m) layerHelp(t) decisions(m) |
| 5 | designer | agent_turn | open/planning | 5796 | 34388 | 13761 | 21578 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) status(m) delivery(m) layerHelp(t) decisions(m) |
| 6 | designer | agent_turn | open/planning | 5796 | 34388 | 15804 | 22395 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) decisions(m) |
| 7 | creative+copywriter | concepts | open/planning | 3627 | 0 | 3295 | 2769 | 6123 | REFS(m) K1(m) K2(m) Q9(m) learn(s) VL(s) memory(s) delivery(m) |
| 8 | designer | agent_turn | open/planning | 5796 | 34388 | 17589 | 23109 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) decisions(m) |
| 9 | designer | agent_turn | open/planning | 5796 | 34388 | 18032 | 23286 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) decisions(m) |
| 10 | designer | agent_turn | make/creative | 5796 | 34388 | 2436 | 17048 | 16776 | desc(s) instr(s) rules(s) shared(s) memory(s) delivery(m) layerHelp(t) CARD(m) |
| 11 | critic | critic_blind | fix/critique | 895 | 0 | 299 | 478 | 52227, 5784 |  |
| 12 | critic | critic_judge | fix/critique | 3080 | 0 | 2516 | 2238 | 52227, 17049 |  |
| 13 | designer | agent_turn | fix/fixes | 5796 | 34388 | 2850 | 17214 | 16776 | desc(s) instr(s) rules(s) shared(s) memory(s) delivery(m) layerHelp(t) CARD(m) |
| 14 | critic | critic_blind | fix/critique | 895 | 0 | 299 | 478 | 52260, 5802 |  |
| 15 | critic | critic_judge | fix/critique | 4554 | 0 | 3292 | 3138 | 52260, 52227, 17049 |  |
| 16 | designer | agent_turn | fix/fixes | 5796 | 34388 | 5959 | 18457 | 16776, 14118 | desc(s) instr(s) rules(s) shared(s) memory(s) delivery(m) layerHelp(t) CARD(m) tech(m) CRITIQUE(m) |
| 17 | designer | agent_turn | open | 5796 | 34388 | 6642 | 18730 | 16776, 14118 | desc(s) instr(s) rules(s) shared(s) memory(s) delivery(m) layerHelp(t) CARD(m) tech(m) CRITIQUE(m) |
| 18 | designer | agent_turn | open | 5796 | 34388 | 25298 | 26193 | 14130, 14118 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) tech(m) CRITIQUE(m) decisions(m) |

#### chat-owner-direct

| # | who | call | stage | system ch | tools ch | messages ch | est. tokens | images (bytes) | materials (s=system, t=tools, m=messages) |
|---|---|---|---|---|---|---|---|---|---|
| 0 | designer | agent_turn | open | 5796 | 34388 | 334 | 16207 | 16776 | desc(s) instr(s) rules(s) shared(s) memory(s) layerHelp(t) |
| 1 | designer | agent_turn | open | 5796 | 34388 | 8771 | 19582 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) memory(s) layerHelp(t) |
| 2 | designer | agent_turn | open | 5796 | 34388 | 9238 | 19769 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) layerHelp(t) |
| 3 | designer | agent_turn | open/planning | 5796 | 34388 | 12008 | 20877 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) status(m) delivery(m) layerHelp(t) decisions(m) |
| 4 | designer | agent_turn | open/planning | 5796 | 34388 | 12538 | 21089 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) status(m) delivery(m) layerHelp(t) decisions(m) |
| 5 | designer | agent_turn | open/planning | 5796 | 34388 | 13761 | 21578 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) status(m) delivery(m) layerHelp(t) decisions(m) |
| 6 | designer | agent_turn | open/planning | 5796 | 34388 | 15804 | 22395 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) decisions(m) |
| 7 | creative+copywriter | concepts | open/planning | 3627 | 0 | 2405 | 2413 | 6123 | REFS(m) learn(s) VL(s) memory(s) delivery(m) |
| 8 | designer | agent_turn | open/planning | 5796 | 34388 | 17589 | 23109 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) decisions(m) |
| 9 | designer | agent_turn | open/planning | 5796 | 34388 | 18032 | 23286 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) decisions(m) |
| 10 | designer | agent_turn | make/creative | 5796 | 34388 | 2436 | 17048 | 16776 | desc(s) instr(s) rules(s) shared(s) memory(s) delivery(m) layerHelp(t) CARD(m) |
| 11 | critic | critic_blind | fix/critique | 895 | 0 | 299 | 478 | 52227, 5784 |  |
| 12 | critic | critic_judge | fix/critique | 3080 | 0 | 2516 | 2238 | 52227, 17049 |  |
| 13 | designer | agent_turn | fix/fixes | 5796 | 34388 | 2850 | 17214 | 16776 | desc(s) instr(s) rules(s) shared(s) memory(s) delivery(m) layerHelp(t) CARD(m) |
| 14 | critic | critic_blind | fix/critique | 895 | 0 | 299 | 478 | 52260, 5802 |  |
| 15 | critic | critic_judge | fix/critique | 4554 | 0 | 3292 | 3138 | 52227, 52260, 17049 |  |
| 16 | designer | agent_turn | fix/fixes | 5796 | 34388 | 5959 | 18457 | 16776, 14118 | desc(s) instr(s) rules(s) shared(s) memory(s) delivery(m) layerHelp(t) CARD(m) tech(m) CRITIQUE(m) |
| 17 | designer | agent_turn | open | 5796 | 34388 | 6642 | 18730 | 16776, 14118 | desc(s) instr(s) rules(s) shared(s) memory(s) delivery(m) layerHelp(t) CARD(m) tech(m) CRITIQUE(m) |
| 18 | designer | agent_turn | open | 5796 | 34388 | 25298 | 26193 | 14130, 14118 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) tech(m) CRITIQUE(m) decisions(m) |

#### chat-stages-off

| # | who | call | stage | system ch | tools ch | messages ch | est. tokens | images (bytes) | materials (s=system, t=tools, m=messages) |
|---|---|---|---|---|---|---|---|---|---|
| 0 | designer | agent_turn | open | 5796 | 34388 | 334 | 16207 | 16776 | desc(s) instr(s) rules(s) shared(s) memory(s) layerHelp(t) |
| 1 | designer | agent_turn | open | 5796 | 34388 | 8771 | 19582 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) memory(s) layerHelp(t) |
| 2 | designer | agent_turn | open | 5796 | 34388 | 9238 | 19769 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) layerHelp(t) |
| 3 | designer | agent_turn | open/planning | 5796 | 34388 | 12008 | 20877 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) status(m) delivery(m) layerHelp(t) decisions(m) |
| 4 | designer | agent_turn | open/planning | 5796 | 34388 | 12538 | 21089 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) status(m) delivery(m) layerHelp(t) decisions(m) |
| 5 | designer | agent_turn | open/planning | 5796 | 34388 | 13761 | 21578 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) status(m) delivery(m) layerHelp(t) decisions(m) |
| 6 | designer | agent_turn | open/planning | 5796 | 34388 | 15804 | 22395 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) decisions(m) |
| 7 | creative+copywriter | concepts | open/planning | 3627 | 0 | 2405 | 2413 | 6123 | REFS(m) learn(s) VL(s) memory(s) delivery(m) |
| 8 | designer | agent_turn | open/planning | 5796 | 34388 | 17589 | 23109 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) decisions(m) |
| 9 | designer | agent_turn | open/planning | 5796 | 34388 | 18032 | 23286 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) decisions(m) |
| 10 | designer | agent_turn | make/creative | 5796 | 34388 | 18503 | 23475 | 16776 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) decisions(m) |
| 11 | critic | critic_blind | fix/critique | 895 | 0 | 299 | 478 | 52227, 5784 |  |
| 12 | critic | critic_judge | fix/critique | 3080 | 0 | 2516 | 2238 | 52227, 17049 |  |
| 13 | designer | agent_turn | fix/fixes | 5796 | 34388 | 21419 | 24641 | 16776, 14130 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) tech(m) CRITIQUE(m) decisions(m) |
| 14 | critic | critic_blind | fix/critique | 895 | 0 | 299 | 478 | 52260, 5802 |  |
| 15 | critic | critic_judge | fix/critique | 4554 | 0 | 3292 | 3138 | 52227, 52260, 17049 |  |
| 16 | designer | agent_turn | fix/fixes | 5796 | 34388 | 24528 | 25885 | 16776, 14130, 14118 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) tech(m) CRITIQUE(m) decisions(m) |
| 17 | designer | agent_turn | open | 5796 | 34388 | 25211 | 26158 | 16776, 14130, 14118 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) tech(m) CRITIQUE(m) decisions(m) |
| 18 | designer | agent_turn | open | 5796 | 34388 | 25298 | 26193 | 14130, 14118 | desc(s) instr(s) rules(s) shared(s) SCHOOL(m) REFS(m) learn(m) VL(m) memory(s) toolbox(m) status(m) delivery(m) layerHelp(t) tech(m) CRITIQUE(m) decisions(m) |

#### pipeline-cap-045

| # | who | call | stage | system ch | tools ch | messages ch | est. tokens | images (bytes) | materials (s=system, t=tools, m=messages) |
|---|---|---|---|---|---|---|---|---|---|
| 0 | designer | plan | open | 2768 | 0 | 1488 | 1702 | 6123 | instr(s) rules(s) learn(s) VL(s) memory(s) delivery(m) |
| 1 | creative+copywriter | concepts | open/planning | 3627 | 0 | 1680 | 2123 | 6123 | REFS(m) learn(s) VL(s) memory(s) delivery(m) |

#### pipeline-cap-060

| # | who | call | stage | system ch | tools ch | messages ch | est. tokens | images (bytes) | materials (s=system, t=tools, m=messages) |
|---|---|---|---|---|---|---|---|---|---|
| 0 | designer | plan | open | 2768 | 0 | 1488 | 1702 | 6123 | instr(s) rules(s) learn(s) VL(s) memory(s) delivery(m) |
| 1 | creative+copywriter | concepts | open/planning | 3627 | 0 | 1680 | 2123 | 6123 | REFS(m) learn(s) VL(s) memory(s) delivery(m) |
| 2 | designer | produce | open/planning | 6035 | 0 | 7480 | 5406 | 6123 | instr(s) rules(s) learn(s) VL(s) memory(s) delivery(m) layerHelp(s) |
| 3 | critic | critic_blind | fix/critique | 895 | 0 | 299 | 478 | 53526, 5919 |  |
| 4 | critic | critic_judge | fix/critique | 3080 | 0 | 2566 | 2258 | 53526, 17049 |  |

#### pipeline-economy

| # | who | call | stage | system ch | tools ch | messages ch | est. tokens | images (bytes) | materials (s=system, t=tools, m=messages) |
|---|---|---|---|---|---|---|---|---|---|
| 0 | designer | plan | open | 2768 | 0 | 1429 | 1679 | - | instr(s) rules(s) learn(s) VL(s) memory(s) delivery(m) |
| 1 | creative+copywriter | concepts | open/planning | 3627 | 0 | 1441 | 2027 | - | REFS(m) learn(s) VL(s) memory(s) delivery(m) |
| 2 | designer | produce | open/planning | 6035 | 0 | 7344 | 5352 | - | instr(s) rules(s) learn(s) VL(s) memory(s) delivery(m) layerHelp(s) |
| 3 | critic | critic_blind | fix/critique | 895 | 0 | 299 | 478 | 53526, 5919 |  |
| 4 | critic | critic_judge | fix/critique | 3080 | 0 | 2566 | 2258 | 53526, 17049 |  |
| 5 | designer | fix | fix/fixes | 6035 | 0 | 4112 | 4059 | - | instr(s) rules(s) learn(s) VL(s) memory(s) layerHelp(s) tech(m) CRITIQUE(m) |
| 6 | critic | critic_blind | fix/critique | 895 | 0 | 299 | 478 | 53556, 5928 |  |
| 7 | critic | critic_judge | fix/critique | 4554 | 0 | 3370 | 3170 | 53556, 53526, 17049 |  |

#### pipeline-guidance-apply

| # | who | call | stage | system ch | tools ch | messages ch | est. tokens | images (bytes) | materials (s=system, t=tools, m=messages) |
|---|---|---|---|---|---|---|---|---|---|
| 0 | designer | plan | open | 2768 | 0 | 1867 | 1854 | 6123 | instr(s) rules(s) K1(m) K2(m) learn(s) VL(s) memory(s) delivery(m) |
| 1 | creative+copywriter | concepts | open/planning | 3627 | 0 | 2570 | 2479 | 6123 | REFS(m) K1(m) K2(m) Q9(m) learn(s) VL(s) memory(s) delivery(m) |
| 2 | designer | produce | open/planning | 6035 | 0 | 8393 | 5771 | 6123 | instr(s) rules(s) K1(m) K2(m) Q9(m) learn(s) VL(s) memory(s) delivery(m) layerHelp(s) |
| 3 | critic | critic_blind | fix/critique | 895 | 0 | 299 | 478 | 53526, 5919 |  |
| 4 | critic | critic_judge | fix/critique | 3080 | 0 | 2566 | 2258 | 53526, 17049 |  |
| 5 | designer | fix | fix/fixes | 6035 | 0 | 4684 | 4288 | 9462 | instr(s) rules(s) K1(m) K2(m) learn(s) VL(s) memory(s) layerHelp(s) tech(m) CRITIQUE(m) |
| 6 | critic | critic_blind | fix/critique | 895 | 0 | 299 | 478 | 53556, 5928 |  |
| 7 | critic | critic_judge | fix/critique | 4554 | 0 | 3370 | 3170 | 53526, 53556, 17049 |  |

#### pipeline-off

| # | who | call | stage | system ch | tools ch | messages ch | est. tokens | images (bytes) | materials (s=system, t=tools, m=messages) |
|---|---|---|---|---|---|---|---|---|---|
| 0 | designer | plan | open | 2768 | 0 | 1488 | 1702 | 6123 | instr(s) rules(s) learn(s) VL(s) memory(s) delivery(m) |
| 1 | creative+copywriter | concepts | open/planning | 3627 | 0 | 1680 | 2123 | 6123 | REFS(m) learn(s) VL(s) memory(s) delivery(m) |
| 2 | designer | produce | open/planning | 6035 | 0 | 7480 | 5406 | 6123 | instr(s) rules(s) learn(s) VL(s) memory(s) delivery(m) layerHelp(s) |
| 3 | critic | critic_blind | fix/critique | 895 | 0 | 299 | 478 | 53526, 5919 |  |
| 4 | critic | critic_judge | fix/critique | 3080 | 0 | 2566 | 2258 | 53526, 17049 |  |
| 5 | designer | fix | fix/fixes | 6035 | 0 | 4300 | 4134 | 9462 | instr(s) rules(s) learn(s) VL(s) memory(s) layerHelp(s) tech(m) CRITIQUE(m) |
| 6 | critic | critic_blind | fix/critique | 895 | 0 | 299 | 478 | 53556, 5928 |  |
| 7 | critic | critic_judge | fix/critique | 4554 | 0 | 3370 | 3170 | 53526, 53556, 17049 |  |

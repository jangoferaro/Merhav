# T16 review ledger: every G-id of the Italian review

One row per G-id (99). `action`: accepted / partly / rejected / deferred (owned by another team) / verified / no change. Every partial or rejected item has its reason. Same data: `review-ledger.json`.

Totals (99 comments): {'no change': 20, 'partly': 20, 'rejected': 1, 'deferred': 21, 'verified + gap reported': 1, 'accepted': 36}. Of the 43 revision proposals: {'partly': 19, 'rejected': 1, 'deferred': 1, 'accepted': 22}.

| G-id | reviewer | proposal | action | both markets | file | reason |
|---|---|---|---|---|---|---|
| G005 | ok |  | no change |  |  | Verdict ok. |
| G006 | da riscrivere | yes | partly | he+it | upgrades/releases.ts | Designer method v3 (catalog version added to the T12 release; he+it). Taken: new ad vs adaptation, concept team in one call (ask_concept_team, choose_direction / reject_concepts), adaptation keeps the approved idea, critique_design only when no critique came back with the render, fix with revise_layers, paid picture only after approval of that picture and its cost. Not taken: the hard-coded "Luca e Noemi" (the stored text cannot follow a rename; peers are named by role, the tool texts resolve the business's own names, peers.ts); "Usa propose_directions per le tue proposte quando il percorso lo prevede" (vague: replaced by the exact adaptation / write_own rule); the closing paragraph on unknown/prices/approval kept short (the shared rules already carry "no send without approval"). Every named tool checked against the designer's owner-chat tool list (test). Length kept under the reduced-path cap (2430 of 3000 chars). |
| G007 | da correggere | yes | rejected |  |  | "cervello aziendale" is the product's own name for the knowledge base, used across the Italian UI (shared/i18n/it.ts: "Cerca nel cervello aziendale", "Documenti nel cervello aziendale"); the sentence is a team-wide shared rule (shared/team/it.ts:54) that reaches every Italian agent, and the other roles are frozen. The source hierarchy point is already in the sentence (profile, then knowledge). |
| G010 | (note) |  | no change |  |  | Note only: owner gets tu; the customer register rule (G011) is separate. Nothing to fix. |
| G011 | (note) |  | deferred (T19) |  |  | shared/locale.ts language rule is team T19's. Recorded for T19: "say the team will confirm" should not promise a follow-up that is not registered (the shared rule "Non dire che avviserai ... se non registri davvero" already exists in the team rules). |
| G012 | (note) |  | deferred (T15) |  |  | Preference vs verified fact (price per couple vs 45 € per hour) is the hand-off / preference work of T15 (owner item 4). Not changed here. |
| G014 | da riscrivere |  | partly | he+it | upgrades/releases.ts | The switch-off reduced path sends the stored method as stored. It changes only through designer v3 (new businesses, or existing ones through the release), never through the experiment switch: with TAMAR_GUIDANCE off nothing else changes (test). |
| G015 | da correggere | yes | partly | he+it | upgrades/releases.ts | Substance taken: the paid picture needs approval of that specific picture and its cost; put in the v3 method (make_ai_image already requires the approved request id and the same spec). The rules field itself is not rewritten: the current Italian is correct, and a rules change would open a conflict for every owner who added a rule of their own. "IA" not used: the product's adopted Italian term is "AI" (i18n). |
| G018 | (note) |  | no change |  |  | Font family identifiers (Noto Serif Hebrew) are valid names, not Hebrew text. Accented capitals: the Italian font list states every family carries the Latin set with accented capitals (T9). |
| G019 | da riscrivere | yes | partly | he+it | upgrades/releases.ts | Rejected as a separate text for the guided path: it would replace the owner's own instructions there. Instead v3 is written so the code that removes tool names on the reduced path (advise.ts structuredSystem) leaves readable sentences (every name after con/עם or in "(o ...)"); tested in he and it: no tool name, no dangling word. The STRUCTURED_NOTE already separates "seen" from "measured". |
| G045 | (note) |  | no change |  |  | Note only; font names are valid identifiers. |
| G062 | (note) |  | no change |  |  | As G018. |
| G083 | (note) |  | verified + gap reported |  |  | The tool text already resolves the names from the installed team (peers.ts). Verified: in the owner chat every tool of both paths is offered at every stage; the code (adJob.conceptStep) and the tool texts say no concept step for an adaptation, but the code still ALLOWS ask_concept_team on an adapt job before a direction exists; and the reduced pipeline (pipeline.ts step 2) calls the concept team for every job, including kind=adapt (one paid model call on a price-only change). Not changed: an adapt branch in the reduced pipeline needs its own direction step (and pipeline.ts is in the studio freeze); left for the owner. |
| G111 | ok |  | no change |  |  | ok. |
| G143 | (note) |  | deferred (T15) |  |  | Preference reaching the creative stage: T15. |
| G146 | (note) |  | deferred (T15) |  |  | Preference must not override a verified fact at fix: T15. |
| G149 | (note) |  | deferred (T18) |  |  | Ready vs publishable and one critique per version: T18. The v3 method now says to use the critique that came with the render and ask critique_design only when none came (instruction wording only). |
| G150 | (note) |  | deferred (T18) |  |  | T18. |
| G151 | (note) |  | deferred (T18) |  |  | T18 (English tool result, no Italian wording to fix). |
| G152 | (note) |  | deferred (T18) |  |  | T18. |
| G155 | (note) |  | deferred (T18) |  |  | Dollar cost in an internal tool result (finish_ad_job): admin-only rule (7D.16-M4) already keeps it out of the owner message (T9); chat final answer check is T18/T15. |
| G157 | ok |  | no change |  |  | ok. |
| G160 | ok |  | no change |  |  | ok. |
| G171 | da correggere |  | accepted |  | scripts/tamar/capture.mts | Capture data only: the Italian capture now uses an Italian placeholder ("Prova") in the reduced-path scripted produce step too (the chat path already did). Hebrew capture unchanged; the frozen scripted8.ts untouched. |
| G176 | da correggere | yes | deferred (Prime Brains / owner) |  |  | Accepted in substance ("Consigli di stile" is weaker than the Hebrew "הנחיות ניסוח בלבד"), but the Prime Brains preamble is shared by every Italian agent (frontdesk, seo, ...) behind PROFESSIONAL_GUIDANCE, its source is sha-pinned and its doctrine version is fingerprinted; the other roles are frozen by RULES. Proposed wording for the Prime Brains owner: "Solo indicazioni di formulazione." |
| G177 | da correggere |  | deferred (Prime Brains / owner) |  |  | As G176 (one preamble per source; a separate image preamble would be a doctrine change). |
| G178 | ok |  | no change |  |  | ok. |
| G179 | da correggere |  | deferred (Prime Brains / owner) |  |  | As G176. |
| G180 | da correggere |  | accepted |  | profession/design/locales/it.ts | Assembled: fixed at the source (G233 heading, G211 card); regenerated. |
| G181 | da correggere |  | accepted |  | profession/design/locales/it.ts | Assembled: fixed at the source (G234 heading). English school units stay internal material. |
| G182 | da correggere |  | accepted |  | profession/design/locales/it.ts | Assembled: G233, G214. |
| G183 | da correggere |  | accepted |  | profession/design/locales/it.ts | Assembled: G234. |
| G186 | da correggere |  | accepted |  | profession/design/locales/it.ts | Assembled: G233, G216, G218. |
| G187 | da correggere |  | accepted |  | profession/design/locales/it.ts | Assembled: G234. |
| G188 | da correggere |  | accepted |  | profession/design/locales/it.ts | Result of G235, fixed at the source. |
| G189 | (note) |  | accepted |  | docs/agents-audit/tamar/T16/giada-review/annotations.json | Annotation updated (the old Bona Nova note no longer matches); font names untouched. |
| G197 | da correggere |  | accepted |  | profession/design/locales/it.ts | Assembled: G234. |
| G198 | (note) |  | deferred (T18) |  |  | Look-before-critique order: T18 (English text; no Italian wording). |
| G199 | (note) |  | deferred (T18) |  |  | T18. |
| G201 | (note) |  | deferred (T18) |  |  | T18. |
| G203 | da correggere |  | accepted |  | profession/design/locales/it.ts | Assembled: G234. |
| G207 | (note) |  | deferred (T18) |  |  | T18. |
| G208 | da correggere |  | deferred (Prime Brains / owner) |  |  | As G176. |
| G209 | da correggere |  | accepted |  | profession/design/locales/it.ts | Assembled: G233, G218. |
| G210 | ok |  | no change |  |  | ok. Firing coverage of all 23 cards: T17. |
| G211 | da correggere | yes | partly |  | profession/design/locales/it.ts | "gesto" replaced by "l'unica azione che chiede al pubblico"; but the subject stays the business ("che cosa offre l'attività, a chi si rivolge"), not "offri" (the designer does not offer). |
| G212 | da correggere | yes | accepted |  | profession/design/locales/it.ts | As proposed. |
| G213 | da riscrivere | yes | partly |  | profession/design/locales/it.ts | Taken, keeping the original condition "only if a paid generated picture alone can carry the idea" (the proposal's "se serve" is weaker). |
| G214 | da correggere | yes | accepted |  | profession/design/locales/it.ts | As proposed. |
| G215 | da correggere | yes | accepted |  | profession/design/locales/it.ts | As proposed. |
| G216 | da riscrivere | yes | partly | he+it | profession/design/locales/it.ts, profession/design/locales/he.ts | Taken; the trigger is a measurement (inspectPhoto), so "La misurazione ha rilevato"; "neither reconstruct nor mask the missing detail" kept. Core point (do not reconstruct a missing product detail) added to Hebrew. |
| G217 | da correggere | yes | partly | he+it | profession/design/locales/it.ts, profession/design/locales/he.ts | Taken (caption only if the brief allows; mandatory prices and conditions stay legible); "Non rimpicciolire" kept; when not possible, say it in the rationale (the reviewer's channel-limit point). Core: Hebrew too. |
| G218 | da riscrivere | yes | partly | he+it | profession/design/locales/it.ts, profession/design/locales/he.ts | Checkable intervention ("riduci gli elementi che gli fanno concorrenza") taken; the opening "Il prezzo è un fatto, non un ornamento" kept. Core: Hebrew "החלישי את האלמנטים שמתחרים בו". |
| G219 | da correggere | yes | accepted |  | profession/design/locales/it.ts | As proposed. |
| G220 | da correggere | yes | accepted |  | profession/design/locales/it.ts | As proposed. |
| G221 | da riscrivere | yes | partly | he+it | profession/design/locales/it.ts, profession/design/locales/he.ts | Essential conditions in the safe zone, reposition text near the edge, only optional details to the caption: taken (core, Hebrew too). Not taken: "verifica quali aree sono coperte" (she cannot verify a channel's UI; the fact that it covers top and bottom stays). "Quando il canale lo consente" dropped as untestable. |
| G222 | da riscrivere | yes | partly | he+it | profession/design/locales/it.ts, profession/design/locales/he.ts | The factual correction is core (the signal is "first piece critiqued in the system", not "audience does not know the business"): both markets. "rubare la scena" taken; size/place/contrast kept. |
| G223 | ok |  | no change |  |  | ok. |
| G224 | da correggere | yes | accepted |  | profession/design/locales/it.ts | As proposed. Hebrew already says "propose, do not infer from one job". |
| G225 | da correggere | yes | accepted |  | profession/design/locales/it.ts | As proposed ("punto focale"; the structured field is unchanged). Hebrew "מוקד" is unambiguous. |
| G226 | da correggere | yes | accepted | he+it | profession/design/locales/it.ts, profession/design/locales/he.ts | As proposed; core (a second material defect stays blocking: re-check every requirement): Hebrew too. |
| G227 | da correggere | yes | partly | he+it | profession/design/locales/it.ts, profession/design/locales/he.ts | Taken; "non rimpicciolirlo" kept; "se previsto" dropped. Core (never move mandatory information to the caption to pass the check): Hebrew too. |
| G228 | ok |  | no change |  |  | ok. |
| G229 | ok |  | no change |  |  | ok. |
| G230 | da riscrivere | yes | accepted |  | profession/design/locales/it.ts | As proposed (small: "la gerarchia prevista"). Hebrew "מוקד" is focal point, no ambiguity: unchanged. |
| G231 | da correggere | yes | accepted |  | profession/design/locales/it.ts | As proposed. Hebrew already reserves handwriting/decorative type for a short emotional line. |
| G232 | da riscrivere | yes | partly | he+it | profession/design/locales/it.ts, profession/design/locales/he.ts | Preferred version and readiness are two decisions; no other blocker omitted; preference is not the owner's approval: taken, core, Hebrew too. Card text only: the ready/publishable LOGIC is T18's. "Battere una versione debole non è un'approvazione" kept. |
| G233 | da correggere | yes | partly |  | profession/design/locales/it.ts | Rewritten, keeping "not a template to copy" and the precedence of facts, permissions and checks; ends with ":" like every heading (the separator stays in the component). |
| G234 | da correggere | yes | accepted |  | profession/design/locales/it.ts | "Riferimenti di design ... principi per valutare le tue scelte, non uno stile da copiare". |
| G235 | da riscrivere | yes | partly |  | profession/design/locales/it.ts | Taken: CTA position by hierarchy and safe zone, keep verified amount/currency/unit, respect proper names and brand spellings, shorten keeping facts. Changed: the euro format is a convention for the designer's own setting but the business's data wins ("esattamente come nei dati"), and the non-breaking space applies only when € follows the amount. |
| G236 | (note) |  | accepted |  | docs/agents-audit/tamar/T16/giada-review/annotations.json | As G189. |
| G249 | (note) |  | no change |  |  | Internal logic pair, not sent; the Italian card is G231. |
| G259 | (note) |  | deferred (T17) |  |  | Retrieval parity (workbook, stems): T17. The pack's note is regenerated from code. |
| G260 | (note) |  | deferred (T17) |  |  | Reference relevance: T17. |
| G261 | (note) |  | deferred (T17) |  |  | T17. |
| G262 | (note) |  | deferred (T17) |  |  | T17. |
| G263 | da correggere | yes | partly |  | modules/design/ownerMessage.ts | Kept impersonal (T9: whoever speaks; may be the CEO): "Per ora in questo lavoro non c'è ancora nessun annuncio." Merge with T18: T16 kept ("lavoro", impersonal per T9; T18 had "non ho creato ... progetto"), with the typographic apostrophe; "ready": T18 kept (typographic apostrophe). |
| G264 | ok |  | no change |  |  | ok; G151/G152 are T18. |
| G265 | da correggere | yes | accepted |  | modules/design/ownerMessage.ts | As proposed. |
| G266 | da correggere | yes | accepted |  | modules/design/ownerMessage.ts | As proposed. |
| G267 | da riscrivere | yes | accepted |  | modules/design/ownerMessage.ts | As proposed; readabilityLine joins the items with Italian quotes and "e" before the last; the empty list already uses a separate line (blocked). Hebrew line byte-identical. Merge with T18: T18's quote() kept (same output plus a non-breaking space before €, G281); the Hebrew readability line is T18's, byte-identical after the merge. |
| G268 | da correggere | yes | accepted |  | modules/design/ownerMessage.ts | As proposed. |
| G269 | da correggere | yes | accepted |  | modules/design/ownerMessage.ts | As proposed; n=0 never shown (the line needs topFixes.length). |
| G270 | ok |  | no change |  |  | ok; the label is already omitted when the note is empty. |
| G271 | da riscrivere | yes | partly | he+it | modules/design/ownerMessage.ts | Accuracy taken in both markets (the budget stops when the money left cannot pay the next step). "in pausa" not taken: the job is closed by the system, not paused. "Saved" kept: every render is saved as a draft piece when made. Merge with T18: T16 wording kept for the reason (he+it; T18 had "paused", which the records do not show); T18's condition kept: "saved" is its own line, said only when a piece exists (wording T16's). |
| G272 | da riscrivere | yes | partly | he+it | modules/design/ownerMessage.ts | "Non sono riuscita" not taken (gendered first person; T9 keeps it impersonal). The resume promise now only when the job is really still open (nothing made, 7D.8); a closed job gets no "continue". Both markets (Hebrew open-job line is the shipped one). Merge with T18: T16 wording kept (he+it); "you can ask to continue" is a separate line only while the job is still open (7D.8, nothing made); T18's "saved only with a piece" kept. |
| G273 | ok |  | no change |  |  | ok; the available actions after a blocked/uncritiqued piece are T18's. |
| G274 | ok |  | no change |  |  | ok. |
| G275 | da correggere | yes | accepted | he+it | modules/design/ownerMessage.ts | As proposed ("selezionata", not "la migliore"); both markets. Merge with T18: T16 wording kept (he+it). |
| G276 | da riscrivere | yes | accepted | he+it | modules/design/ownerMessage.ts | Comparison did not confirm an improvement; both markets. Merge with T18: T16 wording kept (he+it); tookFix: he T18 kept ("the comparison showed an improvement", records-based), it T16 kept ("quindi", parallel to keptOriginal). |
| G277 | da correggere | yes | accepted |  | modules/design/ownerMessage.ts | As proposed. Merge with T18: Hebrew ideaFails T18 kept (parallels the Italian); Italian identical in both. |
| G278 | da correggere | yes | accepted |  | modules/design/ownerMessage.ts | As proposed. |
| G279 | da riscrivere | yes | partly |  | modules/design/ownerMessage.ts | Infinitives taken (they follow "Ti consiglio di"). ai_edit: not "ritoccare la foto" (fixTypes.ts: "a paid AI picture or edit, never the product itself"): "aggiungere o modificare un'immagine con l'AI, senza toccare il prodotto". "gruppo creativo" -> "team creativo" (product term). "AI" kept (product term). Merge with T18: T16 kept ("team creativo", ai_edit "senza toccare il prodotto"; T18 had "gruppo creativo", "ritoccare la foto con l'IA"). |
| G280 | da correggere | yes | accepted |  | modules/design/ownerMessage.ts | As proposed; the line is already omitted for "none". |
| G281 | da correggere | yes | accepted |  | modules/design/ownerMessage.ts | Derived from G267; rendered example regenerated. Merge with T18: T18's quote() kept (adds the non-breaking space before €). |
| G282 | da correggere | yes | partly |  | modules/design/pipeline.ts | Short form taken; "AI" kept (product term), "creare" (the owner asked for a created picture; ai_edit is a separate case). |
| G283 | ok |  | no change |  |  | ok. |
| G284 | ok |  | no change |  |  | ok. |
| G285 | da correggere |  | accepted |  | scripts/tamar/capture.mts | Capture data: the scripted critic's note is Italian in the Italian capture; first line regenerated from G277. |

## Merge with T18 (owner-message lines reworded by both)

T18 owns the readiness logic (not-publishable overrides ready, the three owner states, critique ids): kept intact. One final wording per line:

- G263: Merge with T18: T16 kept ("lavoro", impersonal per T9; T18 had "non ho creato ... progetto"), with the typographic apostrophe; "ready": T18 kept (typographic apostrophe).
- G267: Merge with T18: T18's quote() kept (same output plus a non-breaking space before €, G281); the Hebrew readability line is T18's, byte-identical after the merge.
- G271: Merge with T18: T16 wording kept for the reason (he+it; T18 had "paused", which the records do not show); T18's condition kept: "saved" is its own line, said only when a piece exists (wording T16's).
- G272: Merge with T18: T16 wording kept (he+it); "you can ask to continue" is a separate line only while the job is still open (7D.8, nothing made); T18's "saved only with a piece" kept.
- G275: Merge with T18: T16 wording kept (he+it).
- G276: Merge with T18: T16 wording kept (he+it); tookFix: he T18 kept ("the comparison showed an improvement", records-based), it T16 kept ("quindi", parallel to keptOriginal).
- G277: Merge with T18: Hebrew ideaFails T18 kept (parallels the Italian); Italian identical in both.
- G279: Merge with T18: T16 kept ("team creativo", ai_edit "senza toccare il prodotto"; T18 had "gruppo creativo", "ritoccare la foto con l'IA").
- G281: Merge with T18: T18's quote() kept (adds the non-breaking space before €).

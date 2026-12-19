# Giada: suspected problems found while building the review pack

Nothing in the product was changed. These are suspicions for the owner and the external reviewer to confirm.
Item ids (G###) refer to `review.html` / `items.json`. Labels: **[M]** measured, **[O]** observed in captured
requests or code, **[E]** estimated.

| # | Severity | Problem | Where | Reaches Giada | Switch |
|---|---|---|---|---|---|
| I-1 | high | Hebrew-only school units are retrieved for an Italian business | `server/modules/design/school.ts` `recallSchool` (no locale filter on domains); units in `school/domains-01-16.json:449`, `:1039` | owner chat recall result; recall digest in the make and fix cards | always (recall); digest apply only |
| I-2 | high | Her team is named "Alon and Adi" (the Hebrew team); her Italian team is Luca and Noemi | `server/modules/design/adTools.ts:23, :78, :84, :115, :121`; `pipeline.ts:192` | tool descriptions, tool results, the reduced plan prompt | always |
| I-3 | medium | The Italian font list is Hebrew-oriented and one note is cut | `server/profession/design/locales/it.ts:76-79` | make card, reduced produce | apply only |
| I-4 | medium | Shared tool and status texts assume Hebrew | `visualTools.ts:212`, `tools.ts:365`, `toolbox.ts:26`, `school/domains-17-32.json:1401` | tool descriptions, studio status, a school unit | always / apply |
| I-5 | medium | Owner message in the masculine ("Mi sono fermato") | `server/modules/design/ownerMessage.ts:66-67` | owner's closing message after a budget stop or a failed step | always |
| I-6 | medium | Cost shown to an Italian owner in US dollars with a decimal point ("$0.58") | `ownerMessage.ts:68` | owner's closing message | always |
| I-7 | low | Readability draft line is singular before a list; straight quotes | `ownerMessage.ts:62, :81` | owner's closing message when text fails the gate | always |
| I-8 | low | "Consigli di stile" for the doctrine preamble can be read as visual style advice | `server/guidance/sources/prime-brains-v1.json` preamble.it | doctrine lines | PROFESSIONAL_GUIDANCE=apply only |
| I-9 | low | School units under an Italian heading carry English domain titles (recall shows Italian titles) | `server/profession/design/school.ts:59, :62` | stage units in every apply request | apply only |
| I-10 | low | Hebrew grammar rules (with Hebrew words) in her system prompt | `shared/locale.ts:61` | every chat turn | always |
| I-11 | low | Wording nits in the Italian cards | `locales/it.ts` | the cards | apply only |
| I-12 | low | A core judgement pair is worded for Hebrew | `server/profession/design/judgment.ts:30` (P13) | not sent (logic only) | n/a |
| I-13 | low | Italian instructions edited by code read slightly awkwardly | `server/profession/design/advise.ts:73-81` on `shared/team/it.ts:175` | reduced / economy system | apply only |
| I-14 | info | The Italian cards are a parallel of the Hebrew cards | `locales/it.ts` vs `locales/he.ts` | the cards | apply only |
| I-15 | info | Italian has no local cards, no local signals, no Italian handbook, no stems | `locales/it.ts` header | retrieval | n/a |

## Details

**I-1. Hebrew-only school units retrieved for Italian (high).** [M] For the captured query "officina biciclette
tagliando prezzo" recall returned six school hits, two of them Hebrew-only: "Tipografia ebraica: Bidi isolation for
numbers, prices, phones and Latin" (tells her to *set the document dir=rtl and lang=he*, with Israeli phone numbers
and ₪) and "Failure: Broken price bidi" (G103, G107). The same happens for "gerarchia prezzo offerta tipografia"
(G260) and "leggibilità testo piccolo contrasto feed" (G262; the latter also cites Israel's accessibility rules,
`domains-17-32.json:1739`). With the switch on, the recall digest carries the Hebrew unit into the make and fix cards
(G194). Risk: an Italian piece set right-to-left or with Hebrew conventions. [O] `recallSchool(query, k, locale)`
uses the locale only for the domain title; it does not exclude `hebrew_typography` or Hebrew-only failures for `it`.
A fix belongs in retrieval (a market filter), not in wording.

**I-2. "Alon and Adi" (high).** [O] The ask_concept_team, start_ad_job (kind), reject_concepts descriptions, the
assess_photo result ("Next: the concept step: ask_concept_team (Alon finds the insight...)"), the concepts result
("Concepts from Alon and Adi saved") and the reduced plan prompt ("the question you put to Alon (the idea) and Adi")
all reach Giada in both switch states and both paths (G079, G083, G089, G116, G141, G159, G162, G163). Her own Italian
instructions say "Idea e messaggio arrivano da Luca (creatività), i testi da Noemi (copywriting)". Risk: she names
the wrong colleagues to the owner, or asks a teammate who does not exist. **Coupling to note before any change:**
`server/profession/design/chat.ts:47` recognises the concepts result by the literal text "Concepts from Alon and Adi
saved"; renaming the text without that regex would silently switch off the choose-stage note.

**I-3. Font list for Italian (medium).** [O] `IT.fontsText()` lists the 19 Hebrew families first (Heebo, Rubik,
Assistant, IBM Plex Sans Hebrew, Noto Sans Hebrew...), then the Latin display faces, and removes the word "Hebrew"
from the notes with a regex, which leaves "Bona Nova (Polish-tradition serif with)" (G189, G236). The text is
English. [M] The claim "all carry the full Latin set with accented capitals" holds at subset level: every installed
package ships a `latin` subset (Alef and Gveret Levin without `latin-ext`), and the basic Latin subset covers À-ÿ.
A professional review question: is this the list an Italian art director would want first (Latin families first,
grouped by use)?

**I-4. Hebrew assumptions in shared texts (medium).** [O] compose_layers promises a check of "Hebrew direction and
bidi of prices and times" (G062); render_still lists every family with "(Hebrew)" (G045); the studio status says
"Typography (Hebrew + Latin...)... Missing: licensed commercial Hebrew display faces" (G118); the social-design unit
says "for Hebrew prefer regular-to-bold weights for anything under 48px" (G258); "Benefit, not feature" gives a Hebrew
CTA next to the Italian one (G181, G252). These are shared texts; a market-aware sentence would serve both.

**I-5. Masculine first person to the owner (medium).** [O] "Mi sono fermato perché il budget di questo lavoro è
finito" and "Mi sono fermato perché un passaggio del lavoro non è riuscito" (G271, G272). The Hebrew original
("עצרתי") has no gender; Italian does. The message closes Giada's job, and Giada is feminine; the shared style rules
ask for gender agreement with the speaker's name. A neutral form ("Il lavoro si è fermato...") would fit any speaker.

**I-6. Dollars to an Italian owner (medium).** [M] Captured closing message: "Costo del lavoro finora: $0.58."
(G286, G287). An Italian reader expects "0,58 $" or a euro amount. The amount is the real ledger in USD; changing the
currency is a product decision, not a wording fix.

**I-7. Readability draft line (low).** [M] Rendered: `Un testo importante non si legge bene sul telefono (...):
"Prenota al banco", "45 €". Per questo resta una bozza...` (G282). Singular subject before a list of up to three
texts; straight quotes where Italian typography uses « » or typographic quotes.

**I-8. "Consigli di stile" (low).** [O] The doctrine preamble renders the Hebrew "wording guidance only" as
"Consigli di stile". To a designer "stile" can mean visual style. Only with `PROFESSIONAL_GUIDANCE=apply` (G176-G179).

**I-9. Mixed headings (low).** [O] Stage units are sent as "[Visual hierarchy] ..." (English title, `d.title.en`)
under the Italian heading "Riferimenti di mestiere...", while recall shows "[Gerarchia visiva, principle]". The bodies
are English in both (the school is written once, in English).

**I-10. Hebrew rules in her prompt (low).** [O] The shared language paragraph includes "When writing Hebrew: ... (ספרו,
תכתבו, תגיעו)" (G011). Harmless, but it costs tokens and is not hers.

**I-11. Card wording nits (low, to confirm).** [O] `design.brief.new_work`: "quale unico gesto si chiede" ('gesto' for
the action asked); `design.compose.first_piece`: "senza rubare il fuoco" (calque of 'focus'; idiom: "rubare la
scena"); `design.compose.brand_language`: "va proposto come proposta" (redundant); `design.compose.new_work`:
"scrivilo nell'intento di lettura" (calque of a field name) and "fuoco" for focal point; `design.compose.no_photo`:
"Calma e rito chiedono simmetria" ('rito' follows the Hebrew 'ceremony').

**I-12. P13 worded for Hebrew (low).** [O] The shared core pair says "a neutral Hebrew sans for information ... the
face must have Hebrew, digits and currency". Not sent as text; the Italian typography card is rewritten for Italian.
If pairs are ever shown to the designer, this one must be market-neutral.

**I-13. Code-edited Italian (low).** [O] In the reduced and economy paths with the switch on, code removes tool names
from her Italian instructions (`structuredSystem`). Result: "Recupera conoscenze e riferimenti e il linguaggio visivo
del brand" (G019). Readable, slightly awkward. Also "ciò che non sai scrivilo unknown" asks for an English value
inside an Italian sentence (intended: it is the schema value).

**I-14. Parallel, not literal (info).** [O] The 23 Italian cards follow the Hebrew cards sentence by sentence, in
idiomatic Italian, with four real local rewrites (owner photo: dehors, banco, sala; typography: italic as a voice;
many prices: "da listino fatto bene"; price only: Italian price units). No machine-translation marks found. The
reviewer should judge whether an Italian art director would make the same points, or other ones.

**I-15. Thin Italian layer (info).** [O] Documented in `locales/it.ts`: no Italian-only cards or signals, no Italian
studio handbook, no stem-aware retrieval for Italian. The school and the references are English for both markets.

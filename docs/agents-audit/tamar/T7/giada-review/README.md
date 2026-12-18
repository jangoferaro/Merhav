# Giada: pacchetto di revisione / review pack

**Apri `review.html` (un solo file, funziona sul telefono, anche senza rete).**
**Open `review.html` (one file, works on a phone, no network needed).**

---

## Italiano

### Che cosa stai guardando

Giada è la designer senior che il prodotto mette al servizio di un'attività italiana. Riceve testi dal prodotto in
ogni fase del lavoro: il prompt di sistema, le descrizioni degli strumenti, le note di fase, la scheda del lavoro, le
«schede di decisione» (criteri professionali), le unità della scuola di design, i rilievi di leggibilità. Il codice
scrive anche alcuni messaggi al titolare dell'attività.

Questo pacchetto raccoglie **tutto il testo che arriva davvero a Giada**, catturato dal codice reale e non ricostruito
a mano. Ogni voce indica:

- **Fonte**: il file e la riga del codice da cui viene il testo;
- **Dove arriva**: il percorso (chat con il titolare, percorso ridotto, percorso economico) e la fase (brief, scelta,
  composizione, correzione);
- **Interruttore**: se arriva sempre, oppure solo con `TAMAR_GUIDANCE=apply` (la nuova guida professionale, oggi
  spenta per impostazione), oppure solo con `PROFESSIONAL_GUIDANCE=apply`;
- **Lingua e scrittura**: italiano nativo, testo parallelo a quello ebraico, oppure inglese condiviso;
- **Segnalazioni**: testo che sembra pensato per l'ebraico (lettura da destra, ₪, nomi del team israeliano, ecc.).

### Che cosa ti chiediamo

Per ogni voce: un giudizio (**ok**, **da correggere**, **da riscrivere**) e, se serve, un commento. Ci interessano
due cose:

1. **la lingua**: è italiano naturale, come lo scriverebbe un art director italiano? Ci sono calchi, traduzioni
   letterali, errori di genere o di registro?
2. **il mestiere**: il criterio è giusto per una designer che lavora per una piccola attività in Italia e per un feed
   italiano (Instagram, Facebook)? Manca qualcosa di locale?

Molte voci sono in **inglese**: è il testo di procedura condiviso, che arriva identico anche alla designer israeliana
(Tamar). Non è una traduzione. Per queste voci giudica solo se il contenuto funziona per il mercato italiano (per
esempio, se parla di ebraico o di shekel a una designer italiana).

I valori di prova (un'officina di biciclette inventata, «placeholder», «dry run») sono dati sintetici della cattura,
non testo del prodotto: non vanno giudicati.

I commenti restano salvati nel browser. Alla fine premi **«Esporta JSON»** e invia il file `giada-review-comments.json`.

### Sezioni

| Sezione | Che cosa contiene | Voci |
|---|---|---|
| A | Prompt di sistema e ruolo nella chat con il titolare (regole del team in italiano incluse) | 12 |
| B | Prompt di sistema del percorso ridotto ed economico | 8 |
| C | Descrizioni degli strumenti che riceve in chat | 75 |
| D | Campi delle risposte strutturate (nomi e valori ammessi) | 5 |
| E | Note di fase, scheda del lavoro, risultati degli strumenti, criteri della dottrina | 109 |
| F | Le 23 schede di decisione in italiano (`locales/it.ts`), una per scheda del nucleo comune | 23 |
| G | Convenzioni italiane (tipografia, prezzi, lettura), elenco dei font, intestazioni | 4 |
| H | Coppie di giudizio (solo logica: **non** vengono inviate come testo) | 15 |
| I | Unità della scuola scelte dal codice per alcune fasi tipiche | 7 |
| J | Che cosa restituisce la ricerca (`recall_design_knowledge`) per quattro domande italiane tipiche | 4 |
| K | Messaggi al titolare scritti dal codice (bozza per leggibilità, consegna, arresti) | 25 |
| L | Rilievi di leggibilità che legge dopo un render (inglese, condivisi) | 11 |

Le voci segnalate (⚑) sono 36. Il filtro «Solo voci segnalate» le mostra da sole.

---

## English

### What the reviewer is looking at

Giada is the senior designer the product gives an Italian business. This pack holds **all the text that actually
reaches her**, captured from the real code paths with a scripted model (no paid call, no network), in the Italian
market, with the design switch `TAMAR_GUIDANCE` both **off** (today's default) and **apply**. Owner-facing
messages written by code (section K) are included because Giada's work ends in them.

Each item carries: source `file:line`; the path and stage where it reaches her (owner chat, owner chat via CEO and
CMO, reduced, economy); the switch it depends on; its language and a reading of its wording (native Italian, a
parallel of the Hebrew, or shared English); and flags for Hebrew-specific assumptions (RTL/bidi, ₪, Hebrew team
names, Hebrew typography, Israeli context, dollars).

Measured facts about the pack (from `items.json`):

- **[M]** 298 items. Of the 209 captured segments in sections A to E, **186 are English**, 17 Italian, 5 mixed, 1
  Hebrew (the scripted model's placeholder). Most of what Giada reads is the shared English procedure; Italian
  reaches her in her role, the team's instructions and rules, the decision cards, the local conventions, the headings
  and (with `PROFESSIONAL_GUIDANCE=apply`) the doctrine lines.
- **[M]** 36 items are flagged. The two that matter most: retrieval returns the **Hebrew typography** unit
  (`dir=rtl`, `lang=he`, ₪, Israeli phone numbers) to the Italian designer for a plain Italian price query, and
  several tool texts name her team as **Alon and Adi**, while her Italian team is Luca and Noemi. See `ISSUES.md`.
- **[O]** In the scripted run 4 of the 23 Italian decision cards fired (brief.new_work, choose.new_work,
  compose.photo_weak, compose.price_fact); the other 19 are included from the locale file with their trigger signal.
- **[O]** The Italian cards are written sentence by sentence in parallel to the Hebrew cards (same judgement, same
  order), in idiomatic Italian, with real local rewrites in four cards (owner photo, typography, many prices, price
  only). No machine-translation marks were found; five wording nits are listed for the reviewer to confirm.

### Files

| File | What |
|---|---|
| `review.html` | The reviewer's page: one item per text, comment box, verdict (ok / da correggere / da riscrivere), export as JSON. Self-contained. |
| `items.json` | The same items as data (id, section, title, text, lang, source, reach, switchState, wording, flags, note). |
| `annotations.json` | The manual readings (wording, notes, extra flags) merged into the items. Not product wording. |
| `ISSUES.md` | Suspected problems, for the owner. Nothing was changed in the product. |
| `SUMMARY.he.md` | Summary for the owner, in Hebrew. |

### How it was made (reproducible, local, free)

```bash
L=chat-owner-direct,chat-ceo-delegated,pipeline-off,pipeline-economy,chat-guidance-apply,pipeline-guidance-apply
CAPTURE_LOCALE=it CAPTURE_SEED=7 TAMAR_GUIDANCE=off   npx tsx scripts/tamar/capture.mts <dir>/off   --only=$L
CAPTURE_LOCALE=it CAPTURE_SEED=7 TAMAR_GUIDANCE=apply npx tsx scripts/tamar/capture.mts <dir>/apply --only=$L
npx tsx scripts/tamar/giada-review.mts --captures=<dir>
```

`capture.mts` (T1/T2) drives the real agent loop and the real reduced pipeline with a scripted model and records
every request. T7 added two recordings to it: the structured answer's schema and the owner's full closing message.
`giada-review.mts` keeps the designer's requests, splits them into paragraphs, drops pure test data, deduplicates,
finds each paragraph's source line in `server/` and `shared/`, and adds what the scripted run cannot reach: every
Italian card from `locales/it.ts`, the judgement pairs, the school units the code picks per stage, what recall returns
for four Italian queries (the tool's own functions, Italian locale), and the Italian owner messages from
`ownerMessage.ts`, `pipeline.ts` and `pipelineHooks.ts`.

Limits: **[O]** a scripted model proves which text reaches her, not how she uses it. 22 items have no single source
line because code assembles them at run time (they are marked). The wording readings are mine (a non-native
reader of Italian) and are exactly what the external reviewer should confirm or overturn. No secrets and no customer
data: the business is synthetic.

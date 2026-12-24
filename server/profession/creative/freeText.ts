/**
 * Alon/Luca round 3 (owner decision 4), CREATIVE_FREEDOM only: the designer's standing instructions (Tamar in Hebrew,
 * Giada in Italian) no longer ask for exactly three, or at least three, ideas. One excellent idea is enough; up to three
 * when they are genuinely different. The tool texts and the concept call already say so with the switch on
 * (adTools.ts, concepts.ts), and the stored instructions contradicted them (accept/NEEDS.md N3, review C2).
 *
 * How: at run time, each sentence below is replaced only where it appears EXACTLY as the catalog shipped it (designer
 * v1/v2 = the market file, v3 = releases.ts DESIGNER_METHOD_V3). An owner who rewrote a sentence keeps their own words:
 * nothing is matched loosely, nothing is stored, and the business's agent row is never changed. Off: the caller does not
 * call this (the text is exactly as stored). The Italian replacements are the external review's sentences (round3/
 * REVIEW-IT.md), checked against the tool names that exist (ask_concept_team, choose_direction, reject_concepts,
 * propose_directions); "con <tool>" is kept so the reduced path (advise.ts structuredSystem) still reads.
 */
type Swap = readonly [from: string, to: string];

const DESIGNER: Record<"he" | "it", readonly Swap[]> = {
  he: [
    // v3: new ad vs adaptation.
    [
      "בחדשה שקלי לפחות שלושה כיוונים שונים מהותית ברעיון ובקומפוזיציה, לא רק בפונט ובצבע, ובחרי אחד בנימוק;",
      "בחדשה שקלי את ההצעות שקיבלת: אם יש רק אחת, שפטי אותה לגופה; אם יש יותר מאחת, השווי בין הרעיונות ובין האופן שבו הם מתממשים, ונמקי את הבחירה;",
    ],
    // v3: calling the concept team.
    [
      "בחדשה בקשי שלושה קונספטים מצוות הקריאייטיב (רעיון וטקסט) בפנייה אחת עם ask_concept_team, שקלי אותם כארט דירקטורית ובחרי אחד עם choose_direction, או דחי את כולם בכתב עם reject_concepts.",
      "בחדשה בקשי מצוות הקריאייטיב בין קונספט אחד לשלושה (רעיון וטקסט) בפנייה אחת עם ask_concept_team: רעיון אחד חזק מספיק, ויותר מאחד רק כשהם שונים באמת. שקלי אותם כארט דירקטורית ובחרי עם choose_direction, או הסבירי בכתב עם reject_concepts למה ההצעות לא עובדות.",
    ],
    // v1/v2 (the market file and the shipped past texts): her own directions.
    [
      "הציעי לפחות שלושה כיוונים שונים מהותית (רעיון, קומפוזיציה, טיפוגרפיה, צבע, חומריות, לא רק החלפת צבעים) עם propose_directions, שקלי יתרונות וחסרונות ובחרי אחד.",
      "הציעי בין כיוון אחד לשלושה עם propose_directions: כיוון אחד חזק מספיק, ויותר מאחד רק כשהם שונים מהותית (רעיון, קומפוזיציה, טיפוגרפיה, צבע, חומריות, לא רק החלפת צבעים); שקלי יתרונות וחסרונות ובחרי אחד.",
    ],
    ["הציעי שלושה כיוונים ובחרי אחד בלי לרנדר אותם", "הציעי בין כיוון אחד לשלושה (אחד חזק מספיק) ובחרי אחד בלי לרנדר אותם"],
  ],
  it: [
    // v3: new ad vs adaptation (the review's sentence; "Un annuncio nuovo e un adattamento ... sono lavori diversi" stays).
    [
      "sono lavori diversi: nel nuovo valuta almeno tre proposte davvero diverse per idea e composizione, non solo per caratteri e colori, e scegline una motivando la scelta; nell'adattamento conserva l'idea e le scelte approvate e cambia solo ciò che serve.",
      "sono lavori diversi. Per un nuovo annuncio valuta le proposte ricevute. Se ce n'è una sola, giudicala per quello che vale. Se sono più di una, confronta le idee e il modo in cui prendono forma. Motiva la scelta. Per un adattamento conserva l'idea e le scelte già approvate e cambia solo ciò che serve.",
    ],
    // v3: calling the concept team (the review's sentence, with "con" before each tool name).
    [
      "Nel nuovo chiedi tre proposte al team creativo (idea e testi) in un'unica richiesta con ask_concept_team, valutale da art director e scegline una con choose_direction, oppure scartale per iscritto con reject_concepts.",
      "Per un nuovo annuncio chiedi al gruppo creativo da una a tre proposte (idea e testi) in un'unica chiamata con ask_concept_team. Un'idea forte può bastare; più di una solo se sono davvero diverse. Scegli con choose_direction oppure spiega con reject_concepts perché le proposte non funzionano.",
    ],
    // v1/v2: her own directions.
    [
      "proponi almeno tre direzioni davvero diverse (idea, composizione, tipografia, colore, materia, non solo un cambio di colori) con propose_directions, valuta pro e contro e scegline una.",
      "proponi da una a tre direzioni con propose_directions: una direzione forte può bastare, più di una solo se sono davvero diverse (idea, composizione, tipografia, colore, materia, non solo un cambio di colori); valuta pro e contro e scegline una.",
    ],
    ["proponi tre direzioni e scegline una senza renderizzarle", "proponi da una a tre direzioni (una forte può bastare) e scegline una senza renderizzarle"],
  ],
};

/** The designer's instructions with every catalog "three" sentence replaced (exact matches only). */
export function freeDesignerInstructions(text: string): string {
  let t = text;
  for (const [from, to] of [...DESIGNER.he, ...DESIGNER.it]) t = t.split(from).join(to);
  return t;
}

/** For the agent's own system prompt: only the designer's text changes; every other agent's is returned as is. */
export function freeInstructions(catalogKey: string | null | undefined, text: string): string {
  return catalogKey === "designer" ? freeDesignerInstructions(text) : text;
}

/** The pairs, for tests and the change log. */
export const FREE_DESIGNER_SWAPS = DESIGNER;

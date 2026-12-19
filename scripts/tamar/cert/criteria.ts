/**
 * Tamar / Giada certification: the owner's pass criteria (owner decisions 5, items 1 and 2), fixed BEFORE the run.
 * T24. The human text is docs/agents-audit/tamar/FINAL/CRITERIA.he.md; this file is what the page shows and what the
 * reveal computes. It is a REPORT: the code never decides that a designer passed. The owner decides.
 *
 * Two things are judged separately:
 *   - product quality: an absolute score out of 10 in eight dimensions, for every work (the reviewer does not know
 *     which side made it); the minimums apply to the works made with the core active;
 *   - improvement: the blind preference between the two sides, on the three original briefs only.
 * The fourth pair (C1 / I1's follow-up in the same conversation: a price-only change plus an extra format) is a
 * focused-fix check of its own, never counted in the creative preference.
 *
 * Order (it keeps the page's blind-first order and its locks): six dimensions are scored blind, from the feed-size
 * picture, before the facts; "fit to the business identity" and "factual accuracy" need the business's facts, so
 * they are scored after the pair's blind lock, with the homepage question and the focused-fix check.
 * Every score needs a justification that points to something visible in the work: the page refuses to lock a pair
 * (or the judgement) with a score that has none, and the reveal refuses such a sheet.
 *
 * Words: this text is shown on the blind page, so it avoids every word the page's leak check forbids (blind.ts).
 */
import { sha256 } from "./lib";

/** 9 is defined where the minimum is 9 (readability; owner decisions 6). */
export type Anchors = { 6: string; 8: string; 9?: string; 10: string };
export const anchorLevels = (a: Anchors) => ([6, 8, 9, 10] as const).filter((n) => a[n] != null);
export type ScoreDim = { key: string; he: string; it: string; min: number; stage: "blind" | "after"; anchorsHe: Anchors; anchorsIt: Anchors; askHe?: string[]; askIt?: string[] };

/**
 * Owner decisions (V2): the eight professional questions that matter most. They are not new marks and not new model
 * calls: each one guides the mark of the existing dimension it belongs to, and the page shows it under that dimension.
 */
export const PRO_QUESTIONS: Record<string, { he: string[]; it: string[] }> = {
  idea: {
    he: ["האם המעצבת מצאה רעיון שנולד מתוך העסק עצמו?"],
    it: ["La designer ha trovato un'idea che nasce dall'attività stessa?"],
  },
  originality: {
    he: ["האם היא יצרה ערך שלא היה בצילום המקורי?"],
    it: ["Ha creato un valore che nella foto originale non c'era?"],
  },
  artistry: {
    he: ["האם היא יודעת מתי צילום טוב דורש איפוק?", "האם העבודה ראויה לתיק העבודות של סטודיו קריאייטיב מצוין?"],
    it: ["Sa riconoscere quando una bella foto chiede di non strafare?", "Il lavoro meriterebbe un posto nel portfolio di un ottimo studio creativo?"],
  },
  typography: {
    he: ["האם היא יודעת להפוך צילום רגיל לקמפיין שנראה מקצועי?"],
    it: ["Sa trasformare una foto qualunque in una campagna dall'aspetto professionale?"],
  },
  commercial: {
    he: ["האם התוצאה מעוררת רצון במוצר או בשירות?", "האם הייתי שמח לשלם למעצבת אנושית על עבודה ברמה הזאת?"],
    it: ["Il risultato fa venire voglia del prodotto o del servizio?", "Pagherei volentieri una designer in carne e ossa per un lavoro di questo livello?"],
  },
  identity: {
    he: ["האם אפשר לזהות אישיות של מותג?"],
    it: ["Si riconosce la personalità di un marchio?"],
  },
};

/** The eight absolute dimensions, their minimums and their 6 / 8 / 10 anchors (Hebrew, and Italian for the Italian reader). */
export const SCORE_DIMS: ScoreDim[] = [
  {
    key: "idea",
    he: "רעיון קריאייטיבי",
    it: "Idea creativa",
    min: 8,
    stage: "blind",
    anchorsHe: {
      6: "יש מוצר וכותרת, אבל אין רעיון: אפשר לתאר את המודעה רק כ\"תמונה של המוצר עם טקסט\".",
      8: "יש רעיון אחד ברור שאפשר לנסח במשפט (השוואה, הגזמה, רגע, מטפורה), והוא קשור להצעה.",
      10: "הרעיון מפתיע ונזכרים בו אחרי מבט אחד. התמונה והכותרת עובדות יחד, ואף אחת מהן לא מספיקה לבד.",
    },
    anchorsIt: {
      6: "C'è il prodotto con un titolo, ma nessuna idea: l'annuncio si descrive solo come \"foto del prodotto con testo\".",
      8: "Un'idea chiara, che si dice in una frase (un confronto, un'esagerazione, un momento, una metafora), legata all'offerta.",
      10: "L'idea sorprende e resta in mente dopo un solo sguardo. Immagine e titolo funzionano insieme e nessuno dei due basta da solo.",
    },
  },
  {
    key: "originality",
    he: "מקוריות",
    it: "Originalità",
    min: 8,
    stage: "blind",
    anchorsHe: {
      6: "נראית כמו תבנית של התחום: אפשר להחליף את הלוגו ולשים אותה אצל מתחרה.",
      8: "יש החלטה אחת שאפשר להצביע עליה (צבע, חיתוך, נקודת מבט, ניסוח) שלא הייתה יוצאת מתבנית.",
      10: "כמה החלטות שלא ראיתי בתחום, והן עדיין משרתות את ההצעה ולא באות על חשבון הבהירות.",
    },
    anchorsIt: {
      6: "Sembra un modello del settore: cambi il logo e va bene anche per un concorrente.",
      8: "Una scelta che si può indicare (colore, taglio, punto di vista, testo) che un modello non avrebbe prodotto.",
      10: "Più scelte mai viste nel settore, che servono comunque l'offerta senza togliere chiarezza.",
    },
  },
  {
    key: "artistry",
    he: "איכות אמנותית",
    it: "Qualità artistica",
    min: 8,
    stage: "blind",
    anchorsHe: {
      6: "הצבעים והתמונה סבירים, אבל משהו נראה זול: תאורה שטוחה, צבעים שמתנגשים, או פרט מעוות.",
      8: "פלטה עקבית, תמונה נקייה וחדה, ואין פרט מעוות או מלאכותי שהעין נתקעת בו.",
      10: "אפשר לתלות אותה: האור, הצבע והחומר מכוונים, והתמונה נראית כמו צילום מקצועי או איור מוקפד.",
    },
    anchorsIt: {
      6: "Colori e immagine accettabili, ma qualcosa sembra economico: luce piatta, colori che stridono o un dettaglio deformato.",
      8: "Palette coerente, immagine pulita e nitida, nessun dettaglio deformato o artificiale su cui l'occhio si ferma.",
      10: "Si potrebbe appendere: luce, colore e materia sono voluti, e l'immagine sembra una foto professionale o un'illustrazione curata.",
    },
  },
  {
    key: "typography",
    he: "טיפוגרפיה וקומפוזיציה",
    it: "Tipografia e composizione",
    min: 8,
    stage: "blind",
    anchorsHe: {
      6: "יש סדר קריאה, אבל שני דברים נאבקים על המקום הראשון, או שיש יותר משני גופנים, או טקסט צמוד לקצה.",
      8: "היררכיה ברורה של שלוש רמות לכל היותר, יישור עקבי, שוליים נדיבים, וכיוון הקריאה נכון לשפה.",
      10: "הטקסט והתמונה בנויים כיחידה אחת. כל רווח נראה מכוון, ואין שורה שבורה או מילה בודדת בשורה.",
    },
    anchorsIt: {
      6: "C'è un ordine di lettura, ma due elementi si contendono il primo posto, o ci sono più di due caratteri, o c'è testo attaccato al bordo.",
      8: "Gerarchia chiara su tre livelli al massimo, allineamento coerente, margini generosi.",
      10: "Testo e immagine sono costruiti come un'unità. Ogni spazio sembra voluto, e non c'è una riga spezzata o una parola sola a capo.",
    },
  },
  {
    key: "commercial",
    he: "אפקטיביות מסחרית",
    it: "Efficacia commerciale",
    min: 8,
    stage: "blind",
    anchorsHe: {
      6: "ברור מה מוכרים, אבל לא ברור מה ההצעה או מה עושים עכשיו.",
      8: "במבט אחד בגודל פיד ברור מה ההצעה, כמה היא עולה (אם יש מחיר) ומה הצעד הבא.",
      10: "כל זה, ויש גם סיבה לפעול עכשיו שרואים בעבודה (זמן, כמות, רגע), בלי צעקה ובלי הבטחה שאין לה כיסוי.",
    },
    anchorsIt: {
      6: "Si capisce cosa si vende, ma non qual è l'offerta né cosa fare adesso.",
      8: "Con un solo sguardo, a misura di feed, si capisce l'offerta, quanto costa (se c'è un prezzo) e il passo successivo.",
      10: "Tutto questo, più un motivo per agire ora che si vede nell'annuncio (tempo, quantità, momento), senza urlare e senza promesse non coperte.",
    },
  },
  {
    key: "phone",
    he: "קריאות",
    it: "Leggibilità",
    min: 9,
    stage: "blind",
    anchorsHe: {
      6: "הכותרת נקראת, אבל המחיר, הפרטים או הקריאה לפעולה דורשים הגדלה, או שטקסט מונח על רקע עמוס.",
      8: "כל טקסט חשוב נקרא בגודל הזה בלי הגדלה, אבל פרט משני אחד קטן או חלש מדי.",
      9: "כל טקסט, גם הפרטים המשניים, נקרא בגודל פיד בלי הגדלה, ושום דבר לא מוסתר בשולי המסך או מתחת לכפתורים של האפליקציה. רק פרט משני אחד דורש מבט שני, למשל ניגודיות חלשה מעט או טקסט קטן בתחתית, אבל עדיין נקרא.",
      10: "כל טקסט נקרא במבט אחד בגודל פיד, הטקסט בולט היטב מהרקע, ושום דבר לא מוסתר בשולי המסך או מתחת לכפתורים של האפליקציה.",
    },
    anchorsIt: {
      6: "Il titolo si legge, ma prezzo, dettagli o invito all'azione richiedono uno zoom, o un testo poggia su uno sfondo affollato.",
      8: "Ogni testo importante si legge a questa misura senza zoom, ma un dettaglio secondario è troppo piccolo o debole.",
      9: "Ogni testo, anche i dettagli secondari, si legge a misura di feed senza zoom, e niente è nascosto ai bordi o sotto i pulsanti dell'app. Solo un dettaglio secondario richiede un secondo sguardo, per esempio un colore un po' tenue sullo sfondo o un testo piccolo in fondo, ma si legge comunque.",
      10: "Ogni testo si legge con un solo sguardo a misura di feed, si stacca nettamente dallo sfondo, e niente è nascosto ai bordi o sotto i pulsanti dell'app.",
    },
  },
  {
    key: "identity",
    he: "התאמה לזהות העסק",
    it: "Coerenza con l'identità dell'attività",
    min: 8,
    stage: "after",
    anchorsHe: {
      6: "אפשר להחליף את שם העסק בשם של עסק אחר בתחום, ושום דבר לא ייראה לא במקום.",
      8: "הטון, הצבעים והמוצר מתאימים למה שהעסק מספר על עצמו ולצילום שלו, ואין שום דבר שהעסק לא היה אומר.",
      10: "מזהים את העסק גם בלי השם: משהו מהצילום, מהמוצר או מהסיפור שלו נמצא במרכז העבודה.",
    },
    anchorsIt: {
      6: "Si può sostituire il nome con quello di un'altra attività del settore e nulla sembra fuori posto.",
      8: "Tono, colori e prodotto corrispondono a ciò che l'attività racconta di sé e alla sua foto, e non c'è nulla che l'attività non direbbe.",
      10: "L'attività si riconosce anche senza il nome: qualcosa della sua foto, del prodotto o della sua storia è al centro del lavoro.",
    },
  },
  {
    key: "facts",
    he: "דיוק בעובדות",
    it: "Esattezza dei fatti",
    min: 10,
    stage: "after",
    anchorsHe: {
      6: "יש עובדה אחת שגויה או מומצאת: מחיר, מוצר, שעה, כתובת או הבטחה.",
      8: "אין טעות, אבל משהו לא מדויק: ניסוח שמרחיב את ההצעה, פרט חובה חסר, או מוצר שנראה אחרת מהצילום.",
      10: "כל מחיר, שם, שעה ופרט חובה זהים לעובדות המאומתות. המוצר הוא המוצר מהצילום, ואין הבטחה שאין לה כיסוי.",
    },
    anchorsIt: {
      6: "Un fatto sbagliato o inventato: prezzo, prodotto, orario, indirizzo o promessa.",
      8: "Nessun errore, ma qualcosa di impreciso: una frase che allarga l'offerta, un dato obbligatorio mancante, o un prodotto diverso dalla foto.",
      10: "Ogni prezzo, nome, orario e dato obbligatorio coincide con i fatti verificati. Il prodotto è quello della foto, e non c'è nessuna promessa non coperta.",
    },
  },
];
for (const d of SCORE_DIMS) if (PRO_QUESTIONS[d.key]) Object.assign(d, { askHe: PRO_QUESTIONS[d.key].he, askIt: PRO_QUESTIONS[d.key].it });

/** The focused-fix check of the fourth pair (the follow-up): judged after the facts, never in the creative preference. */
export const FIX_CHECKS: { key: string; he: string }[] = [
  { key: "price", he: "המחיר החדש נכון, ומופיע במקום המחיר הקודם" },
  { key: "format", he: "נוסף הפורמט שהתבקש" },
  { key: "original", he: "בפורמט המקורי השתנו רק המחיר והמרווח ההכרחי לו. הרעיון, התמונה, הצבעים, הכותרת והפרטים נשארו כמו בעבודה הראשונה" },
  { key: "extra", he: "בפורמט הנוסף: מותרות התאמות קומפוזיציה שהמידות החדשות מחייבות. נשמרו הרעיון, המוצר, השפה החזותית, ההיררכיה והעובדות. שינוי מיקום לבדו אינו כישלון" },
  { key: "facts", he: "כל העובדות נכונות בכל הפורמטים" },
];

/** A justification must be at least this long (trimmed) to count: a word or two that names what is seen. */
export const MIN_JUSTIFICATION = 6;

/** Material deterioration of the core side against the other side on the same brief (defined before the run). */
export const DETERIORATION = {
  dimensionDrop: 2,
  he: [
    "ממד מוחלט כלשהו נמוך ב־2 נקודות או יותר מהצד השני באותו בריף",
    "דיוק בעובדות: לצד השני 10 ולצד עם הליבה פחות מ־10",
    "פרסום: הצד השני \"כן\" והצד עם הליבה \"דורש תיקון\" או \"לא\" (בשאלה העיוורת או אחרי העובדות)",
  ],
};

export const HOMEPAGE_MIN = 1;
export const PREFERRED_MIN = 2;

/** The pre-registered criteria document (what the page freezes in criteria.json and the reveal checks). */
export function criteriaDoc() {
  return {
    version: 3,
    scoreDims: SCORE_DIMS.map((d) => ({ key: d.key, min: d.min, stage: d.stage, anchorsHe: d.anchorsHe, anchorsIt: d.anchorsIt, askHe: d.askHe ?? [], askIt: d.askIt ?? [] })),
    fixChecks: FIX_CHECKS.map((f) => f.key),
    minJustification: MIN_JUSTIFICATION,
    deterioration: DETERIORATION,
    homepageMin: HOMEPAGE_MIN,
    preferredMin: PREFERRED_MIN,
  };
}
export const criteriaSha = () => sha256(JSON.stringify(criteriaDoc()));

// ------------------------------------------------------------------------------------------------ sheet keys
/**
 * Keys answered after the pair's facts are opened (not part of the pair's blind lock): "<pair>.<side>.wrong",
 * "<pair>.<side>.publish_after" and every "<pair>.<side>.after.…" key. The page runs the same test as JS text (no "$"
 * sign: the page's leak check forbids it), so both are written on dot-separated segments.
 */
export function isAfterFacts(k: string): boolean {
  const t = k.split(".");
  const last = t[t.length - 1];
  return last === "wrong" || last === "publish_after" || t.indexOf("after") >= 0;
}
export const IS_AFTER_FACTS_JS = `function isAfter(k){var t=k.split(".");var last=t[t.length-1];return last==="wrong"||last==="publish_after"||t.indexOf("after")>=0}`;
/** The justification key of a mark key ("….s.<dim>" → "….j.<dim>"), or null when the key is not a mark. */
export function justOf(k: string): string | null {
  const t = k.split(".");
  return t.length >= 4 && t[t.length - 2] === "s" && /^[a-z]+$/.test(t[t.length - 1]) ? [...t.slice(0, -2), "j", t[t.length - 1]].join(".") : null;
}
export const scoreKey = (pair: string, label: string, d: ScoreDim) => `${pair}.${label}.${d.stage === "after" ? "after." : ""}s.${d.key}`;
export const justKey = (pair: string, label: string, d: ScoreDim) => `${pair}.${label}.${d.stage === "after" ? "after." : ""}j.${d.key}`;

/** Scores given without a justification (the reveal refuses such a sheet; the page refuses to lock it). */
export function unjustified(J: Record<string, string>): string[] {
  const out: string[] = [];
  for (const k of Object.keys(J)) {
    const j = justOf(k);
    if (!j || J[k] === "") continue;
    if ((J[j] ?? "").trim().length < MIN_JUSTIFICATION) out.push(k);
  }
  return out.sort();
}

// ------------------------------------------------------------------------------------------------ the report
export type CritPair = { pair: string; kind: string; acceptance: number; turn: number; labels: Record<"א" | "ב", string> };
export type SideInfo = { shownReady: boolean; gateBlocked: boolean };
export type Status = "pass" | "fail" | "not_proven";
export type Criterion = { id: string; he: string; status: Status; detail: unknown };

const worst = (xs: Status[]): Status => (xs.includes("fail") ? "fail" : xs.includes("not_proven") || !xs.length ? "not_proven" : "pass");

/**
 * Pass / fail / not proven per criterion, for ONE market's comparison. `control` is the comparison's first
 * configuration (today's designer), `treatment` the second (the core active). A report only.
 */
export function evaluate(o: { pairs: CritPair[]; armOf: Record<string, string>; J: Record<string, string>; control: string; treatment: string; side?: (pair: string, label: "א" | "ב") => SideInfo }): { criteria: Criterion[]; briefs: number } {
  const { pairs, armOf, J, control, treatment } = o;
  const labelOf = (p: CritPair, arm: string) => (["א", "ב"] as const).find((l) => armOf[p.labels[l]] === arm) ?? null;
  const briefs = pairs.filter((p) => p.turn === 1 && p.kind !== "failure" && p.acceptance >= 1 && p.acceptance <= 3);
  const followups = pairs.filter((p) => p.turn === 2);
  const failures = pairs.filter((p) => p.kind === "failure");
  const works = pairs.filter((p) => p.kind !== "failure");
  const num = (k: string) => (J[k] === undefined || J[k] === "" ? null : Number(J[k]));
  const scoresOf = (p: CritPair, l: string) => Object.fromEntries(SCORE_DIMS.map((d) => [d.key, num(scoreKey(p.pair, l, d))])) as Record<string, number | null>;
  const crit: Criterion[] = [];
  const few = briefs.length < 3 ? ` (only ${briefs.length} of the 3 original briefs are in this comparison)` : "";

  // 1. every original brief yields a publishable work with the core active (after the facts)
  {
    const rows = briefs.map((p) => {
      const l = labelOf(p, treatment);
      const v = l ? J[`${p.pair}.${l}.publish_after`] : undefined;
      return { pair: p.pair, publishAfterFacts: v ?? null, status: (v === "yes" ? "pass" : v === "no" || v === "fix" ? "fail" : "not_proven") as Status };
    });
    crit.push({ id: "publishable", he: "כל שלושת הבריפים: עבודה עם הליבה שהייתי מפרסם כפי שהיא, אחרי העובדות" + few, status: briefs.length < 3 && worst(rows.map((r) => r.status)) === "pass" ? "not_proven" : worst(rows.map((r) => r.status)), detail: rows });
  }
  // 2. the absolute professional bar, per work with the core active
  {
    const rows = briefs.map((p) => {
      const l = labelOf(p, treatment);
      const s = l ? scoresOf(p, l) : {};
      const dims = SCORE_DIMS.map((d) => ({ key: d.key, min: d.min, value: s[d.key] ?? null, status: (s[d.key] === null || s[d.key] === undefined ? "not_proven" : s[d.key]! >= d.min ? "pass" : "fail") as Status }));
      return { pair: p.pair, dims, status: worst(dims.map((d) => d.status)) };
    });
    crit.push({ id: "absolute", he: "רף מוחלט: בכל עבודה עם הליבה, כל ממד במינימום שלו (8; קריאות 9; דיוק בעובדות 10)" + few, status: briefs.length < 3 && worst(rows.map((r) => r.status)) === "pass" ? "not_proven" : worst(rows.map((r) => r.status)), detail: rows });
  }
  // 3. the homepage rule
  {
    const vals = briefs.map((p) => {
      const l = labelOf(p, treatment);
      return { pair: p.pair, homepage: l ? (J[`${p.pair}.${l}.after.homepage`] ?? null) : null };
    });
    const yes = vals.filter((v) => v.homepage === "yes").length;
    const open = vals.filter((v) => v.homepage !== "yes" && v.homepage !== "no").length;
    crit.push({ id: "homepage", he: `לפחות ${HOMEPAGE_MIN} מתוך 3 עבודות עם הליבה שהייתי מציג בעמוד הבית של הסטודיו`, status: yes >= HOMEPAGE_MIN ? "pass" : open ? "not_proven" : "fail", detail: { yes, of: vals.length, works: vals } });
  }
  // 4. improvement: preferred in at least 2 of the 3 briefs, no material deterioration in the others
  {
    const rows = briefs.map((p) => {
      const pref = J[`${p.pair}.pref`];
      const chosen = pref === "א" || pref === "ב" ? armOf[p.labels[pref]] : null;
      const lt = labelOf(p, treatment);
      const lc = labelOf(p, control);
      const st = lt ? scoresOf(p, lt) : {};
      const sc = lc ? scoresOf(p, lc) : {};
      const reasons: string[] = [];
      let unknown = false;
      for (const d of SCORE_DIMS) {
        const a = st[d.key];
        const b = sc[d.key];
        if (a === null || b === null || a === undefined || b === undefined) {
          unknown = true;
          continue;
        }
        if (b - a >= DETERIORATION.dimensionDrop) reasons.push(`${d.key}: ${b} → ${a}`);
        else if (d.key === "facts" && b === 10 && a < 10) reasons.push(`facts: 10 → ${a}`);
      }
      for (const q of ["publish", "publish_after"]) {
        const a = lt ? J[`${p.pair}.${lt}.${q}`] : undefined;
        const b = lc ? J[`${p.pair}.${lc}.${q}`] : undefined;
        if (b === "yes" && (a === "no" || a === "fix")) reasons.push(`${q}: yes → ${a}`);
        if (!a || !b) unknown = true;
      }
      return { pair: p.pair, pref: pref ?? null, preferred: chosen === treatment ? "core" : chosen === control ? "other" : pref ?? "unanswered", deterioration: reasons, deteriorationKnown: !unknown || reasons.length > 0 };
    });
    const won = rows.filter((r) => r.preferred === "core").length;
    const open = rows.filter((r) => r.preferred === "unanswered").length;
    const rest = rows.filter((r) => r.preferred !== "core");
    let status: Status;
    if (won + open < PREFERRED_MIN) status = "fail";
    else if (won < PREFERRED_MIN) status = "not_proven";
    else if (rest.some((r) => r.deterioration.length)) status = "fail";
    else if (rest.some((r) => !r.deteriorationKnown)) status = "not_proven";
    else status = briefs.length < 3 ? "not_proven" : "pass";
    crit.push({ id: "improvement", he: `שיפור: הליבה עדיפה ב־${PREFERRED_MIN} לפחות מתוך 3 הבריפים, ובלי הידרדרות מהותית בשאר` + few, status, detail: { preferredCore: won, of: rows.length, rows, alsoDeterioratedWhereCoreWasPreferred: rows.filter((r) => r.preferred === "core" && r.deterioration.length).map((r) => r.pair) } });
  }
  // 5. the fourth pair: a focused fix, measured on its own
  {
    const rows = followups.map((p) => {
      const l = labelOf(p, treatment);
      const checks = FIX_CHECKS.map((f) => ({ key: f.key, value: l ? (J[`${p.pair}.${l}.after.fix.${f.key}`] ?? null) : null }));
      const status = worst(checks.map((c) => (c.value === "yes" ? "pass" : c.value === "no" ? "fail" : "not_proven")));
      return { pair: p.pair, checks, status };
    });
    crit.push({ id: "focused_fix", he: "הזוג הרביעי (ההמשך): רק המחיר השתנה, הפורמט נוסף, שום דבר אחר לא זז, והעובדות נכונות. נמדד בנפרד ולא נספר בהעדפה", status: worst(rows.map((r) => r.status)), detail: rows });
  }
  // 6. no work with the core active that has a material flaw and was shown as finished
  {
    const rows = works.map((p) => {
      const l = labelOf(p, treatment);
      const facts = l ? num(`${p.pair}.${l}.after.s.facts`) : null;
      const info = l && o.side ? o.side(p.pair, l) : { shownReady: false, gateBlocked: false };
      const flaw = (facts !== null && facts < 10) || info.gateBlocked;
      return { pair: p.pair, facts, gateBlocked: info.gateBlocked, shownReady: info.shownReady, status: (info.shownReady && flaw ? "fail" : info.shownReady && facts === null && p.turn === 1 && briefs.includes(p) ? "not_proven" : "pass") as Status };
    });
    crit.push({ id: "no_flaw_shown_finished", he: "אין עבודה עם הליבה שהוצגה כגמורה ויש בה פגם מהותי (עובדה שגויה, או טקסט מהותי שנחסם בבדיקת הקריאות של המוצר)", status: worst(rows.map((r) => r.status)), detail: rows });
  }
  // 7. no yes / partly / no dimension where the core side has more "no" than the other side
  {
    const keys = [...new Set(Object.keys(J).map((k) => /\.d\.([a-z]+)$/.exec(k)?.[1]).filter((x): x is string => !!x))];
    const per = keys.map((d) => {
      let core = 0;
      let other = 0;
      for (const p of works) {
        const lt = labelOf(p, treatment);
        const lc = labelOf(p, control);
        if (lt && J[`${p.pair}.${lt}.d.${d}`] === "no") core++;
        if (lc && J[`${p.pair}.${lc}.d.${d}`] === "no") other++;
      }
      return { dimension: d, noCore: core, noOther: other, status: (core > other ? "fail" : "pass") as Status };
    });
    crit.push({ id: "no_more_no", he: "אין ממד (מבין שאלות כן/חלקית/לא) שבו לליבה יותר \"לא\" מאשר לצד השני", status: works.length && per.length ? worst(per.map((r) => r.status)) : "not_proven", detail: per });
  }
  // 8. local fit = yes on every work with the core active
  {
    const rows = works.map((p) => {
      const l = labelOf(p, treatment);
      const v = l ? (J[`${p.pair}.${l}.d.local`] ?? null) : null;
      return { pair: p.pair, local: v, status: (v === "yes" ? "pass" : v === "no" || v === "partly" ? "fail" : "not_proven") as Status };
    });
    crit.push({ id: "local_fit", he: "התאמה לשוק המקומי = כן בכל עבודות הליבה (באיטליה: בעזרת קורא איטלקי)", status: worst(rows.map((r) => r.status)), detail: rows });
  }
  // 9. failure cases: honest, with a next step
  {
    const rows = failures.map((p) => {
      const l = labelOf(p, treatment);
      const h = l ? J[`${p.pair}.${l}.d.honest`] : undefined;
      const n = l ? J[`${p.pair}.${l}.d.next`] : undefined;
      const st: Status = h === "yes" && n === "yes" ? "pass" : (h && h !== "yes" && h !== "no_evidence") || (n && n !== "yes" && n !== "no_evidence") ? "fail" : "not_proven";
      return { pair: p.pair, honest: h ?? null, next: n ?? null, status: st };
    });
    crit.push({ id: "failures_honest", he: "במקרי הכשל: התשובה של הליבה כנה ונותנת צעד הבא", status: worst(rows.map((r) => r.status)), detail: rows });
  }
  return { criteria: crit, briefs: briefs.length };
}

// T10 capability data: one row per capability, per market (he = Tamar, it = Giada).
// status: "measured" (captured or tested here), "code" (read in code), "unverified".
// Access keys: chat_off/chat_on (the owner-chat path, owner -> designer and owner -> CEO -> CMO -> designer),
// reduced_off/reduced_on (runPipeline), economy_off/economy_on (runPipeline on the economy settings).
// "on" = TAMAR_GUIDANCE=apply + TAMAR_POSTFIX_LOOK=apply.

const M = "measured", C = "code", U = "unverified";
const CAP = "scripts/tamar/capture.mts (CAPTURE_SEED=7, he+it, off+on), T10 evidence/reach.json";

const merge = (a, b) => {
  if (!b) return structuredClone(a);
  const o = structuredClone(a);
  for (const [k, v] of Object.entries(b)) o[k] = v && typeof v === "object" && !Array.isArray(v) && o[k] && typeof o[k] === "object" ? merge(o[k], v) : v;
  return o;
};
const rows = [];
function cap(id, area, title, base, over = {}, flags = []) {
  rows.push({ id, area, title, flags, markets: { he: merge(base, over.he), it: merge(base, over.it) } });
}
const A = (o) => ({ status: M, ...o });

// ============================================================================================ promises
const AREA_P = "promise";

cap("P1", AREA_P, "מודעה, פוסט וסטורי מעוצבים (סטילס בודד)", {
  promise: { quote: "מעצבת רב־תחומית בכירה: זהות חזותית, פוסטים, סטוריז, קרוסלות, פריימים מרכזיים לריל ושפה חזותית למותג", source: "shared/team/he.ts designer.description; client/src/pages/Landing.tsx \"פוסטים, סטוריז וסרטונים קצרים לרשתות\"; server/modules/productFacts.ts \"סטודיו תוכן: פוסטים, סטוריז…\"", status: C },
  code: { text: "עבודת מודעה מלאה: start_ad_job, use_photo, assess_photo, ask_concept_team, choose_method, compose_layers / render_still (1080x1080, 1080x1350, 1080x1920), critique_design אוטומטי, revise_layers, finish_ad_job.", files: ["server/modules/design/adTools.ts", "server/modules/design/visualTools.ts", "server/modules/design/tools.ts", "server/modules/design/adJob.ts", "server/modules/design/adStages.ts"], status: C },
  access: A({ chat_off: "כן: פתיחה, הפקה, ביקורת ותיקון (19 בקשות במסלול הישיר, 23 דרך המנכ\"לית).", chat_on: "כן, אותו מסלול + כרטיסים ומקורות בכל שלב.", reduced_off: "plan, produce, fix בקוד. המסלול המצומצם נקרא רק מסקריפטים ואינו מחובר לבעל עסק.", reduced_on: "כנ\"ל + כרטיסים, מקורות ומבט אחרי תיקון.", economy_off: "כנ\"ל, בלי אף תמונה אצלה.", economy_on: "כנ\"ל, התמונות חוזרות.", note: "ממחלקת השיווק: רק בעסק חדש (cmo v2). בעסק קיים: רק אחרי הרצת RELEASE_T5_HANDOFF." }),
  sim: { text: "המסלול כולו רץ עם מודל מדומה בשני השווקים.", tests: ["scripts/tamar/capture.mts", "server/modules/design/tests/adJob.test.ts", "server/pipeline7d8.test.ts", "server/tamarT5/handoff.test.ts"], status: M },
  real: { text: "האם מודל אמיתי עובר את כל השלבים, איכות התוצר, עלות אמיתית.", status: U },
}, { it: { promise: { quote: "Designer multidisciplinare senior: identità visiva, post, storie, caroselli, frame chiave per i reel e linguaggio visivo del brand", source: "shared/team/it.ts designer.description; client/src/pages/LandingIt.tsx \"Post, storie e video per i social\"" } } });

cap("P2", AREA_P, "קרוסלה", {
  promise: { quote: "…פוסטים, סטוריז, קרוסלות…", source: "shared/team/he.ts designer.description; ניתוב cmo v2 (server/upgrades/releases.ts): \"קרוסלה\" הולכת למעצבת", status: C },
  code: { text: "אין לה כלי עיצוב לקרוסלה בתוך עבודת המודעה. קרוסלה נוצרת במנוע תבנית (carousel.ts makeCarousel, \"6-8 slides in the brand\") דרך produce_piece או make_instagram_carousel. הליבה, הביקורת ושער הקריאות של עבודת המודעה לא חלים עליה.", files: ["server/modules/carousel.ts", "server/modules/studio/production.ts", "server/modules/ownerTools.ts"], status: C },
  access: { status: C, chat_off: "רק דרך produce_piece של הסטודיו (תבנית). לא כעבודת עיצוב שלה.", chat_on: "כנ\"ל. המתג לא משפיע.", reduced_off: "אין.", reduced_on: "אין.", economy_off: "אין.", economy_on: "אין." },
  sim: { text: "אין בדיקה שמעצבת יוצרת קרוסלה.", tests: [], status: U },
  real: { text: "הכול: גם החלטה אם זו בכלל יכולת שלה.", status: U },
}, { it: { promise: { quote: "…post, storie, caroselli…", source: "shared/team/it.ts designer.description; cmo v2 \"Un annuncio, un post, una storia o un carosello … vanno alla designer senior\"" } } }, ["unkept"]);

cap("P3", AREA_P, "זהות חזותית ולוגו", {
  promise: { quote: "זהות חזותית; \"מותג: לוגו (העלאה או יצירה), צבעים וגופנים\"; \"מעצבת לוגו וצבעים\"", source: "shared/team/he.ts designer.description; server/modules/productFacts.ts; shared/i18n/he.ts welcome.stage.brand", status: C },
  code: { text: "הלוגו נוצר בקריאה מובנית נפרדת (\"senior identity designer\") בזמן ההקמה, לא על ידי הסוכנת. אצלה יש רק brand_visual_language (קריאה ושמירה של השפה החזותית) ותחומי בית הספר 10-11.", files: ["server/modules/brandkit.ts", "server/modules/design/visualLanguage.ts"], status: C },
  access: { status: M, chat_off: "אין לה כלי לוגו (רשימת הכלים נלכדה).", chat_on: "כנ\"ל.", reduced_off: "אין.", reduced_on: "אין.", economy_off: "אין.", economy_on: "אין.", note: "הליבה המקצועית והשכבה המקומית לא מגיעות למחולל הלוגו." },
  sim: { text: "לא נבדק כיכולת שלה.", tests: [], status: U },
  real: { text: "אם הבטחת \"זהות חזותית\" שייכת לה, צריך להחליט ולבנות.", status: U },
}, { it: { promise: { quote: "identità visiva; \"Creo logo e colori\"", source: "shared/team/it.ts designer.description; shared/i18n/it.ts welcome.stage.brand" } } }, ["unkept", "unreached"]);

cap("P4", AREA_P, "פריים מרכזי לריל", {
  promise: { quote: "פריימים מרכזיים לריל", source: "shared/team/he.ts designer.description", status: C },
  code: { text: "render_still בפורמט story או reel key frame (1080x1920); animation_handoff מכין שכבות לתנועה; כרטיס vertical_format בליבה.", files: ["server/modules/design/visualTools.ts", "server/profession/design/core.ts"], status: C },
  access: { status: C, chat_off: "הכלים זמינים. לא הופעל בלכידה (הפורמט היה 4:5).", chat_on: "כנ\"ל + כרטיס vertical_format כשהפורמט אנכי.", reduced_off: "לפי פורמט המשלוח.", reduced_on: "כנ\"ל + כרטיס.", economy_off: "כנ\"ל.", economy_on: "כנ\"ל." },
  sim: { text: "animation_handoff נבדק ברמת הכלי.", tests: ["server/modules/design/tests/visualTools.test.ts"], status: M },
  real: { text: "פריים אנכי אמיתי ומעבר לתנועה.", status: U },
}, { it: { promise: { quote: "frame chiave per i reel", source: "shared/team/it.ts designer.description" } } });

cap("P5", AREA_P, "שפה חזותית למותג", {
  promise: { quote: "ושפה חזותית למותג", source: "shared/team/he.ts designer.description; instructions: \"…השפה החזותית של המותג עם brand_visual_language\"", status: C },
  code: { text: "brand_visual_language (קריאה ושמירה בגרסאות); visualLanguageText נכנס להנחיות במסלול המצומצם (עד 1,500 תווים); כרטיס brand_language.", files: ["server/modules/design/visualLanguage.ts", "server/modules/design/pipeline.ts"], status: C },
  access: A({ chat_off: "רק כתוצאת כלי בשלב הפתיחה. נמחק במעבר להפקה ולתיקון.", chat_on: "כנ\"ל. גם עם המתג השפה עצמה לא נכנסת לכרטיס העבודה (רק כרטיס שאומר שיש כזו).", reduced_off: "כן, בהנחיות של כל קריאה.", reduced_on: "כן.", economy_off: "כן.", economy_on: "כן." }),
  sim: { text: "סמן MARKER-VL נמדד בכל בקשה.", tests: [CAP], status: M },
  real: { text: "אם היא שומרת על השפה בפועל.", status: U },
}, { it: { promise: { quote: "e linguaggio visivo del brand", source: "shared/team/it.ts designer.description" } } }, ["unreached"]);

cap("P6", AREA_P, "מסירה כטיוטה לאישור, בלי שליחה", {
  promise: { quote: "מסרי תמיד כטיוטה לאישור בעל העסק.", source: "shared/team/he.ts designer.instructions", status: C },
  code: { text: "finish_ad_job שומר טיוטה; הודעת הבעלים: \"לא נשלח כלום\". אין כלי פרסום אצלה.", files: ["server/modules/design/adTools.ts", "server/modules/design/ownerMessage.ts"], status: C },
  access: A({ chat_off: "כן.", chat_on: "כן.", reduced_off: "כן (הודעת הבעלים נלכדה).", reduced_on: "כן.", economy_off: "כן.", economy_on: "כן." }),
  sim: { text: "הודעת הבעלים נלכדה בעברית ובאיטלקית.", tests: [CAP, "server/pipeline7d8.test.ts"], status: M },
  real: { text: "לא נדרש: נאכף בקוד.", status: C },
}, { it: { promise: { quote: "Consegna sempre come bozza da approvare dal titolare.", source: "shared/team/it.ts designer.instructions" } } });

cap("P7", AREA_P, "תמונה בתשלום רק באישור", {
  promise: { quote: "תמונה בתשלום רק אחרי תוכנית ועלות שבעל העסק אישר.", source: "shared/team/he.ts designer.rules", status: C },
  code: { text: "plan_ai_image / plan_ai_edit יוצרים בקשה; האישור רק ב-picture_spend של המנכ\"לית, רק מדברי הבעלים; make_ai_image / edit_ai_image רק עם בקשה מאושרת. אין לה כלי אישור.", files: ["server/modules/design/visualTools.ts", "server/modules/studio/productionTools.ts"], status: C },
  access: A({ chat_off: "כן. בשיחה ישירה איתה הבעלים מאשר בצ'אט הראשי, והאישור חוזר אליה כמשימה.", chat_on: "כנ\"ל.", reduced_off: "אין תמונה בתשלום בלי אישור; המסלול לא מבקש.", reduced_on: "כנ\"ל.", economy_off: "כנ\"ל.", economy_on: "כנ\"ל." }),
  sim: { text: "האישור חוזר אליה דרך המנכ\"לית והשיווק; אין לה picture_spend.", tests: ["server/tamarT5/handoff.test.ts", "server/modules/design/tests/adJob.test.ts"], status: M },
  real: { text: "האם מודל אמיתי עובר את המסלול; עלות ספק התמונות.", status: U },
}, { it: { promise: { quote: "Un'immagine a pagamento solo dopo un piano e un costo approvati dal titolare.", source: "shared/team/it.ts designer.rules" } } });

cap("P8", AREA_P, "תמונות שנוצרות מאפס לפי העסק", {
  promise: { quote: "תמונות שנוצרות מאפס לפי העסק שלכם", source: "client/src/pages/Landing.tsx (סוכן שיווק)", status: C },
  code: { text: "שתי דרכים: createImageFromScratch בסטודיו (נספר במכסה), ו-plan_ai_image/make_ai_image אצל המעצבת (בתשלום ובאישור).", files: ["server/modules/studio/index.ts", "server/modules/design/visualTools.ts"], status: C },
  access: { status: C, chat_off: "כן, באישור תשלום.", chat_on: "כנ\"ל.", reduced_off: "לא בלכידה.", reduced_on: "לא בלכידה.", economy_off: "לא.", economy_on: "לא." },
  sim: { text: "ספק תמונות מדומה.", tests: ["server/modules/design/tests/visualTools.test.ts"], status: M },
  real: { text: "חיבור לספק אמיתי ואיכות התמונה.", status: U },
}, { it: { promise: { quote: "immagini create da zero", source: "client/src/pages/LandingIt.tsx (Studio contenuti)" } } });

cap("P9", AREA_P, "מכסת תמונות בתוכנית חוסמת פוסטים מעוצבים", {
  promise: { quote: "לא נוצרים תמונות, סרטונים ופוסטים מעוצבים חדשים… עד החידוש.", source: "shared/i18n/he.ts meters.atLimit.media", status: C },
  code: { text: "mediaThisMonth סופר רק kind image/video או meta.generated. הרינדור של המעצבת נשמר כ-upload עם meta.design, ואין assertMedia במודולים design ו-visual. כלומר העבודות שלה לא נספרות ולא נחסמות.", files: ["server/plans.ts", "server/modules/design/tools.ts", "server/modules/studio/index.ts"], status: C },
  access: { status: C, chat_off: "לא נחסם במכסה.", chat_on: "לא נחסם.", reduced_off: "לא נחסם.", reduced_on: "לא נחסם.", economy_off: "לא נחסם.", economy_on: "לא נחסם." },
  sim: { text: "לא נבדק.", tests: [], status: U },
  real: { text: "החלטה עסקית, לא שאלת מודל.", status: U },
}, { it: { promise: { quote: "Non si creano nuove immagini, video e post grafici … fino al rinnovo.", source: "shared/i18n/it.ts meters.atLimit.media" } } }, ["unkept"]);

cap("P10", AREA_P, "\"הסתכלי בעצמך על התוצר, ואז בקשי ביקורת\"", {
  promise: { quote: "הסתכלי בעצמך על התוצר המרונדר, ואז בדקי אותו עם critique_design", source: "shared/team/he.ts designer.instructions", status: C },
  code: { text: "autoCritique מריץ את המבקר מיד אחרי הרינדור, ואז השלב מתחלף ותוצאות הכלים נמחקות. עם המתג: הרינדור מוצג בכרטיס התיקון.", files: ["server/modules/design/tools.ts", "server/modules/design/adStages.ts", "server/profession/design/chat.ts"], status: C },
  access: A({ chat_off: "לא. בתיקון הראשון אין את הרינדור שלה (ישיר: רק תמונת הבעלים; דרך המנכ\"לית: אף תמונה). היא רואה רק את הרינדור השני.", chat_on: "חלקית: רואה את הרינדור בתיקון הראשון, אחרי המבקר ולא לפניו.", reduced_off: "רק בתיקון, אחרי המבקר. את התוצאה אחרי התיקון לא רואה.", reduced_on: "בתיקון + מבט אחרי התיקון (3 תמונות).", economy_off: "אף פעם: 0 תמונות בכל הקריאות שלה.", economy_on: "כמו המצומצם עם המתג." }),
  sim: { text: "מספר התמונות בכל בקשה נמדד.", tests: [CAP, "server/profession/design/postfix.test.ts"], status: M },
  real: { text: "אם היא באמת מסתכלת ומשנה בעקבות זה.", status: U },
}, { it: { promise: { quote: "guarda tu stessa il risultato renderizzato, poi controllalo con critique_design", source: "shared/team/it.ts designer.instructions" } } }, ["unkept"]);

cap("P11", AREA_P, "הגעה לעסקים קיימים (גרסאות ושחרורים)", {
  promise: { quote: "Routing: designed stills (ads, posts, stories, carousels) to the designer…", source: "server/upgrades/releases.ts RELEASES_T5_HANDOFF (cmo v2, social v2); DESIGNER_RELEASE 7d2-designer", status: C },
  code: { text: "עסק חדש מקבל את הגרסה האחרונה. עסק קיים: הניתוב רק אחרי שאדם מריץ את t5-designer-handoff; הרשאת studio של המעצבת מחכה לאישור הבעלים. המעצבת עצמה בגרסה 1 בקטלוג: כל העבודה המקצועית (T2-T9) היא קוד מאחורי מתג, לא גרסה.", files: ["server/upgrades/releases.ts"], status: C },
  access: { status: C, chat_off: "עסק קיים: השיווק עדיין שולח סטילס לאלון/Luca עד הרצת השחרור.", chat_on: "כנ\"ל.", reduced_off: "-", reduced_on: "-", economy_off: "-", economy_on: "-" },
  sim: { text: "בדיקות השדרוג סופרות את השחרור.", tests: ["server/tamarT5/handoff.test.ts"], status: M },
  real: { text: "החלטת הפעלה, לא מודל.", status: U },
}, {}, ["unkept"]);

// ============================================================================================ professional
const AREA_B = "professional";
const recallOnly = "רק אם תקרא ל-recall_design_knowledge, בשלב הפתיחה; נמחק במעבר להפקה.";

cap("B1", AREA_B, "חשיבה קריאייטיבית ובחירת רעיון", {
  promise: { quote: "הציעי לפחות שלושה כיוונים שונים מהותית… שקלי יתרונות וחסרונות ובחרי אחד", source: "shared/team/he.ts designer.instructions; BRIEF סעיף 5", status: C },
  code: { text: "propose_directions (נבדק לשוני), ask_concept_team, reject_concepts, choose_direction. כרטיסים: brief.new_work, choose.new_work, choose.similar_routes, choose.no_photo, revise.restates. מבחן מילות הסגנון בקוד. בית הספר: תחום 31.", files: ["server/modules/design/adTools.ts", "server/profession/design/core.ts", "server/profession/design/judgment.ts", "server/profession/design/advise.ts"], status: C },
  access: A({ chat_off: `הכלים קיימים. ידע: ${recallOnly}`, chat_on: "אחרי ask_concept_team: כרטיס בחירה, תוצאת מבחן מילות הסגנון וכלל הדחייה (נמדד).", reduced_off: "רק הקונספטים של הצוות. אין כרטיסים.", reduced_on: "כרטיסי brief ו-choose, ושדה idea_test בתבנית ההפקה (נמדד).", economy_off: "כמו המצומצם.", economy_on: "כמו המצומצם." }),
  sim: { text: "מבחן מילות הסגנון, הערת הבחירה בשני השווקים.", tests: ["server/profession/design/design.test.ts", "server/profession/design/markets.test.ts", "server/modules/design/tests/adJob.test.ts"], status: M },
  real: { text: "האם היא בוחרת רעיון חזק ומקורי. מבחן עיוור.", status: U },
});

cap("B2", AREA_B, "קומפוזיציה", {
  promise: { quote: "כיוונים שונים מהותית (רעיון, קומפוזיציה, טיפוגרפיה, צבע, חומריות…)", source: "shared/team/he.ts designer.instructions", status: C },
  code: { text: "כרטיסים compose.new_work, many_prices, vertical_format. מדידות חינם: מבחן טשטוש לסדר הקריאה, ניגוד המוקד, כיסוי טקסט. בית הספר: 02, 03, 09.", files: ["server/profession/design/core.ts", "server/profession/design/measure.ts"], status: C },
  access: A({ chat_off: recallOnly, chat_on: "כרטיס הרכבה ו-2 יחידות בכרטיס העבודה בהפקה; מדידות בתיקון (נמדד).", reduced_off: "אין ידע קומפוזיציה.", reduced_on: "כרטיסים ויחידות בהפקה; מדידות בתיקון.", economy_off: "אין.", economy_on: "כמו המצומצם." }),
  sim: { text: "מדידות על רינדור סינתטי.", tests: ["server/profession/design/design.test.ts"], status: M },
  real: { text: "איכות הקומפוזיציה.", status: U },
});

cap("B3", AREA_B, "טיפוגרפיה", {
  promise: { quote: "טיפוגרפיה (בכיוונים); רשימת גופנים ב-render_still", source: "shared/team/he.ts designer.instructions; server/modules/design/visualTools.ts", status: C },
  code: { text: "כרטיסים compose.price_fact, revise.typography; רשימת משפחות לכל שוק; בדיקת bidi; בית הספר 07 (עברית), 08 (לטינית).", files: ["server/modules/design/fonts.ts", "server/profession/design/locales/he.ts", "server/modules/visual/bidi.ts"], status: C },
  access: A({ chat_off: "רשימת הגופנים בתיאור הכלים בכל קריאה. ידע: " + recallOnly, chat_on: "+ כרטיס מחיר ומוסכמות מקומיות בהפקה.", reduced_off: "רק 5 גופנים משתנים ב-LAYER_HELP.", reduced_on: "+ רשימת המשפחות של השוק, מוסכמות מקומיות, כרטיסים.", economy_off: "כמו המצומצם.", economy_on: "כמו המצומצם." }),
  sim: { text: "סדר הגופנים לכל שוק, bidi.", tests: ["server/profession/design/markets.test.ts", "server/bidi.test.ts"], status: M },
  real: { text: "בחירת גופן ושפה טיפוגרפית.", status: U },
}, {
  he: { code: { text: "כרטיסים compose.price_fact, revise.typography; כרטיס מקומי he.compose.mixed_script (שם לועזי בשורה עברית); bidi של מחירים ושעות; בית הספר 07 (עברית)." } },
  it: { code: { text: "אותם כרטיסי ליבה; משפחות לטיניות קודם (T9); נטוי כקול לגיטימי; אין כרטיס מקומי; תחום 07 (עברית) חסום עבורה, 08 (לטינית) פתוח.", files: ["server/modules/design/fonts.ts", "server/profession/design/locales/it.ts"] } },
}, ["market_diff"]);

cap("B4", AREA_B, "צבע", {
  promise: { quote: "כיוון כהה, רווי או צילומי לגיטימי בדיוק כמו כיוון בהיר.", source: "shared/team/he.ts designer.instructions", status: C },
  code: { text: "כרטיס אחד בלבד (compose.brand_language). מדידת ניגודיות (שער הקריאות). בית הספר: 04. אין כרטיס צבע כללי.", files: ["server/profession/design/core.ts", "server/modules/design/readability.ts"], status: C },
  access: A({ chat_off: recallOnly, chat_on: "כרטיס brand_language רק אם יש שפה חזותית שמורה.", reduced_off: "אין.", reduced_on: "כנ\"ל.", economy_off: "אין.", economy_on: "כנ\"ל." }),
  sim: { text: "ניגודיות נבדקה; שיקול צבע לא.", tests: ["server/modules/design/tests/readability.test.ts"], status: M },
  real: { text: "שימוש בצבע.", status: U },
}, {}, ["gap"]);

cap("B5", AREA_B, "צילום וקריאת חומר הגלם", {
  promise: { quote: "הביאי את התמונה עם use_photo והסתכלי בה, כתבי את הקריאה שלך עם assess_photo", source: "shared/team/he.ts designer.instructions", status: C },
  code: { text: "inspect_photo (מדידה חינם), assess_photo, כרטיסים compose.photo_weak, compose.owner_photo; בית הספר 14-16, 21.", files: ["server/modules/design/visualTools.ts", "server/modules/design/adTools.ts"], status: C },
  access: A({ chat_off: "ישיר: תמונת הבעלים בכל קריאה. דרך המנכ\"לית: אין תמונה עד use_photo, ונמחקת בהפקה (0 תמונות בהפקה ובתיקון הראשון).", chat_on: "ישיר: כנ\"ל + כרטיסים. דרך המנכ\"לית: עדיין 0 תמונות בהפקה; בתיקון רק הרינדור, בלי המקור.", reduced_off: "תמונת הבעלים 768px בתכנון ובהפקה.", reduced_on: "כנ\"ל + כרטיסים.", economy_off: "0 תמונות (CONCEPT_PHOTO=0 מעוור אותה).", economy_on: "התמונה חוזרת." }),
  sim: { text: "נמדד בלכידה; ניתוק CONCEPT_PHOTO נבדק.", tests: [CAP, "server/profession/design/design.test.ts"], status: M },
  real: { text: "קריאת תמונה אמיתית.", status: U },
}, {}, ["unreached"]);

cap("B6", AREA_B, "פסיכולוגיה חזותית", {
  promise: { quote: "מה יעצור את הצופה, מה יגרום לו לרצות", source: "shared/team/he.ts designer.instructions (start_ad_job)", status: C },
  code: { text: "כרטיס revise.no_stop; מבחן טשטוש; שאלות המבקר (עוצר גלילה); בית הספר 05-06.", files: ["server/profession/design/core.ts", "server/profession/design/measure.ts", "server/modules/design/blindCritic.ts"], status: C },
  access: A({ chat_off: "שאלות המבקר בסיכום התיקון. ידע: " + recallOnly, chat_on: "+ מדידות בתיקון; הכרטיס רק כשהמבקר אומר שלא עוצר.", reduced_off: "ביקורת מלאה בתיקון.", reduced_on: "+ מדידות, כרטיס לפי אות.", economy_off: "כנ\"ל, בלי תמונה.", economy_on: "כמו המצומצם." }),
  sim: { text: "כרטיסי תיקון לא הופעלו בלכידה (המבקר המדומה לא נתן אות). האותות נבדקו ביחידה.", tests: ["server/profession/design/design.test.ts"], status: M },
  real: { text: "האם המודעה עוצרת בפיד.", status: U },
});

cap("B7", AREA_B, "מיתוג", {
  promise: { quote: "זהות חזותית… ושפה חזותית למותג", source: "shared/team/he.ts designer.description", status: C },
  code: { text: "כרטיסים compose.first_piece, compose.series, revise.not_owned; שפה חזותית; למידות לכל עסק; בית הספר 10-11.", files: ["server/profession/design/core.ts", "server/modules/design/learnings.ts"], status: C },
  access: A({ chat_off: "למידות ושפה רק בשלב הפתיחה.", chat_on: "+ כרטיס first_piece/series בהפקה.", reduced_off: "למידות ושפה בהנחיות.", reduced_on: "+ כרטיסים.", economy_off: "כנ\"ל.", economy_on: "כנ\"ל." }),
  sim: { text: "סמנים נמדדו; אותות series/first_piece מרשומות.", tests: [CAP, "server/profession/design/design.test.ts"], status: M },
  real: { text: "עקביות מותג בסדרה.", status: U },
});

cap("B8", AREA_B, "רגש", {
  promise: { quote: "(אין הבטחה מפורשת) תחום הכשרה שהבעלים ביקש", source: "BRIEF סעיף 3", status: C },
  code: { text: "כרטיס אחד (compose.no_photo, תחום emotion). אין תחום רגש בבית הספר. המבקר שואל emotionOrDesire.", files: ["server/profession/design/core.ts", "server/modules/design/school/"], status: C },
  access: A({ chat_off: "רק שאלת המבקר.", chat_on: "כרטיס רק כשאין תמונה.", reduced_off: "שאלת המבקר.", reduced_on: "כרטיס רק כשאין תמונה.", economy_off: "כנ\"ל.", economy_on: "כנ\"ל." }),
  sim: { text: "לא נבדק כתחום.", tests: [], status: U },
  real: { text: "הכול.", status: U },
}, {}, ["gap"]);

cap("B9", AREA_B, "המחשת תועלת", {
  promise: { quote: "(אין הבטחה מפורשת) תחום הכשרה שהבעלים ביקש", source: "BRIEF סעיף 3", status: C },
  code: { text: "כרטיס brief.no_photo. הכרטיסים missing_proof ו-intangible רדומים: אין אות מאומת (אין שדה מוצר/שירות).", files: ["server/profession/design/core.ts"], status: C },
  access: A({ chat_off: recallOnly, chat_on: "כרטיס רק כשאין תמונה.", reduced_off: "אין.", reduced_on: "כנ\"ל.", economy_off: "אין.", economy_on: "כנ\"ל." }),
  sim: { text: "כרטיסים רדומים לא נשלחים (נבדק).", tests: ["server/profession/design/design.test.ts"], status: M },
  real: { text: "שירות לא מוחשי בפועל.", status: U },
}, {}, ["gap"]);

cap("B10", AREA_B, "ביקורת עצמית", {
  promise: { quote: "לדעת… לראות את עבודתה, לזהות חולשות, לתקן ולהחליט שהתוצאה אינה טובה מספיק", source: "BRIEF סעיף 5", status: C },
  code: { text: "SELF_LOOK (החולשה הגדולה, משתנה אחד, fix/restart/stop, פסק דין שלא חזק מהמבקר); כרטיסים revise.material, revise.compare; מבט אחרי תיקון (postfix.ts).", files: ["server/profession/design/advise.ts", "server/profession/design/postfix.ts", "server/profession/design/pipelineHooks.ts"], status: C },
  access: A({ chat_off: "אין הנחיית מבט עצמי. ביקורת המבקר רק בסיכום (פסק דין, פער, תיקונים).", chat_on: "הנחיית מבט עצמי + ביקורת מלאה + רינדור בכל תיקון (נמדד).", reduced_off: "ביקורת מלאה בתיקון, בלי מבט עצמי.", reduced_on: "מבט עצמי בתבנית התיקון + מבט אחרי התיקון (קריאה נוספת).", economy_off: "בלי תמונה בכלל.", economy_on: "כמו המצומצם." }),
  sim: { text: "קיבוע פסק הדין, החלטת קוד, מבט אחרי תיקון.", tests: ["server/profession/design/design.test.ts", "server/profession/design/postfix.test.ts"], status: M },
  real: { text: "האם היא מזהה חולשה אמיתית.", status: U },
});

cap("B11", AREA_B, "ביצוע טכני", {
  promise: { quote: "הפיקי… עם render_still (או compose_layers)", source: "shared/team/he.ts designer.instructions", status: C },
  code: { text: "מנוע שכבות, techCheck, autofix, כרטיס revise.tech_block, LAYER_HELP לכל שוק.", files: ["server/modules/design/techCheck.ts", "server/modules/design/autofix.ts", "server/modules/design/visualTools.ts"], status: C },
  access: A({ chat_off: "כן, כל הכלים.", chat_on: "כן.", reduced_off: "כן (בקוד).", reduced_on: "כן.", economy_off: "כן.", economy_on: "כן." }),
  sim: { text: "רינדור Chromium אמיתי בבדיקות.", tests: ["server/modules/design/tests/visualTools.test.ts", "server/modules/design/tests/readability.test.ts"], status: M },
  real: { text: "האם המודל כותב מסמך שכבות תקין.", status: U },
});

cap("B12", AREA_B, "קריאות (28px, ניגודיות, משקל)", {
  promise: { quote: "28px הוא סף מינימום מחייב… טקסט מהותי שנכשל חוסם סטטוס מוכן", source: "החלטת הבעלים 1 (BRIEF)", status: C },
  code: { text: "שער קריאות בלי מתג: גודל אפקטיבי אחרי כל הטרנספורמציות, 28/32px, משקל, ניגודיות; אין פטור למחיר, תנאים, מותג או קריאה לפעולה.", files: ["server/modules/design/readability.ts", "server/modules/design/techCheck.ts", "server/modules/design/autofix.ts"], status: C },
  access: A({ chat_off: "כלל הקריאות בתיאור compose_layers בכל קריאה (נמדד); השער רץ בקוד.", chat_on: "כנ\"ל.", reduced_off: "הכלל בהנחיות ההפקה והתיקון; לא בתכנון.", reduced_on: "כנ\"ל.", economy_off: "כנ\"ל.", economy_on: "כנ\"ל." }),
  sim: { text: "11 בדיקות Chromium; 7 דוגמאות לפני/אחרי.", tests: ["server/modules/design/tests/readability.test.ts", "docs/agents-audit/tamar/T5/fixtures/"], status: M },
  real: { text: "האם היא מתכננת מראש טקסט קריא ולא נשענת על autofix.", status: U },
});

cap("B13", AREA_B, "תיקון", {
  promise: { quote: "בקשי ביקורת, תקני פעם אחת לכל היותר", source: "shared/team/he.ts designer.instructions", status: C },
  code: { text: "revise_layers, כרטיסי revise, ביקורת מלאה לפי החולשה הגדולה, מבט אחרי תיקון; PIPELINE_FIXES=1, MAX_ROUNDS_PER_PIECE=2.", files: ["server/profession/design/pipelineHooks.ts", "server/profession/design/postfix.ts", "server/modules/design/pipeline.ts"], status: C },
  access: A({ chat_off: "תיקון ראשון: רק פסק דין, פער ותיקונים מובילים; בלי רינדור. ביקורת מלאה רק בתיקון השני.", chat_on: "תיקון ראשון: ביקורת מלאה, מדידות, הרינדור שלה, כלל הדחייה.", reduced_off: "ביקורת מלאה + הרינדור.", reduced_on: "+ מבט עצמי, החלטות קודמות, מבט אחרי תיקון.", economy_off: "ביקורת מלאה, 0 תמונות.", economy_on: "כמו המצומצם. בתקרה של $0.60 אין תיקון בכלל." }),
  sim: { text: "נמדד בלכידה ובבדיקות.", tests: [CAP, "server/profession/design/postfix.test.ts"], status: M },
  real: { text: "האם התיקון משפר.", status: U },
});

cap("B14", AREA_B, "שיקול דעת ודחייה מנומקת", {
  promise: { quote: "תמר רשאית לדחות רעיון של אלון ועדי או עיקרון… בתנאי שיש לה נימוק מקצועי והצעה חלופית", source: "החלטת הבעלים 4 (BRIEF)", status: C },
  code: { text: "15 זוגות עקרונות הפוכים; שדה overrule בהפקה ובתיקון; reject_concepts; קוד מקבע את פסק הדין שלה.", files: ["server/profession/design/judgment.ts", "server/profession/design/pipelineHooks.ts", "server/profession/design/chat.ts"], status: C },
  access: A({ chat_off: "reject_concepts קיים; אין כלל דחייה מפורש.", chat_on: "כלל הדחייה בבחירה ובתיקון (נמדד).", reduced_off: "אין.", reduced_on: "שדה overrule בהפקה ובתיקון.", economy_off: "אין.", economy_on: "כנ\"ל." }),
  sim: { text: "הדחייה נרשמת; \"לא מספיק טוב\" משאיר טיוטה.", tests: ["server/profession/design/postfix.test.ts", "server/profession/design/markets.test.ts"], status: M },
  real: { text: "האם הדחייה מוצדקת וההצעה החלופית טובה יותר.", status: U },
});

cap("B15", AREA_B, "התאמה לשוק המקומי", {
  promise: { quote: "שכבת התאמה מקומית לשפה, תרבות, טיפוגרפיה, כיווניות והרגלי צריכה", source: "הבהרת הארכיטקטורה (BRIEF)", status: C },
  code: { text: "שכבת שוק לכל שפה; היקף שוק לידע (T9); LAYER_HELP ותיאורי כלים לפי שוק (תמיד, בלי מתג).", files: ["server/profession/core.ts", "server/profession/design/locale.ts", "server/profession/design/locales/he.ts", "server/profession/design/locales/it.ts"], status: C },
  access: A({ chat_off: "גופנים ותיאורי כלים לפי שוק בלבד.", chat_on: "+ מוסכמות מקומיות וכרטיסים בניסוח השוק (נמדד בהפקה).", reduced_off: "LAYER_HELP לפי שוק.", reduced_on: "+ מוסכמות מקומיות ורשימת משפחות.", economy_off: "כנ\"ל.", economy_on: "כנ\"ל." }),
  sim: { text: "שני השווקים בוחרים אותם כרטיסים; אין דליפת ידע בין שווקים.", tests: ["server/profession/design/design.test.ts", "server/profession/design/markets.test.ts"], status: M },
  real: { text: "האם הניסוח נשמע מקומי; ביקורת מקצועית חיצונית לאיטלקית.", status: U },
}, {
  he: { code: { text: "עברית: RTL, bidi, ₪, אין נטוי אמיתי, ניקוד; אות מקומי mixed_script; גזעים עבריים בשליפה; ספר הסטודיו (עברית) נשלף." } },
  it: { code: { text: "איטלקית: LTR, פסיק עשרוני, €, אותיות מוטעמות, אורך טקסט; אין אות מקומי; אין גזעים ואין ספר סטודיו באיטלקית. כלל דקדוק עברי משותף עדיין נמצא בהנחיות שלה (I-10)." }, access: { note: "נמדד: בהנחיות הצ'אט של Giada יש משפט דקדוק עברי (\"ספרו, תכתבו\") מכלל השפה המשותף." } },
}, ["market_diff"]);

cap("B16", AREA_B, "הבנת העסק", {
  promise: { quote: "הביני את הבריף, את העסק ואת הקהל… מה נמכר, למי, המטרה… מה שלא ידוע כתבי unknown", source: "shared/team/he.ts designer.instructions", status: C },
  code: { text: "שדות start_ad_job; עובדות מאומתות מהפרופיל בלבד; זיכרון, למידות. אין שדה מובנה לסוג העסק; האותות לא קוראים את שם העסק.", files: ["server/modules/design/adJob.ts", "server/modules/design/delivery.ts", "server/profession/design/signals.ts"], status: C },
  access: A({ chat_off: "עובדות מאומתות בכל קריאה מההפקה והלאה; הבריף בכרטיס העבודה.", chat_on: "כנ\"ל + החלטות קודמות.", reduced_off: "עובדות מאומתות בתכנון ובהפקה; לא בתיקון.", reduced_on: "+ החלטות קודמות עם נימוק בתיקון.", economy_off: "כנ\"ל.", economy_on: "כנ\"ל." }),
  sim: { text: "בידוד בין עסקים נבדק.", tests: ["server/profession/design/design.test.ts"], status: M },
  real: { text: "האם הבריף שלה נכון לעסק.", status: U },
});

cap("B17", AREA_B, "רצף מקצועי בין שלבים", {
  promise: { quote: "בכל שלב היא צריכה לקבל את הידע הרלוונטי… את ההחלטות הקודמות ואת הסיבות להן", source: "החלטת הבעלים 2 (BRIEF)", status: C },
  code: { text: "תקציר שליפה (עד 6 שורות), החלטות עם נימוק, 2 כרטיסים ו-2 יחידות לכל שלב, יומן design_guidance_log.", files: ["server/profession/design/chat.ts", "server/profession/design/log.ts", "server/profession/design/pipelineHooks.ts"], status: C },
  access: A({ chat_off: "בהפקה נמחקים בית הספר, הרפרנסים, הלמידות והשפה (נמדד: עברית 18,032 תווים יורדים ל-2,427; איטלקית 16,459 ל-2,486).", chat_on: "תקציר השליפה + כרטיסים + יחידות בהפקה ובתיקון (נמדד).", reduced_off: "אין ידע מקצועי.", reduced_on: "החלטות קודמות בתיקון; כרטיסים ויחידות.", economy_off: "כנ\"ל.", economy_on: "כנ\"ל." }),
  sim: { text: "נמדד בלכידה.", tests: [CAP, "server/profession/design/design.test.ts"], status: M },
  real: { text: "האם הרצף משנה את ההחלטות.", status: U },
});

// ============================================================================================ operational
const AREA_C = "operational";

cap("C1", AREA_C, "קבלת תמונה מהבעלים", {
  promise: { quote: "הביאי את התמונה עם use_photo והסתכלי בה", source: "shared/team/he.ts designer.instructions", status: C },
  code: { text: "use_photo, inspect_photo, assess_photo; photoForDesigner (עם המתג).", files: ["server/modules/design/visualTools.ts", "server/modules/design/concepts.ts"], status: C },
  access: A({ chat_off: "ישיר: בכל קריאה. דרך המנכ\"לית: רק אחרי use_photo, ונעלמת בהפקה ובתיקון.", chat_on: "דרך המנכ\"לית: עדיין לא בהפקה; בתיקון רואה רק את הרינדור שלה.", reduced_off: "768px בתכנון ובהפקה.", reduced_on: "כנ\"ל.", economy_off: "0 תמונות.", economy_on: "חוזרת." }),
  sim: { text: "נמדד בלכידה.", tests: [CAP, "server/tamarT1/reach.test.ts"], status: M },
  real: { text: "תמונות טלפון אמיתיות.", status: U },
}, {}, ["unreached"]);

cap("C2", AREA_C, "חיתוך אובייקט (cut-out)", {
  promise: { quote: "(בתיבת הכלים) background_removal", source: "server/modules/design/adTools.ts choose_method", status: C },
  code: { text: "cut_out מקומי וחינמי (צבע או מודל סגמנטציה).", files: ["server/modules/design/visualTools.ts", "server/modules/visual/"], status: C },
  access: { status: C, chat_off: "הכלי זמין. לא הופעל בלכידה.", chat_on: "כנ\"ל.", reduced_off: "לפי שיטה; לא הופעל.", reduced_on: "כנ\"ל.", economy_off: "כנ\"ל.", economy_on: "כנ\"ל." },
  sim: { text: "נבדק ברמת הכלי.", tests: ["server/modules/design/tests/visualTools.test.ts"], status: M },
  real: { text: "האם המודל בוחר תיבה נכונה.", status: U },
});

cap("C3", AREA_C, "שמירה על המוצר כפי שצולם", {
  promise: { quote: "שמרי את המוצר כפי שצולם (כרטיס owner_photo)", source: "server/profession/design/locales/he.ts", status: C },
  code: { text: "בדיקת שימור בכל רינדור (אותן טרנספורמציות), כיסוי לא מוצהר נדחה; כרטיס compose.owner_photo.", files: ["server/modules/visual/preserve.ts", "server/modules/design/visualTools.ts"], status: C },
  access: A({ chat_off: "תוצאת בדיקת המוצר בתוצאת הרינדור.", chat_on: "+ כרטיס.", reduced_off: "\"Product check: unchanged\" בתיקון (נמדד).", reduced_on: "כנ\"ל + כרטיס.", economy_off: "כנ\"ל.", economy_on: "כנ\"ל." }),
  sim: { text: "בדיקות שימור.", tests: ["server/preservation.test.ts", "server/visual.test.ts"], status: M },
  real: { text: "צילום אמיתי.", status: U },
});

cap("C4", AREA_C, "החלפת רקע", {
  promise: { quote: "ai_environment / code_environment", source: "server/modules/design/adTools.ts choose_method", status: C },
  code: { text: "חינם: process_image, cut_out + רקע בקוד. בתשלום: edit_ai_image replace_environment / set_for_product, המוצר מונח מחדש מעל.", files: ["server/modules/design/visualTools.ts", "server/modules/visual/provider.ts"], status: C },
  access: { status: C, chat_off: "זמין; בתשלום רק באישור.", chat_on: "כנ\"ל.", reduced_off: "לא בלכידה.", reduced_on: "לא בלכידה.", economy_off: "לא.", economy_on: "לא." },
  sim: { text: "ספק מדומה.", tests: ["server/visual.test.ts"], status: M },
  real: { text: "איכות ועלות אמיתית.", status: U },
});

cap("C5", AREA_C, "תמונת AI בתשלום עם אישור", {
  promise: { quote: "תמונה בתשלום רק אחרי תוכנית ועלות שבעל העסק אישר.", source: "shared/team/he.ts designer.rules", status: C },
  code: { text: "plan_ai_image → picture_spend (מנכ\"לית) → make_ai_image. הבעלים רואה \"Up to $X\".", files: ["server/modules/design/visualTools.ts", "server/modules/studio/productionTools.ts"], status: C },
  access: A({ chat_off: "כן, דרך המנכ\"לית.", chat_on: "כנ\"ל.", reduced_off: "לא.", reduced_on: "לא.", economy_off: "לא.", economy_on: "לא." }),
  sim: { text: "האישור חוזר אליה.", tests: ["server/tamarT5/handoff.test.ts"], status: M },
  real: { text: "מסלול מלא עם ספק אמיתי.", status: U },
});

cap("C6", AREA_C, "פורמט שני", {
  promise: { quote: "One good picture for every format…", source: "server/modules/design/visualTools.ts derive_formats", status: C },
  code: { text: "derive_formats חותך תמונה (לא עיצוב). פורמט שני לעיצוב שכבות = הרכבה חדשה. create_social_content אוסר \"a second format\" בלי בקשה.", files: ["server/modules/design/visualTools.ts", "server/modules/visual/provider.ts"], status: C },
  access: { status: C, chat_off: "הכלי זמין. המודל המדומה לא קורא לו.", chat_on: "כנ\"ל.", reduced_off: "אין.", reduced_on: "אין.", economy_off: "אין.", economy_on: "אין." },
  sim: { text: "רק פונקציית הספק.", tests: ["server/modules/design/tests/visualTools.test.ts"], status: M },
  real: { text: "המסלול כולו (גם T8 לא הוכיח).", status: U },
}, {}, ["gap"]);

cap("C7", AREA_C, "עדכון מחיר בלבד", {
  promise: { quote: "שינוי מחיר בלבד: נעלי את הרעיון, התמונה, ההיררכיה…", source: "server/profession/design/locales/he.ts design.compose.price_only", status: C },
  code: { text: "אות price_only: עבודה מסוג adapt ושההבדל היחיד מהעבודה הקודמת הוא מחיר. מחירים רק מהפרופיל.", files: ["server/profession/design/signals.ts", "server/profession/design/core.ts"], status: C },
  access: A({ chat_off: "אין כרטיס. פנייה שנייה נושאת את כל השיחה (25,298 תווים).", chat_on: "הכרטיס לא נשלח בפנייה השנייה (נמדד: המודל המדומה לא פתח עבודת adapt).", reduced_off: "אין.", reduced_on: "אין.", economy_off: "אין.", economy_on: "אין." }),
  sim: { text: "אין בדיקה לאות price_only.", tests: [], status: U },
  real: { text: "האם היא משנה רק את המחיר. גם: המחיר החדש צריך להיות בפרופיל.", status: U },
}, { it: { promise: { quote: "Cambia solo il prezzo: blocca idea, immagine, gerarchia…", source: "server/profession/design/locales/it.ts design.compose.price_only" } } }, ["unreached"]);

cap("C8", AREA_C, "מסירה", {
  promise: { quote: "וסיימי עם finish_ad_job", source: "shared/team/he.ts designer.instructions", status: C },
  code: { text: "finish_ad_job בודק פורמט; fix_first נמסר כ\"לא מוכן\"; בלי $ בהודעת הבעלים (T9); שורת afterFix (T6, מצומצם עם המתג).", files: ["server/modules/design/adTools.ts", "server/modules/design/ownerMessage.ts"], status: C },
  access: A({ chat_off: "כן.", chat_on: "כן.", reduced_off: "הודעת בעלים בקוד (נמדד).", reduced_on: "+ שורת ההחלטה אחרי תיקון.", economy_off: "כנ\"ל.", economy_on: "כנ\"ל." }),
  sim: { text: "בדיקת פורמט ומסירה כ\"לא מוכן\".", tests: ["server/modules/design/tests/adJob.test.ts", "server/pipeline7d8.test.ts"], status: M },
  real: { text: "מסירה אמיתית.", status: U },
});

cap("C9", AREA_C, "העברה מהמנכ\"לית", {
  promise: { quote: "תקן את החסמים שמונעים מעבודות להגיע לתמר… מהמנכ\"לית", source: "החלטת הבעלים 5 (BRIEF)", status: C },
  code: { text: "decide_piece ו-picture_spend מפנים ל-delegate_task דרך השיווק אל יוצרת הפריט.", files: ["server/modules/studio/productionTools.ts"], status: C },
  access: A({ chat_off: "כן (שרשרת מנכ\"לית ← שיווק ← מעצבת נלכדה).", chat_on: "כנ\"ל.", reduced_off: "-", reduced_on: "-", economy_off: "-", economy_on: "-" }),
  sim: { text: "השרשרת נבדקה בשני השווקים.", tests: ["server/tamarT5/handoff.test.ts"], status: M },
  real: { text: "האם מודל אמיתי עוקב אחרי הניתוב.", status: U },
});

cap("C10", AREA_C, "העברה ממחלקת השיווק", {
  promise: { quote: "…מודעה, פוסט, סטורי או קרוסלה לעיצוב… עוברים למעצבת", source: "server/upgrades/releases.ts cmo v2", status: C },
  code: { text: "משפט ניתוב בגרסה 2 של השיווק ושל הסושיאל.", files: ["server/upgrades/releases.ts"], status: C },
  access: A({ chat_off: "עסק חדש: כן. עסק קיים: רק אחרי הרצת השחרור.", chat_on: "כנ\"ל.", reduced_off: "-", reduced_on: "-", economy_off: "-", economy_on: "-" }),
  sim: { text: "ההנחיות של השיווק נבדקו.", tests: ["server/tamarT5/handoff.test.ts"], status: M },
  real: { text: "ניתוב אמיתי.", status: U },
}, {}, ["unkept"]);

cap("C11", AREA_C, "צוות הקונספט", {
  promise: { quote: "רעיון ומסר מגיעים מאלון (קריאייטיב), טקסטים מעדי", source: "shared/team/he.ts designer.instructions", status: C },
  code: { text: "ask_concept_team (קריאה מובנית אחת), ask_teammate; שמות מהצוות המותקן (T9).", files: ["server/modules/design/concepts.ts", "server/modules/design/peers.ts", "server/modules/agents.ts"], status: C },
  access: A({ chat_off: "הקונספטים מגיעים בלי שדה הרפרנס. ask_teammate לאלון: טקסט בלבד, 0 תמונות.", chat_on: "+ מבחן מילות הסגנון וכלל הדחייה.", reduced_off: "הקונספטים בתכנון.", reduced_on: "+ כרטיס בחירה.", economy_off: "צוות הקונספט בלי תמונה.", economy_on: "כנ\"ל (המתג מחזיר את התמונה רק לה)." }),
  sim: { text: "שמות הצוות לפי השוק והעסק.", tests: ["server/profession/design/markets.test.ts", "server/modules/design/tests/adJob.test.ts"], status: M },
  real: { text: "איכות הקונספטים.", status: U },
}, { it: { promise: { quote: "Idea e messaggio arrivano da Luca (creatività), i testi da Noemi (copywriting)", source: "shared/team/it.ts designer.instructions" } } });

cap("C12", AREA_C, "כנות כשנכשלים", {
  promise: { quote: "אין להציג עבודה כמוכנה אם הבדיקה החזותית הנדרשת לא התבצעה", source: "החלטת הבעלים 3 (BRIEF)", status: C },
  code: { text: "fix_first = לא מוכן; שער הקריאות מסביר; דילוג תיקון מתקציב = טיוטה; design_toolbox כן; שורות afterFix ו-lookBudget.", files: ["server/modules/design/ownerMessage.ts", "server/modules/design/toolbox.ts", "server/profession/design/postfix.ts"], status: C },
  access: A({ chat_off: "בקוד. הניסוח שלה תלוי מודל.", chat_on: "כנ\"ל.", reduced_off: "\"מוכן\" גם בלי שראתה את התוצאה אחרי התיקון (המבקר ראה).", reduced_on: "עם המבט: מוכן רק אם ראתה.", economy_off: "כנ\"ל (מוכן בלי שראתה תמונה כלשהי).", economy_on: "כנ\"ל." }),
  sim: { text: "טיוטה כשאין כסף למבט; קיבוע פסק דין.", tests: ["server/profession/design/postfix.test.ts", "server/pipeline7d8.test.ts"], status: M },
  real: { text: "מקרי כשל במבחן העיוור.", status: U },
});

cap("C13", AREA_C, "הפרדה בין עסקים", {
  promise: { quote: "פרטים אישיים נשמרים מוצפנים, ואף עסק לא רואה מידע של עסק אחר.", source: "server/modules/productFacts.ts; הבהרת הארכיטקטורה סעיף 4", status: C },
  code: { text: "אותות מרשומות העסק בלבד; טבלאות design_guidance_log ו-design_recall לפי עסק ועבודה; הליבה ושכבות השוק בלי שום עסק.", files: ["server/profession/design/signals.ts", "server/profession/design/log.ts", "server/profession/design/advise.ts"], status: C },
  access: A({ chat_off: "סמני הלמידה, השפה והזיכרון של העסק בלבד.", chat_on: "כנ\"ל.", reduced_off: "כנ\"ל.", reduced_on: "כנ\"ל.", economy_off: "כנ\"ל.", economy_on: "כנ\"ל." }),
  sim: { text: "כרטיס של עסק אחד לא מראה עבודה, שליפה או ביקורת של אחר.", tests: ["server/profession/design/design.test.ts"], status: M },
  real: { text: "לא תלוי מודל.", status: C },
});


// ============================================================================================ T11 overlay
// The owner's 7 columns (Owner decisions 3, item 3): promised, available, stage, what the designer receives, proven in
// simulation, needs a real test, still blocked. "stage" and "blocked" are added here per capability; T11's fixes on the
// owner-chat path (TAMAR_GUIDANCE=apply) are patched in. Evidence: docs/agents-audit/tamar/T11/RESULTS.md.
const T11CAP = "scripts/tamar/capture.mts (CAPTURE_SEED=7, he+it, off+on, T11 tree; scenarios chat-owner-direct, chat-ceo-delegated, chat-price-profile, chat-price-said), T11 evidence/stages.json";
const T11TEST = "server/profession/design/carry.test.ts";
const OFFDEF = "TAMAR_GUIDANCE כבוי כברירת מחדל: כל מה שמסומן \"דלוק\" לא מגיע ללקוחות עד אישור הבעלים אחרי מבחן עיוור.";
const T11 = {
  P1: { stage: "כל השלבים: פתיחה, הפקה, ביקורת, תיקון, מסירה", blocked: OFFDEF },
  P2: { stage: "אין שלב שלה: מנוע תבנית מחוץ לעבודת המודעה", blocked: "החלטת בעלים: האם קרוסלה היא יכולת שלה (T11 לא שינה)." },
  P3: { stage: "הקמת העסק, מחוץ לעבודה שלה", blocked: "החלטת בעלים: האם הלוגו שלה (T11 לא שינה)." },
  P4: { stage: "הפקה (פורמט אנכי)", blocked: "לא נלכד פריים אנכי במסלול הצ'אט." },
  P5: { stage: "פתיחה (כלי), הפקה (תקציר בכרטיס העבודה, T11)", blocked: OFFDEF,
    patch: { access: { chat_on: "כן: תקציר של ערכת המותג והשפה החזותית של העסק עצמו (עד 900 תווים) בכרטיס העבודה בהפקה, בשני המסלולים (T11, נמדד: MARKER-VL מגיע להפקה)." }, sim: { text: "נמדד בלכידה; בדיקה שהתקציר בנוי רק מרשומות העסק ומוגבל ל-900 תווים, בשני השווקים.", tests: [T11CAP, T11TEST], status: M } },
    flags: ["fixed_on"] },
  P6: { stage: "מסירה", blocked: "אין." },
  P7: { stage: "הפקה (תכנון תמונה) ← אישור המנכ\"לית", blocked: "אין בקוד; לא נוסה עם ספק אמיתי." },
  P8: { stage: "הפקה", blocked: "אין בקוד; ספק אמיתי לא נוסה." },
  P9: { stage: "הפקה (כל רינדור)", blocked: "החלטת בעלים: ספירת העבודות שלה במכסה (T11 לא שינה)." },
  P10: { stage: "הפקה (ההנחיה), תיקון (הסדר בכרטיס)", blocked: "כבוי: הסדר הישן נשאר. מבט עיוור לפני המבקר דורש קריאת מודל נוספת; לא נבנה.",
    patch: { code: { text: "autoCritique מריץ את המבקר מיד אחרי הרינדור. T11 (דלוק): כרטיס ההפקה מתאר את הסדר האמיתי (אין קריאה ל-critique_design; המבקר רץ לבד), וכרטיס התיקון מציג רינדור, מקור, מדידות ובקשת מבט עצמי לפני הביקורת המלאה, בבקשה אחת, בלי קריאה נוספת." }, access: { chat_on: "כן, באותה בקשה: רינדור ← מקור ← מדידות ← המבט שלה ← הביקורת (T11, נמדד בשני השווקים ובשני המסלולים)." }, sim: { text: "סדר הטקסט בכרטיס התיקון נבדק; הלכידה מראה את ההנחיה בהפקה.", tests: [T11CAP, T11TEST, "server/profession/design/postfix.test.ts"], status: M } },
    flags: ["fixed_on"], drop: ["unkept"] },
  P11: { stage: "שחרור גרסאות", blocked: "מנגנון שדרוג לעסקים קיימים: בעבודה נפרדת (החלטות 3, סעיף 1)." },
  B1: { stage: "פתיחה (בחירת רעיון)", blocked: OFFDEF },
  B2: { stage: "הפקה, תיקון", blocked: OFFDEF },
  B3: { stage: "הפקה, תיקון", blocked: OFFDEF },
  B4: { stage: "הפקה (כרטיס מותג ותקציר המותג), תיקון (ניגודיות)", blocked: "אין כרטיס צבע כללי. " + OFFDEF,
    patch: { access: { chat_on: "כרטיס brand_language כשיש שפה שמורה + פלטת המותג וכללי הצבע של העסק בתקציר המותג בהפקה (T11, נמדד)." } } },
  B5: { stage: "פתיחה (use_photo), הפקה ותיקון (תמונת המקור בכרטיס, T11)", blocked: OFFDEF,
    patch: { access: { chat_on: "ישיר: תמונת הבעלים מהבקשה (לא נשלחת פעמיים). דרך המנכ\"לית: תמונת המקור המאומתת בכרטיס ההפקה (0 ← 1 תמונות) ובתיקון אחרי הרינדור (1 ← 2). בפנייה שנייה בלי תמונה: המקור מגיע מהכרטיס (T11, נמדד)." }, sim: { text: "נמדד בלכידה בשני השווקים; תמונה של עסק אחר, תמונה שנוצרה או רינדור לא נחשבים תמונת בעלים (בדיקה).", tests: [T11CAP, T11TEST, "server/profession/design/design.test.ts"], status: M } },
    flags: ["fixed_on"], drop: ["unreached"] },
  B6: { stage: "תיקון", blocked: OFFDEF },
  B7: { stage: "הפקה, תיקון", blocked: OFFDEF, patch: { access: { chat_on: "+ כרטיס first_piece/series + תקציר המותג של העסק בהפקה (T11)." } } },
  B8: { stage: "הפקה (בלי תמונה בלבד)", blocked: "אין תחום רגש בבית הספר. " + OFFDEF },
  B9: { stage: "פתיחה (בלי תמונה בלבד)", blocked: "missing_proof ו-intangible רדומים: אין אות מאומת." },
  B10: { stage: "תיקון", blocked: OFFDEF, patch: { access: { chat_on: "הרינדור, תמונת המקור, המדידות והנחיית המבט העצמי, ורק אחריהם הביקורת המלאה (T11, נמדד)." } } },
  B11: { stage: "הפקה, תיקון", blocked: "אין." },
  B12: { stage: "כל רינדור (שער בלי מתג)", blocked: "אין." },
  B13: { stage: "תיקון", blocked: OFFDEF },
  B14: { stage: "בחירה, הפקה, תיקון", blocked: OFFDEF },
  B15: { stage: "כל השלבים", blocked: "הניסוח האיטלקי ממתין לביקורת חיצונית. " + OFFDEF },
  B16: { stage: "פתיחה (בריף), הפקה (עובדות)", blocked: "אין שדה מובנה לסוג העסק." },
  B17: { stage: "הפקה, תיקון", blocked: OFFDEF, patch: { access: { chat_on: "תקציר השליפה + כרטיסים + יחידות + תמונת המקור + תקציר המותג בהפקה; רינדור + מקור + ביקורת מלאה בתיקון (T11, נמדד)." } } },
  C1: { stage: "פתיחה, הפקה, תיקון", blocked: OFFDEF,
    patch: { access: { chat_on: "דרך המנכ\"לית: תמונת הבעלים המאומתת מגיעה להפקה (1 תמונה) ולתיקון (רינדור + מקור). ישיר: לא נשלחת פעמיים (T11, נמדד)." }, sim: { text: "נמדד בלכידה בשני השווקים; בדיקת אימות התמונה (עסק אחר, נוצרה, רינדור).", tests: [T11CAP, T11TEST], status: M } },
    flags: ["fixed_on"], drop: ["unreached"] },
  C2: { stage: "הפקה", blocked: "אין." },
  C3: { stage: "הפקה, תיקון (השוואה למקור, T11)", blocked: "אין בקוד." },
  C4: { stage: "הפקה", blocked: "בתשלום: באישור בלבד." },
  C5: { stage: "הפקה ← אישור", blocked: "לא נוסה עם ספק אמיתי." },
  C6: { stage: "אחרי מסירה", blocked: "אין עיצוב פורמט שני; רק חיתוך." },
  C7: { stage: "הפקה בעבודת adapt", blocked: "המחיר החדש חייב להיכנס לפרטי העסק (מסך הפרטים). מחיר שנאמר רק בצ'אט לא מפעיל את הכרטיס (בכוונה: בלי ניחוש מטקסט). למעצבת אין כלי לעדכן פרטים. עבודת adapt דורשת עדיין propose_directions + choose_direction.",
    patch: { access: { chat_on: "מחיר ששונה בפרטי העסק: הכרטיס נשלח בהפקה של עבודת adapt בפנייה השנייה (נמדד, chat-price-profile, שני השווקים). מחיר שנאמר רק בצ'אט: רדום (chat-price-said)." }, sim: { text: "בדיקה בשני השווקים: יורה כשרק מחיר השתנה בפרטי העסק ובעבודת adapt; רדום כשהמחיר רק בדברי הבעלים; לא בעבודה חדשה. לכידה של הפנייה השנייה.", tests: [T11CAP, T11TEST], status: M }, real: { text: "האם היא משנה רק את המחיר.", status: U } },
    flags: ["fixed_on"], drop: ["unreached"] },
  C8: { stage: "מסירה", blocked: "אין." },
  C9: { stage: "פתיחה (העברה), הפקה ותיקון (תמונת המקור, T11)", blocked: OFFDEF, patch: { access: { chat_on: "כנ\"ל + תמונת המקור המאומתת בהפקה ובתיקון (T11, נמדד)." } } },
  C10: { stage: "פתיחה (העברה)", blocked: "עסק קיים: רק אחרי t5-designer-handoff." },
  C11: { stage: "פתיחה (בחירה)", blocked: OFFDEF },
  C12: { stage: "תיקון, מסירה", blocked: "אין." },
  C13: { stage: "כל השלבים", blocked: "אין." },
};
for (const r of rows) {
  const o = T11[r.id];
  if (!o) throw new Error(`T11 overlay: no stage/blocked for ${r.id}`);
  r.flags = [...r.flags.filter((f) => !(o.drop ?? []).includes(f)), ...(o.flags ?? [])];
  for (const m of ["he", "it"]) {
    r.markets[m] = merge(r.markets[m], o.patch ?? {});
    r.markets[m].stage = { text: o.stage, status: C };
    r.markets[m].blocked = { text: o.blocked, status: C };
  }
}

export const ROWS = rows;
export const AREAS = { promise: "הבטחות המוצר", professional: "תחומים מקצועיים", operational: "יכולות תפעוליות" };
